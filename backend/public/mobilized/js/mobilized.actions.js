'use strict';

import { API_BASE, MOBILIZED_API } from './mobilized.config.js';
import { mobilizedApi } from './mobilized.api.js';
import { collectItem, collectMobilized, fillEditor, prepareNew, recalcItemTotal, resetEditor } from './mobilized.form.js';
import {
  closeDetailsModal, closeImageModal, closeItemModal, openDetailsModal, openImageModal, openItemModal,
} from './mobilized.modal.js';
import { applyViewMode, bindRowMenus, configureRender, renderImageGallery, renderItems, renderList, renderTotals } from './mobilized.render.js';
import { dom, fields, itemFields, itemImageFile, state } from './mobilized.state.js';
import {
  attachmentFileUrl, confirmCenter, imageCandidates, itemImageUrl, mobilizedImageUrl, notify, setImageWithFallback,
} from './mobilized.utils.js';
import { validateItem, validateMobilized } from './mobilized.validation.js';
import { bindGroups, fillFilterSubgroups, loadGroups } from './mobilized.groups.js';
import { openLabelsModal } from './mobilized.labels.js';

/* ──────────────────────────────────────────────────────────────
   Etiquetas (caixa / produto) — itens do mobilizado aberto levam o título
────────────────────────────────────────────────────────────── */
const withTitle = (item) => ({ ...item, mobilized_title: item.mobilized_title || fields.title?.value || '' });
const labelItems = (items) => openLabelsModal(items.map(withTitle));
function labelCurrentItem() {
  const id = Number(itemFields.mobilized_item_id.value) || null;
  const item = id && state.items.find((entry) => Number(entry.mobilized_item_id) === id);
  if (!item) return notify('Salve o item antes de imprimir a etiqueta.', 'warning');
  labelItems([item]);
}

/* ──────────────────────────────────────────────────────────────
   Filtros → querystring (lista e PDF da lista)
────────────────────────────────────────────────────────────── */
function filterQuery() {
  const query = new URLSearchParams();
  const text = dom.q?.value.trim();
  if (text) query.set('q', text);
  if (dom.statusFilter?.value) query.set('status', dom.statusFilter.value);
  const { startDate = '', endDate = '' } = dom.periodFilter?.value || {};
  if (startDate) query.set('from', `${startDate}T00:00:00`);
  if (endDate) query.set('to', `${endDate}T23:59:59`);
  if (dom.groupFilter?.value) query.set('group_id', dom.groupFilter.value);
  if (dom.subgroupFilter?.value && !dom.subgroupFilter.disabled) query.set('subgroup_id', dom.subgroupFilter.value);
  return query;
}

let listRequest = 0;
export async function loadList(reset = false) {
  const requestId = ++listRequest;
  try {
    if (reset) state.offset = 0;
    const query = filterQuery();
    query.set('limit', state.limit);
    query.set('offset', state.offset);
    const itemsMode = state.viewMode === 'items';
    if (!itemsMode) query.set('orderBy', `${state.sortColumn} ${state.sortDirection}`);
    const output = itemsMode ? await mobilizedApi.itemsView(query) : await mobilizedApi.list(query);
    if (requestId !== listRequest) return; // resposta antiga (trocou de visão/filtro no meio)
    if (itemsMode) state.itemRows = output.data || [];
    else state.rows = output.data || [];
    state.total = output.meta?.total ?? (output.data || []).length;
    state.summary = output.meta?.summary || state.summary;
    renderList();
  } catch (error) { notify(error.message || 'Erro ao listar mobilizados.', 'error'); }
}

export async function loadItems(id) {
  try {
    state.items = (await mobilizedApi.listItems(id)).data || [];
  } catch (error) {
    state.items = [];
    notify(error.message || 'Erro ao carregar itens.', 'error');
  }
  try {
    state.attachments = (await mobilizedApi.listAttachments(id)).data || [];
  } catch (error) {
    state.attachments = [];
    console.warn('[mobilized] Não foi possível carregar os anexos:', error);
  }
  renderItems(); renderTotals();
}

export async function selectMobilized(id) {
  try {
    const row = (await mobilizedApi.get(id)).data;
    if (!row) { notify('Registro não encontrado.', 'error'); return false; }
    fillEditor(row); await loadItems(id); openDetailsModal();
    return true;
  } catch (error) { notify(error.message || 'Erro ao carregar mobilizado.', 'error'); return false; }
}

// Card de item → abre direto o modal do item (sem o modal do mobilizado por trás).
async function loadParentSilently(mobilizedId) {
  const row = (await mobilizedApi.get(mobilizedId)).data;
  if (!row) throw new Error('Registro não encontrado.');
  fillEditor(row); await loadItems(mobilizedId);
}

async function openItemFromCard(row, { copy = false } = {}) {
  try {
    await loadParentSilently(row.mobilized_id);
    const item = state.items.find((entry) => Number(entry.mobilized_item_id) === Number(row.mobilized_item_id));
    if (!item) return notify('Item não encontrado.', 'error');
    state.standaloneItem = false;
    openItemModal(item, { copy });
  } catch (error) { notify(error.message || 'Erro ao abrir o item.', 'error'); }
}

// "Novo item" direto no Grupo/Subgrupo: sem título; o backend guarda o item
// no mobilizado automático daquele Grupo/Subgrupo.
function newStandaloneItem() {
  resetEditor(); renderItems(); renderTotals();
  state.standaloneItem = true;
  const groupId = Number(dom.groupFilter?.value) || null;
  const subgroupId = Number(dom.subgroupFilter?.value) || null;
  openItemModal(null, { groupId, subgroupId, title: 'Novo item' });
}

async function deleteItemFromCard(row) {
  try {
    await loadParentSilently(row.mobilized_id);
    await deleteItem(row);
  } catch (error) { notify(error.message || 'Erro ao excluir o item.', 'error'); }
}

export function newMobilized() {
  // já nasce no Grupo/Subgrupo filtrado na tela
  const groupId = Number(dom.groupFilter?.value) || null;
  const subgroupId = Number(dom.subgroupFilter?.value) || null;
  prepareNew({ groupId, subgroupId }); renderItems(); renderTotals(); openDetailsModal({ focusTitle: true });
}

export async function saveMobilized() {
  const payload = collectMobilized(); const validation = validateMobilized(payload);
  if (validation) return notify(validation, 'warning');
  try {
    const id = Number(fields.mobilized_id.value) || null;
    const output = id ? await mobilizedApi.update(id, payload) : await mobilizedApi.create(payload);
    fillEditor(output.data); renderItems(); renderTotals();
    await loadGroups(); // contagem de mobilizados por grupo no cadastro
    await loadList(!id);
    notify(id ? 'Mobilizado atualizado.' : 'Mobilizado criado. Agora adicione os itens.');
  } catch (error) { notify(error.message || 'Erro ao salvar mobilizado.', 'error'); }
}

async function removeMobilized(row) {
  const id = Number(row?.mobilized_id) || null;
  if (!id) return;
  const ok = await confirmCenter(
    `Excluir o mobilizado "${row.title || `#${id}`}" e todos os seus itens?`,
    { title: 'Excluir mobilizado' },
  );
  if (!ok) return;
  try {
    await mobilizedApi.remove(id);
    if (String(state.selectedId) === String(id)) { closeDetailsModal(); resetEditor(); }
    await loadList(false);
    notify('Mobilizado excluído.');
  } catch (error) { notify(error.message || 'Erro ao excluir mobilizado.', 'error'); }
}

export async function saveItem() {
  const payload = collectItem(); const validation = validateItem(payload);
  if (validation) return notify(validation, 'warning');
  const id = Number(itemFields.mobilized_item_id.value) || null;
  if (state.standaloneItem && !id) {
    try {
      const created = (await mobilizedApi.createStandaloneItem(payload)).data;
      // fica aberto como "Editar item" para já poder enviar a foto
      const parent = (await mobilizedApi.get(created.mobilized_id)).data;
      if (parent) fillEditor(parent);
      await loadItems(created.mobilized_id);
      state.standaloneItem = false;
      itemFields.mobilized_item_id.value = created.mobilized_item_id;
      if (dom.itemModalTitle) dom.itemModalTitle.textContent = 'Editar item';
      await refreshItemImage();
      await loadGroups(); await loadList(false);
      notify('Item criado. Se quiser, envie a foto do item.');
    } catch (error) { notify(error.message || 'Erro ao salvar item.', 'error'); }
    return;
  }
  if (!state.selectedId) return notify('Salve o mobilizado primeiro.', 'warning');
  try {
    if (id) await mobilizedApi.updateItem(id, payload); else await mobilizedApi.createItem(state.selectedId, payload);
    closeItemModal(); await loadItems(state.selectedId); await loadGroups(); await loadList(false);
    notify(id ? 'Item atualizado.' : 'Item adicionado.');
  } catch (error) { notify(error.message || 'Erro ao salvar item.', 'error'); }
}

export async function deleteItem(item) {
  const ok = await confirmCenter(`Excluir o item "${item.description || item.sku || ''}"?`, { title: 'Excluir item' });
  if (!ok) return;
  try {
    await mobilizedApi.removeItem(item.mobilized_item_id);
    await loadItems(state.selectedId); await loadList(false);
    notify('Item excluído.');
  } catch (error) { notify(error.message || 'Erro ao excluir item.', 'error'); }
}

/* ──────────────────────────────────────────────────────────────
   Imagem do item (mobilizedAttachments + GCS)
────────────────────────────────────────────────────────────── */
function primaryAttachment(itemId) {
  return itemId
    ? state.attachments.find((entry) =>
      Number(entry.mobilized_item_id) === itemId && entry.is_primary && entry.status === 'ACTIVE')
    : null;
}

export async function refreshItemImage() {
  const itemId = Number(itemFields.mobilized_item_id.value) || null;
  const attachment = primaryAttachment(itemId);
  setImageWithFallback(
    dom.itemImgPreview,
    itemId ? [itemImageUrl(itemId, attachment?.mobilized_attachment_id || 'sem-foto')] : imageCandidates(itemFields.sku.value),
  );
  if (dom.btnItemSetImageUrl) dom.btnItemSetImageUrl.disabled = !itemId;
  if (dom.btnItemClearImageUrl) dom.btnItemClearImageUrl.disabled = !attachment;
}

async function uploadSelectedImage() {
  const file = itemImageFile.files?.[0];
  const itemId = Number(itemFields.mobilized_item_id.value) || null;
  if (!file) return;
  if (!state.selectedId || !itemId) {
    itemImageFile.value = '';
    return notify('Salve o item antes de enviar a imagem.', 'warning');
  }
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    itemImageFile.value = '';
    return notify('Selecione uma imagem JPG, PNG ou WEBP.', 'warning');
  }
  try {
    const data = new FormData();
    data.append('attachment', file);
    data.append('attachment_type', 'IMAGE');
    data.append('is_primary', 'true');
    const output = await mobilizedApi.uploadItemAttachment(state.selectedId, itemId, data);
    state.attachments = state.attachments.filter((entry) =>
      !(Number(entry.mobilized_item_id) === itemId && entry.is_primary));
    if (output.data) state.attachments.push(output.data);
    await refreshItemImage();
    renderItems();
    notify('Imagem enviada.');
  } catch (error) { notify(error.message || 'Falha ao enviar imagem.', 'error'); }
  finally { itemImageFile.value = ''; }
}

async function clearItemImage() {
  const itemId = Number(itemFields.mobilized_item_id.value) || null;
  const attachment = primaryAttachment(itemId);
  if (!attachment) return notify('Este item não possui imagem enviada.', 'warning');
  const ok = await confirmCenter('Remover a imagem deste item?', { title: 'Remover imagem', confirmLabel: 'Remover' });
  if (!ok) return;
  try {
    await mobilizedApi.removeAttachment(state.selectedId, attachment.mobilized_attachment_id);
    state.attachments = state.attachments.filter((entry) =>
      Number(entry.mobilized_attachment_id) !== Number(attachment.mobilized_attachment_id));
    await refreshItemImage();
    renderItems();
    notify('Imagem removida.');
  } catch (error) { notify(error.message || 'Falha ao remover imagem.', 'error'); }
}

/* ──────────────────────────────────────────────────────────────
   PDF
────────────────────────────────────────────────────────────── */
function openPath(path) {
  if (!path) return;
  const url = /^https?:\/\//i.test(path) ? path : `${API_BASE}${path.startsWith('/') ? '' : '/'}${path}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}
// GET /:id/pdf gera o PDF na hora (não depende de PDF salvo no GCS)
const openGeneratedPdf = (id) => id && openPath(`${MOBILIZED_API}/${id}/pdf`);

function downloadAll() {
  const query = filterQuery();
  query.set('orderBy', `${state.sortColumn} ${state.sortDirection}`);
  openPath(`${MOBILIZED_API}/pdf/all?${query}`);
}

/* ──────────────────────────────────────────────────────────────
   Miniatura da lista → modal com as imagens dos itens
────────────────────────────────────────────────────────────── */
let imageModalRowId = null;

async function openRowImages(row) {
  imageModalRowId = row.mobilized_id;
  const fallback = [{
    index: 0,
    urls: [mobilizedImageUrl(row.mobilized_id)],
    caption: row.title || '',
  }];
  let entries = [];
  try {
    const [itemsOut, attachmentsOut] = await Promise.all([
      mobilizedApi.listItems(row.mobilized_id),
      mobilizedApi.listAttachments(row.mobilized_id),
    ]);
    const items = itemsOut.data || [];
    const images = (attachmentsOut.data || []).filter((entry) =>
      entry.status === 'ACTIVE' && String(entry.attachment_type || '').toUpperCase() === 'IMAGE');
    items.forEach((item) => {
      const own = images.filter((entry) => Number(entry.mobilized_item_id) === Number(item.mobilized_item_id));
      const photo = own.find((entry) => entry.is_primary) || own[0];
      // sem foto enviada: só entra se tiver IMG_PATH/IMG_URL na Observação ou SKU (foto do produto)
      if (!photo && !/IMG_(PATH|URL)\s*:/i.test(item.notes || '') && !String(item.sku || '').trim()) return;
      const urls = [itemImageUrl(item.mobilized_item_id, photo?.mobilized_attachment_id)];
      const extra = [item.model, item.serial_number ? `S/N ${item.serial_number}` : ''].filter(Boolean).join(' · ');
      entries.push({ uploaded: Boolean(photo), urls, caption: [item.description || item.sku || 'Item', extra].filter(Boolean).join(' — ') });
    });
    images.filter((entry) => entry.mobilized_item_id == null).forEach((entry) => {
      entries.push({ uploaded: true, urls: [attachmentFileUrl(entry.mobilized_attachment_id)], caption: row.title || '' });
    });
  } catch (error) {
    console.warn('[mobilized] Não foi possível carregar as imagens:', error);
  }
  // itens só com SKU podem não ter foto no produto: a foto enviada vem primeiro
  entries.sort((a, b) => Number(b.uploaded) - Number(a.uploaded));
  entries = entries.map((entry, index) => ({ ...entry, index }));
  renderImageGallery(row, entries.length ? entries : fallback);
  openImageModal();
}

/* ──────────────────────────────────────────────────────────────
   Eventos
────────────────────────────────────────────────────────────── */
export { loadGroups };

export function setSort({ column, direction }) {
  state.sortColumn = column;
  state.sortDirection = direction;
  return loadList(true);
}

export function bindActions() {
  configureRender({
    select: selectMobilized,
    pdf: openGeneratedPdf,
    remove: removeMobilized,
    image: openRowImages,
    openItem: (row) => openItemFromCard(row),
    copyItemCard: (row) => openItemFromCard(row, { copy: true }),
    deleteItemCard: deleteItemFromCard,
    labelItemCard: (row) => labelItems([row]),
    labelItem: (item) => labelItems([item]),
    editItem: (item) => { state.standaloneItem = false; openItemModal(item); },
    copyItem: (item) => { state.standaloneItem = false; openItemModal(item, { copy: true }); },
    deleteItem,
  });
  bindRowMenus();

  dom.btnNew?.addEventListener('click', newMobilized);
  dom.btnNewItem?.addEventListener('click', newStandaloneItem);
  dom.btnLabelsAll?.addEventListener('click', () => (state.itemRows.length
    ? labelItems(state.itemRows)
    : notify('Nenhum item na tela. Ajuste os filtros.', 'warning')));
  dom.btnItemsLabels?.addEventListener('click', () => labelItems(state.items));
  dom.btnItemLabel?.addEventListener('click', labelCurrentItem);
  dom.viewMode?.addEventListener('change', () => {
    state.viewMode = ['items', 'cards', 'list'].includes(dom.viewMode.value) ? dom.viewMode.value : 'items';
    try { localStorage.setItem('mobilized.viewMode2', state.viewMode); } catch { /* sem storage */ }
    loadList(true);
  });
  bindGroups({ onChanged: () => loadList(false) });
  dom.groupFilter?.addEventListener('change', () => { fillFilterSubgroups(); loadList(true); });
  dom.subgroupFilter?.addEventListener('change', () => loadList(true));
  dom.btnImageOpenMobilized?.addEventListener('click', () => {
    const id = imageModalRowId;
    closeImageModal();
    if (id) selectMobilized(id);
  });
  let qTimer = null;
  dom.q?.addEventListener('input', () => { clearTimeout(qTimer); qTimer = setTimeout(() => loadList(true), 350); });
  dom.btnClearFilters?.addEventListener('click', () => {
    if (dom.q) dom.q.value = '';
    if (dom.statusFilter) dom.statusFilter.value = '';
    if (dom.periodFilter) dom.periodFilter.value = { startDate: '', endDate: '' };
    if (dom.groupFilter) dom.groupFilter.value = '';
    fillFilterSubgroups();
    loadList(true);
  });
  dom.q?.addEventListener('keydown', (event) => { if (event.key === 'Enter') { clearTimeout(qTimer); loadList(true); } });
  dom.statusFilter?.addEventListener('change', () => loadList(true));
  dom.periodFilter?.addEventListener('change', () => loadList(true));

  // rodapé padrão
  dom.btnPrev?.addEventListener('click', () => {
    if (state.offset <= 0) return;
    state.offset = Math.max(0, state.offset - state.limit); loadList();
  });
  dom.btnNext?.addEventListener('click', () => {
    if (state.offset + state.limit >= state.total) return;
    state.offset += state.limit; loadList();
  });
  dom.perPage?.addEventListener('change', () => {
    state.limit = Number(dom.perPage.value) || state.limit; loadList(true);
  });
  if (dom.perPage) state.limit = Number(dom.perPage.value) || state.limit;

  // modal detalhes
  dom.btnSave?.addEventListener('click', (event) => { event.preventDefault(); saveMobilized(); });
  dom.form?.addEventListener('submit', (event) => { event.preventDefault(); saveMobilized(); });
  dom.btnDelete?.addEventListener('click', (event) => { event.preventDefault(); removeMobilized(state.selectedRow); });
  dom.btnAddItem?.addEventListener('click', () => {
    if (!state.selectedId) return notify('Salve o mobilizado primeiro.', 'warning');
    state.standaloneItem = false;
    openItemModal();
  });

  dom.btnPdfDownload?.addEventListener('click', () => openGeneratedPdf(state.selectedId));
  dom.btnOpenPdf?.addEventListener('click', () => openPath(String(state.selectedRow?.pdf_path || '').trim()));
  dom.btnPdfAll?.addEventListener('click', downloadAll);
  dom.btnPdfGenerateUpload?.addEventListener('click', async () => {
    if (!state.selectedId) return notify('Salve o mobilizado primeiro.', 'warning');
    try {
      fillEditor((await mobilizedApi.generatePdf(state.selectedId)).data);
      await loadList(false);
      notify('PDF gerado e salvo.');
    } catch (error) { notify(error.message || 'Falha ao gerar PDF.', 'error'); }
  });
  dom.btnPdfPickUpload?.addEventListener('click', () => (state.selectedId
    ? dom.pdfFile?.click()
    : notify('Salve o mobilizado primeiro.', 'warning')));
  dom.pdfFile?.addEventListener('change', async () => {
    const file = dom.pdfFile.files?.[0]; if (!file || !state.selectedId) return;
    try {
      const data = new FormData(); data.append('pdf', file);
      fillEditor((await mobilizedApi.uploadPdf(state.selectedId, data)).data);
      notify('PDF enviado.');
    } catch (error) { notify(error.message || 'Falha ao enviar PDF.', 'error'); }
    finally { dom.pdfFile.value = ''; }
  });

  // modal item
  dom.btnItemSave?.addEventListener('click', saveItem);
  itemFields.quantity?.addEventListener('input', recalcItemTotal);
  itemFields.unit_price?.addEventListener('input', recalcItemTotal);
  itemFields.sku?.addEventListener('change', refreshItemImage);
  dom.btnItemSetImageUrl?.addEventListener('click', () => {
    if (!Number(itemFields.mobilized_item_id.value)) return notify('Salve o item antes de enviar a imagem.', 'warning');
    itemImageFile.value = '';
    itemImageFile.click();
  });
  itemImageFile.addEventListener('change', uploadSelectedImage);
  dom.btnItemClearImageUrl?.addEventListener('click', clearItemImage);
}
