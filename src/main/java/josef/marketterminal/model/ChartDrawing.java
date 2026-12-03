package josef.marketterminal.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;

@Entity
@Table(name = "chart_drawing")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class ChartDrawing {

    @Id
    @Column(length = 16)
    private String symbol;

    @Column(nullable = false, columnDefinition = "TEXT")
    private String strokesJson;

    @Column(nullable = false)
    private Instant updatedAt;
}
