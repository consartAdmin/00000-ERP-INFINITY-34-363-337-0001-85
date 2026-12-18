// ╔══════════════════════════════════════════════════════════════════════╗
// ║ products.copy.js — Botão direito → Copiar: Código/Descrição/Preço   ║
// ║ (varejo) + foto para a área de transferência                         ║
// ╚══════════════════════════════════════════════════════════════════════╝
// Com foto: grava a imagem com Código/Descrição/Preço impressos embaixo (PNG),
// mais HTML e texto puro para apps que aceitam texto.
// Sem foto, ou se a foto não carregar, copia só o texto.

import { buildProxyUrlForKey } from './products.api.js';

const CARD_WIDTH = 1000;
const CARD_PHOTO_MAX_H = 900;

export function buildCopyText({ code, description, price }) {
  return [
    `Código: ${code || '—'}`,
    `Descrição: ${description || '—'}`,
    `Preço: ${price || '—'}`,
  ].join('\n');
}

async function writeClipboard(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* cai no fallback */ }

  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:-1000px;left:-1000px;opacity:0;';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

function escapeHtml(v) {
  return String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function imageCandidates(tr) {
  const list = [];
  const path = String(tr.dataset.imagePath || '').trim();
  const url = String(tr.dataset.imageUrl || '').trim();
  // Proxy primeiro: mesma origem, sem depender de CORS no bucket.
  if (path) list.push(buildProxyUrlForKey(path));
  if (url && /^https?:\/\//i.test(url)) list.push(url);
  return list.filter(Boolean);
}

// Monta a imagem: foto em cima e, embaixo, Código, Descrição e Preço impressos
// (o WhatsApp não preenche a legenda ao colar, então a info vai na imagem).
function wrapLines(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines.length ? lines : ['—'];
}

async function blobToCardPng(blob, info) {
  const bmp = await createImageBitmap(blob);
  const W = CARD_WIDTH;
  const pad = 40;
  const inner = W - pad * 2;
  const scale = Math.min(inner / bmp.width, CARD_PHOTO_MAX_H / bmp.height);
  const pw = Math.max(1, Math.round(bmp.width * scale));
  const ph = Math.max(1, Math.round(bmp.height * scale));

  const font = 'Inter, "Segoe UI", Arial, sans-serif';
  const probe = document.createElement('canvas').getContext('2d');
  probe.font = `700 40px ${font}`;
  const descLines = wrapLines(probe, info.description, inner);

  const textH = 40 + 34 + 16 + descLines.length * 50 + 24 + 64 + 36;
  const H = pad + ph + textH;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(bmp, Math.round((W - pw) / 2), pad, pw, ph);
  bmp.close?.();

  let y = pad + ph + 40;
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(pad, y - 20, inner, 2);
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#64748b';
  ctx.font = `500 30px ${font}`;
  ctx.fillText(`Código: ${info.code || '—'}`, pad, y);
  y += 34 + 16;
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 40px ${font}`;
  for (const l of descLines) { ctx.fillText(l, pad, y); y += 50; }
  y += 24;
  ctx.fillStyle = '#15803d';
  ctx.font = `800 56px ${font}`;
  ctx.fillText(`Preço: ${info.price || '—'}`, pad, y);

  return await new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG vazio'))), 'image/png');
  });
}

async function loadProductPng(tr) {
  let lastErr = null;
  for (const url of imageCandidates(tr)) {
    try {
      const r = await fetch(url, { credentials: 'same-origin' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const blob = await r.blob();
      if (!/^image\//i.test(blob.type || '') && blob.size < 64) throw new Error('não é imagem');
      return await blobToCardPng(blob, {
        code: tr.dataset.productCode,
        description: tr.dataset.description,
        price: tr.dataset.priceRetail,
      });
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Produto sem foto');
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}

/** Tenta copiar foto + texto. Retorna true se conseguiu (com imagem). */
async function writeClipboardWithImage(tr, text) {
  if (!imageCandidates(tr).length) return false;
  if (!navigator.clipboard?.write || typeof window.ClipboardItem !== 'function' || !window.isSecureContext) {
    return false;
  }

  // Promises dentro do ClipboardItem mantêm o gesto do usuário (Safari).
  const pngPromise = loadProductPng(tr);
  const htmlPromise = pngPromise.then(async (png) => {
    const dataUrl = await blobToDataUrl(png);
    const lines = text.split('\n').map(escapeHtml).join('<br>');
    return new Blob(
      [`<div><img src="${dataUrl}" alt="${escapeHtml(tr.dataset.description || '')}" style="max-width:320px"><br>${lines}</div>`],
      { type: 'text/html' },
    );
  });

  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'image/png': pngPromise,
        'text/html': htmlPromise,
        'text/plain': new Blob([text], { type: 'text/plain' }),
      }),
    ]);
    return true;
  } catch (err) {
    console.warn('[products] copiar com foto falhou, copiando só o texto:', err);
    return false;
  }
}

let toastTimer = null;
function showCopyToast(message, isError = false) {
  let el = document.getElementById('products-copy-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'products-copy-toast';
    el.className = 'products-copy-toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.classList.toggle('is-error', isError);
  el.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-visible'), 2200);
}

/** Copia foto + Código/Descrição/Preço da linha (menu do botão direito → Copiar). */
export async function copyProductRow(tr) {
  if (!tr) return false;
  const td = tr.querySelector('td.col-descricao') || tr;
  const text = buildCopyText({
    code: tr.dataset.productCode,
    description: tr.dataset.description,
    price: tr.dataset.priceRetail,
  });

  window.getSelection?.()?.removeAllRanges?.();
  const code = tr.dataset.productCode || '';
  const hasPhoto = imageCandidates(tr).length > 0;

  const withImage = hasPhoto && await writeClipboardWithImage(tr, text);
  const ok = withImage || await writeClipboard(text);

  if (ok) {
    td.classList.remove('copy-flash');
    void td.offsetWidth; // reinicia a animação
    td.classList.add('copy-flash');
    let msg;
    if (withImage) msg = `Copiado: foto do ${code} com Código, Descrição e Preço`;
    else if (hasPhoto) msg = `Copiado: ${code} — Código, Descrição e Preço (foto indisponível)`;
    else msg = `Copiado: ${code} — Código, Descrição e Preço`;
    showCopyToast(msg);
  } else {
    showCopyToast('Não foi possível copiar para a área de transferência.', true);
  }
  return ok;
}
