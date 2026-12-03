package josef.marketterminal.repository;

import josef.marketterminal.model.ChartDrawing;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ChartDrawingRepository extends JpaRepository<ChartDrawing, String> {
}
