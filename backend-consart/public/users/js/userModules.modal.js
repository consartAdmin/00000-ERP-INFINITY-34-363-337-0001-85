import { Modal } from '/public/includes/js/modal.js';

(() => {
  'use strict';
  const app = (window.userModules = window.userModules || {});

  Modal.setup();

  // Aliases conhecidos de nível de acesso → valor das opções do select
  const ALIASES = {
    ADMIN: 'Admin', ADMINISTRADOR: 'Admin', ADMINISTRATOR: 'Admin', SUPERADMIN: 'Admin',
    USER: 'User', USUARIO: 'User', 'USUÁRIO': 'User',
    VIEWER: 'Viewer', VISUALIZADOR: 'Viewer',
  };

  /**
   * Seleciona o nível de acesso sem deixar o select vazio:
   * o banco pode ter "ADMIN" (texto em maiúsculo) e o select usa "Admin".
   * Valores desconhecidos entram como opção extra, para não serem perdidos ao salvar.
   */
  function selecionarNivel(select, valor) {
    const bruto = String(valor ?? '').trim();
    select.querySelectorAll('option[data-extra]').forEach((o) => o.remove());
    if (!bruto) { select.value = 'User'; return; }

    const upper = bruto.toUpperCase();
    const opcao = [...select.options].find((o) => o.value.toUpperCase() === upper);
    if (opcao) { select.value = opcao.value; return; }
    if (ALIASES[upper]) { select.value = ALIASES[upper]; return; }

    const extra = new Option(bruto, bruto);
    extra.dataset.extra = '1';
    select.add(extra);
    select.value = bruto;
  }

  function modoSenha(edicao) {
    const obrig = document.getElementById('usuarioSenhaObrig');
    const hint = document.getElementById('usuarioSenhaHint');
    if (obrig) obrig.hidden = edicao;
    if (hint) hint.textContent = edicao ? 'Senha em branco mantém a atual' : 'Senha obrigatória no cadastro';
  }

  function exibir() {
    Modal.open(app.state.elements.modalBackdrop, { focusSelector: '#usuarioNome' });
  }

  function abrirNovo() {
    const e = app.state.elements;
    e.usuarioId.value = '';
    e.usuarioNome.value = '';
    e.usuarioEmail.value = '';
    selecionarNivel(e.usuarioAccessLevel, 'User');
    e.usuarioAtivo.value = 'true';
    e.usuarioSenha.value = '';
    e.modalTitulo.textContent = 'Novo usuário';
    modoSenha(false);
    exibir();
  }

  function abrirEdicao(user) {
    const e = app.state.elements;
    e.usuarioId.value = user.user_id;
    e.usuarioNome.value = user.name || '';
    e.usuarioEmail.value = user.email || '';
    selecionarNivel(e.usuarioAccessLevel, user.access_level);
    e.usuarioAtivo.value = user.is_active ? 'true' : 'false';
    e.usuarioSenha.value = '';
    e.modalTitulo.textContent = 'Editar usuário';
    modoSenha(true);
    exibir();
  }

  function fechar() {
    Modal.close(app.state.elements.modalBackdrop);
  }

  app.modal = { abrirNovo, abrirEdicao, fechar };
})();
