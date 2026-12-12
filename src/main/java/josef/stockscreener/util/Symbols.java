package josef.stockscreener.util;

import java.util.Locale;

public final class Symbols {

    private Symbols() {
    }

    public static String normalize(String symbol) {
        return symbol.trim().toUpperCase(Locale.ROOT);
    }
}
