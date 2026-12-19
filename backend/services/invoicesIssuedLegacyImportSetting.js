// ╔══════════════════════════════════════════════════════════════════════╗
// ║ services/invoicesIssuedLegacyImportSetting.js                        ║
// ║ Libera o botão "Importar notas do sistema anterior" nas Notas       ║
// ║ Fiscais Emitidas, pela tela Funcionalidades                         ║
// ║ (/public/appFeatures/appFeatures.html)                              ║
// ╚══════════════════════════════════════════════════════════════════════╝
//
// Funcionalidade INVOICES_ISSUED_LEGACY_IMPORT, opções ON / OFF, escopo GLOBAL/1.
// Criada no boot já DESLIGADA (ferramenta de implantação). O front lê por
// GET /api/app-features/<code>/resolve e a rota confere de novo antes de importar.

import { resolveFeature } from "../repositories/appFeatures/appFeaturesResolve.repository.js";
import { saveFeatureFull } from "../repositories/appFeatures/appFeaturesAdmin.repository.js";

export const INVOICES_ISSUED_LEGACY_IMPORT_FEATURE = "INVOICES_ISSUED_LEGACY_IMPORT";

export async function ensureInvoicesIssuedLegacyImportFeature() {
  const existing = await resolveFeature({ featureCode: INVOICES_ISSUED_LEGACY_IMPORT_FEATURE });
  if (existing) return { ok: true, created: false };

  await saveFeatureFull(null, {
    feature: {
      feature_code: INVOICES_ISSUED_LEGACY_IMPORT_FEATURE,
      feature_name: "IMPORTAR NF-E DO SISTEMA ANTERIOR (IMPLANTAÇÃO)",
      description: "Mostra o botão Importar notas em Notas Fiscais Emitidas para trazer "
        + "as NF-e emitidas no sistema anterior (chaves de acesso e/ou XMLs). "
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

/** true quando INVOICES_ISSUED_LEGACY_IMPORT = ON (falha de leitura = desligado). */
export async function isInvoicesIssuedLegacyImportOn() {
  try {
    const feature = await resolveFeature({ featureCode: INVOICES_ISSUED_LEGACY_IMPORT_FEATURE });
    return Boolean(feature?.enabled)
      && String(feature?.optionCode || "OFF").toUpperCase() === "ON";
  } catch (err) {
    console.warn("[invoicesIssuedLegacyImport] leitura da funcionalidade falhou:", err?.message);
    return false;
  }
}

/** Middleware: 403 enquanto a funcionalidade estiver desligada. */
export async function requireInvoicesIssuedLegacyImport(_req, res, next) {
  if (await isInvoicesIssuedLegacyImportOn()) return next();
  return res.status(403).json({
    ok: false,
    error: "Importação de notas do sistema anterior desligada. Libere em Funcionalidades (INVOICES_ISSUED_LEGACY_IMPORT).",
  });
}
