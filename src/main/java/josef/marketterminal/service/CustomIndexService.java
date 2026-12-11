package josef.marketterminal.service;

import josef.marketterminal.dto.ChartDtos.HourlyBarDto;
import josef.marketterminal.repository.DailyBarRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Date;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@Service
@RequiredArgsConstructor
public class CustomIndexService {

    public static final List<String> CUSTOM_SYMBOLS = List.of("DI", "DI20");
    private static final double BASE_INDEX = 100.0;
    private static final String VERSION_KEY = "custom_index_version";
    private static final String CURRENT_VERSION = "9";

    public record CustomIndexMoverRow(
        LocalDate date,
        String symbol,
        double pctMove,
        double close,
        double dollarVolume,
        double dvSharePct
    ) {}

    private final JdbcTemplate jdbcTemplate;
    private final NamedParameterJdbcTemplate namedJdbcTemplate;
    private final DailyBarRepository dailyBarRepository;

    private volatile boolean tableEnsured = false;
    private final Map<Boolean, List<CustomIndexMoverRow>> moversCache = new ConcurrentHashMap<>();

    private void ensureTable() {
        if (tableEnsured) return;
        jdbcTemplate.execute("""
            CREATE TABLE IF NOT EXISTS custom_index_bar (
                symbol VARCHAR(16) NOT NULL,
                trade_date DATE NOT NULL,
                open DOUBLE PRECISION NOT NULL,
                high DOUBLE PRECISION NOT NULL,
                low DOUBLE PRECISION NOT NULL,
                close DOUBLE PRECISION NOT NULL,
                volume DOUBLE PRECISION NOT NULL,
                PRIMARY KEY (symbol, trade_date)
            )
            """);
        tableEnsured = true;
    }

    private boolean isCurrentVersion() {
        List<String> vals = jdbcTemplate.query(
            "SELECT state_value FROM sync_state WHERE state_key = ?",
            (rs, rowNum) -> rs.getString("state_value"),
            VERSION_KEY
        );
        return !vals.isEmpty() && CURRENT_VERSION.equals(vals.get(0));
    }

    private void markCurrentVersion() {
        jdbcTemplate.update("""
            INSERT INTO sync_state (state_key, state_value, updated_at)
            VALUES (?, ?, NOW())
            ON CONFLICT (state_key) DO UPDATE SET state_value = EXCLUDED.state_value, updated_at = EXCLUDED.updated_at
            """,
            VERSION_KEY,
            CURRENT_VERSION
        );
    }

    @Transactional
    public Map<String, List<HourlyBarDto>> getCustomIndexBars() {
        ensureTable();
        Map<String, List<HourlyBarDto>> result = loadStoredBars();
        boolean allEmpty = result.values().stream().allMatch(List::isEmpty);
        if ((allEmpty || !isCurrentVersion()) && dailyBarRepository.count() > 0) {
            recomputeAndSave();
            result = loadStoredBars();
        }
        return result;
    }

    @Transactional
    public void refreshCustomIndices() {
        ensureTable();
        if (dailyBarRepository.count() > 0) {
            recomputeAndSave();
        }
    }

    public Map<String, List<CustomIndexMoverRow>> getCustomIndexMovers(boolean dv20) {
        List<CustomIndexMoverRow> rows = moversCache.computeIfAbsent(dv20, this::queryTopLiquidMovers);
        return Map.of("di", rows);
    }

    private List<CustomIndexMoverRow> queryTopLiquidMovers(boolean dv20) {
        MapSqlParameterSource params = new MapSqlParameterSource()
            .addValue("exchanges", ScreenerService.DEFAULT_EXCHANGES)
            .addValue("types", ScreenerService.DEFAULT_TYPES);

        String dvWeightExpr = dv20
            ? "AVG(b.close * b.volume) OVER (PARTITION BY b.symbol ORDER BY b.trade_date ASC ROWS BETWEEN 20 PRECEDING AND 1 PRECEDING)"
            : "LAG(b.close * b.volume) OVER (PARTITION BY b.symbol ORDER BY b.trade_date ASC)";

        String sql = """
            WITH stock_returns AS (
                SELECT
                    b.symbol,
                    b.trade_date,
                    b.close,
                    LAG(b.close) OVER (PARTITION BY b.symbol ORDER BY b.trade_date ASC) AS prev_close,
                    %s AS weight_dv
                FROM daily_bar b
                INNER JOIN ticker t ON t.symbol = b.symbol
                WHERE t.active = true
                  AND t.primary_exchange IN (:exchanges)
                  AND t.type IN (:types)
            ),
            latest_per_stock AS (
                SELECT DISTINCT ON (symbol)
                    symbol,
                    trade_date,
                    close,
                    ((close - prev_close) / prev_close) * 100.0 AS pct_move,
                    weight_dv
                FROM stock_returns
                WHERE prev_close > 0 AND close > 0 AND weight_dv > 0
                ORDER BY symbol, trade_date DESC
            ),
            with_total AS (
                SELECT
                    trade_date,
                    symbol,
                    pct_move,
                    close,
                    weight_dv,
                    SUM(weight_dv) OVER () AS total_dv
                FROM latest_per_stock
            )
            SELECT
                trade_date,
                symbol,
                pct_move,
                close,
                weight_dv AS dv,
                CASE WHEN total_dv > 0 THEN (weight_dv / total_dv) * 100.0 ELSE 0.0 END AS dv_share_pct
            FROM with_total
            ORDER BY weight_dv DESC
            LIMIT 100
            """.formatted(dvWeightExpr);

        return namedJdbcTemplate.query(sql, params, (rs, rn) -> new CustomIndexMoverRow(
            rs.getDate("trade_date").toLocalDate(),
            rs.getString("symbol"),
            rs.getDouble("pct_move"),
            rs.getDouble("close"),
            rs.getDouble("dv"),
            rs.getDouble("dv_share_pct")
        ));
    }

    private Map<String, List<HourlyBarDto>> loadStoredBars() {
        Map<String, List<HourlyBarDto>> result = new LinkedHashMap<>();
        for (String sym : CUSTOM_SYMBOLS) {
            result.put(sym, new ArrayList<>());
        }
        jdbcTemplate.query(
            "SELECT symbol, trade_date, open, high, low, close, volume FROM custom_index_bar ORDER BY trade_date ASC",
            rs -> {
                String sym = rs.getString("symbol");
                List<HourlyBarDto> list = result.get(sym);
                if (list != null) {
                    LocalDate d = rs.getDate("trade_date").toLocalDate();
                    long epochSec = d.atStartOfDay(ZoneOffset.UTC).toEpochSecond();
                    list.add(new HourlyBarDto(
                        epochSec,
                        rs.getDouble("open"),
                        rs.getDouble("high"),
                        rs.getDouble("low"),
                        rs.getDouble("close"),
                        rs.getDouble("volume")
                    ));
                }
            }
        );
        return result;
    }

    private void recomputeAndSave() {
        String sql = """
            WITH stock_returns AS (
                SELECT
                    b.trade_date,
                    b.open,
                    b.high,
                    b.low,
                    b.close,
                    b.volume,
                    LAG(b.close) OVER (PARTITION BY b.symbol ORDER BY b.trade_date ASC) AS prev_close,
                    LAG(b.close * b.volume) OVER (PARTITION BY b.symbol ORDER BY b.trade_date ASC) AS prev_dv,
                    AVG(b.close * b.volume) OVER (
                        PARTITION BY b.symbol
                        ORDER BY b.trade_date ASC
                        ROWS BETWEEN 20 PRECEDING AND 1 PRECEDING
                    ) AS avg_dv_20
                FROM daily_bar b
                INNER JOIN ticker t ON t.symbol = b.symbol
                WHERE t.active = true
                  AND t.primary_exchange IN (:exchanges)
                  AND t.type IN (:types)
            ),
            valid_returns AS (
                SELECT
                    trade_date,
                    (open - prev_close) / prev_close AS r_open,
                    (high - prev_close) / prev_close AS r_high,
                    (low - prev_close) / prev_close AS r_low,
                    (close - prev_close) / prev_close AS r_close,
                    COALESCE(prev_dv, 0) AS w_dv1,
                    COALESCE(avg_dv_20, 0) AS w_dv20,
                    (close * volume) AS cur_dv
                FROM stock_returns
                WHERE prev_close > 0
                  AND open > 0 AND high > 0 AND low > 0 AND close > 0
            )
            SELECT
                trade_date,
                SUM(r_open * w_dv1) / NULLIF(SUM(w_dv1), 0) AS dv1_open,
                SUM(r_high * w_dv1) / NULLIF(SUM(w_dv1), 0) AS dv1_high,
                SUM(r_low * w_dv1) / NULLIF(SUM(w_dv1), 0) AS dv1_low,
                SUM(r_close * w_dv1) / NULLIF(SUM(w_dv1), 0) AS dv1_close,
                SUM(r_open * w_dv20) / NULLIF(SUM(w_dv20), 0) AS dv20_open,
                SUM(r_high * w_dv20) / NULLIF(SUM(w_dv20), 0) AS dv20_high,
                SUM(r_low * w_dv20) / NULLIF(SUM(w_dv20), 0) AS dv20_low,
                SUM(r_close * w_dv20) / NULLIF(SUM(w_dv20), 0) AS dv20_close,
                COALESCE(SUM(cur_dv), 0) AS total_dv
            FROM valid_returns
            GROUP BY trade_date
            ORDER BY trade_date ASC
            """;

        MapSqlParameterSource params = new MapSqlParameterSource()
            .addValue("exchanges", ScreenerService.DEFAULT_EXCHANGES)
            .addValue("types", ScreenerService.DEFAULT_TYPES);

        List<Object[]> rows = namedJdbcTemplate.query(sql, params, (rs, rowNum) -> new Object[] {
            rs.getDate("trade_date").toLocalDate(),
            rs.getDouble("dv1_open"), rs.getDouble("dv1_high"), rs.getDouble("dv1_low"), rs.getDouble("dv1_close"),
            rs.getDouble("dv20_open"), rs.getDouble("dv20_high"), rs.getDouble("dv20_low"), rs.getDouble("dv20_close"),
            rs.getDouble("total_dv")
        });

        List<Object[]> batch = new ArrayList<>(rows.size() * 2);
        double[] prev = { BASE_INDEX, BASE_INDEX };
        String[] syms = { "DI", "DI20" };

        for (Object[] r : rows) {
            LocalDate d = (LocalDate) r[0];
            Date sqlDate = Date.valueOf(d);
            double vol = (double) r[9];
            for (int k = 0; k < 2; k++) {
                int baseIdx = 1 + k * 4;
                double ro = (double) r[baseIdx];
                double rh = (double) r[baseIdx + 1];
                double rl = (double) r[baseIdx + 2];
                double rc = (double) r[baseIdx + 3];

                double p = prev[k];
                double open = Math.max(0.01, p * (1.0 + ro));
                double close = Math.max(0.01, p * (1.0 + rc));
                double high = Math.max(Math.max(open, close), p * (1.0 + rh));
                double low = Math.max(0.01, Math.min(Math.min(open, close), p * (1.0 + rl)));
                prev[k] = close;

                batch.add(new Object[] { syms[k], sqlDate, open, high, low, close, vol });
            }
        }

        jdbcTemplate.update("DELETE FROM custom_index_bar");
        moversCache.clear();
        if (!batch.isEmpty()) {
            jdbcTemplate.batchUpdate(
                "INSERT INTO custom_index_bar (symbol, trade_date, open, high, low, close, volume) VALUES (?, ?, ?, ?, ?, ?, ?)",
                batch
            );
        }
        markCurrentVersion();
    }
}
