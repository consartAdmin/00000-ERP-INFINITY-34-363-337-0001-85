// ╔══════════════════════════════════════════════════════════════════════╗
// ║ listPage.js — lista padrão Consart (CONSART ERP)                     ║
// ║                                                                      ║
// ║ Junta o que toda tela de cadastro repetia: busca ao digitar,         ║
// ║ ordenação (sortableTable), paginação no navegador, rodapé            ║
// ║ "N registros", duplo clique e botão direito (rowContextMenu).        ║
// ║                                                                      ║
// ║ const list = createListPage({                                         ║
// ║   table, tbody, info, pageInfo, prev, next, pageSize, search,        ║
// ║   cols: 4, rowKey: 'id', emptyText: 'Nenhum registro.',              ║
// ║   orderBy: 'name', orderDir: 'asc',                                  ║
// ║   numeric: ['id'], searchFields: ['name','code'],                    ║
// ║   sortValue: (row, col) => …   (opcional)                            ║
// ║   filter: (row) => true        (opcional, filtros extras)            ║
// ║   renderRow: (row) => '<tr data-id="…">…</tr>',                      ║
// ║   onDoubleClick: (row) => …, getItems: (row) => [ {label,icon,…} ],  ║
// ║ });                                                                  ║
// ║ list.setRows(rows); list.refresh(); list.find(id); list.rows         ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';

// Avisos e confirmações no centerAlertModal (nunca alert/confirm nativos).
export async function notify(message, variant = 'info') {
  await showCenterModal({
    variant,
    title: { success: 'Sucesso', error: 'Erro', warning: 'Atenção' }[variant] || 'Informação',
    message, timeoutMs: variant === 'success' ? 2500 : null,
    buttons: [{ label: 'OK', variant: 'ok' }],
  });
}

export async function askConfirm(message, title = 'Confirmar', okLabel = 'Confirmar') {
  return (await showCenterModal({
    variant: 'warning', title, message, timeoutMs: null,
    buttons: [
      { label: 'Cancelar', variant: 'cancel', action: () => false },
      { label: okLabel, variant: 'ok', action: () => true },
    ],
  })) === true;
}

// Liga abrir/fechar de um modal modals.css (.modal + .is-open).
export function bindModal(modal, { closeButtons = [], onClose } = {}) {
  const close = () => { modal.classList.remove('is-open'); onClose?.(); };
  const open = (focusEl) => { modal.classList.add('is-open'); if (focusEl) setTimeout(() => focusEl.focus(), 30); };
  [...closeButtons, modal.querySelector('.modal__backdrop')].forEach((el) => el?.addEventListener('click', close));
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !modal.classList.contains('is-open')) return;
    if (document.querySelector('.center-modal-layer:not(.is-leaving)')) return;
    close();
  });
  return { open, close, isOpen: () => modal.classList.contains('is-open') };
}

export const normText = (v) => String(v ?? '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .trim().toLocaleLowerCase('pt-BR');

export const escHtml = (v) => String(v ?? '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&#039;');

export const statusPill = (active, on = 'Ativo', off = 'Inativo') => (active
  ? `<span class="summary-pill summary-pill--success">${on}</span>`
  : `<span class="summary-pill summary-pill--danger">${off}</span>`);

export const dash = '<span class="muted">—</span>';

const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

export function createListPage(opts) {
  const o = {
    cols: 1, rowKey: 'id', emptyText: 'Nenhum registro encontrado.',
    orderBy: 'id', orderDir: 'asc', numeric: [], searchFields: [], ...opts,
  };
  const st = {
    rows: [], filtered: [], page: 1,
    pageSize: Number(o.pageSize?.value) || 50,
    search: '', orderBy: o.orderBy, orderDir: o.orderDir,
  };

  const valueOf = (row, col) => {
    if (o.sortValue) {
      const v = o.sortValue(row, col);
      if (v !== undefined) return v;
    }
    const v = row?.[col];
    if (o.numeric.includes(col)) return Number(v) || 0;
    if (typeof v === 'boolean') return v ? 0 : 1;
    return normText(v);
  };

  const compare = (a, b) => {
    const va = valueOf(a, st.orderBy);
    const vb = valueOf(b, st.orderBy);
    const res = (typeof va === 'number' && typeof vb === 'number')
      ? va - vb
      : String(va).localeCompare(String(vb), 'pt-BR', { numeric: true });
    return st.orderDir === 'desc' ? -res : res;
  };

  function render() {
    const total = st.filtered.length;
    const pages = Math.max(1, Math.ceil(total / st.pageSize));
    if (st.page > pages) st.page = pages;
    const start = (st.page - 1) * st.pageSize;
    const slice = st.filtered.slice(start, start + st.pageSize);
    o.tbody.innerHTML = slice.length
      ? slice.map(o.renderRow).join('')
      : `<tr><td colspan="${o.cols}" class="text-center text-muted">${escHtml(o.emptyText)}</td></tr>`;
    if (o.info) o.info.textContent = `${total} ${total === 1 ? 'registro' : 'registros'}`;
    if (o.pageInfo) o.pageInfo.textContent = `Página ${st.page} de ${pages}`;
    if (o.prev) o.prev.disabled = st.page <= 1;
    if (o.next) o.next.disabled = st.page >= pages;
    o.afterRender?.(st);
  }

  function refresh({ keepPage = false } = {}) {
    const q = normText(st.search);
    // CNPJ/CPF/telefone com máscara: compara também só os números
    // (sem zero à esquerda: o banco às vezes guarda o CNPJ com 13 dígitos)
    const qDigits = /[./-]/.test(q) ? q.replace(/[^0-9]/g, '').replace(/^0+/, '') : '';
    st.filtered = st.rows.filter((row) => {
      if (o.filter && !o.filter(row)) return false;
      if (!q) return true;
      return o.searchFields.some((f) => {
        const v = typeof f === 'function' ? f(row) : row?.[f];
        if (normText(v).includes(q)) return true;
        return qDigits.length >= 3 && String(v ?? '').replace(/[^0-9]/g, '').includes(qDigits);
      });
    }).sort(compare);
    if (!keepPage) st.page = 1;
    render();
  }

  const find = (id) => st.rows.find((r) => String(r?.[o.rowKey]) === String(id));

  o.search?.addEventListener('input', debounce((e) => { st.search = e.target.value; refresh(); }, 250));
  o.prev?.addEventListener('click', () => { if (st.page > 1) { st.page -= 1; render(); } });
  o.next?.addEventListener('click', () => {
    if (st.page < Math.ceil(st.filtered.length / st.pageSize)) { st.page += 1; render(); }
  });
  o.pageSize?.addEventListener('change', (e) => { st.pageSize = Number(e.target.value) || 50; st.page = 1; render(); });

  if (o.table) {
    createSortableTable({
      table: o.table, defaultColumn: st.orderBy, defaultDirection: st.orderDir,
      onSort: ({ column, direction }) => { st.orderBy = column; st.orderDir = direction; refresh(); },
    });
  }

  if (o.getItems || o.onDoubleClick) {
    bindRowContextMenu(o.tbody, {
      onDoubleClick: (tr) => { const row = find(tr.dataset.id); if (row) o.onDoubleClick?.(row); },
      getItems: (tr) => { const row = find(tr.dataset.id); return row && o.getItems ? o.getItems(row) : []; },
    });
  }

  return {
    state: st,
    get rows() { return st.rows; },
    get filtered() { return st.filtered; },
    setRows(rows) { st.rows = Array.isArray(rows) ? rows : []; refresh({ keepPage: true }); },
    refresh,
    render,
    find,
    renderError(msg) {
      o.tbody.innerHTML = `<tr><td colspan="${o.cols}" class="text-center text-muted">${escHtml(msg)}</td></tr>`;
    },
  };
}
