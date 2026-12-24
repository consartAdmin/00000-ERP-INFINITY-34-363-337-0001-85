// ╔════════════════════════════════════════════════════════════╗
// ║ units.modal.js — Modal Nova/Editar unidade (modals.css)       ║
// ╚════════════════════════════════════════════════════════════╝

import { state } from './units.state.js';
import { clearForm, fillForm } from './units.form.js';

export const isUnitModalOpen = () => Boolean(state.refs.modal?.classList.contains('is-open'));

function open() {
  state.refs.modal?.classList.add('is-open');
  setTimeout(() => state.refs.inputUnit?.focus(), 30);
}

export function openNewUnitModal() {
  state.editingId = null;
  clearForm();
  if (state.refs.modalTitle) state.refs.modalTitle.textContent = 'Nova unidade';
  if (state.refs.modalCaption) state.refs.modalCaption.textContent = 'Cadastre uma unidade para uso no catálogo de produtos.';
  open();
}

export function openEditUnitModal(row) {
  state.editingId = Number(row?.id ?? row?.unit_id);
  if (!Number.isFinite(state.editingId) || state.editingId <= 0) {
    throw new Error('ID da unidade inválido.');
  }
  fillForm(row);
  if (state.refs.modalTitle) state.refs.modalTitle.textContent = `Editar unidade #${state.editingId}`;
  if (state.refs.modalCaption) state.refs.modalCaption.textContent = 'Atualize os dados da unidade selecionada.';
  open();
}

export function closeUnitModal() {
  state.refs.modal?.classList.remove('is-open');
  state.editingId = null;
}
