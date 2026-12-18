// ╔══════════════════════════════════════════════════════════════════════╗
// ║ consartStandardExcel.js                                              ║
// ║ Padrão novo de Excel do CONSART ERP (mesmo layout de Contas a        ║
// ║ Receber / Classificação Fiscal): faixa azul com logo, título e       ║
// ║ filtros, linha de KPIs que acompanham os filtros da tabela e tabela  ║
// ║ do Excel com cabeçalho azul, listras e linha de TOTAL.               ║
// ║ ExcelJS | ESM                                                        ║
// ╚══════════════════════════════════════════════════════════════════════╝

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import ExcelJS from 'exceljs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGO_PATH = path.resolve(__dirname, '../public/imagens/brasaoConsart.png');

export const ARGB = Object.freeze({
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
});

export const FMT = Object.freeze({
    money: '"R$" #,##0.00;[Red]-"R$" #,##0.00',
    int: '#,##0',
    qty: '#,##0.###',
    date: 'dd/mm/yyyy',
    percent: '0.00%',
});

const thin = (argb = ARGB.border) => ({ style: 'thin', color: { argb } });
const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

export function colLetter(n) {
    let s = '';
    let x = n;
    while (x > 0) {
        const m = (x - 1) % 26;
        s = String.fromCharCode(65 + m) + s;
        x = Math.floor((x - 1) / 26);
    }
    return s;
}

export const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
};

/** Data "YYYY-MM-DD", timestamp ou Date → Date UTC (o Excel mostra o dia certo, sem fuso). */
export function excelDate(value) {
    if (!value) return null;
    if (value instanceof Date) {
        if (Number.isNaN(value.getTime())) return null;
        // Datas vindas do Postgres (date) chegam à meia-noite local: usa o dia local.
        return new Date(Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()));
    }
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
    return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
}

export function brDate(value) {
    const d = excelDate(value);
    if (!d) return '';
    return d.toISOString().slice(0, 10).split('-').reverse().join('/');
}

/** "dd/mm/aaaa a dd/mm/aaaa" (ou o padrão informado quando não há datas). */
export function periodLabel(start, end, fallback = 'Todos') {
    if (!start && !end) return fallback;
    return `${brDate(start) || 'início'} a ${brDate(end) || 'hoje'}`;
}

export function createWorkbook(title) {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'CONSART ERP';
    workbook.created = new Date();
    workbook.title = title;

    let logoId = null;
    try {
        if (fs.existsSync(LOGO_PATH)) {
            logoId = workbook.addImage({ buffer: fs.readFileSync(LOGO_PATH), extension: 'png' });
        }
    } catch {
        logoId = null;
    }

    workbook.consartLogoId = logoId;
    workbook.consartGeneratedAt = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    return workbook;
}

function addBrandHeader(sheet, { lastCol, title, subtitle, filters, generatedAt, logoId }) {
    const last = colLetter(lastCol);

    sheet.getRow(1).height = 34;
    sheet.getRow(2).height = 18;
    sheet.getRow(3).height = 20;

    for (let r = 1; r <= 3; r += 1) {
        for (let c = 1; c <= lastCol; c += 1) sheet.getCell(r, c).fill = fill(ARGB.navy);
    }

    sheet.getRow(4).height = 4;
    for (let c = 1; c <= lastCol; c += 1) sheet.getCell(4, c).fill = fill(ARGB.teal);

    // Texto a partir da coluna A, com recuo para não ficar sob o logo
    // (assim o título não "anda" para a direita quando a coluna A é larga).
    sheet.mergeCells(`A1:${last}1`);
    sheet.mergeCells(`A2:${last}2`);
    sheet.mergeCells(`A3:${last}3`);
    // Espaço do logo (~64px) em espaços, conforme o tamanho da fonte.
    const pad = (size) => ' '.repeat(Math.ceil(68 / (size * 0.3)));

    const t = sheet.getCell('A1');
    t.value = pad(16) + String(title || '').toUpperCase();
    t.font = { name: 'Calibri', size: 16, bold: true, color: { argb: ARGB.white } };
    t.alignment = { vertical: 'middle', indent: 0 };

    const sub = sheet.getCell('A2');
    sub.value = `${pad(10)}CONSART ERP  ·  ${subtitle || ''}`;
    sub.font = { name: 'Calibri', size: 10, color: { argb: 'FFC7D4E6' } };
    sub.alignment = { vertical: 'middle', indent: 0 };

    const info = sheet.getCell('A3');
    const pairs = (filters || []).filter(([, v]) => v !== undefined && v !== null && v !== '');
    info.value = pad(9) + [...pairs.map(([l, v]) => `${l}: ${v}`), `Gerado em: ${generatedAt}`].join('     |     ');
    info.font = { name: 'Calibri', size: 9, color: { argb: ARGB.white } };
    info.alignment = { vertical: 'middle', indent: 0 };

    if (logoId != null) {
        sheet.addImage(logoId, { tl: { col: 0.15, row: 0.1 }, ext: { width: 54, height: 54 }, editAs: 'oneCell' });
    }
}

/**
 * Divide as colunas da planilha entre os KPIs (cada KPI ocupa um bloco de colunas).
 * kpi: { label, value, fmt, color?, sumOf?: header, countOf?: header }
 *  - sumOf / countOf viram SUBTOTAL(...) e acompanham os filtros aplicados na tabela.
 */
function addKpis(sheet, { kpis, columns, headerRow, rowCount }) {
    if (!kpis?.length) return;

    const lastCol = columns.length;
    const firstData = headerRow + 1;
    const lastData = headerRow + Math.max(rowCount, 1);
    const rng = (header) => {
        const idx = columns.findIndex((c) => c.header === header);
        if (idx < 0) return null;
        const col = colLetter(idx + 1);
        return `${col}${firstData}:${col}${lastData}`;
    };

    sheet.getRow(5).height = 8;
    sheet.getRow(6).height = 16;
    sheet.getRow(7).height = 26;
    sheet.getRow(8).height = 8;

    // Cada KPI recebe um bloco de colunas com largura parecida (pela largura real das colunas).
    const count = Math.min(kpis.length, lastCol);
    const widths = columns.map((c) => c.width || 14);
    const totalWidth = widths.reduce((a, b) => a + b, 0);
    // Partição em blocos contíguos que maximiza a largura do menor bloco
    // (desempate: blocos mais parecidos entre si).
    const blockWidth = (i, j) => widths.slice(i, j).reduce((x, y) => x + y, 0);
    const memo = new Map();
    const best = (start, parts) => {
        const key = `${start}:${parts}`;
        if (memo.has(key)) return memo.get(key);
        let result;
        if (parts === 1) {
            const w = blockWidth(start, lastCol);
            result = { min: w, sq: w * w, ends: [lastCol] };
        } else {
            result = { min: -1, sq: Infinity, ends: [] };
            for (let e = start + 1; e <= lastCol - (parts - 1); e += 1) {
                const w = blockWidth(start, e);
                const rest = best(e, parts - 1);
                const min = Math.min(w, rest.min);
                const sq = w * w + rest.sq;
                if (min > result.min + 1e-9 || (Math.abs(min - result.min) < 1e-9 && sq < result.sq)) {
                    result = { min, sq, ends: [e, ...rest.ends] };
                }
            }
        }
        memo.set(key, result);
        return result;
    };
    const ends = best(0, count).ends;

    // Bloco estreito demais para um valor em R$: alarga as colunas dele.
    const MIN_BLOCK = 18;
    let startCol = 0;
    ends.forEach((end) => {
        const w = blockWidth(startCol, end);
        if (w < MIN_BLOCK) {
            const factor = MIN_BLOCK / w;
            for (let c = startCol; c < end; c += 1) {
                widths[c] = Math.round(widths[c] * factor * 10) / 10;
                sheet.getColumn(c + 1).width = widths[c];
            }
        }
        startCol = end;
    });
    let from = 1;

    kpis.slice(0, count).forEach((k, idx) => {
        const to = ends[idx];

        if (to > from) {
            sheet.mergeCells(6, from, 6, to);
            sheet.mergeCells(7, from, 7, to);
        }

        const l = sheet.getCell(6, from);
        l.value = String(k.label || '').toUpperCase();
        l.font = { name: 'Calibri', size: 8, bold: true, color: { argb: ARGB.muted } };
        l.alignment = { vertical: 'bottom', indent: 1 };

        const v = sheet.getCell(7, from);
        const sumRange = k.sumOf ? rng(k.sumOf) : null;
        const countRange = k.countOf ? rng(k.countOf) : null;
        if (sumRange) v.value = { formula: `SUBTOTAL(109,${sumRange})`, result: k.value };
        else if (countRange) v.value = { formula: `SUBTOTAL(103,${countRange})`, result: k.value };
        else v.value = k.value;
        if (k.fmt) v.numFmt = k.fmt;
        v.font = { name: 'Calibri', size: 14, bold: true, color: { argb: k.color || ARGB.navy } };
        v.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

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

        from = to + 1;
    });
}

let tableCounter = 0;

/**
 * Adiciona uma aba no padrão novo.
 * columns: [{ header, width, align?: 'left'|'center'|'right', fmt?, sum?: true, count?: true, strong?: true }]
 * rows: array de arrays (mesma ordem das colunas)
 */
export function addStandardSheet(workbook, {
    sheetName,
    title,
    subtitle,
    filters = [],
    kpis = [],
    columns: inputColumns,
    rows = [],
    emptyText = 'Nenhum registro encontrado para os filtros selecionados.',
    tabColor = ARGB.blue,
}) {
    let columns = inputColumns;
    const sheet = workbook.addWorksheet(sheetName, {
        properties: { tabColor: { argb: tabColor } },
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
            oddFooter: `&L&8CONSART ERP · ${title}&R&8Página &P de &N`,
        },
    });

    // Planilhas estreitas: alarga as colunas para os KPIs e a faixa de filtros caberem.
    const minWidth = Math.max(110, (kpis.length || 0) * 20);
    const sumWidth = columns.reduce((a, c) => a + (c.width || 14), 0);
    if (sumWidth < minWidth) {
        const factor = minWidth / sumWidth;
        columns = columns.map((c) => ({ ...c, width: Math.round((c.width || 14) * factor * 10) / 10 }));
    }

    const lastCol = columns.length;
    columns.forEach((c, i) => { sheet.getColumn(i + 1).width = c.width || 14; });

    addBrandHeader(sheet, {
        lastCol, title, subtitle, filters,
        generatedAt: workbook.consartGeneratedAt,
        logoId: workbook.consartLogoId,
    });

    const headerRow = kpis.length ? 9 : 6;
    const firstData = headerRow + 1;
    addKpis(sheet, { kpis, columns, headerRow, rowCount: rows.length });

    const tableRows = rows.map((r) => [...r]);
    const hasData = tableRows.length > 0;
    if (!hasData) {
        const empty = new Array(lastCol).fill(null);
        const textCol = Math.max(0, columns.findIndex((c) => !c.fmt && !c.sum));
        empty[textCol] = emptyText;
        tableRows.push(empty);
    }

    tableCounter += 1;
    const tableName = `Tabela${String(sheetName).normalize('NFD').replace(/[^A-Za-z0-9]/g, '')}${tableCounter}`;

    sheet.addTable({
        name: tableName,
        ref: `A${headerRow}`,
        headerRow: true,
        totalsRow: true,
        style: { theme: 'TableStyleMedium2', showRowStripes: true },
        columns: columns.map((c, i) => {
            if (c.sum) return { name: c.header, filterButton: true, totalsRowFunction: 'sum' };
            if (c.count) return { name: c.header, filterButton: true, totalsRowFunction: 'count' };
            if (i === 0) return { name: c.header, filterButton: true, totalsRowLabel: 'TOTAL' };
            return { name: c.header, filterButton: true, totalsRowFunction: 'none' };
        }),
        rows: tableRows,
    });

    const totalsRowNum = headerRow + tableRows.length + 1;

    for (let r = firstData; r <= totalsRowNum; r += 1) {
        const row = sheet.getRow(r);
        row.height = 17;
        columns.forEach((c, i) => {
            const cell = row.getCell(i + 1);
            if (c.fmt) cell.numFmt = c.fmt;
            cell.alignment = { horizontal: c.align || 'left', vertical: 'middle', indent: c.align ? 0 : 1 };
            cell.font = c.strong
                ? { name: 'Calibri', size: 10, bold: true, color: { argb: ARGB.navy } }
                : { name: 'Calibri', size: 10, color: { argb: ARGB.text } };
        });
    }

    const hdr = sheet.getRow(headerRow);
    hdr.height = 22;
    hdr.eachCell((cell) => {
        cell.fill = fill(ARGB.blue);
        cell.font = { name: 'Calibri', bold: true, color: { argb: ARGB.white }, size: 10 };
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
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

    return sheet;
}

export async function workbookToBuffer(workbook) {
    return Buffer.from(await workbook.xlsx.writeBuffer());
}
