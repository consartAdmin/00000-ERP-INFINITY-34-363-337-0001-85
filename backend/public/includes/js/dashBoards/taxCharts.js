// ╔══════════════════════════════════════════════════════════════════════╗
// ║ taxCharts.js — Gráficos do slide Impostos (Início)                  ║
// ║ CONSART ERP                                                        ║
// ║                                                                      ║
// ║ ✅ Cascata: do faturamento ao líquido (cada imposto desce a barra)  ║
// ║ ✅ Colunas empilhadas mês a mês (carga % embaixo de cada mês)       ║
// ║ ✅ Mapa de produtos (área = imposto, cor = carga)                   ║
// ║ ✅ drawResponsive(): redesenha na largura real do painel            ║
// ║                                                                      ║
// ║ Um eixo só, valores em texto (nunca na cor da série), dica no hover. ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { moneyBR } from './dashboardUtils.js';
import { escapeHtml, formatNumber, formatPercentage, shortMoney } from './taxDashboardShared.js';

const INK = '#0f172a';
const INK_SOFT = '#64748b';
const GRID = '#e8edf4';

/** Cores dos impostos (ordem fixa, uma por imposto). */
export const TAX_TONES = Object.freeze(['#e4572e', '#f2a600', '#7c5cdb', '#ee7fac', '#00a3a3', '#8a6d3b', '#94a3b8']);
export const REVENUE_COLOR = '#2563eb';
export const NET_COLOR = '#16a34a';

const money = (v) => `R$ ${shortMoney(v)}`;

/**
 * Desenha `draw(width)` no container e redesenha quando a largura muda
 * (slide aparece, zoom, janela). O SVG usa a largura real: textos não encolhem.
 */
export function drawResponsive(container, draw) {
    if (!container) return;
    container._draw = draw;
    const paint = () => {
        const width = Math.floor(container.clientWidth);
        if (!width || width === container._drawnWidth) return;
        container._drawnWidth = width;
        container.innerHTML = container._draw(width);
    };
    container._drawnWidth = 0;
    paint();
    if (!container._drawObserver && typeof ResizeObserver !== 'undefined') {
        container._drawObserver = new ResizeObserver(paint);
        container._drawObserver.observe(container);
    }
}


// ======================================================================
// CASCATA — FATURAMENTO → IMPOSTOS → LÍQUIDO
// ======================================================================

/**
 * steps: [{ label, value, color }] (impostos, em R$)
 * revenue: faturamento considerado; o líquido é revenue − Σ impostos.
 */
export function waterfallSvg(width, { revenue, steps, height = 280 }) {
    const taxes = steps.filter((s) => Number(s.value) > 0);
    const total = taxes.reduce((sum, s) => sum + Number(s.value), 0);
    const net = Math.max(0, revenue - total);

    const bars = [
        { label: 'Faturamento', value: revenue, from: 0, to: revenue, color: REVENUE_COLOR, kind: 'total' },
    ];
    let level = revenue;
    taxes.forEach((s) => {
        bars.push({ label: s.label, value: s.value, from: level - s.value, to: level, color: s.color, kind: 'tax' });
        level -= s.value;
    });
    bars.push({ label: 'Líquido', value: net, from: 0, to: net, color: NET_COLOR, kind: 'total' });

    const top = 40;
    const bottom = 40;
    const plotH = height - top - bottom;
    const slot = width / bars.length;
    const barW = Math.max(18, Math.min(72, slot * 0.58));
    const y = (v) => top + plotH - (Math.max(0, v) / (revenue || 1)) * plotH;
    const pct = (v) => formatPercentage(revenue > 0 ? (v / revenue) * 100 : 0, 1);
    const maxChars = Math.max(6, Math.floor(slot / 7.8));
    const cut = (t) => (t.length > maxChars ? `${t.slice(0, maxChars - 1)}…` : t);

    const grid = [0.25, 0.5, 0.75, 1].map((f) => {
        const gy = y(revenue * f);
        return `<line x1="0" x2="${width}" y1="${gy}" y2="${gy}" stroke="${GRID}" stroke-width="1"/>`;
    }).join('');

    const marks = bars.map((b, i) => {
        const cx = slot * i + slot / 2;
        const x = cx - barW / 2;
        const y1 = y(b.to);
        const h = Math.max(2, y(b.from) - y1);
        const next = bars[i + 1];
        const connector = next
            ? `<line x1="${cx + barW / 2}" x2="${slot * (i + 1) + slot / 2 - barW / 2}" y1="${y(b.kind === 'tax' ? b.from : b.to)}" y2="${y(b.kind === 'tax' ? b.from : b.to)}" stroke="#94a3b8" stroke-width="1" stroke-dasharray="3 3"/>`
            : '';
        const valueText = b.kind === 'tax' ? `− ${money(b.value)}` : money(b.value);
        const sub = b.kind === 'tax' ? pct(b.value) : (i === 0 ? '100%' : pct(b.value));
        const title = `${b.label}: ${moneyBR(b.value)} (${sub} do faturamento)`;
        return `
          <g class="taxc-hit">
            <title>${escapeHtml(title)}</title>
            <rect x="${x - 6}" y="${top - 30}" width="${barW + 12}" height="${plotH + 30}" fill="transparent"/>
            <rect x="${x}" y="${y1}" width="${barW}" height="${h}" rx="4" fill="${b.color}"/>
            ${connector}
            <text x="${cx}" y="${y1 - 18}" text-anchor="middle" class="taxc-value">${escapeHtml(valueText)}</text>
            <text x="${cx}" y="${y1 - 5}" text-anchor="middle" class="taxc-sub">${escapeHtml(sub)}</text>
            <text x="${cx}" y="${height - bottom + 18}" text-anchor="middle" class="taxc-label${b.kind === 'total' ? ' is-strong' : ''}">${escapeHtml(cut(b.label))}</text>
          </g>`;
    }).join('');

    return `
      <svg class="taxc-svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img"
        aria-label="Do faturamento ao líquido: faturamento ${escapeHtml(moneyBR(revenue))}, impostos ${escapeHtml(moneyBR(total))}, líquido ${escapeHtml(moneyBR(net))}">
        ${grid}
        <line x1="0" x2="${width}" y1="${top + plotH}" y2="${top + plotH}" stroke="#cbd5e1" stroke-width="1"/>
        ${marks}
      </svg>`;
}


// ======================================================================
// COLUNAS EMPILHADAS — MÊS A MÊS
// ======================================================================

/**
 * months: [{ label, partial, rate, title }]
 * series: [{ label, color, values[] }]
 */
export function stackedMonthsSvg(width, { months, series, height = 280 }) {
    const totals = months.map((_, i) => series.reduce((sum, s) => sum + Number(s.values[i] || 0), 0));
    const max = Math.max(...totals, 1);
    const top = 26;
    const bottom = 42;
    const plotH = height - top - bottom;
    const slot = width / months.length;
    const barW = Math.max(14, Math.min(44, slot * 0.52));
    const y = (v) => top + plotH - (v / max) * plotH;

    const cols = months.map((m, i) => {
        const cx = slot * i + slot / 2;
        let acc = 0;
        const segs = series.map((s) => {
            const v = Number(s.values[i] || 0);
            if (v <= 0) return '';
            const y1 = y(acc + v);
            const h = Math.max(1, y(acc) - y1 - 2);
            acc += v;
            return `<rect x="${cx - barW / 2}" y="${y1}" width="${barW}" height="${h}" rx="3" fill="${s.color}"${m.partial ? ' opacity=".55"' : ''}>
              <title>${escapeHtml(`${m.label} · ${s.label}: ${moneyBR(v)}`)}</title></rect>`;
        }).join('');
        return `
          <g class="taxc-hit">
            <title>${escapeHtml(m.title || m.label)}</title>
            ${segs}
            <text x="${cx}" y="${y(totals[i]) - 7}" text-anchor="middle" class="taxc-value">${escapeHtml(money(totals[i]))}</text>
            <text x="${cx}" y="${height - bottom + 17}" text-anchor="middle" class="taxc-label">${escapeHtml(m.label)}${m.partial ? '*' : ''}</text>
            <text x="${cx}" y="${height - bottom + 33}" text-anchor="middle" class="taxc-sub">${escapeHtml(formatPercentage(m.rate, 1))}</text>
          </g>`;
    }).join('');

    return `
      <svg class="taxc-svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Impostos mês a mês">
        <line x1="0" x2="${width}" y1="${top + plotH}" y2="${top + plotH}" stroke="#cbd5e1" stroke-width="1"/>
        ${cols}
      </svg>`;
}


// ======================================================================
// MAPA DE PRODUTOS (TREEMAP SQUARIFIED)
// ======================================================================

function squarify(items, x, y, w, h) {
    const total = items.reduce((sum, it) => sum + it.value, 0);
    if (!total) return [];
    const scale = (w * h) / total;
    const nodes = items.map((it) => ({ ...it, area: it.value * scale }));
    const out = [];

    let rect = { x, y, w, h };
    let row = [];
    const worst = (r, side) => {
        const s = r.reduce((sum, n) => sum + n.area, 0);
        const max = Math.max(...r.map((n) => n.area));
        const min = Math.min(...r.map((n) => n.area));
        return Math.max((side * side * max) / (s * s), (s * s) / (side * side * min));
    };
    const layoutRow = (r) => {
        const s = r.reduce((sum, n) => sum + n.area, 0);
        if (rect.w >= rect.h) {
            const colW = s / rect.h;
            let cy = rect.y;
            r.forEach((n) => { const nh = n.area / colW; out.push({ ...n, x: rect.x, y: cy, w: colW, h: nh }); cy += nh; });
            rect = { x: rect.x + colW, y: rect.y, w: rect.w - colW, h: rect.h };
        } else {
            const rowH = s / rect.w;
            let cx = rect.x;
            r.forEach((n) => { const nw = n.area / rowH; out.push({ ...n, x: cx, y: rect.y, w: nw, h: rowH }); cx += nw; });
            rect = { x: rect.x, y: rect.y + rowH, w: rect.w, h: rect.h - rowH };
        }
    };

    nodes.forEach((n) => {
        const side = Math.min(rect.w, rect.h);
        if (!row.length || worst([...row, n], side) <= worst(row, side)) {
            row.push(n);
        } else {
            layoutRow(row);
            row = [n];
        }
    });
    if (row.length) layoutRow(row);
    return out;
}

/** items: [{ label, value, rate, color, title }] já ordenados do maior para o menor. */
export function treemapSvg(width, { items, height = 250 }) {
    const cells = squarify(items.filter((it) => it.value > 0), 0, 0, width, height);
    const body = cells.map((c) => {
        const pad = 2;
        const w = Math.max(0, c.w - pad);
        const h = Math.max(0, c.h - pad);
        const showName = w > 70 && h > 34;
        const showValue = w > 54 && h > 20;
        const chars = Math.max(4, Math.floor((w - 16) / 8));
        const name = c.label.length > chars ? `${c.label.slice(0, chars - 1)}…` : c.label;
        return `
          <g class="taxc-hit">
            <title>${escapeHtml(c.title || c.label)}</title>
            <rect x="${c.x + 1}" y="${c.y + 1}" width="${w}" height="${h}" rx="6" fill="${c.color}"/>
            ${showName ? `<text x="${c.x + 9}" y="${c.y + 19}" class="taxc-cell-name" fill="${c.ink || '#fff'}">${escapeHtml(name)}</text>` : ''}
            ${showValue ? `<text x="${c.x + 9}" y="${c.y + (showName ? 37 : 15)}" class="taxc-cell-value" fill="${c.ink || '#fff'}">${escapeHtml(money(c.value))}${w > 120 ? ` · ${escapeHtml(formatPercentage(c.rate, 1))}` : ''}</text>` : ''}
          </g>`;
    }).join('');

    return `
      <svg class="taxc-svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Impostos por produto">
        ${body}
      </svg>`;
}

/** Cor da célula pela carga do produto: quanto maior a carga, mais escuro. */
export function rateColor(rate) {
    const r = Number(rate || 0);
    if (r > 20) return '#b42318';
    if (r > 10) return '#e4572e';
    return '#f4a582';
}

export { INK, INK_SOFT, formatNumber };
