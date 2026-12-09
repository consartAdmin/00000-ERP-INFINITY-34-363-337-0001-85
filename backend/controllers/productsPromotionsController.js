// ╔══════════════════════════════════════════════════════════════════════╗
// ║ productsPromotionsController.js — Painel de Promoções                ║
// ║ Base: /api/promotions                                                ║
// ║   GET  /                lista (aba Em promoção)  ?q&group_id&status  ║
// ║   GET  /suggestions     sugestões ?q&group_id&reason&stale_days&...  ║
// ║   GET  /performance     desempenho ?q&group_id&start&end             ║
// ║   GET  /export          PDF/Excel ?tab=list|sug|perf&format=pdf|xlsx ║
// ║   GET  /products-info   custo/preço/estoque ?codes=a,b               ║
// ║   GET  /groups          grupos de produto (filtro)                   ║
// ║   GET  /settings        parâmetros  ·  PUT /settings                 ║
// ║   POST /                criar (1 ou vários produtos)                 ║
// ║   PUT  /batch           alterar várias  { ids, ...campos }           ║
// ║   PUT  /:id             alterar uma                                  ║
// ║   POST /end             encerrar  { ids }                            ║
// ║   GET  /campaigns       campanhas ?q&status&light=1                  ║
// ║   POST /campaigns       criar  ·  PUT /campaigns/:id  alterar        ║
// ║   POST /campaigns/:id/end  encerrar (e as promoções dela)            ║
// ║   POST /campaigns/:id/reopen  reabrir · DELETE /campaigns/:id        ║
// ║ Filtro campaign_id (número ou NONE) na lista, desempenho e export.   ║
// ╚══════════════════════════════════════════════════════════════════════╝

import promotionsRepo from '../repositories/productsPromotions/productsPromotions.repository.js';
import insightsRepo from '../repositories/productsPromotions/productsPromotionsInsights.repository.js';
import campaignsRepo from '../repositories/productsPromotions/productsPromotionsCampaigns.repository.js';

function userId(req) {
  const id = Number(req.user?.user_id ?? req.user?.id ?? req.user?.usuario_id);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function fail(res, err, label) {
  const status = Number(err?.status) || 500;
  if (status >= 500) console.error(`[promotions] ${label}:`, err?.message);
  return res.status(status).json({ ok: false, message: status >= 500 ? 'Erro ao processar promoções.' : err.message, error: err?.message });
}

export async function list(req, res) {
  try {
    const out = await promotionsRepo.listPromotions(req.query || {});
    return res.json({ ok: true, ...out });
  } catch (err) {
    return fail(res, err, 'list');
  }
}

export async function suggestions(req, res) {
  try {
    const out = await insightsRepo.listSuggestions(req.query || {});
    return res.json({ ok: true, ...out });
  } catch (err) {
    return fail(res, err, 'suggestions');
  }
}

export async function performance(req, res) {
  try {
    const out = await insightsRepo.listPerformance(req.query || {});
    return res.json({ ok: true, ...out });
  } catch (err) {
    return fail(res, err, 'performance');
  }
}

export async function productsInfo(req, res) {
  try {
    const data = await promotionsRepo.productsInfo(req.query?.codes || '');
    const settings = await promotionsRepo.loadSettings();
    return res.json({ ok: true, data, settings });
  } catch (err) {
    return fail(res, err, 'products-info');
  }
}

export async function groups(req, res) {
  try {
    return res.json({ ok: true, data: await promotionsRepo.listGroups() });
  } catch (err) {
    return fail(res, err, 'groups');
  }
}

export async function getSettings(req, res) {
  try {
    return res.json({ ok: true, data: await promotionsRepo.loadSettings() });
  } catch (err) {
    return fail(res, err, 'settings');
  }
}

export async function saveSettings(req, res) {
  try {
    return res.json({ ok: true, data: await promotionsRepo.saveSettings(req.body || {}, userId(req)) });
  } catch (err) {
    return fail(res, err, 'save-settings');
  }
}

export async function create(req, res) {
  try {
    const out = await promotionsRepo.createPromotions(req.body || {}, userId(req));
    return res.status(201).json({ ok: true, ...out });
  } catch (err) {
    return fail(res, err, 'create');
  }
}

export async function updateOne(req, res) {
  try {
    const out = await promotionsRepo.updatePromotions([req.params.id], req.body || {}, userId(req));
    return res.json({ ok: true, ...out });
  } catch (err) {
    return fail(res, err, 'update');
  }
}

export async function updateBatch(req, res) {
  try {
    const { ids, ...fields } = req.body || {};
    const out = await promotionsRepo.updatePromotions(ids, fields, userId(req));
    return res.json({ ok: true, ...out });
  } catch (err) {
    return fail(res, err, 'update-batch');
  }
}

export async function end(req, res) {
  try {
    const out = await promotionsRepo.endPromotions(req.body?.ids, userId(req));
    return res.json({ ok: true, ...out });
  } catch (err) {
    return fail(res, err, 'end');
  }
}

// ----------------------------------------------------------------------
// Campanhas
// ----------------------------------------------------------------------

export async function campaigns(req, res) {
  try {
    const query = req.query || {};
    const light = query.light === '1' || query.light === 'true';
    const out = await campaignsRepo.listCampaigns({ ...query, light });
    return res.json({ ok: true, ...out });
  } catch (err) {
    return fail(res, err, 'campaigns');
  }
}

export async function createCampaign(req, res) {
  try {
    const data = await campaignsRepo.createCampaign(req.body || {}, userId(req));
    return res.status(201).json({ ok: true, data });
  } catch (err) {
    return fail(res, err, 'create-campaign');
  }
}

export async function updateCampaign(req, res) {
  try {
    const out = await campaignsRepo.updateCampaign(req.params.id, req.body || {}, userId(req));
    return res.json({ ok: true, data: out.campaign, promotions_updated: out.promotions_updated });
  } catch (err) {
    return fail(res, err, 'update-campaign');
  }
}

export async function endCampaign(req, res) {
  try {
    return res.json({ ok: true, ...(await campaignsRepo.endCampaign(req.params.id, userId(req))) });
  } catch (err) {
    return fail(res, err, 'end-campaign');
  }
}

export async function reopenCampaign(req, res) {
  try {
    return res.json({ ok: true, data: await campaignsRepo.reopenCampaign(req.params.id, userId(req)) });
  } catch (err) {
    return fail(res, err, 'reopen-campaign');
  }
}

export async function deleteCampaign(req, res) {
  try {
    return res.json({ ok: true, ...(await campaignsRepo.deleteCampaign(req.params.id)) });
  } catch (err) {
    return fail(res, err, 'delete-campaign');
  }
}

// ----------------------------------------------------------------------
// Exportar PDF / Excel (mesmos filtros da tela)
// ----------------------------------------------------------------------

const brl = (v) => (v === null || v === undefined || v === '' ? '-' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const pct = (v) => (v === null || v === undefined ? '-' : `${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`);
const qty = (v) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
const dateBR = (v) => {
  const s = String(v ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '-';
};
const red = '#b91c1c';
const green = '#15803d';
const amber = '#b45309';

const STATUS_LABEL = {
  ACTIVE: 'Ativa', ENDING: 'Terminando', SCHEDULED: 'Agendada', ENDED: 'Encerrada', FLAGGED: 'Marcado, sem preço',
};
const STATUS_FILTER_LABEL = {
  OPEN: 'Ativas, agendadas e marcadas', ACTIVE: 'Ativas', ENDING: 'Terminando', SCHEDULED: 'Agendadas',
  ENDED: 'Encerradas', FLAGGED: 'Marcados sem preço', ALL: 'Todas',
};

async function buildListReport(query) {
  const { data, summary, settings } = await promotionsRepo.listPromotions(query);
  return {
    slug: 'promocoes',
    title: 'Produtos em promoção',
    subtitle: 'Preço normal x promocional, margem, período e vendido na promoção',
    sheetName: 'Em promoção',
    info: [['Situação', STATUS_FILTER_LABEL[String(query.status || 'OPEN').toUpperCase()] || 'Ativas e agendadas']],
    kpis: [
      { label: 'Ativas', value: String(summary.active), hint: `${summary.ending} terminam em até ${settings.ending_soon_days} dias` },
      { label: 'Agendadas', value: String(summary.scheduled), hint: 'Começam depois de hoje' },
      { label: 'Vendido em promoção', value: brl(summary.sold_revenue), hint: 'Promoções ativas, desde o início' },
      { label: 'Margem média', value: pct(summary.avg_margin_pct), hint: `Mínima configurada ${pct(settings.min_margin_pct)}` },
    ],
    columns: [
      { key: 'product_code', label: 'SKU', w: 52, width: 12 },
      { key: 'description', label: 'Produto', width: 40 },
      { key: 'group_name', label: 'Grupo', w: 70, width: 18 },
      { key: 'campaign_name', label: 'Campanha', w: 70, width: 18, format: (v) => v || '-' },
      { key: 'regular_price', label: 'Preço normal', w: 60, align: 'right', width: 14, format: brl },
      { key: 'promo_price', label: 'Preço promo', w: 60, align: 'right', bold: true, width: 14, format: brl },
      { key: 'discount_pct', label: 'Desc.', w: 38, align: 'right', width: 9, format: pct },
      { key: 'margin_pct', label: 'Margem', w: 42, align: 'right', width: 10, format: pct, color: (r) => (r.below_min_margin ? red : undefined) },
      { key: 'starts_at', label: 'Início', w: 50, align: 'center', width: 12, format: dateBR },
      { key: 'ends_at', label: 'Fim', w: 50, align: 'center', width: 12, format: dateBR },
      { key: 'status', label: 'Situação', w: 60, align: 'center', width: 16, format: (v) => STATUS_LABEL[v] || v },
      { key: 'stock_qty', label: 'Estoque', w: 44, align: 'right', width: 10, format: qty },
      { key: 'sold_qty', label: 'Vendido', w: 44, align: 'right', width: 10, format: qty },
      { key: 'sold_revenue', label: 'Faturado', w: 58, align: 'right', width: 14, format: brl },
    ],
    rows: data,
    emptyText: 'Nenhuma promoção encontrada com os filtros escolhidos.',
  };
}

async function buildSuggestionsReport(query) {
  const { data, summary, settings } = await insightsRepo.listSuggestions(query);
  const reasonLabel = insightsRepo.SUGGESTION_REASONS[String(query.reason || '').toUpperCase()] || 'Todos os motivos';
  return {
    slug: 'sugestoes-promocao',
    title: 'Sugestões de promoção',
    subtitle: 'Estoque parado, lotes perto do vencimento, curva C e acima do máximo',
    sheetName: 'Sugestões',
    info: [
      ['Motivo', reasonLabel],
      ['Parado há mais de', `${settings.stale_days} dias`],
      ['Vence em até', `${settings.expiring_days} dias`],
    ],
    kpis: [
      { label: 'Estoque parado', value: String(summary.STALE.count), hint: `Custo ${brl(summary.STALE.stock_cost)}` },
      { label: 'Lote vencendo', value: String(summary.EXPIRING.count), hint: `Custo ${brl(summary.EXPIRING.stock_cost)}` },
      { label: 'Curva C c/ estoque alto', value: String(summary.CURVE_C.count), hint: '6+ meses de estoque' },
      { label: 'Acima do máximo', value: String(summary.ABOVE_MAX.count), hint: `Custo ${brl(summary.ABOVE_MAX.stock_cost)}` },
    ],
    columns: [
      { key: 'product_code', label: 'SKU', w: 52, width: 12 },
      { key: 'description', label: 'Produto', width: 40 },
      { key: 'reasons_label', label: 'Motivo', w: 120, width: 30 },
      { key: 'stock_qty', label: 'Estoque', w: 44, align: 'right', width: 10, format: qty },
      { key: 'stock_cost', label: 'Custo parado', w: 62, align: 'right', width: 14, format: brl },
      { key: 'last_sale', label: 'Últ. venda', w: 54, align: 'center', width: 13, format: (v) => (v ? dateBR(v) : 'Sem venda 1 ano') },
      { key: 'days_without_sale', label: 'Dias s/ venda', w: 58, align: 'right', width: 11 },
      { key: 'next_expiry', label: 'Validade', w: 54, align: 'center', width: 13, format: (v) => (v ? dateBR(v) : '-') },
      { key: 'curve', label: 'Curva', w: 32, align: 'center', width: 8, format: (v) => v || '-' },
      { key: 'regular_price', label: 'Preço', w: 54, align: 'right', width: 14, format: brl },
      { key: 'suggested_discount_pct', label: 'Desc. sug.', w: 50, align: 'right', width: 10, format: (v) => `${v}%`, color: (r) => (r.margin_limited ? amber : undefined) },
      { key: 'suggested_price', label: 'Preço sug.', w: 56, align: 'right', bold: true, width: 14, format: brl },
    ],
    rows: data,
    emptyText: 'Nenhuma sugestão com os filtros escolhidos.',
  };
}

async function buildPerformanceReport(query) {
  const { data, summary, period } = await insightsRepo.listPerformance(query);
  return {
    slug: 'desempenho-promocoes',
    title: 'Desempenho das promoções',
    subtitle: 'Venda por dia antes x durante a promoção, faturado e lucro bruto',
    sheetName: 'Desempenho',
    info: [['Período', `${dateBR(period.start)} a ${dateBR(period.end)}`]],
    kpis: [
      { label: 'Faturado em promoção', value: brl(summary.revenue), hint: `${summary.total} promoções no período` },
      { label: 'Qtd. vendida', value: summary.qty_variation_pct === null ? qty(summary.qty_promo) : `${summary.qty_variation_pct > 0 ? '+' : ''}${pct(summary.qty_variation_pct)}`, hint: 'Venda/dia contra o período antes' },
      { label: 'Lucro bruto', value: brl(summary.gross_profit), hint: `Margem ${pct(summary.margin_pct)}` },
      { label: 'Desconto concedido', value: brl(summary.discount_given), hint: 'Preço normal x vendido' },
      { label: 'Custo parado liberado', value: brl(summary.stock_cost_released), hint: 'Promoções por estoque/validade' },
    ],
    columns: [
      { key: 'product_code', label: 'SKU', w: 52, width: 12 },
      { key: 'description', label: 'Produto', width: 40 },
      { key: 'campaign_name', label: 'Campanha', w: 70, width: 18, format: (v) => v || '-' },
      { key: 'starts_at', label: 'Período', w: 104, align: 'center', width: 22, format: (v, r) => `${dateBR(v)} a ${dateBR(r.ends_at || r.win_end)}` },
      { key: 'per_day_before', label: 'Qtd/dia antes', w: 62, align: 'right', width: 14, format: qty },
      { key: 'per_day_promo', label: 'Qtd/dia promo', w: 62, align: 'right', width: 14, format: qty },
      { key: 'variation_pct', label: 'Variação', w: 46, align: 'right', bold: true, width: 11, format: (v) => (v === null ? '-' : `${v > 0 ? '+' : ''}${pct(v)}`), color: (r) => (r.variation_pct === null ? undefined : r.variation_pct >= 0 ? green : red) },
      { key: 'revenue', label: 'Faturado', w: 60, align: 'right', width: 14, format: brl },
      { key: 'discount_given', label: 'Desconto', w: 58, align: 'right', width: 14, format: brl },
      { key: 'gross_profit', label: 'Lucro bruto', w: 58, align: 'right', width: 14, format: brl },
      { key: 'margin_pct', label: 'Margem', w: 42, align: 'right', width: 10, format: pct },
      { key: 'result_label', label: 'Resultado', w: 84, align: 'center', width: 16, color: (r) => ({ GOOD: green, WEAK: amber, BAD: red }[r.result]) },
    ],
    rows: data,
    emptyText: 'Nenhuma promoção no período escolhido.',
  };
}

const CAMPAIGN_STATUS_FILTER_LABEL = {
  OPEN: 'Ativas e agendadas', ACTIVE: 'Ativas', ENDING: 'Terminando', SCHEDULED: 'Agendadas', ENDED: 'Encerradas', ALL: 'Todas',
};

async function buildCampaignsReport(query) {
  const { data, summary } = await campaignsRepo.listCampaigns(query);
  const discountText = (r) => {
    if (!(r.discount_value > 0)) return '-';
    return r.discount_type === 'FIXED' ? brl(r.discount_value) : pct(r.discount_value);
  };
  return {
    slug: 'campanhas-promocao',
    title: 'Campanhas de promoção',
    subtitle: 'Período, produtos, vendido, lucro bruto e desconto concedido por campanha',
    sheetName: 'Campanhas',
    info: [['Situação', CAMPAIGN_STATUS_FILTER_LABEL[String(query.status || 'OPEN').toUpperCase()] || 'Ativas e agendadas']],
    kpis: [
      { label: 'Campanhas ativas', value: String(summary.active), hint: `${summary.scheduled} agendadas` },
      { label: 'Faturado', value: brl(summary.sold_revenue), hint: `${summary.products_open} produtos em promoção` },
      { label: 'Lucro bruto', value: brl(summary.gross_profit), hint: `Margem ${pct(summary.margin_pct)}` },
      { label: 'Desconto concedido', value: brl(summary.discount_given), hint: 'Preço normal x vendido' },
    ],
    columns: [
      { key: 'name', label: 'Campanha', width: 34, bold: true },
      { key: 'starts_at', label: 'Período', w: 110, align: 'center', width: 24, format: (v, r) => `${dateBR(v)} a ${r.ends_at ? dateBR(r.ends_at) : 'sem data'}` },
      { key: 'status', label: 'Situação', w: 60, align: 'center', width: 14, format: (v) => STATUS_LABEL[v] || v },
      { key: 'discount_value', label: 'Desc. padr.', w: 60, align: 'right', width: 12, format: (v, r) => discountText(r) },
      { key: 'products_open', label: 'Produtos', w: 56, align: 'right', width: 12, format: (v, r) => `${v} / ${r.products_total}` },
      { key: 'sold_qty', label: 'Vendido', w: 50, align: 'right', width: 11, format: qty },
      { key: 'sold_revenue', label: 'Faturado', w: 64, align: 'right', width: 14, format: brl },
      { key: 'discount_given', label: 'Desconto', w: 60, align: 'right', width: 14, format: brl },
      { key: 'gross_profit', label: 'Lucro bruto', w: 62, align: 'right', width: 14, format: brl },
      { key: 'margin_pct', label: 'Margem', w: 44, align: 'right', width: 10, format: pct },
    ],
    rows: data,
    emptyText: 'Nenhuma campanha encontrada com os filtros escolhidos.',
  };
}

export async function exportReport(req, res) {
  try {
    const query = req.query || {};
    const tab = String(query.tab || 'list').toLowerCase();
    const format = String(query.format || 'pdf').toLowerCase() === 'xlsx' ? 'xlsx' : 'pdf';
    const report = tab === 'sug'
      ? await buildSuggestionsReport(query)
      : tab === 'perf'
        ? await buildPerformanceReport(query)
        : tab === 'camp'
          ? await buildCampaignsReport(query)
          : await buildListReport(query);

    const term = String(query.q || '').trim();
    const info = [...report.info, ...(term ? [['Busca', term]] : [])];

    // Filtro de campanha (lista e desempenho): título com o nome da campanha
    const cid = String(query.campaign_id ?? '').trim().toUpperCase();
    if ((tab === 'list' || tab === 'perf') && cid) {
      if (cid === 'NONE') {
        info.unshift(['Campanha', 'Sem campanha']);
      } else {
        const campaign = await campaignsRepo.getCampaign(cid);
        if (campaign) {
          info.unshift(['Campanha', `${campaign.name} (${dateBR(campaign.starts_at)} a ${campaign.ends_at ? dateBR(campaign.ends_at) : 'sem data'})`]);
          report.title = `${report.title} · ${campaign.name}`;
        }
      }
    }
    const today = new Date().toISOString().slice(0, 10);

    if (format === 'xlsx') {
      const { buildSimpleListWorkbook } = await import('../generationPdf/generationSimpleListExcel.js');
      const columns = report.columns.map((c) => ({
        key: c.key, label: c.label, width: c.width, align: c.align, bold: c.bold,
        value: c.format ? (row) => c.format(row[c.key], row) : undefined,
      }));
      const buffer = await buildSimpleListWorkbook({
        title: report.title, subtitle: report.subtitle, sheetName: report.sheetName,
        info, columns, rows: report.rows, emptyText: report.emptyText,
      });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${report.slug}-${today}.xlsx"`);
      return res.send(Buffer.from(buffer));
    }

    const { generateSimpleListPdf } = await import('../generationPdf/generationSimpleListPdf.js');
    const pdf = await generateSimpleListPdf({
      title: report.title,
      subtitle: report.subtitle,
      info,
      kpis: report.kpis,
      columns: report.columns,
      rows: report.rows,
      emptyText: report.emptyText,
      layout: 'landscape',
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${report.slug}-${today}.pdf"`);
    return res.send(pdf);
  } catch (err) {
    return fail(res, err, 'export');
  }
}

export default {
  list,
  suggestions,
  performance,
  productsInfo,
  groups,
  getSettings,
  saveSettings,
  create,
  updateOne,
  updateBatch,
  end,
  exportReport,
  campaigns,
  createCampaign,
  updateCampaign,
  endCampaign,
  reopenCampaign,
  deleteCampaign,
};
