package josef.stockscreener.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;

@Entity
@Table(name = "cr_watchlist")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CrWatchlistItem {

    @Id
    @Column(length = 16)
    private String symbol;

    @Column(nullable = false)
    private Instant addedAt;

    private Integer sortOrder;

    @Column(length = 16)
    private String color;
}
