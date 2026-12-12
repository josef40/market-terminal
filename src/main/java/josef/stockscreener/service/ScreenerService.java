package josef.stockscreener.service;

import josef.stockscreener.dto.ChartDtos.ScreenerRow;
import josef.stockscreener.model.Ticker;
import josef.stockscreener.model.WatchlistItem;
import josef.stockscreener.repository.DailyBarRepository;
import josef.stockscreener.repository.TickerRepository;
import josef.stockscreener.repository.WatchlistRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.sql.Date;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

@Service
@RequiredArgsConstructor
public class ScreenerService {

    public static final List<String> DEFAULT_EXCHANGES = List.of("XNAS", "XNYS", "ARCX");
    public static final List<String> DEFAULT_TYPES = List.of("CS", "ADRC");

    private final DailyBarRepository dailyBarRepository;
    private final WatchlistRepository watchlistRepository;
    private final TickerRepository tickerRepository;

    private volatile List<Object[]> cachedDefaultMetrics;
    private final Object metricsCacheLock = new Object();

    public void invalidateCache() {
        cachedDefaultMetrics = null;
    }

    public List<ScreenerRow> screen(
        double minDollarVol,
        double minAdrPct,
        String maFilter,
        List<String> exchanges,
        List<String> types
    ) {
        List<String> exList = (exchanges == null || exchanges.isEmpty()) ? DEFAULT_EXCHANGES : exchanges;
        List<String> typeList = (types == null || types.isEmpty()) ? DEFAULT_TYPES : types;
        String maMode = (maFilter == null || maFilter.isBlank()) ? "ABOVE_10_OR_20" : maFilter;

        Set<String> watchlist = new HashSet<>();
        for (WatchlistItem item : watchlistRepository.findAll()) {
            watchlist.add(item.getSymbol());
        }

        boolean isDefault = exList.equals(DEFAULT_EXCHANGES) && typeList.equals(DEFAULT_TYPES);
        List<Object[]> rawRows = isDefault ? getOrLoadDefaultMetrics(exList, typeList) : dailyBarRepository.computeScreenerMetrics(exList, typeList);
        List<ScreenerRow> result = new ArrayList<>();

        for (Object[] row : rawRows) {
            ScreenerRow dto = mapRow(row, watchlist);
            if (dto.avgDollarVol20() < minDollarVol) {
                continue;
            }
            if (dto.adrPct20() < minAdrPct) {
                continue;
            }
            if (!matchesMaFilter(dto.close(), dto.sma10(), dto.sma20(), maMode)) {
                continue;
            }
            result.add(dto);
        }
        return result;
    }

    private List<Object[]> getOrLoadDefaultMetrics(List<String> exList, List<String> typeList) {
        List<Object[]> cached = cachedDefaultMetrics;
        if (cached != null) {
            return cached;
        }
        synchronized (metricsCacheLock) {
            cached = cachedDefaultMetrics;
            if (cached != null) {
                return cached;
            }
            List<Object[]> loaded = dailyBarRepository.computeScreenerMetrics(exList, typeList);
            cachedDefaultMetrics = loaded;
            return loaded;
        }
    }

    public List<ScreenerRow> getWatchlistRows() {
        List<WatchlistItem> items = watchlistRepository.findAllByOrderBySortOrderAscAddedAtAsc();
        if (items.isEmpty()) {
            return List.of();
        }

        Set<String> watchlist = new HashSet<>();
        for (WatchlistItem item : items) {
            watchlist.add(item.getSymbol());
        }

        List<Object[]> rawRows = dailyBarRepository.computeWatchlistMetrics(watchlist);
        Map<String, ScreenerRow> bySymbol = new HashMap<>();
        for (Object[] row : rawRows) {
            ScreenerRow dto = mapRow(row, watchlist);
            bySymbol.put(dto.symbol(), dto);
        }

        Set<String> missing = new HashSet<>(watchlist);
        missing.removeAll(bySymbol.keySet());
        Map<String, Ticker> tickersBySymbol = new HashMap<>();
        if (!missing.isEmpty()) {
            for (Ticker t : tickerRepository.findAllById(missing)) {
                tickersBySymbol.put(t.getSymbol(), t);
            }
        }

        List<ScreenerRow> ordered = new ArrayList<>(items.size());
        for (WatchlistItem item : items) {
            ScreenerRow row = bySymbol.get(item.getSymbol());
            if (row != null) {
                ordered.add(new ScreenerRow(
                    row.symbol(), row.name(), row.exchange(), row.type(),
                    row.sector(), row.industry(), row.close(), row.avgDollarVol20(),
                    row.adrPct20(), row.sma10(), row.sma20(), row.pctFromSma10(),
                    row.pctFromSma20(), row.hasHourlyBars(), true, item.getColor()
                ));
            } else {
                Ticker t = tickersBySymbol.get(item.getSymbol());
                ordered.add(new ScreenerRow(
                    item.getSymbol(),
                    t != null ? t.getName() : item.getSymbol(),
                    t != null ? t.getPrimaryExchange() : "",
                    t != null ? t.getType() : "",
                    t != null ? t.getSector() : null,
                    t != null ? t.getIndustry() : null,
                    0, 0, 0, 0, 0, 0, 0,
                    t != null && t.getLastHourlySyncDate() != null,
                    true,
                    item.getColor()
                ));
            }
        }
        return ordered;
    }

    private ScreenerRow mapRow(Object[] row, Set<String> watchlist) {
        String symbol = (String) row[0];
        String name = (String) row[1];
        String exchange = (String) row[2];
        String type = (String) row[3];
        String sector = (String) row[4];
        String industry = (String) row[5];
        boolean hasHourly = row[6] != null;

        double close = toDouble(row[7]);
        double avgDollarVol20 = toDouble(row[9]);
        double adrPct20 = toDouble(row[10]);
        double sma10 = toDouble(row[11]);
        double sma20 = toDouble(row[12]);

        double pctFromSma10 = sma10 > 0 ? ((close - sma10) / sma10) * 100.0 : 0.0;
        double pctFromSma20 = sma20 > 0 ? ((close - sma20) / sma20) * 100.0 : 0.0;

        return new ScreenerRow(
            symbol,
            name,
            exchange,
            type,
            sector,
            industry,
            close,
            avgDollarVol20,
            adrPct20,
            sma10,
            sma20,
            pctFromSma10,
            pctFromSma20,
            hasHourly,
            watchlist.contains(symbol),
            null
        );
    }

    private boolean matchesMaFilter(double close, double sma10, double sma20, String maMode) {
        return switch (maMode) {
            case "ABOVE_10_OR_20" -> close > sma10 || close > sma20;
            case "ABOVE_BOTH" -> close > sma10 && close > sma20;
            case "ABOVE_10" -> close > sma10;
            case "ABOVE_20" -> close > sma20;
            case "BELOW_10_OR_20" -> close < sma10 || close < sma20;
            case "ANY" -> true;
            default -> close > sma10 || close > sma20;
        };
    }

    private double toDouble(Object value) {
        if (value == null) {
            return 0.0;
        }
        if (value instanceof Number n) {
            return n.doubleValue();
        }
        if (value instanceof Date) {
            return 0.0;
        }
        return Double.parseDouble(value.toString());
    }
}
