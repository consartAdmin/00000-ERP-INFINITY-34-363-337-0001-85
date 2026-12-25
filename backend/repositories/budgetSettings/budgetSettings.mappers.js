// ╔══════════════════════════════════════════════════════════════════════╗
// ║ budgetSettings.mappers.js — Linha do banco → objeto de parâmetros    ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { SETTINGS_ID, DEFAULTS } from './budgetSettings.catalog.js';
import { normalizeSeparationPrintSettings } from '../../services/separationPrintSettings.js';
import {
  normalizeDirectSaleTicketFormat,
  normalizeDirectSalePrintSettings,
} from '../../services/directSaleTicketSettings.js';
import { normalizeReceivableByOperation } from '../../services/receivableOperationDefaults.js';
import { normalizeMode, normalizeSeparationPdfFormat, normalizeOptionalId, normalizeBudgetPdfOrientation, normalizeBudgetPdfModel, normalizePriceTableMode, normalizeCommissionSource } from './budgetSettings.sanitizers.js';

export function normalizeRow(row) {
  if (!row) return null;

  const mode = normalizeMode(row);

  return {
    ...row,
    setting_id: Number(row.setting_id || SETTINGS_ID),
    out_of_stock_mode: mode,
    allow_out_of_stock: mode !== 'BLOCK',
    require_stock_lot: row.require_stock_lot === true,
    allow_manual_unit_price: row.allow_manual_unit_price !== false,
    // numeric chega do driver pg como string.
    max_discount_percent: Number(row.max_discount_percent ?? DEFAULTS.max_discount_percent),
    separation_pdf_format: normalizeSeparationPdfFormat(row.separation_pdf_format),
    default_operation_type_id: normalizeOptionalId(row.default_operation_type_id),
    default_payment_method_id: normalizeOptionalId(row.default_payment_method_id),
    default_bank_account_id: normalizeOptionalId(row.default_bank_account_id),
    separation_print_settings: normalizeSeparationPrintSettings(row.separation_print_settings),
    direct_sale_ticket_format: normalizeDirectSaleTicketFormat(row.direct_sale_ticket_format),
    direct_sale_print_settings: normalizeDirectSalePrintSettings(row.direct_sale_print_settings),
    budget_pdf_orientation: normalizeBudgetPdfOrientation(row.budget_pdf_orientation),
    budget_pdf_model: normalizeBudgetPdfModel(row.budget_pdf_model),
    price_table_mode: normalizePriceTableMode(row.price_table_mode),
    commission_source: normalizeCommissionSource(row.commission_source),
    receivable_by_operation: normalizeReceivableByOperation(row.receivable_by_operation),
  };
}
