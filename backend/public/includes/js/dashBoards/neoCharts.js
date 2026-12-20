// ╔══════════════════════════════════════════════════════════════════════╗
// ║ neoCharts.js — Gráficos dos slides da Home (visual Escuro / Claro)  ║
// ║ CONSART ERP                                                        ║
// ║                                                                      ║
// ║ SVG puro, sem biblioteca. Cada função devolve uma string de HTML.   ║
// ║ As cores vêm do tema escolhido na ⚙ (classe neo-dark / neo-clean   ║
// ║ no #includeDashBoard). Texto sempre na cor de texto do tema; a cor ║
// ║ da série fica só na marca (barra, linha, anel).                     ║
// ╚══════════════════════════════════════════════════════════════════════╝

const PALETTES = Object.freeze({
    dark: {
        text: '#ffffff', soft: '#8b9bc0', grid: 'rgba(148,163,209,.14)', dot: '#0b1224', track: .14, glow: .9,
        blue: '#60a5fa', green: '#34d399', red: '#fb7185', violet: '#a78bfa',
        amber: '#facc15', cyan: '#22d3ee', pink: '#f472b6', orange: '#fb923c', slate: '#94a3b8',
    },
    clean: {
        text: '#0f172a', soft: '#64748b', grid: '#e8edf4', dot: '#ffffff', track: .14, glow: .3,
        blue: '#2563eb', green: '#10b981', red: '#f43f5e', violet: '#8b5cf6',
        amber: '#f59e0b', cyan: '#0ea5e9', pink: '#ec4899', orange: '#f97316', slate: '#64748b',
    },
});

let currentTheme = 'clean';
let uid = 0;

export function setNeoTheme(theme) {
    currentTheme = theme === 'dark' ? 'dark' : 'clean';
}

export function neoTheme() {
    return currentTheme;
}

export function neoPalette() {
    return PALETTES[currentTheme];
}

/** Sequência fixa de cores para séries sem cor própria (impostos, origens...). */
export function neoSeriesColors() {
    const p = neoPalette();
    return [p.cyan, p.pink, p.amber, p.violet, p.orange, p.green, p.blue, p.red];
}

/** Cores fixas por imposto: a mesma cor em todos os gráficos do slide. */
export function neoTaxColor(key, index = 0) {
    const p = neoPalette();
    const fixed = {
        icms: p.cyan, icms_st: p.blue, cofins: p.pink, pis: p.amber, ipi: p.violet,
        das: p.orange, iss: p.green, irpj: p.blue, csll: p.red, difal: p.slate,
    };
    const k = String(key || '').toLowerCase();
    return fixed[k] || neoSeriesColors()[index % 8];
}

export function esc(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function n(value) {
    const v = Number(value);
    return Number.isFinite(v) ? v : 0;
}

function fx(value) {
    return n(value).toFixed(1);
}

export function neoShortMoney(value) {
    const v = n(value);
    const abs = Math.abs(v);
    const sign = v < 0 ? '−' : '';
    if (abs >= 1_000_000) return `${sign}R$ ${(abs / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
    if (abs >= 10_000) return `${sign}R$ ${(abs / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil`;
    if (abs >= 1_000) return `${sign}R$ ${(abs / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`;
    return `${sign}R$ ${abs.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`;
}

export function neoMoney(value) {
    return n(value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function neoPct(value, digits = 1) {
    return `${n(value).toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;
}

export function neoInt(value) {
    return Math.round(n(value)).toLocaleString('pt-BR');
}

function defs(extra = '') {
    const p = neoPalette();
    const id = `neo${++uid}`;
    const slope = p.glow;
    return {
        id,
        html: `<defs><filter id="${id}g" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="${currentTheme === 'dark' ? 4 : 2.5}" result="b0"/>
            <feComponentTransfer in="b0" result="b"><feFuncA type="linear" slope="${slope}"/></feComponentTransfer>
            <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>${extra}</defs>`,
    };
}

function grad(id, color, a1 = .55, a2 = 0) {
    return `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity="${a1}"/><stop offset="1" stop-color="${color}" stop-opacity="${a2}"/></linearGradient>`;
}

function svg(w, h, body, label = '') {
    return `<svg class="neo-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">${body}</svg>`;
}

function arc(cx, cy, r, a0, a1) {
    const rad = (a) => (a * Math.PI) / 180;
    const x0 = cx + r * Math.cos(rad(a0));
    const y0 = cy + r * Math.sin(rad(a0));
    const x1 = cx + r * Math.cos(rad(a1));
    const y1 = cy + r * Math.sin(rad(a1));
    const large = ((a1 - a0) % 360 + 360) % 360 > 180 ? 1 : 0;
    return `M${fx(x0)},${fx(y0)} A${r},${r} 0 ${large} 1 ${fx(x1)},${fx(y1)}`;
}

export function neoEmpty(text) {
    return `<div class="neo-empty">${esc(text)}</div>`;
}

/** Legenda com bolinhas (para 2+ séries). */
export function neoLegend(items) {
    return `<div class="neo-legend">${items.map((i) => `<span><i style="background:${i.color}"></i>${esc(i.label)}</span>`).join('')}</div>`;
}

/** Lista "nome · valor · %" que acompanha os anéis. */
export function neoValueList(items, { format = neoShortMoney, pcts = null, total = null } = {}) {
    const sum = total ?? items.reduce((s, i) => s + n(i.value), 0);
    return `<div class="neo-vlist">${items.map((i, idx) => {
        const pct = pcts ? pcts[idx] : (sum > 0 ? (n(i.value) / sum) * 100 : 0);
        return `<div class="neo-vlist__row" title="${esc(`${i.label}: ${neoMoney(i.value)}`)}">
          <i style="background:${i.color}"></i><span class="neo-vlist__name">${esc(i.label)}</span>
          <b>${esc(format(i.value))}</b><span class="neo-vlist__pct">${pct == null ? '' : neoPct(pct, 0)}</span></div>`;
    }).join('')}</div>`;
}

/**
 * Anéis concêntricos: um anel por item, preenchido pela fração do item
 * (value / total, ou item.fraction quando informado).
 */
export function neoRings(items, { center = '', caption = '', total = null, size = 220, label = '' } = {}) {
    const p = neoPalette();
    const list = items.slice(0, 5);
    if (!list.length) return neoEmpty('Sem dados para exibir.');
    const sum = total ?? list.reduce((s, i) => s + n(i.value), 0);
    const c = size / 2;
    const stroke = list.length > 3 ? 12 : 14;
    const gap = stroke + (list.length > 3 ? 7 : 8);
    const d = defs();
    let r = c - stroke / 2 - 2;
    let out = d.html;
    list.forEach((item) => {
        const frac = Math.max(0, Math.min(1, item.fraction ?? (sum > 0 ? n(item.value) / sum : 0)));
        out += `<circle cx="${c}" cy="${c}" r="${fx(r)}" fill="none" stroke="${item.color}" stroke-opacity="${p.track}" stroke-width="${stroke}"/>`;
        if (frac > 0) {
            const sweep = Math.max(3, Math.min(359.9, 360 * frac));
            out += `<path d="${arc(c, c, r, -90, -90 + sweep)}" fill="none" stroke="${item.color}" stroke-width="${stroke}" stroke-linecap="round" filter="url(#${d.id}g)"><title>${esc(item.title || `${item.label}: ${neoPct(frac * 100, 1)}`)}</title></path>`;
        }
        r -= gap;
    });
    out += `<text x="${c}" y="${c + 3}" text-anchor="middle" font-size="${String(center).length > 8 ? 19 : 24}" font-weight="800" fill="${p.text}">${esc(center)}</text>`;
    if (caption) out += `<text x="${c}" y="${c + 22}" text-anchor="middle" font-size="10" fill="${p.soft}" letter-spacing="2">${esc(String(caption).toUpperCase())}</text>`;
    return `<div class="neo-rings">${svg(size, size, out, label)}</div>`;
}

/** Linhas com área em degradê, várias séries no MESMO eixo. */
export function neoLines({ labels = [], series = [], format = neoShortMoney, min = null, max = null, ticks = 4, w = 900, h = 300, area = true, average = false, label = '' }) {
    const p = neoPalette();
    const count = labels.length;
    if (count < 2 || !series.length || series.every((s) => s.values.every((v) => !n(v)))) return neoEmpty('Sem dados no período.');
    const all = series.flatMap((s) => s.values.map(n));
    let lo = min ?? Math.min(0, ...all);
    let hi = max ?? Math.max(...all) * 1.12;
    if (hi <= lo) hi = lo + 1;
    const top = 24;
    const bot = 30;
    const left = 66;
    const right = 18;
    const ph = h - top - bot;
    const x = (i) => left + (i * (w - left - right)) / (count - 1);
    // Valor fora da escala fica na borda: o gráfico nunca sai do cartão.
    const y = (v) => top + ph - ((Math.min(hi, Math.max(lo, n(v))) - lo) / (hi - lo)) * ph;
    const d = defs(series.map((s, i) => grad(`neoA${uid + 1}_${i}`, s.color, currentTheme === 'dark' ? .42 : .26, 0)).join(''));
    const gid = uid;
    let out = d.html;
    for (let k = 0; k <= ticks; k += 1) {
        const v = lo + ((hi - lo) * k) / ticks;
        out += `<line x1="${left}" x2="${w - right}" y1="${fx(y(v))}" y2="${fx(y(v))}" stroke="${p.grid}"/><text x="${left - 8}" y="${fx(y(v) + 4)}" text-anchor="end" font-size="11" fill="${p.soft}">${esc(format(v))}</text>`;
    }
    series.forEach((s, si) => {
        const pts = s.values.map((v, i) => [x(i), y(v)]);
        const path = `M${pts.map(([a, b]) => `${fx(a)},${fx(b)}`).join(' L')}`;
        if (area) out += `<path d="${path} L${fx(pts[pts.length - 1][0])},${top + ph} L${fx(pts[0][0])},${top + ph} Z" fill="url(#neoA${gid}_${si})"/>`;
        out += `<path d="${path}" fill="none" stroke="${s.color}" stroke-width="2.6" stroke-linejoin="round" filter="url(#${d.id}g)"/>`;
        pts.forEach(([a, b], i) => {
            out += `<circle cx="${fx(a)}" cy="${fx(b)}" r="${i === pts.length - 1 ? 5 : 3.4}" fill="${p.dot}" stroke="${s.color}" stroke-width="2.2"><title>${esc(`${s.label} · ${labels[i]}: ${format(s.values[i])}`)}</title></circle>`;
        });
        const [la, lb] = pts[pts.length - 1];
        out += `<text x="${fx(la - 10)}" y="${fx(lb - 11)}" text-anchor="end" font-size="12.5" font-weight="800" fill="${p.text}">${esc(format(s.values[s.values.length - 1]))}</text>`;
    });
    if (average && series[0]) {
        const vals = series[0].values.map(n);
        const avg = vals.reduce((s, v) => s + v, 0) / vals.length;
        out += `<line x1="${left}" x2="${w - right}" y1="${fx(y(avg))}" y2="${fx(y(avg))}" stroke="${p.soft}" stroke-opacity=".7" stroke-dasharray="3 6"/><text x="${left + 6}" y="${fx(y(avg) - 7)}" font-size="11" fill="${p.soft}">média ${esc(format(avg))}</text>`;
    }
    const step = Math.ceil(count / 12);
    labels.forEach((lab, i) => {
        if (i % step && i !== count - 1) return;
        out += `<text x="${fx(x(i))}" y="${h - 8}" text-anchor="middle" font-size="11" fill="${p.soft}" letter-spacing=".5">${esc(String(lab).toUpperCase())}</text>`;
    });
    return svg(w, h, out, label);
}

/** Colunas em pares (ex.: débito × crédito, a receber × a pagar). */
export function neoPairBars({ groups = [], first, second, format = neoShortMoney, w = 560, h = 300, label = '' }) {
    const p = neoPalette();
    if (!groups.length || groups.every((g) => !n(g.a) && !n(g.b))) return neoEmpty('Sem dados no período.');
    const top = 28;
    const bot = 30;
    const ph = h - top - bot;
    const mx = Math.max(...groups.map((g) => Math.max(n(g.a), n(g.b)))) * 1.15 || 1;
    const slot = w / groups.length;
    const bw = Math.min(44, slot * 0.3);
    const y = (v) => top + ph - (Math.max(0, n(v)) / mx) * ph;
    const d = defs(grad(`neoP${uid + 1}a`, first.color, .95, .3) + grad(`neoP${uid + 1}b`, second.color, .95, .3));
    const gid = uid;
    let out = d.html;
    [.25, .5, .75, 1].forEach((f) => { out += `<line x1="0" x2="${w}" y1="${fx(y(mx * f))}" y2="${fx(y(mx * f))}" stroke="${p.grid}"/>`; });
    groups.forEach((g, i) => {
        const cx = slot * i + slot / 2;
        [[g.a, first, 'a', cx - bw - 3], [g.b, second, 'b', cx + 3]].forEach(([v, s, k, x0]) => {
            const hh = Math.max(n(v) > 0 ? 2 : 0, y(0) - y(v));
            out += `<rect x="${fx(x0)}" y="${fx(y(0) - hh)}" width="${fx(bw)}" height="${fx(hh)}" rx="5" fill="url(#neoP${gid}${k})" stroke="${s.color}" stroke-width="1.2" filter="url(#${d.id}g)"><title>${esc(`${g.label} · ${s.label}: ${neoMoney(v)}`)}</title></rect>`;
            if (groups.length <= 8) out += `<text x="${fx(x0 + bw / 2)}" y="${fx(y(0) - hh - 7)}" text-anchor="middle" font-size="11" font-weight="800" fill="${p.text}">${esc(format(v))}</text>`;
        });
        out += `<text x="${fx(cx)}" y="${h - 8}" text-anchor="middle" font-size="11" fill="${p.soft}" letter-spacing="1">${esc(String(g.label).toUpperCase())}</text>`;
    });
    return svg(w, h, out, label);
}

/**
 * Cascata: total → descontos → total.
 * steps: [{ label, value, color, kind: 'total' | 'minus' }]
 */
export function neoWaterfall({ steps = [], w = 900, h = 320, base = null, label = '' }) {
    const p = neoPalette();
    const first = n(steps[0]?.value);
    if (!steps.length || first <= 0) return neoEmpty('Sem faturamento no período.');
    const top = 50;
    const bot = 32;
    const ph = h - top - bot;
    const ref = base ?? first;
    const mx = Math.max(first, ...steps.map((s) => n(s.value))) || 1;
    const slot = w / steps.length;
    const bw = Math.min(78, slot * 0.5);
    const y = (v) => top + ph - (Math.max(0, n(v)) / mx) * ph;
    const d = defs(steps.map((s, i) => grad(`neoW${uid + 1}_${i}`, s.color, .95, .25)).join(''));
    const gid = uid;
    let out = d.html;
    [.25, .5, .75, 1].forEach((f) => { out += `<line x1="0" x2="${w}" y1="${fx(y(mx * f))}" y2="${fx(y(mx * f))}" stroke="${p.grid}"/>`; });
    let level = first;
    steps.forEach((s, i) => {
        const v = n(s.value);
        let a;
        let b;
        if (s.kind === 'minus') {
            a = level - v;
            b = level;
            level -= v;
        } else {
            a = 0;
            b = v;
            level = v;
        }
        const cx = slot * i + slot / 2;
        const hh = Math.max(3, y(a) - y(b));
        out += `<rect x="${fx(cx - bw / 2)}" y="${fx(y(b))}" width="${fx(bw)}" height="${fx(hh)}" rx="6" fill="url(#neoW${gid}_${i})" stroke="${s.color}" stroke-width="1.4" filter="url(#${d.id}g)"><title>${esc(`${s.label}: ${neoMoney(v)}`)}</title></rect>`;
        out += `<text x="${fx(cx)}" y="${fx(y(b) - 24)}" text-anchor="middle" font-size="14" font-weight="800" fill="${p.text}">${s.kind === 'minus' ? '− ' : ''}${esc(neoShortMoney(v))}</text>`;
        out += `<text x="${fx(cx)}" y="${fx(y(b) - 8)}" text-anchor="middle" font-size="11" fill="${p.soft}">${neoPct(ref > 0 ? (v / ref) * 100 : 0, 1)}</text>`;
        out += `<text x="${fx(cx)}" y="${h - 9}" text-anchor="middle" font-size="10.5" fill="${p.soft}" letter-spacing="1">${esc(String(s.label).toUpperCase())}</text>`;
        if (i < steps.length - 1) {
            const ly = y(s.kind === 'minus' ? a : b);
            out += `<line x1="${fx(cx + bw / 2)}" x2="${fx(cx + slot - bw / 2)}" y1="${fx(ly)}" y2="${fx(ly)}" stroke="${p.soft}" stroke-opacity=".6" stroke-dasharray="3 5"/>`;
        }
    });
    return svg(w, h, out, label);
}

/** Colunas em blocos de LED (uma cor por coluna). */
export function neoLedColumns({ labels = [], values = [], colors = [], format = neoInt, titles = [], w = 560, h = 300, label = '' }) {
    const p = neoPalette();
    if (!values.length || values.every((v) => !n(v))) return neoEmpty('Sem dados para exibir.');
    const top = 26;
    const bot = 30;
    const ph = h - top - bot;
    const slot = w / values.length;
    const bw = Math.min(64, slot * 0.52);
    const cell = 8;
    const gap = 3;
    const mx = Math.max(...values.map(n)) * 1.05 || 1;
    const d = defs();
    let out = d.html;
    values.forEach((raw, i) => {
        const v = n(raw);
        const cx = slot * i + slot / 2;
        const cells = v > 0 ? Math.max(1, Math.round(((v / mx) * ph) / (cell + gap))) : 0;
        const color = colors[i] || p.blue;
        const yb = top + ph;
        let blocks = '';
        for (let k = 0; k < cells; k += 1) {
            blocks += `<rect x="${fx(cx - bw / 2)}" y="${fx(yb - (k + 1) * (cell + gap))}" width="${fx(bw)}" height="${cell}" rx="2" fill="${color}"/>`;
        }
        out += `<g filter="url(#${d.id}g)"><title>${esc(titles[i] || `${labels[i]}: ${format(v)}`)}</title>${blocks}</g>`;
        out += `<text x="${fx(cx)}" y="${fx(yb - cells * (cell + gap) - 8)}" text-anchor="middle" font-size="12" font-weight="800" fill="${p.text}">${esc(format(v))}</text>`;
        out += `<text x="${fx(cx)}" y="${h - 9}" text-anchor="middle" font-size="10.5" fill="${p.soft}" letter-spacing=".5">${esc(String(labels[i] ?? '').toUpperCase())}</text>`;
    });
    return svg(w, h, out, label);
}

/** Barras horizontais com brilho (ranking curto). */
export function neoHBars(items, { format = neoShortMoney, w = 420, bar = 12, gap = 30, label = '' } = {}) {
    const p = neoPalette();
    if (!items.length) return neoEmpty('Sem dados para exibir.');
    const mx = Math.max(...items.map((i) => n(i.value))) || 1;
    const d = defs();
    let out = d.html;
    let yy = 6;
    items.forEach((item) => {
        const name = String(item.label || '');
        const short = name.length > 34 ? `${name.slice(0, 33)}…` : name;
        out += `<text x="0" y="${yy + 11}" font-size="12.5" font-weight="700" fill="${p.text}">${esc(short)}<title>${esc(name)}</title></text>`;
        out += `<text x="${w}" y="${yy + 11}" text-anchor="end" font-size="12.5" font-weight="800" fill="${p.text}">${esc(format(item.value))}</text>`;
        out += `<rect x="0" y="${yy + 18}" width="${w}" height="${bar}" rx="${bar / 2}" fill="${item.color}" fill-opacity="${p.track}"/>`;
        out += `<rect x="0" y="${yy + 18}" width="${fx(Math.max(bar, (n(item.value) / mx) * w))}" height="${bar}" rx="${bar / 2}" fill="${item.color}" filter="url(#${d.id}g)"><title>${esc(`${name}: ${neoMoney(item.value)}`)}</title></rect>`;
        yy += bar + gap;
    });
    return svg(w, yy, out, label);
}
