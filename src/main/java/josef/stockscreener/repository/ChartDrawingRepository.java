package josef.stockscreener.repository;

import josef.stockscreener.model.ChartDrawing;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ChartDrawingRepository extends JpaRepository<ChartDrawing, String> {
}
