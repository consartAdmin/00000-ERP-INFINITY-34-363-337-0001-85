'use strict';

import { actionIconsHtml } from '/public/includes/js/actionIcons.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { STATUS_LABELS } from './mobilized.config.js';
import { dom, state } from './mobilized.state.js';
import { locationsSummary } from './mobilized.locations.js';
import {
  computeItemsTotal, countMissingPrice, escapeHtml, formatBRL, formatDateBR, formatNumber,
  itemImageUrl, mobilizedImageUrl, PLACEHOLDER_IMAGE, setImageWithFallback, toNumber,
} from './mobilized.utils.js';

let handlers = {
  select: () => { }, pdf: () => { }, remove: () => { }, image: () => { }, openItem: () => { },
  copyItemCard: () => { }, deleteItemCard: () => { }, labelItemCard: () => { }, labelItem: () => { },
  editItem: () => { }, copyItem: () => { }, deleteItem: () => { },
};
export const configureRender = (next) => { handlers = { ...handlers, ...next }; };

export function statusPill(status) {
  const code = String(status || '').toUpperCase();
  const info = STATUS_LABELS[code] || { label: code || '—', pill: '' };
  return `<span class="summary-pill ${info.pill}">${escapeHtml(info.label)}</span>`;
}

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

function renderFooter() {
  const totalPages = Math.max(1, Math.ceil(state.total / state.limit));
  const page = Math.min(totalPages, Math.floor(state.offset / state.limit) + 1);
  if (dom.tableInfo) {
    dom.tableInfo.textContent = state.viewMode === 'items'
      ? `${plural(state.total, 'item encontrado', 'itens encontrados')}`
      : `${plural(state.total, 'registro encontrado', 'registros encontrados')}`;
  }
  if (dom.pageInfo) dom.pageInfo.textContent = `Página ${page} de ${totalPages}`;
  if (dom.btnPrev) dom.btnPrev.disabled = page <= 1;
  if (dom.btnNext) dom.btnNext.disabled = page >= totalPages;

  const summary = state.summary || {};
  const missing = Number(summary.items_missing_price || 0);
  if (dom.sumItems) {
    const itemsMode = state.viewMode === 'items';
    dom.sumItems.hidden = itemsMode;
    dom.sumItems.style.display = itemsMode ? 'none' : '';
    dom.sumItems.textContent = `Itens ${Number(summary.items_count || 0)}`;
  }
  if (dom.sumTotal) dom.sumTotal.textContent = `Total (filtro) ${formatBRL(summary.items_total)}`;
  if (dom.sumMissing) {
    dom.sumMissing.hidden = missing === 0;
    dom.sumMissing.style.display = missing === 0 ? 'none' : '';
    dom.sumMissing.textContent = `⚠ ${plural(missing, 'item sem valor', 'itens sem valor')}`;
  }
}

// Visões: Itens por grupo (padrão) · Mobilizados em cards · Mobilizados em lista.
export function applyViewMode() {
  const mode = state.viewMode;
  const toggle = (element, visible) => {
    if (!element) return;
    element.hidden = !visible;
    element.style.display = visible ? '' : 'none';
  };
  toggle(dom.itemsWrap, mode === 'items');
  toggle(dom.cardsWrap, mode === 'cards');
  toggle(dom.tableWrap, mode === 'list');
  // Itens por grupo: "Novo item" (sem título); visões por mobilizado: "Novo Mobilizado"
  toggle(dom.btnNewItem, mode === 'items');
  toggle(dom.btnLabelsAll, mode === 'items');
  toggle(dom.btnNew, mode !== 'items');
  if (dom.viewMode && dom.viewMode.value !== mode) dom.viewMode.value = mode;
}

/* ──────────────────────────────────────────────────────────────
   Visão "Itens por grupo": um card por item, em seções Grupo › Subgrupo
────────────────────────────────────────────────────────────── */
const sectionKey = (row) => `${row.mobilized_group_id || 0}|${row.mobilized_subgroup_id || 0}`;
const sectionTitle = (row) => {
  if (!row.group_name) return 'Sem grupo';
  return row.subgroup_name ? `${row.group_name} › ${row.subgroup_name}` : `${row.group_name} › Sem subgrupo`;
};

function itemCardHtml(row) {
  const quantity = toNumber(row.quantity);
  const price = toNumber(row.unit_price);
  const total = row.total_value == null || row.total_value === '' ? quantity * price : toNumber(row.total_value);
  const meta = [
    row.model ? `Modelo: ${row.model}` : '',
    row.serial_number ? `S/N: ${row.serial_number}` : '',
    row.nfe_ref ? `NF-e: ${row.nfe_ref}` : '',
  ].filter(Boolean);
  const qty = `${formatNumber(quantity, 4)} ${row.unit || 'UN'}`;
  return `
    <div class="summary summary--center"><img class="img img-frame" alt="Imagem do item" width="300" height="150" loading="lazy"></div>
    ${row.sku ? `<span class="kanban-card__group">SKU ${escapeHtml(row.sku)}</span>` : ''}
    <h4 class="kanban-card__title">${escapeHtml(row.description || '(sem descrição)')}</h4>
    ${meta.length ? `<div class="kanban-card__meta">${meta.map((text) => `<span>${escapeHtml(text)}</span>`).join('')}</div>` : ''}
    <small>Qtd ${escapeHtml(qty)}</small>
    ${locationsSummary(row) ? `<small title="Localização com saldo">📍 ${escapeHtml(locationsSummary(row))}</small>` : ''}
    <div class="summary summary--between">
      ${statusPill(row.status)}
      <b>${escapeHtml(formatBRL(total))}</b>
    </div>
    ${price === 0 ? '<small title="Informe o valor unitário no item">⚠ sem valor unitário</small>' : ''}
    <div class="summary summary--right">${actionIconsHtml([
      { action: 'edit', title: 'Editar item', attrs: { 'data-action': 'item' } },
      { action: 'label', title: 'Etiqueta (caixa / produto)', attrs: { 'data-action': 'label' } },
      { action: 'copy', title: 'Duplicar item (mesmos dados, outro S/N)', attrs: { 'data-action': 'copy' } },
      { action: 'delete', title: 'Excluir item', attrs: { 'data-action': 'delete' } },
    ])}</div>`;
}

function renderItemsView() {
  if (!dom.itemsView) return;
  dom.itemsView.replaceChildren();
  const rows = state.itemRows || [];
  if (!rows.length) {
    dom.itemsView.innerHTML = '<p class="kanban-card__description">Nenhum item encontrado. Ajuste os filtros ou cadastre itens nos mobilizados.</p>';
    return;
  }
  // agrupa mantendo a ordem do backend (Grupo › Subgrupo › Mobilizado › Item)
  const sections = [];
  rows.forEach((row) => {
    const key = sectionKey(row);
    let section = sections[sections.length - 1];
    if (!section || section.key !== key) { section = { key, title: sectionTitle(row), rows: [] }; sections.push(section); }
    section.rows.push(row);
  });

  sections.forEach((section, index) => {
    if (index) {
      const divider = document.createElement('div');
      divider.className = 'modal-divider modal-divider--soft';
      dom.itemsView.append(divider);
    }
    const total = section.rows.reduce((sum, row) => sum + toNumber(row.total_value), 0);
    const header = document.createElement('div');
    header.className = 'summary summary--inline summary-gap-8';
    header.innerHTML = `
      <h3>${escapeHtml(section.title)}</h3>
      <div class="summary-pill">${escapeHtml(plural(section.rows.length, 'item', 'itens'))}</div>
      <div class="summary-pill summary-pill--primary">${escapeHtml(formatBRL(total))}</div>`;
    const grid = document.createElement('div');
    grid.className = 'c-grid g-fill-sm gap-12';
    section.rows.forEach((row) => {
      const card = document.createElement('article');
      card.className = 'kanban-card';
      card.dataset.id = row.mobilized_item_id;
      card.title = 'Clique para editar o item';
      card.innerHTML = itemCardHtml(row);
      card.addEventListener('click', (event) => {
        const button = event.target.closest('[data-action]');
        const action = button?.dataset.action || 'item';
        if (button) event.stopPropagation();
        const parent = { mobilized_id: row.mobilized_id, title: row.mobilized_title };
        if (action === 'image') handlers.image(parent);
        else if (action === 'label') handlers.labelItemCard(row);
        else if (action === 'copy') handlers.copyItemCard(row);
        else if (action === 'delete') handlers.deleteItemCard(row);
        else handlers.openItem(row);
      });
      loadRowThumb(card.querySelector('img'), [itemImageUrl(row.mobilized_item_id)]);
      grid.append(card);
    });
    dom.itemsView.append(header, grid);
  });
}

function renderCards() {
  if (!dom.cards) return;
  dom.cards.replaceChildren();
  if (!state.rows.length) {
    dom.cards.innerHTML = '<p class="kanban-card__description">Nenhum mobilizado encontrado.</p>';
    return;
  }
  state.rows.forEach((row) => {
    const card = document.createElement('article');
    card.className = 'kanban-card';
    card.dataset.id = row.mobilized_id;
    card.title = 'Clique para abrir os detalhes';
    const missing = Number(row.items_missing_price || 0);
    card.innerHTML = `
      <div class="summary summary--center"><img class="img img-frame" alt="Imagem do mobilizado" width="300" height="150" loading="lazy"></div>
      ${row.group_name ? `<span class="kanban-card__group">${escapeHtml([row.group_name, row.subgroup_name].filter(Boolean).join(' › '))}</span>` : ''}
      <h4 class="kanban-card__title">${escapeHtml(row.title || '(sem título)')}</h4>
      <div class="kanban-card__meta">
        <span>${escapeHtml(formatDateBR(row.acquired_at))}</span>
        <span>${escapeHtml(plural(Number(row.items_count || 0), 'item', 'itens'))}</span>
      </div>
      <div class="summary summary--between">
        ${statusPill(row.status)}
        <b>${escapeHtml(formatBRL(row.items_total))}</b>
      </div>
      ${missing ? `<small title="Itens sem valor unitário: o total deles fica R$ 0,00">⚠ ${escapeHtml(plural(missing, 'item sem valor', 'itens sem valor'))}</small>` : ''}
      <div class="summary summary--right">${actionIconsHtml([
        { action: 'edit', title: 'Abrir / editar', attrs: { 'data-action': 'edit' } },
        { action: 'document', title: 'Visualizar PDF', attrs: { 'data-action': 'pdf' } },
        { action: 'delete', title: 'Excluir', attrs: { 'data-action': 'delete' } },
      ])}</div>`;
    card.addEventListener('click', (event) => handleRowClick(event, row));
    loadRowThumb(card.querySelector('img'), [mobilizedImageUrl(row.mobilized_id)]);
    dom.cards.append(card);
  });
}

function handleRowClick(event, row) {
  const button = event.target.closest('[data-action]');
  const action = button?.dataset.action || 'edit';
  if (button) event.stopPropagation();
  if (action === 'image') handlers.image(row);
  else if (action === 'pdf') handlers.pdf(row.mobilized_id);
  else if (action === 'delete') handlers.remove(row);
  else handlers.select(row.mobilized_id);
}

export function renderList() {
  applyViewMode();
  renderFooter();
  if (state.viewMode === 'items') { renderItemsView(); return; }
  renderCards();
  if (!dom.list) return;
  dom.list.replaceChildren();

  if (!state.rows.length) {
    dom.list.innerHTML = '<tr><td colspan="6" class="td-center">Nenhum mobilizado encontrado.</td></tr>';
    return;
  }

  state.rows.forEach((row) => {
    const tr = document.createElement('tr');
    tr.dataset.id = row.mobilized_id;
    tr.title = 'Duplo clique abre · botão direito: mais ações';
    const missing = Number(row.items_missing_price || 0);
    const total = formatBRL(row.items_total);

    tr.innerHTML = `
      <td><img class="img img-w-8 img-h-8 img-fit-cover" alt="Imagem do mobilizado" width="32" height="32" loading="lazy"></td>
      <td>${escapeHtml(formatDateBR(row.acquired_at))}</td>
      <td class="td-left">${escapeHtml(row.title || '(sem título)')}${row.group_name
        ? `<br><small>${escapeHtml([row.group_name, row.subgroup_name].filter(Boolean).join(' › '))}</small>` : ''}</td>
      <td>${statusPill(row.status)}</td>
      <td>${escapeHtml(row.items_count ?? 0)}</td>
      <td class="td-right">${escapeHtml(total)}${missing
        ? `<br><small title="Itens sem valor unitário: o total deles fica R$ 0,00">⚠ ${escapeHtml(plural(missing, 'item sem valor', 'itens sem valor'))}</small>`
        : ''}</td>
`;
    tr._row = row;
    // a imagem continua abrindo o modal ampliado com 1 clique
    tr.addEventListener('click', (event) => { if (event.target.closest('[data-action="image"]')) handleRowClick(event, row); });

    loadRowThumb(tr.querySelector('img'), [mobilizedImageUrl(row.mobilized_id)]);
    dom.list.append(tr);
  });
}

// Miniatura: foto pela API (enviada no item → IMG_PATH → produto) → brasão.
// Só vira botão (abre o modal ampliado) quando existe uma imagem de verdade.
function loadRowThumb(image, urls) {
  if (!image) return;
  setImageWithFallback(image, urls);
  const markReal = () => {
    if (image.src.endsWith(PLACEHOLDER_IMAGE)) {
      // brasão inteiro (sem recorte) na mesma moldura da foto
      image.classList.add('img-fit-contain');
      image.title = 'Sem imagem: abra o mobilizado e envie a foto no item';
      return;
    }
    image.classList.remove('img-fit-contain');
    image.classList.add('img-action');
    image.dataset.action = 'image';
    image.title = 'Clique para ampliar a imagem';
    image.removeEventListener('load', markReal);
  };
  image.addEventListener('load', markReal);
}

export function renderImageGallery(row, images) {
  const list = images || [];
  if (dom.imageModalTitle) dom.imageModalTitle.textContent = row.title || 'Imagem do mobilizado';
  const show = (entry) => {
    setImageWithFallback(dom.imageModalMain, entry.urls);
    if (dom.imageModalCaption) dom.imageModalCaption.textContent = entry.caption || '';
  };
  dom.imageModalThumbs?.replaceChildren();
  const many = list.length > 1;
  if (dom.imageModalThumbs) dom.imageModalThumbs.hidden = !many;
  if (dom.imageModalDivider) dom.imageModalDivider.hidden = !many;
  if (dom.imageModalThumbs) dom.imageModalThumbs.style.display = many ? '' : 'none';
  if (dom.imageModalDivider) dom.imageModalDivider.style.display = many ? '' : 'none';
  if (many) {
    list.forEach((entry) => {
      const thumb = document.createElement('img');
      thumb.className = 'img img-action img-w-16 img-h-16 img-fit-cover';
      thumb.width = 64; thumb.height = 64;
      thumb.alt = entry.caption || 'Imagem';
      thumb.title = entry.caption || '';
      thumb.dataset.index = String(entry.index);
      setImageWithFallback(thumb, entry.urls);
      thumb.addEventListener('click', () => show(entry));
      dom.imageModalThumbs.append(thumb);
    });
  }
  if (list.length) show(list[0]);
}

function loadItemImage(image, item) {
  const attachment = state.attachments.find((entry) =>
    Number(entry.mobilized_item_id) === Number(item.mobilized_item_id) &&
    entry.is_primary &&
    entry.status === 'ACTIVE'
  );
  setImageWithFallback(image, [itemImageUrl(item.mobilized_item_id, attachment?.mobilized_attachment_id)]);
}

export function renderItems() {
  if (dom.btnItemsLabels) dom.btnItemsLabels.disabled = !state.selectedId || !state.items.length;
  if (!dom.itemsBody) return;
  if (!state.selectedId || !state.items.length) {
    const message = state.selectedId
      ? 'Nenhum item. Clique em “+ Adicionar item”.'
      : 'Salve o mobilizado para adicionar itens.';
    dom.itemsBody.innerHTML = `<tr><td colspan="10" class="td-center">${message}</td></tr>`;
    return;
  }
  dom.itemsBody.replaceChildren();
  state.items.forEach((item) => {
    const quantity = toNumber(item.quantity);
    const price = toNumber(item.unit_price);
    const total = item.total_value == null || item.total_value === '' ? quantity * price : toNumber(item.total_value);
    const noPrice = price === 0;
    const row = document.createElement('tr');
    row.innerHTML = `
      <td><img class="img img-w-8 img-h-8 img-fit-cover" alt="Imagem do item" width="32" height="32"></td>
      <td>${escapeHtml(item.sku || '—')}</td>
      <td class="td-left">${escapeHtml(item.description || '')}${locationsSummary(item)
        ? `<br><small title="Localização com saldo">📍 ${escapeHtml(locationsSummary(item))}</small>` : ''}</td>
      <td>${escapeHtml(item.model || '—')}</td>
      <td>${escapeHtml(item.serial_number || '—')}</td>
      <td>${escapeHtml(item.nfe_ref || '—')}</td>
      <td>${escapeHtml(formatNumber(quantity, 4))}</td>
      <td>${escapeHtml(item.unit || '—')}</td>
      <td class="td-right">${noPrice ? '—' : escapeHtml(formatBRL(price))}</td>
      <td class="td-right">${noPrice
        ? '<span class="summary-pill summary-pill--warning" title="Informe o valor unitário">sem valor</span>'
        : escapeHtml(formatBRL(total))}</td>
`;
    row._item = item;
    row.title = 'Duplo clique edita · botão direito: mais ações';
    loadItemImage(row.querySelector('img'), item);
    dom.itemsBody.append(row);
  });
}

// Botão direito / duplo clique nas linhas (lista e itens do mobilizado)
let menusBound = false;
export function bindRowMenus() {
  if (menusBound) return;
  menusBound = true;
  if (dom.list) bindRowContextMenu(dom.list, {
    rowSelector: 'tr[data-id]',
    onDoubleClick: (tr) => handlers.select(tr._row.mobilized_id),
    getItems: (tr) => [
      { label: 'Abrir / editar', icon: 'edit', onSelect: () => handlers.select(tr._row.mobilized_id) },
      { label: 'Visualizar PDF', icon: 'document', onSelect: () => handlers.pdf(tr._row.mobilized_id) },
      { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => handlers.remove(tr._row) },
    ],
  });
  if (dom.itemsBody) bindRowContextMenu(dom.itemsBody, {
    rowSelector: 'tr',
    onDoubleClick: (tr) => tr._item && handlers.editItem(tr._item),
    getItems: (tr) => (tr._item ? [
      { label: 'Editar item', icon: 'edit', onSelect: () => handlers.editItem(tr._item) },
      { label: 'Etiqueta (caixa / produto)', icon: 'label', onSelect: () => handlers.labelItem(tr._item) },
      { label: 'Duplicar item (outro S/N)', icon: 'copy', onSelect: () => handlers.copyItem(tr._item) },
      { label: 'Excluir item', icon: 'delete', danger: true, onSelect: () => handlers.deleteItem(tr._item) },
    ] : []),
  });
}

export function renderTotals() {
  const total = computeItemsTotal(state.items);
  const missing = countMissingPrice(state.items);
  state.selectedItemsTotal = total;
  if (dom.kpiItemsCount) dom.kpiItemsCount.textContent = plural(state.items.length, 'item', 'itens');
  if (dom.kpiItemsTotal) dom.kpiItemsTotal.textContent = `Total ${formatBRL(total)}`;
  if (dom.kpiItemsMissing) {
    dom.kpiItemsMissing.hidden = missing === 0;
    dom.kpiItemsMissing.style.display = missing === 0 ? 'none' : '';
    dom.kpiItemsMissing.textContent = `⚠ ${missing} sem valor unitário`;
  }
  if (dom.itemsFootTotal) dom.itemsFootTotal.innerHTML = `<b>${escapeHtml(formatBRL(total))}</b>`;
}
