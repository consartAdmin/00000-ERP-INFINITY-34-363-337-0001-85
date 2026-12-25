// ╔══════════════════════════════════════════════════════════════════════╗
// ║ implementationConsart.catalog.js — Módulos do ERP Infinity por área  ║
// ║ Base do checklist de Implantação de Clientes (Consart ERP).          ║
// ║ key = chave fixa do módulo (os documentos padrão ficam presos nela). ║
// ║ Mudou o nome? Mude só o "name": a key não pode mudar.                ║
// ║ Fonte: classificação dos módulos por área (roteiro de demonstração). ║
// ╚══════════════════════════════════════════════════════════════════════╝

export const CATALOG = Object.freeze([
  { area: 'Configurações e cadastros base', modules: [
    ['empresa', 'Empresa, certificado digital e parâmetros fiscais'],
    ['usuarios', 'Usuários, perfis e acesso aos módulos'],
    ['clientes', 'Clientes (cadastro ou importação do Excel)'],
    ['fornecedores', 'Fornecedores e Fabricantes'],
    ['produtos', 'Produtos, unidades e códigos de barras'],
    ['formas-pagamento', 'Formas de pagamento, IBGE e contas de e-mail'],
  ] },
  { area: 'Vendas e CRM', modules: [
    ['orcamentos', 'Orçamentos'],
    ['pedidos', 'Pedidos e Kanban de Pedidos'],
    ['crm', 'CRM Gestão de Vendas'],
    ['rentabilidade', 'Rentabilidade do Orçamento'],
    ['vendedores', 'Vendedores e Vendedor por Usuário'],
    ['comissoes', 'Cadastro de Comissões e Comissão Vendedores'],
    ['tabela-precos', 'Tabela de Preços e Reajustes em Lote'],
    ['clientes-status', 'Status, segmentos e treinamentos de clientes'],
  ] },
  { area: 'Compras e Fornecedores', modules: [
    ['entradas-fiscais', 'Entradas Fiscais (NF-e de entrada)'],
    ['gestao-dfe', 'Gestão DF-e (notas contra o CNPJ)'],
    ['melhor-data-compra', 'Melhor Data de Compra'],
    ['estoque-min-max', 'Gestão de Estoque Mín./Máx.'],
    ['devolucao-fornecedor', 'Devolução de Mercadoria ao Fornecedor'],
  ] },
  { area: 'Estoque e Produtos', modules: [
    ['estoque-lotes', 'Estoque por Lote e Validade'],
    ['localizacoes', 'Localização de Produtos e etiquetas'],
    ['inventario', 'Inventário de Produtos e Inventário Mobile'],
    ['estoque-inicial', 'Estoque inicial (saldo de abertura)'],
    ['posicao-estoque', 'Posição de Estoque'],
    ['conciliacao-estoque', 'Conciliação Entradas x Saídas'],
    ['etiquetas', 'Impressão de Etiquetas'],
  ] },
  { area: 'Fiscal e NF-e', modules: [
    ['nfe', 'Notas Fiscais Emitidas (NF-e)'],
    ['eventos-nfe', 'Cancelar, Inutilizar e Carta de Correção'],
    ['nfce-pdv', 'NFC-e / PDV'],
    ['cadastros-fiscais', 'Cadastros Fiscais (NCM, CST, perfil fiscal)'],
    ['vinculos-fiscais', 'Vínculos Fiscais em Lote'],
    ['uso-consumo', 'Uso e Consumo'],
  ] },
  { area: 'Financeiro', modules: [
    ['contas-receber', 'Contas a Receber'],
    ['contas-pagar', 'Contas a Pagar'],
    ['caixa', 'Caixa (Movimentações)'],
    ['bancos', 'Bancos, contas e saldos bancários'],
    ['despesas', 'Gestão de Despesas, Débitos e Mobilizado'],
    ['entradas-despesas', 'Entradas de Despesas'],
    ['asaas', 'Integração Asaas (boletos e PIX)'],
  ] },
  { area: 'Contábil e Impostos', modules: [
    ['apuracao-impostos', 'Cálculo e Apuração de Impostos'],
    ['sped-fiscal', 'SPED Fiscal'],
    ['plano-contas', 'Plano de Contas'],
    ['dre-balanco', 'DRE Gerencial e Balanço Patrimonial'],
  ] },
  { area: 'Logística e Entregas', modules: [
    ['despacho', 'Montar Pedido para Despacho'],
    ['canhoto-digital', 'Etiquetas de Entrega e Canhoto Digital'],
    ['entregas-rotas', 'Entregas, Rotas e Motoristas'],
    ['transportadoras', 'Transportadoras'],
  ] },
  { area: 'Relatórios e Dashboards', modules: [
    ['home-paineis', 'Home com painéis'],
    ['relatorio-vendas', 'Relatório e Painel de Vendas'],
    ['acesso-dashboards', 'Acesso a Dashboards por usuário'],
    ['relatorios', 'Menu Relatórios'],
  ] },
  { area: 'Gestão de Pessoas (RH)', modules: [
    ['colaboradores', 'Colaboradores'],
    ['departamentos-cargos', 'Departamentos e Cargos'],
    ['encargos-rescisao', 'Encargos e Rescisão'],
  ] },
]);

// Modelos de checklist: áreas inteiras + módulos avulsos que entram marcados.
export const TEMPLATES = Object.freeze({
  COMPLETO: {
    label: 'ERP Infinity completo',
    areas: ['Configurações e cadastros base', 'Vendas e CRM', 'Compras e Fornecedores', 'Estoque e Produtos', 'Fiscal e NF-e', 'Financeiro', 'Relatórios e Dashboards'],
    keys: [],
  },
  COMERCIAL_FISCAL: {
    label: 'Comercial + Fiscal',
    areas: ['Configurações e cadastros base', 'Vendas e CRM', 'Fiscal e NF-e'],
    keys: ['entradas-fiscais', 'gestao-dfe', 'estoque-inicial', 'inventario', 'relatorio-vendas', 'home-paineis'],
  },
  PDV_FISCAL: {
    label: 'PDV + Fiscal',
    areas: [],
    keys: ['empresa', 'usuarios', 'produtos', 'formas-pagamento', 'nfce-pdv', 'nfe', 'eventos-nfe', 'cadastros-fiscais', 'estoque-inicial', 'inventario', 'caixa', 'relatorio-vendas'],
  },
  FINANCEIRO: {
    label: 'Financeiro',
    areas: ['Financeiro'],
    keys: ['empresa', 'usuarios', 'clientes', 'fornecedores', 'plano-contas', 'dre-balanco', 'home-paineis'],
  },
  PERSONALIZADO: { label: 'Personalizado (escolher tudo)', areas: [], keys: [] },
});

/** Lista plana: [{ key, name, area, area_order, sort_order }] */
export function flatCatalog() {
  const out = [];
  CATALOG.forEach((group, ai) => {
    group.modules.forEach(([key, name], mi) => {
      out.push({ key, name, area: group.area, area_order: ai + 1, sort_order: (ai + 1) * 100 + mi + 1 });
    });
  });
  return out;
}

export function templateKeys(templateCode) {
  const tpl = TEMPLATES[templateCode] || TEMPLATES.COMPLETO;
  const areaSet = new Set(tpl.areas);
  return new Set(flatCatalog().filter((m) => areaSet.has(m.area) || tpl.keys.includes(m.key)).map((m) => m.key));
}
