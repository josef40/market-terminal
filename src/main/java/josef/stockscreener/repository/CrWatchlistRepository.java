package josef.stockscreener.repository;

import josef.stockscreener.model.CrWatchlistItem;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

public interface CrWatchlistRepository extends JpaRepository<CrWatchlistItem, String> {

    List<CrWatchlistItem> findAllByOrderBySortOrderAscAddedAtAsc();

    @Query("SELECT COALESCE(MAX(w.sortOrder), -1) FROM CrWatchlistItem w")
    int findMaxSortOrder();

    @Modifying
    @Transactional
    void deleteByColor(String color);

    @Modifying
    @Transactional
    void deleteByColorIsNull();
}
