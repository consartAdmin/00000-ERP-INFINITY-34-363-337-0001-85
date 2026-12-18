// ╔══════════════════════════════════════════════════════════════════════╗
// ║ generationNfeAccountingExcel.js                                      ║
// ║ Excel - Relatório de NF-e para a contabilidade                        ║
// ║ CONSART ERP | ExcelJS | ESM                                          ║
// ║ Vai dentro do ZIP de "Enviar à contabilidade" junto com o PDF e os   ║
// ║ XMLs (Caixa de Entrada DF-e = recebidas, Notas Emitidas = emitidas). ║
// ╚══════════════════════════════════════════════════════════════════════╝

import {
    FMT, num, excelDate, createWorkbook, addStandardSheet, workbookToBuffer,
} from './consartStandardExcel.js';

const isCancelled = (s) => /CANCEL/i.test(String(s || ''));

function fmtDoc(v) {
    const d = String(v ?? '').replace(/\D/g, '');
    if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
    if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
    return d;
}

function statusLabel(s) {
    if (isCancelled(s)) return 'Cancelada';
    const t = String(s || '').trim();
    return t ? t.charAt(0).toUpperCase() + t.slice(1).toLowerCase() : 'Autorizada';
}

/**
 * rows: [{ date, number, series, key, party_name, party_doc, total, status, has_xml }]
 * filterLines: [[label, value], ...]
 */
export async function generateNfeAccountingExcel({
    kind = 'recebidas',
    rows = [],
    filterLines = [],
    companyName = '',
} = {}) {
    const received = kind !== 'emitidas';
    const title = received ? 'NF-e Recebidas (DF-e)' : 'NF-e Emitidas';
    const partyLabel = received ? 'Emitente' : 'Destinatário';

    const active = rows.filter((r) => !isCancelled(r.status));
    const totalActive = active.reduce((s, r) => s + num(r.total), 0);
    const withXml = rows.filter((r) => r.has_xml !== false).length;

    const columns = [
        { header: 'Emissão', width: 12, align: 'center', fmt: FMT.date },
        { header: 'Nº NF-e', width: 11, align: 'right', strong: true, count: true },
        { header: 'Série', width: 7, align: 'center' },
        { header: partyLabel, width: 44, strong: true },
        { header: 'CNPJ/CPF', width: 20, align: 'center' },
        { header: 'Chave de acesso', width: 48 },
        { header: 'Valor', width: 16, align: 'right', fmt: FMT.money },
        { header: 'Situação', width: 13, align: 'center' },
        { header: 'XML no ZIP', width: 11, align: 'center' },
    ];

    const data = rows.map((r) => [
        excelDate(r.date),
        r.number ? String(r.number) : '',
        r.series ? String(r.series) : '',
        r.party_name || '',
        fmtDoc(r.party_doc),
        r.key || '',
        num(r.total),
        statusLabel(r.status),
        r.has_xml !== false ? 'Sim' : 'Não',
    ]);

    const workbook = createWorkbook(title);
    addStandardSheet(workbook, {
        sheetName: received ? 'Recebidas' : 'Emitidas',
        title,
        subtitle: `${companyName ? `${companyName} · ` : ''}Relatório para a contabilidade · XMLs no mesmo arquivo ZIP`,
        filters: filterLines,
        kpis: [
            { label: 'Notas', value: rows.length, fmt: FMT.int },
            { label: 'Autorizadas', value: active.length, fmt: FMT.int },
            { label: 'Valor total (sem canceladas)', value: totalActive, fmt: FMT.money },
            { label: 'XMLs no ZIP', value: withXml, fmt: FMT.int },
        ],
        columns,
        rows: data,
        emptyText: 'Nenhuma nota encontrada para os filtros selecionados.',
    });

    return workbookToBuffer(workbook);
}

export default generateNfeAccountingExcel;
