// ╔══════════════════════════════════════════════════════════════════════╗
// ║ generationFiscalClassificationsExcel.js                             ║
// ║ XLSX - Relatório de Classificações Fiscais                           ║
// ║ CONSART ERP | ExcelJS | ESM                                          ║
// ║ Mesmo layout do Relatório de Comissões por NF-e: cabeçalho CONSART,  ║
// ║ KPIs e tabela com filtros (totais com SUBTOTAL).                     ║
// ╚══════════════════════════════════════════════════════════════════════╝

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import ExcelJS from 'exceljs';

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
};

const FMT = { rate: '0.0000', int: '#,##0' };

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

const COLUMNS = [
    { header: 'ID', width: 7, align: 'center' },
    { header: 'Classificação', width: 46 },
    { header: 'Descrição', width: 28 },
    { header: 'NCM', width: 12, align: 'center' },
    { header: 'Descrição NCM', width: 30 },
    { header: 'CEST', width: 11, align: 'center' },
    { header: 'CST IBS/CBS', width: 12, align: 'center' },
    { header: 'cClassTrib', width: 12, align: 'center' },
    { header: 'IBS UF %', width: 10, align: 'right', fmt: FMT.rate },
    { header: 'IBS Mun. %', width: 10, align: 'right', fmt: FMT.rate },
    { header: 'CBS %', width: 10, align: 'right', fmt: FMT.rate },
    { header: 'Perfil fiscal', width: 22 },
    { header: 'Status', width: 10, align: 'center' },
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
    title.value = 'RELATÓRIO DE CLASSIFICAÇÕES FISCAIS';
    title.font = { name: 'Calibri', size: 16, bold: true, color: { argb: ARGB.white } };
    title.alignment = { vertical: 'middle', indent: 1 };

    const sub = sheet.getCell('B2');
    sub.value = 'CONSART ERP  ·  NCM, CEST, IBS/CBS e perfil fiscal das classificações cadastradas';
    sub.font = { name: 'Calibri', size: 10, color: { argb: 'FFC7D4E6' } };
    sub.alignment = { vertical: 'middle', indent: 1 };

    const info = sheet.getCell('B3');
    info.value = `${filterLine(ctx.filters).join('     |     ')}     |     Gerado em: ${ctx.generatedAt}`;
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
    const cst = rng('CST IBS/CBS');
    const cls = rng('cClassTrib');

    // Fórmulas acompanham os filtros aplicados na tabela (SUBTOTAL ignora linhas ocultas)
    const visible = (range) => `SUMPRODUCT(SUBTOTAL(103,OFFSET(${range.split(':')[0]},ROW(${range})-${firstData},0)),--(${range}`;
    const kpis = [
        { label: 'CLASSIFICAÇÕES (FILTRADAS)', cols: 'A6:B6', vcols: 'A7:B7', formula: `SUBTOTAL(103,${rng('Classificação')})`, result: s.total },
        { label: 'ATIVAS', cols: 'C6:D6', vcols: 'C7:D7', formula: `${visible(status)}="Ativa"))`, result: s.active },
        { label: 'INATIVAS', cols: 'E6:F6', vcols: 'E7:F7', formula: `${visible(status)}="Inativa"))`, result: s.inactive },
        {
            label: 'ATIVAS SEM IBS/CBS',
            cols: 'G6:I6',
            vcols: 'G7:I7',
            formula: `SUMPRODUCT(SUBTOTAL(103,OFFSET(${status.split(':')[0]},ROW(${status})-${firstData},0)),--(${status}="Ativa"),--(${cst}=""),--(${cls}=""))`,
            result: s.activeMissingIbs,
        },
        { label: 'COM CEST', cols: 'J6:K6', vcols: 'J7:K7', formula: `SUBTOTAL(103,${rng('CEST')})`, result: s.withCest },
        { label: 'PERFIS FISCAIS', cols: 'L6:M6', vcols: 'L7:M7', value: s.profiles },
    ];

    sheet.getRow(5).height = 8;
    sheet.getRow(6).height = 16;
    sheet.getRow(7).height = 26;
    sheet.getRow(8).height = 8;

    kpis.forEach((k) => {
        sheet.mergeCells(k.cols);
        sheet.mergeCells(k.vcols);

        const l = sheet.getCell(k.cols.split(':')[0]);
        l.value = k.label;
        l.font = { name: 'Calibri', size: 8, bold: true, color: { argb: ARGB.muted } };
        l.alignment = { vertical: 'bottom', indent: 1 };

        const v = sheet.getCell(k.vcols.split(':')[0]);
        v.value = k.formula ? { formula: k.formula, result: k.result } : k.value;
        v.numFmt = FMT.int;
        v.font = { name: 'Calibri', size: 14, bold: true, color: { argb: ARGB.navy } };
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

export async function buildFiscalClassificationsWorkbook({ rows = [], filters = {} } = {}) {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'CONSART ERP';
    workbook.created = new Date();
    workbook.title = 'Relatório de Classificações Fiscais';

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

    const sheet = workbook.addWorksheet('Classificações', {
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
            oddFooter: '&L&8CONSART ERP · Relatório de Classificações Fiscais&R&8Página &P de &N',
        },
    });

    const lastCol = COLUMNS.length;
    COLUMNS.forEach((c, i) => { sheet.getColumn(i + 1).width = c.width; });

    addBrandHeader(sheet, { lastCol, ctx, logoId });

    const headerRow = 9;
    const firstData = headerRow + 1;
    addKpis(sheet, { rows, headerRow });

    const tableRows = rows.map((r) => [
        numOrNull(r.fiscal_classification_id),
        r.classification_name || '(sem nome)',
        r.description || null,
        formatNcm(r.ncm_code) || null,
        r.ncm_description || null,
        formatCest(r.cest_code) || null,
        r.ibscbs_cst || null,
        r.ibscbs_classification || null,
        hasIbsCbs(r) ? numOrNull(r.ibs_uf_rate) : null,
        hasIbsCbs(r) ? numOrNull(r.ibs_municipal_rate) : null,
        hasIbsCbs(r) ? numOrNull(r.cbs_rate) : null,
        r.profile_name || null,
        isActive(r) ? 'Ativa' : 'Inativa',
    ]);

    if (!tableRows.length) {
        const empty = new Array(lastCol).fill(null);
        empty[1] = 'Nenhuma classificação encontrada para os filtros selecionados.';
        tableRows.push(empty);
    }

    sheet.addTable({
        name: 'TabelaClassificacoes',
        ref: `A${headerRow}`,
        headerRow: true,
        totalsRow: true,
        style: { theme: 'TableStyleMedium2', showRowStripes: true },
        columns: COLUMNS.map((c, i) => {
            if (i === 0) return { name: c.header, filterButton: true, totalsRowLabel: 'TOTAL' };
            if (c.header === 'Classificação') return { name: c.header, filterButton: true, totalsRowFunction: 'count' };
            return { name: c.header, filterButton: true, totalsRowFunction: 'none' };
        }),
        rows: tableRows,
    });

    const totalsRowNum = headerRow + tableRows.length + 1;

    for (let r = firstData; r <= totalsRowNum; r += 1) {
        const row = sheet.getRow(r);
        row.height = 17;
        row.font = { name: 'Calibri', size: 10, color: { argb: ARGB.text } };
        COLUMNS.forEach((c, i) => {
            const cell = row.getCell(i + 1);
            if (c.fmt) cell.numFmt = c.fmt;
            cell.alignment = { horizontal: c.align || 'left', vertical: 'middle', indent: c.align ? 0 : 1 };
        });
        row.getCell(2).font = { name: 'Calibri', size: 10, bold: true, color: { argb: ARGB.navy } };
        if (r < totalsRowNum && rows.length) {
            const st = row.getCell(lastCol);
            st.font = { name: 'Calibri', size: 10, bold: true, color: { argb: st.value === 'Ativa' ? ARGB.green : ARGB.red } };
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

export default buildFiscalClassificationsWorkbook;
