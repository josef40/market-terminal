package josef.stockscreener.service;

import josef.stockscreener.model.SyncState;
import josef.stockscreener.repository.SyncStateRepository;
import josef.stockscreener.repository.TickerRepository;
import josef.stockscreener.service.MassiveClient.TickerItem;
import josef.stockscreener.service.MassiveClient.TickersPageResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;
import java.util.function.BooleanSupplier;
import java.util.function.IntConsumer;
import java.util.function.Consumer;

@Service
@RequiredArgsConstructor
@Slf4j
public class UniverseSectorSyncService {

    private static final Set<String> TARGET_EXCHANGES = Set.of("XNAS", "XNYS", "ARCX");
    private static final Set<String> TARGET_TYPES = Set.of("CS", "ADRC");
    private static final String STATE_UNIVERSE_SYNC = "UNIVERSE_LAST_SYNC";
    private static final String STATE_SECTORS_SYNC = "SECTORS_LAST_SYNC";
    private static final String STATE_UNIVERSE_NEXT_URL = "UNIVERSE_NEXT_URL";
    private static final String STATE_UNIVERSE_PAGES = "UNIVERSE_PAGES_DONE";

    private final MassiveClient massiveClient;
    private final NasdaqClient nasdaqClient;
    private final TickerRepository tickerRepository;
    private final SyncStateRepository syncStateRepository;
    private final JdbcTemplate jdbcTemplate;
    private final MarketCalendarService calendarService;
    private final SyncLogService syncLogService;

    public int getUniversePagesDone() {
        return syncStateRepository.findById(STATE_UNIVERSE_PAGES)
                .map(SyncState::getStateValue)
                .map(v -> {
                    try {
                        return Integer.parseInt(v);
                    } catch (NumberFormatException e) {
                        return 0;
                    }
                })
                .orElse(0);
    }

    public boolean needsUniverseRefresh() {
        if (tickerRepository.count() == 0) {
            return true;
        }
        LocalDate latestCompleted = calendarService.previousTradingDay(calendarService.todayEt());
        return syncStateRepository.findById(STATE_UNIVERSE_SYNC)
                .map(s -> s.getUpdatedAt() == null
                        || LocalDate.ofInstant(s.getUpdatedAt(), MarketCalendarService.ET_ZONE).isBefore(latestCompleted))
                .orElse(true);
    }

    public boolean needsSectorsRefresh() {
        if (tickerRepository.count() == 0) {
            return false;
        }
        if (!tickerRepository.existsBySectorIsNotNull() || !tickerRepository.existsByMarketCapIsNotNull()) {
            return true;
        }
        LocalDate latestCompleted = calendarService.previousTradingDay(calendarService.todayEt());
        return syncStateRepository.findById(STATE_SECTORS_SYNC)
                .map(s -> s.getUpdatedAt() == null
                        || LocalDate.ofInstant(s.getUpdatedAt(), MarketCalendarService.ET_ZONE).isBefore(latestCompleted))
                .orElse(false);
    }

    public void syncUniverse(BooleanSupplier stopCheck, IntConsumer onCompletedPages, Consumer<String> onMessage) {
        String nextUrl = syncStateRepository.findById(STATE_UNIVERSE_NEXT_URL)
                .map(SyncState::getStateValue)
                .filter(v -> v != null && !v.isBlank())
                .orElse(null);
        int pages = getUniversePagesDone();
        if (nextUrl == null) {
            pages = 0;
            syncStateRepository.deleteAllByIdInBatch(List.of(STATE_UNIVERSE_SYNC));
        }
        onMessage.accept(String.format("%d/? data", pages));

        do {
            if (stopCheck.getAsBoolean()) {
                return;
            }
            TickersPageResponse page = massiveClient.fetchTickersPage(nextUrl);
            if (page == null || page.results() == null) {
                break;
            }
            List<TickerItem> filtered = page.results().stream()
                    .filter(t -> t.ticker() != null
                            && t.primary_exchange() != null
                            && t.type() != null
                            && TARGET_EXCHANGES.contains(t.primary_exchange())
                            && TARGET_TYPES.contains(t.type()))
                    .toList();

            batchUpsertTickers(filtered);
            pages++;
            onCompletedPages.accept(pages);
            onMessage.accept(String.format("%d/? data", pages));
            syncLogService.addLog("OK", "Page " + pages + ": saved " + filtered.size() + " stocks");
            nextUrl = page.next_url();

            syncStateRepository.save(new SyncState(STATE_UNIVERSE_PAGES, String.valueOf(pages), Instant.now()));
            if (nextUrl != null && !nextUrl.isBlank()) {
                syncStateRepository.save(new SyncState(STATE_UNIVERSE_NEXT_URL, nextUrl, Instant.now()));
            }
        } while (nextUrl != null && !nextUrl.isBlank());

        syncStateRepository.deleteAllByIdInBatch(List.of(STATE_UNIVERSE_NEXT_URL));
        syncStateRepository.save(new SyncState(STATE_UNIVERSE_SYNC, Instant.now().toString(), Instant.now()));

        try {
            int updated = syncSectors(stopCheck);
            syncLogService.addLog("OK", "Updated sector & industry for " + updated + " stocks from Nasdaq");
        } catch (Exception e) {
            log.warn("Nasdaq sector sync failed during universe sync", e);
            syncLogService.addLog("WARN", "Nasdaq sector sync skipped: "
                    + (e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName()));
        }
    }

    public int syncSectors(BooleanSupplier stopCheck) {
        List<NasdaqClient.StockSector> sectors = nasdaqClient.fetchAllStockSectors();
        if (sectors.isEmpty()) {
            return 0;
        }
        String sql = "UPDATE ticker SET sector = ?, industry = ?, market_cap = ? WHERE symbol = ?";
        int chunkSize = 500;
        int updatedTotal = 0;
        for (int i = 0; i < sectors.size(); i += chunkSize) {
            if (stopCheck.getAsBoolean()) {
                break;
            }
            List<NasdaqClient.StockSector> chunk = sectors.subList(i, Math.min(i + chunkSize, sectors.size()));
            int[][] counts = jdbcTemplate.batchUpdate(sql, chunk, chunk.size(), (ps, item) -> {
                ps.setString(1, truncate(item.sector(), 128));
                ps.setString(2, truncate(item.industry(), 256));
                ps.setObject(3, item.marketCap(), java.sql.Types.BIGINT);
                ps.setString(4, item.symbol());
            });
            for (int[] batch : counts) {
                for (int c : batch) {
                    if (c > 0) {
                        updatedTotal += c;
                    }
                }
            }
        }
        if (!stopCheck.getAsBoolean()) {
            syncStateRepository.save(new SyncState(STATE_SECTORS_SYNC, Instant.now().toString(), Instant.now()));
        }
        return updatedTotal;
    }

    private void batchUpsertTickers(List<TickerItem> items) {
        if (items.isEmpty()) {
            return;
        }
        String sql = """
                INSERT INTO ticker (symbol, name, primary_exchange, type, active, details_synced)
                VALUES (?, ?, ?, ?, true, false)
                ON CONFLICT (symbol) DO UPDATE SET
                    name = EXCLUDED.name,
                    primary_exchange = EXCLUDED.primary_exchange,
                    type = EXCLUDED.type,
                    active = true
                """;
        jdbcTemplate.batchUpdate(sql, items, 500, (ps, item) -> {
            ps.setString(1, item.ticker());
            ps.setString(2, truncate(item.name(), 255));
            ps.setString(3, item.primary_exchange());
            ps.setString(4, item.type());
        });
    }

    private static String truncate(String s, int maxLen) {
        if (s == null) {
            return null;
        }
        return s.length() <= maxLen ? s : s.substring(0, maxLen);
    }
}
