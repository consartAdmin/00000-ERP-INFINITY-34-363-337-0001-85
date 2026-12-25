'use strict';

import { DEFAULT_LIMIT } from './mobilized.config.js';

export const state = {
  rows: [], itemRows: [], total: 0, limit: DEFAULT_LIMIT, offset: 0,
  summary: { items_count: 0, items_total: 0, items_missing_price: 0 },
  // items = Itens por grupo (padrão) · cards = Mobilizados em cards · list = Mobilizados em lista
  viewMode: (() => {
    try {
      const saved = localStorage.getItem('mobilized.viewMode2');
      return ['items', 'cards', 'list'].includes(saved) ? saved : 'items';
    } catch { return 'items'; }
  })(),
  groups: [],
  standaloneItem: false, // Novo item direto no Grupo/Subgrupo (sem título)
  sortColumn: 'acquired_at', sortDirection: 'desc',
  selectedId: null, selectedRow: null, items: [], attachments: [], selectedItemsTotal: 0,
};

const $ = (selector, root = document) => root.querySelector(selector);

export const dom = {
  table: $('#mobilizedTable'), list: $('#tableBody'),
  cards: $('#mobilizedCards'), cardsWrap: $('#mobilizedCardsWrap'), tableWrap: $('#mobilizedTableWrap'),
  viewMode: $('#viewMode'), itemsView: $('#mobilizedItemsView'), itemsWrap: $('#mobilizedItemsWrap'),
  groupFilter: $('#groupFilter'), subgroupFilter: $('#subgroupFilter'), btnGroups: $('#btnGroups'),
  btnQuickGroups: $('#btnQuickGroups'), btnNewItem: $('#btnNewItem'), btnItemGroups: $('#btnItemGroups'),
  // modal grupos
  groupsModal: $('#groupsModal'), groupsBody: $('#groupsBody'), subgroupsBody: $('#subgroupsBody'),
  groupsCount: $('#groupsCount'), subgroupsCount: $('#subgroupsCount'), subgroupsTitle: $('#subgroupsTitle'),
  groupName: $('#groupName'), btnGroupSave: $('#btnGroupSave'), btnGroupCancel: $('#btnGroupCancel'),
  subgroupName: $('#subgroupName'), btnSubgroupSave: $('#btnSubgroupSave'), btnSubgroupCancel: $('#btnSubgroupCancel'),
  form: $('#formMobilized'), itemsBody: $('#itemsBody'),
  q: $('#q'), statusFilter: $('#statusFilter'), periodFilter: $('#periodFilter'),
  btnNew: $('#btnNew'), btnClearFilters: $('#btnClearFilters'),
  // rodapé padrão
  tableInfo: $('#apTableInfo'), pageInfo: $('#infoPagina'), perPage: $('#perPage'),
  btnPrev: $('#pagAnterior'), btnNext: $('#pagProxima'),
  sumItems: $('#sumItems'), sumTotal: $('#sumTotal'), sumMissing: $('#sumMissing'),
  // modal detalhes
  detailsModal: $('#detailsModal'), detailsTitle: $('#detailsModalTitle'),
  btnSave: $('#btnSave'), btnDelete: $('#btnDelete'), btnAddItem: $('#btnAddItem'),
  // etiquetas (caixa / produto)
  btnLabelsAll: $('#btnLabelsAll'), btnItemsLabels: $('#btnItemsLabels'), btnItemLabel: $('#btnItemLabel'),
  btnPdfAll: $('#btnPdfAll'), btnPdfDownload: $('#btnPdfDownload'), btnOpenPdf: $('#btnOpenPdf'),
  btnPdfPickUpload: $('#btnPdfPickUpload'), btnPdfGenerateUpload: $('#btnPdfGenerateUpload'),
  pdfFile: $('#pdfFile'), pdfInfo: $('#pdfInfo'),
  kpiItemsCount: $('#kpiItemsCount'), kpiItemsTotal: $('#kpiItemsTotal'), kpiItemsMissing: $('#kpiItemsMissing'),
  itemsFootTotal: $('#itemsFootTotal'),
  // modal item
  itemModal: $('#itemModal'), itemModalTitle: $('#itemModalTitle'), btnItemSave: $('#btnItemSave'),
  btnItemSetImageUrl: $('#btnItemSetImageUrl'), btnItemClearImageUrl: $('#btnItemClearImageUrl'),
  itemImgPreview: $('#item_img_preview'),
  // modal imagens (miniatura da lista)
  imageModal: $('#imageModal'), imageModalTitle: $('#imageModalTitle'), imageModalMain: $('#imageModalMain'),
  imageModalCaption: $('#imageModalCaption'), imageModalThumbs: $('#imageModalThumbs'),
  imageModalDivider: $('#imageModalDivider'), btnImageOpenMobilized: $('#btnImageOpenMobilized'),
};

export const fields = {
  mobilized_id: $('#mobilized_id'), title: $('#title'), status: $('#status'),
  acquired_at: $('#acquired_at'), source_system: $('#source_system'),
  external_ref: $('#external_ref'), notes: $('#notes'),
  mobilized_group_id: $('#mobilized_group_id'), mobilized_subgroup_id: $('#mobilized_subgroup_id'),
};

export const itemFields = {
  mobilized_item_id: $('#mobilized_item_id'), sku: $('#item_sku'), description: $('#item_description'),
  model: $('#item_model'), serial_number: $('#item_serial_number'), nfe_ref: $('#item_nfe_ref'),
  quantity: $('#item_quantity'), unit: $('#item_unit'), unit_price: $('#item_unit_price'),
  total_value: $('#item_total_value'), notes: $('#item_notes'),
  mobilized_group_id: $('#item_group_id'), mobilized_subgroup_id: $('#item_subgroup_id'),
};

export const itemImageFile = Object.assign(document.createElement('input'), {
  type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: true,
});
