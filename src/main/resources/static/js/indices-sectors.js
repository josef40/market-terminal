import { VALID_SAVED_COLORS, ctx, el, state } from './state.js';
import { MA_CONFIGS, computeSmaData, maSeriesList } from './chart-core.js';
import { loadIndicesSectorsColors } from './list-panel.js';
import { loadCustomSymbol } from './chart-controller.js';
import { updateMarketSignal } from './sync-ui.js';
import { openSymbolChart } from './fetching.js';
import { setActiveModule } from './main.js';

export const MARKET_INDICES = [
    { symbol: 'SPY', name: 'S&P 500 ETF', description: 'Tracks the 500 largest US large-cap companies.' },
    { symbol: 'QQQ', name: 'Nasdaq-100 ETF', description: 'Tracks the 100 largest non-financial Nasdaq companies.' },
    { symbol: 'IWM', name: 'Russell 2000 ETF', description: 'Tracks 2,000 US small-cap companies.' },
];

export const MARKET_SECTORS = [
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

export const CUSTOM_INDICES = [
    { symbol: 'DI', isCustom: true, name: 'Dinson Index' },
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
ctx.indicesSectorsRawData = null;
let syncingIsCrosshair = false;
let indicesSectorsSyncCross = localStorage.getItem('cr_is_cross_sync') === 'true';
ctx.diUse20d = (() => {
    const saved = localStorage.getItem('cr_is_di_dv20');
    if (saved != null) return saved === 'true';
    const legacy = localStorage.getItem('cr_is_jj_dv20');
    if (legacy != null) return legacy === 'true';
    return true;
})();
const loadWickScale = (sym, fallback) => {
    const raw = localStorage.getItem(`cr_is_wick_${sym}`);
    if (raw == null || raw === '') return fallback;
    const num = Number(raw);
    return Number.isFinite(num) && num >= 0 && num <= 5 ? num : fallback;
};
export const customWickScale = {
    DI: loadWickScale('DI', loadWickScale('JJDV', 0.2)),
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
                10: raw[10] === true,
                20: raw[20] === true,
                50: raw[50] !== false,
                200: raw[200] === true,
            };
        }
    } catch {
        // ignore
    }
    return { 10: false, 20: false, 50: true, 200: false };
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

                const chkLabel = document.createElement('label');
                chkLabel.className = 'is-card-chk-label';
                const chk = document.createElement('input');
                chk.type = 'checkbox';
                chkLabel.title = 'Use 20-day avg lagged dollar volume instead of 1-day';
                chk.checked = ctx.diUse20d;
                chk.addEventListener('change', () => {
                    ctx.diUse20d = chk.checked;
                    localStorage.setItem('cr_is_di_dv20', String(ctx.diUse20d));
                    renderIndicesSectorsData();
                    loadCustomIndexMovers();
                });
                chkLabel.appendChild(chk);
                chkLabel.appendChild(document.createTextNode('20d'));
                tools.appendChild(chkLabel);

                const wickLabel = document.createElement('label');
                wickLabel.className = 'is-wick-label';
                const defaultWick = 0.2;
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

export function scaleCustomWicks(bars, wickScale) {
    return bars.map(b => {
        const bodyTop = Math.max(b.open, b.close);
        const bodyBot = Math.min(b.open, b.close);
        const high = bodyTop + Math.max(0, b.high - bodyTop) * wickScale;
        const low = Math.max(0.01, bodyBot - Math.max(0, bodyBot - b.low) * wickScale);
        return { time: b.time, open: b.open, high, low, close: b.close, volume: b.volume };
    });
}

function renderIndicesSectorsData() {
    if (!ctx.indicesSectorsRawData) return;
    let maxBarsCount = 0;
    for (const [sym, entry] of indicesSectorsChartMap.entries()) {
        let rawBars;
        if (sym === 'DI') {
            rawBars = ctx.indicesSectorsRawData[ctx.diUse20d ? 'DI20' : 'DI'] || [];
        } else {
            rawBars = ctx.indicesSectorsRawData[sym] || [];
        }
        const allBars = entry.isCustom ? scaleCustomWicks(rawBars, customWickScale[sym] ?? 0.2) : rawBars;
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
            const gapBars = Math.max(5, Math.round(visibleSpan * 0.05));
            entry.chart.timeScale().setVisibleLogicalRange({
                from: bars.length - visibleSpan,
                to: bars.length + gapBars,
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

function renderCustomMoversPanel(bodyEl, rows) {
    if (!bodyEl) return;
    if (!Array.isArray(rows) || rows.length === 0) {
        bodyEl.innerHTML = '<div class="is-mover-row"><span class="is-mover-meta">No rows</span></div>';
        return;
    }
    bodyEl.innerHTML = '';
    rows.forEach((r) => {
        const rowEl = document.createElement('div');
        rowEl.className = 'is-mover-row is-rank-row';

        const symEl = document.createElement('span');
        symEl.className = 'is-mover-sym';
        symEl.textContent = r.symbol;
        symEl.title = `${r.symbol} (${r.date}) · Close $${Number(r.close).toFixed(2)}`;
        symEl.addEventListener('click', () => {
            setActiveModule('charting');
            openSymbolChart(r.symbol);
        });

        const dvEl = document.createElement('span');
        dvEl.className = 'is-mover-meta';
        dvEl.style.textAlign = 'right';
        dvEl.textContent = formatCompactDv(r.dollarVolume);

        const shareVal = Number(r.dvSharePct || 0);
        const shareEl = document.createElement('span');
        shareEl.className = 'is-mover-share';
        shareEl.textContent = `${shareVal >= 10 ? shareVal.toFixed(1) : shareVal.toFixed(2)}%`;
        shareEl.title = `${shareVal.toFixed(2)}% of total US stock dollar volume (${ctx.diUse20d ? '20d avg' : '1d'})`;

        rowEl.append(symEl, dvEl, shareEl);
        bodyEl.appendChild(rowEl);
    });
}

async function loadCustomIndexMovers() {
    const diTitle = document.getElementById('is-di-movers-title');
    try {
        const res = await fetch(`/api/custom-indices/movers?dv20=${ctx.diUse20d}`);
        if (!res.ok) return;
        const data = await res.json();
        const diRows = data.di || [];
        if (diTitle) {
            diTitle.textContent = `Top ${diRows.length} Most Liquid`;
        }
        renderCustomMoversPanel(document.getElementById('is-di-movers-body'), diRows);
    } catch {
        // ignore
    }
}

(() => {
    const btn = document.getElementById('btn-di-movers-toggle');
    const panel = document.getElementById('is-di-movers');
    if (!btn || !panel) return;
    const applyOpen = (open) => {
        panel.classList.toggle('open', open);
        btn.classList.toggle('open', open);
        btn.setAttribute('aria-expanded', String(open));
        btn.title = open ? 'Collapse Top 100 Most Liquid' : 'Expand Top 100 Most Liquid';
    };
    let isOpen = localStorage.getItem('cr_is_di_movers_open') === 'true';
    applyOpen(isOpen);
    btn.addEventListener('click', () => {
        isOpen = !isOpen;
        localStorage.setItem('cr_is_di_movers_open', String(isOpen));
        applyOpen(isOpen);
    });
})();

let indicesSectorsFetchPromise = null;

export async function ensureIndicesSectorsDataLoaded({ force = false } = {}) {
    if (ctx.indicesSectorsRawData && !force) return ctx.indicesSectorsRawData;
    if (indicesSectorsFetchPromise && !force) return indicesSectorsFetchPromise;
    indicesSectorsFetchPromise = (async () => {
        try {
            const res = await fetch('/api/indices-sectors/daily');
            if (!res.ok) return null;
            ctx.indicesSectorsRawData = await res.json();
            updateMarketSignal();
            return ctx.indicesSectorsRawData;
        } catch {
            return null;
        } finally {
            indicesSectorsFetchPromise = null;
        }
    })();
    return indicesSectorsFetchPromise;
}

export async function loadIndicesSectors() {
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

