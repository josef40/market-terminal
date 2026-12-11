import { el } from './state.js';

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

export function renderHolidaysCalendar() {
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

export function updateMarketStatusPill() {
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

export function updateChartClock() {
    if (!el.chartClock) return;
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    el.chartClock.innerHTML = `${hh}<span class="chart-clock-sep">:</span>${mm}<span class="chart-clock-sep">:</span>${ss}`;
}
