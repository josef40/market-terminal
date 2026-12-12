package josef.stockscreener.service;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;

import java.time.LocalDate;
import java.util.ArrayDeque;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.BooleanSupplier;
import java.util.function.Supplier;

@Service
@Slf4j
public class MassiveClient {

    private final RestClient restClient;
    private final String apiKey;
    private final String baseUrl;
    private final long minIntervalMs;

    private static final long WINDOW_MS = 60_000L;
    /** Extra hold time so our local window never frees a slot before Massive's does. */
    private static final long SAFETY_MARGIN_MS = 500L;
    private static final long HOLD_MS = WINDOW_MS + SAFETY_MARGIN_MS;
    private static final long RATE_LIMIT_BACKOFF_MS = 62_000L;
    private static final int MAX_CALLS_PER_MINUTE = 5;

    private final ArrayDeque<Long> recentCallTimesMs = new ArrayDeque<>();
    private volatile long backoffUntilEpochMs = 0L;
    private final List<BooleanSupplier> backgroundBusyChecks = new CopyOnWriteArrayList<>();
    private static final ThreadLocal<Boolean> INTERACTIVE = new ThreadLocal<>();

    /**
     * Registers a check that returns true while a background job (e.g. auto sync) wants every
     * available call for itself. Interactive callers are refused while any check is true.
     */
    public void addBackgroundBusyCheck(BooleanSupplier check) {
        backgroundBusyChecks.add(check);
    }

    /**
     * Runs the action in "interactive" mode: instead of waiting for a free call slot, the
     * Massive call fails immediately with {@link NoCallsAvailableException}.
     */
    public <T> T callInteractive(Supplier<T> action) {
        Boolean previous = INTERACTIVE.get();
        INTERACTIVE.set(Boolean.TRUE);
        try {
            return action.get();
        } finally {
            if (previous == null) {
                INTERACTIVE.remove();
            } else {
                INTERACTIVE.set(previous);
            }
        }
    }

    /** Epoch ms when the next call may be made; 0 when a call can be made right now. */
    public synchronized long getNextSlotEpochMs() {
        long now = System.currentTimeMillis();
        pruneExpiredCalls(now);
        long t = backoffUntilEpochMs > now ? backoffUntilEpochMs : 0L;
        if (recentCallTimesMs.size() >= MAX_CALLS_PER_MINUTE) {
            t = Math.max(t, recentCallTimesMs.peekFirst() + HOLD_MS);
        }
        return t;
    }

    /** Epoch ms when the oldest used slot refills; 0 when no slot is in use. */
    public synchronized long getNextSlotFreeEpochMs() {
        long now = System.currentTimeMillis();
        pruneExpiredCalls(now);
        long t = recentCallTimesMs.isEmpty() ? 0L : recentCallTimesMs.peekFirst() + HOLD_MS;
        if (backoffUntilEpochMs > now) {
            t = Math.max(t, backoffUntilEpochMs);
        }
        return t;
    }

    public synchronized int getCallsInLastMinute() {
        long now = System.currentTimeMillis();
        pruneExpiredCalls(now);
        return backoffUntilEpochMs > now ? MAX_CALLS_PER_MINUTE : recentCallTimesMs.size();
    }

    public int getMaxCallsPerMinute() {
        return MAX_CALLS_PER_MINUTE;
    }

    private void pruneExpiredCalls(long now) {
        long cutoff = now - HOLD_MS;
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
                    backoffUntilEpochMs = Math.max(backoffUntilEpochMs, System.currentTimeMillis() + RATE_LIMIT_BACKOFF_MS);
                    continue;
                }
                throw e;
            }
        }
        throw new IllegalStateException("Failed Massive API call after retries");
    }

    /**
     * Reserves one call slot. Background callers sleep until a slot is free; interactive callers
     * get a {@link NoCallsAvailableException} instead of waiting.
     */
    private void waitForSlot() {
        boolean interactive = Boolean.TRUE.equals(INTERACTIVE.get());
        if (interactive) {
            for (BooleanSupplier busy : backgroundBusyChecks) {
                if (busy.getAsBoolean()) {
                    throw new NoCallsAvailableException(NoCallsAvailableException.Reason.AUTO_SYNC, 0L);
                }
            }
        }
        while (true) {
            long waitMs;
            synchronized (this) {
                long now = System.currentTimeMillis();
                if (minIntervalMs <= 0) {
                    recentCallTimesMs.addLast(now);
                    pruneExpiredCalls(now);
                    return;
                }
                pruneExpiredCalls(now);
                boolean backedOff = backoffUntilEpochMs > now;
                if (!backedOff && recentCallTimesMs.size() < MAX_CALLS_PER_MINUTE) {
                    recentCallTimesMs.addLast(now);
                    return;
                }
                long windowFree = recentCallTimesMs.size() >= MAX_CALLS_PER_MINUTE
                    ? recentCallTimesMs.peekFirst() + HOLD_MS
                    : 0L;
                long until = Math.max(backedOff ? backoffUntilEpochMs : 0L, windowFree);
                if (interactive) {
                    throw new NoCallsAvailableException(NoCallsAvailableException.Reason.RATE_LIMIT, until);
                }
                waitMs = Math.max(1L, until - now);
            }
            sleepQuietly(waitMs);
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
