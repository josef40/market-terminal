package josef.stockscreener.controller;

import josef.stockscreener.dto.ChartDtos.SyncLogEntry;
import josef.stockscreener.dto.ChartDtos.SyncStatusDto;
import josef.stockscreener.service.IndicesSectorsSyncService;
import josef.stockscreener.service.SyncLogService;
import josef.stockscreener.service.SyncService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
public class SyncController {

    private final SyncService syncService;
    private final SyncLogService syncLogService;
    private final IndicesSectorsSyncService indicesSectorsSyncService;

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
        return started(syncService.startTickersSyncAsync());
    }

    @PostMapping("/sync/sectors")
    public ResponseEntity<Map<String, Object>> triggerSectorsSync() {
        return started(syncService.startSectorsSyncAsync());
    }

    @PostMapping("/sync/daily")
    public ResponseEntity<Map<String, Object>> triggerDailySync() {
        return started(syncService.startDailySyncAsync());
    }

    @PostMapping("/sync/market-history")
    public ResponseEntity<Map<String, Object>> triggerMarketHistorySync() {
        return started(syncService.startMarketHistorySyncAsync());
    }

    @PostMapping("/sync/market-new")
    public ResponseEntity<Map<String, Object>> triggerMarketNewFill() {
        return started(syncService.startMarketNewFillAsync());
    }

    @PostMapping("/sync/market-auto")
    public ResponseEntity<Map<String, Object>> setMarketAutoSync(@RequestBody Map<String, Boolean> body) {
        boolean enabled = body != null && Boolean.TRUE.equals(body.get("enabled"));
        syncService.setMarketAutoSyncEnabled(enabled);
        return ResponseEntity.ok(Map.of("marketAutoSyncEnabled", syncService.isMarketAutoSyncEnabled()));
    }

    @PostMapping("/sync/hourly")
    public ResponseEntity<Map<String, Object>> triggerHourlySync() {
        return started(syncService.startFullOvernightSyncAsync());
    }

    @PostMapping("/sync/check")
    public ResponseEntity<Map<String, Object>> checkForNewData() {
        return started(syncService.checkForNewDataAsync());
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
        return started(indicesSectorsSyncService.startFetchAsync());
    }

    @PostMapping("/indices-sectors-fetch/new")
    public ResponseEntity<Map<String, Object>> startIndicesSectorsNewFill() {
        return started(indicesSectorsSyncService.startNewFillAsync());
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

    private static ResponseEntity<Map<String, Object>> started(boolean started) {
        return ResponseEntity.ok(Map.of("started", started));
    }
}
