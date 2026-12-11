'use strict';

const state = {
    activeTab: 'screener', // 'watchlist' | 'screener' | 'all-stocks' | 'indices-sectors' | 'logs' | 'drawings' | 'fetching'
    activeListTab: 'screener', // 'watchlist' | 'screener' | 'all-stocks' | 'indices-sectors'
    screenerRows: [],
    watchlistRows: [],
    allStocksRows: [],
    indicesSectorsRows: [],
    watchlistSections: [], // [{ id, title, collapsed, index }]
    multiSelectedIndices: new Set(),
    lastClickedWatchlistIndex: null,
    selectedIndex: -1,
    activeSymbol: null,
    screenerSymbol: null,
    watchlistSymbol: null,
    allStocksSymbol: null,
    indicesSectorsSymbol: null,
    timeframe: ['M', 'W', 'D', 'H', '15m', '1m'].includes(localStorage.getItem('cr_timeframe')) ? localStorage.getItem('cr_timeframe') : 'H',
    chartCache: new Map(), // symbol -> ChartResponse (Hourly)
    dailyChartCache: new Map(), // symbol -> ChartResponse (Daily)
    chart15mCache: new Map(), // symbol -> ChartResponse (15m)
    chart1mCache: new Map(), // symbol -> ChartResponse (1m)
    serverCachedTfs: {
        D: new Set(),
        '15m': new Set(),
        '1m': new Set(),
    },
    batchFetchQueue: (() => {
        try {
            const raw = JSON.parse(localStorage.getItem('cr_batch_fetch_queue') || '[]');
            return Array.isArray(raw) ? raw : [];
        } catch {
            return [];
        }
    })(),
    batchFetchRunning: false,
    batchFetchStopRequested: false,
    allStocksFetchRunning: false,
    drawingsCache: new Map(), // symbol -> [[{ l, p, t }, ...], ...]
    redoCache: new Map(), // symbol -> [[{ l, p }, ...], ...]
    freshHourlySymbols: new Set(),
    activeFetchController: null,
};

const el = {
    chartContainer: document.getElementById('chart-container'),
    volumeContainer: document.getElementById('volume-container'),
    volumeStats: document.getElementById('volume-stats'),
    volStatDv: document.getElementById('vol-stat-dv'),
    volStatAvg: document.getElementById('vol-stat-avg'),
    volStatAdr: document.getElementById('vol-stat-adr'),
    volStatRvol: document.getElementById('vol-stat-rvol'),
    volStatMcap: document.getElementById('vol-stat-mcap'),
    btnVolAvgEye: document.getElementById('btn-vol-avg-eye'),
    btnIndMa: document.getElementById('btn-ind-ma'),
    btnIndLod: document.getElementById('btn-ind-lod'),
    volumeScaleBlocker: document.getElementById('volume-scale-blocker'),

    hdrSymbol: document.getElementById('hdr-symbol'),
    hdrSymbolInput: document.getElementById('hdr-symbol-input'),
    hdrExchange: document.getElementById('hdr-exchange'),
    hdrFetchStatus: document.getElementById('hdr-fetch-status'),
    fetchingCallTimer: document.getElementById('fetching-call-timer'),
    hdrDataHint: document.querySelector('.hdr-data-hint'),
    hdrMarketStatus: document.getElementById('hdr-market-status'),
    hdrCandleHl: document.getElementById('hdr-candle-hl'),
    btnTfMonthly: document.getElementById('btn-tf-monthly'),
    btnTfWeekly: document.getElementById('btn-tf-weekly'),
    btnTfDaily: document.getElementById('btn-tf-daily'),
    btnTfHourly: document.getElementById('btn-tf-hourly'),
    btnTf15m: document.getElementById('btn-tf-15m'),
    btnTf1m: document.getElementById('btn-tf-1m'),
    hoverTimePill: document.getElementById('hover-time-pill'),
    chartMarketSignal: document.getElementById('chart-market-signal'),
    marketSignalDotJj: document.getElementById('market-signal-dot-jj'),
    marketSignalDotJjdv: document.getElementById('market-signal-dot-jjdv'),
    chartClock: document.getElementById('chart-clock'),
    sectorIndicator: document.getElementById('sector-indicator'),

    tabWatchlist: document.getElementById('tab-watchlist'),
    tabScreener: document.getElementById('tab-screener'),
    tabAllStocks: document.getElementById('tab-all-stocks'),
    tabIndicesSectors: document.getElementById('tab-indices-sectors'),
    tabLogs: document.getElementById('tab-logs'),
    tabDrawings: document.getElementById('tab-drawings'),
    tabFetching: document.getElementById('tab-fetching'),
    tabFetchingLabel: document.getElementById('tab-fetching-label'),
    watchlistCount: document.getElementById('watchlist-count'),
    screenerCount: document.getElementById('screener-count'),
    allStocksCount: document.getElementById('all-stocks-count'),
    indicesSectorsCount: document.getElementById('indices-sectors-count'),
    logsCount: document.getElementById('logs-count'),
    drawingsCount: document.getElementById('drawings-count'),
    batchFetchCount: document.getElementById('batch-fetch-count'),
    batchFetchProgress: document.getElementById('batch-fetch-progress'),
    batchFetchQueued: document.getElementById('batch-fetch-queued'),
    fetchingPane: document.getElementById('fetching-pane'),
    allStocksFetchStatus: document.getElementById('all-stocks-fetch-status'),
    allStocksCallTimer: document.getElementById('all-stocks-call-timer'),
    allStocksPctText: document.getElementById('all-stocks-pct-text'),
    allStocksProgressFill: document.getElementById('all-stocks-progress-fill'),
    btnAllStocksFetchRun: document.getElementById('btn-all-stocks-fetch-run'),
    btnAllStocksFetchStop: document.getElementById('btn-all-stocks-fetch-stop'),
    batchFetchStatus: document.getElementById('batch-fetch-status'),
    batchCallTimer: document.getElementById('batch-call-timer'),
    batchPctText: document.getElementById('batch-pct-text'),
    batchProgressFill: document.getElementById('batch-progress-fill'),
    batchFetchList: document.getElementById('batch-fetch-list'),
    btnBatchFetchRun: document.getElementById('btn-batch-fetch-run'),
    btnBatchFetchStop: document.getElementById('btn-batch-fetch-stop'),
    btnBatchFetchClear: document.getElementById('btn-batch-fetch-clear'),
    screenerFilters: document.getElementById('screener-filters'),
    btnScreenerFiltersToggle: document.getElementById('btn-screener-filters-toggle'),
    allStocksInfo: document.getElementById('all-stocks-info'),
    btnGoFetchingTab: document.getElementById('btn-go-fetching-tab'),
    btnUnmarkAll: document.getElementById('btn-unmark-all'),
    btnClearColors: document.getElementById('btn-clear-colors'),
    btnClearWatchlist: document.getElementById('btn-clear-watchlist'),
    watchlistToolbar: document.getElementById('watchlist-toolbar'),
    isColorToolbar: document.getElementById('is-color-toolbar'),
    btnIsClearColors: document.getElementById('btn-is-clear-colors'),
    btnSortColor: document.getElementById('btn-sort-color'),
    navPosition: document.getElementById('nav-position'),
    tickerList: document.getElementById('ticker-list'),
    syncLogPane: document.getElementById('sync-log-pane'),
    syncLogView: document.getElementById('sync-log-view'),
    syncLogCount: document.getElementById('sync-log-count'),
    btnClearLogs: document.getElementById('btn-clear-logs'),
    screenerSyncStatusText: document.getElementById('screener-sync-status-text'),
    screenerSyncAutoBadge: document.getElementById('screener-sync-auto-badge'),
    drawingsPane: document.getElementById('drawings-pane'),
    drawingsListView: document.getElementById('drawings-list-view'),
    drawingsToolbarCount: document.getElementById('drawings-toolbar-count'),
    btnClearAllDrawings: document.getElementById('btn-clear-all-drawings'),

    syncStatusText: document.getElementById('sync-status-text'),
    toggleAutoSync: document.getElementById('toggle-auto-sync'),
    btnSyncCheck: document.getElementById('btn-sync-check'),
    btnSyncTickers: document.getElementById('btn-sync-tickers'),
    btnSyncSectors: document.getElementById('btn-sync-sectors'),
    btnSyncDaily: document.getElementById('btn-sync-daily'),
    btnSyncHourly: document.getElementById('btn-sync-hourly'),
    btnSyncStop: document.getElementById('btn-sync-stop'),
    btnChartReset: document.getElementById('btn-chart-reset'),
    chartBottomRightControls: document.getElementById('chart-bottom-right-controls'),
    chartZoomStepVal: document.getElementById('chart-zoom-step-val'),
    btnChartLockZoom: document.getElementById('btn-chart-lock-zoom'),
    btnChartPushLeft: document.getElementById('btn-chart-push-left'),
    drawCanvas: document.getElementById('draw-canvas'),
    btnToolCross: document.getElementById('btn-tool-cross'),
    btnToolDraw: document.getElementById('btn-tool-draw'),
    btnToolMeasure: document.getElementById('btn-tool-measure'),
    btnToolHline: document.getElementById('btn-tool-hline'),
    btnToolTrend: document.getElementById('btn-tool-trend'),
    btnToolBox: document.getElementById('btn-tool-box'),
    btnToolText: document.getElementById('btn-tool-text'),
    btnToolEye: document.getElementById('btn-tool-eye'),
    btnToolUndo: document.getElementById('btn-tool-undo'),
    btnToolRedo: document.getElementById('btn-tool-redo'),
    btnToolClear: document.getElementById('btn-tool-clear'),
    appVersion: document.getElementById('app-version'),
    panelFooter: document.querySelector('.panel-footer'),
    footerActionHint: document.getElementById('footer-action-hint'),
    btnClearDb: document.getElementById('btn-clear-db'),
    btnShutdownServer: document.getElementById('btn-shutdown-server'),
    backupStatusText: document.getElementById('backup-status-text'),
    btnBackupNow: document.getElementById('btn-backup-now'),
    btnBackupRestore: document.getElementById('btn-backup-restore'),
    sizeCalcBox: document.getElementById('size-calc-box'),
    btnSizeCalcToggle: document.getElementById('btn-size-calc-toggle'),
    sidePanel: document.getElementById('side-panel'),
    btnPanelCollapse: document.getElementById('btn-panel-collapse'),
    moduleSwitcher: document.getElementById('module-switcher'),
    btnModuleSwitcher: document.getElementById('btn-module-switcher'),
    activeModuleLabel: document.getElementById('active-module-label'),
    moduleMenu: document.getElementById('module-menu'),
    modulePlaceholderPane: document.getElementById('module-placeholder-pane'),
    modulePlaceholderTitle: document.getElementById('module-placeholder-title'),
    modulePlaceholderDesc: document.getElementById('module-placeholder-desc'),
    fetchingDropdown: document.getElementById('fetching-dropdown'),
    btnFetchingDropdown: document.getElementById('btn-fetching-dropdown'),
    fetchingDropdownMenu: document.getElementById('fetching-dropdown-menu'),
    btnSyncSentiment: document.getElementById('btn-sync-sentiment'),
    btnSyncSentimentStop: document.getElementById('btn-sync-sentiment-stop'),
    sentimentSyncStatusText: document.getElementById('sentiment-sync-status-text'),
    sentimentProgressEta: document.getElementById('sentiment-progress-eta'),
    sentimentPctText: document.getElementById('sentiment-pct-text'),
    sentimentProgressFill: document.getElementById('sentiment-progress-fill'),
    btnSyncIs: document.getElementById('btn-sync-is'),
    btnSyncIsStop: document.getElementById('btn-sync-is-stop'),
    isSyncStatusText: document.getElementById('is-sync-status-text'),
    isProgressEta: document.getElementById('is-progress-eta'),
    isPctText: document.getElementById('is-pct-text'),
    isProgressFill: document.getElementById('is-progress-fill'),
    sentimentView: document.getElementById('sentiment-view'),
    sentimentStocksCount: document.getElementById('sentiment-stocks-count'),
    sentimentChartContainer: document.getElementById('sentiment-chart-container'),
    sentimentTbody: document.getElementById('sentiment-tbody'),
    sentimentDaysCount: document.getElementById('sentiment-days-count'),
    sentimentDaysToggle: document.getElementById('sentiment-days-toggle'),
    sentimentTableWrap: document.getElementById('sentiment-table-wrap'),
    btnSentimentScrollTop: document.getElementById('btn-sentiment-scroll-top'),
    indicesSectorsView: document.getElementById('indices-sectors-view'),
    isRefBox: document.getElementById('is-ref-box'),
    btnIsRefToggle: document.getElementById('btn-is-ref-toggle'),
    isRefTbody: document.getElementById('is-ref-tbody'),
    isDaysToggle: document.getElementById('is-days-toggle'),
    btnIsMaToggle: document.getElementById('btn-is-ma-toggle'),
    btnIsDrawToggle: document.getElementById('btn-is-draw-toggle'),
    btnIsClearDrawings: document.getElementById('btn-is-clear-drawings'),
    indicesGrid: document.getElementById('indices-grid'),
    sectorsGrid: document.getElementById('sectors-grid'),
    holidaysView: document.getElementById('holidays-view'),
    holidaysGrid: document.getElementById('holidays-grid'),
    holTooltip: document.getElementById('hol-tooltip'),
    holYearLabel: document.getElementById('hol-year-label'),
    btnHolPrevYear: document.getElementById('btn-hol-prev-year'),
    btnHolNextYear: document.getElementById('btn-hol-next-year'),
    calcStockPrice: document.getElementById('calc-stock-price'),
    calcAccountSize: document.getElementById('calc-account-size'),
    calcSharesBadge: document.getElementById('calc-shares-badge'),
    calcSharesOutput: document.getElementById('calc-shares-output'),
};

// --- Single Persistent Lightweight Charts Instance (Pure Candles: no grid, no volume, no price/date axis, no dotted line) ---
const chart = LightweightCharts.createChart(el.chartContainer, {
    layout: {
        background: { type: 'solid', color: '#0d1117' },
        textColor: '#8b949e',
        fontFamily: 'Inter, sans-serif',
        fontSize: 12,
        attributionLogo: false,
    },
    grid: {
        vertLines: { visible: false },
        horzLines: { visible: false },
    },
    crosshair: {
        mode: LightweightCharts.CrosshairMode.Normal,
        horzLine: {
            labelVisible: true,
            style: LightweightCharts.LineStyle.Solid,
        },
        vertLine: {
            labelVisible: false,
            style: LightweightCharts.LineStyle.Solid,
        },
    },
    rightPriceScale: {
        visible: true,
        borderVisible: false,
        scaleMargins: { top: 0.06, bottom: 0.06 },
    },
    leftPriceScale: {
        visible: false,
        borderVisible: false,
    },
    timeScale: {
        visible: true,
        borderVisible: false,
        minimumHeight: 28,
        timeVisible: false,
        secondsVisible: false,
        rightOffset: 10,
        barSpacing: 6,
        minBarSpacing: 0.25,
        tickMarkFormatter: (time, tickMarkType) => {
            if (tickMarkType !== LightweightCharts.TickMarkType.Month
                && tickMarkType !== LightweightCharts.TickMarkType.Year) {
                return '';
            }
            const d = new Date(time * 1000);
            return d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
        },
    },
    handleScroll: {
        pressedMouseMove: true,
        mouseWheel: false,
        horzTouchDrag: false,
        vertTouchDrag: false,
    },
    handleScale: {
        mouseWheel: false,
        pinch: true,
        axisPressedMouseMove: {
            time: true,
            price: true,
        },
        axisDoubleClickReset: {
            time: true,
            price: true,
        },
    },
});

const candleSeries = chart.addCandlestickSeries({
    upColor: '#26a69a',
    downColor: '#ef5350',
    borderVisible: false,
    wickUpColor: '#ffffff',
    wickDownColor: '#ffffff',
    priceLineVisible: true,
    lastValueVisible: true,
});

candleSeries.priceScale().applyOptions({
    scaleMargins: { top: 0.2, bottom: 0.15 },
});

const MA_CONFIGS = [
    { period: 10, color: '#ffffff' },
    { period: 20, color: '#facc15' },
    { period: 50, color: '#ef5350' },
    { period: 200, color: '#3b82f6' },
];

const maSeriesList = MA_CONFIGS.map(cfg => ({
    period: cfg.period,
    series: chart.addLineSeries({
        color: cfg.color,
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
    }),
}));

let lodSegments = [];
const chartMaVis = (() => {
    try {
        const raw = JSON.parse(localStorage.getItem('cr_ind_ma_vis') || 'null');
        if (raw && typeof raw === 'object') {
            return {
                10: Boolean(raw[10]),
                20: Boolean(raw[20]),
                50: Boolean(raw[50]),
                200: Boolean(raw[200]),
            };
        }
    } catch {
        // ignore
    }
    const legacy = localStorage.getItem('cr_ind_ma') === 'true';
    return { 10: legacy, 20: legacy, 50: legacy, 200: legacy };
})();
let showLodIndicator = localStorage.getItem('cr_ind_lod') === 'true';

function applyIndicatorVisibility(redraw = true) {
    maSeriesList.forEach(({ period, series }) => series.applyOptions({ visible: Boolean(chartMaVis[period]) }));
    document.querySelectorAll('.btn-ind[data-ind-ma]').forEach(btn => {
        const p = Number(btn.dataset.indMa);
        btn.classList.toggle('active', Boolean(chartMaVis[p]));
    });
    if (el.btnIndLod) el.btnIndLod.classList.toggle('active', showLodIndicator);
    if (redraw) renderDrawings();
}
applyIndicatorVisibility(false);

document.querySelectorAll('.btn-ind[data-ind-ma]').forEach(btn => {
    btn.addEventListener('click', () => {
        const p = Number(btn.dataset.indMa);
        if (![10, 20, 50, 200].includes(p)) return;
        chartMaVis[p] = !chartMaVis[p];
        localStorage.setItem('cr_ind_ma_vis', JSON.stringify(chartMaVis));
        applyIndicatorVisibility();
    });
});

if (el.btnIndLod) {
    el.btnIndLod.addEventListener('click', () => {
        showLodIndicator = !showLodIndicator;
        localStorage.setItem('cr_ind_lod', String(showLodIndicator));
        applyIndicatorVisibility();
    });
}

function computeSmaData(bars, period) {
    if (!bars || bars.length < period) return [];
    const out = [];
    let sum = 0;
    for (let i = 0; i < bars.length; i++) {
        sum += bars[i].close;
        if (i >= period) {
            sum -= bars[i - period].close;
        }
        if (i >= period - 1) {
            out.push({ time: bars[i].time, value: sum / period });
        }
    }
    return out;
}

const etDayFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
});

function computeLodSegments(bars) {
    if (!bars || bars.length === 0) return [];
    const segments = [];
    let currentDay = null;
    let startIdx = 0;
    let minLow = Infinity;

    for (let i = 0; i < bars.length; i++) {
        const dayKey = etDayFmt.format(new Date(bars[i].time * 1000));
        if (dayKey !== currentDay) {
            if (currentDay !== null) {
                segments.push({ startIdx, endIdx: i - 1, low: minLow });
            }
            currentDay = dayKey;
            startIdx = i;
            minLow = bars[i].low;
        } else if (bars[i].low < minLow) {
            minLow = bars[i].low;
        }
    }
    if (currentDay !== null) {
        segments.push({ startIdx, endIdx: bars.length - 1, low: minLow });
    }
    return segments;
}

const volumeChart = LightweightCharts.createChart(el.volumeContainer, {
    layout: {
        background: { type: 'solid', color: '#0d1117' },
        textColor: '#8b949e',
        fontFamily: 'Inter, sans-serif',
        fontSize: 12,
        attributionLogo: false,
    },
    grid: {
        vertLines: { visible: false },
        horzLines: { visible: false },
    },
    crosshair: {
        mode: LightweightCharts.CrosshairMode.Normal,
        horzLine: { visible: false, labelVisible: false },
        vertLine: {
            labelVisible: false,
            style: LightweightCharts.LineStyle.Solid,
        },
    },
    rightPriceScale: {
        visible: true,
        borderVisible: false,
        textColor: 'transparent',
        ticksVisible: false,
        scaleMargins: { top: 0.12, bottom: 0.0 },
    },
    leftPriceScale: {
        visible: false,
        borderVisible: false,
    },
    timeScale: {
        visible: true,
        borderVisible: false,
        minimumHeight: 28,
        timeVisible: false,
        secondsVisible: false,
        rightOffset: 10,
        barSpacing: 6,
        minBarSpacing: 0.25,
        tickMarkFormatter: (time, tickMarkType) => {
            if (tickMarkType !== LightweightCharts.TickMarkType.Month
                && tickMarkType !== LightweightCharts.TickMarkType.Year) {
                return '';
            }
            const d = new Date(time * 1000);
            return d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
        },
    },
    handleScroll: false,
    handleScale: false,
});

const volumeSeries = volumeChart.addHistogramSeries({
    priceFormat: { type: 'volume' },
    priceLineVisible: false,
    lastValueVisible: false,
});

const volumeAvgSeries = volumeChart.addLineSeries({
    color: 'rgba(226, 232, 240, 0.7)',
    lineWidth: 1,
    priceLineVisible: false,
    lastValueVisible: false,
    crosshairMarkerVisible: false,
});

let volumeAvgVisible = localStorage.getItem('cr_vol_avg_visible') !== 'false';
function applyVolumeAvgVisibility() {
    volumeAvgSeries.applyOptions({ visible: volumeAvgVisible });
    if (el.btnVolAvgEye) {
        el.btnVolAvgEye.classList.toggle('eye-hidden', !volumeAvgVisible);
    }
}
applyVolumeAvgVisibility();

if (el.btnVolAvgEye) {
    el.btnVolAvgEye.addEventListener('click', (e) => {
        e.stopPropagation();
        volumeAvgVisible = !volumeAvgVisible;
        localStorage.setItem('cr_vol_avg_visible', String(volumeAvgVisible));
        applyVolumeAvgVisibility();
    });
}

let volumeBarStats = [];
let volumeBarIndexByTime = new Map();
let activeChartMarketCap = null;
let activeChartPrice = null;

function updateSizeCalculator() {
    if (el.calcStockPrice) {
        el.calcStockPrice.textContent = activeChartPrice > 0 ? `$${activeChartPrice.toFixed(2)}` : '—';
    }
    if (!el.calcAccountSize) return;
    const account = parseFloat(el.calcAccountSize.value);
    const sharesNum = (Number.isFinite(account) && account > 0 && activeChartPrice > 0)
        ? (account / activeChartPrice).toFixed(2)
        : null;
    if (el.calcSharesOutput) el.calcSharesOutput.textContent = sharesNum || '—';
    if (el.calcSharesBadge) el.calcSharesBadge.textContent = sharesNum || '—';
}

if (el.calcAccountSize) {
    const savedAcct = localStorage.getItem('cr_account_size');
    el.calcAccountSize.value = savedAcct !== null ? savedAcct : '1000';
    el.calcAccountSize.addEventListener('input', () => {
        localStorage.setItem('cr_account_size', el.calcAccountSize.value);
        updateSizeCalculator();
    });
    el.calcAccountSize.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === 'Escape') {
            el.calcAccountSize.blur();
        }
    });
}

if (el.btnSizeCalcToggle && el.sizeCalcBox) {
    const collapsed = localStorage.getItem('cr_calc_collapsed') === 'true';
    el.sizeCalcBox.classList.toggle('collapsed', collapsed);
    el.btnSizeCalcToggle.addEventListener('click', () => {
        const next = !el.sizeCalcBox.classList.contains('collapsed');
        el.sizeCalcBox.classList.toggle('collapsed', next);
        localStorage.setItem('cr_calc_collapsed', String(next));
    });
}

function formatCompactDollarVol(val) {
    if (!Number.isFinite(val) || val <= 0) return '$0';
    if (val >= 1e12) return `$${(val / 1e12).toFixed(2)}T`;
    if (val >= 1e9) return `$${(val / 1e9).toFixed(2)}B`;
    if (val >= 1e6) return `$${(val / 1e6).toFixed(1)}M`;
    if (val >= 1e3) return `$${(val / 1e3).toFixed(0)}K`;
    return `$${Math.round(val)}`;
}

function updateVolumeStats(index) {
    if (!el.volumeStats) return;
    if (!volumeBarStats.length || index < 0 || index >= volumeBarStats.length) {
        el.volumeStats.classList.add('hidden');
        return;
    }
    const s = volumeBarStats[index];
    const rvolText = s.relVol != null ? `${s.relVol.toFixed(2)}x` : '—';
    if (el.volStatDv) el.volStatDv.textContent = formatCompactDollarVol(s.dollarVol);
    if (el.volStatAvg) el.volStatAvg.textContent = formatCompactDollarVol(s.avgDollarVol20);
    if (el.volStatAdr) el.volStatAdr.textContent = `${s.adrPct20.toFixed(2)}%`;
    if (el.volStatRvol) el.volStatRvol.textContent = rvolText;
    if (el.volStatMcap) el.volStatMcap.textContent = activeChartMarketCap ? formatCompactDollarVol(activeChartMarketCap) : '—';
    el.volumeStats.classList.remove('hidden');
}

let ignoreRangeChange = false;
let hasChartData = false;
let chartTimeMeta = { firstTime: 0, lastTime: 0, lastIndex: -1, stepSeconds: 3600, bars: [] };

function computeChartTimeMeta(bars) {
    if (!bars || bars.length === 0) {
        return { firstTime: 0, lastTime: 0, lastIndex: -1, stepSeconds: 3600, bars: [] };
    }
    let minStep = Infinity;
    for (let i = 1; i < bars.length; i++) {
        const diff = bars[i].time - bars[i - 1].time;
        if (diff > 0 && diff < minStep) minStep = diff;
    }
    return {
        firstTime: bars[0].time,
        lastTime: bars[bars.length - 1].time,
        lastIndex: bars.length - 1,
        stepSeconds: Number.isFinite(minStep) ? minStep : 3600,
        bars,
    };
}

function logicalToTimestamp(logical) {
    if (!hasChartData || chartTimeMeta.lastIndex < 0) return null;
    const idx = Math.round(logical);
    if (idx >= 0 && idx < chartTimeMeta.bars.length) {
        return chartTimeMeta.bars[idx].time;
    }
    if (idx > chartTimeMeta.lastIndex) {
        return chartTimeMeta.lastTime + (idx - chartTimeMeta.lastIndex) * chartTimeMeta.stepSeconds;
    }
    if (idx < 0) {
        return chartTimeMeta.firstTime + idx * chartTimeMeta.stepSeconds;
    }
    return null;
}

function timestampToLogical(t) {
    if (typeof t !== 'number' || !hasChartData || chartTimeMeta.lastIndex < 0) return null;
    const bars = chartTimeMeta.bars;
    if (t <= chartTimeMeta.firstTime) {
        return (t - chartTimeMeta.firstTime) / chartTimeMeta.stepSeconds;
    }
    if (t >= chartTimeMeta.lastTime) {
        return chartTimeMeta.lastIndex + (t - chartTimeMeta.lastTime) / chartTimeMeta.stepSeconds;
    }
    let lo = 0;
    let hi = bars.length - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const bt = bars[mid].time;
        if (bt === t) return mid;
        if (bt < t) lo = mid + 1;
        else hi = mid - 1;
    }
    // lo is first bar > t, hi is last bar < t
    if (hi >= 0 && lo < bars.length) {
        const span = bars[lo].time - bars[hi].time;
        if (span > 0) {
            return hi + (t - bars[hi].time) / span;
        }
        return hi;
    }
    return lo;
}

let chartPushedLeft = false;
let pushedLeftPrevScrollPos = 12;
let lockChartZoom = localStorage.getItem('cr_lock_zoom') === 'true';

function applyLockZoomUi(locked) {
    lockChartZoom = locked;
    if (!el.btnChartLockZoom) return;
    el.btnChartLockZoom.classList.toggle('active', locked);
    el.btnChartLockZoom.setAttribute('aria-pressed', locked ? 'true' : 'false');
    const label = locked
        ? 'Zoom locked when switching stocks (click to unlock)'
        : 'Keep zoom level when switching stocks';
    el.btnChartLockZoom.title = label;
}
applyLockZoomUi(lockChartZoom);

if (el.btnChartLockZoom) {
    el.btnChartLockZoom.addEventListener('click', () => {
        const next = !lockChartZoom;
        localStorage.setItem('cr_lock_zoom', String(next));
        applyLockZoomUi(next);
    });
}

function setChartPushedLeftUi(pushed) {
    chartPushedLeft = pushed;
    if (!el.btnChartPushLeft) return;
    el.btnChartPushLeft.classList.toggle('pushed', pushed);
    const label = pushed ? 'Restore chart position' : 'Push chart left 2x';
    el.btnChartPushLeft.title = label;
    el.btnChartPushLeft.setAttribute('aria-label', label);
}

function resetChartView(options) {
    const preservePushLeft = options && options.preservePushLeft === true;
    const preserveZoom = (options && typeof options.preserveZoom === 'boolean')
        ? options.preserveZoom
        : lockChartZoom;
    ignoreRangeChange = true;
    const targetSpacing = preserveZoom
        ? zoomStepToBarSpacing(currentZoomStep)
        : DEFAULT_BAR_SPACING;
    if (!preserveZoom) {
        currentZoomStep = 0;
    }
    chart.timeScale().applyOptions({ barSpacing: targetSpacing });
    renderZoomStepUi(currentZoomStep);
    candleSeries.priceScale().applyOptions({ autoScale: true });
    const gapScale = targetSpacing < DEFAULT_BAR_SPACING ? (DEFAULT_BAR_SPACING / targetSpacing) : 1;
    if (preservePushLeft && chartPushedLeft) {
        pushedLeftPrevScrollPos = 12 * gapScale;
        chart.timeScale().scrollToPosition(24 * gapScale, false);
    } else {
        chart.timeScale().scrollToPosition(12 * gapScale, false);
        setChartPushedLeftUi(false);
    }
    if (el.btnChartReset) {
        el.btnChartReset.disabled = true;
    }
    requestAnimationFrame(() => {
        ignoreRangeChange = false;
    });
}

if (el.btnChartReset) {
    el.btnChartReset.addEventListener('click', resetChartView);
}

if (el.btnChartPushLeft) {
    el.btnChartPushLeft.addEventListener('click', () => {
        if (!hasChartData) return;
        const ts = chart.timeScale();
        if (!chartPushedLeft) {
            pushedLeftPrevScrollPos = ts.scrollPosition();
            const nextPos = pushedLeftPrevScrollPos > 0
                ? pushedLeftPrevScrollPos * 2
                : pushedLeftPrevScrollPos + 24;
            ts.scrollToPosition(nextPos, false);
            setChartPushedLeftUi(true);
        } else {
            ts.scrollToPosition(pushedLeftPrevScrollPos, false);
            setChartPushedLeftUi(false);
        }
    });
}

const DEFAULT_BAR_SPACING = 6;
const MIN_BAR_SPACING = 0.25;
const MAX_BAR_SPACING = 110;
const ZOOM_STEP_PCT = 0.15; // 15% per scroll
const MIN_ZOOM_STEP = -20;
const MAX_ZOOM_STEP = 20;
let currentZoomStep = 0;

function zoomStepToBarSpacing(step) {
    const raw = DEFAULT_BAR_SPACING * Math.pow(1 + ZOOM_STEP_PCT, step);
    return Math.max(MIN_BAR_SPACING, Math.min(MAX_BAR_SPACING, raw));
}

function renderZoomStepUi(step = currentZoomStep) {
    if (el.chartZoomStepVal) {
        el.chartZoomStepVal.textContent = step > 0 ? `+${step}` : String(step);
    }
}
renderZoomStepUi(0);

function handleChartWheel(e) {
    if (!hasChartData || e.deltaY === 0) return;
    e.preventDefault();
    const ts = chart.timeScale();
    const rightPos = ts.scrollPosition();
    const currentSpacing = ts.options().barSpacing || DEFAULT_BAR_SPACING;

    const nextStep = Math.max(MIN_ZOOM_STEP, Math.min(MAX_ZOOM_STEP, currentZoomStep + (e.deltaY < 0 ? 1 : -1)));
    if (nextStep === currentZoomStep) return;

    currentZoomStep = nextStep;
    const nextSpacing = zoomStepToBarSpacing(currentZoomStep);
    const nextRightPos = rightPos > 0 ? rightPos * (currentSpacing / nextSpacing) : rightPos;
    ts.applyOptions({ barSpacing: nextSpacing });
    ts.scrollToPosition(nextRightPos, false);
    renderZoomStepUi(currentZoomStep);
}

el.chartContainer.addEventListener('wheel', handleChartWheel, { passive: false });
if (el.drawCanvas) {
    el.drawCanvas.addEventListener('wheel', handleChartWheel, { passive: false });
}

const chartOverlayRight = document.querySelector('.chart-overlay-right');

let lastSyncedPriceScaleWidth = -1;

function syncOverlayRightOffset() {
    const priceScaleWidth = chart.priceScale('right').width() || 0;
    if (priceScaleWidth > 0 && priceScaleWidth !== lastSyncedPriceScaleWidth) {
        lastSyncedPriceScaleWidth = priceScaleWidth;
        volumeChart.priceScale('right').applyOptions({ minimumWidth: priceScaleWidth });
        if (el.volumeScaleBlocker) {
            el.volumeScaleBlocker.style.width = `${priceScaleWidth}px`;
        }
    }
    const rightPx = `${priceScaleWidth + 10}px`;
    if (chartOverlayRight && chartOverlayRight.style.right !== rightPx) {
        chartOverlayRight.style.right = rightPx;
    }
    if (el.chartBottomRightControls && el.chartBottomRightControls.style.right !== rightPx) {
        el.chartBottomRightControls.style.right = rightPx;
    }
}

chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
    if (!ignoreRangeChange && hasChartData && state.activeSymbol && el.btnChartReset) {
        el.btnChartReset.disabled = false;
    }
    if (range) {
        volumeChart.timeScale().setVisibleLogicalRange(range);
    }
    syncOverlayRightOffset();
    renderDrawings();
});

const resizeObserver = new ResizeObserver(() => {
    const wasAtDefault = el.btnChartReset ? el.btnChartReset.disabled : true;
    if (wasAtDefault) ignoreRangeChange = true;
    chart.applyOptions({
        width: el.chartContainer.clientWidth,
        height: el.chartContainer.clientHeight,
    });
    if (el.volumeContainer) {
        volumeChart.applyOptions({
            width: el.volumeContainer.clientWidth,
            height: el.volumeContainer.clientHeight,
        });
    }
    resizeDrawCanvas();
    renderDrawings();
    if (wasAtDefault) {
        requestAnimationFrame(() => {
            ignoreRangeChange = false;
        });
    }
});
resizeObserver.observe(el.chartContainer);

// --- Freehand Chart Drawing (Z = Crosshair, X = Draw, Eye = Hide/Show) ---
let activeTool = 'cross';
let drawingsVisible = true;
let activeStroke = null;
let activeStrokePx = null;
let activeMeasure = null;
let activeTrend = null;
let activeBox = null;
let hlineHoverPrice = null;
let draggingDrawing = null;

function resizeDrawCanvas() {
    if (!el.drawCanvas) return;
    const dpr = window.devicePixelRatio || 1;
    const w = el.chartContainer.clientWidth;
    const h = el.chartContainer.clientHeight;
    el.drawCanvas.width = Math.max(1, Math.floor(w * dpr));
    el.drawCanvas.height = Math.max(1, Math.floor(h * dpr));
}

function setTool(tool) {
    activeTool = tool;
    activeMeasure = null;
    activeTrend = null;
    activeBox = null;
    hlineHoverPrice = null;
    draggingDrawing = null;
    if (el.chartContainer) {
        el.chartContainer.classList.remove('hline-hover', 'trend-hover', 'text-hover');
    }
    if (el.drawCanvas) {
        el.drawCanvas.classList.toggle('drawing-mode', tool === 'draw');
        el.drawCanvas.classList.toggle('measure-mode', tool === 'measure');
        el.drawCanvas.classList.toggle('hline-mode', tool === 'hline');
        el.drawCanvas.classList.toggle('trend-mode', tool === 'trend');
        el.drawCanvas.classList.toggle('box-mode', tool === 'box');
        el.drawCanvas.classList.toggle('text-mode', tool === 'text');
    }
    if (el.btnToolCross) el.btnToolCross.classList.toggle('active', tool === 'cross');
    if (el.btnToolDraw) el.btnToolDraw.classList.toggle('active', tool === 'draw');
    if (el.btnToolMeasure) el.btnToolMeasure.classList.toggle('active', tool === 'measure');
    if (el.btnToolHline) el.btnToolHline.classList.toggle('active', tool === 'hline');
    if (el.btnToolTrend) el.btnToolTrend.classList.toggle('active', tool === 'trend');
    if (el.btnToolBox) el.btnToolBox.classList.toggle('active', tool === 'box');
    if (el.btnToolText) el.btnToolText.classList.toggle('active', tool === 'text');
    renderDrawings();
}

function toggleDrawingsVisibility() {
    drawingsVisible = !drawingsVisible;
    if (el.btnToolEye) el.btnToolEye.classList.toggle('eye-hidden', !drawingsVisible);
    renderDrawings();
}

function updateUndoRedoButtons() {
    const sym = state.activeSymbol;
    const strokes = sym ? (state.drawingsCache.get(sym) || []) : [];
    const redo = sym ? (state.redoCache.get(sym) || []) : [];
    if (el.btnToolUndo) el.btnToolUndo.disabled = strokes.length === 0;
    if (el.btnToolRedo) el.btnToolRedo.disabled = redo.length === 0;
    if (el.btnToolClear) el.btnToolClear.disabled = strokes.length === 0 && redo.length === 0;
}

function drawMeasureOverlay(ctx, ts) {
    if (!activeMeasure) return;
    const x1 = ts.logicalToCoordinate(activeMeasure.startL);
    const y1 = candleSeries.priceToCoordinate(activeMeasure.startP);
    const x2 = ts.logicalToCoordinate(activeMeasure.endL);
    const y2 = candleSeries.priceToCoordinate(activeMeasure.endP);
    if (x1 === null || y1 === null || x2 === null || y2 === null) return;

    const isUp = activeMeasure.endP >= activeMeasure.startP;
    const fillColor = isUp ? 'rgba(38, 166, 154, 0.16)' : 'rgba(239, 83, 80, 0.16)';
    const strokeColor = isUp ? 'rgba(38, 166, 154, 0.9)' : 'rgba(239, 83, 80, 0.9)';
    const badgeBg = isUp ? '#1e6f68' : '#b83835';

    const rx = Math.min(x1, x2);
    const ry = Math.min(y1, y2);
    const rw = Math.abs(x2 - x1);
    const rh = Math.abs(y2 - y1);

    ctx.save();
    ctx.fillStyle = fillColor;
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 1;
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeRect(rx, ry, rw, rh);

    const pct = activeMeasure.startP !== 0
        ? ((activeMeasure.endP - activeMeasure.startP) / Math.abs(activeMeasure.startP)) * 100
        : 0;
    const pctText = `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;

    const t1 = logicalToTimestamp(activeMeasure.startL);
    const t2 = logicalToTimestamp(activeMeasure.endL);
    let timeText = '0d 0h';
    if (t1 !== null && t2 !== null) {
        const totalHours = Math.round(Math.abs(t2 - t1) / 3600);
        const days = Math.floor(totalHours / 24);
        const hours = totalHours % 24;
        timeText = `${days}d ${hours}h`;
    }

    const barCount = Math.abs(Math.round(activeMeasure.endL) - Math.round(activeMeasure.startL));
    const barsText = `${barCount} ${barCount === 1 ? 'bar' : 'bars'}`;

    const label = `${pctText}  ·  ${barsText}  ·  ${timeText}`;
    ctx.font = '600 11px Inter, sans-serif';
    const textW = ctx.measureText(label).width;
    const padX = 8;
    const boxW = textW + padX * 2;
    const boxH = 22;

    const dpr = window.devicePixelRatio || 1;
    const maxW = el.drawCanvas.width / dpr;
    const maxH = el.drawCanvas.height / dpr;
    let bx = rx + rw / 2 - boxW / 2;
    bx = Math.max(6, Math.min(maxW - boxW - 6, bx));
    let by = isUp ? ry - boxH - 6 : ry + rh + 6;
    if (by < 6) by = ry + rh + 6;
    if (by + boxH > maxH - 34) by = ry - boxH - 6;

    ctx.fillStyle = badgeBg;
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 4);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + boxW / 2, by + boxH / 2 + 0.5);
    ctx.restore();
}

function drawHorizontalLine(ctx, price, plotW, totalW, totalH, isPreview) {
    const y = candleSeries.priceToCoordinate(price);
    if (y === null || y < 0 || y > totalH - 28) return;

    const lineY = Math.round(y) + 0.5;
    ctx.save();
    ctx.strokeStyle = isPreview ? 'rgba(255, 255, 255, 0.5)' : '#ffffff';
    ctx.lineWidth = 1;
    if (isPreview) ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, lineY);
    ctx.lineTo(plotW, lineY);
    ctx.stroke();

    if (totalW > plotW + 12) {
        const label = price >= 1 ? price.toFixed(2) : price.toFixed(4);
        const boxX = plotW + 2;
        const boxW = totalW - plotW - 4;
        const boxH = 18;
        const boxY = Math.max(2, Math.min(totalH - 28 - boxH, y - boxH / 2));

        ctx.setLineDash([]);
        ctx.fillStyle = isPreview ? 'rgba(48, 54, 61, 0.85)' : '#2b3139';
        ctx.beginPath();
        ctx.roundRect(boxX, boxY, boxW, boxH, 3);
        ctx.fill();

        ctx.fillStyle = isPreview ? 'rgba(255, 255, 255, 0.8)' : '#ffffff';
        ctx.font = '500 11px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, boxX + boxW / 2, boxY + boxH / 2 + 0.5);
    }
    ctx.restore();
}

function drawTrendLine(ctx, trend, ts, plotW, totalH) {
    if (!trend.p1 || !trend.p2) return;
    const l1 = (typeof trend.p1.t === 'number' ? timestampToLogical(trend.p1.t) : null) ?? trend.p1.l;
    const l2 = (typeof trend.p2.t === 'number' ? timestampToLogical(trend.p2.t) : null) ?? trend.p2.l;
    const x1 = ts.logicalToCoordinate(l1);
    const y1 = candleSeries.priceToCoordinate(trend.p1.p);
    const x2 = ts.logicalToCoordinate(l2);
    const y2 = candleSeries.priceToCoordinate(trend.p2.p);
    if (x1 === null || y1 === null || x2 === null || y2 === null) return;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, plotW, totalH - 28);
    ctx.clip();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
}

function drawBox(ctx, stroke, ts, plotW, totalH) {
    if (!stroke || !stroke.p1 || !stroke.p2) return;
    const l1 = (typeof stroke.p1.t === 'number' ? timestampToLogical(stroke.p1.t) : null) ?? stroke.p1.l;
    const l2 = (typeof stroke.p2.t === 'number' ? timestampToLogical(stroke.p2.t) : null) ?? stroke.p2.l;
    const x1 = ts.logicalToCoordinate(l1);
    const y1 = candleSeries.priceToCoordinate(stroke.p1.p);
    const x2 = ts.logicalToCoordinate(l2);
    const y2 = candleSeries.priceToCoordinate(stroke.p2.p);
    if (x1 === null || y1 === null || x2 === null || y2 === null) return;

    const left = Math.min(x1, x2);
    const top = Math.min(y1, y2);
    const width = Math.abs(x2 - x1);
    const height = Math.abs(y2 - y1);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, plotW, totalH - 28);
    ctx.clip();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(left, top, width, height);
    ctx.restore();
}

function renderDrawings() {
    updateUndoRedoButtons();
    if (!el.drawCanvas) return;
    const ctx = el.drawCanvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, el.drawCanvas.width, el.drawCanvas.height);

    const ts = chart.timeScale();
    const totalW = el.drawCanvas.width / dpr;
    const totalH = el.drawCanvas.height / dpr;
    const plotW = typeof ts.width === 'function' && ts.width() > 0 ? ts.width() : totalW;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (showLodIndicator && lodSegments.length > 0 && hasChartData) {
        const volH = el.volumeContainer ? el.volumeContainer.clientHeight : (ts.height() || 28);
        const maxY = totalH - volH;
        const barSpacing = ts.options().barSpacing || 6;
        const halfBar = Math.max(2, barSpacing * 0.4);
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, plotW, maxY);
        ctx.clip();
        ctx.fillStyle = '#3b82f6';
        let prevY = null;
        let prevRight = null;
        for (let i = 0; i < lodSegments.length; i++) {
            const seg = lodSegments[i];
            const rawY = candleSeries.priceToCoordinate(seg.low);
            const x1 = ts.logicalToCoordinate(seg.startIdx);
            const x2 = ts.logicalToCoordinate(seg.endIdx);
            if (rawY === null || x1 === null || x2 === null) {
                prevY = null;
                prevRight = null;
                continue;
            }
            const y = Math.round(rawY);
            const left = Math.round(Math.min(x1, x2) - halfBar);
            const nextSeg = i + 1 < lodSegments.length ? lodSegments[i + 1] : null;
            const nextX1 = nextSeg ? ts.logicalToCoordinate(nextSeg.startIdx) : null;
            const right = nextX1 !== null
                ? Math.round(nextX1 - halfBar)
                : Math.round(Math.max(x1, x2) + halfBar);

            if (prevY !== null && prevRight !== null) {
                const vx = left;
                const vy = Math.min(prevY, y);
                const vh = Math.abs(y - prevY) + 1;
                if (vx >= 0 && vx <= plotW) {
                    ctx.fillRect(vx, vy, 1, vh);
                }
            }
            if (right >= 0 && left <= plotW && y >= 0 && y <= maxY) {
                ctx.fillRect(left, y, Math.max(1, right - left), 1);
            }
            prevY = y;
            prevRight = right;
        }
        ctx.restore();
    }

    if (drawingsVisible && state.activeSymbol) {
        const strokes = state.drawingsCache.get(state.activeSymbol) || [];
        const allStrokes = [...strokes];
        if (activeStroke) allStrokes.push(activeStroke);
        if (activeTrend) allStrokes.push(activeTrend);
        if (activeBox) allStrokes.push(activeBox);
        if (allStrokes.length > 0) {
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 2;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';

            for (const stroke of allStrokes) {
                if (!stroke) continue;
                if (!Array.isArray(stroke)) {
                    if (stroke.type === 'hline' && typeof stroke.p === 'number') {
                        drawHorizontalLine(ctx, stroke.p, plotW, totalW, totalH, false);
                    } else if (stroke.type === 'trend') {
                        drawTrendLine(ctx, stroke, ts, plotW, totalH);
                    } else if (stroke.type === 'box') {
                        drawBox(ctx, stroke, ts, plotW, totalH);
                    } else if (stroke.type === 'text') {
                        if (stroke !== editingTextStroke) {
                            drawTextAnnotation(ctx, stroke, ts, plotW, totalH);
                        }
                    }
                    continue;
                }
                if (stroke.length === 0) continue;
                const pts = [];
                for (const pt of stroke) {
                    const logical = (typeof pt.t === 'number' ? timestampToLogical(pt.t) : null) ?? pt.l;
                    const x = ts.logicalToCoordinate(logical);
                    const y = candleSeries.priceToCoordinate(pt.p);
                    if (x !== null && y !== null) pts.push({ x, y });
                }
                if (pts.length === 0) continue;

                ctx.beginPath();
                if (pts.length === 1) {
                    ctx.moveTo(pts[0].x, pts[0].y);
                    ctx.lineTo(pts[0].x + 0.1, pts[0].y + 0.1);
                } else if (pts.length === 2) {
                    ctx.moveTo(pts[0].x, pts[0].y);
                    ctx.lineTo(pts[1].x, pts[1].y);
                } else {
                    ctx.moveTo(pts[0].x, pts[0].y);
                    for (let i = 1; i < pts.length - 1; i++) {
                        const midX = (pts[i].x + pts[i + 1].x) / 2;
                        const midY = (pts[i].y + pts[i + 1].y) / 2;
                        ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
                    }
                    const last = pts[pts.length - 1];
                    ctx.lineTo(last.x, last.y);
                }
                ctx.stroke();
            }
        }
    }

    if (activeTool === 'hline' && hlineHoverPrice !== null && state.activeSymbol) {
        drawHorizontalLine(ctx, hlineHoverPrice, plotW, totalW, totalH, true);
    }

    drawMeasureOverlay(ctx, ts);
}

async function loadDrawings(symbol) {
    if (!symbol) return;
    if (state.drawingsCache.has(symbol)) {
        renderDrawings();
        return;
    }
    try {
        const res = await fetch(`/api/charts/${encodeURIComponent(symbol)}/drawings`);
        if (!res.ok) return;
        const body = await res.json();
        const strokes = JSON.parse(body.strokesJson || '[]');
        state.drawingsCache.set(symbol, Array.isArray(strokes) ? strokes : []);
        if (state.activeSymbol === symbol) {
            renderDrawings();
        }
    } catch {
        // ignore transient load error
    }
}

function saveDrawings(symbol, strokes) {
    fetch(`/api/charts/${encodeURIComponent(symbol)}/drawings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ strokesJson: JSON.stringify(strokes) }),
    })
        .then(() => loadDrawingHistory())
        .catch(console.error);
}

function clearCurrentDrawings() {
    const sym = state.activeSymbol;
    if (!sym) return;
    state.drawingsCache.set(sym, []);
    state.redoCache.set(sym, []);
    renderDrawings();
    saveDrawings(sym, []);
}

if (el.btnToolCross) el.btnToolCross.addEventListener('click', () => setTool('cross'));
if (el.btnToolDraw) el.btnToolDraw.addEventListener('click', () => setTool('draw'));
if (el.btnToolMeasure) el.btnToolMeasure.addEventListener('click', () => setTool('measure'));
if (el.btnToolHline) el.btnToolHline.addEventListener('click', () => setTool('hline'));
if (el.btnToolTrend) el.btnToolTrend.addEventListener('click', () => setTool('trend'));
if (el.btnToolBox) el.btnToolBox.addEventListener('click', () => setTool('box'));
if (el.btnToolText) el.btnToolText.addEventListener('click', () => setTool('text'));
if (el.btnToolEye) el.btnToolEye.addEventListener('click', toggleDrawingsVisibility);
if (el.btnToolUndo) el.btnToolUndo.addEventListener('click', undoDrawing);
if (el.btnToolRedo) el.btnToolRedo.addEventListener('click', redoDrawing);
if (el.btnToolClear) el.btnToolClear.addEventListener('click', clearCurrentDrawings);

function getTextAnnotationBounds(ctx, stroke, ts) {
    if (!stroke || stroke.type !== 'text' || !stroke.p1 || !stroke.text) return null;
    const x = ts.logicalToCoordinate(resolveTrendLogical(stroke.p1));
    const y = candleSeries.priceToCoordinate(stroke.p1.p);
    if (x === null || y === null) return null;
    const lines = String(stroke.text).split('\n');
    const lineHeight = 20;
    ctx.save();
    ctx.font = '600 16px Inter, sans-serif';
    let maxW = 16;
    for (const line of lines) {
        const lw = ctx.measureText(line).width;
        if (lw > maxW) maxW = lw;
    }
    ctx.restore();
    const h = Math.max(lineHeight, lines.length * lineHeight);
    return { x, y: y - 10, w: maxW, h, lines, lineHeight, textX: x, firstLineY: y + 6 };
}

function drawTextAnnotation(ctx, stroke, ts, plotW, totalH) {
    const b = getTextAnnotationBounds(ctx, stroke, ts);
    if (!b) return;
    if (b.x + b.w < 0 || b.x > plotW || b.y + b.h < 0 || b.y > totalH) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, plotW, totalH);
    ctx.clip();
    ctx.font = '600 16px Inter, sans-serif';
    ctx.fillStyle = '#f3f4f6';
    for (let i = 0; i < b.lines.length; i++) {
        ctx.fillText(b.lines[i], b.textX, b.firstLineY + i * b.lineHeight);
    }
    ctx.restore();
}

let activeTextInput = null;
let activeTextCommit = null;
let editingTextStroke = null;
function openChartTextEditor(x, y, pt, existingStroke) {
    if (!el.chartContainer || !state.activeSymbol) return;
    if (activeTextCommit) {
        activeTextCommit(true);
    } else if (activeTextInput) {
        activeTextInput.remove();
        activeTextInput = null;
    }
    editingTextStroke = existingStroke || null;
    if (editingTextStroke) renderDrawings();

    const stage = el.chartContainer.parentElement || el.chartContainer;
    const input = document.createElement('textarea');
    input.className = 'chart-text-input';
    input.placeholder = 'Type text...';
    input.rows = 1;
    input.wrap = 'off';
    input.spellcheck = false;
    input.value = existingStroke ? existingStroke.text : '';

    const measureCtx = el.drawCanvas ? el.drawCanvas.getContext('2d') : null;
    const syncSize = () => {
        const raw = input.value || input.placeholder || '';
        const lines = raw.split('\n');
        let maxW = 50;
        if (measureCtx) {
            measureCtx.save();
            measureCtx.font = '600 16px Inter, sans-serif';
            for (const line of lines) {
                const lw = Math.ceil(measureCtx.measureText(line).width) + 14;
                if (lw > maxW) maxW = lw;
            }
            measureCtx.restore();
        } else {
            for (const line of lines) {
                const lw = line.length * 10 + 14;
                if (lw > maxW) maxW = lw;
            }
        }
        input.style.width = `${maxW}px`;
        input.style.height = `${Math.max(20, lines.length * 20)}px`;
    };

    let anchorX = x;
    let anchorY = y;
    const targetPt = existingStroke?.p1 || pt;
    if (targetPt) {
        const ts = chart.timeScale();
        const cx = ts.logicalToCoordinate(resolveTrendLogical(targetPt));
        const cy = candleSeries.priceToCoordinate(targetPt.p);
        if (cx !== null) anchorX = cx;
        if (cy !== null) anchorY = cy;
    }

    input.style.left = `${Math.max(0, anchorX)}px`;
    input.style.top = `${Math.max(0, Math.min(stage.clientHeight - 28, anchorY - 10))}px`;
    syncSize();
    stage.appendChild(input);
    activeTextInput = input;
    input.focus();
    if (existingStroke) {
        const len = input.value.length;
        input.setSelectionRange(len, len);
    }

    let done = false;
    const commit = (save) => {
        if (done) return;
        done = true;
        const val = input.value.replace(/\r\n/g, '\n').trim();
        input.remove();
        if (activeTextInput === input) activeTextInput = null;
        if (activeTextCommit === commit) activeTextCommit = null;
        const prevEditing = editingTextStroke;
        editingTextStroke = null;
        if (!save || !val) {
            if (prevEditing) renderDrawings();
            return;
        }
        const sym = state.activeSymbol;
        if (!sym) return;
        const strokes = state.drawingsCache.get(sym) || [];
        if (existingStroke) {
            existingStroke.text = val;
        } else {
            strokes.push({ type: 'text', text: val, p1: pt });
            state.drawingsCache.set(sym, strokes);
            state.redoCache.set(sym, []);
        }
        if (!drawingsVisible) {
            drawingsVisible = true;
            if (el.btnToolEye) el.btnToolEye.classList.remove('eye-hidden');
        }
        renderDrawings();
        saveDrawings(sym, strokes);
    };
    activeTextCommit = commit;

    input.addEventListener('input', syncSize);
    input.addEventListener('keydown', (ev) => {
        ev.stopPropagation();
        if (ev.key === 'Enter' && !ev.shiftKey) {
            ev.preventDefault();
            commit(true);
        } else if (ev.key === 'Escape') {
            ev.preventDefault();
            commit(false);
        }
    });
    input.addEventListener('blur', () => commit(true));
}

window.addEventListener('pointerdown', (e) => {
    if (e.button === 0 && activeTextCommit && e.target !== activeTextInput) {
        e.preventDefault();
        e.stopPropagation();
        activeTextCommit(true);
    }
}, { capture: true });

if (el.drawCanvas) {
    el.drawCanvas.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || !state.activeSymbol) return;
        if (activeTool !== 'draw' && activeTool !== 'measure' && activeTool !== 'hline' && activeTool !== 'trend' && activeTool !== 'box' && activeTool !== 'text') return;
        const rect = el.drawCanvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const p = candleSeries.coordinateToPrice(y);
        if (p === null) return;

        if (activeTool === 'text') {
            const l = chart.timeScale().coordinateToLogical(x);
            if (l === null) return;
            e.preventDefault();
            e.stopPropagation();
            openChartTextEditor(x, y, { l, p, t: logicalToTimestamp(l) }, null);
            return;
        }

        if (activeTool === 'hline') {
            const sym = state.activeSymbol;
            const strokes = state.drawingsCache.get(sym) || [];
            strokes.push({ type: 'hline', p });
            state.drawingsCache.set(sym, strokes);
            state.redoCache.set(sym, []);
            if (!drawingsVisible) {
                drawingsVisible = true;
                if (el.btnToolEye) el.btnToolEye.classList.remove('eye-hidden');
            }
            renderDrawings();
            saveDrawings(sym, strokes);
            return;
        }

        const l = chart.timeScale().coordinateToLogical(x);
        if (l === null) return;

        el.drawCanvas.setPointerCapture(e.pointerId);
        if (activeTool === 'measure') {
            activeMeasure = { startL: l, startP: p, endL: l, endP: p };
            renderDrawings();
            return;
        }

        if (activeTool === 'trend' || activeTool === 'box') {
            const pt = { l, p, t: logicalToTimestamp(l) };
            if (activeTool === 'trend') {
                activeTrend = { type: 'trend', p1: pt, p2: { ...pt } };
            } else {
                activeBox = { type: 'box', p1: pt, p2: { ...pt } };
            }
            if (!drawingsVisible) {
                drawingsVisible = true;
                if (el.btnToolEye) el.btnToolEye.classList.remove('eye-hidden');
            }
            renderDrawings();
            return;
        }

        activeStroke = [{ l, p, t: logicalToTimestamp(l) }];
        activeStrokePx = { x, y };
        if (!drawingsVisible) {
            drawingsVisible = true;
            if (el.btnToolEye) el.btnToolEye.classList.remove('eye-hidden');
        }
        renderDrawings();
    });

    el.drawCanvas.addEventListener('pointermove', (e) => {
        if (!state.activeSymbol) return;
        const rect = el.drawCanvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        if (activeTool === 'hline') {
            hlineHoverPrice = candleSeries.coordinateToPrice(y);
            renderDrawings();
            return;
        }

        if (activeMeasure) {
            const l = chart.timeScale().coordinateToLogical(x);
            const p = candleSeries.coordinateToPrice(y);
            if (l === null || p === null) return;
            activeMeasure.endL = l;
            activeMeasure.endP = p;
            renderDrawings();
            return;
        }

        if (activeTrend || activeBox) {
            const l = chart.timeScale().coordinateToLogical(x);
            const p = candleSeries.coordinateToPrice(y);
            if (l === null || p === null) return;
            const target = activeTrend || activeBox;
            target.p2 = { l, p, t: logicalToTimestamp(l) };
            renderDrawings();
            return;
        }

        if (!activeStroke) return;
        if (activeStrokePx && Math.hypot(x - activeStrokePx.x, y - activeStrokePx.y) < 4) return;

        const l = chart.timeScale().coordinateToLogical(x);
        const p = candleSeries.coordinateToPrice(y);
        if (l === null || p === null) return;
        activeStroke.push({ l, p, t: logicalToTimestamp(l) });
        activeStrokePx = { x, y };
        renderDrawings();
    });

    const finishPointerAction = () => {
        if (activeMeasure) {
            activeMeasure = null;
            renderDrawings();
            return;
        }
        if (activeTrend || activeBox) {
            const shape = activeTrend || activeBox;
            activeTrend = null;
            activeBox = null;
            const sym = state.activeSymbol;
            if (sym && (shape.p1.l !== shape.p2.l || shape.p1.p !== shape.p2.p)) {
                const strokes = state.drawingsCache.get(sym) || [];
                strokes.push(shape);
                state.drawingsCache.set(sym, strokes);
                state.redoCache.set(sym, []);
                renderDrawings();
                saveDrawings(sym, strokes);
            } else {
                renderDrawings();
            }
            return;
        }
        if (!activeStroke || !state.activeSymbol) return;
        const sym = state.activeSymbol;
        const strokes = state.drawingsCache.get(sym) || [];
        strokes.push(activeStroke);
        state.drawingsCache.set(sym, strokes);
        state.redoCache.set(sym, []);
        activeStroke = null;
        activeStrokePx = null;
        renderDrawings();
        saveDrawings(sym, strokes);
    };

    el.drawCanvas.addEventListener('pointerup', finishPointerAction);
    el.drawCanvas.addEventListener('pointercancel', finishPointerAction);
    el.drawCanvas.addEventListener('pointerleave', () => {
        if (hlineHoverPrice !== null) {
            hlineHoverPrice = null;
            renderDrawings();
        }
    });
    el.drawCanvas.addEventListener('contextmenu', (e) => {
        if (activeTool === 'draw' || activeTool === 'measure' || activeTool === 'hline' || activeTool === 'trend' || activeTool === 'box' || activeTool === 'text') {
            e.preventDefault();
            e.stopPropagation();
            activeStroke = null;
            activeStrokePx = null;
            activeMeasure = null;
            activeTrend = null;
            activeBox = null;
            hlineHoverPrice = null;
            setTool('cross');
        }
    });
}

function resolveTrendLogical(pt) {
    return (typeof pt.t === 'number' ? timestampToLogical(pt.t) : null) ?? pt.l;
}

function pointToSegmentDist(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 0 ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq)) : 0;
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function findHitDrawing(clientX, clientY) {
    if (!drawingsVisible || !state.activeSymbol || !el.chartContainer) return null;
    const rect = el.chartContainer.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const ts = chart.timeScale();
    const plotW = typeof ts.width === 'function' && ts.width() > 0 ? ts.width() : rect.width;
    if (x < 0 || x > plotW || y < 0 || y > rect.height - 28) return null;

    const strokes = state.drawingsCache.get(state.activeSymbol) || [];
    let best = null;
    let bestDist = 6;
    for (const stroke of strokes) {
        if (!stroke) continue;
        if (Array.isArray(stroke)) {
            if (stroke.length === 0) continue;
            const pts = [];
            for (const pt of stroke) {
                const px = ts.logicalToCoordinate(resolveTrendLogical(pt));
                const py = candleSeries.priceToCoordinate(pt.p);
                if (px !== null && py !== null) pts.push({ x: px, y: py });
            }
            if (pts.length === 0) continue;
            let dist = pts.length === 1
                ? Math.hypot(x - pts[0].x, y - pts[0].y)
                : Infinity;
            for (let i = 0; i < pts.length - 1; i++) {
                const d = pointToSegmentDist(x, y, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);
                if (d < dist) dist = d;
            }
            if (dist <= bestDist) {
                bestDist = dist;
                best = stroke;
            }
            continue;
        }
        if (stroke.type === 'hline' && typeof stroke.p === 'number') {
            const lineY = candleSeries.priceToCoordinate(stroke.p);
            if (lineY === null) continue;
            const dist = Math.abs(y - lineY);
            if (dist <= bestDist) {
                bestDist = dist;
                best = stroke;
            }
        } else if (stroke.type === 'trend' && stroke.p1 && stroke.p2) {
            const x1 = ts.logicalToCoordinate(resolveTrendLogical(stroke.p1));
            const y1 = candleSeries.priceToCoordinate(stroke.p1.p);
            const x2 = ts.logicalToCoordinate(resolveTrendLogical(stroke.p2));
            const y2 = candleSeries.priceToCoordinate(stroke.p2.p);
            if (x1 === null || y1 === null || x2 === null || y2 === null) continue;
            const dist = pointToSegmentDist(x, y, x1, y1, x2, y2);
            if (dist <= bestDist) {
                bestDist = dist;
                best = stroke;
            }
        } else if (stroke.type === 'box' && stroke.p1 && stroke.p2) {
            const x1 = ts.logicalToCoordinate(resolveTrendLogical(stroke.p1));
            const y1 = candleSeries.priceToCoordinate(stroke.p1.p);
            const x2 = ts.logicalToCoordinate(resolveTrendLogical(stroke.p2));
            const y2 = candleSeries.priceToCoordinate(stroke.p2.p);
            if (x1 === null || y1 === null || x2 === null || y2 === null) continue;
            const inside = x >= Math.min(x1, x2) && x <= Math.max(x1, x2)
                && y >= Math.min(y1, y2) && y <= Math.max(y1, y2);
            const dist = inside ? 0 : Math.min(
                pointToSegmentDist(x, y, x1, y1, x2, y1),
                pointToSegmentDist(x, y, x2, y1, x2, y2),
                pointToSegmentDist(x, y, x2, y2, x1, y2),
                pointToSegmentDist(x, y, x1, y2, x1, y1)
            );
            if (dist <= bestDist) {
                bestDist = dist;
                best = stroke;
            }
        } else if (stroke.type === 'text' && stroke.p1 && stroke.text && el.drawCanvas) {
            const ctx = el.drawCanvas.getContext('2d');
            const b = getTextAnnotationBounds(ctx, stroke, ts);
            if (!b) continue;
            if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
                bestDist = 0;
                best = stroke;
            }
        }
    }
    return best;
}

if (el.chartContainer) {
    el.chartContainer.addEventListener('mousedown', (e) => {
        if (e.button !== 0 || activeTool !== 'cross') return;
        const hit = findHitDrawing(e.clientX, e.clientY);
        if (!hit) return;
        e.preventDefault();
        e.stopPropagation();
    }, { capture: true });

    el.chartContainer.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || activeTool !== 'cross') return;
        const hit = findHitDrawing(e.clientX, e.clientY);
        if (!hit) return;
        e.preventDefault();
        e.stopPropagation();

        if (hit.type === 'hline') {
            draggingDrawing = { type: 'hline', sym: state.activeSymbol, stroke: hit, startP: hit.p };
            el.chartContainer.classList.add('hline-hover');
        } else {
            const rect = el.chartContainer.getBoundingClientRect();
            const startL = chart.timeScale().coordinateToLogical(e.clientX - rect.left);
            const startP = candleSeries.coordinateToPrice(e.clientY - rect.top);
            if (startL === null || startP === null) return;
            if (Array.isArray(hit)) {
                draggingDrawing = {
                    type: 'freehand',
                    sym: state.activeSymbol,
                    stroke: hit,
                    startL,
                    startP,
                    origPts: hit.map(pt => ({ l: resolveTrendLogical(pt), p: pt.p })),
                    moved: false,
                };
            } else if (hit.type === 'trend' || hit.type === 'box') {
                draggingDrawing = {
                    type: hit.type,
                    sym: state.activeSymbol,
                    stroke: hit,
                    startL,
                    startP,
                    origL1: resolveTrendLogical(hit.p1),
                    origP1: hit.p1.p,
                    origL2: resolveTrendLogical(hit.p2),
                    origP2: hit.p2.p,
                    moved: false,
                };
            } else if (hit.type === 'text') {
                draggingDrawing = {
                    type: 'text',
                    sym: state.activeSymbol,
                    stroke: hit,
                    startL,
                    startP,
                    origL1: resolveTrendLogical(hit.p1),
                    origP1: hit.p1.p,
                    moved: false,
                };
            }
            el.chartContainer.classList.add('trend-hover');
        }

        if (typeof chart.clearCrosshairPosition === 'function') {
            chart.clearCrosshairPosition();
        }
    }, { capture: true });

    el.chartContainer.addEventListener('pointermove', (e) => {
        if (e.buttons !== 0 || draggingDrawing || activeTool !== 'cross') return;
        const hit = findHitDrawing(e.clientX, e.clientY);
        el.chartContainer.classList.toggle('hline-hover', hit?.type === 'hline');
        el.chartContainer.classList.toggle('trend-hover', Boolean(hit) && hit.type !== 'hline');
    });

    el.chartContainer.addEventListener('dblclick', (e) => {
        if (activeTool !== 'cross' || !state.activeSymbol) return;
        const hit = findHitDrawing(e.clientX, e.clientY);
        if (hit && hit.type === 'text') {
            e.preventDefault();
            e.stopPropagation();
            const rect = el.chartContainer.getBoundingClientRect();
            openChartTextEditor(e.clientX - rect.left, e.clientY - rect.top, hit.p1, hit);
        }
    });

    el.chartContainer.addEventListener('pointerleave', () => {
        if (!draggingDrawing) {
            el.chartContainer.classList.remove('hline-hover', 'trend-hover', 'text-hover');
        }
    });
}

window.addEventListener('pointermove', (e) => {
    if (!draggingDrawing || !el.chartContainer) return;
    const rect = el.chartContainer.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height - 28, e.clientY - rect.top));
    const newPrice = candleSeries.coordinateToPrice(y);
    if (newPrice === null) return;

    if (draggingDrawing.type === 'hline') {
        draggingDrawing.stroke.p = newPrice;
    } else {
        const newLogical = chart.timeScale().coordinateToLogical(x);
        if (newLogical === null) return;
        const deltaL = newLogical - draggingDrawing.startL;
        const deltaP = newPrice - draggingDrawing.startP;
        if (draggingDrawing.type === 'trend' || draggingDrawing.type === 'box') {
            const l1 = draggingDrawing.origL1 + deltaL;
            const l2 = draggingDrawing.origL2 + deltaL;
            draggingDrawing.stroke.p1 = { l: l1, p: draggingDrawing.origP1 + deltaP, t: logicalToTimestamp(l1) };
            draggingDrawing.stroke.p2 = { l: l2, p: draggingDrawing.origP2 + deltaP, t: logicalToTimestamp(l2) };
        } else if (draggingDrawing.type === 'text') {
            const l1 = draggingDrawing.origL1 + deltaL;
            draggingDrawing.stroke.p1 = { l: l1, p: draggingDrawing.origP1 + deltaP, t: logicalToTimestamp(l1) };
        } else if (draggingDrawing.type === 'freehand') {
            for (let i = 0; i < draggingDrawing.origPts.length; i++) {
                const orig = draggingDrawing.origPts[i];
                const nl = orig.l + deltaL;
                draggingDrawing.stroke[i] = { l: nl, p: orig.p + deltaP, t: logicalToTimestamp(nl) };
            }
        }
        if (deltaL !== 0 || deltaP !== 0) draggingDrawing.moved = true;
    }

    if (typeof chart.clearCrosshairPosition === 'function') {
        chart.clearCrosshairPosition();
    }
    renderDrawings();
});

const finishDrawingDrag = () => {
    if (!draggingDrawing) return;
    const drag = draggingDrawing;
    draggingDrawing = null;
    if (el.chartContainer) {
        el.chartContainer.classList.remove('hline-hover', 'trend-hover', 'text-hover');
    }
    const changed = drag.type === 'hline' ? drag.stroke.p !== drag.startP : drag.moved;
    if (drag.sym && changed) {
        const strokes = state.drawingsCache.get(drag.sym) || [];
        saveDrawings(drag.sym, strokes);
    }
};

window.addEventListener('pointerup', finishDrawingDrag);
window.addEventListener('pointercancel', finishDrawingDrag);

// --- Chart Right-Click Context Menu ---
let chartContextMenu = null;

function closeChartContextMenu() {
    if (chartContextMenu) {
        chartContextMenu.remove();
        chartContextMenu = null;
    }
}

document.addEventListener('click', closeChartContextMenu);
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeChartContextMenu();
});

const chartStageEl = el.chartContainer.parentElement;
if (chartStageEl) {
    chartStageEl.addEventListener('contextmenu', (e) => {
        if (document.body.classList.contains('non-charting-mode')) {
            return;
        }
        e.preventDefault();
        closeChartContextMenu();

        const menu = document.createElement('div');
        menu.className = 'chart-context-menu';

        const sym = state.activeSymbol;
        const chartRect = el.chartContainer.getBoundingClientRect();
        const priceScaleW = chart.priceScale('right').width();
        const onPriceScale = priceScaleW > 0
            && e.clientX >= chartRect.right - priceScaleW
            && e.clientX <= chartRect.right
            && e.clientY >= chartRect.top
            && e.clientY <= chartRect.bottom;
        const hitDrawing = !onPriceScale && activeTool === 'cross' ? findHitDrawing(e.clientX, e.clientY) : null;
        if (onPriceScale) {
            const resetBtn = document.createElement('button');
            resetBtn.className = 'chart-context-item';
            resetBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg><span>Reset</span>`;
            resetBtn.addEventListener('click', () => {
                closeChartContextMenu();
                resetChartView({ preservePushLeft: true });
            });
            menu.appendChild(resetBtn);

            const isAuto = candleSeries.priceScale().options().autoScale !== false;
            const autoBtn = document.createElement('button');
            autoBtn.className = 'chart-context-item';
            const checkIcon = isAuto
                ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>'
                : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2" opacity="0.4"/></svg>';
            autoBtn.innerHTML = `${checkIcon}<span>Auto Scale</span>`;
            autoBtn.addEventListener('click', () => {
                closeChartContextMenu();
                const nextAuto = !isAuto;
                candleSeries.priceScale().applyOptions({ autoScale: nextAuto });
                if (!nextAuto && el.btnChartReset && hasChartData && state.activeSymbol) {
                    el.btnChartReset.disabled = false;
                }
            });
            menu.appendChild(autoBtn);
        } else if (hitDrawing && sym) {
            const delBtn = document.createElement('button');
            delBtn.className = 'chart-context-item';
            delBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg><span>Delete Drawing</span>';
            delBtn.addEventListener('click', () => {
                closeChartContextMenu();
                const currentStrokes = state.drawingsCache.get(sym) || [];
                const idx = currentStrokes.indexOf(hitDrawing);
                if (idx >= 0) {
                    currentStrokes.splice(idx, 1);
                    state.drawingsCache.set(sym, currentStrokes);
                    renderDrawings();
                    saveDrawings(sym, currentStrokes);
                }
            });
            menu.appendChild(delBtn);
        } else {

            const resetBtn = document.createElement('button');
            resetBtn.className = 'chart-context-item';
            resetBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg><span>Reset</span>`;
            resetBtn.addEventListener('click', () => {
                closeChartContextMenu();
                resetChartView({ preservePushLeft: true });
            });
            menu.appendChild(resetBtn);

            const toolItems = [
                {
                    id: 'measure',
                    label: 'Measure (W)',
                    icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z"/><path d="m14.5 12.5 2-2"/><path d="m11.5 9.5 2-2"/><path d="m8.5 6.5 2-2"/></svg>',
                },
                {
                    id: 'draw',
                    label: 'Draw (E)',
                    icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg>',
                },
                {
                    id: 'hline',
                    label: 'Horizontal Line (R)',
                    icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="12" x2="21" y2="12"/><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/></svg>',
                },
                {
                    id: 'trend',
                    label: 'Trend Line (T)',
                    icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="19" x2="20" y2="5"/><circle cx="4" cy="19" r="2" fill="currentColor" stroke="none"/><circle cx="20" cy="5" r="2" fill="currentColor" stroke="none"/></svg>',
                },
                {
                    id: 'box',
                    label: 'Box (Y)',
                    icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="14" rx="1"/></svg>',
                },
                {
                    id: 'text',
                    label: 'Text (U)',
                    icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/></svg>',
                },
            ];
            for (const item of toolItems) {
                const btn = document.createElement('button');
                btn.className = 'chart-context-item';
                btn.innerHTML = `${item.icon}<span>${item.label}</span>`;
                btn.addEventListener('click', () => {
                    closeChartContextMenu();
                    setTool(item.id);
                });
                menu.appendChild(btn);
            }

            const strokes = sym ? (state.drawingsCache.get(sym) || []) : [];
            const redo = sym ? (state.redoCache.get(sym) || []) : [];

            if (strokes.length > 0 || !drawingsVisible) {
                const eyeBtn = document.createElement('button');
                eyeBtn.className = 'chart-context-item';
                const slash = drawingsVisible ? '' : '<line x1="3" y1="3" x2="21" y2="21"/>';
                eyeBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>${slash}</svg><span>${drawingsVisible ? 'Hide Drawings' : 'Show Drawings'}</span>`;
                eyeBtn.addEventListener('click', () => {
                    closeChartContextMenu();
                    toggleDrawingsVisibility();
                });
                menu.appendChild(eyeBtn);
            }

            if (strokes.length > 0) {
                const undoBtn = document.createElement('button');
                undoBtn.className = 'chart-context-item';
                undoBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11"/></svg><span>Undo (Ctrl+Z)</span>';
                undoBtn.addEventListener('click', () => {
                    closeChartContextMenu();
                    undoDrawing();
                });
                menu.appendChild(undoBtn);
            }

            if (redo.length > 0) {
                const redoBtn = document.createElement('button');
                redoBtn.className = 'chart-context-item';
                redoBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 14 5-5-5-5"/><path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5v0A5.5 5.5 0 0 0 9.5 20H13"/></svg><span>Redo (Ctrl+Y)</span>';
                redoBtn.addEventListener('click', () => {
                    closeChartContextMenu();
                    redoDrawing();
                });
                menu.appendChild(redoBtn);
            }

            if (strokes.length > 0 || redo.length > 0) {
                const clearDrawBtn = document.createElement('button');
                clearDrawBtn.className = 'chart-context-item';
                clearDrawBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg><span>Clear Drawings</span>';
                clearDrawBtn.addEventListener('click', () => {
                    closeChartContextMenu();
                    clearCurrentDrawings();
                });
                menu.appendChild(clearDrawBtn);
            }

        }

        document.body.appendChild(menu);
        const maxLeft = window.innerWidth - menu.offsetWidth - 6;
        const maxTop = window.innerHeight - menu.offsetHeight - 6;
        menu.style.left = `${Math.max(6, Math.min(e.clientX, maxLeft))}px`;
        menu.style.top = `${Math.max(6, Math.min(e.clientY, maxTop))}px`;
        chartContextMenu = menu;
    });
}

function undoDrawing() {
    const sym = state.activeSymbol;
    if (!sym) return;
    const strokes = state.drawingsCache.get(sym) || [];
    if (strokes.length === 0) return;
    const popped = strokes.pop();
    const redo = state.redoCache.get(sym) || [];
    redo.push(popped);
    state.drawingsCache.set(sym, strokes);
    state.redoCache.set(sym, redo);
    renderDrawings();
    saveDrawings(sym, strokes);
}

function redoDrawing() {
    const sym = state.activeSymbol;
    if (!sym) return;
    const redo = state.redoCache.get(sym) || [];
    if (redo.length === 0) return;
    const restored = redo.pop();
    const strokes = state.drawingsCache.get(sym) || [];
    strokes.push(restored);
    state.drawingsCache.set(sym, strokes);
    state.redoCache.set(sym, redo);
    renderDrawings();
    saveDrawings(sym, strokes);
}

function resolveHoverTime(param) {
    if (typeof param.time === 'number') return param.time;
    if (!hasChartData || chartTimeMeta.lastIndex < 0) return null;
    const logical = param.logical ?? chart.timeScale().coordinateToLogical(param.point.x);
    if (logical === null || logical === undefined || Number.isNaN(logical)) return null;
    const idx = Math.round(logical);
    if (idx > chartTimeMeta.lastIndex) {
        return chartTimeMeta.lastTime + (idx - chartTimeMeta.lastIndex) * chartTimeMeta.stepSeconds;
    }
    if (idx < 0) {
        return chartTimeMeta.firstTime + idx * chartTimeMeta.stepSeconds;
    }
    return null;
}

function timestampToLogical(t) {
    if (typeof t !== 'number' || !hasChartData || chartTimeMeta.lastIndex < 0) return null;
    const bars = chartTimeMeta.bars;
    if (t <= chartTimeMeta.firstTime) {
        return (t - chartTimeMeta.firstTime) / chartTimeMeta.stepSeconds;
    }
    if (t >= chartTimeMeta.lastTime) {
        return chartTimeMeta.lastIndex + (t - chartTimeMeta.lastTime) / chartTimeMeta.stepSeconds;
    }
    let lo = 0;
    let hi = bars.length - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const bt = bars[mid].time;
        if (bt === t) return mid;
        if (bt < t) lo = mid + 1;
        else hi = mid - 1;
    }
    // lo is first bar > t, hi is last bar < t
    if (hi >= 0 && lo < bars.length) {
        const span = bars[lo].time - bars[hi].time;
        if (span > 0) {
            return hi + (t - bars[hi].time) / span;
        }
        return hi;
    }
    return lo;
}

function updateCandleHlPill(barIdx) {
    if (!el.hdrCandleHl) return;
    const stat = (barIdx != null && barIdx >= 0 && barIdx < volumeBarStats.length) ? volumeBarStats[barIdx] : null;
    if (!stat || !Number.isFinite(stat.high) || !Number.isFinite(stat.low)) {
        el.hdrCandleHl.classList.add('hidden');
        return;
    }
    el.hdrCandleHl.innerHTML = `<span class="hl-lbl">L</span> ${stat.low.toFixed(2)}<span class="hl-sep">·</span><span class="hl-lbl">H</span> ${stat.high.toFixed(2)}`;
    el.hdrCandleHl.classList.remove('hidden');
}

chart.subscribeCrosshairMove((param) => {
    if (!param || !param.point) {
        el.hoverTimePill.classList.add('hidden');
        volumeChart.clearCrosshairPosition();
        updateVolumeStats(volumeBarStats.length - 1);
        updateCandleHlPill(-1);
        return;
    }
    const hoverTime = resolveHoverTime(param);
    if (!hoverTime) {
        el.hoverTimePill.classList.add('hidden');
        volumeChart.clearCrosshairPosition();
        updateVolumeStats(volumeBarStats.length - 1);
        updateCandleHlPill(-1);
        return;
    }
    const barIdx = volumeBarIndexByTime.get(hoverTime);
    updateVolumeStats(barIdx != null ? barIdx : volumeBarStats.length - 1);
    updateCandleHlPill(barIdx);
    volumeChart.setCrosshairPosition(0, hoverTime, volumeSeries);
    const d = new Date(hoverTime * 1000);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    el.hoverTimePill.innerHTML = `<span class="hover-date">${yyyy}-${mm}-${dd}</span><span class="hover-sep">|</span><span class="hover-time">${hh}:${min}</span>`;
    el.hoverTimePill.style.left = `${param.point.x}px`;
    el.hoverTimePill.style.bottom = `${(el.volumeContainer && el.volumeContainer.clientHeight) || chart.timeScale().height() || 26}px`;
    el.hoverTimePill.classList.remove('hidden');
});

// --- Helpers ---
function getActiveRows() {
    if (state.activeTab === 'watchlist') return state.watchlistRows;
    if (state.activeTab === 'all-stocks') return state.allStocksRows;
    if (state.activeTab === 'indices-sectors') return state.indicesSectorsRows;
    return state.screenerRows;
}

function getTabSymbol(tab) {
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

function formatPct(val) {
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
async function loadScreener(refreshActive = false) {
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

async function loadWatchlist(refreshActive = false) {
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

async function loadAllStocks(refreshActive = false) {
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

function getCacheForTimeframe(tf) {
    if (tf === 'D' || tf === 'W' || tf === 'M') return state.dailyChartCache;
    if (tf === '15m') return state.chart15mCache;
    if (tf === '1m') return state.chart1mCache;
    return state.chartCache;
}

function getFetchEndpoint(symbol, tf) {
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

function getCustomChartPayload(symbol) {
    const baseSym = symbol === '?JJ' ? 'JJ' : (symbol === '?JJDV' ? 'JJDV' : null);
    if (!baseSym || !indicesSectorsRawData) return null;
    const rawBars = baseSym === 'JJ'
        ? getActiveJjBars()
        : (indicesSectorsRawData[jjdvUse20d ? 'JJDV20' : 'JJDV'] || []);
    const wick = customWickScale[baseSym] ?? (baseSym === 'JJ' ? 0.1 : 0.2);
    const dailyBars = scaleCustomWicks(rawBars, wick);
    const bars = (state.timeframe === 'W' || state.timeframe === 'M')
        ? aggregateDailyBars(dailyBars, state.timeframe)
        : dailyBars;
    const name = baseSym === 'JJ' ? 'Equal-Weight (All US)' : 'Dollar-Vol (All US)';
    return { symbol, name, bars };
}

async function fetchChartData(symbol, signal, { prefetch = false } = {}) {
    if (symbol === '?JJ' || symbol === '?JJDV') {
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
        && indicesSectorsRawData
        && Array.isArray(indicesSectorsRawData[symbol])
        && indicesSectorsRawData[symbol].length > 0) {
        const dailyBars = indicesSectorsRawData[symbol];
        const bars = (tf === 'W' || tf === 'M') ? aggregateDailyBars(dailyBars, tf) : dailyBars;
        const meta = [...MARKET_INDICES, ...MARKET_SECTORS].find(m => m.symbol === symbol);
        return { symbol, name: meta?.name || symbol, bars };
    }

    if (!prefetch) {
        const updateTfWaitText = () => {
            const waitMs = lastSyncStatus?.nextCallAtEpochMs ? (lastSyncStatus.nextCallAtEpochMs - Date.now()) : 0;
            if (waitMs > 500) {
                setHeaderFetchStatus(`Fetching ${symbol} (${Math.ceil(waitMs / 1000)}s)...`, 'fetching');
            } else {
                setHeaderFetchStatus(`Fetching ${symbol}...`, 'fetching');
            }
        };
        updateTfWaitText();
        stopFetchWaitTimer();
        fetchWaitTimer = setInterval(updateTfWaitText, 500);
        try {
            const res = await fetch(getFetchEndpoint(symbol, tf), {
                method: 'POST',
                signal,
            });
            stopFetchWaitTimer();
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
            if (err.name === 'AbortError') {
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

function prefetchNeighbors(index) {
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

// --- Rendering ---
let dragSourceIndex = null;
let dragSectionId = null;
const WATCHLIST_COLORS = ['amber', 'green', 'blue', 'red', 'none'];
let activeColorPopover = null;

function normalizeWatchlistSections(list) {
    if (!Array.isArray(list)) return [];
    return list.map(s => ({
        id: String(s.id || ('sec_' + Math.random().toString(36).slice(2, 8))),
        title: String(s.title || 'Section'),
        collapsed: Boolean(s.collapsed),
        index: Math.max(0, Number(s.index) || 0),
    })).sort((a, b) => a.index - b.index);
}

function persistWatchlistSections() {
    localStorage.setItem('cr_watchlist_sections', JSON.stringify(state.watchlistSections));
    fetch('/api/watchlist/sections', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state.watchlistSections),
    }).catch(console.error);
}

async function loadWatchlistSections() {
    try {
        const res = await fetch('/api/watchlist/sections');
        if (res.ok) {
            const serverSections = normalizeWatchlistSections(await res.json());
            if (serverSections.length > 0) {
                state.watchlistSections = serverSections;
                localStorage.setItem('cr_watchlist_sections', JSON.stringify(serverSections));
                return;
            }
        }
    } catch (err) {
        console.error('Failed to load watchlist sections from server', err);
    }

    try {
        const raw = localStorage.getItem('cr_watchlist_sections');
        const parsed = raw ? JSON.parse(raw) : [];
        state.watchlistSections = normalizeWatchlistSections(parsed);
        if (state.watchlistSections.length > 0) {
            persistWatchlistSections();
        }
    } catch {
        state.watchlistSections = [];
    }
}

function saveWatchlistSections() {
    const maxIdx = state.watchlistRows.length;
    state.watchlistSections.forEach(s => {
        s.index = Math.max(0, Math.min(maxIdx, s.index));
    });
    state.watchlistSections.sort((a, b) => a.index - b.index);
    persistWatchlistSections();
}

function getSectionForRow(idx) {
    let found = null;
    for (const s of state.watchlistSections) {
        if (s.index <= idx) found = s;
        else break;
    }
    return found;
}

function isWatchlistRowHidden(idx) {
    if (state.activeTab !== 'watchlist') return false;
    const sec = getSectionForRow(idx);
    return Boolean(sec && sec.collapsed);
}

function getSectionRange(sec) {
    const pos = state.watchlistSections.indexOf(sec);
    const next = pos >= 0 && pos + 1 < state.watchlistSections.length
        ? state.watchlistSections[pos + 1]
        : null;
    const start = sec.index;
    const end = next ? next.index : state.watchlistRows.length;
    return { start, end };
}

function insertSectionAt(idx) {
    const num = state.watchlistSections.length + 1;
    state.watchlistSections.push({
        id: 'sec_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        title: `Section ${num}`,
        collapsed: false,
        index: idx,
    });
    saveWatchlistSections();
    renderList();
}

function buildWatchlistItems() {
    const items = [];
    for (let i = 0; i <= state.watchlistRows.length; i++) {
        for (const sec of state.watchlistSections) {
            if (sec.index === i) {
                items.push({ type: 'section', sec });
            }
        }
        if (i < state.watchlistRows.length) {
            items.push({ type: 'row', row: state.watchlistRows[i], rowIdx: i });
        }
    }
    return items;
}

function commitWatchlistItems(items, movedRowsToSelect) {
    const newRows = [];
    const newSections = [];
    for (const item of items) {
        if (item.type === 'section') {
            item.sec.index = newRows.length;
            newSections.push(item.sec);
        } else {
            newRows.push(item.row);
        }
    }
    state.watchlistRows = newRows;
    state.watchlistSections = newSections;
    persistWatchlistSections();

    if (movedRowsToSelect && movedRowsToSelect.length > 0) {
        state.multiSelectedIndices.clear();
        for (const r of movedRowsToSelect) {
            const ni = state.watchlistRows.indexOf(r);
            if (ni >= 0) state.multiSelectedIndices.add(ni);
        }
        const firstIdx = state.watchlistRows.indexOf(movedRowsToSelect[0]);
        if (firstIdx >= 0) state.lastClickedWatchlistIndex = firstIdx;
    }

    state.selectedIndex = state.watchlistRows.findIndex(r => r.symbol === state.activeSymbol);
    renderList();
    fetch('/api/watchlist/reorder', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state.watchlistRows.map(r => r.symbol)),
    }).catch(console.error);
}

function moveSectionToTarget(sectionId, targetType, targetKey, placeAfter) {
    const items = buildWatchlistItems();
    const startItemIdx = items.findIndex(it => it.type === 'section' && it.sec.id === sectionId);
    if (startItemIdx < 0) return;

    let endItemIdx = startItemIdx + 1;
    while (endItemIdx < items.length && items[endItemIdx].type !== 'section') {
        endItemIdx++;
    }
    if (targetType === 'section' && targetKey === sectionId) return;
    if (targetType === 'row') {
        const rawRowIdx = items.findIndex(it => it.type === 'row' && it.rowIdx === targetKey);
        if (rawRowIdx >= startItemIdx && rawRowIdx < endItemIdx) return;
    }
    const block = items.slice(startItemIdx, endItemIdx);
    const remaining = [...items.slice(0, startItemIdx), ...items.slice(endItemIdx)];

    let insertItemIdx = remaining.length;
    if (targetType === 'section') {
        const tIdx = remaining.findIndex(it => it.type === 'section' && it.sec.id === targetKey);
        if (tIdx >= 0) {
            if (!placeAfter) {
                insertItemIdx = tIdx;
            } else {
                let tEnd = tIdx + 1;
                while (tEnd < remaining.length && remaining[tEnd].type !== 'section') {
                    tEnd++;
                }
                insertItemIdx = tEnd;
            }
        }
    } else if (targetType === 'row') {
        const tIdx = remaining.findIndex(it => it.type === 'row' && it.rowIdx === targetKey);
        if (tIdx >= 0) {
            insertItemIdx = placeAfter ? tIdx + 1 : tIdx;
        }
    }

    remaining.splice(insertItemIdx, 0, ...block);
    commitWatchlistItems(remaining, null);
}

function moveWatchlistRowsToTarget(targetType, targetKey, placeAfter) {
    if (dragSourceIndex === null) return;
    const indices = (state.multiSelectedIndices.size > 1 && state.multiSelectedIndices.has(dragSourceIndex))
        ? [...state.multiSelectedIndices].sort((a, b) => a - b)
        : [dragSourceIndex];
    const indexSet = new Set(indices);
    const movedRows = indices.map(i => state.watchlistRows[i]).filter(Boolean);
    if (movedRows.length === 0) return;

    const items = buildWatchlistItems();
    const remaining = items.filter(it => !(it.type === 'row' && indexSet.has(it.rowIdx)));
    const movedItems = movedRows.map(row => ({ type: 'row', row }));

    let insertItemIdx = remaining.length;
    let rawInsertIdx = -1;
    if (targetType === 'section') {
        const tIdx = items.findIndex(it => it.type === 'section' && it.sec.id === targetKey);
        if (tIdx >= 0) {
            rawInsertIdx = placeAfter ? tIdx + 1 : tIdx;
        }
    } else if (targetType === 'row') {
        const tIdx = items.findIndex(it => it.type === 'row' && it.rowIdx === targetKey);
        if (tIdx >= 0) {
            rawInsertIdx = placeAfter ? tIdx + 1 : tIdx;
        }
    }
    if (rawInsertIdx >= 0) {
        let removedBefore = 0;
        for (let i = 0; i < rawInsertIdx; i++) {
            if (items[i].type === 'row' && indexSet.has(items[i].rowIdx)) removedBefore++;
        }
        insertItemIdx = rawInsertIdx - removedBefore;
    }

    dragSourceIndex = null;
    remaining.splice(insertItemIdx, 0, ...movedItems);
    commitWatchlistItems(remaining, movedRows);
}

function closeColorPopover() {
    if (activeColorPopover) {
        activeColorPopover.remove();
        activeColorPopover = null;
    }
}

document.addEventListener('click', closeColorPopover);
document.addEventListener('contextmenu', closeColorPopover);

const VALID_SAVED_COLORS = new Set(['amber', 'green', 'blue', 'red']);
const IS_COLORS_STORAGE_KEY = 'cr_is_colors';
const IS_LAST_COLOR_STORAGE_KEY = 'cr_last_is_color';

function loadIndicesSectorsColors() {
    try {
        const raw = localStorage.getItem(IS_COLORS_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

function saveIndicesSectorsColors() {
    const map = {};
    for (const r of state.indicesSectorsRows) {
        if (r.color && VALID_SAVED_COLORS.has(r.color)) {
            map[r.symbol] = r.color;
        }
    }
    localStorage.setItem(IS_COLORS_STORAGE_KEY, JSON.stringify(map));
}

function getLastIndicesSectorsColor() {
    const saved = localStorage.getItem(IS_LAST_COLOR_STORAGE_KEY);
    return VALID_SAVED_COLORS.has(saved) ? saved : 'amber';
}

function saveLastIndicesSectorsColor(color) {
    if (VALID_SAVED_COLORS.has(color)) {
        localStorage.setItem(IS_LAST_COLOR_STORAGE_KEY, color);
    }
}

function getLastWatchlistColor() {
    const saved = localStorage.getItem('cr_last_watchlist_color');
    return VALID_SAVED_COLORS.has(saved) ? saved : 'amber';
}

function saveLastWatchlistColor(color) {
    if (VALID_SAVED_COLORS.has(color)) {
        localStorage.setItem('cr_last_watchlist_color', color);
    }
}

function updateMultiSelectedDom() {
    el.tickerList.querySelectorAll('.ticker-row').forEach(r => {
        const i = Number(r.dataset.index);
        r.classList.toggle('multi-selected', state.activeTab === 'watchlist' && state.multiSelectedIndices.has(i) && i !== state.selectedIndex);
    });
}

function setRowColor(row, newColor, squareEl, forceExact) {
    const targetColor = !forceExact && row.color === newColor ? null : newColor;
    row.color = targetColor;
    if (squareEl) {
        squareEl.className = 'row-square' + (targetColor ? ` c-${targetColor}` : '');
    }
    if (state.activeTab === 'indices-sectors') {
        saveIndicesSectorsColors();
        return;
    }
    fetch(`/api/watchlist/${encodeURIComponent(row.symbol)}/color`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ color: targetColor || '' }),
    }).catch(console.error);
}

function applyColorToSelection(color, fallbackRow, fallbackSquareEl) {
    if (color) {
        if (state.activeTab === 'indices-sectors') {
            saveLastIndicesSectorsColor(color);
        } else {
            saveLastWatchlistColor(color);
        }
    }
    if (state.activeTab === 'watchlist' && state.multiSelectedIndices.size > 1) {
        const sorted = [...state.multiSelectedIndices].sort((a, b) => a - b);
        const firstRow = state.watchlistRows[sorted[0]];
        const allSame = sorted.every(i => state.watchlistRows[i]?.color === color);
        const targetColor = color === null ? null : (allSame ? null : color);
        for (const i of sorted) {
            const r = state.watchlistRows[i];
            if (!r) continue;
            const domRow = el.tickerList.querySelector(`.ticker-row[data-index="${i}"]`);
            const sq = domRow ? domRow.querySelector('.row-square') : null;
            setRowColor(r, targetColor, sq, true);
        }
        return;
    }
    setRowColor(fallbackRow, color, fallbackSquareEl, false);
}

function openColorPopover(anchorEl, row, squareEl) {
    closeColorPopover();
    const pop = document.createElement('div');
    pop.className = 'color-popover';
    const rect = anchorEl.getBoundingClientRect();
    pop.style.top = `${rect.bottom + 4}px`;
    pop.style.left = `${rect.left}px`;

    for (const c of WATCHLIST_COLORS) {
        const sw = document.createElement('span');
        sw.className = `color-swatch c-${c}`;
        sw.title = c === 'none' ? 'Clear color' : c;
        sw.addEventListener('click', (e) => {
            e.stopPropagation();
            const newColor = c === 'none' ? null : c;
            closeColorPopover();
            applyColorToSelection(newColor, row, squareEl);
        });
        pop.appendChild(sw);
    }
    document.body.appendChild(pop);
    const belowPos = rect.bottom + 4;
    const abovePos = rect.top - pop.offsetHeight - 4;
    pop.style.top = `${belowPos + pop.offsetHeight <= window.innerHeight - 4 ? belowPos : Math.max(4, abovePos)}px`;
    pop.style.left = `${rect.left}px`;
    activeColorPopover = pop;
}

let sectionInsertArrow = null;
let activeInsertZone = null;
let activeInsertIdx = null;

function ensureSectionInsertArrow() {
    if (!sectionInsertArrow) {
        sectionInsertArrow = document.createElement('div');
        sectionInsertArrow.className = 'section-insert-arrow hidden';
        sectionInsertArrow.textContent = '▶';
        sectionInsertArrow.title = 'Click to add section';
        sectionInsertArrow.addEventListener('click', (e) => {
            e.stopPropagation();
            if (activeInsertIdx !== null) {
                const idx = activeInsertIdx;
                hideSectionInsertArrow();
                insertSectionAt(idx);
            }
        });
        document.body.appendChild(sectionInsertArrow);
    }
}

function showSectionInsertArrow(zoneEl, insertIdx) {
    ensureSectionInsertArrow();
    if (activeInsertZone && activeInsertZone !== zoneEl) {
        activeInsertZone.classList.remove('active');
    }
    activeInsertZone = zoneEl;
    activeInsertIdx = insertIdx;
    zoneEl.classList.add('active');

    const zRect = zoneEl.getBoundingClientRect();
    const listRect = el.tickerList.getBoundingClientRect();
    sectionInsertArrow.style.left = `${Math.max(4, listRect.left - 20)}px`;
    sectionInsertArrow.style.top = `${zRect.top + zRect.height / 2}px`;
    sectionInsertArrow.classList.remove('hidden');
}

function hideSectionInsertArrow() {
    if (activeInsertZone) {
        activeInsertZone.classList.remove('active');
        activeInsertZone = null;
    }
    activeInsertIdx = null;
    if (sectionInsertArrow) {
        sectionInsertArrow.classList.add('hidden');
    }
}

document.addEventListener('mousemove', (e) => {
    if (state.activeTab !== 'watchlist') {
        hideSectionInsertArrow();
        return;
    }
    const listRect = el.tickerList.getBoundingClientRect();
    if (e.clientX < listRect.left - 24 || e.clientX > listRect.left + 6
        || e.clientY < listRect.top || e.clientY > listRect.bottom) {
        hideSectionInsertArrow();
        return;
    }
    const zones = el.tickerList.querySelectorAll('.section-insert-zone');
    let bestZone = null;
    let bestDist = 14;
    for (const z of zones) {
        const r = z.getBoundingClientRect();
        const d = Math.abs(r.top + r.height / 2 - e.clientY);
        if (d < bestDist) {
            bestDist = d;
            bestZone = z;
        }
    }
    if (bestZone) {
        showSectionInsertArrow(bestZone, Number(bestZone.dataset.insertIdx));
    } else {
        hideSectionInsertArrow();
    }
});

function createInsertZone(insertIdx) {
    const zone = document.createElement('div');
    zone.className = 'section-insert-zone';
    zone.dataset.insertIdx = String(insertIdx);
    return zone;
}

function createSectionEl(sec) {
    const header = document.createElement('div');
    header.className = 'watchlist-section';
    header.dataset.sectionId = sec.id;
    header.draggable = true;

    const chev = document.createElement('button');
    chev.type = 'button';
    chev.className = 'section-chevron';
    chev.innerHTML = sec.collapsed
        ? '<svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor"><polygon points="3,1.5 7.5,5 3,8.5"/></svg>'
        : '<svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor"><polygon points="1.5,3 8.5,3 5,7.5"/></svg>';
    chev.title = sec.collapsed ? 'Expand section' : 'Collapse section';
    chev.setAttribute('aria-label', sec.collapsed ? 'Expand section' : 'Collapse section');
    chev.addEventListener('click', (e) => {
        e.stopPropagation();
        sec.collapsed = !sec.collapsed;
        saveWatchlistSections();
        renderList();
    });

    const title = document.createElement('span');
    title.className = 'section-title';
    title.textContent = sec.title;
    title.title = 'Click to rename';
    title.addEventListener('click', (e) => {
        e.stopPropagation();
        header.draggable = false;
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'section-title-input';
        input.value = sec.title;
        let finished = false;
        const finish = (save) => {
            if (finished) return;
            finished = true;
            if (save) {
                const next = input.value.trim();
                if (next) {
                    sec.title = next;
                    saveWatchlistSections();
                }
            }
            header.draggable = true;
            renderList();
        };
        input.addEventListener('click', (ev) => ev.stopPropagation());
        input.addEventListener('mousedown', (ev) => ev.stopPropagation());
        input.addEventListener('keydown', (ev) => {
            ev.stopPropagation();
            if (ev.key === 'Enter') {
                ev.preventDefault();
                finish(true);
            } else if (ev.key === 'Escape') {
                ev.preventDefault();
                finish(false);
            }
        });
        input.addEventListener('blur', () => finish(true));
        title.replaceWith(input);
        input.focus();
        input.select();
    });

    const del = document.createElement('button');
    del.className = 'section-delete';
    del.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
    del.setAttribute('aria-label', 'Remove section');
    del.title = 'Remove section (keeps stocks)';
    del.addEventListener('click', (e) => {
        e.stopPropagation();
        state.watchlistSections = state.watchlistSections.filter(s => s.id !== sec.id);
        saveWatchlistSections();
        renderList();
    });

    header.addEventListener('dragstart', (e) => {
        dragSectionId = sec.id;
        dragSourceIndex = null;
        header.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
    });
    header.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
        const rect = header.getBoundingClientRect();
        const after = e.clientY > rect.top + rect.height / 2;
        setWatchlistDragIndicator(header, after);
    });
    header.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const rect = header.getBoundingClientRect();
        const after = e.clientY > rect.top + rect.height / 2;
        clearWatchlistDragIndicators();
        if (dragSectionId) {
            const id = dragSectionId;
            dragSectionId = null;
            if (id === sec.id) return;
            moveSectionToTarget(id, 'section', sec.id, after);
            return;
        }
        if (dragSourceIndex !== null) {
            moveWatchlistRowsToTarget('section', sec.id, after);
        }
    });
    header.addEventListener('dragend', () => {
        dragSectionId = null;
        header.classList.remove('dragging');
        clearWatchlistDragIndicators();
    });

    header.append(chev, title, del);
    return header;
}

function renderList() {
    closeColorPopover();
    hideSectionInsertArrow();
    const rows = getActiveRows();
    const frag = document.createDocumentFragment();
    const isWatchlist = state.activeTab === 'watchlist';
    const isIndicesSectors = state.activeTab === 'indices-sectors';
    if (isWatchlist) {
        saveWatchlistSections();
    }

    rows.forEach((row, idx) => {
        if (state.activeTab === 'indices-sectors') {
            if (idx === 0 || idx === CUSTOM_INDICES.length || idx === CUSTOM_INDICES.length + MARKET_INDICES.length) {
                const hdr = document.createElement('div');
                hdr.className = 'list-group-header';
                hdr.textContent = idx === 0 ? 'Custom' : (idx === CUSTOM_INDICES.length ? 'Indices' : 'Sectors');
                frag.appendChild(hdr);
            }
        }
        if (isWatchlist) {
            const sectionsHere = state.watchlistSections.filter(s => s.index === idx);
            for (const sec of sectionsHere) {
                frag.appendChild(createSectionEl(sec));
            }
            if (isWatchlistRowHidden(idx)) {
                return;
            }
            if (sectionsHere.length === 0) {
                frag.appendChild(createInsertZone(idx));
            }
        }

        const div = document.createElement('div');
        const isMulti = isWatchlist && state.multiSelectedIndices.has(idx) && idx !== state.selectedIndex;
        div.className = 'ticker-row' + ((isWatchlist || isIndicesSectors) ? ' watchlist-row' : '') + (idx === state.selectedIndex ? ' selected' : '') + (isMulti ? ' multi-selected' : '');
        div.dataset.index = idx;

        const symWrap = document.createElement('div');
        symWrap.className = 'row-sym-wrap';

        if (isWatchlist || isIndicesSectors) {
            const sq = document.createElement('span');
            sq.className = 'row-square' + (row.color ? ` c-${row.color}` : '');
            sq.title = 'Left-click: toggle color · Right-click: pick color';
            sq.addEventListener('click', (e) => {
                e.stopPropagation();
                closeColorPopover();
                const fallbackColor = isIndicesSectors ? getLastIndicesSectorsColor() : getLastWatchlistColor();
                const targetColor = row.color ? null : fallbackColor;
                applyColorToSelection(targetColor, row, sq);
            });
            sq.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                e.stopPropagation();
                openColorPopover(sq, row, sq);
            });
            symWrap.appendChild(sq);
        } else {
            const markDot = document.createElement('span');
            markDot.className = 'row-circle' + (row.inWatchlist ? ' marked' : '');
            markDot.title = row.inWatchlist ? 'Remove from watchlist' : 'Add to watchlist';
            markDot.addEventListener('click', (e) => {
                e.stopPropagation();
                toggleWatchlist(row.symbol);
            });
            symWrap.appendChild(markDot);
        }

        const sym = document.createElement('span');
        sym.className = 'row-sym';
        sym.textContent = row.symbol;
        symWrap.appendChild(sym);

        div.appendChild(symWrap);
        if (isWatchlist) {
            div.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                e.stopPropagation();
                closeChartContextMenu();
                closeColorPopover();

                let targetRows;
                if (state.multiSelectedIndices.has(idx) && state.multiSelectedIndices.size > 1) {
                    targetRows = Array.from(state.multiSelectedIndices)
                        .sort((a, b) => a - b)
                        .map(i => rows[i])
                        .filter(Boolean);
                } else {
                    targetRows = [row];
                }
                const syms = targetRows.map(r => r.symbol);

                const menu = document.createElement('div');
                menu.className = 'chart-context-menu';

                const addBtn = document.createElement('button');
                addBtn.className = 'chart-context-item';
                addBtn.textContent = syms.length > 1
                    ? `Add ${syms.length} stocks to Batch Fetch`
                    : `Add ${syms[0]} to Batch Fetch`;
                addBtn.addEventListener('click', () => {
                    closeChartContextMenu();
                    addToBatchFetchQueue(syms);
                });
                menu.appendChild(addBtn);

                const clearColorsBtn = document.createElement('button');
                clearColorsBtn.className = 'chart-context-item';
                clearColorsBtn.textContent = 'Clear All Colors';
                clearColorsBtn.addEventListener('click', () => {
                    closeChartContextMenu();
                    clearAllWatchlistColors();
                });
                menu.appendChild(clearColorsBtn);

                document.body.appendChild(menu);
                const maxLeft = window.innerWidth - menu.offsetWidth - 6;
                const maxTop = window.innerHeight - menu.offsetHeight - 6;
                menu.style.left = `${Math.max(6, Math.min(e.clientX, maxLeft))}px`;
                menu.style.top = `${Math.max(6, Math.min(e.clientY, maxTop))}px`;
                chartContextMenu = menu;
            });
        } else if (isIndicesSectors) {
            div.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                e.stopPropagation();
                closeChartContextMenu();
                closeColorPopover();

                const menu = document.createElement('div');
                menu.className = 'chart-context-menu';

                if (row.color) {
                    const clearOneBtn = document.createElement('button');
                    clearOneBtn.className = 'chart-context-item';
                    clearOneBtn.textContent = 'Clear Color';
                    clearOneBtn.addEventListener('click', () => {
                        closeChartContextMenu();
                        const sq = div.querySelector('.row-square');
                        setRowColor(row, null, sq, true);
                    });
                    menu.appendChild(clearOneBtn);
                }

                const clearAllBtn = document.createElement('button');
                clearAllBtn.className = 'chart-context-item';
                clearAllBtn.textContent = 'Clear All Colors';
                clearAllBtn.addEventListener('click', () => {
                    closeChartContextMenu();
                    clearAllIndicesSectorsColors();
                });
                menu.appendChild(clearAllBtn);

                document.body.appendChild(menu);
                const maxLeft = window.innerWidth - menu.offsetWidth - 6;
                const maxTop = window.innerHeight - menu.offsetHeight - 6;
                menu.style.left = `${Math.max(6, Math.min(e.clientX, maxLeft))}px`;
                menu.style.top = `${Math.max(6, Math.min(e.clientY, maxTop))}px`;
                chartContextMenu = menu;
            });
        }
        div.addEventListener('click', (e) => {
            if (isWatchlist && e.shiftKey && state.lastClickedWatchlistIndex !== null) {
                const anchorIdx = state.lastClickedWatchlistIndex;
                const anchorSec = getSectionForRow(anchorIdx);
                const targetSec = getSectionForRow(idx);
                const sameSection = (anchorSec ? anchorSec.id : null) === (targetSec ? targetSec.id : null);
                if (sameSection) {
                    e.preventDefault();
                    window.getSelection()?.removeAllRanges();
                    state.multiSelectedIndices.clear();
                    const lo = Math.min(anchorIdx, idx);
                    const hi = Math.max(anchorIdx, idx);
                    for (let i = lo; i <= hi; i++) {
                        state.multiSelectedIndices.add(i);
                    }
                    updateMultiSelectedDom();
                    return;
                }
            }
            state.multiSelectedIndices.clear();
            if (isWatchlist) {
                state.multiSelectedIndices.add(idx);
                state.lastClickedWatchlistIndex = idx;
            }
            updateMultiSelectedDom();
            selectIndex(idx);
        });

        if (isWatchlist) {
            div.draggable = true;
            div.addEventListener('dragstart', (e) => {
                dragSourceIndex = idx;
                div.classList.add('dragging');
                e.dataTransfer.effectAllowed = 'move';
            });
            div.addEventListener('dragover', (e) => {
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = 'move';
                const rect = div.getBoundingClientRect();
                const after = e.clientY > rect.top + rect.height / 2;
                setWatchlistDragIndicator(div, after);
            });
            div.addEventListener('drop', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const rect = div.getBoundingClientRect();
                const after = e.clientY > rect.top + rect.height / 2;
                clearWatchlistDragIndicators();
                if (dragSectionId) {
                    const id = dragSectionId;
                    dragSectionId = null;
                    moveSectionToTarget(id, 'row', idx, after);
                    return;
                }
                if (dragSourceIndex === null) return;
                moveWatchlistRowsToTarget('row', idx, after);
            });
            div.addEventListener('dragend', () => {
                dragSourceIndex = null;
                div.classList.remove('dragging');
                clearWatchlistDragIndicators();
            });
        }

        frag.appendChild(div);
    });

    if (isWatchlist) {
        const trailingSections = state.watchlistSections.filter(s => s.index === rows.length);
        for (const sec of trailingSections) {
            frag.appendChild(createSectionEl(sec));
        }
    }

    el.tickerList.replaceChildren(frag);
    updateNavPosition();
}

function clearWatchlistDragIndicators() {
    el.tickerList.querySelectorAll('.drag-over, .drag-over-bottom').forEach(node => {
        node.classList.remove('drag-over', 'drag-over-bottom');
    });
}

function setWatchlistDragIndicator(targetEl, after) {
    clearWatchlistDragIndicators();
    if (!targetEl) return;
    if (!after) {
        targetEl.classList.add('drag-over');
        return;
    }
    let next = targetEl.nextElementSibling;
    while (next && (next.classList.contains('hidden') || (!next.classList.contains('ticker-row') && !next.classList.contains('watchlist-section')))) {
        next = next.nextElementSibling;
    }
    if (next) {
        next.classList.add('drag-over');
    } else {
        targetEl.classList.add('drag-over-bottom');
    }
}

function resolveWatchlistDropTarget(clientY) {
    let lastVisible = null;
    for (const child of el.tickerList.children) {
        if (child.classList.contains('hidden')) continue;
        if (!child.classList.contains('watchlist-section') && !child.classList.contains('ticker-row')) continue;
        const rect = child.getBoundingClientRect();
        if (rect.height === 0) continue;
        lastVisible = child;
        if (clientY <= rect.bottom) {
            const after = clientY > rect.top + rect.height / 2;
            if (child.classList.contains('watchlist-section') && child.dataset.sectionId) {
                return { el: child, targetType: 'section', targetKey: child.dataset.sectionId, placeAfter: after };
            }
            if (child.classList.contains('ticker-row') && child.dataset.index !== undefined) {
                return { el: child, targetType: 'row', targetKey: Number(child.dataset.index), placeAfter: after };
            }
        }
    }
    return { el: lastVisible, targetType: 'end', targetKey: null, placeAfter: true };
}

el.tickerList.addEventListener('dragover', (e) => {
    if (state.activeTab === 'watchlist' && (dragSourceIndex !== null || dragSectionId !== null)) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const target = resolveWatchlistDropTarget(e.clientY);
        setWatchlistDragIndicator(target.el, target.placeAfter);
    }
});

el.tickerList.addEventListener('dragleave', (e) => {
    if (!e.relatedTarget || !el.tickerList.contains(e.relatedTarget)) {
        clearWatchlistDragIndicators();
    }
});

el.tickerList.addEventListener('drop', (e) => {
    if (state.activeTab !== 'watchlist') return;
    clearWatchlistDragIndicators();
    if (dragSectionId !== null) {
        e.preventDefault();
        const id = dragSectionId;
        dragSectionId = null;
        const target = resolveWatchlistDropTarget(e.clientY);
        moveSectionToTarget(id, target.targetType, target.targetKey, target.placeAfter);
        return;
    }
    if (dragSourceIndex === null) return;
    e.preventDefault();
    const target = resolveWatchlistDropTarget(e.clientY);
    moveWatchlistRowsToTarget(target.targetType, target.targetKey, target.placeAfter);
});

function updateNavPosition() {
    const rows = getActiveRows();
    el.navPosition.textContent = rows.length > 0 && state.selectedIndex >= 0
        ? `${state.selectedIndex + 1} / ${rows.length}`
        : '0 / 0';
}

let fetchStatusClearTimer = null;
let fetchWaitTimer = null;
let hasHeaderFetchOverride = false;

function renderHeaderCallTimer() {
    const s = lastSyncStatus;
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

function setHeaderFetchStatus(text, type = '', autoClearMs = 0) {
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

function stopFetchWaitTimer() {
    if (fetchWaitTimer) {
        clearInterval(fetchWaitTimer);
        fetchWaitTimer = null;
    }
}

const EXCHANGE_DISPLAY_MAP = {
    XNAS: 'NASDAQ',
    XNYS: 'NYSE',
    ARCX: 'ARCA',
    XASE: 'AMEX',
    BATS: 'BATS',
};

function formatExchangeLabel(sym, rawExchange) {
    if (sym === '?JJ' || sym === '?JJDV') return 'US 5000';
    const ex = (rawExchange || '').trim().toUpperCase();
    if (!ex) return '';
    return EXCHANGE_DISPLAY_MAP[ex] || ex;
}

function updateHeader(row, data) {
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

const symbolMeasureCtx = document.createElement('canvas').getContext('2d');

function syncSymbolInputWidth() {
    if (!el.hdrSymbolInput) return;
    const text = (el.hdrSymbolInput.value || '').toUpperCase() || 'AA';
    symbolMeasureCtx.font = '700 28px Inter, sans-serif';
    const textW = symbolMeasureCtx.measureText(text).width;
    const trackingW = Math.max(0, text.length - 1) * (28 * 0.06);
    el.hdrSymbolInput.style.width = `${Math.ceil(textW + trackingW + 6)}px`;
}

function openSymbolSearch() {
    if (!el.hdrSymbolInput) return;
    el.hdrSymbol.classList.add('hidden');
    el.hdrSymbolInput.classList.remove('hidden');
    el.hdrSymbolInput.value = state.activeSymbol || '';
    syncSymbolInputWidth();
    el.hdrSymbolInput.focus();
    el.hdrSymbolInput.select();
}

function applyTimeframeUi(tf) {
    if (el.btnTfMonthly) el.btnTfMonthly.classList.toggle('active', tf === 'M');
    if (el.btnTfWeekly) el.btnTfWeekly.classList.toggle('active', tf === 'W');
    if (el.btnTfDaily) el.btnTfDaily.classList.toggle('active', tf === 'D');
    if (el.btnTfHourly) el.btnTfHourly.classList.toggle('active', tf === 'H');
    if (el.btnTf15m) el.btnTf15m.classList.toggle('active', tf === '15m');
    if (el.btnTf1m) el.btnTf1m.classList.toggle('active', tf === '1m');
    updateTimeframeFetchedIndicators();
}

function isCustomIndexSymbol(sym) {
    return sym === '?JJ' || sym === '?JJDV';
}

function isTimeframeFetched(sym, tf) {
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
    if (checkTf === 'D' && indicesSectorsRawData && Array.isArray(indicesSectorsRawData[sym]) && indicesSectorsRawData[sym].length > 0) {
        return true;
    }
    if (checkTf === 'H') {
        const row = state.screenerRows.find(r => r.symbol === sym)
            || state.watchlistRows.find(r => r.symbol === sym);
        return Boolean(row && row.hasHourlyBars);
    }
    return Boolean(state.serverCachedTfs[checkTf] && state.serverCachedTfs[checkTf].has(sym));
}

function updateTimeframeFetchedIndicators() {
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

async function setTimeframe(tf) {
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

async function loadCustomSymbol(symbol) {
    if (!symbol) return;
    if (symbol === '?JJ' || symbol === '?JJDV') {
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
        const waitMs = lastSyncStatus?.nextCallAtEpochMs ? (lastSyncStatus.nextCallAtEpochMs - Date.now()) : 0;
        if (waitMs > 500) {
            const secs = Math.ceil(waitMs / 1000);
            setHeaderFetchStatus(`Fetching ${symbol} (${secs}s)...`, 'fetching');
        } else {
            setHeaderFetchStatus(`Fetching ${symbol}...`, 'fetching');
        }
    };
    updateWaitText();
    stopFetchWaitTimer();
    fetchWaitTimer = setInterval(updateWaitText, 500);

    try {
        const endpoint = getFetchEndpoint(symbol, state.timeframe);
        const res = await fetch(endpoint, {
            method: 'POST',
            signal: controller.signal,
        });
        stopFetchWaitTimer();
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
        if (err.name !== 'AbortError') {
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

async function selectIndex(index) {
    const rows = getActiveRows();
    if (index < 0 || index >= rows.length) return;
    setHeaderFetchStatus('');

    const prevRow = el.tickerList.querySelector('.ticker-row.selected');
    if (prevRow) prevRow.classList.remove('selected');

    state.selectedIndex = index;
    const row = rows[index];
    if ((row.symbol === '?JJ' || row.symbol === '?JJDV') && !['D', 'W', 'M'].includes(state.timeframe)) {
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
        if (err.name !== 'AbortError') {
            console.error(err);
        }
    }
}

function clearChart() {
    if (state.activeFetchController) {
        state.activeFetchController.abort();
        state.activeFetchController = null;
    }
    hasChartData = false;
    chartTimeMeta = computeChartTimeMeta([]);
    state.selectedIndex = -1;
    state.activeSymbol = null;
    persistActiveSymbol(null);
    updateHeader(null);
    ignoreRangeChange = true;
    candleSeries.setData([]);
    if (el.btnChartReset) el.btnChartReset.disabled = true;
    requestAnimationFrame(() => {
        ignoreRangeChange = false;
    });
    renderDrawings();
    if (el.hoverTimePill) el.hoverTimePill.classList.add('hidden');
}

function renderChart(row, data) {
    updateHeader(row, data);
    activeChartMarketCap = data?.marketCap ?? row?.marketCap ?? null;

    const bars = data?.bars || [];
    if (bars.length === 0) {
        hasChartData = false;
        activeChartPrice = null;
        updateSizeCalculator();
        chartTimeMeta = computeChartTimeMeta([]);
        ignoreRangeChange = true;
        candleSeries.setData([]);
        maSeriesList.forEach(({ series }) => series.setData([]));
        lodSegments = [];
        volumeSeries.setData([]);
        volumeAvgSeries.setData([]);
        volumeBarStats = [];
        volumeBarIndexByTime = new Map();
        updateVolumeStats(-1);
        updateCandleHlPill(-1);
        if (el.btnChartReset) el.btnChartReset.disabled = true;
        requestAnimationFrame(() => {
            ignoreRangeChange = false;
        });
        return;
    }

    hasChartData = true;
    activeChartPrice = bars[bars.length - 1].close;
    updateSizeCalculator();
    chartTimeMeta = computeChartTimeMeta(bars);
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
    lodSegments = computeLodSegments(bars);
    renderDrawings();
    volumeSeries.setData(bars.map(b => ({
        time: b.time,
        value: b.volume ?? 0,
        color: b.close >= b.open ? 'rgba(38, 166, 154, 0.75)' : 'rgba(239, 83, 80, 0.75)',
    })));

    const avgLineData = [];
    volumeBarStats = new Array(bars.length);
    volumeBarIndexByTime = new Map();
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
        volumeBarStats[i] = {
            high: b.high,
            low: b.low,
            dollarVol: dv,
            avgDollarVol20: dvSum / count,
            adrPct20: adrSum / count,
            relVol: i > 0 && prevVol > 0 ? vol / prevVol : null,
        };
        volumeBarIndexByTime.set(b.time, i);
    }

    volumeAvgSeries.setData(avgLineData);
    updateVolumeStats(bars.length - 1);
    resetChartView({ preservePushLeft: true, preserveZoom: lockChartZoom });
    requestAnimationFrame(syncOverlayRightOffset);
    loadDrawings(row.symbol);
    updateTimeframeFetchedIndicators();
}

// --- Watchlist Toggle (Instant Optimistic UI) ---
async function toggleWatchlist(symbol) {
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
function closeModuleMenu() {
    if (!el.moduleMenu || !el.moduleSwitcher || !el.btnModuleSwitcher) return;
    el.moduleMenu.classList.add('hidden');
    el.moduleSwitcher.classList.remove('open');
    el.btnModuleSwitcher.setAttribute('aria-expanded', 'false');
}

const MARKET_INDICES = [
    { symbol: 'SPY', name: 'S&P 500 ETF', description: 'Tracks the 500 largest US large-cap companies.' },
    { symbol: 'QQQ', name: 'Nasdaq-100 ETF', description: 'Tracks the 100 largest non-financial Nasdaq companies.' },
    { symbol: 'IWM', name: 'Russell 2000 ETF', description: 'Tracks 2,000 US small-cap companies.' },
];

const MARKET_SECTORS = [
    { symbol: 'XLK', name: 'Information Technology', description: 'Software, hardware, semiconductors, and IT services.' },
    { symbol: 'XLC', name: 'Communication Services', description: 'Telecom carriers, media, entertainment, and interactive media.' },
    { symbol: 'XLV', name: 'Health Care', description: 'Pharmaceuticals, biotechnology, medical devices, and healthcare providers.' },
    { symbol: 'XLY', name: 'Consumer Discretionary', description: 'Non-essential goods and services like autos, retail, travel, and leisure.' },
    { symbol: 'XLP', name: 'Consumer Staples', description: 'Everyday essentials like food, beverages, and household items.' },
    { symbol: 'XLF', name: 'Financials', description: 'Banks, insurance, asset managers, and financial services.' },
    { symbol: 'XLRE', name: 'Real Estate', description: 'Property development, management, and REITs.' },
    { symbol: 'XLE', name: 'Energy', description: 'Oil, gas, fuels, and energy equipment/services.' },
    { symbol: 'XLB', name: 'Materials', description: 'Chemicals, metals, mining, construction materials, and packaging.' },
    { symbol: 'XLU', name: 'Utilities', description: 'Electric, gas, and water providers.' },
    { symbol: 'XLI', name: 'Industrials', description: 'Aerospace, defense, machinery, construction, and transportation.' },
];

const CUSTOM_INDICES = [
    { symbol: 'JJ', isCustom: true, name: 'Equal-Weight (All US)' },
    { symbol: 'JJDV', isCustom: true, name: 'Dollar-Vol (All US)' },
];

const savedIsColors = loadIndicesSectorsColors();
state.indicesSectorsRows = [
    ...CUSTOM_INDICES.map(item => {
        const sym = `?${item.symbol}`;
        const c = savedIsColors[sym];
        return {
            symbol: sym,
            name: item.name,
            exchange: 'US 5000',
            type: 'IDX',
            close: 0,
            avgDollarVol20: 0,
            adrPct20: 0,
            inWatchlist: false,
            color: VALID_SAVED_COLORS.has(c) ? c : null,
        };
    }),
    ...[...MARKET_INDICES, ...MARKET_SECTORS].map(item => {
        const c = savedIsColors[item.symbol];
        return {
            symbol: item.symbol,
            name: item.name,
            exchange: 'ETF',
            type: 'ETF',
            close: 0,
            avgDollarVol20: 0,
            adrPct20: 0,
            inWatchlist: false,
            color: VALID_SAVED_COLORS.has(c) ? c : null,
        };
    }),
];
if (el.indicesSectorsCount) {
    el.indicesSectorsCount.textContent = state.indicesSectorsRows.length;
}

const indicesSectorsChartMap = new Map();
let indicesSectorsRawData = null;
let syncingIsCrosshair = false;
let indicesSectorsSyncCross = localStorage.getItem('cr_is_cross_sync') !== 'false';
let jjCapPct = (() => {
    const raw = localStorage.getItem('cr_is_jj_cap_pct');
    if (raw == null) return 100;
    if (raw === '') return 0;
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : 0;
})();
let jjCapTimer = null;
let jjCapBars = null;
let jjdvUse20d = localStorage.getItem('cr_is_jj_dv20') === 'true';
const loadWickScale = (sym, fallback) => {
    const raw = localStorage.getItem(`cr_is_wick_${sym}`);
    if (raw == null || raw === '') return fallback;
    const num = Number(raw);
    return Number.isFinite(num) && num >= 0 && num <= 5 ? num : fallback;
};
const customWickScale = {
    JJ: loadWickScale('JJ', 0.1),
    JJDV: loadWickScale('JJDV', 0.2),
};
const IS_DAYS_OPTIONS = ['100', '200', '500', 'max'];
let indicesSectorsDays = (() => {
    const raw = localStorage.getItem('cr_is_days');
    if (raw === 'max') return 'max';
    const num = Number(raw);
    return (num === 100 || num === 200 || num === 500) ? num : 200;
})();
const indicesSectorsMaVis = (() => {
    try {
        const raw = JSON.parse(localStorage.getItem('cr_is_ma_vis') || 'null');
        if (raw && typeof raw === 'object') {
            return {
                10: raw[10] !== false,
                20: raw[20] !== false,
                50: raw[50] !== false,
                200: raw[200] !== false,
            };
        }
    } catch {
        // ignore
    }
    return { 10: true, 20: true, 50: true, 200: true };
})();
let indicesSectorsDrawMode = false;
const isDrawingsMap = (() => {
    try {
        const raw = JSON.parse(localStorage.getItem('cr_is_drawings') || '{}');
        return raw && typeof raw === 'object' ? raw : {};
    } catch {
        return {};
    }
})();

function saveIsDrawings() {
    localStorage.setItem('cr_is_drawings', JSON.stringify(isDrawingsMap));
}

function redrawIsCanvas(sym) {
    const entry = indicesSectorsChartMap.get(sym);
    if (!entry || !entry.canvas) return;
    const { canvas, chartEl } = entry;
    const w = chartEl.clientWidth;
    const h = chartEl.clientHeight;
    if (w <= 0 || h <= 0) return;
    if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    const strokes = isDrawingsMap[sym];
    if (!Array.isArray(strokes) || strokes.length === 0) return;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const stroke of strokes) {
        if (!Array.isArray(stroke) || stroke.length === 0) continue;
        ctx.beginPath();
        stroke.forEach((pt, idx) => {
            const x = pt.nx * w;
            const y = pt.ny * h;
            if (idx === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        });
        if (stroke.length === 1) {
            ctx.lineTo(stroke[0].nx * w + 0.5, stroke[0].ny * h + 0.5);
        }
        ctx.stroke();
    }
}

if (el.btnIsDrawToggle) {
    el.btnIsDrawToggle.addEventListener('click', () => {
        indicesSectorsDrawMode = !indicesSectorsDrawMode;
        el.btnIsDrawToggle.classList.toggle('active', indicesSectorsDrawMode);
        if (el.indicesSectorsView) {
            el.indicesSectorsView.classList.toggle('draw-mode', indicesSectorsDrawMode);
        }
    });
}

if (el.btnIsClearDrawings) {
    el.btnIsClearDrawings.addEventListener('click', () => {
        Object.keys(isDrawingsMap).forEach(k => delete isDrawingsMap[k]);
        saveIsDrawings();
        for (const sym of indicesSectorsChartMap.keys()) {
            redrawIsCanvas(sym);
        }
    });
}

function applyIndicesSectorsMaVisibility() {
    const group = document.getElementById('is-ma-toggle-group');
    if (group) {
        group.querySelectorAll('.sent-leg-item').forEach(btn => {
            const p = Number(btn.dataset.ma);
            btn.classList.toggle('active', Boolean(indicesSectorsMaVis[p]));
        });
    }
    for (const entry of indicesSectorsChartMap.values()) {
        if (entry.maSeriesList) {
            entry.maSeriesList.forEach(({ period, series }) => {
                series.applyOptions({ visible: Boolean(indicesSectorsMaVis[period]) });
            });
        }
    }
}

const isMaGroupEl = document.getElementById('is-ma-toggle-group');
if (isMaGroupEl) {
    applyIndicesSectorsMaVisibility();
    isMaGroupEl.querySelectorAll('.sent-leg-item').forEach(btn => {
        btn.addEventListener('click', () => {
            const p = Number(btn.dataset.ma);
            if (![10, 20, 50, 200].includes(p)) return;
            indicesSectorsMaVis[p] = !indicesSectorsMaVis[p];
            localStorage.setItem('cr_is_ma_vis', JSON.stringify(indicesSectorsMaVis));
            applyIndicesSectorsMaVisibility();
        });
    });
}

const btnIsCrossToggle = document.getElementById('btn-is-cross-toggle');
function applyIndicesSectorsCrosshair() {
    if (btnIsCrossToggle) {
        btnIsCrossToggle.classList.toggle('active', indicesSectorsSyncCross);
    }
    if (!indicesSectorsSyncCross) {
        for (const entry of indicesSectorsChartMap.values()) {
            entry.chart.clearCrosshairPosition();
        }
    }
}

if (btnIsCrossToggle) {
    applyIndicesSectorsCrosshair();
    btnIsCrossToggle.addEventListener('click', () => {
        indicesSectorsSyncCross = !indicesSectorsSyncCross;
        localStorage.setItem('cr_is_cross_sync', String(indicesSectorsSyncCross));
        applyIndicesSectorsCrosshair();
    });
}

if (el.isDaysToggle) {
    const syncIsDaysBtns = () => {
        el.isDaysToggle.querySelectorAll('.btn-days-opt').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.days === String(indicesSectorsDays));
        });
    };
    syncIsDaysBtns();
    el.isDaysToggle.querySelectorAll('.btn-days-opt').forEach(btn => {
        btn.addEventListener('click', () => {
            const raw = btn.dataset.days;
            const num = Number(raw);
            indicesSectorsDays = raw === 'max' ? 'max' : (num === 100 || num === 500 ? num : 200);
            localStorage.setItem('cr_is_days', String(indicesSectorsDays));
            syncIsDaysBtns();
            renderIndicesSectorsData();
        });
    });
}

if (el.btnIsRefToggle && el.isRefBox) {
    el.isRefBox.classList.add('collapsed');
    el.btnIsRefToggle.addEventListener('click', () => {
        el.isRefBox.classList.toggle('collapsed');
    });
}

function ensureIndicesSectorsGridBuilt() {
    if (!el.indicesGrid || !el.sectorsGrid || indicesSectorsChartMap.size > 0) return;

    if (el.isRefTbody) {
        const renderRows = (items) => items.map(item =>
            `<tr>` +
            `<td class="is-ref-sym">${item.symbol}</td>` +
            `<td class="is-ref-title">${item.name}</td>` +
            `<td>${item.description}</td>` +
            `</tr>`
        ).join('');
        el.isRefTbody.innerHTML =
            `<tr class="is-ref-group-row"><td colspan="3">Major Market Indices</td></tr>` +
            renderRows(MARKET_INDICES) +
            `<tr class="is-ref-group-row"><td colspan="3">Sectors</td></tr>` +
            renderRows(MARKET_SECTORS);
    }

    const buildGroup = (items, container) => {
        container.innerHTML = '';
        for (const item of items) {
            const card = document.createElement('div');
            card.className = 'is-card';

            const head = document.createElement('div');
            head.className = 'is-card-head';
            head.title = item.isCustom ? `${item.symbol} — ${item.name}` : `Open ${item.symbol} in Charting`;
            head.innerHTML =
                `<span class="is-card-sym">${item.symbol}</span>` +
                `<span class="is-card-name">${item.name}</span>`;
            if (item.isCustom) {
                head.title = `Open ?${item.symbol} in Charting`;
                head.addEventListener('click', (e) => {
                    if (e.target.closest('.is-card-head-tools')) return;
                    setActiveModule('charting');
                    loadCustomSymbol(`?${item.symbol}`);
                });
                const tools = document.createElement('div');
                tools.className = 'is-card-head-tools';

                if (item.symbol === 'JJ') {
                    const capLabel = document.createElement('label');
                    capLabel.className = 'is-wick-label';
                    capLabel.title = 'Cap each stock daily move at ±% (empty or 0 = uncapped)';
                    capLabel.innerHTML = `<span>Cap%</span>`;
                    const capInput = document.createElement('input');
                    capInput.type = 'number';
                    capInput.min = '0';
                    capInput.step = '5';
                    capInput.placeholder = '∞';
                    capInput.value = jjCapPct > 0 ? String(jjCapPct) : '';
                    const applyCapChange = () => {
                        const raw = capInput.value.trim();
                        const val = raw === '' ? 0 : Number(raw);
                        jjCapPct = (Number.isFinite(val) && val > 0) ? val : 0;
                        localStorage.setItem('cr_is_jj_cap_pct', jjCapPct > 0 ? String(jjCapPct) : '');
                        jjCapBars = null;
                        if (jjCapTimer) clearTimeout(jjCapTimer);
                        if (jjCapPct <= 0 || Math.abs(jjCapPct - 50) < 1e-6) {
                            renderIndicesSectorsData();
                            loadCustomIndexMovers();
                            return;
                        }
                        jjCapTimer = setTimeout(async () => {
                            try {
                                const res = await fetch(`/api/custom-indices/jj?capPct=${encodeURIComponent(jjCapPct)}`);
                                if (!res.ok) return;
                                jjCapBars = await res.json();
                                renderIndicesSectorsData();
                                loadCustomIndexMovers();
                            } catch {
                                // ignore
                            }
                        }, 300);
                    };
                    capInput.addEventListener('input', applyCapChange);
                    capLabel.appendChild(capInput);
                    tools.appendChild(capLabel);
                } else {
                    const chkLabel = document.createElement('label');
                    chkLabel.className = 'is-card-chk-label';
                    const chk = document.createElement('input');
                    chk.type = 'checkbox';
                    chkLabel.title = 'Use 20-day avg lagged dollar volume instead of 1-day';
                    chk.checked = jjdvUse20d;
                    chk.addEventListener('change', () => {
                        jjdvUse20d = chk.checked;
                        localStorage.setItem('cr_is_jj_dv20', String(jjdvUse20d));
                        renderIndicesSectorsData();
                        loadCustomIndexMovers();
                    });
                    chkLabel.appendChild(chk);
                    chkLabel.appendChild(document.createTextNode('20d'));
                    tools.appendChild(chkLabel);
                }

                const wickLabel = document.createElement('label');
                wickLabel.className = 'is-wick-label';
                const defaultWick = item.symbol === 'JJ' ? 0.1 : 0.2;
                wickLabel.title = `Wick scaling for ${item.symbol} (0 = no wicks, ${defaultWick} = default, 1 = full raw average)`;
                wickLabel.innerHTML = `<span>Wick</span>`;
                const wickInput = document.createElement('input');
                wickInput.type = 'number';
                wickInput.min = '0';
                wickInput.max = '5';
                wickInput.step = '0.05';
                wickInput.value = String(customWickScale[item.symbol] ?? defaultWick);
                wickInput.addEventListener('input', () => {
                    const val = Number(wickInput.value);
                    if (!Number.isFinite(val) || val < 0) return;
                    customWickScale[item.symbol] = Math.min(5, val);
                    localStorage.setItem(`cr_is_wick_${item.symbol}`, String(customWickScale[item.symbol]));
                    renderIndicesSectorsData();
                });
                wickLabel.appendChild(wickInput);
                tools.appendChild(wickLabel);

                head.appendChild(tools);
            } else {
                head.addEventListener('click', () => {
                    setActiveModule('charting');
                    openSymbolChart(item.symbol);
                });
            }

            const chartEl = document.createElement('div');
            chartEl.className = 'is-card-chart';

            const drawCanvas = document.createElement('canvas');
            drawCanvas.className = 'is-draw-canvas';
            chartEl.appendChild(drawCanvas);

            const hoverDateEl = document.createElement('span');
            hoverDateEl.className = 'is-hover-date hidden';
            chartEl.appendChild(hoverDateEl);

            const daysEl = document.createElement('span');
            daysEl.className = 'is-chart-days hidden';
            chartEl.appendChild(daysEl);

            let activeIsStroke = null;
            drawCanvas.addEventListener('pointerdown', (e) => {
                if (!indicesSectorsDrawMode || e.button !== 0) return;
                e.preventDefault();
                drawCanvas.setPointerCapture(e.pointerId);
                const rect = drawCanvas.getBoundingClientRect();
                if (rect.width <= 0 || rect.height <= 0) return;
                activeIsStroke = [{
                    nx: (e.clientX - rect.left) / rect.width,
                    ny: (e.clientY - rect.top) / rect.height,
                }];
                if (!Array.isArray(isDrawingsMap[item.symbol])) {
                    isDrawingsMap[item.symbol] = [];
                }
                isDrawingsMap[item.symbol].push(activeIsStroke);
                redrawIsCanvas(item.symbol);
            });
            drawCanvas.addEventListener('pointermove', (e) => {
                if (!activeIsStroke) return;
                const rect = drawCanvas.getBoundingClientRect();
                if (rect.width <= 0 || rect.height <= 0) return;
                activeIsStroke.push({
                    nx: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
                    ny: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
                });
                redrawIsCanvas(item.symbol);
            });
            const finishIsStroke = () => {
                if (!activeIsStroke) return;
                activeIsStroke = null;
                saveIsDrawings();
            };
            drawCanvas.addEventListener('pointerup', finishIsStroke);
            drawCanvas.addEventListener('pointercancel', finishIsStroke);

            card.append(head, chartEl);
            container.appendChild(card);

            const miniChart = LightweightCharts.createChart(chartEl, {
                layout: {
                    background: { type: 'solid', color: '#0d1117' },
                    textColor: '#8b949e',
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 10,
                    attributionLogo: false,
                },
                grid: {
                    vertLines: { visible: false },
                    horzLines: { visible: false },
                },
                rightPriceScale: {
                    visible: false,
                    borderVisible: false,
                    scaleMargins: { top: 0.08, bottom: 0.08 },
                },
                leftPriceScale: { visible: false },
                timeScale: {
                    visible: false,
                    borderVisible: false,
                },
                handleScroll: false,
                handleScale: false,
                crosshair: {
                    mode: LightweightCharts.CrosshairMode.Normal,
                    horzLine: { visible: true, labelVisible: false, style: LightweightCharts.LineStyle.Solid },
                    vertLine: { visible: true, labelVisible: false, style: LightweightCharts.LineStyle.Solid },
                },
            });

            const series = miniChart.addCandlestickSeries({
                upColor: '#26a69a',
                downColor: '#ef5350',
                borderVisible: false,
                wickUpColor: '#ffffff',
                wickDownColor: '#ffffff',
                priceLineVisible: false,
                lastValueVisible: false,
            });

            const maSeriesList = MA_CONFIGS.map(cfg => ({
                period: cfg.period,
                series: miniChart.addLineSeries({
                    color: cfg.color,
                    lineWidth: 1,
                    priceLineVisible: false,
                    lastValueVisible: false,
                    crosshairMarkerVisible: false,
                    visible: Boolean(indicesSectorsMaVis[cfg.period]),
                }),
            }));

            const ro = new ResizeObserver(() => {
                miniChart.applyOptions({
                    width: chartEl.clientWidth,
                    height: chartEl.clientHeight,
                });
                redrawIsCanvas(item.symbol);
            });
            ro.observe(chartEl);

            miniChart.subscribeCrosshairMove((param) => {
                if (syncingIsCrosshair) return;
                syncingIsCrosshair = true;
                try {
                    const hasPoint = param && param.point && param.time != null && param.point.x >= 0 && param.point.y >= 0;
                    if (hasPoint) {
                        hoverDateEl.textContent = new Date(Number(param.time) * 1000).toISOString().slice(0, 10);
                        hoverDateEl.classList.remove('hidden');
                        const maxLeft = Math.max(0, chartEl.clientWidth - hoverDateEl.offsetWidth);
                        const left = Math.max(0, Math.min(maxLeft, param.point.x - hoverDateEl.offsetWidth / 2));
                        hoverDateEl.style.left = `${left}px`;
                    } else {
                        hoverDateEl.classList.add('hidden');
                    }

                    for (const [otherSym, other] of indicesSectorsChartMap.entries()) {
                        if (otherSym === item.symbol) continue;
                        if (!hasPoint || !indicesSectorsSyncCross) {
                            other.chart.clearCrosshairPosition();
                            continue;
                        }
                        const bar = other.barByTime?.get(param.time);
                        if (bar) {
                            other.chart.setCrosshairPosition(bar.close, param.time, other.series);
                        } else {
                            other.chart.clearCrosshairPosition();
                        }
                    }
                } finally {
                    syncingIsCrosshair = false;
                }
            });

            indicesSectorsChartMap.set(item.symbol, {
                chart: miniChart,
                series,
                maSeriesList,
                chartEl,
                daysEl,
                canvas: drawCanvas,
                isCustom: Boolean(item.isCustom),
                barByTime: new Map(),
            });
            requestAnimationFrame(() => redrawIsCanvas(item.symbol));
        }
    };

    const customGridEl = document.getElementById('is-grid-custom');
    if (customGridEl) {
        buildGroup(CUSTOM_INDICES, customGridEl);
    }
    buildGroup(MARKET_INDICES, el.indicesGrid);
    buildGroup(MARKET_SECTORS, el.sectorsGrid);
}

function scaleCustomWicks(bars, wickScale) {
    return bars.map(b => {
        const bodyTop = Math.max(b.open, b.close);
        const bodyBot = Math.min(b.open, b.close);
        const high = bodyTop + Math.max(0, b.high - bodyTop) * wickScale;
        const low = Math.max(0.01, bodyBot - Math.max(0, bodyBot - b.low) * wickScale);
        return { time: b.time, open: b.open, high, low, close: b.close, volume: b.volume };
    });
}

function renderIndicesSectorsData() {
    if (!indicesSectorsRawData) return;
    let maxBarsCount = 0;
    for (const [sym, entry] of indicesSectorsChartMap.entries()) {
        let rawBars;
        if (sym === 'JJ') {
            if (jjCapPct > 0 && Math.abs(jjCapPct - 50) >= 1e-6 && Array.isArray(jjCapBars)) {
                rawBars = jjCapBars;
            } else {
                rawBars = indicesSectorsRawData[jjCapPct > 0 && Math.abs(jjCapPct - 50) < 1e-6 ? 'JJ_CAP' : 'JJ'] || [];
            }
        } else if (sym === 'JJDV') {
            rawBars = indicesSectorsRawData[jjdvUse20d ? 'JJDV20' : 'JJDV'] || [];
        } else {
            rawBars = indicesSectorsRawData[sym] || [];
        }
        const allBars = entry.isCustom ? scaleCustomWicks(rawBars, customWickScale[sym] ?? (sym === 'JJ' ? 0.1 : 0.2)) : rawBars;
        if (allBars.length > maxBarsCount) maxBarsCount = allBars.length;
        if (entry.daysEl) {
            if (allBars.length > 0) {
                entry.daysEl.textContent = `${allBars.length}d`;
                entry.daysEl.classList.remove('hidden');
            } else {
                entry.daysEl.textContent = '';
                entry.daysEl.classList.add('hidden');
            }
        }
        const bars = indicesSectorsDays === 'max' ? allBars : allBars.slice(-indicesSectorsDays);
        const minVisibleTime = bars.length > 0 ? bars[0].time : Infinity;
        entry.barByTime = new Map(bars.map(b => [b.time, b]));
        entry.series.setData(bars.map(b => ({
            time: b.time,
            open: b.open,
            high: b.high,
            low: b.low,
            close: b.close,
        })));
        if (entry.maSeriesList) {
            entry.maSeriesList.forEach(({ period, series }) => {
                series.setData(computeSmaData(allBars, period).filter(p => p.time >= minVisibleTime));
            });
        }
        entry.chart.applyOptions({
            width: entry.chartEl.clientWidth,
            height: entry.chartEl.clientHeight,
        });
        if (bars.length > 0) {
            const visibleSpan = indicesSectorsDays === 'max' ? bars.length : indicesSectorsDays;
            entry.chart.timeScale().setVisibleLogicalRange({
                from: bars.length - visibleSpan,
                to: bars.length + 4,
            });
        }
    }
    if (el.isDaysToggle) {
        const maxBtn = el.isDaysToggle.querySelector('.btn-days-opt[data-days="max"]');
        if (maxBtn) {
            maxBtn.textContent = maxBarsCount > 0 ? `Max (${maxBarsCount}d)` : 'Max';
        }
    }
    updateMarketSignal();
}

function formatCompactDv(val) {
    if (!Number.isFinite(val)) return '—';
    if (val >= 1e9) return `$${(val / 1e9).toFixed(1)}B`;
    if (val >= 1e6) return `$${(val / 1e6).toFixed(0)}M`;
    return `$${Math.round(val / 1e3)}K`;
}

function renderCustomMoversPanel(bodyEl, rows, mode) {
    if (!bodyEl) return;
    if (!Array.isArray(rows) || rows.length === 0) {
        bodyEl.innerHTML = '<div class="is-mover-row"><span class="is-mover-meta">No rows</span></div>';
        return;
    }
    bodyEl.innerHTML = '';
    rows.forEach((r, idx) => {
        const rowEl = document.createElement('div');
        rowEl.className = mode === 'jjdv' ? 'is-mover-row is-rank-row' : 'is-mover-row';

        const symEl = document.createElement('span');
        symEl.className = 'is-mover-sym';
        symEl.textContent = r.symbol;
        symEl.title = `${r.symbol} (${r.date}) · Close $${Number(r.close).toFixed(2)}`;
        symEl.addEventListener('click', () => {
            setActiveModule('charting');
            openSymbolChart(r.symbol);
        });

        if (mode === 'jjdv') {
            const dvEl = document.createElement('span');
            dvEl.className = 'is-mover-meta';
            dvEl.style.textAlign = 'right';
            dvEl.textContent = formatCompactDv(r.dollarVolume);

            const shareVal = Number(r.dvSharePct || 0);
            const shareEl = document.createElement('span');
            shareEl.className = 'is-mover-share';
            shareEl.textContent = `${shareVal >= 10 ? shareVal.toFixed(1) : shareVal.toFixed(2)}%`;
            shareEl.title = `${shareVal.toFixed(2)}% of total US stock dollar volume (${jjdvUse20d ? '20d avg' : '1d'})`;

            rowEl.append(symEl, dvEl, shareEl);
        } else {
            const dateEl = document.createElement('span');
            dateEl.className = 'is-mover-meta';
            dateEl.textContent = String(r.date).slice(2);

            const valEl = document.createElement('span');
            valEl.className = 'is-mover-val pos';
            valEl.textContent = `+${Math.round(Number(r.pctMove))}%`;

            rowEl.append(symEl, dateEl, valEl);
        }
        bodyEl.appendChild(rowEl);
    });
}

async function loadCustomIndexMovers() {
    const highTitle = document.getElementById('is-jj-high-title');
    const jjdvTitle = document.getElementById('is-jjdv-movers-title');
    try {
        const res = await fetch(`/api/custom-indices/movers?capPct=${encodeURIComponent(jjCapPct)}&dv20=${jjdvUse20d}`);
        if (!res.ok) return;
        const data = await res.json();
        const jjRows = data.jj || [];
        const jjdvRows = data.jjdv || [];
        if (highTitle) {
            highTitle.textContent = `>500% (${jjRows.length})`;
        }
        if (jjdvTitle) {
            jjdvTitle.textContent = `Top ${jjdvRows.length} Most Liquid`;
        }
        renderCustomMoversPanel(document.getElementById('is-jj-high-body'), jjRows, 'jj');
        renderCustomMoversPanel(document.getElementById('is-jjdv-movers-body'), jjdvRows, 'jjdv');
    } catch {
        // ignore
    }
}

let indicesSectorsFetchPromise = null;

async function ensureIndicesSectorsDataLoaded({ force = false } = {}) {
    if (indicesSectorsRawData && !force) return indicesSectorsRawData;
    if (indicesSectorsFetchPromise && !force) return indicesSectorsFetchPromise;
    indicesSectorsFetchPromise = (async () => {
        try {
            const res = await fetch('/api/indices-sectors/daily');
            if (!res.ok) return null;
            indicesSectorsRawData = await res.json();
            if (jjCapPct > 0 && Math.abs(jjCapPct - 50) >= 1e-6) {
                try {
                    const capRes = await fetch(`/api/custom-indices/jj?capPct=${encodeURIComponent(jjCapPct)}`);
                    if (capRes.ok) jjCapBars = await capRes.json();
                } catch {
                    // ignore
                }
            }
            updateMarketSignal();
            return indicesSectorsRawData;
        } catch {
            return null;
        } finally {
            indicesSectorsFetchPromise = null;
        }
    })();
    return indicesSectorsFetchPromise;
}

async function loadIndicesSectors() {
    const isVisible = el.indicesSectorsView && !el.indicesSectorsView.classList.contains('hidden');
    if (isVisible) {
        ensureIndicesSectorsGridBuilt();
    }
    const data = await ensureIndicesSectorsDataLoaded({ force: isVisible });
    if (!data) return;
    if (isVisible) {
        renderIndicesSectorsData();
        loadCustomIndexMovers();
    }
}

let holidaysYear = new Date().getFullYear();

function fmtIsoDate(y, m, d) {
    return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function nthWeekdayOfMonth(year, monthIdx, weekday, nth) {
    const first = new Date(year, monthIdx, 1).getDay();
    const offset = (weekday - first + 7) % 7;
    return 1 + offset + (nth - 1) * 7;
}

function lastWeekdayOfMonth(year, monthIdx, weekday) {
    const lastDay = new Date(year, monthIdx + 1, 0).getDate();
    const lastWd = new Date(year, monthIdx, lastDay).getDay();
    const offset = (lastWd - weekday + 7) % 7;
    return lastDay - offset;
}

function easterSunday(year) {
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31) - 1;
    const day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(year, month, day);
}

function getUsMarketHolidays(year) {
    const closed = new Map();
    const early = new Map();

    const addObserved = (mIdx, day, name) => {
        const dt = new Date(year, mIdx, day);
        const wd = dt.getDay();
        if (wd === 6) {
            const obs = new Date(year, mIdx, day - 1);
            if (obs.getFullYear() === year) {
                closed.set(fmtIsoDate(year, obs.getMonth(), obs.getDate()), `${name} (Observed)`);
            }
        } else if (wd === 0) {
            const obs = new Date(year, mIdx, day + 1);
            if (obs.getFullYear() === year) {
                closed.set(fmtIsoDate(year, obs.getMonth(), obs.getDate()), `${name} (Observed)`);
            }
        } else {
            closed.set(fmtIsoDate(year, mIdx, day), name);
        }
    };

    addObserved(0, 1, "New Year's Day");
    if (new Date(year + 1, 0, 1).getDay() === 6) {
        closed.set(fmtIsoDate(year, 11, 31), "New Year's Day (Observed)");
    }
    closed.set(fmtIsoDate(year, 0, nthWeekdayOfMonth(year, 0, 1, 3)), 'Martin Luther King Jr. Day');
    closed.set(fmtIsoDate(year, 1, nthWeekdayOfMonth(year, 1, 1, 3)), "Presidents' Day");

    const easter = easterSunday(year);
    const gf = new Date(easter.getFullYear(), easter.getMonth(), easter.getDate() - 2);
    closed.set(fmtIsoDate(year, gf.getMonth(), gf.getDate()), 'Good Friday');

    closed.set(fmtIsoDate(year, 4, lastWeekdayOfMonth(year, 4, 1)), 'Memorial Day');
    if (year >= 2021) {
        addObserved(5, 19, 'Juneteenth');
    }
    addObserved(6, 4, 'Independence Day');
    if (new Date(year, 6, 3).getDay() >= 1 && new Date(year, 6, 3).getDay() <= 4) {
        early.set(fmtIsoDate(year, 6, 3), 'Day Before Independence Day');
    }

    closed.set(fmtIsoDate(year, 8, nthWeekdayOfMonth(year, 8, 1, 1)), 'Labor Day');

    const tDay = nthWeekdayOfMonth(year, 10, 4, 4);
    closed.set(fmtIsoDate(year, 10, tDay), 'Thanksgiving Day');
    early.set(fmtIsoDate(year, 10, tDay + 1), 'Day After Thanksgiving');

    addObserved(11, 25, 'Christmas Day');
    const xmasEveWd = new Date(year, 11, 24).getDay();
    if (xmasEveWd >= 1 && xmasEveWd <= 4) {
        early.set(fmtIsoDate(year, 11, 24), 'Christmas Eve');
    }

    return { closed, early };
}

function renderHolidaysCalendar() {
    if (!el.holidaysGrid) return;
    if (el.holYearLabel) el.holYearLabel.textContent = String(holidaysYear);

    const now = new Date();
    const todayKey = fmtIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
    const { closed, early } = getUsMarketHolidays(holidaysYear);
    const months = ['January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'];
    const wds = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

    el.holidaysGrid.innerHTML = months.map((mName, mIdx) => {
        const firstDayJs = new Date(holidaysYear, mIdx, 1).getDay();
        const leadEmpty = (firstDayJs + 6) % 7;
        const daysInMonth = new Date(holidaysYear, mIdx + 1, 0).getDate();

        let cells = '';
        for (let i = 0; i < leadEmpty; i++) {
            cells += '<div class="hol-day empty"></div>';
        }
        for (let d = 1; d <= daysInMonth; d++) {
            const key = fmtIsoDate(holidaysYear, mIdx, d);
            const wd = new Date(holidaysYear, mIdx, d).getDay();
            const isWeekend = wd === 0 || wd === 6;
            const closedName = closed.get(key);
            const earlyName = early.get(key);
            const isToday = key === todayKey;

            const classes = ['hol-day'];
            if (isToday) classes.push('today');
            else if (closedName) classes.push('closed');
            else if (earlyName) classes.push('early');
            else if (isWeekend) classes.push('weekend');

            let tipTitle = '';
            let tipTime = '';
            if (closedName) {
                tipTitle = isToday ? `Today · ${closedName}` : closedName;
                tipTime = 'Market Closed (All Day)';
            } else if (earlyName) {
                tipTitle = isToday ? `Today · ${earlyName}` : earlyName;
                tipTime = 'Early Close · 9:30 AM – 1:00 PM ET';
            } else if (isToday) {
                tipTitle = 'Today';
                tipTime = isWeekend ? 'Market Closed (Weekend)' : 'Regular Hours · 9:30 AM – 4:00 PM ET';
            }

            const dataAttrs = tipTitle
                ? ` data-tip-title="${tipTitle.replace(/"/g, '&quot;')}" data-tip-time="${tipTime.replace(/"/g, '&quot;')}"`
                : '';
            cells += `<div class="${classes.join(' ')}"${dataAttrs}>${d}</div>`;
        }
        const totalCells = leadEmpty + daysInMonth;
        const targetCells = 42;
        for (let i = totalCells; i < targetCells; i++) {
            cells += '<div class="hol-day empty"></div>';
        }

        return (
            `<div class="hol-month-card">` +
            `<div class="hol-month-name">${mName}</div>` +
            `<div class="hol-weekdays">${wds.map(w => `<span class="hol-wd">${w}</span>`).join('')}</div>` +
            `<div class="hol-days">${cells}</div>` +
            `</div>`
        );
    }).join('');
}

if (el.btnHolPrevYear) {
    el.btnHolPrevYear.addEventListener('click', () => {
        holidaysYear--;
        renderHolidaysCalendar();
    });
}
if (el.btnHolNextYear) {
    el.btnHolNextYear.addEventListener('click', () => {
        holidaysYear++;
        renderHolidaysCalendar();
    });
}

if (el.holidaysGrid && el.holTooltip) {
    el.holidaysGrid.addEventListener('mousemove', (e) => {
        const cell = e.target.closest('.hol-day[data-tip-title]');
        if (!cell) {
            el.holTooltip.classList.add('hidden');
            return;
        }
        const rect = cell.getBoundingClientRect();
        el.holTooltip.innerHTML =
            `<div class="hol-tip-title">${cell.dataset.tipTitle}</div>` +
            `<div class="hol-tip-time">${cell.dataset.tipTime}</div>`;
        el.holTooltip.style.left = `${rect.right}px`;
        el.holTooltip.style.top = `${rect.top}px`;
        el.holTooltip.classList.remove('hidden');
    });
    el.holidaysGrid.addEventListener('mouseleave', () => {
        el.holTooltip.classList.add('hidden');
    });
}

function parseRouteFromLocation() {
    const segments = window.location.pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    if (!segments.length || segments[0] === 'index.html') {
        return { module: null, symbol: null };
    }
    const first = segments[0].toLowerCase();
    if (first === 'charting') {
        const segSym = segments[1] ? decodeURIComponent(segments[1]).trim().toUpperCase() : null;
        const qSym = (!segSym && (window.location.search === '?JJ' || window.location.search === '?JJDV'))
            ? window.location.search
            : null;
        return { module: 'charting', symbol: segSym || qSym || null };
    }
    if (first === 'holiday' || first === 'holidays') {
        return { module: 'holidays', symbol: null };
    }
    if (first === 'sentiment' || first === 'indices-sectors') {
        return { module: first, symbol: null };
    }
    if (segments.length === 1) {
        return { module: 'charting', symbol: decodeURIComponent(segments[0]).trim().toUpperCase() };
    }
    return { module: null, symbol: null };
}

function getTargetPathForState(modKey, symbol) {
    if (modKey === 'charting') {
        if (!symbol) return '/charting';
        const upper = symbol.toUpperCase();
        if (upper.startsWith('?')) return `/charting/${upper}`;
        return `/charting/${encodeURIComponent(upper)}`;
    }
    return `/${modKey}`;
}

function syncUrlFromState() {
    const modKey = localStorage.getItem('cr_active_module') || 'charting';
    const targetPath = getTargetPathForState(modKey, state.activeSymbol);
    const current = window.location.pathname + window.location.search;
    if (current !== targetPath) {
        history.replaceState(null, '', targetPath);
    }
}

function setActiveModule(modKey, { updateUrl = true } = {}) {
    if (!el.moduleMenu) return;
    const options = Array.from(el.moduleMenu.querySelectorAll('.module-option'));
    const chosen = options.find(opt => opt.dataset.module === modKey && !opt.disabled)
        || options.find(opt => !opt.disabled)
        || options[0];
    if (!chosen) return;

    const key = chosen.dataset.module;
    const label = chosen.textContent.trim();
    const desc = chosen.dataset.desc || '';

    localStorage.setItem('cr_active_module', key);
    if (updateUrl) {
        syncUrlFromState();
    }
    if (el.activeModuleLabel) el.activeModuleLabel.textContent = label;
    options.forEach(opt => opt.classList.toggle('active', opt === chosen));

    const isCharting = key === 'charting';
    const isSentiment = key === 'sentiment';
    const isIndicesSectors = key === 'indices-sectors';
    const isHolidays = key === 'holidays';
    document.body.classList.toggle('non-charting-mode', !isCharting);
    if (el.sidePanel) el.sidePanel.classList.toggle('non-charting-mode', !isCharting);
    if (el.modulePlaceholderPane) el.modulePlaceholderPane.classList.add('hidden');
    if (el.sentimentView) el.sentimentView.classList.toggle('hidden', !isSentiment);
    if (el.indicesSectorsView) el.indicesSectorsView.classList.toggle('hidden', !isIndicesSectors);
    if (el.holidaysView) el.holidaysView.classList.toggle('hidden', !isHolidays);
    if (isSentiment) {
        loadSentimentBreadth();
    } else if (isIndicesSectors) {
        loadIndicesSectors();
    } else if (isHolidays) {
        renderHolidaysCalendar();
    }
    closeModuleMenu();
}

function closeFetchingDropdown() {
    if (!el.fetchingDropdown || !el.fetchingDropdownMenu || !el.btnFetchingDropdown) return;
    el.fetchingDropdownMenu.classList.add('hidden');
    el.fetchingDropdown.classList.remove('open');
    el.btnFetchingDropdown.setAttribute('aria-expanded', 'false');
}

function updateSyncLogBottomBtn() {
    const btn = document.getElementById('btn-sync-log-bottom');
    const v = el.syncLogView;
    if (!btn || !v) return;
    const atBottom = v.scrollHeight <= v.clientHeight || (v.scrollHeight - v.scrollTop - v.clientHeight) <= 24;
    btn.classList.toggle('hidden', atBottom);
}

if (el.syncLogView) {
    el.syncLogView.addEventListener('scroll', updateSyncLogBottomBtn, { passive: true });
}

const btnSyncLogBottomEl = document.getElementById('btn-sync-log-bottom');
if (btnSyncLogBottomEl && el.syncLogView) {
    btnSyncLogBottomEl.addEventListener('click', () => {
        el.syncLogView.scrollTo({ top: el.syncLogView.scrollHeight, behavior: 'smooth' });
    });
}

function openFetchingDropdown() {
    if (!el.fetchingDropdown || !el.fetchingDropdownMenu || !el.btnFetchingDropdown) return;
    closeModuleMenu();
    el.fetchingDropdownMenu.classList.remove('hidden');
    el.fetchingDropdown.classList.add('open');
    el.btnFetchingDropdown.setAttribute('aria-expanded', 'true');
    if (el.syncLogView) {
        el.syncLogView.scrollTop = el.syncLogView.scrollHeight;
        updateSyncLogBottomBtn();
    }
    loadSyncLogs().then(() => {
        if (el.syncLogView) {
            el.syncLogView.scrollTop = el.syncLogView.scrollHeight;
            updateSyncLogBottomBtn();
        }
    });
}

if (el.btnFetchingDropdown && el.fetchingDropdownMenu) {
    el.fetchingDropdownMenu.addEventListener('wheel', (e) => {
        e.stopPropagation();
    }, { passive: true });
    el.btnFetchingDropdown.addEventListener('click', (e) => {
        e.stopPropagation();
        if (el.fetchingDropdownMenu.classList.contains('hidden')) {
            openFetchingDropdown();
        } else {
            closeFetchingDropdown();
        }
    });
    document.addEventListener('click', (e) => {
        if (el.fetchingDropdown && !el.fetchingDropdown.contains(e.target)) {
            closeFetchingDropdown();
        }
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeFetchingDropdown();
    });
}

let sentimentChart = null;
let sentimentBaseSeries = null;
let sentimentSeries = null;
const sentimentMaVis = (() => {
    const def = { ma10: true, ma20: true, ma50: true, ma200: true };
    try {
        const saved = JSON.parse(localStorage.getItem('cr_sentiment_ma_vis') || '{}');
        return {
            ma10: saved.ma10 !== false,
            ma20: saved.ma20 !== false,
            ma50: saved.ma50 !== false,
            ma200: saved.ma200 !== false,
        };
    } catch {
        return def;
    }
})();

function applySentimentMaButtons() {
    document.querySelectorAll('.sentiment-chart-legend .sent-leg-item[data-ma]').forEach(btn => {
        const key = btn.dataset.ma;
        btn.classList.toggle('active', Boolean(sentimentMaVis[key]));
    });
}

applySentimentMaButtons();
document.querySelectorAll('.sentiment-chart-legend .sent-leg-item[data-ma]').forEach(btn => {
    btn.addEventListener('click', () => {
        const key = btn.dataset.ma;
        if (!(key in sentimentMaVis)) return;
        sentimentMaVis[key] = !sentimentMaVis[key];
        localStorage.setItem('cr_sentiment_ma_vis', JSON.stringify(sentimentMaVis));
        applySentimentMaButtons();
        if (sentimentSeries && sentimentSeries[key]) {
            sentimentSeries[key].applyOptions({ visible: sentimentMaVis[key] });
        }
    });
});

function ensureSentimentChart() {
    if (sentimentChart || !el.sentimentChartContainer) return;
    sentimentChart = LightweightCharts.createChart(el.sentimentChartContainer, {
        layout: {
            background: { type: 'solid', color: 'transparent' },
            textColor: '#8b949e',
            fontFamily: 'Inter, sans-serif',
            fontSize: 11,
            attributionLogo: false,
        },
        grid: {
            vertLines: { visible: false },
            horzLines: { visible: false },
        },
        rightPriceScale: {
            visible: false,
            borderVisible: false,
            scaleMargins: { top: 0.06, bottom: 0.06 },
        },
        leftPriceScale: { visible: false },
        timeScale: {
            visible: false,
            borderVisible: false,
            timeVisible: false,
        },
        crosshair: {
            mode: LightweightCharts.CrosshairMode.Normal,
            horzLine: { visible: true, labelVisible: false, style: LightweightCharts.LineStyle.Solid },
            vertLine: { labelVisible: false, style: LightweightCharts.LineStyle.Solid },
        },
        handleScroll: {
            mouseWheel: false,
            pressedMouseMove: true,
            horzTouchDrag: true,
            vertTouchDrag: false,
        },
        handleScale: {
            mouseWheel: false,
            pinch: false,
            axisPressedMouseMove: false,
        },
    });

    const makeSeries = (color, fixedRange = false, visible = true) => sentimentChart.addLineSeries({
        color,
        lineWidth: 1,
        visible,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
        priceFormat: {
            type: 'price',
            precision: 1,
            minMove: 0.1,
        },
        ...(fixedRange ? {
            autoscaleInfoProvider: () => ({
                priceRange: { minValue: 0, maxValue: 1 },
            }),
        } : {}),
    });

    sentimentBaseSeries = makeSeries('rgba(0,0,0,0)', true, true);
    sentimentSeries = {
        ma10: makeSeries('#ffffff', true, sentimentMaVis.ma10),
        ma20: makeSeries('#facc15', false, sentimentMaVis.ma20),
        ma50: makeSeries('#ef5350', false, sentimentMaVis.ma50),
        ma200: makeSeries('#3b82f6', false, sentimentMaVis.ma200),
    };

    for (let i = 0; i <= 10; i++) {
        const price = i / 10;
        const isMid = i === 5;
        sentimentBaseSeries.createPriceLine({
            price,
            color: isMid ? 'rgba(139, 148, 158, 0.65)' : 'rgba(139, 148, 158, 0.16)',
            lineWidth: 1,
            lineStyle: isMid ? LightweightCharts.LineStyle.Dashed : LightweightCharts.LineStyle.Solid,
            axisLabelVisible: false,
        });
    }

    const ro = new ResizeObserver(() => {
        if (!sentimentChart || !el.sentimentChartContainer) return;
        sentimentChart.applyOptions({
            width: el.sentimentChartContainer.clientWidth,
            height: el.sentimentChartContainer.clientHeight,
        });
        renderSentimentYAxis();
    });
    ro.observe(el.sentimentChartContainer);
}

function renderSentimentYAxis() {
    const axisEl = document.getElementById('sentiment-y-axis');
    if (!axisEl || !sentimentBaseSeries) return;
    axisEl.innerHTML = '';
    for (let i = 0; i <= 10; i++) {
        const val = i / 10;
        const y = sentimentBaseSeries.priceToCoordinate(val);
        if (y == null || !Number.isFinite(y)) continue;
        const tick = document.createElement('span');
        tick.className = 'sentiment-y-tick';
        tick.style.top = `${y}px`;
        tick.textContent = val.toFixed(1);
        axisEl.appendChild(tick);
    }
}

function updateSentimentChart(rows) {
    ensureSentimentChart();
    if (!sentimentChart || !sentimentSeries) return;
    const asc = [...rows].reverse();
    const buildPoints = (key) => asc
        .filter(r => r[key] != null && Number.isFinite(r[key]))
        .map(r => ({
            time: Math.floor(Date.parse(`${r.date}T00:00:00Z`) / 1000),
            value: r[key],
        }));

    if (sentimentBaseSeries) {
        sentimentBaseSeries.setData(asc.map(r => ({
            time: Math.floor(Date.parse(`${r.date}T00:00:00Z`) / 1000),
            value: 0.5,
        })));
    }
    sentimentSeries.ma10.setData(buildPoints('ma10'));
    sentimentSeries.ma20.setData(buildPoints('ma20'));
    sentimentSeries.ma50.setData(buildPoints('ma50'));
    sentimentSeries.ma200.setData(buildPoints('ma200'));
    sentimentChart.applyOptions({
        width: el.sentimentChartContainer.clientWidth,
        height: el.sentimentChartContainer.clientHeight,
    });
    if (asc.length > 0) {
        const visibleSpan = sentimentDays === 'max' ? asc.length : sentimentDays;
        sentimentChart.timeScale().setVisibleLogicalRange({
            from: asc.length - visibleSpan,
            to: asc.length - 1,
        });
    }
    requestAnimationFrame(renderSentimentYAxis);
}

const SENTIMENT_DAYS_OPTIONS = [100, 200];
let sentimentDays = (() => {
    const raw = localStorage.getItem('cr_sentiment_days');
    if (raw === 'max') return 'max';
    const num = Number(raw);
    return SENTIMENT_DAYS_OPTIONS.includes(num) ? num : 'max';
})();
let sentimentBreadthRows = [];

if (el.sentimentDaysToggle) {
    const syncSentimentDaysBtns = () => {
        el.sentimentDaysToggle.querySelectorAll('.btn-days-opt').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.days === String(sentimentDays));
        });
    };
    syncSentimentDaysBtns();
    el.sentimentDaysToggle.querySelectorAll('.btn-days-opt').forEach(btn => {
        btn.addEventListener('click', () => {
            const raw = btn.dataset.days;
            const chosen = Number(raw);
            sentimentDays = raw === 'max' ? 'max' : (SENTIMENT_DAYS_OPTIONS.includes(chosen) ? chosen : 'max');
            localStorage.setItem('cr_sentiment_days', String(sentimentDays));
            syncSentimentDaysBtns();
            renderSentimentData();
        });
    });
}

if (el.sentimentTableWrap && el.btnSentimentScrollTop) {
    el.sentimentTableWrap.addEventListener('scroll', () => {
        el.btnSentimentScrollTop.classList.toggle('hidden', el.sentimentTableWrap.scrollTop <= 0);
    });
    el.btnSentimentScrollTop.addEventListener('click', () => {
        el.sentimentTableWrap.scrollTo({ top: 0, behavior: 'smooth' });
    });
}

function renderSentimentData() {
    if (!el.sentimentTbody) return;
    if (el.sentimentDaysToggle) {
        const maxBtn = el.sentimentDaysToggle.querySelector('.btn-days-opt[data-days="max"]');
        if (maxBtn) {
            maxBtn.textContent = sentimentBreadthRows.length > 0 ? `${sentimentBreadthRows.length}d` : 'Max';
        }
    }
    const rows = sentimentDays === 'max' ? sentimentBreadthRows : sentimentBreadthRows.slice(0, sentimentDays);
    if (el.sentimentDaysCount) {
        el.sentimentDaysCount.textContent = `${rows.length} day${rows.length === 1 ? '' : 's'}`;
    }
    updateSentimentChart(rows);
    if (rows.length === 0) {
        el.sentimentTbody.innerHTML = '<tr><td colspan="5" class="sent-empty">No daily data yet — open Fetching → Sentiment → Sync Max</td></tr>';
        return;
    }
    const renderCell = (val) => {
        if (val == null || !Number.isFinite(val)) {
            return '<td class="sent-empty">—</td>';
        }
        const cls = val >= 0.5 ? 'sent-bull' : 'sent-bear';
        return `<td class="${cls}">${val.toFixed(2)}</td>`;
    };
    el.sentimentTbody.innerHTML = rows.map(r =>
        `<tr>` +
        `<td class="sent-date">${r.date}</td>` +
        renderCell(r.ma10) +
        renderCell(r.ma20) +
        renderCell(r.ma50) +
        renderCell(r.ma200) +
        `</tr>`
    ).join('');
}

function getActiveJjBars() {
    if (!indicesSectorsRawData) return [];
    if (jjCapPct > 0 && Math.abs(jjCapPct - 50) >= 1e-6 && Array.isArray(jjCapBars)) {
        return jjCapBars;
    }
    return indicesSectorsRawData[jjCapPct > 0 && Math.abs(jjCapPct - 50) < 1e-6 ? 'JJ_CAP' : 'JJ'] || [];
}

function evalSma50Signal(bars) {
    if (!Array.isArray(bars) || bars.length < 50) return null;
    const last50 = bars.slice(-50);
    const sma50 = last50.reduce((sum, b) => sum + b.close, 0) / 50;
    const latest = last50[last50.length - 1];
    if (!latest || !Number.isFinite(latest.close) || !Number.isFinite(sma50)) return null;
    const isBull = latest.close > sma50;
    const dateStr = new Date(Number(latest.time) * 1000).toISOString().slice(0, 10);
    return { isBull, close: latest.close, sma50, dateStr };
}

function updateMarketSignal() {
    if (!el.chartMarketSignal) return;
    const jjSig = evalSma50Signal(getActiveJjBars());
    const jjdvBars = indicesSectorsRawData ? (indicesSectorsRawData[jjdvUse20d ? 'JJDV20' : 'JJDV'] || []) : [];
    const jjdvSig = evalSma50Signal(jjdvBars);
    if (!jjSig && !jjdvSig) {
        el.chartMarketSignal.classList.add('hidden');
        return;
    }

    const applyDot = (dotEl, label, sig) => {
        if (!dotEl) return '';
        if (!sig) {
            dotEl.className = 'market-signal-dot hidden';
            dotEl.title = '';
            return '';
        }
        const txt = `${label} (${sig.dateStr}): ${sig.close.toFixed(2)} vs 50 MA ${sig.sma50.toFixed(2)} (${sig.isBull ? 'Above' : 'Below'})`;
        dotEl.className = `market-signal-dot ${sig.isBull ? 'bull' : 'bear'}`;
        dotEl.title = txt;
        return txt;
    };

    const parts = [
        applyDot(el.marketSignalDotJj, 'JJ', jjSig),
        applyDot(el.marketSignalDotJjdv, 'JJDV', jjdvSig),
    ].filter(Boolean);

    el.chartMarketSignal.classList.remove('hidden');
    el.chartMarketSignal.title = parts.join('\n');
}

async function loadSentimentBreadth() {
    try {
        const res = await fetch('/api/sentiment/breadth');
        if (!res.ok) return;
        sentimentBreadthRows = await res.json();
        if (el.sentimentTbody && !el.sentimentView?.classList.contains('hidden')) {
            renderSentimentData();
        } else if (el.sentimentTbody) {
            renderSentimentData();
        }
    } catch {
        // ignore transient error
    }
}

if (el.btnModuleSwitcher && el.moduleMenu) {
    el.btnModuleSwitcher.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = !el.moduleMenu.classList.contains('hidden');
        if (isOpen) {
            closeModuleMenu();
        } else {
            closeFetchingDropdown();
            el.moduleMenu.classList.remove('hidden');
            el.moduleSwitcher.classList.add('open');
            el.btnModuleSwitcher.setAttribute('aria-expanded', 'true');
        }
    });

    el.moduleMenu.querySelectorAll('.module-option').forEach(opt => {
        opt.addEventListener('click', () => {
            setActiveModule(opt.dataset.module);
        });
    });

    document.addEventListener('click', (e) => {
        if (el.moduleSwitcher && !el.moduleSwitcher.contains(e.target)) {
            closeModuleMenu();
        }
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeModuleMenu();
    });

    const initialRoute = parseRouteFromLocation();
    setActiveModule(initialRoute.module || localStorage.getItem('cr_active_module') || 'charting', { updateUrl: false });
}

function setSidePanelCollapsed(collapsed) {
    if (!el.sidePanel) return;
    el.sidePanel.classList.toggle('panel-collapsed', collapsed);
    document.body.classList.toggle('side-panel-collapsed', collapsed);
    localStorage.setItem('cr_side_panel_collapsed', collapsed ? 'true' : 'false');
    if (el.btnPanelCollapse) {
        const label = collapsed ? 'Show side panel' : 'Hide side panel';
        el.btnPanelCollapse.title = label;
        el.btnPanelCollapse.setAttribute('aria-label', label);
        el.btnPanelCollapse.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    }
}

if (el.btnPanelCollapse) {
    setSidePanelCollapsed(localStorage.getItem('cr_side_panel_collapsed') === 'true');
    el.btnPanelCollapse.addEventListener('click', () => {
        const nextCollapsed = !el.sidePanel?.classList.contains('panel-collapsed');
        setSidePanelCollapsed(nextCollapsed);
    });
}

function setScreenerFiltersCollapsed(collapsed) {
    if (!el.screenerFilters) return;
    el.screenerFilters.classList.toggle('collapsed', collapsed);
    localStorage.setItem('cr_screener_filters_collapsed', collapsed ? 'true' : 'false');
    if (el.btnScreenerFiltersToggle) {
        const label = collapsed ? 'Expand filters' : 'Collapse filters';
        el.btnScreenerFiltersToggle.title = label;
        el.btnScreenerFiltersToggle.setAttribute('aria-label', label);
        el.btnScreenerFiltersToggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    }
}

if (el.btnScreenerFiltersToggle) {
    setScreenerFiltersCollapsed(localStorage.getItem('cr_screener_filters_collapsed') === 'true');
    el.btnScreenerFiltersToggle.addEventListener('click', () => {
        const nextCollapsed = !el.screenerFilters?.classList.contains('collapsed');
        setScreenerFiltersCollapsed(nextCollapsed);
    });
}

// --- Tabs & Filters ---
function applyTabUi(tab) {
    state.activeTab = tab;
    if (tab === 'watchlist' || tab === 'screener' || tab === 'all-stocks' || tab === 'indices-sectors') {
        state.activeListTab = tab;
        localStorage.setItem('cr_active_list_tab', tab);
    }
    el.tabWatchlist.classList.toggle('active', tab === 'watchlist');
    el.tabScreener.classList.toggle('active', tab === 'screener');
    if (el.tabAllStocks) el.tabAllStocks.classList.toggle('active', tab === 'all-stocks');
    if (el.tabIndicesSectors) el.tabIndicesSectors.classList.toggle('active', tab === 'indices-sectors');
    el.tabWatchlist.classList.toggle('list-active', state.activeListTab === 'watchlist');
    el.tabScreener.classList.toggle('list-active', state.activeListTab === 'screener');
    if (el.tabAllStocks) el.tabAllStocks.classList.toggle('list-active', state.activeListTab === 'all-stocks');
    if (el.tabIndicesSectors) el.tabIndicesSectors.classList.toggle('list-active', state.activeListTab === 'indices-sectors');
    if (el.tabLogs) el.tabLogs.classList.toggle('active', tab === 'logs');
    if (el.tabDrawings) el.tabDrawings.classList.toggle('active', tab === 'drawings');
    if (el.tabFetching) el.tabFetching.classList.toggle('active', tab === 'fetching');

    const isDrawings = tab === 'drawings';
    const isFetching = tab === 'fetching';
    el.screenerFilters.classList.toggle('hidden', tab !== 'screener');
    el.watchlistToolbar.classList.toggle('hidden', tab !== 'watchlist');
    if (el.isColorToolbar) el.isColorToolbar.classList.toggle('hidden', tab !== 'indices-sectors');
    if (el.allStocksInfo) el.allStocksInfo.classList.toggle('hidden', tab !== 'all-stocks');
    el.tickerList.classList.toggle('hidden', isDrawings || isFetching);
    if (el.drawingsPane) el.drawingsPane.classList.toggle('hidden', !isDrawings);
    if (el.fetchingPane) el.fetchingPane.classList.toggle('hidden', !isFetching);
    if (el.panelFooter) el.panelFooter.classList.toggle('hidden', isDrawings || isFetching);
    if (el.footerActionHint) {
        el.footerActionHint.classList.toggle('hidden', tab === 'indices-sectors');
        el.footerActionHint.innerHTML = tab === 'watchlist'
            ? 'Color: <kbd>A</kbd><kbd>S</kbd><kbd>D</kbd><kbd>F</kbd><kbd>G</kbd>'
            : 'Mark: <kbd>Space</kbd> / <kbd>RShift</kbd> / <kbd>LClick</kbd>';
    }
}

let isListScrollInitialized = false;

function getScrollStorageKey(tab) {
    if (tab === 'watchlist') return 'cr_scroll_watchlist';
    if (tab === 'all-stocks') return 'cr_scroll_all_stocks';
    if (tab === 'indices-sectors') return 'cr_scroll_indices_sectors';
    return 'cr_scroll_screener';
}

function saveListScroll(tab = state.activeTab) {
    if (!isListScrollInitialized || !el.tickerList) return;
    if (tab !== 'screener' && tab !== 'watchlist' && tab !== 'all-stocks' && tab !== 'indices-sectors') return;
    localStorage.setItem(getScrollStorageKey(tab), String(el.tickerList.scrollTop));
}

function restoreListScroll(tab = state.activeTab) {
    if (!el.tickerList) return;
    if (tab !== 'screener' && tab !== 'watchlist' && tab !== 'all-stocks' && tab !== 'indices-sectors') return;
    const raw = localStorage.getItem(getScrollStorageKey(tab));
    if (raw === null) return;
    const saved = Number(raw);
    if (Number.isFinite(saved) && saved >= 0) {
        el.tickerList.scrollTop = saved;
    }
}

if (el.tickerList) {
    el.tickerList.addEventListener('scroll', () => saveListScroll(), { passive: true });
}

function switchTab(tab) {
    saveListScroll(state.activeTab);
    localStorage.setItem('cr_active_tab', tab);
    applyTabUi(tab);

    if (tab === 'logs') {
        loadSyncLogs();
        return;
    }
    if (tab === 'drawings') {
        loadDrawingHistory();
        return;
    }
    if (tab === 'fetching') {
        renderBatchFetchQueue();
        return;
    }

    const rows = getActiveRows();
    if (state.activeSymbol) {
        const matchIdx = rows.findIndex(r => r.symbol === state.activeSymbol);
        state.selectedIndex = matchIdx;
        renderList();
        restoreListScroll(tab);
        updateNavPosition();
        return;
    }

    const tabSymbol = getTabSymbol(tab);
    const matchIdx = tabSymbol ? rows.findIndex(r => r.symbol === tabSymbol) : -1;
    state.selectedIndex = matchIdx >= 0 ? matchIdx : (rows.length > 0 ? 0 : -1);
    renderList();
    restoreListScroll(tab);
    if (state.selectedIndex >= 0) {
        selectIndex(state.selectedIndex);
    } else {
        clearChart();
    }
}

el.tabWatchlist.addEventListener('click', () => switchTab('watchlist'));
el.tabScreener.addEventListener('click', () => switchTab('screener'));
if (el.tabAllStocks) el.tabAllStocks.addEventListener('click', () => switchTab('all-stocks'));
if (el.tabIndicesSectors) el.tabIndicesSectors.addEventListener('click', () => switchTab('indices-sectors'));
if (el.tabLogs) el.tabLogs.addEventListener('click', () => switchTab('logs'));
if (el.tabDrawings) el.tabDrawings.addEventListener('click', () => switchTab('drawings'));
if (el.tabFetching) el.tabFetching.addEventListener('click', () => openFetchingDropdown());
if (el.btnGoFetchingTab) el.btnGoFetchingTab.addEventListener('click', () => openFetchingDropdown());

async function unmarkAllWatchlist() {
    if (state.watchlistRows.length === 0 && state.watchlistSections.length === 0) return;
    if (!confirm('Are you sure you want to unmark all stocks from the watchlist and remove all sections?')) return;
    state.watchlistRows = [];
    state.watchlistSections = [];
    state.watchlistSymbol = null;
    localStorage.removeItem('cr_watchlist_symbol');
    saveWatchlistSections();
    state.screenerRows.forEach(r => { r.inWatchlist = false; });
    state.allStocksRows.forEach(r => { r.inWatchlist = false; });
    state.indicesSectorsRows.forEach(r => { r.inWatchlist = false; });
    el.watchlistCount.textContent = '0';
    renderList();
    if (state.activeTab === 'watchlist') {
        clearChart();
    }
    await fetch('/api/watchlist', { method: 'DELETE' });
}

async function clearAllWatchlistColors() {
    if (state.watchlistRows.length === 0) return;
    state.watchlistRows.forEach(r => { r.color = null; });
    renderList();
    await fetch('/api/watchlist/colors', { method: 'DELETE' });
}

el.btnUnmarkAll.addEventListener('click', unmarkAllWatchlist);
if (el.btnClearWatchlist) {
    el.btnClearWatchlist.addEventListener('click', unmarkAllWatchlist);
}
if (el.btnClearColors) {
    el.btnClearColors.addEventListener('click', clearAllWatchlistColors);
}

el.btnSortColor.addEventListener('click', () => {
    const rank = { amber: 0, green: 1, blue: 2, red: 3 };
    state.watchlistRows.sort((a, b) => {
        const ra = a.color && rank[a.color] !== undefined ? rank[a.color] : 99;
        const rb = b.color && rank[b.color] !== undefined ? rank[b.color] : 99;
        return ra - rb;
    });
    state.selectedIndex = state.watchlistRows.findIndex(r => r.symbol === state.activeSymbol);
    renderList();
    fetch('/api/watchlist/reorder', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state.watchlistRows.map(r => r.symbol)),
    }).catch(console.error);
});

function clearAllIndicesSectorsColors() {
    if (state.indicesSectorsRows.length === 0) return;
    state.indicesSectorsRows.forEach(r => { r.color = null; });
    saveIndicesSectorsColors();
    if (state.activeTab === 'indices-sectors') {
        renderList();
    }
}

if (el.btnIsClearColors) {
    el.btnIsClearColors.addEventListener('click', clearAllIndicesSectorsColors);
}

// --- Keyboard Navigation: ArrowUp / ArrowDown to flip, Space to mark (Screener only) ---
document.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
        return;
    }

    if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A')) {
        if (state.activeTab === 'watchlist' && !document.body.classList.contains('non-charting-mode')
            && state.watchlistRows.length > 0
            && (state.selectedIndex >= 0 || state.multiSelectedIndices.size > 0)) {
            e.preventDefault();
            state.multiSelectedIndices.clear();
            for (let i = 0; i < state.watchlistRows.length; i++) {
                state.multiSelectedIndices.add(i);
            }
            updateMultiSelectedDom();
        }
        return;
    }

    const rows = getActiveRows();
    if (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        if (rows.length === 0) return;
        state.multiSelectedIndices.clear();
        updateMultiSelectedDom();
        let next = state.selectedIndex;
        for (let step = 0; step < rows.length; step++) {
            next = next < rows.length - 1 ? next + 1 : 0;
            if (!isWatchlistRowHidden(next)) {
                state.lastClickedWatchlistIndex = next;
                selectIndex(next);
                break;
            }
        }
    } else if (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        if (rows.length === 0) return;
        state.multiSelectedIndices.clear();
        updateMultiSelectedDom();
        let prev = state.selectedIndex;
        for (let step = 0; step < rows.length; step++) {
            prev = prev > 0 ? prev - 1 : rows.length - 1;
            if (!isWatchlistRowHidden(prev)) {
                state.lastClickedWatchlistIndex = prev;
                selectIndex(prev);
                break;
            }
        }
    } else if (e.code === 'Space' || e.code === 'ShiftRight') {
        e.preventDefault();
        if (state.activeTab === 'screener' && state.activeSymbol) {
            toggleWatchlist(state.activeSymbol);
        }
    } else if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undoDrawing();
    } else if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        e.preventDefault();
        redoDrawing();
    } else if (e.key === 'Escape' && activeTool !== 'cross') {
        e.preventDefault();
        activeStroke = null;
        activeStrokePx = null;
        setTool('cross');
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'q' || e.key === 'Q')) {
        e.preventDefault();
        setTool('cross');
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'w' || e.key === 'W')) {
        e.preventDefault();
        setTool('measure');
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'e' || e.key === 'E')) {
        e.preventDefault();
        setTool('draw');
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'r' || e.key === 'R')) {
        e.preventDefault();
        setTool('hline');
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 't' || e.key === 'T')) {
        e.preventDefault();
        setTool('trend');
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'y' || e.key === 'Y')) {
        e.preventDefault();
        setTool('box');
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'u' || e.key === 'U')) {
        e.preventDefault();
        setTool('text');
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === '1') {
        e.preventDefault();
        setTimeframe('D');
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === '2') {
        e.preventDefault();
        setTimeframe('H');
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === '3') {
        e.preventDefault();
        setTimeframe('15m');
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === '4') {
        e.preventDefault();
        setTimeframe('1m');
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === '5') {
        e.preventDefault();
        setTimeframe('W');
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === '6') {
        e.preventDefault();
        setTimeframe('M');
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === 'Enter') {
        e.preventDefault();
        openSymbolSearch();
    } else if ((state.activeTab === 'watchlist' || state.activeTab === 'indices-sectors') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const colorIdx = ['a', 's', 'd', 'f', 'g'].indexOf(e.key.toLowerCase());
        if (colorIdx >= 0 && state.selectedIndex >= 0 && rows[state.selectedIndex]) {
            e.preventDefault();
            const row = rows[state.selectedIndex];
            const color = WATCHLIST_COLORS[colorIdx];
            const domRow = el.tickerList.querySelector(`.ticker-row[data-index="${state.selectedIndex}"]`);
            const squareEl = domRow ? domRow.querySelector('.row-square') : null;
            applyColorToSelection(color === 'none' ? null : color, row, squareEl);
        }
    }
});

// --- Sync Status Polling & Live Countdown ---
let lastSyncStatus = null;
let lastSentimentDaysFetched = -1;
let wasSyncRunning = false;

function formatDuration(totalSec) {
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hrs > 0) return `${hrs}h ${mins}m ${secs}s`;
    if (mins > 0) return `${mins}m ${secs}s`;
    return `${secs}s`;
}

function renderSyncStatusText() {
    renderHeaderCallTimer();
    renderBatchStatusText();
    renderAllStocksFetchStatus();
    const s = lastSyncStatus;
    if (!s) return;
    el.syncStatusText.classList.remove('running', 'partial', 'complete', 'error', 'warn');

    let statusNote = '';
    if (s.running && s.phase !== 'SENTIMENT_HISTORY') {
        const nextWaitSec = (s.nextCallAtEpochMs && s.nextCallAtEpochMs > Date.now())
            ? Math.max(1, Math.ceil((s.nextCallAtEpochMs - Date.now()) / 1000))
            : 0;

        let etaPart = '';
        if (s.total > 0 && s.total > s.completed) {
            const remainingCalls = Math.max(0, s.total - s.completed - (nextWaitSec > 0 ? 1 : 0));
            const etaSec = Math.round(remainingCalls * 12.5) + nextWaitSec;
            etaPart = ` (~${formatDuration(etaSec)} left)`;
        }

        const hourlyMatch = s.message ? s.message.match(/^(\d+\/\d+)\s+\(([^)]+)\)\s+fetched$/) : null;
        let runningText;
        if (hourlyMatch) {
            const [, progress, sym] = hourlyMatch;
            const fetchPart = nextWaitSec > 0
                ? `Fetching ${sym} in ${nextWaitSec}s`
                : `Fetching ${sym}`;
            runningText = `${progress} fetched${etaPart} · ${fetchPart}`;
        } else {
            runningText = nextWaitSec > 0
                ? `${s.message}${etaPart} · Fetching in ${nextWaitSec}s`
                : `${s.message}${etaPart}`;
        }
        statusNote = `<span class="running">${runningText}</span><span class="sep">·</span>`;
    } else if (s.phase === 'ERROR') {
        statusNote = `<span class="error">Error: ${s.message}</span><span class="sep">·</span>`;
    } else if (s.phase === 'NO_NEW_DATA') {
        statusNote = `<span class="warn">${s.message || 'No new Massive data yet'}</span><span class="sep">·</span>`;
    }

    const dataOk = Boolean(s.universeSyncedToday);
    const sectorsOk = Boolean(s.sectorsSyncedToday);
    const dailyFull = s.dailyDaysFetched >= s.dailyDaysTarget;
    const hourlyFull = s.hourlyTickersTotal > 0 && s.hourlyTickersFetched >= s.hourlyTickersTotal;

    const dataText = dataOk
        ? `${s.universePagesFetched || 1}/${s.universePagesFetched || 1}`
        : `${s.universePagesFetched || 0}/?`;
    const sectorsText = `${s.sectorsCount ?? 0}/${s.universeCount ?? 0}`;
    const dailyText = `${Math.min(s.dailyDaysFetched, s.dailyDaysTarget)}/${s.dailyDaysTarget}`;
    const hourlyText = `${s.hourlyTickersFetched}/${s.hourlyTickersTotal}`;

    let statusValHtml;
    if (s.running && s.phase !== 'SENTIMENT_HISTORY' && statusNote) {
        statusValHtml = statusNote.replace('<span class="sep">·</span>', '');
    } else if (s.phase === 'ERROR' || s.phase === 'NO_NEW_DATA') {
        statusValHtml = statusNote.replace('<span class="sep">·</span>', '');
    } else if (s.lastDailySyncDate) {
        const dateText = s.phase === 'UP_TO_DATE'
            ? `${s.lastDailySyncDate} (synced)`
            : `${s.lastDailySyncDate}`;
        statusValHtml = `<span class="date-tag">${dateText}</span>`;
    } else {
        statusValHtml = `<span class="date-tag">Idle</span>`;
    }

    el.syncStatusText.innerHTML =
        `<div class="sync-stat-row"><span class="sync-stat-label">Date</span><span class="sync-stat-val">${statusValHtml}</span></div>` +
        `<div class="sync-stat-row"><span class="sync-stat-label">Data</span><span class="sync-stat-val ${dataOk ? 'complete' : 'partial'}">${dataText}</span></div>` +
        `<div class="sync-stat-row"><span class="sync-stat-label">Sectors</span><span class="sync-stat-val ${sectorsOk ? 'complete' : 'partial'}">${sectorsText}</span></div>`;

    if (el.screenerSyncStatusText) {
        el.screenerSyncStatusText.innerHTML =
            `<div class="sync-stat-row"><span class="sync-stat-label">Daily</span><span class="sync-stat-val ${dailyFull && s.dailyUpToDate ? 'complete' : 'partial'}">${dailyText}</span></div>` +
            `<div class="sync-stat-row"><span class="sync-stat-label">Hourly</span><span class="sync-stat-val ${hourlyFull ? 'complete' : 'partial'}">${hourlyText}</span></div>`;
    }
}

let renderedLogKeys = [];

function createLogRow(entry) {
    const row = document.createElement('div');
    const isSectionStart = typeof entry.message === 'string' && (
        entry.message.includes('stocks queued for hourly sync')
        || entry.message.startsWith('Starting ')
        || entry.message.startsWith('Checking Massive for new data')
    );
    row.className = isSectionStart ? 'log-entry log-entry-section' : 'log-entry';
    const t = document.createElement('span');
    t.className = 'log-time';
    t.textContent = entry.time;
    const m = document.createElement('span');
    m.className = `log-msg ${entry.level}`;
    m.textContent = entry.message;
    row.append(t, m);
    return row;
}

async function loadSyncLogs() {
    const v = el.syncLogView;
    const isAtBottom = v.scrollHeight === 0 || (v.scrollHeight - v.scrollTop - v.clientHeight) <= 24;
    if (renderedLogKeys.length > 0 && !isAtBottom) {
        return;
    }

    try {
        const res = await fetch('/api/sync/logs');
        const logs = await res.json();
        if (el.logsCount) el.logsCount.textContent = logs.length;
        if (el.syncLogCount) el.syncLogCount.textContent = `Count: ${logs.length} / 3000`;
        const keys = logs.map(e => `${e.time}|${e.level}|${e.message}`);

        if (keys.length === renderedLogKeys.length
            && keys.every((k, i) => k === renderedLogKeys[i])) {
            return;
        }

        const wasAtBottom = v.scrollHeight === 0 || (v.scrollHeight - v.scrollTop - v.clientHeight) <= 24;

        if (logs.length === 0) {
            renderedLogKeys = [];
            const empty = document.createElement('div');
            empty.className = 'log-entry';
            empty.innerHTML = '<span class="log-time">--:--:--</span><span class="log-msg INFO">No sync activity yet.</span>';
            v.replaceChildren(empty);
            return;
        }

        // Fast incremental path: append only new entries without rebuilding existing DOM nodes
        let appended = false;
        if (renderedLogKeys.length > 0 && keys.length >= renderedLogKeys.length) {
            const oldTail = renderedLogKeys[renderedLogKeys.length - 1];
            const matchIdx = keys.lastIndexOf(oldTail);
            const shift = matchIdx - (renderedLogKeys.length - 1);
            if (shift >= 0 && renderedLogKeys.every((k, i) => keys[i + shift] === k)) {
                for (let s = 0; s < shift && v.firstElementChild; s++) {
                    v.firstElementChild.remove();
                }
                const frag = document.createDocumentFragment();
                for (let i = matchIdx + 1; i < logs.length; i++) {
                    frag.appendChild(createLogRow(logs[i]));
                }
                v.appendChild(frag);
                appended = true;
            }
        }

        if (!appended) {
            const frag = document.createDocumentFragment();
            for (const entry of logs) {
                frag.appendChild(createLogRow(entry));
            }
            v.replaceChildren(frag);
        }

        renderedLogKeys = keys;
        if (wasAtBottom) {
            v.scrollTop = v.scrollHeight;
        }
    } catch {
        // ignore transient poll error
    }
}

async function pollSyncStatus() {
    try {
        const res = await fetch('/api/sync/status');
        const s = await res.json();
        const prevStatus = lastSyncStatus;
        const finishedNow = wasSyncRunning && !s.running;
        const enteredHourlyNow = s.running && s.phase === 'HOURLY' && prevStatus && prevStatus.phase !== 'HOURLY';
        const hourlyProgressed = s.running && s.phase === 'HOURLY' && prevStatus
            && s.hourlyTickersFetched > prevStatus.hourlyTickersFetched;
        wasSyncRunning = s.running;
        lastSyncStatus = s;

        renderSyncStatusText();
        const hourlyFull = s.hourlyTickersTotal > 0 && s.hourlyTickersFetched >= s.hourlyTickersTotal;
        const autoOn = Boolean(s.autoSyncEnabled);
        const allDone = !s.running && Boolean(s.universeSyncedToday) && Boolean(s.dailyUpToDate) && hourlyFull;
        el.toggleAutoSync.checked = autoOn;
        if (el.screenerSyncAutoBadge) {
            el.screenerSyncAutoBadge.textContent = autoOn ? 'Auto Sync ON' : 'Manual';
            el.screenerSyncAutoBadge.classList.toggle('auto-on', autoOn);
        }
        if (el.tabFetching) el.tabFetching.classList.toggle('auto-sync-on', autoOn && !allDone);
        updateFetchingTabHighlight();
        const isSentimentRunning = s.running && (s.phase === 'SENTIMENT_HISTORY' || s.phase === 'SENTIMENT_NEW');
        const daysHave = s.sentimentDaysFetched ?? s.dailyDaysFetched ?? 0;
        const sentMissing = s.sentimentMissingNewDays ?? 0;
        const sentNewBadge = document.getElementById('sentiment-new-missing-badge');
        if (sentNewBadge) {
            sentNewBadge.textContent = sentMissing > 0
                ? `${sentMissing} day${sentMissing === 1 ? '' : 's'} missing`
                : 'Up to date';
            sentNewBadge.style.color = sentMissing > 0 ? '#facc15' : '';
        }
        const toggleSentAuto = document.getElementById('toggle-sentiment-auto-sync');
        if (toggleSentAuto && !isUpdatingSentimentAuto) toggleSentAuto.checked = Boolean(s.sentimentAutoSyncEnabled);
        const btnSentNew = document.getElementById('btn-sync-sentiment-new');
        if (btnSentNew) btnSentNew.disabled = s.running || sentMissing === 0;

        const sentPct = daysHave > 0 ? 100 : 0;
        if (el.sentimentSyncStatusText) {
            el.sentimentSyncStatusText.textContent = isSentimentRunning
                ? `${s.message || `${daysHave} days`}`
                : `${daysHave} days`;
        }
        if (el.sentimentPctText) el.sentimentPctText.textContent = isSentimentRunning ? `${daysHave}d` : `${sentPct}%`;
        if (el.sentimentStocksCount && s.universeCount > 0) {
            el.sentimentStocksCount.textContent = String(s.universeCount);
        }
        if (el.sentimentProgressFill) el.sentimentProgressFill.style.width = `${sentPct}%`;
        if (el.sentimentProgressEta) {
            el.sentimentProgressEta.textContent = isSentimentRunning
                ? 'Fetching to plan limit...'
                : (daysHave > 0 ? 'Synced' : 'Ready');
        }
        if (el.btnSyncSentiment) {
            el.btnSyncSentiment.disabled = s.running;
        }
        if (el.btnSyncSentimentStop) {
            el.btnSyncSentimentStop.classList.toggle('hidden', !isSentimentRunning);
        }
        el.btnSyncStop.classList.toggle('hidden', autoOn || !s.running);
        const isWaitingData = s.running && s.phase === 'WAITING_DATA';
        if (el.btnSyncCheck) {
            el.btnSyncCheck.classList.toggle('hidden', autoOn);
            el.btnSyncCheck.textContent = isWaitingData ? 'Retry Now' : 'Sync Date';
            el.btnSyncCheck.disabled = (s.running && !isWaitingData) || (autoOn && Boolean(s.dailyUpToDate));
        }
        el.btnSyncTickers.classList.toggle('hidden', autoOn);
        if (el.btnSyncSectors) el.btnSyncSectors.classList.toggle('hidden', autoOn);
        el.btnSyncDaily.classList.toggle('hidden', autoOn);
        el.btnSyncHourly.classList.toggle('hidden', autoOn);
        el.btnSyncTickers.disabled = autoOn || s.running || Boolean(s.universeSyncedToday);
        if (el.btnSyncSectors) el.btnSyncSectors.disabled = autoOn || s.running || s.universeCount === 0 || Boolean(s.sectorsSyncedToday);
        el.btnSyncDaily.disabled = autoOn || s.running || !s.universeSyncedToday || Boolean(s.dailyUpToDate);
        el.btnSyncHourly.disabled = autoOn || s.running || !s.universeSyncedToday || s.hourlyTickersTotal === 0 || hourlyFull;

        if (!el.fetchingDropdownMenu?.classList.contains('hidden') || s.running || finishedNow) {
            loadSyncLogs();
        }

        if (finishedNow || enteredHourlyNow) {
            state.chartCache.clear();
            await Promise.all([loadWatchlist(true), loadScreener(true), loadAllStocks(true)]);
            pollAllStocksFetchStatus();
            if (localStorage.getItem('cr_active_module') === 'sentiment') {
                loadSentimentBreadth();
                loadIndicesSectors();
            }
        } else if (isSentimentRunning && (s.dailyDaysFetched ?? 0) !== lastSentimentDaysFetched) {
            lastSentimentDaysFetched = s.dailyDaysFetched ?? 0;
            if (localStorage.getItem('cr_active_module') === 'sentiment') {
                loadSentimentBreadth();
                loadIndicesSectors();
            }
        } else if (hourlyProgressed && state.activeTab !== 'logs' && state.selectedIndex >= 0 && state.activeSymbol) {
            const activeJustFetched = !state.chartCache.has(state.activeSymbol)
                || (s.message && s.message.includes(`(${state.activeSymbol})`));
            if (activeJustFetched) {
                state.chartCache.delete(state.activeSymbol);
                selectIndex(state.selectedIndex);
            }
        }
    } catch {
        // ignore transient poll error
    }
}

if (el.btnSyncCheck) {
    el.btnSyncCheck.addEventListener('click', async () => {
        el.syncStatusText.classList.remove('partial', 'complete', 'error', 'warn');
        el.syncStatusText.classList.add('running');
        el.syncStatusText.textContent = 'Checking Massive...';
        const res = await fetch('/api/sync/check', { method: 'POST' });
        if (!res.ok) {
            el.syncStatusText.classList.remove('running');
            el.syncStatusText.classList.add('error');
            el.syncStatusText.textContent = `Check failed (HTTP ${res.status}) - restart server?`;
            return;
        }
        pollSyncStatus();
    });
}

el.btnSyncTickers.addEventListener('click', async () => {
    await fetch('/api/sync/tickers', { method: 'POST' });
    pollSyncStatus();
});

if (el.btnSyncSectors) {
    el.btnSyncSectors.addEventListener('click', async () => {
        await fetch('/api/sync/sectors', { method: 'POST' });
        pollSyncStatus();
    });
}

el.btnSyncDaily.addEventListener('click', async () => {
    await fetch('/api/sync/daily', { method: 'POST' });
    pollSyncStatus();
});

el.btnSyncHourly.addEventListener('click', async () => {
    await fetch('/api/sync/hourly', { method: 'POST' });
    pollSyncStatus();
});

el.btnSyncStop.addEventListener('click', async () => {
    await fetch('/api/sync/stop', { method: 'POST' });
    pollSyncStatus();
});

if (el.btnSyncSentiment) {
    el.btnSyncSentiment.addEventListener('click', async () => {
        await fetch('/api/sync/sentiment-history', { method: 'POST' });
        pollSyncStatus();
    });
}

if (el.btnSyncSentimentStop) {
    el.btnSyncSentimentStop.addEventListener('click', async () => {
        await fetch('/api/sync/stop', { method: 'POST' });
        pollSyncStatus();
    });
}

el.toggleAutoSync.addEventListener('change', async () => {
    await fetch('/api/sync/auto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: el.toggleAutoSync.checked })
    });
    pollSyncStatus();
});

function formatDrawingTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = n => String(n).padStart(2, '0');
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function persistActiveSymbol(symbol) {
    if (symbol) {
        localStorage.setItem('cr_active_symbol', symbol);
    } else {
        localStorage.removeItem('cr_active_symbol');
    }
    syncUrlFromState();
}

async function openSymbolChart(symbol) {
    state.activeSymbol = symbol;
    persistActiveSymbol(symbol);
    if (el.drawingsListView) {
        el.drawingsListView.querySelectorAll('.drawing-history-row').forEach(r => {
            r.classList.toggle('selected', r.dataset.symbol === symbol);
        });
    }
    updateHeader({ symbol });

    if (state.activeFetchController) {
        state.activeFetchController.abort();
    }
    const controller = new AbortController();
    state.activeFetchController = controller;

    try {
        const data = await fetchChartData(symbol, controller.signal);
        if (state.activeSymbol !== symbol) return;
        renderChart({ symbol }, data);
    } catch (err) {
        if (err.name !== 'AbortError') {
            console.error(err);
        }
    }
}

async function loadDrawingHistory() {
    if (!el.drawingsListView) return;
    try {
        const res = await fetch('/api/drawings');
        if (!res.ok) return;
        const items = await res.json();
        if (el.drawingsCount) el.drawingsCount.textContent = items.length;
        if (el.drawingsToolbarCount) el.drawingsToolbarCount.textContent = `Ticker count: ${items.length}`;
        if (el.btnClearAllDrawings) el.btnClearAllDrawings.disabled = items.length === 0;

        if (items.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'drawing-history-empty';
            empty.textContent = 'No saved drawings.';
            el.drawingsListView.replaceChildren(empty);
            return;
        }

        const frag = document.createDocumentFragment();
        for (const item of items) {
            const row = document.createElement('div');
            row.className = 'drawing-history-row' + (item.symbol === state.activeSymbol ? ' selected' : '');
            row.dataset.symbol = item.symbol;

            const info = document.createElement('div');
            info.className = 'drawing-history-info';

            const sym = document.createElement('span');
            sym.className = 'drawing-history-sym';
            sym.textContent = item.symbol;

            const meta = document.createElement('span');
            meta.className = 'drawing-history-meta';
            const n = item.strokeCount || 0;
            const timeStr = formatDrawingTime(item.updatedAt);
            meta.textContent = `${n} stroke${n === 1 ? '' : 's'}${timeStr ? ' · ' + timeStr : ''}`;

            info.append(sym, meta);

            const clearBtn = document.createElement('button');
            clearBtn.className = 'drawing-history-clear';
            clearBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>`;
            clearBtn.title = `Clear drawings for ${item.symbol}`;
            clearBtn.setAttribute('aria-label', `Clear drawings for ${item.symbol}`);
            clearBtn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const res = await fetch(`/api/drawings/${encodeURIComponent(item.symbol)}`, { method: 'DELETE' });
                if (!res.ok) {
                    console.error('Failed to clear drawings for', item.symbol, res.status);
                    return;
                }
                state.drawingsCache.set(item.symbol, []);
                state.redoCache.delete(item.symbol);
                if (state.activeSymbol === item.symbol) {
                    renderDrawings();
                }
                await loadDrawingHistory();
            });

            row.append(info, clearBtn);
            row.addEventListener('click', () => openSymbolChart(item.symbol));
            frag.appendChild(row);
        }
        el.drawingsListView.replaceChildren(frag);
    } catch {
        // ignore transient fetch error
    }
}

el.btnClearLogs.addEventListener('click', async () => {
    if (!confirm('Are you sure you want to clear all sync logs?')) return;
    await fetch('/api/sync/logs', { method: 'DELETE' });
    renderedLogKeys = [];
    if (el.logsCount) el.logsCount.textContent = '0';
    if (el.syncLogCount) el.syncLogCount.textContent = 'Count: 0 / 3000';
    const empty = document.createElement('div');
    empty.className = 'log-entry';
    empty.innerHTML = '<span class="log-time">--:--:--</span><span class="log-msg INFO">No sync activity yet.</span>';
    el.syncLogView.replaceChildren(empty);
});

if (el.btnClearAllDrawings) {
    el.btnClearAllDrawings.addEventListener('click', async () => {
        if (!confirm('Clear all saved drawings across all symbols?')) return;
        const res = await fetch('/api/drawings', { method: 'DELETE' });
        if (!res.ok) {
            console.error('Failed to clear all drawings:', res.status);
            return;
        }
        state.drawingsCache.clear();
        state.redoCache.clear();
        renderDrawings();
        await loadDrawingHistory();
    });
}

function saveBatchFetchQueue() {
    localStorage.setItem('cr_batch_fetch_queue', JSON.stringify(state.batchFetchQueue));
    fetch('/api/batch-fetch/queue', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state.batchFetchQueue),
    }).catch(console.error);
}

async function loadBatchFetchQueue() {
    try {
        const res = await fetch('/api/batch-fetch/queue');
        if (res.ok) {
            const list = await res.json();
            if (Array.isArray(list) && list.length > 0) {
                state.batchFetchQueue = list.filter(s => typeof s === 'string' && s.trim()).map(s => s.trim().toUpperCase());
                localStorage.setItem('cr_batch_fetch_queue', JSON.stringify(state.batchFetchQueue));
                renderBatchFetchQueue();
                return;
            }
        }
    } catch (err) {
        console.error('Failed to load batch fetch queue from server', err);
    }

    try {
        const raw = JSON.parse(localStorage.getItem('cr_batch_fetch_queue') || '[]');
        state.batchFetchQueue = Array.isArray(raw)
            ? raw.filter(s => typeof s === 'string' && s.trim()).map(s => s.trim().toUpperCase())
            : [];
        if (state.batchFetchQueue.length > 0) {
            saveBatchFetchQueue();
        }
    } catch {
        state.batchFetchQueue = [];
    }
    renderBatchFetchQueue();
}

function addToBatchFetchQueue(symbols) {
    let added = 0;
    for (const sym of symbols) {
        if (sym && !state.batchFetchQueue.includes(sym)) {
            state.batchFetchQueue.push(sym);
            added++;
        }
    }
    if (added > 0) {
        saveBatchFetchQueue();
    }
    renderBatchFetchQueue();
}

function removeFromBatchFetchQueue(symbol) {
    state.batchFetchQueue = state.batchFetchQueue.filter(s => s !== symbol);
    saveBatchFetchQueue();
    renderBatchFetchQueue();
}

function clearBatchFetchQueue() {
    if (state.batchFetchRunning) return;
    state.batchFetchQueue = [];
    saveBatchFetchQueue();
    renderBatchFetchQueue();
}

function renderBatchFetchQueue() {
    const queue = state.batchFetchQueue;
    renderBatchStatusText();
    if (el.btnBatchFetchRun) {
        el.btnBatchFetchRun.disabled = state.batchFetchRunning || queue.length === 0 || countPendingBatchCalls() === 0;
    }
    if (el.btnBatchFetchStop) {
        el.btnBatchFetchStop.classList.toggle('hidden', !state.batchFetchRunning);
    }
    if (el.btnBatchFetchClear) {
        el.btnBatchFetchClear.disabled = state.batchFetchRunning || queue.length === 0;
    }
    if (!el.batchFetchList) return;

    if (queue.length === 0) {
        el.batchFetchList.innerHTML = '<div class="log-entry"><span class="log-msg INFO">Right-click stocks in Watchlist to add them here.</span></div>';
        return;
    }

    const frag = document.createDocumentFragment();
    for (const sym of queue) {
        const row = document.createElement('div');
        row.className = 'batch-fetch-row';

        const symEl = document.createElement('span');
        symEl.className = 'batch-fetch-sym';
        symEl.textContent = sym;

        const tfStates = [
            { label: 'D', fetched: isTimeframeFetched(sym, 'D') },
            { label: '1h', fetched: isTimeframeFetched(sym, 'H') },
            { label: '15m', fetched: isTimeframeFetched(sym, '15m') },
            { label: '1m', fetched: isTimeframeFetched(sym, '1m') },
        ];
        const tfCells = tfStates.map(tf => {
            const item = document.createElement('span');
            item.className = `batch-tf-item${tf.fetched ? ' fetched' : ''}`;
            const dot = document.createElement('span');
            dot.className = 'batch-tf-dot';
            const txt = document.createElement('span');
            txt.textContent = tf.label;
            item.append(dot, txt);
            return item;
        });

        const rmBtn = document.createElement('button');
        rmBtn.className = 'batch-remove-btn';
        rmBtn.title = `Remove ${sym}`;
        rmBtn.setAttribute('aria-label', `Remove ${sym}`);
        rmBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>`;
        rmBtn.disabled = state.batchFetchRunning;
        rmBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            removeFromBatchFetchQueue(sym);
        });

        row.append(symEl, ...tfCells, rmBtn);
        row.addEventListener('click', () => openSymbolChart(sym));
        frag.appendChild(row);
    }
    el.batchFetchList.replaceChildren(frag);
}

let lastBatchStatus = null;
let batchPollTimer = null;

function estimateBatchTimeSec(callsNeeded, forceZeroFree = false) {
    if (callsNeeded <= 0) return 0;
    const s = lastSyncStatus;
    const max = s?.maxCallsPerMinute || 5;
    const used = forceZeroFree ? max : Math.min(max, s?.callsInLastMinute || 0);
    const left = Math.max(0, max - used);
    if (callsNeeded <= left) return 0;
    const refreshSec = (s?.nextSlotFreeEpochMs && s.nextSlotFreeEpochMs > Date.now())
        ? Math.ceil((s.nextSlotFreeEpochMs - Date.now()) / 1000)
        : 60;
    const remainingAfterFree = callsNeeded - left;
    return refreshSec + Math.floor((remainingAfterFree - 1) / max) * 60;
}

function countPendingBatchCalls() {
    const tfs = ['D', 'H', '15m', '1m'];
    let count = 0;
    for (const sym of state.batchFetchQueue) {
        for (const tf of tfs) {
            if (!isTimeframeFetched(sym, tf)) count++;
        }
    }
    return count;
}

function renderFetchingTabCount() {
    if (!el.batchFetchCount) return;
    const fetched = lastSyncStatus?.hourlyTickersFetched ?? 0;
    const total = lastSyncStatus?.hourlyTickersTotal ?? 0;
    if (el.batchFetchProgress && el.batchFetchQueued) {
        el.batchFetchProgress.textContent = `${fetched}/${total}`;
        el.batchFetchQueued.textContent = String(state.batchFetchQueue.length);
    } else {
        el.batchFetchCount.textContent = `${fetched}/${total} (${state.batchFetchQueue.length})`;
    }
}

function renderBatchStatusText() {
    renderFetchingTabCount();
    const s = lastBatchStatus;
    const totalSlots = state.batchFetchQueue.length * 4;
    const needed = countPendingBatchCalls();
    const greenCount = Math.max(0, totalSlots - needed);
    const pct = totalSlots > 0 ? Math.min(100, Math.round((greenCount / totalSlots) * 100)) : 0;

    if (el.batchCallTimer) {
        el.batchCallTimer.textContent = `${greenCount}/${totalSlots} calls`;
        el.batchCallTimer.classList.toggle('cooling', Boolean(s && s.running));
    }
    if (el.batchPctText) el.batchPctText.textContent = `${pct}%`;
    if (el.batchProgressFill) el.batchProgressFill.style.width = `${pct}%`;

    if (!el.batchFetchStatus) return;
    if (s && s.running) {
        const remainingCalls = Math.max(0, (s.total || 0) - (s.completed || 0));
        const waitSec = (s.nextCallAtEpochMs && s.nextCallAtEpochMs > Date.now())
            ? Math.ceil((s.nextCallAtEpochMs - Date.now()) / 1000)
            : 0;
        const etaSec = estimateBatchTimeSec(remainingCalls, waitSec > 0);
        const totalLeft = Math.max(etaSec, waitSec);
        el.batchFetchStatus.textContent = totalLeft > 0 ? `~${formatDuration(totalLeft)} left` : 'Finishing...';
    } else if (state.batchFetchQueue.length === 0) {
        el.batchFetchStatus.textContent = 'Batch queue: 0';
    } else if (needed === 0) {
        el.batchFetchStatus.textContent = 'All fetched';
    } else {
        const etaSec = estimateBatchTimeSec(needed);
        el.batchFetchStatus.textContent = etaSec > 0 ? `~${formatDuration(etaSec)}` : 'Instant';
    }
}

function updateFetchingTabHighlight() {
    if (!el.btnFetchingDropdown) return;
    const isActive = Boolean(lastSyncStatus?.running || state.batchFetchRunning || state.allStocksFetchRunning);
    el.btnFetchingDropdown.classList.toggle('fetching-active', isActive);
}

async function pollBatchFetchStatus() {
    try {
        const res = await fetch('/api/batch-fetch/status');
        if (!res.ok) return;
        const s = await res.json();
        const wasRunning = state.batchFetchRunning;
        lastBatchStatus = s;
        state.batchFetchRunning = Boolean(s.running);

        if (s.availability) {
            state.serverCachedTfs.D = new Set(s.availability.D || []);
            state.serverCachedTfs['15m'] = new Set(s.availability['15m'] || []);
            state.serverCachedTfs['1m'] = new Set(s.availability['1m'] || []);
        }

        renderBatchStatusText();
        renderBatchFetchQueue();
        updateTimeframeFetchedIndicators();
        updateFetchingTabHighlight();

        if (state.batchFetchRunning) {
            pollSyncStatus();
            if (!el.fetchingDropdownMenu?.classList.contains('hidden')) loadSyncLogs();
            if (!batchPollTimer) {
                batchPollTimer = setInterval(pollBatchFetchStatus, 1000);
            }
        } else if (!state.batchFetchRunning && batchPollTimer) {
            clearInterval(batchPollTimer);
            batchPollTimer = null;
            if (wasRunning) {
                loadWatchlist();
                loadScreener();
                pollSyncStatus();
                if (!el.fetchingDropdownMenu?.classList.contains('hidden')) loadSyncLogs();
            }
        }
    } catch {
        // ignore
    }
}

async function runBatchFetch() {
    if (state.batchFetchRunning || state.batchFetchQueue.length === 0) return;
    try {
        const res = await fetch('/api/batch-fetch/start', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ symbols: state.batchFetchQueue }),
        });
        if (!res.ok) {
            if (el.batchFetchStatus) el.batchFetchStatus.textContent = `Batch error: HTTP ${res.status}`;
            return;
        }
        await pollBatchFetchStatus();
    } catch (err) {
        console.error('Failed to start batch fetch:', err);
        if (el.batchFetchStatus) el.batchFetchStatus.textContent = `Batch error: ${err.message}`;
    }
}

if (el.btnBatchFetchRun) el.btnBatchFetchRun.addEventListener('click', runBatchFetch);
if (el.btnBatchFetchStop) el.btnBatchFetchStop.addEventListener('click', async () => {
    try {
        await fetch('/api/batch-fetch/stop', { method: 'POST' });
        await pollBatchFetchStatus();
    } catch (err) {
        console.error('Failed to stop batch fetch:', err);
    }
});
if (el.btnBatchFetchClear) el.btnBatchFetchClear.addEventListener('click', clearBatchFetchQueue);

let lastAllStocksStatus = null;
let allStocksPollTimer = null;

function renderAllStocksFetchStatus() {
    const s = lastAllStocksStatus;
    const running = Boolean(s && s.running);
    const total = s?.total ?? 0;
    const completed = s?.completed ?? 0;
    const pct = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;

    if (el.allStocksCallTimer) {
        el.allStocksCallTimer.textContent = `${completed}/${total} calls`;
        el.allStocksCallTimer.classList.toggle('cooling', running);
    }
    if (el.allStocksPctText) el.allStocksPctText.textContent = `${pct}%`;
    if (el.allStocksProgressFill) el.allStocksProgressFill.style.width = `${pct}%`;

    if (el.btnAllStocksFetchRun) {
        el.btnAllStocksFetchRun.disabled = running || total === 0 || completed >= total;
    }
    if (el.btnAllStocksFetchStop) {
        el.btnAllStocksFetchStop.classList.toggle('hidden', !running);
    }

    if (!el.allStocksFetchStatus) return;
    if (running) {
        const remainingCalls = Math.max(0, total - completed);
        const waitSec = (s.nextCallAtEpochMs && s.nextCallAtEpochMs > Date.now())
            ? Math.ceil((s.nextCallAtEpochMs - Date.now()) / 1000)
            : 0;
        const etaSec = estimateBatchTimeSec(remainingCalls, waitSec > 0);
        const totalLeft = Math.max(etaSec, waitSec);
        el.allStocksFetchStatus.textContent = totalLeft > 0 ? `~${formatDuration(totalLeft)} left` : 'Finishing...';
    } else if (total === 0) {
        el.allStocksFetchStatus.textContent = 'US stocks: 0';
    } else if (completed >= total) {
        el.allStocksFetchStatus.textContent = 'All fetched';
    } else {
        const remainingCalls = Math.max(0, total - completed);
        const etaSec = estimateBatchTimeSec(remainingCalls);
        el.allStocksFetchStatus.textContent = etaSec > 0 ? `~${formatDuration(etaSec)}` : 'Instant';
    }
}

async function pollAllStocksFetchStatus() {
    try {
        const res = await fetch('/api/all-stocks-fetch/status');
        if (!res.ok) return;
        const s = await res.json();
        const wasRunning = state.allStocksFetchRunning;
        lastAllStocksStatus = s;
        state.allStocksFetchRunning = Boolean(s.running);

        renderAllStocksFetchStatus();
        updateFetchingTabHighlight();

        if (state.allStocksFetchRunning) {
            pollSyncStatus();
            if (!el.fetchingDropdownMenu?.classList.contains('hidden')) loadSyncLogs();
            if (!allStocksPollTimer) {
                allStocksPollTimer = setInterval(pollAllStocksFetchStatus, 1000);
            }
        } else if (!state.allStocksFetchRunning && allStocksPollTimer) {
            clearInterval(allStocksPollTimer);
            allStocksPollTimer = null;
            if (wasRunning) {
                loadWatchlist();
                loadScreener();
                pollSyncStatus();
                if (!el.fetchingDropdownMenu?.classList.contains('hidden')) loadSyncLogs();
            }
        }
    } catch {
        // ignore
    }
}

async function runAllStocksFetch() {
    if (state.allStocksFetchRunning) return;
    try {
        const res = await fetch('/api/all-stocks-fetch/start', { method: 'POST' });
        if (!res.ok) {
            if (el.allStocksFetchStatus) el.allStocksFetchStatus.textContent = `Fetch error: HTTP ${res.status}`;
            return;
        }
        await pollAllStocksFetchStatus();
    } catch (err) {
        console.error('Failed to start all US stocks fetch:', err);
        if (el.allStocksFetchStatus) el.allStocksFetchStatus.textContent = `Fetch error: ${err.message}`;
    }
}

if (el.btnAllStocksFetchRun) el.btnAllStocksFetchRun.addEventListener('click', runAllStocksFetch);
if (el.btnAllStocksFetchStop) el.btnAllStocksFetchStop.addEventListener('click', async () => {
    try {
        await fetch('/api/all-stocks-fetch/stop', { method: 'POST' });
        await pollAllStocksFetchStatus();
    } catch (err) {
        console.error('Failed to stop all US stocks fetch:', err);
    }
});

let isFetchPollTimer = null;

async function pollIndicesSectorsFetchStatus() {
    try {
        const res = await fetch('/api/indices-sectors-fetch/status');
        if (!res.ok) return;
        const s = await res.json();
        const total = s.total || 14;
        const completed = s.completed || 0;
        const etfsReady = s.etfsReady || 0;
        const minDays = s.minDays || 0;
        const isMissing = s.missingNewDays ?? 0;
        const isNewBadge = document.getElementById('is-new-missing-badge');
        if (isNewBadge) {
            isNewBadge.textContent = isMissing > 0
                ? `${isMissing} day${isMissing === 1 ? '' : 's'} missing`
                : 'Up to date';
            isNewBadge.style.color = isMissing > 0 ? '#facc15' : '';
        }
        const toggleIsAuto = document.getElementById('toggle-is-auto-sync');
        if (toggleIsAuto && !isUpdatingIsAuto) toggleIsAuto.checked = Boolean(s.autoSyncEnabled);
        const btnIsNew = document.getElementById('btn-sync-is-new');
        if (btnIsNew) btnIsNew.disabled = s.running || isMissing === 0;

        const pct = s.running
            ? Math.min(100, Math.round((completed / total) * 100))
            : (minDays > 0 ? 100 : 0);
        if (el.isSyncStatusText) {
            el.isSyncStatusText.textContent = s.running
                ? (s.message || `${completed} / ${total}`)
                : `${minDays} days`;
        }
        if (el.isPctText) el.isPctText.textContent = `${pct}%`;
        if (el.isProgressFill) el.isProgressFill.style.width = `${pct}%`;
        if (el.isProgressEta) {
            if (s.running) {
                const rem = Math.max(0, total - completed);
                const etaSec = rem * 12;
                const mins = Math.ceil(etaSec / 60);
                el.isProgressEta.textContent = etaSec >= 60 ? `~${mins}m left` : `~${etaSec}s left`;
            } else {
                el.isProgressEta.textContent = (etfsReady >= total && minDays > 0) ? 'Synced' : 'Ready';
            }
        }
        if (el.btnSyncIs) {
            el.btnSyncIs.disabled = s.running;
        }
        if (el.btnSyncIsStop) {
            el.btnSyncIsStop.classList.toggle('hidden', !s.running);
        }
        if (s.running && !isFetchPollTimer) {
            isFetchPollTimer = setInterval(pollIndicesSectorsFetchStatus, 2000);
        } else if (!s.running && isFetchPollTimer) {
            clearInterval(isFetchPollTimer);
            isFetchPollTimer = null;
            if (document.body.classList.contains('non-charting-mode') && !el.indicesSectorsView?.classList.contains('hidden')) {
                loadIndicesSectors();
            }
        }
    } catch {
        // ignore
    }
}

const btnSyncSentimentNewEl = document.getElementById('btn-sync-sentiment-new');
if (btnSyncSentimentNewEl) {
    btnSyncSentimentNewEl.addEventListener('click', async () => {
        btnSyncSentimentNewEl.disabled = true;
        await fetch('/api/sync/sentiment-new', { method: 'POST' });
        pollSyncStatus();
    });
}

let isUpdatingSentimentAuto = false;
const toggleSentimentAutoEl = document.getElementById('toggle-sentiment-auto-sync');
if (toggleSentimentAutoEl) {
    toggleSentimentAutoEl.addEventListener('change', async () => {
        isUpdatingSentimentAuto = true;
        try {
            await fetch('/api/sync/sentiment-auto', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ enabled: toggleSentimentAutoEl.checked }),
            });
            await pollSyncStatus();
        } finally {
            isUpdatingSentimentAuto = false;
        }
    });
}

const btnSyncIsNewEl = document.getElementById('btn-sync-is-new');
if (btnSyncIsNewEl) {
    btnSyncIsNewEl.addEventListener('click', async () => {
        btnSyncIsNewEl.disabled = true;
        await fetch('/api/indices-sectors-fetch/new', { method: 'POST' });
        pollIndicesSectorsFetchStatus();
    });
}

let isUpdatingIsAuto = false;
const toggleIsAutoEl = document.getElementById('toggle-is-auto-sync');
if (toggleIsAutoEl) {
    toggleIsAutoEl.addEventListener('change', async () => {
        isUpdatingIsAuto = true;
        try {
            await fetch('/api/indices-sectors-fetch/auto', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ enabled: toggleIsAutoEl.checked }),
            });
            await pollIndicesSectorsFetchStatus();
        } finally {
            isUpdatingIsAuto = false;
        }
    });
}

if (el.btnSyncIs) {
    el.btnSyncIs.addEventListener('click', async () => {
        try {
            await fetch('/api/indices-sectors-fetch/start', { method: 'POST' });
            await pollIndicesSectorsFetchStatus();
        } catch (err) {
            console.error('Failed to start Indices & Sectors 400d fetch:', err);
        }
    });
}
if (el.btnSyncIsStop) {
    el.btnSyncIsStop.addEventListener('click', async () => {
        try {
            await fetch('/api/indices-sectors-fetch/stop', { method: 'POST' });
            await pollIndicesSectorsFetchStatus();
        } catch (err) {
            console.error('Failed to stop Indices & Sectors 400d fetch:', err);
        }
    });
}

async function loadChartAvailability() {
    try {
        const res = await fetch('/api/charts/availability');
        if (!res.ok) return;
        const data = await res.json();
        state.serverCachedTfs.D = new Set(data.D || []);
        state.serverCachedTfs['15m'] = new Set(data['15m'] || []);
        state.serverCachedTfs['1m'] = new Set(data['1m'] || []);
        updateTimeframeFetchedIndicators();
        renderBatchFetchQueue();
    } catch {
        // ignore
    }
}

function renderBackupStatus(status) {
    if (!el.backupStatusText || !el.btnBackupRestore) return;
    if (!status || !status.exists) {
        el.backupStatusText.textContent = 'No backup yet';
        el.btnBackupRestore.disabled = true;
        return;
    }
    const dt = status.backedUpAt ? new Date(status.backedUpAt) : null;
    const pad = n => String(n).padStart(2, '0');
    const stamp = dt ? `${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} ${pad(dt.getHours())}:${pad(dt.getMinutes())}` : '';
    const tickers = Number(status.tickerCount || 0).toLocaleString();
    el.backupStatusText.textContent = `Saved ${stamp} (${tickers} tickers)`;
    el.btnBackupRestore.disabled = false;
}

async function loadBackupStatus() {
    try {
        const res = await fetch('/api/backup/status');
        if (!res.ok) return;
        renderBackupStatus(await res.json());
    } catch {
        // ignore
    }
}

if (el.btnBackupNow) {
    el.btnBackupNow.addEventListener('click', async () => {
        el.btnBackupNow.disabled = true;
        if (el.backupStatusText) el.backupStatusText.textContent = 'Saving backup...';
        try {
            const res = await fetch('/api/backup/screener', { method: 'POST' });
            if (res.ok) {
                renderBackupStatus(await res.json());
            } else if (el.backupStatusText) {
                el.backupStatusText.textContent = `Backup failed (${res.status})`;
            }
        } catch (err) {
            if (el.backupStatusText) el.backupStatusText.textContent = `Backup error: ${err.message}`;
        } finally {
            el.btnBackupNow.disabled = false;
        }
    });
}

if (el.btnBackupRestore) {
    el.btnBackupRestore.addEventListener('click', async () => {
        if (!confirm('Restore ticker, daily_bar & hourly_bar from the backup schema? Current screener/bar data will be replaced.')) return;
        el.btnBackupRestore.disabled = true;
        if (el.btnBackupNow) el.btnBackupNow.disabled = true;
        if (el.backupStatusText) el.backupStatusText.textContent = 'Restoring backup...';
        try {
            const res = await fetch('/api/backup/screener/restore', { method: 'POST' });
            if (!res.ok) {
                if (el.backupStatusText) el.backupStatusText.textContent = `Restore failed (${res.status})`;
                return;
            }
            const status = await res.json();
            state.freshHourlySymbols.clear();
            state.chartCache.clear();
            state.chartDailyCache.clear();
            state.chart15mCache.clear();
            state.chart1mCache.clear();
            await Promise.all([loadScreener(), loadAllStocks(), loadWatchlist(), loadChartAvailability()]);
            renderList();
            if (state.activeSymbol) {
                openSymbolChart(state.activeSymbol);
            }
            renderBackupStatus(status);
        } catch (err) {
            if (el.backupStatusText) el.backupStatusText.textContent = `Restore error: ${err.message}`;
        } finally {
            if (el.btnBackupNow) el.btnBackupNow.disabled = false;
        }
    });
}

if (el.btnClearDb) {
    el.btnClearDb.addEventListener('click', async () => {
        const typed = prompt('Clear the entire database? This will delete all tickers, bars, watchlist items, drawings, and sync logs.\n\nType "clear" and press Enter to confirm:');
        if (typed === null || typed.trim().toLowerCase() !== 'clear') return;
        el.btnClearDb.disabled = true;
        try {
            const res = await fetch('/api/database', { method: 'DELETE' });
            if (!res.ok) {
                console.error('Failed to clear database:', res.status);
                return;
            }
            state.drawingsCache.clear();
            state.redoCache.clear();
            state.freshHourlySymbols.clear();
            state.chartCache.clear();
            state.chartDailyCache.clear();
            state.chart15mCache.clear();
            state.chart1mCache.clear();
            localStorage.removeItem('cr_watchlist_sections');
            localStorage.removeItem('cr_batch_fetch_queue');
            renderDrawings();
            await Promise.all([loadWatchlist(), loadWatchlistSections(), loadBatchFetchQueue(), loadScreener(), loadAllStocks(), loadDrawingHistory(), loadSyncLogs(), loadChartAvailability(), loadBackupStatus()]);
            pollAllStocksFetchStatus();
        } finally {
            el.btnClearDb.disabled = false;
        }
    });
}

if (el.btnShutdownServer) {
    el.btnShutdownServer.addEventListener('click', async () => {
        if (!confirm('Shut down the server?')) return;
        el.btnShutdownServer.disabled = true;
        el.btnShutdownServer.textContent = 'Shutting Down...';
        try {
            await fetch('/api/shutdown', { method: 'POST' });
            el.btnShutdownServer.textContent = 'Server Stopped';
        } catch {
            el.btnShutdownServer.textContent = 'Server Stopped';
        }
    });
}

// --- Init ---
(async function init() {
    resizeDrawCanvas();
    applyTimeframeUi(state.timeframe);
    pollSyncStatus();
    pollBatchFetchStatus();
    fetch('/api/version')
        .then(r => r.ok ? r.json() : null)
        .then(v => {
            if (v && v.version && el.appVersion) {
                const verLine = v.version
                    .split(/\r?\n/)
                    .map(s => s.trim())
                    .find(Boolean);
                if (verLine) el.appVersion.textContent = verLine;
            }
        })
        .catch(() => { });
    const savedListTab = localStorage.getItem('cr_active_list_tab');
    state.activeListTab = (savedListTab === 'watchlist' || savedListTab === 'screener' || savedListTab === 'all-stocks' || savedListTab === 'indices-sectors')
        ? savedListTab
        : 'screener';
    const savedTab = localStorage.getItem('cr_active_tab');
    const initialTab = (savedTab === 'watchlist' || savedTab === 'screener' || savedTab === 'all-stocks' || savedTab === 'indices-sectors' || savedTab === 'drawings' || savedTab === 'fetching')
        ? savedTab
        : 'screener';
    applyTabUi(initialTab);
    renderBatchFetchQueue();
    renderAllStocksFetchStatus();
    if (initialTab === 'logs') {
        loadSyncLogs();
    } else if (initialTab === 'drawings') {
        loadDrawingHistory();
    }

    state.screenerSymbol = localStorage.getItem('cr_screener_symbol');
    state.watchlistSymbol = localStorage.getItem('cr_watchlist_symbol');
    state.allStocksSymbol = localStorage.getItem('cr_all_stocks_symbol');
    state.indicesSectorsSymbol = localStorage.getItem('cr_indices_sectors_symbol');
    const initRoute = parseRouteFromLocation();
    const savedSymbol = initRoute.symbol || localStorage.getItem('cr_active_symbol');
    if (savedSymbol) {
        state.activeSymbol = savedSymbol;
    }
    syncUrlFromState();

    if (state.activeSymbol) {
        openSymbolChart(state.activeSymbol);
    }

    const watchlistPromise = Promise.all([loadWatchlist(), loadWatchlistSections()]);
    const screenerPromise = loadScreener();
    const allStocksPromise = loadAllStocks();
    loadBatchFetchQueue();
    loadDrawingHistory();
    loadSyncLogs();
    loadChartAvailability();
    loadBackupStatus();
    loadSentimentBreadth();
    loadIndicesSectors();

    if (initialTab === 'watchlist') {
        await watchlistPromise;
    } else if (initialTab === 'screener') {
        await screenerPromise;
    } else if (initialTab === 'all-stocks') {
        await allStocksPromise;
    }

    pollSyncStatus();
    pollBatchFetchStatus();
    pollAllStocksFetchStatus();
    pollIndicesSectorsFetchStatus();
    if (initialTab !== 'logs' && initialTab !== 'drawings' && initialTab !== 'fetching') {
        switchTab(initialTab);
        restoreListScroll(initialTab);
        if (state.activeSymbol) {
            const idx = getActiveRows().findIndex(r => r.symbol === state.activeSymbol);
            if (idx >= 0) {
                state.selectedIndex = idx;
                renderList();
            }
        }
    }
    isListScrollInitialized = true;
    pollSyncStatus();
    pollBatchFetchStatus();
    setInterval(pollSyncStatus, 2000);
    setInterval(renderSyncStatusText, 1000);
    updateChartClock();
    updateMarketStatusPill();
    setInterval(() => {
        updateChartClock();
        updateMarketStatusPill();
    }, 1000);
})();

const etStatusFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hour12: false,
});

const etWeekdayFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    weekday: 'long',
});

function getUsDayStatus(year, monthIdx, day) {
    const iso = fmtIsoDate(year, monthIdx, day);
    const { closed, early } = getUsMarketHolidays(year);
    if (closed.has(iso)) {
        return { kind: 'closed', label: 'Closed', detail: `${closed.get(iso)} (Closed)` };
    }
    if (early.has(iso)) {
        return { kind: 'early', label: 'Early Close', detail: `${early.get(iso)} (Early Close 1:00 PM ET)` };
    }
    return { kind: 'open', label: 'Open', detail: 'Regular Hours (9:30 AM – 4:00 PM ET)' };
}

function updateMarketStatusPill() {
    if (!el.hdrMarketStatus) return;
    const parts = {};
    for (const p of etStatusFormatter.formatToParts(new Date())) {
        if (p.type !== 'literal') parts[p.type] = p.value;
    }
    const year = Number(parts.year);
    const month = Number(parts.month);
    const day = Number(parts.day);
    const hour = Number(parts.hour) % 24;
    const minute = Number(parts.minute);
    const mins = hour * 60 + minute;
    const baseUtc = Date.UTC(year, month - 1, day);

    const getDayInfo = (offset) => {
        const dt = new Date(baseUtc + offset * 86400000);
        const wd = dt.getUTCDay();
        const y = dt.getUTCFullYear();
        const m = dt.getUTCMonth();
        const d = dt.getUTCDate();
        return {
            offset,
            wd,
            dayShort: etWeekdayFormatter.format(dt),
            iso: fmtIsoDate(y, m, d),
            ...getUsDayStatus(y, m, d),
        };
    };

    const todayInfo = getDayInfo(0);
    const todayIsWeekend = todayInfo.wd === 0 || todayInfo.wd === 6;
    const todayCloseMins = todayInfo.kind === 'early' ? 13 * 60 : 16 * 60;
    const afterCloseToday = !todayIsWeekend && (todayInfo.kind === 'closed' ? mins >= 16 * 60 : mins >= todayCloseMins);

    let anchorOffset = 0;
    if (todayIsWeekend || afterCloseToday) {
        for (let off = 1; off <= 4; off++) {
            const info = getDayInfo(off);
            if (info.wd !== 0 && info.wd !== 6) {
                anchorOffset = off;
                break;
            }
        }
    }

    const anchor = getDayInfo(anchorOffset);
    const fmtDay = (d) => d.kind === 'open' ? d.dayShort : `${d.dayShort} · ${d.label}`;
    const pillParts = [fmtDay(anchor)];

    const fmtCountdown = (totalMins) => {
        const d = Math.floor(totalMins / 1440);
        const h = Math.floor((totalMins % 1440) / 60);
        const m = totalMins % 60;
        const parts = [];
        if (d > 0) parts.push(`${d}d`);
        if (d > 0 || h > 0) parts.push(`${h}h`);
        parts.push(`${m}m`);
        return parts.join(' ');
    };

    let tooltipText = '';
    if (!todayIsWeekend && todayInfo.kind !== 'closed' && mins >= 570 && mins < todayCloseMins) {
        tooltipText = `Open · Closes in ${fmtCountdown(todayCloseMins - mins)}`;
    } else {
        let openOffset = null;
        for (let off = (todayIsWeekend || todayInfo.kind === 'closed' || mins >= 570) ? 1 : 0; off <= 10; off++) {
            const info = getDayInfo(off);
            if (info.wd === 0 || info.wd === 6 || info.kind === 'closed') continue;
            openOffset = off;
            break;
        }
        const totalDiffMins = openOffset !== null ? (openOffset * 1440 + 570 - mins) : 0;
        tooltipText = `Opens in ${fmtCountdown(Math.max(0, totalDiffMins))}`;
    }

    if (anchor.kind === 'open') {
        for (let off = anchorOffset + 1; off <= anchorOffset + 6; off++) {
            const next = getDayInfo(off);
            if (next.wd === 0 || next.wd === 6) continue;
            if (next.kind === 'closed' || next.kind === 'early') {
                pillParts.push(`${next.dayShort} · ${next.label}`);
                break;
            }
        }
    } else {
        for (let off = anchorOffset + 1; off <= anchorOffset + 4; off++) {
            const next = getDayInfo(off);
            if (next.wd === 0 || next.wd === 6) continue;
            pillParts.push(fmtDay(next));
            break;
        }
    }

    el.hdrMarketStatus.className = `hdr-market-status ${anchor.kind}`;
    el.hdrMarketStatus.textContent = pillParts.join(' · ');
    el.hdrMarketStatus.setAttribute('data-tooltip', tooltipText);
    el.hdrMarketStatus.removeAttribute('title');
}

updateMarketStatusPill();

function updateChartClock() {
    if (!el.chartClock) return;
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    el.chartClock.innerHTML = `${hh}<span class="chart-clock-sep">:</span>${mm}<span class="chart-clock-sep">:</span>${ss}`;
}
