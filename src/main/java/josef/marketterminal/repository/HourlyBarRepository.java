package josef.marketterminal.repository;

import josef.marketterminal.model.HourlyBar;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

public interface HourlyBarRepository extends JpaRepository<HourlyBar, Long> {

    List<HourlyBar> findBySymbolOrderByBarTimeDesc(String symbol, Pageable pageable);

    @Query("SELECT MAX(h.barTime) FROM HourlyBar h WHERE h.symbol = :symbol")
    Long findMaxBarTimeBySymbol(@Param("symbol") String symbol);

    @Modifying
    @Transactional
    @Query("DELETE FROM HourlyBar h WHERE h.symbol = :symbol AND h.barTime < :cutoffEpochSec")
    int deleteOldBarsForSymbol(@Param("symbol") String symbol, @Param("cutoffEpochSec") long cutoffEpochSec);
}
