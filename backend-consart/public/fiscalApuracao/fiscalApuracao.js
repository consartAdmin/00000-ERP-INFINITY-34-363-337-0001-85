// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: fiscalApuracao.js                                              ║
// ║ MODULE: FISCAL APURACAO                                              ║
// ║ CONSART ERP                                                          ║
// ║ FRONTEND LOGIC                                                       ║
// ║ UPDATE: XML + split Entrada/Saída + exportação PDF/EXCEL            ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { Modal } from '/public/includes/js/modal.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { notify, askConfirm } from '/public/includes/js/listPage.js';

const API_BASE = `${window.location.origin}/api`;

const XML_IMPORT_MODES = {
  AUTO: 'AUTO',
  ENTRADA: 'ENTRADA',
  SAIDA: 'SAIDA'
};

const state = {
  selectedApuracaoId: null,
  selectedStatus: '',
  apuracoes: [],
  sort: { column: 'reference', direction: 'desc' },
  currentDocumentsEntrada: [],
  currentDocumentsSaida: []
};

const dom = {
  dateFromInput: document.getElementById('dateFromInput'),
  dateToInput: document.getElementById('dateToInput'),
  regimeTypeSelect: document.getElementById('regimeTypeSelect'),

  btnCreateApuracao: document.getElementById('btnCreateApuracao'),
  btnImportXml: document.getElementById('btnImportXml'),
  btnRebuildSummary: document.getElementById('btnRebuildSummary'),
  btnCloseApuracao: document.getElementById('btnCloseApuracao'),
  btnReopenApuracao: document.getElementById('btnReopenApuracao'),
  btnDeleteApuracao: document.getElementById('btnDeleteApuracao'),
  btnExportDocsPdf: document.getElementById('btnExportDocsPdf'),
  btnExportDocsExcel: document.getElementById('btnExportDocsExcel'),

  xmlFilesInput: document.getElementById('xmlFilesInput'),
  xmlImportModeSelect: document.getElementById('xmlImportModeSelect'),
  xmlImportModeBadge: document.getElementById('xmlImportModeBadge'),

  feedbackBox: document.getElementById('feedbackBox'),

  tableApuracoes: document.getElementById('tableApuracoes'),
  tbodyApuracoes: document.getElementById('tbodyApuracoes'),
  apuracoesCount: document.getElementById('apuracoesCount'),
  badgeEntrada: document.getElementById('badgeEntrada'),
  badgeSaida: document.getElementById('badgeSaida'),
  badgeItems: document.getElementById('badgeItems'),
  badgeDivergences: document.getElementById('badgeDivergences'),
  tbodyDocumentsEntrada: document.getElementById('tbodyDocumentsEntrada'),
  tbodyDocumentsSaida: document.getElementById('tbodyDocumentsSaida'),
  tbodyItems: document.getElementById('tbodyItems'),
  tbodyReconciliation: document.getElementById('tbodyReconciliation'),

  cardIcmsDebit: document.getElementById('cardIcmsDebit'),
  cardIcmsCredit: document.getElementById('cardIcmsCredit'),
  cardIcmsSt: document.getElementById('cardIcmsSt'),
  cardPisPayable: document.getElementById('cardPisPayable'),
  cardCofinsPayable: document.getElementById('cardCofinsPayable'),
  cardIpiPayable: document.getElementById('cardIpiPayable'),
  cardFcp: document.getElementById('cardFcp'),

  cardIcmsDebitBase: document.getElementById('cardIcmsDebitBase'),
  cardIcmsCreditBase: document.getElementById('cardIcmsCreditBase'),
  cardIcmsStBase: document.getElementById('cardIcmsStBase'),
  cardPisBase: document.getElementById('cardPisBase'),
  cardCofinsBase: document.getElementById('cardCofinsBase'),
  cardIpiBase: document.getElementById('cardIpiBase'),
  cardFcpBase: document.getElementById('cardFcpBase'),

  detailApuracaoId: document.getElementById('detailApuracaoId'),
  detailStatus: document.getElementById('detailStatus'),
  detailPeriod: document.getElementById('detailPeriod'),
  detailRegime: document.getElementById('detailRegime'),
  detailIcmsDebit: document.getElementById('detailIcmsDebit'),
  detailIcmsCredit: document.getElementById('detailIcmsCredit'),
  detailIcmsSt: document.getElementById('detailIcmsSt'),
  detailIcmsPayable: document.getElementById('detailIcmsPayable'),
  detailPisDebit: document.getElementById('detailPisDebit'),
  detailPisCredit: document.getElementById('detailPisCredit'),
  detailCofinsDebit: document.getElementById('detailCofinsDebit'),
  detailCofinsCredit: document.getElementById('detailCofinsCredit'),
  detailIpiDebit: document.getElementById('detailIpiDebit'),
  detailIpiCredit: document.getElementById('detailIpiCredit'),
  detailFcpTotal: document.getElementById('detailFcpTotal'),
  detailGrossDocuments: document.getElementById('detailGrossDocuments')
};


/* ======================================================================
   HELPERS
   ====================================================================== */

function moneyBR(value) {
  return Number(value || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  });
}

function numberBR(value, digits = 4) {
  return Number(value || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  });
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function formatDateBR(dateValue) {
  if (!dateValue) return '-';

  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return String(dateValue);

  return date.toLocaleDateString('pt-BR');
}

function setFeedback(message, type = 'success') {
  notify(message, type === 'error' ? 'error' : 'success');
}

function clearFeedback() {}

function setSelectedApuracaoId(id) {
  const normalizedId = Number(id);

  if (!Number.isFinite(normalizedId) || normalizedId <= 0) {
    state.selectedApuracaoId = null;
    return;
  }

  state.selectedApuracaoId = normalizedId;
}

function markSelectedApuracaoRow(id) {
  const normalizedId = Number(id);

  dom.tbodyApuracoes
    ?.querySelectorAll('tr[data-apuracao-id]')
    .forEach(row => {
      const rowId = Number(row.dataset.apuracaoId);
      row.classList.toggle('is-selected', rowId === normalizedId);
    });
}

function setButtonLoading(button, loadingText, isLoading) {
  if (!button) return;

  button.disabled = isLoading;
  button.classList.toggle('is-loading', isLoading);
  button.setAttribute('aria-busy', isLoading ? 'true' : 'false');
}

function getCurrentFilters() {
  return {
    date_from: dom.dateFromInput?.value?.trim() || '',
    date_to: dom.dateToInput?.value?.trim() || '',
    regime_type: dom.regimeTypeSelect?.value || 'LUCRO_REAL'
  };
}

function validatePeriod() {
  const { date_from, date_to } = getCurrentFilters();

  if (!date_from || !date_to) {
    throw new Error('Informe a data inicial e a data final.');
  }

  if (date_from > date_to) {
    throw new Error('A data inicial não pode ser maior que a data final.');
  }

  return getCurrentFilters();
}

async function fetchJSON(url, options = {}) {
  const response = await fetch(url, {
    headers: {
      'Content-Type': 'application/json'
    },
    ...options
  });

  const text = await response.text();
  let data = null;

  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }

  if (!response.ok) {
    throw new Error(
      data?.details ||
      data?.error ||
      `HTTP ${response.status}`
    );
  }

  return data;
}

function statusBadge(status) {
  const s = String(status || '').toUpperCase();

  if (s === 'CLOSED') {
    return '<span class="fa-badge fa-badge--closed">Fechada</span>';
  }

  return '<span class="fa-badge fa-badge--open">Aberta</span>';
}

function severityBadge(severity) {
  const s = String(severity || 'MEDIUM').toUpperCase();
  const label = { HIGH: 'Alta', LOW: 'Baixa' }[s] || 'Média';
  const cls = { HIGH: 'high', LOW: 'low' }[s] || 'medium';

  return `<span class="fa-badge fa-badge--${cls}">${label}</span>`;
}

function toNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function resolveSummaryNumber(summary, keys = [], fallback = 0) {
  for (const key of keys) {
    if (summary && summary[key] != null && summary[key] !== '') {
      return toNumber(summary[key], fallback);
    }
  }
  return fallback;
}

function setBaseLine(element, value) {
  if (!element) return;
  element.textContent = `Base: ${moneyBR(value)}`;
}

function resolveTaxBases(summary = {}) {
  return {
    icmsDebitBase: resolveSummaryNumber(summary, [
      'icms_debit_base',
      'icms_debit_base_total',
      'base_icms_debit',
      'base_icms_debito',
      'icms_base_debit_total',
      'icms_bc_debit_total'
    ]),
    icmsCreditBase: resolveSummaryNumber(summary, [
      'icms_credit_base',
      'icms_credit_base_total',
      'base_icms_credit',
      'base_icms_credito',
      'icms_base_credit_total',
      'icms_bc_credit_total'
    ]),
    icmsStBase: resolveSummaryNumber(summary, [
      'icms_st_base',
      'icms_st_base_total',
      'base_icms_st',
      'bc_icms_st',
      'bc_st_total'
    ]),
    pisBase: resolveSummaryNumber(summary, [
      'pis_base',
      'pis_base_total',
      'base_pis',
      'pis_tax_base',
      'pis_bc_total'
    ]),
    cofinsBase: resolveSummaryNumber(summary, [
      'cofins_base',
      'cofins_base_total',
      'base_cofins',
      'cofins_tax_base',
      'cofins_bc_total'
    ]),
    ipiBase: resolveSummaryNumber(summary, [
      'ipi_base',
      'ipi_base_total',
      'base_ipi',
      'ipi_tax_base',
      'ipi_bc_total'
    ]),
    fcpBase: resolveSummaryNumber(summary, [
      'fcp_base',
      'fcp_base_total',
      'base_fcp',
      'fcp_tax_base',
      'fcp_bc_total'
    ])
  };
}

function normalizeXmlImportMode(value) {
  const mode = String(value || '').trim().toUpperCase();

  if (mode === XML_IMPORT_MODES.ENTRADA) return XML_IMPORT_MODES.ENTRADA;
  if (mode === XML_IMPORT_MODES.SAIDA) return XML_IMPORT_MODES.SAIDA;

  return XML_IMPORT_MODES.AUTO;
}

function getSelectedXmlImportMode() {
  return normalizeXmlImportMode(dom.xmlImportModeSelect?.value);
}

function updateXmlImportModeBadge() {
  if (!dom.xmlImportModeBadge) return;

  const mode = getSelectedXmlImportMode();
  dom.xmlImportModeBadge.dataset.mode = mode;
  dom.xmlImportModeBadge.textContent = getXmlImportModeLabel(mode);
}

function getXmlImportModeLabel(mode) {
  const normalized = normalizeXmlImportMode(mode);

  if (normalized === XML_IMPORT_MODES.ENTRADA) return 'ENTRADA';
  if (normalized === XML_IMPORT_MODES.SAIDA) return 'SAÍDA';
  return 'AUTO';
}

function getDocumentDirection(row = {}) {
  return String(
    row.document_direction ||
    row.direction ||
    row.entry_exit_type ||
    row.document_type ||
    row.source_type ||
    ''
  ).toUpperCase();
}

function splitDocumentsByDirection(rows = []) {
  const entradaRows = [];
  const saidaRows = [];

  for (const row of rows) {
    const direction = getDocumentDirection(row);

    if (
      direction.includes('SAIDA') ||
      direction.includes('SAÍDA') ||
      direction === 'OUT' ||
      direction === 'OUTPUT'
    ) {
      saidaRows.push(row);
    } else {
      entradaRows.push(row);
    }
  }

  return { entradaRows, saidaRows };
}

function buildPartnerButtonCell(row) {
  const partnerName = escapeHtml(row.partner_name || 'Parceiro não informado');
  const doc = row.partner_document || row.partner_cnpj || row.partner_cpf || '';
  const docLine = doc ? `<span class="fa-sub">${escapeHtml(displayCpfCnpj(doc))}</span>` : '';

  return `<span class="fa-main" title="${partnerName}">${partnerName}</span>${docLine}`;
}

function displayCpfCnpj(value) {
  const d = String(value || '').replace(/\D/g, '');
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return String(value || '');
}

function getExportRows() {
  return [
    ...state.currentDocumentsEntrada.map(row => ({
      direcao: 'ENTRADA',
      id: row.fiscal_apuracao_document_id ?? '',
      tipo: row.document_type || '',
      modelo: row.model || '',
      numero: row.number || '',
      data: formatDateBR(row.issue_date),
      parceiro: row.partner_name || '',
      total_nf: Number(row.total_nfe_value || 0),
      icms: Number(row.total_icms_value || 0),
      icms_st: Number(row.total_icms_st_value || 0),
      pis: Number(row.total_pis_value || 0),
      cofins: Number(row.total_cofins_value || 0),
      ipi: Number(row.total_ipi_value || 0)
    })),
    ...state.currentDocumentsSaida.map(row => ({
      direcao: 'SAÍDA',
      id: row.fiscal_apuracao_document_id ?? '',
      tipo: row.document_type || '',
      modelo: row.model || '',
      numero: row.number || '',
      data: formatDateBR(row.issue_date),
      parceiro: row.partner_name || '',
      total_nf: Number(row.total_nfe_value || 0),
      icms: Number(row.total_icms_value || 0),
      icms_st: Number(row.total_icms_st_value || 0),
      pis: Number(row.total_pis_value || 0),
      cofins: Number(row.total_cofins_value || 0),
      ipi: Number(row.total_ipi_value || 0)
    }))
  ];
}

function ensureSelectedApuracaoForExport() {
  if (!state.selectedApuracaoId) {
    throw new Error('Selecione uma apuração primeiro.');
  }
}

function ensureDocumentsForExport() {
  const totalDocs = state.currentDocumentsEntrada.length + state.currentDocumentsSaida.length;
  if (!totalDocs) {
    throw new Error('Não há documentos carregados para exportação.');
  }
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');

  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildExportFilename(extension) {
  const filters = getCurrentFilters();
  const dateFrom = (filters.date_from || 'sem-data-inicial').replaceAll('-', '');
  const dateTo = (filters.date_to || 'sem-data-final').replaceAll('-', '');
  const apuracaoId = state.selectedApuracaoId || 'sem-id';

  return `fiscal_apuracao_documentos_${apuracaoId}_${dateFrom}_${dateTo}.${extension}`;
}


/* ======================================================================
   RESET
   ====================================================================== */

function resetSummary() {
  state.selectedApuracaoId = null;
  state.currentDocumentsEntrada = [];
  state.currentDocumentsSaida = [];

  markSelectedApuracaoRow(null);

  if (dom.cardIcmsDebit) dom.cardIcmsDebit.textContent = moneyBR(0);
  if (dom.cardIcmsCredit) dom.cardIcmsCredit.textContent = moneyBR(0);
  if (dom.cardIcmsSt) dom.cardIcmsSt.textContent = moneyBR(0);
  if (dom.cardPisPayable) dom.cardPisPayable.textContent = moneyBR(0);
  if (dom.cardCofinsPayable) dom.cardCofinsPayable.textContent = moneyBR(0);
  if (dom.cardIpiPayable) dom.cardIpiPayable.textContent = moneyBR(0);
  if (dom.cardFcp) dom.cardFcp.textContent = moneyBR(0);

  setBaseLine(dom.cardIcmsDebitBase, 0);
  setBaseLine(dom.cardIcmsCreditBase, 0);
  setBaseLine(dom.cardIcmsStBase, 0);
  setBaseLine(dom.cardPisBase, 0);
  setBaseLine(dom.cardCofinsBase, 0);
  setBaseLine(dom.cardIpiBase, 0);
  setBaseLine(dom.cardFcpBase, 0);

  if (dom.detailApuracaoId) dom.detailApuracaoId.textContent = '-';
  if (dom.detailStatus) dom.detailStatus.textContent = '-';
  if (dom.detailPeriod) dom.detailPeriod.textContent = '-';
  if (dom.detailRegime) dom.detailRegime.textContent = '-';
  if (dom.detailIcmsDebit) dom.detailIcmsDebit.textContent = moneyBR(0);
  if (dom.detailIcmsCredit) dom.detailIcmsCredit.textContent = moneyBR(0);
  if (dom.detailIcmsSt) dom.detailIcmsSt.textContent = moneyBR(0);
  if (dom.detailIcmsPayable) dom.detailIcmsPayable.textContent = moneyBR(0);
  if (dom.detailPisDebit) dom.detailPisDebit.textContent = moneyBR(0);
  if (dom.detailPisCredit) dom.detailPisCredit.textContent = moneyBR(0);
  if (dom.detailCofinsDebit) dom.detailCofinsDebit.textContent = moneyBR(0);
  if (dom.detailCofinsCredit) dom.detailCofinsCredit.textContent = moneyBR(0);
  if (dom.detailIpiDebit) dom.detailIpiDebit.textContent = moneyBR(0);
  if (dom.detailIpiCredit) dom.detailIpiCredit.textContent = moneyBR(0);
  if (dom.detailFcpTotal) dom.detailFcpTotal.textContent = moneyBR(0);
  if (dom.detailGrossDocuments) dom.detailGrossDocuments.textContent = moneyBR(0);

  if (dom.tbodyDocumentsEntrada) {
    dom.tbodyDocumentsEntrada.innerHTML = `
      <tr><td colspan="9" class="fa-empty">Nenhum documento de entrada carregado.</td></tr>
    `;
  }

  if (dom.tbodyDocumentsSaida) {
    dom.tbodyDocumentsSaida.innerHTML = `
      <tr><td colspan="9" class="fa-empty">Nenhum documento de saída carregado.</td></tr>
    `;
  }

  if (dom.tbodyItems) {
    dom.tbodyItems.innerHTML = `
      <tr><td colspan="12" class="fa-empty">Nenhum item carregado.</td></tr>
    `;
  }

  if (dom.tbodyReconciliation) {
    dom.tbodyReconciliation.innerHTML = `
      <tr><td colspan="8" class="fa-empty">Nenhuma divergência carregada.</td></tr>
    `;
  }

  updateTabCounts();
}

function updateTabCounts(entrada = 0, saida = 0, items = 0, divergences = 0) {
  if (dom.badgeEntrada) dom.badgeEntrada.textContent = String(entrada);
  if (dom.badgeSaida) dom.badgeSaida.textContent = String(saida);
  if (dom.badgeItems) dom.badgeItems.textContent = String(items);
  if (dom.badgeDivergences) {
    dom.badgeDivergences.textContent = String(divergences);
    dom.badgeDivergences.hidden = !divergences;
  }
}

function setView(view) {
  document.body.dataset.faView = view;
  document.querySelectorAll('[data-fa-tab]').forEach(btn => {
    btn.classList.toggle('is-active', btn.dataset.faTab === view);
  });
}


/* ======================================================================
   RENDER
   ====================================================================== */

const MONTHS_BR = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const REGIME_LABELS = {
  LUCRO_REAL: 'Lucro Real',
  LUCRO_PRESUMIDO: 'Lucro Presumido',
  SIMPLES_NACIONAL: 'Simples Nacional'
};

function referenceKey(row) {
  return Number(row.reference_year || 0) * 100 + Number(row.reference_month || 0);
}

function sortedApuracoes() {
  const { column, direction } = state.sort;
  const dir = direction === 'asc' ? 1 : -1;
  const val = (row) => {
    if (column === 'reference') return referenceKey(row);
    if (column === 'fiscal_apuracao_id') return Number(row.fiscal_apuracao_id || 0);
    return String(row[column] ?? '');
  };

  return [...state.apuracoes].sort((a, b) => {
    const va = val(a);
    const vb = val(b);
    if (va < vb) return -1 * dir;
    if (va > vb) return 1 * dir;
    return 0;
  });
}

function renderApuracoes(rows = state.apuracoes) {
  if (!dom.tbodyApuracoes) return;

  state.apuracoes = Array.isArray(rows) ? rows : [];
  if (dom.apuracoesCount) dom.apuracoesCount.textContent = String(state.apuracoes.length);

  if (!state.apuracoes.length) {
    dom.tbodyApuracoes.innerHTML = `
      <tr><td colspan="5" class="fa-empty">Nenhuma apuração no período. Use ＋ Nova apuração.</td></tr>
    `;
    return;
  }

  dom.tbodyApuracoes.innerHTML = sortedApuracoes().map(row => {
    const rowId = Number(row.fiscal_apuracao_id);
    const isSelected = rowId === Number(state.selectedApuracaoId);
    const month = Number(row.reference_month);
    const ref = month ? `${MONTHS_BR[month - 1] || month}/${row.reference_year ?? ''}` : '-';

    return `
      <tr data-apuracao-id="${rowId}" data-status="${escapeHtml(String(row.status || 'OPEN').toUpperCase())}" class="${isSelected ? 'is-selected' : ''}">
        <td>${rowId}</td>
        <td>${escapeHtml(ref)}</td>
        <td>${formatDateBR(row.date_from)} até ${formatDateBR(row.date_to)}</td>
        <td>${escapeHtml(REGIME_LABELS[row.regime_type] || row.regime_type || '-')}</td>
        <td>${statusBadge(row.status)}</td>
      </tr>
    `;
  }).join('');
}

function renderSummary(data) {
  const header = data?.header || {};
  const summary = data?.summary || {};
  const bases = resolveTaxBases(summary);

  const resolvedId =
    Number(header.fiscal_apuracao_id) ||
    Number(state.selectedApuracaoId) ||
    null;

  setSelectedApuracaoId(resolvedId);
  markSelectedApuracaoRow(resolvedId);

  if (dom.cardIcmsDebit) dom.cardIcmsDebit.textContent = moneyBR(summary.icms_debit_total);
  if (dom.cardIcmsCredit) dom.cardIcmsCredit.textContent = moneyBR(summary.icms_credit_total);
  if (dom.cardIcmsSt) dom.cardIcmsSt.textContent = moneyBR(summary.icms_st_total);
  if (dom.cardPisPayable) dom.cardPisPayable.textContent = moneyBR(summary.pis_payable_total);
  if (dom.cardCofinsPayable) dom.cardCofinsPayable.textContent = moneyBR(summary.cofins_payable_total);
  if (dom.cardIpiPayable) dom.cardIpiPayable.textContent = moneyBR(summary.ipi_payable_total);
  if (dom.cardFcp) dom.cardFcp.textContent = moneyBR(summary.fcp_total);

  setBaseLine(dom.cardIcmsDebitBase, bases.icmsDebitBase);
  setBaseLine(dom.cardIcmsCreditBase, bases.icmsCreditBase);
  setBaseLine(dom.cardIcmsStBase, bases.icmsStBase);
  setBaseLine(dom.cardPisBase, bases.pisBase);
  setBaseLine(dom.cardCofinsBase, bases.cofinsBase);
  setBaseLine(dom.cardIpiBase, bases.ipiBase);
  setBaseLine(dom.cardFcpBase, bases.fcpBase);

  if (dom.detailApuracaoId) dom.detailApuracaoId.textContent = resolvedId ?? '-';
  if (dom.detailStatus) dom.detailStatus.innerHTML = statusBadge(header.status || '-');
  if (dom.detailPeriod) dom.detailPeriod.textContent = `${formatDateBR(header.date_from)} até ${formatDateBR(header.date_to)}`;
  if (dom.detailRegime) dom.detailRegime.textContent = REGIME_LABELS[header.regime_type] || header.regime_type || '-';

  const isClosed = String(header.status || '').toUpperCase() === 'CLOSED';
  state.selectedStatus = isClosed ? 'CLOSED' : 'OPEN';
  if (dom.btnCloseApuracao) dom.btnCloseApuracao.hidden = isClosed;
  if (dom.btnReopenApuracao) dom.btnReopenApuracao.hidden = !isClosed;
  if (dom.detailIcmsDebit) dom.detailIcmsDebit.textContent = moneyBR(summary.icms_debit_total);
  if (dom.detailIcmsCredit) dom.detailIcmsCredit.textContent = moneyBR(summary.icms_credit_total);
  if (dom.detailIcmsSt) dom.detailIcmsSt.textContent = moneyBR(summary.icms_st_total);
  if (dom.detailIcmsPayable) dom.detailIcmsPayable.textContent = moneyBR(summary.icms_payable_total);
  if (dom.detailPisDebit) dom.detailPisDebit.textContent = moneyBR(summary.pis_debit_total);
  if (dom.detailPisCredit) dom.detailPisCredit.textContent = moneyBR(summary.pis_credit_total);
  if (dom.detailCofinsDebit) dom.detailCofinsDebit.textContent = moneyBR(summary.cofins_debit_total);
  if (dom.detailCofinsCredit) dom.detailCofinsCredit.textContent = moneyBR(summary.cofins_credit_total);
  if (dom.detailIpiDebit) dom.detailIpiDebit.textContent = moneyBR(summary.ipi_debit_total);
  if (dom.detailIpiCredit) dom.detailIpiCredit.textContent = moneyBR(summary.ipi_credit_total);
  if (dom.detailFcpTotal) dom.detailFcpTotal.textContent = moneyBR(summary.fcp_total);
  if (dom.detailGrossDocuments) dom.detailGrossDocuments.textContent = moneyBR(summary.gross_documents_total);
}

function renderDocuments(rows = []) {
  const tbodyEntrada = dom.tbodyDocumentsEntrada;
  const tbodySaida = dom.tbodyDocumentsSaida;

  if (!tbodyEntrada || !tbodySaida) return;

  const { entradaRows, saidaRows } = splitDocumentsByDirection(rows);

  state.currentDocumentsEntrada = entradaRows;
  state.currentDocumentsSaida = saidaRows;

  tbodyEntrada.innerHTML = entradaRows.length
    ? entradaRows.map(row => `
      <tr>
        <td><span class="fa-main">${escapeHtml(row.number || '-')}</span><span class="fa-sub">${escapeHtml([row.document_type, row.model].filter(Boolean).join(' · '))}</span></td>
        <td>${formatDateBR(row.issue_date)}</td>
        <td class="fa-left">${buildPartnerButtonCell(row)}</td>
        <td class="td-right">${moneyBR(row.total_nfe_value)}</td>
        <td class="td-right">${moneyBR(row.total_icms_value)}</td>
        <td class="td-right">${moneyBR(row.total_icms_st_value)}</td>
        <td class="td-right">${moneyBR(row.total_pis_value)}</td>
        <td class="td-right">${moneyBR(row.total_cofins_value)}</td>
        <td class="td-right">${moneyBR(row.total_ipi_value)}</td>
      </tr>
    `).join('')
    : `
      <tr><td colspan="9" class="fa-empty">Nenhum documento de entrada. Use Importar XML.</td></tr>
    `;

  tbodySaida.innerHTML = saidaRows.length
    ? saidaRows.map(row => `
      <tr>
        <td><span class="fa-main">${escapeHtml(row.number || '-')}</span><span class="fa-sub">${escapeHtml([row.document_type, row.model].filter(Boolean).join(' · '))}</span></td>
        <td>${formatDateBR(row.issue_date)}</td>
        <td class="fa-left">${buildPartnerButtonCell(row)}</td>
        <td class="td-right">${moneyBR(row.total_nfe_value)}</td>
        <td class="td-right">${moneyBR(row.total_icms_value)}</td>
        <td class="td-right">${moneyBR(row.total_icms_st_value)}</td>
        <td class="td-right">${moneyBR(row.total_pis_value)}</td>
        <td class="td-right">${moneyBR(row.total_cofins_value)}</td>
        <td class="td-right">${moneyBR(row.total_ipi_value)}</td>
      </tr>
    `).join('')
    : `
      <tr><td colspan="9" class="fa-empty">Nenhum documento de saída. Use Importar XML.</td></tr>
    `;
}

function renderItems(rows = []) {
  if (!dom.tbodyItems) return;

  if (!Array.isArray(rows) || !rows.length) {
    dom.tbodyItems.innerHTML = `
      <tr><td colspan="12" class="fa-empty">Nenhum item carregado.</td></tr>
    `;
    return;
  }

  dom.tbodyItems.innerHTML = rows.map(row => `
    <tr>
      <td>${row.item_number ?? '-'}</td>
      <td class="fa-left"><span class="fa-main" title="${escapeHtml(row.description || '')}">${escapeHtml(row.description || '-')}</span><span class="fa-sub">${escapeHtml(row.sku || row.product_code || '')}</span></td>
      <td><span class="fa-main">${escapeHtml(row.ncm_code || '-')}</span><span class="fa-sub">CFOP ${escapeHtml(row.cfop || '-')}</span></td>
      <td class="td-right">${numberBR(row.quantity, 4)}</td>
      <td class="td-right">${moneyBR(row.net_value)}</td>
      <td class="td-right">${moneyBR(row.icms_value)}</td>
      <td class="td-right">${moneyBR(row.icms_st_value)}</td>
      <td class="td-right">${moneyBR(row.fcp_value)}</td>
      <td class="td-right">${moneyBR(row.pis_value)}</td>
      <td class="td-right">${moneyBR(row.cofins_value)}</td>
      <td class="td-right">${moneyBR(row.ipi_value)}</td>
      <td>${escapeHtml(row.source_type || '')}</td>
    </tr>
  `).join('');
}

function renderReconciliation(rows = []) {
  if (!dom.tbodyReconciliation) return;

  if (!Array.isArray(rows) || !rows.length) {
    dom.tbodyReconciliation.innerHTML = `
      <tr><td colspan="8" class="fa-empty">Nenhuma divergência.</td></tr>
    `;
    return;
  }

  dom.tbodyReconciliation.innerHTML = rows.map(row => `
    <tr>
      <td class="fa-left"><span class="fa-main" title="${escapeHtml(row.divergence_type || '')}">${escapeHtml(row.divergence_type || '-')}</span></td>
      <td>${severityBadge(row.severity)}</td>
      <td class="fa-left"><span class="fa-main" title="${escapeHtml(row.document_key || '')}">${escapeHtml(row.document_key || '-')}</span><span class="fa-sub">${escapeHtml(row.product_code || row.sku || '')}</span></td>
      <td class="td-right">${row.expected_value == null ? '-' : moneyBR(row.expected_value)}</td>
      <td class="td-right">${row.actual_value == null ? '-' : moneyBR(row.actual_value)}</td>
      <td class="td-right">${row.difference_value == null ? '-' : moneyBR(row.difference_value)}</td>
      <td>${escapeHtml(String(row.status || '').toUpperCase() === 'RESOLVED' ? 'Resolvida' : (row.status ? 'Aberta' : '-'))}</td>
      <td class="fa-left"><span class="fa-main" title="${escapeHtml(row.details || '')}">${escapeHtml(row.details || '')}</span></td>
    </tr>
  `).join('');
}


/* ======================================================================
   API
   ====================================================================== */

async function apiCreateApuracao(payload) {
  return fetchJSON(`${API_BASE}/fiscal-apuracao`, {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

async function apiListApuracoes(filters = {}) {
  const params = new URLSearchParams();

  if (filters.date_from) params.set('date_from', filters.date_from);
  if (filters.date_to) params.set('date_to', filters.date_to);
  if (filters.regime_type) params.set('regime_type', filters.regime_type);

  const query = params.toString();
  const url = query
    ? `${API_BASE}/fiscal-apuracao?${query}`
    : `${API_BASE}/fiscal-apuracao`;

  return fetchJSON(url);
}

async function apiGetApuracaoById(id) {
  return fetchJSON(`${API_BASE}/fiscal-apuracao/${id}`);
}

async function apiImportXml(apuracaoId, files, xmlImportMode = XML_IMPORT_MODES.AUTO) {
  const formData = new FormData();

  for (const file of files) {
    formData.append('xmlFiles', file);
  }

  const normalizedMode = normalizeXmlImportMode(xmlImportMode);
  formData.append('xmlImportMode', normalizedMode);
  formData.append('document_direction_override', normalizedMode);

  const response = await fetch(`${API_BASE}/fiscal-apuracao/${apuracaoId}/import-xml`, {
    method: 'POST',
    body: formData
  });

  const text = await response.text();
  let data = null;

  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }

  if (!response.ok) {
    console.error('[IMPORT XML] status:', response.status);
    console.error('[IMPORT XML] resposta bruta:', text);
    console.error('[IMPORT XML] resposta parseada:', data);

    throw new Error(
      data?.details ||
      data?.error ||
      data?.raw ||
      `HTTP ${response.status}`
    );
  }

  return data;
}

async function apiRebuildSummary(id) {
  return fetchJSON(`${API_BASE}/fiscal-apuracao/${id}/rebuild-summary`, {
    method: 'POST'
  });
}

async function apiCloseApuracao(id) {
  return fetchJSON(`${API_BASE}/fiscal-apuracao/${id}/close`, {
    method: 'PATCH'
  });
}

async function apiReopenApuracao(id) {
  return fetchJSON(`${API_BASE}/fiscal-apuracao/${id}/reopen`, {
    method: 'PATCH'
  });
}

async function apiDeleteApuracao(id) {
  return fetchJSON(`${API_BASE}/fiscal-apuracao/${id}`, {
    method: 'DELETE'
  });
}


/* ======================================================================
   EXPORTS
   ====================================================================== */

function exportDocumentsToExcel() {
  const exportRows = getExportRows();

  const header = [
    'Direção',
    'ID',
    'Tipo',
    'Modelo',
    'Número',
    'Data',
    'Parceiro',
    'Total NF',
    'ICMS',
    'ICMS ST',
    'PIS',
    'COFINS',
    'IPI'
  ];

  const csvLines = [
    header.join(';'),
    ...exportRows.map(row => [
      `"${String(row.direcao).replaceAll('"', '""')}"`,
      `"${String(row.id).replaceAll('"', '""')}"`,
      `"${String(row.tipo).replaceAll('"', '""')}"`,
      `"${String(row.modelo).replaceAll('"', '""')}"`,
      `"${String(row.numero).replaceAll('"', '""')}"`,
      `"${String(row.data).replaceAll('"', '""')}"`,
      `"${String(row.parceiro).replaceAll('"', '""')}"`,
      `"${String(row.total_nf).replace('.', ',').replaceAll('"', '""')}"`,
      `"${String(row.icms).replace('.', ',').replaceAll('"', '""')}"`,
      `"${String(row.icms_st).replace('.', ',').replaceAll('"', '""')}"`,
      `"${String(row.pis).replace('.', ',').replaceAll('"', '""')}"`,
      `"${String(row.cofins).replace('.', ',').replaceAll('"', '""')}"`,
      `"${String(row.ipi).replace('.', ',').replaceAll('"', '""')}"`
    ].join(';'))
  ];

  const csvContent = '\uFEFF' + csvLines.join('\n');
  const blob = new Blob([csvContent], {
    type: 'text/csv;charset=utf-8;'
  });

  downloadBlob(blob, buildExportFilename('csv'));
}

function exportDocumentsToPdf() {
  const exportRows = getExportRows();
  const filters = getCurrentFilters();
  const selectedText = state.selectedApuracaoId ? `#${state.selectedApuracaoId}` : '-';
  const periodText = `${filters.date_from || '-'} até ${filters.date_to || '-'}`;
  const totalDocs = exportRows.length;

  const rowsHtml = exportRows.map(row => `
    <tr>
      <td>${escapeHtml(row.direcao)}</td>
      <td>${escapeHtml(row.id)}</td>
      <td>${escapeHtml(row.tipo)}</td>
      <td>${escapeHtml(row.modelo)}</td>
      <td>${escapeHtml(row.numero)}</td>
      <td>${escapeHtml(row.data)}</td>
      <td>${escapeHtml(row.parceiro)}</td>
      <td>${escapeHtml(moneyBR(row.total_nf))}</td>
      <td>${escapeHtml(moneyBR(row.icms))}</td>
      <td>${escapeHtml(moneyBR(row.icms_st))}</td>
      <td>${escapeHtml(moneyBR(row.pis))}</td>
      <td>${escapeHtml(moneyBR(row.cofins))}</td>
      <td>${escapeHtml(moneyBR(row.ipi))}</td>
    </tr>
  `).join('');

  const html = `
    <!DOCTYPE html>
    <html lang="pt-BR">
    <head>
      <meta charset="UTF-8" />
      <title>Documentos Importados</title>
      <style>
        * { box-sizing: border-box; }
        body {
          margin: 18px;
          font-family: Arial, Helvetica, sans-serif;
          color: #0f172a;
        }
        h1 {
          margin: 0 0 6px 0;
          font-size: 20px;
        }
        .meta {
          margin-bottom: 14px;
          font-size: 12px;
          color: #475569;
          line-height: 1.5;
        }
        table {
          width: 100%;
          border-collapse: collapse;
          table-layout: fixed;
        }
        th, td {
          border: 1px solid #cbd5e1;
          padding: 6px 8px;
          font-size: 11px;
          text-align: left;
          vertical-align: top;
          word-break: break-word;
        }
        th {
          background: #eff6ff;
          color: #1e3a8a;
        }
        tr:nth-child(even) td {
          background: #f8fafc;
        }
        @media print {
          body { margin: 10mm; }
        }
      </style>
    </head>
    <body>
      <h1>Documentos Importados</h1>
      <div class="meta">
        <div><strong>Apuração:</strong> ${escapeHtml(selectedText)}</div>
        <div><strong>Período:</strong> ${escapeHtml(periodText)}</div>
        <div><strong>Total de documentos:</strong> ${escapeHtml(totalDocs)}</div>
      </div>

      <table>
        <thead>
          <tr>
            <th>Direção</th>
            <th>ID</th>
            <th>Tipo</th>
            <th>Modelo</th>
            <th>Número</th>
            <th>Data</th>
            <th>Parceiro</th>
            <th>Total NF</th>
            <th>ICMS</th>
            <th>ICMS ST</th>
            <th>PIS</th>
            <th>COFINS</th>
            <th>IPI</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>

      <script>
        window.onload = function () {
          window.print();
        };
      </script>
    </body>
    </html>
  `;

  const printWindow = window.open('', '_blank', 'width=1280,height=900');

  if (!printWindow) {
    throw new Error('Não foi possível abrir a janela de impressão. Verifique o bloqueador de pop-up.');
  }

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
}


/* ======================================================================
   EVENTS
   ====================================================================== */

async function loadApuracoesAndRender() {
  const filters = getCurrentFilters();
  const rows = await apiListApuracoes(filters);
  renderApuracoes(rows);
  return rows;
}

async function loadApuracaoDetails(id) {
  const normalizedId = Number(id);

  if (!Number.isFinite(normalizedId) || normalizedId <= 0) {
    throw new Error('ID da apuração inválido.');
  }

  setSelectedApuracaoId(normalizedId);
  markSelectedApuracaoRow(normalizedId);

  const data = await apiGetApuracaoById(normalizedId);

  renderSummary(data);
  renderDocuments(data.documents || []);
  renderItems(data.items || []);
  renderReconciliation(data.reconciliation || []);

  const openDivergences = (data.reconciliation || [])
    .filter(r => String(r.status || '').toUpperCase() !== 'RESOLVED').length;
  updateTabCounts(
    state.currentDocumentsEntrada.length,
    state.currentDocumentsSaida.length,
    (data.items || []).length,
    openDivergences
  );
}

async function openApuracao(id, view = 'entrada') {
  try {
    setView(view);
    await loadApuracaoDetails(id);
    Modal.open('apuracaoModal');
  } catch (error) {
    console.error(error);
    setFeedback(`Erro ao abrir apuração: ${error.message}`, 'error');
  }
}

async function handleCreateApuracaoClick() {
  try {
    clearFeedback();

    const { date_from, date_to, regime_type } = validatePeriod();

    setButtonLoading(dom.btnCreateApuracao, 'Criando...', true);

    const result = await apiCreateApuracao({
      date_from,
      date_to,
      regime_type
    });

    if (result.created) {
      setFeedback('Apuração criada com sucesso.', 'success');
    } else {
      setFeedback('Já existia uma apuração para este período. Registro carregado.', 'success');
    }

    await loadApuracoesAndRender();

    if (result?.data?.fiscal_apuracao_id) {
      await openApuracao(result.data.fiscal_apuracao_id);
    }
  } catch (error) {
    console.error(error);
    setFeedback(`Erro ao criar apuração: ${error.message}`, 'error');
  } finally {
    setButtonLoading(dom.btnCreateApuracao, 'Criando...', false);
  }
}


function handleImportXmlClick() {
  try {
    clearFeedback();

    if (!state.selectedApuracaoId) {
      throw new Error('Selecione uma apuração primeiro.');
    }

    dom.xmlFilesInput?.click();
  } catch (error) {
    console.error(error);
    setFeedback(`Erro ao iniciar importação: ${error.message}`, 'error');
  }
}

async function handleXmlFilesChange(event) {
  try {
    clearFeedback();

    if (!state.selectedApuracaoId) {
      throw new Error('Selecione uma apuração primeiro.');
    }

    const files = Array.from(event.target.files || []);
    if (!files.length) return;

    const xmlImportMode = getSelectedXmlImportMode();

    setButtonLoading(dom.btnImportXml, 'Importando...', true);

    const result = await apiImportXml(state.selectedApuracaoId, files, xmlImportMode);

    await loadApuracoesAndRender();
    await loadApuracaoDetails(state.selectedApuracaoId);

    const duplicateCount = Array.isArray(result?.duplicates) ? result.duplicates.length : 0;
    const failedCount = Array.isArray(result?.failed) ? result.failed.length : 0;
    const importedDocuments = Number(result?.imported_documents || 0);
    const importedItems = Number(result?.imported_items || 0);

    setFeedback(
      `Importação concluída (${getXmlImportModeLabel(xmlImportMode)}). Documentos: ${importedDocuments}. Itens: ${importedItems}. Duplicados: ${duplicateCount}. Falhas: ${failedCount}.`,
      'success'
    );
  } catch (error) {
    console.error(error);
    setFeedback(`Erro ao importar XML: ${error.message}`, 'error');
  } finally {
    if (dom.xmlFilesInput) {
      dom.xmlFilesInput.value = '';
    }

    setButtonLoading(dom.btnImportXml, 'Importando...', false);
  }
}

async function handleRebuildSummaryClick() {
  try {
    clearFeedback();

    if (!state.selectedApuracaoId) {
      throw new Error('Selecione uma apuração primeiro.');
    }

    setButtonLoading(dom.btnRebuildSummary, 'Recalculando...', true);

    await apiRebuildSummary(state.selectedApuracaoId);
    await loadApuracoesAndRender();
    await loadApuracaoDetails(state.selectedApuracaoId);

    setFeedback('Resumo recalculado com sucesso.', 'success');
  } catch (error) {
    console.error(error);
    setFeedback(`Erro ao recalcular resumo: ${error.message}`, 'error');
  } finally {
    setButtonLoading(dom.btnRebuildSummary, 'Recalculando...', false);
  }
}

async function handleCloseApuracaoClick() {
  try {
    clearFeedback();

    if (!state.selectedApuracaoId) {
      throw new Error('Selecione uma apuração primeiro.');
    }

    setButtonLoading(dom.btnCloseApuracao, 'Fechando...', true);

    await apiCloseApuracao(state.selectedApuracaoId);
    await loadApuracoesAndRender();
    await loadApuracaoDetails(state.selectedApuracaoId);

    setFeedback('Apuração fechada com sucesso.', 'success');
  } catch (error) {
    console.error(error);
    setFeedback(`Erro ao fechar apuração: ${error.message}`, 'error');
  } finally {
    setButtonLoading(dom.btnCloseApuracao, 'Fechando...', false);
  }
}

async function handleReopenApuracaoClick() {
  try {
    clearFeedback();

    if (!state.selectedApuracaoId) {
      throw new Error('Selecione uma apuração primeiro.');
    }

    setButtonLoading(dom.btnReopenApuracao, 'Reabrindo...', true);

    await apiReopenApuracao(state.selectedApuracaoId);
    await loadApuracoesAndRender();
    await loadApuracaoDetails(state.selectedApuracaoId);

    setFeedback('Apuração reaberta com sucesso.', 'success');
  } catch (error) {
    console.error(error);
    setFeedback(`Erro ao reabrir apuração: ${error.message}`, 'error');
  } finally {
    setButtonLoading(dom.btnReopenApuracao, 'Reabrindo...', false);
  }
}

async function handleDeleteApuracaoClick() {
  try {
    clearFeedback();

    if (!state.selectedApuracaoId) {
      throw new Error('Selecione uma apuração primeiro.');
    }

    const confirmed = await askConfirm(
      'Excluir esta apuração com os documentos e itens importados? Essa ação não pode ser desfeita.',
      'Excluir apuração',
      'Excluir'
    );
    if (!confirmed) return;

    setButtonLoading(dom.btnDeleteApuracao, 'Excluindo...', true);

    await apiDeleteApuracao(state.selectedApuracaoId);

    Modal.close('apuracaoModal');
    state.selectedApuracaoId = null;
    resetSummary();
    await loadApuracoesAndRender();

    setFeedback('Apuração excluída com sucesso.', 'success');
  } catch (error) {
    console.error(error);
    setFeedback(`Erro ao excluir apuração: ${error.message}`, 'error');
  } finally {
    setButtonLoading(dom.btnDeleteApuracao, 'Excluindo...', false);
  }
}

async function runOnRow(tr, handler) {
  const id = Number(tr?.dataset?.apuracaoId);
  if (!Number.isFinite(id) || id <= 0) return;

  setSelectedApuracaoId(id);
  markSelectedApuracaoRow(id);
  await handler();
}

function bindListInteractions() {
  createSortableTable({
    table: dom.tableApuracoes,
    defaultColumn: state.sort.column,
    defaultDirection: state.sort.direction,
    onSort: ({ column, direction }) => {
      state.sort = { column, direction };
      renderApuracoes();
    }
  });

  bindRowContextMenu(dom.tbodyApuracoes, {
    rowSelector: 'tr[data-apuracao-id]',
    onDoubleClick: (tr) => openApuracao(tr.dataset.apuracaoId),
    getItems: (tr) => {
      const closed = tr.dataset.status === 'CLOSED';
      return [
        { label: 'Abrir', icon: 'view', onSelect: () => openApuracao(tr.dataset.apuracaoId) },
        closed ? null : { label: 'Importar XML', icon: 'xml', onSelect: () => runOnRow(tr, async () => { await openApuracao(tr.dataset.apuracaoId); handleImportXmlClick(); }) },
        { label: 'Recalcular', icon: 'sync', onSelect: () => runOnRow(tr, handleRebuildSummaryClick) },
        closed
          ? { label: 'Reabrir apuração', icon: 'undo', onSelect: () => runOnRow(tr, handleReopenApuracaoClick) }
          : { label: 'Fechar apuração', icon: 'confirm', onSelect: () => runOnRow(tr, handleCloseApuracaoClick) },
        { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => runOnRow(tr, handleDeleteApuracaoClick) }
      ];
    }
  });

  document.querySelectorAll('[data-fa-tab]').forEach(btn => {
    btn.addEventListener('click', () => setView(btn.dataset.faTab));
  });

  // período/regime: recarrega ao trocar (sem botão Atualizar)
  [dom.dateFromInput, dom.dateToInput, dom.regimeTypeSelect].forEach(el => {
    el?.addEventListener('change', () => {
      loadApuracoesAndRender().catch(error => setFeedback(`Erro ao carregar apurações: ${error.message}`, 'error'));
    });
  });
}

function handleXmlImportModeChange() {
  updateXmlImportModeBadge();
}

function handleExportDocsPdfClick() {
  try {
    clearFeedback();
    ensureSelectedApuracaoForExport();
    ensureDocumentsForExport();

    setButtonLoading(dom.btnExportDocsPdf, 'Gerando...', true);
    exportDocumentsToPdf();

    setFeedback('Janela de impressão PDF aberta com sucesso.', 'success');
  } catch (error) {
    console.error(error);
    setFeedback(`Erro ao exportar PDF: ${error.message}`, 'error');
  } finally {
    setButtonLoading(dom.btnExportDocsPdf, 'Gerando...', false);
  }
}

function handleExportDocsExcelClick() {
  try {
    clearFeedback();
    ensureSelectedApuracaoForExport();
    ensureDocumentsForExport();

    setButtonLoading(dom.btnExportDocsExcel, 'Gerando...', true);
    exportDocumentsToExcel();

    setFeedback('Arquivo EXCEL exportado com sucesso.', 'success');
  } catch (error) {
    console.error(error);
    setFeedback(`Erro ao exportar EXCEL: ${error.message}`, 'error');
  } finally {
    setButtonLoading(dom.btnExportDocsExcel, 'Gerando...', false);
  }
}


/* ======================================================================
   DEFAULT PERIOD
   ====================================================================== */

function setDefaultDates() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const lastDay = String(new Date(year, now.getMonth() + 1, 0).getDate()).padStart(2, '0');

  if (dom.dateFromInput) {
    dom.dateFromInput.value = `${year}-${month}-01`;
  }

  if (dom.dateToInput) {
    dom.dateToInput.value = `${year}-${month}-${lastDay}`;
  }
}


/* ======================================================================
   INIT
   ====================================================================== */

async function init() {
  try {
    resetSummary();
    clearFeedback();
    setDefaultDates();
    updateXmlImportModeBadge();
    await loadApuracoesAndRender();
  } catch (error) {
    console.error(error);
    setFeedback(`Erro ao inicializar módulo: ${error.message}`, 'error');
  }
}

Modal.setup();
bindListInteractions();

dom.btnCreateApuracao?.addEventListener('click', handleCreateApuracaoClick);
dom.btnImportXml?.addEventListener('click', handleImportXmlClick);
dom.xmlFilesInput?.addEventListener('change', handleXmlFilesChange);
dom.xmlImportModeSelect?.addEventListener('change', handleXmlImportModeChange);
dom.btnRebuildSummary?.addEventListener('click', handleRebuildSummaryClick);
dom.btnCloseApuracao?.addEventListener('click', handleCloseApuracaoClick);
dom.btnReopenApuracao?.addEventListener('click', handleReopenApuracaoClick);
dom.btnDeleteApuracao?.addEventListener('click', handleDeleteApuracaoClick);
dom.btnExportDocsPdf?.addEventListener('click', handleExportDocsPdfClick);
dom.btnExportDocsExcel?.addEventListener('click', handleExportDocsExcelClick);


init();