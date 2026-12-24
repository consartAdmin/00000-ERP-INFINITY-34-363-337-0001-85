// ╔════════════════════════════════════════════════════════════╗
// ║ cashDocumentTypes.modal.js — Modal Novo/Editar (modals.css)  ║
// ╚════════════════════════════════════════════════════════════╝

import { state } from './cashDocumentTypes.state.js';

export const isDocTypeModalOpen = () => Boolean(state.refs.modal?.classList.contains('is-open'));

function fillForm(row = {}) {
  const { inputCode, inputName, inputIsActive } = state.refs;
  if (inputCode) inputCode.value = row.id ?? '';
  if (inputName) inputName.value = row.name ?? '';
  if (inputIsActive) inputIsActive.checked = row.is_active !== false;
}

export function getFormData() {
  const { inputName, inputIsActive } = state.refs;
  return {
    name: String(inputName?.value ?? '').trim(),
    is_active: Boolean(inputIsActive?.checked),
  };
}

function open() {
  state.refs.modal?.classList.add('is-open');
  setTimeout(() => state.refs.inputName?.focus(), 30);
}

export function openNewDocTypeModal() {
  state.editingId = null;
  fillForm({ is_active: true });
  if (state.refs.modalTitle) state.refs.modalTitle.textContent = 'Novo tipo de documento';
  if (state.refs.modalCaption) state.refs.modalCaption.textContent = 'Cadastre um tipo de documento para Contas a Pagar, Contas a Receber e Caixa.';
  open();
}

export function openEditDocTypeModal(row) {
  state.editingId = Number(row?.id);
  fillForm(row);
  if (state.refs.modalTitle) state.refs.modalTitle.textContent = `Editar tipo de documento #${state.editingId}`;
  if (state.refs.modalCaption) state.refs.modalCaption.textContent = 'Atualize os dados do tipo de documento selecionado.';
  open();
}

export function closeDocTypeModal() {
  state.refs.modal?.classList.remove('is-open');
  state.editingId = null;
}
