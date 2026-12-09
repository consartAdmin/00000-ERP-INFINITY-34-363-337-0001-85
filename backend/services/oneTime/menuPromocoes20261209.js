// ╔══════════════════════════════════════════════════════════════════════╗
// ║ menuPromocoes20261209.js — Link "Promoções" no menu Vendas           ║
// ║ Roda no boot UMA vez (trava em public."oneTimeJobs")                 ║
// ║ Tabela do menu: public."moduleSystem"                                ║
// ║                                                                      ║
// ║ Cria o link "🏷️ Promoções" (../promotions/promotions.html) na coluna ║
// ║ Operação do dropdown Vendas, logo depois de Orçamentos/Pedidos.      ║
// ║ Sem a coluna Operação, entra direto no dropdown Vendas.              ║
// ║ Acesso (userModules): libera para quem já acessa Orçamentos.         ║
// ║ Se já existir um link para promotions/, não faz nada.                ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';

const JOB_KEY = 'menu_promocoes_2026_12_09';
const LOCK_ID = 2026120901;
const T = 'public."moduleSystem"';
const LINK = { name: '🏷️ Promoções', path: '../promotions/promotions.html' };

async function grantFrom(client, targetId, sourceIds) {
  if (!sourceIds.length) return 0;
  const reg = await client.query(`SELECT to_regclass('public."userModules"') AS t`);
  if (!reg.rows[0]?.t) return 0;
  const { rowCount } = await client.query(
    `INSERT INTO public."userModules" (usuario_id, modulo_id, pode_acessar)
     SELECT DISTINCT um.usuario_id, $1::bigint, true
       FROM public."userModules" um
      WHERE um.modulo_id = ANY($2::bigint[]) AND um.pode_acessar = true
     ON CONFLICT (usuario_id, modulo_id) DO NOTHING`,
    [targetId, sourceIds],
  );
  return rowCount;
}

async function addLink(client) {
  const exists = await client.query(
    `SELECT id FROM ${T} WHERE path ~* '(^|/)promotions/promotions\\.html' LIMIT 1`,
  );
  if (exists.rowCount) return { skipped: 'link já existe', id: Number(exists.rows[0].id) };

  const vendas = await client.query(
    `SELECT id FROM ${T}
      WHERE parent_id IS NULL AND menu_type = 'dropdown'
        AND (lower(coalesce(html_id, '')) = 'vendas' OR name ~* '^\\W*vendas\\W*$')
      ORDER BY is_active DESC, id ASC LIMIT 1`,
  );
  if (!vendas.rowCount) return { skipped: 'dropdown Vendas não encontrado' };
  const vendasId = Number(vendas.rows[0].id);

  const operacao = await client.query(
    `SELECT id FROM ${T}
      WHERE parent_id = $1 AND menu_type = 'submenu' AND name ~* 'opera'
      ORDER BY id LIMIT 1`,
    [vendasId],
  );
  const parentId = operacao.rowCount ? Number(operacao.rows[0].id) : vendasId;

  // Depois de Orçamentos / Pedidos (ou no fim da coluna)
  const siblings = await client.query(
    `SELECT id, path, sort_order FROM ${T} WHERE parent_id = $1 ORDER BY sort_order, id`,
    [parentId],
  );
  const anchor = siblings.rows.filter((r) => /(^|\/)(budgets|orders)\//i.test(r.path || '')).pop();
  let sortOrder;
  if (anchor) {
    sortOrder = Number(anchor.sort_order) + 1;
    await client.query(
      `UPDATE ${T} SET sort_order = sort_order + 1, updated_at = now()
        WHERE parent_id = $1 AND sort_order >= $2`,
      [parentId, sortOrder],
    );
  } else {
    sortOrder = siblings.rows.reduce((m, r) => Math.max(m, Number(r.sort_order) || 0), 0) + 10;
  }

  const ins = await client.query(
    `INSERT INTO ${T} (name, path, is_active, menu_type, parent_id, sort_order)
     VALUES ($1, $2, true, 'link', $3, $4) RETURNING id`,
    [LINK.name, LINK.path, parentId, sortOrder],
  );
  const id = Number(ins.rows[0].id);

  const budgets = await client.query(
    `SELECT id FROM ${T} WHERE path ~* '(^|/)budgets/budgets\\.html'`,
  );
  const granted = await grantFrom(client, id, budgets.rows.map((r) => Number(r.id)));
  return { id, parent_id: parentId, sort_order: sortOrder, acesso: granted };
}

export async function runMenuPromocoes20261209() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [LOCK_ID]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS public."oneTimeJobs" (
        job_key text PRIMARY KEY,
        ran_at timestamp without time zone NOT NULL DEFAULT now(),
        result jsonb NULL
      );
    `);
    const done = await client.query('SELECT 1 FROM public."oneTimeJobs" WHERE job_key = $1', [JOB_KEY]);
    if (done.rowCount) {
      await client.query('COMMIT');
      return { skipped: true, reason: 'já executado' };
    }
    const reg = await client.query(`SELECT to_regclass('public."moduleSystem"') AS t`);
    if (!reg.rows[0]?.t) {
      await client.query('ROLLBACK');
      return { skipped: true, reason: 'tabela moduleSystem não existe' };
    }

    const result = await addLink(client);
    await client.query(
      'INSERT INTO public."oneTimeJobs" (job_key, result) VALUES ($1, $2::jsonb)',
      [JOB_KEY, JSON.stringify(result)],
    );
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export default runMenuPromocoes20261209;
