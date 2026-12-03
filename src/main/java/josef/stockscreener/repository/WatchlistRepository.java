package josef.stockscreener.repository;

import josef.stockscreener.model.WatchlistItem;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

public interface WatchlistRepository extends JpaRepository<WatchlistItem, String> {

    List<WatchlistItem> findAllByOrderBySortOrderAscAddedAtAsc();

    @Query("SELECT COALESCE(MAX(w.sortOrder), -1) FROM WatchlistItem w")
    int findMaxSortOrder();

    @Modifying
    @Transactional
    void deleteByColor(String color);

    @Modifying
    @Transactional
    void deleteByColorIsNull();

    @Modifying
    @Transactional
    @Query("UPDATE WatchlistItem w SET w.color = null")
    void clearAllColors();
}
