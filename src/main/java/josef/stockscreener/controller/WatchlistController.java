package josef.stockscreener.controller;

import josef.stockscreener.dto.ChartDtos.ScreenerRow;
import josef.stockscreener.dto.ChartDtos.WatchlistToggleResponse;
import josef.stockscreener.service.ScreenerService;
import josef.stockscreener.service.WatchlistService;
import josef.stockscreener.service.WatchlistService.WatchlistSectionDto;
import josef.stockscreener.util.Symbols;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
public class WatchlistController {

    private final WatchlistService watchlistService;
    private final ScreenerService screenerService;

    @GetMapping("/watchlist")
    public List<ScreenerRow> getWatchlist() {
        return screenerService.getWatchlistRows();
    }

    @PostMapping("/watchlist/{symbol}/toggle")
    public WatchlistToggleResponse toggleWatchlist(@PathVariable String symbol) {
        return new WatchlistToggleResponse(Symbols.normalize(symbol), watchlistService.toggle(symbol));
    }

    @DeleteMapping("/watchlist")
    public ResponseEntity<Map<String, Object>> clearWatchlist() {
        watchlistService.clear();
        return ResponseEntity.ok(Map.of("cleared", true));
    }

    @GetMapping("/watchlist/sections")
    public List<WatchlistSectionDto> getWatchlistSections() {
        return watchlistService.getSections();
    }

    @PutMapping("/watchlist/sections")
    public ResponseEntity<Map<String, Object>> saveWatchlistSections(@RequestBody List<WatchlistSectionDto> sections) {
        return ResponseEntity.ok(Map.of("saved", watchlistService.saveSections(sections)));
    }

    @DeleteMapping("/watchlist/color/{color}")
    public ResponseEntity<Map<String, Object>> clearWatchlistByColor(@PathVariable String color) {
        return ResponseEntity.ok(Map.of("clearedColor", watchlistService.clearColor(color)));
    }

    @DeleteMapping("/watchlist/colors")
    public ResponseEntity<Map<String, Object>> clearAllWatchlistColors() {
        watchlistService.clearAllColors();
        return ResponseEntity.ok(Map.of("clearedColors", true));
    }

    @PatchMapping("/watchlist/{symbol}/color")
    public ResponseEntity<Map<String, Object>> setWatchlistColor(
        @PathVariable String symbol,
        @RequestBody Map<String, String> body
    ) {
        String color = body.get("color");
        watchlistService.setColor(symbol, color);
        return ResponseEntity.ok(Map.of("symbol", Symbols.normalize(symbol), "color", color == null ? "" : color));
    }

    @PutMapping("/watchlist/reorder")
    public ResponseEntity<Map<String, Object>> reorderWatchlist(@RequestBody List<String> symbols) {
        watchlistService.reorder(symbols);
        return ResponseEntity.ok(Map.of("reordered", symbols.size()));
    }
}
