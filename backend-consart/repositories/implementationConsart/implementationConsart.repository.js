// ╔══════════════════════════════════════════════════════════════════════╗
// ║ implementationConsart.repository.js — Implantação de Clientes        ║
// ║ Implantações (uma por cliente), checklist de módulos, documentos     ║
// ║ e demandas dos clientes. Tabelas em implementationConsart.schema.js. ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import {
  ensureImplementationTables,
  TB_PROJECTS, TB_ITEMS, TB_DOCS, TB_DEMANDS, TB_CUSTOMERS, TB_CONTRACTS,
} from './implementationConsart.schema.js';
import { flatCatalog, templateKeys, TEMPLATES, CATALOG, AREA_RENAMES, catalogItem } from './implementationConsart.catalog.js';

export const PROJECT_STATUS = ['NAO_INICIADA', 'EM_ANDAMENTO', 'CONCLUIDA', 'CANCELADA'];
export const ITEM_STATUS = ['NAO_INICIADO', 'EM_ANDAMENTO', 'CONCLUIDO', 'NAO_CONTRATADO'];
export const TRAINING_STATUS = ['AGENDADO', 'FEITO', 'NAO_PRECISA'];
export const DEMAND_TYPES = ['MELHORIA', 'CUSTOMIZACAO', 'ERRO', 'DUVIDA'];
export const DEMAND_PRIORITY = ['ALTA', 'MEDIA', 'BAIXA'];
export const DEMAND_STATUS = ['ABERTA', 'EM_ANALISE', 'EM_DESENVOLVIMENTO', 'ENTREGUE', 'RECUSADA'];
export const DEMAND_CHANNELS = ['WHATSAPP', 'TELEFONE', 'EMAIL', 'TREINAMENTO', 'VISITA', 'OUTRO'];
export const DEMAND_BILLING = ['INCLUSO', 'A_PARTE'];

const httpError = (status, message) => Object.assign(new Error(message), { status });

const str = (v, max = 0) => {
  const s = String(v ?? '').trim();
  return max ? s.slice(0, max) : s;
};
const strOrNull = (v, max) => str(v, max) || null;
const intOrNull = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};
const oneOf = (v, list, fallback) => (list.includes(String(v ?? '').toUpperCase()) ? String(v).toUpperCase() : fallback);

/** Aceita YYYY-MM-DD ou DD/MM/AAAA. */
function dateOrNull(v) {
  const s = str(v);
  if (!s) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return null;
}

// Colunas DATE: o pg devolve Date à meia-noite local; vira 'AAAA-MM-DD' sem trocar o dia.
const DATE_COLS = ['start_date', 'due_date', 'training_date'];
const pad = (n) => String(n).padStart(2, '0');
function fixDates(row) {
  if (!row) return row;
  for (const k of [...DATE_COLS, 'completed_at']) {
    const v = row[k];
    if (!(v instanceof Date)) continue;
    // completed_at do projeto é TIMESTAMP: mantém ISO completo
    if (k === 'completed_at' && 'template_code' in row) continue;
    row[k] = `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  }
  return row;
}
const fixAll = (rows) => rows.map(fixDates);

const customerNameSql = `COALESCE(NULLIF(TRIM(c.trade_name), ''), NULLIF(TRIM(c.legal_name), ''), 'Cliente #' || c.customer_id::text)`;

/* ══════════════════════════════════════════════════════════════════════
   Catálogo / apoio
   ══════════════════════════════════════════════════════════════════════ */

export function getCatalog() {
  return {
    areas: CATALOG.map((g) => g.area),
    modules: flatCatalog(),
    templates: Object.entries(TEMPLATES).map(([code, t]) => ({ code, label: t.label, keys: [...templateKeys(code)] })),
  };
}

export async function listUsers() {
  const { rows } = await pool.query(
    `SELECT user_id, name FROM public.users WHERE COALESCE(is_active, true) = true ORDER BY name`
  );
  return rows;
}

export async function listContracts(customerId) {
  const reg = await pool.query(`SELECT to_regclass('public."contractsConsart"') AS t`);
  if (!reg.rows[0]?.t) return [];
  const params = [];
  let where = '';
  if (intOrNull(customerId)) { params.push(intOrNull(customerId)); where = 'WHERE customer_id = $1'; }
  const { rows } = await pool.query(
    `SELECT id, number_year::text || '/' || lpad(number_seq::text, 4, '0') AS number, title, customer_id, status
       FROM ${TB_CONTRACTS} ${where}
      ORDER BY number_year DESC, number_seq DESC LIMIT 200`,
    params,
  );
  return rows;
}

export async function getCustomer(customerId) {
  const { rows } = await pool.query(
    `SELECT c.customer_id, ${customerNameSql} AS customer_name, c.legal_name, c.tax_id, c.email
       FROM ${TB_CUSTOMERS} c WHERE c.customer_id = $1`,
    [customerId],
  );
  return rows[0] || null;
}

/* ══════════════════════════════════════════════════════════════════════
   Implantações
   ══════════════════════════════════════════════════════════════════════ */

const projectSelect = `
  SELECT p.*,
         ${customerNameSql} AS customer_name, c.tax_id AS customer_tax_id, c.email AS customer_email,
         COALESCE(s.total, 0)::int    AS items_total,
         COALESCE(s.done, 0)::int     AS items_done,
         COALESCE(s.doing, 0)::int    AS items_doing,
         COALESCE(s.todo, 0)::int     AS items_todo,
         COALESCE(s.excluded, 0)::int AS items_excluded,
         COALESCE(d.open_demands, 0)::int AS open_demands,
         (p.status NOT IN ('CONCLUIDA', 'CANCELADA') AND p.due_date IS NOT NULL AND p.due_date < CURRENT_DATE) AS is_late
    FROM ${TB_PROJECTS} p
    LEFT JOIN ${TB_CUSTOMERS} c ON c.customer_id = p.customer_id
    LEFT JOIN LATERAL (
      SELECT COUNT(*) FILTER (WHERE status <> 'NAO_CONTRATADO') AS total,
             COUNT(*) FILTER (WHERE status = 'CONCLUIDO')       AS done,
             COUNT(*) FILTER (WHERE status = 'EM_ANDAMENTO')    AS doing,
             COUNT(*) FILTER (WHERE status = 'NAO_INICIADO')    AS todo,
             COUNT(*) FILTER (WHERE status = 'NAO_CONTRATADO')  AS excluded
        FROM ${TB_ITEMS} i WHERE i.project_id = p.project_id AND NOT i.is_removed
    ) s ON true
    LEFT JOIN LATERAL (
      SELECT COUNT(*) AS open_demands FROM ${TB_DEMANDS} dm
       WHERE dm.project_id = p.project_id AND dm.is_active AND dm.status NOT IN ('ENTREGUE', 'RECUSADA')
    ) d ON true`;

export async function listProjects({ status = 'OPEN' } = {}) {
  await ensureImplementationTables();
  await syncAllProjectsOnce();
  const where = ['p.is_active'];
  if (status === 'OPEN') where.push(`p.status NOT IN ('CONCLUIDA', 'CANCELADA')`);
  else if (PROJECT_STATUS.includes(status)) where.push(`p.status = '${status}'`);
  else if (status === 'LATE') where.push(`p.status NOT IN ('CONCLUIDA', 'CANCELADA') AND p.due_date < CURRENT_DATE`);
  const { rows } = await pool.query(`${projectSelect} WHERE ${where.join(' AND ')} ORDER BY p.status = 'CONCLUIDA', p.due_date NULLS LAST, p.project_id DESC`);
  return fixAll(rows);
}

export async function getProject(projectId) {
  await ensureImplementationTables();
  await syncAllProjectsOnce();
  const { rows } = await pool.query(`${projectSelect} WHERE p.project_id = $1 AND p.is_active`, [projectId]);
  return fixDates(rows[0]) || null;
}

function sanitizeProject(body = {}) {
  return {
    customer_id: intOrNull(body.customer_id),
    contract_id: intOrNull(body.contract_id),
    contract_label: strOrNull(body.contract_label, 200),
    template_code: TEMPLATES[body.template_code] ? body.template_code : 'COMPLETO',
    start_date: dateOrNull(body.start_date),
    due_date: dateOrNull(body.due_date),
    responsible_id: intOrNull(body.responsible_id),
    responsible_name: strOrNull(body.responsible_name, 150),
    notes: strOrNull(body.notes),
  };
}

/**
 * Cria a implantação e o checklist.
 * body.module_keys: módulos do catálogo que entram; os outros ficam "Não contratado".
 */
export async function createProject(body = {}, userId = null) {
  await ensureImplementationTables();
  const data = sanitizeProject(body);
  if (!data.customer_id) throw httpError(400, 'Escolha o cliente.');
  if (!(await getCustomer(data.customer_id))) throw httpError(400, 'Cliente não encontrado no cadastro da Consart.');

  const chosen = Array.isArray(body.module_keys) ? new Set(body.module_keys.map(String)) : templateKeys(data.template_code);
  if (!chosen.size) throw httpError(400, 'Marque pelo menos um módulo para o checklist.');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [p] } = await client.query(
      `INSERT INTO ${TB_PROJECTS}
         (customer_id, contract_id, contract_label, template_code, start_date, due_date,
          responsible_id, responsible_name, notes, status, created_by, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'NAO_INICIADA',$10,$10) RETURNING project_id`,
      [data.customer_id, data.contract_id, data.contract_label, data.template_code, data.start_date, data.due_date,
        data.responsible_id, data.responsible_name, data.notes, userId],
    );
    for (const m of flatCatalog()) {
      await client.query(
        `INSERT INTO ${TB_ITEMS} (project_id, module_key, module_name, area, area_order, sort_order, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [p.project_id, m.key, m.name, m.area, m.area_order, m.sort_order, chosen.has(m.key) ? 'NAO_INICIADO' : 'NAO_CONTRATADO'],
      );
    }
    await client.query('COMMIT');
    return getProject(p.project_id);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function updateProject(projectId, body = {}, userId = null) {
  const current = await getProject(projectId);
  if (!current) throw httpError(404, 'Implantação não encontrada.');
  const data = sanitizeProject({ ...current, ...body });
  const status = body.status !== undefined ? oneOf(body.status, PROJECT_STATUS, current.status) : current.status;
  await pool.query(
    `UPDATE ${TB_PROJECTS}
        SET contract_id = $2, contract_label = $3, start_date = $4, due_date = $5,
            responsible_id = $6, responsible_name = $7, notes = $8, status = $9::varchar,
            completed_at = CASE WHEN $9::varchar = 'CONCLUIDA' THEN COALESCE(completed_at, NOW()) ELSE NULL END,
            updated_by = $10, updated_at = NOW()
      WHERE project_id = $1`,
    [projectId, data.contract_id, data.contract_label, data.start_date, data.due_date,
      data.responsible_id, data.responsible_name, data.notes, status, userId],
  );
  return getProject(projectId);
}

export async function removeProject(projectId, userId = null) {
  await ensureImplementationTables();
  const { rowCount } = await pool.query(
    `UPDATE ${TB_PROJECTS} SET is_active = false, updated_by = $2, updated_at = NOW() WHERE project_id = $1 AND is_active`,
    [projectId, userId],
  );
  if (!rowCount) throw httpError(404, 'Implantação não encontrada.');
}

/** Passa de "Não iniciada" para "Em andamento" quando algum módulo anda. */
async function touchProjectStatus(projectId) {
  await pool.query(
    `UPDATE ${TB_PROJECTS} p SET status = 'EM_ANDAMENTO', updated_at = NOW()
      WHERE p.project_id = $1 AND p.status = 'NAO_INICIADA'
        AND EXISTS (SELECT 1 FROM ${TB_ITEMS} i WHERE i.project_id = p.project_id AND i.status IN ('EM_ANDAMENTO', 'CONCLUIDO'))`,
    [projectId],
  );
}


/* ══════════════════════════════════════════════════════════════════════
   Sincronização do catálogo com as implantações abertas
   Itens novos do catálogo entram nas implantações abertas sem mexer no
   que já foi marcado. Item novo: "Não iniciado" se o item pai (parent)
   está contratado (ou, sem pai, se o modelo da implantação inclui o
   item); senão "Não contratado". Nome/área/ordem seguem o catálogo.
   ══════════════════════════════════════════════════════════════════════ */

export async function syncProjectItems(projectId, db = pool) {
  const { rows: [project] } = await db.query(
    `SELECT project_id, template_code, status FROM ${TB_PROJECTS} WHERE project_id = $1 AND is_active`, [projectId]);
  if (!project) return { inserted: 0, updated: 0 };
  const open = !['CONCLUIDA', 'CANCELADA'].includes(project.status);
  const { rows: items } = await db.query(
    `SELECT item_id, module_key, module_name, area, area_order, sort_order, status, is_customized, is_removed
       FROM ${TB_ITEMS} WHERE project_id = $1`, [projectId]);
  const byKey = new Map(items.filter((i) => i.module_key).map((i) => [i.module_key, i]));
  const tplKeys = templateKeys(project.template_code);
  const areaOrder = new Map(CATALOG.map((g, i) => [g.area, i + 1]));
  let inserted = 0;
  let updated = 0;

  for (const m of flatCatalog()) {
    const cur = byKey.get(m.key);
    if (cur) {
      if (cur.is_customized) continue; // o cliente editou nome/área/ordem nesta implantação
      if (cur.module_name !== m.name || cur.area !== m.area || cur.area_order !== m.area_order || cur.sort_order !== m.sort_order) {
        await db.query(
          `UPDATE ${TB_ITEMS} SET module_name = $2, area = $3, area_order = $4, sort_order = $5, updated_at = NOW() WHERE item_id = $1`,
          [cur.item_id, m.name, m.area, m.area_order, m.sort_order]);
        updated += 1;
      }
      continue;
    }
    if (!open) continue;
    const parent = m.parent ? byKey.get(m.parent) : null;
    const contracted = parent ? (parent.status !== 'NAO_CONTRATADO' && !parent.is_removed) : (project.template_code !== 'PERSONALIZADO' && tplKeys.has(m.key));
    const status = contracted ? 'NAO_INICIADO' : 'NAO_CONTRATADO';
    const { rows: [row] } = await db.query(
      `INSERT INTO ${TB_ITEMS} (project_id, module_key, module_name, area, area_order, sort_order, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING item_id, module_key, status`,
      [projectId, m.key, m.name, m.area, m.area_order, m.sort_order, status]);
    byKey.set(m.key, row);
    inserted += 1;
  }

  // Etapas avulsas: acompanham a área renomeada e a ordem nova das áreas.
  for (const i of items.filter((x) => !x.module_key && !x.is_customized)) {
    const area = AREA_RENAMES[i.area] || i.area;
    if (!areaOrder.has(area)) continue; // área criada/renomeada pelo usuário: fica onde está
    const order = areaOrder.get(area);
    if (area !== i.area || order !== i.area_order) {
      await db.query(`UPDATE ${TB_ITEMS} SET area = $2, area_order = $3, updated_at = NOW() WHERE item_id = $1`, [i.item_id, area, order]);
      updated += 1;
    }
  }
  return { inserted, updated };
}

// Uma vez por processo: passa todas as implantações pelo catálogo atual.
let syncAllPromise = null;
export function syncAllProjectsOnce() {
  if (!syncAllPromise) {
    syncAllPromise = (async () => {
      await ensureImplementationTables();
      const { rows } = await pool.query(`SELECT project_id FROM ${TB_PROJECTS} WHERE is_active ORDER BY project_id`);
      let inserted = 0;
      for (const r of rows) inserted += (await syncProjectItems(r.project_id)).inserted;
      if (inserted) console.log(`[implantacao] catálogo sincronizado: ${inserted} itens novos em ${rows.length} implantações`);
    })().catch((error) => {
      syncAllPromise = null;
      console.error('[implantacao] falha ao sincronizar catálogo:', error.message);
    });
  }
  return syncAllPromise;
}

/** Junta o tipo (módulo/parâmetro) e onde fica no ERP, que vêm do catálogo. */
function withCatalogInfo(row) {
  const c = row.module_key ? catalogItem(row.module_key) : null;
  row.item_kind = c ? c.kind : 'ETAPA';
  row.where = c ? c.where : '';
  return row;
}

/* ══════════════════════════════════════════════════════════════════════
   Checklist
   ══════════════════════════════════════════════════════════════════════ */

export async function listItems(projectId) {
  await ensureImplementationTables();
  const { rows } = await pool.query(
    `SELECT i.*,
            COALESCE(docs.list, '[]'::json) AS docs
       FROM ${TB_ITEMS} i
       LEFT JOIN LATERAL (
         SELECT json_agg(json_build_object(
                  'doc_id', d.doc_id, 'scope', d.scope, 'title', d.title, 'status', d.status,
                  'has_file', d.object_path IS NOT NULL) ORDER BY d.scope DESC, d.doc_id) AS list
           FROM ${TB_DOCS} d
          WHERE d.deleted_at IS NULL
            AND ((d.scope = 'CUSTOMER' AND d.item_id = i.item_id)
              OR (d.scope = 'MODULE' AND i.module_key IS NOT NULL AND d.module_key = i.module_key))
       ) docs ON true
      WHERE i.project_id = $1
      ORDER BY i.area_order, i.sort_order, i.item_id`,
    [projectId],
  );
  return fixAll(rows).map(withCatalogInfo);
}

export async function getItem(itemId) {
  await ensureImplementationTables();
  const { rows } = await pool.query(`SELECT * FROM ${TB_ITEMS} WHERE item_id = $1`, [itemId]);
  return fixDates(rows[0]) || null;
}

export async function addItem(projectId, body = {}) {
  const project = await getProject(projectId);
  if (!project) throw httpError(404, 'Implantação não encontrada.');
  const name = str(body.module_name, 200);
  if (!name) throw httpError(400, 'Informe o nome do módulo ou etapa.');
  const area = str(body.area, 120) || 'Outros';
  const { rows: [pos] } = await pool.query(
    `SELECT COALESCE(MIN(area_order), 99) AS area_order, COALESCE(MAX(sort_order), 9900) + 1 AS sort_order
       FROM ${TB_ITEMS} WHERE project_id = $1 AND area = $2`,
    [projectId, area],
  );
  const { rows: [item] } = await pool.query(
    `INSERT INTO ${TB_ITEMS} (project_id, module_key, module_name, area, area_order, sort_order, status)
     VALUES ($1, NULL, $2, $3, $4, $5, 'NAO_INICIADO') RETURNING *`,
    [projectId, name, area, pos.area_order, pos.sort_order],
  );
  return item;
}

export async function updateItem(itemId, body = {}, userId = null) {
  const current = await getItem(itemId);
  if (!current) throw httpError(404, 'Módulo do checklist não encontrado.');
  const status = body.status !== undefined ? oneOf(body.status, ITEM_STATUS, current.status) : current.status;
  let completedAt = body.completed_at !== undefined ? dateOrNull(body.completed_at) : current.completed_at;
  if (status === 'CONCLUIDO' && !completedAt) completedAt = new Date().toISOString().slice(0, 10);
  if (status !== 'CONCLUIDO') completedAt = null;
  const pick = (k, fn) => (body[k] !== undefined ? fn(body[k]) : current[k]);
  const trainingStatus = body.training_status !== undefined
    ? (TRAINING_STATUS.includes(String(body.training_status).toUpperCase()) ? String(body.training_status).toUpperCase() : null)
    : current.training_status;

  const { rows: [item] } = await pool.query(
    `UPDATE ${TB_ITEMS}
        SET status = $2, completed_at = $3, responsible_id = $4, responsible_name = $5,
            training_status = $6, training_date = $7, notes = $8,
            module_name = $9::varchar, updated_by = $10, updated_at = NOW(),
            is_customized = is_customized OR $9::varchar <> module_name,
            is_removed = $11::boolean
      WHERE item_id = $1 RETURNING *`,
    [itemId, status, completedAt,
      pick('responsible_id', intOrNull), pick('responsible_name', (v) => strOrNull(v, 150)),
      trainingStatus, pick('training_date', dateOrNull), pick('notes', (v) => strOrNull(v)),
      body.module_name !== undefined && str(body.module_name, 200) ? str(body.module_name, 200) : current.module_name,
      userId, body.is_removed !== undefined ? body.is_removed === true || body.is_removed === 'true' : current.is_removed],
  );
  await touchProjectStatus(item.project_id);
  return fixDates(item);
}

/**
 * Edita uma área do checklist SÓ nesta implantação (os outros clientes não mudam).
 * body: { area (nome atual), name (nome novo), move: 'up'|'down'|null,
 *         items: [{ item_id, module_name }] na ordem nova, remove: [item_id], add: [nome] }
 * Itens do catálogo retirados ficam is_removed (voltam em Situação > Retirados); etapas avulsas são apagadas.
 */
export async function saveArea(projectId, body = {}, userId = null) {
  const project = await getProject(projectId);
  if (!project) throw httpError(404, 'Implantação não encontrada.');
  const area = str(body.area, 120);
  const name = str(body.name, 120) || area;
  if (!area) throw httpError(400, 'Área não informada.');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: current } = await client.query(
      `SELECT item_id, module_key, area_order FROM ${TB_ITEMS} WHERE project_id = $1 AND area = $2`, [projectId, area]);
    if (!current.length && !(Array.isArray(body.add) && body.add.length)) throw httpError(404, 'Área não encontrada nesta implantação.');
    const ids = new Set(current.map((r) => r.item_id));
    if (name !== area) {
      const { rows: [dup] } = await client.query(
        `SELECT 1 FROM ${TB_ITEMS} WHERE project_id = $1 AND area = $2 LIMIT 1`, [projectId, name]);
      if (dup) throw httpError(409, `Já existe a área "${name}" nesta implantação.`);
    }
    let areaOrder = current.length ? Math.min(...current.map((r) => r.area_order)) : 99;

    // Retirar / excluir
    const remove = (Array.isArray(body.remove) ? body.remove : []).map(Number).filter((id) => ids.has(id));
    for (const id of remove) {
      const row = current.find((r) => r.item_id === id);
      if (row.module_key) await client.query(`UPDATE ${TB_ITEMS} SET is_removed = true, is_customized = true, updated_at = NOW() WHERE item_id = $1`, [id]);
      else await client.query(`DELETE FROM ${TB_ITEMS} WHERE item_id = $1`, [id]);
    }

    // Mover a área para cima/baixo: troca a ordem com a área vizinha.
    if (body.move === 'up' || body.move === 'down') {
      const { rows: areas } = await client.query(
        `SELECT area, MIN(area_order) AS ord FROM ${TB_ITEMS} WHERE project_id = $1 AND NOT is_removed GROUP BY area ORDER BY MIN(area_order), area`, [projectId]);
      const idx = areas.findIndex((a) => a.area === area);
      const other = idx >= 0 ? areas[body.move === 'up' ? idx - 1 : idx + 1] : null;
      if (other) {
        // Renumera todas as áreas 1..n na ordem nova para não haver empate.
        [areas[idx], areas[body.move === 'up' ? idx - 1 : idx + 1]] = [other, areas[idx]];
        for (let k = 0; k < areas.length; k += 1) {
          await client.query(
            `UPDATE ${TB_ITEMS} SET area_order = $3, is_customized = true, updated_at = NOW() WHERE project_id = $1 AND area = $2`,
            [projectId, areas[k].area, k + 1]);
          if (areas[k].area === area) areaOrder = k + 1;
        }
      }
    }

    // Nome, ordem e nome dos itens
    const list = (Array.isArray(body.items) ? body.items : []).filter((it) => ids.has(Number(it.item_id)) && !remove.includes(Number(it.item_id)));
    let seq = areaOrder * 100;
    for (const it of list) {
      seq += 1;
      const itemName = str(it.module_name, 200);
      await client.query(
        `UPDATE ${TB_ITEMS}
            SET area = $2, sort_order = $3,
                module_name = COALESCE(NULLIF($4, ''), module_name),
                is_customized = true, updated_by = $5, updated_at = NOW()
          WHERE item_id = $1`,
        [Number(it.item_id), name, seq, itemName, userId]);
    }
    // Itens que não vieram na lista (ex.: retirados antes) acompanham o nome novo da área.
    if (name !== area) {
      await client.query(
        `UPDATE ${TB_ITEMS} SET area = $3, is_customized = true, updated_at = NOW() WHERE project_id = $1 AND area = $2`,
        [projectId, area, name]);
    }
    // Novos itens (etapas avulsas) no fim da área
    for (const raw of (Array.isArray(body.add) ? body.add : [])) {
      const itemName = str(raw, 200);
      if (!itemName) continue;
      seq += 1;
      await client.query(
        `INSERT INTO ${TB_ITEMS} (project_id, module_key, module_name, area, area_order, sort_order, status, is_customized)
         VALUES ($1, NULL, $2, $3, $4, $5, 'NAO_INICIADO', true)`,
        [projectId, itemName, name, areaOrder, seq]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  return listItems(projectId);
}

export async function removeItem(itemId) {
  const current = await getItem(itemId);
  if (!current) throw httpError(404, 'Módulo do checklist não encontrado.');
  if (current.module_key) {
    // Item do catálogo: só sai desta implantação (dá para voltar em Situação > Retirados).
    await pool.query(`UPDATE ${TB_ITEMS} SET is_removed = true, updated_at = NOW() WHERE item_id = $1`, [itemId]);
    return;
  }
  await pool.query(`DELETE FROM ${TB_ITEMS} WHERE item_id = $1`, [itemId]);
}

/* ══════════════════════════════════════════════════════════════════════
   Documentos
   ══════════════════════════════════════════════════════════════════════ */

const docSelect = `SELECT doc_id, scope, module_key, project_id, item_id, demand_id, title, doc_type, status,
  object_path IS NOT NULL AS has_file, original_name, mime_type, size_bytes, uploaded_by_name, created_at, updated_at
  FROM ${TB_DOCS}`;

/** Documentos de um módulo do checklist: padrão do módulo + do cliente. */
export async function listItemDocs(itemId) {
  const item = await getItem(itemId);
  if (!item) throw httpError(404, 'Módulo do checklist não encontrado.');
  const [std, cli] = await Promise.all([
    item.module_key
      ? pool.query(`${docSelect} WHERE deleted_at IS NULL AND scope = 'MODULE' AND module_key = $1 ORDER BY doc_id`, [item.module_key])
      : { rows: [] },
    pool.query(`${docSelect} WHERE deleted_at IS NULL AND scope = 'CUSTOMER' AND item_id = $1 ORDER BY doc_id`, [itemId]),
  ]);
  return { item, standard: std.rows, customer: cli.rows };
}

export async function listDemandDocs(demandId) {
  const { rows } = await pool.query(`${docSelect} WHERE deleted_at IS NULL AND scope = 'DEMAND' AND demand_id = $1 ORDER BY doc_id`, [demandId]);
  return rows;
}

export async function getDoc(docId) {
  await ensureImplementationTables();
  const { rows } = await pool.query(`SELECT * FROM ${TB_DOCS} WHERE doc_id = $1 AND deleted_at IS NULL`, [docId]);
  return rows[0] || null;
}

/**
 * Cria documento (com ou sem arquivo).
 * Sem arquivo = documento PENDENTE (pedido ao cliente).
 */
export async function insertDoc(data = {}) {
  await ensureImplementationTables();
  const scope = oneOf(data.scope, ['MODULE', 'CUSTOMER', 'DEMAND'], null);
  if (!scope) throw httpError(400, 'Tipo de documento inválido.');
  const title = str(data.title, 200) || str(data.original_name, 200);
  if (!title) throw httpError(400, 'Informe o nome do documento.');
  const hasFile = Boolean(data.object_path);
  const status = scope === 'MODULE' ? 'PADRAO' : (hasFile ? 'RECEBIDO' : 'PENDENTE');
  const { rows: [doc] } = await pool.query(
    `INSERT INTO ${TB_DOCS}
       (scope, module_key, project_id, item_id, demand_id, title, doc_type, status,
        object_path, original_name, mime_type, size_bytes, uploaded_by, uploaded_by_name)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING doc_id`,
    [scope, strOrNull(data.module_key, 60), intOrNull(data.project_id), intOrNull(data.item_id), intOrNull(data.demand_id),
      title, strOrNull(data.doc_type, 60), status, data.object_path || null, strOrNull(data.original_name, 255),
      strOrNull(data.mime_type, 120), data.size_bytes || null, intOrNull(data.uploaded_by), strOrNull(data.uploaded_by_name, 150)],
  );
  return doc.doc_id;
}

/** Anexa o arquivo num documento pendente (vira RECEBIDO). */
export async function attachFileToDoc(docId, file = {}) {
  const { rows: [doc] } = await pool.query(
    `UPDATE ${TB_DOCS}
        SET object_path = $2, original_name = $3, mime_type = $4, size_bytes = $5,
            uploaded_by = $6, uploaded_by_name = $7,
            status = CASE WHEN scope = 'MODULE' THEN 'PADRAO' ELSE 'RECEBIDO' END, updated_at = NOW()
      WHERE doc_id = $1 AND deleted_at IS NULL RETURNING doc_id, object_path`,
    [docId, file.object_path, strOrNull(file.original_name, 255), strOrNull(file.mime_type, 120), file.size_bytes || null,
      intOrNull(file.uploaded_by), strOrNull(file.uploaded_by_name, 150)],
  );
  return doc || null;
}

export async function softDeleteDoc(docId) {
  const { rows } = await pool.query(
    `UPDATE ${TB_DOCS} SET deleted_at = NOW() WHERE doc_id = $1 AND deleted_at IS NULL RETURNING object_path`,
    [docId],
  );
  return rows[0] || null;
}

/* ══════════════════════════════════════════════════════════════════════
   Demandas
   ══════════════════════════════════════════════════════════════════════ */

const demandSelect = `
  SELECT dm.*, 'D-' || lpad(dm.demand_id::text, 4, '0') AS demand_number,
         ${customerNameSql} AS customer_name, c.email AS customer_email,
         (SELECT COUNT(*)::int FROM ${TB_DOCS} d WHERE d.demand_id = dm.demand_id AND d.deleted_at IS NULL) AS attachments_count
    FROM ${TB_DEMANDS} dm
    LEFT JOIN ${TB_CUSTOMERS} c ON c.customer_id = dm.customer_id`;

export async function listDemands({ status = 'OPEN', customerId, projectId } = {}) {
  await ensureImplementationTables();
  const where = ['dm.is_active'];
  const params = [];
  if (status === 'OPEN') where.push(`dm.status NOT IN ('ENTREGUE', 'RECUSADA')`);
  else if (DEMAND_STATUS.includes(status)) { params.push(status); where.push(`dm.status = $${params.length}`); }
  if (intOrNull(customerId)) { params.push(intOrNull(customerId)); where.push(`dm.customer_id = $${params.length}`); }
  if (intOrNull(projectId)) { params.push(intOrNull(projectId)); where.push(`dm.project_id = $${params.length}`); }
  const { rows } = await pool.query(
    `${demandSelect} WHERE ${where.join(' AND ')}
      ORDER BY CASE dm.priority WHEN 'ALTA' THEN 1 WHEN 'MEDIA' THEN 2 ELSE 3 END, dm.due_date NULLS LAST, dm.demand_id DESC`,
    params,
  );
  return fixAll(rows);
}

export async function getDemand(demandId) {
  await ensureImplementationTables();
  const { rows } = await pool.query(`${demandSelect} WHERE dm.demand_id = $1 AND dm.is_active`, [demandId]);
  return fixDates(rows[0]) || null;
}

function sanitizeDemand(body = {}) {
  return {
    customer_id: intOrNull(body.customer_id),
    project_id: intOrNull(body.project_id),
    module_name: strOrNull(body.module_name, 200),
    demand_type: oneOf(body.demand_type, DEMAND_TYPES, 'MELHORIA'),
    priority: oneOf(body.priority, DEMAND_PRIORITY, 'MEDIA'),
    requested_by: strOrNull(body.requested_by, 150),
    channel: DEMAND_CHANNELS.includes(String(body.channel ?? '').toUpperCase()) ? String(body.channel).toUpperCase() : null,
    title: str(body.title, 200),
    description: strOrNull(body.description),
    status: oneOf(body.status, DEMAND_STATUS, 'ABERTA'),
    responsible_id: intOrNull(body.responsible_id),
    responsible_name: strOrNull(body.responsible_name, 150),
    due_date: dateOrNull(body.due_date),
    billing: oneOf(body.billing, DEMAND_BILLING, 'INCLUSO'),
    notify_customer: body.notify_customer === true || body.notify_customer === 'true',
  };
}

/** Implantação aberta mais recente do cliente (liga a demanda sem o usuário escolher). */
async function latestProjectOf(customerId) {
  const { rows } = await pool.query(
    `SELECT project_id FROM ${TB_PROJECTS} WHERE customer_id = $1 AND is_active ORDER BY (status IN ('CONCLUIDA','CANCELADA')), project_id DESC LIMIT 1`,
    [customerId],
  );
  return rows[0]?.project_id || null;
}

export async function createDemand(body = {}, userId = null) {
  await ensureImplementationTables();
  const d = sanitizeDemand(body);
  if (!d.customer_id) throw httpError(400, 'Escolha o cliente da demanda.');
  if (!d.title) throw httpError(400, 'Informe o título da demanda.');
  if (!(await getCustomer(d.customer_id))) throw httpError(400, 'Cliente não encontrado no cadastro da Consart.');
  const projectId = d.project_id || await latestProjectOf(d.customer_id);
  const { rows: [row] } = await pool.query(
    `INSERT INTO ${TB_DEMANDS}
       (customer_id, project_id, module_name, demand_type, priority, requested_by, channel, title, description,
        status, responsible_id, responsible_name, due_date, billing, notify_customer, resolved_at, created_by, updated_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::varchar,$11,$12,$13,$14,$15,
             CASE WHEN $10::varchar IN ('ENTREGUE','RECUSADA') THEN NOW() END, $16, $16)
     RETURNING demand_id`,
    [d.customer_id, projectId, d.module_name, d.demand_type, d.priority, d.requested_by, d.channel, d.title, d.description,
      d.status, d.responsible_id, d.responsible_name, d.due_date, d.billing, d.notify_customer, userId],
  );
  return getDemand(row.demand_id);
}

export async function updateDemand(demandId, body = {}, userId = null) {
  const current = await getDemand(demandId);
  if (!current) throw httpError(404, 'Demanda não encontrada.');
  const d = sanitizeDemand({ ...current, ...body });
  if (!d.customer_id) throw httpError(400, 'Escolha o cliente da demanda.');
  if (!d.title) throw httpError(400, 'Informe o título da demanda.');
  const projectId = d.customer_id === Number(current.customer_id) ? (d.project_id || current.project_id) : await latestProjectOf(d.customer_id);
  await pool.query(
    `UPDATE ${TB_DEMANDS}
        SET customer_id = $2, project_id = $3, module_name = $4, demand_type = $5, priority = $6, requested_by = $7,
            channel = $8, title = $9, description = $10, status = $11::varchar, responsible_id = $12, responsible_name = $13,
            due_date = $14, billing = $15, notify_customer = $16,
            resolved_at = CASE WHEN $11::varchar IN ('ENTREGUE','RECUSADA') THEN COALESCE(resolved_at, NOW()) ELSE NULL END,
            updated_by = $17, updated_at = NOW()
      WHERE demand_id = $1`,
    [demandId, d.customer_id, projectId, d.module_name, d.demand_type, d.priority, d.requested_by, d.channel, d.title,
      d.description, d.status, d.responsible_id, d.responsible_name, d.due_date, d.billing, d.notify_customer, userId],
  );
  return { before: current, after: await getDemand(demandId) };
}

export async function removeDemand(demandId, userId = null) {
  await ensureImplementationTables();
  const { rowCount } = await pool.query(
    `UPDATE ${TB_DEMANDS} SET is_active = false, updated_by = $2, updated_at = NOW() WHERE demand_id = $1 AND is_active`,
    [demandId, userId],
  );
  if (!rowCount) throw httpError(404, 'Demanda não encontrada.');
}

export default {
  getCatalog, listUsers, listContracts, getCustomer,
  listProjects, getProject, createProject, updateProject, removeProject,
  listItems, getItem, addItem, updateItem, removeItem, saveArea, syncProjectItems,
  listItemDocs, listDemandDocs, getDoc, insertDoc, attachFileToDoc, softDeleteDoc,
  listDemands, getDemand, createDemand, updateDemand, removeDemand,
};
