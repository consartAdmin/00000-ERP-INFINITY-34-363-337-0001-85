// ╔══════════════════════════════════════════════════════════════════════╗
// ║ menuImplantacao20261221.js — Link "Implantação" no menu              ║
// ║ Configurações (mesmo submenu de Funcionalidades / Módulos do        ║
// ║ Sistema). Roda no boot UMA vez (trava em public."oneTimeJobs").      ║
// ║ Tabela do menu: public."moduleSystem"                                ║
// ║                                                                      ║
// ║ Cria "📥 Implantação" (../implantacao/implantacao.html) logo depois  ║
// ║ de Funcionalidades (sem ela, depois de Módulos do Sistema).          ║
// ║ Acesso (userModules): libera para quem já acessa Funcionalidades ou  ║
// ║ Módulos do Sistema. Se o link já existir, não faz nada.              ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';

const JOB_KEY = 'menu_implantacao_2026_12_21';
const LOCK_ID = 2026122101;
const T = 'public."moduleSystem"';
const LINK = { name: '📥 Implantação', path: '../implantacao/implantacao.html' };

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
    `SELECT id FROM ${T} WHERE path ~* '(^|/)implantacao/implantacao\\.html' LIMIT 1`,
  );
  if (exists.rowCount) return { skipped: 'link já existe', id: Number(exists.rows[0].id) };

  const anchors = await client.query(
    `SELECT id, parent_id, sort_order, path FROM ${T}
      WHERE parent_id IS NOT NULL
        AND (path ~* '(^|/)appFeatures/appFeatures\\.html' OR path ~* '(^|/)moduleSystem/moduleSystem\\.html')
      ORDER BY (path ~* 'appFeatures') DESC, is_active DESC, id ASC`,
  );
  if (!anchors.rowCount) return { skipped: 'Funcionalidades / Módulos do Sistema não encontrados no menu' };
  const anchor = anchors.rows[0];
  const parentId = Number(anchor.parent_id);
  const sortOrder = Number(anchor.sort_order || 0) + 1;
  await client.query(
    `UPDATE ${T} SET sort_order = sort_order + 1, updated_at = now()
      WHERE parent_id = $1 AND sort_order >= $2`,
    [parentId, sortOrder],
  );

  const ins = await client.query(
    `INSERT INTO ${T} (name, path, is_active, menu_type, parent_id, sort_order)
     VALUES ($1, $2, true, 'link', $3, $4) RETURNING id`,
    [LINK.name, LINK.path, parentId, sortOrder],
  );
  const id = Number(ins.rows[0].id);
  const granted = await grantFrom(client, id, anchors.rows.map((r) => Number(r.id)));
  return { id, parent_id: parentId, sort_order: sortOrder, acesso: granted };
}

export async function runMenuImplantacao20261221() {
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

export default runMenuImplantacao20261221;
