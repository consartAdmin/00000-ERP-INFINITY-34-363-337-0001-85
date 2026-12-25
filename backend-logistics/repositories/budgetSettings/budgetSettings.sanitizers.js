// ╔══════════════════════════════════════════════════════════════════════╗
// ║ budgetSettings.sanitizers.js — Normalização / validação de entrada   ║
// ║ normalizeMode / resolveMode / resolveMaxDiscount / resolveBoolean    ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { BUDGET_PDF_MODELS } from '../../generationPdf/generationBudgetsPdf/generationBudgetsPdf.templates.js';
import {
  OUT_OF_STOCK_MODES,
  BUDGET_PDF_ORIENTATIONS,
  MAX_DISCOUNT_PERCENT_RANGE,
  UPDATED_BY_MAX_LENGTH,
  DEFAULTS,
} from './budgetSettings.catalog.js';
import { VALID_MODES } from './budgetSettings.constants.js';
import { httpError } from './budgetSettings.utils.js';

export function normalizeMode(settings = {}) {
  const mode = String(settings.out_of_stock_mode || '')
    .trim()
    .toUpperCase();

  if (VALID_MODES.has(mode)) return mode;

  // Compatibilidade com registros antigos que ainda não tinham o modo.
  return settings.allow_out_of_stock === true ? 'PASSWORD' : DEFAULTS.out_of_stock_mode;
}

// Resolve o modo a gravar: valor explícito > flag legada > valor atual.
export function resolveMode(settings, current) {
  const raw = settings.out_of_stock_mode;

  if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
    const mode = String(raw).trim().toUpperCase();
    if (!VALID_MODES.has(mode)) {
      throw httpError(
        `Modo de estoque inválido. Use: ${OUT_OF_STOCK_MODES.join(', ')}.`,
        'INVALID_OUT_OF_STOCK_MODE',
      );
    }
    return mode;
  }

  if (typeof settings.allow_out_of_stock === 'boolean') {
    return normalizeMode({ allow_out_of_stock: settings.allow_out_of_stock });
  }

  return current.out_of_stock_mode;
}

export function resolveMaxDiscount(settings, current) {
  const value = settings.max_discount_percent ?? current.max_discount_percent;
  const maxDiscount = Number(value);
  const { min, max } = MAX_DISCOUNT_PERCENT_RANGE;

  if (value === '' || !Number.isFinite(maxDiscount) || maxDiscount < min || maxDiscount > max) {
    throw httpError(
      `O desconto máximo deve estar entre ${min}% e ${max}%.`,
      'INVALID_MAX_DISCOUNT_PERCENT',
    );
  }

  // numeric(5,2)
  return Math.round(maxDiscount * 100) / 100;
}

export function resolveBoolean(settings, current, key) {
  return typeof settings[key] === 'boolean' ? settings[key] : current[key];
}

// Orientação do PDF principal do orçamento: 'portrait' (padrão) ou 'landscape'.
export function normalizeBudgetPdfOrientation(value) {
  const v = String(value || '').trim().toLowerCase();
  return BUDGET_PDF_ORIENTATIONS.includes(v) ? v : DEFAULTS.budget_pdf_orientation;
}

// Ausente mantém o valor atual; enviado é normalizado.
export function resolveBudgetPdfOrientation(settings, current) {
  const raw = settings.budget_pdf_orientation;
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return normalizeBudgetPdfOrientation(current.budget_pdf_orientation);
  }
  return normalizeBudgetPdfOrientation(raw);
}

// Modelo do PDF do orçamento: STANDARD (padrão) ou um dos modelos da engrenagem.
export function normalizeBudgetPdfModel(value) {
  const v = String(value || '').trim().toUpperCase();
  return BUDGET_PDF_MODELS.includes(v) ? v : DEFAULTS.budget_pdf_model;
}

// Ausente mantém o valor atual; enviado precisa ser um dos modelos.
export function resolveBudgetPdfModel(settings, current) {
  const raw = settings.budget_pdf_model;
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return normalizeBudgetPdfModel(current.budget_pdf_model);
  }
  const model = String(raw).trim().toUpperCase();
  if (!BUDGET_PDF_MODELS.includes(model)) {
    throw httpError(
      `Modelo do PDF do orçamento inválido. Use: ${BUDGET_PDF_MODELS.join(', ')}.`,
      'INVALID_BUDGET_PDF_MODEL',
    );
  }
  return model;
}

export function normalizeUpdatedBy(updatedBy) {
  if (updatedBy === undefined || updatedBy === null) return null;
  const value = String(updatedBy).trim();
  return value ? value.slice(0, UPDATED_BY_MAX_LENGTH) : null;
}
