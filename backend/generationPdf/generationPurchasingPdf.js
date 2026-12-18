// ╔══════════════════════════════════════════════════════════════════════╗
// ║ generationPurchasingPdf.js — PDFs do módulo de Compras               ║
// ║ Layout padrão consartPdfTheme.js (cabeçalho navy, tabela azul)       ║
// ║                                                                      ║
// ║ - buildQuotationRequestPdf: pedido de cotação para o fornecedor      ║
// ║   (produtos e quantidades, colunas de preço em branco)               ║
// ║ - buildComparisonPdf: mapa comparativo da cotação (paisagem)         ║
// ║ - buildPurchaseOrderPdf: ordem de compra para o fornecedor           ║
// ║ Todos devolvem Promise<Buffer>.                                      ║
// ╚══════════════════════════════════════════════════════════════════════╝

import {
  C, PAGE, money, number, dateBR, nowBR, fit, safe,
  createThemedDoc, contentWidth, contentBottom, resolveLogo,
  drawFullHeader, drawFooters, drawSectionTitle, drawKpis, makeTable, drawTotalsBox,
} from './consartPdfTheme.js';
import { computeComparison, priceOf } from '../public/purchaseQuotations/js/purchaseQuotations.calc.js';

const qtyFmt = (v) => number(v, Number(v) % 1 ? 3 : 0);
// 2 casas; 4 quando o preço tem frações de centavo (ex.: 0,6950)
const priceSmart = (v) => number(v, Math.abs(Number(v) * 100 - Math.round(Number(v) * 100)) > 1e-6 ? 4 : 2);
const priceFmt = (v) => (v === null || v === undefined ? '—' : priceSmart(v));
const pct = (v) => (v === null || v === undefined ? '—' : `${v > 0 ? '+' : ''}${number(v, 1)}%`);

function companyLines(e = {}) {
  const cnpj = String(e.cnpj || '').replace(/\D/g, '');
  const cnpjFmt = cnpj.length === 14
    ? cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : (e.cnpj || '');
  const addr = [
    [e.address, e.address_number].filter(Boolean).join(', '),
    e.address_complement, e.district,
    [e.city, e.state].filter(Boolean).join('/'),
    e.zip_code ? `CEP ${e.zip_code}` : '',
  ].filter(Boolean).join(' · ');
  return {
    name: e.corporate_name || e.trade_name || '',
    trade: e.trade_name || e.corporate_name || '',
    lines: [
      cnpjFmt ? `CNPJ ${cnpjFmt}${e.state_registration ? `  ·  IE ${e.state_registration}` : ''}` : '',
      addr,
      [e.phone || e.whatsapp, e.email].filter(Boolean).join('  ·  '),
    ].filter(Boolean),
  };
}

function taxIdFmt(v) {
  const d = String(v || '').replace(/\D/g, '');
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return v || '';
}

/** Dois quadros lado a lado: comprador (empresa) e fornecedor. */
function drawParties(doc, y, { buyerTitle = 'Comprador', enterprise, supplierTitle = 'Fornecedor', supplier }) {
  const w = contentWidth(doc);
  const gap = 12;
  const bw = (w - gap) / 2;
  const h = 70;
  const comp = companyLines(enterprise);
  const boxes = [
    { title: buyerTitle, name: comp.name, lines: comp.lines },
    {
      title: supplierTitle,
      name: supplier?.name || '',
      lines: [
        supplier?.tax_id ? `CNPJ/CPF ${taxIdFmt(supplier.tax_id)}` : '',
        [supplier?.phone, supplier?.email].filter(Boolean).join('  ·  '),
        supplier?.extra || '',
      ].filter(Boolean),
    },
  ];
  boxes.forEach((b, i) => {
    const x = PAGE.margin + i * (bw + gap);
    doc.roundedRect(x, y, bw, h, 6).lineWidth(1).fillAndStroke(C.white, C.border);
    doc.rect(x, y + 8, 3, h - 16).fill(i ? C.teal : C.blue);
    doc.font('Helvetica').fontSize(7.5).fillColor(C.muted)
      .text(b.title.toUpperCase(), x + 12, y + 8, { width: bw - 20, lineBreak: false, characterSpacing: 0.4 });
    doc.font('Helvetica-Bold').fontSize(10).fillColor(C.text)
      .text(fit(doc, b.name || '—', bw - 20), x + 12, y + 20, { width: bw - 20, lineBreak: false });
    doc.font('Helvetica').fontSize(7.5).fillColor(C.text);
    b.lines.slice(0, 3).forEach((line, k) => {
      doc.text(fit(doc, line, bw - 20), x + 12, y + 35 + k * 10, { width: bw - 20, lineBreak: false });
    });
  });
  return y + h;
}

/** Quadro de condições (label/valor em grade de 2 colunas). */
function drawConditions(doc, y, pairs, { title = 'Condições', blank = false } = {}) {
  const w = contentWidth(doc);
  const rows = Math.ceil(pairs.length / 2);
  const rowH = blank ? 24 : 18;
  const h = 26 + rows * rowH;
  if (y + h > contentBottom(doc)) { doc.addPage(); y = PAGE.margin; }
  doc.roundedRect(PAGE.margin, y, w, h, 6).lineWidth(1).fillAndStroke(C.white, C.border);
  doc.font('Helvetica-Bold').fontSize(9).fillColor(C.navy).text(title, PAGE.margin + 12, y + 9, { lineBreak: false });
  const colW = (w - 24) / 2;
  pairs.forEach(([label, value], i) => {
    const cx = PAGE.margin + 12 + (i % 2) * colW;
    const cy = y + 26 + Math.floor(i / 2) * rowH;
    doc.font('Helvetica').fontSize(8).fillColor(C.muted).text(`${label}:`, cx, cy + 2, { width: 120, lineBreak: false });
    if (blank && !value) {
      doc.moveTo(cx + 122, cy + 12).lineTo(cx + colW - 14, cy + 12).strokeColor(C.border).lineWidth(0.8).stroke();
    } else {
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor(C.text)
        .text(fit(doc, safe(value), colW - 140), cx + 122, cy + 1.5, { width: colW - 140, lineBreak: false });
    }
  });
  return y + h;
}

function drawNotes(doc, y, title, text) {
  const s = String(text || '').trim();
  if (!s) return y;
  const w = contentWidth(doc);
  doc.font('Helvetica').fontSize(8.5);
  const textH = doc.heightOfString(s, { width: w - 24 });
  const h = Math.min(textH, 200) + 30;
  if (y + h > contentBottom(doc)) { doc.addPage(); y = PAGE.margin; }
  doc.roundedRect(PAGE.margin, y, w, h, 6).lineWidth(1).fillAndStroke(C.soft, C.border);
  doc.font('Helvetica-Bold').fontSize(9).fillColor(C.navy).text(title, PAGE.margin + 12, y + 9, { lineBreak: false });
  doc.font('Helvetica').fontSize(8.5).fillColor(C.text).text(s, PAGE.margin + 12, y + 24, { width: w - 24, height: h - 28 });
  return y + h;
}

async function brandFor(enterprise) {
  const comp = companyLines(enterprise);
  const logo = await resolveLogo(enterprise?.logo_url);
  return { brand: comp.trade || 'CONSART ERP', logo };
}

/* ======================================================================
   Pedido de cotação (para o fornecedor preencher)
====================================================================== */
export async function buildQuotationRequestPdf({ enterprise = {}, quotation, items = [], supplier = null }) {
  const title = `Pedido de cotação Nº ${quotation.quotation_number}`;
  const { doc, done } = createThemedDoc({ title, layout: 'portrait' });
  const { brand, logo } = await brandFor(enterprise);
  const generatedAt = nowBR();

  let y = drawFullHeader(doc, {
    title,
    subtitle: quotation.title || 'Solicitação de preços',
    brand,
    logo,
    logoTile: true,
    info: [
      ['Data', dateBR(quotation.quotation_date)],
      ['Responder até', quotation.response_due ? dateBR(quotation.response_due) : 'o quanto antes'],
      ['Itens', String(items.length)],
    ],
  }) + 12;

  y = drawParties(doc, y, {
    buyerTitle: 'Solicitante',
    enterprise,
    supplierTitle: 'Fornecedor',
    supplier: supplier ? {
      name: supplier.supplier_name, tax_id: supplier.supplier_tax_id, email: supplier.supplier_email,
    } : { name: '(fornecedor)' },
  }) + 12;

  doc.font('Helvetica').fontSize(8.5).fillColor(C.text).text(
    'Por favor, informe o preço unitário de cada item, o prazo de entrega, a condição de pagamento, o frete e a validade da proposta. '
    + 'Se não trabalhar com algum produto, deixe em branco.',
    PAGE.margin, y, { width: contentWidth(doc) },
  );
  y = doc.y + 8;

  const table = makeTable(doc, {
    title: 'Itens para cotar',
    continuation: { title, logo, logoTile: true },
    rowH: 20,
    fontSize: 8,
    headFontSize: 8,
    columns: [
      { label: '#', w: 22, align: 'center' },
      { label: 'Código', w: 62 },
      { label: 'Produto' },
      { label: 'UM', w: 34, align: 'center' },
      { label: 'Quantidade', w: 62, align: 'right', bold: true },
      { label: 'Preço unit. (R$)', w: 82, align: 'right' },
      { label: 'Total (R$)', w: 78, align: 'right' },
    ],
  });
  y = table.section(y);
  items.forEach((it, index) => {
    y = table.row(y, [String(index + 1), it.product_code || '', it.description, it.unit || '', qtyFmt(it.quantity), '', ''], { index });
  });
  y += 12;

  y = drawConditions(doc, y, [
    ['Prazo de entrega', ''], ['Condição de pagamento', ''],
    ['Frete (CIF/FOB e valor)', ''], ['Validade da proposta', ''],
    ['Contato / vendedor', ''], ['Observações', ''],
  ], { title: 'Condições da proposta (preencher)', blank: true }) + 10;

  drawNotes(doc, y, 'Observações do comprador', quotation.notes);
  drawFooters(doc, { brand, title, generatedAt });
  doc.end();
  return done;
}

/* ======================================================================
   Mapa comparativo
====================================================================== */
export async function buildComparisonPdf({ enterprise = {}, quotation, items = [], suppliers = [] }) {
  const title = `Mapa comparativo — cotação Nº ${quotation.quotation_number}`;
  const { doc, done } = createThemedDoc({ title, layout: 'landscape' });
  const { brand, logo } = await brandFor(enterprise);
  const generatedAt = nowBR();
  const cmp = computeComparison(items, suppliers);
  const t = cmp.totals;
  const supName = new Map(suppliers.map((s) => [Number(s.supplier_id), s.supplier_name || `Fornecedor ${s.supplier_id}`]));

  let y = drawFullHeader(doc, {
    title,
    subtitle: quotation.title || '',
    brand,
    logo,
    logoTile: true,
    info: [
      ['Data', dateBR(quotation.quotation_date)],
      ['Itens', String(items.length)],
      ['Fornecedores', String(suppliers.length)],
    ],
  }) + 12;

  y = drawKpis(doc, y, [
    { label: 'Último custo (itens)', value: money(t.last_cost_total), hint: 'Quantidade × custo atual do produto' },
    { label: 'Vencedores (+ frete)', value: money(t.winners_total), hint: `${t.winners_suppliers} fornecedor(es) · ${t.items - t.without_winner} de ${t.items} itens` },
    { label: 'Melhor fornecedor único', value: t.best_single_total !== null ? money(t.best_single_total) : '—', hint: t.best_single_supplier_id ? supName.get(t.best_single_supplier_id) : 'Nenhum cotou todos os itens' },
    { label: 'Economia vs último custo', value: t.savings !== null ? money(t.savings) : '—', hint: t.savings_pct !== null ? pct(-t.savings_pct).replace('+-', '-') : '', valueColor: t.savings > 0 ? C.green : (t.savings < 0 ? C.red : C.text) },
  ], { h: 54 }) + 14;

  const shown = suppliers.slice(0, 8);
  const supW = shown.length > 5 ? 62 : 78;
  const columns = [
    { label: '#', w: 20, align: 'center' },
    { label: 'Produto' },
    { label: 'UM', w: 30, align: 'center' },
    { label: 'Qtd', w: 44, align: 'right' },
    { label: 'Últ. custo', w: 54, align: 'right' },
    ...shown.map((s) => ({ label: s.supplier_name || `Forn. ${s.supplier_id}`, w: supW, align: 'right' })),
    { label: 'Vencedor', w: 82 },
    { label: 'Total', w: 64, align: 'right', bold: true },
    { label: 'vs últ.', w: 44, align: 'right' },
  ];
  const table = makeTable(doc, {
    title: 'Preços por fornecedor (verde = menor preço · negrito = vencedor)',
    continuation: { title, logo, logoTile: true },
    rowH: 17,
    fontSize: 7.5,
    headFontSize: 7,
    columns,
  });
  y = table.section(y);

  items.forEach((it, index) => {
    const r = cmp.rows[index];
    y = table.row(y, [
      String(index + 1),
      `${it.product_code ? `${it.product_code} · ` : ''}${it.description}`,
      it.unit || '',
      qtyFmt(it.quantity),
      priceFmt(it.last_cost),
      ...shown.map((s) => {
        const p = priceOf(it, s.supplier_id);
        if (p === null) {
          const unav = (it.prices || []).some((x) => Number(x.supplier_id) === Number(s.supplier_id) && x.unavailable);
          return { text: unav ? 'não cota' : '—', color: C.muted };
        }
        const isBest = r.best_ties.includes(Number(s.supplier_id));
        const isWinner = r.winner_supplier_id === Number(s.supplier_id);
        return { text: priceFmt(p), color: isBest ? C.green : C.text, bold: isWinner };
      }),
      r.winner_supplier_id ? supName.get(r.winner_supplier_id) : { text: 'sem vencedor', color: C.red },
      r.winner_total !== null ? number(r.winner_total, 2) : '—',
      r.diff_pct !== null ? { text: pct(r.diff_pct), color: r.diff_pct <= 0 ? C.green : C.red } : '—',
    ], { index });
  });

  const supTotals = new Map(cmp.suppliers.map((s) => [s.supplier_id, s]));
  const blanks = (n) => Array.from({ length: n }, () => '');
  y = table.total(y, ['', 'Total cotado (itens com preço)', '', '', '',
    ...shown.map((s) => { const x = supTotals.get(Number(s.supplier_id)); return `${number(x.quoted_total, 2)}${x.complete ? '' : ` (${x.quoted_count}/${items.length})`}`; }),
    '', number(t.winners_items_total, 2), '']);
  y = table.total(y, ['', 'Frete (FOB)', '', '', '',
    ...shown.map((s) => { const f = supTotals.get(Number(s.supplier_id)).freight; return f ? number(f, 2) : '—'; }),
    '', t.winners_freight ? number(t.winners_freight, 2) : '—', '']);
  y = table.total(y, ['', 'Total com frete', '', '', '',
    ...shown.map((s) => number(supTotals.get(Number(s.supplier_id)).total_with_freight, 2)),
    '', number(t.winners_total, 2), '']);
  y = table.total(y, ['', 'Itens vencidos', '', '', '',
    ...shown.map((s) => String(supTotals.get(Number(s.supplier_id)).won_count)),
    `${t.winners_suppliers} ordem(ns)`, ...blanks(2)]);

  y += 12;
  if (y + 40 < contentBottom(doc)) {
    const cond = suppliers.map((s) => {
      const parts = [
        s.delivery_days !== null && s.delivery_days !== undefined ? `entrega ${s.delivery_days} dia(s)` : null,
        s.payment_terms ? `pagamento ${s.payment_terms}` : null,
        s.freight_type === 'FOB' ? `FOB ${money(s.freight_value)}` : 'CIF',
        s.valid_until ? `validade ${dateBR(s.valid_until)}` : null,
      ].filter(Boolean).join(' · ');
      return `${s.supplier_name}: ${parts}`;
    }).join('\n');
    drawNotes(doc, y, 'Condições dos fornecedores', cond);
  }
  if (suppliers.length > shown.length) {
    doc.font('Helvetica').fontSize(7.5).fillColor(C.muted)
      .text(`Mostrando ${shown.length} de ${suppliers.length} fornecedores.`, PAGE.margin, contentBottom(doc) - 10, { lineBreak: false });
  }

  drawFooters(doc, { brand, title, generatedAt });
  doc.end();
  return done;
}

/* ======================================================================
   Ordem de compra
====================================================================== */
const ORDER_STATUS_LABEL = {
  OPEN: 'Aberta', SENT: 'Enviada', PARTIAL: 'Recebida parcial', RECEIVED: 'Recebida', CANCELLED: 'Cancelada',
};

export async function buildPurchaseOrderPdf({ enterprise = {}, order }) {
  const title = `Ordem de compra Nº ${order.order_number}`;
  const { doc, done } = createThemedDoc({ title, layout: 'portrait' });
  const { brand, logo } = await brandFor(enterprise);
  const generatedAt = nowBR();

  let y = drawFullHeader(doc, {
    title,
    subtitle: order.quotation_number ? `Cotação Nº ${order.quotation_number}` : 'Pedido ao fornecedor',
    brand,
    logo,
    logoTile: true,
    info: [
      ['Emissão', dateBR(order.issue_date)],
      ['Entrega prevista', order.expected_date ? dateBR(order.expected_date) : 'a combinar'],
      ['Status', ORDER_STATUS_LABEL[order.status] || order.status],
    ],
  }) + 12;

  y = drawParties(doc, y, {
    buyerTitle: 'Comprador / faturar para',
    enterprise,
    supplierTitle: 'Fornecedor',
    supplier: { name: order.supplier_name, tax_id: order.supplier_tax_id, email: order.supplier_email },
  }) + 14;

  const table = makeTable(doc, {
    title: 'Itens',
    continuation: { title, logo, logoTile: true },
    rowH: 19,
    fontSize: 8,
    headFontSize: 8,
    columns: [
      { label: '#', w: 22, align: 'center' },
      { label: 'Código', w: 62 },
      { label: 'Produto' },
      { label: 'UM', w: 34, align: 'center' },
      { label: 'Quantidade', w: 62, align: 'right' },
      { label: 'Preço unit.', w: 70, align: 'right' },
      { label: 'Total', w: 76, align: 'right', bold: true },
    ],
  });
  y = table.section(y);
  order.items.forEach((it, index) => {
    y = table.row(y, [String(index + 1), it.product_code || '', it.description, it.unit || '',
      qtyFmt(it.quantity), priceSmart(it.unit_price), number(it.total, 2)], { index });
  });
  y += 10;

  if (y + 80 > contentBottom(doc)) { doc.addPage(); y = PAGE.margin; }
  const totals = [
    { label: 'Total dos itens', value: money(order.items_total) },
    { label: `Frete (${order.freight_type})`, value: order.freight_type === 'FOB' ? money(order.freight_value) : 'por conta do fornecedor' },
    { label: 'Total da ordem', value: money(order.total) },
  ];
  const totalsTop = y;
  const after = drawTotalsBox(doc, y, totals, { width: 250 });

  // condições ao lado dos totais
  const condW = contentWidth(doc) - 250 - 12;
  doc.roundedRect(PAGE.margin, totalsTop, condW, after - totalsTop, 6).lineWidth(1).fillAndStroke(C.white, C.border);
  const cond = [
    ['Entrega prevista', order.expected_date ? dateBR(order.expected_date) : 'a combinar'],
    ['Pagamento', order.payment_terms || 'a combinar'],
    ['Frete', order.freight_type === 'FOB' ? 'FOB (por conta do comprador)' : 'CIF (por conta do fornecedor)'],
  ];
  cond.forEach(([label, value], i) => {
    const ly = totalsTop + 9 + i * 18;
    doc.font('Helvetica').fontSize(8.5).fillColor(C.muted).text(`${label}:`, PAGE.margin + 12, ly + 2, { width: 100, lineBreak: false });
    doc.font('Helvetica-Bold').fontSize(9).fillColor(C.text).text(fit(doc, value, condW - 130), PAGE.margin + 115, ly + 1.5, { width: condW - 130, lineBreak: false });
  });
  y = after + 12;

  y = drawNotes(doc, y, 'Observações', order.notes) + 10;
  y = drawNotes(doc, y, 'Importante',
    `Informe o número desta ordem (${order.order_number}) na nota fiscal (campo pedido/xPed). `
    + 'Mercadoria em desacordo com esta ordem (produto, quantidade ou preço) poderá ser recusada no recebimento.');

  // assinatura
  y += 34;
  if (y + 30 > contentBottom(doc)) { doc.addPage(); y = PAGE.margin + 40; }
  const w = contentWidth(doc);
  const sx = PAGE.margin + w / 2 - 120;
  doc.moveTo(sx, y).lineTo(sx + 240, y).strokeColor(C.text).lineWidth(0.6).stroke();
  doc.font('Helvetica').fontSize(8).fillColor(C.muted)
    .text(`${order.created_by_name || 'Comprador'} — ${companyLines(enterprise).trade || ''}`, sx, y + 4, { width: 240, align: 'center' });

  drawFooters(doc, { brand, title, generatedAt });
  doc.end();
  return done;
}

export default { buildQuotationRequestPdf, buildComparisonPdf, buildPurchaseOrderPdf };
