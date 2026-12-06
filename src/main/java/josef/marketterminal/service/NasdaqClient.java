package josef.marketterminal.service;

import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpHeaders;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

@Service
@Slf4j
public class NasdaqClient {

    private static final String SCREENER_URL =
        "https://api.nasdaq.com/api/screener/stocks?tableonly=true&limit=25000&download=true";

    private static final String USER_AGENT =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

    private final RestClient restClient;

    public NasdaqClient() {
        this.restClient = RestClient.builder()
            .defaultHeader(HttpHeaders.USER_AGENT, USER_AGENT)
            .defaultHeader(HttpHeaders.ACCEPT, "application/json, text/plain, */*")
            .defaultHeader(HttpHeaders.ACCEPT_LANGUAGE, "en-US,en;q=0.9")
            .defaultHeader(HttpHeaders.ORIGIN, "https://www.nasdaq.com")
            .defaultHeader(HttpHeaders.REFERER, "https://www.nasdaq.com/")
            .build();
    }

    public List<StockSector> fetchAllStockSectors() {
        ScreenerResponse response = restClient.get()
            .uri(SCREENER_URL)
            .retrieve()
            .body(ScreenerResponse.class);

        if (response == null || response.data() == null) {
            throw new IllegalStateException("Empty response from Nasdaq screener API");
        }

        List<ScreenerRow> rows = response.data().table() != null && response.data().table().rows() != null
            ? response.data().table().rows()
            : response.data().rows();

        if (rows == null) {
            throw new IllegalStateException("Unexpected Nasdaq screener JSON shape (missing rows)");
        }

        List<StockSector> result = new ArrayList<>(rows.size());
        for (ScreenerRow row : rows) {
            String symbol = cleanText(row.symbol());
            if (symbol == null) {
                continue;
            }
            String sector = cleanText(row.sector());
            String industry = cleanText(row.industry());
            if (sector != null || industry != null) {
                result.add(new StockSector(symbol.toUpperCase(Locale.ROOT), sector, industry));
            }
        }
        return result;
    }

    private static String cleanText(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        if (trimmed.isEmpty() || "N/A".equalsIgnoreCase(trimmed) || "null".equalsIgnoreCase(trimmed)) {
            return null;
        }
        return trimmed;
    }

    public record StockSector(String symbol, String sector, String industry) {
    }

    private record ScreenerResponse(ScreenerData data) {
    }

    private record ScreenerData(ScreenerTable table, List<ScreenerRow> rows) {
    }

    private record ScreenerTable(List<ScreenerRow> rows) {
    }

    private record ScreenerRow(String symbol, String sector, String industry) {
    }
}
