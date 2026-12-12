package josef.stockscreener.service;

import josef.stockscreener.repository.BatchFetchQueueRepository;
import josef.stockscreener.repository.ChartBarCacheRepository;
import josef.stockscreener.repository.ChartDrawingRepository;
import josef.stockscreener.repository.DailyBarRepository;
import josef.stockscreener.repository.HourlyBarRepository;
import josef.stockscreener.repository.SyncStateRepository;
import josef.stockscreener.repository.TickerRepository;
import josef.stockscreener.repository.WatchlistRepository;
import josef.stockscreener.repository.WatchlistSectionRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.info.BuildProperties;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.ZoneId;
import java.time.format.DateTimeFormatter;

@Service
@RequiredArgsConstructor
public class AdminService {

    private static final DateTimeFormatter BUILD_TIME_FMT = DateTimeFormatter.ofPattern("MM-dd HH:mm");

    private final SyncService syncService;
    private final ChartFetchService chartFetchService;
    private final SyncLogService syncLogService;
    private final ScreenerBackupService screenerBackupService;
    private final CustomIndexService customIndexService;
    private final HourlyBarRepository hourlyBarRepository;
    private final DailyBarRepository dailyBarRepository;
    private final TickerRepository tickerRepository;
    private final WatchlistRepository watchlistRepository;
    private final WatchlistSectionRepository watchlistSectionRepository;
    private final BatchFetchQueueRepository batchFetchQueueRepository;
    private final ChartDrawingRepository chartDrawingRepository;
    private final ChartBarCacheRepository chartBarCacheRepository;
    private final SyncStateRepository syncStateRepository;
    private final ConfigurableApplicationContext applicationContext;
    private final ObjectProvider<BuildProperties> buildPropertiesProvider;

    /** Two lines: version, then build time. The UI shows only the first. */
    public String getVersionText() {
        BuildProperties props = buildPropertiesProvider.getIfAvailable();
        String ver = (props != null && props.getVersion() != null)
            ? "v" + props.getVersion()
            : "unknown";
        String build = (props != null && props.getTime() != null)
            ? "build " + props.getTime().atZone(ZoneId.systemDefault()).format(BUILD_TIME_FMT)
            : "dev";
        return ver + "\n" + build;
    }

    @Transactional
    public void clearDatabase() {
        syncService.requestStop();
        chartFetchService.stopBatchFetch();
        hourlyBarRepository.deleteAllInBatch();
        dailyBarRepository.deleteAllInBatch();
        watchlistRepository.deleteAllInBatch();
        watchlistSectionRepository.deleteAllInBatch();
        batchFetchQueueRepository.deleteAllInBatch();
        chartDrawingRepository.deleteAllInBatch();
        chartBarCacheRepository.deleteAllInBatch();
        chartFetchService.clearChartCaches();
        tickerRepository.deleteAllInBatch();
        syncStateRepository.deleteAllInBatch();
        syncLogService.clearLogs();
    }

    public ScreenerBackupService.BackupStatusDto restoreScreenerBackup() {
        syncService.requestStop();
        chartFetchService.stopBatchFetch();
        ScreenerBackupService.BackupStatusDto status = screenerBackupService.restoreScreenerBackup();
        customIndexService.refreshCustomIndices();
        chartFetchService.clearChartCaches();
        return status;
    }

    public void shutdown() {
        syncService.requestStop();
        chartFetchService.stopBatchFetch();
        Thread t = new Thread(() -> {
            try {
                Thread.sleep(150);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
            int exitCode = SpringApplication.exit(applicationContext, () -> 0);
            System.exit(exitCode);
        }, "server-shutdown");
        t.setDaemon(false);
        t.start();
    }
}
