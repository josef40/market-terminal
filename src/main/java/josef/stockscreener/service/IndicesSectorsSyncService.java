package josef.stockscreener.service;

import josef.stockscreener.model.SyncState;
import josef.stockscreener.repository.SyncStateRepository;
import josef.stockscreener.service.MassiveClient.HourlyAggBar;
import josef.stockscreener.service.MassiveClient.HourlyAggsResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpClientErrorException;

import java.sql.Date;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.BooleanSupplier;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Slf4j
public class IndicesSectorsSyncService {

    public static final List<String> SYMBOLS = List.of(
        "SPY", "QQQ", "IWM",
        "XLK", "XLC", "XLV", "XLY", "XLP", "XLF", "XLRE", "XLE", "XLB", "XLU", "XLI"
    );

    private static final String STATE_IS_AUTO_SYNC = "IS_NEW_AUTO_SYNC";

    @jakarta.annotation.PostConstruct
    void registerWithRateLimiter() {
        massiveClient.addBackgroundBusyCheck(() -> running.get() && isAutoSyncEnabled());
    }

    private final MassiveClient massiveClient;
    private final JdbcTemplate jdbcTemplate;
    private final SyncStateRepository syncStateRepository;
    private final ScreenerService screenerService;
    private final MarketCalendarService calendarService;
    private final SyncLogService syncLogService;

    private final AtomicBoolean running = new AtomicBoolean(false);
    private final AtomicBoolean stopRequested = new AtomicBoolean(false);
    private volatile Thread activeThread = null;
    private volatile int completed = 0;
    private volatile int total = SYMBOLS.size();
    private volatile String message = "Ready";

    public record IndicesSectorsFetchStatusDto(
        boolean running,
        int completed,
        int total,
        int etfsReady,
        int minDays,
        int missingNewDays,
        boolean autoSyncEnabled,
        String message,
        int callsInLastMinute,
        int maxCallsPerMinute,
        long nextSlotFreeEpochMs
    ) {}

    public boolean isAutoSyncEnabled() {
        return syncStateRepository.findById(STATE_IS_AUTO_SYNC)
                .map(s -> "true".equalsIgnoreCase(s.getStateValue()))
                .orElse(true);
    }

    public void setAutoSyncEnabled(boolean enabled) {
        syncStateRepository.save(new SyncState(STATE_IS_AUTO_SYNC, String.valueOf(enabled), Instant.now()));
    }

    public void cleanupWeekendBars() {
        String placeholders = SYMBOLS.stream().map(s -> "?").collect(Collectors.joining(","));
        jdbcTemplate.update(
            "DELETE FROM daily_bar WHERE symbol IN (" + placeholders + ") AND EXTRACT(DOW FROM trade_date) IN (0, 6)",
            SYMBOLS.toArray()
        );
    }

    public int countMissingNewDays() {
        String placeholders = SYMBOLS.stream().map(s -> "?").collect(Collectors.joining(","));
        String sql = "SELECT MAX(trade_date) AS max_d FROM daily_bar WHERE symbol IN (" + placeholders + ") GROUP BY symbol";
        List<LocalDate> maxDates = jdbcTemplate.query(
            sql,
            (rs, rowNum) -> {
                Date d = rs.getDate("max_d");
                return d != null ? d.toLocalDate() : null;
            },
            SYMBOLS.toArray()
        );
        if (maxDates.size() < SYMBOLS.size()) {
            return 0;
        }
        LocalDate minLatest = maxDates.stream()
            .filter(Objects::nonNull)
            .min(LocalDate::compareTo)
            .orElse(null);
        return calendarService.getMissingNewTradingDates(minLatest).size();
    }

    public IndicesSectorsFetchStatusDto getStatus() {
        int[] stats = countStats();
        int ready = stats[0];
        int minDays = stats[1];
        int missingNewDays = countMissingNewDays();
        return new IndicesSectorsFetchStatusDto(
            running.get(),
            completed,
            SYMBOLS.size(),
            ready,
            minDays,
            missingNewDays,
            isAutoSyncEnabled(),
            message,
            massiveClient.getCallsInLastMinute(),
            massiveClient.getMaxCallsPerMinute(),
            massiveClient.getNextSlotFreeEpochMs()
        );
    }

    private int[] countStats() {
        String placeholders = SYMBOLS.stream().map(s -> "?").collect(Collectors.joining(","));
        String sql = "SELECT symbol, COUNT(*) AS cnt FROM daily_bar WHERE symbol IN (" + placeholders + ") GROUP BY symbol";
        List<Integer> counts = jdbcTemplate.query(
            sql,
            (rs, rowNum) -> rs.getInt("cnt"),
            SYMBOLS.toArray()
        );
        int ready = 0;
        int minDays = counts.size() < SYMBOLS.size() ? 0 : Integer.MAX_VALUE;
        for (int c : counts) {
            if (c > 0) {
                ready++;
            }
            if (counts.size() >= SYMBOLS.size()) {
                minDays = Math.min(minDays, c);
            }
        }
        if (minDays == Integer.MAX_VALUE) {
            minDays = 0;
        }
        return new int[] { ready, minDays };
    }

    public boolean startFetchAsync() {
        if (!massiveClient.isConfigured()) {
            throw new IllegalStateException("MASSIVE_API_KEY is missing in .env");
        }
        if (!running.compareAndSet(false, true)) {
            return false;
        }
        stopRequested.set(false);
        completed = 0;
        total = SYMBOLS.size();
        message = "Starting Max Indices & Sectors fetch...";
        syncLogService.addLog("INFO", "Started Indices & Sectors Max Daily History fetch (14 ETFs)");

        CompletableFuture.runAsync(() -> {
            activeThread = Thread.currentThread();
            try {
                LocalDate toDate = calendarService.previousTradingDay(calendarService.todayEt());
                LocalDate minFloor = LocalDate.of(1990, 1, 1);

                String placeholders = SYMBOLS.stream().map(s -> "?").collect(Collectors.joining(","));
                Map<String, LocalDate> earliestDates = new HashMap<>();
                Map<String, LocalDate> latestDates = new HashMap<>();
                jdbcTemplate.query(
                    "SELECT symbol, MIN(trade_date) AS min_d, MAX(trade_date) AS max_d FROM daily_bar WHERE symbol IN (" + placeholders + ") GROUP BY symbol",
                    (rs) -> {
                        Date minD = rs.getDate("min_d");
                        Date maxD = rs.getDate("max_d");
                        if (minD != null) earliestDates.put(rs.getString("symbol"), minD.toLocalDate());
                        if (maxD != null) latestDates.put(rs.getString("symbol"), maxD.toLocalDate());
                    },
                    SYMBOLS.toArray()
                );

                String insertSql = """
                    INSERT INTO daily_bar (symbol, trade_date, open, high, low, close, volume)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT (symbol, trade_date) DO NOTHING
                    """;

                for (String sym : SYMBOLS) {
                    if (stopRequested.get()) {
                        message = "Stopped";
                        syncLogService.addLog("WARN", "Indices & Sectors fetch stopped");
                        return;
                    }
                    message = "Fetching " + sym + " (" + completed + "/" + total + ")...";
                    int savedBars = 0;

                    LocalDate latest = latestDates.get(sym);
                    if (latest != null && latest.isBefore(toDate)) {
                        try {
                            HourlyAggsResponse recent = massiveClient.fetchDailyBars(sym, latest.plusDays(1), toDate);
                            savedBars += insertBars(insertSql, sym, recent);
                        } catch (HttpClientErrorException.Forbidden ignored) {
                            // keep going with older check below
                        }
                    }

                    LocalDate earliest = earliestDates.get(sym);
                    LocalDate chunkEnd = earliest != null ? earliest.minusDays(1) : toDate;
                    int emptyChunks = 0;
                    while (!chunkEnd.isBefore(minFloor)) {
                        if (stopRequested.get()) {
                            message = "Stopped";
                            syncLogService.addLog("WARN", "Indices & Sectors fetch stopped");
                            return;
                        }
                        LocalDate chunkFrom = chunkEnd.minusDays(364);
                        if (chunkFrom.isBefore(minFloor)) {
                            chunkFrom = minFloor;
                        }
                        try {
                            HourlyAggsResponse aggs = massiveClient.fetchDailyBars(sym, chunkFrom, chunkEnd);
                            int inserted = insertBars(insertSql, sym, aggs);
                            savedBars += inserted;
                            if (inserted == 0) {
                                emptyChunks++;
                                if (emptyChunks >= 2) break;
                            } else {
                                emptyChunks = 0;
                            }
                        } catch (HttpClientErrorException.Forbidden e) {
                            syncLogService.addLog("INFO", sym + ": reached Massive historical limit at " + chunkFrom);
                            break;
                        }
                        chunkEnd = chunkFrom.minusDays(1);
                    }

                    completed++;
                    message = completed + "/" + total + " (" + sym + " fetched)";
                    syncLogService.addLog("OK", sym + " (" + completed + "/" + total + "): +" + savedBars + " daily bars synced");
                }
                screenerService.invalidateCache();
                message = "Complete (14/14 ETFs)";
                syncLogService.addLog("OK", "Indices & Sectors Max Daily History complete");
            } catch (Exception e) {
                if (stopRequested.get()) {
                    message = "Stopped";
                } else {
                    log.error("Indices & Sectors fetch failed", e);
                    message = "Error: " + (e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName());
                    syncLogService.addLog("ERROR", "Indices & Sectors fetch failed: " + message);
                }
            } finally {
                activeThread = null;
                running.set(false);
            }
        });
        return true;
    }

    public boolean startNewFillAsync() {
        if (!massiveClient.isConfigured()) {
            throw new IllegalStateException("MASSIVE_API_KEY is missing in .env");
        }
        if (!running.compareAndSet(false, true)) {
            return false;
        }
        stopRequested.set(false);
        completed = 0;
        total = SYMBOLS.size();
        message = "Starting Indices & Sectors New Fill...";
        syncLogService.addLog("INFO", "Started Indices & Sectors New Fill");
        CompletableFuture.runAsync(() -> {
            activeThread = Thread.currentThread();
            try {
                runNewFillInternal(() -> false);
            } catch (Exception e) {
                if (stopRequested.get()) {
                    message = "Stopped";
                } else {
                    log.error("Indices & Sectors new fill failed", e);
                    message = "Error: " + (e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName());
                    syncLogService.addLog("ERROR", "Indices & Sectors new fill failed: " + message);
                }
            } finally {
                activeThread = null;
                running.set(false);
            }
        });
        return true;
    }

    public void runNewFillInternal(BooleanSupplier externalStopCheck) {
        LocalDate toDate = calendarService.previousTradingDay(calendarService.todayEt());
        String placeholders = SYMBOLS.stream().map(s -> "?").collect(Collectors.joining(","));
        Map<String, LocalDate> latestDates = new HashMap<>();
        jdbcTemplate.query(
            "SELECT symbol, MAX(trade_date) AS max_d FROM daily_bar WHERE symbol IN (" + placeholders + ") GROUP BY symbol",
            rs -> {
                Date maxD = rs.getDate("max_d");
                if (maxD != null) latestDates.put(rs.getString("symbol"), maxD.toLocalDate());
            },
            SYMBOLS.toArray()
        );
        String insertSql = """
            INSERT INTO daily_bar (symbol, trade_date, open, high, low, close, volume)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (symbol, trade_date) DO NOTHING
            """;
        completed = 0;
        total = SYMBOLS.size();
        int totalInserted = 0;
        for (String sym : SYMBOLS) {
            if (stopRequested.get() || (externalStopCheck != null && externalStopCheck.getAsBoolean())) {
                message = "Stopped";
                return;
            }
            LocalDate latest = latestDates.get(sym);
            if (latest != null && latest.isBefore(toDate)) {
                message = "Updating " + sym + "...";
                HourlyAggsResponse recent = massiveClient.fetchDailyBars(sym, latest.plusDays(1), toDate);
                totalInserted += insertBars(insertSql, sym, recent);
            }
            completed++;
        }
        message = "Up to date (+" + totalInserted + " bars)";
        syncLogService.addLog("OK", "Indices & Sectors New Fill complete (+" + totalInserted + " bars)");
    }

    public void stopFetch() {
        stopRequested.set(true);
        Thread t = activeThread;
        if (t != null) {
            t.interrupt();
        }
    }

    private int insertBars(String sql, String sym, HourlyAggsResponse aggs) {
        if (aggs == null || aggs.results() == null || aggs.results().isEmpty()) {
            return 0;
        }
        List<HourlyAggBar> valid = aggs.results().stream()
            .filter(r -> r != null && r.t() > 0)
            .toList();
        if (valid.isEmpty()) {
            return 0;
        }
        jdbcTemplate.batchUpdate(sql, valid, 500, (ps, bar) -> {
            LocalDate d = Instant.ofEpochMilli(bar.t()).atZone(ZoneOffset.UTC).toLocalDate();
            ps.setString(1, sym);
            ps.setDate(2, Date.valueOf(d));
            ps.setDouble(3, bar.o());
            ps.setDouble(4, bar.h());
            ps.setDouble(5, bar.l());
            ps.setDouble(6, bar.c());
            ps.setDouble(7, bar.v());
        });
        return valid.size();
    }
}
