package josef.marketterminal.service;

import jakarta.persistence.EntityManager;
import josef.marketterminal.dto.ChartDtos.SentimentBreadthRow;
import josef.marketterminal.model.SentimentBreadth;
import josef.marketterminal.repository.DailyBarRepository;
import josef.marketterminal.repository.SentimentBreadthRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Date;
import java.time.LocalDate;
import java.util.List;

@Service
@RequiredArgsConstructor
public class SentimentBreadthService {

    private final SentimentBreadthRepository sentimentBreadthRepository;
    private final DailyBarRepository dailyBarRepository;
    private final EntityManager entityManager;

    @Transactional
    public List<SentimentBreadthRow> getSentimentBreadth() {
        List<SentimentBreadth> stored = sentimentBreadthRepository.findAllByOrderByTradeDateDesc();
        if (stored.isEmpty() && dailyBarRepository.count() > 0) {
            stored = recomputeAndSave();
        }
        return stored.stream()
            .map(s -> new SentimentBreadthRow(s.getTradeDate(), s.getPct10(), s.getPct20(), s.getPct50(), s.getPct200()))
            .toList();
    }

    @Transactional
    public void refreshSentimentBreadth() {
        recomputeAndSave();
    }

    @Transactional
    public void clear() {
        sentimentBreadthRepository.deleteAllInBatch();
    }

    private List<SentimentBreadth> recomputeAndSave() {
        List<Object[]> raw = dailyBarRepository.computeSentimentBreadth(
            ScreenerService.DEFAULT_EXCHANGES,
            ScreenerService.DEFAULT_TYPES
        );
        List<SentimentBreadth> entities = raw.stream()
            .map(row -> new SentimentBreadth(
                row[0] instanceof Date d ? d.toLocalDate() : (LocalDate) row[0],
                toNullableDouble(row[1]),
                toNullableDouble(row[2]),
                toNullableDouble(row[3]),
                toNullableDouble(row[4])
            ))
            .toList();
        sentimentBreadthRepository.deleteAllInBatch();
        entityManager.clear();
        return sentimentBreadthRepository.saveAll(entities);
    }

    private static Double toNullableDouble(Object val) {
        return val instanceof Number n ? n.doubleValue() : null;
    }
}
