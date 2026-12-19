/* ╔══════════════════════════════════════════════════════════════════╗
   ║ inboundInvoices.render.js — Listagem, paginação e renderização           ║
   ║ CONSART ERP | Frontend (ESM)                                     ║
   ║ ✅ Confirmação via modal CONSART                                 ║
   ║ ✅ Logs de listagem / edição / exclusão                          ║
   ║ ✅ Tratamento seguro de erro no DELETE                           ║
   ╚══════════════════════════════════════════════════════════════════╝ */

'use strict';

import { formatCpfCnpj } from '/public/includes/js/documentMask.js';
import { inboundStatusLabel, isInboundPosted } from './inboundInvoices.form.js?v=20261219-vincular-todos-1';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';

function escapeListHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

// Status na lista: Rascunho (amarelo) ou Lançada (verde), com summary-pill do design system.
function statusPillHtml(row) {
  const posted = isInboundPosted(row);
  const label = inboundStatusLabel(row?.status, row);
  const tone = posted ? 'success' : (label === 'Rascunho' ? 'warning' : 'info');
  return `<span class="summary-pill summary-pill--${tone}">${escapeListHtml(label)}</span>`;
}


/** Data de emissão da NF-e (coluna DATE): mostra dd/mm/aaaa sem deslocar o fuso. */
function formatIssueDate(value) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '';
}

export function initList({ core, ROUTES, state, refs, switchTab }) {
  const API_INBOUND = ROUTES.inboundBase();

  const makeTraceId = (prefix = 'LIST') => {
    const rand = Math.random().toString(16).slice(2, 8).toUpperCase();
    return `${prefix}-${Date.now()}-${rand}`;
  };

  async function readResponseAsText(response) {
    try {
      return await response.text();
    } catch {
      return '';
    }
  }

  function safeJsonParse(txt) {
    try {
      return JSON.parse(txt);
    } catch {
      return null;
    }
  }

  async function loadInvoices() {
    const traceId = makeTraceId('LOAD');

    try {
      const params = new URLSearchParams({
        limit: String(state.pageSize),
        offset: String((state.page - 1) * state.pageSize),
        orderBy: `${state.orderBy} ${state.orderDirection}`,
      });

      if (refs.search?.value?.trim()) {
        params.set('search', refs.search.value.trim());
      }

      if (state.dateFrom) {
        params.set('dateFrom', state.dateFrom);
      }

      if (state.dateTo) {
        params.set('dateTo', state.dateTo);
      }

      const url = `${API_INBOUND}?${params.toString()}`;

      console.log('[FRONT][INBOUND][LIST][LOAD][START]', {
        traceId,
        url,
        page: state.page,
        pageSize: state.pageSize,
        search: refs.search?.value?.trim() || '',
      });

      const res = await fetch(url);
      const text = await readResponseAsText(res);
      const data = safeJsonParse(text) || {};

      if (!res.ok) {
        console.error('[FRONT][INBOUND][LIST][LOAD][ERROR]', {
          traceId,
          status: res.status,
          body: data || text,
        });

        core.toast.error(
          'Erro ao carregar notas',
          data?.error || data?.detail || 'Falha ao carregar a listagem.'
        );

        state.total = 0;
        renderTable([]);
        renderPagination();
        return;
      }

      state.total = data.total || 0;
      renderTable(data.items || []);
      renderPagination();

      console.log('[FRONT][INBOUND][LIST][LOAD][DONE]', {
        traceId,
        total: state.total,
        itemsCount: Array.isArray(data.items) ? data.items.length : 0,
      });
    } catch (err) {
      console.error('[FRONT][INBOUND][LIST][LOAD][FATAL]', {
        traceId,
        message: err?.message,
        stack: err?.stack,
      });

      state.total = 0;
      renderTable([]);
      renderPagination();

      core.toast.error(
        'Erro inesperado',
        err?.message || 'Falha inesperada ao carregar a listagem.'
      );
    }
  }

  function renderTable(items) {
    if (!refs.tbody) return;

    refs.tbody.innerHTML = '';

    items.forEach((row) => {
      const inboundId = Number(row.inbound_id ?? row.id);
      if (!Number.isInteger(inboundId) || inboundId <= 0) {
        console.warn('[FRONT][INBOUND][LIST][INVALID_ID]', row);
        return;
      }

      const tr = document.createElement('tr');
      tr.dataset.id = String(inboundId);
      tr.title = 'Duplo clique abre a nota • botão direito: mais opções';
      tr.style.whiteSpace = 'nowrap';
      // Fornecedor + CNPJ do emitente na mesma célula (2 linhas) e chave com
      // largura que acompanha a tela: a lista cabe de 1440 a 2560 px sem rolar de lado.
      const supplierName = row.supplier_name || 'Fornecedor não cadastrado';
      const issuerDoc = formatCpfCnpj(row.issuer || '');
      const accessKey = String(row.access_key || '');
      tr.innerHTML = `
  <td>${inboundId}</td>
  <td class="td-left">
    <div style="max-width:clamp(12rem, 18vw, 34rem); overflow:hidden; text-overflow:ellipsis;"
      title="${escapeListHtml(supplierName)}">${escapeListHtml(supplierName)}</div>
    <div style="color:var(--text-muted, #64748b); font-size:.75rem; margin-top:2px;">${escapeListHtml(issuerDoc)}</div>
  </td>
  <td class="td-left">
    <div style="max-width:clamp(10rem, 14vw, 34rem); overflow:hidden; text-overflow:ellipsis;"
      title="${escapeListHtml(accessKey)}">${escapeListHtml(accessKey)}</div>
    <div style="color:var(--text-muted, #64748b); font-size:.75rem; margin-top:2px;">Dest.: ${escapeListHtml(formatCpfCnpj(row.recipient || ''))}</div>
  </td>
  <td>
    <div>${escapeListHtml(row.invoice_number || '')}</div>
    <div style="color:var(--text-muted, #64748b); font-size:.75rem; margin-top:2px;">Série ${escapeListHtml(row.series ?? '')}</div>
  </td>
  <td class="td-right">${core.moneyBR(row.total_amount || 0)}</td>
  <td>${formatIssueDate(row.issue_date)}</td>
  <td>${formatIssueDate(row.entry_date) || formatIssueDate(row.created_at)}</td>
  <td>${statusPillHtml(row)}</td>
`;
      refs.tbody.appendChild(tr);
    });
  }

  function renderPagination() {
    const totalRecords = Number(state.total) || 0;
    const pageSize = Number(state.pageSize) || 50;
    const totalPages = Math.max(
      1,
      Math.ceil(totalRecords / pageSize)
    );

    if (state.page > totalPages) {
      state.page = totalPages;
    }

    if (refs.pageInfo) {
      refs.pageInfo.textContent =
        `Página ${state.page} de ${totalPages}`;
    }

    if (refs.tableInfo) {
      refs.tableInfo.textContent =
        `${totalRecords} ${totalRecords === 1
          ? 'registro'
          : 'registros'
        }`;
    }

    if (refs.pagePrev) {
      refs.pagePrev.disabled = state.page <= 1;
    }

    if (refs.pageNext) {
      refs.pageNext.disabled =
        totalRecords === 0 || state.page >= totalPages;
    }

    if (refs.rowsPerPage) {
      refs.rowsPerPage.value = String(pageSize);
    }
  }

  // ===============================================================
  // TABLE BUTTONS
  // ===============================================================
  async function runRowAction(act, id) {
    if (!Number.isInteger(id) || id <= 0) {
      core.toast.error('Erro', 'Identificador da nota inválido.');
      return;
    }
    const traceId = makeTraceId(act === 'del' ? 'DEL' : 'EDIT');

    if (act === 'edit') {
      console.log('[FRONT][INBOUND][LIST][EDIT][START]', {
        traceId,
        invoiceId: id,
      });

      await state.actions.openFormEdit?.(id);

      console.log('[FRONT][INBOUND][LIST][EDIT][DONE]', {
        traceId,
        invoiceId: id,
      });

      return;
    }

    if (act === 'del') {
      console.log('[FRONT][INBOUND][LIST][DELETE][ASK_CONFIRM]', {
        traceId,
        invoiceId: id,
      });

      const confirmed = await state.actions.confirmDelete?.({
        title: 'Excluir nota de entrada',
        message: 'Tem certeza que deseja excluir esta nota?',
        confirmText: 'Excluir',
        cancelText: 'Cancelar',
      });

      if (!confirmed) {
        console.log('[FRONT][INBOUND][LIST][DELETE][CANCELLED]', {
          traceId,
          invoiceId: id,
        });
        return;
      }

      try {
        const r = await fetch(`${API_INBOUND}/${id}`, {
          method: 'DELETE',
          headers: {
            'x-inbound-trace-id': traceId,
          },
        });

        const text = await readResponseAsText(r);
        const j = safeJsonParse(text) || (text ? { error: text } : null);

        console.log('[FRONT][INBOUND][LIST][DELETE][RESPONSE]', {
          traceId,
          invoiceId: id,
          status: r.status,
          body: j || text,
        });

        if (!r.ok) {
          return core.toast.error(
            'Erro ao excluir',
            j?.error || j?.detail || 'Falha ao excluir nota.'
          );
        }

        await loadInvoices();

        core.toast.success('Nota excluída', 'A nota foi excluída com sucesso.');
        switchTab?.('list');

        console.log('[FRONT][INBOUND][LIST][DELETE][DONE]', {
          traceId,
          invoiceId: id,
        });
      } catch (err) {
        console.error('[FRONT][INBOUND][LIST][DELETE][FATAL]', {
          traceId,
          invoiceId: id,
          message: err?.message,
          stack: err?.stack,
        });

        core.toast.error(
          'Erro inesperado',
          err?.message || 'Falha inesperada ao excluir a nota.'
        );
      }
    }
  }

  // Botão direito na linha (Abrir / Excluir) e duplo clique abre a nota.
  bindRowContextMenu(refs.tbody, {
    onDoubleClick: (tr) => runRowAction('edit', Number(tr.dataset.id)),
    getItems: (tr) => [
      { label: 'Abrir nota', icon: 'edit', onSelect: () => runRowAction('edit', Number(tr.dataset.id)) },
      { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => runRowAction('del', Number(tr.dataset.id)) },
    ],
  });

  // ===============================================================
  // SEARCH
  // ===============================================================
  // Busca ao digitar (sem botão Filtrar): espera o usuário parar de digitar.
  let searchTimer = 0;
  refs.search?.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.page = 1;
      loadInvoices();
    }, 350);
  });

  refs.filterDateRange?.addEventListener('range-change', (event) => {
    state.dateFrom = String(event.detail?.startDate || '');
    state.dateTo = String(event.detail?.endDate || '');
    state.page = 1;
    loadInvoices();
  });

  refs.pagePrev &&
    (refs.pagePrev.onclick = () => {
      if (state.page > 1) {
        state.page--;
        loadInvoices();
      }
    });

  refs.pageNext &&
    (refs.pageNext.onclick = () => {
      const tp = Math.max(1, Math.ceil(state.total / state.pageSize));
      if (state.page < tp) {
        state.page++;
        loadInvoices();
      }
    });

  refs.btnNewFromList?.addEventListener('click', () => {
    console.log('[FRONT][INBOUND][LIST][NEW]');
    state.actions.openFormNew?.();
  });

  // expose
  refs.rowsPerPage?.addEventListener('change', () => {
    const pageSize = Number(refs.rowsPerPage.value);

    if (!Number.isInteger(pageSize) || pageSize <= 0) {
      return;
    }

    state.pageSize = pageSize;
    state.page = 1;

    loadInvoices();
  });

  refs.search?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;

    event.preventDefault();
    clearTimeout(searchTimer);
    state.page = 1;

    loadInvoices();
  });

  // Synchronize initial rows-per-page
  if (refs.rowsPerPage) {
    const initialPageSize = Number(refs.rowsPerPage.value);

    if (
      Number.isInteger(initialPageSize) &&
      initialPageSize > 0
    ) {
      state.pageSize = initialPageSize;
    }
  }

  // Expose
  state.actions.loadInvoices = loadInvoices;
}
