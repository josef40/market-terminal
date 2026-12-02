package josef.stockscreener.repository;

import josef.stockscreener.model.CrSyncLog;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface CrSyncLogRepository extends JpaRepository<CrSyncLog, Long> {

    List<CrSyncLog> findTop2000ByOrderByIdDesc();
}
