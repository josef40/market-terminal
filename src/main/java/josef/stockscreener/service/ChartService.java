package josef.stockscreener.service;

import josef.stockscreener.dto.ChartDtos.ChartResponse;
import josef.stockscreener.dto.ChartDtos.HourlyBarDto;
import josef.stockscreener.model.BatchFetchQueueItem;
import josef.stockscreener.model.HourlyBar;
import josef.stockscreener.model.Ticker;
import josef.stockscreener.repository.BatchFetchQueueRepository;
import josef.stockscreener.repository.HourlyBarRepository;
import josef.stockscreener.repository.TickerRepository;
import josef.stockscreener.repository.WatchlistRepository;
import josef.stockscreener.util.Symbols;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;

@Service
@RequiredArgsConstructor
public class ChartService {

    private final ChartFetchService chartFetchService;
    private final MassiveClient massiveClient;
    private final TickerRepository tickerRepository;
    private final HourlyBarRepository hourlyBarRepository;
    private final WatchlistRepository watchlistRepository;
    private final BatchFetchQueueRepository batchFetchQueueRepository;

    public ChartResponse getChart(String symbol) {
        String sym = Symbols.normalize(symbol);
        List<HourlyBar> descBars = hourlyBarRepository.findBySymbolOrderByBarTimeDesc(sym, PageRequest.of(0, 4000));
        Collections.reverse(descBars);

        List<HourlyBarDto> bars = descBars.stream()
            .map(b -> new HourlyBarDto(b.getBarTime(), b.getOpen(), b.getHigh(), b.getLow(), b.getClose(), b.getVolume()))
            .toList();
        return buildResponse(sym, bars);
    }

    /** Fetches hourly bars now; returns the fetch source and the refreshed chart. */
    public FetchedChart fetchHourlyNow(String symbol) {
        String sym = Symbols.normalize(symbol);
        String source = massiveClient.callInteractive(() -> chartFetchService.fetchHourlyForSymbolNow(sym));
        return new FetchedChart(source, getChart(sym));
    }

    public FetchedChart fetchDailyNow(String symbol) {
        String sym = Symbols.normalize(symbol);
        return toFetchedChart(sym, massiveClient.callInteractive(() -> chartFetchService.fetchDailyChartForSymbolNow(sym)));
    }

    public FetchedChart fetchIntradayNow(String symbol, int minutes) {
        String sym = Symbols.normalize(symbol);
        return toFetchedChart(sym, massiveClient.callInteractive(() -> chartFetchService.fetchIntradayChartForSymbolNow(sym, minutes)));
    }

    public List<String> getBatchFetchQueue() {
        return batchFetchQueueRepository.findAllByOrderBySortOrderAsc().stream()
            .map(BatchFetchQueueItem::getSymbol)
            .toList();
    }

    @Transactional
    public int saveBatchFetchQueue(List<String> symbols) {
        batchFetchQueueRepository.deleteAllInBatch();
        int count = 0;
        if (symbols != null) {
            LinkedHashSet<String> seen = new LinkedHashSet<>();
            for (String raw : symbols) {
                if (raw == null || raw.isBlank()) continue;
                String sym = Symbols.normalize(raw);
                if (seen.add(sym)) {
                    batchFetchQueueRepository.save(new BatchFetchQueueItem(sym, count++));
                }
            }
        }
        return count;
    }

    private FetchedChart toFetchedChart(String sym, ChartFetchService.DailyFetchResult result) {
        return new FetchedChart(result.source(), buildResponse(sym, result.bars()));
    }

    private ChartResponse buildResponse(String sym, List<HourlyBarDto> bars) {
        Ticker ticker = tickerRepository.findById(sym).orElse(null);
        boolean inWatchlist = watchlistRepository.existsById(sym);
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

    public record FetchedChart(String source, ChartResponse chart) {}
}
