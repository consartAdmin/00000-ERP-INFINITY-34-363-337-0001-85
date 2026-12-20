// ╔══════════════════════════════════════════════════════════════════════════════╗
// ║ FILE: generationDirectSaleTicketPdf.js                                      ║
// ║ MODULE: PDF — Ticket da VENDA DIRETA em bobina térmica 80 mm                 ║
// ║ CONSART ERP — mesmo estilo da separação em bobina / cupom (Courier, linhas   ║
// ║ tracejadas, 72 mm úteis), altura automática. DOCUMENTO SEM VALOR FISCAL.     ║
// ║ Textos configuráveis em Parâmetros do orçamento → Ticket da Venda Direta.    ║
// ╚══════════════════════════════════════════════════════════════════════════════╝

import PDFDocument from 'pdfkit';
import { createTicketStyler } from '../services/directSaleTicketSettings.js';

const MM = 72 / 25.4;

const PAGE = Object.freeze({
  width: 80 * MM,
  margin: 4 * MM,
  maxHeight: 14000,
});

const CONTENT_WIDTH = PAGE.width - PAGE.margin * 2;

const FONT = Object.freeze({ regular: 'Courier', bold: 'Courier-Bold' });

const textOr = (value, fallback = '') => String(value ?? '').trim() || fallback;

const money = (value) => Number(value || 0).toLocaleString('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const qty = (value) => Number(value || 0).toLocaleString('pt-BR', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 3,
});

function formatDoc(value) {
  const d = String(value || '').replace(/\D/g, '');
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  return String(value || '').trim();
}

function formatPhone(value) {
  const d = String(value || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  if (d.length === 11) return d.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
  if (d.length === 10) return d.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3');
  return String(value || '').trim();
}

function formatCep(value) {
  const d = String(value || '').replace(/\D/g, '');
  return d.length === 8 ? d.replace(/(\d{5})(\d{3})/, '$1-$2') : String(value || '').trim();
}

// Endereço do cliente em uma linha: "RUA X, 123 - COMPL - BAIRRO - CIDADE/UF - CEP 00000-000"
function customerAddressLine(a = {}) {
  const street = [a.street_type, a.street_name].map((v) => textOr(v)).filter(Boolean).join(' ');
  const first = [street, textOr(a.street_number)].filter(Boolean).join(', ');
  const cityUf = [textOr(a.city), textOr(a.state)].filter(Boolean).join('/');
  const cep = textOr(a.postal_code) ? `CEP ${formatCep(a.postal_code)}` : '';
  return [first, textOr(a.address_complement), textOr(a.neighborhood), cityUf, cep].filter(Boolean).join(' - ');
}

function formatDateBR(value, withTime = false) {
  if (!value) return '';
  const raw = String(value);
  // Data pura (YYYY-MM-DD) não passa por fuso para não virar o dia anterior.
  const pure = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (pure && !withTime) return `${pure[3]}/${pure[2]}/${pure[1]}`;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

function sanitizeFilename(name) {
  return String(name || 'venda-direta.pdf').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '-');
}

function createWriter(doc, pageHeight) {
  const left = PAGE.margin;
  let y = PAGE.margin;

  const ensure = (height) => {
    if (y + height > pageHeight - PAGE.margin) {
      doc.addPage({ size: [PAGE.width, pageHeight], margin: PAGE.margin });
      y = PAGE.margin;
    }
  };

  const text = (value, { font = FONT.regular, size = 8, align = 'left', gap = 1, x = left, width = CONTENT_WIDTH } = {}) => {
    const content = String(value ?? '');
    doc.font(font).fontSize(size);
    const height = doc.heightOfString(content || ' ', { width, align });
    ensure(height);
    doc.fillColor('#000').text(content, x, y, { width, align });
    y += height + gap;
  };

  const pair = (leftText, rightText, { font = FONT.regular, size = 8, rightFont = font, gap = 1, x = left } = {}) => {
    const width = CONTENT_WIDTH - (x - left);
    doc.font(rightFont).fontSize(size);
    const rightWidth = Math.min(width * 0.6, doc.widthOfString(String(rightText || '')) + 2);
    const leftWidth = width - rightWidth - 4;
    doc.font(font).fontSize(size);
    const lh = doc.heightOfString(String(leftText || ' '), { width: leftWidth });
    doc.font(rightFont).fontSize(size);
    const rh = doc.heightOfString(String(rightText || ' '), { width: rightWidth, align: 'right' });
    const height = Math.max(lh, rh);
    ensure(height);
    doc.font(font).fontSize(size).fillColor('#000').text(String(leftText || ''), x, y, { width: leftWidth });
    doc.font(rightFont).fontSize(size).text(String(rightText || ''), x + width - rightWidth, y, { width: rightWidth, align: 'right' });
    y += height + gap;
  };

  const dashed = (space = 4) => {
    ensure(space * 2 + 1);
    y += space;
    doc.save().moveTo(left, y).lineTo(left + CONTENT_WIDTH, y)
      .lineWidth(0.6).dash(2, { space: 2 }).strokeColor('#000').stroke().undash().restore();
    y += space;
  };

  const signature = (label) => {
    ensure(34);
    y += 22;
    doc.save().moveTo(left + 10, y).lineTo(left + CONTENT_WIDTH - 10, y)
      .lineWidth(0.6).strokeColor('#000').stroke().restore();
    y += 3;
    text(label, { size: 7, align: 'center' });
  };

  return { text, pair, dashed, signature, ensure, space: (n) => { y += n; }, get y() { return y; } };
}

function paymentLines(budget) {
  const payments = Array.isArray(budget.payments) ? budget.payments : [];
  const installments = Array.isArray(budget.payment_installments) ? budget.payment_installments : [];

  return payments.map((p) => {
    const parcels = installments
      .filter((i) => String(i.budget_payment_id) === String(p.budget_payment_id))
      .sort((a, b) => Number(a.installment_number || 0) - Number(b.installment_number || 0));
    return {
      name: textOr(p.payment_method_name || p.method_name || p.name, 'Pagamento'),
      amount: Number(p.amount || 0),
      parcels: parcels.map((i) => ({
        number: Number(i.installment_number || 0),
        due: i.due_date,
        amount: Number(i.amount || 0),
      })),
      due: p.manual_due_date || null,
    };
  });
}

function renderTicket(doc, pageHeight, { company, budget, settings }) {
  const w = createWriter(doc, pageHeight);
  const S = createTicketStyler(settings, FONT);
  const st = (key, extra = {}) => {
    const s = S(key);
    return { font: s.font, size: s.size, ...extra };
  };

  if (S('company').show) w.text(textOr(company?.tradeName || company?.name, 'EMPRESA'), st('company', { align: 'center' }));
  if (company?.cnpj && S('cnpj').show) w.text(`CNPJ: ${formatDoc(company.cnpj)}`, st('cnpj', { align: 'center' }));
  if (company?.addressLine && S('address').show) w.text(company.addressLine, st('address', { align: 'center' }));

  w.dashed();
  if (S('title').show) w.text('VENDA DIRETA', st('title', { align: 'center' }));
  if (S('number').show) w.text(`Nº ${textOr(budget.direct_sale_number, `VD-${budget.number}`)}`, st('number', { align: 'center' }));
  if (S('notice').show) {
    if (budget.direct_sale_preview) w.text('*** PRÉVIA - VENDA NÃO FINALIZADA ***', st('notice', { align: 'center' }));
    w.text('DOCUMENTO SEM VALOR FISCAL', st('notice', { align: 'center' }));
  }
  if (S('issued').show) {
    const when = budget.direct_sale_preview
      ? formatDateBR(new Date(), true)
      : formatDateBR(budget.direct_sale_at || budget.issue_date, Boolean(budget.direct_sale_at));
    if (when) w.text(`Data: ${when}   Orçamento: ${textOr(budget.number, '-')}`, st('issued', { align: 'center' }));
  }

  w.dashed();
  if (S('customer').show) w.text(`Cliente: ${textOr(budget.customer_name, 'CONSUMIDOR')}`, st('customer'));
  if (budget.customer_tax_id && S('customer_doc').show) w.text(`CPF/CNPJ: ${formatDoc(budget.customer_tax_id)}`, st('customer_doc'));
  if (S('customer_address').show) {
    const addr = customerAddressLine(budget.customer_address || budget);
    if (addr) w.text(`End.: ${addr}`, st('customer_address'));
  }
  if (S('customer_phone').show) {
    const mobile = formatPhone(budget.customer_mobile);
    const phone = formatPhone(budget.customer_landline || (budget.customer_mobile ? '' : budget.customer_phone));
    if (mobile) w.text(`Celular: ${mobile}`, st('customer_phone'));
    else if (phone) w.text(`Telefone: ${phone}`, st('customer_phone'));
  }
  if (budget.seller_name && S('seller').show) w.text(`Vendedor: ${budget.seller_name}`, st('seller'));

  w.dashed();
  if (S('items_header').show) {
    const h = S('items_header');
    w.pair('ITEM / DESCRIÇÃO', 'TOTAL', { font: h.font, size: h.size });
    w.text('QTD x UNIT.', { font: h.font, size: h.size });
    w.dashed(3);
  }

  const items = Array.isArray(budget.items) ? budget.items : [];
  let qtyTotal = 0;
  items.forEach((item, index) => {
    const quantity = Number(item.quantity || 0);
    const unitPrice = Number(item.unit_price || 0);
    const discount = Number(item.discount_value || 0);
    const total = Math.max(0, quantity * unitPrice - discount);
    qtyTotal += quantity;

    const code = settings?.show_sku !== false && item.product_code ? `${item.product_code} ` : '';
    if (S('description').show) {
      w.text(`${String(index + 1).padStart(3, '0')} ${code}${textOr(item.description, '-')}`, st('description'));
    }
    if (S('item_values').show) {
      const unit = textOr(item.unit_code || item.unit, 'UN');
      const disc = discount > 0 ? ` (-${money(discount)})` : '';
      w.pair(`    ${qty(quantity)} ${unit} x ${money(unitPrice)}${disc}`, money(total), st('item_values'));
    }
  });

  const subtotal = Number(budget.subtotal ?? items.reduce((s, i) => s + Number(i.quantity || 0) * Number(i.unit_price || 0), 0));
  const discount = Number(budget.total_discount ?? 0);
  const freight = Number(budget.shipping?.freight_value ?? budget.freight_value ?? 0);
  const total = Number(budget.total_amount ?? subtotal - discount + freight);

  w.dashed();
  if (S('totals').show) {
    w.pair(`Itens: ${items.length}   Qtd: ${qty(qtyTotal)}`, '', st('totals'));
    w.pair('Subtotal', `R$ ${money(subtotal)}`, st('totals'));
    if (discount > 0) w.pair('Desconto', `- R$ ${money(discount)}`, st('totals'));
    if (freight > 0) w.pair('Frete', `R$ ${money(freight)}`, st('totals'));
  }
  if (S('total').show) w.pair('TOTAL', `R$ ${money(total)}`, st('total'));

  const payments = paymentLines(budget);
  if (payments.length && S('payments').show) {
    w.dashed();
    w.text('PAGAMENTO', { font: FONT.bold, size: S('payments').size });
    payments.forEach((p) => {
      w.pair(p.name, `R$ ${money(p.amount)}`, st('payments'));
      if (p.parcels.length > 1 || (p.parcels.length === 1 && p.parcels[0].due)) {
        p.parcels.forEach((c) => {
          w.pair(`  ${String(c.number).padStart(2, '0')}  venc. ${formatDateBR(c.due)}`, `R$ ${money(c.amount)}`, st('payments', { size: Math.max(6, S('payments').size - 1) }));
        });
      }
    });
  }

  // Valor recebido e troco (informados ao finalizar / na prévia)
  const received = Number(budget.direct_sale_received || 0);
  if (received > 0 && received >= total && S('payments').show) {
    if (!payments.length) {
      w.dashed();
      w.text('PAGAMENTO', { font: FONT.bold, size: S('payments').size });
    }
    w.dashed(3);
    w.pair('Valor recebido', `R$ ${money(received)}`, st('payments'));
    w.pair('TROCO', `R$ ${money(received - total)}`, st('total'));
  }

  const notes = textOr(budget.notes);
  if (notes && S('notes').show) {
    w.dashed();
    w.text('OBSERVAÇÕES', { font: FONT.bold, size: S('notes').size });
    w.text(notes, st('notes'));
  }

  if (settings?.signature !== false) {
    w.dashed();
    w.signature('Recebido por (nome / assinatura)');
  }

  if (S('footer').show) {
    w.dashed();
    w.text('NÃO É DOCUMENTO FISCAL', st('footer', { align: 'center', font: FONT.bold }));
    w.text(`Impresso em ${formatDateBR(new Date(), true)}`, st('footer', { align: 'center' }));
    w.text('Consart ERP', st('footer', { align: 'center', gap: 0 }));
  }

  return w.y + PAGE.margin;
}

/**
 * Ticket 80 mm da Venda Direta.
 * @param {object} budget  orçamento normalizado (items, payments, payment_installments,
 *                         shipping, customer_*, seller_name, direct_sale_at, direct_sale_number)
 * @param {object} options { company, settings (direct_sale_print_settings.BOBINA_80),
 *                           output: 'response'|'buffer', res, filename }
 */
export async function generateDirectSaleTicketPdf(budget = {}, options = {}) {
  const {
    company = {},
    settings = null,
    output = 'response',
    res = null,
    filename = `venda-direta-${budget?.number ?? ''}-ticket.pdf`,
  } = options;

  const context = { company, budget, settings };

  const measureDoc = new PDFDocument({ size: [PAGE.width, PAGE.maxHeight], margin: PAGE.margin });
  const needed = renderTicket(measureDoc, PAGE.maxHeight, context);
  measureDoc.end();

  const pageHeight = Math.min(PAGE.maxHeight, Math.ceil(needed));

  const doc = new PDFDocument({
    size: [PAGE.width, pageHeight],
    margin: PAGE.margin,
    info: { Title: `Venda Direta ${budget?.direct_sale_number ?? ''}`.trim(), Creator: 'Consart ERP' },
  });

  const chunks = [];
  if (output === 'response' && res) {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFilename(filename)}"`);
    doc.pipe(res);
  } else {
    doc.on('data', (chunk) => chunks.push(chunk));
  }

  renderTicket(doc, pageHeight, context);

  const finished = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  doc.end();

  return output === 'response' && res ? finished.then(() => undefined) : finished;
}

export default { generateDirectSaleTicketPdf };
