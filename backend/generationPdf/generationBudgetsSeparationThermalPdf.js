// ╔══════════════════════════════════════════════════════════════════════════════╗
// ║ FILE: generationBudgetsSeparationThermalPdf.js                             ║
// ║ MODULE: PDF — Separação de Orçamento em bobina térmica 80 mm               ║
// ║ CONSART ERP — mesmo estilo do cupom / DANFE NFC-e (Courier, linhas         ║
// ║ tracejadas, 72 mm úteis), altura automática (sem sobra de papel).          ║
// ║ ✅ Itens ordenados pela localização (rota do separador)                    ║
// ║ ✅ SKU, descrição, grade, unidade, qtde, estoque, localização, lote, EAN   ║
// ║ ✅ Sem preços (é lista de separação)                                       ║
// ║ ✅ Campos para separador / conferente / data                               ║
// ╚══════════════════════════════════════════════════════════════════════════════╝

import PDFDocument from 'pdfkit';

import productsLocationsApi from '../repositories/productsLocations/productsLocations.index.js';
import {
  hydrateOrderItems,
  compareItemsByLocation,
  formatStock,
} from './generationOrdersSeparationPdf.js';
import { createTextStyler } from '../services/separationPrintSettings.js';

const MM = 72 / 25.4;

const PAGE = Object.freeze({
  width: 80 * MM, // 226.77 pt
  margin: 4 * MM, // 72 mm de área útil
  maxHeight: 14000, // limite prático de altura de página do PDF
});

const CONTENT_WIDTH = PAGE.width - PAGE.margin * 2;

const FONT = Object.freeze({
  regular: 'Courier',
  bold: 'Courier-Bold',
});

const SIZE = Object.freeze({
  title: 10.5,
  base: 8,
  small: 7,
});

function textOr(value, fallback = '') {
  const text = String(value ?? '').trim();
  return text || fallback;
}

function firstNonEmpty(...values) {
  for (const value of values) {
    const text = String(value ?? '').trim();
    if (text) return text;
  }
  return '';
}

function formatDoc(value) {
  const d = String(value || '').replace(/\D/g, '');
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  return String(value || '').trim();
}

function formatDateBR(value, withTime = false) {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);

  const options = {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  };

  return date.toLocaleString('pt-BR', options);
}

function formatQty(value) {
  return Number(value || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  });
}

function sanitizeFilename(name) {
  return String(name || 'separacao.pdf')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-');
}

/* ──────────────────────────────────────────────────────────────
   Layout: a mesma função mede (passo 1) e desenha (passo 2)
────────────────────────────────────────────────────────────── */

function createWriter(doc, pageHeight) {
  const left = PAGE.margin;
  let y = PAGE.margin;

  const ensure = (height) => {
    if (y + height > pageHeight - PAGE.margin) {
      doc.addPage({ size: [PAGE.width, pageHeight], margin: PAGE.margin });
      y = PAGE.margin;
    }
  };

  const text = (value, {
    font = FONT.regular,
    size = SIZE.base,
    align = 'left',
    gap = 1,
    x = left,
    width = CONTENT_WIDTH,
  } = {}) => {
    const content = String(value ?? '');
    doc.font(font).fontSize(size);
    const height = doc.heightOfString(content || ' ', { width, align });
    ensure(height);
    doc.fillColor('#000').text(content, x, y, { width, align });
    y += height + gap;
  };

  // Texto à esquerda + texto à direita na mesma linha.
  const pair = (leftText, rightText, {
    font = FONT.regular,
    size = SIZE.base,
    rightFont = font,
    gap = 1,
  } = {}) => {
    doc.font(rightFont).fontSize(size);
    const rightWidth = Math.min(CONTENT_WIDTH * 0.55, doc.widthOfString(String(rightText || '')) + 2);
    const leftWidth = CONTENT_WIDTH - rightWidth - 4;

    doc.font(font).fontSize(size);
    const leftHeight = doc.heightOfString(String(leftText || ' '), { width: leftWidth });
    doc.font(rightFont).fontSize(size);
    const rightHeight = doc.heightOfString(String(rightText || ' '), { width: rightWidth, align: 'right' });
    const height = Math.max(leftHeight, rightHeight);
    ensure(height);

    doc.font(font).fontSize(size).fillColor('#000')
      .text(String(leftText || ''), left, y, { width: leftWidth });
    doc.font(rightFont).fontSize(size)
      .text(String(rightText || ''), left + CONTENT_WIDTH - rightWidth, y, { width: rightWidth, align: 'right' });
    y += height + gap;
  };

  const dashed = (space = 4) => {
    ensure(space * 2 + 1);
    y += space;
    doc.save()
      .moveTo(left, y)
      .lineTo(left + CONTENT_WIDTH, y)
      .lineWidth(0.6)
      .dash(2, { space: 2 })
      .strokeColor('#000')
      .stroke()
      .undash()
      .restore();
    y += space;
  };

  // Caixinha para o separador marcar o item.
  const checkbox = (size = 7) => {
    doc.save().lineWidth(0.7).rect(left, y + 0.5, size, size).stroke('#000').restore();
    return size + 4;
  };

  const space = (amount) => {
    y += amount;
  };

  // Linha para preenchimento manual: "Rótulo: ________".
  const fillLine = (label) => {
    const height = 16;
    ensure(height);
    y += 8;
    doc.font(FONT.regular).fontSize(SIZE.base).fillColor('#000');
    doc.text(label, left, y, { lineBreak: false });
    const startX = left + doc.widthOfString(label) + 3;
    doc.save()
      .moveTo(startX, y + 8)
      .lineTo(left + CONTENT_WIDTH, y + 8)
      .lineWidth(0.6)
      .strokeColor('#000')
      .stroke()
      .restore();
    y += height - 8;
  };

  return {
    text,
    pair,
    dashed,
    checkbox,
    space,
    fillLine,
    ensure,
    get y() { return y; },
    set y(value) { y = value; },
  };
}

function renderSeparation(doc, pageHeight, { company, budget, items, showLocations, printSettings, documentLabel }) {
  const w = createWriter(doc, pageHeight);
  // Estilo de cada texto (Parâmetros de impressão da separação → Bobina 80 mm)
  const S = createTextStyler(printSettings, 'BOBINA_80', FONT);
  const st = (key, extra = {}) => {
    const s = S(key);
    return { font: s.font, size: s.size, ...extra };
  };

  // Cabeçalho da empresa
  if (S('company').show) {
    w.text(textOr(company?.tradeName || company?.name, 'EMPRESA'), st('company', { align: 'center' }));
  }
  if (company?.cnpj && S('cnpj').show) {
    w.text(`CNPJ: ${formatDoc(company.cnpj)}`, st('cnpj', { align: 'center' }));
  }

  w.dashed();
  const label = documentLabel || 'Orçamento';
  const title = documentLabel ? `SEPARAÇÃO - ${documentLabel.toUpperCase()}` : 'SEPARAÇÃO DE ORÇAMENTO';
  if (S('title').show) w.text(title, st('title', { align: 'center' }));
  if (S('number').show) w.text(`${label} nº ${textOr(budget.number, '-')}`, st('number', { align: 'center' }));

  const issued = formatDateBR(budget.issue_date || budget.created_at);
  if (issued && S('issued').show) w.text(`Emissão: ${issued}`, st('issued', { align: 'center' }));

  w.dashed();
  if (S('customer').show) w.text(`Cliente: ${textOr(budget.customer_name, '-')}`, st('customer'));
  if (budget.customer_tax_id && S('customer_doc').show) {
    w.text(`CPF/CNPJ: ${formatDoc(budget.customer_tax_id)}`, st('customer_doc'));
  }
  if (budget.seller_name && S('seller').show) w.text(`Vendedor: ${budget.seller_name}`, st('seller'));

  w.dashed();
  if (S('items_header').show) {
    const h = S('items_header');
    w.pair('[ ] ITEM / PRODUTO', 'QTDE', { font: h.font, size: h.size });
    w.dashed(3);
  }
  w.space(2);

  let totalQuantity = 0;
  const indent = 11;
  const skuStyle = S('sku');
  const qtyStyle = S('qty');

  items.forEach((item, index) => {
    const quantity = Number(item.quantity ?? item.quantidade ?? 0);
    totalQuantity += quantity;

    const sku = textOr(item.sku);
    const description = textOr(item.description || item.descricao || item.product_name);
    const unit = textOr(item.unit || item.unidade || item.um);
    const grade = firstNonEmpty(item.grade, item.grade_name, item.grade_description);
    const location = showLocations
      ? textOr(item.location || item.localizacao || item.addressing)
      : '';
    const lot = textOr(item.lot_code || item.lote || item.batch);
    const barcode = firstNonEmpty(item.barcode, item.ean, item.gtin);
    const hasStock = item.current_stock !== null && item.current_stock !== undefined;

    const lineHeight = Math.max(skuStyle.size, qtyStyle.size) * 1.2 + 1.5;

    // Mantém o cabeçalho do item junto com a quantidade.
    w.ensure(lineHeight + 15);

    // Linha 1: caixinha + nº + SKU (esquerda) e quantidade em destaque (direita)
    const boxWidth = w.checkbox();
    const qtyText = qtyStyle.show ? `${formatQty(quantity)} ${unit}`.trim() : '';
    doc.font(qtyStyle.font).fontSize(qtyStyle.size);
    const qtyWidth = qtyText ? doc.widthOfString(qtyText) + 2 : 0;
    const rowY = w.y;
    const skuText = skuStyle.show
      ? `${String(index + 1).padStart(3, '0')} ${sku}`
      : String(index + 1).padStart(3, '0');
    doc.font(skuStyle.font).fontSize(skuStyle.size).fillColor('#000')
      .text(skuText, PAGE.margin + boxWidth, rowY, {
        width: CONTENT_WIDTH - boxWidth - qtyWidth - 4,
        lineBreak: false,
        ellipsis: true,
      });
    if (qtyText) {
      doc.font(qtyStyle.font).fontSize(qtyStyle.size)
        .text(qtyText, PAGE.margin + CONTENT_WIDTH - qtyWidth, rowY - 0.5, {
          width: qtyWidth,
          align: 'right',
          lineBreak: false,
        });
    }
    w.y = rowY + lineHeight;

    const sub = { x: PAGE.margin + indent, width: CONTENT_WIDTH - indent };

    // Descrição completa (quebra de linha)
    if (S('description').show) w.text(description || '-', st('description', sub));

    if (grade) {
      w.text(`Grade: ${grade}`, { size: SIZE.small, ...sub });
    }
    if (location && S('location').show) {
      w.text(`Local: ${location}`, st('location', sub));
    }

    const details = [
      lot ? `Lote: ${lot}` : '',
      hasStock ? `Estoque: ${formatStock(item.current_stock)}` : '',
    ].filter(Boolean).join('  ');
    if (details) {
      w.text(details, { size: SIZE.small, ...sub });
    }
    if (barcode && S('ean').show) {
      w.text(`EAN: ${barcode}`, st('ean', sub));
    }

    if (index < items.length - 1) w.dashed(3);
  });

  const summaryOn = printSettings?.summary !== false;
  if (summaryOn && S('totals').show) {
    const tot = S('totals');
    w.dashed();
    w.pair('Itens', String(items.length), { font: tot.font, size: tot.size });
    w.pair('Quantidade total', formatQty(totalQuantity), { font: tot.font, size: tot.size });
  }

  const notes = textOr(budget.notes);
  if (notes && S('notes').show) {
    const n = S('notes');
    w.dashed();
    w.text('OBSERVAÇÕES', { font: FONT.bold, size: n.size });
    w.text(notes, st('notes'));
  }

  w.dashed();
  w.fillLine('Separado por:');
  w.fillLine('Conferido por:');
  w.fillLine('Data/hora:');
  w.space(6);

  if (S('footer').show) {
    w.dashed();
    w.text(`Impresso em ${formatDateBR(new Date(), true)}`, st('footer', { align: 'center' }));
    w.text('Documento sem valor fiscal · Consart ERP', st('footer', { align: 'center', gap: 0 }));
  }

  return w.y + PAGE.margin;
}

/* ──────────────────────────────────────────────────────────────
   API
────────────────────────────────────────────────────────────── */

/**
 * Gera o PDF de separação do orçamento em bobina 80 mm.
 *
 * @param {object} budget  { number, issue_date, created_at, customer_name,
 *                           customer_tax_id, seller_name, notes, items[] }
 * @param {object} options { company, output: 'response'|'buffer', res, filename,
 *                           hydrateItems, stockScopeType, stockScopeId }
 */
export async function generateBudgetSeparationThermalPdf(budget = {}, options = {}) {
  const {
    company = {},
    output = 'response',
    res = null,
    filename = `orcamento-separacao-${budget?.number ?? ''}-bobina.pdf`,
    hydrateItems = true,
    stockScopeType = 'GLOBAL',
    stockScopeId = 1,
    showLocations: showLocationsOption = null,
    printSettings = null, // budgetSettings.separation_print_settings.BOBINA_80
    documentLabel = null, // ex.: 'Venda Direta' (padrão: Orçamento)
  } = options;

  const rawItems = Array.isArray(budget?.items) ? budget.items : [];

  const items = hydrateItems
    ? await hydrateOrderItems({ ...budget, items: rawItems }, {
      scopeType: stockScopeType,
      scopeId: stockScopeId,
    })
    : [...rawItems];

  if (printSettings?.sort !== 'BUDGET') items.sort(compareItemsByLocation);

  const showLocations = typeof showLocationsOption === 'boolean'
    ? showLocationsOption
    : await productsLocationsApi.resolveUseProductLocations({
      scopeType: stockScopeType,
      scopeId: stockScopeId,
    });

  const context = { company, budget, items, showLocations, printSettings, documentLabel };

  // Passo 1: mede a altura total num documento descartado.
  const measureDoc = new PDFDocument({
    size: [PAGE.width, PAGE.maxHeight],
    margin: PAGE.margin,
    autoFirstPage: true,
  });
  const neededHeight = renderSeparation(measureDoc, PAGE.maxHeight, context);
  measureDoc.end();

  const pageHeight = Math.min(PAGE.maxHeight, Math.ceil(neededHeight));

  // Passo 2: desenha no tamanho exato da bobina.
  const doc = new PDFDocument({
    size: [PAGE.width, pageHeight],
    margin: PAGE.margin,
    autoFirstPage: true,
    info: {
      Title: `Separação do orçamento ${budget?.number ?? ''}`.trim(),
      Creator: 'Consart ERP',
    },
  });

  const chunks = [];

  if (output === 'response' && res) {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFilename(filename)}"`);
    doc.pipe(res);
  } else {
    doc.on('data', (chunk) => chunks.push(chunk));
  }

  renderSeparation(doc, pageHeight, context);

  const finished = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  doc.end();

  return output === 'response' && res ? finished.then(() => undefined) : finished;
}

export default {
  generateBudgetSeparationThermalPdf,
};
