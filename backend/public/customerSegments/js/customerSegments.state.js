// ╔════════════════════════════════════════════════════════════╗
// ║ customerSegments.state.js — Estado da tela                   ║
// ╚════════════════════════════════════════════════════════════╝

export const state = {
  rows: [],
  filteredRows: [],
  search: '',
  status: 'true',          // 'true' = ativos | 'false' = inativos | '' = todos
  page: 1,
  pageSize: 50,
  orderBy: 'segment_name',
  orderDir: 'asc',
  editingId: null,
  saving: false,
  deleting: false,
  refs: {},
};

export function setState(values = {}) {
  Object.assign(state, values);
}
