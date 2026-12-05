package josef.marketterminal.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

@Entity
@Table(name = "batch_fetch_queue")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class BatchFetchQueueItem {

    @Id
    @Column(length = 16)
    private String symbol;

    @Column(nullable = false)
    private int sortOrder;
}
