// ╔══════════════════════════════════════════════════════════════════════╗
// ║ implementationConsart.catalog.js — Módulos do ERP Infinity por área  ║
// ║ Base do checklist de Implantação de Clientes (Consart ERP).          ║
// ║ key = chave fixa do item (os documentos padrão ficam presos nela).   ║
// ║ Mudou o nome? Mude só o "name": a key não pode mudar.                ║
// ║ Item = [key, nome, { kind, parent, where }]                          ║
// ║   kind  'M' módulo (padrão) | 'P' parâmetro/configuração             ║
// ║   parent key do item que puxa este nas implantações já abertas:      ║
// ║          se o pai está contratado, o item novo entra "Não iniciado". ║
// ║   where  onde fica no ERP Infinity (menu ou tela).                   ║
// ║ Fonte: menu do ERP (moduleSystemMenu.seed + jobs services/oneTime),  ║
// ║ Funcionalidades (appFeatures) e parâmetros das telas do backend/.    ║
// ║ Itens novos chegam sozinhos às implantações abertas (syncProject).   ║
// ╚══════════════════════════════════════════════════════════════════════╝

const P = (parent, where) => ({ kind: 'P', parent, where });
const M = (parent, where) => ({ kind: 'M', parent, where });

export const CATALOG = Object.freeze([
  { area: 'Configurações e cadastros base', modules: [
    ['empresa', 'Empresa, certificado digital e parâmetros fiscais', M(null, 'Contabilidade > Empresas / Fiscal > Certificado')],
    ['cfg-certificado', 'Certificado digital A1 (envio e validade)', P('empresa', 'Configurações > Certificado')],
    ['cfg-regime-tributario', 'Regime tributário e dados fiscais da empresa', P('empresa', 'Empresa Fiscal / Regimes tributários')],
    ['cfg-parametros-fiscais', 'Parâmetros fiscais (ambiente, série, CSC NFC-e)', P('empresa', 'Fiscal > Parâmetros Fiscais')],
    ['cfg-numeracao', 'Numeração dos documentos (NF-e, NFC-e, orçamento, pedido)', P('empresa', 'Configurações > Sistema > Numeração dos documentos')],
    ['usuarios', 'Usuários, perfis e acesso aos módulos', M(null, 'Configurações > Usuários e Acessos')],
    ['cfg-perfis', 'Perfis de acesso e módulos por usuário', P('usuarios', 'Configurações > Perfis / Módulos por Usuários')],
    ['cfg-senhas-modulos', 'Senhas dos módulos (transformar em pedido, estoque negativo, descontos)', P('usuarios', 'Configurações > Senhas dos Módulos')],
    ['cfg-timeout', 'Tempo de sessão (TimeOut)', P('usuarios', 'Configurações > TimeOut')],
    ['cfg-funcionalidades', 'Funcionalidades ligadas/desligadas (appFeatures)', P('usuarios', 'Configurações > Sistema > Funcionalidades')],
    ['cfg-atalhos-tarefas', 'Atalhos de teclado, tarefas e suporte', M('usuarios', 'Ferramentas > Atalhos / Tarefas / Suporte')],
    ['clientes', 'Clientes (cadastro ou importação do Excel)', M(null, 'Clientes > Listagem / Cadastro')],
    ['cfg-clientes-campos', 'Campos obrigatórios e exportação do cadastro de clientes', P('clientes', 'Clientes > Listagem > ⚙ Configurações')],
    ['fornecedores', 'Fornecedores e Fabricantes', M(null, 'Cadastros Secundários > Fornecedores / Fabricantes')],
    ['transportadoras', 'Transportadoras', M(null, 'Transportadoras')],
    ['formas-pagamento', 'Formas de pagamento, IBGE e contas de e-mail', M(null, 'Configurações > Formas de Pagamento / IBGE')],
    ['cfg-email', 'Contas de e-mail e vínculo e-mail x usuários', P('formas-pagamento', 'Configurações > E-mail')],
    ['implantacao-importacoes', 'Importações do Excel (clientes, produtos, fornecedores, preços)', M('clientes', 'Implantação (liga em Funcionalidades: IMPLANTACAO_EXCEL_IMPORT)')],
    ['implantacao-saldos', 'Saldos de abertura: estoque inicial e contas a receber/pagar em aberto', M('clientes', 'Implantação > Estoque inicial / Receber / Pagar')],
  ] },
  { area: 'Produtos', modules: [
    ['produtos', 'Produtos, unidades e códigos de barras', M(null, 'Produtos > Lista / Novo Produto')],
    ['prod-grupos', 'Grupos, subgrupos e família', M('produtos', 'Cadastros Secundários > Grupos & Subgrupos')],
    ['prod-grades', 'Grades (cor, tamanho, voltagem)', M('produtos', 'Cadastros Secundários > Grades')],
    ['prod-unidades', 'Unidades de medida (saída e entrada NF-e) e fatores', M('produtos', 'Cadastros Secundários > Unidades')],
    ['prod-codigo-barras', 'Código de barras secundário (EAN por unidade/grade)', M('produtos', 'Cadastros Secundários > Código de Barras Secundário')],
    ['prod-imagens', 'Imagens dos produtos', M('produtos', 'Produtos > Imagens')],
    ['prod-industrializados', 'Produtos industrializados (composição / ficha)', M('produtos', 'Produtos > Produtos Industrializados')],
    ['prod-kits', 'Kits e caixas de produtos', M('produtos', 'Produtos > Kits / Caixas')],
    ['prod-vinculo-fornecedor', 'Vínculo código do fornecedor x produto (Vínculo Ref.)', M('produtos', 'Produtos > Vínculo Ref. / Nota de Entrada')],
    ['prod-ativar-lote', 'Ajustes em lote: ativar/inativar e reajuste de grupos', M('produtos', 'Ajustes em Lote')],
    ['promocoes', 'Promoções e campanhas', M('produtos', 'Produtos > Promoções')],
    ['cfg-modo-preco', 'Modo de preço do produto (preço único ou por tabela)', P('produtos', 'Funcionalidades > PRODUCT_PRICE_MODE')],
    ['cfg-modo-estoque', 'Modo de estoque do produto (com lote ou sem lote)', P('produtos', 'Funcionalidades > PRODUCT_STOCK_MODE')],
    ['cfg-imagem-busca', 'Imagem do produto na busca', P('produtos', 'Funcionalidades > PRODUCT_SEARCH_IMAGE_MODE')],
  ] },
  { area: 'Vendas e CRM', modules: [
    ['orcamentos', 'Orçamentos', M(null, 'Vendas > Orçamentos')],
    ['cfg-orcamento-globais', 'Parâmetros globais do orçamento (operação, pagamento e conta padrão)', P('orcamentos', 'Orçamentos > ⚙ Parâmetros globais')],
    ['cfg-orcamento-tabela-cliente', 'Tabela de preços do cliente no orçamento (vínculo / editável / manual)', P('orcamentos', 'Orçamentos > ⚙ Parâmetros globais')],
    ['cfg-orcamento-pdf', 'Modelo e orientação do PDF do orçamento e PDF de separação', P('orcamentos', 'Funcionalidades > BUDGET_PDF_TEMPLATE / Parâmetros globais')],
    ['cfg-venda-direta', 'Venda direta no orçamento sem NF-e (cupom)', P('orcamentos', 'Funcionalidades > BUDGET_DIRECT_SALE')],
    ['cfg-pedido-cliente-item', 'Pedido do cliente por item (xPed / nItemPed)', P('orcamentos', 'Funcionalidades > BUDGET_ITEM_CUSTOMER_ORDER')],
    ['cfg-emissao-nfe', 'Origem da emissão da NF-e (orçamento ou pedido)', P('orcamentos', 'Funcionalidades > NFE_ISSUANCE_SOURCE')],
    ['cfg-tipos-operacao', 'Tipos de operação (CFOP, financeiro e estoque)', P('orcamentos', 'Fiscal > Tipos de Operação NF-e')],
    ['pedidos', 'Pedidos e Kanban de Pedidos', M(null, 'Vendas > Pedidos / Gestão Comercial > Kanban')],
    ['crm', 'CRM Gestão de Vendas', M(null, 'Gestão Comercial > CRM')],
    ['rentabilidade', 'Rentabilidade do Orçamento', M('orcamentos', 'Orçamentos > Rentabilidade')],
    ['vendedores', 'Vendedores e Vendedor por Usuário', M(null, 'Configurações > Vendedores / Vendedor por Usuário')],
    ['comissoes', 'Cadastro de Comissões e Comissão Vendedores', M(null, 'Relatórios > Cadastro de Comissões')],
    ['cfg-comissao-origem', 'Base da comissão (orçamento, NF-e ou recebimento)', P('comissoes', 'Orçamentos > ⚙ Parâmetros globais')],
    ['tabela-precos', 'Tabela de Preços e Reajustes em Lote', M(null, 'Produtos > Tabela de Preços')],
    ['clientes-status', 'Status, segmentos e treinamentos de clientes', M(null, 'Clientes > Status / Segmentos')],
    ['metas-vendas', 'Metas e painel de desempenho de vendas', M('relatorio-vendas', 'Relatórios > Painel de Vendas')],
  ] },
  { area: 'Compras e Fornecedores', modules: [
    ['entradas-fiscais', 'Entradas Fiscais (NF-e de entrada)', M(null, 'Estoque > Entradas Fiscais')],
    ['gestao-dfe', 'Gestão DF-e (notas contra o CNPJ)', M(null, 'Fiscal > Gestão DF-e')],
    ['cotacoes-compra', 'Cotações de compra', M('entradas-fiscais', 'Compras > Cotações de Compra')],
    ['ordens-compra', 'Ordens de compra', M('entradas-fiscais', 'Compras > Ordens de Compra')],
    ['melhor-data-compra', 'Melhor Data de Compra', M(null, 'Compras > Melhor Data de Compra')],
    ['estoque-min-max', 'Gestão de Estoque Mín./Máx.', M(null, 'Estoque > Estoque Mín./Máx.')],
    ['devolucao-fornecedor', 'Devolução de Mercadoria ao Fornecedor', M(null, 'Fiscal > Devolução Fornecedor')],
  ] },
  { area: 'Estoque e Localizações', modules: [
    ['estoque-lotes', 'Estoque por Lote e Validade', M(null, 'Estoque > Estoque por Lote')],
    ['localizacoes', 'Localização de Produtos e etiquetas', M(null, 'Estoque > Localização de Produtos')],
    ['loc-cadastro', 'Cadastro de localizações (rua, prédio, nível, posição)', M('localizacoes', 'Estoque > Cadastro de Localizações')],
    ['estoque-localizacao', 'Estoque por localização com saldos', M('localizacoes', 'Estoque > Estoque por Localização')],
    ['loc-codigo-barras', 'Código de barras e etiqueta de localização', M('localizacoes', 'Produtos > Código de Barras por Localização / Parâmetros Etiqueta Localização')],
    ['cfg-localizacoes', 'Liga localização de produtos', P('localizacoes', 'Funcionalidades > PRODUCT_LOCATIONS')],
    ['cfg-saldo-localizacao', 'Liga saldo de estoque por localização', P('localizacoes', 'Funcionalidades > STOCK_BY_LOCATION')],
    ['inventario', 'Inventário de Produtos e Inventário Mobile', M(null, 'Estoque > Inventário / Inventário Mobile')],
    ['estoque-inicial', 'Estoque inicial (saldo de abertura)', M(null, 'Implantação > Estoque inicial / Inventário')],
    ['posicao-estoque', 'Posição de Estoque', M(null, 'Relatórios > Posição de Estoque')],
    ['conciliacao-estoque', 'Conciliação Entradas x Saídas', M(null, 'Estoque > Conciliação')],
    ['etiquetas', 'Impressão de Etiquetas', M(null, 'Produtos > Impressão de Etiquetas')],
    ['cfg-etiquetas', 'Parâmetros de etiquetas (modelo, impressora, tamanho)', P('etiquetas', 'Produtos > Parâmetros de Etiquetas')],
  ] },
  { area: 'Fiscal e NF-e', modules: [
    ['nfe', 'Notas Fiscais Emitidas (NF-e)', M(null, 'Fiscal > NF-e Emitidas')],
    ['eventos-nfe', 'Cancelar, Inutilizar e Carta de Correção', M(null, 'Fiscal > Cancelar / Inutilizar / CC-e')],
    ['nfce-pdv', 'NFC-e / PDV', M(null, 'PDV (Consart Starter) / Painel NFC-e')],
    ['cfg-pdv', 'PDV: logins, controle de caixa e relatório de vendas', P('nfce-pdv', 'PDV > Controle / Logins / Relatório')],
    ['cadastros-fiscais', 'Cadastros Fiscais (NCM, CST, perfil fiscal)', M(null, 'Cadastros Fiscais > Produtos Fiscais / Classificação / Perfil')],
    ['vinculos-fiscais', 'Vínculos Fiscais em Lote', M(null, 'Ajustes em Lote > Vínculos Fiscais')],
    ['uso-consumo', 'Uso e Consumo', M(null, 'Fiscal > Uso e Consumo')],
    ['nfe-antigas', 'Notas fiscais do sistema antigo (XML)', M('nfe', 'Fiscal > Notas Fiscais Sistema Antigo')],
  ] },
  { area: 'Financeiro', modules: [
    ['contas-receber', 'Contas a Receber', M(null, 'Financeiro > Contas a Receber')],
    ['contas-pagar', 'Contas a Pagar', M(null, 'Financeiro > Contas a Pagar')],
    ['caixa', 'Caixa (Movimentações)', M(null, 'Financeiro > Caixa')],
    ['cfg-caixa-categorias', 'Categorias do caixa e tipos de documento', P('caixa', 'Financeiro > Caixa Categorias / Tipos de Documento')],
    ['bancos', 'Bancos, contas e saldos bancários', M(null, 'Financeiro > Bancos / Contas Bancárias / Saldos')],
    ['despesas', 'Gestão de Despesas, Débitos e Mobilizado', M(null, 'Financeiro > Despesas')],
    ['entradas-despesas', 'Entradas de Despesas', M(null, 'Estoque > Entradas de Despesas')],
    ['asaas', 'Integração Asaas (boletos e PIX)', M(null, 'Financeiro > Integração Asaas')],
    ['asaas-conciliar', 'Pagamentos Asaas a conciliar', M('asaas', 'Financeiro > Pagamentos Asaas a conciliar')],
    ['cobrancas', 'Cobranças e relatórios de contas a receber', M('contas-receber', 'Financeiro > Cobranças')],
  ] },
  { area: 'Contábil e Impostos', modules: [
    ['apuracao-impostos', 'Cálculo e Apuração de Impostos', M(null, 'Contabilidade > Cálculo / Apuração')],
    ['sped-fiscal', 'SPED Fiscal', M(null, 'Contabilidade > SPED')],
    ['plano-contas', 'Plano de Contas', M(null, 'Contabilidade > Planos de Contas')],
    ['cfg-plano-operacoes', 'Plano de contas nas operações e despesas', P('plano-contas', 'Tipos de Operação / Entradas de Despesas')],
    ['dre-balanco', 'DRE Gerencial e Balanço Patrimonial', M(null, 'Relatórios > Contábil')],
  ] },
  { area: 'Logística e Entregas', modules: [
    ['despacho', 'Montar Pedido para Despacho', M(null, 'Vendas > Montar Pedido Despacho')],
    ['canhoto-digital', 'Etiquetas de Entrega e Canhoto Digital', M(null, 'Vendas > Etiquetas de Entrega / Canhoto Digital')],
    ['entregas-rotas', 'Entregas, Rotas e Motoristas', M(null, 'Gestão Comercial > Logística / Entregas e Motoristas')],
  ] },
  { area: 'Relatórios e Dashboards', modules: [
    ['home-paineis', 'Home com painéis', M(null, 'Home')],
    ['relatorio-vendas', 'Relatório e Painel de Vendas', M(null, 'Relatórios > Vendas')],
    ['acesso-dashboards', 'Acesso a Dashboards por usuário', M(null, 'Configurações > Dash Boards')],
    ['relatorios', 'Menu Relatórios', M(null, 'Relatórios')],
  ] },
  { area: 'Gestão de Pessoas (RH)', modules: [
    ['colaboradores', 'Colaboradores', M(null, 'RH > Colaboradores')],
    ['departamentos-cargos', 'Departamentos e Cargos', M(null, 'RH > Departamentos / Cargos')],
    ['encargos-rescisao', 'Encargos e Rescisão', M(null, 'RH > Encargos')],
  ] },
]);

// Modelos de checklist: áreas inteiras + itens avulsos que entram marcados.
export const TEMPLATES = Object.freeze({
  COMPLETO: {
    label: 'ERP Infinity completo',
    areas: ['Configurações e cadastros base', 'Produtos', 'Vendas e CRM', 'Compras e Fornecedores', 'Estoque e Localizações', 'Fiscal e NF-e', 'Financeiro', 'Relatórios e Dashboards'],
    keys: [],
  },
  COMERCIAL_FISCAL: {
    label: 'Comercial + Fiscal',
    areas: ['Configurações e cadastros base', 'Produtos', 'Vendas e CRM', 'Fiscal e NF-e'],
    keys: ['entradas-fiscais', 'gestao-dfe', 'estoque-inicial', 'inventario', 'relatorio-vendas', 'home-paineis'],
  },
  PDV_FISCAL: {
    label: 'PDV + Fiscal',
    areas: [],
    keys: ['empresa', 'cfg-certificado', 'cfg-regime-tributario', 'cfg-parametros-fiscais', 'cfg-numeracao', 'usuarios', 'cfg-perfis',
      'produtos', 'prod-grupos', 'prod-unidades', 'prod-codigo-barras', 'formas-pagamento', 'nfce-pdv', 'cfg-pdv', 'nfe', 'eventos-nfe',
      'cadastros-fiscais', 'estoque-inicial', 'inventario', 'caixa', 'relatorio-vendas'],
  },
  FINANCEIRO: {
    label: 'Financeiro',
    areas: ['Financeiro'],
    keys: ['empresa', 'usuarios', 'cfg-perfis', 'clientes', 'fornecedores', 'implantacao-saldos', 'plano-contas', 'cfg-plano-operacoes', 'dre-balanco', 'home-paineis'],
  },
  PERSONALIZADO: { label: 'Personalizado (escolher tudo)', areas: [], keys: [] },
});

/** Lista plana: [{ key, name, area, area_order, sort_order, kind, parent, where }] */
export function flatCatalog() {
  const out = [];
  CATALOG.forEach((group, ai) => {
    group.modules.forEach(([key, name, opt = {}], mi) => {
      out.push({
        key, name, area: group.area, area_order: ai + 1, sort_order: (ai + 1) * 100 + mi + 1,
        kind: opt.kind === 'P' ? 'PARAMETRO' : 'MODULO', parent: opt.parent || null, where: opt.where || '',
      });
    });
  });
  return out;
}

// Áreas que mudaram de nome: as etapas avulsas (sem key) vão junto.
export const AREA_RENAMES = Object.freeze({ 'Estoque e Produtos': 'Estoque e Localizações' });

const BY_KEY = new Map(flatCatalog().map((m) => [m.key, m]));
export const catalogItem = (key) => BY_KEY.get(key) || null;

export function templateKeys(templateCode) {
  const tpl = TEMPLATES[templateCode] || TEMPLATES.COMPLETO;
  const areaSet = new Set(tpl.areas);
  return new Set(flatCatalog().filter((m) => areaSet.has(m.area) || tpl.keys.includes(m.key)).map((m) => m.key));
}
