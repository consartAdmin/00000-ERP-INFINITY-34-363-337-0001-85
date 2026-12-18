// ╔══════════════════════════════════════════════════════════════════════╗
// ║ menuCompras20261218.js                                               ║
// ║ Põe "🧾 Cotações de Compra" e "🛒 Ordens de Compra" no menu          ║
// ║ Gestão ERP > Compras / Parceiros (ao lado de Fornecedores).          ║
// ║ Roda no boot UMA vez (trava em public."oneTimeJobs").                ║
// ║ Acesso: liberado para quem já acessa Fornecedores (suppliers.html).  ║
// ║ A antiga "Ordem de Compra" de fabricantes (manufacturesOrders)       ║
// ║ continua como está (desativada no menu).                             ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';

const JOB_KEY = 'menu_compras_cotacoes_2026_12_18';
const LOCK_ID = 2026121804;
const T = 'public."moduleSystem"';
const LINKS = [
  { name: '🧾 Cotações de Compra', path: '../purchaseQuotations/purchaseQuotations.html', file: 'purchasequotations.html' },
  { name: '🛒 Ordens de Compra', path: '../purchaseOrders/purchaseOrders.html', file: 'purchaseorders.html' },
];

function arquivoDoPath(path) {
  const limpo = String(path || '').trim().split(/[?#]/)[0];
  return (limpo.split('/').filter(Boolean).pop() || '').toLowerCase();
}

async function adicionar(client) {
  const { rows: links } = await client.query(
    `SELECT id, name, path, parent_id, is_active FROM ${T} WHERE menu_type = 'link' ORDER BY id`,
  );

  // Pai: o submenu onde está "Fornecedores"; senão "Compras / Parceiros" dentro de Gestão ERP
  const fornecedores = links.find((r) => arquivoDoPath(r.path) === 'suppliers.html' && r.parent_id != null);
  let parentId = fornecedores ? Number(fornecedores.parent_id) : null;
  if (!parentId) {
    const { rows } = await client.query(
      `SELECT s.id
         FROM ${T} s
         JOIN ${T} d ON d.id = s.parent_id
        WHERE s.menu_type = 'submenu' AND s.name ~* 'compras'
          AND (lower(coalesce(d.html_id, '')) = 'gestao-erp' OR d.name ~* 'gest[aã]o\\s+erp')
        ORDER BY s.is_active DESC, s.id LIMIT 1`,
    );
    parentId = rows[0] ? Number(rows[0].id) : null;
  }
  if (!parentId) return { skipped: 'submenu Compras / Parceiros não encontrado' };

  const fontes = links.filter((r) => arquivoDoPath(r.path) === 'suppliers.html').map((r) => Number(r.id));
  const reg = await client.query(`SELECT to_regclass('public."userModules"') AS t`);
  const result = { parent_id: parentId, criados: [], ja_existiam: [], acessos: 0 };

  // Cotações e Ordens ficam no topo da coluna, antes de Fornecedores
  let sort = 1;
  for (const link of LINKS) {
    const ja = links.find((r) => arquivoDoPath(r.path) === link.file);
    if (ja) {
      if (!ja.is_active) await client.query(`UPDATE ${T} SET is_active = true, updated_at = now() WHERE id = $1`, [ja.id]);
      result.ja_existiam.push(Number(ja.id));
      sort += 1;
      continue;
    }
    const ins = await client.query(
      `INSERT INTO ${T} (name, path, is_active, menu_type, parent_id, sort_order)
       VALUES ($1, $2, true, 'link', $3, $4) RETURNING id`,
      [link.name, link.path, parentId, sort],
    );
    sort += 1;
    const id = Number(ins.rows[0].id);
    result.criados.push(id);

    if (reg.rows[0]?.t && fontes.length) {
      const g = await client.query(
        `INSERT INTO public."userModules" (usuario_id, modulo_id, pode_acessar)
         SELECT DISTINCT um.usuario_id, $1::bigint, true
           FROM public."userModules" um
          WHERE um.modulo_id = ANY($2::bigint[]) AND um.pode_acessar = true
         ON CONFLICT (usuario_id, modulo_id) DO NOTHING`,
        [id, fontes],
      );
      result.acessos += g.rowCount;
    }
  }

  // empurra os demais itens da coluna para depois dos dois novos
  await client.query(
    `UPDATE ${T} SET sort_order = sort_order + 10, updated_at = now()
      WHERE parent_id = $1 AND NOT (id = ANY($2::bigint[]))
        AND lower(split_part(path, '/', -1)) NOT IN ('purchasequotations.html', 'purchaseorders.html')`,
    [parentId, [...result.criados, ...result.ja_existiam]],
  );
  return result;
}

export async function runMenuCompras20261218() {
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
