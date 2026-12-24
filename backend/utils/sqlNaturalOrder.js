// ╔════════════════════════════════════════════════════════════════════╗
// ║ sqlNaturalOrder.js — ordenação de códigos no servidor              ║
// ╚════════════════════════════════════════════════════════════════════╝

/**
 * ORDER BY para colunas de código: "999" vem antes de "1000", e os códigos
 * com letras vêm depois dos numéricos. `expr` é SQL fixo do sistema, nunca
 * texto recebido do navegador.
 */
export function naturalOrder(expr, direction) {
  const dir = String(direction).toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
  const text = `(${expr})::text`;
  return `CASE WHEN ${text} ~ '^[0-9]{1,60}$' THEN ${text}::numeric END ${dir} NULLS LAST, LOWER(${text}) ${dir} NULLS LAST`;
}
