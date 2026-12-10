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

    public static final List<String> CUSTOM_SYMBOLS = List.of("JJ", "JJ_CAP", "JJDV", "JJDV20");
    private static final double BASE_INDEX = 100.0;
    private static final String VERSION_KEY = "custom_index_version";
    private static final String CURRENT_VERSION = "8";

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
    private final Map<Double, List<HourlyBarDto>> customCapCache = new ConcurrentHashMap<>();
    private final Map<String, Map<String, List<CustomIndexMoverRow>>> moversCache = new ConcurrentHashMap<>();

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

    public List<HourlyBarDto> getEqualWeightWithCap(double capPct) {
        if (!Double.isFinite(capPct) || capPct <= 0) {
            return getCustomIndexBars().getOrDefault("JJ", List.of());
        }
        double rounded = Math.round(capPct * 100.0) / 100.0;
        if (Math.abs(rounded - 50.0) < 1e-6) {
            return getCustomIndexBars().getOrDefault("JJ_CAP", List.of());
        }
        return customCapCache.computeIfAbsent(rounded, pct -> computeEqualWeightWithCap(pct / 100.0));
    }

    private List<HourlyBarDto> computeEqualWeightWithCap(double cap) {
        String sql = """
            WITH stock_returns AS (
                SELECT
                    b.trade_date,
                    b.open,
                    b.high,
                    b.low,
                    b.close,
                    b.volume,
                    LAG(b.close) OVER (PARTITION BY b.symbol ORDER BY b.trade_date ASC) AS prev_close
                FROM daily_bar b
                INNER JOIN ticker t ON t.symbol = b.symbol
                WHERE t.active = true
                  AND t.primary_exchange IN (:exchanges)
                  AND t.type IN (:types)
            ),
            valid_returns AS (
                SELECT
                    trade_date,
                    GREATEST(-:cap, LEAST(:cap, (open - prev_close) / prev_close)) AS c_open,
                    GREATEST(-:cap, LEAST(:cap, (high - prev_close) / prev_close)) AS c_high,
                    GREATEST(-:cap, LEAST(:cap, (low - prev_close) / prev_close)) AS c_low,
                    GREATEST(-:cap, LEAST(:cap, (close - prev_close) / prev_close)) AS c_close,
                    (close * volume) AS cur_dv
                FROM stock_returns
                WHERE prev_close > 0
                  AND open > 0 AND high > 0 AND low > 0 AND close > 0
            )
            SELECT
                trade_date,
                AVG(c_open) AS ew_open,
                AVG(c_high) AS ew_high,
                AVG(c_low) AS ew_low,
                AVG(c_close) AS ew_close,
                COALESCE(SUM(cur_dv), 0) AS total_dv
            FROM valid_returns
            GROUP BY trade_date
            ORDER BY trade_date ASC
            """;

        MapSqlParameterSource params = new MapSqlParameterSource()
            .addValue("exchanges", ScreenerService.DEFAULT_EXCHANGES)
            .addValue("types", ScreenerService.DEFAULT_TYPES)
            .addValue("cap", cap);

        List<Object[]> rows = namedJdbcTemplate.query(sql, params, (rs, rowNum) -> new Object[] {
            rs.getDate("trade_date").toLocalDate(),
            rs.getDouble("ew_open"), rs.getDouble("ew_high"), rs.getDouble("ew_low"), rs.getDouble("ew_close"),
            rs.getDouble("total_dv")
        });

        List<HourlyBarDto> bars = new ArrayList<>(rows.size());
        double prev = BASE_INDEX;
        for (Object[] r : rows) {
            LocalDate d = (LocalDate) r[0];
            double ro = (double) r[1];
            double rh = (double) r[2];
            double rl = (double) r[3];
            double rc = (double) r[4];
            double vol = (double) r[5];

            double open = Math.max(0.01, prev * (1.0 + ro));
            double close = Math.max(0.01, prev * (1.0 + rc));
            double high = Math.max(Math.max(open, close), prev * (1.0 + rh));
            double low = Math.max(0.01, Math.min(Math.min(open, close), prev * (1.0 + rl)));
            prev = close;

            bars.add(new HourlyBarDto(d.atStartOfDay(ZoneOffset.UTC).toEpochSecond(), open, high, low, close, vol));
        }
        return bars;
    }

    public Map<String, List<CustomIndexMoverRow>> getCustomIndexMovers(double capPct, boolean dv20) {
        double clamped = (!Double.isFinite(capPct) || capPct <= 0) ? 0.0 : Math.round(capPct * 100.0) / 100.0;
        String key = clamped + ":" + dv20;
        return moversCache.computeIfAbsent(key, k -> queryCustomIndexMovers(clamped / 100.0, dv20));
    }

    private Map<String, List<CustomIndexMoverRow>> queryCustomIndexMovers(double capFrac, boolean dv20) {
        MapSqlParameterSource params = new MapSqlParameterSource()
            .addValue("exchanges", ScreenerService.DEFAULT_EXCHANGES)
            .addValue("types", ScreenerService.DEFAULT_TYPES)
            .addValue("cap", capFrac);

        String jjBaseCte = """
              WITH stock_returns AS (
                  SELECT
                      b.symbol,
                      b.trade_date,
                      b.close,
                      b.volume,
                      LAG(b.close) OVER (PARTITION BY b.symbol ORDER BY b.trade_date ASC) AS prev_close
                  FROM daily_bar b
                  INNER JOIN ticker t ON t.symbol = b.symbol
                  WHERE t.active = true
                    AND t.primary_exchange IN (:exchanges)
                    AND t.type IN (:types)
              ),
              ranked AS (
                  SELECT
                      symbol,
                      trade_date,
                      close,
                      (close * volume) AS cur_dv,
                      (close - prev_close) / prev_close AS r_close
                  FROM stock_returns
                  WHERE prev_close > 0 AND close > 0
              )
              """;

        String jjSql = jjBaseCte + "SELECT trade_date, symbol, r_close * 100.0 AS pct_move, close, cur_dv AS dv, 0.0 AS dv_share_pct FROM ranked WHERE r_close > 5.0 ORDER BY r_close DESC LIMIT 500";

        String dvWeightExpr = dv20
            ? "AVG(b.close * b.volume) OVER (PARTITION BY b.symbol ORDER BY b.trade_date ASC ROWS BETWEEN 20 PRECEDING AND 1 PRECEDING)"
            : "LAG(b.close * b.volume) OVER (PARTITION BY b.symbol ORDER BY b.trade_date ASC)";

        String jjdvSql = """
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

        org.springframework.jdbc.core.RowMapper<CustomIndexMoverRow> mapper = (rs, rn) -> new CustomIndexMoverRow(
            rs.getDate("trade_date").toLocalDate(),
            rs.getString("symbol"),
            rs.getDouble("pct_move"),
            rs.getDouble("close"),
            rs.getDouble("dv"),
            rs.getDouble("dv_share_pct")
        );

        List<CustomIndexMoverRow> jjRows = namedJdbcTemplate.query(jjSql, params, mapper);
        List<CustomIndexMoverRow> jjdvRows = namedJdbcTemplate.query(jjdvSql, params, mapper);

        return Map.of("jj", jjRows, "jjdv", jjdvRows);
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
                    GREATEST(-0.50, LEAST(0.50, (open - prev_close) / prev_close)) AS c_open,
                    GREATEST(-0.50, LEAST(0.50, (high - prev_close) / prev_close)) AS c_high,
                    GREATEST(-0.50, LEAST(0.50, (low - prev_close) / prev_close)) AS c_low,
                    GREATEST(-0.50, LEAST(0.50, (close - prev_close) / prev_close)) AS c_close,
                    COALESCE(prev_dv, 0) AS w_dv1,
                    COALESCE(avg_dv_20, 0) AS w_dv20,
                    (close * volume) AS cur_dv
                FROM stock_returns
                WHERE prev_close > 0
                  AND open > 0 AND high > 0 AND low > 0 AND close > 0
            )
            SELECT
                trade_date,
                AVG(r_open) AS ew_open,
                AVG(r_high) AS ew_high,
                AVG(r_low) AS ew_low,
                AVG(r_close) AS ew_close,
                AVG(c_open) AS ewc_open,
                AVG(c_high) AS ewc_high,
                AVG(c_low) AS ewc_low,
                AVG(c_close) AS ewc_close,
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
            rs.getDouble("ew_open"), rs.getDouble("ew_high"), rs.getDouble("ew_low"), rs.getDouble("ew_close"),
            rs.getDouble("ewc_open"), rs.getDouble("ewc_high"), rs.getDouble("ewc_low"), rs.getDouble("ewc_close"),
            rs.getDouble("dv1_open"), rs.getDouble("dv1_high"), rs.getDouble("dv1_low"), rs.getDouble("dv1_close"),
            rs.getDouble("dv20_open"), rs.getDouble("dv20_high"), rs.getDouble("dv20_low"), rs.getDouble("dv20_close"),
            rs.getDouble("total_dv")
        });

        List<Object[]> batch = new ArrayList<>(rows.size() * 4);
        double[] prev = { BASE_INDEX, BASE_INDEX, BASE_INDEX, BASE_INDEX };
        String[] syms = { "JJ", "JJ_CAP", "JJDV", "JJDV20" };

        for (Object[] r : rows) {
            LocalDate d = (LocalDate) r[0];
            Date sqlDate = Date.valueOf(d);
            double vol = (double) r[17];
            for (int k = 0; k < 4; k++) {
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
        customCapCache.clear();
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
