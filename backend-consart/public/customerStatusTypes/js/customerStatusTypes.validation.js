// ╔════════════════════════════════════════════════════════════╗
// ║ customerStatusTypes.validation.js — Validação do formulário  ║
// ╚════════════════════════════════════════════════════════════╝

import { isValidHexColor, normalizeHexColor } from './customerStatusTypes.utils.js';

export function validateTypeForm(data = {}) {
  const name_pt = String(data.name_pt ?? '').trim();
  const internal_code = String(data.internal_code ?? '').trim();
  const color_hex = normalizeHexColor(data.color_hex);
  const orderRaw = String(data.sort_order ?? '').trim();
  const sort_order = orderRaw === '' ? 0 : Number(orderRaw);

  if (!name_pt) return { valid: false, message: 'Informe o nome do status.', field: 'inputName' };
  if (!internal_code) return { valid: false, message: 'Informe o código interno.', field: 'inputCode' };
  if (color_hex && !isValidHexColor(color_hex)) {
    return { valid: false, message: 'Informe uma cor HEX válida. Exemplo: #FF0000', field: 'inputColor' };
  }
  if (!Number.isInteger(sort_order) || sort_order < 0) {
    return { valid: false, message: 'A ordem deve ser um número inteiro (0 ou maior).', field: 'inputOrder' };
  }

  return {
    valid: true,
    value: { name_pt, internal_code, color_hex: color_hex || null, sort_order, is_active: Boolean(data.is_active) },
  };
}
