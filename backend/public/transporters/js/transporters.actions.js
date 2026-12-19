// ╔══════════════════════════════════════════════════════════════════════╗
// ║ transporters.actions.js — Ações e fluxo do módulo Transportadoras   ║
// ║ CONSART ERP                                                         ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { getPageElements } from './transporters.config.js';
import { state, resetEditing, resetPagination } from './transporters.state.js';
import {
  consultPublicCnpj,
  createTransporter,
  listTransporterAttachments,
  listTransporters,
  removeTransporter,
  removeTransporterAttachment,
  resolveIbgeCity,
  updateTransporter,
  uploadTransporterAttachment
} from './transporters.api.js';
import { applyCnpjLookupData, clearTransporterForm, fillTransporterForm, getTransporterFormData } from './transporters.form.js';
import {
  closeTransporterModal,
  getModalElements,
  openTransporterModal,
  setAttachmentsEnabled,
  setTransporterModalLoading,
  setTransporterModalMode,
  showAttachmentsAlert,
  showCnpjLookupStatus,
  showTransporterModalError
} from './transporters.modal.js';
import { renderAttachments } from './transporters.render.js';
import { asArray, escapeHtml, normalizeState, onlyDigits } from './transporters.utils.js';
import { askConfirm, notify } from '/public/includes/js/listPage.js';
import { validateTransporter } from './transporters.validation.js';

let lastCnpjLookup = '';
let activeCnpjLookupToken = 0;

function resetCnpjLookupControl() {
  lastCnpjLookup = '';
  activeCnpjLookupToken += 1;
  showCnpjLookupStatus('');
}

function extractResolvedIbgeCode(payload) {
  const root = payload?.data ?? payload;

  if (Array.isArray(root) && root[0]) {
    const item = root[0];
    return item.ibgeCode ?? item.ibge_code ?? item.codigo_ibge ?? item.codigo ?? item.city_ibge_code ?? item.ibge_city_code ?? '';
  }

  if (root && typeof root === 'object') {
    return root.ibgeCode ?? root.ibge_code ?? root.codigo_ibge ?? root.codigo ?? root.city_ibge_code ?? root.ibge_city_code ?? '';
  }

  return '';
}

export async function lookupCnpjAndFill(cnpjValue) {
  const cnpj = onlyDigits(cnpjValue);
  if (cnpj.length !== 14) return;

  if (cnpj === lastCnpjLookup) return;

  const token = ++activeCnpjLookupToken;
  showCnpjLookupStatus('Consultando CNPJ...', 'loading');

  try {
    const response = await consultPublicCnpj(cnpj);
    if (token !== activeCnpjLookupToken) return;

    const d = response?.dados || response?.data || response || {};
    const est = d?.estabelecimento || {};
    const cidade = est?.cidade || {};
    const estado = est?.estado || {};
    const uf = normalizeState(estado?.sigla || est?.uf || d?.uf || '');
    const city = String(cidade?.nome || est?.cidade_nome || d?.municipio || d?.cidade || '').trim();

    let resolvedIbgeCode = '';
    if (uf && city) {
      const ibgeResponse = await resolveIbgeCity(uf, city);
      if (token !== activeCnpjLookupToken) return;
      resolvedIbgeCode = extractResolvedIbgeCode(ibgeResponse);
    }

    applyCnpjLookupData(response, resolvedIbgeCode);
    lastCnpjLookup = cnpj;
    showCnpjLookupStatus('Dados importados automaticamente pelo CNPJ.', 'success');
  } catch (error) {
    if (token !== activeCnpjLookupToken) return;

    lastCnpjLookup = '';
    console.error('[transporters.lookupCnpjAndFill]', error);
    showCnpjLookupStatus(
      error?.message || 'Não foi possível consultar este CNPJ.',
      'error'
    );
  }
}

export async function loadTransporters() {
  state.loading = true;
  try {
    const response = await listTransporters();
    state.rows = asArray(response);
    applyFilters();
  } finally {
    state.loading = false;
  }
}

export function applyFilters() {
  // Busca/UF/Situação/ordenação/paginação ficam no listPage (transporters.init.js)
  state.list?.setRows(state.rows);
  state.list?.refresh();
}

export function openCreateModal() {
  resetEditing();
  resetCnpjLookupControl();
  clearTransporterForm();
  setTransporterModalMode('create');
  showTransporterModalError('');
  renderAttachments([]);
  setAttachmentsEnabled(false);
  openTransporterModal();
}

export async function openEditModal(row) {
  resetCnpjLookupControl();
  state.editingId = Number(row.transporter_id || 0) || null;
  fillTransporterForm(row);
  setTransporterModalMode('edit', state.editingId);
  showTransporterModalError('');
  setAttachmentsEnabled(Boolean(state.editingId));
  openTransporterModal();
  await loadAttachments();
}

export async function saveTransporter() {
  try {
    setTransporterModalLoading(true);
    showTransporterModalError('');

    const payload = getTransporterFormData();
    validateTransporter(payload);

    if (state.editingId) {
      await updateTransporter(state.editingId, payload);
    } else {
      await createTransporter(payload);
    }

    closeTransporterModal();
    resetEditing();
    await loadTransporters();
  } catch (error) {
    console.error('[transporters.saveTransporter]', error);
    showTransporterModalError(error.message || 'Erro ao salvar a transportadora.');
  } finally {
    setTransporterModalLoading(false);
  }
}

export async function deleteTransporter(id) {
  const row = state.rows.find((item) => Number(item.transporter_id) === Number(id));
  const name = row?.trade_name || row?.legal_name || `#${id}`;
  const confirmed = await askConfirm(`Excluir a transportadora <strong>"${escapeHtml(name)}"</strong>?`, 'Excluir transportadora', 'Excluir');
  if (!confirmed) return;
  try {
    await removeTransporter(id);
    await loadTransporters();
  } catch (error) {
    await notify(escapeHtml(error.message || 'Não foi possível excluir a transportadora.'), 'error');
  }
}


export async function loadAttachments() {
  if (!state.editingId) {
    state.attachments = [];
    renderAttachments([]);
    setAttachmentsEnabled(false);
    return;
  }

  try {
    showAttachmentsAlert('');
    setAttachmentsEnabled(true);
    const response = await listTransporterAttachments(state.editingId);
    state.attachments = asArray(response);
    renderAttachments(state.attachments);
  } catch (error) {
    console.error('[transporters.loadAttachments]', error);
    state.attachments = [];
    renderAttachments([]);
    showAttachmentsAlert(error.message || 'Erro ao carregar os anexos.', 'error');
  }
}

export async function uploadAttachments(files = []) {
  if (!state.editingId) {
    showAttachmentsAlert('Salve a transportadora primeiro para enviar anexos.', 'warning');
    return;
  }

  const list = Array.from(files || []);
  if (!list.length) return;

  const els = getModalElements();

  try {
    els.selectAttachmentBtn.disabled = true;
    showAttachmentsAlert('Enviando anexos...', 'info');

    for (const file of list) {
      await uploadTransporterAttachment(state.editingId, file);
    }

    els.attachmentInput.value = '';
    showAttachmentsAlert('Anexo enviado com sucesso.', 'success');
    await loadAttachments();
  } catch (error) {
    console.error('[transporters.uploadAttachments]', error);
    showAttachmentsAlert(error.message || 'Erro ao enviar o anexo.', 'error');
  } finally {
    els.selectAttachmentBtn.disabled = false;
  }
}

export async function deleteAttachment(attachmentId) {
  if (!state.editingId || !attachmentId) return;

  const confirmed = await askConfirm('Excluir este anexo?', 'Excluir anexo', 'Excluir');
  if (!confirmed) return;

  try {
    showAttachmentsAlert('');
    await removeTransporterAttachment(state.editingId, attachmentId);
    await loadAttachments();
  } catch (error) {
    console.error('[transporters.deleteAttachment]', error);
    showAttachmentsAlert(error.message || 'Erro ao excluir o anexo.', 'error');
  }
}

export function handleLoadError(error) {
  console.error('[transporters.loadTransporters]', error);
  state.list?.renderError(error.message || 'Erro ao carregar as transportadoras.');
}
