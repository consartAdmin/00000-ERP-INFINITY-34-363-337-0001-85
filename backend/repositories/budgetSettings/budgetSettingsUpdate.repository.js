// ╔══════════════════════════════════════════════════════════════════════╗
// ║ budgetSettingsUpdate.repository.js — Atualização dos parâmetros      ║
// ║ updateBudgetSettings (upsert parcial da linha singleton)             ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { TABLE, SETTINGS_ID, DEFAULTS } from './budgetSettings.catalog.js';
import { SELECT_COLUMNS } from './budgetSettings.constants.js';
import { assertDb } from './budgetSettings.utils.js';
import {
  resolveMode,
  resolveMaxDiscount,
  resolveBoolean,
  resolveSeparationPdfFormat,
  normalizeUpdatedBy,
  resolveOptionalId,
  resolveBudgetPdfOrientation,
  resolveBudgetPdfModel,
  resolvePriceTableMode,
  resolveCommissionSource,
} from './budgetSettings.sanitizers.js';
import { normalizeSeparationPrintSettings } from '../../services/separationPrintSettings.js';
import {
  normalizeDirectSaleTicketFormat,
  normalizeDirectSalePrintSettings,
} from '../../services/directSaleTicketSettings.js';
import { normalizeReceivableByOperation } from '../../services/receivableOperationDefaults.js';
import { normalizeRow } from './budgetSettings.mappers.js';
import { getBudgetSettings } from './budgetSettingsGet.repository.js';

// Atualização parcial: campos não informados mantêm o valor atual.
export async function updateBudgetSettings(db, settings = {}, updatedBy = null) {
  assertDb(db);

  const current = (await getBudgetSettings(db)) ?? normalizeRow({ ...DEFAULTS });

  const mode = resolveMode(settings, current);
  const maxDiscount = resolveMaxDiscount(settings, current);

  const { rows } = await db.query(`
    INSERT INTO ${TABLE.qualifiedName} (
      setting_id,
      out_of_stock_mode,
      allow_out_of_stock,
      require_stock_lot,
      allow_manual_unit_price,
      max_discount_percent,
      separation_pdf_format,
      default_operation_type_id,
      default_payment_method_id,
      default_bank_account_id,
      separation_print_settings,
      direct_sale_ticket_format,
      direct_sale_print_settings,
      budget_pdf_orientation,
      price_table_mode,
      receivable_by_operation,
      commission_source,
      budget_pdf_model,
      updated_at,
      updated_by
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $9, $10, $11, $12::jsonb, $13, $14::jsonb, $15, $16, $17::jsonb, $18, $19, NOW(), $8)
    ON CONFLICT (setting_id) DO UPDATE SET
      out_of_stock_mode = EXCLUDED.out_of_stock_mode,
      allow_out_of_stock = EXCLUDED.allow_out_of_stock,
      require_stock_lot = EXCLUDED.require_stock_lot,
      allow_manual_unit_price = EXCLUDED.allow_manual_unit_price,
      max_discount_percent = EXCLUDED.max_discount_percent,
      separation_pdf_format = EXCLUDED.separation_pdf_format,
      default_operation_type_id = EXCLUDED.default_operation_type_id,
      default_payment_method_id = EXCLUDED.default_payment_method_id,
      default_bank_account_id = EXCLUDED.default_bank_account_id,
      separation_print_settings = EXCLUDED.separation_print_settings,
      direct_sale_ticket_format = EXCLUDED.direct_sale_ticket_format,
      direct_sale_print_settings = EXCLUDED.direct_sale_print_settings,
      budget_pdf_orientation = EXCLUDED.budget_pdf_orientation,
      budget_pdf_model = EXCLUDED.budget_pdf_model,
      price_table_mode = EXCLUDED.price_table_mode,
      receivable_by_operation = EXCLUDED.receivable_by_operation,
      commission_source = EXCLUDED.commission_source,
      updated_at = NOW(),
      updated_by = EXCLUDED.updated_by
    RETURNING
      ${SELECT_COLUMNS}
  `, [
    SETTINGS_ID,
    mode,
    mode !== 'BLOCK',
    resolveBoolean(settings, current, 'require_stock_lot'),
    resolveBoolean(settings, current, 'allow_manual_unit_price'),
    maxDiscount,
    resolveSeparationPdfFormat(settings, current),
    normalizeUpdatedBy(updatedBy),
    resolveOptionalId(settings, current, 'default_operation_type_id'),
    resolveOptionalId(settings, current, 'default_payment_method_id'),
    resolveOptionalId(settings, current, 'default_bank_account_id'),
    // Ausente mantém o atual; enviado é normalizado (padrões preenchem o resto).
    JSON.stringify(normalizeSeparationPrintSettings(
      settings.separation_print_settings === undefined
        ? current.separation_print_settings
        : settings.separation_print_settings,
    )),
    normalizeDirectSaleTicketFormat(
      settings.direct_sale_ticket_format ?? current.direct_sale_ticket_format,
    ),
    JSON.stringify(normalizeDirectSalePrintSettings(
      settings.direct_sale_print_settings === undefined
        ? current.direct_sale_print_settings
        : settings.direct_sale_print_settings,
    )),
    resolveBudgetPdfOrientation(settings, current),
    resolvePriceTableMode(settings, current),
    // Financeiro por operação (ausente mantém o atual).
    JSON.stringify(normalizeReceivableByOperation(
      settings.receivable_by_operation === undefined
        ? current.receivable_by_operation
        : settings.receivable_by_operation,
    )),
    resolveCommissionSource(settings, current),
    resolveBudgetPdfModel(settings, current),
  ]);

  return normalizeRow(rows[0]);
}
