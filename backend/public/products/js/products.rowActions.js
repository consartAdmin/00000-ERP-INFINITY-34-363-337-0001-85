// ╔══════════════════════════════════════════════════════════════════════╗
// ║ products.rowActions.js — Cliques nas linhas da Lista de Produtos     ║
// ║  • 1 clique: marca a linha (Ctrl/⌘ + clique marca várias)            ║
// ║  • 2 cliques: abre o produto para edição                             ║
// ║  • Botão direito: menu com Editar e Copiar                           ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { copyProductRow } from './products.copy.js';

const INTERACTIVE = 'button, a, label, input, select, textarea, .btn';

export function editUrl(code) {
  return `/public/editProducts/editProducts.html?product_code=${encodeURIComponent(String(code ?? '').trim())}`;
}

function rowOf(tbody, target) {
  const tr = target?.closest?.('tr');
  if (!tr || !tbody.contains(tr) || !tr.dataset.productCode) return null;
  return tr;
}

function selectRow(tbody, tr, { additive = false } = {}) {
  if (additive) {
    tr.classList.toggle('is-selected');
    return;
  }
  tbody.querySelectorAll('tr.is-selected').forEach((r) => { if (r !== tr) r.classList.remove('is-selected'); });
  tr.classList.add('is-selected');
}

let menuEl = null;
let menuRow = null;

function closeMenu() {
  if (!menuEl) return;
  menuEl.hidden = true;
  menuRow = null;
}

function ensureMenu() {
  if (menuEl) return menuEl;
  menuEl = document.createElement('div');
  menuEl.className = 'products-row-menu';
  menuEl.setAttribute('role', 'menu');
  menuEl.hidden = true;
  menuEl.innerHTML = `
    <button type="button" role="menuitem" data-action="edit"><span aria-hidden="true">✏️</span>Editar</button>
    <button type="button" role="menuitem" data-action="copy"><span aria-hidden="true">📋</span>Copiar</button>
  `;
  menuEl.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('button[data-action]');
    if (!btn || !menuRow) return;
    const tr = menuRow;
    closeMenu();
    if (btn.dataset.action === 'edit') window.location.href = editUrl(tr.dataset.productCode);
    else if (btn.dataset.action === 'copy') await copyProductRow(tr);
  });
  document.body.appendChild(menuEl);
  document.addEventListener('mousedown', (ev) => { if (menuEl && !menuEl.contains(ev.target)) closeMenu(); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeMenu(); });
  window.addEventListener('blur', closeMenu);
  window.addEventListener('resize', closeMenu);
  document.addEventListener('scroll', closeMenu, true);
  return menuEl;
}

function openMenu(tr, x, y) {
  const menu = ensureMenu();
  menuRow = tr;
  menu.hidden = false;
  const { offsetWidth: w, offsetHeight: h } = menu;
  const left = Math.min(x, window.innerWidth - w - 8);
  const top = Math.min(y, window.innerHeight - h - 8);
  menu.style.left = `${Math.max(8, left)}px`;
  menu.style.top = `${Math.max(8, top)}px`;
  menu.querySelector('button')?.focus({ preventScroll: true });
}

export function bindRowActions(tbody) {
  if (!tbody || tbody.__rowActionsBound) return;
  tbody.__rowActionsBound = true;

  tbody.addEventListener('click', (ev) => {
    if (ev.target.closest(INTERACTIVE)) return;
    const tr = rowOf(tbody, ev.target);
    if (!tr) return;
    selectRow(tbody, tr, { additive: ev.ctrlKey || ev.metaKey });
  });

  tbody.addEventListener('dblclick', (ev) => {
    if (ev.target.closest(INTERACTIVE)) return;
    const tr = rowOf(tbody, ev.target);
    if (!tr) return;
    window.getSelection?.()?.removeAllRanges?.();
    window.location.href = editUrl(tr.dataset.productCode);
  });

  tbody.addEventListener('contextmenu', (ev) => {
    const tr = rowOf(tbody, ev.target);
    if (!tr) return;
    ev.preventDefault();
    if (!tr.classList.contains('is-selected')) selectRow(tbody, tr);
    openMenu(tr, ev.clientX, ev.clientY);
  });
}
