// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: productsFiscal.init.js                                        ║
// ║ MODULE: Products Fiscal — Bootstrap                                 ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';
import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { renderProductsFiscalTable } from './productsFiscal.render.js';
import { state } from './productsFiscal.state.js';

import { openFiscalClassificationModal } from '/public/modalsSearch/fiscalClassificationModalSearch.js';
import { openProductsModalSearch } from '/public/modalsSearch/productsModalSearch.js';
import {
  loadProductsFiscalList,
  saveProductFiscal,
  selectFiscalClassification,
  selectProduct,
} from './productsFiscal.actions.js';
import { API_BASE } from './productsFiscal.config.js';
import {
  nextListPage,
  previousListPage,
  resetListOffset,
} from './productsFiscal.filters.js';
import { $$, byId, installGlobalErrorLogging } from './productsFiscal.utils.js';

function bindEvents() {
  byId('btnBuscarProduto')?.addEventListener('click', () => {
    openProductsModalSearch({ apiBase: API_BASE, onPick: selectProduct });
  });

  byId('btnAbrirModalFC')?.addEventListener('click', () => {
    openFiscalClassificationModal({
      apiBase: API_BASE,
      onPick: selectFiscalClassification,
    });
  });

  byId('btnSalvar')?.addEventListener('click', saveProductFiscal);
  let searchTimer = null;
  byId('q')?.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { resetListOffset(); loadProductsFiscalList(); }, 350);
  });

  // Ordenação da página carregada (a API pagina por código do produto)
  createSortableTable({
    table: byId('productsFiscalTable'), defaultColumn: 'product_code', defaultDirection: 'asc',
    onSort: ({ column, direction }) => {
      const rows = [...(state.rows || [])].sort((a, b) => {
        const va = a?.[column] ?? ''; const vb = b?.[column] ?? '';
        const res = (typeof va === 'number' && typeof vb === 'number') ? va - vb
          : String(va).localeCompare(String(vb), 'pt-BR', { numeric: true });
        return direction === 'desc' ? -res : res;
      });
      renderProductsFiscalTable(rows);
    },
  });

  const findRow = (id) => (state.rows || []).find((r) => String(r.products_fiscal_id ?? r.id) === String(id));
  const changeLink = (row) => {
    selectProduct({ product_code: row.product_code, description: row.product_description || row.product_name || '' });
    openProductFiscalModal();
  };
  bindRowContextMenu(byId('tableBody'), {
    onDoubleClick: (tr) => { const row = findRow(tr.dataset.id); if (row) changeLink(row); },
    getItems: (tr) => {
      const row = findRow(tr.dataset.id);
      return row ? [{ label: 'Alterar vínculo fiscal', icon: 'edit', onSelect: () => changeLink(row) }] : [];
    },
  });
  byId('prevPage')?.addEventListener('click', () => {
    previousListPage();
    loadProductsFiscalList();
  });
  byId('nextPage')?.addEventListener('click', () => {
    nextListPage();
    loadProductsFiscalList();
  });
  byId('limit')?.addEventListener('change', () => {
    resetListOffset();
    loadProductsFiscalList();
  });

  byId('btnOpenProductFiscalModal')
    ?.addEventListener('click', openProductFiscalModal);

  $$('[data-product-fiscal-modal-close]')
    .forEach((element) => {
      element.addEventListener('click', closeProductFiscalModal);
    });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;

    const modal = byId('productFiscalModal');

    if (modal?.classList.contains('is-open')) {
      closeProductFiscalModal();
    }
  });
}

function openProductFiscalModal() {
  const modal = byId('productFiscalModal');
  if (!modal) return;

  modal.classList.add('is-open');
  modal.setAttribute('aria-hidden', 'false');

  document.body.classList.add('modal-open');

  requestAnimationFrame(() => {
    byId('pf_nome')?.focus();
  });
}

function closeProductFiscalModal() {
  const modal = byId('productFiscalModal');
  if (!modal) return;

  modal.classList.remove('is-open');
  modal.setAttribute('aria-hidden', 'true');

  document.body.classList.remove('modal-open');
}

function bootProductsFiscal() {
  installGlobalErrorLogging();
  bindEvents();
  loadProductsFiscalList();
}

document.addEventListener('DOMContentLoaded', bootProductsFiscal);
