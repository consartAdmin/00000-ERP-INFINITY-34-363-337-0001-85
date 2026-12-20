// ╔══════════════════════════════════════════════════════════════════════╗
// ║ accessProfiles.init.js                                              ║
// ║ Inicialização do Cadastro de Perfis                                 ║
// ║ ÚNICO arquivo JS importado diretamente pelo accessProfiles.html     ║
// ╚══════════════════════════════════════════════════════════════════════╝

import {
  loadProfiles,
  openEditProfile,
  openNewProfile,
  removeProfile,
  saveProfile,
  sortRows,
  sortState,
} from './accessProfiles.actions.js';
import { renderTable } from './accessProfiles.render.js';
import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { SELECTORS } from './accessProfiles.config.js';
import { handleFlagChange, syncCodeFromName } from './accessProfiles.form.js';
import { setupAccessProfileModal } from './accessProfiles.modal.js';
import { $ } from './accessProfiles.utils.js';


function bindListEvents() {
  // busca ao digitar (350 ms) e Situação ao trocar — sem botão Filtrar
  let timer = null;
  $(SELECTORS.searchInput)?.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(loadProfiles, 350);
  });
  $(SELECTORS.filterActive)?.addEventListener('change', loadProfiles);
  $(SELECTORS.btnNew)?.addEventListener('click', openNewProfile);

  createSortableTable({
    table: $(SELECTORS.table),
    defaultColumn: sortState.column,
    defaultDirection: sortState.direction,
    onSort: ({ column, direction }) => {
      sortState.column = column;
      sortState.direction = direction;
      renderTable(sortRows());
    },
  });

  // sem coluna Ações: botão direito + duplo clique
  bindRowContextMenu($(SELECTORS.tableBody), {
    rowSelector: 'tr[data-id]',
    onDoubleClick: (tr) => openEditProfile(tr.dataset.id),
    getItems: (tr) => [
      { label: 'Editar', icon: 'edit', onSelect: () => openEditProfile(tr.dataset.id) },
      tr.dataset.system ? null : { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => removeProfile(tr.dataset.id) },
    ],
  });
}

function bindFormEvents() {
  $(SELECTORS.name)?.addEventListener('input', syncCodeFromName);

  $(SELECTORS.form)?.addEventListener('change', (event) => {
    if (event.target.matches('[data-apf-flag]')) handleFlagChange(event.target);
  });

  $(SELECTORS.form)?.addEventListener('submit', (event) => {
    event.preventDefault();
    saveProfile();
  });
}

async function bootstrapAccessProfilesModule() {
  setupAccessProfileModal();
  bindListEvents();
  bindFormEvents();
  await loadProfiles();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrapAccessProfilesModule, { once: true });
} else {
  bootstrapAccessProfilesModule();
}
