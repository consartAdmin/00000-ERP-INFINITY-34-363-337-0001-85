// ╔══════════════════════════════════════════════════════════════════════════╗
// ║ inboundCost.repository.js — CONSART ERP | Notas de Entrada              ║
// ║ Composição do custo: colunas do CT-e, parâmetros e leitura do XML CT-e   ║
// ╚══════════════════════════════════════════════════════════════════════════╝

'use strict';

import { parseStringPromise } from 'xml2js';

import { TB_INVOICES, TB_III, q } from './_shared.js';
import {
  DEFAULT_COST_SETTINGS,
  normalizeCostSettings,
} from '../../public/inboundInvoices/js/inboundInvoices.cost.js';

const TB_COST_SETTINGS = 'public."inboundCostSettings"';

export const CTE_HEADER_COLUMNS = Object.freeze([
  'cte_access_key',
  'cte_number',
  'cte_carrier_name',
  'cte_carrier_tax_id',
  'cte_total_value',
  'cte_freight_value',
  'cte_apportion',
  // Outras despesas digitadas na nota (rateadas como o CT-e)
  'manual_other_expenses',
]);

let ensurePromise = null;

/** Cria (uma vez por processo) as colunas e a tabela de parâmetros do custo. */
export function ensureCostColumns() {
  ensurePromise ??= (async () => {
    await q(`ALTER TABLE ${TB_INVOICES}
      ADD COLUMN IF NOT EXISTS cte_access_key VARCHAR(44),
      ADD COLUMN IF NOT EXISTS cte_number VARCHAR(20),
      ADD COLUMN IF NOT EXISTS cte_carrier_name VARCHAR(160),
      ADD COLUMN IF NOT EXISTS cte_carrier_tax_id VARCHAR(20),
      ADD COLUMN IF NOT EXISTS cte_total_value NUMERIC(15,2),
      ADD COLUMN IF NOT EXISTS cte_freight_value NUMERIC(15,2) DEFAULT 0,
      ADD COLUMN IF NOT EXISTS cte_apportion VARCHAR(10),
      ADD COLUMN IF NOT EXISTS manual_other_expenses NUMERIC(15,2) DEFAULT 0`);

    await q(`ALTER TABLE ${TB_III}
      ADD COLUMN IF NOT EXISTS cte_freight_share NUMERIC(15,4),
      ADD COLUMN IF NOT EXISTS final_total_cost NUMERIC(15,4),
      ADD COLUMN IF NOT EXISTS final_unit_cost NUMERIC(18,6),
      ADD COLUMN IF NOT EXISTS cost_breakdown JSONB`);

    await q(`CREATE TABLE IF NOT EXISTS ${TB_COST_SETTINGS} (
      id SMALLINT PRIMARY KEY DEFAULT 1,
      settings JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT
    )`);
  })().catch((err) => {
    ensurePromise = null;
    throw err;
  });
  return ensurePromise;
}

export async function getCostSettings(client = null) {
  await ensureCostColumns();
  const runner = client || { query: q };
  const r = await runner.query(`SELECT settings FROM ${TB_COST_SETTINGS} WHERE id = 1`);
  return normalizeCostSettings(r.rows[0]?.settings || DEFAULT_COST_SETTINGS);
}

export async function saveCostSettings(raw, userName = null) {
  await ensureCostColumns();
  const settings = normalizeCostSettings(raw);
  await q(
    `INSERT INTO ${TB_COST_SETTINGS} (id, settings, updated_at, updated_by)
     VALUES (1, $1::jsonb, NOW(), $2)
     ON CONFLICT (id) DO UPDATE
       SET settings = EXCLUDED.settings, updated_at = NOW(), updated_by = EXCLUDED.updated_by`,
    [JSON.stringify(settings), userName]
  );
  return settings;
}

function first(node) {
  return Array.isArray(node) ? node[0] : node;
}

function text(node) {
  const v = first(node);
  if (v === undefined || v === null) return '';
  if (typeof v === 'object') return String(v._ ?? '').trim();
  return String(v).trim();
}

function money(node) {
  const n = Number(String(text(node)).replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

function findInfCte(parsed) {
  const root = parsed?.cteProc || parsed?.CTeProc || parsed;
  const cte = first(root?.CTe) || first(parsed?.CTe);
  return first(cte?.infCte) || null;
}

/** Lê o XML do CT-e: valor da prestação, carga, transportadora e NF-es citadas. */
export async function parseCteXml(xmlContent) {
  const parsed = await parseStringPromise(xmlContent, { explicitArray: true, trim: true });
  const inf = findInfCte(parsed);
  if (!inf) {
    const e = new Error('O arquivo não é um XML de CT-e (infCte não encontrado).');
    e.code = 'INFCTE_NOT_FOUND';
    throw e;
  }

  const root = parsed?.cteProc || parsed?.CTeProc || {};
  const protKey = text(first(first(root?.protCTe)?.infProt)?.chCTe);
  const idKey = String(inf?.$?.Id || '').replace(/\D/g, '');
  const ide = first(inf.ide) || {};
  const emit = first(inf.emit) || {};
  const vPrest = first(inf.vPrest) || {};
  const norm = first(inf.infCTeNorm) || {};
  const carga = first(norm.infCarga) || {};
  const infDoc = first(norm.infDoc) || {};

  const nfeKeys = (infDoc.infNFe || [])
    .map((n) => text(n?.chave).replace(/\D/g, ''))
    .filter((k) => k.length === 44);

  return {
    cte_access_key: (protKey || idKey || '').replace(/\D/g, '').slice(0, 44) || null,
    cte_number: text(ide.nCT) || null,
    cte_carrier_name: text(emit.xNome) || null,
    cte_carrier_tax_id: text(emit.CNPJ) || text(emit.CPF) || null,
    cte_total_value: money(vPrest.vTPrest),
    cargo_value: money(carga.vCarga),
    nfe_keys: Array.from(new Set(nfeKeys)),
  };
}

/** Totais (vNF) das notas de entrada já importadas, por chave. */
export async function findInvoiceTotalsByKeys(keys = []) {
  const list = (keys || []).filter(Boolean);
  if (!list.length) return {};
  const r = await q(
    `SELECT access_key, total_amount FROM ${TB_INVOICES} WHERE access_key = ANY($1::text[])`,
    [list]
  );
  const out = {};
  for (const row of r.rows) out[String(row.access_key)] = Number(row.total_amount || 0);
  return out;
}
