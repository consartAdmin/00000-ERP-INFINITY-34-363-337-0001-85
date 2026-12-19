// ╔══════════════════════════════════════════════════════════════════════╗
// ║ services/marketing/metaLeadsToCrm.js — leads do Meta → CRM Consart  ║
// ║ Cada lead novo de formulário vira um card na 1ª etapa do funil,     ║
// ║ com origem "Meta Ads" e as respostas do formulário nas observações. ║
// ╚══════════════════════════════════════════════════════════════════════╝

import {
  cardName, createCrmCard, firstStageId, formatTaxId, resolveLeadSourceId,
} from './crmLeadHelpers.js';
import {
  existingLeadIds, insertLead, leadsWithoutDeal, setLeadDeal,
} from '../../repositories/marketingAds/marketingMetaLeads.repository.js';
import {
  ACTIVITY_FIELDS, COMPANY_FIELDS, TAX_ID_FIELDS, fetchMetaLeads,
} from './metaLeadsApi.js';
import { sendNewLeadAlert } from './whatsappLeadAlert.js';

// O Meta guarda os leads por 90 dias
const MAX_LOOKBACK_DAYS = 90;
const LEAD_SOURCE_NAME = 'Meta Ads';
// Aviso "Novo Lead" no WhatsApp só para leads recentes (a importação pode trazer leads antigos)
const ALERT_MAX_AGE_MS = 48 * 60 * 60 * 1000;
// Campos já mostrados no topo das observações (não se repetem em "Respostas")
const SKIP_FIELDS = new Set([
  'full_name', 'first_name', 'last_name', 'email', 'phone_number',
  ...TAX_ID_FIELDS, ...COMPANY_FIELDS, ...ACTIVITY_FIELDS,
]);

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
    lead.tax_id ? `CNPJ: ${formatTaxId(lead.tax_id)}` : '',
    lead.company ? `Empresa: ${lead.company}` : '',
    lead.business_activity ? `Ramo / modelo de negócio: ${lead.business_activity}` : '',
    !lead.phone && !lead.email ? 'Sem telefone no formulário: o contato chega pelo WhatsApp (botão da tela final).' : '',
  ].filter(Boolean);

  const extra = (lead.field_data || [])
    .filter((f) => !SKIP_FIELDS.has(String(f.name || '').toLowerCase()))
    .map((f) => `${prettify(f.name)}: ${(f.values || []).join(', ')}`);
  if (extra.length) lines.push('', 'Respostas:', ...extra);

  return lines.join('\n').slice(0, 4000);
}

async function createDealForLead(lead, ctx) {
  const res = await createCrmCard({
    stage_id: ctx.stageId,
    customer_name: cardName(lead.full_name, lead.phone) || lead.email
      || (lead.tax_id && formatTaxId(lead.tax_id)) || 'Lead Meta Ads',
    contact: {
      name: lead.full_name, phone: lead.phone, email: lead.email, taxId: lead.tax_id, company: lead.company,
    },
    lead_source_id: ctx.leadSourceId,
    tag: 'Meta Ads',
    next_step: 'Primeiro contato',
    last_activity_date: lead.lead_created_at || new Date(),
    notes: dealNotes(lead),
    updated_by: ctx.userId,
  });

  await setLeadDeal(lead.leadgen_id, res.ok ? res.id : null, res.ok ? null : res.error);

  const createdMs = Date.parse(lead.lead_created_at || '') || 0;
  if (res.ok && ctx.alert && Date.now() - createdMs < ALERT_MAX_AGE_MS) {
    // {{4}} do template: empresa, ou CNPJ e ramo (formulário Nome, CNPJ e Ramo)
    const company = lead.company
      || (lead.field_data || []).find((f) => /company|empresa|razao|razão/i.test(f.name || ''))?.values?.[0]
      || [lead.tax_id && `CNPJ ${formatTaxId(lead.tax_id)}`, lead.business_activity].filter(Boolean).join(' · ')
      || undefined;
    await sendNewLeadAlert({
      name: lead.full_name, phone: lead.phone || lead.email, company,
      origem: `Meta Ads${lead.form_name ? ` (${lead.form_name})` : ''}`,
    });
  }
  return res.ok;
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

  const ctx = { userId, stageId: await firstStageId(), leadSourceId: await resolveLeadSourceId(LEAD_SOURCE_NAME, ['meta%', 'facebook%', 'instagram%']) };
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
    if (await createDealForLead(lead, { ...ctx, alert: true })) crmCreated += 1;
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
