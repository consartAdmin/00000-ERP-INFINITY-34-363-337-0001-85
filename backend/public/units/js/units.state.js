// ╔════════════════════════════════════════════════════════════╗
// ║ units.state.js — Estado do módulo Unidades                  ║
// ╚════════════════════════════════════════════════════════════╝

export const state = {
  rows: [],
  filteredRows: [],
  search: '',
  status: 'true',          // 'true' = ativos | 'false' = inativos | '' = todos
  page: 1,
  pageSize: 50,
  orderBy: 'unit',
  orderDir: 'asc',
  editingId: null,
  loading: false,
  saving: false,
  deleting: false,
  refs: {},
};

export function setState(values = {}) {
  Object.assign(state, values);
}
