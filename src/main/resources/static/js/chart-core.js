import { ctx, el, state } from './state.js';
import { renderDrawings, resizeDrawCanvas } from './drawings.js';

// --- Single Persistent Lightweight Charts Instance (Pure Candles: no grid, no volume, no price/date axis, no dotted line) ---
export const chart = LightweightCharts.createChart(el.chartContainer, {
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

export const candleSeries = chart.addCandlestickSeries({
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

export const MA_CONFIGS = [
    { period: 10, color: '#ffffff' },
    { period: 20, color: '#facc15' },
    { period: 50, color: '#ef5350' },
    { period: 200, color: '#3b82f6' },
];

export const maSeriesList = MA_CONFIGS.map(cfg => ({
    period: cfg.period,
    series: chart.addLineSeries({
        color: cfg.color,
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
    }),
}));

ctx.lodSegments = [];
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
ctx.showLodIndicator = localStorage.getItem('cr_ind_lod') === 'true';

function applyIndicatorVisibility(redraw = true) {
    maSeriesList.forEach(({ period, series }) => series.applyOptions({ visible: Boolean(chartMaVis[period]) }));
    document.querySelectorAll('.btn-ind[data-ind-ma]').forEach(btn => {
        const p = Number(btn.dataset.indMa);
        btn.classList.toggle('active', Boolean(chartMaVis[p]));
    });
    if (el.btnIndLod) el.btnIndLod.classList.toggle('active', ctx.showLodIndicator);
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
        ctx.showLodIndicator = !ctx.showLodIndicator;
        localStorage.setItem('cr_ind_lod', String(ctx.showLodIndicator));
        applyIndicatorVisibility();
    });
}

export function computeSmaData(bars, period) {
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

export function computeLodSegments(bars) {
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

export const volumeChart = LightweightCharts.createChart(el.volumeContainer, {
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

export const volumeSeries = volumeChart.addHistogramSeries({
    priceFormat: { type: 'volume' },
    priceLineVisible: false,
    lastValueVisible: false,
});

export const volumeAvgSeries = volumeChart.addLineSeries({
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

ctx.volumeBarStats = [];
ctx.volumeBarIndexByTime = new Map();
ctx.activeChartMarketCap = null;
ctx.activeChartPrice = null;

export function updateSizeCalculator() {
    if (el.calcStockPrice) {
        el.calcStockPrice.textContent = ctx.activeChartPrice > 0 ? `$${ctx.activeChartPrice.toFixed(2)}` : '—';
    }
    if (!el.calcAccountSize) return;
    const account = parseFloat(el.calcAccountSize.value);
    const sharesNum = (Number.isFinite(account) && account > 0 && ctx.activeChartPrice > 0)
        ? (account / ctx.activeChartPrice).toFixed(2)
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

export function updateVolumeStats(index) {
    if (!el.volumeStats) return;
    if (!ctx.volumeBarStats.length || index < 0 || index >= ctx.volumeBarStats.length) {
        el.volumeStats.classList.add('hidden');
        return;
    }
    const s = ctx.volumeBarStats[index];
    const rvolText = s.relVol != null ? `${s.relVol.toFixed(2)}x` : '—';
    if (el.volStatDv) el.volStatDv.textContent = formatCompactDollarVol(s.dollarVol);
    if (el.volStatAvg) el.volStatAvg.textContent = formatCompactDollarVol(s.avgDollarVol20);
    if (el.volStatAdr) el.volStatAdr.textContent = `${s.adrPct20.toFixed(2)}%`;
    if (el.volStatRvol) el.volStatRvol.textContent = rvolText;
    if (el.volStatMcap) el.volStatMcap.textContent = ctx.activeChartMarketCap ? formatCompactDollarVol(ctx.activeChartMarketCap) : '—';
    el.volumeStats.classList.remove('hidden');
}

ctx.ignoreRangeChange = false;
ctx.hasChartData = false;
ctx.chartTimeMeta = { firstTime: 0, lastTime: 0, lastIndex: -1, stepSeconds: 3600, bars: [] };

export function computeChartTimeMeta(bars) {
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

export function logicalToTimestamp(logical) {
    if (!ctx.hasChartData || ctx.chartTimeMeta.lastIndex < 0) return null;
    const idx = Math.round(logical);
    if (idx >= 0 && idx < ctx.chartTimeMeta.bars.length) {
        return ctx.chartTimeMeta.bars[idx].time;
    }
    if (idx > ctx.chartTimeMeta.lastIndex) {
        return ctx.chartTimeMeta.lastTime + (idx - ctx.chartTimeMeta.lastIndex) * ctx.chartTimeMeta.stepSeconds;
    }
    if (idx < 0) {
        return ctx.chartTimeMeta.firstTime + idx * ctx.chartTimeMeta.stepSeconds;
    }
    return null;
}






























let chartPushedLeft = false;
let pushedLeftPrevScrollPos = 12;
ctx.lockChartZoom = localStorage.getItem('cr_lock_zoom') === 'true';

function applyLockZoomUi(locked) {
    ctx.lockChartZoom = locked;
    if (!el.btnChartLockZoom) return;
    el.btnChartLockZoom.classList.toggle('active', locked);
    el.btnChartLockZoom.setAttribute('aria-pressed', locked ? 'true' : 'false');
    const label = locked
        ? 'Zoom locked when switching stocks (click to unlock)'
        : 'Keep zoom level when switching stocks';
    el.btnChartLockZoom.title = label;
}
applyLockZoomUi(ctx.lockChartZoom);

if (el.btnChartLockZoom) {
    el.btnChartLockZoom.addEventListener('click', () => {
        const next = !ctx.lockChartZoom;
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

export function resetChartView(options) {
    const preservePushLeft = options && options.preservePushLeft === true;
    const preserveZoom = (options && typeof options.preserveZoom === 'boolean')
        ? options.preserveZoom
        : ctx.lockChartZoom;
    ctx.ignoreRangeChange = true;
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
        ctx.ignoreRangeChange = false;
    });
}

if (el.btnChartReset) {
    el.btnChartReset.addEventListener('click', resetChartView);
}

if (el.btnChartPushLeft) {
    el.btnChartPushLeft.addEventListener('click', () => {
        if (!ctx.hasChartData) return;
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
    if (!ctx.hasChartData || e.deltaY === 0) return;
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

export function syncOverlayRightOffset() {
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
    if (!ctx.ignoreRangeChange && ctx.hasChartData && state.activeSymbol && el.btnChartReset) {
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
    if (wasAtDefault) ctx.ignoreRangeChange = true;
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
            ctx.ignoreRangeChange = false;
        });
    }
});
resizeObserver.observe(el.chartContainer);


export function timestampToLogical(t) {
    if (typeof t !== 'number' || !ctx.hasChartData || ctx.chartTimeMeta.lastIndex < 0) return null;
    const bars = ctx.chartTimeMeta.bars;
    if (t <= ctx.chartTimeMeta.firstTime) {
        return (t - ctx.chartTimeMeta.firstTime) / ctx.chartTimeMeta.stepSeconds;
    }
    if (t >= ctx.chartTimeMeta.lastTime) {
        return ctx.chartTimeMeta.lastIndex + (t - ctx.chartTimeMeta.lastTime) / ctx.chartTimeMeta.stepSeconds;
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
