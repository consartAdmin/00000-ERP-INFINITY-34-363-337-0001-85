// ╔════════════════════════════════════════════════════════════════════╗
// ║ salesReport.constants.js — Tabelas e status de NF-e                ║
// ║ Fonte do faturamento: public."invoicesIssued" (NF-es, inclusive as ║
// ║ importadas do sistema anterior) + orçamentos VENDA_DIRETA          ║
// ╚════════════════════════════════════════════════════════════════════╝

export const TB_INVOICES = 'public."invoicesIssued"';
export const TB_ORDERS = 'public."orders"';
export const TB_ORDER_ITEMS = 'public."ordersItems"';
export const TB_BUDGET_ITEMS = 'public."budgetsItems"';
export const TB_PRODUCTS = 'public."products"';
export const TB_BUDGETS = 'public."budgets"';
export const TB_SELLER_BY_BUDGETS = 'public."sellerByBudgets"';
export const TB_NFE_STATUS_MAP = 'public."nfeStatusMap"';
export const TB_CUSTOMERS = 'public."customers"';
export const TB_IMPORTED_ITEMS = 'public."invoicesIssuedImportedItems"';

// Tipos de venda do relatório (coluna sale_kind e filtro "Tipo de venda")
export const SALE_KIND = Object.freeze({
  NFE: 'NFE', // NF-e emitida por este sistema (pedido/orçamento)
  NFE_ANTIGA: 'NFE_ANTIGA', // NF-e do sistema anterior, importada pelo XML/chave
  VENDA_DIRETA: 'VENDA_DIRETA', // orçamento finalizado como Venda Direta (sem nota)
});

export const SALE_KIND_LABEL = Object.freeze({
  NFE: 'NF-e',
  NFE_ANTIGA: 'NF-e antiga',
  VENDA_DIRETA: 'Venda Direta',
});

// Filtro "Tipo de venda": todas | com_nfe | venda_direta
export const SALE_KIND_FILTERS = Object.freeze({
  com_nfe: ['NFE', 'NFE_ANTIGA'],
  venda_direta: ['VENDA_DIRETA'],
});

export const SALE_KIND_FILTER_LABEL = Object.freeze({
  todas: 'Todas',
  com_nfe: 'Com NF-e',
  venda_direta: 'Venda Direta',
});

export const NFE_VALIDAS = Object.freeze([
  'CONCLUIDO', 'CONCLUÍDO', 'CONCLUIDA', 'CONCLUÍDA',
  'AUTORIZADA', 'AUTORIZADO', 'EMITIDA', 'EMITIDO',
  'APROVADA', 'APROVADO', 'FINALIZADA', 'FINALIZADO',
  'AUTHORIZED', 'APPROVED', 'ISSUED',
]);

export const NFE_EXCLUIR = Object.freeze([
  'CANCELADA', 'CANCELADO', 'CANCELLED', 'CANCELED',
  'DENIED', 'DENEGADA', 'DENEGADO',
  'REJEITADA', 'REJEITADO', 'REJECTED',
]);
