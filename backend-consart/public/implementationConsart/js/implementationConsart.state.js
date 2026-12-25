// ╔════════════════════════════════════════════════════════════╗
// ║ implementationConsart.state.js — Estado da tela             ║
// ╚════════════════════════════════════════════════════════════╝

export const state = {
  catalog: { areas: [], modules: [], templates: [] },
  users: [],
  me: null,
  view: 'projects',

  projects: [],
  prjSort: { col: 'due_date', dir: 'asc' },
  pf: { editingId: null, customer: null },

  current: null,   // implantação aberta no checklist
  items: [],
  itemModal: { item: null },
  areaModal: null,

  demands: [],
  dmSort: { col: 'priority_order', dir: 'asc' },
  dmFilter: { customerId: null, projectId: null },
  df: { editingId: null, customer: null, projectId: null, pendingFiles: [] },

  // ligações entre as visões (preenchidas no init)
  onOpenChecklist: null,
  onReloadChecklist: null,
  onShowDemands: null,
  onNewDemand: null,
};
