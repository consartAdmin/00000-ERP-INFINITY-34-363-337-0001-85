// ╔══════════════════════════════════════════════════════════════════════╗
// ║ rowContextMenu.js — Menu do botão direito nas linhas de uma tabela   ║
// ║ CONSART ERP (design system: rowContextMenu.css via style.css)        ║
// ║                                                                      ║
// ║ Monta o menu com os botões [data-act] da própria linha (coluna       ║
// ║ Ações): mesmo ícone, mesmo título e mesma ação. Clicar num item do   ║
// ║ menu dispara o clique no botão original, então a regra de cada ação  ║
// ║ continua num lugar só.                                               ║
// ║                                                                      ║
// ║ Uso:                                                                 ║
// ║   bindRowContextMenu(tbody, {                                        ║
// ║     onDoubleClick: (tr) => ...,   // opcional                        ║
// ║     rowSelector: 'tr',            // opcional                        ║
// ║     actionSelector: '[data-act]', // opcional                        ║
// ║   });                                                                ║
// ║                                                                      ║
// ║ Sem coluna Ações: passe getItems(tr) → [{ label, icon, danger,       ║
// ║   onSelect }] (icon = nome do actionIcons.js: edit, delete...).      ║
// ║ Menu de um botão: openMenuAtElement(botao, items).                   ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { actionIconSvg } from './actionIcons.js';

const INTERACTIVE = 'button, a, label, input, select, textarea, .btn';

let menuEl = null;
let menuRow = null;

function closeMenu() {
  if (!menuEl) return;
  menuEl.hidden = true;
  menuEl.innerHTML = '';
  menuRow?.classList.remove('row-context-active');
  menuRow = null;
}

function ensureMenu() {
  if (menuEl) return menuEl;
  menuEl = document.createElement('div');
  menuEl.className = 'row-context-menu';
  menuEl.setAttribute('role', 'menu');
  menuEl.hidden = true;

  menuEl.addEventListener('click', (ev) => {
    const item = ev.target.closest('button[data-index]');
    if (!item || !menuEl.__targets) return;
    const target = menuEl.__targets[Number(item.dataset.index)];
    const row = menuRow;
    closeMenu();
    if (typeof target?.onSelect === 'function') target.onSelect(row);
    else target?.click?.();
  });

  menuEl.addEventListener('keydown', (ev) => {
    const items = [...menuEl.querySelectorAll('button[data-index]')];
    const i = items.indexOf(document.activeElement);
    if (ev.key === 'ArrowDown') { ev.preventDefault(); items[(i + 1) % items.length]?.focus(); }
    if (ev.key === 'ArrowUp') { ev.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
  });

  document.body.appendChild(menuEl);
  document.addEventListener('mousedown', (ev) => { if (menuEl && !menuEl.contains(ev.target)) closeMenu(); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeMenu(); });
  window.addEventListener('blur', closeMenu);
  window.addEventListener('resize', closeMenu);
  document.addEventListener('scroll', closeMenu, true);
  return menuEl;
}

function isVisibleAction(btn) {
  if (btn.hidden || btn.disabled) return false;
  if (btn.closest('[hidden]')) return false;
  const st = window.getComputedStyle(btn);
  return st.display !== 'none' && st.visibility !== 'hidden';
}

function buildCustomItems(tr, getItems) {
  const menu = ensureMenu();
  const items = (getItems(tr) || []).filter(Boolean);
  menu.__targets = items;
  menu.innerHTML = '';
  items.forEach((it, index) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.setAttribute('role', 'menuitem');
    item.dataset.index = String(index);
    if (it.danger) item.classList.add('is-danger');
    const icon = document.createElement('span');
    icon.className = 'row-context-icon';
    icon.setAttribute('aria-hidden', 'true');
    if (it.icon) icon.innerHTML = actionIconSvg(it.icon);
    const label = document.createElement('span');
    label.textContent = it.label || '';
    item.append(icon, label);
    menu.appendChild(item);
  });
  return items.length;
}

function buildItems(tr, actionSelector) {
  const menu = ensureMenu();
  const targets = [...tr.querySelectorAll(actionSelector)].filter(isVisibleAction);
  menu.__targets = targets;
  menu.innerHTML = '';

  targets.forEach((btn, index) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.setAttribute('role', 'menuitem');
    item.dataset.index = String(index);
    if (btn.dataset.act === 'delete') item.classList.add('is-danger');

    const icon = document.createElement('span');
    icon.className = 'row-context-icon';
    icon.setAttribute('aria-hidden', 'true');
    const img = btn.querySelector('img');
    if (img) {
      const clone = document.createElement('img');
      clone.src = img.getAttribute('src');
      clone.alt = '';
      icon.appendChild(clone);
    } else {
      icon.textContent = btn.textContent.trim();
    }

    const label = document.createElement('span');
    label.textContent = btn.getAttribute('title') || btn.getAttribute('aria-label') || btn.dataset.act;

    item.append(icon, label);
    menu.appendChild(item);
  });

  return targets.length;
}

function openMenu(tr, x, y, actionSelector, getItems) {
  const menu = ensureMenu();
  const count = typeof getItems === 'function' ? buildCustomItems(tr, getItems) : buildItems(tr, actionSelector);
  if (!count) { closeMenu(); return; }
  menuRow?.classList.remove('row-context-active');
  menuRow = tr;
  tr.classList.add('row-context-active');
  menu.hidden = false;
  const { offsetWidth: w, offsetHeight: h } = menu;
  menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - w - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - h - 8))}px`;
  menu.querySelector('button')?.focus({ preventScroll: true });
}

/**
 * Abre o mesmo menu abaixo de um botão (ex.: "Ações em lote").
 * items = [{ label, icon, danger, onSelect }] — mesmo formato do getItems.
 */
export function openMenuAtElement(anchor, items = []) {
  if (!anchor) return;
  const menu = ensureMenu();
  const count = buildCustomItems(null, () => items);
  if (!count) { closeMenu(); return; }
  menuRow?.classList.remove('row-context-active');
  menuRow = null;
  menu.hidden = false;
  const r = anchor.getBoundingClientRect();
  const { offsetWidth: w, offsetHeight: h } = menu;
  menu.style.left = `${Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(r.bottom + 6, window.innerHeight - h - 8))}px`;
  menu.querySelector('button')?.focus({ preventScroll: true });
}

export function bindRowContextMenu(tbody, {
  onDoubleClick = null,
  rowSelector = 'tr',
  actionSelector = '[data-act]',
  getItems = null,
} = {}) {
  if (!tbody || tbody.__rowContextMenuBound) return;
  tbody.__rowContextMenuBound = true;
  tbody.classList.add('row-context-table');

  const rowOf = (target) => {
    const tr = target?.closest?.(rowSelector);
    return tr && tbody.contains(tr) ? tr : null;
  };

  if (typeof onDoubleClick === 'function') {
    tbody.addEventListener('dblclick', (ev) => {
      if (ev.target.closest(INTERACTIVE)) return;
      const tr = rowOf(ev.target);
      if (!tr) return;
      window.getSelection?.()?.removeAllRanges?.();
      onDoubleClick(tr, ev);
    });
  }

  tbody.addEventListener('contextmenu', (ev) => {
    const tr = rowOf(ev.target);
    if (!tr) return;
    ev.preventDefault();
    openMenu(tr, ev.clientX, ev.clientY, actionSelector, getItems);
  });
}
