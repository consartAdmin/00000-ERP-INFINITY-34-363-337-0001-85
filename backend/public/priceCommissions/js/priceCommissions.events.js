// ╔══════════════════════════════════════════════════════════════════════╗
// ║ priceCommissions.events.js — Eventos do módulo | CONSART ERP        ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { dom } from './priceCommissions.config.js';
import {
  changePageSize,
  clearAndSearchPriceCommissions,
  duplicatePriceCommission,
  editPriceCommission,
  goToPage,
  newPriceCommission,
  removeCurrentPriceCommission,
  removePriceCommission,
  savePriceCommission,
  searchPriceCommissions
} from './priceCommissions.actions.js';
import { exportPriceCommissions } from './priceCommissions.export.js';
import { syncCommissionTypeFields } from './priceCommissions.form.js';
import { showToast } from './priceCommissions.utils.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';

let eventsBound = false;

export function runAsync(action) {
  Promise.resolve()
    .then(action)
    .catch((error) => {
      console.error('[priceCommissions]', error);
      showToast(error.message || 'Não foi possível concluir a operação.');
    });
}

export function bindPriceCommissionEvents() {
  if (eventsBound) return;
  eventsBound = true;

  const search = () => runAsync(() => searchPriceCommissions({ resetOffset: true }));

  // busca ao digitar (350 ms) ou Enter; selects e "Vigente em" filtram ao trocar (sem Aplicar)
  let searchTimer = null;
  dom.fQ.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(search, 350);
  });
  dom.fQ.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); clearTimeout(searchTimer); search(); }
  });
  [dom.fPrice, dom.fSeller, dom.fActive, dom.fDate].forEach((select) => select.addEventListener('change', search));

  dom.btnClear.addEventListener('click', () => runAsync(clearAndSearchPriceCommissions));
  dom.btnNew.addEventListener('click', newPriceCommission);
  dom.btnExportPdf.addEventListener('click', () => runAsync(() => exportPriceCommissions('pdf', dom.btnExportPdf)));
  dom.btnExportExcel.addEventListener('click', () => runAsync(() => exportPriceCommissions('xlsx', dom.btnExportExcel)));

  dom.btnPrevious.addEventListener('click', () => runAsync(() => goToPage(-1)));
  dom.btnNext.addEventListener('click', () => runAsync(() => goToPage(1)));
  dom.pageSize.addEventListener('change', () => runAsync(() => changePageSize(dom.pageSize.value)));

  dom.commission_type.addEventListener('change', syncCommissionTypeFields);

  dom.form.addEventListener('submit', (event) => {
    event.preventDefault();
    runAsync(() => savePriceCommission(event));
  });

  dom.btnDelete.addEventListener('click', () => runAsync(removeCurrentPriceCommission));

  // Sem coluna Ações: duplo clique edita; botão direito = Editar, Duplicar, Excluir
  bindRowContextMenu(dom.tbody, {
    rowSelector: 'tr[data-id]',
    onDoubleClick: (tr) => editPriceCommission(Number(tr.dataset.id)),
    getItems: (tr) => {
      const id = Number(tr.dataset.id);
      return [
        { label: 'Editar', icon: 'edit', onSelect: () => editPriceCommission(id) },
        { label: 'Duplicar (nova vigência)', icon: 'copy', onSelect: () => duplicatePriceCommission(id) },
        { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => runAsync(() => removePriceCommission(id)) },
      ];
    },
  });
}
