package josef.marketterminal.service;

import jakarta.annotation.PostConstruct;
import josef.marketterminal.model.InsiderTrade;
import josef.marketterminal.model.Ticker;
import josef.marketterminal.repository.InsiderTradeRepository;
import josef.marketterminal.repository.TickerRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

@Service
@RequiredArgsConstructor
public class InsiderService {

    private static final ZoneId SEC_ZONE = ZoneId.of("America/New_York");

    private final SecEdgarClient secEdgarClient;
    private final InsiderTradeRepository insiderTradeRepository;
    private final TickerRepository tickerRepository;

    private final Set<String> seenAccessions = ConcurrentHashMap.newKeySet();
    private LocalDate fullDaySyncedEt = null;

    @PostConstruct
    void initSeenAccessions() {
        seenAccessions.addAll(insiderTradeRepository.findAllAccessionNumbers());
    }

    public List<InsiderTrade> getCachedTrades() {
        return insiderTradeRepository.findTop200ByOrderByFiledAtEpochMsDescIdDesc();
    }

    public synchronized RefreshResult refreshLatestTrades() {
        LocalDate todayEt = LocalDate.now(SEC_ZONE);
        boolean canStopAtSeen = todayEt.equals(fullDaySyncedEt);
        boolean filterToKnownTickers = tickerRepository.count() > 0;
        int checked = 0;
        List<InsiderTrade> added = new ArrayList<>();
        boolean reachedOlderDay = false;

        for (int start = 0; start < 2000; start += 100) {
            List<SecEdgarClient.Form4FeedEntry> entries = secEdgarClient.fetchForm4EntriesPage(start, 100);
            if (entries.isEmpty()) {
                break;
            }
            boolean stopPaging = false;
            for (SecEdgarClient.Form4FeedEntry entry : entries) {
                LocalDate filedEt = Instant.ofEpochMilli(entry.filedAtEpochMs())
                    .atZone(SEC_ZONE)
                    .toLocalDate();
                if (filedEt.isBefore(todayEt)) {
                    reachedOlderDay = true;
                    stopPaging = true;
                    break;
                }
                if (seenAccessions.contains(entry.accessionNumber())) {
                    if (canStopAtSeen) {
                        stopPaging = true;
                        break;
                    }
                    continue;
                }
                checked++;
                seenAccessions.add(entry.accessionNumber());

                SecEdgarClient.Form4BuySummary summary = secEdgarClient.fetchOpenMarketBuy(entry);
                if (summary == null) {
                    continue;
                }

                Ticker ticker = tickerRepository.findById(summary.symbol()).orElse(null);
                if (filterToKnownTickers && ticker == null) {
                    continue;
                }

                Double pctOwned = null;
                if (summary.sharesOwnedAfter() != null
                    && ticker != null
                    && ticker.getMarketCap() != null
                    && ticker.getMarketCap() > 0
                    && summary.price() > 0) {
                    double estSharesOut = ticker.getMarketCap() / summary.price();
                    if (estSharesOut > 0) {
                        pctOwned = (summary.sharesOwnedAfter() / estSharesOut) * 100.0;
                    }
                }

                InsiderTrade trade = InsiderTrade.builder()
                    .accessionNumber(summary.accessionNumber())
                    .filedAtEpochMs(summary.filedAtEpochMs())
                    .filedAtLabel(summary.filedAtLabel())
                    .transactionDate(summary.transactionDate())
                    .symbol(summary.symbol())
                    .price(summary.price())
                    .shares(summary.shares())
                    .dollarValue(summary.dollarValue())
                    .sharesOwnedAfter(summary.sharesOwnedAfter())
                    .pctOwned(pctOwned)
                    .ownerName(summary.ownerName())
                    .ownerTitle(summary.ownerTitle())
                    .build();
                added.add(trade);
            }
            if (stopPaging || entries.size() < 20) {
                break;
            }
        }

        if (reachedOlderDay || canStopAtSeen) {
            fullDaySyncedEt = todayEt;
        }
        if (!added.isEmpty()) {
            insiderTradeRepository.saveAll(added);
        }
        return new RefreshResult(getCachedTrades(), checked, added.size());
    }

    public record RefreshResult(List<InsiderTrade> trades, int checkedFilings, int newTrades) {
    }
}
