// ╔══════════════════════════════════════════════════════════════════════╗
// ║ searchPreselect.js — item já escolhido na lista ao digitar           ║
// ║ O campo com lupa (searchFields.js) guarda aqui o registro escolhido  ║
// ║ e clica na lupa; o modal de busca da entidade, ao abrir, pega o      ║
// ║ registro e devolve na hora (sem mostrar a janela). Assim a tela usa  ║
// ║ o mesmo código de sempre para preencher os campos.                   ║
// ║ Fica em window: telas importam os modais com ?v= diferentes.         ║
// ╚══════════════════════════════════════════════════════════════════════╝

const KEY = '__consartSearchPreselect';
const TTL_MS = 2000;

export function setSearchPreselect(entity, row) {
  window[KEY] = { entity, row, at: Date.now() };
}

export function clearSearchPreselect(entity) {
  if (!entity || window[KEY]?.entity === entity) window[KEY] = null;
}

/** Devolve (e consome) o registro pré-escolhido para a entidade, ou null. */
export function takeSearchPreselect(entity) {
  const p = window[KEY];
  if (!p || p.entity !== entity || Date.now() - p.at > TTL_MS) return null;
  window[KEY] = null;
  return p.row;
}

export function hasSearchPreselect(entity) {
  const p = window[KEY];
  return !!p && p.entity === entity && Date.now() - p.at <= TTL_MS;
}
