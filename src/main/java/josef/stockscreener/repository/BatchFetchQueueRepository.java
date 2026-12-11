package josef.stockscreener.repository;

import josef.stockscreener.model.BatchFetchQueueItem;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface BatchFetchQueueRepository extends JpaRepository<BatchFetchQueueItem, String> {

    List<BatchFetchQueueItem> findAllByOrderBySortOrderAsc();
}
