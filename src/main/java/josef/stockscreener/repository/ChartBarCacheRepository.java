package josef.stockscreener.repository;

import josef.stockscreener.model.ChartBarCache;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDate;
import java.util.List;

public interface ChartBarCacheRepository extends JpaRepository<ChartBarCache, String> {

    @Query("SELECT c.symbol FROM ChartBarCache c WHERE c.timeframe = :timeframe AND c.asOfDate >= :minDate")
    List<String> findSymbolsByTimeframeAndAsOfDateOnOrAfter(
        @Param("timeframe") String timeframe,
        @Param("minDate") LocalDate minDate
    );
}
