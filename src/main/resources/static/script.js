'use strict';

const state = {
    activeTab: 'screener', // 'watchlist' | 'screener' | 'logs'
    screenerRows: [],
    watchlistRows: [],
    selectedIndex: -1,
    activeSymbol: null,
    chartCache: new Map(), // symbol -> ChartResponse
    activeFetchController: null,
};

const el = {
    chartContainer: document.getElementById('chart-container'),

    hdrSymbol: document.getElementById('hdr-symbol'),
    hoverTimePill: document.getElementById('hover-time-pill'),

    tabWatchlist: document.getElementById('tab-watchlist'),
    tabScreener: document.getElementById('tab-screener'),
    tabLogs: document.getElementById('tab-logs'),
    watchlistCount: document.getElementById('watchlist-count'),
    screenerCount: document.getElementById('screener-count'),
    screenerFilters: document.getElementById('screener-filters'),
    btnUnmarkAll: document.getElementById('btn-unmark-all'),
    watchlistToolbar: document.getElementById('watchlist-toolbar'),
    btnSortColor: document.getElementById('btn-sort-color'),
    navPosition: document.getElementById('nav-position'),
    tickerList: document.getElementById('ticker-list'),
    syncLogPane: document.getElementById('sync-log-pane'),
    syncLogView: document.getElementById('sync-log-view'),
    btnClearLogs: document.getElementById('btn-clear-logs'),

    syncStatusText: document.getElementById('sync-status-text'),
    toggleAutoSync: document.getElementById('toggle-auto-sync'),
    btnSyncCheck: document.getElementById('btn-sync-check'),
    btnSyncTickers: document.getElementById('btn-sync-tickers'),
    btnSyncDaily: document.getElementById('btn-sync-daily'),
    btnSyncHourly: document.getElementById('btn-sync-hourly'),
    btnSyncStop: document.getElementById('btn-sync-stop'),
    footerActionHint: document.getElementById('footer-action-hint'),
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
            labelVisible: false,
            style: LightweightCharts.LineStyle.Solid,
        },
        vertLine: {
            labelVisible: false,
            style: LightweightCharts.LineStyle.Solid,
        },
    },
    rightPriceScale: {
        visible: false,
        borderVisible: false,
        scaleMargins: { top: 0.06, bottom: 0.06 },
    },
    leftPriceScale: {
        visible: false,
        borderVisible: false,
    },
    timeScale: {
        visible: false,
        borderVisible: false,
        rightOffset: 10,
        barSpacing: 6,
    },
    handleScroll: {
        pressedMouseMove: true,
        mouseWheel: false,
        horzTouchDrag: false,
        vertTouchDrag: false,
    },
    handleScale: false,
});

const candleSeries = chart.addCandlestickSeries({
    upColor: '#26a69a',
    downColor: '#ef5350',
    borderVisible: false,
    wickUpColor: '#ffffff',
    wickDownColor: '#ffffff',
    priceLineVisible: false,
    lastValueVisible: false,
});

candleSeries.priceScale().applyOptions({
    scaleMargins: { top: 0.2, bottom: 0.2 },
});

const resizeObserver = new ResizeObserver(() => {
    chart.applyOptions({
        width: el.chartContainer.clientWidth,
        height: el.chartContainer.clientHeight,
    });
});
resizeObserver.observe(el.chartContainer);

chart.subscribeCrosshairMove((param) => {
    if (!param || !param.time || !param.point) {
        el.hoverTimePill.classList.add('hidden');
        return;
    }
    const d = new Date(param.time * 1000);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    el.hoverTimePill.innerHTML = `<span class="hover-date">${yyyy}-${mm}-${dd}</span><span class="hover-sep">|</span><span class="hover-time">${hh}:${min}</span>`;
    el.hoverTimePill.style.left = `${param.point.x}px`;
    el.hoverTimePill.classList.remove('hidden');
});

// --- Helpers ---
function getActiveRows() {
    return state.activeTab === 'watchlist' ? state.watchlistRows : state.screenerRows;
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

// --- Data Loading ---
async function loadScreener() {
    const res = await fetch('/api/screener?minDollarVol=1000000&minAdrPct=4.0&maFilter=ABOVE_10_OR_20');
    state.screenerRows = await res.json();
    el.screenerCount.textContent = state.screenerRows.length;
    if (state.activeTab === 'screener') {
        renderList();
        if (state.screenerRows.length > 0 && state.selectedIndex < 0) {
            const idx = state.activeSymbol ? state.screenerRows.findIndex(r => r.symbol === state.activeSymbol) : -1;
            selectIndex(idx >= 0 ? idx : 0);
        }
    }
}

async function loadWatchlist() {
    const res = await fetch('/api/watchlist');
    state.watchlistRows = await res.json();
    el.watchlistCount.textContent = state.watchlistRows.length;
    if (state.activeTab === 'watchlist') {
        renderList();
        if (state.watchlistRows.length > 0 && state.selectedIndex < 0) {
            const idx = state.activeSymbol ? state.watchlistRows.findIndex(r => r.symbol === state.activeSymbol) : -1;
            selectIndex(idx >= 0 ? idx : 0);
        }
    }
}

async function fetchChartData(symbol, signal) {
    if (state.chartCache.has(symbol)) {
        return state.chartCache.get(symbol);
    }
    const res = await fetch(`/api/charts/${encodeURIComponent(symbol)}`, { signal });
    if (!res.ok) throw new Error('Chart fetch failed');
    const data = await res.json();
    if (data.bars && data.bars.length > 0) {
        state.chartCache.set(symbol, data);
    }
    return data;
}

function prefetchNeighbors(index) {
    const rows = getActiveRows();
    const offsets = [1, 2, 3, 4, -1];
    for (const offset of offsets) {
        const idx = index + offset;
        if (idx >= 0 && idx < rows.length) {
            const sym = rows[idx].symbol;
            if (!state.chartCache.has(sym) && rows[idx].hasHourlyBars) {
                fetchChartData(sym).catch(() => { });
            }
        }
    }
}

// --- Rendering ---
let dragSourceIndex = null;
const WATCHLIST_COLORS = ['amber', 'green', 'blue', 'red', 'none'];
let activeColorPopover = null;

function closeColorPopover() {
    if (activeColorPopover) {
        activeColorPopover.remove();
        activeColorPopover = null;
    }
}

document.addEventListener('click', closeColorPopover);

function setWatchlistColor(row, newColor, squareEl) {
    const targetColor = row.color === newColor ? null : newColor;
    row.color = targetColor;
    if (squareEl) {
        squareEl.className = 'row-square' + (targetColor ? ` c-${targetColor}` : '');
    }
    fetch(`/api/watchlist/${encodeURIComponent(row.symbol)}/color`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ color: targetColor || '' }),
    }).catch(console.error);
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
            setWatchlistColor(row, newColor, squareEl);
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

function renderList() {
    closeColorPopover();
    const rows = getActiveRows();
    const frag = document.createDocumentFragment();
    const isWatchlist = state.activeTab === 'watchlist';

    rows.forEach((row, idx) => {
        const div = document.createElement('div');
        div.className = 'ticker-row' + (isWatchlist ? ' watchlist-row' : '') + (idx === state.selectedIndex ? ' selected' : '');
        div.dataset.index = idx;

        const symWrap = document.createElement('div');
        symWrap.className = 'row-sym-wrap';

        if (isWatchlist) {
            const sq = document.createElement('span');
            sq.className = 'row-square' + (row.color ? ` c-${row.color}` : '');
            sq.title = 'Assign color';
            sq.addEventListener('click', (e) => {
                e.stopPropagation();
                openColorPopover(sq, row, sq);
            });
            symWrap.appendChild(sq);
        } else {
            const markDot = document.createElement('span');
            markDot.className = 'row-circle' + (row.inWatchlist ? ' marked' : '');
            symWrap.appendChild(markDot);
        }

        const sym = document.createElement('span');
        sym.className = 'row-sym';
        sym.textContent = row.symbol;
        symWrap.appendChild(sym);

        div.appendChild(symWrap);
        div.addEventListener('click', () => selectIndex(idx));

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
                div.classList.toggle('drag-over', !after);
                div.classList.toggle('drag-over-bottom', after);
            });
            div.addEventListener('dragleave', () => {
                div.classList.remove('drag-over', 'drag-over-bottom');
            });
            div.addEventListener('drop', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const rect = div.getBoundingClientRect();
                const after = e.clientY > rect.top + rect.height / 2;
                div.classList.remove('drag-over', 'drag-over-bottom');
                if (dragSourceIndex === null) return;
                let targetIdx = after ? idx + 1 : idx;
                if (dragSourceIndex < targetIdx) targetIdx--;
                if (dragSourceIndex === targetIdx) return;
                const moved = state.watchlistRows.splice(dragSourceIndex, 1)[0];
                state.watchlistRows.splice(targetIdx, 0, moved);
                state.selectedIndex = state.watchlistRows.findIndex(r => r.symbol === state.activeSymbol);
                renderList();
                fetch('/api/watchlist/reorder', {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(state.watchlistRows.map(r => r.symbol)),
                }).catch(console.error);
            });
            div.addEventListener('dragend', () => {
                dragSourceIndex = null;
                div.classList.remove('dragging', 'drag-over', 'drag-over-bottom');
            });
        }

        frag.appendChild(div);
    });

    el.tickerList.replaceChildren(frag);
    updateNavPosition();
}

el.tickerList.addEventListener('dragover', (e) => {
    if (state.activeTab === 'watchlist' && dragSourceIndex !== null) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
    }
});

el.tickerList.addEventListener('drop', (e) => {
    if (state.activeTab !== 'watchlist' || dragSourceIndex === null) return;
    e.preventDefault();
    const moved = state.watchlistRows.splice(dragSourceIndex, 1)[0];
    state.watchlistRows.push(moved);
    dragSourceIndex = null;
    state.selectedIndex = state.watchlistRows.findIndex(r => r.symbol === state.activeSymbol);
    renderList();
    fetch('/api/watchlist/reorder', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state.watchlistRows.map(r => r.symbol)),
    }).catch(console.error);
});

function updateNavPosition() {
    const rows = getActiveRows();
    el.navPosition.textContent = rows.length > 0 && state.selectedIndex >= 0
        ? `${state.selectedIndex + 1} / ${rows.length}`
        : '0 / 0';
}

function updateHeader(row) {
    el.hdrSymbol.textContent = row ? row.symbol : '—';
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

    const prevRow = el.tickerList.querySelector('.ticker-row.selected');
    if (prevRow) prevRow.classList.remove('selected');

    state.selectedIndex = index;
    const row = rows[index];
    state.activeSymbol = row.symbol;
    localStorage.setItem('cr_active_symbol', row.symbol);

    const domRow = el.tickerList.children[index];
    if (domRow) {
        domRow.classList.add('selected');
        domRow.scrollIntoView({ block: 'nearest' });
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

function renderChart(row, data) {
    updateHeader(row, data);

    const bars = data?.bars || [];
    if (bars.length === 0) {
        candleSeries.setData([]);
        return;
    }

    candleSeries.setData(bars.map(b => ({
        time: b.time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
    })));
    chart.timeScale().scrollToPosition(12, false);
}

// --- Watchlist Toggle (Instant Optimistic UI) ---
async function toggleWatchlist(symbol) {
    if (!symbol) return;

    const screenerMatch = state.screenerRows.find(r => r.symbol === symbol);
    const watchlistMatch = state.watchlistRows.find(r => r.symbol === symbol);
    const currentlyMarked = Boolean(screenerMatch?.inWatchlist ?? watchlistMatch);
    const nextMarked = !currentlyMarked;

    // 1. Update in-memory state immediately
    if (screenerMatch) screenerMatch.inWatchlist = nextMarked;
    if (state.chartCache.has(symbol)) {
        state.chartCache.get(symbol).inWatchlist = nextMarked;
    }

    if (nextMarked) {
        if (!watchlistMatch) {
            state.watchlistRows.push(screenerMatch ? { ...screenerMatch, inWatchlist: true } : { symbol, inWatchlist: true });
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
        if (state.selectedIndex >= 0) selectIndex(state.selectedIndex);
    } else {
        const idx = state.screenerRows.findIndex(r => r.symbol === symbol);
        const domCircle = idx >= 0 ? el.tickerList.children[idx]?.querySelector('.row-circle') : null;
        if (domCircle) {
            domCircle.classList.toggle('marked', nextMarked);
        }
    }

    // 3. Persist to Postgres in background
    fetch(`/api/watchlist/${encodeURIComponent(symbol)}/toggle`, { method: 'POST' }).catch(console.error);
}

// --- Tabs & Filters ---
function applyTabUi(tab) {
    state.activeTab = tab;
    el.tabWatchlist.classList.toggle('active', tab === 'watchlist');
    el.tabScreener.classList.toggle('active', tab === 'screener');
    el.tabLogs.classList.toggle('active', tab === 'logs');

    const isLogs = tab === 'logs';
    el.screenerFilters.classList.toggle('hidden', tab !== 'screener');
    el.watchlistToolbar.classList.toggle('hidden', tab !== 'watchlist');
    el.tickerList.classList.toggle('hidden', isLogs);
    el.syncLogPane.classList.toggle('hidden', !isLogs);
    if (el.footerActionHint) {
        el.footerActionHint.innerHTML = tab === 'watchlist'
            ? '<kbd>Q</kbd><kbd>W</kbd><kbd>E</kbd><kbd>R</kbd><kbd>T</kbd> Color'
            : '<kbd>Space</kbd> / <kbd>RShift</kbd> Mark';
    }
}

function switchTab(tab) {
    localStorage.setItem('cr_active_tab', tab);
    applyTabUi(tab);

    if (tab === 'logs') {
        loadSyncLogs();
        return;
    }

    const rows = getActiveRows();
    const matchIdx = state.activeSymbol ? rows.findIndex(r => r.symbol === state.activeSymbol) : -1;
    state.selectedIndex = matchIdx >= 0 ? matchIdx : (rows.length > 0 ? 0 : -1);
    renderList();
    if (state.selectedIndex >= 0) {
        selectIndex(state.selectedIndex);
    }
}

el.tabWatchlist.addEventListener('click', () => switchTab('watchlist'));
el.tabScreener.addEventListener('click', () => switchTab('screener'));
el.tabLogs.addEventListener('click', () => switchTab('logs'));

el.btnUnmarkAll.addEventListener('click', async () => {
    if (state.watchlistRows.length === 0) return;
    state.watchlistRows = [];
    state.screenerRows.forEach(r => { r.inWatchlist = false; });
    el.watchlistCount.textContent = '0';
    renderList();
    await fetch('/api/watchlist', { method: 'DELETE' });
});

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

document.querySelectorAll('.btn-color-unmark').forEach(btn => {
    btn.addEventListener('click', async () => {
        const color = btn.dataset.color;
        const isNone = color === 'none';
        const toRemove = new Set(
            state.watchlistRows
                .filter(r => isNone ? !r.color : r.color === color)
                .map(r => r.symbol)
        );
        if (toRemove.size === 0) return;

        state.watchlistRows = state.watchlistRows.filter(r => !toRemove.has(r.symbol));
        state.screenerRows.forEach(r => {
            if (toRemove.has(r.symbol)) r.inWatchlist = false;
        });
        el.watchlistCount.textContent = String(state.watchlistRows.length);

        const matchIdx = state.activeSymbol ? state.watchlistRows.findIndex(r => r.symbol === state.activeSymbol) : -1;
        if (matchIdx >= 0) {
            state.selectedIndex = matchIdx;
        } else {
            state.selectedIndex = state.watchlistRows.length > 0
                ? Math.min(Math.max(0, state.selectedIndex), state.watchlistRows.length - 1)
                : -1;
        }
        renderList();
        if (state.selectedIndex >= 0) {
            selectIndex(state.selectedIndex);
        }
        await fetch(`/api/watchlist/color/${encodeURIComponent(color)}`, { method: 'DELETE' });
    });
});

// --- Keyboard Navigation: ArrowUp / ArrowDown to flip, Space to mark (Screener only) ---
document.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
        return;
    }

    const rows = getActiveRows();
    if (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        if (rows.length === 0) return;
        const next = state.selectedIndex < rows.length - 1 ? state.selectedIndex + 1 : 0;
        selectIndex(next);
    } else if (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        if (rows.length === 0) return;
        const prev = state.selectedIndex > 0 ? state.selectedIndex - 1 : rows.length - 1;
        selectIndex(prev);
    } else if (e.code === 'Space' || e.code === 'ShiftRight') {
        e.preventDefault();
        if (state.activeTab === 'screener' && state.activeSymbol) {
            toggleWatchlist(state.activeSymbol);
        }
    } else if (state.activeTab === 'watchlist' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const colorIdx = ['q', 'w', 'e', 'r', 't'].indexOf(e.key.toLowerCase());
        if (colorIdx >= 0 && state.selectedIndex >= 0 && rows[state.selectedIndex]) {
            e.preventDefault();
            const row = rows[state.selectedIndex];
            const color = WATCHLIST_COLORS[colorIdx];
            const domRow = el.tickerList.children[state.selectedIndex];
            const squareEl = domRow ? domRow.querySelector('.row-square') : null;
            setWatchlistColor(row, color === 'none' ? null : color, squareEl);
        }
    }
});

// --- Sync Status Polling & Live Countdown ---
let lastSyncStatus = null;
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
    const s = lastSyncStatus;
    if (!s) return;
    el.syncStatusText.classList.remove('running', 'partial', 'complete', 'error', 'warn');

    let statusNote = '';
    if (s.running) {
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
    const dailyFull = s.dailyDaysFetched >= s.dailyDaysTarget;
    const hourlyFull = s.hourlyTickersTotal > 0 && s.hourlyTickersFetched >= s.hourlyTickersTotal;

    const dataText = dataOk
        ? `${s.universePagesFetched || 1}/${s.universePagesFetched || 1} data`
        : `${s.universePagesFetched || 0}/? data`;
    const dailyText = `${s.dailyDaysFetched}/${s.dailyDaysTarget} daily`;
    const hourlyText = `${s.hourlyTickersFetched}/${s.hourlyTickersTotal} hourly`;

    let dateInfo = '';
    if (s.lastDailySyncDate) {
        dateInfo = s.phase === 'UP_TO_DATE'
            ? `Latest date ${s.lastDailySyncDate} synced`
            : `Synced date: ${s.lastDailySyncDate}`;
    }
    const datePart = dateInfo
        ? `<span class="date-tag">${dateInfo}</span><span class="sep">·</span>`
        : '';

    el.syncStatusText.innerHTML =
        statusNote +
        datePart +
        `<span class="${dataOk ? 'complete' : 'partial'}">${dataText}</span>` +
        `<span class="sep">·</span>` +
        `<span class="${dailyFull && s.dailyUpToDate ? 'complete' : 'partial'}">${dailyText}</span>` +
        `<span class="sep">·</span>` +
        `<span class="${hourlyFull ? 'complete' : 'partial'}">${hourlyText}</span>`;
}

let renderedLogKeys = [];

function createLogRow(entry) {
    const row = document.createElement('div');
    row.className = 'log-entry';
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
        const finishedNow = wasSyncRunning && !s.running;
        wasSyncRunning = s.running;
        lastSyncStatus = s;

        renderSyncStatusText();
        const hourlyFull = s.hourlyTickersTotal > 0 && s.hourlyTickersFetched >= s.hourlyTickersTotal;
        const autoOn = Boolean(s.autoSyncEnabled);
        el.toggleAutoSync.checked = autoOn;
        el.btnSyncStop.classList.toggle('hidden', !s.running);
        const isWaitingData = s.running && s.phase === 'WAITING_DATA';
        if (el.btnSyncCheck) {
            el.btnSyncCheck.textContent = isWaitingData ? 'Retry Now' : 'Sync Date';
            el.btnSyncCheck.disabled = (s.running && !isWaitingData) || (autoOn && Boolean(s.dailyUpToDate));
        }
        el.btnSyncTickers.disabled = autoOn || s.running || Boolean(s.universeSyncedToday);
        el.btnSyncDaily.disabled = autoOn || s.running || !s.universeSyncedToday || Boolean(s.dailyUpToDate);
        el.btnSyncHourly.disabled = autoOn || s.running || !s.universeSyncedToday || s.hourlyTickersTotal === 0 || hourlyFull;

        if (state.activeTab === 'logs') {
            loadSyncLogs();
        }

        if (finishedNow) {
            state.chartCache.clear();
            await Promise.all([loadWatchlist(), loadScreener()]);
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

el.toggleAutoSync.addEventListener('change', async () => {
    await fetch('/api/sync/auto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: el.toggleAutoSync.checked })
    });
    pollSyncStatus();
});

el.btnClearLogs.addEventListener('click', async () => {
    if (!confirm('Are you sure you want to clear all sync logs?')) return;
    await fetch('/api/sync/logs', { method: 'DELETE' });
    renderedLogKeys = [];
    loadSyncLogs();
});

// --- Init ---
(async function init() {
    const savedTab = localStorage.getItem('cr_active_tab');
    const initialTab = (savedTab === 'watchlist' || savedTab === 'screener' || savedTab === 'logs')
        ? savedTab
        : 'screener';
    applyTabUi(initialTab);
    if (initialTab === 'logs') {
        loadSyncLogs();
    }

    const savedSymbol = localStorage.getItem('cr_active_symbol');
    if (savedSymbol) {
        state.activeSymbol = savedSymbol;
    }

    await Promise.all([loadWatchlist(), loadScreener()]);
    if (initialTab !== 'logs') {
        switchTab(initialTab);
    }
    pollSyncStatus();
    setInterval(pollSyncStatus, 2000);
    setInterval(renderSyncStatusText, 1000);
})();
