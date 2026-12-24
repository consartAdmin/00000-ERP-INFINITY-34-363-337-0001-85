// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: fiscalProfile.init.js                                         ║
// ║ MODULE: Fiscal Profile — Initialization (padrão Consart)            ║
// ║ Lista via listPage.js (busca ao digitar, ordenação, botão direito); ║
// ║ formulário no modal #painel-form (modals.css).                      ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { createListPage } from '/public/includes/js/listPage.js';
import {
  editProfile, loadProfiles, newProfile, removeProfile, returnToList, submitProfile,
} from './fiscalProfile.actions.js';
import { resetForm } from './fiscalProfile.form.js';
import { renderProfileRow } from './fiscalProfile.render.js';
import { dom, state } from './fiscalProfile.state.js';

function init() {
  state.list = createListPage({
    table: document.getElementById('profilesTable'), tbody: dom.tableBody, info: dom.tableInfo,
    pageInfo: dom.pageInfo, prev: dom.previousButton, next: dom.nextButton, pageSize: dom.pageSizeSelect,
    search: dom.searchInput, cols: 7, rowKey: 'fiscal_profile_id', orderBy: 'profile_name',
    numeric: ['fiscal_profile_id', 'origin_code'], emptyText: 'Nenhum perfil fiscal encontrado.',
    searchFields: ['profile_name', 'description', 'icms_cst', 'cfop_entry', 'cfop_exit'],
    filter: (p) => {
      const v = dom.activeFilter?.value ?? '';
      return !v || String(p.is_active !== false) === v;
    },
    renderRow: renderProfileRow,
    onDoubleClick: (p) => editProfile(p),
    getItems: (p) => [
      { label: 'Editar', icon: 'edit', onSelect: () => editProfile(p) },
      ...(p.is_active !== false ? [{ label: 'Desativar', icon: 'pause', danger: true, onSelect: () => removeProfile(p) }] : []),
    ],
  });

  dom.activeFilter?.addEventListener('change', () => state.list.refresh());
  dom.newButton?.addEventListener('click', newProfile);
  [dom.backToListButton, dom.closeButton, dom.formPage?.querySelector('.modal__backdrop')]
    .forEach((el) => el?.addEventListener('click', returnToList));
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !dom.formPage?.classList.contains('is-open')) return;
    if (document.querySelector('.center-modal-layer:not(.is-leaving)')) return;
    returnToList();
  });
  dom.form?.addEventListener('submit', submitProfile);

  resetForm();
  loadProfiles();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
else init();
