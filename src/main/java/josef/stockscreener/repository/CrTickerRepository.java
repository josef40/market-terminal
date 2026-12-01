package josef.stockscreener.repository;

import josef.stockscreener.model.CrTicker;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;

public interface CrTickerRepository extends JpaRepository<CrTicker, String> {

    List<CrTicker> findByActiveTrueAndPrimaryExchangeInAndTypeIn(
        Collection<String> exchanges,
        Collection<String> types
    );
}
