// ╔══════════════════════════════════════════════════════════════════════╗
// ║ services/customersExcelImportSetting.js                             ║
// ║ Libera o botão "Importar Excel" na Lista de Clientes (implantação   ║
// ║ de cliente novo), pela tela Funcionalidades                         ║
// ║ (/public/appFeatures/appFeatures.html)                              ║
// ╚══════════════════════════════════════════════════════════════════════╝
//
// Funcionalidade CUSTOMERS_EXCEL_IMPORT, opções ON / OFF, escopo GLOBAL/1.
// Criada no boot já DESLIGADA. O front lê por GET /api/app-features/<code>/resolve
// e o backend confere de novo antes de importar.

import { resolveFeature } from "../repositories/appFeatures/appFeaturesResolve.repository.js";
import { saveFeatureFull } from "../repositories/appFeatures/appFeaturesAdmin.repository.js";
import { isImplantationImportOn } from "./excelImport/excelImport.feature.js";

export const CUSTOMERS_EXCEL_IMPORT_FEATURE = "CUSTOMERS_EXCEL_IMPORT";

export async function ensureCustomersExcelImportFeature() {
  const existing = await resolveFeature({ featureCode: CUSTOMERS_EXCEL_IMPORT_FEATURE });
  if (existing) return { ok: true, created: false };

  await saveFeatureFull(null, {
    feature: {
      feature_code: CUSTOMERS_EXCEL_IMPORT_FEATURE,
      feature_name: "IMPORTAR CLIENTES DO EXCEL (IMPLANTAÇÃO)",
      description: "Mostra o botão Importar Excel na Lista de Clientes para cadastrar "
        + "os clientes de uma planilha na implantação de um cliente novo. "
        + "Ligue durante a implantação e desligue depois.",
      value_type: "OPTION",
      default_value: { optionCode: "OFF" },
      is_active: true,
    },
    options: [
      { option_code: "ON", option_name: "LIGADO", sort_order: 1, is_active: true },
      { option_code: "OFF", option_name: "DESLIGADO", sort_order: 2, is_active: true },
    ],
    assignments: [
      { scope_type: "GLOBAL", scope_id: 1, option_code: "OFF", is_enabled: true },
    ],
  });
  return { ok: true, created: true };
}

/**
 * true quando IMPLANTACAO_EXCEL_IMPORT = ON (liga todas as importações da
 * implantação) ou, por compatibilidade, CUSTOMERS_EXCEL_IMPORT = ON.
 * Falha de leitura = desligado.
 */
export async function isCustomersExcelImportOn() {
  if (await isImplantationImportOn()) return true;
  try {
    const feature = await resolveFeature({ featureCode: CUSTOMERS_EXCEL_IMPORT_FEATURE });
    return Boolean(feature?.enabled)
      && String(feature?.optionCode || "OFF").toUpperCase() === "ON";
  } catch (err) {
    console.warn("[customersImport] leitura da funcionalidade falhou:", err?.message);
    return false;
  }
}
