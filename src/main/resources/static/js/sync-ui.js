import { ctx, el, state } from './state.js';
import { redoDrawing, setTool, undoDrawing } from './drawings.js';
import { getActiveRows, getTabSymbol, loadAllStocks, loadScreener, loadWatchlist } from './data-fetch.js';
import { applyColorToSelection, getLastIndicesSectorsColor, getLastWatchlistColor, isWatchlistRowHidden, renderList, saveIndicesSectorsColors, saveWatchlistSections, updateMultiSelectedDom, updateNavPosition } from './list-panel.js';
import { clearChart, closeModuleMenu, openSymbolSearch, renderHeaderCallTimer, selectIndex, setTimeframe, toggleWatchlist } from './chart-controller.js';
import { loadIndicesSectors } from './indices-sectors.js';
import { loadDrawingHistory, pollAllStocksFetchStatus, renderAllStocksFetchStatus, renderBatchFetchQueue, renderBatchStatusText, updateFetchingTabHighlight } from './fetching.js';
import { parseRouteFromLocation, setActiveModule } from './main.js';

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

export function updateMarketSignal() {
    if (!el.chartMarketSignal) return;
    const diBars = ctx.indicesSectorsRawData ? (ctx.indicesSectorsRawData[ctx.diUse20d ? 'DI20' : 'DI'] || []) : [];
    const diSig = evalSma50Signal(diBars);
    if (!diSig) {
        el.chartMarketSignal.classList.add('hidden');
        return;
    }

    const txt = `Dinson Index (${diSig.dateStr}): ${diSig.close.toFixed(2)} vs 50 MA ${diSig.sma50.toFixed(2)} (${diSig.isBull ? 'Above' : 'Below'})`;
    if (el.marketSignalDotDi) {
        el.marketSignalDotDi.className = `market-signal-dot ${diSig.isBull ? 'bull' : 'bear'}`;
        el.marketSignalDotDi.title = txt;
    }

    el.chartMarketSignal.classList.remove('hidden');
    el.chartMarketSignal.title = txt;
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
export function applyTabUi(tab) {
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
        el.footerActionHint.classList.remove('hidden');
        el.footerActionHint.innerHTML = 'Mark: <kbd>Space</kbd> / <kbd>RShift</kbd> / <kbd>LClick</kbd>';
    }
}

ctx.isListScrollInitialized = false;

function getScrollStorageKey(tab) {
    if (tab === 'watchlist') return 'cr_scroll_watchlist';
    if (tab === 'all-stocks') return 'cr_scroll_all_stocks';
    if (tab === 'indices-sectors') return 'cr_scroll_indices_sectors';
    return 'cr_scroll_screener';
}

export function saveListScroll(tab = state.activeTab) {
    if (!ctx.isListScrollInitialized || !el.tickerList) return;
    if (tab !== 'screener' && tab !== 'watchlist' && tab !== 'all-stocks' && tab !== 'indices-sectors') return;
    localStorage.setItem(getScrollStorageKey(tab), String(el.tickerList.scrollTop));
}

export function restoreListScroll(tab = state.activeTab) {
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

export function switchTab(tab) {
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

export async function clearAllWatchlistColors() {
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

export function clearAllIndicesSectorsColors() {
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
    const activeEl = document.activeElement;
    const tag = activeEl?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || activeEl?.isContentEditable) {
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
    if (e.key === 'ArrowDown') {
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
    } else if (e.key === 'ArrowUp') {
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
        } else if ((state.activeTab === 'watchlist' || state.activeTab === 'indices-sectors')
            && state.selectedIndex >= 0 && rows[state.selectedIndex]) {
            const row = rows[state.selectedIndex];
            const fallbackColor = state.activeTab === 'indices-sectors' ? getLastIndicesSectorsColor() : getLastWatchlistColor();
            const targetColor = row.color === fallbackColor ? null : fallbackColor;
            const domRow = el.tickerList.querySelector(`.ticker-row[data-index="${state.selectedIndex}"]`);
            const squareEl = domRow ? domRow.querySelector('.row-square') : null;
            applyColorToSelection(targetColor, row, squareEl);
        }
    } else if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undoDrawing();
    } else if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        e.preventDefault();
        redoDrawing();
    } else if (e.key === 'Escape' && ctx.activeTool !== 'cross') {
        e.preventDefault();
        ctx.activeStroke = null;
        ctx.activeStrokePx = null;
        setTool('cross');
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
    } else if (!document.body.classList.contains('non-charting-mode') && !e.ctrlKey && !e.metaKey && !e.altKey && /^[a-zA-Z]$/.test(e.key)) {
        e.preventDefault();
        openSymbolSearch(e.key.toUpperCase());
    }
});

// --- Sync Status Polling & Live Countdown ---
ctx.lastSyncStatus = null;
let lastMarketDaysFetched = -1;
let wasSyncRunning = false;

export function formatDuration(totalSec) {
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hrs > 0) return `${hrs}h ${mins}m ${secs}s`;
    if (mins > 0) return `${mins}m ${secs}s`;
    return `${secs}s`;
}

export function renderSyncStatusText() {
    renderHeaderCallTimer();
    renderBatchStatusText();
    renderAllStocksFetchStatus();
    const s = ctx.lastSyncStatus;
    if (!s) return;
    el.syncStatusText.classList.remove('running', 'partial', 'complete', 'error', 'warn');

    let statusNote = '';
    let runningText = '';
    const isSyncRunning = s.running && s.phase !== 'MARKET_HISTORY' && s.phase !== 'MARKET_NEW';
    if (isSyncRunning) {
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
        if (hourlyMatch) {
            const [, progress, sym] = hourlyMatch;
            const symsLabel = Array.isArray(s.upcomingSymbols) && s.upcomingSymbols.length > 0
                ? s.upcomingSymbols.join(', ')
                : sym;
            const fetchPart = nextWaitSec > 0
                ? `Fetching ${symsLabel} in ${nextWaitSec}s`
                : `Fetching ${symsLabel}`;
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

    const dataText = (isSyncRunning && s.phase === 'UNIVERSE')
        ? `<span class="running">${runningText}</span>`
        : (dataOk
            ? `${s.universePagesFetched || 1}/${s.universePagesFetched || 1}`
            : `${s.universePagesFetched || 0}/?`);
    const sectorsText = (isSyncRunning && s.phase === 'SECTORS')
        ? `<span class="running">${runningText}</span>`
        : `${s.sectorsCount ?? 0}/${s.universeCount ?? 0}`;
    const dailyText = (isSyncRunning && s.phase === 'DAILY')
        ? `<span class="running">${runningText}</span>`
        : `${Math.min(s.dailyDaysFetched, s.dailyDaysTarget)}/${s.dailyDaysTarget}`;
    const hourlyText = (isSyncRunning && s.phase === 'HOURLY')
        ? `<span class="running">${runningText}</span>`
        : `${s.hourlyTickersFetched}/${s.hourlyTickersTotal}`;

    const isDatePhase = isSyncRunning && !['UNIVERSE', 'SECTORS', 'DAILY', 'HOURLY'].includes(s.phase);
    let statusValHtml;
    if ((isDatePhase || s.phase === 'ERROR' || s.phase === 'NO_NEW_DATA') && statusNote) {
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

ctx.renderedLogKeys = [];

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

export async function loadSyncLogs() {
    const v = el.syncLogView;
    const isAtBottom = v.scrollHeight === 0 || (v.scrollHeight - v.scrollTop - v.clientHeight) <= 24;
    if (ctx.renderedLogKeys.length > 0 && !isAtBottom) {
        return;
    }

    try {
        const res = await fetch('/api/sync/logs');
        const logs = await res.json();
        if (el.logsCount) el.logsCount.textContent = logs.length;
        if (el.syncLogCount) el.syncLogCount.textContent = `Count: ${logs.length} / 3000`;
        const keys = logs.map(e => `${e.time}|${e.level}|${e.message}`);

        if (keys.length === ctx.renderedLogKeys.length
            && keys.every((k, i) => k === ctx.renderedLogKeys[i])) {
            return;
        }

        const wasAtBottom = v.scrollHeight === 0 || (v.scrollHeight - v.scrollTop - v.clientHeight) <= 24;

        if (logs.length === 0) {
            ctx.renderedLogKeys = [];
            const empty = document.createElement('div');
            empty.className = 'log-entry';
            empty.innerHTML = '<span class="log-time">--:--:--</span><span class="log-msg INFO">No sync activity yet.</span>';
            v.replaceChildren(empty);
            return;
        }

        // Fast incremental path: append only new entries without rebuilding existing DOM nodes
        let appended = false;
        if (ctx.renderedLogKeys.length > 0 && keys.length >= ctx.renderedLogKeys.length) {
            const oldTail = ctx.renderedLogKeys[ctx.renderedLogKeys.length - 1];
            const matchIdx = keys.lastIndexOf(oldTail);
            const shift = matchIdx - (ctx.renderedLogKeys.length - 1);
            if (shift >= 0 && ctx.renderedLogKeys.every((k, i) => keys[i + shift] === k)) {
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

        ctx.renderedLogKeys = keys;
        if (wasAtBottom) {
            v.scrollTop = v.scrollHeight;
        }
    } catch {
        // ignore transient poll error
    }
}

export async function pollSyncStatus() {
    try {
        const res = await fetch('/api/sync/status');
        const s = await res.json();
        const prevStatus = ctx.lastSyncStatus;
        const finishedNow = wasSyncRunning && !s.running;
        const enteredHourlyNow = s.running && s.phase === 'HOURLY' && prevStatus && prevStatus.phase !== 'HOURLY';
        const hourlyProgressed = s.running && s.phase === 'HOURLY' && prevStatus
            && s.hourlyTickersFetched > prevStatus.hourlyTickersFetched;
        wasSyncRunning = s.running;
        ctx.lastSyncStatus = s;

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
        const isMarketRunning = s.running && (s.phase === 'MARKET_HISTORY' || s.phase === 'MARKET_NEW');
        const daysHave = s.marketDaysFetched ?? s.dailyDaysFetched ?? 0;
        const marketMissing = s.marketMissingNewDays ?? 0;
        const marketNewBadge = document.getElementById('market-new-missing-badge');
        if (marketNewBadge) {
            marketNewBadge.textContent = marketMissing > 0
                ? `${marketMissing} day${marketMissing === 1 ? '' : 's'} missing`
                : 'Up to date';
            marketNewBadge.style.color = marketMissing > 0 ? '#facc15' : '';
        }
        const toggleMarketAuto = document.getElementById('toggle-market-auto-sync');
        if (toggleMarketAuto && !ctx.isUpdatingMarketAuto) toggleMarketAuto.checked = Boolean(s.marketAutoSyncEnabled);
        if (toggleMarketAuto) toggleMarketAuto.disabled = autoOn;
        const toggleIsAutoLock = document.getElementById('toggle-is-auto-sync');
        if (toggleIsAutoLock) toggleIsAutoLock.disabled = autoOn;
        const btnMarketNew = document.getElementById('btn-sync-market-new');
        if (btnMarketNew) btnMarketNew.disabled = s.running || marketMissing === 0;

        const marketPct = daysHave > 0 ? 100 : 0;
        if (el.marketSyncStatusText) {
            el.marketSyncStatusText.textContent = isMarketRunning
                ? `${s.message || `${daysHave} days`}`
                : `${daysHave} days`;
        }
        if (el.marketPctText) el.marketPctText.textContent = isMarketRunning ? `${daysHave}d` : `${marketPct}%`;
        if (el.marketProgressFill) el.marketProgressFill.style.width = `${marketPct}%`;
        if (el.marketProgressEta) {
            el.marketProgressEta.textContent = isMarketRunning
                ? 'Fetching to plan limit...'
                : (daysHave > 0 ? 'Synced' : 'Ready');
        }
        if (el.btnSyncMarket) {
            el.btnSyncMarket.disabled = s.running;
        }
        if (el.btnSyncMarketStop) {
            el.btnSyncMarketStop.classList.toggle('hidden', !isMarketRunning);
        }
        el.btnSyncStop.classList.toggle('hidden', autoOn || !s.running);
        el.btnSyncStop.disabled = false;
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
            if (localStorage.getItem('cr_active_module') === 'indices-sectors') {
                loadIndicesSectors();
            }
        } else if (isMarketRunning && (s.dailyDaysFetched ?? 0) !== lastMarketDaysFetched) {
            lastMarketDaysFetched = s.dailyDaysFetched ?? 0;
            if (localStorage.getItem('cr_active_module') === 'indices-sectors') {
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

if (el.btnSyncMarket) {
    el.btnSyncMarket.addEventListener('click', async () => {
        await fetch('/api/sync/market-history', { method: 'POST' });
        pollSyncStatus();
    });
}

if (el.btnSyncMarketStop) {
    el.btnSyncMarketStop.addEventListener('click', async () => {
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

