package josef.marketterminal.repository;

import josef.marketterminal.model.InsiderTrade;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;

public interface InsiderTradeRepository extends JpaRepository<InsiderTrade, Long> {

    List<InsiderTrade> findTop200ByOrderByFiledAtEpochMsDescIdDesc();

    boolean existsByAccessionNumber(String accessionNumber);

    @Query("SELECT DISTINCT i.accessionNumber FROM InsiderTrade i")
    List<String> findAllAccessionNumbers();
}
