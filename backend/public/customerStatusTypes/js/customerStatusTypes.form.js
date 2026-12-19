// ╔════════════════════════════════════════════════════════════╗
// ║ customerStatusTypes.form.js — Formulário do modal            ║
// ╚════════════════════════════════════════════════════════════╝

import { state } from './customerStatusTypes.state.js';
import { DEFAULT_COLOR, esc, isValidHexColor, normalizeHexColor, safeColor } from './customerStatusTypes.utils.js';

export function renderPreview() {
  const { inputName, inputColor, colorPreview } = state.refs;
  if (!colorPreview) return;
  const color = safeColor(normalizeHexColor(inputColor?.value), DEFAULT_COLOR);
  const name = String(inputName?.value || '').trim() || 'STATUS';
  colorPreview.innerHTML = `<span style="display:inline-block;padding:3px 12px;border-radius:999px;background:${color};color:#fff;font-size:.75rem;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">${esc(name)}</span>`;
}

export function syncColorFromText() {
  const { inputColor, inputColorPicker } = state.refs;
  const color = normalizeHexColor(inputColor?.value);
  if (isValidHexColor(color) && inputColorPicker) inputColorPicker.value = color;
  renderPreview();
}

export function syncColorFromPicker() {
  const { inputColor, inputColorPicker } = state.refs;
  if (inputColor && inputColorPicker) inputColor.value = String(inputColorPicker.value || DEFAULT_COLOR).toUpperCase();
  renderPreview();
}

export function fillForm(row = {}) {
  const { inputName, inputCode, inputColor, inputColorPicker, inputOrder, inputIsActive } = state.refs;
  const color = safeColor(row.color_hex, DEFAULT_COLOR);
  if (inputName) inputName.value = row.name_pt ?? '';
  if (inputCode) inputCode.value = row.internal_code ?? '';
  if (inputColor) inputColor.value = row.color_hex ? String(row.color_hex).toUpperCase() : DEFAULT_COLOR;
  if (inputColorPicker) inputColorPicker.value = color;
  if (inputOrder) inputOrder.value = row.sort_order ?? 0;
  if (inputIsActive) inputIsActive.checked = row.is_active !== false;
  renderPreview();
}

export function clearForm() {
  fillForm({ name_pt: '', internal_code: '', color_hex: DEFAULT_COLOR, sort_order: 0, is_active: true });
}

export function getFormData() {
  const { inputName, inputCode, inputColor, inputOrder, inputIsActive } = state.refs;
  return {
    name_pt: inputName?.value ?? '',
    internal_code: inputCode?.value ?? '',
    color_hex: inputColor?.value ?? '',
    sort_order: inputOrder?.value ?? '0',
    is_active: Boolean(inputIsActive?.checked),
  };
}
