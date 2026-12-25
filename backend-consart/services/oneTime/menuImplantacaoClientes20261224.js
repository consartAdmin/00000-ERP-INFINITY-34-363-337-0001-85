// ╔══════════════════════════════════════════════════════════════════════╗
// ║ menuImplantacaoClientes20261224.js — Link no menu da Consart ERP     ║
// ║ Cria "🚀 Implantação de Clientes"                                     ║
// ║ (../implementationConsart/implementationConsart.html) logo depois de ║
// ║ Contratos de Serviços (sem ela, Treinamentos de Clientes ou          ║
// ║ Documentação dos módulos). Roda no boot UMA vez (public."oneTimeJobs")║
// ║ Acesso (userModules): libera para quem já acessa a tela âncora.      ║
// ║ Sem âncora no menu, não grava a trava e tenta de novo no próximo boot.║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';

const JOB_KEY = 'menu_implantacao_clientes_2026_12_24';
const LOCK_ID = 2026122401;
const T = 'public."moduleSystem"';
const LINK = { name: '🚀 Implantação de Clientes', path: '../implementationConsart/implementationConsart.html' };
const ANCHORS = ['contractsConsart/contractsConsart\\.html', 'customerTrainings/customerTrainings\\.html', 'moduleDocsConsart/moduleDocsConsart\\.html'];

async function grantFrom(client, targetId, sourceId) {
  const reg = await client.query(`SELECT to_regclass('public."userModules"') AS t`);
  if (!reg.rows[0]?.t) return 0;
  const { rowCount } = await client.query(
    `INSERT INTO public."userModules" (usuario_id, modulo_id, pode_acessar)
     SELECT DISTINCT um.usuario_id, $1::bigint, true
       FROM public."userModules" um
      WHERE um.modulo_id = $2 AND um.pode_acessar = true
     ON CONFLICT (usuario_id, modulo_id) DO NOTHING`,
    [targetId, sourceId],
  );
  return rowCount;
}

export async function runMenuImplantacaoClientes20261224() {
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

    let result;
    const exists = await client.query(`SELECT id FROM ${T} WHERE path ~* '(^|/)implementationConsart/implementationConsart\\.html' LIMIT 1`);
    if (exists.rowCount) {
      result = { skipped: 'link já existe', id: Number(exists.rows[0].id) };
    } else {
      let anchor = null;
      for (const re of ANCHORS) {
        const r = await client.query(
          `SELECT id, parent_id, sort_order FROM ${T} WHERE parent_id IS NOT NULL AND path ~* $1 ORDER BY is_active DESC, id LIMIT 1`,
          [`(^|/)${re}`],
        );
        if (r.rowCount) { anchor = r.rows[0]; break; }
      }
      if (!anchor) {
        await client.query('ROLLBACK');
        return { skipped: true, reason: 'nenhuma tela âncora no menu (Contratos/Treinamentos/Documentação)' };
      }
      const parentId = Number(anchor.parent_id);
      const sortOrder = Number(anchor.sort_order || 0) + 1;
      await client.query(
        `UPDATE ${T} SET sort_order = sort_order + 1, updated_at = now() WHERE parent_id = $1 AND sort_order >= $2`,
        [parentId, sortOrder],
      );
      const ins = await client.query(
        `INSERT INTO ${T} (name, path, is_active, menu_type, parent_id, sort_order)
         VALUES ($1, $2, true, 'link', $3, $4) RETURNING id`,
        [LINK.name, LINK.path, parentId, sortOrder],
      );
      const id = Number(ins.rows[0].id);
      result = { id, parent_id: parentId, sort_order: sortOrder, acesso: await grantFrom(client, id, Number(anchor.id)) };
    }

    await client.query('INSERT INTO public."oneTimeJobs" (job_key, result) VALUES ($1, $2::jsonb)', [JOB_KEY, JSON.stringify(result)]);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export default runMenuImplantacaoClientes20261224;
