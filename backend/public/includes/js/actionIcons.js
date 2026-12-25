// ╔════════════════════════════════════════════════════════════════════╗
// ║ actionIcons.js — botões de ação discretos (ícones SVG de linha)    ║
// ║ Estilo em /public/includes/css/actionIcons.css (via style.css).    ║
// ║                                                                    ║
// ║ Uso com DOM:                                                       ║
// ║   import { createActionIcons } from '/public/includes/js/actionIcons.js';
// ║   td.appendChild(createActionIcons([                               ║
// ║     { action: 'edit', title: 'Editar', onClick: () => editar(row) },║
// ║     { action: 'delete', title: 'Excluir', onClick: () => excluir(row) },
// ║   ]));                                                             ║
// ║                                                                    ║
// ║ Uso com template string:                                           ║
// ║   actionIconsHtml([{ action: 'edit', title: 'Editar',              ║
// ║                      attrs: { 'data-act': 'edit', 'data-id': id } }])
// ╚════════════════════════════════════════════════════════════════════╝

const PATHS = Object.freeze({
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  delete: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>',
  pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
  play: '<polygon points="6 4 20 12 6 20 6 4"/>',
  view: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  add: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  document: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  confirm: '<path d="M20 6 9 17l-5-5"/>',
  cancel: '<path d="M18 6 6 18M6 6l12 12"/>',
  payment: '<path d="M12 2v20"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  xml: '<path d="m8 8-4 4 4 4"/><path d="m16 8 4 4-4 4"/><path d="m13.5 5-3 14"/>',
  download: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  contract: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h7"/><path d="M14 2v6h6v4"/><path d="M8 9h2M8 13h6"/><path d="m17.5 15.5 3 3L16 23h-3v-3Z"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  email: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  label: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  sync: '<path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/>',
});

export const ACTION_ICONS = Object.freeze(Object.keys(PATHS));

function escapeAttr(value) {
  return String(value)
    .replace(/&/g, '&amp;').replace(/"/g, '&quot;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function actionIconSvg(action) {
  const path = PATHS[action] || PATHS.view;
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

/** Cria um botão de ação (elemento DOM) */
export function createActionButton({ action, title = '', onClick, attrs = {}, disabled = false }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `action-icon action-icon--${action}`;
  if (title) {
    button.title = title;
    button.setAttribute('aria-label', title);
  }
  Object.entries(attrs).forEach(([name, value]) => button.setAttribute(name, value));
  button.disabled = !!disabled;
  button.innerHTML = actionIconSvg(action);
  if (onClick) button.addEventListener('click', onClick);
  return button;
}

/** Cria o grupo de botões (elemento DOM) */
export function createActionIcons(items = []) {
  const group = document.createElement('div');
  group.className = 'action-icons';
  items.filter(Boolean).forEach((item) => group.appendChild(createActionButton(item)));
  return group;
}

/** Versão em HTML (para telas que montam a tabela com template string) */
export function actionIconsHtml(items = []) {
  const buttons = items.filter(Boolean).map(({ action, title = '', attrs = {}, disabled = false }) => {
    const extra = Object.entries(attrs)
      .map(([name, value]) => ` ${name}="${escapeAttr(value)}"`).join('');
    const label = title ? ` title="${escapeAttr(title)}" aria-label="${escapeAttr(title)}"` : '';
    return `<button type="button" class="action-icon action-icon--${action}"${label}${extra}` +
      `${disabled ? ' disabled' : ''}>${actionIconSvg(action)}</button>`;
  });
  return `<div class="action-icons">${buttons.join('')}</div>`;
}
