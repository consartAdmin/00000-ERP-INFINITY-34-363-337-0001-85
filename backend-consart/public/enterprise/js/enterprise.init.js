// ╔══════════════════════════════════════════════════════════════════════╗
// ║ enterprise.init.js                                                  ║
// ║ Inicialização do módulo Empresas                                    ║
// ║ ÚNICO arquivo JS importado diretamente pelo enterprise.html         ║
// ╚══════════════════════════════════════════════════════════════════════╝

import {
  editEnterpriseById,
  loadEnterprises,
  newEnterprise,
  removeCurrentEnterpriseLogo,
  saveEnterpriseEdition,
  uploadSelectedEnterpriseLogo,
} from './enterprise.actions.js';
import { SELECTORS } from './enterprise.config.js';
import { bindEnterpriseFormMasks, getEnterpriseFormElement, updateEnterpriseLogoSizePreview } from './enterprise.form.js';
import { setupEnterpriseModal } from './enterprise.modal.js';
import { $ } from './enterprise.utils.js';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';

function bindListEvents() {
  $(SELECTORS.btnNewEnterprise)?.addEventListener('click', newEnterprise);

  // busca ao digitar (350 ms) ou Enter; Situação filtra ao trocar
  let searchTimer = null;
  $(SELECTORS.searchInput)?.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadEnterprises, 350);
  });
  $(SELECTORS.searchInput)?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    clearTimeout(searchTimer);
    loadEnterprises();
  });

  $(SELECTORS.filterActive)?.addEventListener('change', loadEnterprises);

  // sem coluna Ações: duplo clique ou botão direito → Editar
  const tbody = $(SELECTORS.tableBody);
  if (tbody) {
    bindRowContextMenu(tbody, {
      rowSelector: 'tr[data-enterprise-id]',
      onDoubleClick: (tr) => editEnterpriseById(tr.dataset.enterpriseId),
      getItems: (tr) => [
        { label: 'Editar', icon: 'edit', onSelect: () => editEnterpriseById(tr.dataset.enterpriseId) },
      ],
    });
  }
}

function bindFormEvents() {
  $(SELECTORS.logo_pdf_size)?.addEventListener('input', updateEnterpriseLogoSizePreview);

  $(SELECTORS.btnSelectEnterpriseLogo)?.addEventListener('click', () => {
    $(SELECTORS.enterpriseLogoFile)?.click();
  });

  $(SELECTORS.enterpriseLogoFile)?.addEventListener('change', async (event) => {
    const file = event.currentTarget?.files?.[0];
    if (!file) return;

    try {
      await uploadSelectedEnterpriseLogo(file);
    } catch {
      // A ação já apresenta a mensagem adequada ao usuário.
    }
  });

  $(SELECTORS.btnRemoveEnterpriseLogo)?.addEventListener('click', async () => {
    const confirmed = await showCenterModal({
      variant: 'warning',
      title: 'Remover logo',
      message: 'Deseja remover a logo atual desta empresa?',
      okText: 'Sim, remover',
      closeText: 'Cancelar',
    });
    if (confirmed !== true) return;

    try {
      await removeCurrentEnterpriseLogo();
    } catch {
      // A ação já apresenta a mensagem adequada ao usuário.
    }
  });

  getEnterpriseFormElement()?.addEventListener('submit', async (event) => {
    event.preventDefault();

    try {
      await saveEnterpriseEdition();
    } catch {
      // A ação já apresenta a mensagem adequada ao usuário.
    }
  });

  bindEnterpriseFormMasks();
}

async function bootstrapEnterpriseModule() {
  setupEnterpriseModal();
  bindListEvents();
  bindFormEvents();
  await loadEnterprises();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrapEnterpriseModule, { once: true });
} else {
  bootstrapEnterpriseModule();
}
