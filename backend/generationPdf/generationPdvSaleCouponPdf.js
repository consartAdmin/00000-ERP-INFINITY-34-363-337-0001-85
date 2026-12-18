// ╔══════════════════════════════════════════════════════════════════════╗
// ║ generationPdvSaleCouponPdf.js — Cupom de uma venda do PDV (80 mm)     ║
// ║ CONSART ERP — usado pelo Relatório de Vendas PDV (botão "Cupom")      ║
// ║ ✅ Venda SEM VALOR FISCAL: comprovante "DOCUMENTO SEM VALOR FISCAL"   ║
// ║ ✅ NFC-e sem DANFE na API (ex.: importadas do sistema anterior):      ║
// ║    2ª via com chave de acesso, protocolo e QR Code lidos do XML       ║
// ║ Mesmo estilo da separação em bobina (Courier, linhas tracejadas).     ║
// ╚══════════════════════════════════════════════════════════════════════╝

import PDFDocument from 'pdfkit';
import bwipjs from 'bwip-js';

const MM = 72 / 25.4;
const PAGE_WIDTH = 80 * MM;
const MARGIN = 4 * MM;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const FONT = { regular: 'Courier', bold: 'Courier-Bold' };
const SIZE = { title: 9.5, base: 7.5, small: 6.5 };

const PAYMENT_LABELS = {
  DINHEIRO: 'Dinheiro',
  PIX: 'PIX',
  DEBITO: 'Cartão de débito',
  CREDITO: 'Cartão de crédito',
  OUTROS: 'Crediário / Outros',
};

const money = (v) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = (v) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });

function formatDoc(value) {
  const d = String(value || '').replace(/\D/g, '');
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  return String(value || '').trim();
}

// created_at/sold_at são gravados como hora de parede UTC (timestamp sem fuso).
function formatDateTime(value) {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

function formatKey(key) {
  return String(key || '').replace(/\D/g, '').replace(/(\d{4})(?=\d)/g, '$1 ');
}

async function qrPng(text) {
  if (!text) return null;
  try {
    return await bwipjs.toBuffer({ bcid: 'qrcode', text, eclevel: 'M', scale: 3 });
  } catch {
    return null;
  }
}

/**
 * @param {object} p
 * @param {object} p.sale     linha de pdvSales
 * @param {Array}  p.items    linhas de pdvSalesItems
 * @param {object} [p.issuer] { name, trade_name, cnpj, ie, address, city }
 * @param {object} [p.nfce]   { qrCode, urlChave } lidos do XML (2ª via de NFC-e)
 */
export async function generatePdvSaleCouponPdf({ sale, items = [], issuer = null, nfce = null }) {
  const nonFiscal = String(sale.nfce_status || '').toUpperCase() === 'SEM_VALOR_FISCAL';
  const qrBuffer = !nonFiscal ? await qrPng(nfce?.qrCode || sale.nfce_qrcode) : null;

  // 1ª passada mede a altura; 2ª desenha numa página do tamanho exato.
  const draw = (doc) => {
    const line = () => {
      doc.font(FONT.regular).fontSize(SIZE.base);
      const count = Math.floor(CONTENT_WIDTH / doc.widthOfString('-'));
      doc.text('-'.repeat(count), MARGIN, doc.y, { width: CONTENT_WIDTH, align: 'center', lineBreak: false });
      doc.moveDown(0.6);
    };
    const center = (text, { bold = false, size = SIZE.base } = {}) => {
      if (!text) return;
      doc.font(bold ? FONT.bold : FONT.regular).fontSize(size).text(text, MARGIN, doc.y, { width: CONTENT_WIDTH, align: 'center' });
    };
    const pair = (left, right, { bold = false } = {}) => {
      const y = doc.y;
      doc.font(bold ? FONT.bold : FONT.regular).fontSize(SIZE.base);
      doc.text(left, MARGIN, y, { width: CONTENT_WIDTH * 0.62 });
      const yl = doc.y;
      doc.text(right, MARGIN, y, { width: CONTENT_WIDTH, align: 'right' });
      doc.y = Math.max(yl, doc.y);
    };

    doc.y = MARGIN;
    center(issuer?.trade_name || issuer?.name || 'BH3 SUPPLYS', { bold: true, size: SIZE.title });
    if (issuer?.name && issuer?.trade_name && issuer.name !== issuer.trade_name) center(issuer.name, { size: SIZE.small });
    if (issuer?.cnpj) center(`CNPJ ${formatDoc(issuer.cnpj)}${issuer.ie ? `  IE ${issuer.ie}` : ''}`, { size: SIZE.small });
    if (issuer?.address) center(issuer.address, { size: SIZE.small });
    if (issuer?.city) center(issuer.city, { size: SIZE.small });
    line();

    if (nonFiscal) {
      center('CUPOM DE VENDA', { bold: true, size: SIZE.title });
      center('DOCUMENTO SEM VALOR FISCAL', { bold: true });
    } else {
      center('DANFE NFC-e - 2ª VIA', { bold: true, size: SIZE.title });
      center('Documento Auxiliar da Nota Fiscal de', { size: SIZE.small });
      center('Consumidor Eletrônica', { size: SIZE.small });
    }
    line();

    // Itens
    doc.font(FONT.bold).fontSize(SIZE.small).text('# CÓDIGO DESCRIÇÃO', MARGIN, doc.y, { width: CONTENT_WIDTH });
    doc.text('QTD UN x VL.UNIT                    VL.TOTAL', MARGIN, doc.y, { width: CONTENT_WIDTH });
    doc.moveDown(0.3);
    items.forEach((it, idx) => {
      const n = String(it.item_number || idx + 1).padStart(3, '0');
      const grade = it.grade_name ? ` (${it.grade_name})` : '';
      doc.font(FONT.regular).fontSize(SIZE.small)
        .text(`${n} ${it.product_code || ''} ${it.description || ''}${grade}`, MARGIN, doc.y, { width: CONTENT_WIDTH });
      pair(`    ${qty(it.quantity)} ${it.unit || 'UN'} x ${money(it.unit_price)}`, money(it.total ?? Number(it.quantity) * Number(it.unit_price)));
      if (Number(it.discount) > 0) pair('    Desconto', `-${money(it.discount)}`);
    });
    line();

    const subtotal = sale.subtotal ?? items.reduce((s, it) => s + Number(it.total || 0), 0);
    const total = sale.total ?? sale.recebido;
    pair('Qtde. total de itens', String(items.length));
    pair('Subtotal R$', money(subtotal));
    if (Number(sale.discount) > 0) pair('Desconto R$', `-${money(sale.discount)}`);
    if (Number(sale.freight) > 0) pair('Frete R$', `+${money(sale.freight)}`);
    pair('VALOR TOTAL R$', money(total), { bold: true });
    line();

    const payments = Array.isArray(sale.payments) ? sale.payments : [];
    if (payments.length) {
      pair('FORMA DE PAGAMENTO', 'VALOR PAGO', { bold: true });
      payments.forEach((p) => pair(PAYMENT_LABELS[p.method] || p.method || 'Outros', money(p.amount)));
      if (Number(sale.troco) > 0) pair('Troco R$', money(sale.troco));
      line();
    }

    const customer = String(sale.customer_name || '').trim();
    const customerDoc = formatDoc(sale.customer_doc);
    center(customerDoc ? `CONSUMIDOR ${customerDoc}` : 'CONSUMIDOR NÃO IDENTIFICADO', { size: SIZE.small });
    if (customer && customer.toUpperCase() !== 'CONSUMIDOR FINAL') center(customer, { size: SIZE.small });
    // Entrega a domicílio (frete lançado no F8 do caixa)
    const delivery = Number(sale.freight) > 0 && sale.delivery
      ? (typeof sale.delivery === 'string' ? JSON.parse(sale.delivery) : sale.delivery)
      : null;
    if (delivery) {
      center('ENTREGA A DOMICÍLIO', { bold: true, size: SIZE.small });
      center(`${delivery.street || ''}, ${delivery.number || 'S/N'}${delivery.complement ? ` - ${delivery.complement}` : ''}`, { size: SIZE.small });
      const zip = String(delivery.zip || '').replace(/^(\d{5})(\d{3})$/, '$1-$2');
      center(`${delivery.district || ''} - ${delivery.city || ''}/${delivery.state || ''}${zip ? ` - CEP ${zip}` : ''}`, { size: SIZE.small });
    }
    line();

    if (nonFiscal) {
      center(`Venda nº ${sale.sale_id}`, { bold: true });
      center(`Emissão: ${formatDateTime(sale.sold_at || sale.created_at)}`, { size: SIZE.small });
      if (sale.terminal || sale.operator_name) {
        center([sale.terminal && `Caixa ${sale.terminal}`, sale.operator_name && `Operador ${sale.operator_name}`].filter(Boolean).join(' - '), { size: SIZE.small });
      }
      doc.moveDown(0.4);
      center('NÃO É DOCUMENTO FISCAL', { bold: true });
      center('Não vale como garantia de mercadoria', { size: SIZE.small });
    } else {
      center(`NFC-e nº ${sale.nfce_number || ''}  Série ${sale.nfce_series || ''}`, { bold: true });
      center(`Emissão: ${formatDateTime(sale.nfce_issued_at || sale.sold_at || sale.created_at)}`, { size: SIZE.small });
      if (nfce?.urlChave || sale.nfce_url_chave) {
        center('Consulte pela Chave de Acesso em', { size: SIZE.small });
        center(nfce?.urlChave || sale.nfce_url_chave, { size: SIZE.small });
      }
      center('CHAVE DE ACESSO', { bold: true, size: SIZE.small });
      center(formatKey(sale.nfce_key), { size: SIZE.small });
      if (sale.nfce_protocol) {
        center(`Protocolo de autorização: ${sale.nfce_protocol}`, { size: SIZE.small });
        if (sale.nfce_authorized_at) center(`Data de autorização: ${formatDateTime(sale.nfce_authorized_at)}`, { size: SIZE.small });
      }
      if (qrBuffer) {
        doc.moveDown(0.4);
        const size = 30 * MM;
        doc.image(qrBuffer, (PAGE_WIDTH - size) / 2, doc.y, { width: size, height: size });
        doc.y += size + 4;
      }
      if (String(sale.nfce_environment || '').toUpperCase().startsWith('HOMOLOG')) {
        center('EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO', { bold: true, size: SIZE.small });
        center('SEM VALOR FISCAL', { bold: true, size: SIZE.small });
      }
    }
    return doc.y + MARGIN;
  };

  const measure = new PDFDocument({ size: [PAGE_WIDTH, 14000], margin: MARGIN, autoFirstPage: true });
  const height = Math.ceil(draw(measure));
  measure.end();

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: [PAGE_WIDTH, Math.max(height, 200)], margin: MARGIN, info: { Title: `Cupom venda ${sale.sale_id}` } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    draw(doc);
    doc.end();
  });
}
