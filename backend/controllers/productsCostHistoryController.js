// ╔══════════════════════════════════════════════════════════════════════════╗
// ║ productsCostHistoryController.js — CONSART ERP | Produtos               ║
// ║ Memória de cálculo do preço de custo (JSON, PDF e Excel)                 ║
// ║   GET /api/products/:product_code/cost-history                          ║
// ║   GET /api/products/:product_code/cost-history/pdf?entry=<índice>       ║
// ║   GET /api/products/:product_code/cost-history/excel                    ║
// ╚══════════════════════════════════════════════════════════════════════════╝

import ExcelJS from 'exceljs';

import { listCostHistory } from '../repositories/products/productsCostHistory.repository.js';
import {
  C, PAGE, createThemedDoc, drawFullHeader, drawFooters, drawSectionTitle, makeTable, nowBR,
} from '../generationPdf/consartPdfTheme.js';
import {
  fmtMoney, fmtDateTime, sourceLabel, variationPercent, headerLines, memoryLines, settingsText,
} from '../public/editProducts/js/costMemory.lines.js';

function sendError(res, err, where) {
  const status = err?.status || 500;
  console.error(`[productsCostHistory.${where}]`, err?.message);
  return res.status(status).json({ ok: false, error: err?.message || 'Erro ao ler o histórico do custo.' });
}

// Helvetica padrão do PDFKit não tem o sinal "−" (U+2212)
const pdfText = (v) => String(v ?? '').replace(/\u2212/g, '-');

function pickEntry(history, req) {
  const idx = Number(req.query.entry ?? 0);
  return history[Number.isInteger(idx) && idx >= 0 && idx < history.length ? idx : 0] || null;
}

function variationText(entry) {
  const v = variationPercent(entry);
  if (v == null) return '';
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmtMoney(Math.abs(v))}%`;
}

export async function getCostHistory(req, res) {
  try {
    const data = await listCostHistory(req.params.product_code);
    return res.json({ ok: true, data });
  } catch (err) {
    return sendError(res, err, 'get');
  }
}

export async function getCostHistoryPdf(req, res) {
  try {
    const { product, history } = await listCostHistory(req.params.product_code);
    const entry = pickEntry(history, req);
    const title = 'Memória de cálculo do custo';
    const { doc, done } = createThemedDoc({ title, layout: 'portrait', subject: `${product.product_code} ${product.description}` });
    const generatedAt = nowBR();

    let y = drawFullHeader(doc, {
      title,
      subtitle: `${product.product_code} · ${product.description}`,
      info: [['Custo atual', `R$ ${fmtMoney(product.cost_price)}`]],
    }) + 12;

    if (entry) {
      y = drawSectionTitle(doc, y, 'Lançamento selecionado');
      doc.font('Helvetica-Bold').fontSize(8).fillColor(C.text);
      headerLines(entry).forEach((line) => {
        doc.text(pdfText(line), PAGE.margin, y, { width: doc.page.width - PAGE.margin * 2 });
        y = doc.y + 2;
      });
      y += 6;

      const memo = makeTable(doc, {
        rowH: 16, fontSize: 8,
        columns: [{ label: 'Composição' }, { label: 'Valor (R$)', w: 150, align: 'right' }],
      });
      y = memo.head(y);
      memoryLines(entry).forEach((l, i) => {
        if (l.kind === 'final') y = memo.total(y, [pdfText(l.label), pdfText(l.value)]);
        else y = memo.row(y, [pdfText(l.label), pdfText(l.value)], { index: i, bold: l.kind === 'total', color: l.kind === 'zero' ? C.muted : C.text });
      });
      const st = settingsText(entry);
      if (st) {
        doc.font('Helvetica').fontSize(7.5).fillColor(C.muted).text(st, PAGE.margin, y + 4, { width: doc.page.width - PAGE.margin * 2 });
        y = doc.y + 10;
      } else {
        y += 10;
      }
    }

    const hist = makeTable(doc, {
      title: 'Histórico do preço de custo',
      continuation: { title, subtitle: 'Histórico do preço de custo (continuação)' },
      rowH: 16, fontSize: 7.5,
      columns: [
        { label: 'Data', w: 80 }, { label: 'Origem' }, { label: 'Anterior', w: 65, align: 'right' },
        { label: 'Novo', w: 65, align: 'right' }, { label: 'Var.', w: 55, align: 'right' }, { label: 'Usuário', w: 90 },
      ],
    });
    y = hist.section(y);
    history.forEach((h, i) => {
      y = hist.row(y, [
        fmtDateTime(h.created_at), sourceLabel(h),
        h.old_cost == null ? '' : fmtMoney(h.old_cost), h.new_cost == null ? '' : fmtMoney(h.new_cost),
        pdfText(variationText(h)), h.user_name || (h.source === 'INDUSTRIALIZADO' ? 'SISTEMA' : ''),
      ], { index: i, fill: h === entry ? '#fefce8' : null });
    });

    drawFooters(doc, { title, generatedAt });
    doc.end();
    const buffer = await done;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="memoria-custo-${product.product_code}.pdf"`);
    return res.send(buffer);
  } catch (err) {
    return sendError(res, err, 'pdf');
  }
}

export async function getCostHistoryExcel(req, res) {
  try {
    const { product, history } = await listCostHistory(req.params.product_code);
    const wb = new ExcelJS.Workbook();
    const head = (ws) => {
      const r = ws.getRow(1);
      r.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      r.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF111827' } }; });
      ws.views = [{ state: 'frozen', ySplit: 1 }];
    };

    const wsH = wb.addWorksheet('Histórico');
    wsH.columns = [
      { header: 'Data', key: 'date', width: 18 },
      { header: 'Origem', key: 'source', width: 18 },
      { header: 'Fornecedor', key: 'supplier', width: 36 },
      { header: 'Custo anterior', key: 'old', width: 15, style: { numFmt: '#,##0.00' } },
      { header: 'Custo novo', key: 'new', width: 15, style: { numFmt: '#,##0.00' } },
      { header: 'Variação %', key: 'var', width: 12, style: { numFmt: '0.00' } },
      { header: 'Usuário', key: 'user', width: 18 },
    ];
    history.forEach((h) => wsH.addRow({
      date: fmtDateTime(h.created_at),
      source: sourceLabel(h),
      supplier: h.invoice?.supplier_name || '',
      old: h.old_cost,
      new: h.new_cost,
      var: variationPercent(h),
      user: h.user_name || '',
    }));
    head(wsH);

    const wsM = wb.addWorksheet('Memória de cálculo');
    wsM.columns = [
      { header: 'Data', key: 'date', width: 18 },
      { header: 'Origem', key: 'source', width: 18 },
      { header: 'Composição', key: 'label', width: 60 },
      { header: 'Valor', key: 'value', width: 20 },
    ];
    history.forEach((h) => {
      headerLines(h).forEach((line) => wsM.addRow({ date: fmtDateTime(h.created_at), source: sourceLabel(h), label: line }));
      memoryLines(h).forEach((l) => {
        const row = wsM.addRow({ date: fmtDateTime(h.created_at), source: sourceLabel(h), label: l.label, value: l.value });
        if (l.kind === 'total' || l.kind === 'final') row.font = { bold: true };
      });
      wsM.addRow({});
    });
    head(wsM);

    const buffer = await wb.xlsx.writeBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="memoria-custo-${product.product_code}.xlsx"`);
    return res.send(Buffer.from(buffer));
  } catch (err) {
    return sendError(res, err, 'excel');
  }
}
