package josef.marketterminal.service;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;

import java.time.LocalDate;
import java.util.ArrayDeque;
import java.util.List;

@Service
@Slf4j
public class MassiveClient {

    private final RestClient restClient;
    private final String apiKey;
    private final String baseUrl;
    private final long minIntervalMs;

    private static final long WINDOW_MS = 60_000L;
    private static final int MAX_CALLS_PER_MINUTE = 5;

    private long lastCallMs = 0L;
    private volatile long nextAllowedCallEpochMs = 0L;
    private final ArrayDeque<Long> recentCallTimesMs = new ArrayDeque<>();

    public long getNextAllowedCallEpochMs() {
        return nextAllowedCallEpochMs;
    }

    public synchronized long getNextSlotFreeEpochMs() {
        pruneExpiredCalls(System.currentTimeMillis());
        if (recentCallTimesMs.isEmpty()) {
            return 0L;
        }
        return recentCallTimesMs.peekFirst() + WINDOW_MS;
    }

    public synchronized long getNextSlotEpochMs() {
        pruneExpiredCalls(System.currentTimeMillis());
        if (recentCallTimesMs.size() < MAX_CALLS_PER_MINUTE) {
            return nextAllowedCallEpochMs;
        }
        return Math.max(nextAllowedCallEpochMs, recentCallTimesMs.peekFirst() + WINDOW_MS);
    }

    public synchronized int getCallsInLastMinute() {
        pruneExpiredCalls(System.currentTimeMillis());
        return recentCallTimesMs.size();
    }

    public int getMaxCallsPerMinute() {
        return MAX_CALLS_PER_MINUTE;
    }

    private void pruneExpiredCalls(long now) {
        long cutoff = now - WINDOW_MS;
        while (!recentCallTimesMs.isEmpty() && recentCallTimesMs.peekFirst() <= cutoff) {
            recentCallTimesMs.removeFirst();
        }
    }

    public MassiveClient(
        @Value("${massive.api.key:}") String apiKey,
        @Value("${massive.api.base-url:https://api.massive.com}") String baseUrl,
        @Value("${massive.api.min-interval-ms:12500}") long minIntervalMs
    ) {
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.baseUrl = baseUrl.endsWith("/") ? baseUrl.substring(0, baseUrl.length() - 1) : baseUrl;
        this.minIntervalMs = minIntervalMs;
        this.restClient = RestClient.builder().build();
    }

    public boolean isConfigured() {
        return !apiKey.isBlank();
    }

    public TickersPageResponse fetchTickersPage(String nextUrl) {
        String url = (nextUrl != null && !nextUrl.isBlank())
            ? appendApiKey(nextUrl)
            : baseUrl + "/v3/reference/tickers?market=stocks&active=true&limit=1000&apiKey=" + apiKey;
        return getWithRateLimit(url, TickersPageResponse.class);
    }

    public GroupedDailyResponse fetchGroupedDaily(LocalDate date) {
        String url = String.format(
            "%s/v2/aggs/grouped/locale/us/market/stocks/%s?adjusted=true&apiKey=%s",
            baseUrl, date, apiKey
        );
        return getWithRateLimit(url, GroupedDailyResponse.class);
    }

    public HourlyAggsResponse fetch30MinBars(String symbol, LocalDate from, LocalDate to) {
        return fetchAggBars(symbol, 30, "minute", from, to, "desc");
    }

    public HourlyAggsResponse fetchDailyBars(String symbol, LocalDate from, LocalDate to) {
        return fetchAggBars(symbol, 1, "day", from, to, "asc");
    }

    public HourlyAggsResponse fetch15MinBars(String symbol, LocalDate from, LocalDate to) {
        return fetchAggBars(symbol, 15, "minute", from, to, "desc");
    }

    public HourlyAggsResponse fetch1MinBars(String symbol, LocalDate from, LocalDate to) {
        return fetchAggBars(symbol, 1, "minute", from, to, "desc");
    }

    private HourlyAggsResponse fetchAggBars(
            String symbol, int multiplier, String timespan, LocalDate from, LocalDate to, String sort) {
        String url = String.format(
            "%s/v2/aggs/ticker/%s/range/%d/%s/%s/%s?adjusted=true&sort=%s&limit=50000&apiKey=%s",
            baseUrl, symbol, multiplier, timespan, from, to, sort, apiKey
        );
        return getWithRateLimit(url, HourlyAggsResponse.class);
    }

    public TickerDetailsResponse fetchTickerDetails(String symbol) {
        String url = String.format(
            "%s/v3/reference/tickers/%s?apiKey=%s",
            baseUrl, symbol, apiKey
        );
        return getWithRateLimit(url, TickerDetailsResponse.class);
    }

    private String appendApiKey(String url) {
        if (url.contains("apiKey=")) {
            return url;
        }
        return url + (url.contains("?") ? "&" : "?") + "apiKey=" + apiKey;
    }

    private <T> T getWithRateLimit(String url, Class<T> responseType) {
        if (!isConfigured()) {
            throw new IllegalStateException("MASSIVE_API_KEY is not configured in .env or environment.");
        }
        for (int attempt = 1; attempt <= 3; attempt++) {
            waitForSlot();
            try {
                return restClient.get()
                    .uri(url)
                    .retrieve()
                    .body(responseType);
            } catch (HttpClientErrorException e) {
                if (e.getStatusCode() == HttpStatus.TOO_MANY_REQUESTS && attempt < 3) {
                    log.warn("Massive 429 rate limit hit (attempt {}), backing off 62s...", attempt);
                    nextAllowedCallEpochMs = System.currentTimeMillis() + 62_000L;
                    sleepQuietly(62_000L);
                    nextAllowedCallEpochMs = 0L;
                    continue;
                }
                throw e;
            }
        }
        throw new IllegalStateException("Failed Massive API call after retries");
    }

    private void waitForSlot() {
        while (true) {
            long waitMs;
            synchronized (this) {
                long now = System.currentTimeMillis();
                if (minIntervalMs <= 0) {
                    lastCallMs = now;
                    recentCallTimesMs.addLast(lastCallMs);
                    pruneExpiredCalls(lastCallMs);
                    return;
                }
                pruneExpiredCalls(now);
                if (recentCallTimesMs.size() < MAX_CALLS_PER_MINUTE) {
                    nextAllowedCallEpochMs = 0L;
                    lastCallMs = now;
                    recentCallTimesMs.addLast(now);
                    return;
                }
                waitMs = (recentCallTimesMs.peekFirst() + WINDOW_MS) - now;
                if (waitMs <= 0) {
                    continue;
                }
                nextAllowedCallEpochMs = now + waitMs;
            }
            try {
                sleepQuietly(waitMs);
            } finally {
                nextAllowedCallEpochMs = 0L;
            }
        }
    }

    private void sleepQuietly(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Sync interrupted", e);
        }
    }

    public record TickersPageResponse(
        List<TickerItem> results,
        String next_url
    ) {
    }

    public record TickerItem(
        String ticker,
        String name,
        String primary_exchange,
        String type,
        Boolean active
    ) {
    }

    public record GroupedDailyResponse(
        List<GroupedBar> results
    ) {
    }

    public record GroupedBar(
        String T,
        double o,
        double h,
        double l,
        double c,
        double v
    ) {
    }

    public record HourlyAggsResponse(
        List<HourlyAggBar> results
    ) {
    }

    public record HourlyAggBar(
        long t,
        double o,
        double h,
        double l,
        double c,
        double v
    ) {
    }

    public record TickerDetailsResponse(
        TickerDetails results
    ) {
    }

    public record TickerDetails(
        String ticker,
        String name,
        String primary_exchange,
        String type,
        String sic_code,
        String sic_description
    ) {
    }
}
