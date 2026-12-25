// ╔════════════════════════════════════════════════════════════════════╗
// ║ mobilizedItemsView.repository.js — itens de todos os mobilizados   ║
// ║ Visão "Itens por grupo": um card por item, ordenado por            ║
// ║ Grupo › Subgrupo › Mobilizado › Item.                              ║
// ╚════════════════════════════════════════════════════════════════════╝

import { TB_A, TB_G, TB_I, TB_L, TB_M } from './mobilized.constants.js';
import { asInt, parseLimit, parseOffset, safeStr } from './mobilized.sanitizers.js';
import { q } from './mobilized.utils.js';
import { ensureMobilizedGroupsSchema } from './mobilizedGroups.repository.js';
import { attachLocations, ensureMobilizedLocationsSchema } from './mobilizedItemLocations.repository.js';

/**
 * Filtros comuns (lista de mobilizados e visão de itens) sobre o alias "m".
 * group_id / subgroup_id aceitam "none" = sem grupo / sem subgrupo.
 */
export function buildMobilizedWhere(filters = {}, params = [], { itemText = false } = {}) {
  // na visão por item o Grupo/Subgrupo é o do item (alias i); na lista de mobilizados, o do título (m)
  const ga = itemText ? 'i' : 'm';
  const where = [];
  if (filters.status) {
    params.push(safeStr(filters.status, 20));
    where.push(`m.status = $${params.length}`);
  }
  if (filters.source_system) {
    params.push(safeStr(filters.source_system, 60));
    where.push(`m.source_system = $${params.length}`);
  }
  if (filters.external_ref) {
    params.push(safeStr(filters.external_ref, 80));
    where.push(`m.external_ref = $${params.length}`);
  }
  if (filters.q) {
    const qtxt = safeStr(filters.q, 200);
    if (qtxt) {
      params.push(`%${qtxt}%`);
      const p = `$${params.length}`;
      const base = [`m.title ILIKE ${p}`, `m.notes ILIKE ${p}`, `m.external_ref ILIKE ${p}`];
      if (itemText) {
        base.push(`i.description ILIKE ${p}`, `i.sku ILIKE ${p}`, `i.model ILIKE ${p}`,
          `i.serial_number ILIKE ${p}`, `i.nfe_ref ILIKE ${p}`,
          `EXISTS (SELECT 1 FROM ${TB_L} l WHERE l.mobilized_item_id = i.mobilized_item_id AND l.location_label ILIKE ${p})`);
      }
      // código da etiqueta (MOB-000123 = id do item), lido pelo leitor na busca
      const labelMatch = /^MOB[-\s]?0*(\d{1,9})$/i.exec(qtxt);
      if (labelMatch) {
        params.push(Number(labelMatch[1]));
        const idp = `$${params.length}`;
        base.push(itemText
          ? `i.mobilized_item_id = ${idp}`
          : `EXISTS (SELECT 1 FROM ${TB_I} ix WHERE ix.mobilized_id = m.mobilized_id AND ix.mobilized_item_id = ${idp})`);
      }
      where.push(`(${base.join(' OR ')})`);
    }
  }
  if (filters.from) {
    const d = new Date(filters.from);
    if (!isNaN(d)) { params.push(d); where.push(`m.acquired_at >= $${params.length}`); }
  }
  if (filters.to) {
    const d = new Date(filters.to);
    if (!isNaN(d)) { params.push(d); where.push(`m.acquired_at <= $${params.length}`); }
  }
  if (filters.group_id === 'none') where.push(`${ga}.mobilized_group_id IS NULL`);
  else if (asInt(filters.group_id)) {
    params.push(asInt(filters.group_id));
    where.push(`${ga}.mobilized_group_id = $${params.length}`);
  }
  if (filters.subgroup_id === 'none') where.push(`${ga}.mobilized_subgroup_id IS NULL`);
  else if (asInt(filters.subgroup_id)) {
    params.push(asInt(filters.subgroup_id));
    where.push(`${ga}.mobilized_subgroup_id = $${params.length}`);
  }
  return where.length ? ` WHERE ${where.join(' AND ')} ` : '';
}

export async function listMobilizedItemsView(filters = {}) {
  await ensureMobilizedGroupsSchema();
  await ensureMobilizedLocationsSchema();
  const params = [];
  const whereSql = buildMobilizedWhere(filters, params, { itemText: true });
  const limit = parseLimit(filters.limit, 100, 500);
  const offset = parseOffset(filters.offset, 0);

  const sql = `
    SELECT i.mobilized_item_id, i.mobilized_id, i.sku, i.description, i.model, i.serial_number, i.nfe_ref,
           i.quantity, i.unit, i.unit_price, i.total_value, i.notes,
           m.title AS mobilized_title, m.status, m.acquired_at,
           i.mobilized_group_id, i.mobilized_subgroup_id,
           g.name AS group_name, sg.name AS subgroup_name,
           img.image_url
      FROM ${TB_I} i
      JOIN ${TB_M} m ON m.mobilized_id = i.mobilized_id
      LEFT JOIN ${TB_G} g  ON g.mobilized_group_id  = i.mobilized_group_id
      LEFT JOIN ${TB_G} sg ON sg.mobilized_group_id = i.mobilized_subgroup_id
      -- foto enviada no próprio item (principal primeiro)
      LEFT JOIN LATERAL (
        SELECT a.public_url AS image_url
          FROM ${TB_A} a
         WHERE a.mobilized_item_id = i.mobilized_item_id
           AND a.status = 'ACTIVE'
           AND a.attachment_type = 'IMAGE'
           AND COALESCE(a.public_url, '') <> ''
         ORDER BY a.is_primary DESC, a.mobilized_attachment_id ASC
         LIMIT 1
      ) img ON TRUE
    ${whereSql}
     ORDER BY LOWER(g.name) ASC NULLS LAST, LOWER(sg.name) ASC NULLS LAST,
              LOWER(i.description) ASC, i.mobilized_item_id ASC
     LIMIT ${limit} OFFSET ${offset};
  `;

  const countSql = `
    SELECT COUNT(*)::int AS total,
           COALESCE(SUM(i.total_value), 0)::numeric(15,2) AS items_total,
           COUNT(*) FILTER (WHERE COALESCE(i.unit_price, 0) = 0)::int AS items_missing_price,
           COUNT(DISTINCT m.mobilized_id)::int AS mobilized_count
      FROM ${TB_I} i
      JOIN ${TB_M} m ON m.mobilized_id = i.mobilized_id
    ${whereSql};
  `;

  const [rowsRes, countRes] = await Promise.all([q(sql, params), q(countSql, params)]);
  const summary = countRes.rows[0] || {};
  return {
    rows: await attachLocations(rowsRes.rows),
    total: summary.total ?? 0,
    limit,
    offset,
    summary: {
      items_count: summary.total ?? 0,
      items_total: summary.items_total ?? '0',
      items_missing_price: summary.items_missing_price ?? 0,
      mobilized_count: summary.mobilized_count ?? 0,
    },
  };
}
