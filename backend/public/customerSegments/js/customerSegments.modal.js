// ╔════════════════════════════════════════════════════════════╗
// ║ customerSegments.modal.js — Modal Novo/Editar (modals.css)   ║
// ╚════════════════════════════════════════════════════════════╝

import { state } from './customerSegments.state.js';

export const isSegmentModalOpen = () => Boolean(state.refs.modal?.classList.contains('is-open'));

function fillForm(row = {}) {
  const { inputCode, inputName, inputDescription, inputIsActive } = state.refs;
  if (inputCode) inputCode.value = row.segment_code ?? '';
  if (inputName) inputName.value = row.segment_name ?? '';
  if (inputDescription) inputDescription.value = row.description ?? '';
  if (inputIsActive) inputIsActive.checked = row.is_active !== false;
}

export function getFormData() {
  const { inputName, inputDescription, inputIsActive } = state.refs;
  return {
    segment_name: String(inputName?.value ?? '').trim(),
    description: String(inputDescription?.value ?? '').trim(),
    is_active: Boolean(inputIsActive?.checked),
  };
}

function open() {
  state.refs.modal?.classList.add('is-open');
  setTimeout(() => state.refs.inputName?.focus(), 30);
}

export function openNewSegmentModal() {
  state.editingId = null;
  fillForm({ is_active: true });
  if (state.refs.modalTitle) state.refs.modalTitle.textContent = 'Novo segmento';
  if (state.refs.modalCaption) state.refs.modalCaption.textContent = 'Cadastre um segmento para classificar os clientes.';
  open();
}

export function openEditSegmentModal(row) {
  state.editingId = Number(row?.segment_id);
  fillForm(row);
  if (state.refs.modalTitle) state.refs.modalTitle.textContent = `Editar segmento ${row?.segment_code || `#${state.editingId}`}`;
  if (state.refs.modalCaption) state.refs.modalCaption.textContent = 'Atualize os dados do segmento selecionado.';
  open();
}

export function closeSegmentModal() {
  state.refs.modal?.classList.remove('is-open');
  state.editingId = null;
}
