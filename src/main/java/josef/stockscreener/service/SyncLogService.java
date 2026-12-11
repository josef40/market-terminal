package josef.stockscreener.service;

import josef.stockscreener.dto.ChartDtos.SyncLogEntry;
import josef.stockscreener.model.SyncLog;
import josef.stockscreener.repository.SyncLogRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;

@Service
@RequiredArgsConstructor
public class SyncLogService {

    private static final DateTimeFormatter LOG_TIME_FMT = DateTimeFormatter.ofPattern("MM-dd HH:mm:ss");

    private final SyncLogRepository syncLogRepository;

    public List<SyncLogEntry> getLogs() {
        List<SyncLog> rows = syncLogRepository.findTop3000ByOrderByIdDesc();
        List<SyncLogEntry> result = new ArrayList<>(rows.size());
        for (int i = rows.size() - 1; i >= 0; i--) {
            SyncLog r = rows.get(i);
            result.add(new SyncLogEntry(r.getLogTime(), r.getLevel(), r.getMessage()));
        }
        return result;
    }

    public void clearLogs() {
        syncLogRepository.deleteAllInBatch();
    }

    public void addLog(String level, String text) {
        String ts = LocalDateTime.now().format(LOG_TIME_FMT);
        syncLogRepository.save(new SyncLog(null, ts, level, truncate(text, 500)));
        syncLogRepository.deleteOlderThanLatest3000();
    }

    private static String truncate(String s, int maxLen) {
        if (s == null) {
            return null;
        }
        return s.length() <= maxLen ? s : s.substring(0, maxLen);
    }
}
