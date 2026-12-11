package josef.stockscreener.repository;

import josef.stockscreener.model.ChartDrawing;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface ChartDrawingRepository extends JpaRepository<ChartDrawing, String> {

    List<ChartDrawing> findAllByOrderByUpdatedAtDesc();
}
