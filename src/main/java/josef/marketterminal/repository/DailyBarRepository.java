package josef.marketterminal.repository;

import josef.marketterminal.model.DailyBar;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;

public interface DailyBarRepository extends JpaRepository<DailyBar, Long> {

    @Query("SELECT DISTINCT d.tradeDate FROM DailyBar d ORDER BY d.tradeDate DESC")
    List<LocalDate> findDistinctTradeDatesDesc();

    List<DailyBar> findBySymbolInOrderByTradeDateAsc(Collection<String> symbols);

    @Query("SELECT MAX(d.tradeDate) FROM DailyBar d")
    LocalDate findMaxTradeDate();

    boolean existsByTradeDate(LocalDate tradeDate);

    boolean existsBySymbol(String symbol);

    @Modifying
    @Transactional
    @Query("DELETE FROM DailyBar d WHERE d.tradeDate < :cutoff")
    int deleteOlderThan(@Param("cutoff") LocalDate cutoff);

    @Query(value = """
        WITH ranked AS (
            SELECT
                b.symbol,
                b.trade_date,
                b.close,
                b.high,
                b.low,
                b.volume,
                ROW_NUMBER() OVER (PARTITION BY b.symbol ORDER BY b.trade_date DESC) AS rn
            FROM daily_bar b
            INNER JOIN ticker t ON t.symbol = b.symbol
            WHERE t.active = true
              AND t.primary_exchange IN (:exchanges)
              AND t.type IN (:types)
              AND b.trade_date >= (SELECT MAX(trade_date) - 60 FROM daily_bar)
        )
        SELECT
            r.symbol,
            t.name,
            t.primary_exchange,
            t.type,
            t.sector,
            t.industry,
            t.last_hourly_sync_date,
            MAX(CASE WHEN r.rn = 1 THEN r.close END) AS latest_close,
            MAX(CASE WHEN r.rn = 1 THEN r.trade_date END) AS latest_date,
            AVG(CASE WHEN r.rn <= 20 THEN r.close * r.volume END) AS avg_dollar_vol_20,
            AVG(CASE WHEN r.rn <= 20 AND r.close > 0 THEN ((r.high - r.low) / r.close) * 100.0 END) AS adr_pct_20,
            AVG(CASE WHEN r.rn <= 10 THEN r.close END) AS sma_10,
            AVG(CASE WHEN r.rn <= 20 THEN r.close END) AS sma_20,
            COUNT(CASE WHEN r.rn <= 20 THEN 1 END) AS bar_count
        FROM ranked r
        INNER JOIN ticker t ON t.symbol = r.symbol
        WHERE r.rn <= 20
        GROUP BY r.symbol, t.name, t.primary_exchange, t.type, t.sector, t.industry, t.last_hourly_sync_date
        HAVING COUNT(CASE WHEN r.rn <= 20 THEN 1 END) >= 1
        ORDER BY r.symbol ASC
        """, nativeQuery = true)
    List<Object[]> computeScreenerMetrics(
        @Param("exchanges") List<String> exchanges,
        @Param("types") List<String> types
    );

    @Query(value = """
        WITH ranked AS (
            SELECT
                b.symbol,
                b.trade_date,
                b.close,
                b.high,
                b.low,
                b.volume,
                ROW_NUMBER() OVER (PARTITION BY b.symbol ORDER BY b.trade_date DESC) AS rn
            FROM daily_bar b
            WHERE b.symbol IN (:symbols)
              AND b.trade_date >= (SELECT MAX(trade_date) - 60 FROM daily_bar)
        )
        SELECT
            r.symbol,
            t.name,
            t.primary_exchange,
            t.type,
            t.sector,
            t.industry,
            t.last_hourly_sync_date,
            MAX(CASE WHEN r.rn = 1 THEN r.close END) AS latest_close,
            MAX(CASE WHEN r.rn = 1 THEN r.trade_date END) AS latest_date,
            AVG(CASE WHEN r.rn <= 20 THEN r.close * r.volume END) AS avg_dollar_vol_20,
            AVG(CASE WHEN r.rn <= 20 AND r.close > 0 THEN ((r.high - r.low) / r.close) * 100.0 END) AS adr_pct_20,
            AVG(CASE WHEN r.rn <= 10 THEN r.close END) AS sma_10,
            AVG(CASE WHEN r.rn <= 20 THEN r.close END) AS sma_20,
            COUNT(CASE WHEN r.rn <= 20 THEN 1 END) AS bar_count
        FROM ranked r
        INNER JOIN ticker t ON t.symbol = r.symbol
        WHERE r.rn <= 20
        GROUP BY r.symbol, t.name, t.primary_exchange, t.type, t.sector, t.industry, t.last_hourly_sync_date
        HAVING COUNT(CASE WHEN r.rn <= 20 THEN 1 END) >= 1
        ORDER BY r.symbol ASC
        """, nativeQuery = true)
    List<Object[]> computeWatchlistMetrics(@Param("symbols") Collection<String> symbols);

    @Query(value = """
        WITH recent_bars AS (
            SELECT
                b.symbol,
                b.trade_date,
                b.close,
                AVG(b.close) OVER (PARTITION BY b.symbol ORDER BY b.trade_date ASC ROWS BETWEEN 9 PRECEDING AND CURRENT ROW) AS sma10,
                AVG(b.close) OVER (PARTITION BY b.symbol ORDER BY b.trade_date ASC ROWS BETWEEN 19 PRECEDING AND CURRENT ROW) AS sma20,
                AVG(b.close) OVER (PARTITION BY b.symbol ORDER BY b.trade_date ASC ROWS BETWEEN 49 PRECEDING AND CURRENT ROW) AS sma50,
                AVG(b.close) OVER (PARTITION BY b.symbol ORDER BY b.trade_date ASC ROWS BETWEEN 199 PRECEDING AND CURRENT ROW) AS sma200,
                COUNT(*) OVER (PARTITION BY b.symbol ORDER BY b.trade_date ASC ROWS BETWEEN 199 PRECEDING AND CURRENT ROW) AS cnt
            FROM daily_bar b
            INNER JOIN ticker t ON t.symbol = b.symbol
            WHERE t.active = true
              AND t.primary_exchange IN (:exchanges)
              AND t.type IN (:types)
        )
        SELECT
            trade_date,
            AVG(CASE WHEN cnt >= 10 THEN CASE WHEN close > sma10 THEN 1.0 ELSE 0.0 END END) AS pct10,
            AVG(CASE WHEN cnt >= 20 THEN CASE WHEN close > sma20 THEN 1.0 ELSE 0.0 END END) AS pct20,
            AVG(CASE WHEN cnt >= 50 THEN CASE WHEN close > sma50 THEN 1.0 ELSE 0.0 END END) AS pct50,
            AVG(CASE WHEN cnt >= 200 THEN CASE WHEN close > sma200 THEN 1.0 ELSE 0.0 END END) AS pct200
        FROM recent_bars
        GROUP BY trade_date
        ORDER BY trade_date DESC
        LIMIT 200
        """, nativeQuery = true)
    List<Object[]> computeSentimentBreadth(
        @Param("exchanges") List<String> exchanges,
        @Param("types") List<String> types
    );
}
