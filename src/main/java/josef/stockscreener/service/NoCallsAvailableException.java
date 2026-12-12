package josef.stockscreener.service;

/** Thrown to an interactive caller when no Massive API call can be made right now. */
public class NoCallsAvailableException extends RuntimeException {

    public enum Reason {
        /** Every call slot in the rolling minute is used (or a 429 backoff is active). */
        RATE_LIMIT,
        /** Auto sync is running and keeps the calls for itself. */
        AUTO_SYNC
    }

    private final Reason reason;
    private final long retryAtEpochMs;

    public NoCallsAvailableException(Reason reason, long retryAtEpochMs) {
        super(reason == Reason.AUTO_SYNC
            ? "Auto sync is using the API calls"
            : "No API calls available");
        this.reason = reason;
        this.retryAtEpochMs = retryAtEpochMs;
    }

    public Reason getReason() {
        return reason;
    }

    /** Epoch ms when a call should be available again, or 0 if unknown. */
    public long getRetryAtEpochMs() {
        return retryAtEpochMs;
    }
}
