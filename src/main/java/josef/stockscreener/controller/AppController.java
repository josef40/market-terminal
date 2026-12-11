package josef.stockscreener.controller;

import josef.stockscreener.dto.ChartDtos.AllStocksFetchStatusDto;
import josef.stockscreener.dto.ChartDtos.BatchFetchRequest;
import josef.stockscreener.dto.ChartDtos.BatchFetchStatusDto;
import josef.stockscreener.dto.ChartDtos.ChartResponse;
import josef.stockscreener.dto.ChartDtos.HourlyBarDto;
import josef.stockscreener.dto.ChartDtos.ScreenerRow;
import josef.stockscreener.dto.ChartDtos.StockListRow;
import josef.stockscreener.dto.ChartDtos.SyncLogEntry;
import josef.stockscreener.dto.ChartDtos.SyncStatusDto;
import josef.stockscreener.dto.ChartDtos.WatchlistToggleResponse;
import josef.stockscreener.model.BatchFetchQueueItem;
import josef.stockscreener.model.ChartDrawing;
import josef.stockscreener.model.HourlyBar;
import josef.stockscreener.model.Ticker;
import josef.stockscreener.model.WatchlistItem;
import josef.stockscreener.model.WatchlistSection;
import josef.stockscreener.repository.BatchFetchQueueRepository;
import josef.stockscreener.repository.ChartBarCacheRepository;
import josef.stockscreener.repository.ChartDrawingRepository;
import josef.stockscreener.repository.DailyBarRepository;
import josef.stockscreener.repository.HourlyBarRepository;
import josef.stockscreener.repository.SyncStateRepository;
import josef.stockscreener.repository.TickerRepository;
import josef.stockscreener.repository.WatchlistRepository;
import josef.stockscreener.repository.WatchlistSectionRepository;
import josef.stockscreener.service.ChartFetchService;
import josef.stockscreener.service.CustomIndexService;
import josef.stockscreener.service.IndicesSectorsSyncService;
import josef.stockscreener.service.InsiderService;
import josef.stockscreener.service.ScreenerBackupService;
import josef.stockscreener.service.ScreenerService;
import josef.stockscreener.service.SyncLogService;
import josef.stockscreener.service.SyncService;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.info.BuildProperties;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
public class AppController {

    private final ScreenerService screenerService;
    private final ScreenerBackupService screenerBackupService;
    private final CustomIndexService customIndexService;
    private final InsiderService insiderService;
    private final SyncService syncService;
    private final ChartFetchService chartFetchService;
    private final IndicesSectorsSyncService indicesSectorsSyncService;
    private final SyncLogService syncLogService;
    private final DailyBarRepository dailyBarRepository;
    private final HourlyBarRepository hourlyBarRepository;
    private final TickerRepository tickerRepository;
    private final WatchlistRepository watchlistRepository;
    private final WatchlistSectionRepository watchlistSectionRepository;
    private final BatchFetchQueueRepository batchFetchQueueRepository;
    private final ChartDrawingRepository chartDrawingRepository;
    private final ChartBarCacheRepository chartBarCacheRepository;
    private final SyncStateRepository syncStateRepository;
    private final ConfigurableApplicationContext applicationContext;
    private final ObjectProvider<BuildProperties> buildPropertiesProvider;

    private static final DateTimeFormatter BUILD_TIME_FMT = DateTimeFormatter.ofPattern("MM-dd HH:mm");

    @GetMapping("/version")
    public Map<String, String> getVersion() {
        BuildProperties props = buildPropertiesProvider.getIfAvailable();
        String ver = (props != null && props.getVersion() != null)
            ? "v" + props.getVersion()
            : "v1.0.1";
        String build = (props != null && props.getTime() != null)
            ? "build " + props.getTime().atZone(ZoneId.systemDefault()).format(BUILD_TIME_FMT)
            : "dev";
        return Map.of("version", ver + "\n" + build);
    }

    @GetMapping("/screener")
    public List<ScreenerRow> getScreener(
        @RequestParam(defaultValue = "1000000") double minDollarVol,
        @RequestParam(defaultValue = "4.0") double minAdrPct,
        @RequestParam(defaultValue = "ABOVE_10_OR_20") String maFilter,
        @RequestParam(required = false) List<String> exchanges,
        @RequestParam(required = false) List<String> types
    ) {
        return screenerService.screen(minDollarVol, minAdrPct, maFilter, exchanges, types);
    }

    @GetMapping("/indices-sectors/daily")
    public Map<String, List<HourlyBarDto>> getIndicesSectorsDaily() {
        List<String> symbols = List.of(
            "SPY", "QQQ", "IWM",
            "XLK", "XLC", "XLV", "XLY", "XLP", "XLF", "XLRE", "XLE", "XLB", "XLU", "XLI"
        );
        Map<String, List<HourlyBarDto>> result = new java.util.LinkedHashMap<>();
        for (String sym : symbols) {
            result.put(sym, new java.util.ArrayList<>());
        }
        for (josef.stockscreener.model.DailyBar bar : dailyBarRepository.findBySymbolInOrderByTradeDateAsc(symbols)) {
            List<HourlyBarDto> list = result.get(bar.getSymbol());
            if (list != null) {
                long epochSec = bar.getTradeDate().atStartOfDay(java.time.ZoneOffset.UTC).toEpochSecond();
                list.add(new HourlyBarDto(epochSec, bar.getOpen(), bar.getHigh(), bar.getLow(), bar.getClose(), bar.getVolume()));
            }
        }
        result.putAll(customIndexService.getCustomIndexBars());
        return result;
    }

    @GetMapping("/custom-indices/movers")
    public Map<String, List<CustomIndexService.CustomIndexMoverRow>> getCustomIndexMovers(
            @RequestParam(defaultValue = "false") boolean dv20) {
        return customIndexService.getCustomIndexMovers(dv20);
    }

    @GetMapping("/stocks")
    public List<StockListRow> getAllStocks() {
        java.util.Set<String> watchlist = new java.util.HashSet<>();
        for (WatchlistItem item : watchlistRepository.findAll()) {
            watchlist.add(item.getSymbol());
        }
        return tickerRepository.findByActiveTrueOrderBySymbolAsc().stream()
            .map(t -> new StockListRow(
                t.getSymbol(),
                t.getName(),
                t.getPrimaryExchange(),
                t.getType(),
                watchlist.contains(t.getSymbol())
            ))
            .toList();
    }

    @GetMapping("/charts/{symbol}")
    public ChartResponse getChart(@PathVariable String symbol) {
        String sym = symbol.trim().toUpperCase(Locale.ROOT);
        Ticker ticker = tickerRepository.findById(sym).orElse(null);
        boolean inWatchlist = watchlistRepository.existsById(sym);

        List<HourlyBar> descBars = hourlyBarRepository.findBySymbolOrderByBarTimeDesc(sym, PageRequest.of(0, 4000));
        Collections.reverse(descBars);

        List<HourlyBarDto> bars = descBars.stream()
            .map(b -> new HourlyBarDto(b.getBarTime(), b.getOpen(), b.getHigh(), b.getLow(), b.getClose(), b.getVolume()))
            .toList();

        return new ChartResponse(
            sym,
            ticker != null ? ticker.getName() : sym,
            ticker != null ? ticker.getPrimaryExchange() : "",
            ticker != null ? ticker.getSector() : null,
            ticker != null ? ticker.getIndustry() : null,
            ticker != null ? ticker.getMarketCap() : null,
            inWatchlist,
            bars
        );
    }

    @GetMapping("/charts/availability")
    public Map<String, List<String>> getCachedChartAvailability() {
        return chartFetchService.getCachedTimeframeSymbols();
    }

    @GetMapping("/batch-fetch/status")
    public BatchFetchStatusDto getBatchFetchStatus() {
        return chartFetchService.getBatchFetchStatus();
    }

    @PostMapping("/batch-fetch/start")
    public ResponseEntity<Map<String, Object>> startBatchFetch(@RequestBody BatchFetchRequest req) {
        boolean started = chartFetchService.startBatchFetchAsync(req != null ? req.symbols() : List.of());
        return ResponseEntity.ok(Map.of("started", started));
    }

    @PostMapping("/batch-fetch/stop")
    public ResponseEntity<Map<String, Object>> stopBatchFetch() {
        chartFetchService.stopBatchFetch();
        return ResponseEntity.ok(Map.of("stopped", true));
    }

    @GetMapping("/all-stocks-fetch/status")
    public AllStocksFetchStatusDto getAllStocksFetchStatus() {
        return chartFetchService.getAllStocksFetchStatus();
    }

    @PostMapping("/all-stocks-fetch/start")
    public ResponseEntity<Map<String, Object>> startAllStocksFetch() {
        boolean started = chartFetchService.startAllStocksFetchAsync();
        return ResponseEntity.ok(Map.of("started", started));
    }

    @PostMapping("/all-stocks-fetch/stop")
    public ResponseEntity<Map<String, Object>> stopAllStocksFetch() {
        chartFetchService.stopAllStocksFetch();
        return ResponseEntity.ok(Map.of("stopped", true));
    }

    @PostMapping("/charts/{symbol}/fetch")
    public ResponseEntity<ChartResponse> fetchChartOnDemand(@PathVariable String symbol) {
        String sym = symbol.trim().toUpperCase(Locale.ROOT);
        String fetchSource = chartFetchService.fetchHourlyForSymbolNow(sym);
        return ResponseEntity.ok()
                .header("X-Fetch-Source", fetchSource)
                .body(getChart(sym));
    }

    @PostMapping("/charts/{symbol}/daily/fetch")
    public ResponseEntity<ChartResponse> fetchDailyChartOnDemand(@PathVariable String symbol) {
        String sym = symbol.trim().toUpperCase(Locale.ROOT);
        ChartFetchService.DailyFetchResult result = chartFetchService.fetchDailyChartForSymbolNow(sym);
        return buildOnDemandResponse(sym, result);
    }

    @PostMapping("/charts/{symbol}/15m/fetch")
    public ResponseEntity<ChartResponse> fetch15mChartOnDemand(@PathVariable String symbol) {
        String sym = symbol.trim().toUpperCase(Locale.ROOT);
        ChartFetchService.DailyFetchResult result = chartFetchService.fetchIntradayChartForSymbolNow(sym, 15);
        return buildOnDemandResponse(sym, result);
    }

    @PostMapping("/charts/{symbol}/1m/fetch")
    public ResponseEntity<ChartResponse> fetch1mChartOnDemand(@PathVariable String symbol) {
        String sym = symbol.trim().toUpperCase(Locale.ROOT);
        ChartFetchService.DailyFetchResult result = chartFetchService.fetchIntradayChartForSymbolNow(sym, 1);
        return buildOnDemandResponse(sym, result);
    }

    private ResponseEntity<ChartResponse> buildOnDemandResponse(String sym, ChartFetchService.DailyFetchResult result) {
        Ticker ticker = tickerRepository.findById(sym).orElse(null);
        boolean inWatchlist = watchlistRepository.existsById(sym);
        ChartResponse body = new ChartResponse(
                sym,
                ticker != null ? ticker.getName() : sym,
                ticker != null ? ticker.getPrimaryExchange() : "",
                ticker != null ? ticker.getSector() : null,
                ticker != null ? ticker.getIndustry() : null,
                ticker != null ? ticker.getMarketCap() : null,
                inWatchlist,
                result.bars()
        );
        return ResponseEntity.ok()
                .header("X-Fetch-Source", result.source())
                .body(body);
    }

    @GetMapping("/charts/{symbol}/drawings")
    public Map<String, String> getChartDrawings(@PathVariable String symbol) {
        String sym = symbol.trim().toUpperCase(Locale.ROOT);
        String strokesJson = chartDrawingRepository.findById(sym)
            .map(ChartDrawing::getStrokesJson)
            .orElse("[]");
        return Map.of("symbol", sym, "strokesJson", strokesJson);
    }

    @PutMapping("/charts/{symbol}/drawings")
    public ResponseEntity<Map<String, Object>> saveChartDrawings(
        @PathVariable String symbol,
        @RequestBody Map<String, String> body
    ) {
        String sym = symbol.trim().toUpperCase(Locale.ROOT);
        String strokesJson = body.getOrDefault("strokesJson", "[]");
        if (strokesJson == null || strokesJson.isBlank() || "[]".equals(strokesJson.trim())) {
            chartDrawingRepository.deleteById(sym);
        } else {
            chartDrawingRepository.save(new ChartDrawing(sym, strokesJson, Instant.now()));
        }
        return ResponseEntity.ok(Map.of("symbol", sym, "saved", true));
    }

    @GetMapping("/drawings")
    public List<Map<String, Object>> getDrawingHistory() {
        return chartDrawingRepository.findAllByOrderByUpdatedAtDesc().stream()
            .map(d -> Map.<String, Object>of(
                "symbol", d.getSymbol(),
                "updatedAt", d.getUpdatedAt().toString(),
                "strokeCount", countTopLevelArrayItems(d.getStrokesJson())
            ))
            .toList();
    }

    @DeleteMapping("/drawings")
    public ResponseEntity<Map<String, Object>> clearAllDrawings() {
        chartDrawingRepository.deleteAllInBatch();
        return ResponseEntity.ok(Map.of("cleared", true));
    }

    @DeleteMapping("/drawings/{symbol}")
    public ResponseEntity<Map<String, Object>> clearSymbolDrawings(@PathVariable String symbol) {
        String sym = symbol.trim().toUpperCase(Locale.ROOT);
        chartDrawingRepository.deleteById(sym);
        return ResponseEntity.ok(Map.of("symbol", sym, "cleared", true));
    }

    private static int countTopLevelArrayItems(String json) {
        if (json == null || json.isBlank()) return 0;
        int depth = 0;
        int count = 0;
        boolean inString = false;
        boolean escaped = false;
        for (int i = 0; i < json.length(); i++) {
            char c = json.charAt(i);
            if (escaped) {
                escaped = false;
                continue;
            }
            if (inString) {
                if (c == '\\') escaped = true;
                else if (c == '"') inString = false;
                continue;
            }
            if (c == '"') {
                inString = true;
            } else if (c == '[' || c == '{') {
                if (depth == 1) count++;
                depth++;
            } else if (c == ']' || c == '}') {
                depth--;
            }
        }
        return count;
    }

    @GetMapping("/watchlist")
    public List<ScreenerRow> getWatchlist() {
        return screenerService.getWatchlistRows();
    }

    @PostMapping("/watchlist/{symbol}/toggle")
    public WatchlistToggleResponse toggleWatchlist(@PathVariable String symbol) {
        String sym = symbol.trim().toUpperCase(Locale.ROOT);
        if (watchlistRepository.existsById(sym)) {
            watchlistRepository.deleteById(sym);
            return new WatchlistToggleResponse(sym, false);
        }
        int nextOrder = watchlistRepository.findMaxSortOrder() + 1;
        watchlistRepository.save(new WatchlistItem(sym, Instant.now(), nextOrder, null));
        return new WatchlistToggleResponse(sym, true);
    }

    @DeleteMapping("/watchlist")
    @Transactional
    public ResponseEntity<Map<String, Object>> clearWatchlist() {
        watchlistRepository.deleteAllInBatch();
        watchlistSectionRepository.deleteAllInBatch();
        return ResponseEntity.ok(Map.of("cleared", true));
    }

    public record WatchlistSectionDto(String id, String title, boolean collapsed, int index) {}

    @GetMapping("/watchlist/sections")
    public List<WatchlistSectionDto> getWatchlistSections() {
        return watchlistSectionRepository.findAllByOrderByIndexAscSortOrderAsc().stream()
            .map(s -> new WatchlistSectionDto(s.getId(), s.getTitle(), s.isCollapsed(), s.getIndex()))
            .toList();
    }

    @PutMapping("/watchlist/sections")
    @Transactional
    public ResponseEntity<Map<String, Object>> saveWatchlistSections(@RequestBody List<WatchlistSectionDto> sections) {
        watchlistSectionRepository.deleteAllInBatch();
        batchFetchQueueRepository.deleteAllInBatch();
        if (sections != null) {
            for (int i = 0; i < sections.size(); i++) {
                WatchlistSectionDto dto = sections.get(i);
                if (dto.id() == null || dto.id().isBlank()) continue;
                String title = (dto.title() == null || dto.title().isBlank()) ? "Section" : dto.title().trim();
                watchlistSectionRepository.save(new WatchlistSection(
                    dto.id().trim(),
                    title,
                    dto.collapsed(),
                    Math.max(0, dto.index()),
                    i
                ));
            }
        }
        return ResponseEntity.ok(Map.of("saved", sections == null ? 0 : sections.size()));
    }

    @DeleteMapping("/watchlist/color/{color}")
    public ResponseEntity<Map<String, Object>> clearWatchlistByColor(@PathVariable String color) {
        String c = color.trim().toLowerCase(Locale.ROOT);
        if ("none".equals(c) || "all".equals(c)) {
            watchlistRepository.clearAllColors();
        } else {
            watchlistRepository.clearColor(c);
        }
        return ResponseEntity.ok(Map.of("clearedColor", c));
    }

    @DeleteMapping("/watchlist/colors")
    public ResponseEntity<Map<String, Object>> clearAllWatchlistColors() {
        watchlistRepository.clearAllColors();
        return ResponseEntity.ok(Map.of("clearedColors", true));
    }

    @PatchMapping("/watchlist/{symbol}/color")
    public ResponseEntity<Map<String, Object>> setWatchlistColor(
        @PathVariable String symbol,
        @RequestBody Map<String, String> body
    ) {
        String sym = symbol.trim().toUpperCase(Locale.ROOT);
        String color = body.get("color");
        watchlistRepository.findById(sym).ifPresent(item -> {
            item.setColor(color == null || color.isBlank() ? null : color.trim());
            watchlistRepository.save(item);
        });
        return ResponseEntity.ok(Map.of("symbol", sym, "color", color == null ? "" : color));
    }

    @PutMapping("/watchlist/reorder")
    public ResponseEntity<Map<String, Object>> reorderWatchlist(@RequestBody List<String> symbols) {
        for (int i = 0; i < symbols.size(); i++) {
            String sym = symbols.get(i).trim().toUpperCase(Locale.ROOT);
            final int order = i;
            watchlistRepository.findById(sym).ifPresent(item -> {
                item.setSortOrder(order);
                watchlistRepository.save(item);
            });
        }
        return ResponseEntity.ok(Map.of("reordered", symbols.size()));
    }

    @GetMapping("/sync/status")
    public SyncStatusDto getSyncStatus() {
        return syncService.getStatus();
    }

    @GetMapping("/sync/logs")
    public List<SyncLogEntry> getSyncLogs() {
        return syncLogService.getLogs();
    }

    @DeleteMapping("/sync/logs")
    public ResponseEntity<Map<String, Object>> clearSyncLogs() {
        syncLogService.clearLogs();
        return ResponseEntity.ok(Map.of("cleared", true));
    }

    @PostMapping("/sync/tickers")
    public ResponseEntity<Map<String, Object>> triggerTickersSync() {
        boolean started = syncService.startTickersSyncAsync();
        return ResponseEntity.ok(Map.of("started", started));
    }

    @PostMapping("/sync/sectors")
    public ResponseEntity<Map<String, Object>> triggerSectorsSync() {
        boolean started = syncService.startSectorsSyncAsync();
        return ResponseEntity.ok(Map.of("started", started));
    }

    @PostMapping("/sync/daily")
    public ResponseEntity<Map<String, Object>> triggerDailySync() {
        boolean started = syncService.startDailySyncAsync();
        return ResponseEntity.ok(Map.of("started", started));
    }

    @PostMapping("/sync/market-history")
    public ResponseEntity<Map<String, Object>> triggerMarketHistorySync() {
        boolean started = syncService.startMarketHistorySyncAsync();
        return ResponseEntity.ok(Map.of("started", started));
    }

    @PostMapping("/sync/market-new")
    public ResponseEntity<Map<String, Object>> triggerMarketNewFill() {
        boolean started = syncService.startMarketNewFillAsync();
        return ResponseEntity.ok(Map.of("started", started));
    }

    @PostMapping("/sync/market-auto")
    public ResponseEntity<Map<String, Object>> setMarketAutoSync(@RequestBody Map<String, Boolean> body) {
        boolean enabled = body != null && Boolean.TRUE.equals(body.get("enabled"));
        syncService.setMarketAutoSyncEnabled(enabled);
        return ResponseEntity.ok(Map.of("marketAutoSyncEnabled", syncService.isMarketAutoSyncEnabled()));
    }

    @PostMapping("/sync/hourly")
    public ResponseEntity<Map<String, Object>> triggerHourlySync() {
        boolean started = syncService.startFullOvernightSyncAsync();
        return ResponseEntity.ok(Map.of("started", started));
    }

    @PostMapping("/sync/check")
    public ResponseEntity<Map<String, Object>> checkForNewData() {
        boolean started = syncService.checkForNewDataAsync();
        return ResponseEntity.ok(Map.of("started", started));
    }

    @PostMapping("/sync/stop")
    public ResponseEntity<Map<String, Object>> stopSync() {
        syncService.requestStop();
        return ResponseEntity.ok(Map.of("stopping", true));
    }

    @PostMapping("/sync/auto")
    public ResponseEntity<Map<String, Object>> setAutoSync(@RequestBody Map<String, Boolean> body) {
        boolean enabled = Boolean.TRUE.equals(body.get("enabled"));
        syncService.setAutoSyncEnabled(enabled);
        return ResponseEntity.ok(Map.of("autoSyncEnabled", syncService.isAutoSyncEnabled()));
    }

    @GetMapping("/indices-sectors-fetch/status")
    public IndicesSectorsSyncService.IndicesSectorsFetchStatusDto getIndicesSectorsFetchStatus() {
        return indicesSectorsSyncService.getStatus();
    }

    @PostMapping("/indices-sectors-fetch/start")
    public ResponseEntity<Map<String, Object>> startIndicesSectorsFetch() {
        boolean started = indicesSectorsSyncService.startFetchAsync();
        return ResponseEntity.ok(Map.of("started", started));
    }

    @PostMapping("/indices-sectors-fetch/new")
    public ResponseEntity<Map<String, Object>> startIndicesSectorsNewFill() {
        boolean started = indicesSectorsSyncService.startNewFillAsync();
        return ResponseEntity.ok(Map.of("started", started));
    }

    @PostMapping("/indices-sectors-fetch/auto")
    public ResponseEntity<Map<String, Object>> setIndicesSectorsAutoSync(@RequestBody Map<String, Boolean> body) {
        boolean enabled = Boolean.TRUE.equals(body.get("enabled"));
        indicesSectorsSyncService.setAutoSyncEnabled(enabled);
        return ResponseEntity.ok(Map.of("autoSyncEnabled", indicesSectorsSyncService.isAutoSyncEnabled()));
    }

    @PostMapping("/indices-sectors-fetch/stop")
    public ResponseEntity<Map<String, Object>> stopIndicesSectorsFetch() {
        indicesSectorsSyncService.stopFetch();
        return ResponseEntity.ok(Map.of("stopped", true));
    }

    @GetMapping("/batch-fetch/queue")
    public List<String> getBatchFetchQueue() {
        return batchFetchQueueRepository.findAllByOrderBySortOrderAsc().stream()
            .map(BatchFetchQueueItem::getSymbol)
            .toList();
    }

    @PutMapping("/batch-fetch/queue")
    @Transactional
    public ResponseEntity<Map<String, Object>> saveBatchFetchQueue(@RequestBody List<String> symbols) {
        batchFetchQueueRepository.deleteAllInBatch();
        int count = 0;
        if (symbols != null) {
            java.util.LinkedHashSet<String> seen = new java.util.LinkedHashSet<>();
            for (String raw : symbols) {
                if (raw == null || raw.isBlank()) continue;
                String sym = raw.trim().toUpperCase(Locale.ROOT);
                if (seen.add(sym)) {
                    batchFetchQueueRepository.save(new BatchFetchQueueItem(sym, count++));
                }
            }
        }
        return ResponseEntity.ok(Map.of("saved", count));
    }

    @GetMapping("/backup/status")
    public ScreenerBackupService.BackupStatusDto getBackupStatus() {
        return screenerBackupService.getBackupStatus();
    }

    @PostMapping("/backup/screener")
    public ScreenerBackupService.BackupStatusDto backupScreenerNow() {
        return screenerBackupService.backupScreenerData();
    }

    @PostMapping("/backup/screener/restore")
    public ResponseEntity<ScreenerBackupService.BackupStatusDto> restoreScreenerBackup() {
        syncService.requestStop();
        chartFetchService.stopBatchFetch();
        ScreenerBackupService.BackupStatusDto status = screenerBackupService.restoreScreenerBackup();
        customIndexService.refreshCustomIndices();
        chartFetchService.clearChartCaches();
        return ResponseEntity.ok(status);
    }

    @GetMapping("/insider/trades")
    public Map<String, Object> getInsiderTrades() {
        return Map.of("trades", insiderService.getCachedTrades());
    }

    @PostMapping("/insider/refresh")
    public InsiderService.RefreshResult refreshInsiderTrades() {
        return insiderService.refreshLatestTrades();
    }

    @DeleteMapping("/database")
    @Transactional
    public ResponseEntity<Map<String, Object>> clearDatabase() {
        syncService.requestStop();
        chartFetchService.stopBatchFetch();
        hourlyBarRepository.deleteAllInBatch();
        dailyBarRepository.deleteAllInBatch();
        watchlistRepository.deleteAllInBatch();
        watchlistSectionRepository.deleteAllInBatch();
        batchFetchQueueRepository.deleteAllInBatch();
        chartDrawingRepository.deleteAllInBatch();
        chartBarCacheRepository.deleteAllInBatch();
        chartFetchService.clearChartCaches();
        tickerRepository.deleteAllInBatch();
        syncStateRepository.deleteAllInBatch();
        syncLogService.clearLogs();
        return ResponseEntity.ok(Map.of("cleared", true));
    }

    @PostMapping("/shutdown")
    public ResponseEntity<Map<String, Object>> shutdownServer() {
        syncService.requestStop();
        chartFetchService.stopBatchFetch();
        Thread t = new Thread(() -> {
            try {
                Thread.sleep(150);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
            int exitCode = SpringApplication.exit(applicationContext, () -> 0);
            System.exit(exitCode);
        }, "server-shutdown");
        t.setDaemon(false);
        t.start();
        return ResponseEntity.ok(Map.of("shuttingDown", true));
    }
}
