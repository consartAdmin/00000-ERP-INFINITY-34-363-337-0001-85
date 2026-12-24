// ╔══════════════════════════════════════════════════════════════════════╗
// ║ usersProfile.init.js                                                ║
// ║ Inicialização do módulo Perfis de Usuários                          ║
// ║ ÚNICO arquivo JS importado diretamente pelo usersProfile.html       ║
// ╚══════════════════════════════════════════════════════════════════════╝

import {
  applyBulkProfile,
  changeModuleFlag,
  changeModuleProfile,
  loadProfilesCatalog,
  loadUsers,
  openProfilesForUser,
  saveProfiles,
} from './usersProfile.actions.js';
import { SELECTORS } from './usersProfile.config.js';
import { setupUsersProfileModal } from './usersProfile.modal.js';
import { applyModuleFilter, renderUsersTable, usersSort } from './usersProfile.render.js';
import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { $, showMessage } from './usersProfile.utils.js';


function bindListEvents() {
  // busca ao digitar (350 ms) e Situação ao trocar — sem botão Filtrar
  let timer = null;
  $(SELECTORS.searchInput)?.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(loadUsers, 350);
  });
  $(SELECTORS.filterActive)?.addEventListener('change', loadUsers);

  createSortableTable({
    table: $(SELECTORS.usersTable),
    defaultColumn: usersSort.column,
    defaultDirection: usersSort.direction,
    onSort: ({ column, direction }) => {
      usersSort.column = column;
      usersSort.direction = direction;
      renderUsersTable();
    },
  });

  // sem coluna Ações: botão direito + duplo clique abrem os perfis do usuário
  bindRowContextMenu($(SELECTORS.usersTableBody), {
    rowSelector: 'tr[data-user-id]',
    onDoubleClick: (tr) => openProfilesForUser(tr.dataset.userId),
    getItems: (tr) => [
      { label: 'Definir perfis por módulo', icon: 'edit', onSelect: () => openProfilesForUser(tr.dataset.userId) },
    ],
  });
}

function bindModalEvents() {
  const tbody = $(SELECTORS.modulesTableBody);

  tbody?.addEventListener('change', (event) => {
    const target = event.target;
    const moduloId = target?.dataset?.moduloRow;
    if (!moduloId) return;

    if (target.matches('[data-up-profile]')) {
      changeModuleProfile(moduloId, target.value);
      return;
    }

    if (target.matches('[data-up-flag]')) {
      changeModuleFlag(moduloId, target.dataset.upFlag, target.checked);
    }
  });

  $(SELECTORS.moduleSearch)?.addEventListener('input', applyModuleFilter);
  $(SELECTORS.moduleCompany)?.addEventListener('change', applyModuleFilter);
  $(SELECTORS.btnApplyBulk)?.addEventListener('click', applyBulkProfile);

  $(SELECTORS.form)?.addEventListener('submit', (event) => {
    event.preventDefault();
    saveProfiles();
  });
}

async function bootstrapUsersProfileModule() {
  setupUsersProfileModal();
  bindListEvents();
  bindModalEvents();

  try {
    await loadProfilesCatalog();
  } catch (error) {
    console.error('[usersProfile] Erro ao carregar catálogo de perfis:', error);
    showMessage(error.message || 'Erro ao carregar catálogo de perfis.', 'error');
  }

  await loadUsers();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrapUsersProfileModule, { once: true });
} else {
  bootstrapUsersProfileModule();
}
