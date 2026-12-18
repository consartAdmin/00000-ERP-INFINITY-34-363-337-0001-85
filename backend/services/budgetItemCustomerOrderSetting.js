// ╔══════════════════════════════════════════════════════════════════════╗
// ║ services/budgetItemCustomerOrderSetting.js                          ║
// ║ Liga/desliga as colunas "Ped. cliente" / "Item ped." (xPed/nItemPed)║
// ║ nos itens do orçamento, pela tela Funcionalidades                   ║
// ║ (/public/appFeatures/appFeatures.html — fora do menu)               ║
// ╚══════════════════════════════════════════════════════════════════════╝
//
// Funcionalidade BUDGET_ITEM_CUSTOMER_ORDER, opções ON / OFF, escopo GLOBAL/1.
// Criada no boot já DESLIGADA. O front lê por GET /api/app-features/<code>/resolve.

import { resolveFeature } from "../repositories/appFeatures/appFeaturesResolve.repository.js";
import { saveFeatureFull } from "../repositories/appFeatures/appFeaturesAdmin.repository.js";

export const BUDGET_ITEM_CUSTOMER_ORDER_FEATURE = "BUDGET_ITEM_CUSTOMER_ORDER";

export async function ensureBudgetItemCustomerOrderFeature() {
  const existing = await resolveFeature({ featureCode: BUDGET_ITEM_CUSTOMER_ORDER_FEATURE });
  if (existing) return { ok: true, created: false };

  await saveFeatureFull(null, {
    feature: {
      feature_code: BUDGET_ITEM_CUSTOMER_ORDER_FEATURE,
      feature_name: "PEDIDO DO CLIENTE POR ITEM (xPed / nItemPed)",
      description: "Mostra as colunas Ped. cliente e Item ped. nos itens do orçamento. "
        + "Cada item leva o próprio pedido (xPed) e item do pedido (nItemPed) para a NF-e. "
        + "Desligado: vale só o Pedido do cliente do modal Observação.",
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

/** true quando BUDGET_ITEM_CUSTOMER_ORDER = ON (falha de leitura = desligado). */
export async function isBudgetItemCustomerOrderOn() {
  try {
    const feature = await resolveFeature({ featureCode: BUDGET_ITEM_CUSTOMER_ORDER_FEATURE });
    return Boolean(feature?.enabled)
      && String(feature?.optionCode || 'OFF').toUpperCase() === 'ON';
  } catch (err) {
    console.warn('[xpedItem] leitura falhou:', err?.message);
    return false;
  }
}
