/* ╔══════════════════════════════════════════════════════════════════╗
   ║ inboundInvoices.operations.js — Operações de entrada             ║
   ║ CONSART ERP | compartilhado front (ESM) + backend                ║
   ║ Cada operação (Compra para revenda, Uso e consumo...) define o   ║
   ║ plano de contas, categoria, subcategoria, grupo e tipo de        ║
   ║ documento dos títulos que a nota gera no Contas a Pagar.         ║
   ║ Fica dentro dos parâmetros da engrenagem (inboundCostSettings).  ║
   ╚══════════════════════════════════════════════════════════════════╝ */

'use strict';

// Campos financeiros que a operação leva para o Contas a Pagar
export const OPERATION_ID_FIELDS = Object.freeze([
  'chart_account_id',
  'category_id',
  'subcategory_id',
  'document_type_id',
]);

// Grupos do Contas a Pagar (accountsPayable.groups.js → group_override)
export const OPERATION_PAYABLE_GROUPS = Object.freeze([
  { key: 'FORNECEDORES', label: 'Fornecedores (mercadorias)' },
  { key: 'OPERACIONAIS', label: 'Despesas operacionais' },
  { key: 'IMPOSTOS', label: 'Impostos e Tributos' },
  { key: 'PARCELAMENTOS', label: 'Parcelamentos' },
  { key: 'RH', label: 'R.H / Folha' },
  { key: 'FINANCEIRO', label: 'Financeiro e bancário' },
  { key: 'OUTROS', label: 'Outros / sem grupo' },
]);

const GROUP_KEYS = new Set(OPERATION_PAYABLE_GROUPS.map((g) => g.key));

export const DEFAULT_INBOUND_OPERATIONS = Object.freeze([
  { code: 'COMPRA_REVENDA', name: 'Compra para revenda', payable_group: null },
  { code: 'COMPRA_INDUSTRIALIZACAO', name: 'Compra para industrialização', payable_group: null },
  { code: 'USO_CONSUMO', name: 'Uso e consumo', payable_group: null },
  { code: 'IMOBILIZADO', name: 'Ativo imobilizado', payable_group: null },
  { code: 'BONIFICACAO', name: 'Bonificação recebida', payable_group: null },
  { code: 'DEVOLUCAO_VENDA', name: 'Devolução de venda', payable_group: null },
  { code: 'OUTRAS_ENTRADAS', name: 'Outras entradas', payable_group: null },
]);

export const DEFAULT_INBOUND_OPERATION_CODE = 'COMPRA_REVENDA';

function optionalId(value) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function normalizeOperationCode(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 30);
}

export function normalizePayableGroup(value) {
  const key = String(value ?? '').trim().toUpperCase();
  return GROUP_KEYS.has(key) ? key : null;
}

function normalizeOperation(raw) {
  const code = normalizeOperationCode(raw?.code || raw?.name);
  const name = String(raw?.name ?? '').trim().slice(0, 80);
  if (!code || !name) return null;
  const out = { code, name };
  for (const f of OPERATION_ID_FIELDS) out[f] = optionalId(raw?.[f]);
  // subcategoria sem categoria não faz sentido
  if (!out.category_id) out.subcategory_id = null;
  out.payable_group = normalizePayableGroup(raw?.payable_group);
  out.active = raw?.active !== false;
  return out;
}

/** Lista de operações: a salva (ou a padrão de fábrica), sem códigos repetidos. */
export function normalizeInboundOperations(raw) {
  const src = Array.isArray(raw) ? raw : DEFAULT_INBOUND_OPERATIONS;
  const seen = new Set();
  const out = [];
  for (const entry of src) {
    const op = normalizeOperation(entry);
    if (!op || seen.has(op.code)) continue;
    seen.add(op.code);
    out.push(op);
  }
  return out;
}

/** Operação padrão das notas novas (precisa existir e estar ativa). */
export function normalizeDefaultOperation(value, operations = []) {
  const code = normalizeOperationCode(value);
  const active = operations.filter((op) => op.active);
  if (code && active.some((op) => op.code === code)) return code;
  if (value !== undefined && value !== null && String(value).trim() === '') return '';
  return active.find((op) => op.code === DEFAULT_INBOUND_OPERATION_CODE)?.code
    || active[0]?.code
    || '';
}

/** Código da operação da nota: a gravada nela ou a padrão dos parâmetros. */
export function effectiveOperationCode(invoiceCode, settings = {}) {
  const code = normalizeOperationCode(invoiceCode);
  return code || settings.default_operation || '';
}

export function findOperation(settings = {}, code = '') {
  const c = normalizeOperationCode(code);
  if (!c) return null;
  return (settings.operations || []).find((op) => op.code === c) || null;
}

/** Quantos campos financeiros a operação preenche. */
export function operationFilledCount(op) {
  if (!op) return 0;
  return OPERATION_ID_FIELDS.filter((f) => op[f] != null).length + (op.payable_group ? 1 : 0);
}
