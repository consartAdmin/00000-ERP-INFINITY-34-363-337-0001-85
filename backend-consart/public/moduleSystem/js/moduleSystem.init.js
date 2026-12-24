import { loadModules, registrarLote, registrarMenuLinha, registrarPaginacao } from './moduleSystem.actions.js';
import { elements } from './moduleSystem.config.js';
import { registrarFormulario, resetForm } from './moduleSystem.form.js';
import { registrarSeletorIcones } from './moduleSystem.iconPicker.js';
import { validarElementos } from './moduleSystem.validation.js';


function iniciar() {
  validarElementos(elements);
  registrarFormulario(loadModules);
  registrarSeletorIcones();
  registrarPaginacao();
  registrarLote();
  registrarMenuLinha();
  resetForm();
  loadModules();
}

iniciar();
