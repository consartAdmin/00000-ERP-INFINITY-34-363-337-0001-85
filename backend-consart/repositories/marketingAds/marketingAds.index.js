// ╔════════════════════════════════════════════════════════════════════╗
// ║ marketingAds.index.js — API pública do repositório Marketing Ads   ║
// ╚════════════════════════════════════════════════════════════════════╝

export { ensureTable } from './marketingAdsSchema.repository.js';
export { list, getById, summary } from './marketingAdsQuery.repository.js';
export { create, update, remove } from './marketingAdsWrite.repository.js';
export {
  platformFromSlug,
  sanitizeEntry,
  toPositiveInt,
  badRequest,
} from './marketingAds.sanitizers.js';
export { PLATFORMS, CHANNELS, STATUSES } from './marketingAds.constants.js';
export { upsertExternal } from './marketingAdsSync.repository.js';
export {
  getMetaBudgetSettings,
  saveMetaBudgetSettings,
  logChange,
  listChanges,
  getSetting,
  saveSetting,
  takeSetting,
  purgeSettings,
} from './marketingAdsBudget.repository.js';
