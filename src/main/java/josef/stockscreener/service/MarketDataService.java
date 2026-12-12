package josef.stockscreener.service;

import josef.stockscreener.dto.ChartDtos.HourlyBarDto;
import josef.stockscreener.dto.ChartDtos.StockListRow;
import josef.stockscreener.model.DailyBar;
import josef.stockscreener.model.WatchlistItem;
import josef.stockscreener.repository.DailyBarRepository;
import josef.stockscreener.repository.TickerRepository;
import josef.stockscreener.repository.WatchlistRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

@Service
@RequiredArgsConstructor
public class MarketDataService {

    private static final List<String> INDEX_AND_SECTOR_SYMBOLS = IndicesSectorsSyncService.SYMBOLS;

    private final DailyBarRepository dailyBarRepository;
    private final TickerRepository tickerRepository;
    private final WatchlistRepository watchlistRepository;
    private final CustomIndexService customIndexService;

    public Map<String, List<HourlyBarDto>> getIndicesSectorsDaily() {
        Map<String, List<HourlyBarDto>> result = new LinkedHashMap<>();
        for (String sym : INDEX_AND_SECTOR_SYMBOLS) {
            result.put(sym, new ArrayList<>());
        }
        for (DailyBar bar : dailyBarRepository.findBySymbolInOrderByTradeDateAsc(INDEX_AND_SECTOR_SYMBOLS)) {
            List<HourlyBarDto> list = result.get(bar.getSymbol());
            if (list != null) {
                long epochSec = bar.getTradeDate().atStartOfDay(ZoneOffset.UTC).toEpochSecond();
                list.add(new HourlyBarDto(epochSec, bar.getOpen(), bar.getHigh(), bar.getLow(), bar.getClose(), bar.getVolume()));
            }
        }
        result.putAll(customIndexService.getCustomIndexBars());
        return result;
    }

    public List<StockListRow> getAllStocks() {
        Set<String> watchlist = new HashSet<>();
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
}
