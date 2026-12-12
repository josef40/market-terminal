import { ctx, el, state } from './state.js';
import { candleSeries, computeChartTimeMeta, computeLodSegments, computeSmaData, maSeriesList, resetChartView, syncOverlayRightOffset, updateSizeCalculator, updateVolumeStats, volumeAvgSeries, volumeSeries } from './chart-core.js';
import { loadDrawings, renderDrawings, updateCandleHlPill } from './drawings.js';
import { NoCallsError, fetchChartData, formatPct, getActiveRows, getCacheForTimeframe, getCustomChartPayload, getFetchEndpoint, prefetchNeighbors } from './data-fetch.js';
import { renderList, updateNavPosition } from './list-panel.js';
import { ensureIndicesSectorsDataLoaded } from './indices-sectors.js';
import { pollSyncStatus, saveListScroll } from './sync-ui.js';
import { openSymbolChart, persistActiveSymbol } from './fetching.js';

let fetchStatusClearTimer = null;
ctx.fetchWaitTimer = null;
let hasHeaderFetchOverride = false;

export function renderHeaderCallTimer() {
    const s = ctx.lastSyncStatus;
    if (!s) {
        if (!hasHeaderFetchOverride && el.hdrFetchStatus) el.hdrFetchStatus.classList.add('hidden');
        return;
    }
    const max = s.maxCallsPerMinute || 5;
    const used = Math.min(max, s.callsInLastMinute || 0);
    const left = Math.max(0, max - used);
    const refreshSec = (s.nextSlotFreeEpochMs && s.nextSlotFreeEpochMs > Date.now())
        ? Math.ceil((s.nextSlotFreeEpochMs - Date.now()) / 1000)
        : 0;
    const isCoolingDown = left < max && refreshSec > 0;
    const statusText = isCoolingDown
        ? `${left}/${max} · ${refreshSec}s`
        : `${max}/${max} calls`;
    const statusClass = `hdr-fetch-status${isCoolingDown ? ' fetching' : ' ok'}`;
    if (el.fetchingCallTimer) {
        el.fetchingCallTimer.textContent = statusText;
        el.fetchingCallTimer.className = statusClass;
    }
}

export function setHeaderFetchStatus(text, type = '', autoClearMs = 0) {
    if (fetchStatusClearTimer) {
        clearTimeout(fetchStatusClearTimer);
        fetchStatusClearTimer = null;
    }
    if (!el.hdrFetchStatus) return;
    if (!text) {
        hasHeaderFetchOverride = false;
        el.hdrFetchStatus.textContent = '';
        el.hdrFetchStatus.className = 'hdr-fetch-status hidden';
        return;
    }
    hasHeaderFetchOverride = true;
    el.hdrFetchStatus.textContent = text;
    el.hdrFetchStatus.className = `hdr-fetch-status${type ? ` ${type}` : ''}`;
    if (autoClearMs > 0) {
        fetchStatusClearTimer = setTimeout(() => {
            setHeaderFetchStatus('');
        }, autoClearMs);
    }
}

export function stopFetchWaitTimer() {
    if (ctx.fetchWaitTimer) {
        clearInterval(ctx.fetchWaitTimer);
        ctx.fetchWaitTimer = null;
    }
}

// --- "No calls available" notice shown in the middle of the chart ---
let chartNoticeTimer = null;

export function hideChartNotice() {
    if (chartNoticeTimer) {
        clearInterval(chartNoticeTimer);
        chartNoticeTimer = null;
    }
    if (el.chartNotice) {
        el.chartNotice.textContent = '';
        el.chartNotice.classList.add('hidden');
    }
}

function buildChartNoticeText(info, symbol) {
    if (info.reason === 'AUTO_SYNC') {
        return `Can't fetch ${symbol} right now. Auto sync is using the API calls.`;
    }
    const sec = info.retryAtEpochMs > Date.now() ? Math.ceil((info.retryAtEpochMs - Date.now()) / 1000) : 0;
    return sec > 0
        ? `No API calls available for ${symbol}. Next call in ${sec}s.`
        : `No API calls available for ${symbol}. Try again.`;
}

export function showChartNotice(info, symbol) {
    if (!el.chartNotice) return;
    hideChartNotice();
    const update = () => {
        el.chartNotice.textContent = buildChartNoticeText(info, symbol);
    };
    update();
    el.chartNotice.classList.remove('hidden');
    chartNoticeTimer = setInterval(update, 500);
}

const EXCHANGE_DISPLAY_MAP = {
    XNAS: 'NASDAQ',
    XNYS: 'NYSE',
    ARCX: 'ARCA',
    XASE: 'AMEX',
    BATS: 'BATS',
};

function formatExchangeLabel(sym, rawExchange) {
    if (sym === '?DI') return 'US 5000';
    const ex = (rawExchange || '').trim().toUpperCase();
    if (!ex) return '';
    return EXCHANGE_DISPLAY_MAP[ex] || ex;
}

export function updateHeader(row, data) {
    const sym = row ? row.symbol : '';
    el.hdrSymbol.textContent = sym || '—';
    if (el.hdrExchange) {
        const stockMatch = sym
            ? (state.screenerRows.find(r => r.symbol === sym)
                || state.allStocksRows.find(r => r.symbol === sym)
                || state.watchlistRows.find(r => r.symbol === sym))
            : null;
        const rawEx = data?.exchange || row?.exchange || stockMatch?.exchange || '';
        const label = formatExchangeLabel(sym, rawEx);
        if (label) {
            el.hdrExchange.textContent = label;
            el.hdrExchange.classList.remove('hidden');
        } else {
            el.hdrExchange.textContent = '';
            el.hdrExchange.classList.add('hidden');
        }
    }
    updateSectorIndicator(data?.sector ?? row?.sector, data?.industry ?? row?.industry);
    updateTimeframeFetchedIndicators();
}

function updateSectorIndicator(sector, industry) {
    if (!el.sectorIndicator) return;
    const sec = (sector || '').trim();
    const ind = (industry || '').trim();
    if (!sec && !ind) {
        el.sectorIndicator.classList.add('hidden');
        el.sectorIndicator.textContent = '';
        return;
    }

    el.sectorIndicator.textContent = '';
    const appendValue = (value, valClass) => {
        const val = document.createElement('span');
        val.className = valClass;
        val.textContent = value;
        el.sectorIndicator.appendChild(val);
    };

    if (sec) {
        appendValue(sec, 'sec-val');
    }
    if (sec && ind) {
        const sep = document.createElement('span');
        sep.className = 'sec-sep';
        sep.textContent = '|';
        el.sectorIndicator.appendChild(sep);
    }
    if (ind) {
        appendValue(ind, 'ind-val');
    }
    el.sectorIndicator.title = [sec, ind].filter(Boolean).join(' · ');
    el.sectorIndicator.classList.remove('hidden');
}

function closeSymbolSearch() {
    if (!el.hdrSymbolInput) return;
    el.hdrSymbolInput.classList.add('hidden');
    el.hdrSymbol.classList.remove('hidden');
}

const symbolMirrorSpan = (() => {
    const s = document.createElement('span');
    s.className = 'hdr-symbol';
    s.style.position = 'fixed';
    s.style.top = '-9999px';
    s.style.left = '-9999px';
    s.style.visibility = 'hidden';
    s.style.whiteSpace = 'pre';
    s.style.pointerEvents = 'none';
    document.body.appendChild(s);
    return s;
})();

function syncSymbolInputWidth() {
    if (!el.hdrSymbolInput) return;
    const text = (el.hdrSymbolInput.value || '').toUpperCase() || 'A';
    symbolMirrorSpan.textContent = text;
    const w = symbolMirrorSpan.getBoundingClientRect().width;
    el.hdrSymbolInput.style.width = `${Math.ceil(w)}px`;
}

export function openSymbolSearch(initialChar) {
    if (!el.hdrSymbolInput) return;
    el.hdrSymbol.classList.add('hidden');
    el.hdrSymbolInput.classList.remove('hidden');
    if (typeof initialChar === 'string' && initialChar.length > 0) {
        el.hdrSymbolInput.value = initialChar;
        syncSymbolInputWidth();
        el.hdrSymbolInput.focus();
        const len = el.hdrSymbolInput.value.length;
        el.hdrSymbolInput.setSelectionRange(len, len);
    } else {
        el.hdrSymbolInput.value = state.activeSymbol || '';
        syncSymbolInputWidth();
        el.hdrSymbolInput.focus();
        el.hdrSymbolInput.select();
    }
}

export function applyTimeframeUi(tf) {
    if (el.btnTfMonthly) el.btnTfMonthly.classList.toggle('active', tf === 'M');
    if (el.btnTfWeekly) el.btnTfWeekly.classList.toggle('active', tf === 'W');
    if (el.btnTfDaily) el.btnTfDaily.classList.toggle('active', tf === 'D');
    if (el.btnTfHourly) el.btnTfHourly.classList.toggle('active', tf === 'H');
    if (el.btnTf15m) el.btnTf15m.classList.toggle('active', tf === '15m');
    if (el.btnTf1m) el.btnTf1m.classList.toggle('active', tf === '1m');
    updateTimeframeFetchedIndicators();
}

function isCustomIndexSymbol(sym) {
    return sym === '?DI';
}

export function isTimeframeFetched(sym, tf) {
    if (!sym) return false;
    const checkTf = (tf === 'W' || tf === 'M') ? 'D' : tf;
    if (isCustomIndexSymbol(sym)) {
        if (checkTf !== 'D') return false;
        const payload = getCustomChartPayload(sym);
        return Boolean(payload && payload.bars && payload.bars.length > 0);
    }
    const cache = getCacheForTimeframe(checkTf);
    const entry = cache.get(sym);
    if (entry && entry.bars && entry.bars.length > 0) return true;
    if (checkTf === 'D' && ctx.indicesSectorsRawData && Array.isArray(ctx.indicesSectorsRawData[sym]) && ctx.indicesSectorsRawData[sym].length > 0) {
        return true;
    }
    if (checkTf === 'H') {
        const row = state.screenerRows.find(r => r.symbol === sym)
            || state.watchlistRows.find(r => r.symbol === sym);
        return Boolean(row && row.hasHourlyBars);
    }
    return Boolean(state.serverCachedTfs[checkTf] && state.serverCachedTfs[checkTf].has(sym));
}

export function updateTimeframeFetchedIndicators() {
    const sym = state.activeSymbol;
    const customOnly = isCustomIndexSymbol(sym);
    if (el.btnTfMonthly) el.btnTfMonthly.classList.toggle('fetched', isTimeframeFetched(sym, 'M'));
    if (el.btnTfWeekly) el.btnTfWeekly.classList.toggle('fetched', isTimeframeFetched(sym, 'W'));
    if (el.btnTfDaily) el.btnTfDaily.classList.toggle('fetched', isTimeframeFetched(sym, 'D'));
    if (el.btnTfHourly) {
        el.btnTfHourly.classList.toggle('fetched', isTimeframeFetched(sym, 'H'));
        el.btnTfHourly.disabled = customOnly;
    }
    if (el.btnTf15m) {
        el.btnTf15m.classList.toggle('fetched', isTimeframeFetched(sym, '15m'));
        el.btnTf15m.disabled = customOnly;
    }
    if (el.btnTf1m) {
        el.btnTf1m.classList.toggle('fetched', isTimeframeFetched(sym, '1m'));
        el.btnTf1m.disabled = customOnly;
    }
}

export async function setTimeframe(tf) {
    if (!['M', 'W', 'D', 'H', '15m', '1m'].includes(tf)) return;
    if (isCustomIndexSymbol(state.activeSymbol) && !['D', 'W', 'M'].includes(tf)) return;
    if (state.timeframe === tf) return;
    state.timeframe = tf;
    localStorage.setItem('cr_timeframe', tf);
    applyTimeframeUi(tf);

    if (!state.activeSymbol) return;
    const activeIdx = getActiveRows().findIndex(r => r.symbol === state.activeSymbol);
    if (activeIdx >= 0) {
        selectIndex(activeIdx);
    } else {
        openSymbolChart(state.activeSymbol);
    }
}

if (el.btnTfMonthly) el.btnTfMonthly.addEventListener('click', () => setTimeframe('M'));
if (el.btnTfWeekly) el.btnTfWeekly.addEventListener('click', () => setTimeframe('W'));
if (el.btnTfDaily) el.btnTfDaily.addEventListener('click', () => setTimeframe('D'));
if (el.btnTfHourly) el.btnTfHourly.addEventListener('click', () => setTimeframe('H'));
if (el.btnTf15m) el.btnTf15m.addEventListener('click', () => setTimeframe('15m'));
if (el.btnTf1m) el.btnTf1m.addEventListener('click', () => setTimeframe('1m'));

export async function loadCustomSymbol(symbol) {
    if (!symbol) return;
    hideChartNotice();
    if (symbol === '?DI') {
        if (!['D', 'W', 'M'].includes(state.timeframe)) {
            state.timeframe = 'D';
            localStorage.setItem('cr_timeframe', 'D');
            applyTimeframeUi('D');
        }
        await ensureIndicesSectorsDataLoaded();
        const data = getCustomChartPayload(symbol) || { symbol, bars: [] };
        const prevRow = el.tickerList.querySelector('.ticker-row.selected');
        if (prevRow) prevRow.classList.remove('selected');
        state.selectedIndex = -1;
        state.activeSymbol = symbol;
        persistActiveSymbol(symbol);
        updateNavPosition();
        updateHeader({ symbol, name: data.name });
        renderChart({ symbol }, data);
        updateTimeframeFetchedIndicators();
        setHeaderFetchStatus('');
        return;
    }
    const activeIdx = getActiveRows().findIndex(r => r.symbol === symbol);
    if (activeIdx >= 0) {
        setHeaderFetchStatus('');
        selectIndex(activeIdx);
        return;
    }

    const prevSymbol = state.activeSymbol;
    const prevSelectedIndex = state.selectedIndex;

    if (state.activeFetchController) {
        state.activeFetchController.abort();
    }
    const controller = new AbortController();
    state.activeFetchController = controller;

    const cache = getCacheForTimeframe(state.timeframe);
    if (cache.has(symbol)) {
        const cached = cache.get(symbol);
        const prevRow = el.tickerList.querySelector('.ticker-row.selected');
        if (prevRow) prevRow.classList.remove('selected');
        state.selectedIndex = -1;
        state.activeSymbol = symbol;
        persistActiveSymbol(symbol);
        updateNavPosition();
        updateHeader({ symbol });
        cache.set(symbol, cached);
        renderChart({ symbol }, cached);
        setHeaderFetchStatus('');
        return;
    }

    el.hdrSymbol.classList.add('loading');
    const updateWaitText = () => {
        const waitMs = ctx.lastSyncStatus?.nextCallAtEpochMs ? (ctx.lastSyncStatus.nextCallAtEpochMs - Date.now()) : 0;
        if (waitMs > 500) {
            const secs = Math.ceil(waitMs / 1000);
            setHeaderFetchStatus(`Fetching ${symbol} (${secs}s)...`, 'fetching');
        } else {
            setHeaderFetchStatus(`Fetching ${symbol}...`, 'fetching');
        }
    };
    updateWaitText();
    stopFetchWaitTimer();
    ctx.fetchWaitTimer = setInterval(updateWaitText, 500);

    try {
        const endpoint = getFetchEndpoint(symbol, state.timeframe);
        const res = await fetch(endpoint, {
            method: 'POST',
            signal: controller.signal,
        });
        stopFetchWaitTimer();
        if (res.status === 429) {
            const info = await res.json().catch(() => ({}));
            throw new NoCallsError(info);
        }
        if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
        }
        const source = res.headers.get('X-Fetch-Source') || 'API';
        const data = await res.json();
        if (!data.bars || data.bars.length === 0) {
            const msg = source === 'UNKNOWN' ? `Unknown ticker: ${symbol} (run Sync Data if new)` : `No data for ${symbol}`;
            setHeaderFetchStatus(msg, 'error');
            if (!prevSymbol) {
                state.activeSymbol = symbol;
                updateHeader({ symbol });
                renderChart({ symbol }, { bars: [] });
            } else {
                state.activeSymbol = prevSymbol;
                state.selectedIndex = prevSelectedIndex;
            }
            return;
        }

        const prevRow = el.tickerList.querySelector('.ticker-row.selected');
        if (prevRow) prevRow.classList.remove('selected');
        state.selectedIndex = -1;
        state.activeSymbol = symbol;
        persistActiveSymbol(symbol);
        updateNavPosition();
        updateHeader({ symbol });
        cache.set(symbol, data);
        renderChart({ symbol }, data);
        setHeaderFetchStatus('');
        pollSyncStatus();
    } catch (err) {
        stopFetchWaitTimer();
        if (err.name === 'NoCallsError') {
            const prevRow = el.tickerList.querySelector('.ticker-row.selected');
            if (prevRow) prevRow.classList.remove('selected');
            state.selectedIndex = -1;
            state.activeSymbol = symbol;
            persistActiveSymbol(symbol);
            updateNavPosition();
            updateHeader({ symbol });
            setHeaderFetchStatus('');
            renderChart({ symbol }, { bars: [] });
            showChartNotice(err, symbol);
        } else if (err.name !== 'AbortError') {
            console.error(err);
            setHeaderFetchStatus(`Failed to fetch ${symbol}: ${err.message}`, 'error');
        }
    } finally {
        stopFetchWaitTimer();
        el.hdrSymbol.classList.remove('loading');
    }
}

if (el.hdrSymbol) {
    el.hdrSymbol.addEventListener('click', (e) => {
        if (e.button !== 0) return;
        openSymbolSearch();
    });
}

if (el.hdrSymbolInput) {
    el.hdrSymbolInput.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
            e.preventDefault();
            const sym = el.hdrSymbolInput.value.trim().toUpperCase().replace(/[^?A-Z0-9.\-]/g, '');
            closeSymbolSearch();
            if (sym) {
                loadCustomSymbol(sym);
            }
        } else if (e.key === 'Escape') {
            e.preventDefault();
            closeSymbolSearch();
        }
    });

    el.hdrSymbolInput.addEventListener('input', syncSymbolInputWidth);
    el.hdrSymbolInput.addEventListener('blur', closeSymbolSearch);
}

function setSmaMetric(node, pct) {
    if (pct === null || pct === undefined || Number.isNaN(pct) || pct === 0) {
        node.textContent = '—';
        node.className = '';
        return;
    }
    node.textContent = formatPct(pct);
    node.className = pct >= 0 ? 'pos' : 'neg';
}

export async function selectIndex(index) {
    const rows = getActiveRows();
    if (index < 0 || index >= rows.length) return;
    setHeaderFetchStatus('');
    hideChartNotice();

    const prevRow = el.tickerList.querySelector('.ticker-row.selected');
    if (prevRow) prevRow.classList.remove('selected');

    state.selectedIndex = index;
    const row = rows[index];
    if (row.symbol === '?DI' && !['D', 'W', 'M'].includes(state.timeframe)) {
        state.timeframe = 'D';
        localStorage.setItem('cr_timeframe', 'D');
        applyTimeframeUi('D');
    }
    state.activeSymbol = row.symbol;
    persistActiveSymbol(row.symbol);
    if (state.activeTab === 'screener') {
        state.screenerSymbol = row.symbol;
        localStorage.setItem('cr_screener_symbol', row.symbol);
    } else if (state.activeTab === 'watchlist') {
        state.watchlistSymbol = row.symbol;
        localStorage.setItem('cr_watchlist_symbol', row.symbol);
    } else if (state.activeTab === 'all-stocks') {
        state.allStocksSymbol = row.symbol;
        localStorage.setItem('cr_all_stocks_symbol', row.symbol);
    } else if (state.activeTab === 'indices-sectors') {
        state.indicesSectorsSymbol = row.symbol;
        localStorage.setItem('cr_indices_sectors_symbol', row.symbol);
    }

    const domRow = el.tickerList.querySelector(`.ticker-row[data-index="${index}"]`);
    if (domRow) {
        domRow.classList.add('selected');
        domRow.scrollIntoView({ block: 'nearest' });
        saveListScroll();
    }
    updateNavPosition();
    updateHeader(row, state.chartCache.get(row.symbol));

    if (state.activeFetchController) {
        state.activeFetchController.abort();
    }
    const controller = new AbortController();
    state.activeFetchController = controller;

    try {
        const data = await fetchChartData(row.symbol, controller.signal);
        if (state.activeSymbol !== row.symbol) return;
        renderChart(row, data);
        prefetchNeighbors(index);
    } catch (err) {
        if (err.name === 'NoCallsError') {
            if (state.activeSymbol === row.symbol) {
                renderChart(row, { bars: [] });
                showChartNotice(err, row.symbol);
            }
            return;
        }
        if (err.name !== 'AbortError') {
            console.error(err);
        }
    }
}

export function clearChart() {
    hideChartNotice();
    if (state.activeFetchController) {
        state.activeFetchController.abort();
        state.activeFetchController = null;
    }
    ctx.hasChartData = false;
    ctx.chartTimeMeta = computeChartTimeMeta([]);
    state.selectedIndex = -1;
    state.activeSymbol = null;
    persistActiveSymbol(null);
    updateHeader(null);
    ctx.ignoreRangeChange = true;
    candleSeries.setData([]);
    if (el.btnChartReset) el.btnChartReset.disabled = true;
    requestAnimationFrame(() => {
        ctx.ignoreRangeChange = false;
    });
    renderDrawings();
    if (el.hoverTimePill) el.hoverTimePill.classList.add('hidden');
}

export function renderChart(row, data) {
    hideChartNotice();
    updateHeader(row, data);
    ctx.activeChartMarketCap = data?.marketCap ?? row?.marketCap ?? null;

    const bars = data?.bars || [];
    if (bars.length === 0) {
        ctx.hasChartData = false;
        ctx.activeChartPrice = null;
        updateSizeCalculator();
        ctx.chartTimeMeta = computeChartTimeMeta([]);
        ctx.ignoreRangeChange = true;
        candleSeries.setData([]);
        maSeriesList.forEach(({ series }) => series.setData([]));
        ctx.lodSegments = [];
        volumeSeries.setData([]);
        volumeAvgSeries.setData([]);
        ctx.volumeBarStats = [];
        ctx.volumeBarIndexByTime = new Map();
        updateVolumeStats(-1);
        updateCandleHlPill(-1);
        if (el.btnChartReset) el.btnChartReset.disabled = true;
        requestAnimationFrame(() => {
            ctx.ignoreRangeChange = false;
        });
        return;
    }

    ctx.hasChartData = true;
    ctx.activeChartPrice = bars[bars.length - 1].close;
    updateSizeCalculator();
    ctx.chartTimeMeta = computeChartTimeMeta(bars);
    candleSeries.setData(bars.map(b => ({
        time: b.time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
    })));
    maSeriesList.forEach(({ period, series }) => {
        series.setData(computeSmaData(bars, period));
    });
    ctx.lodSegments = computeLodSegments(bars);
    volumeSeries.setData(bars.map(b => ({
        time: b.time,
        value: b.volume ?? 0,
        color: b.close >= b.open ? 'rgba(38, 166, 154, 0.75)' : 'rgba(239, 83, 80, 0.75)',
    })));

    const avgLineData = [];
    ctx.volumeBarStats = new Array(bars.length);
    ctx.volumeBarIndexByTime = new Map();
    let volSum = 0;
    let dvSum = 0;
    let adrSum = 0;
    const windowSize = 20;

    for (let i = 0; i < bars.length; i++) {
        const b = bars[i];
        const vol = b.volume ?? 0;
        const dv = (b.close ?? 0) * vol;
        const adr = b.close > 0 ? ((b.high - b.low) / b.close) * 100 : 0;

        volSum += vol;
        dvSum += dv;
        adrSum += adr;

        if (i >= windowSize) {
            const old = bars[i - windowSize];
            const oldVol = old.volume ?? 0;
            volSum -= oldVol;
            dvSum -= (old.close ?? 0) * oldVol;
            adrSum -= old.close > 0 ? ((old.high - old.low) / old.close) * 100 : 0;
        }

        const count = Math.min(i + 1, windowSize);
        if (i >= windowSize - 1 || bars.length < windowSize) {
            avgLineData.push({ time: b.time, value: volSum / count });
        }

        const prevVol = i > 0 ? (bars[i - 1].volume ?? 0) : 0;
        ctx.volumeBarStats[i] = {
            high: b.high,
            low: b.low,
            dollarVol: dv,
            avgDollarVol20: dvSum / count,
            adrPct20: adrSum / count,
            relVol: i > 0 && prevVol > 0 ? vol / prevVol : null,
        };
        ctx.volumeBarIndexByTime.set(b.time, i);
    }

    volumeAvgSeries.setData(avgLineData);
    updateVolumeStats(bars.length - 1);
    resetChartView({ preservePushLeft: true, preserveZoom: ctx.lockChartZoom });
    requestAnimationFrame(syncOverlayRightOffset);
    loadDrawings(row.symbol);
}

// --- Watchlist Toggle (Instant Optimistic UI) ---
export async function toggleWatchlist(symbol) {
    if (!symbol) return;

    const screenerMatch = state.screenerRows.find(r => r.symbol === symbol);
    const allStocksMatch = state.allStocksRows.find(r => r.symbol === symbol);
    const indicesSectorsMatch = state.indicesSectorsRows.find(r => r.symbol === symbol);
    const watchlistMatch = state.watchlistRows.find(r => r.symbol === symbol);
    const currentlyMarked = Boolean(screenerMatch?.inWatchlist ?? allStocksMatch?.inWatchlist ?? indicesSectorsMatch?.inWatchlist ?? watchlistMatch);
    const nextMarked = !currentlyMarked;

    // 1. Update in-memory state immediately
    if (screenerMatch) screenerMatch.inWatchlist = nextMarked;
    if (allStocksMatch) allStocksMatch.inWatchlist = nextMarked;
    if (indicesSectorsMatch) indicesSectorsMatch.inWatchlist = nextMarked;
    if (state.chartCache.has(symbol)) {
        state.chartCache.get(symbol).inWatchlist = nextMarked;
    }

    if (nextMarked) {
        if (!watchlistMatch) {
            const sourceRow = screenerMatch || allStocksMatch;
            state.watchlistRows.push(sourceRow ? { ...sourceRow, inWatchlist: true } : { symbol, inWatchlist: true });
        }
    } else {
        state.watchlistRows = state.watchlistRows.filter(r => r.symbol !== symbol);
    }
    el.watchlistCount.textContent = state.watchlistRows.length;

    // 2. Update DOM immediately without blocking on network
    if (state.activeTab === 'watchlist') {
        const rows = getActiveRows();
        if (state.selectedIndex >= rows.length) {
            state.selectedIndex = rows.length - 1;
        }
        renderList();
        if (state.selectedIndex >= 0) {
            selectIndex(state.selectedIndex);
        } else {
            state.watchlistSymbol = null;
            localStorage.removeItem('cr_watchlist_symbol');
            clearChart();
        }
    } else {
        const activeRows = getActiveRows();
        const idx = activeRows.findIndex(r => r.symbol === symbol);
        const domRow = idx >= 0 ? el.tickerList.querySelector(`.ticker-row[data-index="${idx}"]`) : null;
        const domCircle = domRow ? domRow.querySelector('.row-circle') : null;
        if (domCircle) {
            domCircle.classList.toggle('marked', nextMarked);
            domCircle.title = nextMarked ? 'Remove from watchlist' : 'Add to watchlist';
        }
    }

    // 3. Persist to Postgres in background
    fetch(`/api/watchlist/${encodeURIComponent(symbol)}/toggle`, { method: 'POST' }).catch(console.error);
}

// --- Module Switcher ---
export function closeModuleMenu() {
    if (!el.moduleMenu || !el.moduleSwitcher || !el.btnModuleSwitcher) return;
    el.moduleMenu.classList.add('hidden');
    el.moduleSwitcher.classList.remove('open');
    el.btnModuleSwitcher.setAttribute('aria-expanded', 'false');
}

