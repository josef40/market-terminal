package josef.marketterminal.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.LocalDate;

@Entity
@Table(name = "ticker")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Ticker {

    @Id
    @Column(length = 16)
    private String symbol;

    @Column(length = 256)
    private String name;

    @Column(length = 16)
    private String primaryExchange;

    @Column(length = 16)
    private String type;

    @Column(length = 128)
    private String sector;

    @Column(length = 256)
    private String industry;

    private Long marketCap;

    private boolean active;

    private boolean detailsSynced;

    private LocalDate lastHourlySyncDate;
}
