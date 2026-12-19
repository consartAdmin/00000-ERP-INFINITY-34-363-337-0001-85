// ╔════════════════════════════════════════════════════════════╗
// ║ customerStatusTypes.modal.js — Modal Novo/Editar (modals.css)║
// ╚════════════════════════════════════════════════════════════╝

import { state } from './customerStatusTypes.state.js';
import { clearForm, fillForm } from './customerStatusTypes.form.js';

export const isTypeModalOpen = () => Boolean(state.refs.modal?.classList.contains('is-open'));

function open() {
  state.refs.modal?.classList.add('is-open');
  setTimeout(() => state.refs.inputName?.focus(), 30);
}

export function openNewTypeModal() {
  state.editingId = null;
  clearForm();
  if (state.refs.modalTitle) state.refs.modalTitle.textContent = 'Novo status';
  if (state.refs.modalCaption) state.refs.modalCaption.textContent = 'Cadastre um status para classificar os clientes.';
  open();
}

export function openEditTypeModal(row) {
  state.editingId = Number(row?.id);
  fillForm(row);
  if (state.refs.modalTitle) state.refs.modalTitle.textContent = `Editar status #${state.editingId}`;
  if (state.refs.modalCaption) state.refs.modalCaption.textContent = 'Atualize os dados do status selecionado.';
  open();
}

export function closeTypeModal() {
  state.refs.modal?.classList.remove('is-open');
  state.editingId = null;
}
