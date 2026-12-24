// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: userModules.init.js                                           ║
// ║ MODULE: User Management — Initialization                            ║
// ║ DESCRIPTION: Imports modules, maps DOM elements and registers events ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import './userModules.config.js';
import './userModules.state.js';
import './userModules.utils.js';
import './userModules.validation.js';
import './userModules.api.js';
import './userModules.render.js';
import './userModules.modal.js?v=2';
import './userModules.actions.js';
import './userModules.form.js';

(() => {
  'use strict';

  const app = (window.userModules = window.userModules || {});

  // ╔══════════════════════════════════════════════════════════════════╗
  // ║ DOM ELEMENT MAPPING                                              ║
  // ╚══════════════════════════════════════════════════════════════════╝

  function mapearElementos() {
    app.state.elements = {
      // Table
      tbody: document.getElementById('tableBody'),
      resumo: document.getElementById('usersResumo'),
      paginaInfo: document.getElementById('apTableInfo'),

      // Filters
      filtroBusca: document.getElementById('filtroBusca'),
      filtroAccessLevel: document.getElementById('filtroAccessLevel'),
      filtroAtivo: document.getElementById('filtroAtivo'),

      // Filter buttons
      rowsPerPage: document.getElementById('apRowsPerPage'),
      table: document.getElementById('usersTable'),
      btnLimpar: document.getElementById('btnLimparFiltros'),

      // Pagination
      btnAnterior: document.getElementById('btnPreviousPage'),
      btnProxima: document.getElementById('btnNextPage'),

      // New user
      btnNovo: document.getElementById('btnNovoUsuario'),

      // Modal
      modalBackdrop: document.getElementById('modalUsuario'),
      modalTitulo: document.getElementById('modalTitulo'),
      btnFecharModal: document.getElementById('btnCloseForm'),
      btnCancelarModal: document.getElementById('btnCancelForm'),

      // Form
      formUsuario: document.getElementById('formUsuario'),
      btnSalvarUsuario: document.getElementById('arForm'),

      // Form fields
      usuarioId: document.getElementById('usuarioId'),
      usuarioNome: document.getElementById('usuarioNome'),
      usuarioEmail: document.getElementById('usuarioEmail'),
      usuarioAccessLevel: document.getElementById(
        'usuarioAccessLevel'
      ),
      usuarioAtivo: document.getElementById('usuarioAtivo'),
      usuarioSenha: document.getElementById('usuarioSenha'),
    };
  }

  // ╔══════════════════════════════════════════════════════════════════╗
  // ║ REQUIRED ELEMENT VALIDATION                                      ║
  // ╚══════════════════════════════════════════════════════════════════╝

  function validarElementos() {
    const elementosAusentes = Object.entries(app.state.elements)
      .filter(([, elemento]) => !elemento)
      .map(([nome]) => nome);

    if (elementosAusentes.length > 0) {
      throw new Error(
        `Elementos HTML não encontrados: ${elementosAusentes.join(', ')}`
      );
    }
  }

  // ╔══════════════════════════════════════════════════════════════════╗
  // ║ FILTER EVENTS                                                    ║
  // ╚══════════════════════════════════════════════════════════════════╝

  function registrarEventosFiltros() {
    const e = app.state.elements;

    // busca ao digitar (350 ms) e selects ao trocar — sem botão Filtrar
    let timer = null;
    const recarregar = () => {
      app.state.paginaAtual = 1;
      app.actions.carregarUsuarios();
    };
    e.filtroBusca.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(recarregar, 350);
    });
    e.filtroAccessLevel.addEventListener('change', recarregar);
    e.filtroAtivo.addEventListener('change', recarregar);
    e.rowsPerPage.addEventListener('change', recarregar);

    e.btnLimpar.addEventListener('click', () => {
      e.filtroBusca.value = '';
      e.filtroAccessLevel.value = '';
      e.filtroAtivo.value = 'true';

      app.state.paginaAtual = 1;
      app.actions.carregarUsuarios();
    });

    e.filtroBusca.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;

      event.preventDefault();
      app.state.paginaAtual = 1;
      app.actions.carregarUsuarios();
    });
  }

  // ╔══════════════════════════════════════════════════════════════════╗
  // ║ PAGINATION EVENTS                                                ║
  // ╚══════════════════════════════════════════════════════════════════╝

  function registrarEventosPaginacao() {
    const e = app.state.elements;

    e.btnAnterior.addEventListener('click', () => {
      if (app.state.paginaAtual <= 1) return;

      app.state.paginaAtual -= 1;
      app.actions.carregarUsuarios();
    });

    e.btnProxima.addEventListener('click', () => {
      if (app.state.paginaAtual >= app.state.totalPaginas) return;

      app.state.paginaAtual += 1;
      app.actions.carregarUsuarios();
    });
  }

  // ╔══════════════════════════════════════════════════════════════════╗
  // ║ TABLE SORTING EVENTS                                             ║
  // ╚══════════════════════════════════════════════════════════════════╝

  function registrarEventosOrdenacao() {
    createSortableTable({
      table: app.state.elements.table,
      defaultColumn: app.state.ordenacao.sort,
      defaultDirection: app.state.ordenacao.dir,
      onSort: ({ column, direction }) => {
        app.state.ordenacao = { sort: column, dir: direction };
        app.state.paginaAtual = 1;
        app.actions.carregarUsuarios();
      },
    });

    // sem coluna Ações: botão direito + duplo clique
    bindRowContextMenu(app.state.elements.tbody, {
      rowSelector: 'tr[data-id]',
      onDoubleClick: (tr) => app.modal.abrirEdicao(app.state.rows[tr.dataset.id]),
      getItems: (tr) => {
        const user = app.state.rows[tr.dataset.id];
        return [
          { label: 'Editar', icon: 'edit', onSelect: () => app.modal.abrirEdicao(user) },
          { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => app.actions.excluirUsuario(user.user_id, user.name) },
        ];
      },
    });
  }

  // ╔══════════════════════════════════════════════════════════════════╗
  // ║ MODAL EVENTS                                                     ║
  // ╚══════════════════════════════════════════════════════════════════╝

  function registrarEventosModal() {
    const e = app.state.elements;
    // Fechar (✕, Cancelar, backdrop, Esc) é tratado pelo modal.js via data-modal-close.
    e.btnNovo.addEventListener('click', app.modal.abrirNovo);
  }

  // ╔══════════════════════════════════════════════════════════════════╗
  // ║ FORM EVENTS                                                      ║
  // ╚══════════════════════════════════════════════════════════════════╝

  function registrarEventosFormulario() {
    const e = app.state.elements;

    /*
     * O botão Salvar fica no modal__footer, fora do form, e usa form="formUsuario".
     */
    e.formUsuario.addEventListener(
      'submit',
      app.form.salvar
    );
  }

  // ╔══════════════════════════════════════════════════════════════════╗
  // ║ EVENT REGISTRATION                                               ║
  // ╚══════════════════════════════════════════════════════════════════╝

  function registrarEventos() {
    registrarEventosFiltros();
    registrarEventosPaginacao();
    registrarEventosOrdenacao();
    registrarEventosModal();
    registrarEventosFormulario();
  }

  // ╔══════════════════════════════════════════════════════════════════╗
  // ║ APPLICATION INITIALIZATION                                       ║
  // ╚══════════════════════════════════════════════════════════════════╝

  function inicializar() {
    try {
      mapearElementos();
      validarElementos();
      registrarEventos();
      app.actions.carregarUsuarios();
    } catch (error) {
      console.error(
        'Erro ao inicializar o módulo de usuários:',
        error
      );
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      inicializar,
      { once: true }
    );
  } else {
    inicializar();
  }
})();