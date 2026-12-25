'use strict';

import { resolveFeature } from '../../repositories/appFeatures/appFeatures.index.js';
import {
  generateBudgetPdf as generateBudgetPdfSimple,
} from './generationBudgetsPdf.simple.js.js';
import {
  generateBudgetPdf as generateBudgetPdfWithImages,
} from './generationBudgetsPdf.withImages.js';
import { createModelGenerator } from './generationBudgetsPdf.models.js';
import { MODEL_TEMPLATES, applicableModel } from './generationBudgetsPdf.templates.js';

export const BUDGET_PDF_FEATURE_CODE = 'BUDGET_PDF_TEMPLATE';

export const BUDGET_PDF_TEMPLATES = Object.freeze({
  SIMPLE: 'SIMPLE',
  WITH_IMAGES: 'WITH_IMAGES',
});

const generators = Object.freeze({
  [BUDGET_PDF_TEMPLATES.SIMPLE]: generateBudgetPdfSimple,
  [BUDGET_PDF_TEMPLATES.WITH_IMAGES]: generateBudgetPdfWithImages,
});

// Modelos da engrenagem dos Orçamentos; saem com ou sem imagens conforme a funcionalidade.
const modelGenerators = Object.freeze(
  Object.fromEntries(MODEL_TEMPLATES.map((code) => [code, createModelGenerator(code)])),
);

function normalizeTemplate(value) {
  const template = String(value ?? '').trim().toUpperCase();
  return generators[template] ? template : null;
}

export async function resolveBudgetPdfTemplate(options = {}) {
  const forcedTemplate = normalizeTemplate(options.pdfTemplate);

  if (forcedTemplate) {
    return {
      template: forcedTemplate,
      source: 'REQUEST_OVERRIDE',
      feature: null,
    };
  }

  const feature = await resolveFeature({
    featureCode: BUDGET_PDF_FEATURE_CODE,
    scopeType: options.featureScopeType ?? 'GLOBAL',
    scopeId: options.featureScopeId ?? 1,
  });

  const configuredTemplate = normalizeTemplate(feature?.optionCode);
  const template = feature?.enabled && configuredTemplate
    ? configuredTemplate
    : BUDGET_PDF_TEMPLATES.SIMPLE;

  return {
    template,
    source: feature?.enabled && configuredTemplate
      ? feature.source
      : 'SAFE_DEFAULT',
    feature,
  };
}

export async function generateBudgetPdf(budget = {}, options = {}) {
  const selection = await resolveBudgetPdfTemplate(options);
  const withImages = selection.template === BUDGET_PDF_TEMPLATES.WITH_IMAGES;
  const model = applicableModel(options.pdfModel, withImages);
  const generator = model ? modelGenerators[model] : generators[selection.template];

  if (options.debug) {
    console.log('[BUDGET_PDF_TEMPLATE]', {
      featureCode: BUDGET_PDF_FEATURE_CODE,
      template: selection.template,
      model,
      source: selection.source,
      scopeType: options.featureScopeType ?? 'GLOBAL',
      scopeId: options.featureScopeId ?? 1,
    });
  }

  return generator(budget, { ...options, withImages });
}

export default {
  generateBudgetPdf,
  resolveBudgetPdfTemplate,
  BUDGET_PDF_FEATURE_CODE,
  BUDGET_PDF_TEMPLATES,
};
