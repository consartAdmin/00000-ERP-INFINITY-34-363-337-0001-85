// ╔══════════════════════════════════════════════════════════════════════╗
// ║ products.rowActions.js — Cliques nas linhas da Lista de Produtos     ║
// ║  • 1 clique: marca a linha (Ctrl/⌘ + clique marca várias)            ║
// ║  • 2 cliques: abre o produto para edição                             ║
// ║  • Botão direito: menu global (rowContextMenu) Editar/Copiar         ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { copyProductRow } from './products.copy.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';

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

export function bindRowActions(tbody) {
  if (!tbody || tbody.__rowActionsBound) return;
  tbody.__rowActionsBound = true;

  tbody.addEventListener('click', (ev) => {
    if (ev.target.closest(INTERACTIVE)) return;
    const tr = rowOf(tbody, ev.target);
    if (!tr) return;
    selectRow(tbody, tr, { additive: ev.ctrlKey || ev.metaKey });
  });

  // Duplo clique edita; botão direito abre o menu global (Editar, Copiar, Abrir em nova aba)
  bindRowContextMenu(tbody, {
    rowSelector: 'tr[data-product-code]',
    onDoubleClick: (tr) => {
      window.getSelection?.()?.removeAllRanges?.();
      window.location.href = editUrl(tr.dataset.productCode);
    },
    getItems: (tr) => {
      if (!tr.classList.contains('is-selected')) selectRow(tbody, tr);
      return [
        { label: 'Editar', icon: 'edit', onSelect: () => { window.location.href = editUrl(tr.dataset.productCode); } },
        { label: 'Copiar', icon: 'copy', onSelect: () => copyProductRow(tr) },
        { label: 'Abrir em nova aba', icon: 'link', onSelect: () => window.open(editUrl(tr.dataset.productCode), '_blank') },
      ];
    },
  });
}
