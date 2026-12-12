package josef.stockscreener.controller;

import josef.stockscreener.dto.ChartDtos.HourlyBarDto;
import josef.stockscreener.dto.ChartDtos.ScreenerRow;
import josef.stockscreener.dto.ChartDtos.StockListRow;
import josef.stockscreener.service.CustomIndexService;
import josef.stockscreener.service.InsiderService;
import josef.stockscreener.service.MarketDataService;
import josef.stockscreener.service.ScreenerService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
public class MarketController {

    private final ScreenerService screenerService;
    private final CustomIndexService customIndexService;
    private final MarketDataService marketDataService;
    private final InsiderService insiderService;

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
        return marketDataService.getIndicesSectorsDaily();
    }

    @GetMapping("/custom-indices/movers")
    public Map<String, List<CustomIndexService.CustomIndexMoverRow>> getCustomIndexMovers(
        @RequestParam(defaultValue = "false") boolean dv20
    ) {
        return customIndexService.getCustomIndexMovers(dv20);
    }

    @GetMapping("/stocks")
    public List<StockListRow> getAllStocks() {
        return marketDataService.getAllStocks();
    }

    @GetMapping("/insider/trades")
    public Map<String, Object> getInsiderTrades() {
        return Map.of("trades", insiderService.getCachedTrades());
    }

    @PostMapping("/insider/refresh")
    public InsiderService.RefreshResult refreshInsiderTrades() {
        return insiderService.refreshLatestTrades();
    }
}
