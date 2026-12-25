// ╔════════════════════════════════════════════════════════════╗
// ║ implementationConsart.checklist.js — Checklist do cliente   ║
// ║ Módulos por área, ✔ para concluir, modal de documentos e    ║
// ║ detalhes (situação, responsável, treinamento, observação).  ║
// ╚════════════════════════════════════════════════════════════╝

import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';
import * as api from './implementationConsart.api.js?v=impl-03';
import { state } from './implementationConsart.state.js';
import {
  $, esc, norm, dateBR, isoDay, pill, bar, statusPill, ITEM_STATUS, TRAINING, PROJECT_STATUS,
  showToast, askConfirm, openModal, closeModal, pickFile, userOptions,
} from './implementationConsart.utils.js';

const findItem = (id) => state.items.find((i) => Number(i.item_id) === Number(id));

export async function openChecklist(projectId) {
  try {
    const res = await api.getProject(projectId);
    state.current = res.data;
    state.items = res.items || [];
    $('ckArea').innerHTML = '<option value="">Todas</option>' + [...new Set(state.items.map((i) => i.area))].map((a) => `<option>${esc(a)}</option>`).join('');
    state.onShowView?.('checklist');
    renderChecklist();
  } catch (error) {
    showToast(error.message, 'error');
  }
}

export async function reloadChecklist() {
  if (!state.current) return;
  const res = await api.getProject(state.current.project_id);
  state.current = res.data;
  state.items = res.items || [];
  renderChecklist();
}

function renderHeader() {
  const p = state.current;
  const pct = p.items_total ? Math.round((p.items_done / p.items_total) * 100) : 0;
  $('ckCustomer').textContent = p.customer_name;
  $('ckMeta').textContent = [
    p.contract_label || 'Sem contrato',
    p.start_date ? `início ${dateBR(p.start_date)}` : null,
    p.due_date ? `previsão ${dateBR(p.due_date)}` : null,
    p.responsible_name ? `responsável ${p.responsible_name}` : null,
  ].filter(Boolean).join(' · ');
  $('ckKpis').innerHTML = `${bar(pct)} ${pill(`${p.items_done} concluídos`, 'success')} ${pill(`${p.items_doing} em andamento`, 'info')} ${pill(`${p.items_todo} não iniciados`, 'warning')}`
    + (p.items_excluded ? ` ${pill(`${p.items_excluded} não contratados`, 'danger')}` : '')
    + ` ${statusPill(PROJECT_STATUS, p.is_late ? 'LATE' : p.status)}`;
  $('btnProjectDemands').textContent = p.open_demands ? `Demandas (${p.open_demands})` : 'Demandas';
}

function docsCell(item) {
  const docs = Array.isArray(item.docs) ? item.docs : [];
  if (!docs.length) return '<span class="impl-muted">—</span>';
  return docs.map((d) => {
    const missing = d.status === 'PENDENTE';
    return `<span class="impl-doc${missing ? ' is-missing' : ''}" title="${d.scope === 'MODULE' ? 'Documento padrão do módulo' : 'Documento do cliente'}">${missing ? '⚠' : '📄'} ${esc(d.title)}</span>`;
  }).join('');
}

function trainingCell(item) {
  if (!item.training_status) return '—';
  const [label, tone] = TRAINING[item.training_status] || [item.training_status, 'primary'];
  return pill(item.training_date ? `${label} ${dateBR(item.training_date).slice(0, 5)}` : label, tone);
}

export function renderChecklist() {
  if (!state.current) return;
  renderHeader();
  const q = norm($('ckSearch').value);
  const area = $('ckArea').value;
  const st = $('ckStatus').value;
  const kind = $('ckKind')?.value || '';
  const rows = state.items.filter((i) => {
    if (st === 'REMOVED') return i.is_removed && (!area || i.area === area);
    if (i.is_removed) return false;
    if (area && i.area !== area) return false;
    if (kind && i.item_kind !== kind) return false;
    if (q && !norm(`${i.module_name} ${i.where || ''}`).includes(q)) return false;
    if (st === 'CONTRACTED') return i.status !== 'NAO_CONTRATADO';
    if (st === 'PENDING') return i.status === 'NAO_INICIADO' || i.status === 'EM_ANDAMENTO';
    if (st) return i.status === st;
    return true;
  });

  const active = state.items.filter((i) => !i.is_removed);
  const contracted = active.filter((i) => i.status !== 'NAO_CONTRATADO');
  $('ckInfo').textContent = `${rows.length} de ${active.length} itens`;

  if (!rows.length) {
    $('ckBody').innerHTML = '<tr><td colspan="8" class="text-center text-muted">Nenhum módulo com esse filtro.</td></tr>';
    return;
  }
  let html = '';
  let lastArea = null;
  rows.forEach((i) => {
    if (i.area !== lastArea) {
      lastArea = i.area;
      const inArea = contracted.filter((x) => x.area === i.area);
      const done = inArea.filter((x) => x.status === 'CONCLUIDO').length;
      html += `<tr class="impl-area" data-area="${esc(i.area)}"><td colspan="8">${esc(i.area)} <span>· ${done} de ${inArea.length} concluídos</span>${st === 'REMOVED' ? '' : ` <button type="button" class="impl-area-edit" data-edit-area="${esc(i.area)}" title="Editar esta área só nesta implantação">✎ Editar área</button>`}</td></tr>`;
    }
    const off = i.status === 'NAO_CONTRATADO' || i.is_removed;
    html += `
      <tr data-id="${i.item_id}" class="${off ? 'impl-off' : ''}">
        <td><input type="checkbox" class="impl-check" data-toggle="${i.item_id}" ${i.status === 'CONCLUIDO' ? 'checked' : ''} ${off ? 'disabled' : ''} title="Marcar como concluído"></td>
        <td class="th-left" style="text-align:left">${i.item_kind === 'PARAMETRO' ? '<span class="impl-kind" title="Parâmetro ou configuração do sistema">⚙ Parâmetro</span> ' : ''}<b>${esc(i.module_name)}</b>${i.module_key ? '' : ' <span class="impl-muted">(etapa)</span>'}${i.where ? `<span class="impl-where">${esc(i.where)}</span>` : ''}</td>
        <td>${i.is_removed ? pill('Retirado', 'danger') : statusPill(ITEM_STATUS, i.status)}</td>
        <td>${esc(i.responsible_name || '—')}</td>
        <td>${dateBR(i.completed_at)}</td>
        <td class="th-left">${off ? '—' : docsCell(i)}</td>
        <td>${off ? '—' : trainingCell(i)}</td>
        <td class="th-left impl-muted">${esc(i.notes || '')}</td>
      </tr>`;
  });
  $('ckBody').innerHTML = html;
}

async function setItemStatus(item, status) {
  try {
    await api.updateItem(item.item_id, { status });
    await reloadChecklist();
  } catch (error) {
    showToast(error.message, 'error');
    renderChecklist();
  }
}

/* ── Modal do módulo (documentos + detalhes) ─────────────────── */

function docRow(d) {
  const st = d.status === 'PADRAO' ? pill('Padrão', 'primary') : d.status === 'PENDENTE' ? pill('Pendente', 'warning') : pill('Recebido', 'success');
  const actions = [
    d.has_file ? `<button type="button" class="btn btn-toolbar btn-sm" data-doc-open="${d.doc_id}">Abrir</button>` : '',
    !d.has_file ? `<button type="button" class="btn btn-new btn-sm" data-doc-attach="${d.doc_id}">Anexar</button>` : '',
    `<button type="button" class="btn btn-cancel btn-sm" data-doc-del="${d.doc_id}" title="Excluir">✕</button>`,
  ].join(' ');
  return `<tr><td class="th-left"><b>${esc(d.title)}</b>${d.original_name && d.original_name !== d.title ? `<span class="impl-sub">${esc(d.original_name)}</span>` : ''}</td>
    <td>${esc(d.doc_type || '—')}</td><td>${esc(d.uploaded_by_name || '—')}</td><td>${d.has_file ? dateBR(d.updated_at) : '—'}</td><td>${st}</td>
    <td style="white-space:nowrap">${actions}</td></tr>`;
}

async function renderItemDocs() {
  const item = state.itemModal.item;
  const res = await api.getItemDocs(item.item_id);
  $('imStdSection').hidden = !item.module_key;
  $('imStdBody').innerHTML = res.standard.length ? res.standard.map(docRow).join('')
    : '<tr><td colspan="6" class="text-center text-muted">Nenhum documento padrão. Anexe o manual ou o modelo de planilha do módulo: ele aparece para todos os clientes.</td></tr>';
  $('imCliBody').innerHTML = res.customer.length ? res.customer.map(docRow).join('')
    : '<tr><td colspan="6" class="text-center text-muted">Nenhum documento deste cliente.</td></tr>';
}

export async function openItemModal(item) {
  if (!item) return;
  state.itemModal.item = item;
  $('itemModalTitle').textContent = item.module_name;
  $('itemModalCaption').textContent = `${state.current.customer_name} · área ${item.area}`;
  $('imStatus').value = item.status;
  $('imResponsible').innerHTML = userOptions(state.users, item.responsible_id);
  $('imCompleted').value = isoDay(item.completed_at);
  $('imTraining').value = item.training_status || '';
  $('imTrainingDate').value = isoDay(item.training_date);
  $('imNotes').value = item.notes || '';
  $('imStdBody').innerHTML = '<tr><td colspan="6" class="text-center text-muted">Carregando…</td></tr>';
  $('imCliBody').innerHTML = '';
  openModal($('itemModal'));
  try { await renderItemDocs(); } catch (error) { showToast(error.message, 'error'); }
}

async function saveItem() {
  const item = state.itemModal.item;
  const respOpt = $('imResponsible').selectedOptions[0];
  const btn = $('imSave');
  btn.disabled = true;
  try {
    await api.updateItem(item.item_id, {
      status: $('imStatus').value,
      responsible_id: $('imResponsible').value || null,
      responsible_name: $('imResponsible').value ? respOpt?.textContent : null,
      completed_at: $('imCompleted').value || null,
      training_status: $('imTraining').value || null,
      training_date: $('imTrainingDate').value || null,
      notes: $('imNotes').value,
    });
    closeModal($('itemModal'));
    await reloadChecklist();
  } catch (error) {
    showToast(error.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

async function uploadDoc(scope) {
  const file = await pickFile();
  if (!file) return;
  try {
    await api.createItemDoc(state.itemModal.item.item_id, { scope, file });
    await renderItemDocs();
    await reloadChecklist();
  } catch (error) { showToast(error.message, 'error'); }
}

async function askDocument() {
  const title = await showCenterModal({
    variant: 'info',
    title: 'Pedir documento ao cliente',
    message: '<div class="fields fields-h-5 fields-w-full fields-font-3"><label for="askDocTitle">Nome do documento</label><input id="askDocTitle" type="text" maxlength="200" placeholder="Ex.: Planilha de produtos preenchida"></div>',
    allowHtml: true,
    timeoutMs: null,
    buttons: [
      { label: 'Cancelar', variant: 'cancel', action: () => null },
      { label: 'Adicionar como pendente', variant: 'ok', action: () => String(document.getElementById('askDocTitle')?.value || '').trim() || null },
    ],
  }).catch(() => null);
  if (!title) return;
  try {
    await api.createItemDoc(state.itemModal.item.item_id, { scope: 'CUSTOMER', title });
    await renderItemDocs();
    await reloadChecklist();
  } catch (error) { showToast(error.message, 'error'); }
}

async function onDocsClick(e) {
  const open = e.target.closest('[data-doc-open]');
  const attach = e.target.closest('[data-doc-attach]');
  const del = e.target.closest('[data-doc-del]');
  if (open) api.openAuthed(api.docUrl(open.dataset.docOpen)).catch((error) => showToast(error.message, 'error'));
  if (attach) {
    const file = await pickFile();
    if (!file) return;
    try { await api.attachDocFile(attach.dataset.docAttach, file); await renderItemDocs(); await reloadChecklist(); } catch (error) { showToast(error.message, 'error'); }
  }
  if (del) {
    if (!(await askConfirm('Excluir este documento?', 'Excluir documento', 'Excluir'))) return;
    try { await api.removeDoc(del.dataset.docDel); await renderItemDocs(); await reloadChecklist(); } catch (error) { showToast(error.message, 'error'); }
  }
}

async function addStep() {
  const areas = [...new Set(state.items.map((i) => i.area)), 'Outros'];
  const result = await showCenterModal({
    variant: 'info',
    title: 'Nova etapa no checklist',
    message: `<div class="fields fields-h-5 fields-w-full fields-font-3"><label for="stepName">Etapa</label><input id="stepName" type="text" maxlength="200" placeholder="Ex.: Migração do sistema antigo"></div>
      <div class="fields fields-h-5 fields-w-full fields-font-3" style="margin-top:6px"><label for="stepArea">Área</label><select id="stepArea">${[...new Set(areas)].map((a) => `<option>${esc(a)}</option>`).join('')}</select></div>`,
    allowHtml: true,
    timeoutMs: null,
    buttons: [
      { label: 'Cancelar', variant: 'cancel', action: () => null },
      { label: 'Adicionar', variant: 'ok', action: () => ({ module_name: document.getElementById('stepName')?.value, area: document.getElementById('stepArea')?.value }) },
    ],
  }).catch(() => null);
  if (!result || !String(result.module_name || '').trim()) return;
  try {
    await api.addItem(state.current.project_id, result);
    await openChecklist(state.current.project_id);
  } catch (error) { showToast(error.message, 'error'); }
}

async function removeStep(item) {
  if (!(await askConfirm(`Excluir a etapa "${esc(item.module_name)}"?`, 'Excluir etapa', 'Excluir'))) return;
  try { await api.removeItem(item.item_id); await reloadChecklist(); } catch (error) { showToast(error.message, 'error'); }
}


/* ── Editar área (só nesta implantação) ───────────────────────── */

const KIND_LABEL = { MODULO: 'Módulo', PARAMETRO: '⚙ Parâmetro', ETAPA: 'Etapa' };

function renderAreaModal() {
  const m = state.areaModal;
  const visible = m.items.filter((it) => !it.remove);
  $('amBody').innerHTML = visible.length ? visible.map((it, idx) => `
    <tr data-key="${it.key}">
      <td style="white-space:nowrap">
        <button type="button" class="btn btn-toolbar btn-sm" data-am-up="${it.key}" ${idx === 0 ? 'disabled' : ''} title="Subir">↑</button>
        <button type="button" class="btn btn-toolbar btn-sm" data-am-down="${it.key}" ${idx === visible.length - 1 ? 'disabled' : ''} title="Descer">↓</button>
      </td>
      <td class="th-left" style="text-align:left"><input type="text" class="impl-am-name" data-am-name="${it.key}" maxlength="200" value="${esc(it.module_name)}" placeholder="Nome do item">
        ${it.where ? `<span class="impl-where">${esc(it.where)}</span>` : ''}</td>
      <td>${it.isNew ? 'Novo' : (KIND_LABEL[it.item_kind] || '—')}</td>
      <td><button type="button" class="btn btn-cancel btn-sm" data-am-del="${it.key}" title="${it.module_key ? 'Retirar desta implantação (dá para voltar em Situação > Retirados)' : 'Excluir'}">${it.module_key ? 'Retirar' : 'Excluir'}</button></td>
    </tr>`).join('')
    : '<tr><td colspan="4" class="text-center text-muted">Nenhum item. Use ＋ Item para incluir.</td></tr>';
  const removed = m.items.filter((it) => it.remove && !it.isNew).length;
  $('amInfo').textContent = `Vale só para esta implantação. Os outros clientes não mudam.${removed ? ` ${removed} item(ns) sai(em) ao salvar.` : ''}${m.move ? ` A área vai ${m.move === 'up' ? 'subir' : 'descer'} uma posição.` : ''}`;
}

export function openAreaModal(area) {
  const items = state.items.filter((i) => i.area === area && !i.is_removed);
  let n = 0;
  state.areaModal = {
    area,
    move: null,
    items: items.map((i) => ({ key: `i${i.item_id}`, item_id: i.item_id, module_key: i.module_key, module_name: i.module_name, item_kind: i.item_kind, where: i.where })),
    nextKey: () => `n${(n += 1)}`,
  };
  $('areaModalTitle').textContent = `Editar área: ${area}`;
  $('areaModalCaption').textContent = `${state.current.customer_name} · só nesta implantação`;
  $('amName').value = area;
  renderAreaModal();
  openModal($('areaModal'));
}

function syncAreaNames() {
  document.querySelectorAll('#amBody [data-am-name]').forEach((inp) => {
    const it = state.areaModal.items.find((x) => x.key === inp.dataset.amName);
    if (it) it.module_name = inp.value;
  });
}

function onAreaModalClick(e) {
  const m = state.areaModal;
  if (!m) return;
  const up = e.target.closest('[data-am-up]');
  const down = e.target.closest('[data-am-down]');
  const del = e.target.closest('[data-am-del]');
  if (!up && !down && !del) return;
  syncAreaNames();
  const key = (up || down || del).dataset.amUp || (up || down || del).dataset.amDown || (up || down || del).dataset.amDel;
  const visible = m.items.filter((it) => !it.remove);
  const idx = visible.findIndex((it) => it.key === key);
  if (del) {
    const it = visible[idx];
    if (it.isNew) m.items = m.items.filter((x) => x !== it);
    else it.remove = true;
  } else {
    const j = up ? idx - 1 : idx + 1;
    if (j < 0 || j >= visible.length) return;
    const a = m.items.indexOf(visible[idx]);
    const b = m.items.indexOf(visible[j]);
    [m.items[a], m.items[b]] = [m.items[b], m.items[a]];
  }
  renderAreaModal();
}

async function saveAreaModal() {
  const m = state.areaModal;
  syncAreaNames();
  const name = String($('amName').value || '').trim();
  if (!name) { showToast('Informe o nome da área.', 'error'); return; }
  const keep = m.items.filter((it) => !it.remove);
  if (keep.some((it) => !String(it.module_name || '').trim())) { showToast('Preencha o nome de todos os itens.', 'error'); return; }
  const btn = $('amSave');
  btn.disabled = true;
  try {
    // Novos itens entram no fim; depois a ordem é aplicada pela lista completa.
    await api.saveArea(state.current.project_id, {
      area: m.area,
      name,
      move: m.move,
      items: keep.filter((it) => !it.isNew).map((it) => ({ item_id: it.item_id, module_name: it.module_name })),
      remove: m.items.filter((it) => it.remove && !it.isNew).map((it) => it.item_id),
      add: keep.filter((it) => it.isNew).map((it) => it.module_name),
    });
    closeModal($('areaModal'));
    state.areaModal = null;
    await openChecklist(state.current.project_id);
    if ($('ckArea').value && $('ckArea').value === m.area) $('ckArea').value = name;
    showToast('Área salva nesta implantação.', 'success');
  } catch (error) {
    showToast(error.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

async function restoreItem(item) {
  try { await api.updateItem(item.item_id, { is_removed: false }); await reloadChecklist(); } catch (error) { showToast(error.message, 'error'); }
}

async function removeCatalogItem(item) {
  if (!(await askConfirm(`Retirar "${item.module_name}" desta implantação? Os outros clientes não mudam. Dá para voltar em Situação > Retirados.`, 'Retirar item', 'Retirar'))) return;
  try { await api.removeItem(item.item_id); await reloadChecklist(); } catch (error) { showToast(error.message, 'error'); }
}

export function bindChecklist() {
  $('btnBackProjects').addEventListener('click', () => { state.current = null; state.onShowView?.('projects'); state.onReloadProjects?.(); });
  $('btnEditProject').addEventListener('click', () => state.onEditProject?.(state.current));
  $('btnProjectPdf').addEventListener('click', () => api.openAuthed(api.projectPdfUrl(state.current.project_id)).catch((error) => showToast(error.message, 'error')));
  $('btnProjectDemands').addEventListener('click', () => state.onShowDemands?.({ customerId: state.current.customer_id }));
  $('btnAddItem').addEventListener('click', addStep);
  ['ckSearch', 'ckArea', 'ckKind', 'ckStatus'].forEach((id) => $(id).addEventListener(id === 'ckSearch' ? 'input' : 'change', renderChecklist));

  $('ckBody').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-edit-area]');
    if (btn) openAreaModal(btn.dataset.editArea);
  });
  $('amBody').addEventListener('click', onAreaModalClick);
  $('amSave').addEventListener('click', saveAreaModal);
  $('amUp').addEventListener('click', () => { state.areaModal.move = state.areaModal.move === 'down' ? null : 'up'; renderAreaModal(); });
  $('amDown').addEventListener('click', () => { state.areaModal.move = state.areaModal.move === 'up' ? null : 'down'; renderAreaModal(); });
  $('amAdd').addEventListener('click', () => {
    syncAreaNames();
    state.areaModal.items.push({ key: state.areaModal.nextKey(), isNew: true, module_name: '', item_kind: 'ETAPA' });
    renderAreaModal();
    const inputs = document.querySelectorAll('#amBody [data-am-name]');
    inputs[inputs.length - 1]?.focus();
  });

  $('ckBody').addEventListener('change', (e) => {
    const cb = e.target.closest('[data-toggle]');
    if (!cb) return;
    const item = findItem(cb.dataset.toggle);
    if (item) setItemStatus(item, cb.checked ? 'CONCLUIDO' : 'EM_ANDAMENTO');
  });

  $('imSave').addEventListener('click', saveItem);
  $('imAddStd').addEventListener('click', () => uploadDoc('MODULE'));
  $('imAddCli').addEventListener('click', () => uploadDoc('CUSTOMER'));
  $('imAskDoc').addEventListener('click', askDocument);
  $('imStdBody').addEventListener('click', onDocsClick);
  $('imCliBody').addEventListener('click', onDocsClick);
  $('imStatus').addEventListener('change', () => {
    if ($('imStatus').value === 'CONCLUIDO' && !$('imCompleted').value) $('imCompleted').value = new Date().toISOString().slice(0, 10);
  });

  bindRowContextMenu($('ckBody'), {
    rowSelector: 'tr[data-id]',
    onDoubleClick: (tr) => openItemModal(findItem(tr.dataset.id)),
    getItems: (tr) => {
      const item = findItem(tr.dataset.id);
      if (!item) return [];
      if (item.is_removed) return [{ label: 'Voltar para o checklist', icon: 'add', onSelect: () => restoreItem(item) }];
      const list = [
        { label: 'Documentos e detalhes', icon: 'document', onSelect: () => openItemModal(item) },
      ];
      if (item.status !== 'CONCLUIDO' && item.status !== 'NAO_CONTRATADO') list.push({ label: 'Marcar como concluído', icon: 'confirm', onSelect: () => setItemStatus(item, 'CONCLUIDO') });
      if (item.status === 'NAO_INICIADO') list.push({ label: 'Marcar em andamento', icon: 'play', onSelect: () => setItemStatus(item, 'EM_ANDAMENTO') });
      if (item.status === 'NAO_CONTRATADO') list.push({ label: 'Incluir no checklist', icon: 'add', onSelect: () => setItemStatus(item, 'NAO_INICIADO') });
      else list.push({ label: 'Não contratado', icon: 'cancel', onSelect: () => setItemStatus(item, 'NAO_CONTRATADO') });
      list.push({ label: 'Nova demanda deste módulo', icon: 'add', onSelect: () => state.onNewDemand?.({
        customer: { id: state.current.customer_id, name: state.current.customer_name, tax_id: state.current.customer_tax_id },
        projectId: state.current.project_id, moduleName: item.module_name,
      }) });
      list.push({ label: 'Editar área deste item', icon: 'edit', onSelect: () => openAreaModal(item.area) });
      if (!item.module_key) list.push({ label: 'Excluir etapa', icon: 'delete', danger: true, onSelect: () => removeStep(item) });
      else list.push({ label: 'Retirar desta implantação', icon: 'delete', danger: true, onSelect: () => removeCatalogItem(item) });
      return list;
    },
  });
}
