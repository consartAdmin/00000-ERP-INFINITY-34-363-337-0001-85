// ╔══════════════════════════════════════════════════════════════════════╗
// ║ appFeatures.js — Funcionalidades (ESM)                               ║
// ║ Lista de funcionalidades + modal único que edita, de uma vez:        ║
// ║   funcionalidade (appFeatures), opções (appFeatureOptions) e         ║
// ║   atribuições (appFeatureAssignments)                                ║
// ║ API: /api/app-features-admin (features, options, assignments,        ║
// ║      features-full)                                                  ║
// ╚══════════════════════════════════════════════════════════════════════╝
'use strict';

import { Modal } from '/public/includes/js/modal.js';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { enhanceBrDateTime } from '/public/includes/js/brDateTimeInput.js?v=2';

const API = '/api/app-features-admin';

const $ = (id) => document.getElementById(id);
const state = { features: [] };

const TYPE_LABEL = {
  OPTION: 'Opção',
  BOOLEAN: 'Sim/Não',
  NUMBER: 'Número',
  TEXT: 'Texto',
  JSON: 'JSON',
};

// ─────────────────────────────────────────────────────────────
// Utilitários
// ─────────────────────────────────────────────────────────────
function escapeHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function authHeaders() {
  const token = localStorage.getItem('token') || sessionStorage.getItem('token') || '';
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function fetchJSON(url, opts = {}) {
  const headers = { ...authHeaders(), ...(opts.headers || {}) };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(url, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function showError(error) {
  showCenterModal({ variant: 'error', title: 'Erro', message: error?.message || String(error) });
}

function warn(message) {
  showCenterModal({ variant: 'warning', title: 'Atenção', message });
}

function isEmptyObject(v) {
  return v && typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length;
}

// valor JSON → texto de uma linha (vazio para null / {})
function jsonText(value) {
  if (value === null || value === undefined || isEmptyObject(value)) return '';
  return JSON.stringify(value);
}

// texto → valor JSON (vazio = null). Lança erro amigável.
function parseJsonField(text, label) {
  const raw = String(text ?? '').trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`${label}: JSON inválido. Textos precisam de aspas, ex.: "texto".`);
  }
}

// ISO → valor de <input type="datetime-local"> (hora local)
function toLocalInput(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalInput(value) {
  return value ? new Date(value).toISOString() : null;
}

function defaultValueText(f) {
  const v = f.default_value;
  if (v === null || v === undefined) return '';
  if (f.value_type === 'OPTION') return v.optionCode || jsonText(v);
  if (f.value_type === 'BOOLEAN') return v === true ? 'Sim' : v === false ? 'Não' : jsonText(v);
  return typeof v === 'string' ? v : jsonText(v);
}

// ─────────────────────────────────────────────────────────────
// Lista de funcionalidades
// ─────────────────────────────────────────────────────────────
const HEAD = `<tr>
    <th class="table-sortable af-col-id" data-sort-column="feature_id" aria-sort="none"><button type="button" class="table-sort-button" data-sort-button>ID <span data-sort-icon aria-hidden="true">↕</span></button></th>
    <th class="table-sortable th-left af-col-code" data-sort-column="feature_code" aria-sort="none"><button type="button" class="table-sort-button" data-sort-button>Código <span data-sort-icon aria-hidden="true">↕</span></button></th>
    <th class="table-sortable th-left af-col-name" data-sort-column="feature_name" aria-sort="none"><button type="button" class="table-sort-button" data-sort-button>Nome <span data-sort-icon aria-hidden="true">↕</span></button></th>
    <th class="table-sortable af-col-type" data-sort-column="value_type" aria-sort="none"><button type="button" class="table-sort-button" data-sort-button>Tipo <span data-sort-icon aria-hidden="true">↕</span></button></th>
    <th class="th-left af-col-default">Valor padrão</th>
    <th class="th-left af-col-desc">Descrição</th>
    <th class="table-sortable af-col-small" data-sort-column="options_count" aria-sort="none"><button type="button" class="table-sort-button" data-sort-button>Opções <span data-sort-icon aria-hidden="true">↕</span></button></th>
    <th class="table-sortable af-col-small" data-sort-column="assignments_count" aria-sort="none"><button type="button" class="table-sort-button" data-sort-button>Atribuições <span data-sort-icon aria-hidden="true">↕</span></button></th>
    <th class="table-sortable af-col-status" data-sort-column="is_active" aria-sort="none"><button type="button" class="table-sort-button" data-sort-button>Situação <span data-sort-icon aria-hidden="true">↕</span></button></th>
  </tr>`;
const sortState = { column: 'feature_code', direction: 'asc' };
let sortBound = false;

async function load() {
  const { data } = await fetchJSON(`${API}/features?includeInactive=true`);
  state.features = data || [];
  render();
}

function render() {
  const q = $('afSearch').value.trim().toLowerCase();
  const status = $('afStatus').value;
  const { column, direction } = sortState;
  const dir = direction === 'desc' ? -1 : 1;
  const num = ['feature_id', 'options_count', 'assignments_count'].includes(column);
  const val = (f) => (num ? Number(f[column] || 0) : String(f[column] ?? '').toLowerCase());
  const rows = state.features.filter((f) => (status === '' || String(!!f.is_active) === status)
    && (!q || `${f.feature_code} ${f.feature_name} ${f.description || ''}`.toLowerCase().includes(q)))
    .sort((a, b) => (val(a) < val(b) ? -dir : val(a) > val(b) ? dir : 0));

  if (!sortBound) {
    $('afHead').innerHTML = HEAD;
    sortBound = true;
    createSortableTable({
      table: $('afTable'),
      defaultColumn: sortState.column,
      defaultDirection: sortState.direction,
      onSort: ({ column: c, direction: d }) => { sortState.column = c; sortState.direction = d; render(); },
    });
  }
  $('afBody').innerHTML = rows.length ? rows.map((f) => `
    <tr data-id="${f.feature_id}">
      <td>${f.feature_id}</td>
      <td class="af-cell-left af-mono" title="${escapeHtml(f.feature_code)}">${escapeHtml(f.feature_code)}</td>
      <td class="af-cell-left">${escapeHtml(f.feature_name)}</td>
      <td><span class="af-type">${TYPE_LABEL[f.value_type] || escapeHtml(f.value_type)}</span></td>
      <td class="af-cell-left af-mono">${escapeHtml(defaultValueText(f))}</td>
      <td class="af-cell-left af-cell-muted" title="${escapeHtml(f.description || '')}">${escapeHtml(f.description || '')}</td>
      <td>${f.options_count || 0}</td>
      <td>${f.assignments_count || 0}</td>
      <td>${f.is_active
        ? '<span class="emp-pill emp-pill--active">● Ativa</span>'
        : '<span class="emp-pill emp-pill--inactive">● Inativa</span>'}</td>
    </tr>`).join('')
    : '<tr><td colspan="9" class="emp-empty">Nenhuma funcionalidade encontrada.</td></tr>';

  $('afInfo').textContent = `${rows.length} funcionalidade${rows.length === 1 ? '' : 's'}`;
}

// ─────────────────────────────────────────────────────────────
// Modal: linhas de opções
// ─────────────────────────────────────────────────────────────
function optionRowHtml(o = {}) {
  return `<tr class="af-option-row" data-option-id="${o.feature_option_id || ''}">
    <td><input type="text" class="af-code" data-f="option_code" maxlength="100" value="${escapeHtml(o.option_code || '')}" placeholder="CODIGO" /></td>
    <td><input type="text" data-f="option_name" maxlength="150" value="${escapeHtml(o.option_name || '')}" placeholder="Nome" /></td>
    <td><input type="text" data-f="description" value="${escapeHtml(o.description || '')}" placeholder="Opcional" /></td>
    <td><input type="text" class="af-json" data-f="option_config" value="${escapeHtml(jsonText(o.option_config))}" placeholder='{"chave": true}' /></td>
    <td><input type="number" data-f="sort_order" step="1" value="${o.sort_order ?? 0}" /></td>
    <td class="af-e-check"><input type="checkbox" data-f="is_active" ${o.is_active === false ? '' : 'checked'} /></td>
    <td><button type="button" class="af-del-btn" data-del="option" title="Remover opção">🗑</button></td>
  </tr>`;
}

function emptyRow(colspan, text) {
  return `<tr class="af-empty-row"><td colspan="${colspan}">${text}</td></tr>`;
}

function syncEmptyRows() {
  const ob = $('optionsBody');
  const ab = $('assignmentsBody');
  ob.querySelector('.af-empty-row')?.remove();
  ab.querySelector('.af-empty-row')?.remove();
  if (!ob.querySelector('.af-option-row')) ob.insertAdjacentHTML('beforeend', emptyRow(7, 'Nenhuma opção. Clique em "Adicionar opção".'));
  if (!ab.querySelector('.af-assignment-row')) ab.insertAdjacentHTML('beforeend', emptyRow(8, 'Nenhuma atribuição: vale o valor padrão.'));
}

// opções que estão na tela (código + nome), para os selects
function currentOptionCodes() {
  return [...document.querySelectorAll('#optionsBody .af-option-row')]
    .map((tr) => ({
      code: tr.querySelector('[data-f="option_code"]').value.trim().toUpperCase(),
      name: tr.querySelector('[data-f="option_name"]').value.trim(),
      active: tr.querySelector('[data-f="is_active"]').checked,
    }))
    .filter((o) => o.code);
}

function optionSelectHtml(selected, emptyText) {
  const opts = currentOptionCodes();
  const list = opts.map((o) =>
    `<option value="${escapeHtml(o.code)}">${escapeHtml(o.name || o.code)} (${escapeHtml(o.code)})${o.active ? '' : ' (inativa)'}</option>`);
  // mantém um código que sumiu da lista para o usuário ver e trocar
  if (selected && !opts.some((o) => o.code === selected)) {
    list.push(`<option value="${escapeHtml(selected)}">${escapeHtml(selected)} (não está na lista)</option>`);
  }
  return `<option value="">${emptyText}</option>${list.join('')}`;
}

// atualiza "Opção padrão" e as opções das atribuições, mantendo a escolha
function refreshOptionSelects() {
  const def = $('ff-default-option');
  const defValue = def.value || def.dataset.value || '';
  def.innerHTML = optionSelectHtml(defValue, '— Nenhuma —');
  def.value = defValue;
  def.dataset.value = '';

  document.querySelectorAll('#assignmentsBody [data-f="option_code"]').forEach((sel) => {
    const v = sel.value || sel.dataset.value || '';
    sel.innerHTML = optionSelectHtml(v, '— Nenhuma —');
    sel.value = v;
    sel.dataset.value = '';
  });
}

// ─────────────────────────────────────────────────────────────
// Modal: linhas de atribuições
// ─────────────────────────────────────────────────────────────
function addAssignmentRow(a = {}) {
  $('assignmentsBody').insertAdjacentHTML('beforeend', `<tr class="af-assignment-row" data-assignment-id="${a.feature_assignment_id || ''}">
    <td><input type="text" class="af-code" data-f="scope_type" maxlength="30" list="asf-scope-list" value="${escapeHtml(a.scope_type || 'GLOBAL')}" /></td>
    <td><input type="number" data-f="scope_id" min="1" step="1" value="${a.scope_id ?? 1}" /></td>
    <td><select data-f="option_code" data-value="${escapeHtml(a.option_code || '')}"></select></td>
    <td class="af-e-check"><input type="checkbox" data-f="is_enabled" ${a.is_enabled === false ? '' : 'checked'} /></td>
    <td><input type="datetime-local" data-f="starts_at" /></td>
    <td><input type="datetime-local" data-f="ends_at" /></td>
    <td><input type="text" class="af-json" data-f="custom_value" value="${escapeHtml(jsonText(a.custom_value))}" placeholder="Opcional" title='JSON. Ex.: 10, "texto" ou {"chave": 1}' /></td>
    <td><button type="button" class="af-del-btn" data-del="assignment" title="Remover atribuição">🗑</button></td>
  </tr>`);

  const tr = $('assignmentsBody').lastElementChild;
  const starts = tr.querySelector('[data-f="starts_at"]');
  const ends = tr.querySelector('[data-f="ends_at"]');
  enhanceBrDateTime(starts);
  enhanceBrDateTime(ends);
  starts.value = toLocalInput(a.starts_at);
  ends.value = toLocalInput(a.ends_at);
}

// ─────────────────────────────────────────────────────────────
// Modal: abrir
// ─────────────────────────────────────────────────────────────
function showDefaultField(type) {
  document.querySelectorAll('#featureForm [data-default]').forEach((el) => {
    el.hidden = el.dataset.default !== type;
  });
}

// ─────────────────────────────────────────────────────────────
// Arquivos para baixar por funcionalidade (modelos de importação etc.)
// ─────────────────────────────────────────────────────────────
const FEATURE_FILES = Object.freeze({
  CUSTOMERS_EXCEL_IMPORT: {
    hint: 'Planilhas da importação de clientes (Lista de Clientes > Importar Excel). O exemplo tem 5 clientes fictícios para teste.',
    files: [
      { label: 'Modelo para importar', url: '/api/customers/import/template', filename: 'modelo-importar-clientes.xlsx' },
      { label: 'Exemplo preenchido', url: '/api/customers/import/example', filename: 'exemplo-importar-clientes.xlsx' },
    ],
  },
  IMPLANTACAO_EXCEL_IMPORT: {
    hint: 'Planilhas de cada importação da implantação (tela Configurações > Implantação ou botão Importar Excel de cada cadastro). Os exemplos têm dados fictícios para teste.',
    files: [
      { label: 'Modelo clientes', url: '/api/customers/import/template', filename: 'modelo-importar-clientes.xlsx' },
      { label: 'Exemplo clientes', url: '/api/customers/import/example', filename: 'exemplo-importar-clientes.xlsx' },
      { label: 'Modelo fornecedores', url: '/api/excel-import/suppliers/template', filename: 'modelo-importar-fornecedores.xlsx' },
      { label: 'Exemplo fornecedores', url: '/api/excel-import/suppliers/example', filename: 'exemplo-importar-fornecedores.xlsx' },
      { label: 'Modelo fabricantes', url: '/api/excel-import/manufacturers/template', filename: 'modelo-importar-fabricantes.xlsx' },
      { label: 'Exemplo fabricantes', url: '/api/excel-import/manufacturers/example', filename: 'exemplo-importar-fabricantes.xlsx' },
      { label: 'Modelo produtos', url: '/api/excel-import/products/template', filename: 'modelo-importar-produtos.xlsx' },
      { label: 'Exemplo produtos', url: '/api/excel-import/products/example', filename: 'exemplo-importar-produtos.xlsx' },
      { label: 'Modelo preços', url: '/api/excel-import/prices/template', filename: 'modelo-importar-precos.xlsx' },
      { label: 'Exemplo preços', url: '/api/excel-import/prices/example', filename: 'exemplo-importar-precos.xlsx' },
      { label: 'Modelo transportadoras', url: '/api/excel-import/transporters/template', filename: 'modelo-importar-transportadoras.xlsx' },
      { label: 'Exemplo transportadoras', url: '/api/excel-import/transporters/example', filename: 'exemplo-importar-transportadoras.xlsx' },
      { label: 'Modelo estoque inicial', url: '/api/excel-import/stock/template', filename: 'modelo-importar-estoque-inicial.xlsx' },
      { label: 'Exemplo estoque inicial', url: '/api/excel-import/stock/example', filename: 'exemplo-importar-estoque-inicial.xlsx' },
      { label: 'Modelo contas a receber', url: '/api/excel-import/receivables/template', filename: 'modelo-importar-contas-a-receber.xlsx' },
      { label: 'Exemplo contas a receber', url: '/api/excel-import/receivables/example', filename: 'exemplo-importar-contas-a-receber.xlsx' },
      { label: 'Modelo contas a pagar', url: '/api/excel-import/payables/template', filename: 'modelo-importar-contas-a-pagar.xlsx' },
      { label: 'Exemplo contas a pagar', url: '/api/excel-import/payables/example', filename: 'exemplo-importar-contas-a-pagar.xlsx' },
    ],
  },
});

const DOWNLOAD_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>';

function renderFeatureFiles(code) {
  const section = $('afFilesSection');
  if (!section) return;
  const cfg = FEATURE_FILES[String(code || '').toUpperCase()];
  if (!cfg) {
    section.style.display = 'none';
    $('afFilesList').innerHTML = '';
    return;
  }
  $('afFilesList').innerHTML = cfg.files.map((f, i) => `<button type="button" class="btn btn-load btn-sm" data-file-idx="${i}" title="Baixar ${escapeHtml(f.filename)}">${DOWNLOAD_ICON}<span>${escapeHtml(f.label)}</span></button>`).join('');
  $('afFilesHint').textContent = cfg.hint || '';
  $('afFilesList').querySelectorAll('[data-file-idx]').forEach((btn) => {
    btn.addEventListener('click', () => void downloadFeatureFile(cfg.files[Number(btn.dataset.fileIdx)], btn));
  });
  section.style.display = '';
}

async function downloadFeatureFile(file, btn) {
  btn.disabled = true;
  try {
    const res = await fetch(file.url, { headers: authHeaders(), credentials: 'include' });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } catch (error) {
    showError(error);
  } finally {
    btn.disabled = false;
  }
}

async function openFeatureModal(row = null) {
  let options = [];
  let assignments = [];
  if (row) {
    const [o, a] = await Promise.all([
      fetchJSON(`${API}/options?featureId=${row.feature_id}&includeInactive=true`),
      fetchJSON(`${API}/assignments?featureId=${row.feature_id}`),
    ]);
    options = o.data || [];
    assignments = a.data || [];
  }

  $('ff-id').value = row?.feature_id || '';
  $('ff-code').value = row?.feature_code || '';
  $('ff-name').value = row?.feature_name || '';
  $('ff-type').value = row?.value_type || 'OPTION';
  $('ff-active').value = row && !row.is_active ? 'false' : 'true';
  $('ff-description').value = row?.description || '';

  const v = row?.default_value ?? null;
  const type = $('ff-type').value;
  $('ff-default-bool').value = type === 'BOOLEAN' && typeof v === 'boolean' ? String(v) : '';
  $('ff-default-number').value = type === 'NUMBER' && v !== null ? v : '';
  $('ff-default-text').value = type === 'TEXT' && v !== null ? String(v) : '';
  $('ff-default-json').value = type === 'JSON' ? jsonText(v) : '';
  $('ff-default-option').value = '';
  $('ff-default-option').dataset.value = type === 'OPTION' ? (v?.optionCode || '') : '';

  $('optionsBody').innerHTML = options.map(optionRowHtml).join('');
  $('assignmentsBody').innerHTML = '';
  assignments.forEach(addAssignmentRow);
  syncEmptyRows();
  refreshOptionSelects();

  showDefaultField(type);
  renderFeatureFiles(row?.feature_code);
  $('featureModalTitle').textContent = row
    ? `Funcionalidade #${row.feature_id}: ${row.feature_code}`
    : 'Nova funcionalidade';
  Modal.open('featureModal', { focusSelector: '#ff-name' });
}

// ─────────────────────────────────────────────────────────────
// Modal: salvar tudo
// ─────────────────────────────────────────────────────────────
function readDefaultValue(type) {
  if (type === 'OPTION') {
    const code = $('ff-default-option').value;
    return code ? { optionCode: code } : null;
  }
  if (type === 'BOOLEAN') {
    const v = $('ff-default-bool').value;
    return v === '' ? null : v === 'true';
  }
  if (type === 'NUMBER') {
    const v = $('ff-default-number').value;
    return v === '' ? null : Number(v);
  }
  if (type === 'TEXT') return $('ff-default-text').value.trim() || null;
  return parseJsonField($('ff-default-json').value, 'Valor padrão');
}

function readOptions() {
  return [...document.querySelectorAll('#optionsBody .af-option-row')].map((tr, i) => {
    const f = (name) => tr.querySelector(`[data-f="${name}"]`);
    const code = f('option_code').value.trim().toUpperCase();
    const label = `Opção ${code || `da linha ${i + 1}`}`;
    const config = parseJsonField(f('option_config').value, `${label}, configuração`);
    if (config !== null && (typeof config !== 'object' || Array.isArray(config))) {
      throw new Error(`${label}: a configuração deve ser um objeto JSON, ex.: {"chave": "valor"}.`);
    }
    if (!code || !f('option_name').value.trim()) throw new Error(`Informe o código e o nome da opção da linha ${i + 1}.`);
    return {
      feature_option_id: Number(tr.dataset.optionId) || null,
      option_code: code,
      option_name: f('option_name').value.trim(),
      description: f('description').value.trim() || null,
      option_config: config ?? {},
      sort_order: Number(f('sort_order').value) || 0,
      is_active: f('is_active').checked,
    };
  });
}

function readAssignments() {
  return [...document.querySelectorAll('#assignmentsBody .af-assignment-row')].map((tr, i) => {
    const f = (name) => tr.querySelector(`[data-f="${name}"]`);
    const scopeType = f('scope_type').value.trim().toUpperCase() || 'GLOBAL';
    const scopeId = Number(f('scope_id').value);
    const label = `Atribuição ${scopeType} #${f('scope_id').value || '?'}`;
    if (!Number.isInteger(scopeId) || scopeId <= 0) throw new Error(`${label}: o ID do escopo deve ser um inteiro maior que zero.`);
    const startsAt = fromLocalInput(f('starts_at').value);
    const endsAt = fromLocalInput(f('ends_at').value);
    if (startsAt && endsAt && endsAt <= startsAt) throw new Error(`${label}: a data de fim deve ser depois da data de início.`);
    return {
      feature_assignment_id: Number(tr.dataset.assignmentId) || null,
      scope_type: scopeType,
      scope_id: scopeId,
      option_code: f('option_code').value || null,
      is_enabled: f('is_enabled').checked,
      starts_at: startsAt,
      ends_at: endsAt,
      custom_value: parseJsonField(f('custom_value').value, `${label}, valor personalizado`),
    };
  });
}

async function saveFeature(event) {
  event.preventDefault();
  const id = $('ff-id').value;
  const type = $('ff-type').value;

  let payload;
  try {
    payload = {
      feature: {
        feature_code: $('ff-code').value.trim().toUpperCase(),
        feature_name: $('ff-name').value.trim(),
        value_type: type,
        default_value: readDefaultValue(type),
        is_active: $('ff-active').value === 'true',
        description: $('ff-description').value.trim() || null,
      },
      options: readOptions(),
      assignments: readAssignments(),
    };
  } catch (error) {
    return warn(error.message);
  }
  if (!payload.feature.feature_code || !payload.feature.feature_name) return warn('Informe o código e o nome da funcionalidade.');

  await fetchJSON(id ? `${API}/features-full/${id}` : `${API}/features-full`, {
    method: id ? 'PUT' : 'POST',
    body: JSON.stringify(payload),
  });
  Modal.close('featureModal');
  showCenterModal({ variant: 'success', title: 'Sucesso', message: 'Funcionalidade, opções e atribuições salvas.' });
  await load();
}

// ─────────────────────────────────────────────────────────────
// Excluir funcionalidade
// ─────────────────────────────────────────────────────────────
async function removeFeature(row) {
  const ok = await showCenterModal({
    variant: 'warning',
    title: 'Confirmar exclusão',
    message: `Excluir a funcionalidade "${row.feature_code}"? Antes, remova as opções e as atribuições dela no modal.`,
    okText: 'Sim, excluir',
    closeText: 'Cancelar',
  });
  if (ok !== true) return;

  await fetchJSON(`${API}/features/${row.feature_id}`, { method: 'DELETE' });
  await load();
}

// ─────────────────────────────────────────────────────────────
// Eventos
// ─────────────────────────────────────────────────────────────
function bindEvents() {
  $('afSearch').addEventListener('input', render);
  $('afStatus').addEventListener('change', render);
  $('btnNew').addEventListener('click', () => openFeatureModal().catch(showError));

  $('ff-type').addEventListener('change', (e) => showDefaultField(e.target.value));

  // Trocar a opção padrão leva a mesma opção para todas as atribuições:
  // os módulos leem a atribuição (GLOBAL #1 etc.), então o sistema todo
  // passa a funcionar com a nova opção ao salvar.
  $('ff-default-option').addEventListener('change', (e) => {
    const code = e.target.value;
    let rows = document.querySelectorAll('#assignmentsBody .af-assignment-row');
    if (!code) return;
    if (!rows.length) {
      // sem atribuição: cria a GLOBAL #1 para a opção valer de fato
      addAssignmentRow({ scope_type: 'GLOBAL', scope_id: 1, option_code: code });
      syncEmptyRows();
      refreshOptionSelects();
      rows = document.querySelectorAll('#assignmentsBody .af-assignment-row');
    }
    rows.forEach((tr) => {
      const sel = tr.querySelector('[data-f="option_code"]');
      sel.value = code;
      tr.classList.add('af-row-synced');
      setTimeout(() => tr.classList.remove('af-row-synced'), 1200);
    });
  });

  $('btnAddOption').addEventListener('click', () => {
    $('optionsBody').insertAdjacentHTML('beforeend', optionRowHtml({
      sort_order: (document.querySelectorAll('#optionsBody .af-option-row').length + 1) * 10,
    }));
    syncEmptyRows();
    $('optionsBody').querySelector('.af-option-row:last-of-type [data-f="option_code"]')?.focus();
  });

  $('btnAddAssignment').addEventListener('click', () => {
    const used = new Set([...document.querySelectorAll('#assignmentsBody [data-f="scope_type"]')].map((i) => i.value.trim().toUpperCase()));
    addAssignmentRow({ scope_type: used.has('GLOBAL') ? 'COMPANY' : 'GLOBAL', scope_id: 1 });
    syncEmptyRows();
    refreshOptionSelects();
  });

  // código/nome/ativa das opções mudam os selects de opção
  $('optionsBody').addEventListener('input', (e) => {
    if (e.target.matches('[data-f="option_code"], [data-f="option_name"]')) refreshOptionSelects();
  });
  $('optionsBody').addEventListener('change', (e) => {
    if (e.target.matches('[data-f="is_active"]')) refreshOptionSelects();
  });

  // remover linhas
  $('featureForm').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-del]');
    if (!btn) return;
    btn.closest('tr').remove();
    syncEmptyRows();
    refreshOptionSelects();
  });

  $('featureForm').addEventListener('submit', (e) => saveFeature(e).catch(showError));

  // sem coluna Ações: botão direito + duplo clique (antes 1 clique em qualquer lugar abria o modal)
  const findRow = (tr) => state.features.find((r) => String(r.feature_id) === tr.dataset.id);
  bindRowContextMenu($('afBody'), {
    rowSelector: 'tr[data-id]',
    onDoubleClick: (tr) => { const row = findRow(tr); if (row) openFeatureModal(row).catch(showError); },
    getItems: (tr) => {
      const row = findRow(tr);
      if (!row) return [];
      return [
        { label: 'Editar', icon: 'edit', onSelect: () => openFeatureModal(row).catch(showError) },
        { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => removeFeature(row).catch(showError) },
      ];
    },
  });
}

Modal.setup();
bindEvents();
load().catch(showError);
