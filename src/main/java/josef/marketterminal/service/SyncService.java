package josef.marketterminal.service;

import josef.marketterminal.dto.ChartDtos.AllStocksFetchStatusDto;
import josef.marketterminal.dto.ChartDtos.ScreenerRow;
import josef.marketterminal.dto.ChartDtos.BatchFetchStatusDto;
import josef.marketterminal.dto.ChartDtos.HourlyBarDto;
import josef.marketterminal.dto.ChartDtos.SyncLogEntry;
import josef.marketterminal.dto.ChartDtos.SyncStatusDto;
import josef.marketterminal.model.ChartBarCache;
import josef.marketterminal.model.SyncLog;
import josef.marketterminal.model.SyncState;
import josef.marketterminal.model.Ticker;
import josef.marketterminal.repository.ChartBarCacheRepository;
import josef.marketterminal.repository.DailyBarRepository;
import josef.marketterminal.repository.HourlyBarRepository;
import josef.marketterminal.repository.SyncLogRepository;
import josef.marketterminal.repository.SyncStateRepository;
import josef.marketterminal.repository.TickerRepository;
import josef.marketterminal.service.MassiveClient.GroupedBar;
import josef.marketterminal.service.MassiveClient.GroupedDailyResponse;
import josef.marketterminal.service.MassiveClient.HourlyAggBar;
import josef.marketterminal.service.MassiveClient.HourlyAggsResponse;
import josef.marketterminal.service.MassiveClient.TickerItem;
import josef.marketterminal.service.MassiveClient.TickersPageResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.sql.Date;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

@Service
@RequiredArgsConstructor
@Slf4j
public class SyncService {

    private static final ZoneId ET_ZONE = ZoneId.of("America/New_York");
    private static final Set<String> TARGET_EXCHANGES = Set.of("XNAS", "XNYS", "ARCX");
    private static final Set<String> TARGET_TYPES = Set.of("CS", "ADRC");
    private static final String STATE_UNIVERSE_SYNC = "UNIVERSE_LAST_SYNC";
    private static final String STATE_SECTORS_SYNC = "SECTORS_LAST_SYNC";
    private static final String STATE_UNIVERSE_NEXT_URL = "UNIVERSE_NEXT_URL";
    private static final String STATE_UNIVERSE_PAGES = "UNIVERSE_PAGES_DONE";
    private static final String STATE_AUTO_SYNC_ENABLED = "AUTO_SYNC_ENABLED";
    private static final String STATE_SENTIMENT_AUTO_SYNC = "SENTIMENT_NEW_AUTO_SYNC";
    private static final String STATE_IS_AUTO_SYNC = "IS_NEW_AUTO_SYNC";
    private static final String HOLIDAY_PREFIX = "HOLIDAY_";

    private final MassiveClient massiveClient;
    private final NasdaqClient nasdaqClient;
    private final TickerRepository tickerRepository;
    private final DailyBarRepository dailyBarRepository;
    private final HourlyBarRepository hourlyBarRepository;
    private final ChartBarCacheRepository chartBarCacheRepository;
    private final SyncStateRepository syncStateRepository;
    private final SyncLogRepository syncLogRepository;
    private final ScreenerService screenerService;
    private final ScreenerBackupService screenerBackupService;
    private final SentimentBreadthService sentimentBreadthService;
    private final CustomIndexService customIndexService;
    private final JdbcTemplate jdbcTemplate;

    private final AtomicBoolean running = new AtomicBoolean(false);
    private final AtomicBoolean stopRequested = new AtomicBoolean(false);
    private final AtomicBoolean checkNowRequested = new AtomicBoolean(false);
    private volatile Thread activeSyncThread = null;

    private volatile String phase = "IDLE";
    private volatile String message = "Ready";
    private volatile int completed = 0;
    private volatile int total = 0;

    private static final DateTimeFormatter LOG_TIME_FMT = DateTimeFormatter.ofPattern("MM-dd HH:mm:ss");

    public List<SyncLogEntry> getLogs() {
        List<SyncLog> rows = syncLogRepository.findTop3000ByOrderByIdDesc();
        List<SyncLogEntry> result = new ArrayList<>(rows.size());
        for (int i = rows.size() - 1; i >= 0; i--) {
            SyncLog r = rows.get(i);
            result.add(new SyncLogEntry(r.getLogTime(), r.getLevel(), r.getMessage()));
        }
        return result;
    }

    public void clearLogs() {
        syncLogRepository.deleteAllInBatch();
    }

    private void addLog(String level, String text) {
        String ts = LocalDateTime.now().format(LOG_TIME_FMT);
        syncLogRepository.save(new SyncLog(null, ts, level, truncate(text, 500)));
        syncLogRepository.deleteOlderThanLatest3000();
    }

    public SyncStatusDto getStatus() {
        List<LocalDate> dates = dailyBarRepository.findDistinctTradeDatesDesc();
        LocalDate latest = dates.isEmpty() ? null : dates.getFirst();
        LocalDate todayEt = LocalDate.now(ET_ZONE);
        LocalDate latestCompletedTradingDay = previousTradingDay(todayEt);
        int missingRecentDays = 0;
        LocalDate check = latestCompletedTradingDay;
        for (int i = 0; i < 7; i++) {
            if (check.getDayOfWeek() != DayOfWeek.SATURDAY
                    && check.getDayOfWeek() != DayOfWeek.SUNDAY
                    && !isKnownHoliday(check)
                    && !dates.contains(check)) {
                missingRecentDays++;
            } else if (dates.contains(check)) {
                break;
            }
            check = check.minusDays(1);
        }
        int dailyDays = Math.max(0, Math.min(20, dates.size()) - missingRecentDays);

        int hourlyFetched = 0;
        int hourlyTotal = 0;
        if (!dates.isEmpty()) {
            List<ScreenerRow> screened = screenerService.screen(
                    1_000_000.0, 4.0, "ABOVE_10_OR_20",
                    ScreenerService.DEFAULT_EXCHANGES, ScreenerService.DEFAULT_TYPES);
            hourlyTotal = screened.size();
            for (ScreenerRow r : screened) {
                if (r.hasHourlyBars()) {
                    hourlyFetched++;
                }
            }
        }

        int universePages = syncStateRepository.findById(STATE_UNIVERSE_PAGES)
                .map(SyncState::getStateValue)
                .map(v -> {
                    try {
                        return Integer.parseInt(v);
                    } catch (NumberFormatException e) {
                        return 0;
                    }
                })
                .orElse(0);
        boolean universeSyncedToday = !needsUniverseRefresh();
        boolean sectorsSyncedToday = !needsSectorsRefresh();
        long sectorsCount = tickerRepository.countBySectorIsNotNull();
        boolean dailyUpToDate = dailyDays >= 20 && latest != null && !latest.isBefore(latestCompletedTradingDay);

        LocalDate nextDate = dailyUpToDate
                ? nextTradingDay(latestCompletedTradingDay)
                : latestCompletedTradingDay;
        long nextUnlockMs = dailyUpToDate
                ? nextDate.plusDays(1).atStartOfDay(ET_ZONE).toInstant().toEpochMilli()
                : 0L;
        boolean autoSync = isAutoSyncEnabled();

        List<LocalDate> groupedDates = getGroupedDailyDates();
        int sentimentDaysFetched = groupedDates.size();
        LocalDate maxGrouped = groupedDates.stream().max(LocalDate::compareTo).orElse(null);
        int sentimentMissingNewDays = getMissingNewTradingDates(maxGrouped).size();
        boolean sentimentAutoSync = isSentimentAutoSyncEnabled();

        return new SyncStatusDto(
                running.get(),
                phase,
                message,
                completed,
                total,
                latest,
                tickerRepository.count(),
                massiveClient.getNextSlotEpochMs(),
                dailyDays,
                20,
                hourlyFetched,
                hourlyTotal,
                universePages,
                universeSyncedToday,
                sectorsSyncedToday,
                sectorsCount,
                dailyUpToDate,
                nextDate,
                nextUnlockMs,
                autoSync,
                massiveClient.getCallsInLastMinute(),
                massiveClient.getMaxCallsPerMinute(),
                massiveClient.getNextSlotFreeEpochMs(),
                sentimentDaysFetched,
                sentimentMissingNewDays,
                sentimentAutoSync);
    }

    public void requestStop() {
        syncStateRepository.save(new SyncState(STATE_AUTO_SYNC_ENABLED, "false", Instant.now()));
        if (running.get()) {
            stopRequested.set(true);
            message = "Stopping";
            addLog("WARN", "Stop requested by user (Auto-sync disabled)");
            Thread t = activeSyncThread;
            if (t != null) {
                t.interrupt();
            }
        }
    }

    public boolean startTickersSyncAsync() {
        if (!running.compareAndSet(false, true)) {
            return false;
        }
        stopRequested.set(false);
        addLog("INFO", "Started Sync Data (stock list)");
        CompletableFuture.runAsync(() -> {
            activeSyncThread = Thread.currentThread();
            try {
                phase = "UNIVERSE";
                completed = 0;
                total = 0;
                syncUniverse();
                if (!stopRequested.get()) {
                    phase = "IDLE";
                    message = "Stock list sync complete";
                    addLog("OK", "Sync Data complete (" + tickerRepository.count() + " stocks)");
                }
            } catch (Exception e) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped";
                } else {
                    log.error("Tickers sync failed", e);
                    phase = "ERROR";
                    message = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                    addLog("ERROR", "Sync Data failed: " + message);
                }
            } finally {
                activeSyncThread = null;
                running.set(false);
            }
        });
        return true;
    }

    public boolean startSectorsSyncAsync() {
        if (!running.compareAndSet(false, true)) {
            return false;
        }
        stopRequested.set(false);
        addLog("INFO", "Started Sync Sectors (Nasdaq)");
        CompletableFuture.runAsync(() -> {
            activeSyncThread = Thread.currentThread();
            try {
                phase = "SECTORS";
                completed = 0;
                total = 0;
                message = "Fetching sectors from Nasdaq...";
                int updated = syncSectorsInternal();
                if (!stopRequested.get()) {
                    phase = "IDLE";
                    message = "Sectors sync complete (" + updated + " stocks)";
                    addLog("OK", "Sync Sectors complete (" + updated + " stocks updated)");
                }
            } catch (Exception e) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped";
                } else {
                    log.error("Sectors sync failed", e);
                    phase = "ERROR";
                    message = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                    addLog("ERROR", "Sync Sectors failed: " + message);
                }
            } finally {
                activeSyncThread = null;
                running.set(false);
            }
        });
        return true;
    }

    public boolean isSentimentAutoSyncEnabled() {
        return syncStateRepository.findById(STATE_SENTIMENT_AUTO_SYNC)
                .map(s -> "true".equalsIgnoreCase(s.getStateValue()))
                .orElse(true);
    }

    public void setSentimentAutoSyncEnabled(boolean enabled) {
        syncStateRepository.save(new SyncState(STATE_SENTIMENT_AUTO_SYNC, String.valueOf(enabled), Instant.now()));
    }

    public boolean isIndicesSectorsAutoSyncEnabled() {
        return syncStateRepository.findById(STATE_IS_AUTO_SYNC)
                .map(s -> "true".equalsIgnoreCase(s.getStateValue()))
                .orElse(true);
    }

    public void setIndicesSectorsAutoSyncEnabled(boolean enabled) {
        syncStateRepository.save(new SyncState(STATE_IS_AUTO_SYNC, String.valueOf(enabled), Instant.now()));
    }

    private List<LocalDate> getMissingNewTradingDates(LocalDate maxStoredDate) {
        if (maxStoredDate == null) return List.of();
        LocalDate latestCompleted = previousTradingDay(LocalDate.now(ET_ZONE));
        if (!maxStoredDate.isBefore(latestCompleted)) return List.of();
        List<LocalDate> missing = new ArrayList<>();
        LocalDate cursor = maxStoredDate.plusDays(1);
        while (!cursor.isAfter(latestCompleted)) {
            if (cursor.getDayOfWeek() != DayOfWeek.SATURDAY
                    && cursor.getDayOfWeek() != DayOfWeek.SUNDAY
                    && !isKnownHoliday(cursor)) {
                missing.add(cursor);
            }
            cursor = cursor.plusDays(1);
        }
        return missing;
    }

    private int countIndicesSectorsMissingNewDays() {
        String placeholders = INDICES_SECTORS_SYMBOLS.stream().map(s -> "?").collect(java.util.stream.Collectors.joining(","));
        String sql = "SELECT MAX(trade_date) AS max_d FROM daily_bar WHERE symbol IN (" + placeholders + ") GROUP BY symbol";
        List<LocalDate> maxDates = jdbcTemplate.query(
            sql,
            (rs, rowNum) -> {
                Date d = rs.getDate("max_d");
                return d != null ? d.toLocalDate() : null;
            },
            INDICES_SECTORS_SYMBOLS.toArray()
        );
        if (maxDates.size() < INDICES_SECTORS_SYMBOLS.size()) return 0;
        LocalDate minLatest = maxDates.stream()
            .filter(java.util.Objects::nonNull)
            .min(LocalDate::compareTo)
            .orElse(null);
        return getMissingNewTradingDates(minLatest).size();
    }

    public boolean startSentimentNewFillAsync() {
        if (!running.compareAndSet(false, true)) {
            return false;
        }
        stopRequested.set(false);
        addLog("INFO", "Started Sentiment New Fill");
        CompletableFuture.runAsync(() -> {
            activeSyncThread = Thread.currentThread();
            try {
                runSentimentNewFillInternal();
            } catch (Exception e) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped";
                } else {
                    log.error("Sentiment new fill failed", e);
                    phase = "ERROR";
                    message = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                    addLog("ERROR", "Sentiment new fill failed: " + message);
                }
            } finally {
                activeSyncThread = null;
                running.set(false);
            }
        });
        return true;
    }

    private void runSentimentNewFillInternal() {
        if (!massiveClient.isConfigured()) {
            throw new IllegalStateException("MASSIVE_API_KEY is missing in .env");
        }
        phase = "SENTIMENT_NEW";
        List<LocalDate> groupedDates = getGroupedDailyDates();
        LocalDate maxGrouped = groupedDates.stream().max(LocalDate::compareTo).orElse(null);
        List<LocalDate> missing = getMissingNewTradingDates(maxGrouped);
        if (missing.isEmpty()) {
            phase = "IDLE";
            message = "Sentiment is up to date";
            return;
        }
        completed = 0;
        total = missing.size();
        int newlyFetched = 0;
        message = "0/" + total + " new days fetched";
        try {
            for (LocalDate date : missing) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped (" + completed + "/" + total + " new days)";
                    return;
                }
                try {
                    GroupedDailyResponse resp = massiveClient.fetchGroupedDaily(date);
                    if (resp != null && resp.results() != null && !resp.results().isEmpty()) {
                        batchInsertDailyBars(date, resp.results());
                        newlyFetched++;
                        addLog("OK", date + ": saved " + resp.results().size() + " daily bars (Sentiment new fill)");
                    } else {
                        markHoliday(date);
                        addLog("INFO", date + ": no trading data (holiday), skipped");
                    }
                } catch (org.springframework.web.client.HttpClientErrorException.NotFound e) {
                    markHoliday(date);
                    addLog("INFO", date + ": market holiday, skipped");
                }
                completed++;
                message = completed + "/" + total + " new days fetched";
            }
            phase = "IDLE";
            message = "Sentiment new fill complete (" + newlyFetched + " days)";
            addLog("OK", "Sentiment New Fill finished (" + newlyFetched + " days)");
        } finally {
            if (newlyFetched > 0) {
                sentimentBreadthService.refreshSentimentBreadth();
                customIndexService.refreshCustomIndices();
            }
        }
    }

    public boolean startSentimentHistorySyncAsync() {
        if (!running.compareAndSet(false, true)) {
            return false;
        }
        stopRequested.set(false);
        addLog("INFO", "Started Sentiment Max History Sync");
        CompletableFuture.runAsync(() -> {
            activeSyncThread = Thread.currentThread();
            try {
                runSentimentHistorySyncInternal();
            } catch (Exception e) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped";
                } else {
                    log.error("Sentiment history sync failed", e);
                    phase = "ERROR";
                    message = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                    addLog("ERROR", "Sentiment history sync failed: " + message);
                }
            } finally {
                activeSyncThread = null;
                running.set(false);
            }
        });
        return true;
    }

    public boolean startDailySyncAsync() {
        if (!running.compareAndSet(false, true)) {
            return false;
        }
        stopRequested.set(false);
        addLog("INFO", "Started Sync Daily");
        CompletableFuture.runAsync(() -> {
            activeSyncThread = Thread.currentThread();
            try {
                runDailySyncInternal();
            } catch (Exception e) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped";
                } else {
                    log.error("Daily sync failed", e);
                    phase = "ERROR";
                    message = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                    addLog("ERROR", "Sync Daily failed: " + message);
                }
            } finally {
                activeSyncThread = null;
                running.set(false);
            }
        });
        return true;
    }

    public boolean startFullOvernightSyncAsync() {
        if (!running.compareAndSet(false, true)) {
            return false;
        }
        stopRequested.set(false);
        addLog("INFO", "Started Sync Hourly");
        CompletableFuture.runAsync(() -> {
            activeSyncThread = Thread.currentThread();
            try {
                runHourlySyncInternal(1_000_000.0, 4.0, "ABOVE_10_OR_20");
            } catch (Exception e) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped";
                } else {
                    log.error("Hourly sync failed", e);
                    phase = "ERROR";
                    message = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                    addLog("ERROR", "Sync Hourly failed: " + message);
                }
            } finally {
                activeSyncThread = null;
                running.set(false);
            }
        });
        return true;
    }

    public boolean isAutoSyncEnabled() {
        return syncStateRepository.findById(STATE_AUTO_SYNC_ENABLED)
                .map(s -> !"false".equalsIgnoreCase(s.getStateValue()))
                .orElse(true);
    }

    public void setAutoSyncEnabled(boolean enabled) {
        syncStateRepository.save(new SyncState(STATE_AUTO_SYNC_ENABLED, String.valueOf(enabled), Instant.now()));
        addLog("INFO", "Auto-sync " + (enabled ? "enabled (syncs on startup)" : "disabled"));
        if (enabled) {
            triggerAutoSyncIfNeeded("Auto-sync enabled");
        }
    }

    @EventListener(ApplicationReadyEvent.class)
    public void catchUpAutoSyncOnStartup() {
        String placeholders = INDICES_SECTORS_SYMBOLS.stream().map(s -> "?").collect(java.util.stream.Collectors.joining(","));
        jdbcTemplate.update(
            "DELETE FROM daily_bar WHERE symbol IN (" + placeholders + ") AND EXTRACT(DOW FROM trade_date) IN (0, 6)",
            INDICES_SECTORS_SYMBOLS.toArray()
        );
        syncStateRepository.save(new SyncState(STATE_AUTO_SYNC_ENABLED, "true", Instant.now()));
        triggerAutoSyncIfNeeded("Startup sync");
    }

    @Scheduled(cron = "0 0 0 * * *", zone = "America/New_York")
    public void scheduledMidnightEtSync() {
        triggerAutoSyncIfNeeded("Scheduled 00:00 ET sync");
    }

    private void triggerAutoSyncIfNeeded(String reason) {
        if (!isAutoSyncEnabled() || !massiveClient.isConfigured()) {
            return;
        }
        LocalDate latestCompleted = previousTradingDay(LocalDate.now(ET_ZONE));
        boolean dailyMissing = !dailyBarRepository.existsByTradeDate(latestCompleted)
                && !isKnownHoliday(latestCompleted);
        boolean hourlyPending = hasPendingHourlySync(latestCompleted);
        if (needsUniverseRefresh() || needsSectorsRefresh() || dailyMissing || hourlyPending) {
            startAutoSyncPipelineAsync(reason);
        }
    }

    private boolean hasPendingHourlySync(LocalDate latestTradeDate) {
        if (dailyBarRepository.findDistinctTradeDatesDesc().isEmpty()) {
            return false;
        }
        List<ScreenerRow> candidates = screenerService.screen(
                1_000_000.0, 4.0, "ABOVE_10_OR_20",
                ScreenerService.DEFAULT_EXCHANGES, ScreenerService.DEFAULT_TYPES);
        return !filterPendingHourlySync(candidates, latestTradeDate).isEmpty();
    }

    private List<ScreenerRow> filterPendingHourlySync(List<ScreenerRow> candidates, LocalDate latestTradeDate) {
        if (candidates.isEmpty()) {
            return List.of();
        }
        List<String> symbols = candidates.stream().map(ScreenerRow::symbol).toList();
        Map<String, LocalDate> syncDates = new HashMap<>();
        for (Ticker t : tickerRepository.findAllById(symbols)) {
            if (t.getLastHourlySyncDate() != null) {
                syncDates.put(t.getSymbol(), t.getLastHourlySyncDate());
            }
        }
        return candidates.stream()
                .filter(r -> {
                    LocalDate lastSync = syncDates.get(r.symbol());
                    return lastSync == null || lastSync.isBefore(latestTradeDate);
                })
                .toList();
    }

    public boolean startAutoSyncPipelineAsync(String reason) {
        if (!running.compareAndSet(false, true)) {
            return false;
        }
        stopRequested.set(false);
        checkNowRequested.set(false);
        phase = "CHECKING";
        completed = 0;
        total = 0;
        message = "Starting auto-sync...";
        addLog("INFO", "Auto-sync started (" + reason + ")");
        CompletableFuture.runAsync(() -> {
            activeSyncThread = Thread.currentThread();
            try {
                LocalDate latestCompleted = previousTradingDay(LocalDate.now(ET_ZONE));
                int existingCount = dailyBarRepository.findDistinctTradeDatesDesc().size();

                if (existingCount >= 20 && !dailyBarRepository.existsByTradeDate(latestCompleted)
                        && !isKnownHoliday(latestCompleted)) {
                    int maxAttempts = 13; // 1 initial check + 12 x 5m retries = 60 minutes
                    for (int attempt = 1; attempt <= maxAttempts; attempt++) {
                        phase = "CHECKING";
                        completed = 0;
                        total = 0;
                        message = "Checking Massive for " + latestCompleted + "...";
                        boolean available = probeLatestDailyData(latestCompleted);
                        if (stopRequested.get()) {
                            phase = "STOPPED";
                            message = "Stopped";
                            return;
                        }
                        if (available) {
                            break;
                        }
                        if (attempt < maxAttempts) {
                            phase = "WAITING_DATA";
                            message = String.format("No Massive data for %s yet, retrying in 5m (%d/%d)",
                                    latestCompleted, attempt, maxAttempts - 1);
                            addLog("WARN", "Auto-sync: Massive data not ready for " + latestCompleted
                                    + ", waiting 5 min (attempt " + attempt + "/" + (maxAttempts - 1) + ")");
                            try {
                                Thread.sleep(5 * 60_000L);
                            } catch (InterruptedException ie) {
                                if (stopRequested.get()) {
                                    Thread.currentThread().interrupt();
                                    phase = "STOPPED";
                                    message = "Stopped";
                                    return;
                                }
                                if (checkNowRequested.compareAndSet(true, false)) {
                                    Thread.interrupted();
                                    addLog("INFO", "Manual check requested, checking Massive now");
                                    continue;
                                }
                                Thread.currentThread().interrupt();
                                return;
                            }
                        }
                    }

                    if (!dailyBarRepository.existsByTradeDate(latestCompleted)) {
                        phase = "NO_NEW_DATA";
                        message = "No new Massive data for " + latestCompleted + " yet";
                        addLog("WARN", "Auto-sync: Massive has no new daily data for " + latestCompleted
                                + " after 60m retries (holiday or delayed).");
                        return;
                    }
                }

                runSyncPipelineTail(latestCompleted, "Auto-sync");
            } catch (Exception e) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped";
                } else {
                    log.error("Auto-sync failed", e);
                    phase = "ERROR";
                    message = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                    addLog("ERROR", "Auto-sync failed: " + message);
                }
            } finally {
                activeSyncThread = null;
                running.set(false);
            }
        });
        return true;
    }

    public boolean checkForNewDataAsync() {
        if (running.get()) {
            if ("WAITING_DATA".equals(phase)) {
                Thread t = activeSyncThread;
                if (t != null) {
                    checkNowRequested.set(true);
                    message = "Checking Massive now...";
                    t.interrupt();
                    return true;
                }
            }
            return false;
        }
        if (!running.compareAndSet(false, true)) {
            return false;
        }
        stopRequested.set(false);
        checkNowRequested.set(false);
        addLog("INFO", "Checking Massive for new data");
        CompletableFuture.runAsync(() -> {
            activeSyncThread = Thread.currentThread();
            try {
                LocalDate latestCompleted = previousTradingDay(LocalDate.now(ET_ZONE));
                if (dailyBarRepository.existsByTradeDate(latestCompleted)) {
                    if (!isAutoSyncEnabled() || (!needsUniverseRefresh() && !needsSectorsRefresh() && !hasPendingHourlySync(latestCompleted))) {
                        phase = "UP_TO_DATE";
                        message = "Latest date " + latestCompleted + " synced";
                        addLog("OK", "Latest date " + latestCompleted + " synced");
                        return;
                    }
                } else {
                    phase = "CHECKING";
                    completed = 0;
                    total = 0;
                    message = "Checking Massive for " + latestCompleted + "...";
                    boolean available = probeLatestDailyData(latestCompleted);
                    if (stopRequested.get()) {
                        phase = "STOPPED";
                        message = "Stopped";
                        return;
                    }
                    if (!available) {
                        phase = "NO_NEW_DATA";
                        message = "No new Massive data for " + latestCompleted + " yet";
                        addLog("WARN", "No new Massive data for " + latestCompleted + " yet");
                        return;
                    }
                    if (!isAutoSyncEnabled()) {
                        phase = "UP_TO_DATE";
                        message = "Synced " + latestCompleted;
                        addLog("OK", "Synced daily data for " + latestCompleted);
                        return;
                    }
                }

                runSyncPipelineTail(latestCompleted, "Check & sync");
            } catch (Exception e) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped";
                } else {
                    log.error("Check for new data failed", e);
                    phase = "ERROR";
                    message = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                    addLog("ERROR", "Check failed: " + message);
                }
            } finally {
                activeSyncThread = null;
                running.set(false);
            }
        });
        return true;
    }

    private void runSyncPipelineTail(LocalDate latestCompleted, String logLabel) {
        if (needsUniverseRefresh()) {
            phase = "UNIVERSE";
            completed = 0;
            total = 0;
            syncUniverse();
            if (stopRequested.get()) {
                phase = "STOPPED";
                message = "Stopped";
                return;
            }
            addLog("OK", logLabel + ": stock list complete (" + tickerRepository.count() + " stocks)");
        } else if (needsSectorsRefresh()) {
            phase = "SECTORS";
            completed = 0;
            total = 0;
            message = "Fetching sectors from Nasdaq...";
            try {
                int updated = syncSectorsInternal();
                addLog("OK", logLabel + ": updated sector & industry for " + updated + " stocks from Nasdaq");
            } catch (Exception e) {
                log.warn("Nasdaq sector sync failed", e);
                addLog("WARN", logLabel + ": Nasdaq sector sync skipped: "
                        + (e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName()));
            }
        }

        runDailySyncInternal();
        if (stopRequested.get()) {
            return;
        }

        if (!dailyBarRepository.existsByTradeDate(latestCompleted)) {
            phase = "NO_NEW_DATA";
            message = "No new Massive data for " + latestCompleted + " yet";
            addLog("WARN", logLabel + ": Massive has no new daily data for " + latestCompleted
                    + " yet. Skipping hourly sync.");
            return;
        }

        runHourlySyncInternal(1_000_000.0, 4.0, "ABOVE_10_OR_20");
        if (!stopRequested.get()) {
            addLog("OK", logLabel + " finished");
            if (isSentimentAutoSyncEnabled()) {
                List<LocalDate> grouped = getGroupedDailyDates();
                LocalDate maxGrouped = grouped.stream().max(LocalDate::compareTo).orElse(null);
                if (!getMissingNewTradingDates(maxGrouped).isEmpty()) {
                    addLog("INFO", "Post-auto-sync: catching up Sentiment new days");
                    runSentimentNewFillInternal();
                }
            }
            if (!stopRequested.get() && isIndicesSectorsAutoSyncEnabled() && countIndicesSectorsMissingNewDays() > 0) {
                addLog("INFO", "Post-auto-sync: catching up Indices & Sectors new days");
                runIndicesSectorsNewFillInternal();
            }
        }
    }

    private boolean probeLatestDailyData(LocalDate targetDate) {
        if (!massiveClient.isConfigured()) {
            throw new IllegalStateException("MASSIVE_API_KEY is missing in .env");
        }
        if (dailyBarRepository.existsByTradeDate(targetDate)) {
            return true;
        }
        try {
            GroupedDailyResponse resp = massiveClient.fetchGroupedDaily(targetDate);
            if (resp != null && resp.results() != null && !resp.results().isEmpty()) {
                batchInsertDailyBars(targetDate, resp.results());
                sentimentBreadthService.refreshSentimentBreadth();
        customIndexService.refreshCustomIndices();
                addLog("OK", targetDate + ": saved " + resp.results().size() + " daily bars");
                return true;
            }
        } catch (org.springframework.web.client.HttpClientErrorException.NotFound e) {
            log.info("Massive data not yet available for {}", targetDate);
        }
        return false;
    }

    private record CachedDailyBars(LocalDate asOfDate, List<HourlyBarDto> bars) {
    }

    private final ConcurrentHashMap<String, CachedDailyBars> dailyChartCache = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, CachedDailyBars> chart15mCache = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, CachedDailyBars> chart1mCache = new ConcurrentHashMap<>();

    private final AtomicBoolean batchRunning = new AtomicBoolean(false);
    private final AtomicBoolean batchStopRequested = new AtomicBoolean(false);
    private volatile Thread activeBatchThread;
    private volatile String batchMessage = "";
    private volatile int batchCompleted = 0;
    private volatile int batchTotal = 0;

    public BatchFetchStatusDto getBatchFetchStatus() {
        return new BatchFetchStatusDto(
                batchRunning.get(),
                batchMessage,
                batchCompleted,
                batchTotal,
                massiveClient.getNextSlotEpochMs(),
                getCachedTimeframeSymbols()
        );
    }

    public void stopBatchFetch() {
        batchStopRequested.set(true);
        Thread t = activeBatchThread;
        if (t != null) {
            t.interrupt();
        }
    }

    public boolean startBatchFetchAsync(List<String> rawSymbols) {
        if (rawSymbols == null || rawSymbols.isEmpty()) {
            return false;
        }
        if (!batchRunning.compareAndSet(false, true)) {
            return false;
        }
        batchStopRequested.set(false);
        LocalDate latestCompleted = getLatestSyncedTradeDate();

        record BatchTask(String symbol, String tf) {}
        List<BatchTask> tasks = new ArrayList<>();
        for (String raw : rawSymbols) {
            if (raw == null || raw.isBlank()) continue;
            String sym = raw.trim().toUpperCase();
            if (!isCachedForDate(dailyChartCache, sym, "D", latestCompleted)) {
                tasks.add(new BatchTask(sym, "D"));
            }
            Long maxHourly = hourlyBarRepository.findMaxBarTimeBySymbol(sym);
            boolean hasHourly = (maxHourly != null
                    && !Instant.ofEpochSecond(maxHourly).atZone(ET_ZONE).toLocalDate().isBefore(latestCompleted))
                    || isTickerHourlySyncedForDate(sym, latestCompleted);
            if (!hasHourly) {
                tasks.add(new BatchTask(sym, "H"));
            }
            if (!isCachedForDate(chart15mCache, sym, "15m", latestCompleted)) {
                tasks.add(new BatchTask(sym, "15m"));
            }
            if (!isCachedForDate(chart1mCache, sym, "1m", latestCompleted)) {
                tasks.add(new BatchTask(sym, "1m"));
            }
        }

        batchCompleted = 0;
        batchTotal = tasks.size();
        if (tasks.isEmpty()) {
            batchMessage = "All timeframes already fetched";
            batchRunning.set(false);
            return true;
        }

        batchMessage = "Starting batch fetch...";
        addLog("INFO", "Started Batch Fetch (" + batchTotal + " calls)");
        CompletableFuture.runAsync(() -> {
            activeBatchThread = Thread.currentThread();
            try {
                for (BatchTask task : tasks) {
                    if (batchStopRequested.get() || Thread.currentThread().isInterrupted()) {
                        batchMessage = "Batch fetch stopped";
                        addLog("WARN", "Batch Fetch stopped at " + batchCompleted + "/" + batchTotal);
                        return;
                    }
                    batchMessage = String.format("Fetching %s (%s) %d/%d",
                            task.symbol(), task.tf(), batchCompleted + 1, batchTotal);
                    try {
                        switch (task.tf()) {
                            case "D" -> fetchDailyChartForSymbolNow(task.symbol());
                            case "H" -> fetchHourlyForSymbolNow(task.symbol());
                            case "15m" -> fetchIntradayChartForSymbolNow(task.symbol(), 15);
                            case "1m" -> fetchIntradayChartForSymbolNow(task.symbol(), 1);
                            default -> {}
                        }
                        batchCompleted++;
                        addLog("OK", "Batch: " + task.symbol() + " (" + task.tf() + ") " + batchCompleted + "/" + batchTotal);
                    } catch (IllegalStateException interrupted) {
                        if (batchStopRequested.get() || Thread.currentThread().isInterrupted()) {
                            batchMessage = "Batch fetch stopped";
                            addLog("WARN", "Batch Fetch stopped at " + batchCompleted + "/" + batchTotal);
                            return;
                        }
                        log.warn("Batch fetch error for {} {}: {}", task.symbol(), task.tf(), interrupted.getMessage());
                        addLog("ERROR", "Batch " + task.symbol() + " (" + task.tf() + ") failed: " + interrupted.getMessage());
                    } catch (Exception e) {
                        log.warn("Batch fetch failed for {} {}: {}", task.symbol(), task.tf(), e.getMessage());
                        addLog("ERROR", "Batch " + task.symbol() + " (" + task.tf() + ") failed: " + e.getMessage());
                    }
                }
                if (batchStopRequested.get()) {
                    batchMessage = "Batch fetch stopped";
                    addLog("WARN", "Batch Fetch stopped at " + batchCompleted + "/" + batchTotal);
                } else {
                    batchMessage = String.format("Batch complete (%d/%d)", batchCompleted, batchTotal);
                    addLog("OK", "Batch Fetch complete (" + batchCompleted + "/" + batchTotal + ")");
                }
            } finally {
                Thread.interrupted(); // clear interrupt flag
                activeBatchThread = null;
                batchRunning.set(false);
            }
        });
        return true;
    }

    public void clearChartCaches() {
        dailyChartCache.clear();
        chart15mCache.clear();
        chart1mCache.clear();
        screenerService.invalidateCache();
    }

    private final AtomicBoolean allStocksRunning = new AtomicBoolean(false);
    private final AtomicBoolean allStocksStopRequested = new AtomicBoolean(false);
    private volatile Thread activeAllStocksThread;
    private volatile String allStocksMessage = "";
    private volatile int allStocksCompleted = 0;
    private volatile int allStocksTotal = 0;

    public AllStocksFetchStatusDto getAllStocksFetchStatus() {
        if (allStocksRunning.get()) {
            return new AllStocksFetchStatusDto(
                    true,
                    allStocksMessage,
                    allStocksCompleted,
                    allStocksTotal,
                    massiveClient.getNextSlotEpochMs()
            );
        }
        LocalDate latestCompleted = getLatestSyncedTradeDate();
        int totalCount = (int) tickerRepository.countByActiveTrue();
        int doneCount = latestCompleted != null
                ? (int) tickerRepository.countByActiveTrueAndLastHourlySyncDateGreaterThanEqual(latestCompleted)
                : 0;
        return new AllStocksFetchStatusDto(
                false,
                allStocksMessage,
                doneCount,
                totalCount,
                massiveClient.getNextSlotEpochMs()
        );
    }

    public void stopAllStocksFetch() {
        allStocksStopRequested.set(true);
        Thread t = activeAllStocksThread;
        if (t != null) {
            t.interrupt();
        }
    }

    public boolean startAllStocksFetchAsync() {
        if (!allStocksRunning.compareAndSet(false, true)) {
            return false;
        }
        allStocksStopRequested.set(false);
        LocalDate latestCompleted = getLatestSyncedTradeDate();
        List<Ticker> allTickers = tickerRepository.findByActiveTrueOrderBySymbolAsc();
        if (allTickers.isEmpty()) {
            allStocksCompleted = 0;
            allStocksTotal = 0;
            allStocksMessage = "No US stocks synced yet";
            allStocksRunning.set(false);
            return false;
        }

        List<String> pending = new ArrayList<>();
        for (Ticker t : allTickers) {
            if (t.getLastHourlySyncDate() == null || t.getLastHourlySyncDate().isBefore(latestCompleted)) {
                pending.add(t.getSymbol());
            }
        }

        allStocksTotal = allTickers.size();
        allStocksCompleted = allStocksTotal - pending.size();
        if (pending.isEmpty()) {
            allStocksMessage = "All US stocks already fetched";
            allStocksRunning.set(false);
            return true;
        }

        allStocksMessage = "Starting all US stocks fetch...";
        addLog("INFO", "Started US Stocks Fetch (" + pending.size() + " pending, " + allStocksCompleted + "/" + allStocksTotal + " done)");
        CompletableFuture.runAsync(() -> {
            activeAllStocksThread = Thread.currentThread();
            try {
                for (String sym : pending) {
                    if (allStocksStopRequested.get() || Thread.currentThread().isInterrupted()) {
                        allStocksMessage = "All US stocks fetch stopped";
                        addLog("WARN", "US Stocks Fetch stopped at " + allStocksCompleted + "/" + allStocksTotal);
                        return;
                    }
                    allStocksMessage = String.format("Fetching %s (%d/%d)", sym, allStocksCompleted + 1, allStocksTotal);
                    try {
                        fetchHourlyForSymbolNow(sym);
                        allStocksCompleted++;
                        addLog("OK", "US Stocks: " + sym + " (" + allStocksCompleted + "/" + allStocksTotal + ") hourly synced");
                    } catch (IllegalStateException interrupted) {
                        if (allStocksStopRequested.get() || Thread.currentThread().isInterrupted()) {
                            allStocksMessage = "All US stocks fetch stopped";
                            addLog("WARN", "US Stocks Fetch stopped at " + allStocksCompleted + "/" + allStocksTotal);
                            return;
                        }
                        log.warn("All US stocks fetch error for {}: {}", sym, interrupted.getMessage());
                        addLog("ERROR", "US Stocks " + sym + " failed: " + interrupted.getMessage());
                    } catch (Exception e) {
                        log.warn("All US stocks fetch failed for {}: {}", sym, e.getMessage());
                        addLog("ERROR", "US Stocks " + sym + " failed: " + e.getMessage());
                    }
                }
                if (allStocksStopRequested.get()) {
                    allStocksMessage = "All US stocks fetch stopped";
                    addLog("WARN", "US Stocks Fetch stopped at " + allStocksCompleted + "/" + allStocksTotal);
                } else {
                    allStocksMessage = String.format("All US stocks complete (%d/%d)", allStocksCompleted, allStocksTotal);
                    addLog("OK", "US Stocks Fetch complete (" + allStocksCompleted + "/" + allStocksTotal + ")");
                }
            } finally {
                Thread.interrupted();
                activeAllStocksThread = null;
                allStocksRunning.set(false);
            }
        });
        return true;
    }

    private static String cacheKey(String symbol, String tf) {
        return symbol + "|" + tf;
    }

    private static String serializeBars(List<HourlyBarDto> bars) {
        StringBuilder sb = new StringBuilder(bars.size() * 48);
        for (HourlyBarDto b : bars) {
            sb.append(b.time()).append(',')
              .append(b.open()).append(',')
              .append(b.high()).append(',')
              .append(b.low()).append(',')
              .append(b.close()).append(',')
              .append(b.volume()).append('\n');
        }
        return sb.toString();
    }

    private static List<HourlyBarDto> deserializeBars(String data) {
        if (data == null || data.isBlank()) return List.of();
        String[] lines = data.split("\n");
        List<HourlyBarDto> out = new ArrayList<>(lines.length);
        for (String line : lines) {
            if (line.isBlank()) continue;
            String[] parts = line.split(",");
            if (parts.length < 6) continue;
            out.add(new HourlyBarDto(
                    Long.parseLong(parts[0]),
                    Double.parseDouble(parts[1]),
                    Double.parseDouble(parts[2]),
                    Double.parseDouble(parts[3]),
                    Double.parseDouble(parts[4]),
                    Double.parseDouble(parts[5])
            ));
        }
        return out;
    }

    private CachedDailyBars getCachedBars(ConcurrentHashMap<String, CachedDailyBars> cache, String sym, String tf, LocalDate latestCompleted) {
        CachedDailyBars v = cache.get(sym);
        if (v != null && v.bars() != null && !v.bars().isEmpty() && !v.asOfDate().isBefore(latestCompleted)) {
            return v;
        }
        ChartBarCache dbEntry = chartBarCacheRepository.findById(cacheKey(sym, tf)).orElse(null);
        if (dbEntry != null && !dbEntry.getAsOfDate().isBefore(latestCompleted)) {
            List<HourlyBarDto> bars = deserializeBars(dbEntry.getBarsData());
            if (!bars.isEmpty()) {
                CachedDailyBars loaded = new CachedDailyBars(dbEntry.getAsOfDate(), bars);
                cache.put(sym, loaded);
                return loaded;
            }
        }
        return null;
    }

    private void putCachedBars(ConcurrentHashMap<String, CachedDailyBars> cache, String sym, String tf, LocalDate asOfDate, List<HourlyBarDto> bars) {
        cache.put(sym, new CachedDailyBars(asOfDate, bars));
        chartBarCacheRepository.save(new ChartBarCache(cacheKey(sym, tf), sym, tf, asOfDate, serializeBars(bars)));
    }

    private boolean isCachedForDate(ConcurrentHashMap<String, CachedDailyBars> cache, String sym, String tf, LocalDate latestCompleted) {
        return getCachedBars(cache, sym, tf, latestCompleted) != null;
    }

    public record DailyFetchResult(String source, List<HourlyBarDto> bars) {
    }

    public Map<String, List<String>> getCachedTimeframeSymbols() {
        LocalDate latestCompleted = getLatestSyncedTradeDate();
        return Map.of(
                "D", cachedSymbolsFor("D", dailyChartCache, latestCompleted),
                "15m", cachedSymbolsFor("15m", chart15mCache, latestCompleted),
                "1m", cachedSymbolsFor("1m", chart1mCache, latestCompleted)
        );
    }

    private List<String> cachedSymbolsFor(String tf, ConcurrentHashMap<String, CachedDailyBars> cache, LocalDate latestCompleted) {
        Set<String> out = new java.util.LinkedHashSet<>(chartBarCacheRepository.findSymbolsByTimeframeAndAsOfDateOnOrAfter(tf, latestCompleted));
        for (Map.Entry<String, CachedDailyBars> e : cache.entrySet()) {
            CachedDailyBars v = e.getValue();
            if (v != null && v.bars() != null && !v.bars().isEmpty() && !v.asOfDate().isBefore(latestCompleted)) {
                out.add(e.getKey());
            }
        }
        return new ArrayList<>(out);
    }

    private boolean isKnownSymbol(String symbol) {
        if (INDICES_SECTORS_SYMBOLS.contains(symbol) || tickerRepository.count() == 0) {
            return true;
        }
        return tickerRepository.existsById(symbol) || dailyBarRepository.existsBySymbol(symbol);
    }

    public DailyFetchResult fetchIntradayChartForSymbolNow(String symbol, int minutes) {
        if (!isKnownSymbol(symbol)) {
            return new DailyFetchResult("UNKNOWN", List.of());
        }
        LocalDate latestCompleted = getLatestSyncedTradeDate();
        String tf = (minutes == 15) ? "15m" : "1m";
        ConcurrentHashMap<String, CachedDailyBars> cache = (minutes == 15) ? chart15mCache : chart1mCache;
        CachedDailyBars cached = getCachedBars(cache, symbol, tf, latestCompleted);
        if (cached != null) {
            return new DailyFetchResult("DB", cached.bars());
        }
        if (!massiveClient.isConfigured()) {
            return new DailyFetchResult("DB", List.of());
        }
        LocalDate fromDate = latestCompleted.minusDays(minutes == 15 ? 180 : 14);
        HourlyAggsResponse aggs = (minutes == 15)
                ? massiveClient.fetch15MinBars(symbol, fromDate, latestCompleted)
                : massiveClient.fetch1MinBars(symbol, fromDate, latestCompleted);

        List<HourlyBarDto> bars = (aggs != null && aggs.results() != null)
                ? aggs.results().stream()
                    .filter(r -> r != null && r.t() > 0 && isRthBar(r.t()))
                    .sorted(Comparator.comparingLong(HourlyAggBar::t))
                    .map(r -> new HourlyBarDto(r.t() / 1000L, r.o(), r.h(), r.l(), r.c(), r.v()))
                    .toList()
                : List.of();
        if (!bars.isEmpty()) {
            putCachedBars(cache, symbol, tf, latestCompleted, bars);
        }
        return new DailyFetchResult("API", bars);
    }

    private boolean isRthBar(long epochMs) {
        ZonedDateTime et = Instant.ofEpochMilli(epochMs).atZone(ET_ZONE);
        int minuteOfDay = et.getHour() * 60 + et.getMinute();
        int closeMinute = isEarlyClose(et.toLocalDate()) ? (13 * 60) : (16 * 60);
        return minuteOfDay >= (9 * 60 + 30) && minuteOfDay < closeMinute;
    }

    private static final List<String> INDICES_SECTORS_SYMBOLS = List.of(
        "SPY", "QQQ", "IWM",
        "XLK", "XLC", "XLV", "XLY", "XLP", "XLF", "XLRE", "XLE", "XLB", "XLU", "XLI"
    );

    private final AtomicBoolean indicesSectorsRunning = new AtomicBoolean(false);
    private final AtomicBoolean indicesSectorsStopRequested = new AtomicBoolean(false);
    private volatile Thread indicesSectorsThread = null;
    private volatile int indicesSectorsCompleted = 0;
    private volatile int indicesSectorsTotal = INDICES_SECTORS_SYMBOLS.size();
    private volatile String indicesSectorsMessage = "Ready";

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

    public IndicesSectorsFetchStatusDto getIndicesSectorsFetchStatus() {
        int[] stats = countIndicesSectorsStats();
        int ready = stats[0];
        int minDays = stats[1];
        int missingNewDays = countIndicesSectorsMissingNewDays();
        return new IndicesSectorsFetchStatusDto(
            indicesSectorsRunning.get(),
            indicesSectorsCompleted,
            INDICES_SECTORS_SYMBOLS.size(),
            ready,
            minDays,
            missingNewDays,
            isIndicesSectorsAutoSyncEnabled(),
            indicesSectorsMessage,
            massiveClient.getCallsInLastMinute(),
            massiveClient.getMaxCallsPerMinute(),
            massiveClient.getNextSlotFreeEpochMs()
        );
    }

    private int[] countIndicesSectorsStats() {
        String placeholders = INDICES_SECTORS_SYMBOLS.stream().map(s -> "?").collect(java.util.stream.Collectors.joining(","));
        String sql = "SELECT symbol, COUNT(*) AS cnt FROM daily_bar WHERE symbol IN (" + placeholders + ") GROUP BY symbol";
        List<Integer> counts = jdbcTemplate.query(
            sql,
            (rs, rowNum) -> rs.getInt("cnt"),
            INDICES_SECTORS_SYMBOLS.toArray()
        );
        int ready = 0;
        int minDays = counts.size() < INDICES_SECTORS_SYMBOLS.size() ? 0 : Integer.MAX_VALUE;
        for (int c : counts) {
            if (c > 0) ready++;
            if (counts.size() >= INDICES_SECTORS_SYMBOLS.size()) {
                minDays = Math.min(minDays, c);
            }
        }
        if (minDays == Integer.MAX_VALUE) minDays = 0;
        return new int[] { ready, minDays };
    }

    public boolean startIndicesSectorsFetchAsync() {
        if (!massiveClient.isConfigured()) {
            throw new IllegalStateException("MASSIVE_API_KEY is missing in .env");
        }
        if (!indicesSectorsRunning.compareAndSet(false, true)) {
            return false;
        }
        indicesSectorsStopRequested.set(false);
        indicesSectorsCompleted = 0;
        indicesSectorsTotal = INDICES_SECTORS_SYMBOLS.size();
        indicesSectorsMessage = "Starting Max Indices & Sectors fetch...";
        addLog("INFO", "Started Indices & Sectors Max Daily History fetch (14 ETFs)");

        CompletableFuture.runAsync(() -> {
            indicesSectorsThread = Thread.currentThread();
            try {
                LocalDate todayEt = LocalDate.now(ET_ZONE);
                LocalDate toDate = previousTradingDay(todayEt);
                LocalDate minFloor = LocalDate.of(1990, 1, 1);

                String placeholders = INDICES_SECTORS_SYMBOLS.stream().map(s -> "?").collect(java.util.stream.Collectors.joining(","));
                java.util.Map<String, LocalDate> earliestDates = new java.util.HashMap<>();
                java.util.Map<String, LocalDate> latestDates = new java.util.HashMap<>();
                jdbcTemplate.query(
                    "SELECT symbol, MIN(trade_date) AS min_d, MAX(trade_date) AS max_d FROM daily_bar WHERE symbol IN (" + placeholders + ") GROUP BY symbol",
                    (rs) -> {
                        Date minD = rs.getDate("min_d");
                        Date maxD = rs.getDate("max_d");
                        if (minD != null) earliestDates.put(rs.getString("symbol"), minD.toLocalDate());
                        if (maxD != null) latestDates.put(rs.getString("symbol"), maxD.toLocalDate());
                    },
                    INDICES_SECTORS_SYMBOLS.toArray()
                );

                String insertSql = """
                    INSERT INTO daily_bar (symbol, trade_date, open, high, low, close, volume)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT (symbol, trade_date) DO NOTHING
                    """;

                for (String sym : INDICES_SECTORS_SYMBOLS) {
                    if (indicesSectorsStopRequested.get()) {
                        indicesSectorsMessage = "Stopped";
                        addLog("WARN", "Indices & Sectors fetch stopped");
                        return;
                    }
                    indicesSectorsMessage = "Fetching " + sym + " (" + indicesSectorsCompleted + "/" + indicesSectorsTotal + ")...";
                    int savedBars = 0;

                    LocalDate latest = latestDates.get(sym);
                    if (latest != null && latest.isBefore(toDate)) {
                        try {
                            HourlyAggsResponse recent = massiveClient.fetchDailyBars(sym, latest.plusDays(1), toDate);
                            savedBars += insertIndicesSectorsBars(insertSql, sym, recent);
                        } catch (org.springframework.web.client.HttpClientErrorException.Forbidden ignored) {
                            // keep going with older check below
                        }
                    }

                    LocalDate earliest = earliestDates.get(sym);
                    LocalDate chunkEnd = earliest != null ? earliest.minusDays(1) : toDate;
                    int emptyChunks = 0;
                    while (!chunkEnd.isBefore(minFloor)) {
                        if (indicesSectorsStopRequested.get()) {
                            indicesSectorsMessage = "Stopped";
                            addLog("WARN", "Indices & Sectors fetch stopped");
                            return;
                        }
                        LocalDate chunkFrom = chunkEnd.minusDays(364);
                        if (chunkFrom.isBefore(minFloor)) chunkFrom = minFloor;
                        try {
                            HourlyAggsResponse aggs = massiveClient.fetchDailyBars(sym, chunkFrom, chunkEnd);
                            int inserted = insertIndicesSectorsBars(insertSql, sym, aggs);
                            savedBars += inserted;
                            if (inserted == 0) {
                                emptyChunks++;
                                if (emptyChunks >= 2) break;
                            } else {
                                emptyChunks = 0;
                            }
                        } catch (org.springframework.web.client.HttpClientErrorException.Forbidden e) {
                            addLog("INFO", sym + ": reached Massive historical limit at " + chunkFrom);
                            break;
                        }
                        chunkEnd = chunkFrom.minusDays(1);
                    }

                    indicesSectorsCompleted++;
                    indicesSectorsMessage = indicesSectorsCompleted + "/" + indicesSectorsTotal + " (" + sym + " fetched)";
                    addLog("OK", sym + " (" + indicesSectorsCompleted + "/" + indicesSectorsTotal + "): +" + savedBars + " daily bars synced");
                }
                screenerService.invalidateCache();
                indicesSectorsMessage = "Complete (14/14 ETFs)";
                addLog("OK", "Indices & Sectors Max Daily History complete");
            } catch (Exception e) {
                if (indicesSectorsStopRequested.get()) {
                    indicesSectorsMessage = "Stopped";
                } else {
                    log.error("Indices & Sectors fetch failed", e);
                    indicesSectorsMessage = "Error: " + (e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName());
                    addLog("ERROR", "Indices & Sectors fetch failed: " + indicesSectorsMessage);
                }
            } finally {
                indicesSectorsThread = null;
                indicesSectorsRunning.set(false);
            }
        });
        return true;
    }

    private int insertIndicesSectorsBars(String sql, String sym, HourlyAggsResponse aggs) {
        if (aggs == null || aggs.results() == null || aggs.results().isEmpty()) {
            return 0;
        }
        List<HourlyAggBar> valid = aggs.results().stream()
            .filter(r -> r != null && r.t() > 0)
            .toList();
        if (valid.isEmpty()) return 0;
        jdbcTemplate.batchUpdate(sql, valid, 500, (ps, bar) -> {
            LocalDate d = Instant.ofEpochMilli(bar.t()).atZone(java.time.ZoneOffset.UTC).toLocalDate();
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

    public boolean startIndicesSectorsNewFillAsync() {
        if (!massiveClient.isConfigured()) {
            throw new IllegalStateException("MASSIVE_API_KEY is missing in .env");
        }
        if (!indicesSectorsRunning.compareAndSet(false, true)) {
            return false;
        }
        indicesSectorsStopRequested.set(false);
        indicesSectorsCompleted = 0;
        indicesSectorsTotal = INDICES_SECTORS_SYMBOLS.size();
        indicesSectorsMessage = "Starting Indices & Sectors New Fill...";
        addLog("INFO", "Started Indices & Sectors New Fill");
        CompletableFuture.runAsync(() -> {
            indicesSectorsThread = Thread.currentThread();
            try {
                runIndicesSectorsNewFillInternal();
            } catch (Exception e) {
                if (indicesSectorsStopRequested.get()) {
                    indicesSectorsMessage = "Stopped";
                } else {
                    log.error("Indices & Sectors new fill failed", e);
                    indicesSectorsMessage = "Error: " + (e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName());
                    addLog("ERROR", "Indices & Sectors new fill failed: " + indicesSectorsMessage);
                }
            } finally {
                indicesSectorsThread = null;
                indicesSectorsRunning.set(false);
            }
        });
        return true;
    }

    private void runIndicesSectorsNewFillInternal() {
        LocalDate toDate = previousTradingDay(LocalDate.now(ET_ZONE));
        String placeholders = INDICES_SECTORS_SYMBOLS.stream().map(s -> "?").collect(java.util.stream.Collectors.joining(","));
        java.util.Map<String, LocalDate> latestDates = new java.util.HashMap<>();
        jdbcTemplate.query(
            "SELECT symbol, MAX(trade_date) AS max_d FROM daily_bar WHERE symbol IN (" + placeholders + ") GROUP BY symbol",
            rs -> {
                Date maxD = rs.getDate("max_d");
                if (maxD != null) latestDates.put(rs.getString("symbol"), maxD.toLocalDate());
            },
            INDICES_SECTORS_SYMBOLS.toArray()
        );
        String insertSql = """
            INSERT INTO daily_bar (symbol, trade_date, open, high, low, close, volume)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (symbol, trade_date) DO NOTHING
            """;
        indicesSectorsCompleted = 0;
        indicesSectorsTotal = INDICES_SECTORS_SYMBOLS.size();
        int totalInserted = 0;
        for (String sym : INDICES_SECTORS_SYMBOLS) {
            if (indicesSectorsStopRequested.get() || stopRequested.get()) {
                indicesSectorsMessage = "Stopped";
                return;
            }
            LocalDate latest = latestDates.get(sym);
            if (latest != null && latest.isBefore(toDate)) {
                indicesSectorsMessage = "Updating " + sym + "...";
                HourlyAggsResponse recent = massiveClient.fetchDailyBars(sym, latest.plusDays(1), toDate);
                totalInserted += insertIndicesSectorsBars(insertSql, sym, recent);
            }
            indicesSectorsCompleted++;
        }
        indicesSectorsMessage = "Up to date (+" + totalInserted + " bars)";
        addLog("OK", "Indices & Sectors New Fill complete (+" + totalInserted + " bars)");
    }

    public void stopIndicesSectorsFetch() {
        indicesSectorsStopRequested.set(true);
        Thread t = indicesSectorsThread;
        if (t != null) {
            t.interrupt();
        }
    }

    public DailyFetchResult fetchDailyChartForSymbolNow(String symbol) {
        if (!isKnownSymbol(symbol)) {
            return new DailyFetchResult("UNKNOWN", List.of());
        }
        LocalDate latestCompleted = getLatestSyncedTradeDate();
        CachedDailyBars cached = getCachedBars(dailyChartCache, symbol, "D", latestCompleted);
        if (cached != null) {
            return new DailyFetchResult("DB", cached.bars());
        }
        if (!massiveClient.isConfigured()) {
            return new DailyFetchResult("DB", List.of());
        }
        LocalDate fromDate = latestCompleted.minusDays(730);
        HourlyAggsResponse aggs = massiveClient.fetchDailyBars(symbol, fromDate, latestCompleted);
        List<HourlyBarDto> bars = (aggs != null && aggs.results() != null)
                ? aggs.results().stream()
                    .filter(r -> r != null && r.t() > 0)
                    .map(r -> new HourlyBarDto(r.t() / 1000L, r.o(), r.h(), r.l(), r.c(), r.v()))
                    .toList()
                : List.of();
        if (!bars.isEmpty()) {
            putCachedBars(dailyChartCache, symbol, "D", latestCompleted, bars);
        }
        return new DailyFetchResult("API", bars);
    }

    public String fetchHourlyForSymbolNow(String symbol) {
        if (!isKnownSymbol(symbol)) {
            return "UNKNOWN";
        }
        if (!massiveClient.isConfigured()) {
            return "DB";
        }
        LocalDate latestCompleted = getLatestSyncedTradeDate();
        if (isTickerHourlySyncedForDate(symbol, latestCompleted)) {
            return "DB";
        }
        Long maxBarTime = hourlyBarRepository.findMaxBarTimeBySymbol(symbol);
        if (maxBarTime != null) {
            LocalDate latestBarDate = Instant.ofEpochSecond(maxBarTime).atZone(ET_ZONE).toLocalDate();
            if (!latestBarDate.isBefore(latestCompleted)) {
                return "DB";
            }
        }
        syncSingleTickerHourlyAndDetails(symbol, latestCompleted, true);
        return "API";
    }

    private LocalDate getLatestSyncedTradeDate() {
        LocalDate maxDate = dailyBarRepository.findMaxTradeDate();
        if (maxDate != null) {
            return maxDate;
        }
        return previousTradingDay(LocalDate.now(ET_ZONE));
    }

    private boolean isTickerHourlySyncedForDate(String symbol, LocalDate targetDate) {
        return tickerRepository.findById(symbol)
                .map(Ticker::getLastHourlySyncDate)
                .map(d -> !d.isBefore(targetDate))
                .orElse(false);
    }

    private void runDailySyncInternal() {
        if (!massiveClient.isConfigured()) {
            throw new IllegalStateException("MASSIVE_API_KEY is missing in .env");
        }

        phase = "DAILY";
        LocalDate todayEt = LocalDate.now(ET_ZONE);
        int existingCount = dailyBarRepository.findDistinctTradeDatesDesc().size();

        if (existingCount < 20) {
            int daysHave = existingCount;
            completed = daysHave;
            total = 20;
            message = String.format("%d/20 days fetched", daysHave);

            LocalDate cursor = todayEt.minusDays(1);
            for (int i = 0; i < 45 && daysHave < 20; i++) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped during daily sync";
                    return;
                }
                if (cursor.getDayOfWeek() != DayOfWeek.SATURDAY
                        && cursor.getDayOfWeek() != DayOfWeek.SUNDAY
                        && !dailyBarRepository.existsByTradeDate(cursor)
                        && !isKnownHoliday(cursor)) {
                    try {
                        GroupedDailyResponse resp = massiveClient.fetchGroupedDaily(cursor);
                        if (resp != null && resp.results() != null && !resp.results().isEmpty()) {
                            batchInsertDailyBars(cursor, resp.results());
                            daysHave++;
                            completed = daysHave;
                            message = String.format("%d/20 days fetched", daysHave);
                            addLog("OK",
                                    cursor + ": saved " + resp.results().size() + " daily bars (" + daysHave + "/20)");
                        } else {
                            markHoliday(cursor);
                            addLog("INFO", cursor + ": no trading data (holiday), skipped");
                        }
                    } catch (org.springframework.web.client.HttpClientErrorException.NotFound e) {
                        markHoliday(cursor);
                        log.info("Market holiday / no data for {}", cursor);
                        addLog("INFO", cursor + ": market holiday, skipped");
                    }
                }
                cursor = cursor.minusDays(1);
            }
        } else {
            List<LocalDate> candidates = new ArrayList<>();
            LocalDate cursor = todayEt.minusDays(1);
            for (int i = 0; i < 7; i++) {
                if (cursor.getDayOfWeek() != DayOfWeek.SATURDAY
                        && cursor.getDayOfWeek() != DayOfWeek.SUNDAY
                        && !dailyBarRepository.existsByTradeDate(cursor)) {
                    candidates.add(cursor);
                }
                cursor = cursor.minusDays(1);
            }

            completed = 0;
            total = candidates.size();
            for (LocalDate date : candidates) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped during daily sync";
                    return;
                }
                message = String.format("%d/%d days fetched", completed, total);
                try {
                    GroupedDailyResponse resp = massiveClient.fetchGroupedDaily(date);
                    if (resp != null && resp.results() != null && !resp.results().isEmpty()) {
                        batchInsertDailyBars(date, resp.results());
                        addLog("OK", date + ": saved " + resp.results().size() + " daily bars");
                    }
                } catch (org.springframework.web.client.HttpClientErrorException.NotFound e) {
                    log.info("Market holiday / no data for {}", date);
                    addLog("INFO", date + ": market holiday, skipped");
                }
                completed++;
                message = String.format("%d/%d days fetched", completed, total);
            }
        }

        sentimentBreadthService.refreshSentimentBreadth();
        customIndexService.refreshCustomIndices();
        phase = "IDLE";
        message = "Daily sync complete";
        addLog("OK", "Sync Daily finished");
    }

    private List<LocalDate> getGroupedDailyDates() {
        return jdbcTemplate.query(
            "SELECT trade_date FROM daily_bar GROUP BY trade_date HAVING COUNT(*) >= 100",
            (rs, rowNum) -> rs.getDate("trade_date").toLocalDate()
        );
    }

    private void runSentimentHistorySyncInternal() {
        if (!massiveClient.isConfigured()) {
            throw new IllegalStateException("MASSIVE_API_KEY is missing in .env");
        }
        phase = "SENTIMENT_HISTORY";
        LocalDate todayEt = LocalDate.now(ET_ZONE);
        LocalDate minFloor = LocalDate.of(1990, 1, 1);
        java.util.Set<LocalDate> groupedDates = new java.util.HashSet<>(getGroupedDailyDates());
        int daysHave = groupedDates.size();
        int newlyFetched = 0;
        completed = daysHave;
        total = 0;
        message = daysHave + " days fetched";

        try {
            LocalDate cursor = todayEt.minusDays(1);
            while (!cursor.isBefore(minFloor)) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped (" + daysHave + " days)";
                    return;
                }
                if (cursor.getDayOfWeek() != DayOfWeek.SATURDAY
                        && cursor.getDayOfWeek() != DayOfWeek.SUNDAY
                        && !groupedDates.contains(cursor)
                        && !isKnownHoliday(cursor)) {
                    try {
                        GroupedDailyResponse resp = massiveClient.fetchGroupedDaily(cursor);
                        if (resp != null && resp.results() != null && !resp.results().isEmpty()) {
                            batchInsertDailyBars(cursor, resp.results());
                            daysHave++;
                            newlyFetched++;
                            completed = daysHave;
                            message = daysHave + " days fetched (" + cursor + ")";
                            addLog("OK", cursor + ": saved " + resp.results().size() + " daily bars (" + daysHave + " days total)");
                        } else {
                            markHoliday(cursor);
                            addLog("INFO", cursor + ": no trading data (holiday), skipped");
                        }
                    } catch (org.springframework.web.client.HttpClientErrorException.NotFound e) {
                        markHoliday(cursor);
                        addLog("INFO", cursor + ": market holiday, skipped");
                    } catch (org.springframework.web.client.HttpClientErrorException.Forbidden e) {
                        addLog("WARN", "Reached Massive historical limit at " + daysHave + " days (" + cursor + ")");
                        break;
                    }
                }
                cursor = cursor.minusDays(1);
            }
            phase = "IDLE";
            message = "Sentiment sync complete (" + daysHave + " days)";
            addLog("OK", "Sentiment Max History Sync finished (" + daysHave + " days)");
        } finally {
            if (newlyFetched > 0) {
                sentimentBreadthService.refreshSentimentBreadth();
        customIndexService.refreshCustomIndices();
            }
        }
    }

    private void runHourlySyncInternal(double minDollarVol, double minAdrPct, String maFilter) {
        List<LocalDate> dates = dailyBarRepository.findDistinctTradeDatesDesc();
        if (dates.isEmpty()) {
            phase = "IDLE";
            message = "No daily bars available yet";
            return;
        }
        LocalDate latestTradeDate = dates.getFirst();
        phase = "HOURLY";
        message = "Preparing hourly sync...";

        List<ScreenerRow> candidates = screenerService.screen(
                minDollarVol,
                minAdrPct,
                maFilter,
                ScreenerService.DEFAULT_EXCHANGES,
                ScreenerService.DEFAULT_TYPES);

        List<ScreenerRow> pending = filterPendingHourlySync(candidates, latestTradeDate);

        int totalScreened = candidates.size();
        int alreadySynced = totalScreened - pending.size();
        completed = alreadySynced;
        total = totalScreened;
        addLog("INFO", pending.size() + " stocks queued for hourly sync (" + alreadySynced + "/" + totalScreened
                + " done, " + latestTradeDate + ")");

        for (ScreenerRow row : pending) {
            if (stopRequested.get()) {
                phase = "STOPPED";
                message = String.format("Stopped at %d / %d", completed, total);
                addLog("WARN", "Sync Hourly stopped at " + completed + "/" + total);
                return;
            }
            message = String.format("%d/%d (%s) fetched", completed, total, row.symbol());
            try {
                syncSingleTickerHourlyAndDetails(row.symbol(), latestTradeDate, false);
                completed++;
                addLog("OK", row.symbol() + " (" + completed + "/" + total + "): hourly bars synced");
            } catch (Exception e) {
                completed++;
                log.warn("Failed hourly sync for {}: {}", row.symbol(), e.getMessage());
                addLog("ERROR", row.symbol() + " failed: " + e.getMessage());
            }
            message = String.format("%d/%d (%s) fetched", completed, total, row.symbol());
        }

        phase = "IDLE";
        message = String.format("Hourly sync complete (%d tickers)", completed);
        addLog("OK", "Sync Hourly complete (" + completed + " stocks)");
        try {
            screenerBackupService.backupScreenerData();
            addLog("OK", "Screener backup saved (backup schema)");
        } catch (Exception e) {
            log.warn("Screener backup failed", e);
            addLog("WARN", "Screener backup failed: " + (e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName()));
        }
    }

    private void syncSingleTickerHourlyAndDetails(String symbol, LocalDate targetDate, boolean forceFull) {
        Ticker ticker = tickerRepository.findById(symbol).orElse(null);

        LocalDate fromDate = (forceFull || ticker == null || ticker.getLastHourlySyncDate() == null)
                ? targetDate.minusDays(730)
                : ticker.getLastHourlySyncDate().minusDays(2);

        HourlyAggsResponse aggs = massiveClient.fetch30MinBars(symbol, fromDate, targetDate);
        if (forceFull) {
            jdbcTemplate.update("DELETE FROM hourly_bar WHERE symbol = ?", symbol);
        }
        if (aggs != null && aggs.results() != null && !aggs.results().isEmpty()) {
            List<HourlyAggBar> rthHourly = aggregateRthHourly(aggs.results());
            if (!rthHourly.isEmpty()) {
                batchInsertHourlyBars(symbol, rthHourly);
                pruneOldHourlyBars(symbol);
            }
        }

        if (ticker != null) {
            ticker.setLastHourlySyncDate(targetDate);
            tickerRepository.save(ticker);
            screenerService.invalidateCache();
        }
    }

    private void syncUniverse() {
        String nextUrl = syncStateRepository.findById(STATE_UNIVERSE_NEXT_URL)
                .map(SyncState::getStateValue)
                .filter(v -> v != null && !v.isBlank())
                .orElse(null);
        int pages = syncStateRepository.findById(STATE_UNIVERSE_PAGES)
                .map(SyncState::getStateValue)
                .map(v -> {
                    try {
                        return Integer.parseInt(v);
                    } catch (NumberFormatException e) {
                        return 0;
                    }
                })
                .orElse(0);
        if (nextUrl == null) {
            pages = 0;
            syncStateRepository.deleteAllByIdInBatch(List.of(STATE_UNIVERSE_SYNC));
        }
        message = String.format("%d/? data", pages);

        do {
            if (stopRequested.get()) {
                return;
            }
            TickersPageResponse page = massiveClient.fetchTickersPage(nextUrl);
            if (page == null || page.results() == null) {
                break;
            }
            List<TickerItem> filtered = page.results().stream()
                    .filter(t -> t.ticker() != null
                            && t.primary_exchange() != null
                            && t.type() != null
                            && TARGET_EXCHANGES.contains(t.primary_exchange())
                            && TARGET_TYPES.contains(t.type()))
                    .toList();

            batchUpsertTickers(filtered);
            pages++;
            completed = pages;
            message = String.format("%d/? data", pages);
            addLog("OK", "Page " + pages + ": saved " + filtered.size() + " stocks");
            nextUrl = page.next_url();

            syncStateRepository.save(new SyncState(STATE_UNIVERSE_PAGES, String.valueOf(pages), Instant.now()));
            if (nextUrl != null && !nextUrl.isBlank()) {
                syncStateRepository.save(new SyncState(STATE_UNIVERSE_NEXT_URL, nextUrl, Instant.now()));
            }
        } while (nextUrl != null && !nextUrl.isBlank());

        syncStateRepository.deleteAllByIdInBatch(List.of(STATE_UNIVERSE_NEXT_URL));
        syncStateRepository.save(new SyncState(STATE_UNIVERSE_SYNC, Instant.now().toString(), Instant.now()));

        try {
            int updated = syncSectorsInternal();
            addLog("OK", "Updated sector & industry for " + updated + " stocks from Nasdaq");
        } catch (Exception e) {
            log.warn("Nasdaq sector sync failed during universe sync", e);
            addLog("WARN", "Nasdaq sector sync skipped: " + (e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName()));
        }
    }

    private int syncSectorsInternal() {
        List<NasdaqClient.StockSector> sectors = nasdaqClient.fetchAllStockSectors();
        if (sectors.isEmpty()) {
            return 0;
        }
        String sql = "UPDATE ticker SET sector = ?, industry = ?, market_cap = ? WHERE symbol = ?";
        int chunkSize = 500;
        int updatedTotal = 0;
        for (int i = 0; i < sectors.size(); i += chunkSize) {
            if (stopRequested.get()) {
                break;
            }
            List<NasdaqClient.StockSector> chunk = sectors.subList(i, Math.min(i + chunkSize, sectors.size()));
            int[][] counts = jdbcTemplate.batchUpdate(sql, chunk, chunk.size(), (ps, item) -> {
                ps.setString(1, truncate(item.sector(), 128));
                ps.setString(2, truncate(item.industry(), 256));
                ps.setObject(3, item.marketCap(), java.sql.Types.BIGINT);
                ps.setString(4, item.symbol());
            });
            for (int[] batch : counts) {
                for (int c : batch) {
                    if (c > 0) {
                        updatedTotal += c;
                    }
                }
            }
        }
        if (!stopRequested.get()) {
            syncStateRepository.save(new SyncState(STATE_SECTORS_SYNC, Instant.now().toString(), Instant.now()));
        }
        return updatedTotal;
    }

    private boolean needsUniverseRefresh() {
        if (tickerRepository.count() == 0) {
            return true;
        }
        LocalDate latestCompleted = previousTradingDay(LocalDate.now(ET_ZONE));
        return syncStateRepository.findById(STATE_UNIVERSE_SYNC)
                .map(s -> s.getUpdatedAt() == null
                        || LocalDate.ofInstant(s.getUpdatedAt(), ET_ZONE).isBefore(latestCompleted))
                .orElse(true);
    }

    private boolean needsSectorsRefresh() {
        if (tickerRepository.count() == 0) {
            return false;
        }
        if (!tickerRepository.existsBySectorIsNotNull() || !tickerRepository.existsByMarketCapIsNotNull()) {
            return true;
        }
        LocalDate latestCompleted = previousTradingDay(LocalDate.now(ET_ZONE));
        return syncStateRepository.findById(STATE_SECTORS_SYNC)
                .map(s -> s.getUpdatedAt() == null
                        || LocalDate.ofInstant(s.getUpdatedAt(), ET_ZONE).isBefore(latestCompleted))
                .orElse(false);
    }

    private void batchUpsertTickers(List<TickerItem> items) {
        if (items.isEmpty()) {
            return;
        }
        String sql = """
                INSERT INTO ticker (symbol, name, primary_exchange, type, active, details_synced)
                VALUES (?, ?, ?, ?, true, false)
                ON CONFLICT (symbol) DO UPDATE SET
                    name = EXCLUDED.name,
                    primary_exchange = EXCLUDED.primary_exchange,
                    type = EXCLUDED.type,
                    active = true
                """;
        jdbcTemplate.batchUpdate(sql, items, 500, (ps, item) -> {
            ps.setString(1, item.ticker());
            ps.setString(2, truncate(item.name(), 255));
            ps.setString(3, item.primary_exchange());
            ps.setString(4, item.type());
        });
    }

    private void batchInsertDailyBars(LocalDate date, List<GroupedBar> bars) {
        List<GroupedBar> validBars = bars.stream()
                .filter(b -> b.T() != null && !b.T().isBlank())
                .toList();
        if (validBars.isEmpty()) {
            return;
        }
        String sql = """
                INSERT INTO daily_bar (symbol, trade_date, open, high, low, close, volume)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (symbol, trade_date) DO NOTHING
                """;
        Date sqlDate = Date.valueOf(date);
        jdbcTemplate.batchUpdate(sql, validBars, 1000, (ps, bar) -> {
            ps.setString(1, truncate(bar.T(), 16));
            ps.setDate(2, sqlDate);
            ps.setDouble(3, bar.o());
            ps.setDouble(4, bar.h());
            ps.setDouble(5, bar.l());
            ps.setDouble(6, bar.c());
            ps.setDouble(7, bar.v());
        });
        screenerService.invalidateCache();
    }

    /**
     * Aggregates Massive 30-minute bars into Regular Trading Hours (09:30-16:00 ET)
     * 1-hour bars anchored at 09:30, 10:30, ..., 15:30 ET (matching TradingView).
     */
    private List<HourlyAggBar> aggregateRthHourly(List<HourlyAggBar> bars30m) {
        List<HourlyAggBar> sorted = bars30m.stream()
                .sorted(Comparator.comparingLong(HourlyAggBar::t))
                .toList();
        Map<Long, HourlyAggBar> buckets = new LinkedHashMap<>();
        for (HourlyAggBar bar : sorted) {
            ZonedDateTime et = Instant.ofEpochMilli(bar.t()).atZone(ET_ZONE);
            int minuteOfDay = et.getHour() * 60 + et.getMinute();
            int marketOpen = 9 * 60 + 30; // 09:30 ET
            int marketClose = isEarlyClose(et.toLocalDate()) ? (13 * 60) : (16 * 60);
            if (minuteOfDay < marketOpen || minuteOfDay >= marketClose) {
                continue;
            }
            int bucketIdx = (minuteOfDay - marketOpen) / 60;
            int bucketStartMin = marketOpen + bucketIdx * 60;
            ZonedDateTime bucketStartEt = et.toLocalDate()
                    .atTime(bucketStartMin / 60, bucketStartMin % 60)
                    .atZone(ET_ZONE);
            long bucketEpochMs = bucketStartEt.toInstant().toEpochMilli();

            HourlyAggBar existing = buckets.get(bucketEpochMs);
            if (existing == null) {
                buckets.put(bucketEpochMs,
                        new HourlyAggBar(bucketEpochMs, bar.o(), bar.h(), bar.l(), bar.c(), bar.v()));
            } else {
                buckets.put(bucketEpochMs, new HourlyAggBar(
                        bucketEpochMs,
                        existing.o(),
                        Math.max(existing.h(), bar.h()),
                        Math.min(existing.l(), bar.l()),
                        bar.c(),
                        existing.v() + bar.v()));
            }
        }
        return new ArrayList<>(buckets.values());
    }

    private void batchInsertHourlyBars(String symbol, List<HourlyAggBar> bars) {
        String sql = """
                INSERT INTO hourly_bar (symbol, bar_time, open, high, low, close, volume)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (symbol, bar_time) DO NOTHING
                """;
        jdbcTemplate.batchUpdate(sql, bars, 500, (ps, bar) -> {
            ps.setString(1, symbol);
            ps.setLong(2, bar.t() / 1000L);
            ps.setDouble(3, bar.o());
            ps.setDouble(4, bar.h());
            ps.setDouble(5, bar.l());
            ps.setDouble(6, bar.c());
            ps.setDouble(7, bar.v());
        });
        screenerService.invalidateCache();
    }

    private void pruneOldHourlyBars(String symbol) {
        List<Long> times = jdbcTemplate.queryForList(
                "SELECT bar_time FROM hourly_bar WHERE symbol = ? ORDER BY bar_time DESC OFFSET 4000 LIMIT 1",
                Long.class,
                symbol);
        if (!times.isEmpty()) {
            hourlyBarRepository.deleteOldBarsForSymbol(symbol, times.getFirst());
        }
    }

    private boolean isEarlyClose(LocalDate etDate) {
        int month = etDate.getMonthValue();
        int day = etDate.getDayOfMonth();
        DayOfWeek dow = etDate.getDayOfWeek();
        // Black Friday (Friday after 4th Thursday of November: Nov 23-29)
        if (month == 11 && dow == DayOfWeek.FRIDAY && day >= 23 && day <= 29) {
            return true;
        }
        // July 3 (if weekday) and Christmas Eve Dec 24 (if weekday)
        if (month == 7 && day == 3 && dow != DayOfWeek.SATURDAY && dow != DayOfWeek.SUNDAY) {
            return true;
        }
        return month == 12 && day == 24 && dow != DayOfWeek.SATURDAY && dow != DayOfWeek.SUNDAY;
    }

    private boolean isKnownHoliday(LocalDate date) {
        return syncStateRepository.existsById(HOLIDAY_PREFIX + date);
    }

    private void markHoliday(LocalDate date) {
        syncStateRepository.save(new SyncState(HOLIDAY_PREFIX + date, "1", Instant.now()));
    }

    private LocalDate previousTradingDay(LocalDate date) {
        LocalDate d = date.minusDays(1);
        while (d.getDayOfWeek() == DayOfWeek.SATURDAY || d.getDayOfWeek() == DayOfWeek.SUNDAY) {
            d = d.minusDays(1);
        }
        return d;
    }

    private LocalDate nextTradingDay(LocalDate date) {
        LocalDate d = date.plusDays(1);
        while (d.getDayOfWeek() == DayOfWeek.SATURDAY || d.getDayOfWeek() == DayOfWeek.SUNDAY) {
            d = d.plusDays(1);
        }
        return d;
    }

    private String truncate(String s, int maxLen) {
        if (s == null)
            return null;
        return s.length() <= maxLen ? s : s.substring(0, maxLen);
    }
}
