// ╔══════════════════════════════════════════════════════════════════════╗
// ║ generationNfeOperationTypesExcel.js — Excel Operações Fiscais NF-e  ║
// ║ CONSART ERP | ExcelJS | ESM — padrão novo (consartStandardExcel.js) ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { FMT, createWorkbook, addStandardSheet, workbookToBuffer } from './consartStandardExcel.js';
import { REPORT_TITLE, filterPairs, summarize, yesNo } from '../generationPdf/nfeOperationTypesReport.shared.js';

export async function generateNfeOperationTypesExcel({ rows = [], filters = {} } = {}) {
    const s = summarize(rows);
    const workbook = createWorkbook(REPORT_TITLE);
    addStandardSheet(workbook, {
        sheetName: 'Operações fiscais',
        title: REPORT_TITLE,
        subtitle: 'Natureza, CFOP e comportamento financeiro/estoque das operações da NF-e',
        filters: filterPairs(filters),
        kpis: [
            { label: 'Operações', value: s.total, fmt: FMT.int, countOf: 'Código' },
            { label: 'Ativas', value: s.active, fmt: FMT.int },
            { label: 'Geram receber', value: s.receivable, fmt: FMT.int },
            { label: 'Movimentam estoque', value: s.stock, fmt: FMT.int },
        ],
        columns: [
            { header: 'ID', width: 8, align: 'center' },
            { header: 'Código', width: 16, strong: true, count: true },
            { header: 'Nome', width: 30, strong: true },
            { header: 'Natureza da operação', width: 40 },
            { header: 'CFOP interno', width: 14, align: 'center' },
            { header: 'CFOP interestadual', width: 18, align: 'center' },
            { header: 'Gera receber', width: 14, align: 'center' },
            { header: 'Mov. estoque', width: 14, align: 'center' },
            { header: 'Status', width: 12, align: 'center' },
        ],
        rows: rows.map((r) => [
            Number(r.operation_type_id) || null,
            r.code || '',
            r.name || '',
            r.nature_operation || '',
            r.cfop_internal || '—',
            r.cfop_interstate || '—',
            yesNo(r.generates_receivable),
            yesNo(r.moves_stock),
            r.active === false ? 'Inativa' : 'Ativa',
        ]),
        emptyText: 'Nenhuma operação encontrada para os filtros selecionados.',
    });
    return workbookToBuffer(workbook);
}

export default generateNfeOperationTypesExcel;
