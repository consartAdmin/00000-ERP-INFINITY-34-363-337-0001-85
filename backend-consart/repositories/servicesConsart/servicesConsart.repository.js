// ╔════════════════════════════════════════════════════════════════════╗
// ║ servicesConsart.repository.js — Cadastro de serviços (CONSART ERP) ║
// ║ Tabela: public."servicesConsart" (criada no primeiro uso)          ║
// ║ • Usado pelas Propostas de Serviços (modal "Buscar Serviço").      ║
// ║ • Código único; sem código informado, gera S0001, S0002...         ║
// ║ • Categorias e subcategorias cadastradas em                        ║
// ║   public."servicesConsartCategories" (parent_id = categoria pai).  ║
// ║   O serviço guarda o nome (category / subcategory).                ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';

export const TB = 'public."servicesConsart"';
export const TB_CAT = 'public."servicesConsartCategories"';

let ready = null;

export function ensureServicesConsartTable() {
  if (!ready) {
    ready = pool.query(`
      CREATE TABLE IF NOT EXISTS ${TB} (
        id            BIGSERIAL PRIMARY KEY,
        code          VARCHAR(30) NOT NULL,
        description   VARCHAR(500) NOT NULL,
        unit          VARCHAR(10) NOT NULL DEFAULT 'SV',
        price         NUMERIC(14,4) NOT NULL DEFAULT 0,
        service_code  VARCHAR(20),
        category      VARCHAR(100),
        details       TEXT,
        active        BOOLEAN NOT NULL DEFAULT TRUE,
        created_at    TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at    TIMESTAMP NOT NULL DEFAULT NOW(),
        CONSTRAINT "servicesConsart_code_uk" UNIQUE (code)
      );
      CREATE INDEX IF NOT EXISTS "servicesConsart_description_idx" ON ${TB} (lower(description));
      ALTER TABLE ${TB} ADD COLUMN IF NOT EXISTS subcategory VARCHAR(100);

      CREATE TABLE IF NOT EXISTS ${TB_CAT} (
        id          BIGSERIAL PRIMARY KEY,
        name        VARCHAR(100) NOT NULL,
        parent_id   BIGINT REFERENCES ${TB_CAT} (id) ON DELETE CASCADE,
        active      BOOLEAN NOT NULL DEFAULT TRUE,
        created_at  TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS "servicesConsartCategories_name_uk"
        ON ${TB_CAT} (COALESCE(parent_id, 0), lower(name));

      -- Categorias já digitadas nos serviços viram cadastro
      INSERT INTO ${TB_CAT} (name)
      SELECT DISTINCT ON (lower(trim(category))) trim(category)
        FROM ${TB}
       WHERE trim(COALESCE(category, '')) <> ''
       ORDER BY lower(trim(category)), trim(category)
      ON CONFLICT DO NOTHING;
    `).catch((error) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}

// ─────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────

function text(value, max) {
  const s = String(value ?? '').trim();
  if (!s) return null;
  return max ? s.slice(0, max) : s;
}

function num(value, fallback = 0) {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  let s = String(value).trim().replace(/[^\d,.-]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : fallback;
}

function positiveId(value) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function bool(value, fallback = true) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  return !['false', '0', 'nao', 'não', 'n', 'inativo'].includes(String(value).trim().toLowerCase());
}

function validationError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function prepare(body = {}) {
  const description = text(body.description, 500);
  if (!description) throw validationError('Informe a descrição do serviço.');

  const price = num(body.price, 0);
  if (price < 0) throw validationError('O preço não pode ser negativo.');

  return {
    code: text(body.code, 30)?.toUpperCase() || null,
    description,
    unit: (text(body.unit, 10) || 'SV').toUpperCase(),
    price,
    service_code: text(body.service_code, 20),
    category: text(body.category, 100),
    subcategory: text(body.category, 100) ? text(body.subcategory, 100) : null,
    details: text(body.details),
    active: bool(body.active, true),
  };
}

function translateDbError(error) {
  if (error?.code === '23505') return validationError('Já existe um serviço com esse código.', 409);
  return error;
}

// ─────────────────────────────────────────────────────────────────────
// Consultas
// ─────────────────────────────────────────────────────────────────────

// Colunas que a tela pode ordenar (nome no front → expressão SQL)
const SORT_COLUMNS = Object.freeze({
  code: 's.code',
  description: 'lower(s.description)',
  unit: 's.unit',
  service_code: 's.service_code',
  category: ['lower(s.category)', 'lower(s.subcategory)'],
  price: 's.price',
  active: 's.active',
});

export async function list({ q, active, category, sort, dir, page = 1, limit = 50 } = {}) {
  await ensureServicesConsartTable();

  const params = [];
  const where = [];

  const search = text(q);
  if (search) {
    params.push(`%${search}%`);
    const i = params.length;
    where.push(`(s.code ILIKE $${i} OR s.description ILIKE $${i} OR s.service_code ILIKE $${i}
                 OR s.category ILIKE $${i} OR s.subcategory ILIKE $${i} OR s.details ILIKE $${i})`);
  }

  const act = String(active ?? '').trim().toLowerCase();
  if (act === 'true' || act === 'false') {
    params.push(act === 'true');
    where.push(`s.active = $${params.length}`);
  }

  const cat = text(category);
  if (cat) {
    params.push(cat);
    where.push(`s.category = $${params.length}`);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const { rows: [{ count }] } = await pool.query(
    `SELECT COUNT(*)::int AS count FROM ${TB} s ${whereSql}`,
    params
  );

  const pageSize = Math.min(Math.max(Math.trunc(num(limit, 50)), 1), 500);
  const pageNumber = Math.max(Math.trunc(num(page, 1)), 1);

  const sortExpr = SORT_COLUMNS[String(sort || '').trim()];
  const direction = String(dir || '').trim().toLowerCase() === 'desc' ? 'DESC' : 'ASC';
  const orderSql = sortExpr
    ? `${[].concat(sortExpr).map((c) => `${c} ${direction} NULLS LAST`).join(', ')}, s.id ASC`
    : 's.active DESC, s.description ASC, s.id ASC';

  const { rows } = await pool.query(
    `SELECT s.* FROM ${TB} s ${whereSql}
      ORDER BY ${orderSql}
      LIMIT ${pageSize} OFFSET ${(pageNumber - 1) * pageSize}`,
    params
  );

  return { rows, count, page: pageNumber, pages: Math.max(1, Math.ceil(count / pageSize)) };
}

export async function listCategories() {
  await ensureServicesConsartTable();
  const { rows } = await pool.query(
    `SELECT DISTINCT category FROM ${TB} WHERE category IS NOT NULL AND category <> '' ORDER BY category`
  );
  return rows.map((r) => r.category);
}

/**
 * Categorias cadastradas com as subcategorias:
 * [{ id, name, subcategories: [{ id, name }] }]
 */
export async function listCategoryTree() {
  await ensureServicesConsartTable();
  const { rows } = await pool.query(
    `SELECT id, name, parent_id FROM ${TB_CAT} WHERE active ORDER BY lower(name)`
  );
  const tree = rows
    .filter((r) => !r.parent_id)
    .map((r) => ({ id: Number(r.id), name: r.name, subcategories: [] }));
  const byId = new Map(tree.map((c) => [c.id, c]));
  rows.filter((r) => r.parent_id).forEach((r) => {
    byId.get(Number(r.parent_id))?.subcategories.push({ id: Number(r.id), name: r.name });
  });
  return tree;
}

/** Cadastra categoria (sem parent_id) ou subcategoria (com parent_id). */
export async function createCategory(body = {}) {
  await ensureServicesConsartTable();
  const name = text(body.name, 100);
  const parentId = body.parent_id ? positiveId(body.parent_id) : null;
  if (body.parent_id && !parentId) throw validationError('Categoria inválida.');
  if (!name) throw validationError(parentId ? 'Informe o nome da subcategoria.' : 'Informe o nome da categoria.');

  if (parentId) {
    const { rows: [parent] } = await pool.query(
      `SELECT id FROM ${TB_CAT} WHERE id = $1 AND parent_id IS NULL AND active`, [parentId]
    );
    if (!parent) throw validationError('Categoria não encontrada.', 404);
  }

  const { rows: [existing] } = await pool.query(
    `SELECT id, active FROM ${TB_CAT}
      WHERE COALESCE(parent_id, 0) = COALESCE($1::bigint, 0) AND lower(name) = lower($2)`,
    [parentId, name]
  );
  if (existing?.active) {
    throw validationError(parentId ? 'Essa subcategoria já existe nesta categoria.' : 'Essa categoria já existe.', 409);
  }
  if (existing) {
    const { rows: [row] } = await pool.query(
      `UPDATE ${TB_CAT} SET active = TRUE WHERE id = $1 RETURNING id, name, parent_id`, [existing.id]
    );
    return row;
  }

  const { rows: [row] } = await pool.query(
    `INSERT INTO ${TB_CAT} (name, parent_id) VALUES ($1, $2) RETURNING id, name, parent_id`,
    [name, parentId]
  );
  return row;
}

export async function getById(id) {
  await ensureServicesConsartTable();
  const serviceId = positiveId(id);
  if (!serviceId) return null;
  const { rows: [row] } = await pool.query(`SELECT * FROM ${TB} WHERE id = $1`, [serviceId]);
  return row || null;
}

// ─────────────────────────────────────────────────────────────────────
// Escrita
// ─────────────────────────────────────────────────────────────────────

export async function create(body = {}) {
  await ensureServicesConsartTable();
  const data = prepare(body);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    let { code } = data;
    if (!code) {
      // Próximo S0001, S0002... sem repetir com dois cadastros ao mesmo tempo
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('servicesConsart.code'))`);
      const { rows: [{ next }] } = await client.query(
        `SELECT COALESCE(MAX(substring(code FROM '^S(\\d+)$')::int), 0) + 1 AS next FROM ${TB}`
      );
      code = `S${String(next).padStart(4, '0')}`;
    }

    const { rows: [row] } = await client.query(
      `INSERT INTO ${TB} (code, description, unit, price, service_code, category, subcategory, details, active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [code, data.description, data.unit, data.price, data.service_code, data.category, data.subcategory,
        data.details, data.active]
    );

    await client.query('COMMIT');
    return row;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw translateDbError(error);
  } finally {
    client.release();
  }
}

export async function update(id, body = {}) {
  await ensureServicesConsartTable();
  const serviceId = positiveId(id);
  if (!serviceId) return null;

  const data = prepare(body);
  try {
    const { rows: [row] } = await pool.query(
      `UPDATE ${TB} SET
          code         = COALESCE($2, code),
          description  = $3,
          unit         = $4,
          price        = $5,
          service_code = $6,
          category     = $7,
          details      = $8,
          active       = $9,
          subcategory  = $10,
          updated_at   = NOW()
        WHERE id = $1
        RETURNING *`,
      [serviceId, data.code, data.description, data.unit, data.price, data.service_code,
        data.category, data.details, data.active, data.subcategory]
    );
    return row || null;
  } catch (error) {
    throw translateDbError(error);
  }
}

/** Exclui de vez. As propostas guardam cópia do código/descrição, então não quebram. */
export async function remove(id) {
  await ensureServicesConsartTable();
  const serviceId = positiveId(id);
  if (!serviceId) return false;
  const { rowCount } = await pool.query(`DELETE FROM ${TB} WHERE id = $1`, [serviceId]);
  return rowCount > 0;
}
