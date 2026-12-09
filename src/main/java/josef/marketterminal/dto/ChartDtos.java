package josef.marketterminal.dto;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

public final class ChartDtos {

    private ChartDtos() {
    }

    public record ScreenerRow(
        String symbol,
        String name,
        String exchange,
        String type,
        String sector,
        String industry,
        double close,
        double avgDollarVol20,
        double adrPct20,
        double sma10,
        double sma20,
        double pctFromSma10,
        double pctFromSma20,
        boolean hasHourlyBars,
        boolean inWatchlist,
        String color
    ) {
    }

    public record HourlyBarDto(
        long time,
        double open,
        double high,
        double low,
        double close,
        double volume
    ) {
    }

    public record ChartResponse(
        String symbol,
        String name,
        String exchange,
        String sector,
        String industry,
        Long marketCap,
        boolean inWatchlist,
        List<HourlyBarDto> bars
    ) {
    }

    public record SyncStatusDto(
        boolean running,
        String phase,
        String message,
        int completed,
        int total,
        LocalDate lastDailySyncDate,
        long universeCount,
        long nextCallAtEpochMs,
        int dailyDaysFetched,
        int dailyDaysTarget,
        int hourlyTickersFetched,
        int hourlyTickersTotal,
        int universePagesFetched,
        boolean universeSyncedToday,
        boolean sectorsSyncedToday,
        long sectorsCount,
        boolean dailyUpToDate,
        LocalDate nextTradeDate,
        long nextFetchUnlockEpochMs,
        boolean autoSyncEnabled,
        int callsInLastMinute,
        int maxCallsPerMinute,
        long nextSlotFreeEpochMs,
        int sentimentDaysFetched,
        int sentimentMissingNewDays,
        boolean sentimentAutoSyncEnabled
    ) {
    }

    public record WatchlistToggleResponse(
        String symbol,
        boolean inWatchlist
    ) {
    }

    public record SyncLogEntry(
        String time,
        String level,
        String message
    ) {
    }

    public record BatchFetchRequest(
        List<String> symbols
    ) {
    }

    public record BatchFetchStatusDto(
        boolean running,
        String message,
        int completed,
        int total,
        long nextCallAtEpochMs,
        Map<String, List<String>> availability
    ) {
    }

    public record StockListRow(
        String symbol,
        String name,
        String exchange,
        String type,
        boolean inWatchlist
    ) {
    }

    public record AllStocksFetchStatusDto(
        boolean running,
        String message,
        int completed,
        int total,
        long nextCallAtEpochMs
    ) {
    }

    public record SentimentBreadthRow(
        LocalDate date,
        Double ma10,
        Double ma20,
        Double ma50,
        Double ma200
    ) {
    }
}
