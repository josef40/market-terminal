package josef.stockscreener.repository;

import josef.stockscreener.model.WatchlistSection;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface WatchlistSectionRepository extends JpaRepository<WatchlistSection, String> {

    List<WatchlistSection> findAllByOrderByIndexAscSortOrderAsc();
}
