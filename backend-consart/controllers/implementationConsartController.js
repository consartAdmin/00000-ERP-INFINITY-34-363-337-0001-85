// ╔══════════════════════════════════════════════════════════════════════╗
// ║ implementationConsartController.js — Implantação de Clientes         ║
// ║ Implantações + checklist de módulos + documentos + demandas.         ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../config/db.js';
import repo from '../repositories/implementationConsart/implementationConsart.repository.js';
import {
  uploadImplementationDoc,
  createImplementationDocReadStream,
  deleteImplementationDocObject,
  fixUploadedFileName,
  isInlineImplementationDoc,
} from '../uploadBuckets/uploadBucketsImplementation.js';
import generateImplementationConsartPdf from '../generationPdf/generateImplementationConsartPdf.js';
import { sendMailByAccount } from '../services/email/sendMailByAccount.js';

const userIdOf = (req) => Number(req.user?.user_id ?? req.user?.id) || null;
const userNameOf = (req) => String(req.user?.name || req.user?.payload?.name || '').trim() || null;
const toId = (v) => {
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

function fail(res, error) {
  const status = error.status || (error.code === 'LIMIT_FILE_SIZE' ? 400 : 500);
  if (status >= 500) console.error('[implementationConsart]', error);
  const message = error.code === 'LIMIT_FILE_SIZE' ? 'Arquivo maior que 20 MB.' : (error.message || 'Erro interno no servidor.');
  return res.status(status).json({ ok: false, error: message });
}

const wrap = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    fail(res, error);
  }
};

function contentDisposition(type, fileName) {
  const ascii = String(fileName).replace(/[^\x20-\x7E]+/g, '_').replace(/["\\]/g, '_');
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

/* ── Apoio ─────────────────────────────────────────────────────────── */
export const catalog = wrap(async (_req, res) => res.json({ ok: true, ...repo.getCatalog() }));
export const users = wrap(async (_req, res) => res.json({ ok: true, data: await repo.listUsers() }));
export const contracts = wrap(async (req, res) => res.json({ ok: true, data: await repo.listContracts(req.query.customer_id) }));

/* ── Implantações ──────────────────────────────────────────────────── */
export const listProjects = wrap(async (req, res) => {
  res.json({ ok: true, data: await repo.listProjects({ status: String(req.query.status || 'OPEN').toUpperCase() }) });
});

export const getProject = wrap(async (req, res) => {
  const project = await repo.getProject(toId(req.params.id));
  if (!project) return res.status(404).json({ ok: false, error: 'Implantação não encontrada.' });
  const items = await repo.listItems(project.project_id);
  res.json({ ok: true, data: project, items });
});

export const createProject = wrap(async (req, res) => {
  res.status(201).json({ ok: true, data: await repo.createProject(req.body || {}, userIdOf(req)) });
});

export const updateProject = wrap(async (req, res) => {
  res.json({ ok: true, data: await repo.updateProject(toId(req.params.id), req.body || {}, userIdOf(req)) });
});

export const removeProject = wrap(async (req, res) => {
  await repo.removeProject(toId(req.params.id), userIdOf(req));
  res.json({ ok: true });
});

export const projectPdf = wrap(async (req, res) => {
  const project = await repo.getProject(toId(req.params.id));
  if (!project) return res.status(404).json({ ok: false, error: 'Implantação não encontrada.' });
  const [items, demands] = await Promise.all([
    repo.listItems(project.project_id).then((rows) => rows.filter((i) => !i.is_removed)),
    repo.listDemands({ status: 'ALL', projectId: project.project_id }),
  ]);
  const pdf = await generateImplementationConsartPdf({ project, items, demands });
  const slug = String(project.customer_name || 'cliente').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', contentDisposition('inline', `implantacao-${slug || project.project_id}.pdf`));
  res.send(pdf);
});

/* ── Checklist ─────────────────────────────────────────────────────── */
export const addItem = wrap(async (req, res) => {
  res.status(201).json({ ok: true, data: await repo.addItem(toId(req.params.id), req.body || {}) });
});

export const updateItem = wrap(async (req, res) => {
  res.json({ ok: true, data: await repo.updateItem(toId(req.params.itemId), req.body || {}, userIdOf(req)) });
});

export const saveArea = wrap(async (req, res) => {
  res.json({ ok: true, items: await repo.saveArea(toId(req.params.id), req.body || {}, userIdOf(req)) });
});

export const removeItem = wrap(async (req, res) => {
  await repo.removeItem(toId(req.params.itemId));
  res.json({ ok: true });
});

/* ── Documentos ────────────────────────────────────────────────────── */
export const itemDocs = wrap(async (req, res) => {
  res.json({ ok: true, ...(await repo.listItemDocs(toId(req.params.itemId))) });
});

/**
 * POST /items/:itemId/docs  (multipart opcional: file)
 * body: scope = MODULE (padrão do módulo, vale p/ todo cliente) | CUSTOMER, title, doc_type
 * Sem arquivo e scope CUSTOMER = documento pendente (pedido ao cliente).
 */
export const createItemDoc = wrap(async (req, res) => {
  const item = await repo.getItem(toId(req.params.itemId));
  if (!item) return res.status(404).json({ ok: false, error: 'Módulo do checklist não encontrado.' });
  const scope = String(req.body?.scope || 'CUSTOMER').toUpperCase() === 'MODULE' ? 'MODULE' : 'CUSTOMER';
  if (scope === 'MODULE' && !item.module_key) {
    return res.status(400).json({ ok: false, error: 'Etapas avulsas não têm documento padrão. Anexe como documento do cliente.' });
  }
  if (scope === 'MODULE' && !req.file) return res.status(400).json({ ok: false, error: 'Escolha o arquivo do documento padrão.' });

  let file = null;
  if (req.file) {
    const originalName = fixUploadedFileName(req.file.originalname);
    const folder = scope === 'MODULE' ? `modulo/${item.module_key}` : `cliente/${item.project_id}`;
    const up = await uploadImplementationDoc({ folder, buffer: req.file.buffer, originalName });
    file = { object_path: up.objectPath, original_name: originalName, mime_type: up.mimeType, size_bytes: up.sizeBytes };
  }
  const docId = await repo.insertDoc({
    scope,
    module_key: scope === 'MODULE' ? item.module_key : null,
    project_id: scope === 'CUSTOMER' ? item.project_id : null,
    item_id: scope === 'CUSTOMER' ? item.item_id : null,
    title: req.body?.title || file?.original_name,
    doc_type: req.body?.doc_type || (scope === 'MODULE' ? 'Padrão' : 'Do cliente'),
    uploaded_by: userIdOf(req),
    uploaded_by_name: userNameOf(req),
    ...(file || {}),
  });
  res.status(201).json({ ok: true, doc_id: docId });
});

/** POST /docs/:docId/file — anexa o arquivo num documento pendente. */
export const attachDocFile = wrap(async (req, res) => {
  const doc = await repo.getDoc(toId(req.params.docId));
  if (!doc) return res.status(404).json({ ok: false, error: 'Documento não encontrado.' });
  if (!req.file) return res.status(400).json({ ok: false, error: 'Escolha o arquivo.' });
  const originalName = fixUploadedFileName(req.file.originalname);
  const folder = doc.scope === 'MODULE' ? `modulo/${doc.module_key}` : doc.scope === 'DEMAND' ? `demanda/${doc.demand_id}` : `cliente/${doc.project_id}`;
  const up = await uploadImplementationDoc({ folder, buffer: req.file.buffer, originalName });
  const old = doc.object_path;
  await repo.attachFileToDoc(doc.doc_id, {
    object_path: up.objectPath, original_name: originalName, mime_type: up.mimeType, size_bytes: up.sizeBytes,
    uploaded_by: userIdOf(req), uploaded_by_name: userNameOf(req),
  });
  if (old) await deleteImplementationDocObject(old);
  res.json({ ok: true });
});

export const downloadDoc = wrap(async (req, res) => {
  const doc = await repo.getDoc(toId(req.params.docId));
  if (!doc) return res.status(404).json({ ok: false, error: 'Documento não encontrado.' });
  if (!doc.object_path) return res.status(404).json({ ok: false, error: 'Esse documento ainda não tem arquivo (pendente).' });
  const mime = doc.mime_type || 'application/octet-stream';
  const inline = req.query.download !== '1' && isInlineImplementationDoc(mime);
  res.setHeader('Content-Type', mime);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Disposition', contentDisposition(inline ? 'inline' : 'attachment', doc.original_name || doc.title));
  const stream = createImplementationDocReadStream(doc.object_path);
  stream.on('error', (error) => {
    console.error('[implementationConsart] download', error?.message);
    if (!res.headersSent) res.status(404).json({ ok: false, error: 'Arquivo não encontrado no armazenamento.' });
    else res.end();
  });
  stream.pipe(res);
});

export const removeDoc = wrap(async (req, res) => {
  const deleted = await repo.softDeleteDoc(toId(req.params.docId));
  if (!deleted) return res.status(404).json({ ok: false, error: 'Documento não encontrado.' });
  if (deleted.object_path) await deleteImplementationDocObject(deleted.object_path);
  res.json({ ok: true });
});

/* ── Demandas ──────────────────────────────────────────────────────── */
const STATUS_LABEL = {
  ABERTA: 'Aberta', EM_ANALISE: 'Em análise', EM_DESENVOLVIMENTO: 'Em desenvolvimento', ENTREGUE: 'Entregue', RECUSADA: 'Recusada',
};

const escHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Avisa o cliente por e-mail (não bloqueia o salvar). Retorna aviso ou null. */
async function notifyCustomer(demand, { created = false } = {}) {
  if (!demand?.notify_customer) return null;
  const to = String(demand.customer_email || '').split(/[;,]/).map((e) => e.trim()).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
  if (!to.length) return 'O cliente não tem e-mail no cadastro: o aviso não foi enviado.';
  const status = STATUS_LABEL[demand.status] || demand.status;
  const subject = created
    ? `Recebemos sua solicitação ${demand.demand_number}: ${demand.title}`
    : `Sua solicitação ${demand.demand_number} está: ${status}`;
  const due = demand.due_date ? new Date(demand.due_date).toISOString().slice(0, 10).split('-').reverse().join('/') : null;
  const lines = [
    `Olá, ${demand.customer_name || ''}.`,
    created ? 'Registramos a sua solicitação na Consart.' : 'A situação da sua solicitação mudou.',
    `Solicitação: ${demand.demand_number} - ${demand.title}`,
    `Situação: ${status}`,
    due ? `Prazo combinado: ${due}` : null,
    'Qualquer dúvida, é só responder este e-mail.',
    'Equipe Consart',
  ].filter(Boolean);
  try {
    await sendMailByAccount(
      {
        account_id: Number(process.env.DEFAULT_EMAIL_ACCOUNT_ID || 1),
        to: to.join(', '),
        subject,
        text: lines.join('\n\n'),
        html: lines.map((l) => `<p style="font-family:Arial,sans-serif;font-size:14px;color:#1f2937">${escHtml(l)}</p>`).join(''),
      },
      { pgPool: pool },
    );
    return null;
  } catch (error) {
    console.warn('[implementationConsart] e-mail da demanda não enviado:', error?.message);
    return `A demanda foi salva, mas o e-mail ao cliente não foi enviado (${error?.message || 'erro no envio'}).`;
  }
}

export const listDemands = wrap(async (req, res) => {
  res.json({
    ok: true,
    data: await repo.listDemands({
      status: String(req.query.status || 'OPEN').toUpperCase(),
      customerId: req.query.customer_id,
      projectId: req.query.project_id,
    }),
  });
});

export const getDemand = wrap(async (req, res) => {
  const demand = await repo.getDemand(toId(req.params.id));
  if (!demand) return res.status(404).json({ ok: false, error: 'Demanda não encontrada.' });
  res.json({ ok: true, data: demand, docs: await repo.listDemandDocs(demand.demand_id) });
});

export const createDemand = wrap(async (req, res) => {
  const demand = await repo.createDemand(req.body || {}, userIdOf(req));
  const warning = await notifyCustomer(demand, { created: true });
  res.status(201).json({ ok: true, data: demand, warning });
});

export const updateDemand = wrap(async (req, res) => {
  const { before, after } = await repo.updateDemand(toId(req.params.id), req.body || {}, userIdOf(req));
  const warning = before.status !== after.status ? await notifyCustomer(after) : null;
  res.json({ ok: true, data: after, warning });
});

export const removeDemand = wrap(async (req, res) => {
  await repo.removeDemand(toId(req.params.id), userIdOf(req));
  res.json({ ok: true });
});

export const createDemandDoc = wrap(async (req, res) => {
  const demand = await repo.getDemand(toId(req.params.id));
  if (!demand) return res.status(404).json({ ok: false, error: 'Demanda não encontrada.' });
  const files = Array.isArray(req.files) ? req.files : [];
  if (!files.length) return res.status(400).json({ ok: false, error: 'Escolha o arquivo.' });
  const ids = [];
  for (const f of files) {
    const originalName = fixUploadedFileName(f.originalname);
    const up = await uploadImplementationDoc({ folder: `demanda/${demand.demand_id}`, buffer: f.buffer, originalName });
    ids.push(await repo.insertDoc({
      scope: 'DEMAND', demand_id: demand.demand_id, project_id: demand.project_id, title: originalName, doc_type: 'Anexo',
      object_path: up.objectPath, original_name: originalName, mime_type: up.mimeType, size_bytes: up.sizeBytes,
      uploaded_by: userIdOf(req), uploaded_by_name: userNameOf(req),
    }));
  }
  res.status(201).json({ ok: true, doc_ids: ids });
});

export default {
  catalog, users, contracts,
  listProjects, getProject, createProject, updateProject, removeProject, projectPdf,
  addItem, updateItem, removeItem, saveArea,
  itemDocs, createItemDoc, attachDocFile, downloadDoc, removeDoc,
  listDemands, getDemand, createDemand, updateDemand, removeDemand, createDemandDoc,
};
