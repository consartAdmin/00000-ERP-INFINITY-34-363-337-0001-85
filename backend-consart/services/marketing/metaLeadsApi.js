// ╔══════════════════════════════════════════════════════════════════════╗
// ║ services/marketing/metaLeadsApi.js — leads dos formulários do Meta  ║
// ║ Página(s) do usuário do sistema → formulários → leads.               ║
// ║ Permissões do token: leads_retrieval, pages_show_list,               ║
// ║ pages_read_engagement, pages_manage_ads (e a Página atribuída ao     ║
// ║ usuário do sistema).                                                 ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { graphGetAll, metaConfig } from './metaAdsApi.js';

const g = (cfg, path, params) => {
  const qs = new URLSearchParams({ limit: '100', ...params });
  return `https://graph.facebook.com/${cfg.version}/${path}?${qs}`;
};

// Nomes (key) das perguntas do formulário; o workflow "Criar formulário Meta
// (leads)" usa cnpj e ramo_atividade.
export const TAX_ID_FIELDS = ['cnpj', 'cpf_cnpj', 'cnpj_da_empresa'];
export const COMPANY_FIELDS = ['company_name', 'empresa', 'nome_da_empresa'];
export const ACTIVITY_FIELDS = ['ramo_atividade', 'ramo_de_atividade', 'ramo', 'atividade', 'modelo_de_negocio', 'segmento'];

function fieldValue(fieldData, names) {
  const item = (fieldData || []).find((f) => names.includes(String(f.name || '').toLowerCase()));
  return item?.values?.filter(Boolean).join(', ') || '';
}

function normalizeLead(raw, page, form) {
  const fd = raw.field_data || [];
  const first = fieldValue(fd, ['first_name']);
  const last = fieldValue(fd, ['last_name']);
  return {
    leadgen_id: String(raw.id),
    page_id: page.id,
    form_id: String(raw.form_id || form.id),
    form_name: String(form.name || '').slice(0, 200) || null,
    ad_id: raw.ad_id ? String(raw.ad_id) : null,
    ad_name: raw.ad_name ? String(raw.ad_name).slice(0, 200) : null,
    campaign_id: raw.campaign_id ? String(raw.campaign_id) : null,
    campaign_name: raw.campaign_name ? String(raw.campaign_name).slice(0, 200) : null,
    lead_created_at: raw.created_time || null,
    full_name: (fieldValue(fd, ['full_name', 'nome_completo', 'nome']) || `${first} ${last}`.trim()).slice(0, 200) || null,
    email: fieldValue(fd, ['email', 'e-mail']).slice(0, 200) || null,
    phone: fieldValue(fd, ['phone_number', 'phone', 'telefone', 'whatsapp']).slice(0, 60) || null,
    tax_id: fieldValue(fd, TAX_ID_FIELDS).slice(0, 32) || null,
    company: fieldValue(fd, COMPANY_FIELDS).slice(0, 200) || null,
    business_activity: fieldValue(fd, ACTIVITY_FIELDS).slice(0, 300) || null,
    field_data: fd,
    is_organic: Boolean(raw.is_organic),
  };
}

/**
 * Busca os leads criados a partir de `sinceUnix` (segundos) em todos os
 * formulários das páginas a que o token tem acesso.
 */
export async function fetchMetaLeads({ sinceUnix }) {
  const cfg = metaConfig();
  if (!cfg.token) {
    const err = new Error('Integração com o Meta não configurada (META_ACCESS_TOKEN).');
    err.status = 400;
    throw err;
  }

  // Cada página vem com o próprio token (necessário para ler os leads)
  const pages = await graphGetAll(g(cfg, 'me/accounts', { fields: 'id,name,access_token', access_token: cfg.token }));
  if (!pages.length) {
    const err = new Error('O usuário do sistema não tem nenhuma Página atribuída (Atribuir ativos → Páginas) ou falta a permissão pages_show_list.');
    err.status = 502;
    throw err;
  }

  const filtering = JSON.stringify([{ field: 'time_created', operator: 'GREATER_THAN', value: sinceUnix }]);
  const leads = [];

  for (const page of pages) {
    const pageToken = page.access_token || cfg.token;
    const forms = await graphGetAll(g(cfg, `${page.id}/leadgen_forms`, { fields: 'id,name,status', access_token: pageToken }));

    for (const form of forms) {
      const raw = await graphGetAll(g(cfg, `${form.id}/leads`, {
        fields: 'id,created_time,field_data,ad_id,ad_name,campaign_id,campaign_name,form_id,is_organic',
        filtering,
        access_token: pageToken,
      }));
      raw.forEach((r) => leads.push(normalizeLead(r, page, form)));
    }
  }

  return leads;
}
