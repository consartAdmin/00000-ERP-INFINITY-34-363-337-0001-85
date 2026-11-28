// ╔════════════════════════════════════════════════════════════════════╗
// ║ marketingAds.constants.js — Marketing Digital (tráfego pago)       ║
// ║ Tabela única de lançamentos por plataforma (Meta, Google, LinkedIn)║
// ╚════════════════════════════════════════════════════════════════════╝

export const TABLE = 'public."marketingAdsEntries"';

// slug usado na URL  →  código gravado na coluna platform
export const PLATFORMS = {
  'meta-ads': 'META',
  'google-ads': 'GOOGLE',
  'linkedin-ads': 'LINKEDIN',
};

export const PLATFORM_CODES = Object.values(PLATFORMS);

export const STATUSES = ['ENABLED', 'PAUSED', 'REMOVED'];

// Canais / posicionamentos aceitos por plataforma (OTHER sempre aceito)
export const CHANNELS = {
  META: ['FACEBOOK', 'INSTAGRAM', 'MESSENGER', 'WHATSAPP', 'AUDIENCE_NETWORK', 'ADVANTAGE_PLUS', 'OTHER'],
  GOOGLE: ['SEARCH', 'DISPLAY', 'VIDEO', 'SHOPPING', 'PERFORMANCE_MAX', 'DISCOVERY', 'OTHER'],
  LINKEDIN: ['SPONSORED_CONTENT', 'MESSAGE_ADS', 'TEXT_ADS', 'DYNAMIC_ADS', 'LEAD_GEN_FORMS', 'VIDEO', 'OTHER'],
};

export const DEFAULT_CHANNEL = {
  META: 'INSTAGRAM',
  GOOGLE: 'SEARCH',
  LINKEDIN: 'SPONSORED_CONTENT',
};
