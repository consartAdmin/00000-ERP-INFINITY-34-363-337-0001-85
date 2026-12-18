// ╔══════════════════════════════════════════════════════════════════════╗
// ║ generationSalesReportExcel.js — Exportação Excel                    ║
// ║ CONSART ERP — Relatório de Vendas (Completo / Produto / Pedido)     ║
// ║ Usa os mesmos dados dos PDFs (repositories/salesReport).            ║
// ║ Layout no padrão novo (consartStandardExcel.js): faixa CONSART,     ║
// ║ KPIs e tabela com linha de TOTAL, uma aba por visão.                ║
// ╚══════════════════════════════════════════════════════════════════════╝

import {
  getFullSalesReport,
  getSalesByProduct,
  getSalesOrders,
  getSalesOrderItems,
} from '../repositories/salesReport/salesReport.index.js';
import { SALE_KIND_FILTER_LABEL } from '../repositories/salesReport/salesReport.constants.js';
import {
  ARGB, FMT, num, excelDate, periodLabel, createWorkbook, addStandardSheet, workbookToBuffer,
} from './consartStandardExcel.js';

const REPORT_TITLE = 'Relatório de Vendas';
const MODE_LABEL = { full: 'Completo', products: 'Por produto', orders: 'Por pedido' };

function costModeLabel(costMode) {
  return costMode === 'saleDay' ? 'Dia da venda' : 'Atual';
}

function filterPairs(filters = {}, mode = 'full') {
  return [
    ['Período', periodLabel(filters.dateStart, filters.dateEnd, 'Últimos 30 dias')],
    ['Tipo', MODE_LABEL[mode] || MODE_LABEL.full],
    ['Custo', costModeLabel(filters.costMode)],
    ['Vendedor', filters.sellerId || ''],
    ['Cliente', filters.customerId || ''],
    ['Produto', filters.productId || ''],
    ['Tipo de venda', SALE_KIND_FILTER_LABEL[filters.saleKind] || SALE_KIND_FILTER_LABEL.todas],
  ];
}

function profitOf(item) {
  const total = num(item.total_amount);
  const cost = num(item.total_cost);
  return item.gross_profit != null && Number.isFinite(Number(item.gross_profit))
    ? num(item.gross_profit)
    : total - cost;
}

function sheetBase(filters, mode, subtitle) {
  return { title: REPORT_TITLE, subtitle, filters: filterPairs(filters, mode) };
}

const PRODUCT_COLUMNS = [
  { header: 'Código', width: 16, strong: true },
  { header: 'Descrição', width: 44 },
  { header: 'U.M.', width: 8, align: 'center' },
  { header: 'Qtd.', width: 11, align: 'right', fmt: FMT.qty, sum: true },
  { header: 'Preço méd. unit.', width: 16, align: 'right', fmt: FMT.money },
  { header: 'Custo méd. unit.', width: 16, align: 'right', fmt: FMT.money },
  { header: 'Total vendido', width: 16, align: 'right', fmt: FMT.money, sum: true },
  { header: 'Custo total', width: 16, align: 'right', fmt: FMT.money, sum: true },
  { header: 'Lucro bruto', width: 16, align: 'right', fmt: FMT.money, sum: true },
];

function productRows(byProduct = []) {
  return byProduct.map((item) => [
    String(item.product_sku || item.product_code || item.product_id || ''),
    item.product_description || '',
    item.product_unit || item.unit || '',
    num(item.total_items),
    num(item.avg_unit_price),
    num(item.avg_unit_cost ?? item.avg_cost_price),
    num(item.total_amount),
    num(item.total_cost),
    profitOf(item),
  ]);
}

function productKpis(rows) {
  const sum = (i) => rows.reduce((acc, r) => acc + num(r[i]), 0);
  const total = sum(6);
  const profit = sum(8);
  return [
    { label: 'Produtos (filtrados)', value: rows.length, fmt: FMT.int, countOf: 'Código' },
    { label: 'Quantidade', value: sum(3), fmt: FMT.qty, sumOf: 'Qtd.' },
    { label: 'Total vendido', value: total, fmt: FMT.money, sumOf: 'Total vendido' },
    { label: 'Custo total', value: sum(7), fmt: FMT.money, sumOf: 'Custo total' },
    { label: 'Lucro bruto', value: profit, fmt: FMT.money, sumOf: 'Lucro bruto', color: profit < 0 ? ARGB.red : ARGB.green },
  ];
}

function summaryKpis(summary = {}) {
  const orders = num(summary.orders_count);
  const total = num(summary.total_amount);
  const profit = profitOf(summary);
  return [
    { label: 'Total vendido', value: total, fmt: FMT.money },
    { label: 'Pedidos', value: orders, fmt: FMT.int },
    { label: 'Itens vendidos', value: num(summary.total_items), fmt: FMT.qty },
    { label: 'Ticket médio', value: orders > 0 ? total / orders : 0, fmt: FMT.money },
    { label: 'Lucro bruto', value: profit, fmt: FMT.money, color: profit < 0 ? ARGB.red : ARGB.green },
    { label: 'Margem bruta', value: total > 0 ? profit / total : 0, fmt: FMT.percent },
  ];
}

async function buildFull(workbook, filters) {
  const data = await getFullSalesReport(filters);
  const kpis = summaryKpis(data.summary || {});

  addStandardSheet(workbook, {
    ...sheetBase(filters, 'full', 'Vendas por dia'),
    sheetName: 'Por dia',
    kpis,
    columns: [
      { header: 'Data', width: 14, align: 'center', fmt: FMT.date },
      { header: 'Pedidos', width: 12, align: 'right', fmt: FMT.int, sum: true },
      { header: 'Itens', width: 12, align: 'right', fmt: FMT.qty, sum: true },
      { header: 'Total vendido', width: 18, align: 'right', fmt: FMT.money, sum: true, strong: true },
      { header: 'Ticket médio', width: 16, align: 'right', fmt: FMT.money },
      { header: '% do total', width: 12, align: 'right', fmt: FMT.percent },
    ],
    rows: (() => {
      const days = data.byDay || [];
      const grand = days.reduce((acc, d) => acc + num(d.total_amount), 0);
      return days.map((d) => {
        const orders = num(d.orders_count);
        const total = num(d.total_amount);
        return [excelDate(d.day), orders, num(d.total_items), total, orders > 0 ? total / orders : 0, grand > 0 ? total / grand : 0];
      });
    })(),
  });

  addStandardSheet(workbook, {
    ...sheetBase(filters, 'full', 'Vendas por cliente'),
    sheetName: 'Por cliente',
    kpis,
    columns: [
      { header: 'ID', width: 9, align: 'center' },
      { header: 'Cliente', width: 46, strong: true, count: true },
      { header: 'Pedidos', width: 12, align: 'right', fmt: FMT.int, sum: true },
      { header: 'Total vendido', width: 18, align: 'right', fmt: FMT.money, sum: true },
      { header: 'Ticket médio', width: 16, align: 'right', fmt: FMT.money },
      { header: '% do total', width: 12, align: 'right', fmt: FMT.percent },
    ],
    rows: (() => {
      const list = data.byCustomer || [];
      const grand = list.reduce((acc, c) => acc + num(c.total_amount), 0);
      return list.map((c) => {
        const orders = num(c.orders_count);
        const total = num(c.total_amount);
        return [c.customer_id ?? null, c.customer_name || '(Sem nome)', orders, total, orders > 0 ? total / orders : 0, grand > 0 ? total / grand : 0];
      });
    })(),
  });

  addStandardSheet(workbook, {
    ...sheetBase(filters, 'full', 'Vendas por produto'),
    sheetName: 'Por produto',
    kpis,
    columns: PRODUCT_COLUMNS,
    rows: productRows(data.byProduct),
  });
}

async function buildProducts(workbook, filters) {
  const rows = productRows(await getSalesByProduct(filters));
  addStandardSheet(workbook, {
    ...sheetBase(filters, 'products', 'Vendas por produto'),
    sheetName: 'Por produto',
    kpis: productKpis(rows),
    columns: PRODUCT_COLUMNS,
    rows,
  });
}

async function buildOrders(workbook, filters) {
  const orders = await getSalesOrders(filters);

  const orderRows = orders.map((order) => [
    order.order_number ?? null,
    order.sale_kind_label || 'NF-e',
    excelDate(order.issued_date),
    order.customer_name || '',
    order.nfe_number || '',
    num(order.total_items),
    num(order.total_amount),
    num(order.total_cost),
    num(order.gross_profit),
  ]);

  const sum = (i) => orderRows.reduce((acc, r) => acc + num(r[i]), 0);
  const total = sum(6);
  const profit = sum(8);
  const kpis = [
    { label: 'Pedidos (filtrados)', value: orderRows.length, fmt: FMT.int, countOf: 'Cliente' },
    { label: 'Itens', value: sum(5), fmt: FMT.qty, sumOf: 'Itens' },
    { label: 'Total vendido', value: total, fmt: FMT.money, sumOf: 'Total' },
    { label: 'Custo', value: sum(7), fmt: FMT.money, sumOf: 'Custo' },
    { label: 'Lucro bruto', value: profit, fmt: FMT.money, sumOf: 'Lucro bruto', color: profit < 0 ? ARGB.red : ARGB.green },
  ];

  addStandardSheet(workbook, {
    ...sheetBase(filters, 'orders', 'Pedidos do período'),
    sheetName: 'Pedidos',
    kpis,
    columns: [
      { header: 'Pedido', width: 11, align: 'center', strong: true },
      { header: 'Tipo', width: 14, align: 'center' },
      { header: 'Data', width: 13, align: 'center', fmt: FMT.date },
      { header: 'Cliente', width: 40, count: true },
      { header: 'NF-e', width: 12, align: 'center' },
      { header: 'Itens', width: 11, align: 'right', fmt: FMT.qty, sum: true },
      { header: 'Total', width: 16, align: 'right', fmt: FMT.money, sum: true },
      { header: 'Custo', width: 16, align: 'right', fmt: FMT.money, sum: true },
      { header: 'Lucro bruto', width: 16, align: 'right', fmt: FMT.money, sum: true },
    ],
    rows: orderRows,
  });

  const itemRows = [];
  for (const order of orders) {
    const items = await getSalesOrderItems(order, filters);
    items.forEach((item) => itemRows.push([
      order.order_number ?? null,
      excelDate(order.issued_date),
      order.customer_name || '',
      item.sku || '',
      item.description || '',
      item.unit || '',
      num(item.quantity),
      num(item.unit_price),
      num(item.unit_cost),
      num(item.total_amount),
      num(item.total_cost),
      num(item.gross_profit),
    ]));
  }

  const isum = (i) => itemRows.reduce((acc, r) => acc + num(r[i]), 0);
  const iprofit = isum(11);
  addStandardSheet(workbook, {
    ...sheetBase(filters, 'orders', 'Itens dos pedidos'),
    sheetName: 'Itens dos pedidos',
    kpis: [
      { label: 'Linhas (filtradas)', value: itemRows.length, fmt: FMT.int, countOf: 'Descrição' },
      { label: 'Quantidade', value: isum(6), fmt: FMT.qty, sumOf: 'Qtd.' },
      { label: 'Total', value: isum(9), fmt: FMT.money, sumOf: 'Total' },
      { label: 'Custo total', value: isum(10), fmt: FMT.money, sumOf: 'Custo total' },
      { label: 'Lucro bruto', value: iprofit, fmt: FMT.money, sumOf: 'Lucro bruto', color: iprofit < 0 ? ARGB.red : ARGB.green },
    ],
    columns: [
      { header: 'Pedido', width: 10, align: 'center', strong: true },
      { header: 'Data', width: 12, align: 'center', fmt: FMT.date },
      { header: 'Cliente', width: 32 },
      { header: 'Código', width: 15 },
      { header: 'Descrição', width: 40, count: true },
      { header: 'U.M.', width: 8, align: 'center' },
      { header: 'Qtd.', width: 10, align: 'right', fmt: FMT.qty, sum: true },
      { header: 'Preço unit.', width: 14, align: 'right', fmt: FMT.money },
      { header: 'Custo unit.', width: 14, align: 'right', fmt: FMT.money },
      { header: 'Total', width: 15, align: 'right', fmt: FMT.money, sum: true },
      { header: 'Custo total', width: 15, align: 'right', fmt: FMT.money, sum: true },
      { header: 'Lucro bruto', width: 15, align: 'right', fmt: FMT.money, sum: true },
    ],
    rows: itemRows,
  });
}

/**
 * Gera o Excel do Relatório de Vendas.
 * @param {object} filters mesmos filtros do PDF (buildFiltersFromQuery)
 * @param {'full'|'products'|'orders'} mode
 * @returns {Promise<Buffer>}
 */
export async function generateSalesReportExcel(filters = {}, mode = 'full') {
  const workbook = createWorkbook(REPORT_TITLE);

  if (mode === 'products') await buildProducts(workbook, filters);
  else if (mode === 'orders') await buildOrders(workbook, filters);
  else await buildFull(workbook, filters);

  return workbookToBuffer(workbook);
}

export default { generateSalesReportExcel };
