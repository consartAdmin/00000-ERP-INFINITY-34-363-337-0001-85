'use strict';

// ╔══════════════════════════════════════════════════════════════════════╗
// ║ mobilized.labels.js — Etiquetas do Mobilizado (caixa e produto)      ║
// ║                                                                      ║
// ║ Cada item ganha um código único MOB-000123 (id do item), impresso    ║
// ║ em código de barras (CODE128) ou QR. Ler o código na busca da tela   ║
// ║ encontra o item.                                                     ║
// ║  - Caixa:   etiqueta grande (100 × 60 mm) com descrição, grupo,      ║
// ║             modelo, S/N, quantidade, localização e código.           ║
// ║  - Produto: etiqueta pequena (50 × 30 mm) para colar na peça;        ║
// ║             opção de uma etiqueta por unidade (1 de 5, 2 de 5...).   ║
// ║ Código de barras e PDF reaproveitam locationLabelPrint.js (JsBarcode ║
// ║ / qrcode-generator) e html2pdf (carregado sob demanda).              ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { Modal } from '/public/includes/js/modal.js';
import { barcodeImg, barcodeSvg, loadBarcodeLibs } from '/public/includes/js/locationLabelPrint.js';
import { state } from './mobilized.state.js';
import { escapeHtml as esc, formatNumber, notify, toNumber } from './mobilized.utils.js';

const HTML2PDF_URL = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
const PREFS_KEY = 'mobilized.labels.prefs';
const MAX_LABELS = 1000;

export const LABEL_TYPES = Object.freeze({
  box: { name: 'Caixa', width_mm: 100, height_mm: 60 },
  product: { name: 'Produto', width_mm: 50, height_mm: 30 },
});

/** Código único do item: MOB-000123. */
export const itemLabelCode = (item) => `MOB-${String(Number(item?.mobilized_item_id) || 0).padStart(6, '0')}`;

/** "MOB-000123" / "mob123" / "MOB 123" → 123 (ou null). */
export function parseItemLabelCode(text) {
  const match = /^\s*MOB[-\s]?0*(\d{1,9})\s*$/i.exec(String(text ?? ''));
  return match ? Number(match[1]) : null;
}

/* ───────────────────────── preferências ───────────────────────── */

function defaultPrefs() {
  return {
    type: 'box', paper: 'thermal', barcode_type: 'CODE128', copies: 1, per_unit: true,
    sizes: { box: { ...LABEL_TYPES.box }, product: { ...LABEL_TYPES.product } },
  };
}

function loadPrefs() {
  const base = defaultPrefs();
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    return {
      ...base, ...saved,
      sizes: { box: { ...base.sizes.box, ...(saved.sizes?.box || {}) }, product: { ...base.sizes.product, ...(saved.sizes?.product || {}) } },
    };
  } catch { return base; }
}

function savePrefs(prefs) {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* sem localStorage */ }
}

/* ───────────────────────── dados do item ───────────────────────── */

const groupName = (id) => (state.groups || []).find((g) => String(g.mobilized_group_id) === String(id))?.name || '';

function groupText(item) {
  const group = item.group_name || groupName(item.mobilized_group_id);
  const sub = item.subgroup_name || groupName(item.mobilized_subgroup_id);
  if (!group) return '';
  return sub ? `${group} › ${sub}` : group;
}

function locationText(item) {
  const list = Array.isArray(item?.locations) ? item.locations : [];
  return list.map((row) => String(row.location_label || '').trim()).filter(Boolean).join(' · ');
}

/** Lista de etiquetas (uma por item × cópias; produto pode ser uma por unidade). */
function buildLabels(items, prefs) {
  const labels = [];
  const copies = Math.max(1, Math.round(toNumber(prefs.copies) || 1));
  items.forEach((item) => {
    const qty = toNumber(item.quantity);
    const units = prefs.type === 'product' && prefs.per_unit && qty >= 1 && Number.isInteger(qty) ? qty : 1;
    for (let unit = 1; unit <= units; unit += 1) {
      for (let c = 0; c < copies; c += 1) labels.push({ item, unit, units });
    }
  });
  return labels;
}

/* ───────────────────────── HTML da etiqueta (mm) ───────────────────────── */

function barcodeModel(prefs, size, heightMm) {
  return {
    width_mm: size.width_mm, height_mm: size.height_mm, margin_mm: 2,
    barcode_type: prefs.barcode_type, barcode_height_mm: heightMm, barcode_width_pct: 100,
  };
}

function labelHtml({ item, unit, units }, prefs, { asImage = false } = {}) {
  const size = prefs.sizes[prefs.type];
  const w = Math.max(20, toNumber(size.width_mm));
  const h = Math.max(15, toNumber(size.height_mm));
  const code = itemLabelCode(item);
  const qr = prefs.barcode_type === 'QR';
  const draw = (model) => (asImage ? barcodeImg(code, model) : barcodeSvg(code, model));
  const scale = Math.min(w / (prefs.type === 'box' ? 100 : 50), h / (prefs.type === 'box' ? 60 : 30));
  const pt = (value) => `${Math.max(5, value * scale).toFixed(1)}pt`;
  const line = 'margin:0;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
  const clamp2 = 'margin:0;line-height:1.15;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical';
  const box = [
    `width:${w}mm`, `height:${h}mm`, 'padding:2mm', 'box-sizing:border-box', 'overflow:hidden',
    'background:#fff', 'color:#111', 'font-family:Arial,Helvetica,sans-serif',
    'border:0.3mm solid #111', 'display:flex', 'flex-direction:column', 'gap:0.8mm',
  ].join(';');
  const unitText = units > 1 ? ` · ${unit} de ${units}` : '';

  if (prefs.type === 'product') {
    const sub = [item.serial_number ? `S/N ${item.serial_number}` : '', item.model || ''].filter(Boolean)[0] || '';
    const barH = qr ? h - 4 : Math.max(6, h * 0.36);
    const codeBlock = draw(barcodeModel(prefs, { width_mm: qr ? barH + 4 : w, height_mm: h }, barH));
    const text = `
      <div style="${line};font-size:${pt(8)};font-weight:900">${esc(item.description || '(sem descrição)')}</div>
      ${sub ? `<div style="${line};font-size:${pt(6.5)}">${esc(sub)}</div>` : ''}
      <div style="${line};font-size:${pt(8)};font-weight:900;letter-spacing:0.3pt">${esc(code)}${esc(unitText)}</div>`;
    if (qr) {
      return `<div class="lbl" style="${box};flex-direction:row;align-items:center;gap:2mm">
        <div style="flex:0 0 auto">${codeBlock}</div>
        <div style="flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:0.8mm">${text}</div></div>`;
    }
    return `<div class="lbl" style="${box};justify-content:space-between;text-align:center">
      <div style="${line};font-size:${pt(8)};font-weight:900">${esc(item.description || '(sem descrição)')}</div>
      ${sub ? `<div style="${line};font-size:${pt(6.5)}">${esc(sub)}</div>` : ''}
      <div>${codeBlock}</div>
      <div style="${line};font-size:${pt(8)};font-weight:900;letter-spacing:0.3pt">${esc(code)}${esc(unitText)}</div></div>`;
  }

  // Caixa
  const rows = [
    ['Modelo', item.model], ['S/N', item.serial_number], ['SKU', item.sku],
    ['Qtd', `${formatNumber(toNumber(item.quantity), 4)} ${item.unit || 'UN'}`],
    ['Local', locationText(item)],
  ].filter(([, value]) => String(value ?? '').trim());
  const head = groupText(item);
  const title = item.mobilized_title || '';
  const barH = qr ? Math.min(h * 0.5, w * 0.3) : Math.max(8, h * 0.22);
  const codeBlock = draw(barcodeModel(prefs, { width_mm: qr ? barH + 4 : w, height_mm: h }, barH));
  const info = rows.map(([label, value]) =>
    `<div style="${line};font-size:${pt(8)}"><b>${esc(label)}:</b> ${esc(value)}</div>`).join('');
  const codeText = `<div style="${line};font-size:${pt(10)};font-weight:900;letter-spacing:0.4pt;text-align:center">${esc(code)}</div>`;

  return `<div class="lbl" style="${box}">
    <div style="display:flex;justify-content:space-between;gap:2mm;border-bottom:0.3mm solid #111;padding-bottom:0.6mm">
      <div style="${line};font-size:${pt(7.5)};font-weight:900">MOBILIZADO</div>
      <div style="${line};font-size:${pt(7.5)};font-weight:700">${esc(head)}</div>
    </div>
    <div style="${clamp2};font-size:${pt(11)};font-weight:900">${esc(item.description || '(sem descrição)')}</div>
    ${qr ? `<div style="display:flex;gap:2mm;flex:1 1 auto;min-height:0">
        <div style="flex:1 1 auto;min-width:0">${info}</div>
        <div style="flex:0 0 auto;display:flex;flex-direction:column;justify-content:center">${codeBlock}</div>
      </div>${codeText}`
      : `<div style="flex:1 1 auto;min-height:0;overflow:hidden">${info}</div>
      <div>${codeBlock}</div>${codeText}`}
    ${title ? `<div style="${line};font-size:${pt(6)};text-align:center">${esc(title)}</div>` : ''}
  </div>`;
}

/* ───────────────────────── impressão / PDF ───────────────────────── */

function printDocument(labels, prefs) {
  const size = prefs.sizes[prefs.type];
  const pageCss = prefs.paper === 'a4'
    ? '@page{size:A4 portrait;margin:8mm}body{display:flex;flex-wrap:wrap;gap:2mm;align-content:flex-start}.lbl{break-inside:avoid}'
    : `@page{size:${size.width_mm}mm ${size.height_mm}mm;margin:0}.lbl{break-after:page}.lbl:last-child{break-after:auto}`;
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><title>Etiquetas do Mobilizado</title>
    <style>*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    html,body{margin:0;padding:0;background:#fff}${pageCss}</style></head>
    <body>${labels.map((label) => labelHtml(label, prefs)).join('')}
    <script>window.onload=function(){setTimeout(function(){window.print()},250)}<\/script></body></html>`;
}

async function printLabels(labels, prefs) {
  const win = window.open('', '_blank');
  if (!win) throw new Error('O navegador bloqueou a janela de impressão. Permita pop-ups para este site.');
  win.document.write('<p style="font-family:Arial;padding:16px">Preparando etiquetas…</p>');
  try {
    await loadBarcodeLibs(prefs);
    win.document.open();
    win.document.write(printDocument(labels, prefs));
    win.document.close();
  } catch (error) { win.close(); throw error; }
}

let html2pdfPending = null;
function loadHtml2pdf() {
  if (typeof window.html2pdf === 'function') return Promise.resolve();
  if (!html2pdfPending) {
    html2pdfPending = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = HTML2PDF_URL;
      script.onload = () => resolve();
      script.onerror = () => { html2pdfPending = null; reject(new Error('Não foi possível carregar o gerador de PDF.')); };
      document.head.appendChild(script);
    });
  }
  return html2pdfPending;
}

function pdfName(labels) {
  if (new Set(labels.map((l) => l.item.mobilized_item_id)).size === 1) return `etiqueta-${itemLabelCode(labels[0].item)}.pdf`;
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `etiquetas-mobilizado-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.pdf`;
}

async function downloadPdf(labels, prefs, onProgress) {
  await Promise.all([loadBarcodeLibs(prefs), loadHtml2pdf()]);
  const size = prefs.sizes[prefs.type];
  const holder = document.createElement('div');
  holder.style.cssText = 'position:fixed;left:-10000px;top:0;background:#fff';
  document.body.appendChild(holder);
  const filename = pdfName(labels);
  try {
    if (prefs.paper === 'a4') {
      holder.innerHTML = `<div style="width:194mm;display:flex;flex-wrap:wrap;gap:2mm;align-content:flex-start;background:#fff">${labels.map((l) => labelHtml(l, prefs, { asImage: true })).join('')}</div>`;
      await window.html2pdf().set({
        margin: 8, filename, image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 3, backgroundColor: '#ffffff' },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        pagebreak: { mode: ['css'], avoid: '.lbl' },
      }).from(holder.firstElementChild).save();
      return;
    }
    const w = toNumber(size.width_mm);
    const h = toNumber(size.height_mm);
    const orientation = w >= h ? 'landscape' : 'portrait';
    const opt = {
      margin: 0, image: { type: 'jpeg', quality: 1 },
      html2canvas: { scale: 4, backgroundColor: '#ffffff' },
      jsPDF: { unit: 'mm', format: [w, h], orientation },
    };
    holder.innerHTML = labelHtml(labels[0], prefs, { asImage: true });
    const pdf = await window.html2pdf().set(opt).from(holder.firstElementChild).toPdf().get('pdf');
    while (pdf.getNumberOfPages() > 1) pdf.deletePage(pdf.getNumberOfPages());
    onProgress?.(1, labels.length);
    for (let i = 1; i < labels.length; i += 1) {
      holder.innerHTML = labelHtml(labels[i], prefs, { asImage: true });
      // eslint-disable-next-line no-await-in-loop
      const canvas = await window.html2pdf().set(opt).from(holder.firstElementChild).toCanvas().get('canvas');
      pdf.addPage([w, h], orientation);
      pdf.addImage(canvas.toDataURL('image/jpeg', 1), 'JPEG', 0, 0, w, h);
      onProgress?.(i + 1, labels.length);
    }
    pdf.save(filename);
  } finally { holder.remove(); }
}

/* ───────────────────────── modal ───────────────────────── */

const $ = (id) => document.getElementById(id);
const ui = {};
let currentItems = [];
let prefs = loadPrefs();

function readForm() {
  const type = ui.type.value === 'product' ? 'product' : 'box';
  prefs = {
    ...prefs,
    type,
    paper: ui.paper.value === 'a4' ? 'a4' : 'thermal',
    barcode_type: ui.code.value === 'QR' ? 'QR' : 'CODE128',
    copies: Math.max(1, Math.round(toNumber(ui.copies.value) || 1)),
    per_unit: Boolean(ui.perUnit.checked),
  };
  const width = toNumber(ui.width.value);
  const height = toNumber(ui.height.value);
  prefs.sizes = { ...prefs.sizes, [type]: { width_mm: width >= 20 ? width : LABEL_TYPES[type].width_mm, height_mm: height >= 15 ? height : LABEL_TYPES[type].height_mm } };
  return prefs;
}

function fillForm() {
  ui.type.value = prefs.type;
  ui.paper.value = prefs.paper;
  ui.code.value = prefs.barcode_type;
  ui.copies.value = prefs.copies;
  ui.perUnit.checked = prefs.per_unit;
  ui.width.value = prefs.sizes[prefs.type].width_mm;
  ui.height.value = prefs.sizes[prefs.type].height_mm;
}

async function renderPreview() {
  readForm();
  const isProduct = prefs.type === 'product';
  ui.perUnitWrap.hidden = !isProduct;
  ui.perUnitWrap.style.display = isProduct ? '' : 'none';
  const labels = buildLabels(currentItems, prefs);
  ui.count.textContent = `${labels.length} ${labels.length === 1 ? 'etiqueta' : 'etiquetas'}`;
  ui.itemsInfo.textContent = currentItems.length === 1
    ? `${itemLabelCode(currentItems[0])} · ${currentItems[0].description || ''}`
    : `${currentItems.length} itens`;
  try {
    await loadBarcodeLibs(prefs);
    ui.preview.innerHTML = labels.length ? labelHtml(labels[0], prefs) : '';
  } catch (error) {
    ui.preview.textContent = error.message || 'Não foi possível desenhar o código.';
  }
}

async function run(kind) {
  readForm();
  savePrefs(prefs);
  const labels = buildLabels(currentItems, prefs);
  if (!labels.length) return notify('Nenhum item para gerar etiqueta.', 'warning');
  if (labels.length > MAX_LABELS) return notify(`São ${labels.length} etiquetas. Gere no máximo ${MAX_LABELS} de uma vez (filtre por grupo ou desmarque "uma por unidade").`, 'warning');
  const button = kind === 'pdf' ? ui.btnPdf : ui.btnPrint;
  const original = button.innerHTML;
  button.disabled = true;
  try {
    if (kind === 'pdf') {
      await downloadPdf(labels, prefs, (done, total) => { button.textContent = `Gerando ${done}/${total}…`; });
    } else {
      await printLabels(labels, prefs);
    }
  } catch (error) {
    notify(error.message || 'Erro ao gerar as etiquetas.', 'error');
  } finally {
    button.disabled = false;
    button.innerHTML = original;
  }
}

let bound = false;
function bind() {
  if (bound) return;
  bound = true;
  Object.assign(ui, {
    modal: $('labelsModal'), type: $('lblType'), paper: $('lblPaper'), code: $('lblCode'),
    width: $('lblWidth'), height: $('lblHeight'), copies: $('lblCopies'), perUnit: $('lblPerUnit'),
    perUnitWrap: $('lblPerUnitWrap'), preview: $('lblPreview'), count: $('lblCount'), itemsInfo: $('lblItemsInfo'),
    btnPrint: $('btnLblPrint'), btnPdf: $('btnLblPdf'),
  });
  ui.type.addEventListener('change', () => {
    const type = ui.type.value === 'product' ? 'product' : 'box';
    ui.width.value = prefs.sizes[type].width_mm;
    ui.height.value = prefs.sizes[type].height_mm;
    renderPreview();
  });
  [ui.paper, ui.code, ui.width, ui.height, ui.copies, ui.perUnit].forEach((el) => el.addEventListener('change', renderPreview));
  ui.btnPrint.addEventListener('click', () => run('print'));
  ui.btnPdf.addEventListener('click', () => run('pdf'));
}

/** Abre o modal de etiquetas para um ou vários itens. */
export function openLabelsModal(items = [], { type } = {}) {
  const list = (items || []).filter((item) => Number(item?.mobilized_item_id));
  if (!list.length) return notify('Salve o item antes de imprimir a etiqueta.', 'warning');
  bind();
  currentItems = list;
  prefs = loadPrefs();
  if (type && LABEL_TYPES[type]) prefs.type = type;
  fillForm();
  renderPreview();
  Modal.open(ui.modal, { focusSelector: '#lblType' });
}
