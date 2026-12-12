package josef.stockscreener.service;

import josef.stockscreener.dto.ChartDtos.AllStocksFetchStatusDto;
import josef.stockscreener.dto.ChartDtos.BatchFetchStatusDto;
import josef.stockscreener.dto.ChartDtos.HourlyBarDto;
import josef.stockscreener.model.ChartBarCache;
import josef.stockscreener.model.Ticker;
import josef.stockscreener.repository.ChartBarCacheRepository;
import josef.stockscreener.repository.DailyBarRepository;
import josef.stockscreener.repository.HourlyBarRepository;
import josef.stockscreener.repository.TickerRepository;
import josef.stockscreener.service.MassiveClient.HourlyAggBar;
import josef.stockscreener.service.MassiveClient.HourlyAggsResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

@Service
@RequiredArgsConstructor
@Slf4j
public class ChartFetchService {

    private record CachedDailyBars(LocalDate asOfDate, List<HourlyBarDto> bars) {
    }

    public record DailyFetchResult(String source, List<HourlyBarDto> bars) {
    }

    private final MassiveClient massiveClient;
    private final TickerRepository tickerRepository;
    private final DailyBarRepository dailyBarRepository;
    private final HourlyBarRepository hourlyBarRepository;
    private final ChartBarCacheRepository chartBarCacheRepository;
    private final ScreenerService screenerService;
    private final JdbcTemplate jdbcTemplate;
    private final MarketCalendarService calendarService;
    private final SyncLogService syncLogService;

    private final ConcurrentHashMap<String, CachedDailyBars> dailyChartCache = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, CachedDailyBars> chart15mCache = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, CachedDailyBars> chart1mCache = new ConcurrentHashMap<>();

    private final AtomicBoolean batchRunning = new AtomicBoolean(false);
    private final AtomicBoolean batchStopRequested = new AtomicBoolean(false);
    private volatile Thread activeBatchThread;
    private volatile String batchMessage = "";
    private volatile int batchCompleted = 0;
    private volatile int batchTotal = 0;

    private final AtomicBoolean allStocksRunning = new AtomicBoolean(false);
    private final AtomicBoolean allStocksStopRequested = new AtomicBoolean(false);
    private volatile Thread activeAllStocksThread;
    private volatile String allStocksTimeframe = "H";
    private volatile String allStocksMessage = "";
    private volatile int allStocksCompleted = 0;
    private volatile int allStocksTotal = 0;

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
        LocalDate latestCompleted = calendarService.getLatestSyncedTradeDate();

        record BatchTask(String symbol, String tf) {}
        List<BatchTask> tasks = new ArrayList<>();
        for (String raw : rawSymbols) {
            if (raw == null || raw.isBlank()) {
                continue;
            }
            String sym = raw.trim().toUpperCase();
            if (!isCachedForDate(dailyChartCache, sym, "D", latestCompleted)) {
                tasks.add(new BatchTask(sym, "D"));
            }
            Long maxHourly = hourlyBarRepository.findMaxBarTimeBySymbol(sym);
            boolean hasHourly = (maxHourly != null
                    && !Instant.ofEpochSecond(maxHourly).atZone(MarketCalendarService.ET_ZONE).toLocalDate().isBefore(latestCompleted))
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
        syncLogService.addLog("INFO", "Started Batch Fetch (" + batchTotal + " calls)");
        CompletableFuture.runAsync(() -> {
            activeBatchThread = Thread.currentThread();
            try {
                for (BatchTask task : tasks) {
                    if (batchStopRequested.get() || Thread.currentThread().isInterrupted()) {
                        batchMessage = "Batch fetch stopped";
                        syncLogService.addLog("WARN", "Batch Fetch stopped at " + batchCompleted + "/" + batchTotal);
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
                        syncLogService.addLog("OK", "Batch: " + task.symbol() + " (" + task.tf() + ") " + batchCompleted + "/" + batchTotal);
                    } catch (IllegalStateException interrupted) {
                        if (batchStopRequested.get() || Thread.currentThread().isInterrupted()) {
                            batchMessage = "Batch fetch stopped";
                            syncLogService.addLog("WARN", "Batch Fetch stopped at " + batchCompleted + "/" + batchTotal);
                            return;
                        }
                        log.warn("Batch fetch error for {} {}: {}", task.symbol(), task.tf(), interrupted.getMessage());
                        syncLogService.addLog("ERROR", "Batch " + task.symbol() + " (" + task.tf() + ") failed: " + interrupted.getMessage());
                    } catch (Exception e) {
                        log.warn("Batch fetch failed for {} {}: {}", task.symbol(), task.tf(), e.getMessage());
                        syncLogService.addLog("ERROR", "Batch " + task.symbol() + " (" + task.tf() + ") failed: " + e.getMessage());
                    }
                }
                if (batchStopRequested.get()) {
                    batchMessage = "Batch fetch stopped";
                    syncLogService.addLog("WARN", "Batch Fetch stopped at " + batchCompleted + "/" + batchTotal);
                } else {
                    batchMessage = String.format("Batch complete (%d/%d)", batchCompleted, batchTotal);
                    syncLogService.addLog("OK", "Batch Fetch complete (" + batchCompleted + "/" + batchTotal + ")");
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

    public AllStocksFetchStatusDto getAllStocksFetchStatus(String timeframe) {
        String tf = "D".equalsIgnoreCase(timeframe) ? "D" : "H";
        if (allStocksRunning.get()) {
            return new AllStocksFetchStatusDto(
                    true,
                    allStocksTimeframe,
                    allStocksMessage,
                    allStocksCompleted,
                    allStocksTotal,
                    massiveClient.getNextSlotEpochMs()
            );
        }
        LocalDate latestCompleted = calendarService.getLatestSyncedTradeDate();
        int totalCount = (int) tickerRepository.countByActiveTrue();
        int doneCount = 0;
        if (latestCompleted != null) {
            if ("D".equals(tf)) {
                Set<String> cached = new java.util.HashSet<>(cachedSymbolsFor("D", dailyChartCache, latestCompleted));
                for (Ticker t : tickerRepository.findByActiveTrueOrderBySymbolAsc()) {
                    if (cached.contains(t.getSymbol())) {
                        doneCount++;
                    }
                }
            } else {
                doneCount = (int) tickerRepository.countByActiveTrueAndLastHourlySyncDateGreaterThanEqual(latestCompleted);
            }
        }
        return new AllStocksFetchStatusDto(
                false,
                tf,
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

    public boolean startAllStocksFetchAsync(String timeframe) {
        if (!allStocksRunning.compareAndSet(false, true)) {
            return false;
        }
        String tf = "D".equalsIgnoreCase(timeframe) ? "D" : "H";
        String tfLabel = "D".equals(tf) ? "daily" : "hourly";
        allStocksTimeframe = tf;
        allStocksStopRequested.set(false);
        LocalDate latestCompleted = calendarService.getLatestSyncedTradeDate();
        List<Ticker> allTickers = tickerRepository.findByActiveTrueOrderBySymbolAsc();
        if (allTickers.isEmpty()) {
            allStocksCompleted = 0;
            allStocksTotal = 0;
            allStocksMessage = "No US stocks synced yet";
            allStocksRunning.set(false);
            return false;
        }

        List<String> pending = new ArrayList<>();
        if ("D".equals(tf)) {
            Set<String> cached = new java.util.HashSet<>(cachedSymbolsFor("D", dailyChartCache, latestCompleted));
            for (Ticker t : allTickers) {
                if (!cached.contains(t.getSymbol())) {
                    pending.add(t.getSymbol());
                }
            }
        } else {
            for (Ticker t : allTickers) {
                if (t.getLastHourlySyncDate() == null || t.getLastHourlySyncDate().isBefore(latestCompleted)) {
                    pending.add(t.getSymbol());
                }
            }
        }

        allStocksTotal = allTickers.size();
        allStocksCompleted = allStocksTotal - pending.size();
        if (pending.isEmpty()) {
            allStocksMessage = "All US stocks already fetched";
            allStocksRunning.set(false);
            return true;
        }

        allStocksMessage = "Starting all US stocks fetch (" + tfLabel + ")...";
        syncLogService.addLog("INFO", "Started US Stocks Fetch (" + tfLabel + ", " + pending.size() + " pending, " + allStocksCompleted + "/" + allStocksTotal + " done)");
        CompletableFuture.runAsync(() -> {
            activeAllStocksThread = Thread.currentThread();
            try {
                for (String sym : pending) {
                    if (allStocksStopRequested.get() || Thread.currentThread().isInterrupted()) {
                        allStocksMessage = "All US stocks fetch stopped";
                        syncLogService.addLog("WARN", "US Stocks Fetch stopped at " + allStocksCompleted + "/" + allStocksTotal);
                        return;
                    }
                    allStocksMessage = String.format("Fetching %s (%s) (%d/%d)", sym, tf, allStocksCompleted + 1, allStocksTotal);
                    try {
                        if ("D".equals(tf)) {
                            fetchDailyChartForSymbolNow(sym);
                        } else {
                            fetchHourlyForSymbolNow(sym);
                        }
                        allStocksCompleted++;
                        syncLogService.addLog("OK", "US Stocks: " + sym + " (" + allStocksCompleted + "/" + allStocksTotal + ") " + tfLabel + " synced");
                    } catch (IllegalStateException interrupted) {
                        if (allStocksStopRequested.get() || Thread.currentThread().isInterrupted()) {
                            allStocksMessage = "All US stocks fetch stopped";
                            syncLogService.addLog("WARN", "US Stocks Fetch stopped at " + allStocksCompleted + "/" + allStocksTotal);
                            return;
                        }
                        log.warn("All US stocks fetch error for {}: {}", sym, interrupted.getMessage());
                        syncLogService.addLog("ERROR", "US Stocks " + sym + " failed: " + interrupted.getMessage());
                    } catch (Exception e) {
                        log.warn("All US stocks fetch failed for {}: {}", sym, e.getMessage());
                        syncLogService.addLog("ERROR", "US Stocks " + sym + " failed: " + e.getMessage());
                    }
                }
                if (allStocksStopRequested.get()) {
                    allStocksMessage = "All US stocks fetch stopped";
                    syncLogService.addLog("WARN", "US Stocks Fetch stopped at " + allStocksCompleted + "/" + allStocksTotal);
                } else {
                    allStocksMessage = String.format("All US stocks complete (%d/%d)", allStocksCompleted, allStocksTotal);
                    syncLogService.addLog("OK", "US Stocks Fetch complete (" + allStocksCompleted + "/" + allStocksTotal + ")");
                }
            } finally {
                Thread.interrupted();
                activeAllStocksThread = null;
                allStocksRunning.set(false);
            }
        });
        return true;
    }

    public Map<String, List<String>> getCachedTimeframeSymbols() {
        LocalDate latestCompleted = calendarService.getLatestSyncedTradeDate();
        return Map.of(
                "D", cachedSymbolsFor("D", dailyChartCache, latestCompleted),
                "15m", cachedSymbolsFor("15m", chart15mCache, latestCompleted),
                "1m", cachedSymbolsFor("1m", chart1mCache, latestCompleted)
        );
    }

    public DailyFetchResult fetchIntradayChartForSymbolNow(String symbol, int minutes) {
        if (!isKnownSymbol(symbol)) {
            return new DailyFetchResult("UNKNOWN", List.of());
        }
        LocalDate latestCompleted = calendarService.getLatestSyncedTradeDate();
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
                    .filter(r -> r != null && r.t() > 0 && calendarService.isRthBar(r.t()))
                    .sorted(Comparator.comparingLong(HourlyAggBar::t))
                    .map(r -> new HourlyBarDto(r.t() / 1000L, r.o(), r.h(), r.l(), r.c(), r.v()))
                    .toList()
                : List.of();
        if (!bars.isEmpty()) {
            putCachedBars(cache, symbol, tf, latestCompleted, bars);
        }
        return new DailyFetchResult("API", bars);
    }

    public DailyFetchResult fetchDailyChartForSymbolNow(String symbol) {
        if (!isKnownSymbol(symbol)) {
            return new DailyFetchResult("UNKNOWN", List.of());
        }
        LocalDate latestCompleted = calendarService.getLatestSyncedTradeDate();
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
        LocalDate latestCompleted = calendarService.getLatestSyncedTradeDate();
        if (isTickerHourlySyncedForDate(symbol, latestCompleted)) {
            return "DB";
        }
        Long maxBarTime = hourlyBarRepository.findMaxBarTimeBySymbol(symbol);
        if (maxBarTime != null) {
            LocalDate latestBarDate = Instant.ofEpochSecond(maxBarTime)
                    .atZone(MarketCalendarService.ET_ZONE)
                    .toLocalDate();
            if (!latestBarDate.isBefore(latestCompleted)) {
                return "DB";
            }
        }
        syncSingleTickerHourlyAndDetails(symbol, latestCompleted, true);
        return "API";
    }

    public void syncSingleTickerHourlyAndDetails(String symbol, LocalDate targetDate, boolean forceFull) {
        storeHourlyAggs(symbol, targetDate, forceFull, fetchHourlyAggs(symbol, targetDate, forceFull));
    }

    /** Network part of the hourly sync (uses one Massive call). Safe to run on a worker thread. */
    public HourlyAggsResponse fetchHourlyAggs(String symbol, LocalDate targetDate, boolean forceFull) {
        Ticker ticker = tickerRepository.findById(symbol).orElse(null);

        LocalDate fromDate = (forceFull || ticker == null || ticker.getLastHourlySyncDate() == null)
                ? targetDate.minusDays(730)
                : ticker.getLastHourlySyncDate().minusDays(2);

        return massiveClient.fetch30MinBars(symbol, fromDate, targetDate);
    }

    /** Database part of the hourly sync: stores the bars returned by {@link #fetchHourlyAggs}. */
    public void storeHourlyAggs(String symbol, LocalDate targetDate, boolean forceFull, HourlyAggsResponse aggs) {
        Ticker ticker = tickerRepository.findById(symbol).orElse(null);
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

    private boolean isKnownSymbol(String symbol) {
        if (IndicesSectorsSyncService.SYMBOLS.contains(symbol) || tickerRepository.count() == 0) {
            return true;
        }
        return tickerRepository.existsById(symbol) || dailyBarRepository.existsBySymbol(symbol);
    }

    private boolean isTickerHourlySyncedForDate(String symbol, LocalDate targetDate) {
        return tickerRepository.findById(symbol)
                .map(Ticker::getLastHourlySyncDate)
                .map(d -> !d.isBefore(targetDate))
                .orElse(false);
    }

    private List<String> cachedSymbolsFor(String tf, ConcurrentHashMap<String, CachedDailyBars> cache, LocalDate latestCompleted) {
        Set<String> out = new LinkedHashSet<>(chartBarCacheRepository.findSymbolsByTimeframeAndAsOfDateOnOrAfter(tf, latestCompleted));
        for (Map.Entry<String, CachedDailyBars> e : cache.entrySet()) {
            CachedDailyBars v = e.getValue();
            if (v != null && v.bars() != null && !v.bars().isEmpty() && !v.asOfDate().isBefore(latestCompleted)) {
                out.add(e.getKey());
            }
        }
        return new ArrayList<>(out);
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
        if (data == null || data.isBlank()) {
            return List.of();
        }
        String[] lines = data.split("\n");
        List<HourlyBarDto> out = new ArrayList<>(lines.length);
        for (String line : lines) {
            if (line.isBlank()) {
                continue;
            }
            String[] parts = line.split(",");
            if (parts.length < 6) {
                continue;
            }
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

    private List<HourlyAggBar> aggregateRthHourly(List<HourlyAggBar> bars30m) {
        List<HourlyAggBar> sorted = bars30m.stream()
                .sorted(Comparator.comparingLong(HourlyAggBar::t))
                .toList();
        Map<Long, HourlyAggBar> buckets = new LinkedHashMap<>();
        for (HourlyAggBar bar : sorted) {
            ZonedDateTime et = Instant.ofEpochMilli(bar.t()).atZone(MarketCalendarService.ET_ZONE);
            int minuteOfDay = et.getHour() * 60 + et.getMinute();
            int marketOpen = 9 * 60 + 30; // 09:30 ET
            int marketClose = calendarService.isEarlyClose(et.toLocalDate()) ? (13 * 60) : (16 * 60);
            if (minuteOfDay < marketOpen || minuteOfDay >= marketClose) {
                continue;
            }
            int bucketIdx = (minuteOfDay - marketOpen) / 60;
            int bucketStartMin = marketOpen + bucketIdx * 60;
            ZonedDateTime bucketStartEt = et.toLocalDate()
                    .atTime(bucketStartMin / 60, bucketStartMin % 60)
                    .atZone(MarketCalendarService.ET_ZONE);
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
}
