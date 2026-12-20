// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: debts.events.js                                               ║
// ║ MODULE: Debt Control Frontend                                       ║
// ║ DESCRIPTION: Bind events / connect HTML actions with functions       ║
// ║ CONSART ERP                                                         ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { els } from './debts.config.js';
import { state } from './debts.state.js';
import { loadDebts } from './debts.render.js';
import { refreshAll } from './debts.filters.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';

import {
  computeUpdatedPreview,
  openNewDebtModal,
  openEditDebtModal,
  submitDebtForm,
  deleteDebt,
  addInstallmentPlanFromInputs,
  removeInstallmentPlan
} from './debts.form.js';

import {
  openPaymentsModal,
  submitPaymentForm,
  deletePayment,
  startEditPayment
} from './debts.payments.js';

export function bindEvents() {
  els.filtersForm?.addEventListener('submit', async (event) => {
    event.preventDefault();

    state.page = 1;
    await refreshAll();
  });

  els.btnClearFilters?.addEventListener('click', async () => {
    els.filtersForm?.reset();

    // date-range-field não limpa com form.reset()
    if (els.filterDueDateRange) {
      els.filterDueDateRange.value = { startDate: '', endDate: '' };
    }

    if (els.status) {
      els.status.value = 'EM_ABERTO';
    }

    state.page = 1;
    state.limit = Number(els.pageSize?.value || 50);

    await refreshAll();
  });

  // filtros aplicam sozinhos: digitação (350 ms / Enter) e troca de select/período
  let typingTimer = null;
  const applyFilters = async () => { clearTimeout(typingTimer); state.page = 1; await refreshAll(); };
  [els.q, els.creditor_name].forEach((input) => input?.addEventListener('input', () => {
    clearTimeout(typingTimer);
    typingTimer = setTimeout(applyFilters, 350);
  }));
  [els.status, els.debt_type].forEach((select) => select?.addEventListener('change', applyFilters));
  els.filterDueDateRange?.addEventListener('range-change', applyFilters);

  // botão direito / duplo clique na linha (as ações ficam nos botões escondidos da linha)
  const clickHidden = (tr, action) => tr.querySelector(`.row-actions-cell [data-action="${action}"]`)?.click();
  if (els.tableBody) bindRowContextMenu(els.tableBody, {
    rowSelector: 'tr[data-id]',
    onDoubleClick: (tr) => clickHidden(tr, 'edit'),
    getItems: (tr) => [
      { label: 'Editar', icon: 'edit', onSelect: () => clickHidden(tr, 'edit') },
      { label: 'Pagamentos', icon: 'payment', onSelect: () => clickHidden(tr, 'payments') },
      { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => clickHidden(tr, 'delete') },
    ],
  });

  els.btnNewDebt?.addEventListener('click', () => {
    openNewDebtModal();
  });

  els.pageSize?.addEventListener('change', async () => {
    state.limit = Number(els.pageSize?.value || 50);
    state.page = 1;

    await loadDebts();
  });

  els.btnPrevPage?.addEventListener('click', async () => {
    if (state.page <= 1) return;

    state.page -= 1;
    await loadDebts();
  });

  els.btnNextPage?.addEventListener('click', async () => {
    if (state.page >= state.pages) return;

    state.page += 1;
    await loadDebts();
  });

  [
    els.original_amount,
    els.interest_amount,
    els.fine_amount,
    els.discount_amount
  ].forEach((input) => {
    input?.addEventListener('input', computeUpdatedPreview);
  });

  els.debtForm?.addEventListener('submit', submitDebtForm);
  els.paymentForm?.addEventListener('submit', submitPaymentForm);

  document.addEventListener('click', async (event) => {
    if (!(event.target instanceof Element)) return;

    if (event.target.closest('#btnAddInstallmentPlan')) {
      addInstallmentPlanFromInputs();
      return;
    }

    const btn = event.target.closest('[data-action]');
    if (!btn) return;

    event.preventDefault();

    const action = btn.getAttribute('data-action');
    const id = Number(btn.getAttribute('data-id'));
    const description = btn.getAttribute('data-description') || '';

    try {
      if (action === 'remove-installment-plan') {
        removeInstallmentPlan(Number(btn.getAttribute('data-index')));
        return;
      }

      if (action === 'edit' && id) {
        await openEditDebtModal(id);
        return;
      }

      if (action === 'delete' && id) {
        await deleteDebt(id);
        return;
      }

      if (action === 'payments' && id) {
        await openPaymentsModal(id, description);
        return;
      }

      if (action === 'edit-payment' && id) {
        await startEditPayment(id);
        return;
      }

      if (action === 'delete-payment' && id) {
        await deletePayment(id);
      }
    } catch (error) {
      console.error('[debts] action error:', error);
    }
  });

}
