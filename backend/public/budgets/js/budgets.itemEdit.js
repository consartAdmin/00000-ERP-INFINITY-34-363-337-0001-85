// ╔══════════════════════════════════════════════════════════════════════╗
// ║ budgets.itemEdit.js — clique direito no item → "Editar item"         ║
// ║ Carrega o item nos campos de cima (Produto, Qtd, Tabela, Unitário,    ║
// ║ Desc.); o botão "+" vira "✓" e grava o item na mesma posição.        ║
// ╚══════════════════════════════════════════════════════════════════════╝
import { state } from './budgets.core.js';
import { applyProductSelection, renderItems, moveBudgetItem, removeBudgetItem } from './budgets.items.js';

const ADD_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
const SAVE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>';

let menuEl = null;
let menuIdx = null;

const zoom = () => Number(window.CONSART_UI_ZOOM) || 1;

function closeMenu() {
  if (menuEl) menuEl.hidden = true;
  menuIdx = null;
}

function ensureMenu() {
  if (menuEl) return menuEl;
  menuEl = document.createElement('div');
  menuEl.className = 'budget-item-menu';
  menuEl.setAttribute('role', 'menu');
  menuEl.hidden = true;
  const ico = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  menuEl.innerHTML = `
    <button type="button" role="menuitem" data-action="edit">${ico('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>')}Editar item</button>
    <button type="button" role="menuitem" data-action="up">${ico('<path d="M12 19V5M5 12l7-7 7 7"/>')}Mover para cima</button>
    <button type="button" role="menuitem" data-action="down">${ico('<path d="M12 5v14M19 12l-7 7-7-7"/>')}Mover para baixo</button>
    <hr />
    <button type="button" role="menuitem" data-action="delete">${ico('<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>')}Excluir item</button>`;
  menuEl.addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-action]');
    if (!btn || btn.disabled || menuIdx == null) return;
    const idx = menuIdx;
    closeMenu();
    const action = btn.dataset.action;
    if (action === 'edit') startEdit(idx);
    else if (action === 'up') moveBudgetItem(idx, idx - 1);
    else if (action === 'down') moveBudgetItem(idx, idx + 1);
    else if (action === 'delete') removeBudgetItem(idx);
  });
  document.body.appendChild(menuEl);
  document.addEventListener('mousedown', (ev) => { if (!menuEl.contains(ev.target)) closeMenu(); });
  window.addEventListener('blur', closeMenu);
  window.addEventListener('resize', closeMenu);
  document.addEventListener('scroll', closeMenu, true);
  return menuEl;
}

function openMenu(idx, clientX, clientY) {
  const menu = ensureMenu();
  menuIdx = idx;
  const count = state.editing?.items?.length || 0;
  menu.querySelector('[data-action="up"]').disabled = idx <= 0;
  menu.querySelector('[data-action="down"]').disabled = idx >= count - 1;
  menu.hidden = false;
  // html { zoom } da tela: posições do mouse vêm em px reais
  const z = zoom();
  const vw = window.innerWidth / z;
  const vh = window.innerHeight / z;
  const x = clientX / z;
  const y = clientY / z;
  menu.style.left = `${Math.max(8, Math.min(x, vw - menu.offsetWidth - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, vh - menu.offsetHeight - 8))}px`;
  menu.querySelector('button')?.focus({ preventScroll: true });
}

function setAddButtonMode(editing) {
  const btn = document.getElementById('btnAddItem');
  if (!btn) return;
  btn.innerHTML = editing ? SAVE_ICON : ADD_ICON;
  btn.title = editing ? 'Salvar alteração do item' : 'Adicionar item';
  btn.setAttribute('aria-label', btn.title);
  btn.classList.toggle('is-editing', editing);
  const cancel = document.getElementById('btnCancelItemEdit');
  if (cancel) cancel.hidden = !editing;
}

function setField(id, value) {
  const el = document.getElementById(id);
  if (el) el.value = value == null ? '' : String(value);
}

function selectOption(sel, match) {
  if (!sel) return false;
  const opt = Array.from(sel.options).find(match);
  if (!opt) return false;
  sel.value = opt.value;
  opt.selected = true;
  return true;
}

async function startEdit(idx) {
  const it = state.editing?.items?.[idx];
  if (!it) return;

  state.editingItemRef = it;
  renderItems();
  setAddButtonMode(true);

  await applyProductSelection({
    sku: it.sku,
    product_id: it.product_id,
    description: it.description,
    unit: it.unit,
    manufacturer_ref: it.manufacturer_ref,
    stock_available: it.stock_available,
  });
  if (state.editingItemRef !== it) return; // cancelado no meio

  const gradeSel = document.getElementById('grade');
  const pgid = it.product_grade_id ?? it.grade_id;
  if (pgid != null && selectOption(gradeSel, (o) => String(o.dataset.productGradeId || o.value) === String(pgid))) {
    await gradeSel.onchange?.();
  }

  const umSel = document.getElementById('um');
  const unit = String(it.unit || '').toUpperCase();
  const fator = Number(it.unit_factor || 1);
  if (selectOption(umSel, (o) => String(o.value).toUpperCase() === unit && Number(o.dataset.fator || 1) === fator)
    || selectOption(umSel, (o) => String(o.value).toUpperCase() === unit)) {
    umSel.dispatchEvent(new Event('change', { bubbles: true }));
  }

  const tabela = document.getElementById('tabela');
  if (tabela && it.price_id != null) selectOption(tabela, (o) => String(o.value) === String(it.price_id));

  const lote = document.getElementById('lote');
  if (lote && it.lot_id) selectOption(lote, (o) => String(o.value) === String(it.lot_id));

  // por último: o que estava no item vence o preço sugerido pela tabela/U.M
  setField('qtd', it.quantity);
  setField('valor', it.unit_price);
  setField('desconto', Number(it.discount_value) ? it.discount_value : '');

  document.getElementById('qtd')?.focus();
  document.getElementById('qtd')?.select?.();
}

export function cancelItemEdit() {
  if (!state.editingItemRef) return;
  state.editingItemRef = null;
  setAddButtonMode(false);

  const prod = document.getElementById('prodBusca');
  if (prod) {
    prod.value = '';
    for (const k of ['sku', 'pid', 'desc', 'unit', 'stock']) prod.dataset[k] = '';
  }
  setField('qtd', 1);
  setField('valor', '');
  setField('desconto', '');
  renderItems();
}

/* Duplo clique na Qtd ou no Desc (R$): abre um campo ali mesmo; Enter/sair grava, Esc desiste. */
function startInlineEdit(td) {
  if (td.querySelector('input')) return;
  const idx = Number(td.dataset.idx);
  const field = td.dataset.inline;
  const it = state.editing?.items?.[idx];
  if (!it) return;

  const value = field === 'q' ? Number(it.quantity || 0) : Number(it.discount_value || 0);
  const input = document.createElement('input');
  input.type = 'number';
  input.className = 'tbl-input tbl-inline-input';
  input.dataset.idx = String(idx);
  input.dataset.f = field;
  input.dataset.inlineEdit = '1';
  input.min = '0';
  input.step = field === 'q' ? '1' : '0.01';
  input.value = field === 'q' ? String(value) : value.toFixed(2);

  const tr = td.closest('tr');
  if (tr) tr.draggable = false;
  td.textContent = '';
  td.appendChild(input);
  input.focus();
  input.select();

  let done = false;
  const finish = (commit) => {
    if (done) return;
    done = true;
    window.removeEventListener('keydown', onKey, true);
    if (commit && input.value !== '' && Number(input.value) !== value) {
      // onItemEdit (tbody.onchange) valida estoque/desconto máximo e redesenha a tabela
      input.dispatchEvent(new Event('change', { bubbles: true }));
      input.dataset.f = ''; // o "change" do navegador ao sair do campo não grava de novo
      // se a alteração foi recusada (estoque, desconto máximo) a tabela não é redesenhada:
      // espera fechar o aviso e volta a mostrar o valor salvo
      const timer = setInterval(() => {
        if (!input.isConnected) { clearInterval(timer); return; }
        if (document.querySelector('dialog[open]')) return;
        clearInterval(timer);
        renderItems();
      }, 300);
    } else {
      // volta o valor antes de redesenhar: ao sair do campo o navegador dispara "change"
      input.value = field === 'q' ? String(value) : value.toFixed(2);
      input.dataset.f = '';
      renderItems();
    }
  };
  // captura na window: roda antes dos atalhos de teclado da tela (que fecham listas no Esc)
  const onKey = (ev) => {
    if (ev.target !== input) return;
    if (ev.key === 'Enter') { ev.preventDefault(); ev.stopImmediatePropagation(); finish(true); }
    else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); finish(false); }
  };
  window.addEventListener('keydown', onKey, true);
  input.addEventListener('blur', () => finish(true));
}

export function initItemEdit() {
  const tbody = document.getElementById('productsTableBody');
  if (!tbody || tbody.__itemEditBound) return;
  tbody.__itemEditBound = true;

  tbody.addEventListener('dblclick', (ev) => {
    const td = ev.target.closest('td[data-inline]');
    if (!td || !tbody.contains(td)) return;
    window.getSelection?.()?.removeAllRanges?.();
    startInlineEdit(td);
  });

  tbody.addEventListener('contextmenu', (ev) => {
    const tr = ev.target.closest('tr[data-row-idx]');
    if (!tr || !tbody.contains(tr)) return;
    ev.preventDefault();
    openMenu(Number(tr.dataset.rowIdx), ev.clientX, ev.clientY);
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    if (menuEl && !menuEl.hidden) { closeMenu(); return; }
    if (state.editingItemRef && !document.querySelector('.suggest-list:not([hidden])')) cancelItemEdit();
  });

  document.addEventListener('budget:item-edit-end', () => setAddButtonMode(false));

  document.getElementById('btnCancelItemEdit')?.addEventListener('click', cancelItemEdit);
}
