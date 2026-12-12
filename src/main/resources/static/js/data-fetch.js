import { ctx, el, state } from './state.js';
import { renderList } from './list-panel.js';
import { clearChart, selectIndex, setHeaderFetchStatus, stopFetchWaitTimer, updateHeader } from './chart-controller.js';
import { MARKET_INDICES, MARKET_SECTORS, customWickScale, ensureIndicesSectorsDataLoaded, scaleCustomWicks } from './indices-sectors.js';
import { pollSyncStatus, restoreListScroll } from './sync-ui.js';

// --- Helpers ---
export class NoCallsError extends Error {
    constructor(info) {
        super(info?.message || 'No API calls available');
        this.name = 'NoCallsError';
        this.reason = info?.reason || 'RATE_LIMIT';
        this.retryAtEpochMs = info?.retryAtEpochMs || 0;
    }
}

export function getActiveRows() {
    if (state.activeTab === 'watchlist') return state.watchlistRows;
    if (state.activeTab === 'all-stocks') return state.allStocksRows;
    if (state.activeTab === 'indices-sectors') return state.indicesSectorsRows;
    return state.screenerRows;
}

export function getTabSymbol(tab) {
    if (tab === 'watchlist') return state.watchlistSymbol;
    if (tab === 'all-stocks') return state.allStocksSymbol;
    if (tab === 'indices-sectors') return state.indicesSectorsSymbol;
    return state.screenerSymbol;
}

function formatDollarVol(val) {
    if (!val || val <= 0) return '—';
    if (val >= 1e9) return `$${(val / 1e9).toFixed(2)}B`;
    if (val >= 1e6) return `$${(val / 1e6).toFixed(1)}M`;
    if (val >= 1e3) return `$${(val / 1e3).toFixed(0)}K`;
    return `$${val.toFixed(0)}`;
}

export function formatPct(val) {
    if (val === null || val === undefined || Number.isNaN(val)) return '—';
    const sign = val >= 0 ? '+' : '';
    return `${sign}${val.toFixed(1)}%`;
}

function syncListSelection(rows, refreshActive) {
    if (rows.length === 0) {
        if (!state.activeSymbol || refreshActive) {
            renderList();
            clearChart();
        } else {
            state.selectedIndex = -1;
            renderList();
        }
        return;
    }
    if (state.activeSymbol && !refreshActive) {
        const activeIdx = rows.findIndex(r => r.symbol === state.activeSymbol);
        state.selectedIndex = activeIdx;
        renderList();
        restoreListScroll();
        return;
    }
    const tabSymbol = getTabSymbol(state.activeTab);
    const idx = tabSymbol ? rows.findIndex(r => r.symbol === tabSymbol) : -1;
    const targetIdx = idx >= 0 ? idx : 0;
    const selectionChanged = state.selectedIndex < 0
        || state.selectedIndex >= rows.length
        || rows[state.selectedIndex]?.symbol !== state.activeSymbol;
    renderList();
    restoreListScroll();
    if (refreshActive || selectionChanged) {
        selectIndex(targetIdx);
    }
}

// --- Data Loading ---
export async function loadScreener(refreshActive = false) {
    const res = await fetch('/api/screener?minDollarVol=1000000&minAdrPct=4.0&maFilter=ABOVE_10_OR_20');
    state.screenerRows = await res.json();
    el.screenerCount.textContent = state.screenerRows.length;
    if (refreshActive) {
        state.screenerSymbol = null;
        localStorage.removeItem('cr_screener_symbol');
    }
    if (state.activeTab === 'screener') {
        syncListSelection(state.screenerRows, refreshActive);
    }
}

export async function loadWatchlist(refreshActive = false) {
    const res = await fetch('/api/watchlist');
    state.watchlistRows = await res.json();
    el.watchlistCount.textContent = state.watchlistRows.length;
    const wlSet = new Set(state.watchlistRows.map(r => r.symbol));
    state.indicesSectorsRows.forEach(r => { r.inWatchlist = wlSet.has(r.symbol); });
    if (state.activeTab === 'watchlist') {
        syncListSelection(state.watchlistRows, refreshActive);
    } else if (state.activeTab === 'indices-sectors') {
        renderList();
    }
}

export async function loadAllStocks(refreshActive = false) {
    const res = await fetch('/api/stocks');
    if (!res.ok) return;
    state.allStocksRows = await res.json();
    if (el.allStocksCount) {
        el.allStocksCount.textContent = state.allStocksRows.length;
    }
    if (refreshActive) {
        state.allStocksSymbol = null;
        localStorage.removeItem('cr_all_stocks_symbol');
    }
    if (state.activeTab === 'all-stocks') {
        syncListSelection(state.allStocksRows, refreshActive);
    }
    if (state.activeSymbol) {
        updateHeader({ symbol: state.activeSymbol });
    }
}

export function getCacheForTimeframe(tf) {
    if (tf === 'D' || tf === 'W' || tf === 'M') return state.dailyChartCache;
    if (tf === '15m') return state.chart15mCache;
    if (tf === '1m') return state.chart1mCache;
    return state.chartCache;
}

export function getFetchEndpoint(symbol, tf) {
    const enc = encodeURIComponent(symbol);
    if (tf === 'D' || tf === 'W' || tf === 'M') return `/api/charts/${enc}/daily/fetch`;
    if (tf === '15m') return `/api/charts/${enc}/15m/fetch`;
    if (tf === '1m') return `/api/charts/${enc}/1m/fetch`;
    return `/api/charts/${enc}/fetch`;
}

function aggregateDailyBars(dailyBars, tf) {
    if (!Array.isArray(dailyBars) || dailyBars.length === 0) return [];
    if (tf !== 'W' && tf !== 'M') return dailyBars;
    const buckets = new Map();
    for (const b of dailyBars) {
        const dt = new Date(Number(b.time) * 1000);
        const y = dt.getUTCFullYear();
        const m = dt.getUTCMonth();
        let keyTime;
        if (tf === 'W') {
            const wd = dt.getUTCDay();
            const mondayOffset = (wd + 6) % 7;
            keyTime = Math.floor(Date.UTC(y, m, dt.getUTCDate() - mondayOffset) / 1000);
        } else {
            keyTime = Math.floor(Date.UTC(y, m, 1) / 1000);
        }
        const existing = buckets.get(keyTime);
        if (!existing) {
            buckets.set(keyTime, {
                time: keyTime,
                open: b.open,
                high: b.high,
                low: b.low,
                close: b.close,
                volume: b.volume || 0,
            });
        } else {
            if (b.high > existing.high) existing.high = b.high;
            if (b.low < existing.low) existing.low = b.low;
            existing.close = b.close;
            existing.volume += (b.volume || 0);
        }
    }
    return Array.from(buckets.values());
}

export function getCustomChartPayload(symbol) {
    if (symbol !== '?DI' || !ctx.indicesSectorsRawData) return null;
    const rawBars = ctx.indicesSectorsRawData[ctx.diUse20d ? 'DI20' : 'DI'] || [];
    const wick = customWickScale.DI ?? 0.2;
    const dailyBars = scaleCustomWicks(rawBars, wick);
    const bars = (state.timeframe === 'W' || state.timeframe === 'M')
        ? aggregateDailyBars(dailyBars, state.timeframe)
        : dailyBars;
    return { symbol, name: 'Dinson Index', bars };
}

export async function fetchChartData(symbol, signal, { prefetch = false } = {}) {
    if (symbol === '?DI') {
        await ensureIndicesSectorsDataLoaded();
        return getCustomChartPayload(symbol) || { symbol, bars: [] };
    }
    const tf = state.timeframe;
    const cache = getCacheForTimeframe(tf);
    if (cache.has(symbol) && (tf !== 'H' || prefetch || state.freshHourlySymbols.has(symbol))) {
        const cached = cache.get(symbol);
        if (tf === 'W' || tf === 'M') {
            return { ...cached, bars: aggregateDailyBars(cached.bars, tf) };
        }
        return cached;
    }
    if ((tf === 'D' || tf === 'W' || tf === 'M')
        && ctx.indicesSectorsRawData
        && Array.isArray(ctx.indicesSectorsRawData[symbol])
        && ctx.indicesSectorsRawData[symbol].length > 0) {
        const dailyBars = ctx.indicesSectorsRawData[symbol];
        const bars = (tf === 'W' || tf === 'M') ? aggregateDailyBars(dailyBars, tf) : dailyBars;
        const meta = [...MARKET_INDICES, ...MARKET_SECTORS].find(m => m.symbol === symbol);
        return { symbol, name: meta?.name || symbol, bars };
    }

    if (!prefetch) {
        const updateTfWaitText = () => {
            const waitMs = ctx.lastSyncStatus?.nextCallAtEpochMs ? (ctx.lastSyncStatus.nextCallAtEpochMs - Date.now()) : 0;
            if (waitMs > 500) {
                setHeaderFetchStatus(`Fetching ${symbol} (${Math.ceil(waitMs / 1000)}s)...`, 'fetching');
            } else {
                setHeaderFetchStatus(`Fetching ${symbol}...`, 'fetching');
            }
        };
        updateTfWaitText();
        stopFetchWaitTimer();
        ctx.fetchWaitTimer = setInterval(updateTfWaitText, 500);
        try {
            const res = await fetch(getFetchEndpoint(symbol, tf), {
                method: 'POST',
                signal,
            });
            stopFetchWaitTimer();
            if (res.status === 429) {
                const info = await res.json().catch(() => ({}));
                throw new NoCallsError(info);
            }
            if (!res.ok) throw new Error(`${tf} chart fetch failed`);
            const source = res.headers.get('X-Fetch-Source') || 'API';
            const data = await res.json();
            if (tf === 'H') {
                state.freshHourlySymbols.add(symbol);
            }
            if (data.bars && data.bars.length > 0) {
                cache.set(symbol, data);
            }
            setHeaderFetchStatus('');
            if (source === 'API') {
                pollSyncStatus();
            }
            if (tf === 'W' || tf === 'M') {
                return { ...data, bars: aggregateDailyBars(data.bars, tf) };
            }
            return data;
        } catch (err) {
            stopFetchWaitTimer();
            if (err.name === 'AbortError' || err.name === 'NoCallsError') {
                setHeaderFetchStatus('');
            } else {
                setHeaderFetchStatus(`Failed to fetch ${symbol}`, 'error');
            }
            throw err;
        }
    }

    const res = await fetch(`/api/charts/${encodeURIComponent(symbol)}`, { signal });
    if (!res.ok) throw new Error('Chart fetch failed');
    const data = await res.json();
    if (data.bars && data.bars.length > 0) {
        cache.set(symbol, data);
    }
    return data;
}

export function prefetchNeighbors(index) {
    if (state.timeframe !== 'H') return;
    const rows = getActiveRows();
    const offsets = [1, 2, 3, 4, -1];
    for (const offset of offsets) {
        const idx = index + offset;
        if (idx >= 0 && idx < rows.length) {
            const sym = rows[idx].symbol;
            if (!state.chartCache.has(sym) && rows[idx].hasHourlyBars) {
                fetchChartData(sym, undefined, { prefetch: true }).catch(() => { });
            }
        }
    }
}

