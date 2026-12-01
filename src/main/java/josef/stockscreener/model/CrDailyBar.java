package josef.stockscreener.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.LocalDate;

@Entity
@Table(
    name = "cr_daily_bar",
    uniqueConstraints = @UniqueConstraint(name = "uk_cr_daily_symbol_date", columnNames = {"symbol", "tradeDate"}),
    indexes = {
        @Index(name = "idx_cr_daily_date", columnList = "tradeDate"),
        @Index(name = "idx_cr_daily_symbol_date", columnList = "symbol, tradeDate")
    }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CrDailyBar {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 16)
    private String symbol;

    @Column(nullable = false)
    private LocalDate tradeDate;

    private double open;
    private double high;
    private double low;
    private double close;
    private double volume;
}
