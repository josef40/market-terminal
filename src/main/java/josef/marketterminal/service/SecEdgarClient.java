package josef.marketterminal.service;

import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpHeaders;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;
import org.xml.sax.InputSource;

import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import java.io.StringReader;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
@Slf4j
public class SecEdgarClient {

    private static final String USER_AGENT = "JosefMarketApp contact@josefmarketapp.com";
    private static final String CURRENT_FORM4_ATOM_URL =
        "https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=4&company=&dateb=&owner=only&start={start}&count={count}&output=atom";
    private static final String ARCHIVES_BASE = "https://www.sec.gov/Archives/edgar/data/";
    private static final Pattern ARCHIVE_URL_PATTERN =
        Pattern.compile("/Archives/edgar/data/(\\d+)/(\\d+)/");
    private static final DateTimeFormatter LABEL_FMT =
        DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");

    private final RestClient restClient;
    private long lastRequestMs = 0L;

    public SecEdgarClient() {
        this.restClient = RestClient.builder()
            .defaultHeader(HttpHeaders.USER_AGENT, USER_AGENT)
            .defaultHeader(HttpHeaders.ACCEPT, "application/xml, application/json, text/xml, */*")
            .build();
    }

    private synchronized void throttle() {
        long now = System.currentTimeMillis();
        long waitMs = 120L - (now - lastRequestMs);
        if (waitMs > 0) {
            try {
                Thread.sleep(waitMs);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
        lastRequestMs = System.currentTimeMillis();
    }

    public List<Form4FeedEntry> fetchLatestForm4Entries(int count) {
        return fetchForm4EntriesPage(0, count);
    }

    public List<Form4FeedEntry> fetchForm4EntriesPage(int start, int count) {
        throttle();
        String xml = restClient.get()
            .uri(CURRENT_FORM4_ATOM_URL, start, count)
            .retrieve()
            .body(String.class);
        if (xml == null || xml.isBlank()) {
            return List.of();
        }
        try {
            Document doc = parseXml(xml);
            NodeList entries = doc.getElementsByTagName("entry");
            Map<String, Form4FeedEntry> uniqueByAcc = new LinkedHashMap<>();
            for (int i = 0; i < entries.getLength(); i++) {
                Element entry = (Element) entries.item(i);
                String title = childText(entry, "title");
                String updated = childText(entry, "updated");
                String idText = childText(entry, "id");
                String href = "";
                NodeList links = entry.getElementsByTagName("link");
                if (links.getLength() > 0) {
                    href = ((Element) links.item(0)).getAttribute("href");
                }
                Matcher m = ARCHIVE_URL_PATTERN.matcher(href);
                if (!m.find()) {
                    continue;
                }
                String cik = m.group(1);
                String accNoDashes = m.group(2);
                String acc = accNoDashes;
                int eqIdx = idText.indexOf("accession-number=");
                if (eqIdx >= 0) {
                    acc = idText.substring(eqIdx + "accession-number=".length()).trim();
                }
                boolean isIssuer = title.contains("(Issuer)");
                long epochMs = parseUpdatedEpochMs(updated);
                Form4FeedEntry existing = uniqueByAcc.get(acc);
                if (existing == null || isIssuer) {
                    uniqueByAcc.put(acc, new Form4FeedEntry(acc, cik, accNoDashes, epochMs));
                }
            }
            return new ArrayList<>(uniqueByAcc.values());
        } catch (Exception e) {
            log.warn("Failed to parse SEC Form 4 Atom feed: {}", e.getMessage());
            return List.of();
        }
    }

    public Form4BuySummary fetchOpenMarketBuy(Form4FeedEntry entry) {
        try {
            throttle();
            String indexUrl = ARCHIVES_BASE + entry.cik() + "/" + entry.accNoDashes() + "/index.json";
            IndexResponse indexJson = restClient.get()
                .uri(indexUrl)
                .retrieve()
                .body(IndexResponse.class);
            if (indexJson == null || indexJson.directory() == null || indexJson.directory().item() == null) {
                return null;
            }
            String xmlFileName = null;
            for (IndexItem item : indexJson.directory().item()) {
                String name = item.name() == null ? "" : item.name();
                if (name.toLowerCase(Locale.ROOT).endsWith(".xml")
                    && !name.toLowerCase(Locale.ROOT).startsWith("xsl")) {
                    xmlFileName = name;
                    break;
                }
            }
            if (xmlFileName == null) {
                return null;
            }

            throttle();
            String docUrl = ARCHIVES_BASE + entry.cik() + "/" + entry.accNoDashes() + "/" + xmlFileName;
            String xml = restClient.get()
                .uri(docUrl)
                .retrieve()
                .body(String.class);
            if (xml == null || xml.isBlank()) {
                return null;
            }
            return parseForm4BuyXml(xml, entry);
        } catch (Exception e) {
            log.debug("Failed to fetch/parse Form 4 {} : {}", entry.accessionNumber(), e.getMessage());
            return null;
        }
    }

    private Form4BuySummary parseForm4BuyXml(String xml, Form4FeedEntry entry) throws Exception {
        Document doc = parseXml(xml);
        String symbol = firstTagText(doc, "issuerTradingSymbol").trim().toUpperCase(Locale.ROOT);
        if (symbol.isEmpty() || "NONE".equalsIgnoreCase(symbol) || "N/A".equalsIgnoreCase(symbol)) {
            return null;
        }

        String ownerName = firstTagText(doc, "rptOwnerName").trim();
        String ownerTitle = resolveOwnerTitle(doc);

        NodeList txs = doc.getElementsByTagName("nonDerivativeTransaction");
        double totalShares = 0.0;
        double totalDollars = 0.0;
        Double sharesAfter = null;
        String txDate = "";

        for (int i = 0; i < txs.getLength(); i++) {
            Element tx = (Element) txs.item(i);
            String code = nestedValue(tx, "transactionCode").trim().toUpperCase(Locale.ROOT);
            if (!"P".equals(code)) {
                continue;
            }
            double shares = parseDoubleSafe(nestedValue(tx, "transactionShares"));
            double price = parseDoubleSafe(nestedValue(tx, "transactionPricePerShare"));
            if (shares <= 0 || price <= 0) {
                continue;
            }
            totalShares += shares;
            totalDollars += shares * price;
            String d = nestedValue(tx, "transactionDate").trim();
            if (!d.isEmpty()) {
                txDate = d;
            }
            double owned = parseDoubleSafe(nestedValue(tx, "sharesOwnedFollowingTransaction"));
            if (owned > 0 && (sharesAfter == null || owned > sharesAfter)) {
                sharesAfter = owned;
            }
        }

        if (totalShares <= 0 || totalDollars <= 0) {
            return null;
        }

        double avgPrice = totalDollars / totalShares;
        String filedLabel = Instant.ofEpochMilli(entry.filedAtEpochMs())
            .atZone(ZoneId.systemDefault())
            .format(LABEL_FMT);

        return new Form4BuySummary(
            entry.accessionNumber(),
            entry.filedAtEpochMs(),
            filedLabel,
            txDate,
            symbol,
            avgPrice,
            totalShares,
            totalDollars,
            sharesAfter,
            ownerName,
            ownerTitle
        );
    }

    private static String resolveOwnerTitle(Document doc) {
        String officerTitle = firstTagText(doc, "officerTitle").trim();
        if (!officerTitle.isEmpty()) {
            return officerTitle;
        }
        List<String> roles = new ArrayList<>();
        if (isTruthy(firstTagText(doc, "isDirector"))) {
            roles.add("Director");
        }
        if (isTruthy(firstTagText(doc, "isTenPercentOwner"))) {
            roles.add("10% Owner");
        }
        if (isTruthy(firstTagText(doc, "isOfficer"))) {
            roles.add("Officer");
        }
        if (isTruthy(firstTagText(doc, "isOther"))) {
            String other = firstTagText(doc, "otherText").trim();
            roles.add(other.isEmpty() ? "Other" : other);
        }
        return roles.isEmpty() ? "Insider" : String.join(", ", roles);
    }

    private static boolean isTruthy(String val) {
        String t = val == null ? "" : val.trim();
        return "1".equals(t) || "true".equalsIgnoreCase(t);
    }

    private static Document parseXml(String xml) throws Exception {
        DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
        factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
        factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
        factory.setExpandEntityReferences(false);
        return factory.newDocumentBuilder().parse(new InputSource(new StringReader(xml)));
    }

    private static String childText(Element parent, String tag) {
        NodeList list = parent.getElementsByTagName(tag);
        if (list.getLength() == 0) {
            return "";
        }
        String text = list.item(0).getTextContent();
        return text == null ? "" : text.trim();
    }

    private static String firstTagText(Document doc, String tag) {
        NodeList list = doc.getElementsByTagName(tag);
        if (list.getLength() == 0) {
            return "";
        }
        String text = list.item(0).getTextContent();
        return text == null ? "" : text.trim();
    }

    private static String nestedValue(Element parent, String tag) {
        NodeList list = parent.getElementsByTagName(tag);
        if (list.getLength() == 0) {
            return "";
        }
        Element el = (Element) list.item(0);
        NodeList values = el.getElementsByTagName("value");
        if (values.getLength() > 0) {
            String text = values.item(0).getTextContent();
            return text == null ? "" : text.trim();
        }
        String text = el.getTextContent();
        return text == null ? "" : text.trim();
    }

    private static double parseDoubleSafe(String raw) {
        if (raw == null || raw.isBlank()) {
            return 0.0;
        }
        try {
            double v = Double.parseDouble(raw.trim().replace(",", ""));
            return Double.isFinite(v) ? v : 0.0;
        } catch (NumberFormatException e) {
            return 0.0;
        }
    }

    private static long parseUpdatedEpochMs(String updated) {
        if (updated == null || updated.isBlank()) {
            return System.currentTimeMillis();
        }
        try {
            return OffsetDateTime.parse(updated.trim()).toInstant().toEpochMilli();
        } catch (Exception e) {
            return System.currentTimeMillis();
        }
    }

    private record IndexResponse(IndexDirectory directory) {
    }

    private record IndexDirectory(List<IndexItem> item) {
    }

    private record IndexItem(String name) {
    }

    public record Form4FeedEntry(String accessionNumber, String cik, String accNoDashes, long filedAtEpochMs) {
    }

    public record Form4BuySummary(
        String accessionNumber,
        long filedAtEpochMs,
        String filedAtLabel,
        String transactionDate,
        String symbol,
        double price,
        double shares,
        double dollarValue,
        Double sharesOwnedAfter,
        String ownerName,
        String ownerTitle
    ) {
    }
}
