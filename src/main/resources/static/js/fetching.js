import { ctx, el, state } from './state.js';
import { renderDrawings } from './drawings.js';
import { fetchChartData, loadAllStocks, loadScreener, loadWatchlist } from './data-fetch.js';
import { loadWatchlistSections, renderList } from './list-panel.js';
import { hideChartNotice, isTimeframeFetched, renderChart, showChartNotice, updateHeader, updateTimeframeFetchedIndicators } from './chart-controller.js';
import { loadIndicesSectors } from './indices-sectors.js';
import { formatDuration, loadSyncLogs, pollSyncStatus } from './sync-ui.js';
import { syncUrlFromState } from './main.js';

function formatDrawingTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = n => String(n).padStart(2, '0');
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function persistActiveSymbol(symbol) {
    if (symbol) {
        localStorage.setItem('cr_active_symbol', symbol);
    } else {
        localStorage.removeItem('cr_active_symbol');
    }
    syncUrlFromState();
}

export async function openSymbolChart(symbol) {
    hideChartNotice();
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
        if (err.name === 'NoCallsError') {
            if (state.activeSymbol === symbol) {
                renderChart({ symbol }, { bars: [] });
                showChartNotice(err, symbol);
            }
            return;
        }
        if (err.name !== 'AbortError') {
            console.error(err);
        }
    }
}

export async function loadDrawingHistory() {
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
    ctx.renderedLogKeys = [];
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

export async function loadBatchFetchQueue() {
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

export function addToBatchFetchQueue(symbols) {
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

export function renderBatchFetchQueue() {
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
    const s = ctx.lastSyncStatus;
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
    const fetched = ctx.lastSyncStatus?.hourlyTickersFetched ?? 0;
    const total = ctx.lastSyncStatus?.hourlyTickersTotal ?? 0;
    if (el.batchFetchProgress && el.batchFetchQueued) {
        el.batchFetchProgress.textContent = `${fetched}/${total}`;
        el.batchFetchQueued.textContent = String(state.batchFetchQueue.length);
    } else {
        el.batchFetchCount.textContent = `${fetched}/${total} (${state.batchFetchQueue.length})`;
    }
}

export function renderBatchStatusText() {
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

export function updateFetchingTabHighlight() {
    if (!el.btnFetchingDropdown) return;
    const isActive = Boolean(ctx.lastSyncStatus?.running || state.batchFetchRunning || state.allStocksFetchRunning);
    el.btnFetchingDropdown.classList.toggle('fetching-active', isActive);
}

export async function pollBatchFetchStatus() {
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
let allStocksTimeframe = localStorage.getItem('cr_all_stocks_tf') === 'D' ? 'D' : 'H';

function applyAllStocksTimeframeUi(tf) {
    if (el.btnAllStocksTfD) el.btnAllStocksTfD.classList.toggle('active', tf === 'D');
    if (el.btnAllStocksTfH) el.btnAllStocksTfH.classList.toggle('active', tf === 'H');
}
applyAllStocksTimeframeUi(allStocksTimeframe);

export function renderAllStocksFetchStatus() {
    const s = lastAllStocksStatus;
    const running = Boolean(s && s.running);
    const activeTf = running && s?.timeframe ? (s.timeframe === 'D' ? 'D' : 'H') : allStocksTimeframe;
    applyAllStocksTimeframeUi(activeTf);
    if (el.btnAllStocksTfD) el.btnAllStocksTfD.disabled = running;
    if (el.btnAllStocksTfH) el.btnAllStocksTfH.disabled = running;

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

export async function pollAllStocksFetchStatus() {
    try {
        const res = await fetch(`/api/all-stocks-fetch/status?timeframe=${encodeURIComponent(allStocksTimeframe)}`);
        if (!res.ok) return;
        const s = await res.json();
        const wasRunning = state.allStocksFetchRunning;
        lastAllStocksStatus = s;
        state.allStocksFetchRunning = Boolean(s.running);
        if (state.allStocksFetchRunning && s.timeframe) {
            allStocksTimeframe = s.timeframe === 'D' ? 'D' : 'H';
            localStorage.setItem('cr_all_stocks_tf', allStocksTimeframe);
        }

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
        const res = await fetch(`/api/all-stocks-fetch/start?timeframe=${encodeURIComponent(allStocksTimeframe)}`, { method: 'POST' });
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

function setAllStocksTimeframe(tf) {
    if (state.allStocksFetchRunning) return;
    const next = tf === 'D' ? 'D' : 'H';
    if (allStocksTimeframe === next) return;
    allStocksTimeframe = next;
    localStorage.setItem('cr_all_stocks_tf', next);
    applyAllStocksTimeframeUi(next);
    pollAllStocksFetchStatus();
}

if (el.btnAllStocksTfD) el.btnAllStocksTfD.addEventListener('click', () => setAllStocksTimeframe('D'));
if (el.btnAllStocksTfH) el.btnAllStocksTfH.addEventListener('click', () => setAllStocksTimeframe('H'));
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

export async function pollIndicesSectorsFetchStatus() {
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
        if (toggleIsAuto) toggleIsAuto.disabled = Boolean(ctx.lastSyncStatus?.autoSyncEnabled);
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

const btnSyncMarketNewEl = document.getElementById('btn-sync-market-new');
if (btnSyncMarketNewEl) {
    btnSyncMarketNewEl.addEventListener('click', async () => {
        btnSyncMarketNewEl.disabled = true;
        await fetch('/api/sync/market-new', { method: 'POST' });
        pollSyncStatus();
    });
}

ctx.isUpdatingMarketAuto = false;
const toggleMarketAutoEl = document.getElementById('toggle-market-auto-sync');
if (toggleMarketAutoEl) {
    toggleMarketAutoEl.addEventListener('change', async () => {
        ctx.isUpdatingMarketAuto = true;
        try {
            await fetch('/api/sync/market-auto', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ enabled: toggleMarketAutoEl.checked }),
            });
            await pollSyncStatus();
        } finally {
            ctx.isUpdatingMarketAuto = false;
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

export async function loadChartAvailability() {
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

export async function loadBackupStatus() {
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

