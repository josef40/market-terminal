package josef.marketterminal.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.LocalDate;

@Entity
@Table(
    name = "chart_bar_cache",
    indexes = @Index(name = "idx_chart_bar_cache_tf_date", columnList = "timeframe, asOfDate")
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class ChartBarCache {

    @Id
    @Column(length = 32)
    private String cacheKey;

    @Column(nullable = false, length = 16)
    private String symbol;

    @Column(nullable = false, length = 8)
    private String timeframe;

    @Column(nullable = false)
    private LocalDate asOfDate;

    @Column(nullable = false, columnDefinition = "TEXT")
    private String barsData;
}
