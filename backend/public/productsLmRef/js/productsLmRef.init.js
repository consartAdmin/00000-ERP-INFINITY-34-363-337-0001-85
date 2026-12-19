// productsLmRef.init.js — tela Vínculo Ref. fornecedor x produto (CONSART ERP)
// Lista no padrão das telas novas: filtros + ações numa barra, colunas ordenáveis,
// status em summary-pill, duplo clique edita, botão direito = Editar / Ativar-Inativar / Excluir.
import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { listLmRef, updateLmRef, deleteLmRef } from './productsLmRef.api.js';
import { renderRows, renderFooter, renderSupplierFilter } from './productsLmRef.render.js';
import { initForm, openModal } from './productsLmRef.form.js?v=20261219-layout-1';
import { askConfirm, qs, showToast } from './productsLmRef.utils.js';

const state = {
  rows: [], total: 0, page: 1, limit: 50,
  search: '', supplierId: '', isActive: 'true',
  orderBy: 'supplier_name', orderDir: 'asc',
};

const rowById = (id) => state.rows.find((r) => String(r.product_lm_ref_id) === String(id));

async function load() {
  try {
    const data = await listLmRef(state);
    state.rows = data?.rows || [];
    state.total = Number(data?.total) || 0;
    renderRows(state.rows);
    renderFooter(state);
    renderSupplierFilter(data?.suppliers || [], state.supplierId);
  } catch (error) {
    qs('#lmRefTableBody').innerHTML = '<tr><td colspan="7" class="text-center text-muted">Não foi possível carregar os vínculos.</td></tr>';
    showToast(error.message, 'error');
  }
}

async function toggleActive(row) {
  try {
    await updateLmRef(row.product_lm_ref_id, { isActive: row.is_active === false });
    await load();
  } catch (error) {
    showToast(error.message, 'error');
  }
}

async function remove(row) {
  const ok = await askConfirm(
    `Excluir o vínculo do código ${row.nf_product_code} (${row.supplier_name || 'fornecedor'}) com o SKU ${row.product_code}? As próximas notas virão sem o produto preenchido.`,
    'Excluir vínculo', 'Excluir',
  );
  if (!ok) return;
  try {
    await deleteLmRef(row.product_lm_ref_id);
    await load();
  } catch (error) {
    showToast(error.message, 'error');
  }
}

let searchTimer;
function bind() {
  qs('#searchInput').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { state.search = e.target.value.trim(); state.page = 1; load(); }, 300);
  });
  qs('#supplierFilter').addEventListener('change', (e) => { state.supplierId = e.target.value; state.page = 1; load(); });
  qs('#statusFilter').addEventListener('change', (e) => { state.isActive = e.target.value; state.page = 1; load(); });
  qs('#btnReload')?.addEventListener('click', load);
  qs('#btnNew').addEventListener('click', () => openModal());
  qs('#pageSize').addEventListener('change', (e) => { state.limit = Number(e.target.value) || 50; state.page = 1; load(); });
  qs('#btnPrevious').addEventListener('click', () => { if (state.page > 1) { state.page -= 1; load(); } });
  qs('#btnNext').addEventListener('click', () => { if (state.page * state.limit < state.total) { state.page += 1; load(); } });

  createSortableTable({
    table: '#lmRefTable',
    defaultColumn: state.orderBy,
    defaultDirection: state.orderDir,
    onSort: async ({ column, direction }) => {
      state.orderBy = column; state.orderDir = direction; state.page = 1;
      await load();
    },
  });

  bindRowContextMenu(qs('#lmRefTableBody'), {
    onDoubleClick: (tr) => { const r = rowById(tr.dataset.id); if (r) openModal(r); },
    getItems: (tr) => {
      const r = rowById(tr.dataset.id);
      if (!r) return [];
      return [
        { label: 'Editar', icon: 'edit', onSelect: () => openModal(r) },
        { label: r.is_active === false ? 'Ativar' : 'Inativar', icon: r.is_active === false ? 'play' : 'pause', onSelect: () => toggleActive(r) },
        { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => remove(r) },
      ];
    },
  });

  initForm({ reload: load });
}

function init() { bind(); load(); }
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
else init();
