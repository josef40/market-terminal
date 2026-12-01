package josef.stockscreener.model;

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
@Table(name = "cr_sync_state")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class CrSyncState {

    @Id
    @Column(length = 64)
    private String stateKey;

    @Column(length = 512)
    private String stateValue;

    private Instant updatedAt;
}
