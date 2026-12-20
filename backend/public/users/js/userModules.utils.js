import { notify } from '/public/includes/js/listPage.js';

(() => {
  'use strict';
  const app = (window.userModules = window.userModules || {});

  function formatDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const dia = String(d.getDate()).padStart(2, '0');
    const mes = String(d.getMonth() + 1).padStart(2, '0');
    const ano = d.getFullYear();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${dia}/${mes}/${ano} ${hh}:${mm}`;
  }

  // antes só ia para o console (o usuário não via sucesso nem erro)
  function showToast(msg, tipo = 'info') {
    notify(msg, ['success', 'error', 'warning'].includes(tipo) ? tipo : 'info');
  }

  app.utils = { formatDate, showToast };
})();
