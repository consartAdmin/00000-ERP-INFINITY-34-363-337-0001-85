// ╔══════════════════════════════════════════════════════════════════════╗
// ║ cashMoviments.events.js — Bind de eventos                           ║
// ║ CONSART ERP | Caixa (Frontend ESM)                                  ║
// ║ ✅ Sem dependências circulares                                       ║
// ║ ✅ Centraliza chamadas de recarregarLista()                          ║
// ║ ✅ Abas compatíveis com tabs.css                                     ║
// ║ ✅ Delegação segura para Editar/Excluir                              ║
// ║ ✅ Proteção contra inicialização duplicada                           ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { state } from './cashMoviments.state.js';
import createSortableTable from '/public/includes/js/sortableTable.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { notify } from '/public/includes/js/listPage.js';
import { Modal } from '/public/includes/js/modal.js';

import {
  recarregarLista,
  onPagAnterior,
  onPagProxima,
  toggleMovementSelection,
  toggleAllMovementsOnPage,
  excluirMovimentacoesSelecionadas,
} from './cashMoviments.list.js';

import {
  onCreateSubmit,
} from './cashMoviments.create.js?v=9';

import { openBatchCreateModal } from './cashMoviments.batchCreate.js';
import { openTransferModal } from './cashMoviments.transfers.js';

import { openBatchEditModal } from './cashMoviments.batchEdit.js';
import { openFiscalDocumentModal } from './cashMoviments.fiscalDocuments.js';
import { isCmvSubcategory } from './cashMoviments.editModal.js';

import { applyAnoMes } from './cashMoviments.filters.js';

import {
  carregarSubcategoriasFiltro,
  encadearSubcategorias,
} from './cashMoviments.categories.js';

import {
  onAbrirRelatorioPdf,
  onBaixarZipPeriodo,
} from './cashMoviments.reports.js';

import {
  onTabelaClick,
  fecharModalEditar,
  onSubmitEdicao,
} from './cashMoviments.editModal.js';

// Impede que todos os listeners sejam registrados mais de uma vez.
let eventsBound = false;

export function bindEvents(dom) {
  if (eventsBound) {
    console.warn('[CAIXA][EVENTS] Eventos já inicializados.');
    return;
  }

  if (!dom) {
    console.error('[CAIXA][EVENTS] Objeto DOM não informado.');
    return;
  }

  eventsBound = true;

  console.log('[CAIXA][EVENTS] bindEvents inicializado');

  // ────────────────────────────────────────────────────────────────────
  // ABAS
  // ────────────────────────────────────────────────────────────────────
  const tabsContainer = document.querySelector('.tabs');

  tabsContainer?.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;

    const selectedTab = event.target.closest('.tab');

    if (
      !selectedTab ||
      !tabsContainer.contains(selectedTab) ||
      selectedTab.disabled
    ) {
      return;
    }

    const selectedPanelId = selectedTab.getAttribute('aria-controls');

    if (!selectedPanelId) {
      console.error(
        '[CAIXA][TABS] A aba não possui o atributo aria-controls.',
        selectedTab
      );
      return;
    }

    const selectedPanel = document.getElementById(selectedPanelId);

    if (!selectedPanel) {
      console.error(
        `[CAIXA][TABS] Painel não encontrado: #${selectedPanelId}`
      );
      return;
    }

    tabsContainer.querySelectorAll('.tab').forEach((tab) => {
      const isActive = tab === selectedTab;

      tab.classList.toggle('is-active', isActive);
      tab.setAttribute('aria-selected', String(isActive));
      tab.setAttribute('tabindex', isActive ? '0' : '-1');
    });

    document.querySelectorAll('.tab-panel').forEach((panel) => {
      const isActive = panel === selectedPanel;

      panel.classList.toggle('is-active', isActive);
      panel.hidden = !isActive;
    });

    if (selectedPanelId === 'tab-movs') {
      requestAnimationFrame(() => {
        window.__fitMovsHeight?.();
      });
    }
  });

  // ────────────────────────────────────────────────────────────────────
  // CREATE
  // ────────────────────────────────────────────────────────────────────
  dom.elFormCreate?.addEventListener('submit', async (event) => {
    await onCreateSubmit(dom, event);
  });

  // Lançar em lote: mesmos dados do formulário, várias datas/valores
  document.getElementById('btnLancarLote')?.addEventListener('click', () => {
    openBatchCreateModal(dom);
  });

  // Transferência entre contas (SAIDA na origem + ENTRADA no destino)
  document.getElementById('btnTransferirContas')?.addEventListener('click', () => {
    openTransferModal(dom);
  });

  // ＋ abre o modal Registrar (antes era a aba) com foco na Data/Hora
  dom.elBtnNova?.addEventListener('click', () => {
    Modal.open('modalRegistrar', { focusSelector: '#dataHora' });
  });

  // filtros aplicam sozinhos ao trocar (sem botão Filtrar)
  [dom.elFiltroConta, dom.elFiltroTipo, dom.elFiltroSubcat, document.getElementById('filtroSemAnexo')]
    .forEach((field) => field?.addEventListener('change', async () => {
      state.paginaAtual = 1;
      await recarregarLista(dom);
    }));

  // botão direito / duplo clique na linha (as ações ficam nos botões escondidos da linha)
  const clickHidden = (tr, act) => tr.querySelector(`.row-actions-cell button[data-act="${act}"]`)?.click();
  if (dom.elTabelaBody) bindRowContextMenu(dom.elTabelaBody, {
    rowSelector: 'tr[data-id]',
    onDoubleClick: (tr) => clickHidden(tr, 'edit'),
    getItems: (tr) => [
      { label: 'Editar', icon: 'edit', onSelect: () => clickHidden(tr, 'edit') },
      { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => clickHidden(tr, 'del') },
    ],
  });

  // ────────────────────────────────────────────────────────────────────
  // FILTROS / LISTAGEM
  // ────────────────────────────────────────────────────────────────────
  dom.elBtnFiltros?.addEventListener('click', async (event) => {
    event.preventDefault();

    state.paginaAtual = 1;
    await recarregarLista(dom);
  });

  // ────────────────────────────────────────────────────────────────────
  // PAGINAÇÃO
  // ────────────────────────────────────────────────────────────────────
  dom.elPagAnt?.addEventListener('click', async (event) => {
    event.preventDefault();
    await onPagAnterior(dom);
  });

  dom.elPagProx?.addEventListener('click', async (event) => {
    event.preventDefault();
    await onPagProxima(dom);
  });

  dom.elRowsPerPage?.addEventListener('change', async (event) => {
    event.preventDefault();

    const pageSize = Number(event.currentTarget.value);

    if (!Number.isInteger(pageSize) || pageSize <= 0) {
      console.error(
        '[CAIXA][PAGINATION] Quantidade de linhas inválida:',
        pageSize
      );
      return;
    }

    state.paginaAtual = 1;
    await recarregarLista(dom);
  });

  // ────────────────────────────────────────────────────────────────────
  // MODAL DE EDIÇÃO
  // ────────────────────────────────────────────────────────────────────
  dom.elBtnFecharModal?.addEventListener('click', (event) => {
    event.preventDefault();
    fecharModalEditar(dom);
  });

  dom.elBtnCancelarEdicao?.addEventListener('click', (event) => {
    event.preventDefault();
    fecharModalEditar(dom);
  });

  dom.elFormEdit?.addEventListener('submit', async (event) => {
    await onSubmitEdicao(dom, event);
  });

  // Esc é tratado pelo modal.js; aqui só limpa o formulário quando ele fecha.
  dom.modal?.addEventListener('modal:close', () => {
    if (state.movEmEdicao || window.__movIdEdicao) fecharModalEditar(dom);
  });

  // ────────────────────────────────────────────────────────────────────
  // SELEÇÃO E EXCLUSÃO EM LOTE
  // ────────────────────────────────────────────────────────────────────
  dom.elSelecionarTodas?.addEventListener('change', (event) => {
    toggleAllMovementsOnPage(dom, event.currentTarget.checked);
  });

  dom.elTabelaBody?.addEventListener('change', (event) => {
    const checkbox = event.target.closest('.movement-row-checkbox');

    if (!checkbox) return;

    toggleMovementSelection(
      dom,
      checkbox.dataset.id,
      checkbox.checked
    );
  });

  dom.elBtnExcluirSelecionados?.addEventListener('click', async (event) => {
    event.preventDefault();
    await excluirMovimentacoesSelecionadas(dom);
  });

  dom.elBtnEditarSelecionados?.addEventListener('click', async (event) => {
    event.preventDefault();
    await openBatchEditModal(dom);
  });

  dom.elBtnVincularNota?.addEventListener('click', async (event) => {
    event.preventDefault();
    await openFiscalDocumentModal(dom);
  });

  // Chip "⇄ TRF-n" da transferência na coluna Nº Doc
  dom.elTabelaBody?.addEventListener('click', async (event) => {
    const chip = event.target.closest?.('.cx-trf-chip[data-transfer-id]');
    if (!chip) return;
    event.preventDefault();
    await openTransferModal(dom, { transferId: Number(chip.dataset.transferId) });
  });

  // Chip da nota fiscal na coluna Nº Doc
  dom.elTabelaBody?.addEventListener('click', async (event) => {
    const chip = event.target.closest?.('.cx-nota-chip[data-nota-id]');
    if (!chip) return;
    event.preventDefault();
    await openFiscalDocumentModal(dom, { notaId: Number(chip.dataset.notaId) });
  });

  // ────────────────────────────────────────────────────────────────────
  // AÇÕES DA TABELA — EDITAR / EXCLUIR
  // ────────────────────────────────────────────────────────────────────
  document.addEventListener('click', async (event) => {
    if (!(event.target instanceof Element)) return;

    const actionButton = event.target.closest(
      '#corpoTabelaMovimentacoes button[data-act]'
    );

    if (!actionButton) return;

    event.preventDefault();
    event.stopPropagation();

    const action = actionButton.dataset.act;
    const id = Number(actionButton.dataset.id);

    console.log('[CAIXA][EVENTS] Ação detectada:', {
      action,
      id,
    });

    if (!Number.isInteger(id) || id <= 0) {
      console.error(
        '[CAIXA][EVENTS] ID inválido:',
        actionButton.dataset.id
      );

      notify('Não foi possível identificar a movimentação.');
      return;
    }

    try {
      await onTabelaClick(dom, event);
    } catch (error) {
      console.error(
        '[CAIXA][EVENTS] Erro ao processar ação da tabela:',
        error
      );

      notify('Não foi possível executar a ação selecionada.');
    }
  });

  // ────────────────────────────────────────────────────────────────────
  // FILTRO Q — ENTER + DEBOUNCE
  // ────────────────────────────────────────────────────────────────────
  dom.elFiltroQ?.addEventListener('keydown', async (event) => {
    if (event.key !== 'Enter') return;

    event.preventDefault();

    state.paginaAtual = 1;
    await recarregarLista(dom);
  });

  let qTimer = null;

  dom.elFiltroQ?.addEventListener('input', () => {
    window.clearTimeout(qTimer);

    qTimer = window.setTimeout(async () => {
      state.paginaAtual = 1;
      await recarregarLista(dom);
    }, 400);
  });

  // ────────────────────────────────────────────────────────────────────
  // ANO/MÊS — APLICA DE/ATÉ E RECARREGA
  // ────────────────────────────────────────────────────────────────────
  dom.elFiltroAno?.addEventListener('change', async () => {
    applyAnoMes(dom);

    state.paginaAtual = 1;
    await recarregarLista(dom);
  });

  dom.elFiltroMesSel?.addEventListener('change', async () => {
    applyAnoMes(dom);

    state.paginaAtual = 1;
    await recarregarLista(dom);
  });

  // ────────────────────────────────────────────────────────────────────
  // PERÍODO (date-range-field) — "Aplicar" no calendário RECARREGA
  // ────────────────────────────────────────────────────────────────────
  dom.elFiltroPeriodo?.addEventListener('range-change', async () => {
    state.paginaAtual = 1;
    await recarregarLista(dom);
  });

  // ────────────────────────────────────────────────────────────────────
  // MODAL DE OBSERVAÇÃO — CADASTRO
  // ────────────────────────────────────────────────────────────────────
  const fecharObs = () => {
    dom.modalObs?.setAttribute('hidden', '');
  };

  dom.elBtnObsAbrir?.addEventListener('click', (event) => {
    event.preventDefault();

    if (dom.elObsModal) {
      dom.elObsModal.value = dom.elObsHidden?.value || '';
    }

    dom.modalObs?.removeAttribute('hidden');
    dom.elObsModal?.focus();
  });

  dom.elBtnObsFecharX?.addEventListener('click', (event) => {
    event.preventDefault();
    fecharObs();
  });

  dom.elBtnObsCancelar?.addEventListener('click', (event) => {
    event.preventDefault();
    fecharObs();
  });

  dom.elBtnObsSalvar?.addEventListener('click', (event) => {
    event.preventDefault();

    if (dom.elObsHidden) {
      dom.elObsHidden.value = dom.elObsModal?.value || '';
    }

    fecharObs();
  });

  // ────────────────────────────────────────────────────────────────────
  // CATEGORIA / SUBCATEGORIA — CADASTRO E EDIÇÃO
  // ────────────────────────────────────────────────────────────────────
  dom.elCategoria?.addEventListener('change', async () => {
    await encadearSubcategorias(
      dom,
      dom.elCategoria,
      dom.elSubcategoria
    );
  });

  dom.elEditCategoria?.addEventListener('change', async () => {
    await encadearSubcategorias(
      dom,
      dom.elEditCategoria,
      dom.elEditSubcategoria
    );
  });

  // Dedutível no PIS/COFINS: C.M.V (compra para revenda) sugere "Sim".
  const sugerirPisCofins = (subSelect, pisSelect) => {
    if (!subSelect || !pisSelect) return;
    const name = subSelect.selectedOptions?.[0]?.textContent || '';
    pisSelect.value = isCmvSubcategory(name) ? 'true' : 'false';
  };

  dom.elSubcategoria?.addEventListener('change', () => {
    sugerirPisCofins(dom.elSubcategoria, dom.elIsPisCofinsCreditable);
  });

  dom.elEditSubcategoria?.addEventListener('change', () => {
    sugerirPisCofins(dom.elEditSubcategoria, dom.elEditIsPisCofinsCreditable);
  });

  // ────────────────────────────────────────────────────────────────────
  // FILTRO DE SUBCATEGORIA
  // ────────────────────────────────────────────────────────────────────
  dom.elFiltroCat?.addEventListener('change', async () => {
    await carregarSubcategoriasFiltro(dom);
    state.paginaAtual = 1;
    await recarregarLista(dom);
  });

  // ────────────────────────────────────────────────────────────────────
  // RELATÓRIO / ZIP
  // ────────────────────────────────────────────────────────────────────
  dom.elBtnRelatorio?.addEventListener('click', async (event) => {
    event.preventDefault();
    await onAbrirRelatorioPdf(dom);
  });

  dom.elBtnZip?.addEventListener('click', async (event) => {
    event.preventDefault();
    await onBaixarZipPeriodo(dom);
  });

  // ────────────────────────────────────────────────────────────────────
  // ORDENAÇÃO
  // ────────────────────────────────────────────────────────────────────
  // Todas as colunas; a ordenação é feita no backend (orderBy) por causa
  // da paginação. Padrão: Data/Hora mais recente primeiro.
  const tabelaMovs = document.getElementById('tabelaMovimentacoes');

  if (tabelaMovs) {
    createSortableTable({
      table: tabelaMovs,
      defaultColumn: 'data-hora',
      defaultDirection: 'desc',
      onSort: async ({ column, direction }) => {
        state.orderBy = `${column} ${direction.toUpperCase()}`;
        state.paginaAtual = 1;

        await recarregarLista(dom);
      },
    });
  }
}