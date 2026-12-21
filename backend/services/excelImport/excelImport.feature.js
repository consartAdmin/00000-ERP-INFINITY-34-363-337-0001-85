// ╔══════════════════════════════════════════════════════════════════════╗
// ║ services/excelImport/excelImport.feature.js                         ║
// ║ Funcionalidade IMPLANTACAO_EXCEL_IMPORT: liga/desliga TODAS as      ║
// ║ importações do Excel da implantação (clientes, fornecedores,        ║
// ║ produtos, tabelas de preços, transportadoras…) de uma vez.          ║
// ║ Opções ON / OFF, escopo GLOBAL/1, criada no boot já DESLIGADA.      ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { resolveFeature } from '../../repositories/appFeatures/appFeaturesResolve.repository.js';
import { saveFeatureFull } from '../../repositories/appFeatures/appFeaturesAdmin.repository.js';

export const IMPLANTATION_IMPORT_FEATURE = 'IMPLANTACAO_EXCEL_IMPORT';

export async function ensureImplantationImportFeature() {
  const existing = await resolveFeature({ featureCode: IMPLANTATION_IMPORT_FEATURE });
  if (existing) return { ok: true, created: false };

  await saveFeatureFull(null, {
    feature: {
      feature_code: IMPLANTATION_IMPORT_FEATURE,
      feature_name: 'IMPLANTAÇÃO: IMPORTAR DO EXCEL',
      description: 'Libera os botões Importar Excel de todos os cadastros (clientes, fornecedores, '
        + 'produtos, tabelas de preços, transportadoras…) e a tela Implantação. '
        + 'Ligue durante a implantação de um cliente novo e desligue depois.',
      value_type: 'OPTION',
      default_value: { optionCode: 'OFF' },
      is_active: true,
    },
    options: [
      { option_code: 'ON', option_name: 'LIGADO', sort_order: 1, is_active: true },
      { option_code: 'OFF', option_name: 'DESLIGADO', sort_order: 2, is_active: true },
    ],
    assignments: [
      { scope_type: 'GLOBAL', scope_id: 1, option_code: 'OFF', is_enabled: true },
    ],
  });
  return { ok: true, created: true };
}

async function isOn(code) {
  try {
    const feature = await resolveFeature({ featureCode: code });
    return Boolean(feature?.enabled)
      && String(feature?.optionCode || 'OFF').toUpperCase() === 'ON';
  } catch (err) {
    console.warn(`[excelImport] leitura da funcionalidade ${code} falhou:`, err?.message);
    return false;
  }
}

/** true quando IMPLANTACAO_EXCEL_IMPORT = ON (falha de leitura = desligado). */
export function isImplantationImportOn() {
  return isOn(IMPLANTATION_IMPORT_FEATURE);
}
