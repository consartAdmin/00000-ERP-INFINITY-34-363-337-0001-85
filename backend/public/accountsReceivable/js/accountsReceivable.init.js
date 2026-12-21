'use strict';

import {
  exportExcel,
  exportPdf,
  loadAccounts,
  syncWithAsaas,
} from './accountsReceivable.actions.js';

import { createSortableTable }
  from '/public/includes/js/sortableTable.js';

import { bindFilters } from './accountsReceivable.filters.js';
import { bindForm } from './accountsReceivable.form.js';
import { bindReceiveModal } from './accountsReceivable.modal.js';
import { bindAttachments } from './accountsReceivable.attachments.js';
import { bindCustomerLink } from './accountsReceivable.customerLink.js';
import { bindBatchEdit } from './accountsReceivable.batchEdit.js';
import { $ } from './accountsReceivable.utils.js';
import { openCustomersModalSearch } from '/public/modalsSearch/customersModalSearch.js';
import { Modal } from './modal.js';
import { initCashCategorySelects } from './accountsReceivable.categories.js';
import { initCashDocumentTypeSelects } from './accountsReceivable.documentTypes.js';
import { bindChartAccountPickers } from './accountsReceivable.chartAccountPicker.js';
import { initBankAccountSelects } from './accountsReceivable.bankAccounts.js';
import { enhanceBrDateTime } from '/public/includes/js/brDateTimeInput.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { bindPixLink, openPixLinkModal } from './accountsReceivable.pixLink.js';

// Datas em dd/mm/aaaa (o input nativo segue o idioma do navegador)
const BR_DATE_FIELDS = [
  'arIssueDate',
  'arDueDate',
  'arPaymentDate',
  'receive_emissao',
  'receive_vencimento',
  'receive_data_hora',
  'arBatchDueDate',
];

async function initializeAccountsReceivable() {
  Modal.setup();

  BR_DATE_FIELDS.forEach((id) => {
    const input = document.getElementById(id);
    if (input) enhanceBrDateTime(input);
  });

  try {
    await Promise.all([
      initCashCategorySelects(),
      initCashDocumentTypeSelects(),
      initBankAccountSelects(),
    ]);
  } catch (error) {
    console.error(
      '[accountsReceivable.init] Erro ao carregar opções do caixa:',
      error
    );
  }

  bindChartAccountPickers();

  const customerSearchInput = $('#arCustomerSearch');

  function openCustomerSearch() {
    openCustomersModalSearch({
      apiBase: window.API_BASE || window.apiBase || window.location.origin,
      onPick(customer) {
        const customerIdInput = $('#arCustomerId');
        const selectedCustomerInput = $('#arCustomerSearch');

        if (!customerIdInput || !selectedCustomerInput) {
          console.error(
            '[accountsReceivable.init] Campos do cliente não encontrados.'
          );
          return;
        }

        customerIdInput.value =
          customer.id ??
          customer.customer_id ??
          '';

        selectedCustomerInput.value =
          customer.trade_name ??
          customer.fantasy_name ??
          customer.name ??
          customer.legal_name ??
          customer.corporate_name ??
          customer.full_name ??
          '';

        customerIdInput.dispatchEvent(
          new Event('change', { bubbles: true })
        );

        selectedCustomerInput.dispatchEvent(
          new Event('change', { bubbles: true })
        );
      },
    });
  }

  customerSearchInput?.addEventListener('click', openCustomerSearch);
  customerSearchInput?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    openCustomerSearch();
  });

  bindAttachments();
  bindCustomerLink();
  bindForm(loadAccounts);
  bindReceiveModal(loadAccounts);
  bindBatchEdit(() => loadAccounts());
  bindPixLink({ reload: () => loadAccounts() });
  bindFilters();

  $('#btnSyncAsaas')?.addEventListener(
    'click',
    syncWithAsaas
  );

  $('#btnExportExcel')?.addEventListener(
    'click',
    exportExcel
  );

  $('#btnExportPdf')?.addEventListener(
    'click',
    exportPdf
  );

  createSortableTable({
    table: document.querySelector('.table'),

    // Usa data + hora internamente
    defaultColumn: 'created_at',
    defaultDirection: 'desc',

    allowedColumns: [
      'id',
      'customer_id',
      'customer_name',
      'account_bank',
      'document_type_name',
      'invoice_number',
      'issue_date',
      'created_at',
      'due_date',
      'status',
      'total',
      'received',
      'balance',
    ],

    onSort({ column, direction }) {
      return loadAccounts({
        page: 1,
        orderBy: column,
        orderDirection: direction,
      });
    },
  });

  // botão direito / duplo clique na linha (as ações ficam nos botões escondidos da linha)
  const clickHidden = (tr, act) => tr.querySelector(`.row-actions-cell [data-act="${act}"]`)?.click();
  const has = (tr, act) => !!tr.querySelector(`.row-actions-cell [data-act="${act}"]`);
  bindRowContextMenu($('#tableBody'), {
    rowSelector: 'tr[data-id]',
    onDoubleClick: (tr) => clickHidden(tr, 'edit'),
    getItems: (tr) => [
      { label: 'Editar', icon: 'edit', onSelect: () => clickHidden(tr, 'edit') },
      has(tr, 'receive') ? { label: 'Receber', icon: 'payment', onSelect: () => clickHidden(tr, 'receive') } : null,
      has(tr, 'receive') ? { label: 'Vincular PIX recebido…', icon: 'link', onSelect: () => openPixLinkModal(tr.dataset.id) } : null,
      has(tr, 'boleto') ? { label: 'Abrir boleto', icon: 'document', onSelect: () => clickHidden(tr, 'boleto') } : null,
      has(tr, 'cancel-boleto') ? { label: 'Cancelar boleto', icon: 'cancel', danger: true, onSelect: () => clickHidden(tr, 'cancel-boleto') } : null,
    ],
  });

  loadAccounts();
}

if (document.readyState === 'loading') {
  document.addEventListener(
    'DOMContentLoaded',
    initializeAccountsReceivable,
    { once: true }
  );
} else {
  initializeAccountsReceivable();
}
