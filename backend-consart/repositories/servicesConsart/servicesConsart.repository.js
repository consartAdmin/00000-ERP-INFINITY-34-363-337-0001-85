// ╔════════════════════════════════════════════════════════════════════╗
// ║ servicesConsart.repository.js — Cadastro de serviços (CONSART ERP) ║
// ║ Tabela: public."servicesConsart" (criada no primeiro uso)          ║
// ║ • Usado pelas Propostas de Serviços (modal "Buscar Serviço").      ║
// ║ • Código único; sem código informado, gera S0001, S0002...         ║
// ║ • Categorias e subcategorias cadastradas em                        ║
// ║   public."servicesConsartCategories" (parent_id = categoria pai).  ║
// ║   O serviço guarda o nome (category / subcategory).                ║
// ║ • Planos (Starter, Flow, Core...) em public."servicesConsartPlans";║
// ║   o serviço guarda o nome em plan. Logo do plano em logo (data URL ║
// ║   PNG/JPEG/WEBP pequena, reduzida no navegador antes de enviar).   ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';

export const TB = 'public."servicesConsart"';
export const TB_CAT = 'public."servicesConsartCategories"';
export const TB_PLAN = 'public."servicesConsartPlans"';

// Planos já cadastrados na primeira vez (ordem do site)
const DEFAULT_PLANS = ['Starter', 'Flow', 'Core', 'Edge', 'Infinity', 'Enterprise'];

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
      ALTER TABLE ${TB} ADD COLUMN IF NOT EXISTS plan VARCHAR(100);

      CREATE TABLE IF NOT EXISTS ${TB_PLAN} (
        id          BIGSERIAL PRIMARY KEY,
        name        VARCHAR(100) NOT NULL,
        sort_order  INTEGER NOT NULL DEFAULT 0,
        active      BOOLEAN NOT NULL DEFAULT TRUE,
        created_at  TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS "servicesConsartPlans_name_uk" ON ${TB_PLAN} (lower(name));
      ALTER TABLE ${TB_PLAN} ADD COLUMN IF NOT EXISTS logo TEXT;

      -- Planos padrão só quando a tabela está vazia
      INSERT INTO ${TB_PLAN} (name, sort_order)
      SELECT p.name, p.ord
        FROM unnest(ARRAY[${DEFAULT_PLANS.map((n) => `'${n}'`).join(', ')}]::text[]) WITH ORDINALITY AS p(name, ord)
       WHERE NOT EXISTS (SELECT 1 FROM ${TB_PLAN})
      ON CONFLICT DO NOTHING;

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
    plan: text(body.plan, 100),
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
  plan: 'lower(s.plan)',
  price: 's.price',
  active: 's.active',
});

export async function list({ q, active, category, plan, sort, dir, page = 1, limit = 50 } = {}) {
  await ensureServicesConsartTable();

  const params = [];
  const where = [];

  const search = text(q);
  if (search) {
    params.push(`%${search}%`);
    const i = params.length;
    where.push(`(s.code ILIKE $${i} OR s.description ILIKE $${i} OR s.service_code ILIKE $${i}
                 OR s.category ILIKE $${i} OR s.subcategory ILIKE $${i} OR s.plan ILIKE $${i}
                 OR s.details ILIKE $${i})`);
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

  // Plano: nome do plano, ou "__none__" = serviços sem plano
  const pl = text(plan);
  if (pl === '__none__') {
    where.push(`COALESCE(trim(s.plan), '') = ''`);
  } else if (pl) {
    params.push(pl);
    where.push(`lower(s.plan) = lower($${params.length})`);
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

// Logo do plano: data URL de imagem (o navegador já reduz para no máx. 256px)
const LOGO_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const LOGO_MAX_CHARS = 700_000; // ~500 KB

function planLogo(value) {
  const logo = String(value ?? '').trim();
  if (!logo) return null;
  if (logo.length > LOGO_MAX_CHARS) throw validationError('A logo é muito grande. Use uma imagem menor.', 413);
  if (!LOGO_RE.test(logo)) throw validationError('Logo inválida. Use PNG, JPG ou WEBP.', 415);
  return logo;
}

const planRow = (r) => (r ? { id: Number(r.id), name: r.name, logo: r.logo || null } : null);

/** Planos cadastrados: [{ id, name, logo }] na ordem do cadastro. */
export async function listPlans() {
  await ensureServicesConsartTable();
  const { rows } = await pool.query(
    `SELECT id, name, logo FROM ${TB_PLAN} WHERE active ORDER BY sort_order, lower(name)`
  );
  return rows.map(planRow);
}

/** Altera nome e/ou logo do plano. O nome novo também vai para os serviços do plano. */
export async function updatePlan(id, body = {}) {
  await ensureServicesConsartTable();
  const planId = positiveId(id);
  if (!planId) return null;
  const name = text(body.name, 100);
  if (!name) throw validationError('Informe o nome do plano.');
  const logo = planLogo(body.logo);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [old] } = await client.query(`SELECT name FROM ${TB_PLAN} WHERE id = $1 FOR UPDATE`, [planId]);
    if (!old) {
      await client.query('ROLLBACK');
      return null;
    }
    const { rows: [row] } = await client.query(
      `UPDATE ${TB_PLAN} SET name = $2, logo = $3 WHERE id = $1 RETURNING id, name, logo`,
      [planId, name, logo]
    );
    if (old.name !== name) {
      await client.query(`UPDATE ${TB} SET plan = $2, updated_at = NOW() WHERE lower(plan) = lower($1)`, [old.name, name]);
    }
    await client.query('COMMIT');
    return planRow(row);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error?.code === '23505') throw validationError('Já existe um plano com esse nome.', 409);
    throw error;
  } finally {
    client.release();
  }
}

/** Cadastra um plano (vai para o fim da lista). */
export async function createPlan(body = {}) {
  await ensureServicesConsartTable();
  const name = text(body.name, 100);
  if (!name) throw validationError('Informe o nome do plano.');
  const logo = planLogo(body.logo);

  const { rows: [existing] } = await pool.query(
    `SELECT id, active FROM ${TB_PLAN} WHERE lower(name) = lower($1)`, [name]
  );
  if (existing?.active) throw validationError('Esse plano já existe.', 409);
  if (existing) {
    const { rows: [row] } = await pool.query(
      `UPDATE ${TB_PLAN} SET active = TRUE, logo = COALESCE($2, logo) WHERE id = $1 RETURNING id, name, logo`,
      [existing.id, logo]
    );
    return planRow(row);
  }

  const { rows: [row] } = await pool.query(
    `INSERT INTO ${TB_PLAN} (name, logo, sort_order)
     VALUES ($1, $2, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM ${TB_PLAN}))
     RETURNING id, name, logo`,
    [name, logo]
  );
  return planRow(row);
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
      `INSERT INTO ${TB} (code, description, unit, price, service_code, category, subcategory, details, active, plan)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [code, data.description, data.unit, data.price, data.service_code, data.category, data.subcategory,
        data.details, data.active, data.plan]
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
          plan         = $11,
          updated_at   = NOW()
        WHERE id = $1
        RETURNING *`,
      [serviceId, data.code, data.description, data.unit, data.price, data.service_code,
        data.category, data.details, data.active, data.subcategory, data.plan]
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
