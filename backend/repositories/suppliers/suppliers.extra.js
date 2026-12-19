// ╔══════════════════════════════════════════════════════════════════════╗
// ║ suppliers.extra.js — campos das abas Fiscal / Classificações /       ║
// ║ Financeiro do cadastro de fornecedores (colunas criadas sob demanda) ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { cleanString, cleanPositiveInteger } from './suppliers.sanitizers.js';

const upper = (v) => { const s = cleanString(v); return s ? s.toUpperCase() : s; };
const digits = (v) => { const s = cleanString(v); return s ? s.replace(/\D/g, '') || null : s; };
const oneOf = (allowed) => (v) => { const s = upper(v); return s && allowed.includes(s) ? s : (s === undefined ? undefined : null); };
const bool = (v) => {
  if (v === undefined) return undefined;
  if (v === null || v === '') return true;
  return !(v === false || v === 0 || /^(false|0|n|nao|não|inactive|inativo)$/i.test(String(v).trim()));
};
const list = (v) => {
  if (v === undefined) return undefined;
  const arr = Array.isArray(v) ? v : String(v || '').split(',');
  const out = [...new Set(arr.map((x) => String(x || '').trim().toUpperCase()).filter(Boolean))];
  return out.length ? out.join(',') : null;
};

export const SUPPLIER_TYPES = ['FABRICANTE', 'DISTRIBUIDOR', 'REVENDA', 'PRESTADOR DE SERVIÇO', 'TRANSPORTADORA'];

/** name, tipo SQL, normalizador */
export const SUPPLIER_EXTRA_FIELDS = [
  // Dados gerais
  ['trade_name', 'VARCHAR(200)', cleanString],
  ['mobile', 'VARCHAR(20)', cleanString],
  // Fiscal
  ['person_type', 'VARCHAR(2)', oneOf(['PJ', 'PF'])],
  ['ie_indicator', 'VARCHAR(1)', oneOf(['1', '2', '9'])],
  ['municipal_registration', 'VARCHAR(30)', cleanString],
  ['tax_regime', 'VARCHAR(20)', oneOf(['SIMPLES', 'SIMPLES_EXCESSO', 'NORMAL', 'MEI'])],
  ['cnae', 'VARCHAR(12)', cleanString],
  ['ibge_city_code', 'VARCHAR(7)', digits],
  // Classificações
  ['segment', 'VARCHAR(80)', upper],
  ['classification', 'VARCHAR(1)', oneOf(['A', 'B', 'C'])],
  ['is_active', 'BOOLEAN NOT NULL DEFAULT TRUE', bool],
  ['supplier_types', 'VARCHAR(200)', list],
  // Financeiro
  ['document_type_id', 'INTEGER', cleanPositiveInteger],
  ['payment_terms', 'VARCHAR(60)', cleanString],
  ['finance_contact', 'VARCHAR(100)', cleanString],
  ['finance_phone', 'VARCHAR(20)', cleanString],
  ['bank_name', 'VARCHAR(80)', cleanString],
  ['bank_agency', 'VARCHAR(20)', cleanString],
  ['bank_account', 'VARCHAR(30)', cleanString],
  ['pix_key', 'VARCHAR(120)', cleanString],
];

export const SUPPLIER_EXTRA_COLUMNS = SUPPLIER_EXTRA_FIELDS.map(([name]) => name);

/** Normaliza só os campos presentes no payload (undefined = não mexe). */
export function normalizeSupplierExtras(data = {}) {
  const out = {};
  for (const [name, , clean] of SUPPLIER_EXTRA_FIELDS) {
    if (data[name] === undefined) continue;
    const value = clean(data[name]);
    if (value !== undefined) out[name] = value;
  }
  return out;
}

export function mapSupplierExtras(row = {}) {
  const out = {};
  for (const name of SUPPLIER_EXTRA_COLUMNS) out[name] = row[name] ?? null;
  out.is_active = row.is_active !== false;
  out.supplier_types = row.supplier_types ? String(row.supplier_types).split(',').filter(Boolean) : [];
  if (row.document_type_name !== undefined) out.document_type_name = row.document_type_name ?? null;
  return out;
}

let ready = null;
export function ensureSupplierExtraColumns() {
  if (!ready) {
    ready = (async () => {
      const adds = SUPPLIER_EXTRA_FIELDS
        .map(([name, type]) => `ADD COLUMN IF NOT EXISTS ${name} ${type}`)
        .join(',\n        ');
      await pool.query(`ALTER TABLE public."suppliers"\n        ${adds};`);
      await pool.query('CREATE INDEX IF NOT EXISTS idx_suppliers_is_active ON public."suppliers" (is_active);');
    })().catch((err) => { ready = null; throw err; });
  }
  return ready;
}
