package josef.marketterminal.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

@Entity
@Table(
    name = "insider_trade",
    indexes = {
        @Index(name = "idx_insider_trade_filed_at", columnList = "filedAtEpochMs"),
        @Index(name = "idx_insider_trade_acc", columnList = "accessionNumber")
    }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class InsiderTrade {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 32)
    private String accessionNumber;

    private long filedAtEpochMs;

    @Column(length = 24)
    private String filedAtLabel;

    @Column(length = 16)
    private String transactionDate;

    @Column(nullable = false, length = 16)
    private String symbol;

    private double price;

    private double shares;

    private double dollarValue;

    private Double sharesOwnedAfter;

    private Double pctOwned;

    @Column(length = 160)
    private String ownerName;

    @Column(length = 160)
    private String ownerTitle;
}
