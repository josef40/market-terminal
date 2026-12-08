package josef.marketterminal.service;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Slf4j
public class ScreenerBackupService {

    private static final List<String> SCREENER_TABLES = List.of("ticker", "daily_bar", "hourly_bar");

    private final JdbcTemplate jdbcTemplate;

    public record BackupStatusDto(
        boolean exists,
        Instant backedUpAt,
        long tickerCount,
        long dailyBarCount,
        long hourlyBarCount
    ) {}

    @Transactional
    public BackupStatusDto backupScreenerData() {
        jdbcTemplate.execute("CREATE SCHEMA IF NOT EXISTS backup");
        for (String table : SCREENER_TABLES) {
            jdbcTemplate.execute("DROP TABLE IF EXISTS backup." + table + "_tmp");
            jdbcTemplate.execute("CREATE TABLE backup." + table + "_tmp AS TABLE public." + table);
            jdbcTemplate.execute("DROP TABLE IF EXISTS backup." + table);
            jdbcTemplate.execute("ALTER TABLE backup." + table + "_tmp RENAME TO " + table);
        }

        jdbcTemplate.execute("""
            CREATE TABLE IF NOT EXISTS backup.backup_meta (
                id INT PRIMARY KEY,
                backed_up_at TIMESTAMPTZ NOT NULL,
                ticker_count BIGINT NOT NULL,
                daily_bar_count BIGINT NOT NULL,
                hourly_bar_count BIGINT NOT NULL
            )
            """);

        long tickerCount = countTable("backup.ticker");
        long dailyCount = countTable("backup.daily_bar");
        long hourlyCount = countTable("backup.hourly_bar");
        Instant now = Instant.now();

        jdbcTemplate.update("""
            INSERT INTO backup.backup_meta (id, backed_up_at, ticker_count, daily_bar_count, hourly_bar_count)
            VALUES (1, ?, ?, ?, ?)
            ON CONFLICT (id) DO UPDATE SET
                backed_up_at = EXCLUDED.backed_up_at,
                ticker_count = EXCLUDED.ticker_count,
                daily_bar_count = EXCLUDED.daily_bar_count,
                hourly_bar_count = EXCLUDED.hourly_bar_count
            """, Timestamp.from(now), tickerCount, dailyCount, hourlyCount);

        log.info("Screener backup saved (tickers={}, daily_bar={}, hourly_bar={})", tickerCount, dailyCount, hourlyCount);
        return new BackupStatusDto(true, now, tickerCount, dailyCount, hourlyCount);
    }

    public BackupStatusDto getBackupStatus() {
        if (!tableExists("backup.backup_meta") || !allBackupTablesExist()) {
            return new BackupStatusDto(false, null, 0, 0, 0);
        }
        List<BackupStatusDto> rows = jdbcTemplate.query(
            "SELECT backed_up_at, ticker_count, daily_bar_count, hourly_bar_count FROM backup.backup_meta WHERE id = 1",
            (rs, rowNum) -> {
                Timestamp ts = rs.getTimestamp("backed_up_at");
                return new BackupStatusDto(
                    true,
                    ts != null ? ts.toInstant() : null,
                    rs.getLong("ticker_count"),
                    rs.getLong("daily_bar_count"),
                    rs.getLong("hourly_bar_count")
                );
            }
        );
        return rows.isEmpty() ? new BackupStatusDto(false, null, 0, 0, 0) : rows.getFirst();
    }

    @Transactional
    public BackupStatusDto restoreScreenerBackup() {
        if (!allBackupTablesExist()) {
            throw new IllegalStateException("No screener backup found in backup schema");
        }
        for (String table : SCREENER_TABLES) {
            List<String> cols = commonColumns(table);
            if (cols.isEmpty()) {
                throw new IllegalStateException("No matching columns found for table " + table);
            }
            String colList = cols.stream().map(c -> "\"" + c + "\"").collect(Collectors.joining(", "));
            jdbcTemplate.execute("TRUNCATE TABLE public." + table + " RESTART IDENTITY");
            jdbcTemplate.execute("INSERT INTO public." + table + " (" + colList + ") SELECT " + colList + " FROM backup." + table);
            if (cols.contains("id")) {
                jdbcTemplate.queryForObject(
                    "SELECT setval(pg_get_serial_sequence('public." + table + "', 'id'), COALESCE((SELECT MAX(id) FROM public." + table + "), 1), true)",
                    Long.class
                );
            }
        }
        if (tableExists("public.chart_bar_cache")) {
            jdbcTemplate.execute("TRUNCATE TABLE public.chart_bar_cache RESTART IDENTITY");
        }
        log.info("Screener backup restored from backup schema");
        return getBackupStatus();
    }

    private boolean allBackupTablesExist() {
        for (String table : SCREENER_TABLES) {
            if (!tableExists("backup." + table)) {
                return false;
            }
        }
        return true;
    }

    private boolean tableExists(String qualifiedName) {
        Boolean exists = jdbcTemplate.queryForObject("SELECT to_regclass(?) IS NOT NULL", Boolean.class, qualifiedName);
        return Boolean.TRUE.equals(exists);
    }

    private long countTable(String qualifiedName) {
        Long count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM " + qualifiedName, Long.class);
        return count != null ? count : 0L;
    }

    private List<String> commonColumns(String table) {
        return jdbcTemplate.queryForList("""
            SELECT p.column_name
            FROM information_schema.columns p
            JOIN information_schema.columns b
              ON b.table_schema = 'backup'
             AND b.table_name = p.table_name
             AND b.column_name = p.column_name
            WHERE p.table_schema = 'public'
              AND p.table_name = ?
            ORDER BY p.ordinal_position
            """, String.class, table);
    }
}
