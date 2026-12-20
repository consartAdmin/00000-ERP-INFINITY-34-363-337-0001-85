// ╔══════════════════════════════════════════════════════════════════════╗
// ║ services/directSaleSetting.js                                        ║
// ║ Liga/desliga a "Venda Direta" do orçamento (venda sem NF-e) pela     ║
// ║ tela Funcionalidades (/public/appFeatures/appFeatures.html)          ║
// ╚══════════════════════════════════════════════════════════════════════╝
//
// Funcionalidade BUDGET_DIRECT_SALE, opções ON / OFF, escopo GLOBAL/1.
// Criada no boot LIGADA (a Venda Direta já estava em uso); desligue em
// Funcionalidades onde não deve aparecer. O front lê por
// GET /api/app-features/BUDGET_DIRECT_SALE/resolve e o backend confere de
// novo antes de finalizar. Tickets de vendas já feitas continuam abrindo.

import { resolveFeature } from "../repositories/appFeatures/appFeaturesResolve.repository.js";
import { saveFeatureFull } from "../repositories/appFeatures/appFeaturesAdmin.repository.js";

export const DIRECT_SALE_FEATURE = "BUDGET_DIRECT_SALE";

export async function ensureDirectSaleFeature() {
  const existing = await resolveFeature({ featureCode: DIRECT_SALE_FEATURE });
  if (existing) return { ok: true, created: false };

  await saveFeatureFull(null, {
    feature: {
      feature_code: DIRECT_SALE_FEATURE,
      feature_name: "VENDA DIRETA NO ORÇAMENTO (SEM NF-E)",
      description: "Mostra o botão Venda Direta no orçamento: finaliza a venda sem NF-e, "
        + "baixa o estoque, gera contas a receber e imprime o ticket sem valor fiscal. "
        + "DESLIGADO esconde o botão e bloqueia a finalização.",
      value_type: "OPTION",
      default_value: { optionCode: "ON" },
      is_active: true,
    },
    options: [
      { option_code: "ON", option_name: "LIGADO", sort_order: 1, is_active: true },
      { option_code: "OFF", option_name: "DESLIGADO", sort_order: 2, is_active: true },
    ],
    assignments: [
      { scope_type: "GLOBAL", scope_id: 1, option_code: "ON", is_enabled: true },
    ],
  });
  return { ok: true, created: true };
}

/** true quando BUDGET_DIRECT_SALE = ON (falha de leitura = desligado). */
export async function isDirectSaleOn() {
  try {
    const feature = await resolveFeature({ featureCode: DIRECT_SALE_FEATURE });
    return Boolean(feature?.enabled)
      && String(feature?.optionCode || "OFF").toUpperCase() === "ON";
  } catch (err) {
    console.warn("[directSale] leitura da funcionalidade falhou:", err?.message);
    return false;
  }
}
