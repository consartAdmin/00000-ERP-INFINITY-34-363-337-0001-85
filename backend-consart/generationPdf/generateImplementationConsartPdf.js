// ╔══════════════════════════════════════════════════════════════════════╗
// ║ generateImplementationConsartPdf.js — Acompanhamento da Implantação  ║
// ║ Padrão consartPdfTheme: cabeçalho, KPIs, checklist por área e        ║
// ║ demandas do cliente. Para mandar ao cliente.                         ║
// ╚══════════════════════════════════════════════════════════════════════╝

import {
  createThemedDoc, drawFullHeader, autoCompactHeader, drawFooters, drawKpis, makeTable,
  dateBR, nowBR, safe, C, PAGE,
} from './consartPdfTheme.js';

const ITEM_LABEL = { NAO_INICIADO: 'Não iniciado', EM_ANDAMENTO: 'Em andamento', CONCLUIDO: 'Concluído', NAO_CONTRATADO: 'Não contratado' };
const ITEM_COLOR = { NAO_INICIADO: '#b45309', EM_ANDAMENTO: '#1d4ed8', CONCLUIDO: '#15803d', NAO_CONTRATADO: '#9ca3af' };
const TRAINING_LABEL = { AGENDADO: 'Agendado', FEITO: 'Feito', NAO_PRECISA: 'Não precisa' };
const DEMAND_STATUS = { ABERTA: 'Aberta', EM_ANALISE: 'Em análise', EM_DESENVOLVIMENTO: 'Em desenvolvimento', ENTREGUE: 'Entregue', RECUSADA: 'Recusada' };
const DEMAND_TYPE = { MELHORIA: 'Melhoria', CUSTOMIZACAO: 'Customização', ERRO: 'Erro', DUVIDA: 'Dúvida' };
const PROJECT_STATUS = { NAO_INICIADA: 'Não iniciada', EM_ANDAMENTO: 'Em andamento', CONCLUIDA: 'Concluída', CANCELADA: 'Cancelada' };

export default async function generateImplementationConsartPdf({ project, items = [], demands = [] }) {
  const title = 'Acompanhamento da Implantação';
  const { doc, done } = createThemedDoc({ title, layout: 'portrait' });
  const pct = project.items_total ? Math.round((project.items_done / project.items_total) * 100) : 0;
  const status = project.is_late ? 'Atrasada' : (PROJECT_STATUS[project.status] || project.status);

  let y = drawFullHeader(doc, {
    title,
    subtitle: safe(project.customer_name),
    info: [
      ['Contrato', safe(project.contract_label)],
      ['Início', dateBR(project.start_date)],
      ['Previsão', dateBR(project.due_date)],
      ['Responsável', safe(project.responsible_name)],
    ],
  });
  autoCompactHeader(doc, { title, subtitle: safe(project.customer_name) });
  y += 14;

  y = drawKpis(doc, y, [
    { label: 'Progresso', value: `${pct}%`, color: C.navy },
    { label: 'Concluídos', value: String(project.items_done), color: '#15803d' },
    { label: 'Em andamento', value: String(project.items_doing), color: '#1d4ed8' },
    { label: 'Não iniciados', value: String(project.items_todo), color: '#b45309' },
    { label: 'Situação', value: status, color: project.is_late ? '#dc2626' : C.navy },
  ]) + 16;

  const table = makeTable(doc, {
    title: 'Checklist de módulos',
    columns: [
      { label: 'Módulo' },
      { label: 'Situação', w: 82 },
      { label: 'Responsável', w: 86 },
      { label: 'Concluído em', w: 66, align: 'center' },
      { label: 'Treinamento', w: 80 },
    ],
    continuation: { title, subtitle: `${safe(project.customer_name)} · checklist (continuação)` },
  });
  y = table.section(y);
  let lastArea = null;
  let i = 0;
  for (const it of items.filter((x) => x.status !== 'NAO_CONTRATADO')) {
    if (it.area !== lastArea) {
      y = table.row(y, [{ text: it.area.toUpperCase(), bold: true, color: C.navy }, '', '', '', ''], { fill: '#eef5ff' });
      lastArea = it.area;
    }
    const tr = it.training_status ? `${TRAINING_LABEL[it.training_status] || ''}${it.training_date ? ` ${dateBR(it.training_date)}` : ''}` : '-';
    y = table.row(y, [
      it.module_name,
      { text: ITEM_LABEL[it.status] || it.status, color: ITEM_COLOR[it.status], bold: true },
      safe(it.responsible_name),
      it.completed_at ? dateBR(it.completed_at) : '-',
      tr,
    ], { index: i++ });
  }
  const excluded = items.filter((x) => x.status === 'NAO_CONTRATADO').length;
  if (excluded) {
    y = table.row(y, [{ text: `${excluded} módulo(s) não contratado(s) ficaram fora do checklist.`, color: C.muted }, '', '', '', ''], { fill: C.white });
  }

  const list = demands.filter((d) => d.is_active !== false);
  if (list.length) {
    const dt = makeTable(doc, {
      title: 'Demandas do cliente',
      columns: [
        { label: 'Nº', w: 46 },
        { label: 'Título' },
        { label: 'Tipo', w: 72 },
        { label: 'Prazo', w: 60, align: 'center' },
        { label: 'Situação', w: 96 },
      ],
      continuation: { title, subtitle: `${safe(project.customer_name)} · demandas (continuação)` },
    });
    y = dt.section(y + 18);
    list.forEach((d, idx) => {
      y = dt.row(y, [d.demand_number, d.title, DEMAND_TYPE[d.demand_type] || d.demand_type, d.due_date ? dateBR(d.due_date) : '-', DEMAND_STATUS[d.status] || d.status], { index: idx });
    });
  }

  if (project.notes) {
    y = table.ensure(y + 16, 60, { withHead: false });
    doc.font('Helvetica-Bold').fontSize(9).fillColor(C.navy).text('Observações', PAGE.margin, y);
    doc.font('Helvetica').fontSize(8.5).fillColor(C.text).text(project.notes, PAGE.margin, y + 14, { width: doc.page.width - PAGE.margin * 2 });
  }

  drawFooters(doc, { title: `${title} · ${safe(project.customer_name)}`, generatedAt: nowBR() });
  doc.end();
  return done;
}
