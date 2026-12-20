// ╔══════════════════════════════════════════════════════════════════════╗
// ║ services/stockByLocationSetting.js                                   ║
// ║ Funcionalidade STOCK_BY_LOCATION — saldo de estoque por localização  ║
// ╚══════════════════════════════════════════════════════════════════════╝
//
// Opções OFF / ON, escopo GLOBAL/1. Nasce DESLIGADA: desligada, o sistema
// fica exatamente como antes (nenhuma tabela, nenhum gatilho).
// Ligada (e com PRODUCT_LOCATIONS em uso), na 1ª vez cria a tabela
// productsStockLocations, os gatilhos e põe o saldo atual de cada lote no
// local principal do produto (ou "SEM LOCAL"). Funciona com e sem lote.
// Ligue em Configurações > Sistema > Funcionalidades.

import { resolveFeature } from "../repositories/appFeatures/appFeaturesResolve.repository.js";
import { saveFeatureFull } from "../repositories/appFeatures/appFeaturesAdmin.repository.js";
import { resolveUseProductLocations } from "../repositories/productsLocations/productsLocationsFeature.repository.js";
import {
  ensureStockLocationsSchema,
  isStockLocationsInstalled,
} from "../repositories/productsStockLocations/productsStockLocationsSchema.repository.js";

export const STOCK_BY_LOCATION_FEATURE = "STOCK_BY_LOCATION";

export async function ensureStockByLocationFeature() {
  const existing = await resolveFeature({ featureCode: STOCK_BY_LOCATION_FEATURE });
  if (existing) return { ok: true, created: false };

  await saveFeatureFull(null, {
    feature: {
      feature_code: STOCK_BY_LOCATION_FEATURE,
      feature_name: "SALDO DE ESTOQUE POR LOCALIZAÇÃO",
      description: "Guarda quanto tem de cada produto/lote em cada localização. "
        + "Exige Localização de produtos (PRODUCT_LOCATIONS) em uso; funciona com ou sem lote. "
        + "Ao ligar, o saldo atual vai para o local principal de cada produto. "
        + "DESLIGADO = estoque igual a antes.",
      value_type: "OPTION",
      default_value: { optionCode: "OFF" },
      is_active: true,
    },
    options: [
      { option_code: "OFF", option_name: "DESLIGADO", description: "Saldo só por lote/produto (como antes)", sort_order: 1, is_active: true },
      {
        option_code: "ON",
        option_name: "LIGADO",
        description: "Saldo por localização",
        option_config: { saida: "PRINCIPAL_PRIMEIRO", entrada_nfe: "PRINCIPAL", inventario: "SO_LOCAL_CONTADO" },
        sort_order: 2,
        is_active: true,
      },
    ],
    assignments: [
      { scope_type: "GLOBAL", scope_id: 1, option_code: "OFF", is_enabled: true },
    ],
  });
  return { ok: true, created: true };
}

/** { on, locations } — on = STOCK_BY_LOCATION ligada E localizações em uso. */
export async function getStockByLocationStatus() {
  let feature = false;
  try {
    const f = await resolveFeature({ featureCode: STOCK_BY_LOCATION_FEATURE });
    feature = Boolean(f?.enabled) && String(f?.optionCode || "OFF").toUpperCase() === "ON";
  } catch (err) {
    console.warn("[stockByLocation] leitura da funcionalidade falhou:", err?.message);
  }
  let locations = true;
  try {
    locations = await resolveUseProductLocations();
  } catch {
    locations = true;
  }
  return { feature, locations, on: feature && locations };
}

let reconciledOnce = false;

/** Ligada: garante tabela/gatilhos e (1x por processo) confere os saldos. */
export async function prepareStockByLocation() {
  const status = await getStockByLocationStatus();
  if (!status.on) return { ...status, installed: await isStockLocationsInstalled() };
  const result = await ensureStockLocationsSchema({ reconcile: !reconciledOnce });
  reconciledOnce = true;
  return { ...status, installed: true, fixed: result.fixed };
}

/** Boot: cria a funcionalidade (OFF) e, se ligada, prepara/confere. */
export async function bootStockByLocation() {
  const created = await ensureStockByLocationFeature();
  const prepared = await prepareStockByLocation();
  return { created: created.created, ...prepared };
}
