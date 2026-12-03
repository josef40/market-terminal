package josef.marketterminal.repository;

import josef.marketterminal.model.SyncLog;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

public interface SyncLogRepository extends JpaRepository<SyncLog, Long> {

    List<SyncLog> findTop2000ByOrderByIdDesc();

    @Modifying
    @Transactional
    @Query(value = "DELETE FROM sync_log WHERE id < COALESCE((SELECT id FROM sync_log ORDER BY id DESC OFFSET 1999 LIMIT 1), 0)", nativeQuery = true)
    void deleteOlderThanLatest2000();
}
