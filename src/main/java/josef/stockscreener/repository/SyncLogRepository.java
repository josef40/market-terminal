package josef.stockscreener.repository;

import josef.stockscreener.model.SyncLog;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface SyncLogRepository extends JpaRepository<SyncLog, Long> {

    List<SyncLog> findTop2000ByOrderByIdDesc();
}
