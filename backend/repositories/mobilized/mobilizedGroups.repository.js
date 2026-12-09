// ╔════════════════════════════════════════════════════════════════════╗
// ║ mobilizedGroups.repository.js — Grupos e Subgrupos do Mobilizado   ║
// ║ Tabela: public."mobilizedGroups" (parent_id NULL = Grupo;          ║
// ║         parent_id preenchido = Subgrupo daquele Grupo)             ║
// ║ Colunas em public.mobilized: mobilized_group_id,                   ║
// ║                              mobilized_subgroup_id                 ║
// ╚════════════════════════════════════════════════════════════════════╝

import { TB_G, TB_M } from './mobilized.constants.js';
import { asInt, safeStr } from './mobilized.sanitizers.js';
import { q } from './mobilized.utils.js';

/* ──────────────────────────────────────────────────────────────
   Schema (cria na primeira chamada; não destrói nada existente)
────────────────────────────────────────────────────────────── */
let schemaReady = null;

export function ensureMobilizedGroupsSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      await q(`
        CREATE TABLE IF NOT EXISTS ${TB_G} (
          mobilized_group_id SERIAL PRIMARY KEY,
          name               VARCHAR(80) NOT NULL,
          parent_id          INTEGER NULL REFERENCES ${TB_G}(mobilized_group_id) ON DELETE CASCADE,
          created_at         TIMESTAMP DEFAULT NOW(),
          updated_at         TIMESTAMP DEFAULT NOW()
        );
      `);
      await q(`
        CREATE UNIQUE INDEX IF NOT EXISTS "mobilizedGroups_name_parent_uk"
          ON ${TB_G} (LOWER(name), COALESCE(parent_id, 0));
      `);
      await q(`ALTER TABLE ${TB_M} ADD COLUMN IF NOT EXISTS mobilized_group_id INTEGER NULL
                 REFERENCES ${TB_G}(mobilized_group_id) ON DELETE SET NULL;`);
      await q(`ALTER TABLE ${TB_M} ADD COLUMN IF NOT EXISTS mobilized_subgroup_id INTEGER NULL
                 REFERENCES ${TB_G}(mobilized_group_id) ON DELETE SET NULL;`);
    })().catch((err) => { schemaReady = null; throw err; });
  }
  return schemaReady;
}

/* ──────────────────────────────────────────────────────────────
   CRUD
────────────────────────────────────────────────────────────── */
export async function listMobilizedGroups() {
  await ensureMobilizedGroupsSchema();
  const res = await q(`
    SELECT g.mobilized_group_id, g.name, g.parent_id,
           (SELECT COUNT(*)::int FROM ${TB_M} m
             WHERE m.mobilized_group_id = g.mobilized_group_id
                OR m.mobilized_subgroup_id = g.mobilized_group_id) AS mobilized_count
      FROM ${TB_G} g
     ORDER BY g.parent_id NULLS FIRST, LOWER(g.name);
  `);
  return res.rows;
}

export async function getMobilizedGroupById(groupId) {
  const id = asInt(groupId);
  if (!id) return null;
  await ensureMobilizedGroupsSchema();
  const res = await q(`SELECT * FROM ${TB_G} WHERE mobilized_group_id = $1`, [id]);
  return res.rows[0] || null;
}

function duplicateMessage(err, name) {
  return err?.code === '23505' ? new Error(`invalid: já existe "${name}" neste nível`) : err;
}

export async function createMobilizedGroup(data = {}) {
  await ensureMobilizedGroupsSchema();
  const name = safeStr(data.name, 80);
  if (!name) throw new Error('name is required');
  let parentId = asInt(data.parent_id) || null;
  if (parentId) {
    const parent = await getMobilizedGroupById(parentId);
    if (!parent) throw new Error('invalid parent_id');
    if (parent.parent_id) throw new Error('invalid: subgrupo não pode ter subgrupo');
    parentId = parent.mobilized_group_id;
  }
  try {
    const res = await q(
      `INSERT INTO ${TB_G} (name, parent_id, created_at, updated_at) VALUES ($1, $2, NOW(), NOW()) RETURNING *`,
      [name, parentId],
    );
    return res.rows[0];
  } catch (err) { throw duplicateMessage(err, name); }
}

export async function updateMobilizedGroup(groupId, data = {}) {
  await ensureMobilizedGroupsSchema();
  const id = asInt(groupId);
  if (!id) throw new Error('invalid mobilized_group_id');
  const name = safeStr(data.name, 80);
  if (!name) throw new Error('name is required');
  try {
    const res = await q(
      `UPDATE ${TB_G} SET name = $1, updated_at = NOW() WHERE mobilized_group_id = $2 RETURNING *`,
      [name, id],
    );
    return res.rows[0] || null;
  } catch (err) { throw duplicateMessage(err, name); }
}

// Excluir um Grupo apaga os Subgrupos dele (CASCADE); os mobilizados ficam "Sem grupo".
export async function deleteMobilizedGroup(groupId) {
  await ensureMobilizedGroupsSchema();
  const id = asInt(groupId);
  if (!id) throw new Error('invalid mobilized_group_id');
  const res = await q(`DELETE FROM ${TB_G} WHERE mobilized_group_id = $1 RETURNING mobilized_group_id`, [id]);
  return res.rows[0] || null;
}

/**
 * Normaliza o par Grupo/Subgrupo vindo do formulário:
 * - Subgrupo informado → o Grupo passa a ser o pai dele.
 * - Grupo/Subgrupo inexistente → erro "invalid".
 * Retorna { group_id, subgroup_id } (null quando vazio).
 */
export async function resolveGroupPair(groupValue, subgroupValue) {
  const subgroupId = asInt(subgroupValue) || null;
  let groupId = asInt(groupValue) || null;
  if (subgroupId) {
    const sub = await getMobilizedGroupById(subgroupId);
    if (!sub || !sub.parent_id) throw new Error('invalid mobilized_subgroup_id');
    groupId = sub.parent_id;
  } else if (groupId) {
    const group = await getMobilizedGroupById(groupId);
    if (!group || group.parent_id) throw new Error('invalid mobilized_group_id');
  }
  return { group_id: groupId, subgroup_id: subgroupId };
}
