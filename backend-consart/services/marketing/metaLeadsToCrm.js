// ╔══════════════════════════════════════════════════════════════════════╗
// ║ services/marketing/metaLeadsToCrm.js — leads do Meta → CRM Consart  ║
// ║ Cada lead novo de formulário vira um card na 1ª etapa do funil,     ║
// ║ com origem "Meta Ads" e as respostas do formulário nas observações. ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import crmDealsApi from '../../repositories/crmDeals/crmDeals.index.js';
import {
  existingLeadIds, insertLead, leadsWithoutDeal, setLeadDeal,
} from '../../repositories/marketingAds/marketingMetaLeads.repository.js';
import { fetchMetaLeads } from './metaLeadsApi.js';

// O Meta guarda os leads por 90 dias
const MAX_LOOKBACK_DAYS = 90;
const LEAD_SOURCE_NAME = 'Meta Ads';
const SKIP_FIELDS = new Set(['full_name', 'first_name', 'last_name', 'email', 'phone_number']);

/** Origem "Meta Ads" no catálogo do CRM (cria se não existir). */
async function resolveLeadSourceId() {
  try {
    const { rows } = await pool.query(
      `SELECT id FROM public."crmLeadSources"
        WHERE name ILIKE 'meta%' OR name ILIKE 'facebook%' OR name ILIKE 'instagram%'
        ORDER BY (name ILIKE 'meta%') DESC, id ASC LIMIT 1`,
    );
    if (rows[0]) return rows[0].id;

    const ins = await pool.query(
      `INSERT INTO public."crmLeadSources" (name, is_active, sort_order)
       VALUES ($1, TRUE, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM public."crmLeadSources"))
       RETURNING id`,
      [LEAD_SOURCE_NAME],
    );
    return ins.rows[0]?.id ?? null;
  } catch (err) {
    console.warn('[metaLeadsToCrm] origem do lead indisponível:', err.message);
    return null;
  }
}

/** Primeira etapa ativa do funil. */
async function firstStageId() {
  const res = await crmDealsApi.listStages();
  const stages = res?.ok ? res.data || [] : [];
  return stages[0]?.id ?? null;
}

const prettify = (name) => String(name || '').replace(/_/g, ' ').replace(/\?$/, '').trim();

function dealNotes(lead) {
  const when = lead.lead_created_at
    ? new Date(lead.lead_created_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
    : '';
  const lines = [
    `📣 Lead Meta Ads${lead.is_organic ? ' (orgânico)' : ''}${when ? ` em ${when}` : ''}`,
    lead.campaign_name ? `Campanha: ${lead.campaign_name}` : '',
    lead.ad_name ? `Anúncio: ${lead.ad_name}` : '',
    lead.form_name ? `Formulário: ${lead.form_name}` : '',
    lead.phone ? `Telefone: ${lead.phone}` : '',
    lead.email ? `E-mail: ${lead.email}` : '',
  ].filter(Boolean);

  const extra = (lead.field_data || [])
    .filter((f) => !SKIP_FIELDS.has(String(f.name || '').toLowerCase()))
    .map((f) => `${prettify(f.name)}: ${(f.values || []).join(', ')}`);
  if (extra.length) lines.push('', 'Respostas:', ...extra);

  return lines.join('\n').slice(0, 4000);
}

async function createDealForLead(lead, ctx) {
  const res = await crmDealsApi.createDeal({
    stage_id: ctx.stageId,
    customer_name: (lead.full_name || lead.phone || lead.email || 'Lead Meta Ads').slice(0, 200),
    lead_source_id: ctx.leadSourceId,
    tag: 'Meta Ads',
    next_step: 'Primeiro contato',
    last_activity_date: lead.lead_created_at || new Date(),
    notes: dealNotes(lead),
    updated_by: ctx.userId,
  });

  if (res?.ok) {
    await setLeadDeal(lead.leadgen_id, res.data?.id ?? null, null);
    return true;
  }
  await setLeadDeal(lead.leadgen_id, null, String(res?.error || 'erro desconhecido').slice(0, 500));
  return false;
}

/**
 * Importa os leads criados desde `since` (AAAA-MM-DD) e cria os cards.
 * Retorna { received, imported, crmCreated, crmFailed }.
 */
export async function importMetaLeadsToCrm({ since, userId = null }) {
  const minSince = Date.now() - MAX_LOOKBACK_DAYS * 86400000;
  const sinceMs = Math.max(Date.parse(`${since}T00:00:00-03:00`) || minSince, minSince);

  const leads = await fetchMetaLeads({ sinceUnix: Math.floor(sinceMs / 1000) });
  const known = await existingLeadIds(leads.map((l) => l.leadgen_id));
  const fresh = leads.filter((l) => !known.has(l.leadgen_id));

  const ctx = { userId, stageId: await firstStageId(), leadSourceId: await resolveLeadSourceId() };
  if (!ctx.stageId) {
    const err = new Error('O CRM não tem nenhuma etapa ativa para receber os leads.');
    err.status = 400;
    throw err;
  }

  let imported = 0;
  let crmCreated = 0;
  let crmFailed = 0;

  for (const lead of fresh) {
    if (!(await insertLead(lead))) continue; // outro processo já importou
    imported += 1;
    if (await createDealForLead(lead, ctx)) crmCreated += 1;
    else crmFailed += 1;
  }

  // Tenta de novo os que falharam ao criar o card numa sincronização anterior
  const pending = (await leadsWithoutDeal()).filter((l) => !fresh.some((f) => f.leadgen_id === l.leadgen_id));
  for (const lead of pending) {
    if (await createDealForLead(lead, ctx)) crmCreated += 1;
    else crmFailed += 1;
  }

  return { received: leads.length, imported, crmCreated, crmFailed };
}
