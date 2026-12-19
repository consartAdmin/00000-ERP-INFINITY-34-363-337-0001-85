import { createSupplier, downloadReport, listAttachments, listSuppliers, removeSupplier,
  removeSupplierAttachment, updateSupplier, uploadSupplierAttachment } from './suppliers.api.js';
import sefazApi from './suppliers.sefazApi.js?v=6';
import { suppliersState as state } from './suppliers.state.js';
import { collectSupplierPayload } from './suppliers.form.js?v=9';
import { renderAttachments, renderLoading, renderPagination, renderSuppliers } from './suppliers.render.js?v=8';
import { validateSupplier } from './suppliers.validation.js';
import { rememberSegments, revealFieldTab } from './suppliers.tabs.js?v=9';
import { askConfirm, formatCep, formatCnpj, onlyDigits, qs, showToast } from './suppliers.utils.js';
import { formatCpfCnpj } from '/public/includes/js/documentMask.js';

export async function loadSuppliers() {
  renderLoading();
  try {
    const params = new URLSearchParams({ page: state.page, limit: state.limit, sort: state.sort, dir: state.dir });
    if (state.search) params.set('q', state.search);
    if (state.status) params.set('status', state.status);
    const data = await listSuppliers(params);
    state.total = Number(data?.total || 0); state.page = Number(data?.page || 1);
    state.limit = Number(data?.limit || state.limit);
    const rows = Array.isArray(data?.rows) ? data.rows : [];
    renderSuppliers(rows); renderPagination(); rememberSegments(rows);
  } catch (error) { renderSuppliers([]); await showToast(error.message || 'Erro ao carregar fornecedores.', 'error'); }
}
export async function saveSupplier(event) {
  event.preventDefault();
  const { id, payload } = collectSupplierPayload(event.currentTarget);
  const validation = validateSupplier(payload);
  if (!validation.valid) { revealFieldTab(qs(validation.field)); await showToast(validation.message, 'warning'); qs(validation.field)?.focus(); return; }
  try {
    const saved = id ? await updateSupplier(id, payload) : await createSupplier(payload);
    // O modal continua aberto depois de salvar (fecha só no X / Cancelar).
    // Fornecedor novo passa a ser edição: próximos "Salvar" atualizam e já aceita anexos.
    const savedId = Number(id || saved?.supplier_id || saved?.id) || null;
    if (!id && savedId) {
      if (qs('#supplier_id')) qs('#supplier_id').value = String(savedId);
      state.currentSupplierId = savedId;
      if (qs('#modalTitle')) qs('#modalTitle').textContent = `Editar Fornecedor #${savedId}`;
      lastCnpj = `${savedId}|${onlyDigits(qs('#tax_id')?.value)}`;
    }
    await showToast(id ? 'Fornecedor atualizado com sucesso.' : 'Fornecedor criado com sucesso.', 'success');
    await loadSuppliers();
  } catch (error) { await showToast(error.message || 'Erro ao salvar fornecedor.', 'error'); }
}
export async function deleteSupplier(id) {
  if (!id || !await askConfirm(`Deseja excluir o fornecedor #${id}?`, 'Excluir fornecedor')) return;
  try {
    await removeSupplier(id);
    if ((state.page - 1) * state.limit >= Math.max(state.total - 1, 0) && state.page > 1) state.page -= 1;
    await showToast('Fornecedor deletado com sucesso.', 'success'); await loadSuppliers();
  } catch (error) { await showToast(error.message || 'Erro ao deletar fornecedor.', 'error'); }
}
export async function uploadAttachments(files) {
  if (!state.currentSupplierId) { await showToast('Salve o fornecedor antes de enviar anexos.', 'warning'); return; }
  try {
    for (const file of files) await uploadSupplierAttachment(state.currentSupplierId, file);
    renderAttachments(await listAttachments(state.currentSupplierId));
    await showToast('Anexo enviado com sucesso.', 'success');
  } catch (error) { await showToast(error.message || 'Erro ao enviar anexo.', 'error'); }
}
export async function deleteAttachment(id) {
  if (!id || !await askConfirm('Deseja excluir este anexo?', 'Excluir anexo')) return;
  try {
    await removeSupplierAttachment(state.currentSupplierId, id);
    renderAttachments(await listAttachments(state.currentSupplierId));
    await showToast('Anexo excluído.', 'success');
  } catch (error) { await showToast(error.message || 'Erro ao excluir anexo.', 'error'); }
}
export async function exportSuppliers(format, button) {
  button.disabled = true;
  try {
    const params = new URLSearchParams({ sort: state.sort, dir: state.dir });
    if (state.search) params.set('q', state.search);
    const response = await downloadReport(format, params);
    const blobUrl = URL.createObjectURL(await response.blob());
    const link = document.createElement('a'); link.href = blobUrl;
    link.download = `fornecedores-${new Date().toISOString().slice(0, 10)}.${format === 'pdf' ? 'pdf' : 'xlsx'}`;
    document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  } catch (error) { await showToast(error.message, 'error'); } finally { button.disabled = false; }
}
let lastCnpj = '';
let lookupSeq = 0;
const CNPJ_FIELD_LABELS = {
  name: 'Razão Social', trade_name: 'Nome Fantasia', phone: 'Telefone', email: 'Email',
  postal_code: 'CEP', address_street_type: 'Logradouro', address_street: 'Endereço', address_number: 'Número',
  address_complement: 'Complemento', address_district: 'Bairro', city: 'Cidade', state: 'Estado',
  person_type: 'Tipo de Pessoa', ie_indicator: 'Indicador IE', state_registration: 'Inscrição Estadual',
  tax_regime: 'Regime Tributário', cnae: 'CNAE Principal', ibge_city_code: 'Cód. IBGE Cidade',
};
// Campos que a Receita costuma não ter: avisamos quando vierem vazios.
const OPTIONAL_FROM_RECEITA = ['trade_name', 'phone', 'email'];
function setLookupLoading(loading) {
  const input = qs('#tax_id'); const label = document.querySelector('label[for="tax_id"]');
  if (input) { input.readOnly = loading; input.setAttribute('aria-busy', String(loading)); }
  if (label) label.textContent = loading ? 'CNPJ / CPF (consultando...)' : 'CNPJ / CPF';
}
// Fornecedor novo: os dados da consulta substituem o que estiver no modal.
// Fornecedor existente: só completa os campos vazios (não sobrescreve cadastro).
function applyCnpjValues(values, overwrite) {
  const filled = [];
  Object.entries(values).forEach(([id, value]) => {
    const field = qs(`#${id}`); const text = String(value ?? '').trim();
    if (!field || !text) return;
    if (!overwrite && String(field.value ?? '').trim()) return;
    if (field.tagName === 'SELECT' && ![...field.options].some((o) => o.value === text)) return;
    if (field.value === text) return;
    field.value = text; field.dispatchEvent(new Event('change', { bubbles: true }));
    filled.push(CNPJ_FIELD_LABELS[id] || id);
  });
  return filled;
}
export async function lookupCnpj() {
  const input = qs('#tax_id'); const cnpj = onlyDigits(input?.value);
  const supplierId = String(qs('#supplier_id')?.value || '').trim();
  // A chave inclui o fornecedor aberto: o mesmo CNPJ em outro modal consulta de novo.
  const key = `${supplierId}|${cnpj}`;
  if (cnpj.length !== 14 || key === lastCnpj) return; lastCnpj = key;
  const seq = ++lookupSeq; const isNew = !supplierId;
  setLookupLoading(true);
  try {
    const data = await sefazApi.searchSefazByCnpj({ cnpj, uf: null });
    if (seq !== lookupSeq) return;
    const values = { name: data.razao_social || data.nome || data.fantasia, trade_name: data.fantasia,
      phone: data.telefone, email: data.email, postal_code: formatCep(data.cep), address_street_type: data.tipo_logradouro,
      address_street: data.logradouro, address_number: data.numero, address_complement: data.complemento,
      address_district: data.bairro, city: data.municipio, state: data.uf,
      // aba Fiscal
      person_type: data.tipo_pessoa, ie_indicator: data.indicador_ie, state_registration: data.inscricao_estadual,
      tax_regime: data.regime_tributario, cnae: data.cnae, ibge_city_code: data.codigo_ibge };
    const filled = applyCnpjValues(values, isNew);
    const situacao = data.situacao && String(data.situacao).toUpperCase() !== 'ATIVA' ? ` Situação na Receita: ${String(data.situacao).toUpperCase()}.` : '';
    // Edição em que nada mudou (ex.: só passou pelo campo CNPJ): sem aviso.
    if (!filled.length && !isNew && !situacao) return;
    const missing = OPTIONAL_FROM_RECEITA.filter((id) => !String(values[id] ?? '').trim()).map((id) => CNPJ_FIELD_LABELS[id]);
    let message = filled.length
      ? `Preenchido pela consulta do CNPJ: ${filled.join(', ')}.`
      : 'Consulta feita. Os campos já estavam preenchidos e foram mantidos.';
    if (missing.length) message += ` A Receita não informa ${missing.join(', ')} para este CNPJ.`;
    await showToast(message + situacao, situacao ? 'warning' : 'success');
  } catch (error) {
    if (seq !== lookupSeq) return; lastCnpj = '';
    console.warn('[suppliers] CNPJ:', error.message); await showToast(error.message || 'CNPJ não localizado.', 'warning');
  } finally { if (seq === lookupSeq) setLookupLoading(false); }
}
export function formatCnpjInput(event) {
  event.currentTarget.value = formatCpfCnpj(event.currentTarget.value, { partial: true });
  if (onlyDigits(event.currentTarget.value).length !== 14) lastCnpj = '';
}
