// ╔══════════════════════════════════════════════════════════════════════╗
// ║ supplierReturns.init.js — Ponto de entrada do módulo                 ║
// ║ CONSART ERP | Devolução ao Fornecedor                                ║
// ║ Único script carregado pelo supplierReturns.html                     ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { bindModal } from '/public/includes/js/listPage.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { bindImportedItemsForm } from './supplierReturns.form.js';
import { bindSupplierReturnActions, loadReturns } from './supplierReturns.actions.js';

// Nova devolução em modal (modals.css) + ações da linha no botão direito
function bindNewReturnModal() {
  const modal = document.getElementById('modalNovaDevolucao');
  if (!modal) return;
  const ctl = bindModal(modal, { closeButtons: [document.getElementById('btnCloseNewReturn'), document.getElementById('btnCancelNewReturn')] });
  document.getElementById('btnNewReturn')?.addEventListener('click', () => ctl.open(document.getElementById('xmlFile')));
  document.addEventListener('supplier-return:created', () => ctl.close());
}

const ROW_MENU = [
  ['.btn-emit', 'Emitir NF-e de devolução', 'document'],
  ['.btn-sync', 'Atualizar situação da NF-e', 'sync'],
  ['.btn-danfe', 'Baixar DANFE', 'document'],
  ['.btn-xml', 'Baixar XML', 'xml'],
  ['.btn-delete', 'Excluir', 'delete'],
];

function bindRowMenu() {
  const tbody = document.getElementById('returnsBody');
  if (!tbody) return;
  bindRowContextMenu(tbody, {
    rowSelector: 'tr[data-id]',
    onDoubleClick: (tr) => { const b = tr.querySelector('.btn-danfe:not([disabled])') || tr.querySelector('.btn-emit:not([disabled])'); b?.click(); },
    getItems: (tr) => ROW_MENU
      .map(([sel, label, icon]) => [tr.querySelector(sel), label, icon])
      .filter(([btn]) => btn && !btn.disabled)
      .map(([btn, label, icon]) => ({ label, icon, danger: icon === 'delete', onSelect: () => btn.click() })),
  });
}

async function init() {
  bindImportedItemsForm();
  bindSupplierReturnActions();
  bindNewReturnModal();
  bindRowMenu();
  await loadReturns();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
else init();
