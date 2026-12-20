// ╔══════════════════════════════════════════════════════════════════════╗
// ║ menuTiposDocumento20261220.js — Link "Tipos de Documento" no menu    ║
// ║ Financeiro. Roda no boot UMA vez (trava em public."oneTimeJobs")     ║
// ║ Tabela do menu: public."moduleSystem"                                ║
// ║                                                                      ║
// ║ Cria "🧾 Tipos de Documento" (../cashDocumentTypes/                  ║
// ║ cashDocumentTypes.html) no dropdown Financeiro, logo depois de       ║
// ║ Formas de Pagamento (sem ele, no fim do dropdown).                   ║
// ║ Acesso (userModules): libera para quem já acessa Contas a Pagar.     ║
// ║ Se já existir um link para cashDocumentTypes/, não faz nada.         ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';

const JOB_KEY = 'menu_tipos_documento_2026_12_20';
const LOCK_ID = 2026122001;
const T = 'public."moduleSystem"';
const LINK = { name: '🧾 Tipos de Documento', path: '../cashDocumentTypes/cashDocumentTypes.html' };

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
    `SELECT id FROM ${T} WHERE path ~* '(^|/)cashDocumentTypes/cashDocumentTypes\\.html' LIMIT 1`,
  );
  if (exists.rowCount) return { skipped: 'link já existe', id: Number(exists.rows[0].id) };

  const fin = await client.query(
    `SELECT id FROM ${T}
      WHERE parent_id IS NULL AND menu_type = 'dropdown'
        AND (lower(coalesce(html_id, '')) = 'financeiro' OR name ~* 'financeiro')
      ORDER BY is_active DESC, id ASC LIMIT 1`,
  );
  if (!fin.rowCount) return { skipped: 'dropdown Financeiro não encontrado' };
  const parentId = Number(fin.rows[0].id);

  // Depois de Formas de Pagamento (ou no fim do dropdown)
  const siblings = await client.query(
    `SELECT id, path, sort_order FROM ${T} WHERE parent_id = $1 ORDER BY sort_order, id`,
    [parentId],
  );
  const anchor = siblings.rows.filter((r) => /(^|\/)paymentMethods\//i.test(r.path || '')).pop();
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

  const payable = await client.query(
    `SELECT id FROM ${T} WHERE path ~* '(^|/)accountsPayable/accountsPayable\\.html'`,
  );
  const granted = await grantFrom(client, id, payable.rows.map((r) => Number(r.id)));
  return { id, parent_id: parentId, sort_order: sortOrder, acesso: granted };
}

export async function runMenuTiposDocumento20261220() {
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

export default runMenuTiposDocumento20261220;
