// ╔══════════════════════════════════════════════════════════════════════╗
// ║ invoicesIssued.init.js — Bootstrap único do módulo                 ║
// ║ CONSART ERP                                                         ║
// ╚══════════════════════════════════════════════════════════════════════╝

import '/public/includes/js/core.js';

import './invoicesIssued.form.js';

import { loadNfeStatusOptions } from './invoicesIssued.form.js';
import { initInvoicesIssuedActions } from './invoicesIssued.actions.js?v=20261219-consart-1';
import { initImportLegacy } from './invoicesIssued.import.js?v=20261219-consart-2';
import { getQueryParams } from './invoicesIssued.form.js';
import { initAccountingPack } from '/public/includes/js/accountingPack.js';

async function initInvoicesIssued() {
  try {
    await loadNfeStatusOptions();
  } catch (error) {
    console.error('[invoicesIssued.statusMap]', error);
  }

  await initInvoicesIssuedActions();

  // Botão Importar notas: só com a funcionalidade INVOICES_ISSUED_LEGACY_IMPORT = ON
  await initImportLegacy();

  // Enviar à contabilidade: todas as notas do filtro (sem paginação)
  initAccountingPack({
    buttonId: 'btnAccounting',
    endpoint: '/api/invoices-issued/contabilidade',
    getFilters: () => {
      const params = new URLSearchParams(getQueryParams());
      params.delete('limit');
      params.delete('offset');
      return Object.fromEntries(params);
    },
  });
}

if (document.readyState === 'loading') {
  document.addEventListener(
    'DOMContentLoaded',
    () => {
      initInvoicesIssued().catch((error) => {
        console.error('[invoicesIssued.init]', error);
      });
    },
    { once: true },
  );
} else {
  initInvoicesIssued().catch((error) => {
    console.error('[invoicesIssued.init]', error);
  });
}
