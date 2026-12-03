package josef.marketterminal.repository;

import josef.marketterminal.model.Ticker;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;

public interface TickerRepository extends JpaRepository<Ticker, String> {

    List<Ticker> findByActiveTrueAndPrimaryExchangeInAndTypeIn(
        Collection<String> exchanges,
        Collection<String> types
    );
}
