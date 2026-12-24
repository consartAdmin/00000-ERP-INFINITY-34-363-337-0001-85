// ╔══════════════════════════════════════════════════════════════════════╗
// ║ transporters.init.js — Entry point do módulo Transportadoras        ║
// ║ CONSART ERP                                                         ║
// ║ HTML importa somente este arquivo do módulo.                        ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';
import { createListPage, dash, escHtml as esc, normText, statusPill } from '/public/includes/js/listPage.js';
import { state } from './transporters.state.js';
import { formatPhone } from './transporters.utils.js';
import { displayCpfCnpj } from '/public/includes/js/documentMask.js';

import { getPageElements } from './transporters.config.js';
import { bindTransporterFormMasks } from './transporters.form.js';
import { bindTransporterModal, ensureTransporterModal } from './transporters.modal.js';
import {
  applyFilters,
  deleteAttachment,
  deleteTransporter,
  handleLoadError,
  loadTransporters,
  lookupCnpjAndFill,
  openCreateModal,
  openEditModal,
  uploadAttachments,
  saveTransporter
} from './transporters.actions.js';

function bindPageEvents() {
  const els = getPageElements();

  els.btnSearch?.addEventListener('click', applyFilters);
  els.btnRefresh?.addEventListener('click', () => loadTransporters().catch(handleLoadError));
  els.btnNew?.addEventListener('click', openCreateModal);
  els.searchStatus?.addEventListener('change', applyFilters);
  els.searchState?.addEventListener('change', applyFilters);

  const line2 = (v) => (v ? `<div class="muted" style="font-size:.75rem;">${esc(v)}</div>` : '');
  state.list = createListPage({
    table: document.getElementById('transportersTable'), tbody: els.bodyTable, info: els.apTableInfo,
    pageInfo: els.pageInfo, prev: els.btnPrevious, next: els.btnNext, pageSize: els.pageSize, search: els.searchInput,
    cols: 8, rowKey: 'transporter_id', orderBy: 'legal_name', numeric: ['transporter_id'],
    emptyText: 'Nenhuma transportadora encontrada.',
    searchFields: ['legal_name', 'trade_name', 'tax_id', 'cpf', 'city', 'contact_name', 'phone_number', 'mobile_number', 'notes'],
    filter: (r) => {
      const uf = els.searchState?.value || '';
      const st = els.searchStatus?.value || '';
      return (!uf || String(r.state || '').toUpperCase() === uf) && (!st || String(Boolean(r.is_active)) === st);
    },
    sortValue: (r, col) => (col === 'tax_id' ? normText(r.tax_id || r.cpf) : undefined),
    renderRow: (t) => `
      <tr data-id="${esc(t.transporter_id)}" style="white-space:nowrap;" title="Duplo clique para editar · botão direito para mais ações">
        <td>${esc(t.transporter_id)}</td>
        <td class="td-left"><strong>${esc(t.legal_name || t.trade_name || '')}</strong>${t.trade_name && t.trade_name !== t.legal_name ? line2(t.trade_name) : ''}</td>
        <td>${t.tax_id || t.cpf ? esc(displayCpfCnpj(t.tax_id || t.cpf)) : dash}</td>
        <td>${t.state_registration ? esc(t.state_registration) : dash}</td>
        <td class="td-left">${t.city ? esc(t.city) + (t.state ? ` / ${esc(t.state)}` : '') : dash}</td>
        <td class="td-left">${t.contact_name ? esc(t.contact_name) : dash}</td>
        <td>${t.phone_number ? esc(formatPhone(t.phone_number)) : dash}${t.mobile_number ? line2(formatPhone(t.mobile_number)) : ''}</td>
        <td>${statusPill(Boolean(t.is_active))}</td>
      </tr>`,
    onDoubleClick: (row) => openEditModal(row),
    getItems: (row) => [
      { label: 'Editar', icon: 'edit', onSelect: () => openEditModal(row) },
      { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => deleteTransporter(row.transporter_id) },
    ],
  });
}

async function bootstrap() {
  ensureTransporterModal();
  bindTransporterFormMasks({ onCnpjComplete: lookupCnpjAndFill });
  bindTransporterModal({
    onSave: saveTransporter,
    onUploadAttachments: uploadAttachments,
    onDeleteAttachment: deleteAttachment
  });
  bindPageEvents();

  try {
    await loadTransporters();
  } catch (error) {
    handleLoadError(error);
  }
}

bootstrap();
