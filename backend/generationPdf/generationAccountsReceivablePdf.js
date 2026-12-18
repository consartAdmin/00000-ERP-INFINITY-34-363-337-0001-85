// ╔══════════════════════════════════════════════════════════════════════╗
// ║ generationAccountsReceivablePdf.js                                  ║
// ║ PDF - Relatório de Contas a Receber                                  ║
// ║ CONSART ERP | PDFKit | ESM                                           ║
// ║ Mesmo layout do Relatório de Classificações Fiscais / Comissões por  ║
// ║ NF-e: cabeçalho navy com logo e filtros, KPIs, gráficos e tabela     ║
// ║ com linha de totais (cabeçalho compacto e rodapé em todas as páginas)║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import {
  C, SERIES, PAGE,
  createThemedDoc, drawFullHeader, drawFooters, drawKpis, drawPanel, drawDonut,
  drawHorizontalBars, drawColumns, makeTable, contentWidth,
  money, dateBR, nowBR, safe,
} from './consartPdfTheme.js';

import {
  REPORT_TITLE, REPORT_SUBTITLE, num, statusKey, statusLabel, openBalance, summarize, filterPairs,
} from './accountsReceivableReport.shared.js';

const MAX_ROWS = 20000;

const STATUS_COLORS = Object.freeze({
  PENDING: '#174a7e',
  PAID: '#16a34a',
  RECEIVED: '#16a34a',
  OVERDUE: '#ef4444',
  PARTIAL: '#f59e0b',
  CANCELLED: '#64748b',
  CANCELED: '#64748b',
});

const int = (v) => num(v).toLocaleString('pt-BR', { maximumFractionDigits: 0 });

function topOpenCustomers(rows, limit = 7) {
  const map = new Map();
  rows.forEach((r) => {
    const balance = openBalance(r);
    if (balance <= 0) return;
    const label = safe(r.customer_name, 'Sem cliente');
    map.set(label, (map.get(label) || 0) + balance);
  });
  return [...map.entries()]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);
}

function openByMonth(rows, limit = 12) {
  const map = new Map();
  rows.forEach((r) => {
    const balance = openBalance(r);
    const m = /^(\d{4})-(\d{2})/.exec(
      r.due_date instanceof Date ? r.due_date.toISOString() : String(r.due_date ?? ''),
    );
    if (balance <= 0 || !m) return;
    const key = `${m[1]}-${m[2]}`;
    map.set(key, (map.get(key) || 0) + balance);
  });
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(0, limit)
    .map(([key, value]) => {
      const [y, mo] = key.split('-');
      const d = new Date(Date.UTC(Number(y), Number(mo) - 1, 15));
      return {
        label: `${d.toLocaleString('pt-BR', { month: 'short', timeZone: 'UTC' }).replace('.', '')}/${y.slice(2)}`,
        value,
        color: key < new Date().toISOString().slice(0, 7) ? '#ef4444' : SERIES[1],
      };
    });
}

export async function generateAccountsReceivablePdf({ rows = [], filters = {} } = {}) {
  const safeRows = Array.isArray(rows) ? rows.slice(0, MAX_ROWS) : [];
  const { doc, done } = createThemedDoc({ title: REPORT_TITLE, subject: REPORT_TITLE });
  const generatedAt = nowBR();
  const s = summarize(safeRows);
  const fullW = contentWidth(doc);

  /* ---------------- Cabeçalho + KPIs ---------------- */
  let y = drawFullHeader(doc, {
    title: REPORT_TITLE,
    subtitle: REPORT_SUBTITLE,
    info: filterPairs(filters),
  }) + 14;

  y = drawKpis(doc, y, [
    { label: 'Títulos', value: int(s.count), hint: `${int(s.customers)} cliente(s) · conforme filtros`, color: SERIES[0] },
    { label: 'Valor total', value: money(s.total), hint: 'Soma dos títulos', color: SERIES[5] },
    { label: 'Recebido', value: money(s.paid), hint: 'Valor já recebido', color: '#16a34a' },
    { label: 'Em aberto', value: money(s.open), hint: `${int(s.openCount)} título(s) pendentes / parciais`, color: SERIES[2] },
    {
      label: 'Vencido',
      value: money(s.overdue),
      hint: `${int(s.overdueCount)} título(s) vencido(s)`,
      color: s.overdueCount ? '#ef4444' : SERIES[7],
      valueColor: s.overdueCount ? '#b91c1c' : undefined,
    },
  ]) + 12;

  /* ---------------- Gráficos ---------------- */
  const panelGap = 10;
  const panelH = 170;
  const pw1 = fullW * 0.32;
  const pw2 = fullW * 0.35;
  const pw3 = fullW - pw1 - pw2 - panelGap * 2;

  const statusData = s.byStatus
    .sort((a, b) => b.value - a.value)
    .map((d) => ({ label: d.label, value: d.value, color: STATUS_COLORS[d.key] || SERIES[7] }));

  const a1 = drawPanel(doc, PAGE.margin, y, pw1, panelH, 'Títulos por status', 'Valor total por situação');
  drawDonut(doc, a1, statusData, 'valor total', { maxR: 46 });

  const top = topOpenCustomers(safeRows);
  const a2 = drawPanel(doc, PAGE.margin + pw1 + panelGap, y, pw2, panelH,
    'Maiores saldos em aberto', `Top ${top.length} clientes`);
  drawHorizontalBars(doc, a2, top, { color: SERIES[0], labelW: 150, valueW: 58 });

  const months = openByMonth(safeRows);
  const a3 = drawPanel(doc, PAGE.margin + pw1 + pw2 + panelGap * 2, y, pw3, panelH,
    'Em aberto por vencimento', 'Saldo por mês · vermelho = meses já vencidos');
  drawColumns(doc, a3, months, { color: SERIES[1] });

  y += panelH + 16;

  /* ---------------- Tabela ---------------- */
  const table = makeTable(doc, {
    title: 'Títulos',
    continuation: { title: REPORT_TITLE, subtitle: 'Títulos (continuação)' },
    rowH: 17,
    columns: [
      { label: 'ID', w: 34, align: 'center' },
      { label: 'Cliente', bold: true },
      { label: 'Banco', w: 78 },
      { label: 'Tipo doc.', w: 62 },
      { label: 'Nº Fatura', w: 62, align: 'center' },
      { label: 'Emissão', w: 54, align: 'center' },
      { label: 'Vencimento', w: 58, align: 'center' },
      { label: 'Status', w: 54, align: 'center' },
      { label: 'Total', w: 70, align: 'right' },
      { label: 'Recebido', w: 70, align: 'right' },
      { label: 'Saldo', w: 74, align: 'right', bold: true },
    ],
  });

  y = table.section(y);

  if (!safeRows.length) {
    y = table.row(y, ['', 'Nenhum título encontrado para os filtros selecionados.', '', '', '', '', '', '', '', '', '']);
  }

  safeRows.forEach((r, index) => {
    const key = statusKey(r);
    const balance = openBalance(r);
    y = table.row(y, [
      safe(r.id, ''),
      safe(r.customer_name),
      safe(r.account_bank, '—'),
      safe(r.document_type_name, '—'),
      safe(r.invoice_number, '—'),
      dateBR(r.issue_date),
      { text: dateBR(r.due_date), color: key === 'OVERDUE' ? '#b91c1c' : undefined },
      { text: statusLabel(key), color: STATUS_COLORS[key] || C.text, bold: true },
      money(r.value),
      money(r.paid_value),
      { text: money(balance), color: balance > 0 ? C.text : C.muted },
    ], { index });
  });

  table.total(y, [
    'TOTAL',
    `${int(s.count)} título(s)  ·  ${int(s.customers)} cliente(s)`,
    '', '', '', '', '', '',
    money(s.total), money(s.paid), money(s.open),
  ]);

  drawFooters(doc, { title: REPORT_TITLE, generatedAt });
  doc.end();
  return done;
}

export default generateAccountsReceivablePdf;
