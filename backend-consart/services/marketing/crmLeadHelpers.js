// ╔══════════════════════════════════════════════════════════════════════╗
// ║ services/marketing/crmLeadHelpers.js — apoio para criar cards no CRM║
// ║ (origem do lead e 1ª etapa do funil), usado por Meta Leads e WhatsApp║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import crmDealsApi from '../../repositories/crmDeals/crmDeals.index.js';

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

/** Cria o card; devolve { ok, id, error }. */
export async function createCrmCard(payload) {
  const res = await crmDealsApi.createDeal(payload);
  if (res?.ok) return { ok: true, id: res.data?.id ?? null };
  return { ok: false, error: String(res?.error || 'erro desconhecido').slice(0, 500) };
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
