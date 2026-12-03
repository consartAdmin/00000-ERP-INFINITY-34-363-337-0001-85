// ╔══════════════════════════════════════════════════════════════════════╗
// ║ backend/services/danfe-reforma-tributaria.js — IBS / CBS / IS no DANFE║
// ║ ✔ Leiaute NT 2026.010 (totais IBS/CBS/IS e tabela de produtos)   ║
// ║ ✔ Lê o grupo IBSCBS (por item) e IBSCBSTot / ISTot (totais)          ║
// ║   do XML autorizado (NT 2025.002 – Reforma Tributária do Consumo)    ║
// ║ Mesmo arquivo da API Consart (src/danfe/danfe-reforma-tributaria.js) ║
// ╚══════════════════════════════════════════════════════════════════════╝

const toNum = (v) => {
  if (v === null || v === undefined) return 0;
  let s = String(v).trim().replace(/\s+/g, '');
  if (!s) return 0;
  if (s.includes(',') && s.includes('.')) {
    s = s.lastIndexOf(',') > s.lastIndexOf('.')
      ? s.replace(/\./g, '').replace(',', '.')
      : s.replace(/,/g, '');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
};

const has = (v) => v !== undefined && v !== null && String(v).trim() !== '';

/* =========================================================================
 * Leitura do XML (xml2js com explicitArray:false)
 * ========================================================================= */

/** Grupo de uma esfera (gIBSUF / gIBSMun / gCBS) com redução de alíquota. */
function readEsfera(group, rateTag, valueTag) {
  if (!group || typeof group !== 'object') return null;
  const red = group.gRed || null;
  return {
    aliquota: toNum(group[rateTag]),
    aliquotaEfetiva: red && has(red.pAliqEfet) ? toNum(red.pAliqEfet) : null,
    reducao: red && has(red.pRedAliq) ? toNum(red.pRedAliq) : null,
    valor: toNum(group[valueTag]),
  };
}

/**
 * Extrai IBS/CBS (e IS) de um <det>. Retorna null se a nota não tiver o grupo.
 */
export function extractItemIbsCbs(item = {}) {
  const imposto = item?.imposto || {};
  const node = imposto.IBSCBS;
  const isNode = imposto.IS;

  if (!node && !isNode) return null;

  const out = {
    cst: node ? String(node.CST ?? '').trim() : '',
    cClassTrib: node ? String(node.cClassTrib ?? '').trim() : '',
    vBC: 0,
    ibsUF: null,
    ibsMun: null,
    vIBS: 0,
    cbs: null,
    mono: false,
    vIS: isNode ? toNum(isNode.vIS) : 0,
    pIS: isNode ? toNum(isNode.pIS) : 0,
  };

  const g = node?.gIBSCBS;
  if (g) {
    out.vBC = toNum(g.vBC);
    out.ibsUF = readEsfera(g.gIBSUF, 'pIBSUF', 'vIBSUF');
    out.ibsMun = readEsfera(g.gIBSMun, 'pIBSMun', 'vIBSMun');
    out.cbs = readEsfera(g.gCBS, 'pCBS', 'vCBS');
    out.vIBS = has(g.vIBS)
      ? toNum(g.vIBS)
      : (out.ibsUF?.valor || 0) + (out.ibsMun?.valor || 0);
  }

  // Tributação monofásica (combustíveis): valores ficam em gIBSCBSMono
  const mono = node?.gIBSCBSMono;
  if (mono) {
    out.mono = true;
    out.vIBS = toNum(mono.vTotIBSMonoItem);
    out.cbs = { aliquota: 0, aliquotaEfetiva: null, reducao: null, valor: toNum(mono.vTotCBSMonoItem) };
  }

  return out;
}

/**
 * Extrai os totais IBSCBSTot / ISTot / vNFTot do <total>.
 * Retorna null se a nota não tiver nenhum desses grupos.
 */
export function extractTotalsIbsCbs(infNFe = {}) {
  const total = infNFe?.total || {};
  const tot = total.IBSCBSTot;
  const isTot = total.ISTot;

  if (!tot && !isTot && !has(total.vNFTot)) return null;

  const gIBS = tot?.gIBS || {};
  const gCBS = tot?.gCBS || {};
  const gMono = tot?.gMono || {};

  const vIBSUF = toNum(gIBS.gIBSUF?.vIBSUF);
  const vIBSMun = toNum(gIBS.gIBSMun?.vIBSMun);

  return {
    vBCIBSCBS: toNum(tot?.vBCIBSCBS),
    vIBSUF,
    vIBSMun,
    vIBS: has(gIBS.vIBS) ? toNum(gIBS.vIBS) : vIBSUF + vIBSMun,
    vCBS: toNum(gCBS.vCBS),
    vCredPres: toNum(gIBS.vCredPres) + toNum(gCBS.vCredPres),
    vIBSMono: toNum(gMono.vIBSMono),
    vCBSMono: toNum(gMono.vCBSMono),
    vIBSMonoReten: toNum(gMono.vIBSMonoReten),
    vCBSMonoReten: toNum(gMono.vCBSMonoReten),
    hasMono: !!tot?.gMono,
    vIS: toNum(isTot?.vIS),
    vNFTot: has(total.vNFTot) ? toNum(total.vNFTot) : null,
  };
}

/* =========================================================================
 * NT 2026.010 — leiaute do DANFE da Reforma Tributária
 * ========================================================================= */

const CRT_LABELS = {
  '1': '1 - SIMPLES NACIONAL',
  '2': '2 - SIMPLES NACIONAL - EXCESSO DE SUBLIMITE',
  '3': '3 - REGIME NORMAL',
  '4': '4 - SIMPLES NACIONAL - MEI',
};

/** "CÓDIGO DO REGIME TRIBUTÁRIO" (emit/CRT – C21). */
export function crtLabel(crt) {
  const k = String(crt ?? '').trim();
  return CRT_LABELS[k] || k;
}

/** Número no formato do modelo oficial (0,00). */
export function fmtBR(n, casas = 2) {
  return Number(n || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: casas,
    maximumFractionDigits: casas,
  });
}

const anyPositive = (...vals) => vals.some((v) => toNum(v) !== 0);

/**
 * Blocos de totais do DANFE conforme NT 2026.010:
 *  - TOTAL DOS PRODUTOS E TOTAL DA NOTA
 *  - TOTAL DO ICMS / IPI (linhas de FCP/DIFAL e monofásico só quando houver valor)
 *  - TOTAL DO IBS / CBS / IS (logo após o ICMS/IPI; só quando o XML tiver o grupo)
 * Cada bloco: { titulo, linhas: [[{ titulo, valor }]] }.
 */
export function buildTotalsSections(infNFe = {}) {
  const t = infNFe?.total?.ICMSTot || {};
  const sections = [];

  sections.push({
    titulo: 'TOTAL DOS PRODUTOS E TOTAL DA NOTA',
    linhas: [[
      { titulo: 'VALOR TOTAL DOS PRODUTOS', valor: t.vProd },
      { titulo: 'VALOR DO FRETE', valor: t.vFrete },
      { titulo: 'VALOR DO SEGURO', valor: t.vSeg },
      { titulo: 'DESCONTO', valor: t.vDesc },
      { titulo: 'OUTRAS DESPESAS ACESSÓRIAS', valor: t.vOutro },
      { titulo: 'VALOR TOTAL DA NOTA', valor: t.vNF, destaque: true },
    ]],
  });

  const icms = [[
    { titulo: 'BASE DE CÁLCULO DO ICMS', valor: t.vBC },
    { titulo: 'VALOR DO ICMS', valor: t.vICMS },
    { titulo: 'BASE DE CÁLCULO DO ICMS ST', valor: t.vBCST },
    { titulo: 'VALOR DO ICMS ST', valor: t.vST },
    { titulo: 'VALOR DO IPI', valor: t.vIPI },
  ]];
  if (anyPositive(t.vFCP, t.vFCPST, t.vICMSUFDest, t.vFCPUFDest)) {
    icms.push([
      { titulo: 'VALOR DO FCP', valor: t.vFCP },
      { titulo: 'VALOR DO FCP RETIDO POR ST', valor: t.vFCPST },
      { titulo: 'VALOR DO DIFAL NA UF DE DESTINO', valor: t.vICMSUFDest },
      { titulo: 'VALOR DO FCP NA UF DE DESTINO', valor: t.vFCPUFDest },
    ]);
  }
  if (anyPositive(t.qBCMono, t.vICMSMono, t.qBCMonoReten, t.vICMSMonoReten)) {
    icms.push([
      { titulo: 'BC DO ICMS MONOFÁSICO', valor: t.qBCMono },
      { titulo: 'VALOR DO ICMS MONOFÁSICO', valor: t.vICMSMono },
      { titulo: 'BC DO ICMS MONOFÁSICO POR RETENÇÃO', valor: t.qBCMonoReten },
      { titulo: 'VALOR DO ICMS MONOFÁSICO POR RETENÇÃO', valor: t.vICMSMonoReten },
    ]);
  }
  sections.push({ titulo: 'TOTAL DO ICMS / IPI', linhas: icms });

  const r = extractTotalsIbsCbs(infNFe);
  if (r && (infNFe?.total?.IBSCBSTot || infNFe?.total?.ISTot)) {
    const linhas = [[
      { titulo: 'VALOR DA CBS', valor: r.vCBS },
      { titulo: 'VALOR DO IBS UF', valor: r.vIBSUF },
      { titulo: 'VALOR DO IBS MUNICÍPIO', valor: r.vIBSMun },
      { titulo: 'VALOR DO IMPOSTO SELETIVO', valor: r.vIS },
    ]];
    if (r.hasMono) {
      linhas.push([
        { titulo: 'VALOR DO IBS MONOFÁSICO', valor: r.vIBSMono },
        { titulo: 'VALOR DA CBS MONOFÁSICA', valor: r.vCBSMono },
        { titulo: 'VALOR DO IBS MONOFÁSICO POR RETENÇÃO', valor: r.vIBSMonoReten },
        { titulo: 'VALOR DA CBS MONOFÁSICA POR RETENÇÃO', valor: r.vCBSMonoReten },
      ]);
    }
    sections.push({ titulo: 'TOTAL DO IBS / CBS / IS', linhas });
  }

  return sections;
}

/**
 * Desenha os blocos de totais (caixas arredondadas no estilo do DANFE Consart).
 * Retorna o Y logo abaixo do último bloco.
 */
export function drawTotalsSections(doc, sections, { x, y, width = 560, rowH = 20, titleH = 9, gap = 4 } = {}) {
  let yy = y;
  for (const sec of sections) {
    doc.font('Helvetica-Bold').fontSize(6).text(sec.titulo, x + 2, yy, { width, lineBreak: false });
    yy += titleH;
    for (const linha of sec.linhas) {
      const w = width / linha.length;
      linha.forEach((c, i) => {
        const cx = x + i * w;
        doc.lineWidth(0.3).roundedRect(cx, yy, w, rowH, 3).stroke();
        doc.font('Helvetica-Bold').fontSize(5)
          .text(c.titulo, cx + 3, yy + 2.5, { width: w - 6, lineBreak: false, ellipsis: true });
        doc.font(c.destaque ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.5)
          .text(fmtBR(toNum(c.valor)), cx + 3, yy + 10, { width: w - 6, align: 'right', lineBreak: false });
      });
      yy += rowH;
    }
    yy += gap;
  }
  return yy;
}

/* ------------------------- Tabela de produtos ------------------------- */

const COLS_RTC = [
  { key: 'cod', titulo: 'CÓDIGO', w: 38 },
  { key: 'desc', titulo: 'DESCRIÇÃO DO PRODUTO / SERVIÇO', w: 112 },
  { key: 'cst', titulo: 'CST /\nCFOP', w: 34 },
  { key: 'qtd', titulo: 'QTD / UN', w: 36 },
  { key: 'unit', titulo: 'VLR UNIT', w: 38 },
  { key: 'tot', titulo: 'VLR TOTAL', w: 40 },
  { key: 'bases', titulo: 'BASES DE CÁLCULO', w: 70 },
  { key: 'aliq', titulo: 'ALÍQUOTAS', w: 86 },
  { key: 'vals', titulo: 'VALOR DOS TRIBUTOS', w: 106 },
];

function firstGroup(obj) {
  if (!obj || typeof obj !== 'object') return {};
  const k = Object.keys(obj).find((key) => key !== '$');
  return (k && obj[k]) || {};
}

/** Alíquota a exibir: efetiva (pAliqEfet) quando houver gRed, senão a vigente. */
const aliqExibir = (esfera) =>
  esfera ? (esfera.aliquotaEfetiva !== null ? esfera.aliquotaEfetiva : esfera.aliquota) : 0;

/** Dados de tributos de um item no formato das colunas do modelo oficial. */
export function buildItemTaxCells(item = {}) {
  const imposto = item?.imposto || {};
  const icms = firstGroup(imposto.ICMS);
  const ipiTrib = imposto.IPI?.IPITrib || null;
  const rtc = extractItemIbsCbs(item);
  const isNode = imposto.IS || null;

  const hasIcms = Object.keys(icms).length > 0;
  const hasIbsCbs = !!imposto.IBSCBS;

  const bases = [];
  const aliq = [];
  const vals = [];

  // Bases (uma por linha): ICMS, IBS/CBS, IS, IPI
  if (hasIcms) bases.push(['ICMS', fmtBR(toNum(icms.vBC ?? icms.vBCST))]);
  if (hasIbsCbs) bases.push(['IBS / CBS', fmtBR(rtc?.vBC)]);
  if (isNode) bases.push(['IS', fmtBR(toNum(isNode.vBCIS))]);
  if (ipiTrib) bases.push(['IPI', fmtBR(toNum(ipiTrib.vBC))]);

  // Alíquotas e valores em pares, na ordem do modelo:
  // ICMS / CBS — IBS UF / IPI — IBS MUN / IS
  const pIcms = toNum(icms.pICMS ?? icms.pICMSST);
  const vIcms = toNum(icms.vICMS ?? icms.vICMSST);
  const ordem = [
    hasIcms && ['ICMS', `${fmtBR(pIcms)}%`, fmtBR(vIcms)],
    hasIbsCbs && ['CBS', `${fmtBR(aliqExibir(rtc?.cbs), 2)}%`, fmtBR(rtc?.cbs?.valor)],
    hasIbsCbs && ['IBS UF', `${fmtBR(aliqExibir(rtc?.ibsUF), 2)}%`, fmtBR(rtc?.ibsUF?.valor)],
    ipiTrib && ['IPI', `${fmtBR(toNum(ipiTrib.pIPI))}%`, fmtBR(toNum(ipiTrib.vIPI))],
    hasIbsCbs && ['IBS MUN', `${fmtBR(aliqExibir(rtc?.ibsMun), 2)}%`, fmtBR(rtc?.ibsMun?.valor)],
    isNode && ['IS', `${fmtBR(toNum(isNode.pIS))}%`, fmtBR(toNum(isNode.vIS))],
  ].filter(Boolean);

  for (const [label, a, v] of ordem) {
    aliq.push([label, a]);
    vals.push([label, v]);
  }

  return {
    cClassTrib: rtc?.cClassTrib || '',
    bases,
    aliq,
    vals,
  };
}

/**
 * Desenha a tabela "DADOS DOS PRODUTOS / SERVIÇOS" no leiaute da NT 2026.010.
 * opts:
 *  - x, yTop, width
 *  - itens: <det>[]
 *  - unitOf(item, idx): unidade a exibir (opcional)
 *  - bottomLimit(): Y máximo útil da página atual
 *  - onPageBreak(): fecha a página atual e retorna o Y inicial da nova
 * Retorna { yAtual, yTabelaTopo, colXs }.
 */
export function drawProductsTableRTC(doc, opts) {
  const {
    x,
    width = 560,
    itens = [],
    unitOf = (item) => item?.prod?.uCom || '',
    bottomLimit,
    onPageBreak,
  } = opts;

  const HEADER_H = 15;
  const LINE_H = 6.2;
  const PAD = 2.5;
  const FONT = 5.5;
  const raio = 3;

  const colXs = [x];
  for (const c of COLS_RTC) colXs.push(colXs[colXs.length - 1] + c.w);
  const colX = (key) => colXs[COLS_RTC.findIndex((c) => c.key === key)];
  const colW = (key) => COLS_RTC.find((c) => c.key === key).w;

  let yTabelaTopo = opts.yTop;
  let yAtual = yTabelaTopo;

  function drawHeader() {
    doc.undash().lineWidth(0.5);
    doc.save().fillColor('#EEEEEE').roundedRect(x, yAtual, width, HEADER_H, raio).fill().restore();
    doc.roundedRect(x, yAtual, width, HEADER_H, raio).stroke();
    for (let i = 1; i < colXs.length - 1; i++) {
      doc.moveTo(colXs[i], yAtual).lineTo(colXs[i], yAtual + HEADER_H).stroke();
    }
    doc.font('Helvetica-Bold').fontSize(5).fillColor('black');
    COLS_RTC.forEach((c, i) => {
      const lines = c.titulo.split('\n').length;
      const ty = yAtual + (HEADER_H - lines * 5.5) / 2 + 0.5;
      doc.text(c.titulo, colXs[i] + 1, ty, { width: c.w - 2, align: 'center' });
    });
    yAtual += HEADER_H;
  }

  function closeTable() {
    doc.undash().lineWidth(0.3)
      .roundedRect(x, yTabelaTopo, width, Math.max(HEADER_H, yAtual - yTabelaTopo), raio)
      .stroke();
  }

  // Linha "rótulo....valor" dentro de uma largura
  function labelValue(label, value, lx, ly, w) {
    doc.fillColor('#555555').text(label, lx, ly, { width: w, lineBreak: false });
    doc.fillColor('black').text(value, lx, ly, { width: w, align: 'right', lineBreak: false });
  }

  drawHeader();

  (itens || []).forEach((item, idx) => {
    const prod = item?.prod || {};
    const icms = firstGroup(item?.imposto?.ICMS);
    const tax = buildItemTaxCells(item);

    const orig = String(icms.orig ?? '0');
    const cst = String(icms.CST ?? icms.CSOSN ?? '');
    const descW = colW('desc') - 4;

    const xProd = String(prod.xProd || '');
    const infAdProd = String(item?.infAdProd || '').trim();
    const ncmLine = [
      prod.NCM ? `NCM ${prod.NCM}` : '',
      tax.cClassTrib ? `cClassTrib ${tax.cClassTrib}` : '',
    ].filter(Boolean).join('  ');

    doc.font('Helvetica').fontSize(FONT);
    const hDesc =
      doc.heightOfString(xProd, { width: descW }) +
      (infAdProd ? doc.fontSize(5).heightOfString(infAdProd, { width: descW }) : 0) +
      (ncmLine ? LINE_H : 0);

    const vDesc = toNum(prod.vDesc);
    const linhasAliq = Math.ceil(tax.aliq.length / 2);
    const nLines = Math.max(2, tax.bases.length, linhasAliq, vDesc > 0 ? 2 : 1);
    const rowH = Math.max(15, nLines * LINE_H + PAD * 2, hDesc + PAD * 2);

    if (yAtual + rowH > bottomLimit()) {
      closeTable();
      yTabelaTopo = onPageBreak();
      yAtual = yTabelaTopo;
      drawHeader();
    }

    const y0 = yAtual + PAD;

    // divisórias tracejadas
    doc.lineWidth(0.3).dash(1.5, { space: 2 });
    for (let i = 1; i < colXs.length - 1; i++) {
      doc.moveTo(colXs[i], yAtual).lineTo(colXs[i], yAtual + rowH).stroke();
    }
    doc.moveTo(x, yAtual + rowH).lineTo(x + width, yAtual + rowH).stroke();
    doc.undash();

    doc.font('Helvetica').fontSize(FONT).fillColor('black');

    // código
    doc.text(String(prod.cProd || ''), colX('cod') + 2, y0, { width: colW('cod') - 4 });

    // descrição + informações adicionais + NCM / cClassTrib
    let yd = y0;
    doc.text(xProd, colX('desc') + 2, yd, { width: descW });
    yd += doc.heightOfString(xProd, { width: descW });
    if (infAdProd) {
      doc.fontSize(5).fillColor('#555555').text(infAdProd, colX('desc') + 2, yd, { width: descW });
      yd += doc.heightOfString(infAdProd, { width: descW });
    }
    if (ncmLine) {
      doc.fontSize(5).fillColor('#555555')
        .text(ncmLine, colX('desc') + 2, yAtual + rowH - PAD - 5.5, { width: descW, align: 'right', lineBreak: false });
    }
    doc.fontSize(FONT).fillColor('black');

    // CST / CFOP
    labelValue('CST', `${orig}/${cst}`, colX('cst') + 2, y0, colW('cst') - 4);
    labelValue('CFOP', String(prod.CFOP || ''), colX('cst') + 2, y0 + LINE_H, colW('cst') - 4);

    // QTD / UN
    doc.fillColor('black').text(fmtBR(toNum(prod.qCom), 4), colX('qtd') + 2, y0, { width: colW('qtd') - 4, align: 'right', lineBreak: false });
    doc.fillColor('#555555').text(String(unitOf(item, idx) || ''), colX('qtd') + 2, y0 + LINE_H, { width: colW('qtd') - 4, align: 'right', lineBreak: false });
    doc.fillColor('black');

    // valores
    doc.text(fmtBR(toNum(prod.vUnCom), 4), colX('unit') + 2, y0, { width: colW('unit') - 4, align: 'right', lineBreak: false });
    doc.text(fmtBR(toNum(prod.vProd)), colX('tot') + 2, y0, { width: colW('tot') - 4, align: 'right', lineBreak: false });
    if (vDesc > 0) {
      labelValue('DESC', fmtBR(vDesc), colX('tot') + 2, y0 + LINE_H, colW('tot') - 4);
    }

    // bases de cálculo
    tax.bases.forEach(([label, v], i) => {
      labelValue(label, v, colX('bases') + 2, y0 + i * LINE_H, colW('bases') - 4);
    });

    // alíquotas e valores (pares por linha)
    const pares = (lista, key) => {
      doc.fontSize(5);
      const half = (colW(key) - 10) / 2;
      lista.forEach(([label, v], i) => {
        const linha = Math.floor(i / 2);
        const lado = i % 2;
        labelValue(label, v, colX(key) + 2 + lado * (half + 6), y0 + linha * LINE_H, half);
        if (lado === 1) {
          doc.fillColor('#999999').text('/', colX(key) + 2 + half + 1.5, y0 + linha * LINE_H, { lineBreak: false });
        }
      });
    };
    pares(tax.aliq, 'aliq');
    pares(tax.vals, 'vals');
    doc.fontSize(FONT);

    doc.fillColor('black');
    yAtual += rowH;
  });

  return { yAtual, yTabelaTopo, colXs, closeTable };
}
