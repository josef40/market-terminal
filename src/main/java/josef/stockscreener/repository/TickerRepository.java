package josef.stockscreener.repository;

import josef.stockscreener.model.Ticker;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;

public interface TickerRepository extends JpaRepository<Ticker, String> {

    List<Ticker> findByActiveTrueAndPrimaryExchangeInAndTypeIn(
        Collection<String> exchanges,
        Collection<String> types
    );

    List<Ticker> findByActiveTrueOrderBySymbolAsc();

    long countByActiveTrue();

    boolean existsBySectorIsNotNull();

    boolean existsByMarketCapIsNotNull();

    long countBySectorIsNotNull();

    long countByActiveTrueAndLastHourlySyncDateGreaterThanEqual(LocalDate date);

    long countBySymbolInAndLastHourlySyncDateGreaterThanEqual(Collection<String> symbols, LocalDate date);
}
