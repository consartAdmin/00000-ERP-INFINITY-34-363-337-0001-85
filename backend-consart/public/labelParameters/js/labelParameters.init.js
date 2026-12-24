import {
  loadParameters,
  removeParameter,
  submitParameter,
} from './labelParameters.actions.js';
import { bindDesigner } from './labelParameters.designer.js';
import { resetForm } from './labelParameters.form.js';
import { bindDesignerModalKeyboard, openDesignerModal, toast } from './labelParameters.modal.js';
import { $ } from './labelParameters.utils.js';

function bindEvents() {
  // Busca, ordenação e paginação ficam no listPage (labelParameters.render.js).
  $('#filterActive')?.addEventListener('change', () => loadParameters());
  $('#labelParametersForm')?.addEventListener('submit', submitParameter);
  $('#btnDeleteParameter')?.addEventListener('click', removeParameter);
  document.addEventListener('label-parameter-delete', (event) => {
    removeParameter(event.detail?.id);
  });
  $('#btnResetForm')?.addEventListener('click', () => {
    resetForm();
    toast.info('Formulário limpo', 'Os campos foram limpos.');
  });
  $('#btnNewParameter')?.addEventListener('click', () => {
    resetForm();
    openDesignerModal();
    toast.info('Novo parâmetro', 'Preencha os dados e monte o layout visual.');
  });
  bindDesigner();
  bindDesignerModalKeyboard();
}

function init() {
  bindEvents();
  resetForm();
  loadParameters();
}

document.readyState === 'loading'
  ? document.addEventListener('DOMContentLoaded', init, { once: true })
  : init();
