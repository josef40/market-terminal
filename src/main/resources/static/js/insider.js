import { openSymbolChart } from './fetching.js';
import { setActiveModule } from './main.js';

let insiderLoadedOnce = false;
let insiderRefreshing = false;

function formatInsiderDollarValue(val) {
    const num = Number(val);
    if (!Number.isFinite(num) || num <= 0) return '—';
    if (num >= 1_000_000) return `$${(num / 1_000_000).toFixed(2)}M`;
    if (num >= 10_000) return `$${Math.round(num / 1_000)}K`;
    return `$${Math.round(num).toLocaleString('en-US')}`;
}

function formatInsiderPctOwned(val) {
    if (val === null || val === undefined) return '—';
    const num = Number(val);
    if (!Number.isFinite(num) || num <= 0) return '—';
    if (num < 0.01) return '<0.01%';
    return `${num.toFixed(2)}%`;
}

const INSIDER_CLUSTER_COLORS = [
    '#f59e0b', // amber
    '#a78bfa', // violet
    '#22d3ee', // cyan
    '#f472b6', // pink
    '#fb7185', // rose
    '#38bdf8', // sky
    '#c084fc', // purple
    '#fb923c', // orange
    '#2dd4bf', // teal
    '#e879f9', // fuchsia
    '#facc15', // yellow
    '#818cf8', // indigo
];

function renderInsiderTrades(trades) {
    const tbody = document.getElementById('insider-tbody');
    const statusEl = document.getElementById('insider-status-text');
    if (!tbody) return;
    if (!Array.isArray(trades) || trades.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="insider-empty-cell">No open-market buys found yet — click Refresh</td></tr>';
        if (statusEl) statusEl.textContent = 'Open-market buys (Form 4) · 0 rows';
        return;
    }

    const symCounts = new Map();
    for (const t of trades) {
        if (!t.symbol) continue;
        symCounts.set(t.symbol, (symCounts.get(t.symbol) || 0) + 1);
    }
    const clusterColorMap = new Map();
    let colorIdx = 0;
    for (const t of trades) {
        if (!t.symbol || (symCounts.get(t.symbol) || 0) <= 1 || clusterColorMap.has(t.symbol)) continue;
        clusterColorMap.set(t.symbol, INSIDER_CLUSTER_COLORS[colorIdx % INSIDER_CLUSTER_COLORS.length]);
        colorIdx++;
    }

    tbody.innerHTML = '';
    for (const t of trades) {
        const tr = document.createElement('tr');
        const clusterColor = t.symbol ? clusterColorMap.get(t.symbol) : null;

        const tdTime = document.createElement('td');
        tdTime.textContent = t.filedAtLabel || t.transactionDate || '—';

        const tdSym = document.createElement('td');
        const symSpan = document.createElement('span');
        symSpan.className = 'insider-ticker-link';
        symSpan.textContent = t.symbol || '—';
        symSpan.title = clusterColor
            ? `Open ${t.symbol} in Charting (${symCounts.get(t.symbol)} buys)`
            : `Open ${t.symbol} in Charting`;
        if (clusterColor) {
            symSpan.style.color = clusterColor;
            tdSym.style.boxShadow = `inset 3px 0 0 ${clusterColor}`;
            tdSym.style.background = `${clusterColor}14`;
        }
        symSpan.addEventListener('click', () => {
            if (!t.symbol) return;
            setActiveModule('charting');
            openSymbolChart(t.symbol);
        });
        tdSym.appendChild(symSpan);

        const tdPrice = document.createElement('td');
        tdPrice.textContent = Number.isFinite(Number(t.price)) ? `$${Number(t.price).toFixed(2)}` : '—';

        const tdBought = document.createElement('td');
        tdBought.className = 'insider-bought-val';
        tdBought.textContent = formatInsiderDollarValue(t.dollarValue);

        const tdOwned = document.createElement('td');
        tdOwned.textContent = formatInsiderPctOwned(t.pctOwned);

        const tdName = document.createElement('td');
        tdName.className = 'insider-name-cell';
        tdName.textContent = t.ownerName || '—';
        if (t.ownerName) tdName.title = t.ownerName;

        const tdTitle = document.createElement('td');
        tdTitle.className = 'insider-title-cell';
        tdTitle.textContent = t.ownerTitle || '—';
        if (t.ownerTitle) tdTitle.title = t.ownerTitle;

        tr.append(tdTime, tdSym, tdName, tdTitle, tdPrice, tdOwned, tdBought);
        tbody.appendChild(tr);
    }
    if (statusEl) {
        statusEl.textContent = `Open-market buys (Form 4) · ${trades.length} rows`;
    }
}

export async function loadInsiderTrades() {
    try {
        const res = await fetch('/api/insider/trades');
        if (!res.ok) return;
        const data = await res.json();
        const trades = data.trades || [];
        renderInsiderTrades(trades);
        if (!insiderLoadedOnce && trades.length === 0) {
            insiderLoadedOnce = true;
            refreshInsiderTrades();
        }
        insiderLoadedOnce = true;
    } catch {
        // ignore
    }
}

async function refreshInsiderTrades() {
    if (insiderRefreshing) return;
    insiderRefreshing = true;
    const btn = document.getElementById('btn-insider-refresh');
    const statusEl = document.getElementById('insider-status-text');
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'Refreshing...';
    }
    if (statusEl) {
        statusEl.textContent = 'Fetching latest Form 4 filings from SEC EDGAR...';
    }
    try {
        const res = await fetch('/api/insider/refresh', { method: 'POST' });
        if (!res.ok) return;
        const data = await res.json();
        renderInsiderTrades(data.trades || []);
        if (statusEl) {
            const count = (data.trades || []).length;
            statusEl.textContent = `Open-market buys (Form 4) · ${count} rows (+${data.newTrades || 0} new, checked ${data.checkedFilings || 0})`;
        }
    } catch {
        if (statusEl) statusEl.textContent = 'Failed to fetch from SEC EDGAR';
    } finally {
        insiderRefreshing = false;
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'Refresh';
        }
    }
}

const btnInsiderRefreshEl = document.getElementById('btn-insider-refresh');
if (btnInsiderRefreshEl) {
    btnInsiderRefreshEl.addEventListener('click', refreshInsiderTrades);
}

