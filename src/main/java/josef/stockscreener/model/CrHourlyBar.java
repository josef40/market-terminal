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

@Entity
@Table(
    name = "cr_hourly_bar",
    uniqueConstraints = @UniqueConstraint(name = "uk_cr_hourly_symbol_time", columnNames = {"symbol", "barTime"}),
    indexes = @Index(name = "idx_cr_hourly_symbol_time", columnList = "symbol, barTime")
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CrHourlyBar {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 16)
    private String symbol;

    /** Unix epoch seconds (UTC) for Lightweight Charts. */
    @Column(nullable = false)
    private long barTime;

    private double open;
    private double high;
    private double low;
    private double close;
    private double volume;
}
