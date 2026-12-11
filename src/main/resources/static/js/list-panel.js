import { IS_COLORS_STORAGE_KEY, IS_LAST_COLOR_STORAGE_KEY, VALID_SAVED_COLORS, ctx, el, state } from './state.js';
import { closeChartContextMenu } from './drawings.js';
import { getActiveRows } from './data-fetch.js';
import { selectIndex, toggleWatchlist } from './chart-controller.js';
import { CUSTOM_INDICES, MARKET_INDICES } from './indices-sectors.js';
import { clearAllIndicesSectorsColors, clearAllWatchlistColors } from './sync-ui.js';
import { addToBatchFetchQueue } from './fetching.js';

// --- Rendering ---
let dragSourceIndex = null;
let dragSectionId = null;
const WATCHLIST_COLORS = ['amber', 'green', 'blue', 'red'];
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

export async function loadWatchlistSections() {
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

export function saveWatchlistSections() {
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

export function isWatchlistRowHidden(idx) {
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



export function loadIndicesSectorsColors() {
    try {
        const raw = localStorage.getItem(IS_COLORS_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

export function saveIndicesSectorsColors() {
    const map = {};
    for (const r of state.indicesSectorsRows) {
        if (r.color && VALID_SAVED_COLORS.has(r.color)) {
            map[r.symbol] = r.color;
        }
    }
    localStorage.setItem(IS_COLORS_STORAGE_KEY, JSON.stringify(map));
}

export function getLastIndicesSectorsColor() {
    const saved = localStorage.getItem(IS_LAST_COLOR_STORAGE_KEY);
    return VALID_SAVED_COLORS.has(saved) ? saved : 'amber';
}

function saveLastIndicesSectorsColor(color) {
    if (VALID_SAVED_COLORS.has(color)) {
        localStorage.setItem(IS_LAST_COLOR_STORAGE_KEY, color);
        syncToolbarColorPickers();
    }
}

export function getLastWatchlistColor() {
    const saved = localStorage.getItem('cr_last_watchlist_color');
    return VALID_SAVED_COLORS.has(saved) ? saved : 'amber';
}

function saveLastWatchlistColor(color) {
    if (VALID_SAVED_COLORS.has(color)) {
        localStorage.setItem('cr_last_watchlist_color', color);
        syncToolbarColorPickers();
    }
}

function syncToolbarColorPickers() {
    const wlContainer = document.getElementById('watchlist-color-picker');
    if (wlContainer) {
        const active = getLastWatchlistColor();
        wlContainer.querySelectorAll('.toolbar-color-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.color === active);
        });
    }
    const isContainer = document.getElementById('is-color-picker');
    if (isContainer) {
        const active = getLastIndicesSectorsColor();
        isContainer.querySelectorAll('.toolbar-color-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.color === active);
        });
    }
}

function initToolbarColorPickers() {
    const colors = WATCHLIST_COLORS.filter(c => c !== 'none');
    const build = (containerId, getActive, setActive) => {
        const container = document.getElementById(containerId);
        if (!container) return;
        container.innerHTML = '';
        for (const c of colors) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `toolbar-color-btn c-${c}`;
            btn.dataset.color = c;
            btn.title = `Select ${c} mark color`;
            btn.addEventListener('click', () => setActive(c));
            container.appendChild(btn);
        }
    };
    build('watchlist-color-picker', getLastWatchlistColor, saveLastWatchlistColor);
    build('is-color-picker', getLastIndicesSectorsColor, saveLastIndicesSectorsColor);
    syncToolbarColorPickers();
}
initToolbarColorPickers();

export function updateMultiSelectedDom() {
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

export function applyColorToSelection(color, fallbackRow, fallbackSquareEl) {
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

export function renderList() {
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
                const targetColor = row.color === fallbackColor ? null : fallbackColor;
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
                ctx.chartContextMenu = menu;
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
                ctx.chartContextMenu = menu;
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

export function updateNavPosition() {
    const rows = getActiveRows();
    el.navPosition.textContent = rows.length > 0 && state.selectedIndex >= 0
        ? `${state.selectedIndex + 1} / ${rows.length}`
        : '0 / 0';
}

