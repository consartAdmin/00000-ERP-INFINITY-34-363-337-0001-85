/* ╔══════════════════════════════════════════════════════════════════════╗
   ║ FILE: nfeCce.init.js                                               ║
   ║ MODULE: NF-e | Carta de Correção Eletrônica (CC-e)                 ║
   ║ DESCRIPTION: Ponto de entrada do frontend CC-e                     ║
   ╚══════════════════════════════════════════════════════════════════════╝ */

'use strict';

import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import {
    clearAll,
    onConsultarStatus,
    onEmitirCce,
    onValidarCampos,
    openLastDocument,
    openManualDocument,
} from './nfeCce.actions.js';
import {
    onBuscarHistorico,
    onTabelaEventosClick,
    openSelectedEventDocument,
} from './nfeCce.history.js';
import {
    clearDetalhesEvento,
    clearResultadoEmissao,
    renderEventos,
    switchTab,
    updateCorrecaoCounter,
} from './nfeCce.render.js';
import { bindCceModal, isAnyCceModalOpen } from './nfeCce.modal.js';
import {
    onBuscarNfesEmitidas,
    onTabelaNfesEmitidasClick,
    renderNfesEmitidas,
} from './nfeCce.invoices.js';
import { els } from './nfeCce.state.js';
import { setFeedback, setJsonPreview } from './nfeCce.utils.js';

function bindTabs() {
    els.tabs.forEach((tab) => {
        tab.addEventListener('click', () => {
            switchTab(tab.dataset.tab);

            if (tab.dataset.tab === 'tab-historico') {
                void onBuscarHistorico();
            }
        });
    });
}

function bindActions() {
    els.correcao?.addEventListener('input', updateCorrecaoCounter);
    els.btnExecutarBuscaNfeEmitida?.addEventListener('click', onBuscarNfesEmitidas);
    els.tbodyNfesEmitidas?.addEventListener('click', onTabelaNfesEmitidasClick);
    els.buscaNfeEmitida?.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            void onBuscarNfesEmitidas();
        }
    });
    els.btnBuscarNfeEmitida?.addEventListener('click', () => {
        setTimeout(() => void onBuscarNfesEmitidas(), 0);
    });
    els.btnValidarCampos?.addEventListener('click', onValidarCampos);
    els.btnEmitirCce?.addEventListener('click', onEmitirCce);
    els.btnLimparTela?.addEventListener('click', clearAll);
    els.btnConsultarStatus?.addEventListener('click', onConsultarStatus);
    els.btnAbrirPdfUltimo?.addEventListener('click', () => openLastDocument('pdf'));
    els.btnAbrirXmlUltimo?.addEventListener('click', () => openLastDocument('xml'));
    els.btnAbrirPdf?.addEventListener('click', () => openManualDocument('pdf'));
    els.btnAbrirXml?.addEventListener('click', () => openManualDocument('xml'));
    els.btnBuscarHistorico?.addEventListener('click', onBuscarHistorico);
    els.btnAtualizarHistorico?.addEventListener('click', onBuscarHistorico);
    els.btnAbrirPdfEvento?.addEventListener('click', () =>
        openSelectedEventDocument('pdf')
    );
    els.btnAbrirXmlEvento?.addEventListener('click', () =>
        openSelectedEventDocument('xml')
    );
    els.tbodyEventosSalvos?.addEventListener('click', onTabelaEventosClick);

    // Padrão Consart: filtros buscam ao digitar; ações da linha no botão direito
    let timer = null;
    [els.filtroNfeNumber, els.filtroNfeKey, els.filtroIdOuChave].forEach((input) => {
        input?.addEventListener('input', () => {
            clearTimeout(timer);
            timer = setTimeout(() => void onBuscarHistorico(), 350);
        });
        input?.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                clearTimeout(timer);
                void onBuscarHistorico();
            }
        });
    });
    document.getElementById('btnLimparFiltrosCce')?.addEventListener('click', () => {
        [els.filtroNfeNumber, els.filtroNfeKey, els.filtroIdOuChave].forEach((input) => { if (input) input.value = ''; });
        void onBuscarHistorico();
    });
    if (els.tbodyEventosSalvos) {
        const rowButton = (tr, action) => tr.querySelector(`.row-actions-cell [data-action="${action}"]`);
        bindRowContextMenu(els.tbodyEventosSalvos, {
            rowSelector: 'tr[data-event-id]',
            onDoubleClick: (tr) => rowButton(tr, 'select')?.click(),
            getItems: (tr) => [
                { label: 'Ver detalhes', icon: 'view', onSelect: () => rowButton(tr, 'select')?.click() },
                !rowButton(tr, 'pdf')?.disabled && { label: 'Abrir PDF da CC-e', icon: 'document', onSelect: () => rowButton(tr, 'pdf')?.click() },
                !rowButton(tr, 'xml')?.disabled && { label: 'Baixar XML da CC-e', icon: 'xml', onSelect: () => rowButton(tr, 'xml')?.click() },
            ].filter(Boolean),
        });
    }
}

function bindKeyboardShortcuts() {
    document.addEventListener('keydown', (event) => {
        const target = event.target;
        const isTyping =
            target &&
            (target.tagName === 'INPUT' ||
                target.tagName === 'TEXTAREA' ||
                target.tagName === 'SELECT' ||
                target.isContentEditable);

        if (event.key === 'F5') return;

        if (event.key === 'Escape' && isAnyCceModalOpen()) return;

        if (event.ctrlKey && event.key.toLowerCase() === 'enter') {
            event.preventDefault();
            onEmitirCce();
            return;
        }

        // Esc não limpa mais a tela: fecha o menu do botão direito / modais
        // e apagava a lista inteira sem querer.
    });
}

export async function init() {
    bindTabs();
    bindActions();
    bindCceModal();
    bindKeyboardShortcuts();
    updateCorrecaoCounter();
    clearResultadoEmissao();
    clearDetalhesEvento();
    setJsonPreview(els.jsonRetorno, {});
    setJsonPreview(els.jsonConsultaStatus, {});
    setJsonPreview(els.jsonHistoricoRemoto, {});
    renderEventos([]);
    renderNfesEmitidas([]);
    switchTab('tab-emissao');
    await onBuscarHistorico();
}

document.addEventListener('DOMContentLoaded', init);
