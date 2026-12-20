(() => {
  'use strict';
  const app = (window.userModules = window.userModules || {});

  function preencherTabela(rows) {
    const { tbody } = app.state.elements;
    tbody.innerHTML = '';

    if (!rows.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 6;
      td.textContent = 'Nenhum usuário encontrado.';
      td.style.textAlign = 'center';
      td.style.opacity = '0.8';
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    app.state.rows = {};
    rows.forEach((user) => {
      app.state.rows[user.user_id] = user;
      const tr = document.createElement('tr');
      tr.dataset.id = user.user_id;
      [[user.user_id, ''], [user.name || '', 'users-left'], [user.email || '', 'users-left'], [user.access_level || '', '']].forEach(([value, cls]) => {
        const td = document.createElement('td');
        td.textContent = value;
        if (cls) { td.className = cls; td.title = value; }
        tr.appendChild(td);
      });

      const tdAtivo = document.createElement('td');
      const badge = document.createElement('span');
      badge.className = `badge ${user.is_active ? 'badge--ativo' : 'badge--inativo'}`;
      badge.textContent = user.is_active ? 'Ativo' : 'Inativo';
      tdAtivo.appendChild(badge);
      tr.appendChild(tdAtivo);

      const tdCriado = document.createElement('td');
      tdCriado.textContent = app.utils.formatDate(user.created_at);
      tr.appendChild(tdCriado);
      tbody.appendChild(tr);
    });
  }

  function atualizarResumo(total, page, lim) {
    const e = app.state.elements;
    const inicio = total === 0 ? 0 : (page - 1) * lim + 1;
    const fim = Math.min(total, page * lim);
    e.resumo.textContent = total ? `${total} usuário(s) · ${inicio}–${fim}` : '0 usuários';
    app.state.totalPaginas = total > 0 ? Math.ceil(total / lim) : 1;
    app.state.paginaAtual = page;
    e.paginaInfo.textContent = `Página ${page} de ${app.state.totalPaginas}`;
    e.btnAnterior.disabled = page <= 1;
    e.btnProxima.disabled = page >= app.state.totalPaginas;
  }

  app.render = { preencherTabela, atualizarResumo };
})();
