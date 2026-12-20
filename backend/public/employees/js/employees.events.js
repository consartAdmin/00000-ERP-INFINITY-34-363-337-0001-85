// ╔══════════════════════════════════════════════════════════════════════════════╗
// ║ employees.events.js — Bind de eventos (CONSART ERP | ESM)                    ║
// ╚══════════════════════════════════════════════════════════════════════════════╝
'use strict';

import { el } from './employees.dom.js';
import { state } from './employees.state.js';
import { openEmployeeModal, setModalTab } from './employees.view.js';
import { resetDocForm, saveDocument, loadEmployeeDocs, openDocSmart, downloadDocSmart, loadDocByIdToForm, deleteDocument } from './employees.docs.js';
import { openReportsModal, generateReport } from './employees.reports.js';
import { loadEmployees, selectEmployee, clearSelection, saveEmployee, softInactivateSelected, hardDeleteSelected } from './employees.core.js';
import { notify } from '/public/includes/js/listPage.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';

const fail = (e) => notify(e?.message || String(e), 'error');

export function bindEvents() {
  // abas internas do modal
  el.modalTabs.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.emp-modal-tab');
    if (btn && !btn.disabled) setModalTab(btn.dataset.empTab);
  });

  // fechar o modal (X, Cancelar, Esc, fundo) descarta alterações não salvas
  el.employeeModal.addEventListener('modal:close', () => {
    clearSelection().catch(fail);
  });

  // search (sempre volta para a página 1)
  const doSearch = async () => {
    await loadEmployees({
      q: el.employeesSearch.value.trim(),
      status: el.employeesStatus.value,
      page: 1,
    });
  };

  // busca ao digitar (350 ms) ou Enter; Situação filtra ao trocar
  let searchTimer = null;
  el.employeesSearch.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => doSearch().catch(fail), 350);
  });
  el.employeesSearch.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); clearTimeout(searchTimer); doSearch().catch(fail); }
  });
  el.employeesStatus.addEventListener('change', () => doSearch().catch(fail));

  // pagination
  el.btnPreviousPage.addEventListener('click', () => {
    if (state.page > 1) loadEmployees({ page: state.page - 1 }).catch(fail);
  });
  el.btnNextPage.addEventListener('click', () => {
    loadEmployees({ page: state.page + 1 }).catch(fail);
  });
  el.empRowsPerPage.addEventListener('change', () => {
    state.pageSize = Number(el.empRowsPerPage.value) || 50;
    loadEmployees({ page: 1 }).catch(fail);
  });

  // new
  el.btnNewEmployee.addEventListener('click', async () => {
    await clearSelection();
    openEmployeeModal('dados');
  });

  // relatórios
  el.btnReports.addEventListener('click', () => openReportsModal().catch(fail));
  el.reportsForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    generateReport();
  });

  // lista: duplo clique abre; botão direito = Editar, Documentos, Inativar, Excluir
  const openRow = async (tr, tab = 'dados') => {
    try {
      await selectEmployee(tr.dataset.id);
      openEmployeeModal(tab);
    } catch (e) {
      fail(e);
    }
  };
  const withRow = (tr, fn) => async () => {
    try {
      await selectEmployee(tr.dataset.id);
      await fn();
    } catch (e) {
      fail(e);
    }
  };
  bindRowContextMenu(el.employeesTableBody, {
    rowSelector: 'tr[data-id]',
    onDoubleClick: (tr) => openRow(tr),
    getItems: (tr) => [
      { label: 'Editar', icon: 'edit', onSelect: () => openRow(tr) },
      { label: 'Documentos', icon: 'document', onSelect: () => openRow(tr, 'docs') },
      tr.dataset.active === '1'
        ? { label: 'Inativar', icon: 'toggle', onSelect: withRow(tr, softInactivateSelected) }
        : null,
      { label: 'Excluir', icon: 'delete', danger: true, onSelect: withRow(tr, hardDeleteSelected) },
    ],
  });

  // form submit
  el.form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try { await saveEmployee(); } catch (e) { fail(e); }
  });

  // inactivate/hard delete
  el.btnInactivateEmployee.addEventListener('click', async () => {
    try { await softInactivateSelected(); } catch (e) { fail(e); }
  });
  el.btnHardDeleteEmployee.addEventListener('click', async () => {
    try { await hardDeleteSelected(); } catch (e) { fail(e); }
  });

  // docs reload
  el.btnReloadDocs.addEventListener('click', async () => {
    try {
      if (!state.selectedId) return;
      await loadEmployeeDocs(state.selectedId);
    } catch (e) {
      fail(e);
    }
  });

  // doc file pick auto fill
  el.file_pick.addEventListener('change', () => {
    const f = el.file_pick.files?.[0];
    if (f && !el.file_name.value) el.file_name.value = f.name;
  });

  // doc form submit
  el.docForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try { await saveDocument(); } catch (e) { fail(e); }
  });

  // doc clear
  el.btnClearDocForm.addEventListener('click', resetDocForm);

  // docs table actions
  el.docsTableBody.addEventListener('click', async (ev) => {
    const btnDel      = ev.target.closest('.js-doc-del');
    const btnOpen     = ev.target.closest('.js-doc-open');
    const btnEdit     = ev.target.closest('.js-doc-edit');
    const btnDownload = ev.target.closest('.js-doc-download');

    try {
      if (btnOpen) {
        const docId = Number(btnOpen.getAttribute('data-docid'));
        const gcsPath = String(btnOpen.getAttribute('data-gcs') || '').trim();
        const url = String(btnOpen.getAttribute('data-url') || '').trim();
        if (docId) await openDocSmart({ documentId: docId, gcsPath: gcsPath || null, url: url || null });
        return;
      }

      if (btnDownload) {
        const docId = Number(btnDownload.getAttribute('data-docid'));
        const gcsPath = String(btnDownload.getAttribute('data-gcs') || '').trim();
        const url = String(btnDownload.getAttribute('data-url') || '').trim();
        const fname = String(btnDownload.getAttribute('data-fname') || '').trim() || 'documento';
        if (docId) await downloadDocSmart({ documentId: docId, gcsPath: gcsPath || null, url: url || null, filename: fname });
        return;
      }

      if (btnEdit) {
        const docId = Number(btnEdit.getAttribute('data-docid'));
        if (docId) await loadDocByIdToForm(docId);
        return;
      }

      if (btnDel) {
        const docId = Number(btnDel.getAttribute('data-docid'));
        if (docId) await deleteDocument(docId);
        return;
      }
    } catch (e) {
      fail(e);
    }
  });
}