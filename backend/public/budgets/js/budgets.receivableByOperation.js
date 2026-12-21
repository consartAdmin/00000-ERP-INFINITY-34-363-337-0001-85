// ╔══════════════════════════════════════════════════════════════════════╗
// ║ budgets.receivableByOperation.js — Financeiro por operação          ║
// ║ Sub-modal dos ⚙ Parâmetros globais: plano de contas, tipo de        ║
// ║ documento e banco dos títulos do Contas a Receber por operação      ║
// ║ (Venda Direta, Nota Fiscal — padrão e cada operação fiscal da NF-e) ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { $, budgetSettings } from './budgets.core.js';
import { authHeaders, fetchSafe, toast } from './budgets.infra.js';
import { loadActiveBankAccounts, getBankAccountLabel } from './budgets.bankAccounts.js';

const FIELDS = ['chart_account_id', 'document_type_id', 'bank_account_id'];

// Contas do plano para o que vem junto com o recebimento
const FINANCIAL_ROWS = [
  { key: 'fines_interest', title: 'Multa e juros recebidos', subtitle: 'Boleto ou PIX pago com atraso' },
  { key: 'asaas_fee', title: 'Tarifa do Asaas', subtitle: 'Sai do Caixa junto com cada recebimento' },
];

let draft = null;
let lists = null;

const clone = (v) => JSON.parse(JSON.stringify(v ?? {}));

function optionalId(value) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function normalizeEntry(entry) {
  const out = {};
  for (const f of FIELDS) out[f] = optionalId(entry?.[f]);
  return out;
}

export function normalizeReceivableByOperation(value) {
  const src = value && typeof value === 'object' ? value : {};
  const operations = {};
  for (const [key, entry] of Object.entries(src.operations || {})) {
    const id = optionalId(key);
    const norm = normalizeEntry(entry);
    if (id && FIELDS.some((f) => norm[f] != null)) operations[String(id)] = norm;
  }
  const financial = {};
  for (const { key } of FINANCIAL_ROWS) financial[key] = optionalId(src.financial?.[key]);
  return {
    direct_sale: normalizeEntry(src.direct_sale),
    nfe_default: normalizeEntry(src.nfe_default),
    operations,
    financial,
  };
}

function rowsFrom(json) {
  if (Array.isArray(json)) return json;
  for (const key of ['rows', 'items', 'data']) {
    if (Array.isArray(json?.[key])) return json[key];
  }
  return [];
}

async function getJson(url) {
  const out = await fetchSafe(url, { method: 'GET', headers: authHeaders() });
  if (!out.ok) throw new Error(out.json?.error || `Falha ao carregar ${url}`);
  return out.json;
}

async function loadLists() {
  if (lists) return lists;

  const [operations, charts, docTypes, banks] = await Promise.all([
    getJson('/api/nfe-operation-types?active=true&limit=500&offset=0').then(rowsFrom).catch(() => []),
    getJson('/api/accounts-receivable/chart-of-accounts').then(rowsFrom).catch(() => []),
    getJson('/api/accounts-receivable/cash-document-types').then(rowsFrom).catch(() => []),
    Promise.resolve(loadActiveBankAccounts()).catch(() => []),
  ]);

  lists = {
    operations: operations
      .filter((r) => r && r.operation_type_id != null)
      .map((r) => ({
        id: Number(r.operation_type_id),
        code: String(r.code || ''),
        name: String(r.name || ''),
        generatesReceivable: r.generates_receivable !== false,
      })),
    chart_account_id: charts
      .filter((r) => r?.id != null && r.code)
      .map((r) => ({ value: r.id, label: `${r.code} — ${r.description || r.name || ''}` })),
    document_type_id: docTypes
      .filter((r) => r?.id != null && r.name && r.is_active !== false)
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'pt-BR', { sensitivity: 'base' }))
      .map((r) => ({ value: r.id, label: r.name })),
    bank_account_id: (banks || [])
      .filter((a) => a?.id != null)
      .map((a) => ({ value: a.id, label: getBankAccountLabel(a) })),
  };
  return lists;
}

function buildSelect(field, selected, emptyLabel, rowKey) {
  const select = document.createElement('select');
  select.dataset.field = field;
  select.dataset.row = rowKey;
  select.add(new Option(emptyLabel, ''));

  let found = selected == null;
  for (const opt of lists[field] || []) {
    if (String(opt.value) === String(selected)) found = true;
    select.add(new Option(opt.label, String(opt.value)));
  }
  // Mantém visível um valor salvo que saiu do cadastro.
  if (!found) select.add(new Option(`#${selected} (inativo)`, String(selected)));

  select.value = selected == null ? '' : String(selected);
  return select;
}

function buildRow({ key, title, subtitle, entry, emptyLabel, off }) {
  const tr = document.createElement('tr');
  if (off) tr.classList.add('is-off');

  const tdOp = document.createElement('td');
  tdOp.className = 'fin-op-name';
  const strong = document.createElement('strong');
  strong.textContent = title;
  const small = document.createElement('small');
  small.textContent = subtitle;
  tdOp.append(strong, small);
  tr.append(tdOp);

  if (off) {
    const td = document.createElement('td');
    td.colSpan = 3;
    td.className = 'fin-op-off';
    td.textContent = 'Esta operação não gera contas a receber (pode ligar em Operações fiscais da NF-e).';
    tr.append(td);
    return tr;
  }

  for (const field of FIELDS) {
    const td = document.createElement('td');
    td.append(buildSelect(field, entry?.[field] ?? null, emptyLabel, key));
    tr.append(td);
  }
  return tr;
}

function renderTable() {
  const body = $('#finOpBody');
  if (!body) return;
  body.replaceChildren();

  body.append(buildRow({
    key: 'direct_sale',
    title: 'Venda Direta',
    subtitle: 'Sem NF-e (ticket)',
    entry: draft.direct_sale,
    emptyLabel: '(não preencher)',
  }));

  body.append(buildRow({
    key: 'nfe_default',
    title: 'Nota Fiscal — padrão',
    subtitle: 'Qualquer NF-e sem regra própria abaixo',
    entry: draft.nfe_default,
    emptyLabel: '(não preencher)',
  }));

  for (const op of lists.operations) {
    body.append(buildRow({
      key: `op:${op.id}`,
      title: op.code || `#${op.id}`,
      subtitle: op.name,
      entry: draft.operations[String(op.id)],
      emptyLabel: '(usar padrão NF-e)',
      off: !op.generatesReceivable,
    }));
  }
}

function renderFinancialTable() {
  const body = $('#finOpFinancialBody');
  if (!body) return;
  body.replaceChildren();
  for (const row of FINANCIAL_ROWS) {
    const tr = document.createElement('tr');
    const tdOp = document.createElement('td');
    tdOp.className = 'fin-op-name';
    const strong = document.createElement('strong');
    strong.textContent = row.title;
    const small = document.createElement('small');
    small.textContent = row.subtitle;
    tdOp.append(strong, small);
    const td = document.createElement('td');
    td.append(buildSelect('chart_account_id', draft.financial?.[row.key] ?? null, '(conta da venda)', `fin:${row.key}`));
    tr.append(tdOp, td);
    body.append(tr);
  }
}

function readTable() {
  const next = normalizeReceivableByOperation(draft);
  document.querySelectorAll('#finOpBody select[data-field]').forEach((select) => {
    const { field, row } = select.dataset;
    const value = optionalId(select.value);
    if (row === 'direct_sale' || row === 'nfe_default') {
      next[row][field] = value;
    } else if (row.startsWith('op:')) {
      const id = row.slice(3);
      next.operations[id] = { ...normalizeEntry(next.operations[id]), [field]: value };
    }
  });
  document.querySelectorAll('#finOpFinancialBody select[data-field]').forEach((select) => {
    const key = String(select.dataset.row || '').slice(4);
    if (key) next.financial[key] = optionalId(select.value);
  });
  return normalizeReceivableByOperation(next);
}

function countConfigured(cfg) {
  const has = (e) => FIELDS.some((f) => e?.[f] != null);
  return (has(cfg.direct_sale) ? 1 : 0)
    + (has(cfg.nfe_default) ? 1 : 0)
    + Object.values(cfg.operations).filter(has).length
    + Object.values(cfg.financial || {}).filter((v) => v != null).length;
}

export function updateReceivableByOperationSummary() {
  const el = $('#finOpSummary');
  if (!el) return;
  const n = countConfigured(normalizeReceivableByOperation(draft || budgetSettings.receivable_by_operation));
  el.textContent = n === 0
    ? 'Nenhuma operação configurada'
    : n === 1 ? '1 operação configurada' : `${n} operações configuradas`;
  el.classList.toggle('is-empty', n === 0);
}

export function resetReceivableByOperationDraft() {
  draft = null;
  updateReceivableByOperationSummary();
}

// Valor a enviar no Salvar dos Parâmetros globais.
export function getReceivableByOperationPayload() {
  return normalizeReceivableByOperation(draft || budgetSettings.receivable_by_operation);
}

function show(open) {
  $('#finOpBackdrop')?.classList.toggle('hidden', !open);
  $('#finOpModal')?.classList.toggle('hidden', !open);
}

export function initReceivableByOperation() {
  ['#finOpBackdrop', '#finOpModal'].forEach((sel) => {
    const el = $(sel);
    if (el && el.parentElement !== document.body) document.body.appendChild(el);
  });

  $('#btnReceivableByOperation')?.addEventListener('click', async (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (!draft) draft = normalizeReceivableByOperation(clone(budgetSettings.receivable_by_operation));
    try {
      lists = null; // recarrega: cadastros podem ter mudado
      await loadLists();
    } catch (error) {
      toast.error('Financeiro por operação', error?.message || 'Não foi possível carregar os cadastros.');
      return;
    }
    renderTable();
    renderFinancialTable();
    show(true);
  });

  $('#btnApplyFinOp')?.addEventListener('click', () => {
    draft = readTable();
    updateReceivableByOperationSummary();
    show(false);
  });

  ['#btnCloseFinOp', '#btnCancelFinOp', '#finOpBackdrop']
    .forEach((sel) => $(sel)?.addEventListener('click', () => show(false)));
}
