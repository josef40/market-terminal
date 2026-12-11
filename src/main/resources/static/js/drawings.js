import { ctx, el, state } from './state.js';
import { candleSeries, chart, logicalToTimestamp, resetChartView, timestampToLogical, updateVolumeStats, volumeChart, volumeSeries } from './chart-core.js';
import { loadDrawingHistory } from './fetching.js';

// --- Freehand Chart Drawing (Z = Crosshair, X = Draw, Eye = Hide/Show) ---
ctx.activeTool = 'cross';
let drawingsVisible = true;
ctx.activeStroke = null;
ctx.activeStrokePx = null;
let activeMeasure = null;
let activeTrend = null;
let activeBox = null;
let hlineHoverPrice = null;
let draggingDrawing = null;

export function resizeDrawCanvas() {
    if (!el.drawCanvas) return;
    const dpr = window.devicePixelRatio || 1;
    const w = el.chartContainer.clientWidth;
    const h = el.chartContainer.clientHeight;
    el.drawCanvas.width = Math.max(1, Math.floor(w * dpr));
    el.drawCanvas.height = Math.max(1, Math.floor(h * dpr));
}

export function setTool(tool) {
    ctx.activeTool = tool;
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

export function renderDrawings() {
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

    if (ctx.showLodIndicator && ctx.lodSegments.length > 0 && ctx.hasChartData) {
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
        for (let i = 0; i < ctx.lodSegments.length; i++) {
            const seg = ctx.lodSegments[i];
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
            const nextSeg = i + 1 < ctx.lodSegments.length ? ctx.lodSegments[i + 1] : null;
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
        if (ctx.activeStroke) allStrokes.push(ctx.activeStroke);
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

    if (ctx.activeTool === 'hline' && hlineHoverPrice !== null && state.activeSymbol) {
        drawHorizontalLine(ctx, hlineHoverPrice, plotW, totalW, totalH, true);
    }

    drawMeasureOverlay(ctx, ts);
}

export async function loadDrawings(symbol) {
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
        if (ctx.activeTool !== 'draw' && ctx.activeTool !== 'measure' && ctx.activeTool !== 'hline' && ctx.activeTool !== 'trend' && ctx.activeTool !== 'box' && ctx.activeTool !== 'text') return;
        const rect = el.drawCanvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const p = candleSeries.coordinateToPrice(y);
        if (p === null) return;

        if (ctx.activeTool === 'text') {
            const l = chart.timeScale().coordinateToLogical(x);
            if (l === null) return;
            e.preventDefault();
            e.stopPropagation();
            openChartTextEditor(x, y, { l, p, t: logicalToTimestamp(l) }, null);
            return;
        }

        if (ctx.activeTool === 'hline') {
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
        if (ctx.activeTool === 'measure') {
            activeMeasure = { startL: l, startP: p, endL: l, endP: p };
            renderDrawings();
            return;
        }

        if (ctx.activeTool === 'trend' || ctx.activeTool === 'box') {
            const pt = { l, p, t: logicalToTimestamp(l) };
            if (ctx.activeTool === 'trend') {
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

        ctx.activeStroke = [{ l, p, t: logicalToTimestamp(l) }];
        ctx.activeStrokePx = { x, y };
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

        if (ctx.activeTool === 'hline') {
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

        if (!ctx.activeStroke) return;
        if (ctx.activeStrokePx && Math.hypot(x - ctx.activeStrokePx.x, y - ctx.activeStrokePx.y) < 4) return;

        const l = chart.timeScale().coordinateToLogical(x);
        const p = candleSeries.coordinateToPrice(y);
        if (l === null || p === null) return;
        ctx.activeStroke.push({ l, p, t: logicalToTimestamp(l) });
        ctx.activeStrokePx = { x, y };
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
        if (!ctx.activeStroke || !state.activeSymbol) return;
        const sym = state.activeSymbol;
        const strokes = state.drawingsCache.get(sym) || [];
        strokes.push(ctx.activeStroke);
        state.drawingsCache.set(sym, strokes);
        state.redoCache.set(sym, []);
        ctx.activeStroke = null;
        ctx.activeStrokePx = null;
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
        if (ctx.activeTool === 'draw' || ctx.activeTool === 'measure' || ctx.activeTool === 'hline' || ctx.activeTool === 'trend' || ctx.activeTool === 'box' || ctx.activeTool === 'text') {
            e.preventDefault();
            e.stopPropagation();
            ctx.activeStroke = null;
            ctx.activeStrokePx = null;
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
        if (e.button !== 0 || ctx.activeTool !== 'cross') return;
        const hit = findHitDrawing(e.clientX, e.clientY);
        if (!hit) return;
        e.preventDefault();
        e.stopPropagation();
    }, { capture: true });

    el.chartContainer.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || ctx.activeTool !== 'cross') return;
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
        if (e.buttons !== 0 || draggingDrawing || ctx.activeTool !== 'cross') return;
        const hit = findHitDrawing(e.clientX, e.clientY);
        el.chartContainer.classList.toggle('hline-hover', hit?.type === 'hline');
        el.chartContainer.classList.toggle('trend-hover', Boolean(hit) && hit.type !== 'hline');
    });

    el.chartContainer.addEventListener('dblclick', (e) => {
        if (ctx.activeTool !== 'cross' || !state.activeSymbol) return;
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
ctx.chartContextMenu = null;

export function closeChartContextMenu() {
    if (ctx.chartContextMenu) {
        ctx.chartContextMenu.remove();
        ctx.chartContextMenu = null;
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
        const hitDrawing = !onPriceScale && ctx.activeTool === 'cross' ? findHitDrawing(e.clientX, e.clientY) : null;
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
                if (!nextAuto && el.btnChartReset && ctx.hasChartData && state.activeSymbol) {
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
                    label: 'Measure',
                    icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z"/><path d="m14.5 12.5 2-2"/><path d="m11.5 9.5 2-2"/><path d="m8.5 6.5 2-2"/></svg>',
                },
                {
                    id: 'draw',
                    label: 'Draw',
                    icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg>',
                },
                {
                    id: 'hline',
                    label: 'Horizontal Line',
                    icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="12" x2="21" y2="12"/><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/></svg>',
                },
                {
                    id: 'trend',
                    label: 'Trend Line',
                    icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="19" x2="20" y2="5"/><circle cx="4" cy="19" r="2" fill="currentColor" stroke="none"/><circle cx="20" cy="5" r="2" fill="currentColor" stroke="none"/></svg>',
                },
                {
                    id: 'box',
                    label: 'Box',
                    icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="14" rx="1"/></svg>',
                },
                {
                    id: 'text',
                    label: 'Text',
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
        ctx.chartContextMenu = menu;
    });
}

export function undoDrawing() {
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

export function redoDrawing() {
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
    if (!ctx.hasChartData || ctx.chartTimeMeta.lastIndex < 0) return null;
    const logical = param.logical ?? chart.timeScale().coordinateToLogical(param.point.x);
    if (logical === null || logical === undefined || Number.isNaN(logical)) return null;
    const idx = Math.round(logical);
    if (idx > ctx.chartTimeMeta.lastIndex) {
        return ctx.chartTimeMeta.lastTime + (idx - ctx.chartTimeMeta.lastIndex) * ctx.chartTimeMeta.stepSeconds;
    }
    if (idx < 0) {
        return ctx.chartTimeMeta.firstTime + idx * ctx.chartTimeMeta.stepSeconds;
    }
    return null;
}



export function updateCandleHlPill(barIdx) {
    if (!el.hdrCandleHl) return;
    const stat = (barIdx != null && barIdx >= 0 && barIdx < ctx.volumeBarStats.length) ? ctx.volumeBarStats[barIdx] : null;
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
        updateVolumeStats(ctx.volumeBarStats.length - 1);
        updateCandleHlPill(-1);
        return;
    }
    const hoverTime = resolveHoverTime(param);
    if (!hoverTime) {
        el.hoverTimePill.classList.add('hidden');
        volumeChart.clearCrosshairPosition();
        updateVolumeStats(ctx.volumeBarStats.length - 1);
        updateCandleHlPill(-1);
        return;
    }
    const barIdx = ctx.volumeBarIndexByTime.get(hoverTime);
    updateVolumeStats(barIdx != null ? barIdx : ctx.volumeBarStats.length - 1);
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

