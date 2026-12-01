package josef.stockscreener.repository;

import josef.stockscreener.model.CrHourlyBar;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

public interface CrHourlyBarRepository extends JpaRepository<CrHourlyBar, Long> {

    List<CrHourlyBar> findBySymbolOrderByBarTimeDesc(String symbol, Pageable pageable);

    @Query("SELECT MAX(h.barTime) FROM CrHourlyBar h WHERE h.symbol = :symbol")
    Long findMaxBarTimeBySymbol(@Param("symbol") String symbol);

    @Modifying
    @Transactional
    @Query("DELETE FROM CrHourlyBar h WHERE h.symbol = :symbol AND h.barTime < :cutoffEpochSec")
    int deleteOldBarsForSymbol(@Param("symbol") String symbol, @Param("cutoffEpochSec") long cutoffEpochSec);
}
