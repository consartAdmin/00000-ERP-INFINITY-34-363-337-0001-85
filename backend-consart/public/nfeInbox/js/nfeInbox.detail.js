/* ╔══════════════════════════════════════════════════════════════════╗
 * ║ nfeInbox.detail.js — Modal "Detalhes da NF-e" | CONSART ERP     ║
 * ║ Lê o XML da nota (completo ou resumo DF-e) e mostra em abas:    ║
 * ║ Resumo, Itens, Financeiro, Transporte, Informações e XML.       ║
 * ║ Usa o padrão global modals.css + modal.js + tab.css.            ║
 * ╚══════════════════════════════════════════════════════════════════╝ */
'use strict';

import { Modal } from '/public/includes/js/modal.js';
import { getManifestCode, getManifestLabel, MANIFEST_OPTIONS } from './nfeInbox.utils.js';

const MODAL_ID = 'nfi-detail-modal';

/* ─────────────────────────── helpers ─────────────────────────── */

const esc = (value) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const digits = (value) => String(value ?? '').replace(/\D+/g, '');

function fmtDoc(value) {
  const d = digits(value);
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return value || '';
}

function fmtCep(value) {
  const d = digits(value);
  return d.length === 8 ? d.replace(/^(\d{5})(\d{3})$/, '$1-$2') : (value || '');
}

function fmtKey(value) {
  return digits(value).replace(/(\d{4})(?=\d)/g, '$1 ');
}

function num(value) {
  const n = Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

function money(value) {
  if (value === null || value === undefined || value === '') return '—';
  return num(value).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function qty(value, max = 4) {
  if (value === null || value === undefined || value === '') return '—';
  return num(value).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: max });
}

function fmtDate(value, withTime = false) {
  if (!value) return '—';
  const s = String(value);
  // Datas do XML (2026-12-15 ou 2026-12-15T10:21:33-03:00): mostra o horário local da nota.
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}${withTime && m[4] ? ` ${m[4]}:${m[5]}` : ''}`;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return withTime ? d.toLocaleString('pt-BR') : d.toLocaleDateString('pt-BR');
}

/** Primeiro elemento com o nome local informado (ignora namespace/prefixo). */
function el(parent, ...path) {
  let node = parent;
  for (const name of path) {
    if (!node) return null;
    node = Array.from(node.children || []).find((c) => c.localName === name)
      || node.getElementsByTagNameNS?.('*', name)?.[0]
      || null;
  }
  return node;
}

/** Texto de um filho (caminho relativo). */
function tx(parent, ...path) {
  const node = el(parent, ...path);
  return node ? node.textContent.trim() : '';
}

/** Filhos diretos com o nome local informado. */
function children(parent, name) {
  return parent ? Array.from(parent.children).filter((c) => c.localName === name) : [];
}

/** Primeiro filho direto (qualquer nome) — ex.: ICMS00/ICMS10/ICMSSN102 dentro de <ICMS>. */
const firstChild = (node) => node?.firstElementChild || null;

function prettyXml(xml) {
  const s = String(xml || '').replace(/>\s+</g, '><').trim();
  if (!s) return '';
  let depth = 0;
  return s.replace(/(<[^>]+>)/g, '\n$1\n').split('\n').map((t) => t.trim()).filter(Boolean)
    .reduce((out, token, i, arr) => {
      if (/^<\//.test(token)) depth = Math.max(0, depth - 1);
      const prevOpen = out.length && /^<[^/?!][^>]*[^/]>$/.test(arr[i - 1] || '') && !/^</.test(token);
      if (prevOpen) {
        out[out.length - 1] += token; // texto entre <tag>texto</tag> na mesma linha
      } else if (/^<\//.test(token) && out.length && !/^</.test(arr[i - 1] || '')) {
        out[out.length - 1] += token;
      } else {
        out.push('  '.repeat(depth) + token);
      }
      if (/^<[^/?!]/.test(token) && !/\/>$/.test(token)) depth += 1;
      return out;
    }, []).join('\n');
}

const MOD_FRETE = {
  0: '0 - Por conta do emitente (CIF)',
  1: '1 - Por conta do destinatário (FOB)',
  2: '2 - Por conta de terceiros',
  3: '3 - Próprio, por conta do remetente',
  4: '4 - Próprio, por conta do destinatário',
  9: '9 - Sem frete',
};

const T_PAG = {
  '01': 'Dinheiro', '02': 'Cheque', '03': 'Cartão de crédito', '04': 'Cartão de débito',
  '05': 'Crédito loja', '10': 'Vale alimentação', '11': 'Vale refeição', '12': 'Vale presente',
  '13': 'Vale combustível', '15': 'Boleto bancário', '16': 'Depósito bancário', '17': 'PIX',
  '18': 'Transferência', '19': 'Fidelidade/cashback', '90': 'Sem pagamento', '99': 'Outros',
};

const CRT = { 1: '1 - Simples Nacional', 2: '2 - Simples (excesso de sublimite)', 3: '3 - Regime normal', 4: '4 - MEI' };

/* ─────────────────────────── parse ─────────────────────────── */

function parseNfe(xmlText) {
  if (!xmlText || !/<\s*(\w+:)?infNFe[\s>]/.test(xmlText)) return null;
  let doc;
  try {
    doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  } catch {
    return null;
  }
  if (doc.getElementsByTagName('parsererror').length) return null;

  const inf = doc.getElementsByTagNameNS('*', 'infNFe')[0];
  if (!inf) return null;

  const ide = el(inf, 'ide');
  const emit = el(inf, 'emit');
  const dest = el(inf, 'dest');
  const tot = el(inf, 'total', 'ICMSTot');
  const transp = el(inf, 'transp');
  const cobr = el(inf, 'cobr');
  const pag = el(inf, 'pag');
  const infAdic = el(inf, 'infAdic');
  const infProt = doc.getElementsByTagNameNS('*', 'infProt')[0] || null;

  const address = (node) => {
    if (!node) return '';
    const l1 = [tx(node, 'xLgr'), tx(node, 'nro'), tx(node, 'xCpl')].filter(Boolean).join(', ');
    const l2 = [tx(node, 'xBairro'), [tx(node, 'xMun'), tx(node, 'UF')].filter(Boolean).join('/'), fmtCep(tx(node, 'CEP'))]
      .filter(Boolean).join(' · ');
    return [l1, l2].filter(Boolean).join(' — ');
  };

  const items = children(inf, 'det').map((det) => {
    const prod = el(det, 'prod');
    const imp = el(det, 'imposto');
    const icms = firstChild(el(imp, 'ICMS'));
    const ipiTrib = el(imp, 'IPI', 'IPITrib');
    return {
      n: det.getAttribute('nItem'),
      code: tx(prod, 'cProd'),
      ean: tx(prod, 'cEAN'),
      desc: tx(prod, 'xProd'),
      ncm: tx(prod, 'NCM'),
      cest: tx(prod, 'CEST'),
      cfop: tx(prod, 'CFOP'),
      un: tx(prod, 'uCom'),
      q: tx(prod, 'qCom'),
      vUn: tx(prod, 'vUnCom'),
      vProd: tx(prod, 'vProd'),
      vDesc: tx(prod, 'vDesc'),
      cst: icms ? `${tx(icms, 'orig')}${tx(icms, 'CST') || tx(icms, 'CSOSN')}` : '',
      vBC: icms ? tx(icms, 'vBC') : '',
      pICMS: icms ? tx(icms, 'pICMS') : '',
      vICMS: icms ? tx(icms, 'vICMS') : '',
      vST: icms ? (tx(icms, 'vICMSST') || tx(icms, 'vICMSSTRet')) : '',
      pIPI: ipiTrib ? tx(ipiTrib, 'pIPI') : '',
      vIPI: ipiTrib ? tx(ipiTrib, 'vIPI') : '',
      xPed: tx(prod, 'xPed'),
      nItemPed: tx(prod, 'nItemPed'),
      infAd: tx(det, 'infAdProd'),
    };
  });

  const transporta = el(transp, 'transporta');
  const volumes = children(transp, 'vol').map((v) => ({
    q: tx(v, 'qVol'), esp: tx(v, 'esp'), marca: tx(v, 'marca'), nVol: tx(v, 'nVol'),
    pesoL: tx(v, 'pesoL'), pesoB: tx(v, 'pesoB'),
  }));

  return {
    full: true,
    chave: (inf.getAttribute('Id') || '').replace(/^NFe/, ''),
    numero: tx(ide, 'nNF'),
    serie: tx(ide, 'serie'),
    modelo: tx(ide, 'mod'),
    natOp: tx(ide, 'natOp'),
    dhEmi: tx(ide, 'dhEmi') || tx(ide, 'dEmi'),
    dhSaiEnt: tx(ide, 'dhSaiEnt') || tx(ide, 'dSaiEnt'),
    tpNF: tx(ide, 'tpNF'),
    finNFe: tx(ide, 'finNFe'),
    tpAmb: tx(ide, 'tpAmb'),
    prot: infProt ? { n: tx(infProt, 'nProt'), dh: tx(infProt, 'dhRecbto'), cStat: tx(infProt, 'cStat'), xMotivo: tx(infProt, 'xMotivo') } : null,
    emit: {
      doc: tx(emit, 'CNPJ') || tx(emit, 'CPF'),
      nome: tx(emit, 'xNome'),
      fant: tx(emit, 'xFant'),
      ie: tx(emit, 'IE'),
      iest: tx(emit, 'IEST'),
      crt: tx(emit, 'CRT'),
      fone: tx(emit, 'enderEmit', 'fone'),
      end: address(el(emit, 'enderEmit')),
    },
    dest: {
      doc: tx(dest, 'CNPJ') || tx(dest, 'CPF') || tx(dest, 'idEstrangeiro'),
      nome: tx(dest, 'xNome'),
      ie: tx(dest, 'IE'),
      email: tx(dest, 'email'),
      end: address(el(dest, 'enderDest')),
    },
    totals: tot ? {
      vProd: tx(tot, 'vProd'), vFrete: tx(tot, 'vFrete'), vSeg: tx(tot, 'vSeg'), vDesc: tx(tot, 'vDesc'),
      vOutro: tx(tot, 'vOutro'), vIPI: tx(tot, 'vIPI'), vBC: tx(tot, 'vBC'), vICMS: tx(tot, 'vICMS'),
      vBCST: tx(tot, 'vBCST'), vST: tx(tot, 'vST'), vFCPST: tx(tot, 'vFCPST'), vPIS: tx(tot, 'vPIS'),
      vCOFINS: tx(tot, 'vCOFINS'), vNF: tx(tot, 'vNF'), vTotTrib: tx(tot, 'vTotTrib'),
    } : {},
    items,
    fatura: el(cobr, 'fat') ? {
      n: tx(cobr, 'fat', 'nFat'), vOrig: tx(cobr, 'fat', 'vOrig'), vDesc: tx(cobr, 'fat', 'vDesc'), vLiq: tx(cobr, 'fat', 'vLiq'),
    } : null,
    duplicatas: children(cobr, 'dup').map((d) => ({ n: tx(d, 'nDup'), venc: tx(d, 'dVenc'), v: tx(d, 'vDup') })),
    pagamentos: children(pag, 'detPag').map((p) => ({
      ind: tx(p, 'indPag'), t: tx(p, 'tPag'), desc: tx(p, 'xPag'), v: tx(p, 'vPag'),
    })),
    transp: transp ? {
      mod: tx(transp, 'modFrete'),
      nome: tx(transporta, 'xNome'),
      doc: tx(transporta, 'CNPJ') || tx(transporta, 'CPF'),
      ie: tx(transporta, 'IE'),
      end: [tx(transporta, 'xEnder'), [tx(transporta, 'xMun'), tx(transporta, 'UF')].filter(Boolean).join('/')].filter(Boolean).join(' — '),
      placa: tx(transp, 'veicTransp', 'placa'),
      placaUf: tx(transp, 'veicTransp', 'UF'),
      volumes,
    } : null,
    infCpl: tx(infAdic, 'infCpl'),
    infFisco: tx(infAdic, 'infAdFisco'),
  };
}

/* ─────────────────────────── render ─────────────────────────── */

const field = (label, value, cls = '') => `
  <div class="nfi-d-field ${cls}">
    <span class="nfi-d-label">${esc(label)}</span>
    <span class="nfi-d-value">${value === '' || value === null || value === undefined ? '—' : value}</span>
  </div>`;

const card = (title, body, cls = '') => `
  <div class="nfi-d-card ${cls}">
    <h4 class="nfi-d-card__title">${esc(title)}</h4>
    <div class="nfi-d-card__body">${body}</div>
  </div>`;

const empty = (msg) => `<div class="nfi-d-empty">${esc(msg)}</div>`;

function situacaoPill(situacao) {
  const s = String(situacao || '').toLowerCase();
  if (!s) return '';
  const cls = s.includes('cancel') ? 'summary-pill--danger'
    : s.includes('deneg') ? 'summary-pill--warning'
      : 'summary-pill--success';
  return `<span class="summary-pill ${cls}">${esc(situacao)}</span>`;
}

function manifestPill(manifestacao) {
  const label = getManifestLabel(manifestacao);
  if (!label) return '<span class="summary-pill">Sem manifestação</span>';
  const opt = MANIFEST_OPTIONS[getManifestCode(manifestacao)];
  return `<span class="summary-pill ${opt?.pill || ''}">${esc(label)}</span>`;
}

function renderResumo(nf, row) {
  const ident = [
    field('Chave de acesso', `<span class="nfi-d-mono">${esc(fmtKey(nf.chave || row.chave_nfe))}</span>`, 'nfi-d-field--wide'),
    field('Número / Série', esc([nf.numero || row.numero, nf.serie || row.serie].filter(Boolean).join(' / '))),
    field('Modelo', esc(nf.modelo || row.modelo || '55')),
    field('Emissão', esc(fmtDate(nf.dhEmi || row.data_emissao, true))),
    field('Saída / Entrada', esc(nf.dhSaiEnt ? fmtDate(nf.dhSaiEnt, true) : '')),
    field('Tipo', esc(nf.tpNF === '0' ? '0 - Entrada' : nf.tpNF === '1' ? '1 - Saída' : '')),
    field('Natureza da operação', esc(nf.natOp), 'nfi-d-field--wide'),
    field('Protocolo de autorização', esc(nf.prot ? `${nf.prot.n} — ${fmtDate(nf.prot.dh, true)}` : (row.data_autorizacao ? fmtDate(row.data_autorizacao, true) : '')), 'nfi-d-field--wide'),
  ].join('');

  const emit = [
    field('Razão social', `<b>${esc(nf.emit?.nome || row.emitente_razao)}</b>`, 'nfi-d-field--wide'),
    field('CNPJ / CPF', esc(fmtDoc(nf.emit?.doc || row.emitente_cnpj))),
    field('Inscrição estadual', esc(nf.emit?.ie)),
    field('Regime', esc(CRT[nf.emit?.crt] || '')),
    field('Telefone', esc(nf.emit?.fone)),
    field('Endereço', esc(nf.emit?.end), 'nfi-d-field--wide'),
  ].join('');

  const dest = [
    field('Razão social', `<b>${esc(nf.dest?.nome || row.destinatario_razao)}</b>`, 'nfi-d-field--wide'),
    field('CNPJ / CPF', esc(fmtDoc(nf.dest?.doc || row.destinatario_cnpj))),
    field('Inscrição estadual', esc(nf.dest?.ie)),
    field('Endereço', esc(nf.dest?.end), 'nfi-d-field--wide'),
  ].join('');

  const t = nf.totals || {};
  const pills = nf.full ? [
    ['Produtos', t.vProd], ['Frete', t.vFrete], ['Seguro', t.vSeg], ['Desconto', t.vDesc],
    ['Outras despesas', t.vOutro], ['IPI', t.vIPI], ['ICMS ST', t.vST], ['Total da nota', t.vNF],
  ] : [['Total da nota', row.valor_total]];

  const totals = `<div class="nfi-d-totals">${pills.map(([label, v], i, arr) => `
      <div class="nfi-d-total ${i === arr.length - 1 ? 'nfi-d-total--main' : ''}">
        <span>${esc(label)}</span><b>${money(v)}</b>
      </div>`).join('')}</div>`;

  const taxes = nf.full ? `<div class="nfi-d-totals nfi-d-totals--soft">${[
    ['BC ICMS', t.vBC], ['ICMS', t.vICMS], ['BC ICMS ST', t.vBCST], ['FCP ST', t.vFCPST],
    ['PIS', t.vPIS], ['COFINS', t.vCOFINS], ['Tributos aprox.', t.vTotTrib],
  ].map(([label, v]) => `<div class="nfi-d-total"><span>${esc(label)}</span><b>${money(v)}</b></div>`).join('')}</div>` : '';

  return `
    <div class="nfi-d-grid">
      ${card('Identificação', ident, 'nfi-d-card--full')}
      ${card('Emitente (fornecedor)', emit)}
      ${card('Destinatário', dest)}
    </div>
    <h4 class="nfi-d-section-title">Totais</h4>
    ${totals}
    ${taxes}`;
}

function renderItens(nf) {
  if (!nf.items?.length) return empty('Itens disponíveis só com o XML completo da nota.');
  const rows = nf.items.map((it) => `
    <tr>
      <td class="t-center">${esc(it.n)}</td>
      <td>${esc(it.code)}</td>
      <td class="nfi-d-desc">
        <div>${esc(it.desc)}</div>
        ${[it.ean && it.ean !== 'SEM GTIN' ? `EAN ${esc(it.ean)}` : '', it.cest ? `CEST ${esc(it.cest)}` : '',
          it.xPed ? `Pedido ${esc(it.xPed)}${it.nItemPed ? ` / item ${esc(it.nItemPed)}` : ''}` : '', it.infAd ? esc(it.infAd) : '']
          .filter(Boolean).map((s) => `<small>${s}</small>`).join('')}
      </td>
      <td>${esc(it.ncm)}</td>
      <td class="t-center">${esc(it.cst)}</td>
      <td class="t-center">${esc(it.cfop)}</td>
      <td class="t-center">${esc(it.un)}</td>
      <td class="t-right">${qty(it.q)}</td>
      <td class="t-right">${qty(it.vUn, 4)}</td>
      <td class="t-right"><b>${money(it.vProd)}</b></td>
      <td class="t-right">${it.vDesc ? money(it.vDesc) : '—'}</td>
      <td class="t-right">${it.vBC ? money(it.vBC) : '—'}</td>
      <td class="t-right">${it.vICMS ? `${money(it.vICMS)}<small>${qty(it.pICMS, 2)}%</small>` : '—'}</td>
      <td class="t-right">${it.vST ? money(it.vST) : '—'}</td>
      <td class="t-right">${it.vIPI ? `${money(it.vIPI)}<small>${qty(it.pIPI, 2)}%</small>` : '—'}</td>
    </tr>`).join('');

  const sum = (k) => nf.items.reduce((a, it) => a + num(it[k]), 0);
  return `
    <div class="table-scroll nfi-d-table-wrap">
      <table class="table table-zebra table-sticky-head nfi-d-table">
        <thead><tr>
          <th>#</th><th>Código</th><th>Descrição</th><th>NCM</th><th>CST</th><th>CFOP</th><th>UN</th>
          <th class="t-right">Qtd</th><th class="t-right">Vl. unit.</th><th class="t-right">Vl. total</th>
          <th class="t-right">Desc.</th><th class="t-right">BC ICMS</th><th class="t-right">ICMS</th>
          <th class="t-right">ICMS ST</th><th class="t-right">IPI</th>
        </tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr>
          <td colspan="9"><b>TOTAL · ${nf.items.length} ${nf.items.length === 1 ? 'item' : 'itens'}</b></td>
          <td class="t-right"><b>${money(sum('vProd'))}</b></td>
          <td class="t-right">${money(sum('vDesc'))}</td>
          <td class="t-right">${money(sum('vBC'))}</td>
          <td class="t-right">${money(sum('vICMS'))}</td>
          <td class="t-right">${money(sum('vST'))}</td>
          <td class="t-right">${money(sum('vIPI'))}</td>
        </tr></tfoot>
      </table>
    </div>`;
}

function renderFinanceiro(nf) {
  if (!nf.full) return empty('Financeiro disponível só com o XML completo da nota.');
  const fat = nf.fatura ? [
    field('Fatura', esc(nf.fatura.n)), field('Valor original', money(nf.fatura.vOrig)),
    field('Desconto', money(nf.fatura.vDesc)), field('Valor líquido', `<b>${money(nf.fatura.vLiq)}</b>`),
  ].join('') : empty('A nota não informa fatura.');

  const dups = nf.duplicatas.length ? `
    <table class="table table-zebra nfi-d-table nfi-d-table--compact">
      <thead><tr><th>Parcela</th><th>Vencimento</th><th class="t-right">Valor</th></tr></thead>
      <tbody>${nf.duplicatas.map((d) => `<tr><td>${esc(d.n)}</td><td>${esc(fmtDate(d.venc))}</td><td class="t-right">${money(d.v)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="2"><b>TOTAL · ${nf.duplicatas.length} ${nf.duplicatas.length === 1 ? 'parcela' : 'parcelas'}</b></td>
        <td class="t-right"><b>${money(nf.duplicatas.reduce((a, d) => a + num(d.v), 0))}</b></td></tr></tfoot>
    </table>` : empty('A nota não tem duplicatas (pagamento à vista ou não informado).');

  const pags = nf.pagamentos.length ? `
    <table class="table table-zebra nfi-d-table nfi-d-table--compact">
      <thead><tr><th>Forma</th><th>Condição</th><th class="t-right">Valor</th></tr></thead>
      <tbody>${nf.pagamentos.map((p) => `<tr>
        <td>${esc(T_PAG[p.t] ? `${p.t} - ${T_PAG[p.t]}` : (p.desc || p.t))}</td>
        <td>${p.ind === '1' ? 'A prazo' : p.ind === '0' ? 'À vista' : '—'}</td>
        <td class="t-right">${money(p.v)}</td></tr>`).join('')}</tbody>
    </table>` : empty('Forma de pagamento não informada.');

  return `
    <div class="nfi-d-grid">
      ${card('Fatura', fat, 'nfi-d-card--full')}
      ${card('Duplicatas (vencimentos)', dups)}
      ${card('Forma de pagamento', pags)}
    </div>`;
}

function renderTransporte(nf) {
  if (!nf.full || !nf.transp) return empty('Dados de transporte disponíveis só com o XML completo da nota.');
  const t = nf.transp;
  const body = [
    field('Modalidade do frete', esc(MOD_FRETE[t.mod] || t.mod), 'nfi-d-field--wide'),
    field('Transportadora', `<b>${esc(t.nome)}</b>`, 'nfi-d-field--wide'),
    field('CNPJ / CPF', esc(fmtDoc(t.doc))),
    field('Inscrição estadual', esc(t.ie)),
    field('Placa', esc([t.placa, t.placaUf].filter(Boolean).join(' / '))),
    field('Endereço', esc(t.end), 'nfi-d-field--wide'),
  ].join('');
  const vols = t.volumes.length ? `
    <table class="table table-zebra nfi-d-table nfi-d-table--compact">
      <thead><tr><th class="t-right">Qtd</th><th>Espécie</th><th>Marca</th><th>Numeração</th>
        <th class="t-right">Peso líquido</th><th class="t-right">Peso bruto</th></tr></thead>
      <tbody>${t.volumes.map((v) => `<tr><td class="t-right">${qty(v.q)}</td><td>${esc(v.esp) || '—'}</td>
        <td>${esc(v.marca) || '—'}</td><td>${esc(v.nVol) || '—'}</td>
        <td class="t-right">${v.pesoL ? `${qty(v.pesoL, 3)} kg` : '—'}</td>
        <td class="t-right">${v.pesoB ? `${qty(v.pesoB, 3)} kg` : '—'}</td></tr>`).join('')}</tbody>
    </table>` : empty('Sem volumes informados.');
  return `<div class="nfi-d-grid">${card('Transportador', body)}${card('Volumes', vols)}</div>`;
}

function renderInfo(nf) {
  if (!nf.full) return empty('Informações adicionais disponíveis só com o XML completo da nota.');
  return `
    <div class="nfi-d-grid">
      ${card('Informações complementares', nf.infCpl ? `<p class="nfi-d-text">${esc(nf.infCpl)}</p>` : empty('Não informadas.'), 'nfi-d-card--full')}
      ${nf.infFisco ? card('Informações ao fisco', `<p class="nfi-d-text">${esc(nf.infFisco)}</p>`, 'nfi-d-card--full') : ''}
    </div>`;
}

/* ─────────────────────────── modal ─────────────────────────── */

export function createDetailModal({ onDownloadPdf, onDownloadXml } = {}) {
  const $modal = document.getElementById(MODAL_ID);
  if (!$modal) return { open() {}, close() {} };

  const $ = (sel) => $modal.querySelector(sel);
  const $title = $('#nfiDetailTitle');
  const $subtitle = $('#nfiDetailSubtitle');
  const $badges = $('#nfiDetailBadges');
  const $notice = $('#nfiDetailNotice');
  const $tabs = Array.from($modal.querySelectorAll('.tab[data-tab]'));
  const $panels = Array.from($modal.querySelectorAll('.tab-panel[data-panel]'));
  let currentXml = '';

  function selectTab(name) {
    $tabs.forEach((t) => {
      const on = t.dataset.tab === name;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.tabIndex = on ? 0 : -1;
    });
    $panels.forEach((p) => p.classList.toggle('is-active', p.dataset.panel === name));
  }

  $tabs.forEach((t) => t.addEventListener('click', () => selectTab(t.dataset.tab)));
  $('#nfiDetailPdf')?.addEventListener('click', () => onDownloadPdf?.());
  $('#nfiDetailXmlDownload')?.addEventListener('click', () => onDownloadXml?.());
  $('#nfiDetailCopyXml')?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(currentXml); $('#nfiDetailCopyXml').textContent = 'Copiado!'; }
    catch { /* sem permissão de clipboard */ }
    setTimeout(() => { const b = $('#nfiDetailCopyXml'); if (b) b.textContent = 'Copiar XML'; }, 1500);
  });

  function fill(row = {}) {
    const xmlFull = row.xml_completo && String(row.xml_completo).length > 200 ? String(row.xml_completo) : '';
    const nf = parseNfe(xmlFull) || { full: false, items: [], duplicatas: [], pagamentos: [] };

    const numero = nf.numero || row.numero;
    $title.textContent = `NF-e ${numero ? Number(numero).toLocaleString('pt-BR') : ''}${(nf.serie || row.serie) ? ` · Série ${nf.serie || row.serie}` : ''}`;
    $subtitle.textContent = nf.emit?.nome || row.emitente_razao || '';
    $badges.innerHTML = `${situacaoPill(row.situacao)} ${manifestPill(row.manifestacao)}
      <span class="summary-pill summary-pill--info">${esc(nf.full ? 'XML completo' : 'Somente resumo')}</span>`;

    $notice.hidden = nf.full;
    $notice.textContent = nf.full ? '' : 'Esta nota ainda tem só o resumo da SEFAZ. Itens, duplicatas e transporte aparecem depois da manifestação (Ciência ou Confirmação), quando o XML completo é liberado.';

    const itemCount = nf.items.length;
    const tabItems = $modal.querySelector('.tab[data-tab="itens"]');
    if (tabItems) tabItems.textContent = itemCount ? `Itens (${itemCount})` : 'Itens';

    $('[data-panel="resumo"]').innerHTML = renderResumo(nf, row);
    $('[data-panel="itens"]').innerHTML = renderItens(nf);
    $('[data-panel="financeiro"]').innerHTML = renderFinanceiro(nf);
    $('[data-panel="transporte"]').innerHTML = renderTransporte(nf);
    $('[data-panel="info"]').innerHTML = renderInfo(nf);

    const rawXml = xmlFull || (typeof row.xml_resumido === 'string' ? row.xml_resumido
      : row.xml_resumido ? JSON.stringify(row.xml_resumido, null, 2) : '');
    currentXml = rawXml;
    $('#nfiDetailXml').textContent = rawXml
      ? (rawXml.trim().startsWith('<') ? prettyXml(rawXml) : rawXml)
      : 'XML não disponível. Use "Baixar XML" para consultar novamente.';

    selectTab('resumo');
  }

  Modal.setup();
  return {
    open(row) { fill(row); Modal.open(MODAL_ID); },
    close() { Modal.close(MODAL_ID); },
    isOpen: () => $modal.classList.contains('is-open'),
  };
}
