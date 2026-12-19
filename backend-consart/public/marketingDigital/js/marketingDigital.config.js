// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: public/marketingDigital/js/marketingDigital.config.js         ║
// ║ MODULE: Marketing Digital — constantes, rótulos e estado da tela    ║
// ╚══════════════════════════════════════════════════════════════════════╝

export const API = '/api/marketing';

export const PLATFORMS = {
  'meta-ads': { code: 'META', label: 'Meta Ads', icon: '📘' },
  'google-ads': { code: 'GOOGLE', label: 'Google Ads', icon: '🔎' },
  'linkedin-ads': { code: 'LINKEDIN', label: 'LinkedIn Ads', icon: '💼' },
};

export const SLUG_BY_CODE = Object.fromEntries(
  Object.entries(PLATFORMS).map(([slug, p]) => [p.code, slug]),
);

export const CHANNELS = {
  'meta-ads': {
    INSTAGRAM: 'Instagram',
    FACEBOOK: 'Facebook',
    MESSENGER: 'Messenger',
    WHATSAPP: 'WhatsApp',
    AUDIENCE_NETWORK: 'Audience Network',
    ADVANTAGE_PLUS: 'Advantage+',
    OTHER: 'Outro',
  },
  'google-ads': {
    SEARCH: 'Pesquisa',
    DISPLAY: 'Display',
    VIDEO: 'Vídeo (YouTube)',
    SHOPPING: 'Shopping',
    PERFORMANCE_MAX: 'Performance Max',
    DISCOVERY: 'Demand Gen / Discovery',
    OTHER: 'Outro',
  },
  'linkedin-ads': {
    SPONSORED_CONTENT: 'Conteúdo patrocinado',
    MESSAGE_ADS: 'Message Ads',
    TEXT_ADS: 'Text Ads',
    DYNAMIC_ADS: 'Dynamic Ads',
    LEAD_GEN_FORMS: 'Lead Gen Forms',
    VIDEO: 'Vídeo',
    OTHER: 'Outro',
  },
};

export const STATUS_LABELS = {
  ENABLED: 'Ativa',
  PAUSED: 'Pausada',
  REMOVED: 'Encerrada',
};

export const state = {
  platform: 'meta-ads',
  focus: null,    // plataforma fixa vinda do menu (?plataforma=), null = visão geral
  rows: [],       // lançamentos da plataforma ativa no período
  summary: [],    // totais por plataforma no período
  editing: null,  // lançamento aberto no modal
  integrations: { meta: { configured: false } },
  ads: { key: null, rows: null, loading: false, error: '' }, // anúncios do Meta no período
  expanded: new Set(), // campanhas abertas na tabela "Por campanha"
  filters: { campaign: '', channel: '', status: '' }, // aplicados pelo botão Aplicar
};

const $ = (id) => document.getElementById(id);

export const els = {};

export function bindEls() {
  [
    'btnReload', 'btnNewEntry',
    'fltPeriod', 'fltDateFrom', 'fltDateTo',
    'summaryCards', 'summaryBody',
    'mdTabs', 'fltCampaign', 'fltChannel', 'fltStatus', 'btnClearFilters', 'btnApplyFilters',
    'platformCards', 'campaignBody', 'entriesBody', 'entriesTotal',
    'entryModal', 'entryModalTitle', 'entryForm', 'fId', 'fPlatform', 'fCampaign', 'campaignList',
    'fDate', 'fChannel', 'fStatus', 'fCost', 'fImpressions', 'fReach', 'fClicks', 'fLeads',
    'fConversations', 'fConversions', 'fConvValue', 'fNotes', 'btnDeleteEntry', 'btnSaveEntry',
    'syncBox', 'syncInfo', 'btnSyncMeta', 'btnToggleAds',
    'btnSyncGoogle', 'btnConnectGoogle', 'btnDisconnectGoogle', 'googleSetup',
  ].forEach((id) => { els[id] = $(id); });
}
