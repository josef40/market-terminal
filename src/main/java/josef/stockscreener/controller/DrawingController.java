package josef.stockscreener.controller;

import josef.stockscreener.service.DrawingService;
import josef.stockscreener.util.Symbols;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
public class DrawingController {

    private final DrawingService drawingService;

    @GetMapping("/charts/{symbol}/drawings")
    public Map<String, String> getChartDrawings(@PathVariable String symbol) {
        return Map.of("symbol", Symbols.normalize(symbol), "strokesJson", drawingService.getStrokesJson(symbol));
    }

    @PutMapping("/charts/{symbol}/drawings")
    public ResponseEntity<Map<String, Object>> saveChartDrawings(
        @PathVariable String symbol,
        @RequestBody Map<String, String> body
    ) {
        drawingService.save(symbol, body.getOrDefault("strokesJson", "[]"));
        return ResponseEntity.ok(Map.of("symbol", Symbols.normalize(symbol), "saved", true));
    }

    @GetMapping("/drawings")
    public List<Map<String, Object>> getDrawingHistory() {
        return drawingService.getHistory();
    }

    @DeleteMapping("/drawings")
    public ResponseEntity<Map<String, Object>> clearAllDrawings() {
        drawingService.clearAll();
        return ResponseEntity.ok(Map.of("cleared", true));
    }

    @DeleteMapping("/drawings/{symbol}")
    public ResponseEntity<Map<String, Object>> clearSymbolDrawings(@PathVariable String symbol) {
        drawingService.clearSymbol(symbol);
        return ResponseEntity.ok(Map.of("symbol", Symbols.normalize(symbol), "cleared", true));
    }
}
