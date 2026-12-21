// ╔══════════════════════════════════════════════════════════════════════╗
// ║ documentNumbering.registry.js — Módulos com numeração configurável  ║
// ║ (próximo número + prefixo/nomenclatura), tela ⚙ Numeração.          ║
// ║                                                                      ║
// ║ kind 'serial': o número é a PK (sequence do banco). O prefixo só     ║
// ║   aparece na tela/PDF; o "próximo número" ajusta a sequence (setval) ║
// ║   e nunca fica igual ou abaixo do maior número que já existe.        ║
// ║ kind 'text': o número é texto gravado numa coluna. Gerado por        ║
// ║   nextDocumentNumber() = prefixo + sequência com zeros à esquerda,   ║
// ║   sempre acima do maior número já usado com o mesmo prefixo.         ║
// ║   legacy = formato antigo usado enquanto ninguém salvar a ⚙.         ║
// ║   optional = só gera quando o usuário liga (Contas a Receber/Pagar). ║
// ║   {ANO} no prefixo vira o ano atual e a sequência recomeça por ano.  ║
// ╚══════════════════════════════════════════════════════════════════════╝

export const DOCUMENT_NUMBERING_MODULES = Object.freeze({
  BUDGETS: {
    key: 'BUDGETS',
    label: 'Orçamentos',
    one: 'orçamento',
    kind: 'serial',
    table: 'public.budgets',
    column: 'budget_id',
    hint: 'O prefixo aparece na lista, no título, no PDF e no e-mail. A busca aceita com ou sem prefixo.',
  },
  ORDERS: {
    key: 'ORDERS',
    label: 'Pedidos',
    one: 'pedido',
    kind: 'serial',
    table: 'public."orders"',
    column: 'order_id',
    hint: 'O prefixo aparece na lista e no título do pedido. A busca aceita com ou sem prefixo.',
  },
  ACCOUNTS_RECEIVABLE: {
    key: 'ACCOUNTS_RECEIVABLE',
    label: 'Contas a Receber',
    one: 'título',
    kind: 'text',
    optional: true,
    table: 'public."accountsReceivable"',
    column: 'document_number',
    hint: 'Vale para o Nº do documento deixado em branco. Título com número de NF-e continua com o número da nota.',
  },
  ACCOUNTS_PAYABLE: {
    key: 'ACCOUNTS_PAYABLE',
    label: 'Contas a Pagar',
    one: 'conta',
    kind: 'text',
    optional: true,
    table: 'public."accountsPayable"',
    column: 'document_number',
    hint: 'Vale para o Nº do documento deixado em branco. Conta com número de NF-e continua com o número da nota.',
  },
  PURCHASE_ORDERS: {
    key: 'PURCHASE_ORDERS',
    label: 'Ordem de Compra',
    one: 'ordem de compra',
    kind: 'text',
    table: 'public."purchaseOrders"',
    column: 'order_number',
    legacy: { use_prefix: true, prefix: '{ANO}/', digits: 4 },
    hint: 'Use {ANO} no prefixo para colocar o ano (a sequência recomeça a cada ano).',
  },
  PURCHASE_QUOTATIONS: {
    key: 'PURCHASE_QUOTATIONS',
    label: 'Cotação de Compra',
    one: 'cotação',
    kind: 'text',
    table: 'public."purchaseQuotations"',
    column: 'quotation_number',
    legacy: { use_prefix: true, prefix: '{ANO}/', digits: 4 },
    hint: 'Use {ANO} no prefixo para colocar o ano (a sequência recomeça a cada ano).',
  },
  MANUFACTURES_ORDERS: {
    key: 'MANUFACTURES_ORDERS',
    label: 'Pedido ao Fabricante',
    one: 'pedido ao fabricante',
    kind: 'text',
    table: 'public."manufacturesOrders"',
    column: 'order_number',
    legacy: { use_prefix: true, prefix: 'MF-{ANO}-', digits: 5 },
    hint: 'Use {ANO} no prefixo para colocar o ano (a sequência recomeça a cada ano).',
  },
  INVENTORY: {
    key: 'INVENTORY',
    label: 'Inventário',
    one: 'inventário',
    kind: 'serial',
    table: 'public.inventories',
    column: 'inventory_id',
    hint: 'O número aparece na coluna Nº da lista de inventários e no título.',
  },
});

export const DOCUMENT_NUMBERING_KEYS = Object.freeze(Object.keys(DOCUMENT_NUMBERING_MODULES));

export function getModuleDef(key) {
  return DOCUMENT_NUMBERING_MODULES[String(key || '').trim().toUpperCase()] || null;
}
