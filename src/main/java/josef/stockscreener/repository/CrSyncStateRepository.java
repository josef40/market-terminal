package josef.stockscreener.repository;

import josef.stockscreener.model.CrSyncState;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CrSyncStateRepository extends JpaRepository<CrSyncState, String> {
}
