/* ╔══════════════════════════════════════════════════════════════════════╗
   ║ FILE: debtsController.js                                            ║
   ║ MODULE: Debts Controller                                            ║
   ║ DESCRIPTION: HTTP handlers for debts                                ║
   ║ CONSART ERP · Express · ESM                                         ║
   ╚══════════════════════════════════════════════════════════════════════╝ */

'use strict';

import debtsApi from '../repositories/debts/debts.index.js';

import installmentPlansApi from '../repositories/debtInstallmentPlans/debtInstallmentPlans.index.js';

import { syncDebtPayablesSafe } from '../repositories/debtsPayables/debtsPayables.index.js';

import { listDebtsTypes } from '../repositories/debtsTypes/debtsTypes.repository.js';

function sendError(res, error, fallbackMessage = 'Erro interno do servidor.') {
  const message = error?.message || fallbackMessage;

  if (
    message.includes('inválido') ||
    message.includes('obrigatório') ||
    message.includes('não encontrada') ||
    message.includes('não encontrado') ||
    message.includes('Não é possível') ||
    message.includes('deve ser')
  ) {
    return res.status(400).json({
      ok: false,
      message
    });
  }

  console.error('[debtsController]', error);

  return res.status(500).json({
    ok: false,
    message: fallbackMessage,
    error: message
  });
}

export async function listDebts(req, res) {
  try {
    const result = await debtsApi.list(req.query);

    return res.status(200).json({
      ok: true,
      ...result
    });
  } catch (error) {
    return sendError(res, error, 'Erro ao listar dívidas.');
  }
}

export async function getDebtById(req, res) {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({
        ok: false,
        message: 'ID da dívida inválido.'
      });
    }

    const row = await debtsApi.getById(id);

    if (!row) {
      return res.status(404).json({
        ok: false,
        message: 'Dívida não encontrada.'
      });
    }

    return res.status(200).json({
      ok: true,
      row
    });
  } catch (error) {
    return sendError(res, error, 'Erro ao buscar dívida.');
  }
}

export async function createDebt(req, res) {
  try {
    const row = await debtsApi.create(req.body);
    await syncDebtPayablesSafe(row?.id);

    return res.status(201).json({
      ok: true,
      message: 'Dívida criada com sucesso.',
      row
    });
  } catch (error) {
    return sendError(res, error, 'Erro ao criar dívida.');
  }
}

export async function updateDebt(req, res) {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({
        ok: false,
        message: 'ID da dívida inválido.'
      });
    }

    const row = await debtsApi.update(id, req.body);
    await syncDebtPayablesSafe(id);

    return res.status(200).json({
      ok: true,
      message: 'Dívida atualizada com sucesso.',
      row
    });
  } catch (error) {
    return sendError(res, error, 'Erro ao atualizar dívida.');
  }
}

export async function deleteDebt(req, res) {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({
        ok: false,
        message: 'ID da dívida inválido.'
      });
    }

    const result = await debtsApi.remove(id);
    await syncDebtPayablesSafe(id);

    return res.status(200).json({
      ok: true,
      message: 'Dívida excluída com sucesso.',
      ...result
    });
  } catch (error) {
    return sendError(res, error, 'Erro ao excluir dívida.');
  }
}

export async function getDebtsSummary(req, res) {
  try {
    const summary = await debtsApi.getSummary(req.query);

    return res.status(200).json({
      ok: true,
      summary
    });
  } catch (error) {
    return sendError(res, error, 'Erro ao obter resumo das dívidas.');
  }
}

export async function createDebtInstallments(req, res) {
  try {
    const result = await debtsApi.createInstallments(req.body);
    await syncDebtPayablesSafe((result?.rows || []).map((row) => row.id));

    return res.status(201).json({
      ok: true,
      message: 'Parcelas geradas com sucesso.',
      ...result
    });
  } catch (error) {
    return sendError(res, error, 'Erro ao gerar parcelas.');
  }
}

export async function getDebtInstallmentPlans(req, res) {
  try {
    const debtId = Number(req.params.id);

    if (!Number.isInteger(debtId) || debtId <= 0) {
      return res.status(400).json({
        ok: false,
        message: 'ID da dívida inválido.'
      });
    }

    const rows = await installmentPlansApi.listByDebtId(debtId);

    return res.status(200).json({
      ok: true,
      rows
    });
  } catch (error) {
    return sendError(res, error, 'Erro ao buscar faixas de parcelas.');
  }
}

export async function saveDebtInstallmentPlans(req, res) {
  try {
    const debtId = Number(req.params.id);

    if (!Number.isInteger(debtId) || debtId <= 0) {
      return res.status(400).json({
        ok: false,
        message: 'ID da dívida inválido.'
      });
    }

    const rows = await installmentPlansApi.replaceByDebtId(
      debtId,
      req.body?.rows || []
    );
    await syncDebtPayablesSafe(debtId);

    return res.status(200).json({
      ok: true,
      message: 'Faixas de parcelas salvas com sucesso.',
      rows
    });
  } catch (error) {
    return sendError(res, error, 'Erro ao salvar faixas de parcelas.');
  }
}

export async function deleteDebtInstallmentPlan(req, res) {
  try {
    const debtId = Number(req.params.id);
    const planId = Number(req.params.planId);

    if (!Number.isInteger(debtId) || debtId <= 0) {
      return res.status(400).json({
        ok: false,
        message: 'ID da dívida inválido.'
      });
    }

    if (!Number.isInteger(planId) || planId <= 0) {
      return res.status(400).json({
        ok: false,
        message: 'ID da faixa inválido.'
      });
    }

    const result = await installmentPlansApi.removePlan(debtId, planId);
    await syncDebtPayablesSafe(debtId);

    return res.status(200).json({
      ok: true,
      message: 'Faixa excluída com sucesso.',
      ...result
    });
  } catch (error) {
    return sendError(res, error, 'Erro ao excluir faixa de parcela.');
  }
}

export default {
  listDebts,
  getDebtById,
  createDebt,
  updateDebt,
  deleteDebt,
  getDebtsSummary,
  createDebtInstallments,
  getDebtInstallmentPlans,
  saveDebtInstallmentPlans,
  deleteDebtInstallmentPlan
};

/* ──────────────────────────────────────────────────────────────
   exportDebts() — GET /api/debts/export?format=pdf|xlsx
   Mesmos filtros da lista (q, status, debt_type, credor, vencimento,
   only_open, only_overdue, sort_by, sort_dir).
────────────────────────────────────────────────────────────── */
const STATUS_LABELS = { EM_ABERTO: 'Em Aberto', PARCIAL: 'Parcial', PAGO: 'Pago', VENCIDO: 'Vencido' };

const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const brDate = (v) => {
  if (!v) return '';
  const d = v instanceof Date ? v : new Date(String(v).slice(0, 10) + 'T12:00:00');
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
};
const isOverdueRow = (r) => String(r.status || '').toUpperCase() !== 'PAGO'
  && (String(r.status || '').toUpperCase() === 'VENCIDO' || Number(r.overdue_installments || 0) > 0);
const statusLabel = (r) => (isOverdueRow(r) ? 'Vencido' : STATUS_LABELS[String(r.status || '').toUpperCase()] || r.status || '');

function debtsExportColumns(typeNames) {
  return [
    { key: 'code', label: 'Código', w: 46, width: 10, align: 'center', format: (v, r) => String(v || r.id || '') },
    { key: 'description', label: 'Descrição', w: 150, width: 34, bold: true },
    { key: 'creditor_name', label: 'Credor', w: 150, width: 34, format: (v) => v || '—' },
    { key: 'debt_type', label: 'Tipo', w: 66, width: 14, format: (v) => typeNames.get(v) || v || '' },
    {
      key: 'next_due_date', label: 'Próx. venc.', w: 62, width: 13, align: 'center',
      format: (v, r) => brDate(v || (Number(r.open_amount) > 0 ? r.due_date : null)),
      value: (r) => brDate(r.next_due_date || (Number(r.open_amount) > 0 ? r.due_date : null)),
      color: (r) => (Number(r.overdue_installments || 0) > 0 ? '#991b1b' : undefined),
    },
    {
      key: 'overdue_installments', label: 'Atraso', w: 50, width: 11, align: 'center',
      format: (v) => (Number(v || 0) > 0 ? String(v) : '—'),
      value: (r) => Number(r.overdue_installments || 0),
    },
    {
      key: 'installments_paid', label: 'Parcelas', w: 50, width: 11, align: 'center',
      format: (v, r) => `${Number(v || 0)}/${Math.max(Number(r.installments_count || 1), 1)}`,
      value: (r) => `${Number(r.installments_paid || 0)}/${Math.max(Number(r.installments_count || 1), 1)}`,
    },
    {
      key: 'next_installment_amount', label: 'Parcela', w: 66, width: 15, align: 'right',
      format: (v) => (v != null ? brl(v) : '—'), value: (r) => (r.next_installment_amount != null ? Number(r.next_installment_amount) : null),
    },
    { key: 'original_amount', label: 'Original', w: 72, width: 15, align: 'right', format: brl, value: (r) => Number(r.original_amount || 0) },
    { key: 'paid_amount', label: 'Pago', w: 68, width: 15, align: 'right', format: brl, value: (r) => Number(r.paid_amount || 0) },
    { key: 'open_amount', label: 'Aberto', w: 72, width: 15, align: 'right', format: brl, value: (r) => Number(r.open_amount || 0) },
    {
      key: 'status', label: 'Situação', w: 58, width: 12, align: 'center',
      format: (v, r) => statusLabel(r), value: (r) => statusLabel(r),
      color: (r) => ({ Vencido: '#991b1b', Pago: '#166534', Parcial: '#92400e' }[statusLabel(r)] || '#1e40af'),
    },
  ];
}

export async function exportDebts(req, res) {
  try {
    const format = String(req.query.format || 'pdf').toLowerCase();
    if (!['pdf', 'xlsx'].includes(format)) {
      return res.status(400).json({ ok: false, message: 'format deve ser pdf ou xlsx.' });
    }

    const filters = { ...req.query };
    delete filters.format;

    // A lista pagina no máximo 200 por vez: junta todas as páginas
    const rows = [];
    for (let page = 1; page <= 500; page += 1) {
      const result = await debtsApi.list({ ...filters, page, limit: 200 });
      rows.push(...(result?.rows || []));
      if (!result?.rows?.length || rows.length >= Number(result.total || 0)) break;
    }

    const types = await listDebtsTypes().catch(() => []);
    const typeNames = new Map((types || []).map((t) => [t.code, t.name]));
    const columns = debtsExportColumns(typeNames);

    const sum = (key) => rows.reduce((acc, r) => acc + Number(r[key] || 0), 0);
    const overdueRows = rows.filter(isOverdueRow);
    const statusFilter = String(req.query.only_overdue) === 'true' ? 'Vencido'
      : String(req.query.only_open) === 'true' ? 'Em Aberto'
        : STATUS_LABELS[String(req.query.status || '').toUpperCase()] || 'Todos';

    const info = [
      ['Busca', String(req.query.q || '').trim() || 'Todos'],
      ['Situação', statusFilter],
      ['Tipo', typeNames.get(req.query.debt_type) || req.query.debt_type || 'Todos'],
      ['Credor', String(req.query.creditor_name || '').trim() || 'Todos'],
      ['Vencimento', req.query.due_date_from || req.query.due_date_to
        ? `${brDate(req.query.due_date_from) || '...'} a ${brDate(req.query.due_date_to) || '...'}` : 'Todos'],
    ];
    const today = new Date().toISOString().slice(0, 10);
    const title = 'Relatório de Compromissos Financeiros';
    const subtitle = 'Dívidas, parcelamentos e empréstimos';

    if (format === 'xlsx') {
      const { buildSimpleListWorkbook } = await import('../generationPdf/generationSimpleListExcel.js');
      const buffer = await buildSimpleListWorkbook({ title, subtitle, sheetName: 'Compromissos', info, columns, rows });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="compromissos-financeiros-${today}.xlsx"`);
      return res.send(Buffer.from(buffer));
    }

    const { generateSimpleListPdf } = await import('../generationPdf/generationSimpleListPdf.js');
    const pdf = await generateSimpleListPdf({
      title,
      subtitle,
      info,
      layout: 'landscape',
      kpis: [
        { label: 'Compromissos', value: String(rows.length), hint: 'Registros no relatório' },
        { label: 'Em aberto', value: brl(sum('open_amount')), hint: 'Saldo a pagar' },
        { label: 'Em atraso', value: brl(sum('overdue_amount')), hint: `${overdueRows.length} com parcela vencida` },
        { label: 'Pago', value: brl(sum('paid_amount')), hint: 'Total já pago' },
      ],
      columns,
      rows,
      emptyText: 'Nenhum compromisso encontrado com os filtros escolhidos.',
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="compromissos-financeiros-${today}.pdf"`);
    return res.send(pdf);
  } catch (error) {
    return sendError(res, error, 'Erro ao exportar compromissos.');
  }
}
