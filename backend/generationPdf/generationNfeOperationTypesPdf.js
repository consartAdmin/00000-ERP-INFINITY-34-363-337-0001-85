// ╔══════════════════════════════════════════════════════════════════════╗
// ║ generationNfeOperationTypesPdf.js                                    ║
// ║ PDF - Relatório de Operações Fiscais da NF-e                         ║
// ║ CONSART ERP | PDFKit | ESM                                           ║
// ║ Mesmo layout do Relatório de Classificações Fiscais: cabeçalho navy  ║
// ║ com logo e filtros, KPIs e tabela com totais.                        ║
// ╚══════════════════════════════════════════════════════════════════════╝

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import PDFDocument from 'pdfkit';

import { REPORT_TITLE, filterPairs, summarize, yesNo } from './nfeOperationTypesReport.shared.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGO_PATH = path.resolve(__dirname, '../public/imagens/brasaoConsart.png');

const TITLE = REPORT_TITLE;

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
        .text('CONSART ERP  ·  Natureza, CFOP e comportamento financeiro/estoque das operações da NF-e', tx, 44, { lineBreak: false });

    const [busca, receber, estoque, status] = filterPairs(filters);
    const lines = [
        busca,
        ['Receber / Estoque', `${receber[1]}  ·  ${estoque[1]}`],
        status,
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
   KPIs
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

export async function generateNfeOperationTypesPdf({ rows = [], filters = {} } = {}) {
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

            let y = drawFullHeader(doc, filters) + 14;

            y = drawKpis(doc, y, [
                { label: 'Operações', value: int(s.total), hint: 'Conforme os filtros da tela', color: SERIES[0] },
                { label: 'Ativas', value: int(s.active), hint: `${int(s.inactive)} inativas`, color: SERIES[1] },
                { label: 'Geram contas a receber', value: int(s.receivable), hint: 'Criam título no financeiro', color: SERIES[2] },
                { label: 'Movimentam estoque', value: int(s.stock), hint: 'Baixam estoque na emissão', color: SERIES[3] },
                { label: 'Ativas sem CFOP', value: int(s.missingCfop), hint: 'Sem CFOP interno nem interestadual', color: s.missingCfop > 0 ? '#ef4444' : SERIES[7] },
            ]) + 16;

            const table = makeTable(doc, {
                title: 'Operações fiscais da NF-e',
                columns: fitColumns([
                    { label: 'ID', w: 32, align: 'center' },
                    { label: 'Código', w: 90, bold: true },
                    { label: 'Nome', w: 150, bold: true },
                    { label: 'Natureza da operação' },
                    { label: 'CFOP interno', w: 64, align: 'center' },
                    { label: 'CFOP interest.', w: 64, align: 'center' },
                    { label: 'Gera receber', w: 62, align: 'center' },
                    { label: 'Mov. estoque', w: 62, align: 'center' },
                    { label: 'Status', w: 50, align: 'center' },
                ], fullW),
            });

            y = table.section(y);

            if (!rows.length) {
                y = table.row(y, ['', '', 'Nenhuma operação encontrada para os filtros selecionados.', '', '', '', '', '', '']);
            }

            rows.forEach((r, i) => {
                const active = r.active !== false;
                y = table.row(y, [
                    safe(r.operation_type_id, ''),
                    safe(r.code),
                    safe(r.name, '(sem nome)'),
                    safe(r.nature_operation, '—'),
                    safe(r.cfop_internal, '—'),
                    safe(r.cfop_interstate, '—'),
                    yesNo(r.generates_receivable),
                    yesNo(r.moves_stock),
                    active ? 'Ativa' : 'Inativa',
                ], { index: i, colors: { 8: active ? C.green : C.red } });
            });

            table.row(y, [
                'TOTAL',
                `${int(s.total)} operações`,
                `${int(s.active)} ativas  ·  ${int(s.inactive)} inativas`,
                '', '', '',
                int(s.receivable), int(s.stock), '',
            ], { bold: true, fill: '#e6eef8', color: C.navy });

            drawFooters(doc, generatedAt);
            doc.end();
        } catch (err) {
            reject(err);
        }
    });
}

export default generateNfeOperationTypesPdf;
