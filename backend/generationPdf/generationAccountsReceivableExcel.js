// ╔══════════════════════════════════════════════════════════════════════╗
// ║ generationAccountsReceivableExcel.js                                ║
// ║ XLSX - Relatório de Contas a Receber                                 ║
// ║ CONSART ERP | ExcelJS | ESM                                          ║
// ║ Mesmo layout do Relatório de Classificações Fiscais: cabeçalho       ║
// ║ CONSART, KPIs (acompanham os filtros da tabela) e tabela com totais. ║
// ╚══════════════════════════════════════════════════════════════════════╝

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import ExcelJS from 'exceljs';

import {
    REPORT_TITLE, REPORT_SUBTITLE, num, statusKey, statusLabel, openBalance, summarize, filterPairs,
} from './accountsReceivableReport.shared.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGO_PATH = path.resolve(__dirname, '../public/imagens/brasaoConsart.png');

const ARGB = {
    navy: 'FF0F2747',
    blue: 'FF174A7E',
    teal: 'FF14B8A6',
    text: 'FF1E293B',
    muted: 'FF64748B',
    border: 'FFDBE3EE',
    soft: 'FFF4F7FB',
    white: 'FFFFFFFF',
    totals: 'FFE6EEF8',
    green: 'FF15803D',
    red: 'FFB91C1C',
    amber: 'FFB45309',
};

const STATUS_ARGB = {
    PAID: ARGB.green, RECEIVED: ARGB.green, OVERDUE: ARGB.red, PARTIAL: ARGB.amber,
    CANCELLED: ARGB.muted, CANCELED: ARGB.muted, PENDING: ARGB.blue,
};

const FMT = { money: '"R$" #,##0.00;[Red]-"R$" #,##0.00', int: '#,##0', date: 'dd/mm/yyyy' };

const thin = (argb = ARGB.border) => ({ style: 'thin', color: { argb } });
const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

function colLetter(n) {
    let s = '';
    let x = n;
    while (x > 0) {
        const m = (x - 1) % 26;
        s = String.fromCharCode(65 + m) + s;
        x = Math.floor((x - 1) / 26);
    }
    return s;
}

const numOrNull = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
};

/** Data "YYYY-MM-DD" ou Date → Date UTC (Excel mostra o dia certo, sem fuso). */
function excelDate(value) {
    if (!value) return null;
    const src = value instanceof Date ? value.toISOString() : String(value);
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(src);
    return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
}

const COLUMNS = [
    { header: 'ID', width: 8, align: 'center' },
    { header: 'Cliente (ID)', width: 12, align: 'center' },
    { header: 'Cliente', width: 42 },
    { header: 'Banco', width: 20 },
    { header: 'Tipo doc.', width: 15 },
    { header: 'Nº Fatura', width: 14, align: 'center' },
    { header: 'Emissão', width: 12, align: 'center', fmt: FMT.date },
    { header: 'Vencimento', width: 13, align: 'center', fmt: FMT.date },
    { header: 'Status', width: 12, align: 'center' },
    { header: 'Total', width: 16, align: 'right', fmt: FMT.money, sum: true },
    { header: 'Recebido', width: 16, align: 'right', fmt: FMT.money, sum: true },
    { header: 'Saldo', width: 16, align: 'right', fmt: FMT.money, sum: true },
];

function addBrandHeader(sheet, { lastCol, ctx, logoId }) {
    const last = colLetter(lastCol);

    sheet.getRow(1).height = 34;
    sheet.getRow(2).height = 18;
    sheet.getRow(3).height = 20;

    for (let r = 1; r <= 3; r += 1) {
        for (let c = 1; c <= lastCol; c += 1) sheet.getCell(r, c).fill = fill(ARGB.navy);
    }

    sheet.getRow(4).height = 4;
    for (let c = 1; c <= lastCol; c += 1) sheet.getCell(4, c).fill = fill(ARGB.teal);

    sheet.mergeCells(`B1:${last}1`);
    sheet.mergeCells(`B2:${last}2`);
    sheet.mergeCells(`B3:${last}3`);

    const title = sheet.getCell('B1');
    title.value = REPORT_TITLE.toUpperCase();
    title.font = { name: 'Calibri', size: 16, bold: true, color: { argb: ARGB.white } };
    title.alignment = { vertical: 'middle', indent: 1 };

    const sub = sheet.getCell('B2');
    sub.value = `CONSART ERP  ·  ${REPORT_SUBTITLE}`;
    sub.font = { name: 'Calibri', size: 10, color: { argb: 'FFC7D4E6' } };
    sub.alignment = { vertical: 'middle', indent: 1 };

    const info = sheet.getCell('B3');
    info.value = `${filterPairs(ctx.filters).map(([l, v]) => `${l}: ${v}`).join('     |     ')}     |     Gerado em: ${ctx.generatedAt}`;
    info.font = { name: 'Calibri', size: 9, color: { argb: ARGB.white } };
    info.alignment = { vertical: 'middle', indent: 1 };

    if (logoId != null) {
        sheet.addImage(logoId, { tl: { col: 0.15, row: 0.1 }, ext: { width: 54, height: 54 }, editAs: 'oneCell' });
    }
}

function addKpis(sheet, { rows, headerRow }) {
    const firstData = headerRow + 1;
    const lastData = headerRow + Math.max(rows.length, 1);
    const rng = (name) => {
        const col = colLetter(COLUMNS.findIndex((c) => c.header === name) + 1);
        return `${col}${firstData}:${col}${lastData}`;
    };
    const s = summarize(rows);
    const status = rng('Status');
    const saldo = rng('Saldo');
    // SUBTOTAL ignora linhas ocultas: os KPIs acompanham os filtros aplicados na tabela
    const visible = (range) => `SUBTOTAL(103,OFFSET(${range.split(':')[0]},ROW(${range})-${firstData},0))`;

    const kpis = [
        { label: 'TÍTULOS (FILTRADOS)', cols: 'A6:B6', vcols: 'A7:B7', formula: `SUBTOTAL(103,${rng('Cliente')})`, result: s.count, fmt: FMT.int },
        { label: 'VALOR TOTAL', cols: 'C6:C6', vcols: 'C7:C7', formula: `SUBTOTAL(109,${rng('Total')})`, result: s.total, fmt: FMT.money },
        { label: 'RECEBIDO', cols: 'D6:E6', vcols: 'D7:E7', formula: `SUBTOTAL(109,${rng('Recebido')})`, result: s.paid, fmt: FMT.money, color: ARGB.green },
        { label: 'EM ABERTO', cols: 'F6:H6', vcols: 'F7:H7', formula: `SUBTOTAL(109,${saldo})`, result: s.open, fmt: FMT.money },
        {
            label: 'VENCIDO',
            cols: 'I6:J6',
            vcols: 'I7:J7',
            formula: `SUMPRODUCT(${visible(status)},--(${status}="Vencido"),${saldo})`,
            result: s.overdue,
            fmt: FMT.money,
            color: s.overdue > 0 ? ARGB.red : ARGB.navy,
        },
        { label: 'CLIENTES', cols: 'K6:L6', vcols: 'K7:L7', value: s.customers, fmt: FMT.int },
    ];

    sheet.getRow(5).height = 8;
    sheet.getRow(6).height = 16;
    sheet.getRow(7).height = 26;
    sheet.getRow(8).height = 8;

    kpis.forEach((k) => {
        if (k.cols.split(':')[0] !== k.cols.split(':')[1]) {
            sheet.mergeCells(k.cols);
            sheet.mergeCells(k.vcols);
        }

        const l = sheet.getCell(k.cols.split(':')[0]);
        l.value = k.label;
        l.font = { name: 'Calibri', size: 8, bold: true, color: { argb: ARGB.muted } };
        l.alignment = { vertical: 'bottom', indent: 1 };

        const v = sheet.getCell(k.vcols.split(':')[0]);
        v.value = k.formula ? { formula: k.formula, result: k.result } : k.value;
        v.numFmt = k.fmt;
        v.font = { name: 'Calibri', size: 14, bold: true, color: { argb: k.color || ARGB.navy } };
        v.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

        const [c1, c2] = k.cols.split(':').map((a) => a.replace(/\d+/, ''));
        const from = sheet.getColumn(c1).number;
        const to = sheet.getColumn(c2).number;

        for (let c = from; c <= to; c += 1) {
            for (const r of [6, 7]) {
                const cell = sheet.getCell(r, c);
                cell.fill = fill(ARGB.soft);
                cell.border = {
                    top: r === 6 ? thin() : undefined,
                    bottom: r === 7 ? thin() : undefined,
                    left: c === from ? { style: 'medium', color: { argb: ARGB.teal } } : undefined,
                    right: c === to ? thin() : undefined,
                };
            }
        }
    });
}

export async function buildAccountsReceivableWorkbook({ rows = [], filters = {} } = {}) {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'CONSART ERP';
    workbook.created = new Date();
    workbook.title = REPORT_TITLE;

    let logoId = null;
    try {
        if (fs.existsSync(LOGO_PATH)) {
            logoId = workbook.addImage({ buffer: fs.readFileSync(LOGO_PATH), extension: 'png' });
        }
    } catch {
        logoId = null;
    }

    const ctx = {
        filters,
        generatedAt: new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
    };

    const sheet = workbook.addWorksheet('Contas a Receber', {
        properties: { tabColor: { argb: ARGB.blue } },
        views: [{ showGridLines: false }],
        pageSetup: {
            orientation: 'landscape',
            paperSize: 9,
            fitToPage: true,
            fitToWidth: 1,
            fitToHeight: 0,
            margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
        },
        headerFooter: {
            oddFooter: `&L&8CONSART ERP · ${REPORT_TITLE}&R&8Página &P de &N`,
        },
    });

    const lastCol = COLUMNS.length;
    COLUMNS.forEach((c, i) => { sheet.getColumn(i + 1).width = c.width; });

    addBrandHeader(sheet, { lastCol, ctx, logoId });

    const headerRow = 9;
    const firstData = headerRow + 1;
    addKpis(sheet, { rows, headerRow });

    const tableRows = rows.map((r) => [
        numOrNull(r.id),
        numOrNull(r.customer_id) ?? (r.customer_id || null),
        r.customer_name || null,
        r.account_bank || null,
        r.document_type_name || null,
        r.invoice_number || null,
        excelDate(r.issue_date),
        excelDate(r.due_date),
        statusLabel(statusKey(r)),
        num(r.value),
        num(r.paid_value),
        openBalance(r),
    ]);

    if (!tableRows.length) {
        const empty = new Array(lastCol).fill(null);
        empty[2] = 'Nenhum título encontrado para os filtros selecionados.';
        tableRows.push(empty);
    }

    sheet.addTable({
        name: 'TabelaContasReceber',
        ref: `A${headerRow}`,
        headerRow: true,
        totalsRow: true,
        style: { theme: 'TableStyleMedium2', showRowStripes: true },
        columns: COLUMNS.map((c, i) => {
            if (i === 0) return { name: c.header, filterButton: true, totalsRowLabel: 'TOTAL' };
            if (c.header === 'Cliente') return { name: c.header, filterButton: true, totalsRowFunction: 'count' };
            if (c.sum) return { name: c.header, filterButton: true, totalsRowFunction: 'sum' };
            return { name: c.header, filterButton: true, totalsRowFunction: 'none' };
        }),
        rows: tableRows,
    });

    const totalsRowNum = headerRow + tableRows.length + 1;
    const statusCol = COLUMNS.findIndex((c) => c.header === 'Status') + 1;
    const dueCol = COLUMNS.findIndex((c) => c.header === 'Vencimento') + 1;

    for (let r = firstData; r <= totalsRowNum; r += 1) {
        const row = sheet.getRow(r);
        row.height = 17;
        row.font = { name: 'Calibri', size: 10, color: { argb: ARGB.text } };
        COLUMNS.forEach((c, i) => {
            const cell = row.getCell(i + 1);
            if (c.fmt) cell.numFmt = c.fmt;
            cell.alignment = { horizontal: c.align || 'left', vertical: 'middle', indent: c.align ? 0 : 1 };
        });
        row.getCell(3).font = { name: 'Calibri', size: 10, bold: true, color: { argb: ARGB.navy } };
        row.getCell(lastCol).font = { name: 'Calibri', size: 10, bold: true, color: { argb: ARGB.text } };

        if (r < totalsRowNum && rows.length) {
            const key = statusKey(rows[r - firstData]);
            row.getCell(statusCol).font = { name: 'Calibri', size: 10, bold: true, color: { argb: STATUS_ARGB[key] || ARGB.text } };
            if (key === 'OVERDUE') row.getCell(dueCol).font = { name: 'Calibri', size: 10, color: { argb: ARGB.red } };
        }
    }

    const hdr = sheet.getRow(headerRow);
    hdr.height = 22;
    hdr.eachCell((cell) => {
        cell.fill = fill(ARGB.blue);
        cell.font = { name: 'Calibri', bold: true, color: { argb: ARGB.white }, size: 10 };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
    });

    const tot = sheet.getRow(totalsRowNum);
    tot.height = 20;
    tot.eachCell({ includeEmpty: true }, (cell, c) => {
        if (c > lastCol) return;
        cell.fill = fill(ARGB.totals);
        cell.font = { name: 'Calibri', bold: true, color: { argb: ARGB.navy }, size: 10 };
        cell.border = { top: { style: 'medium', color: { argb: ARGB.blue } } };
    });

    sheet.views = [{ state: 'frozen', ySplit: headerRow, xSplit: 0, showGridLines: false, topLeftCell: `A${firstData}` }];
    sheet.pageSetup.printTitlesRow = `${headerRow}:${headerRow}`;

    return workbook;
}

export default buildAccountsReceivableWorkbook;
