package josef.stockscreener.controller;

import josef.stockscreener.dto.ChartDtos.AllStocksFetchStatusDto;
import josef.stockscreener.dto.ChartDtos.BatchFetchRequest;
import josef.stockscreener.dto.ChartDtos.BatchFetchStatusDto;
import josef.stockscreener.dto.ChartDtos.ChartResponse;
import josef.stockscreener.service.ChartFetchService;
import josef.stockscreener.service.ChartService;
import josef.stockscreener.service.NoCallsAvailableException;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
public class ChartController {

    private final ChartService chartService;
    private final ChartFetchService chartFetchService;

    @GetMapping("/charts/{symbol}")
    public ChartResponse getChart(@PathVariable String symbol) {
        return chartService.getChart(symbol);
    }

    @GetMapping("/charts/availability")
    public Map<String, List<String>> getCachedChartAvailability() {
        return chartFetchService.getCachedTimeframeSymbols();
    }

    @PostMapping("/charts/{symbol}/fetch")
    public ResponseEntity<ChartResponse> fetchChartOnDemand(@PathVariable String symbol) {
        return toResponse(chartService.fetchHourlyNow(symbol));
    }

    @PostMapping("/charts/{symbol}/daily/fetch")
    public ResponseEntity<ChartResponse> fetchDailyChartOnDemand(@PathVariable String symbol) {
        return toResponse(chartService.fetchDailyNow(symbol));
    }

    @PostMapping("/charts/{symbol}/15m/fetch")
    public ResponseEntity<ChartResponse> fetch15mChartOnDemand(@PathVariable String symbol) {
        return toResponse(chartService.fetchIntradayNow(symbol, 15));
    }

    @PostMapping("/charts/{symbol}/1m/fetch")
    public ResponseEntity<ChartResponse> fetch1mChartOnDemand(@PathVariable String symbol) {
        return toResponse(chartService.fetchIntradayNow(symbol, 1));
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

    @GetMapping("/batch-fetch/queue")
    public List<String> getBatchFetchQueue() {
        return chartService.getBatchFetchQueue();
    }

    @PutMapping("/batch-fetch/queue")
    public ResponseEntity<Map<String, Object>> saveBatchFetchQueue(@RequestBody List<String> symbols) {
        return ResponseEntity.ok(Map.of("saved", chartService.saveBatchFetchQueue(symbols)));
    }

    @GetMapping("/all-stocks-fetch/status")
    public AllStocksFetchStatusDto getAllStocksFetchStatus(
        @RequestParam(defaultValue = "H") String timeframe
    ) {
        return chartFetchService.getAllStocksFetchStatus(timeframe);
    }

    @PostMapping("/all-stocks-fetch/start")
    public ResponseEntity<Map<String, Object>> startAllStocksFetch(
        @RequestParam(defaultValue = "H") String timeframe
    ) {
        boolean started = chartFetchService.startAllStocksFetchAsync(timeframe);
        return ResponseEntity.ok(Map.of("started", started));
    }

    @PostMapping("/all-stocks-fetch/stop")
    public ResponseEntity<Map<String, Object>> stopAllStocksFetch() {
        chartFetchService.stopAllStocksFetch();
        return ResponseEntity.ok(Map.of("stopped", true));
    }

    @ExceptionHandler(NoCallsAvailableException.class)
    public ResponseEntity<Map<String, Object>> handleNoCalls(NoCallsAvailableException e) {
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS).body(Map.of(
            "error", "NO_CALLS",
            "reason", e.getReason().name(),
            "retryAtEpochMs", e.getRetryAtEpochMs(),
            "message", e.getMessage()
        ));
    }

    private static ResponseEntity<ChartResponse> toResponse(ChartService.FetchedChart fetched) {
        return ResponseEntity.ok()
            .header("X-Fetch-Source", fetched.source())
            .body(fetched.chart());
    }
}
