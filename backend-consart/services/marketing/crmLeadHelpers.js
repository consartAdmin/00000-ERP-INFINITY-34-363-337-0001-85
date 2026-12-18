// ╔══════════════════════════════════════════════════════════════════════╗
// ║ services/marketing/crmLeadHelpers.js — apoio para criar cards no CRM║
// ║ (origem do lead e 1ª etapa do funil), usado por Meta Leads e WhatsApp║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import crmDealsApi from '../../repositories/crmDeals/crmDeals.index.js';
import { erpTable } from '../../utils/erpCompanyContext.js';

/**
 * Id da origem em "crmLeadSources": usa a primeira que casar com algum dos
 * padrões (ILIKE) e, se nenhuma existir, cria uma com `name`.
 */
export async function resolveLeadSourceId(name, patterns = []) {
  try {
    // Respeita a ordem dos padrões (o primeiro que existir ganha)
    for (const pattern of patterns.length ? patterns : [name]) {
      const { rows } = await pool.query(
        'SELECT id FROM public."crmLeadSources" WHERE name ILIKE $1 ORDER BY id LIMIT 1',
        [pattern],
      );
      if (rows[0]) return rows[0].id;
    }

    const ins = await pool.query(
      `INSERT INTO public."crmLeadSources" (name, is_active, sort_order)
       VALUES ($1, TRUE, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM public."crmLeadSources"))
       RETURNING id`,
      [name],
    );
    return ins.rows[0]?.id ?? null;
  } catch (err) {
    console.warn('[crmLeadHelpers] origem do lead indisponível:', err.message);
    return null;
  }
}

/** Primeira etapa ativa do funil. */
export async function firstStageId() {
  const res = await crmDealsApi.listStages();
  const stages = res?.ok ? res.data || [] : [];
  return stages[0]?.id ?? null;
}

/**
 * Cliente do lead no cadastro de clientes (customersConsart na Consart):
 * procura pelo celular/telefone (últimos 11 dígitos) ou e-mail e, se não
 * achar, cadastra com nome, celular e e-mail. Devolve o customer_id ou null
 * (sem telefone e sem e-mail, ou erro: o card sai sem cliente ligado).
 */
export async function findOrCreateLeadCustomer({ name, phone, email, taxId, company } = {}) {
  const key = phoneKey(phone);
  const mail = String(email || '').trim().toLowerCase();
  const doc = taxIdDigits(taxId);
  if (!key && !mail && !doc) return null;

  const tb = erpTable('public."customers"');
  try {
    const digits = (col) => `right(regexp_replace(COALESCE(${col}, ''), '\\D', '', 'g'), 11)`;
    const docDigits = `regexp_replace(COALESCE(tax_id, ''), '\\D+', '', 'g')`;
    const { rows } = await pool.query(
      `SELECT customer_id FROM ${tb}
        WHERE ($3 <> '' AND ${docDigits} = $3)
           OR ($1 <> '' AND (${digits('mobile_number')} = $1 OR ${digits('phone_number')} = $1))
           OR ($2 <> '' AND lower(email) = $2)
        ORDER BY ($3 <> '' AND ${docDigits} = $3) DESC, (COALESCE(is_active, true)) DESC, customer_id
        LIMIT 1`,
      [key, mail, doc],
    );
    if (rows[0]) return rows[0].customer_id;

    const person = String(name || '').trim();
    const label = String(company || '').trim() || person || formatPhoneBr(phone) || mail || formatTaxId(doc);
    const ins = await pool.query(
      `INSERT INTO ${tb} (trade_name, legal_name, contact_name, mobile_number, email, tax_id, is_active, customer_type)
       VALUES ($1, $1, $2, $3, $4, $5, TRUE, $6)
       RETURNING customer_id`,
      [label.slice(0, 255), person.slice(0, 150) || null, formatPhoneBr(phone) || null, mail || null,
        doc ? formatTaxId(doc) : null, doc.length === 14 ? 'J' : 'F'],
    );
    return ins.rows[0]?.customer_id ?? null;
  } catch (err) {
    console.warn('[crmLeadHelpers] cliente do lead não cadastrado:', err.message);
    return null;
  }
}

/**
 * Cria o card; devolve { ok, id, customerId, error }.
 * Com payload.contact = { name, phone, email }, liga (ou cadastra) o cliente.
 */
export async function createCrmCard({ contact, ...payload }) {
  if (contact && !payload.customer_id) {
    payload.customer_id = await findOrCreateLeadCustomer(contact);
  }
  const res = await crmDealsApi.createDeal(payload);
  if (res?.ok) return { ok: true, id: res.data?.id ?? null, customerId: payload.customer_id ?? null };
  return { ok: false, error: String(res?.error || 'erro desconhecido').slice(0, 500) };
}

/** Só os dígitos do CNPJ (14) ou CPF (11); vazio se não parecer um documento. */
export function taxIdDigits(value) {
  const d = String(value || '').replace(/\D/g, '');
  return d.length === 14 || d.length === 11 ? d : '';
}

/** CNPJ "12.345.678/0001-90" ou CPF "123.456.789-01"; senão, o texto como veio. */
export function formatTaxId(value) {
  const d = String(value || '').replace(/\D/g, '');
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return String(value || '').trim();
}

/** Últimos 11 dígitos do telefone (DDD + número), para comparar formatos diferentes. */
export function phoneKey(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-11) : '';
}

/**
 * Telefone legível no padrão dos cards do CRM: "(68) 9 9439-1234".
 * Fora do Brasil: "+1 6315551181". Vazio se não houver número.
 */
export function formatPhoneBr(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('55') && d.length >= 12) d = d.slice(2);
  // 11 dígitos começando com 1 e sem o 9 do celular: número dos EUA/Canadá (+1)
  else if (d.length > 11 || (d.length === 11 && d.startsWith('1') && d[2] !== '9')) return `+${d}`;
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d[2]} ${d.slice(3, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `+${d}`;
}

/** Nome do card com o telefone junto (o card do CRM não tem campo de telefone). */
export function cardName(name, phone) {
  const n = String(name || '').trim();
  const p = formatPhoneBr(phone);
  if (n && p && !n.includes(p)) return `${n} ${p}`.slice(0, 200);
  return (n || p || '').slice(0, 200);
}
