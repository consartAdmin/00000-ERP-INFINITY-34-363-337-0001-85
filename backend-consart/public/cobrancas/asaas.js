/* ╔══════════════════════════════════════════════════════════════════════╗
   ║ asaas.js — Frontend das cobranças Asaas                             ║
   ║ CONSART ERP | API: /api/integracoes/asaas                            ║
   ╚══════════════════════════════════════════════════════════════════════╝ */

import { Modal } from '/public/includes/js/modal.js';
import { actionIconsHtml } from '/public/includes/js/actionIcons.js';
import { openCustomersModalSearch } from '/public/modalsSearch/customersModalSearch.js';

Modal.setup();

const API_BASE = `${window.apiBase || ''}/api/integracoes/asaas`;

const STATUS_LABELS = {
    RECEIVED: 'Pago',
    RECEIVED_IN_CASH: 'Pago em dinheiro',
    CONFIRMED: 'Confirmado',
    PENDING: 'À vencer',
    OVERDUE: 'Vencido',
    CANCELLED: 'Cancelado',
    DELETED: 'Excluído',
    REFUNDED: 'Estornado',
};

const BILLING_LABELS = {
    BOLETO: 'Boleto',
    PIX: 'PIX',
    CREDIT_CARD: 'Cartão de crédito',
    DEBIT_CARD: 'Cartão de débito',
    UNDEFINED: 'Cliente escolhe',
};

const state = {
    page: 1,
    limit: 20,
    cobrancas: [],
};

const $ = (selector) => document.querySelector(selector);

const el = {
    filtroStatus: $('#filtroStatus'),
    tipoData: $('#tipoData'),
    dataInicio: $('#dataInicio'),
    dataFim: $('#dataFim'),
    sort: $('#sort'),
    order: $('#order'),
    btnApplyFilters: $('#btnApplyFilters'),
    btnClearFilters: $('#btnClearFilters'),
    btnNew: $('#btnNew'),
    btnTestConnection: $('#btnTestConnection'),
    asaasStatus: $('#asaasStatus'),
    tableBody: $('#cobrancasTableBody'),
    rowsPerPage: $('#rowsPerPage'),
    paginationInfo: $('#paginationInfo'),
    pageInfo: $('#pageInfo'),
    btnPrevious: $('#btnPrevious'),
    btnNext: $('#btnNext'),
    totalPago: $('#totalPago'),
    totalAvencer: $('#totalAvencer'),
    totalVencido: $('#totalVencido'),
    valorConfirmado: $('#valorConfirmado'),
    valorLiquido: $('#valorLiquido'),
    qtdClientesConfirmados: $('#qtdClientesConfirmados'),
    qtdCobrancasConfirmadas: $('#qtdCobrancasConfirmadas'),
    saldoConta: $('#saldoConta'),
    cobrancaModal: $('#cobrancaModal'),
    form: $('#cobrancaForm'),
    clienteId: $('#clienteId'),
    clienteNome: $('#clienteNomeSelecionado'),
    descricao: $('#descricao'),
    valor: $('#valor'),
    vencimento: $('#vencimento'),
    formaPagamento: $('#formaPagamento'),
    formError: $('#formError'),
    btnSave: $('#btnSave'),
    btnSaveLabel: $('#btnSaveLabel'),
    btnAbrirModalClientes: $('#btnAbrirModalClientes'),
};

/* ---------------------------------------------------------------------- */
/* Helpers                                                                */
/* ---------------------------------------------------------------------- */
function escapeHtml(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#039;');
}

function formatMoney(value) {
    const num = Number.parseFloat(value);
    return (Number.isNaN(num) ? 0 : num).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatDate(value) {
    if (!value) return '—';
    const [y, m, d] = String(value).slice(0, 10).split('-');
    return y && m && d ? `${d}/${m}/${y}` : '—';
}

function plural(n, singular, pluralWord) {
    const num = Number(n) || 0;
    return `${num} ${num === 1 ? singular : pluralWord}`;
}

function currentMonthRange() {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const pad = (v) => String(v).padStart(2, '0');
    const lastDay = new Date(y, m + 1, 0).getDate();
    return { inicio: `${y}-${pad(m + 1)}-01`, fim: `${y}-${pad(m + 1)}-${pad(lastDay)}` };
}

async function request(url, options = {}) {
    const response = await fetch(url, {
        credentials: 'include',
        ...options,
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(options.headers ?? {}) },
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new Error(body.message || body.erro || body.error || `Erro HTTP ${response.status}.`);
    }
    return body;
}

function showToast(message, type = 'success') {
    if (window.Alert) {
        if (type === 'error') window.Alert.error('Cobranças Asaas', message);
        else window.Alert.success('Cobranças Asaas', message);
        return;
    }
    window.alert(message);
}

/* ---------------------------------------------------------------------- */
/* Lista de cobranças                                                     */
/* ---------------------------------------------------------------------- */
function buildQuery() {
    if (!el.dataInicio.value || !el.dataFim.value) {
        const { inicio, fim } = currentMonthRange();
        if (!el.dataInicio.value) el.dataInicio.value = inicio;
        if (!el.dataFim.value) el.dataFim.value = fim;
    }
    const params = new URLSearchParams();
    if (el.filtroStatus.value) params.set('status', el.filtroStatus.value);
    params.set('tipoData', el.tipoData.value || 'dueDate');
    params.set('dataInicio', el.dataInicio.value);
    params.set('dataFim', el.dataFim.value);
    if (el.sort.value) params.set('sort', el.sort.value);
    if (el.order.value) params.set('order', el.order.value);
    return params.toString();
}

function renderTotals() {
    let pago = 0;
    let aVencer = 0;
    let vencido = 0;
    state.cobrancas.forEach((c) => {
        const valor = Number.parseFloat(c.value) || 0;
        if (c.status === 'RECEIVED') pago += valor;
        else if (c.status === 'PENDING') aVencer += valor;
        else if (c.status === 'OVERDUE') vencido += valor;
    });
    el.totalPago.textContent = formatMoney(pago);
    el.totalAvencer.textContent = formatMoney(aVencer);
    el.totalVencido.textContent = formatMoney(vencido);
}

function renderTable() {
    const total = state.cobrancas.length;
    const totalPages = Math.max(1, Math.ceil(total / state.limit));
    if (state.page > totalPages) state.page = totalPages;
    const start = (state.page - 1) * state.limit;
    const rows = state.cobrancas.slice(start, start + state.limit);

    el.paginationInfo.textContent = `${total} registro(s)`;
    el.pageInfo.textContent = `Página ${state.page} de ${totalPages}`;
    el.btnPrevious.disabled = state.page <= 1;
    el.btnNext.disabled = state.page >= totalPages;

    if (!rows.length) {
        el.tableBody.innerHTML = '<tr><td colspan="7" class="asaas-empty">Nenhuma cobrança encontrada no período.</td></tr>';
        return;
    }

    el.tableBody.innerHTML = rows.map((c) => {
        const status = String(c.status || '').toUpperCase();
        const link = c.invoiceUrl || c.bankSlipUrl || '';
        const actions = [
            { action: 'view', title: link ? 'Abrir cobrança' : 'Link não disponível', disabled: !link, attrs: { 'data-action': 'link', 'data-id': c.id } },
        ];
        if (['PENDING', 'OVERDUE'].includes(status)) {
            actions.push({ action: 'cancel', title: 'Cancelar cobrança', attrs: { 'data-action': 'cancel', 'data-id': c.id } });
        }
        return `
    <tr>
      <td><strong>${escapeHtml(c.clienteNome || c.customer || '—')}</strong></td>
      <td class="col-descricao" title="${escapeHtml(c.description || '')}">${escapeHtml(c.description || '—')}</td>
      <td>${escapeHtml(BILLING_LABELS[c.billingType] || c.billingType || '—')}</td>
      <td>${formatDate(c.dueDate)}</td>
      <td class="col-valor">${formatMoney(c.value)}</td>
      <td><span class="asaas-badge asaas-badge--${escapeHtml(status.toLowerCase())}">${escapeHtml(STATUS_LABELS[status] || status || '—')}</span></td>
      <td class="col-acoes">${actionIconsHtml(actions)}</td>
    </tr>`;
    }).join('');
}

async function loadCobrancas() {
    el.btnApplyFilters.disabled = true;
    if (!state.cobrancas.length) {
        el.tableBody.innerHTML = '<tr><td colspan="7" class="asaas-empty">Carregando cobranças...</td></tr>';
    }
    try {
        const data = await request(`${API_BASE}/cobrancas?${buildQuery()}`);
        state.cobrancas = Array.isArray(data) ? data : (data?.data ?? []);
    } catch (error) {
        state.cobrancas = [];
        showToast(`Erro ao carregar cobranças: ${error.message}`, 'error');
    } finally {
        el.btnApplyFilters.disabled = false;
    }
    renderTotals();
    renderTable();
}

async function loadConfirmados() {
    try {
        const dados = await request(`${API_BASE}/pagamentos-confirmados`);
        el.valorConfirmado.textContent = formatMoney(dados.total);
        el.valorLiquido.textContent = formatMoney(dados.liquido);
        el.qtdCobrancasConfirmadas.textContent = plural(dados.qtdCobrancas, 'cobrança', 'cobranças');
        el.qtdClientesConfirmados.textContent = plural(dados.qtdClientes, 'cliente', 'clientes');
    } catch (error) {
        console.error('[Asaas] pagamentos confirmados:', error);
    }
}

async function loadSaldo() {
    try {
        const dados = await request(`${API_BASE}/saldo`);
        el.saldoConta.textContent = formatMoney(dados.available ?? dados.balance ?? 0);
    } catch (error) {
        console.error('[Asaas] saldo:', error);
        el.saldoConta.textContent = 'indisponível';
    }
}

async function cancelCobranca(cobranca) {
    const nome = cobranca.clienteNome || cobranca.customer || '';
    if (!window.confirm(`Deseja cancelar a cobrança de ${formatMoney(cobranca.value)}${nome ? ` de ${nome}` : ''}?`)) return;
    try {
        await request(`${API_BASE}/cobrancas/${encodeURIComponent(cobranca.id)}/cancelar`, { method: 'POST' });
        showToast('Cobrança cancelada.');
        await loadCobrancas();
    } catch (error) {
        showToast(`Erro ao cancelar cobrança: ${error.message}`, 'error');
    }
}

/* ---------------------------------------------------------------------- */
/* Testar conexão                                                         */
/* ---------------------------------------------------------------------- */
function setConnectionStatus(kind, text, title = '') {
    el.asaasStatus.className = `asaas-connection asaas-connection--${kind}`;
    el.asaasStatus.textContent = text;
    el.asaasStatus.title = title;
}

async function testConnection({ notify = false } = {}) {
    el.btnTestConnection.disabled = true;
    setConnectionStatus('checking', 'Verificando conexão...');
    try {
        const r = await request(`${API_BASE}/status`);
        if (r.ok) {
            const conta = r.conta?.nome ? ` · ${r.conta.nome}` : '';
            setConnectionStatus('ok', `Asaas conectado (${r.ambiente})${conta}`,
                [r.conta?.cpfCnpj, r.conta?.email].filter(Boolean).join(' · '));
            if (notify) showToast(`Conexão com o Asaas OK (${r.ambiente})${conta}. Saldo: ${formatMoney(r.saldo)}.`);
        } else {
            setConnectionStatus('error', 'Asaas sem conexão', r.erro || '');
            if (notify) showToast(r.erro || 'Não foi possível conectar ao Asaas.', 'error');
        }
    } catch (error) {
        setConnectionStatus('error', 'Asaas sem conexão', error.message);
        if (notify) showToast(`Não foi possível testar a conexão: ${error.message}`, 'error');
    } finally {
        el.btnTestConnection.disabled = false;
    }
}

/* ---------------------------------------------------------------------- */
/* Nova cobrança                                                          */
/* ---------------------------------------------------------------------- */
function openCobrancaModal() {
    el.form.reset();
    el.formError.hidden = true;
    el.clienteNome.value = '';
    Modal.open(el.cobrancaModal, { focusSelector: '#clienteId' });
}

function showFormError(message) {
    el.formError.textContent = message;
    el.formError.hidden = false;
}

async function saveCobranca(event) {
    event.preventDefault();
    const clienteId = el.clienteId.value.trim().replace(/^cus_/i, 'cus_');
    const descricao = el.descricao.value.trim();
    const valor = Number(el.valor.value);
    const vencimento = el.vencimento.value;

    if (!clienteId || !descricao || !valor || !vencimento) {
        showFormError('Preencha cliente, descrição, valor e vencimento.');
        return;
    }
    if (!/^cus_/i.test(clienteId)) {
        showFormError('Use o ID do cliente no Asaas (cus_...). Clique em Buscar para escolher o cliente.');
        return;
    }

    el.btnSave.disabled = true;
    el.btnSaveLabel.textContent = 'Gerando...';
    el.formError.hidden = true;
    try {
        await request(`${API_BASE}/cobrancas`, {
            method: 'POST',
            body: JSON.stringify({
                customer: clienteId,
                description: descricao,
                value: valor,
                dueDate: vencimento,
                billingType: el.formaPagamento.value,
            }),
        });
        Modal.close(el.cobrancaModal);
        showToast('Cobrança criada com sucesso.');
        await loadCobrancas();
    } catch (error) {
        showFormError(`Erro ao criar cobrança: ${error.message}`);
    } finally {
        el.btnSave.disabled = false;
        el.btnSaveLabel.textContent = 'Gerar Cobrança';
    }
}

/* ---------------------------------------------------------------------- */
/* Buscar cliente (modal padrão customersModalSearch)                     */
/* ---------------------------------------------------------------------- */
async function linkCustomer(customer) {
    const id = customer.customer_id ?? customer.id;
    const nome = customer.trade_name || customer.legal_name || customer.name || '';
    if (!id) return;
    el.clienteNome.value = `${nome} (vinculando ao Asaas...)`;
    el.btnAbrirModalClientes.disabled = true;
    try {
        // Garante o cliente no Asaas (cria e vincula se ainda não existir)
        const result = await request(`${API_BASE}/clientes/${encodeURIComponent(id)}/sync`, { method: 'POST' });
        el.clienteId.value = result.asaas_id || '';
        el.clienteNome.value = nome;
        el.formError.hidden = true;
    } catch (error) {
        el.clienteId.value = '';
        el.clienteNome.value = '';
        showFormError(`Não foi possível vincular ${nome} ao Asaas: ${error.message}`);
    } finally {
        el.btnAbrirModalClientes.disabled = false;
    }
}

function openCustomerSearch() {
    openCustomersModalSearch({
        apiBase: window.API_BASE || window.apiBase || window.location.origin,
        onPick: linkCustomer,
    });
}

/* ---------------------------------------------------------------------- */
/* Eventos                                                                */
/* ---------------------------------------------------------------------- */
el.btnApplyFilters.addEventListener('click', () => { state.page = 1; loadCobrancas(); });
el.btnClearFilters.addEventListener('click', () => {
    el.filtroStatus.value = '';
    el.tipoData.value = 'dueDate';
    el.dataInicio.value = '';
    el.dataFim.value = '';
    el.sort.value = 'dueDate';
    el.order.value = 'asc';
    state.page = 1;
    loadCobrancas();
});
el.btnNew.addEventListener('click', openCobrancaModal);
el.btnTestConnection.addEventListener('click', () => testConnection({ notify: true }));
el.form.addEventListener('submit', saveCobranca);
el.btnPrevious.addEventListener('click', () => { if (state.page > 1) { state.page -= 1; renderTable(); } });
el.btnNext.addEventListener('click', () => { state.page += 1; renderTable(); });
el.rowsPerPage.addEventListener('change', () => {
    state.limit = Number(el.rowsPerPage.value) || 20;
    state.page = 1;
    renderTable();
});
el.tableBody.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const cobranca = state.cobrancas.find((c) => String(c.id) === button.dataset.id);
    if (!cobranca) return;
    if (button.dataset.action === 'link') {
        const url = cobranca.invoiceUrl || cobranca.bankSlipUrl;
        if (url) window.open(url, '_blank', 'noopener');
    }
    if (button.dataset.action === 'cancel') cancelCobranca(cobranca);
});
el.btnAbrirModalClientes.addEventListener('click', openCustomerSearch);

testConnection();
loadCobrancas();
loadConfirmados();
loadSaldo();
