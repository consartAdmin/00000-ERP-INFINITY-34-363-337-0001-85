// ╔══════════════════════════════════════════════════════════════════════╗
// ║ generationFiscalClassificationsPdf.js                               ║
// ║ PDF - Relatório de Classificações Fiscais                            ║
// ║ CONSART ERP | PDFKit | ESM                                           ║
// ║ Mesmo layout do Relatório de Comissões por NF-e: cabeçalho navy com  ║
// ║ logo, KPIs, gráficos e tabela com totais.                            ║
// ╚══════════════════════════════════════════════════════════════════════╝

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import PDFDocument from 'pdfkit';

import {
    filterLine,
    formatCest,
    formatNcm,
    hasIbsCbs,
    isActive,
    summarize,
} from './fiscalClassificationsReport.shared.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGO_PATH = path.resolve(__dirname, '../public/imagens/brasaoConsart.png');

const TITLE = 'Relatório de Classificações Fiscais';

const C = {
    navy: '#0f2747',
    blue: '#174a7e',
    teal: '#14b8a6',
    text: '#1e293b',
    muted: '#64748b',
    border: '#dbe3ee',
    soft: '#f4f7fb',
    zebra: '#f8fafc',
    white: '#ffffff',
    green: '#15803d',
    red: '#b91c1c',
};

const SERIES = ['#174a7e', '#14b8a6', '#f59e0b', '#8b5cf6', '#ef4444', '#0ea5e9', '#84cc16', '#64748b'];

const PAGE = { margin: 28, headerH: 74, compactHeaderH: 46, footerH: 26 };

/* ======================================================================
   Helpers
====================================================================== */

const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
};

const int = (v) => num(v).toLocaleString('pt-BR', { maximumFractionDigits: 0 });

const rate = (v) => num(v).toLocaleString('pt-BR', { minimumFractionDigits: 4, maximumFractionDigits: 4 });

function safe(value, fallback = '-') {
    const s = String(value ?? '').trim();
    return s || fallback;
}

function fit(doc, text, width) {
    const s = String(text ?? '');
    if (width <= 0 || doc.widthOfString(s) <= width) return s;

    let lo = 0;
    let hi = s.length;
    while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (doc.widthOfString(`${s.slice(0, mid).trimEnd()}…`) <= width) lo = mid;
        else hi = mid - 1;
    }
    return `${s.slice(0, lo).trimEnd()}…`;
}

function countBy(rows, keyFn) {
    const map = new Map();
    rows.forEach((r) => {
        const key = keyFn(r);
        map.set(key, (map.get(key) || 0) + 1);
    });
    return [...map.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}

/* ======================================================================
   Header / Footer
====================================================================== */

function drawLogo(doc, x, y, size) {
    try {
        if (fs.existsSync(LOGO_PATH)) {
            doc.image(LOGO_PATH, x, y, { fit: [size, size], align: 'center', valign: 'center' });
            return true;
        }
    } catch {
        // sem logo
    }
    return false;
}

function drawFullHeader(doc, filters) {
    const W = doc.page.width;

    doc.rect(0, 0, W, PAGE.headerH).fill(C.navy);
    doc.rect(0, PAGE.headerH, W, 3).fill(C.teal);

    const hasLogo = drawLogo(doc, PAGE.margin, 13, 48);
    const tx = PAGE.margin + (hasLogo ? 60 : 0);

    doc.fillColor(C.white).font('Helvetica-Bold').fontSize(17)
        .text(TITLE, tx, 20, { lineBreak: false });
    doc.fillColor('#c7d4e6').font('Helvetica').fontSize(9)
        .text('CONSART ERP  ·  NCM, CEST, IBS/CBS e perfil fiscal das classificações cadastradas', tx, 44, { lineBreak: false });

    // "Rótulo: valor" → duas colunas à direita
    const [busca, ncm, cest, perfil, status] = filterLine(filters).map((s) => {
        const i = s.indexOf(':');
        return [s.slice(0, i), s.slice(i + 1).trim()];
    });
    const lines = [
        busca,
        ['NCM / CEST', `${ncm[1]}  ·  ${cest[1]}`],
        ['Perfil / Status', `${perfil[1]}  ·  ${status[1]}`],
    ];

    const rx = W - PAGE.margin - 260;
    let ly = 16;
    lines.forEach(([label, value]) => {
        doc.font('Helvetica').fontSize(8).fillColor('#9fb3cc')
            .text(`${label}:`, rx, ly, { width: 90, align: 'right', lineBreak: false });
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor(C.white);
        doc.text(fit(doc, value, 164), rx + 96, ly - 0.5, { width: 164, lineBreak: false });
        ly += 15;
    });

    return PAGE.headerH + 3;
}

function drawCompactHeader(doc, title) {
    const W = doc.page.width;

    doc.rect(0, 0, W, PAGE.compactHeaderH).fill(C.navy);
    doc.rect(0, PAGE.compactHeaderH, W, 2).fill(C.teal);

    const hasLogo = drawLogo(doc, PAGE.margin, 8, 30);
    const tx = PAGE.margin + (hasLogo ? 40 : 0);

    doc.fillColor(C.white).font('Helvetica-Bold').fontSize(12).text(TITLE, tx, 12, { lineBreak: false });
    doc.fillColor('#c7d4e6').font('Helvetica').fontSize(8).text(title, tx, 28, { lineBreak: false });

    return PAGE.compactHeaderH + 2;
}

function drawFooters(doc, generatedAt) {
    const range = doc.bufferedPageRange();

    for (let i = range.start; i < range.start + range.count; i += 1) {
        doc.switchToPage(i);
        const W = doc.page.width;
        const y = doc.page.height - PAGE.footerH + 4;
        const oldBottom = doc.page.margins.bottom;
        doc.page.margins.bottom = 0;

        doc.moveTo(PAGE.margin, y - 6).lineTo(W - PAGE.margin, y - 6).strokeColor(C.border).lineWidth(0.6).stroke();
        doc.font('Helvetica').fontSize(7.5).fillColor(C.muted);
        doc.text(`CONSART ERP  ·  ${TITLE}`, PAGE.margin, y, { lineBreak: false });
        doc.text(`Gerado em ${generatedAt}`, W / 2 - 100, y, { width: 200, align: 'center', lineBreak: false });
        doc.text(`Página ${i + 1} de ${range.count}`, W - PAGE.margin - 120, y, { width: 120, align: 'right', lineBreak: false });

        doc.page.margins.bottom = oldBottom;
    }
}

/* ======================================================================
   KPIs / gráficos
====================================================================== */

function drawKpis(doc, y, kpis) {
    const gap = 10;
    const totalW = doc.page.width - PAGE.margin * 2;
    const w = (totalW - gap * (kpis.length - 1)) / kpis.length;
    const h = 58;

    kpis.forEach((k, i) => {
        const x = PAGE.margin + i * (w + gap);
        doc.roundedRect(x, y, w, h, 6).fillAndStroke(C.white, C.border);
        doc.rect(x, y + 8, 3, h - 16).fill(k.color);

        doc.font('Helvetica').fontSize(8).fillColor(C.muted)
            .text(k.label.toUpperCase(), x + 14, y + 11, { width: w - 24, lineBreak: false, characterSpacing: 0.4 });
        doc.font('Helvetica-Bold').fontSize(15).fillColor(C.text)
            .text(fit(doc, k.value, w - 24), x + 14, y + 26, { width: w - 24, lineBreak: false });
        if (k.hint) {
            doc.font('Helvetica').fontSize(7).fillColor(C.muted)
                .text(fit(doc, k.hint, w - 24), x + 14, y + 44, { width: w - 24, lineBreak: false });
        }
    });

    return y + h;
}

function drawPanel(doc, x, y, w, h, title, subtitle) {
    doc.roundedRect(x, y, w, h, 6).fillAndStroke(C.white, C.border);
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(C.text).text(title, x + 12, y + 10, { width: w - 24, lineBreak: false });
    if (subtitle) {
        doc.font('Helvetica').fontSize(7).fillColor(C.muted).text(subtitle, x + 12, y + 23, { width: w - 24, lineBreak: false });
    }
    return { cx: x + 12, cy: y + 38, cw: w - 24, ch: h - 48 };
}

function drawEmpty(doc, area) {
    doc.font('Helvetica').fontSize(8).fillColor(C.muted)
        .text('Sem dados para os filtros.', area.cx, area.cy + area.ch / 2 - 4, { width: area.cw, align: 'center' });
}

function drawHorizontalBars(doc, area, data, color, labelW = 120) {
    if (!data.length) return drawEmpty(doc, area);

    const max = Math.max(...data.map((d) => d.value), 1);
    const valueW = 34;
    const barMaxW = area.cw - labelW - valueW - 8;
    const rowH = Math.min(18, area.ch / data.length);
    const barH = Math.min(11, rowH - 5);

    data.forEach((d, i) => {
        const ry = area.cy + i * rowH;
        const by = ry + (rowH - barH) / 2;
        const bw = Math.max(2, (d.value / max) * barMaxW);

        doc.font('Helvetica').fontSize(7.5).fillColor(C.text)
            .text(fit(doc, d.label, labelW - 6), area.cx, by + 2, { width: labelW - 6, lineBreak: false });
        doc.roundedRect(area.cx + labelW, by, barMaxW, barH, 2).fill(C.soft);
        doc.roundedRect(area.cx + labelW, by, bw, barH, 2).fill(color);
        doc.font('Helvetica-Bold').fontSize(7.5).fillColor(C.text)
            .text(int(d.value), area.cx + labelW + barMaxW + 6, by + 2, { width: valueW, lineBreak: false });
    });
    return null;
}

function arcPath(cx, cy, rOuter, rInner, a0, a1) {
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const p = (r, a) => `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
    return [
        `M ${p(rOuter, a0)}`,
        `A ${rOuter} ${rOuter} 0 ${large} 1 ${p(rOuter, a1)}`,
        `L ${p(rInner, a1)}`,
        `A ${rInner} ${rInner} 0 ${large} 0 ${p(rInner, a0)}`,
        'Z',
    ].join(' ');
}

function drawDonut(doc, area, data, centerLabel) {
    const total = data.reduce((s, d) => s + d.value, 0);
    if (!data.length || total <= 0) return drawEmpty(doc, area);

    const r = Math.min(area.ch / 2, 50);
    const cx = area.cx + r + 2;
    const cy = area.cy + area.ch / 2;

    let a = -Math.PI / 2;
    data.forEach((d) => {
        const span = (d.value / total) * Math.PI * 2;
        if (span <= 0) return;
        if (span >= Math.PI * 2 - 0.0001) {
            doc.path(arcPath(cx, cy, r, r * 0.6, a, a + Math.PI)).fill(d.color);
            doc.path(arcPath(cx, cy, r, r * 0.6, a + Math.PI, a + Math.PI * 2)).fill(d.color);
        } else {
            doc.path(arcPath(cx, cy, r, r * 0.6, a, a + span)).fill(d.color);
        }
        a += span;
    });

    doc.font('Helvetica-Bold').fontSize(10).fillColor(C.text)
        .text(int(total), cx - r * 0.6, cy - 9, { width: r * 1.2, align: 'center', lineBreak: false });
    doc.font('Helvetica').fontSize(6.5).fillColor(C.muted)
        .text(centerLabel, cx - r * 0.6, cy + 3, { width: r * 1.2, align: 'center', lineBreak: false });

    const lx = cx + r + 14;
    const lw = area.cx + area.cw - lx;
    const lh = 30;
    let ly = cy - (data.length * lh) / 2;

    data.forEach((d) => {
        doc.rect(lx, ly + 2, 7, 7).fill(d.color);
        doc.font('Helvetica-Bold').fontSize(8).fillColor(C.text)
            .text(fit(doc, d.label, lw - 12), lx + 11, ly + 1, { width: lw - 11, lineBreak: false });
        doc.font('Helvetica').fontSize(7.5).fillColor(C.muted)
            .text(`${int(d.value)}  ·  ${((d.value / total) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`,
                lx + 11, ly + 13, { width: lw - 11, lineBreak: false });
        ly += lh;
    });
    return null;
}

/* ======================================================================
   Tabela
====================================================================== */

function makeTable(doc, { title, columns, rowH = 17, headerH = 20 }) {
    const x0 = PAGE.margin;
    const width = doc.page.width - PAGE.margin * 2;
    const limit = () => doc.page.height - PAGE.footerH - 10;

    const drawHead = (y) => {
        doc.rect(x0, y, width, headerH).fill(C.blue);
        doc.font('Helvetica-Bold').fontSize(7.5).fillColor(C.white);
        let cx = x0;
        columns.forEach((col) => {
            doc.text(col.label, cx + 4, y + 6.5, { width: col.w - 8, align: col.align || 'left', lineBreak: false });
            cx += col.w;
        });
        return y + headerH;
    };

    const ensure = (y, needed) => {
        if (y + needed <= limit()) return y;
        doc.addPage();
        const top = drawCompactHeader(doc, `${title} (continuação)`) + 12;
        return drawHead(top);
    };

    const row = (y, values, { index = 0, bold = false, fill = null, color = C.text, colors = [] } = {}) => {
        const yy = ensure(y, rowH);
        doc.rect(x0, yy, width, rowH).fill(fill || (index % 2 ? C.zebra : C.white));
        doc.moveTo(x0, yy + rowH).lineTo(x0 + width, yy + rowH).strokeColor('#edf1f6').lineWidth(0.5).stroke();

        let cx = x0;
        columns.forEach((col, i) => {
            doc.font(bold || col.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(7).fillColor(colors[i] || color);
            doc.text(fit(doc, values[i], col.w - 8), cx + 4, yy + (rowH - 7) / 2, {
                width: col.w - 8,
                align: col.align || 'left',
                lineBreak: false,
            });
            cx += col.w;
        });
        return yy + rowH;
    };

    const section = (y) => {
        const yy = ensure(y, 26 + headerH + rowH * 2);
        doc.font('Helvetica-Bold').fontSize(11).fillColor(C.navy).text(title, x0, yy, { lineBreak: false });
        doc.rect(x0, yy + 15, 34, 2).fill(C.teal);
        return drawHead(yy + 24);
    };

    return { section, row, width };
}

function fitColumns(columns, width) {
    const fixed = columns.reduce((s, c) => s + (c.w || 0), 0);
    const flex = columns.filter((c) => !c.w);
    const each = flex.length ? (width - fixed) / flex.length : 0;
    return columns.map((c) => ({ ...c, w: c.w || each }));
}

/* ======================================================================
   Main
====================================================================== */

export async function generateFiscalClassificationsPdf({ rows = [], filters = {} } = {}) {
    return new Promise((resolve, reject) => {
        try {
            const doc = new PDFDocument({
                size: 'A4',
                layout: 'landscape',
                margin: PAGE.margin,
                bufferPages: true,
                info: { Title: TITLE, Author: 'CONSART ERP' },
            });

            const chunks = [];
            doc.on('data', (chunk) => chunks.push(chunk));
            doc.on('end', () => resolve(Buffer.concat(chunks)));
            doc.on('error', reject);

            const generatedAt = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
            const s = summarize(rows);
            const fullW = doc.page.width - PAGE.margin * 2;

            /* ---------------- Capa: KPIs + gráficos ---------------- */
            let y = drawFullHeader(doc, filters) + 14;

            y = drawKpis(doc, y, [
                { label: 'Classificações', value: int(s.total), hint: 'Conforme os filtros da tela', color: SERIES[0] },
                { label: 'Ativas', value: int(s.active), hint: 'Disponíveis no cadastro de produtos', color: SERIES[1] },
                { label: 'Inativas', value: int(s.inactive), hint: 'Desativadas', color: SERIES[7] },
                { label: 'Ativas sem IBS/CBS', value: int(s.activeMissingIbs), hint: 'Sem CST / cClassTrib informado', color: s.activeMissingIbs > 0 ? '#ef4444' : SERIES[7] },
                { label: 'Perfis fiscais', value: int(s.profiles), hint: `${int(s.withCest)} com CEST informado`, color: SERIES[2] },
            ]) + 12;

            const byProfile = countBy(rows, (r) => safe(r.profile_name, 'Sem perfil fiscal'));
            const byChapter = countBy(rows, (r) => {
                const d = String(r.ncm_code ?? '').replace(/\D/g, '');
                return d.length >= 2 ? `Capítulo ${d.slice(0, 2)}` : 'Sem NCM';
            });

            const ibsData = [
                { label: 'Com IBS/CBS', value: rows.filter(hasIbsCbs).length, color: SERIES[1] },
                { label: 'Sem IBS/CBS', value: rows.filter((r) => !hasIbsCbs(r)).length, color: '#ef4444' },
            ];

            const panelGap = 10;
            const panelH = 170;
            const pw1 = fullW * 0.36;
            const pw2 = fullW * 0.30;
            const pw3 = fullW - pw1 - pw2 - panelGap * 2;

            const a1 = drawPanel(doc, PAGE.margin, y, pw1, panelH, 'Classificações por perfil fiscal', `Top ${Math.min(7, byProfile.length)} perfis`);
            drawHorizontalBars(doc, a1, byProfile.slice(0, 7), SERIES[0], 130);

            const a2 = drawPanel(doc, PAGE.margin + pw1 + panelGap, y, pw2, panelH, 'Reforma tributária (IBS/CBS)', 'Classificações com CST / cClassTrib informado');
            drawDonut(doc, a2, ibsData, 'classificações');

            const a3 = drawPanel(doc, PAGE.margin + pw1 + pw2 + panelGap * 2, y, pw3, panelH, 'Classificações por capítulo NCM', `Top ${Math.min(7, byChapter.length)} capítulos`);
            drawHorizontalBars(doc, a3, byChapter.slice(0, 7), SERIES[1], 70);

            y += panelH + 16;

            /* ---------------- Tabela ---------------- */
            const table = makeTable(doc, {
                title: 'Classificações fiscais',
                columns: fitColumns([
                    { label: 'ID', w: 32, align: 'center' },
                    { label: 'Classificação', bold: true },
                    { label: 'NCM', w: 58, align: 'center' },
                    { label: 'CEST', w: 52, align: 'center' },
                    { label: 'CST', w: 44, align: 'center' },
                    { label: 'cClassTrib', w: 54, align: 'center' },
                    { label: 'IBS UF %', w: 50, align: 'right' },
                    { label: 'CBS %', w: 50, align: 'right' },
                    { label: 'Perfil fiscal', w: 128 },
                    { label: 'Status', w: 46, align: 'center' },
                ], fullW),
            });

            y = table.section(y);

            if (!rows.length) {
                y = table.row(y, ['', 'Nenhuma classificação encontrada para os filtros selecionados.', '', '', '', '', '', '', '', '']);
            }

            rows.forEach((r, i) => {
                const ibs = hasIbsCbs(r);
                const active = isActive(r);
                y = table.row(y, [
                    safe(r.fiscal_classification_id, ''),
                    safe(r.classification_name, '(sem nome)'),
                    safe(formatNcm(r.ncm_code), '—'),
                    safe(formatCest(r.cest_code), '—'),
                    safe(r.ibscbs_cst, '—'),
                    safe(r.ibscbs_classification, '—'),
                    ibs ? rate(r.ibs_uf_rate) : '—',
                    ibs ? rate(r.cbs_rate) : '—',
                    safe(r.profile_name, '—'),
                    active ? 'Ativa' : 'Inativa',
                ], { index: i, colors: { 9: active ? C.green : C.red } });
            });

            table.row(y, [
                'TOTAL',
                `${int(s.total)} classificações  ·  ${int(s.active)} ativas  ·  ${int(s.inactive)} inativas`,
                '', '', '', '',
                '', '', `${int(s.activeMissingIbs)} ativas sem IBS/CBS`, '',
            ], { bold: true, fill: '#e6eef8', color: C.navy });

            drawFooters(doc, generatedAt);
            doc.end();
        } catch (err) {
            reject(err);
        }
    });
}

export default generateFiscalClassificationsPdf;
