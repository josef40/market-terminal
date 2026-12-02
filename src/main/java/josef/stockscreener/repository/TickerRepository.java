package josef.stockscreener.repository;

import josef.stockscreener.model.Ticker;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;

public interface TickerRepository extends JpaRepository<Ticker, String> {

    List<Ticker> findByActiveTrueAndPrimaryExchangeInAndTypeIn(
        Collection<String> exchanges,
        Collection<String> types
    );
}
