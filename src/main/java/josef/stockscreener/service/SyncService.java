package josef.stockscreener.service;

import josef.stockscreener.dto.ChartDtos.ScreenerRow;
import josef.stockscreener.dto.ChartDtos.SyncStatusDto;
import josef.stockscreener.model.SyncState;
import josef.stockscreener.model.Ticker;
import josef.stockscreener.repository.DailyBarRepository;
import josef.stockscreener.repository.SyncStateRepository;
import josef.stockscreener.repository.TickerRepository;
import josef.stockscreener.service.MassiveClient.GroupedBar;
import josef.stockscreener.service.MassiveClient.GroupedDailyResponse;
import jakarta.annotation.PostConstruct;
import josef.stockscreener.service.MassiveClient.HourlyAggsResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.sql.Date;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicBoolean;

@Service
@RequiredArgsConstructor
@Slf4j
public class SyncService {

    private static final ZoneId ET_ZONE = MarketCalendarService.ET_ZONE;
    private static final String STATE_AUTO_SYNC_ENABLED = "AUTO_SYNC_ENABLED";
    private static final String STATE_MARKET_AUTO_SYNC = "MARKET_NEW_AUTO_SYNC";

    private final MassiveClient massiveClient;
    private final TickerRepository tickerRepository;
    private final DailyBarRepository dailyBarRepository;
    private final SyncStateRepository syncStateRepository;
    private final ScreenerService screenerService;
    private final ScreenerBackupService screenerBackupService;
    private final CustomIndexService customIndexService;
    private final JdbcTemplate jdbcTemplate;
    private final MarketCalendarService calendarService;
    private final SyncLogService syncLogService;
    private final ChartFetchService chartFetchService;
    private final IndicesSectorsSyncService indicesSectorsSyncService;
    private final UniverseSectorSyncService universeSectorSyncService;

    private final AtomicBoolean running = new AtomicBoolean(false);
    private final AtomicBoolean stopRequested = new AtomicBoolean(false);
    private final AtomicBoolean checkNowRequested = new AtomicBoolean(false);
    private volatile Thread activeSyncThread = null;

    private volatile String phase = "IDLE";
    private volatile String message = "Ready";
    private volatile int completed = 0;
    private volatile int total = 0;
    private volatile List<String> upcomingSymbols = List.of();

    @PostConstruct
    void registerWithRateLimiter() {
        massiveClient.addBackgroundBusyCheck(() -> {
            if (!running.get() || "WAITING_DATA".equals(phase)) {
                return false;
            }
            return isAutoSyncEnabled() || (phase != null && phase.startsWith("MARKET") && isMarketAutoSyncEnabled());
        });
    }

    private void addLog(String level, String text) {
        syncLogService.addLog(level, text);
    }

    public SyncStatusDto getStatus() {
        List<LocalDate> dates = dailyBarRepository.findDistinctTradeDatesDesc();
        LocalDate latest = dates.isEmpty() ? null : dates.getFirst();
        LocalDate todayEt = LocalDate.now(ET_ZONE);
        LocalDate latestCompletedTradingDay = previousTradingDay(todayEt);
        int missingRecentDays = 0;
        LocalDate check = latestCompletedTradingDay;
        for (int i = 0; i < 7; i++) {
            if (check.getDayOfWeek() != DayOfWeek.SATURDAY
                    && check.getDayOfWeek() != DayOfWeek.SUNDAY
                    && !isKnownHoliday(check)
                    && !dates.contains(check)) {
                missingRecentDays++;
            } else if (dates.contains(check)) {
                break;
            }
            check = check.minusDays(1);
        }
        int dailyDays = Math.max(0, Math.min(20, dates.size()) - missingRecentDays);

        int hourlyFetched = 0;
        int hourlyTotal = 0;
        if (!dates.isEmpty()) {
            List<ScreenerRow> screened = screenerService.screen(
                    1_000_000.0, 4.0, "ABOVE_10_OR_20",
                    ScreenerService.DEFAULT_EXCHANGES, ScreenerService.DEFAULT_TYPES);
            hourlyTotal = screened.size();
            if (!screened.isEmpty() && latest != null) {
                List<String> symbols = screened.stream().map(ScreenerRow::symbol).toList();
                hourlyFetched = (int) tickerRepository.countBySymbolInAndLastHourlySyncDateGreaterThanEqual(symbols, latest);
            }
        }

        int universePages = universeSectorSyncService.getUniversePagesDone();
        boolean universeSyncedToday = !needsUniverseRefresh();
        boolean sectorsSyncedToday = !needsSectorsRefresh();
        long sectorsCount = tickerRepository.countBySectorIsNotNull();
        boolean dailyUpToDate = dailyDays >= 20 && latest != null && !latest.isBefore(latestCompletedTradingDay);

        LocalDate nextDate = dailyUpToDate
                ? nextTradingDay(latestCompletedTradingDay)
                : latestCompletedTradingDay;
        long nextUnlockMs = dailyUpToDate
                ? nextDate.plusDays(1).atStartOfDay(ET_ZONE).toInstant().toEpochMilli()
                : 0L;
        boolean autoSync = isAutoSyncEnabled();

        List<LocalDate> groupedDates = getGroupedDailyDates();
        int marketDaysFetched = groupedDates.size();
        LocalDate maxGrouped = groupedDates.stream().max(LocalDate::compareTo).orElse(null);
        int marketMissingNewDays = getMissingNewTradingDates(maxGrouped).size();
        boolean marketAutoSync = isMarketAutoSyncEnabled();

        return new SyncStatusDto(
                running.get(),
                phase,
                message,
                completed,
                total,
                latest,
                tickerRepository.count(),
                massiveClient.getNextSlotEpochMs(),
                dailyDays,
                20,
                hourlyFetched,
                hourlyTotal,
                universePages,
                universeSyncedToday,
                sectorsSyncedToday,
                sectorsCount,
                dailyUpToDate,
                nextDate,
                nextUnlockMs,
                autoSync,
                massiveClient.getCallsInLastMinute(),
                massiveClient.getMaxCallsPerMinute(),
                massiveClient.getNextSlotFreeEpochMs(),
                marketDaysFetched,
                marketMissingNewDays,
                marketAutoSync,
                running.get() ? upcomingSymbols : List.of());
    }

    public void requestStop() {
        syncStateRepository.save(new SyncState(STATE_AUTO_SYNC_ENABLED, "false", Instant.now()));
        if (running.get()) {
            stopRequested.set(true);
            message = "Stopping";
            addLog("WARN", "Stop requested by user (Auto-sync disabled)");
            Thread t = activeSyncThread;
            if (t != null) {
                t.interrupt();
            }
        }
    }

    public boolean startTickersSyncAsync() {
        if (!running.compareAndSet(false, true)) {
            return false;
        }
        stopRequested.set(false);
        addLog("INFO", "Started Sync Data (stock list)");
        CompletableFuture.runAsync(() -> {
            activeSyncThread = Thread.currentThread();
            try {
                phase = "UNIVERSE";
                completed = 0;
                total = 0;
                syncUniverse();
                if (!stopRequested.get()) {
                    phase = "IDLE";
                    message = "Stock list sync complete";
                    addLog("OK", "Sync Data complete (" + tickerRepository.count() + " stocks)");
                }
            } catch (Exception e) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped";
                } else {
                    log.error("Tickers sync failed", e);
                    phase = "ERROR";
                    message = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                    addLog("ERROR", "Sync Data failed: " + message);
                }
            } finally {
                activeSyncThread = null;
                running.set(false);
            }
        });
        return true;
    }

    public boolean startSectorsSyncAsync() {
        if (!running.compareAndSet(false, true)) {
            return false;
        }
        stopRequested.set(false);
        addLog("INFO", "Started Sync Sectors (Nasdaq)");
        CompletableFuture.runAsync(() -> {
            activeSyncThread = Thread.currentThread();
            try {
                phase = "SECTORS";
                completed = 0;
                total = 0;
                message = "Fetching sectors from Nasdaq...";
                int updated = syncSectorsInternal();
                if (!stopRequested.get()) {
                    phase = "IDLE";
                    message = "Sectors sync complete (" + updated + " stocks)";
                    addLog("OK", "Sync Sectors complete (" + updated + " stocks updated)");
                }
            } catch (Exception e) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped";
                } else {
                    log.error("Sectors sync failed", e);
                    phase = "ERROR";
                    message = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                    addLog("ERROR", "Sync Sectors failed: " + message);
                }
            } finally {
                activeSyncThread = null;
                running.set(false);
            }
        });
        return true;
    }

    public boolean isMarketAutoSyncEnabled() {
        return syncStateRepository.findById(STATE_MARKET_AUTO_SYNC)
                .map(s -> "true".equalsIgnoreCase(s.getStateValue()))
                .orElse(true);
    }

    public void setMarketAutoSyncEnabled(boolean enabled) {
        syncStateRepository.save(new SyncState(STATE_MARKET_AUTO_SYNC, String.valueOf(enabled), Instant.now()));
    }

    private List<LocalDate> getMissingNewTradingDates(LocalDate maxStoredDate) {
        return calendarService.getMissingNewTradingDates(maxStoredDate);
    }

    public boolean startMarketNewFillAsync() {
        if (!running.compareAndSet(false, true)) {
            return false;
        }
        stopRequested.set(false);
        addLog("INFO", "Started US Market New Fill");
        CompletableFuture.runAsync(() -> {
            activeSyncThread = Thread.currentThread();
            try {
                runMarketNewFillInternal();
            } catch (Exception e) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped";
                } else {
                    log.error("US Market new fill failed", e);
                    phase = "ERROR";
                    message = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                    addLog("ERROR", "US Market new fill failed: " + message);
                }
            } finally {
                activeSyncThread = null;
                running.set(false);
            }
        });
        return true;
    }

    private void runMarketNewFillInternal() {
        if (!massiveClient.isConfigured()) {
            throw new IllegalStateException("MASSIVE_API_KEY is missing in .env");
        }
        phase = "MARKET_NEW";
        List<LocalDate> groupedDates = getGroupedDailyDates();
        LocalDate maxGrouped = groupedDates.stream().max(LocalDate::compareTo).orElse(null);
        List<LocalDate> missing = getMissingNewTradingDates(maxGrouped);
        if (missing.isEmpty()) {
            phase = "IDLE";
            message = "US Market daily bars up to date";
            return;
        }
        completed = 0;
        total = missing.size();
        int newlyFetched = 0;
        message = "0/" + total + " new days fetched";
        try {
            for (LocalDate date : missing) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped (" + completed + "/" + total + " new days)";
                    return;
                }
                try {
                    GroupedDailyResponse resp = massiveClient.fetchGroupedDaily(date);
                    if (resp != null && resp.results() != null && !resp.results().isEmpty()) {
                        batchInsertDailyBars(date, resp.results());
                        newlyFetched++;
                        addLog("OK", date + ": saved " + resp.results().size() + " daily bars (US Market new fill)");
                    } else {
                        markHoliday(date);
                        addLog("INFO", date + ": no trading data (holiday), skipped");
                    }
                } catch (org.springframework.web.client.HttpClientErrorException.NotFound e) {
                    markHoliday(date);
                    addLog("INFO", date + ": market holiday, skipped");
                }
                completed++;
                message = completed + "/" + total + " new days fetched";
            }
            phase = "IDLE";
            message = "US Market new fill complete (" + newlyFetched + " days)";
            addLog("OK", "US Market New Fill finished (" + newlyFetched + " days)");
        } finally {
            if (newlyFetched > 0) {
                customIndexService.refreshCustomIndices();
            }
        }
    }

    public boolean startMarketHistorySyncAsync() {
        if (!running.compareAndSet(false, true)) {
            return false;
        }
        stopRequested.set(false);
        addLog("INFO", "Started US Market Max History Sync");
        CompletableFuture.runAsync(() -> {
            activeSyncThread = Thread.currentThread();
            try {
                runMarketHistorySyncInternal();
            } catch (Exception e) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped";
                } else {
                    log.error("US Market history sync failed", e);
                    phase = "ERROR";
                    message = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                    addLog("ERROR", "US Market history sync failed: " + message);
                }
            } finally {
                activeSyncThread = null;
                running.set(false);
            }
        });
        return true;
    }

    public boolean startDailySyncAsync() {
        if (!running.compareAndSet(false, true)) {
            return false;
        }
        stopRequested.set(false);
        addLog("INFO", "Started Sync Daily");
        CompletableFuture.runAsync(() -> {
            activeSyncThread = Thread.currentThread();
            try {
                runDailySyncInternal();
            } catch (Exception e) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped";
                } else {
                    log.error("Daily sync failed", e);
                    phase = "ERROR";
                    message = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                    addLog("ERROR", "Sync Daily failed: " + message);
                }
            } finally {
                activeSyncThread = null;
                running.set(false);
            }
        });
        return true;
    }

    public boolean startFullOvernightSyncAsync() {
        if (!running.compareAndSet(false, true)) {
            return false;
        }
        stopRequested.set(false);
        addLog("INFO", "Started Sync Hourly");
        CompletableFuture.runAsync(() -> {
            activeSyncThread = Thread.currentThread();
            try {
                runHourlySyncInternal(1_000_000.0, 4.0, "ABOVE_10_OR_20");
            } catch (Exception e) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped";
                } else {
                    log.error("Hourly sync failed", e);
                    phase = "ERROR";
                    message = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                    addLog("ERROR", "Sync Hourly failed: " + message);
                }
            } finally {
                activeSyncThread = null;
                running.set(false);
            }
        });
        return true;
    }

    public boolean isAutoSyncEnabled() {
        return syncStateRepository.findById(STATE_AUTO_SYNC_ENABLED)
                .map(s -> !"false".equalsIgnoreCase(s.getStateValue()))
                .orElse(true);
    }

    public void setAutoSyncEnabled(boolean enabled) {
        syncStateRepository.save(new SyncState(STATE_AUTO_SYNC_ENABLED, String.valueOf(enabled), Instant.now()));
        addLog("INFO", "Auto-sync " + (enabled ? "enabled (syncs on startup)" : "disabled"));
        if (enabled) {
            triggerAutoSyncIfNeeded("Auto-sync enabled");
        }
    }

    @EventListener(ApplicationReadyEvent.class)
    public void catchUpAutoSyncOnStartup() {
        indicesSectorsSyncService.cleanupWeekendBars();
        syncStateRepository.save(new SyncState(STATE_AUTO_SYNC_ENABLED, "true", Instant.now()));
        triggerAutoSyncIfNeeded("Startup sync");
    }

    @Scheduled(cron = "0 0 0 * * *", zone = "America/New_York")
    public void scheduledMidnightEtSync() {
        triggerAutoSyncIfNeeded("Scheduled 00:00 ET sync");
    }

    private void triggerAutoSyncIfNeeded(String reason) {
        if (!isAutoSyncEnabled() || !massiveClient.isConfigured()) {
            return;
        }
        LocalDate latestCompleted = previousTradingDay(LocalDate.now(ET_ZONE));
        boolean dailyMissing = !dailyBarRepository.existsByTradeDate(latestCompleted)
                && !isKnownHoliday(latestCompleted);
        boolean hourlyPending = hasPendingHourlySync(latestCompleted);
        if (needsUniverseRefresh() || needsSectorsRefresh() || dailyMissing || hourlyPending) {
            startAutoSyncPipelineAsync(reason);
        }
    }

    private boolean hasPendingHourlySync(LocalDate latestTradeDate) {
        if (dailyBarRepository.findDistinctTradeDatesDesc().isEmpty()) {
            return false;
        }
        List<ScreenerRow> candidates = screenerService.screen(
                1_000_000.0, 4.0, "ABOVE_10_OR_20",
                ScreenerService.DEFAULT_EXCHANGES, ScreenerService.DEFAULT_TYPES);
        return !filterPendingHourlySync(candidates, latestTradeDate).isEmpty();
    }

    private List<ScreenerRow> filterPendingHourlySync(List<ScreenerRow> candidates, LocalDate latestTradeDate) {
        if (candidates.isEmpty()) {
            return List.of();
        }
        List<String> symbols = candidates.stream().map(ScreenerRow::symbol).toList();
        Map<String, LocalDate> syncDates = new HashMap<>();
        for (Ticker t : tickerRepository.findAllById(symbols)) {
            if (t.getLastHourlySyncDate() != null) {
                syncDates.put(t.getSymbol(), t.getLastHourlySyncDate());
            }
        }
        return candidates.stream()
                .filter(r -> {
                    LocalDate lastSync = syncDates.get(r.symbol());
                    return lastSync == null || lastSync.isBefore(latestTradeDate);
                })
                .toList();
    }

    public boolean startAutoSyncPipelineAsync(String reason) {
        if (!running.compareAndSet(false, true)) {
            return false;
        }
        stopRequested.set(false);
        checkNowRequested.set(false);
        phase = "CHECKING";
        completed = 0;
        total = 0;
        message = "Starting auto-sync...";
        addLog("INFO", "Auto-sync started (" + reason + ")");
        CompletableFuture.runAsync(() -> {
            activeSyncThread = Thread.currentThread();
            try {
                LocalDate latestCompleted = previousTradingDay(LocalDate.now(ET_ZONE));
                int existingCount = dailyBarRepository.findDistinctTradeDatesDesc().size();

                if (existingCount >= 20 && !dailyBarRepository.existsByTradeDate(latestCompleted)
                        && !isKnownHoliday(latestCompleted)) {
                    int maxAttempts = 13; // 1 initial check + 12 x 5m retries = 60 minutes
                    for (int attempt = 1; attempt <= maxAttempts; attempt++) {
                        phase = "CHECKING";
                        completed = 0;
                        total = 0;
                        message = "Checking Massive for " + latestCompleted + "...";
                        boolean available = probeLatestDailyData(latestCompleted);
                        if (stopRequested.get()) {
                            phase = "STOPPED";
                            message = "Stopped";
                            return;
                        }
                        if (available) {
                            break;
                        }
                        if (attempt < maxAttempts) {
                            phase = "WAITING_DATA";
                            message = String.format("No Massive data for %s yet, retrying in 5m (%d/%d)",
                                    latestCompleted, attempt, maxAttempts - 1);
                            addLog("WARN", "Auto-sync: Massive data not ready for " + latestCompleted
                                    + ", waiting 5 min (attempt " + attempt + "/" + (maxAttempts - 1) + ")");
                            try {
                                Thread.sleep(5 * 60_000L);
                            } catch (InterruptedException ie) {
                                if (stopRequested.get()) {
                                    Thread.currentThread().interrupt();
                                    phase = "STOPPED";
                                    message = "Stopped";
                                    return;
                                }
                                if (checkNowRequested.compareAndSet(true, false)) {
                                    Thread.interrupted();
                                    addLog("INFO", "Manual check requested, checking Massive now");
                                    continue;
                                }
                                Thread.currentThread().interrupt();
                                return;
                            }
                        }
                    }

                    if (!dailyBarRepository.existsByTradeDate(latestCompleted)) {
                        phase = "NO_NEW_DATA";
                        message = "No new Massive data for " + latestCompleted + " yet";
                        addLog("WARN", "Auto-sync: Massive has no new daily data for " + latestCompleted
                                + " after 60m retries (holiday or delayed).");
                        return;
                    }
                }

                runSyncPipelineTail(latestCompleted, "Auto-sync");
            } catch (Exception e) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped";
                } else {
                    log.error("Auto-sync failed", e);
                    phase = "ERROR";
                    message = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                    addLog("ERROR", "Auto-sync failed: " + message);
                }
            } finally {
                activeSyncThread = null;
                running.set(false);
            }
        });
        return true;
    }

    public boolean checkForNewDataAsync() {
        if (running.get()) {
            if ("WAITING_DATA".equals(phase)) {
                Thread t = activeSyncThread;
                if (t != null) {
                    checkNowRequested.set(true);
                    message = "Checking Massive now...";
                    t.interrupt();
                    return true;
                }
            }
            return false;
        }
        if (!running.compareAndSet(false, true)) {
            return false;
        }
        stopRequested.set(false);
        checkNowRequested.set(false);
        addLog("INFO", "Checking Massive for new data");
        CompletableFuture.runAsync(() -> {
            activeSyncThread = Thread.currentThread();
            try {
                LocalDate latestCompleted = previousTradingDay(LocalDate.now(ET_ZONE));
                if (dailyBarRepository.existsByTradeDate(latestCompleted)) {
                    if (!isAutoSyncEnabled() || (!needsUniverseRefresh() && !needsSectorsRefresh() && !hasPendingHourlySync(latestCompleted))) {
                        phase = "UP_TO_DATE";
                        message = "Latest date " + latestCompleted + " synced";
                        addLog("OK", "Latest date " + latestCompleted + " synced");
                        return;
                    }
                } else {
                    phase = "CHECKING";
                    completed = 0;
                    total = 0;
                    message = "Checking Massive for " + latestCompleted + "...";
                    boolean available = probeLatestDailyData(latestCompleted);
                    if (stopRequested.get()) {
                        phase = "STOPPED";
                        message = "Stopped";
                        return;
                    }
                    if (!available) {
                        phase = "NO_NEW_DATA";
                        message = "No new Massive data for " + latestCompleted + " yet";
                        addLog("WARN", "No new Massive data for " + latestCompleted + " yet");
                        return;
                    }
                    if (!isAutoSyncEnabled()) {
                        phase = "UP_TO_DATE";
                        message = "Synced " + latestCompleted;
                        addLog("OK", "Synced daily data for " + latestCompleted);
                        return;
                    }
                }

                runSyncPipelineTail(latestCompleted, "Check & sync");
            } catch (Exception e) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped";
                } else {
                    log.error("Check for new data failed", e);
                    phase = "ERROR";
                    message = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                    addLog("ERROR", "Check failed: " + message);
                }
            } finally {
                activeSyncThread = null;
                running.set(false);
            }
        });
        return true;
    }

    private void runSyncPipelineTail(LocalDate latestCompleted, String logLabel) {
        if (needsUniverseRefresh()) {
            phase = "UNIVERSE";
            completed = 0;
            total = 0;
            syncUniverse();
            if (stopRequested.get()) {
                phase = "STOPPED";
                message = "Stopped";
                return;
            }
            addLog("OK", logLabel + ": stock list complete (" + tickerRepository.count() + " stocks)");
        } else if (needsSectorsRefresh()) {
            phase = "SECTORS";
            completed = 0;
            total = 0;
            message = "Fetching sectors from Nasdaq...";
            try {
                int updated = syncSectorsInternal();
                addLog("OK", logLabel + ": updated sector & industry for " + updated + " stocks from Nasdaq");
            } catch (Exception e) {
                log.warn("Nasdaq sector sync failed", e);
                addLog("WARN", logLabel + ": Nasdaq sector sync skipped: "
                        + (e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName()));
            }
        }

        runDailySyncInternal();
        if (stopRequested.get()) {
            return;
        }

        if (!dailyBarRepository.existsByTradeDate(latestCompleted)) {
            phase = "NO_NEW_DATA";
            message = "No new Massive data for " + latestCompleted + " yet";
            addLog("WARN", logLabel + ": Massive has no new daily data for " + latestCompleted
                    + " yet. Skipping hourly sync.");
            return;
        }

        runHourlySyncInternal(1_000_000.0, 4.0, "ABOVE_10_OR_20");
        if (!stopRequested.get()) {
            addLog("OK", logLabel + " finished");
            if (isMarketAutoSyncEnabled()) {
                List<LocalDate> grouped = getGroupedDailyDates();
                LocalDate maxGrouped = grouped.stream().max(LocalDate::compareTo).orElse(null);
                if (!getMissingNewTradingDates(maxGrouped).isEmpty()) {
                    addLog("INFO", "Post-auto-sync: catching up US Market new days");
                    runMarketNewFillInternal();
                }
            }
            if (!stopRequested.get()
                    && indicesSectorsSyncService.isAutoSyncEnabled()
                    && indicesSectorsSyncService.countMissingNewDays() > 0) {
                addLog("INFO", "Post-auto-sync: catching up Indices & Sectors new days");
                indicesSectorsSyncService.runNewFillInternal(stopRequested::get);
            }
        }
    }

    private boolean probeLatestDailyData(LocalDate targetDate) {
        if (!massiveClient.isConfigured()) {
            throw new IllegalStateException("MASSIVE_API_KEY is missing in .env");
        }
        if (dailyBarRepository.existsByTradeDate(targetDate)) {
            return true;
        }
        try {
            GroupedDailyResponse resp = massiveClient.fetchGroupedDaily(targetDate);
            if (resp != null && resp.results() != null && !resp.results().isEmpty()) {
                batchInsertDailyBars(targetDate, resp.results());
                customIndexService.refreshCustomIndices();
                addLog("OK", targetDate + ": saved " + resp.results().size() + " daily bars");
                return true;
            }
        } catch (org.springframework.web.client.HttpClientErrorException.NotFound e) {
            log.info("Massive data not yet available for {}", targetDate);
        }
        return false;
    }


    private void runDailySyncInternal() {
        if (!massiveClient.isConfigured()) {
            throw new IllegalStateException("MASSIVE_API_KEY is missing in .env");
        }

        phase = "DAILY";
        LocalDate todayEt = LocalDate.now(ET_ZONE);
        int existingCount = dailyBarRepository.findDistinctTradeDatesDesc().size();

        if (existingCount < 20) {
            int daysHave = existingCount;
            completed = daysHave;
            total = 20;
            message = String.format("%d/20 days fetched", daysHave);

            LocalDate cursor = todayEt.minusDays(1);
            for (int i = 0; i < 45 && daysHave < 20; i++) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped during daily sync";
                    return;
                }
                if (cursor.getDayOfWeek() != DayOfWeek.SATURDAY
                        && cursor.getDayOfWeek() != DayOfWeek.SUNDAY
                        && !dailyBarRepository.existsByTradeDate(cursor)
                        && !isKnownHoliday(cursor)) {
                    try {
                        GroupedDailyResponse resp = massiveClient.fetchGroupedDaily(cursor);
                        if (resp != null && resp.results() != null && !resp.results().isEmpty()) {
                            batchInsertDailyBars(cursor, resp.results());
                            daysHave++;
                            completed = daysHave;
                            message = String.format("%d/20 days fetched", daysHave);
                            addLog("OK",
                                    cursor + ": saved " + resp.results().size() + " daily bars (" + daysHave + "/20)");
                        } else {
                            markHoliday(cursor);
                            addLog("INFO", cursor + ": no trading data (holiday), skipped");
                        }
                    } catch (org.springframework.web.client.HttpClientErrorException.NotFound e) {
                        markHoliday(cursor);
                        log.info("Market holiday / no data for {}", cursor);
                        addLog("INFO", cursor + ": market holiday, skipped");
                    }
                }
                cursor = cursor.minusDays(1);
            }
        } else {
            List<LocalDate> candidates = new ArrayList<>();
            LocalDate cursor = todayEt.minusDays(1);
            for (int i = 0; i < 7; i++) {
                if (cursor.getDayOfWeek() != DayOfWeek.SATURDAY
                        && cursor.getDayOfWeek() != DayOfWeek.SUNDAY
                        && !dailyBarRepository.existsByTradeDate(cursor)) {
                    candidates.add(cursor);
                }
                cursor = cursor.minusDays(1);
            }

            completed = 0;
            total = candidates.size();
            for (LocalDate date : candidates) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped during daily sync";
                    return;
                }
                message = String.format("%d/%d days fetched", completed, total);
                try {
                    GroupedDailyResponse resp = massiveClient.fetchGroupedDaily(date);
                    if (resp != null && resp.results() != null && !resp.results().isEmpty()) {
                        batchInsertDailyBars(date, resp.results());
                        addLog("OK", date + ": saved " + resp.results().size() + " daily bars");
                    }
                } catch (org.springframework.web.client.HttpClientErrorException.NotFound e) {
                    log.info("Market holiday / no data for {}", date);
                    addLog("INFO", date + ": market holiday, skipped");
                }
                completed++;
                message = String.format("%d/%d days fetched", completed, total);
            }
        }

        customIndexService.refreshCustomIndices();
        phase = "IDLE";
        message = "Daily sync complete";
        addLog("OK", "Sync Daily finished");
    }

    private List<LocalDate> getGroupedDailyDates() {
        return jdbcTemplate.query(
            "SELECT trade_date FROM daily_bar GROUP BY trade_date HAVING COUNT(*) >= 100",
            (rs, rowNum) -> rs.getDate("trade_date").toLocalDate()
        );
    }

    private void runMarketHistorySyncInternal() {
        if (!massiveClient.isConfigured()) {
            throw new IllegalStateException("MASSIVE_API_KEY is missing in .env");
        }
        phase = "MARKET_HISTORY";
        LocalDate todayEt = LocalDate.now(ET_ZONE);
        LocalDate minFloor = LocalDate.of(1990, 1, 1);
        java.util.Set<LocalDate> groupedDates = new java.util.HashSet<>(getGroupedDailyDates());
        int daysHave = groupedDates.size();
        int newlyFetched = 0;
        completed = daysHave;
        total = 0;
        message = daysHave + " days fetched";

        try {
            LocalDate cursor = todayEt.minusDays(1);
            while (!cursor.isBefore(minFloor)) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = "Stopped (" + daysHave + " days)";
                    return;
                }
                if (cursor.getDayOfWeek() != DayOfWeek.SATURDAY
                        && cursor.getDayOfWeek() != DayOfWeek.SUNDAY
                        && !groupedDates.contains(cursor)
                        && !isKnownHoliday(cursor)) {
                    try {
                        GroupedDailyResponse resp = massiveClient.fetchGroupedDaily(cursor);
                        if (resp != null && resp.results() != null && !resp.results().isEmpty()) {
                            batchInsertDailyBars(cursor, resp.results());
                            daysHave++;
                            newlyFetched++;
                            completed = daysHave;
                            message = daysHave + " days fetched (" + cursor + ")";
                            addLog("OK", cursor + ": saved " + resp.results().size() + " daily bars (" + daysHave + " days total)");
                        } else {
                            markHoliday(cursor);
                            addLog("INFO", cursor + ": no trading data (holiday), skipped");
                        }
                    } catch (org.springframework.web.client.HttpClientErrorException.NotFound e) {
                        markHoliday(cursor);
                        addLog("INFO", cursor + ": market holiday, skipped");
                    } catch (org.springframework.web.client.HttpClientErrorException.Forbidden e) {
                        addLog("WARN", "Reached Massive historical limit at " + daysHave + " days (" + cursor + ")");
                        break;
                    }
                }
                cursor = cursor.minusDays(1);
            }
            phase = "IDLE";
            message = "US Market sync complete (" + daysHave + " days)";
            addLog("OK", "US Market Max History Sync finished (" + daysHave + " days)");
        } finally {
            if (newlyFetched > 0) {
                customIndexService.refreshCustomIndices();
            }
        }
    }

    private void runHourlySyncInternal(double minDollarVol, double minAdrPct, String maFilter) {
        List<LocalDate> dates = dailyBarRepository.findDistinctTradeDatesDesc();
        if (dates.isEmpty()) {
            phase = "IDLE";
            message = "No daily bars available yet";
            return;
        }
        LocalDate latestTradeDate = dates.getFirst();
        phase = "HOURLY";
        message = "Preparing hourly sync...";

        List<ScreenerRow> candidates = screenerService.screen(
                minDollarVol,
                minAdrPct,
                maFilter,
                ScreenerService.DEFAULT_EXCHANGES,
                ScreenerService.DEFAULT_TYPES);

        List<ScreenerRow> pending = filterPendingHourlySync(candidates, latestTradeDate);

        int totalScreened = candidates.size();
        int alreadySynced = totalScreened - pending.size();
        completed = alreadySynced;
        total = totalScreened;
        addLog("INFO", pending.size() + " stocks queued for hourly sync (" + alreadySynced + "/" + totalScreened
                + " done, " + latestTradeDate + ")");

        // Fetch ahead: up to one full minute's worth of calls are requested in parallel, so the
        // API slots are spent immediately while earlier results are still being written to the DB.
        int lookahead = Math.max(1, massiveClient.getMaxCallsPerMinute());
        ExecutorService fetchPool = Executors.newFixedThreadPool(lookahead, r -> {
            Thread t = new Thread(r, "hourly-fetch");
            t.setDaemon(true);
            return t;
        });
        List<Future<HourlyAggsResponse>> futures = new ArrayList<>(Collections.nCopies(pending.size(), null));
        int submitted = 0;
        try {
            for (int i = 0; i < pending.size(); i++) {
                if (stopRequested.get()) {
                    phase = "STOPPED";
                    message = String.format("Stopped at %d / %d", completed, total);
                    addLog("WARN", "Sync Hourly stopped at " + completed + "/" + total);
                    return;
                }
                while (submitted < pending.size() && submitted < i + lookahead) {
                    String sym = pending.get(submitted).symbol();
                    futures.set(submitted, fetchPool.submit(
                            () -> chartFetchService.fetchHourlyAggs(sym, latestTradeDate, false)));
                    submitted++;
                }
                upcomingSymbols = pending.subList(i, Math.min(pending.size(), i + lookahead)).stream()
                        .map(ScreenerRow::symbol)
                        .toList();

                ScreenerRow row = pending.get(i);
                message = String.format("%d/%d (%s) fetched", completed, total, row.symbol());
                try {
                    HourlyAggsResponse aggs = futures.get(i).get();
                    chartFetchService.storeHourlyAggs(row.symbol(), latestTradeDate, false, aggs);
                    completed++;
                    addLog("OK", row.symbol() + " (" + completed + "/" + total + "): hourly bars synced");
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    phase = "STOPPED";
                    message = String.format("Stopped at %d / %d", completed, total);
                    addLog("WARN", "Sync Hourly stopped at " + completed + "/" + total);
                    return;
                } catch (ExecutionException e) {
                    completed++;
                    Throwable cause = e.getCause() != null ? e.getCause() : e;
                    log.warn("Failed hourly sync for {}: {}", row.symbol(), cause.getMessage());
                    addLog("ERROR", row.symbol() + " failed: " + cause.getMessage());
                } catch (Exception e) {
                    completed++;
                    log.warn("Failed hourly sync for {}: {}", row.symbol(), e.getMessage());
                    addLog("ERROR", row.symbol() + " failed: " + e.getMessage());
                }
                message = String.format("%d/%d (%s) fetched", completed, total, row.symbol());
            }
        } finally {
            fetchPool.shutdownNow();
            upcomingSymbols = List.of();
        }

        phase = "IDLE";
        message = String.format("Hourly sync complete (%d tickers)", completed);
        addLog("OK", "Sync Hourly complete (" + completed + " stocks)");
        try {
            screenerBackupService.backupScreenerData();
            addLog("OK", "Screener backup saved (backup schema)");
        } catch (Exception e) {
            log.warn("Screener backup failed", e);
            addLog("WARN", "Screener backup failed: " + (e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName()));
        }
    }


    private void syncUniverse() {
        universeSectorSyncService.syncUniverse(stopRequested::get, p -> completed = p, m -> message = m);
    }

    private int syncSectorsInternal() {
        return universeSectorSyncService.syncSectors(stopRequested::get);
    }

    private boolean needsUniverseRefresh() {
        return universeSectorSyncService.needsUniverseRefresh();
    }

    private boolean needsSectorsRefresh() {
        return universeSectorSyncService.needsSectorsRefresh();
    }

    private void batchInsertDailyBars(LocalDate date, List<GroupedBar> bars) {
        List<GroupedBar> validBars = bars.stream()
                .filter(b -> b.T() != null && !b.T().isBlank())
                .toList();
        if (validBars.isEmpty()) {
            return;
        }
        String sql = """
                INSERT INTO daily_bar (symbol, trade_date, open, high, low, close, volume)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (symbol, trade_date) DO NOTHING
                """;
        Date sqlDate = Date.valueOf(date);
        jdbcTemplate.batchUpdate(sql, validBars, 1000, (ps, bar) -> {
            ps.setString(1, truncate(bar.T(), 16));
            ps.setDate(2, sqlDate);
            ps.setDouble(3, bar.o());
            ps.setDouble(4, bar.h());
            ps.setDouble(5, bar.l());
            ps.setDouble(6, bar.c());
            ps.setDouble(7, bar.v());
        });
        screenerService.invalidateCache();
    }

    /**
     * Aggregates Massive 30-minute bars into Regular Trading Hours (09:30-16:00 ET)
     * 1-hour bars anchored at 09:30, 10:30, ..., 15:30 ET (matching TradingView).
     */
    private boolean isKnownHoliday(LocalDate date) {
        return calendarService.isKnownHoliday(date);
    }

    private void markHoliday(LocalDate date) {
        calendarService.markHoliday(date);
    }

    private LocalDate previousTradingDay(LocalDate date) {
        return calendarService.previousTradingDay(date);
    }

    private LocalDate nextTradingDay(LocalDate date) {
        return calendarService.nextTradingDay(date);
    }

    private String truncate(String s, int maxLen) {
        if (s == null) {
            return null;
        }
        return s.length() <= maxLen ? s : s.substring(0, maxLen);
    }
}
