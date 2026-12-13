// ╔══════════════════════════════════════════════════════════════════════╗
// ║ services/marketing/landingLeads.js — formulário da landing page → CRM║
// ║ A landing page (public/lp/*.html) é pública e manda o lead para      ║
// ║ POST /api/marketing/landing/lead. Aqui o lead vira um card no CRM,   ║
// ║ com a origem (Google Ads quando vem gclid/utm_source=google) e os    ║
// ║ parâmetros da campanha nas observações do card.                      ║
// ╚══════════════════════════════════════════════════════════════════════╝

import {
  cardName, createCrmCard, firstStageId, phoneKey, resolveLeadSourceId,
} from './crmLeadHelpers.js';

const clean = (v, max = 200) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

const INTERESTS = {
  recebimento: 'Recebimento de mercadorias',
  inventario: 'Inventário',
  expedicao: 'Conferência cega na expedição',
  todos: 'Recebimento, inventário e expedição',
  // landing de recursos do site (consart.com.br/recursos/)
  geral: 'ERP completo',
  coletor: 'App Coletor',
  impostos: 'Projeção de Impostos',
  separacao: 'Separação de Pedidos',
  bancos: 'Integração com Bancos',
  whatsapp: 'Integração com WhatsApp',
  precos: 'Múltiplas Tabelas de Preços',
};

/** Valida e normaliza o corpo do formulário. Devolve { lead } ou { error }. */
export function parseLandingLead(body = {}) {
  // Campo "website" é um honeypot: gente não preenche, robô preenche
  if (clean(body.website)) return { spam: true };

  const name = clean(body.name, 150);
  const company = clean(body.company, 150);
  const phone = clean(body.phone, 40);
  const email = clean(body.email, 150).toLowerCase();

  if (name.length < 2) return { error: 'Informe seu nome.' };
  if (!phoneKey(phone)) return { error: 'Informe um WhatsApp com DDD.' };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'E-mail inválido.' };

  const t = body.tracking && typeof body.tracking === 'object' ? body.tracking : {};
  const tracking = {};
  for (const k of ['gclid', 'gbraid', 'wbraid', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'page', 'referrer']) {
    const v = clean(t[k], 500);
    if (v) tracking[k] = v;
  }

  return {
    lead: {
      name, company, phone, email,
      interest: INTERESTS[clean(body.interest, 30)] || null,
      landing: clean(body.landing, 60) || 'landing',
      tracking,
    },
  };
}

export const isFromGoogleAds = (t = {}) => Boolean(t.gclid || t.gbraid || t.wbraid)
  || /google/i.test(t.utm_source || '');

function dealNotes(l) {
  const when = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const t = l.tracking;
  return [
    `🌐 Lead da landing page "${l.landing}" em ${when}`,
    `Nome: ${l.name}`,
    l.company ? `Empresa: ${l.company}` : '',
    `WhatsApp: ${l.phone}`,
    l.email ? `E-mail: ${l.email}` : '',
    l.interest ? `Interesse: ${l.interest}` : '',
    '',
    t.utm_campaign ? `Campanha: ${t.utm_campaign}` : '',
    t.utm_term ? `Palavra-chave: ${t.utm_term}` : '',
    t.utm_source ? `Origem: ${t.utm_source}${t.utm_medium ? ` / ${t.utm_medium}` : ''}` : '',
    t.gclid ? `gclid: ${t.gclid}` : '',
    t.page ? `Página: ${t.page}` : '',
  ].filter((x, i, a) => x !== '' || (i > 0 && a[i - 1] !== '')).join('\n').trim().slice(0, 4000);
}

/** Cria o card no CRM. Devolve { ok, id } ou { ok:false, error }. */
export async function createLandingLead(lead) {
  const stageId = await firstStageId();
  if (!stageId) return { ok: false, error: 'CRM sem etapa ativa' };

  const google = isFromGoogleAds(lead.tracking);
  const leadSourceId = google
    ? await resolveLeadSourceId('Google Ads', ['google ads', 'google%'])
    : await resolveLeadSourceId('Site', ['site', 'site%', 'landing%']);

  const label = lead.company ? `${lead.name} (${lead.company})` : lead.name;
  return createCrmCard({
    stage_id: stageId,
    customer_name: cardName(label, lead.phone),
    contact: { name: lead.name, phone: lead.phone, email: lead.email },
    lead_source_id: leadSourceId,
    tag: google ? 'Google Ads' : 'Site',
    next_step: 'Chamar no WhatsApp',
    last_activity_date: new Date().toISOString(),
    notes: dealNotes(lead),
  });
}
