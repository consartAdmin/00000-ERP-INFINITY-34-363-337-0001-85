// grades.modal.js — modal Nova/Editar grade (modals.css)
import { elements, state } from './grades.state.js';

export const isModalOpen = () => elements.gradeModal.classList.contains('is-open');

export function openCreateModal() {
  state.editingId = null;
  elements.formGrade.reset();
  elements.inputGrade.disabled = false;
  elements.inputAtivo.checked = true;
  elements.ativoField.style.display = 'none';
  elements.modalTitulo.textContent = 'Nova grade';
  elements.modalCaption.textContent = 'Cadastre uma grade (ex.: COR, TAMANHO).';
  elements.gradeModal.classList.add('is-open');
  setTimeout(() => elements.inputGrade.focus(), 30);
}

export function openEditModal(row) {
  if (!row) return;
  state.editingId = row.grade_id;
  elements.formGrade.reset();
  elements.inputGrade.value = row.grade || '';
  elements.inputGrade.disabled = true;
  elements.inputDescricao.value = row.description || '';
  elements.inputAtivo.checked = row.is_active !== false;
  elements.ativoField.style.display = '';
  elements.modalTitulo.textContent = `Editar grade #${row.grade_id}`;
  elements.modalCaption.textContent = 'O nome da grade não pode ser alterado após o cadastro.';
  elements.gradeModal.classList.add('is-open');
  setTimeout(() => elements.inputDescricao.focus(), 30);
}

export function closeModal() {
  elements.gradeModal.classList.remove('is-open');
  state.editingId = null;
}
