// grades.state.js — estado da tela Cadastro de Grades
export const state = {
  rows: [], filteredRows: [], page: 1, pageSize: 50,
  search: '', status: 'ativo', orderBy: 'grade', orderDir: 'asc',
  editingId: null, saving: false, deleting: false,
};
export const elements = {};
