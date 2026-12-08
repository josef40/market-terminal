package josef.marketterminal.repository;

import josef.marketterminal.model.SentimentBreadth;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.LocalDate;
import java.util.List;

public interface SentimentBreadthRepository extends JpaRepository<SentimentBreadth, LocalDate> {

    List<SentimentBreadth> findTop200ByOrderByTradeDateDesc();
}
