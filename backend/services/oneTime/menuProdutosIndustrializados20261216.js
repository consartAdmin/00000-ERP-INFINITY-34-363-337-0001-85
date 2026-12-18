// ╔══════════════════════════════════════════════════════════════════════╗
// ║ menuProdutosIndustrializados20261216.js                              ║
// ║ Põe "🏭 Produtos Industrializados" no menu Gestão ERP > Produtos.    ║
// ║ Roda no boot UMA vez (trava em public."oneTimeJobs").               ║
// ║ Acesso: liberado para quem já acessa a Lista de Produtos            ║
// ║ (products.html). Depois o item é editado na "Criação de Módulos".   ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';

const JOB_KEY = 'menu_produtos_industrializados_2026_12_16';
const LOCK_ID = 2026121601;
const T = 'public."moduleSystem"';
const PATH = '../productsComposition/productsComposition.html';
const NAME = '🏭 Produtos Industrializados';

function arquivoDoPath(path) {
  const limpo = String(path || '').trim().split(/[?#]/)[0];
  return (limpo.split('/').filter(Boolean).pop() || '').toLowerCase();
}

async function adicionar(client) {
  const { rows: links } = await client.query(
    `SELECT id, name, path, parent_id, is_active FROM ${T} WHERE menu_type = 'link' ORDER BY id`,
  );

  const ja = links.find((r) => arquivoDoPath(r.path) === 'productscomposition.html');
  if (ja) {
    if (!ja.is_active) await client.query(`UPDATE ${T} SET is_active = true, updated_at = now() WHERE id = $1`, [ja.id]);
    return { ja_existia: Number(ja.id) };
  }

  // Submenu Produtos: o pai da "Lista de Produtos"; senão submenu "Produtos" dentro de Gestão ERP
  const lista = links.find((r) => arquivoDoPath(r.path) === 'products.html' && r.parent_id != null);
  let parentId = lista ? Number(lista.parent_id) : null;

  if (!parentId) {
    const { rows } = await client.query(
      `SELECT s.id
         FROM ${T} s
         JOIN ${T} d ON d.id = s.parent_id
        WHERE s.menu_type = 'submenu' AND s.name ~* 'produtos'
          AND (lower(coalesce(d.html_id, '')) = 'gestao-erp' OR d.name ~* 'gest[aã]o\\s+erp')
        ORDER BY s.is_active DESC, s.id LIMIT 1`,
    );
    parentId = rows[0] ? Number(rows[0].id) : null;
  }
  if (!parentId) return { skipped: 'submenu Produtos não encontrado' };

  const { rows: ord } = await client.query(
    `SELECT COALESCE(MAX(sort_order), 0) + 10 AS next FROM ${T} WHERE parent_id = $1`,
    [parentId],
  );

  const ins = await client.query(
    `INSERT INTO ${T} (name, path, is_active, menu_type, parent_id, sort_order)
     VALUES ($1, $2, true, 'link', $3, $4) RETURNING id`,
    [NAME, PATH, parentId, Number(ord[0].next)],
  );
  const id = Number(ins.rows[0].id);

  let acessos = 0;
  const reg = await client.query(`SELECT to_regclass('public."userModules"') AS t`);
  if (reg.rows[0]?.t) {
    const fontes = links.filter((r) => arquivoDoPath(r.path) === 'products.html').map((r) => Number(r.id));
    if (fontes.length) {
      const g = await client.query(
        `INSERT INTO public."userModules" (usuario_id, modulo_id, pode_acessar)
         SELECT DISTINCT um.usuario_id, $1::bigint, true
           FROM public."userModules" um
          WHERE um.modulo_id = ANY($2::bigint[]) AND um.pode_acessar = true
         ON CONFLICT (usuario_id, modulo_id) DO NOTHING`,
        [id, fontes],
      );
      acessos = g.rowCount;
    }
  }

  return { criado: id, parent_id: parentId, acessos };
}

export async function runMenuProdutosIndustrializados20261216() {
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

    const result = await adicionar(client);
    if (!result.skipped) {
      await client.query(
        'INSERT INTO public."oneTimeJobs" (job_key, result) VALUES ($1, $2::jsonb)',
        [JOB_KEY, JSON.stringify(result)],
      );
    }
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
