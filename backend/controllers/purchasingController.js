// ╔══════════════════════════════════════════════════════════════════════╗
// ║ purchasingController.js — Compras: cotações e ordens de compra       ║
// ║ CONSART ERP | ESM | rotas em routes/purchasingRoutes.js              ║
// ║                                                                      ║
// ║ E-mail: mesma regra do orçamento (contas do usuário com "pode        ║
// ║ enviar" em Configurações > E-mail; sem vínculo, a conta padrão       ║
// ║ DEFAULT_EMAIL_ACCOUNT_ID).                                           ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../config/db.js';
import enterpriseApi from '../repositories/enterprise/enterprise.index.js';
import { sendMailByAccount } from '../services/email/sendMailByAccount.js';
import { ensurePurchasingSchema } from '../repositories/purchasing/purchasingSchema.repository.js';
import lookup from '../repositories/purchasing/purchasingLookup.repository.js';
import quotations from '../repositories/purchasing/purchaseQuotations.repository.js';
import orders from '../repositories/purchasing/purchaseOrders.repository.js';
import {
  buildQuotationRequestPdf, buildComparisonPdf, buildPurchaseOrderPdf,
} from '../generationPdf/generationPurchasingPdf.js';

const MAX_RECIPIENTS = 20;

/* ── helpers ─────────────────────────────────────────────────────────── */
function fail(res, error, context) {
  const status = Number(error?.statusCode) || 500;
  if (status >= 500) console.error(`[purchasing:${context}]`, error);
  return res.status(status).json({
    ok: false,
    error: status >= 500 ? `Erro ao ${context}.` : error.message,
    ...(status >= 500 ? { details: error?.message || String(error) } : {}),
  });
}

const handle = (context, fn) => async (req, res) => {
  try {
    const data = await fn(req, res);
    if (res.headersSent) return undefined;
    return res.json({ ok: true, data });
  } catch (error) {
    return fail(res, error, context);
  }
};

const safe = (v) => String(v ?? '').trim();
const userId = (req) => {
  const id = Number(req.user?.user_id ?? req.user?.id);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};
const fileSafe = (v) => String(v || '').replace(/[^\w.-]+/g, '-');

async function activeEnterprise() {
  try { return (await enterpriseApi.findActive()) || {}; } catch { return {}; }
}

function sendPdf(res, buffer, filename, download = false) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename="${filename}"`);
  return res.send(buffer);
}

async function loadSendAccounts(uid) {
  if (uid) {
    const { rows } = await pool.query(`
      SELECT ea.id, ea.label, ea.email_address, COALESCE(uea.is_default, false) AS is_default
        FROM public."userEmailAccounts" uea
        JOIN public."emailAccounts" ea ON ea.id = uea.email_account_id
       WHERE uea.user_id = $1 AND COALESCE(uea.can_send, false) = true AND COALESCE(ea.is_active, true) = true
       ORDER BY COALESCE(uea.is_default, false) DESC, ea.label ASC NULLS LAST, ea.id ASC`, [uid]).catch(() => ({ rows: [] }));
    if (rows.length) return rows;
  }
  const fallbackId = Number(process.env.DEFAULT_EMAIL_ACCOUNT_ID || 1);
  const { rows } = await pool.query(`
    SELECT id, label, email_address, true AS is_default
      FROM public."emailAccounts" WHERE id = $1 AND COALESCE(is_active, true) = true LIMIT 1`, [fallbackId]).catch(() => ({ rows: [] }));
  return rows;
}

function parseRecipients(value) {
  const list = Array.isArray(value) ? value : [value];
  return [...new Set(list.flatMap((i) => safe(i).split(/[;,\n]+/)).map((e) => e.trim().toLowerCase()).filter(Boolean))];
}

function textToHtml(text) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return safe(text).split(/\n{2,}/).map((b) => `<p>${esc(b).replace(/\n/g, '<br/>')}</p>`).join('\n');
}

async function sendEmailWithPdf(req, { to, subject, message, pdf, filename }) {
  const recipients = parseRecipients(to);
  if (!recipients.length) throw Object.assign(new Error('Informe o e-mail do fornecedor.'), { statusCode: 400 });
  if (recipients.length > MAX_RECIPIENTS) throw Object.assign(new Error(`Informe no máximo ${MAX_RECIPIENTS} e-mails.`), { statusCode: 400 });
  const invalid = recipients.filter((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
  if (invalid.length) throw Object.assign(new Error(`E-mail inválido: ${invalid.join(', ')}`), { statusCode: 400 });

  const accounts = await loadSendAccounts(userId(req));
  if (!accounts.length) {
    throw Object.assign(new Error('Nenhuma conta de e-mail configurada para envio. Cadastre em Configurações > E-mail.'), { statusCode: 400 });
  }
  const requested = Number(req.body?.account_id);
  const account = Number.isSafeInteger(requested) && requested > 0
    ? accounts.find((a) => Number(a.id) === requested) : accounts[0];
  if (!account) throw Object.assign(new Error('Você não tem permissão para enviar por esta conta de e-mail.'), { statusCode: 403 });

  const info = await sendMailByAccount({
    account_id: Number(account.id),
    to: recipients.join(', '),
    subject,
    text: message,
    html: textToHtml(message),
    attachments: [{ filename, content: pdf, contentType: 'application/pdf' }],
  }, { pgPool: pool });
  return { to: recipients.join(', '), from: account.email_address, messageId: info?.messageId || null };
}

const accountsOut = (accounts) => accounts.map((a) => ({
  id: a.id, label: a.label || a.email_address, email_address: a.email_address, is_default: !!a.is_default,
}));

/* ── buscas ──────────────────────────────────────────────────────────── */
export const searchProducts = handle('buscar produtos', (req) => lookup.searchProducts(req.query.q, { limit: req.query.limit }));
export const productsByIds = handle('carregar produtos', (req) => lookup.getProductsByIds(String(req.query.ids || '').split(',')));
export const searchSuppliers = handle('buscar fornecedores', (req) => lookup.searchSuppliers(req.query.q, { limit: req.query.limit }));
export const suggestSuppliers = handle('sugerir fornecedores', (req) => {
  const ids = Array.isArray(req.body?.product_ids) ? req.body.product_ids : String(req.query.product_ids || '').split(',');
  return lookup.suggestSuppliers(ids);
});
export const belowMinimum = handle('listar produtos abaixo do mínimo', () => lookup.belowMinimum());
export const replenishment = handle('carregar a sugestão de reposição', (req) => lookup.replenishmentSuggestions({ supplierId: req.query.supplier_id }));

/* ── cotações ────────────────────────────────────────────────────────── */
export const listQuotations = handle('listar cotações', (req) => quotations.listQuotations(req.query));
export const getQuotation = handle('carregar a cotação', (req) => quotations.getQuotation(req.params.id));
export const createQuotation = handle('criar a cotação', (req) => quotations.createQuotation(req.body || {}, req.user));
export const saveQuotation = handle('salvar a cotação', (req) => quotations.saveQuotation(req.params.id, req.body || {}));
export const setQuotationStatus = handle('mudar o status da cotação', (req) => quotations.setQuotationStatus(req.params.id, req.body?.status));
export const deleteQuotation = handle('excluir a cotação', (req) => quotations.deleteQuotation(req.params.id));
export const duplicateQuotation = handle('duplicar a cotação', (req) => quotations.duplicateQuotation(req.params.id, req.user));
export const generateOrders = handle('gerar as ordens de compra', async (req) => {
  const result = await quotations.generateOrders(req.params.id, req.body || {}, req.user);
  const sent = [];
  if (req.body?.send_email) {
    const enterprise = await activeEnterprise();
    for (const o of result.orders) {
      if (!o.supplier_email) { sent.push({ order_number: o.order_number, ok: false, error: 'Fornecedor sem e-mail.' }); continue; }
      try {
        const full = await orders.getOrder(o.purchase_order_id);
        const pdf = await buildPurchaseOrderPdf({ enterprise, order: full });
        const d = orderEmailDefaults(full, enterprise);
        await sendEmailWithPdf(req, { to: full.supplier_email, subject: d.subject, message: d.message, pdf, filename: d.filename });
        await orders.setOrderStatus(o.purchase_order_id, 'SENT');
        sent.push({ order_number: o.order_number, ok: true, to: full.supplier_email });
      } catch (error) {
        sent.push({ order_number: o.order_number, ok: false, error: error.message });
      }
    }
  }
  return { ...result, emails: sent };
});

async function quotationAndSupplier(req) {
  const data = await quotations.getQuotation(req.params.id);
  const sid = Number(req.query.supplier_id ?? req.body?.supplier_id);
  const supplier = sid ? data.suppliers.find((s) => s.supplier_id === sid) : null;
  if (sid && !supplier) throw Object.assign(new Error('Fornecedor não está nesta cotação.'), { statusCode: 404 });
  return { data, supplier };
}

export async function quotationRequestPdf(req, res) {
  try {
    const { data, supplier } = await quotationAndSupplier(req);
    const pdf = await buildQuotationRequestPdf({
      enterprise: await activeEnterprise(), quotation: data.quotation, items: data.items, supplier,
    });
    const name = `pedido-cotacao-${fileSafe(data.quotation.quotation_number)}${supplier ? `-${fileSafe(supplier.supplier_name).slice(0, 30)}` : ''}.pdf`;
    if (supplier && req.query.mark === '1') await quotations.markRequestSent(data.quotation.quotation_id, supplier.supplier_id);
    return sendPdf(res, pdf, name, req.query.download === '1');
  } catch (error) {
    return fail(res, error, 'gerar o pedido de cotação');
  }
}

export async function comparisonPdf(req, res) {
  try {
    const data = await quotations.getQuotation(req.params.id);
    const pdf = await buildComparisonPdf({
      enterprise: await activeEnterprise(), quotation: data.quotation, items: data.items, suppliers: data.suppliers,
    });
    return sendPdf(res, pdf, `mapa-comparativo-${fileSafe(data.quotation.quotation_number)}.pdf`, req.query.download === '1');
  } catch (error) {
    return fail(res, error, 'gerar o mapa comparativo');
  }
}

function requestEmailDefaults(data, supplier, enterprise) {
  const company = enterprise.trade_name || enterprise.corporate_name || '';
  const q = data.quotation;
  const due = q.response_due ? q.response_due.split('-').reverse().join('/') : null;
  return {
    subject: `Pedido de cotação nº ${q.quotation_number}${company ? ` - ${company}` : ''}`,
    message: [
      `Olá, ${supplier.supplier_name || 'fornecedor'}.`,
      '',
      `Segue em anexo nosso pedido de cotação nº ${q.quotation_number} com ${data.items.length} item(ns).`,
      `Por favor, informe preço unitário, prazo de entrega, condição de pagamento, frete e validade da proposta${due ? ` até ${due}` : ''}.`,
      '',
      'Obrigado.',
      '',
      company || 'Compras',
    ].join('\n'),
  };
}

export const quotationRequestEmailDefaults = handle('carregar os dados do e-mail', async (req) => {
  const { data, supplier } = await quotationAndSupplier(req);
  if (!supplier) throw Object.assign(new Error('Escolha o fornecedor.'), { statusCode: 400 });
  const enterprise = await activeEnterprise();
  return {
    to: supplier.supplier_email || '',
    ...requestEmailDefaults(data, supplier, enterprise),
    accounts: accountsOut(await loadSendAccounts(userId(req))),
  };
});

export const sendQuotationRequestEmail = handle('enviar o pedido de cotação', async (req) => {
  const { data, supplier } = await quotationAndSupplier(req);
  if (!supplier) throw Object.assign(new Error('Escolha o fornecedor.'), { statusCode: 400 });
  const enterprise = await activeEnterprise();
  const d = requestEmailDefaults(data, supplier, enterprise);
  const pdf = await buildQuotationRequestPdf({ enterprise, quotation: data.quotation, items: data.items, supplier });
  const sent = await sendEmailWithPdf(req, {
    to: req.body?.to ?? supplier.supplier_email,
    subject: safe(req.body?.subject) || d.subject,
    message: safe(req.body?.message) || d.message,
    pdf,
    filename: `pedido-cotacao-${fileSafe(data.quotation.quotation_number)}.pdf`,
  });
  await quotations.markRequestSent(data.quotation.quotation_id, supplier.supplier_id);
  return sent;
});

export const markRequestSent = handle('marcar o pedido como enviado', async (req) => {
  await quotations.markRequestSent(req.params.id, req.body?.supplier_id);
  return quotations.getQuotation(req.params.id);
});

/* ── ordens de compra ────────────────────────────────────────────────── */
export const listOrders = handle('listar ordens de compra', (req) => orders.listOrders(req.query));
export const getOrder = handle('carregar a ordem de compra', (req) => orders.getOrder(req.params.id));
export const createOrder = handle('criar a ordem de compra', (req) => orders.createOrder(req.body || {}, req.user));
export const updateOrder = handle('salvar a ordem de compra', (req) => orders.updateOrder(req.params.id, req.body || {}));
export const setOrderStatus = handle('mudar o status da ordem', (req) => orders.setOrderStatus(req.params.id, req.body?.status));
export const deleteOrder = handle('excluir a ordem de compra', (req) => orders.deleteOrder(req.params.id));
export const inboundCandidates = handle('listar notas do fornecedor', (req) => orders.inboundCandidates(req.params.id));
export const linkInbound = handle('vincular a nota', (req) => orders.linkInbound(req.params.id, req.body?.inbound_id, req.user));
export const unlinkInbound = handle('desvincular a nota', (req) => orders.unlinkInbound(req.params.id, req.params.inboundId));

export async function orderPdf(req, res) {
  try {
    const order = await orders.getOrder(req.params.id);
    const pdf = await buildPurchaseOrderPdf({ enterprise: await activeEnterprise(), order });
    return sendPdf(res, pdf, `ordem-compra-${fileSafe(order.order_number)}.pdf`, req.query.download === '1');
  } catch (error) {
    return fail(res, error, 'gerar o PDF da ordem de compra');
  }
}

function orderEmailDefaults(order, enterprise) {
  const company = enterprise.trade_name || enterprise.corporate_name || '';
  const fmt = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const exp = order.expected_date ? order.expected_date.split('-').reverse().join('/') : null;
  return {
    subject: `Ordem de compra nº ${order.order_number}${company ? ` - ${company}` : ''}`,
    message: [
      `Olá, ${order.supplier_name || 'fornecedor'}.`,
      '',
      `Segue em anexo a ordem de compra nº ${order.order_number}, no valor de ${fmt(order.total)}.`,
      exp ? `Entrega prevista: ${exp}.` : '',
      order.payment_terms ? `Pagamento: ${order.payment_terms}.` : '',
      `Por favor, informe o número da ordem na nota fiscal e confirme o recebimento deste pedido.`,
      '',
      'Obrigado.',
      '',
      company || 'Compras',
    ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n'),
    filename: `ordem-compra-${fileSafe(order.order_number)}.pdf`,
  };
}

export const orderEmailDefaultsCtrl = handle('carregar os dados do e-mail', async (req) => {
  const order = await orders.getOrder(req.params.id);
  const d = orderEmailDefaults(order, await activeEnterprise());
  return { to: order.supplier_email || '', subject: d.subject, message: d.message, accounts: accountsOut(await loadSendAccounts(userId(req))) };
});

export const sendOrderEmail = handle('enviar a ordem de compra', async (req) => {
  const order = await orders.getOrder(req.params.id);
  if (order.status === 'CANCELLED') throw Object.assign(new Error('Ordem cancelada.'), { statusCode: 409 });
  const enterprise = await activeEnterprise();
  const d = orderEmailDefaults(order, enterprise);
  const pdf = await buildPurchaseOrderPdf({ enterprise, order });
  const sent = await sendEmailWithPdf(req, {
    to: req.body?.to ?? order.supplier_email,
    subject: safe(req.body?.subject) || d.subject,
    message: safe(req.body?.message) || d.message,
    pdf,
    filename: d.filename,
  });
  if (['OPEN', 'SENT'].includes(order.status)) await orders.setOrderStatus(order.purchase_order_id, 'SENT');
  return sent;
});

/* ── exportar lista de ordens (PDF / Excel) ──────────────────────────── */
const STATUS_LABEL = { OPEN: 'Aberta', SENT: 'Enviada', PARTIAL: 'Recebida parcial', RECEIVED: 'Recebida', CANCELLED: 'Cancelada' };
const brDate = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '');
const brMoney = (v) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export async function exportOrders(req, res) {
  try {
    const format = String(req.query.format || 'pdf').toLowerCase() === 'xlsx' ? 'xlsx' : 'pdf';
    const rows = await orders.listOrders(req.query);
    const statusFilter = String(req.query.status || '').toUpperCase();
    const info = [
      ['Status', statusFilter === 'ACTIVE' ? 'Abertas/enviadas/parciais' : (STATUS_LABEL[statusFilter] || 'Todos')],
      ['Período', req.query.from || req.query.to ? `${brDate(req.query.from) || '…'} a ${brDate(req.query.to) || '…'}` : 'Todos'],
      ['Busca', safe(req.query.q) || '—'],
    ];
    const title = 'Relatório de Ordens de Compra';
    const subtitle = 'Ordens de compra por fornecedor';
    const today = new Date().toISOString().slice(0, 10);

    if (format === 'xlsx') {
      const { buildSimpleListWorkbook } = await import('../generationPdf/generationSimpleListExcel.js');
      const buffer = await buildSimpleListWorkbook({
        title, subtitle, sheetName: 'Ordens de compra', info,
        columns: [
          { key: 'order_number', label: 'Nº OC', width: 12 },
          { key: 'supplier_name', label: 'Fornecedor', width: 40 },
          { key: 'quotation_number', label: 'Cotação', width: 12 },
          { key: 'issue_date', label: 'Emissão', width: 12, value: (r) => brDate(r.issue_date) },
          { key: 'expected_date', label: 'Entrega prevista', width: 14, value: (r) => brDate(r.expected_date) },
          { key: 'payment_terms', label: 'Pagamento', width: 16 },
          { key: 'items_count', label: 'Itens', width: 8, align: 'center' },
          { key: 'total', label: 'Total', width: 14, numFmt: '#,##0.00', value: (r) => Number(r.total || 0) },
          { key: 'status', label: 'Status', width: 16, value: (r) => STATUS_LABEL[r.status] || r.status },
          { key: 'received_pct', label: 'Recebido %', width: 11, align: 'center' },
        ],
        rows,
      });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="ordens-de-compra-${today}.xlsx"`);
      return res.send(Buffer.from(buffer));
    }

    const { generateSimpleListPdf } = await import('../generationPdf/generationSimpleListPdf.js');
    const active = rows.filter((r) => ['OPEN', 'SENT', 'PARTIAL'].includes(r.status));
    const pdf = await generateSimpleListPdf({
      title, subtitle, info, layout: 'landscape',
      kpis: [
        { label: 'Ordens', value: String(rows.length), hint: 'No relatório' },
        { label: 'Em aberto', value: String(active.length), hint: `R$ ${brMoney(active.reduce((t, r) => t + r.total, 0))}` },
        { label: 'Total', value: `R$ ${brMoney(rows.filter((r) => r.status !== 'CANCELLED').reduce((t, r) => t + r.total, 0))}`, hint: 'Sem as canceladas' },
      ],
      columns: [
        { key: 'order_number', label: 'Nº OC', w: 62, bold: true },
        { key: 'supplier_name', label: 'Fornecedor' },
        { key: 'quotation_number', label: 'Cotação', w: 58, format: (v) => v || '—' },
        { key: 'issue_date', label: 'Emissão', w: 58, format: brDate },
        { key: 'expected_date', label: 'Entrega', w: 58, format: brDate },
        { key: 'payment_terms', label: 'Pagamento', w: 80 },
        { key: 'items_count', label: 'Itens', w: 36, align: 'center' },
        { key: 'total', label: 'Total', w: 70, align: 'right', format: brMoney },
        { key: 'status', label: 'Status', w: 80, format: (v) => STATUS_LABEL[v] || v },
        { key: 'received_pct', label: 'Receb.', w: 44, align: 'center', format: (v) => `${v}%` },
      ],
      rows,
      emptyText: 'Nenhuma ordem de compra com esses filtros.',
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="ordens-de-compra-${today}.pdf"`);
    return res.send(pdf);
  } catch (error) {
    return fail(res, error, 'exportar as ordens de compra');
  }
}

/* ── boot ────────────────────────────────────────────────────────────── */
export async function ensurePurchasingBoot() {
  await ensurePurchasingSchema();
  console.log('[purchasing] tabelas de compras verificadas.');
}

export default {
  searchProducts, productsByIds, searchSuppliers, suggestSuppliers, belowMinimum, replenishment,
  listQuotations, getQuotation, createQuotation, saveQuotation, setQuotationStatus, deleteQuotation,
  duplicateQuotation, generateOrders, quotationRequestPdf, comparisonPdf, quotationRequestEmailDefaults,
  sendQuotationRequestEmail, markRequestSent,
  listOrders, getOrder, createOrder, updateOrder, setOrderStatus, deleteOrder, inboundCandidates,
  linkInbound, unlinkInbound, orderPdf, orderEmailDefaultsCtrl, sendOrderEmail, exportOrders,
  ensurePurchasingBoot,
};
