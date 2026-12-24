// ╔══════════════════════════════════════════════════════════════════════╗
// ║ fetchAllRows.js — lê todas as páginas de uma listagem (CONSART ERP)  ║
// ║                                                                      ║
// ║ Para telas que filtram, ordenam ou somam no navegador: sem isto elas ║
// ║ só enxergariam o primeiro lote devolvido pela API.                   ║
// ║                                                                      ║
// ║ const rows = await fetchAllRows(                                     ║
// ║   ({ page, limit, offset }) => buscaLote(...),  // devolve o array   ║
// ║   { limit: 200 },  // nunca acima do limite máximo da API            ║
// ║ );                                                                   ║
// ╚══════════════════════════════════════════════════════════════════════╝

const MAX_PAGES = 500;

export async function fetchAllRows(fetchPage, { limit = 200 } = {}) {
  const rows = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const chunk = await fetchPage({ page, limit, offset: (page - 1) * limit });
    if (!Array.isArray(chunk) || !chunk.length) break;
    rows.push(...chunk);
    if (chunk.length < limit) break;
  }
  return rows;
}
