package josef.stockscreener.service;

import josef.stockscreener.model.WatchlistItem;
import josef.stockscreener.model.WatchlistSection;
import josef.stockscreener.repository.BatchFetchQueueRepository;
import josef.stockscreener.repository.WatchlistRepository;
import josef.stockscreener.repository.WatchlistSectionRepository;
import josef.stockscreener.util.Symbols;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Locale;

@Service
@RequiredArgsConstructor
public class WatchlistService {

    private final WatchlistRepository watchlistRepository;
    private final WatchlistSectionRepository watchlistSectionRepository;
    private final BatchFetchQueueRepository batchFetchQueueRepository;

    public record WatchlistSectionDto(String id, String title, boolean collapsed, int index) {}

    /** Adds the symbol if absent, removes it if present. Returns true when it is now in the watchlist. */
    public boolean toggle(String symbol) {
        String sym = Symbols.normalize(symbol);
        if (watchlistRepository.existsById(sym)) {
            watchlistRepository.deleteById(sym);
            return false;
        }
        int nextOrder = watchlistRepository.findMaxSortOrder() + 1;
        watchlistRepository.save(new WatchlistItem(sym, Instant.now(), nextOrder, null));
        return true;
    }

    @Transactional
    public void clear() {
        watchlistRepository.deleteAllInBatch();
        watchlistSectionRepository.deleteAllInBatch();
    }

    public List<WatchlistSectionDto> getSections() {
        return watchlistSectionRepository.findAllByOrderByIndexAscSortOrderAsc().stream()
            .map(s -> new WatchlistSectionDto(s.getId(), s.getTitle(), s.isCollapsed(), s.getIndex()))
            .toList();
    }

    @Transactional
    public int saveSections(List<WatchlistSectionDto> sections) {
        watchlistSectionRepository.deleteAllInBatch();
        batchFetchQueueRepository.deleteAllInBatch();
        if (sections != null) {
            for (int i = 0; i < sections.size(); i++) {
                WatchlistSectionDto dto = sections.get(i);
                if (dto.id() == null || dto.id().isBlank()) continue;
                String title = (dto.title() == null || dto.title().isBlank()) ? "Section" : dto.title().trim();
                watchlistSectionRepository.save(new WatchlistSection(
                    dto.id().trim(),
                    title,
                    dto.collapsed(),
                    Math.max(0, dto.index()),
                    i
                ));
            }
        }
        return sections == null ? 0 : sections.size();
    }

    /** Returns the normalized color that was cleared. */
    public String clearColor(String color) {
        String c = color.trim().toLowerCase(Locale.ROOT);
        if ("none".equals(c) || "all".equals(c)) {
            watchlistRepository.clearAllColors();
        } else {
            watchlistRepository.clearColor(c);
        }
        return c;
    }

    public void clearAllColors() {
        watchlistRepository.clearAllColors();
    }

    public void setColor(String symbol, String color) {
        String sym = Symbols.normalize(symbol);
        watchlistRepository.findById(sym).ifPresent(item -> {
            item.setColor(color == null || color.isBlank() ? null : color.trim());
            watchlistRepository.save(item);
        });
    }

    public void reorder(List<String> symbols) {
        for (int i = 0; i < symbols.size(); i++) {
            String sym = Symbols.normalize(symbols.get(i));
            final int order = i;
            watchlistRepository.findById(sym).ifPresent(item -> {
                item.setSortOrder(order);
                watchlistRepository.save(item);
            });
        }
    }
}
