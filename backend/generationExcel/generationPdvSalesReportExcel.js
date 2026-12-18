// ╔══════════════════════════════════════════════════════════════════════╗
// ║ generationPdvSalesReportExcel.js — Excel Relatório de Vendas PDV    ║
// ║ CONSART ERP | ExcelJS | ESM                                          ║
// ║ Padrão novo (consartStandardExcel.js). Substitui o CSV antigo.       ║
// ║ view: day (Por dia) | customer (Por cliente) | coupon (Por cupom)   ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { getPdvSalesReportData } from '../repositories/pdvSalesReport/pdvSalesReport.index.js';
import {
    FMT, num, excelDate, periodLabel, createWorkbook, addStandardSheet, workbookToBuffer,
} from './consartStandardExcel.js';

const REPORT_TITLE = 'Relatório de Vendas PDV';
const VIEWS = {
    day: { label: 'Por dia', subtitle: 'Vendas do PDV por dia' },
    customer: { label: 'Por cliente', subtitle: 'Vendas do PDV por cliente' },
    coupon: { label: 'Por cupom', subtitle: 'Cupons emitidos no PDV' },
};

const SALE_TYPE_LABEL = { TODAS: 'Todas', NFCE: 'Com NFC-e', SEM_VALOR_FISCAL: 'Sem valor fiscal' };

export function normalizePdvView(view) {
    return Object.hasOwn(VIEWS, view) ? view : 'day';
}


export async function generatePdvSalesReportExcel(filters = {}, view = 'day') {
    const safeView = normalizePdvView(view);
    const data = await getPdvSalesReportData(filters);
    const summary = data.summary || {};

    const filterPairs = [
        ['Período', periodLabel(data.filters?.startDate || filters.startDate, data.filters?.endDate || filters.endDate)],
        ['Visão', VIEWS[safeView].label],
        ['Cliente', filters.customerId || ''],
        ['Produto', filters.productId || ''],
        ['Tipo de venda', SALE_TYPE_LABEL[data.filters?.saleType] || 'Todas'],
    ];

    let columns;
    let rows;

    if (safeView === 'customer') {
        const list = data.detailByCustomer || [];
        const grand = list.reduce((acc, r) => acc + num(r.total), 0);
        columns = [
            { header: 'Cliente', width: 46, strong: true },
            { header: 'Cupons', width: 12, align: 'right', fmt: FMT.int, sum: true },
            { header: 'Itens', width: 12, align: 'right', fmt: FMT.qty, sum: true },
            { header: 'Total vendido', width: 18, align: 'right', fmt: FMT.money, sum: true },
            { header: 'Ticket médio', width: 16, align: 'right', fmt: FMT.money },
            { header: '% do total', width: 12, align: 'right', fmt: FMT.percent },
        ];
        rows = list.map((r) => [
            r.customer || 'CONSUMIDOR FINAL', num(r.orders), num(r.items), num(r.total),
            num(r.orders) > 0 ? num(r.total) / num(r.orders) : 0, grand > 0 ? num(r.total) / grand : 0,
        ]);
    } else if (safeView === 'coupon') {
        columns = [
            { header: 'Data', width: 13, align: 'center', fmt: FMT.date },
            { header: 'Nº Cupom / NFC-e', width: 18, align: 'center', strong: true, count: true },
            { header: 'Tipo', width: 18, align: 'center' },
            { header: 'Cliente', width: 42 },
            { header: 'Itens', width: 11, align: 'right', fmt: FMT.qty, sum: true },
            { header: 'Total venda', width: 16, align: 'right', fmt: FMT.money, sum: true },
        ];
        rows = (data.detailBySale || []).map((r) => [
            excelDate(r.date), r.couponNumber ? String(r.couponNumber) : (r.saleType === 'SEM_VALOR_FISCAL' ? `Venda ${r.id}` : '—'),
            r.saleType === 'SEM_VALOR_FISCAL' ? 'Sem valor fiscal' : 'NFC-e', r.customer || 'CONSUMIDOR FINAL',
            num(r.items), num(r.total),
        ]);
    } else {
        const list = data.detailByDay || [];
        const grand = list.reduce((acc, r) => acc + num(r.total), 0);
        columns = [
            { header: 'Data', width: 14, align: 'center', fmt: FMT.date, strong: true },
            { header: 'Cupons', width: 12, align: 'right', fmt: FMT.int, sum: true },
            { header: 'Itens', width: 12, align: 'right', fmt: FMT.qty, sum: true },
            { header: 'Total vendido', width: 18, align: 'right', fmt: FMT.money, sum: true },
            { header: 'Ticket médio', width: 16, align: 'right', fmt: FMT.money },
            { header: '% do total', width: 12, align: 'right', fmt: FMT.percent },
        ];
        rows = list.map((r) => [
            excelDate(r.date), num(r.orders), num(r.items), num(r.total),
            num(r.orders) > 0 ? num(r.total) / num(r.orders) : 0, grand > 0 ? num(r.total) / grand : 0,
        ]);
    }

    const cuponsHeader = safeView === 'coupon' ? null : 'Cupons';
    const totalHeader = safeView === 'coupon' ? 'Total venda' : 'Total vendido';
    const totalValue = num(summary.totalSold);
    const orders = num(summary.orders);

    const kpis = [
        cuponsHeader
            ? { label: 'Cupons', value: orders, fmt: FMT.int, sumOf: cuponsHeader }
            : { label: 'Cupons (filtrados)', value: rows.length, fmt: FMT.int, countOf: 'Nº Cupom / NFC-e' },
        { label: 'Itens vendidos', value: num(summary.itemsSold), fmt: FMT.qty, sumOf: 'Itens' },
        { label: 'Total vendido', value: totalValue, fmt: FMT.money, sumOf: totalHeader },
        { label: 'Ticket médio', value: orders > 0 ? totalValue / orders : 0, fmt: FMT.money },
    ];

    const workbook = createWorkbook(REPORT_TITLE);
    addStandardSheet(workbook, {
        sheetName: VIEWS[safeView].label,
        title: REPORT_TITLE,
        subtitle: VIEWS[safeView].subtitle,
        filters: filterPairs,
        kpis,
        columns,
        rows,
    });

    return workbookToBuffer(workbook);
}

export default generatePdvSalesReportExcel;
