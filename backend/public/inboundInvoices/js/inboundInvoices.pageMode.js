/* ╔══════════════════════════════════════════════════════════════════╗
   ║ inboundInvoices.pageMode.js — Criar/editar a nota em página      ║
   ║ CONSART ERP | Frontend (ESM)                                     ║
   ║                                                                  ║
   ║ Nota nova, importação e rascunho abrem como PÁGINA (a lista some, ║
   ║ o editor ocupa a tela e ganha "← Voltar para a lista"). Nota      ║
   ║ lançada (somente leitura) continua no modal, só para visualizar. ║
   ║ Usa o mesmo #tab-form: observa hidden / is-read-only / is-loading ║
   ║ e liga #tab-form.is-page + body.inbound-page-mode.                ║
   ║ O endereço ganha ?nota=<id> (ou ?nota=nova): o Voltar do          ║
   ║ navegador volta para a lista.                                     ║
   ╚══════════════════════════════════════════════════════════════════╝ */

'use strict';

export function initPageMode({ state, refs }) {
  const panel = refs.editModal || document.querySelector('#tab-form');
  if (!panel) return;
  const list = document.querySelector('#tab-list');
  const btnClose = refs.btnCloseInvoiceModal || document.querySelector('#btnCloseInvoiceModal');
  const closeLabel = btnClose?.innerHTML;

  const isPage = () => panel.classList.contains('is-page');

  function pageUrl() {
    const url = new URL(window.location.href);
    const id = String(refs.fldId?.value || '').trim();
    url.searchParams.delete('id');
    url.searchParams.set('nota', id || 'nova');
    return url;
  }

  function listUrl() {
    const url = new URL(window.location.href);
    url.searchParams.delete('nota');
    url.searchParams.delete('id');
    return url;
  }

  function sync() {
    const open = !panel.hidden;
    // Durante o carregamento ainda não se sabe se é rascunho: mantém o modo atual.
    if (open && panel.classList.contains('is-loading')) return;
    const page = open && !state.inboundInvoiceReadOnly && !panel.classList.contains('is-read-only');
    if (page === isPage()) {
      if (page && history.state?.inboundPage) history.replaceState(history.state, '', pageUrl());
      return;
    }

    panel.classList.toggle('is-page', page);
    document.body.classList.toggle('inbound-page-mode', page);
    if (list) list.hidden = page;
    if (btnClose) {
      btnClose.innerHTML = page ? '<span aria-hidden="true">←</span> Voltar para a lista' : closeLabel;
      btnClose.classList.toggle('modal__close', !page);
      btnClose.classList.toggle('btn', page);
      btnClose.classList.toggle('btn-toolbar', page);
      btnClose.classList.toggle('btn-sm', page);
      btnClose.title = page ? 'Voltar para a lista (o rascunho salvo continua na lista)' : 'Fechar';
    }
    window.scrollTo(0, 0);

    if (page && !history.state?.inboundPage) {
      history.pushState({ inboundPage: true }, '', pageUrl());
    } else if (!page && history.state?.inboundPage) {
      history.back(); // tira o ?nota= do endereço
    } else if (!page) {
      history.replaceState(history.state, '', listUrl());
    }
  }

  new MutationObserver(sync).observe(panel, { attributes: true, attributeFilter: ['hidden', 'class'] });

  // Voltar do navegador com a página aberta = Voltar para a lista.
  window.addEventListener('popstate', () => {
    if (isPage() && !panel.hidden) btnClose?.click();
  });

  // ?nota=<id> abre a nota direto (link ou F5 na página de edição).
  const param = new URLSearchParams(window.location.search).get('nota');
  if (param) {
    history.replaceState(null, '', listUrl());
    if (param === 'nova') void state.actions.openFormNew?.();
    else if (Number(param) > 0) void state.actions.openFormEdit?.(Number(param));
  }
}
