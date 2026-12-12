package josef.stockscreener.service;

import josef.stockscreener.model.ChartDrawing;
import josef.stockscreener.repository.ChartDrawingRepository;
import josef.stockscreener.util.Symbols;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.List;
import java.util.Map;

@Service
@RequiredArgsConstructor
public class DrawingService {

    private final ChartDrawingRepository chartDrawingRepository;

    public String getStrokesJson(String symbol) {
        return chartDrawingRepository.findById(Symbols.normalize(symbol))
            .map(ChartDrawing::getStrokesJson)
            .orElse("[]");
    }

    public void save(String symbol, String strokesJson) {
        String sym = Symbols.normalize(symbol);
        if (strokesJson == null || strokesJson.isBlank() || "[]".equals(strokesJson.trim())) {
            chartDrawingRepository.deleteById(sym);
        } else {
            chartDrawingRepository.save(new ChartDrawing(sym, strokesJson, Instant.now()));
        }
    }

    public List<Map<String, Object>> getHistory() {
        return chartDrawingRepository.findAllByOrderByUpdatedAtDesc().stream()
            .map(d -> Map.<String, Object>of(
                "symbol", d.getSymbol(),
                "updatedAt", d.getUpdatedAt().toString(),
                "strokeCount", countTopLevelArrayItems(d.getStrokesJson())
            ))
            .toList();
    }

    public void clearAll() {
        chartDrawingRepository.deleteAllInBatch();
    }

    public void clearSymbol(String symbol) {
        chartDrawingRepository.deleteById(Symbols.normalize(symbol));
    }

    static int countTopLevelArrayItems(String json) {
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
}
