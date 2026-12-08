package josef.marketterminal.model;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.LocalDate;

@Entity
@Table(name = "sentiment_breadth")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class SentimentBreadth {

    @Id
    private LocalDate tradeDate;

    private Double pct10;
    private Double pct20;
    private Double pct50;
    private Double pct200;
}
