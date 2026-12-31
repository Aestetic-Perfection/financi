(function (global) {
  'use strict';

  const U = global.FinanciUtils;
  const Chart = global.FinanciChart;
  const store = new global.FinanciStore();

  const THEME_KEY = 'financi_theme_v1';

  const state = {
    activeYear: (global.FINANCI_CONFIG && global.FINANCI_CONFIG.DEFAULT_YEAR) || 2027,
    activeMonthId: null,
    viewMode: 'categories', // 'categories' | 'ledger'
    collapsedCategories: new Set(),
    highlightedCatId: null
  };

  // DOM References
  const el = {
    yearSelect: document.getElementById('yearSelect'),
    btnAddYear: document.getElementById('btnAddYear'),
    btnCloudSync: document.getElementById('btnCloudSync'),
    syncPillLabel: document.getElementById('syncPillLabel'),
    btnThemeToggle: document.getElementById('btnThemeToggle'),
    themeIcon: document.getElementById('themeIcon'),
    monthPills: document.getElementById('monthPills'),
    btnNewMonth: document.getElementById('btnNewMonth'),
    appContent: document.getElementById('appContent'),
    modalBackdrop: document.getElementById('modalBackdrop'),
    modalTitle: document.getElementById('modalTitle'),
    modalBody: document.getElementById('modalBody'),
    btnCloseModal: document.getElementById('btnCloseModal'),
    toastContainer: document.getElementById('toastContainer')
  };

  // =========================================================================
  // Toasts & Modal Helpers
  // =========================================================================
  function showToast(message, type) {
    const t = document.createElement('div');
    t.className = `toast ${type || ''}`;
    t.textContent = message;
    el.toastContainer.appendChild(t);
    setTimeout(() => {
      t.style.opacity = '0';
      t.style.transform = 'translateY(8px)';
      t.style.transition = 'opacity 0.2s, transform 0.2s';
      setTimeout(() => t.remove(), 220);
    }, 3200);
  }

  function openModal(title, htmlContent, onMount) {
    el.modalTitle.textContent = title;
    el.modalBody.innerHTML = htmlContent;
    el.modalBackdrop.classList.add('open');
    el.modalBackdrop.setAttribute('aria-hidden', 'false');
    if (typeof onMount === 'function') {
      onMount(el.modalBody);
    }
    const firstInput = el.modalBody.querySelector('input:not([type="hidden"]), select');
    if (firstInput) setTimeout(() => firstInput.focus(), 60);
  }

  function closeModal() {
    el.modalBackdrop.classList.remove('open');
    el.modalBackdrop.setAttribute('aria-hidden', 'true');
  }

  el.btnCloseModal.addEventListener('click', closeModal);
  el.modalBackdrop.addEventListener('click', (e) => {
    if (e.target === el.modalBackdrop) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && el.modalBackdrop.classList.contains('open')) {
      closeModal();
    }
  });

  // =========================================================================
  // Theme Toggle
  // =========================================================================
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    el.themeIcon.textContent = theme === 'dark' ? '☀️' : '🌙';
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', theme === 'dark' ? '#0b1120' : '#ffffff');
    try { localStorage.setItem(THEME_KEY, theme); } catch (_) {}
  }

  function initTheme() {
    let saved = 'dark';
    try { saved = localStorage.getItem(THEME_KEY) || 'dark'; } catch (_) {}
    applyTheme(saved);
  }

  el.btnThemeToggle.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') || 'dark';
    applyTheme(current === 'dark' ? 'light' : 'dark');
  });

  // =========================================================================
  // Sync Selection State with Store
  // =========================================================================
  function ensureValidSelection() {
    const years = store.getYears();
    if (!years.includes(state.activeYear)) {
      state.activeYear = years[years.length - 1] || 2027;
    }
    const months = store.getMonthsByYear(state.activeYear);
    if (months.length === 0) {
      state.activeMonthId = null;
    } else if (!months.some((m) => m.id === state.activeMonthId)) {
      state.activeMonthId = months[months.length - 1].id;
    }
  }

  // =========================================================================
  // Main Render
  // =========================================================================
  function renderHeader() {
    const years = store.getYears();
    if (!years.includes(state.activeYear)) years.push(state.activeYear);
    years.sort((a, b) => a - b);

    el.yearSelect.innerHTML = years
      .map((y) => `<option value="${y}" ${y === state.activeYear ? 'selected' : ''}>${y}</option>`)
      .join('');

    el.btnCloudSync.classList.toggle('cloud', store.mode === 'cloud');
    el.btnCloudSync.classList.toggle('syncing', store.syncing);
    if (store.syncing) {
      el.syncPillLabel.textContent = 'Sincronizando...';
    } else if (store.mode === 'cloud') {
      el.syncPillLabel.textContent = 'Nuvem Ativa';
    } else {
      el.syncPillLabel.textContent = 'Modo Local';
    }
  }

  function renderMonthStrip() {
    const months = store.getMonthsByYear(state.activeYear);
    if (months.length === 0) {
      el.monthPills.innerHTML = `<span style="color:var(--text-muted);font-size:13px;">Nenhum mês criado em ${state.activeYear}</span>`;
      return;
    }
    el.monthPills.innerHTML = months
      .map((m) => {
        const active = m.id === state.activeMonthId ? 'active' : '';
        return `<button type="button" class="month-pill ${active}" data-month-id="${U.escapeHtml(m.id)}">${U.MONTH_SHORT[m.month - 1]} ${m.year}</button>`;
      })
      .join('');

    el.monthPills.querySelectorAll('.month-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeMonthId = btn.dataset.monthId;
        render();
      });
    });
  }

  function renderDashboard() {
    const activeMonth = store.getMonthById(state.activeMonthId);
    if (!activeMonth) {
      el.appContent.innerHTML = `
        <div class="empty-state">
          <h3>Comece seu controle em ${state.activeYear}</h3>
          <p>Crie o primeiro mês de ${state.activeYear}. Ele já virá preparado com os recebimentos do dia 5 e dia 20 e suas categorias.</p>
          <button type="button" class="btn btn-primary" id="btnEmptyCreateMonth">+ Criar Primeiro Mês</button>
        </div>
      `;
      const btn = document.getElementById('btnEmptyCreateMonth');
      if (btn) btn.addEventListener('click', openNewMonthModal);
      return;
    }

    const summary = store.getMonthSummary(activeMonth.id);
    const monthLabel = `${U.MONTH_NAMES[activeMonth.month - 1]} de ${activeMonth.year}`;
    const balanceClass = summary.balance >= 0 ? 'balance-pos' : 'balance-neg';
    const pctClamped = Math.min(100, Math.max(0, summary.committedPercent));
    const overBudget = summary.totalIncome > 0 && summary.totalExpenses > summary.totalIncome;
    const supaCfg = store.getSupabaseConfig();
    const showCloudBanner = supaCfg.configured && store.mode !== 'cloud';

    el.appContent.innerHTML = `
      ${showCloudBanner ? `
        <div class="cloud-cta-banner" role="region" aria-label="Sincronização na nuvem">
          <div>
            <strong>☁️ Sincronize automaticamente entre PC e Celular</strong>
            <span>Entre ou crie sua conta gratuita para que tudo que você lançar apareça nos dois aparelhos.</span>
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="btnBannerLogin">Entrar / Criar Conta</button>
        </div>
      ` : ''}

      <div class="month-header">
        <div class="month-title-group">
          <h2>${U.escapeHtml(monthLabel)}</h2>
          <p>${summary.expenses.length} ${summary.expenses.length === 1 ? 'lançamento registrado' : 'lançamentos registrados'} em ${summary.categories.length} ${summary.categories.length === 1 ? 'categoria' : 'categorias'}</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" id="btnQuickAddExpense">+ Novo Gasto</button>
          <button type="button" class="btn btn-danger-ghost btn-sm" id="btnDeleteMonth" title="Excluir este mês">Excluir Mês</button>
        </div>
      </div>

      <!-- KPIs -->
      <section class="kpi-grid" aria-label="Resumo do mês">
        <div class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">Total Recebido</span>
            <span class="kpi-badge income">${summary.incomes.length} entradas</span>
          </div>
          <div class="kpi-value income">${U.formatCurrency(summary.totalIncome)}</div>
        </div>

        <div class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">Total Gasto</span>
            <span class="kpi-badge expense">${summary.totalIncome > 0 ? summary.committedPercent.toFixed(0) + '% da renda' : summary.expenses.length + ' itens'}</span>
          </div>
          <div class="kpi-value expense">${U.formatCurrency(summary.totalExpenses)}</div>
          <div class="kpi-progress" title="Comprometimento da renda">
            <div class="kpi-progress-bar ${overBudget ? 'over' : ''}" style="width:${pctClamped}%"></div>
          </div>
        </div>

        <div class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">Saldo Restante</span>
            <span class="kpi-badge ${balanceClass}">${summary.balance >= 0 ? 'Positivo' : 'Negativo'}</span>
          </div>
          <div class="kpi-value ${balanceClass}">${U.formatCurrency(summary.balance)}</div>
        </div>
      </section>

      <!-- Grid Principal -->
      <div class="dashboard-grid">
        <div class="main-col">
          <!-- Recebimentos -->
          <section class="panel" aria-label="Recebimentos do mês">
            <div class="panel-header">
              <div>
                <h3 class="panel-title">💰 Recebimentos</h3>
                <p class="panel-subtitle">Valores recebidos no dia 5, dia 20 e entradas extras</p>
              </div>
              <button type="button" class="btn btn-income btn-sm" id="btnAddIncome">+ Recebimento</button>
            </div>
            <div class="income-list" id="incomeList">
              ${renderIncomesHtml(summary.incomes)}
            </div>
          </section>

          <!-- Categorias / Gastos -->
          <section class="panel" aria-label="Categorias e gastos">
            <div class="panel-header">
              <div>
                <h3 class="panel-title">📂 Gastos por Categoria</h3>
                <p class="panel-subtitle">Adicione gastos com data; a ordem das categorias é copiada para o próximo mês</p>
              </div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <div class="view-tabs" role="tablist">
                  <button type="button" class="view-tab ${state.viewMode === 'categories' ? 'active' : ''}" data-view="categories">Por Categoria</button>
                  <button type="button" class="view-tab ${state.viewMode === 'ledger' ? 'active' : ''}" data-view="ledger">Extrato por Data</button>
                </div>
                <button type="button" class="btn btn-soft btn-sm" id="btnAddCategory">+ Categoria</button>
              </div>
            </div>

            ${state.viewMode === 'categories' ? renderCategoriesViewHtml(summary) : renderLedgerViewHtml(summary)}
          </section>
        </div>

        <!-- Coluna Direita: Gráfico de Pizza -->
        <aside class="side-col">
          <section class="panel" aria-label="Gráfico de pizza">
            <div class="panel-header">
              <div>
                <h3 class="panel-title">📊 Distribuição dos Gastos</h3>
                <p class="panel-subtitle">Toque ou passe o mouse para detalhar cada categoria</p>
              </div>
            </div>
            <div id="pieChartContainer"></div>
          </section>
        </aside>
      </div>
    `;

    // Wire events
    const bannerLoginBtn = document.getElementById('btnBannerLogin');
    if (bannerLoginBtn) bannerLoginBtn.addEventListener('click', () => openCloudModal('cloud'));
    document.getElementById('btnQuickAddExpense').addEventListener('click', () => openExpenseModal(null, null));
    document.getElementById('btnDeleteMonth').addEventListener('click', () => confirmDeleteMonth(activeMonth));
    document.getElementById('btnAddIncome').addEventListener('click', () => openIncomeModal(null));
    document.getElementById('btnAddCategory').addEventListener('click', () => openCategoryModal(null));

    el.appContent.querySelectorAll('.view-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.viewMode = btn.dataset.view;
        renderDashboard();
      });
    });

    bindIncomeEvents(activeMonth);
    if (state.viewMode === 'categories') {
      bindCategoryEvents(activeMonth);
      bindDragAndDrop(activeMonth);
    } else {
      bindLedgerEvents();
    }

    // Render Pie Chart
    const chartContainer = document.getElementById('pieChartContainer');
    Chart.renderPieChart(chartContainer, summary.byCategory, summary.totalExpenses, (catId) => {
      state.viewMode = 'categories';
      state.collapsedCategories.delete(catId);
      state.highlightedCatId = catId;
      renderDashboard();
      const card = document.querySelector(`.category-card[data-cat-id="${catId}"]`);
      if (card) {
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      setTimeout(() => {
        state.highlightedCatId = null;
        const c = document.querySelector(`.category-card[data-cat-id="${catId}"]`);
        if (c) c.classList.remove('highlight');
      }, 1600);
    });
  }

  function renderIncomesHtml(incomes) {
    if (incomes.length === 0) {
      return `<p style="color:var(--text-muted);font-size:13px;margin:4px 0;">Nenhum recebimento cadastrado. Clique em <strong>+ Recebimento</strong>.</p>`;
    }
    return incomes
      .map((inc) => {
        const dateText = inc.date ? U.formatDayMonth(inc.date) : `Dia ${inc.day_of_month}`;
        const isZero = !inc.amount || inc.amount <= 0;
        return `
          <div class="income-card" data-income-id="${U.escapeHtml(inc.id)}">
            <div class="income-card-top">
              <span class="income-title">${U.escapeHtml(inc.title)}</span>
              <span class="income-date-pill">${U.escapeHtml(dateText)}</span>
            </div>
            <div class="income-card-bottom">
              <span class="income-amount ${isZero ? 'zero' : ''}">${U.formatCurrency(inc.amount)}</span>
              <div class="income-actions">
                <button type="button" class="mini-btn btn-edit-income" title="Editar valor ou data" aria-label="Editar">✎</button>
                <button type="button" class="mini-btn danger btn-del-income" title="Excluir recebimento" aria-label="Excluir">🗑</button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderCategoriesViewHtml(summary) {
    if (summary.byCategory.length === 0) {
      return `
        <div style="text-align:center;padding:22px 10px;color:var(--text-muted);font-size:13.5px;">
          Nenhuma categoria neste mês ainda. Clique em <strong>+ Categoria</strong> para criar (ex: Faculdade, Conta de Luz, Transporte).
        </div>
      `;
    }

    const totalCats = summary.byCategory.length;
    const cardsHtml = summary.byCategory
      .map((entry, idx) => {
        const { category: cat, items, total, percent } = entry;
        const isCollapsed = state.collapsedCategories.has(cat.id);
        const isHighlighted = state.highlightedCatId === cat.id;

        const expensesRows = items.length > 0
          ? items
              .map(
                (exp) => `
                  <div class="expense-row" data-expense-id="${U.escapeHtml(exp.id)}">
                    <div class="expense-row-left">
                      <span class="date-chip" title="Dia do lançamento: ${U.formatDateBR(exp.date)}">${U.formatDayMonth(exp.date)}</span>
                      <span class="expense-desc">${U.escapeHtml(exp.description || cat.name)}</span>
                    </div>
                    <div class="expense-row-right">
                      <span class="expense-val">${U.formatCurrency(exp.amount)}</span>
                      <button type="button" class="mini-btn btn-edit-exp" title="Editar lançamento" aria-label="Editar">✎</button>
                      <button type="button" class="mini-btn danger btn-del-exp" title="Excluir lançamento" aria-label="Excluir">✕</button>
                    </div>
                  </div>
                `
              )
              .join('')
          : `
            <div class="expense-empty-cat">
              <span>Nenhum gasto lançado nesta categoria.</span>
              <button type="button" class="btn btn-soft btn-sm btn-add-exp-empty">+ Lançar agora</button>
            </div>
          `;

        return `
          <article class="category-card ${isHighlighted ? 'highlight' : ''}" data-cat-id="${U.escapeHtml(cat.id)}" draggable="true">
            <div class="category-head">
              <div class="drag-controls">
                <button type="button" class="drag-handle" title="Arraste para reordenar" aria-label="Arrastar categoria">⋮⋮</button>
                <div class="arrow-stack">
                  <button type="button" class="arrow-btn btn-move-up" title="Mover para cima" aria-label="Mover para cima" ${idx === 0 ? 'disabled' : ''}>▲</button>
                  <button type="button" class="arrow-btn btn-move-down" title="Mover para baixo" aria-label="Mover para baixo" ${idx === totalCats - 1 ? 'disabled' : ''}>▼</button>
                </div>
              </div>

              <div class="category-main" role="button" tabindex="0" aria-expanded="${!isCollapsed}">
                <div class="category-info">
                  <span class="color-dot" style="background:${U.escapeHtml(cat.color)}"></span>
                  <div class="category-name-wrap">
                    <div class="category-name">${U.escapeHtml(cat.name)}</div>
                    <div class="category-meta">${items.length} ${items.length === 1 ? 'lançamento' : 'lançamentos'} ${isCollapsed ? '• toque para abrir' : ''}</div>
                  </div>
                </div>
                <div class="category-total-wrap">
                  <div class="category-total ${total <= 0 ? 'zero' : ''}">${U.formatCurrency(total)}</div>
                  <div class="category-pct">${summary.totalExpenses > 0 ? percent.toFixed(1) + '%' : '0%'}</div>
                </div>
              </div>

              <div class="category-actions">
                <button type="button" class="btn-add-expense-inline btn-add-exp-cat" title="Adicionar gasto em ${U.escapeHtml(cat.name)}">+ Gasto</button>
                <button type="button" class="mini-btn btn-edit-cat" title="Editar nome ou cor" aria-label="Editar categoria">✎</button>
                <button type="button" class="mini-btn danger btn-del-cat" title="Excluir categoria" aria-label="Excluir categoria">🗑</button>
              </div>
            </div>

            ${isCollapsed ? '' : `<div class="expense-sublist">${expensesRows}</div>`}
          </article>
        `;
      })
      .join('');

    return `
      <p class="reorder-hint">↕️ Arraste pelo ícone <strong>⋮⋮</strong> ou use as setas <strong>▲ ▼</strong> para reordenar suas categorias.</p>
      <div class="category-list" id="categoryList">${cardsHtml}</div>
    `;
  }

  function renderLedgerViewHtml(summary) {
    if (summary.expenses.length === 0) {
      return `
        <div style="text-align:center;padding:24px 10px;color:var(--text-muted);font-size:13.5px;">
          Nenhum gasto lançado neste mês ainda.
        </div>
      `;
    }
    const catMap = new Map(summary.categories.map((c) => [c.id, c]));
    const rows = summary.expenses
      .map((exp) => {
        const cat = catMap.get(exp.category_id) || { name: 'Categoria', color: '#64748b' };
        return `
          <div class="ledger-row" data-expense-id="${U.escapeHtml(exp.id)}">
            <div class="expense-row-left" style="flex-wrap:wrap;">
              <span class="date-chip" title="${U.formatDateBR(exp.date)}">${U.formatDateBR(exp.date)}</span>
              <span class="ledger-cat-badge">
                <span class="color-dot" style="width:8px;height:8px;background:${U.escapeHtml(cat.color)}"></span>
                ${U.escapeHtml(cat.name)}
              </span>
              <span class="expense-desc">${U.escapeHtml(exp.description || cat.name)}</span>
            </div>
            <div class="expense-row-right">
              <span class="expense-val">${U.formatCurrency(exp.amount)}</span>
              <button type="button" class="mini-btn btn-edit-exp" title="Editar lançamento">✎</button>
              <button type="button" class="mini-btn danger btn-del-exp" title="Excluir lançamento">✕</button>
            </div>
          </div>
        `;
      })
      .join('');
    return `<div class="ledger-list">${rows}</div>`;
  }

  // =========================================================================
  // Event Binding
  // =========================================================================
  function bindIncomeEvents() {
    el.appContent.querySelectorAll('.income-card').forEach((card) => {
      const id = card.dataset.incomeId;
      const item = store.data.incomes.find((i) => i.id === id);
      if (!item) return;

      card.querySelector('.btn-edit-income').addEventListener('click', () => openIncomeModal(item));
      card.querySelector('.income-amount').addEventListener('click', () => openIncomeModal(item));
      card.querySelector('.income-amount').style.cursor = 'pointer';
      card.querySelector('.btn-del-income').addEventListener('click', async () => {
        if (!confirm(`Excluir o recebimento "${item.title}"?`)) return;
        try {
          await store.deleteIncome(id);
          showToast('Recebimento removido.');
        } catch (err) {
          showToast(err.message || 'Erro ao excluir.', 'error');
        }
      });
    });
  }

  function bindCategoryEvents(activeMonth) {
    el.appContent.querySelectorAll('.category-card').forEach((card) => {
      const catId = card.dataset.catId;
      const cat = store.data.categories.find((c) => c.id === catId);
      if (!cat) return;

      const toggleExpand = () => {
        if (state.collapsedCategories.has(catId)) {
          state.collapsedCategories.delete(catId);
        } else {
          state.collapsedCategories.add(catId);
        }
        renderDashboard();
      };

      const mainArea = card.querySelector('.category-main');
      mainArea.addEventListener('click', toggleExpand);
      mainArea.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggleExpand();
        }
      });

      card.querySelector('.btn-move-up').addEventListener('click', async (e) => {
        e.stopPropagation();
        try {
          await store.moveCategory(activeMonth.id, catId, -1);
        } catch (err) {
          showToast(err.message || 'Erro ao reordenar.', 'error');
        }
      });

      card.querySelector('.btn-move-down').addEventListener('click', async (e) => {
        e.stopPropagation();
        try {
          await store.moveCategory(activeMonth.id, catId, 1);
        } catch (err) {
          showToast(err.message || 'Erro ao reordenar.', 'error');
        }
      });

      card.querySelector('.btn-add-exp-cat').addEventListener('click', (e) => {
        e.stopPropagation();
        state.collapsedCategories.delete(catId);
        openExpenseModal(catId, null);
      });

      const emptyBtn = card.querySelector('.btn-add-exp-empty');
      if (emptyBtn) {
        emptyBtn.addEventListener('click', () => openExpenseModal(catId, null));
      }

      card.querySelector('.btn-edit-cat').addEventListener('click', (e) => {
        e.stopPropagation();
        openCategoryModal(cat);
      });

      card.querySelector('.btn-del-cat').addEventListener('click', async (e) => {
        e.stopPropagation();
        const count = store.getExpensesByCategory(catId).length;
        const msg = count > 0
          ? `Excluir a categoria "${cat.name}" e seus ${count} lançamentos?`
          : `Excluir a categoria "${cat.name}"?`;
        if (!confirm(msg)) return;
        try {
          await store.deleteCategory(catId);
          showToast('Categoria excluída.');
        } catch (err) {
          showToast(err.message || 'Erro ao excluir categoria.', 'error');
        }
      });

      // Expense row edit/delete
      card.querySelectorAll('.expense-row').forEach((row) => {
        const expId = row.dataset.expenseId;
        const exp = store.data.expenses.find((x) => x.id === expId);
        if (!exp) return;
        row.querySelector('.btn-edit-exp').addEventListener('click', () => openExpenseModal(exp.category_id, exp));
        row.querySelector('.btn-del-exp').addEventListener('click', async () => {
          if (!confirm(`Excluir lançamento "${exp.description}" (${U.formatCurrency(exp.amount)})?`)) return;
          try {
            await store.deleteExpense(expId);
            showToast('Lançamento excluído.');
          } catch (err) {
            showToast(err.message || 'Erro ao excluir.', 'error');
          }
        });
      });
    });
  }

  function bindLedgerEvents() {
    el.appContent.querySelectorAll('.ledger-row').forEach((row) => {
      const expId = row.dataset.expenseId;
      const exp = store.data.expenses.find((x) => x.id === expId);
      if (!exp) return;
      row.querySelector('.btn-edit-exp').addEventListener('click', () => openExpenseModal(exp.category_id, exp));
      row.querySelector('.btn-del-exp').addEventListener('click', async () => {
        if (!confirm(`Excluir lançamento "${exp.description}" (${U.formatCurrency(exp.amount)})?`)) return;
        try {
          await store.deleteExpense(expId);
          showToast('Lançamento excluído.');
        } catch (err) {
          showToast(err.message || 'Erro ao excluir.', 'error');
        }
      });
    });
  }

  // =========================================================================
  // Drag-and-Drop (HTML5 Desktop + Touch Handle for Mobile)
  // =========================================================================
  function bindDragAndDrop(activeMonth) {
    const listEl = document.getElementById('categoryList');
    if (!listEl) return;

    let draggedId = null;
    let dropPosition = 'before';
    let targetId = null;

    function clearIndicators() {
      listEl.querySelectorAll('.category-card').forEach((c) => {
        c.classList.remove('dragging', 'drag-over-top', 'drag-over-bottom');
      });
    }

    async function commitReorder(srcId, dstId, position) {
      if (!srcId || !dstId || srcId === dstId) return;
      const cats = store.getCategories(activeMonth.id);
      const ids = cats.map((c) => c.id);
      const fromIdx = ids.indexOf(srcId);
      if (fromIdx === -1) return;
      ids.splice(fromIdx, 1);
      let toIdx = ids.indexOf(dstId);
      if (toIdx === -1) return;
      if (position === 'after') toIdx += 1;
      ids.splice(toIdx, 0, srcId);
      try {
        await store.reorderCategories(activeMonth.id, ids);
      } catch (err) {
        showToast(err.message || 'Erro ao salvar nova ordem.', 'error');
      }
    }

    listEl.querySelectorAll('.category-card').forEach((card) => {
      // HTML5 Drag (Desktop)
      card.addEventListener('dragstart', (e) => {
        draggedId = card.dataset.catId;
        card.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', draggedId);
      });

      card.addEventListener('dragover', (e) => {
        if (!draggedId || draggedId === card.dataset.catId) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const rect = card.getBoundingClientRect();
        const isAfter = e.clientY > rect.top + rect.height / 2;
        listEl.querySelectorAll('.category-card').forEach((c) => c.classList.remove('drag-over-top', 'drag-over-bottom'));
        card.classList.add(isAfter ? 'drag-over-bottom' : 'drag-over-top');
        targetId = card.dataset.catId;
        dropPosition = isAfter ? 'after' : 'before';
      });

      card.addEventListener('drop', async (e) => {
        e.preventDefault();
        const src = draggedId;
        const dst = targetId || card.dataset.catId;
        const pos = dropPosition;
        clearIndicators();
        draggedId = null;
        targetId = null;
        await commitReorder(src, dst, pos);
      });

      card.addEventListener('dragend', () => {
        clearIndicators();
        draggedId = null;
        targetId = null;
      });

      // Touch Drag on Handle (Mobile)
      const handle = card.querySelector('.drag-handle');
      if (handle) {
        let touchSrcId = null;
        let touchDstId = null;
        let touchPos = 'before';

        handle.addEventListener('touchstart', (e) => {
          if (e.touches.length !== 1) return;
          touchSrcId = card.dataset.catId;
          card.classList.add('dragging');
        }, { passive: true });

        handle.addEventListener('touchmove', (e) => {
          if (!touchSrcId) return;
          e.preventDefault();
          const touch = e.touches[0];
          const under = document.elementFromPoint(touch.clientX, touch.clientY);
          const overCard = under ? under.closest('.category-card') : null;
          listEl.querySelectorAll('.category-card').forEach((c) => c.classList.remove('drag-over-top', 'drag-over-bottom'));
          if (overCard && overCard.dataset.catId !== touchSrcId) {
            const rect = overCard.getBoundingClientRect();
            const isAfter = touch.clientY > rect.top + rect.height / 2;
            overCard.classList.add(isAfter ? 'drag-over-bottom' : 'drag-over-top');
            touchDstId = overCard.dataset.catId;
            touchPos = isAfter ? 'after' : 'before';
          }
        }, { passive: false });

        handle.addEventListener('touchend', async () => {
          if (!touchSrcId) return;
          const src = touchSrcId;
          const dst = touchDstId;
          const pos = touchPos;
          touchSrcId = null;
          touchDstId = null;
          clearIndicators();
          await commitReorder(src, dst, pos);
        });
      }
    });
  }

  // =========================================================================
  // Modals: New Month, Income, Category, Expense, Year, Cloud Sync
  // =========================================================================
  function openNewMonthModal() {
    const existingMonths = store.getMonthsByYear(state.activeYear);
    const taken = new Set(existingMonths.map((m) => m.month));

    // Suggest next available month in the active year
    let suggestedMonth = 1;
    if (existingMonths.length > 0) {
      const last = existingMonths[existingMonths.length - 1].month;
      for (let i = last + 1; i <= 12; i++) {
        if (!taken.has(i)) { suggestedMonth = i; break; }
      }
      if (taken.has(suggestedMonth)) {
        for (let i = 1; i <= 12; i++) {
          if (!taken.has(i)) { suggestedMonth = i; break; }
        }
      }
    }

    const allMonths = store.getAllMonthsSorted();
    const defaultSource = store.findPreviousMonth(state.activeYear, suggestedMonth);

    const monthOptions = U.MONTH_NAMES.map((name, idx) => {
      const num = idx + 1;
      const isTaken = taken.has(num);
      return `<option value="${num}" ${num === suggestedMonth ? 'selected' : ''} ${isTaken ? 'disabled' : ''}>${name}${isTaken ? ' (já criado)' : ''}</option>`;
    }).join('');

    const sourceOptions = allMonths.length > 0
      ? allMonths
          .slice()
          .reverse()
          .map((m) => `<option value="${U.escapeHtml(m.id)}" ${defaultSource && m.id === defaultSource.id ? 'selected' : ''}>${U.MONTH_NAMES[m.month - 1]} de ${m.year}</option>`)
          .join('')
      : '<option value="">Categorias padrão iniciais (Faculdade, Conta de Luz, Transporte)</option>';

    openModal('Adicionar Novo Mês', `
      <form id="formNewMonth">
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="nmMonth">Mês</label>
            <select id="nmMonth" class="form-select" required>${monthOptions}</select>
          </div>
          <div class="form-group">
            <label class="form-label" for="nmYear">Ano</label>
            <input id="nmYear" type="number" class="form-input" min="2000" max="2100" value="${state.activeYear}" required />
          </div>
        </div>

        <div class="form-group">
          <label class="form-label" for="nmSource">Copiar categorias e ordem de:</label>
          <select id="nmSource" class="form-select">${sourceOptions}</select>
        </div>

        <div class="info-banner" id="nmPreviewBanner"></div>

        <div class="modal-footer">
          <button type="button" class="btn btn-ghost" id="btnCancelModal">Cancelar</button>
          <button type="submit" class="btn btn-primary">Criar Mês</button>
        </div>
      </form>
    `, (body) => {
      const srcSelect = body.querySelector('#nmSource');
      const preview = body.querySelector('#nmPreviewBanner');

      function updatePreview() {
        const srcId = srcSelect.value;
        if (srcId) {
          const cats = store.getCategories(srcId);
          const names = cats.map((c) => `<strong>${U.escapeHtml(c.name)}</strong>`).join(' → ');
          preview.innerHTML = cats.length > 0
            ? `✨ Serão criadas automaticamente <strong>${cats.length} categorias</strong> na ordem exata: ${names}, além dos recebimentos (Dia 5 e Dia 20).`
            : `✨ O novo mês será criado com os recebimentos padrão.`;
        } else {
          preview.innerHTML = `✨ O novo mês virá com <strong>Faculdade → Conta de Luz → Transporte</strong> e recebimentos <strong>Dia 5 e Dia 20</strong>.`;
        }
      }

      updatePreview();
      srcSelect.addEventListener('change', updatePreview);
      body.querySelector('#btnCancelModal').addEventListener('click', closeModal);

      body.querySelector('#formNewMonth').addEventListener('submit', async (e) => {
        e.preventDefault();
        const yearVal = parseInt(body.querySelector('#nmYear').value, 10);
        const monthVal = parseInt(body.querySelector('#nmMonth').value, 10);
        const srcId = srcSelect.value || null;
        try {
          const created = await store.createMonth(yearVal, monthVal, srcId);
          state.activeYear = created.year;
          state.activeMonthId = created.id;
          closeModal();
          render();
          showToast(`${U.MONTH_NAMES[created.month - 1]} de ${created.year} criado!`, 'success');
        } catch (err) {
          showToast(err.message || 'Erro ao criar mês.', 'error');
        }
      });
    });
  }

  async function confirmDeleteMonth(monthObj) {
    const label = `${U.MONTH_NAMES[monthObj.month - 1]} de ${monthObj.year}`;
    if (!confirm(`Tem certeza que deseja excluir ${label} e todos os seus lançamentos?`)) return;
    try {
      await store.deleteMonth(monthObj.id);
      showToast(`${label} excluído.`);
    } catch (err) {
      showToast(err.message || 'Erro ao excluir mês.', 'error');
    }
  }

  function openIncomeModal(existing) {
    const activeMonth = store.getMonthById(state.activeMonthId);
    if (!activeMonth) return;
    const isEdit = Boolean(existing);
    const defaultDate = existing
      ? (existing.date || U.makeDateISO(activeMonth.year, activeMonth.month, existing.day_of_month || 5))
      : U.makeDateISO(activeMonth.year, activeMonth.month, 5);

    openModal(isEdit ? 'Editar Recebimento' : 'Novo Recebimento', `
      <form id="formIncome">
        <div class="form-group">
          <label class="form-label" for="incTitle">Descrição</label>
          <input id="incTitle" type="text" class="form-input" placeholder="Ex: Recebimento Dia 5, Salário, Freela" value="${U.escapeHtml(existing ? existing.title : '')}" required />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="incAmount">Valor (R$)</label>
            <input id="incAmount" type="text" inputmode="decimal" class="form-input" placeholder="0,00" value="${existing ? U.formatCurrencyInput(existing.amount) : ''}" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="incDate">Data do recebimento</label>
            <input id="incDate" type="date" class="form-input" value="${U.escapeHtml(defaultDate)}" required />
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-ghost" id="btnCancelModal">Cancelar</button>
          <button type="submit" class="btn btn-primary">Salvar</button>
        </div>
      </form>
    `, (body) => {
      body.querySelector('#btnCancelModal').addEventListener('click', closeModal);
      if (isEdit) {
        const amtInput = body.querySelector('#incAmount');
        setTimeout(() => { amtInput.focus(); amtInput.select(); }, 70);
      }
      body.querySelector('#formIncome').addEventListener('submit', async (e) => {
        e.preventDefault();
        const title = body.querySelector('#incTitle').value.trim();
        const amount = body.querySelector('#incAmount').value;
        const date = body.querySelector('#incDate').value;
        try {
          if (isEdit) {
            await store.updateIncome(existing.id, { title, amount, date });
            showToast('Recebimento atualizado!', 'success');
          } else {
            await store.addIncome(activeMonth.id, { title, amount, date });
            showToast('Recebimento adicionado!', 'success');
          }
          closeModal();
        } catch (err) {
          showToast(err.message || 'Erro ao salvar recebimento.', 'error');
        }
      });
    });
  }

  function openCategoryModal(existing) {
    const activeMonth = store.getMonthById(state.activeMonthId);
    if (!activeMonth) return;
    const isEdit = Boolean(existing);
    const currentCats = store.getCategories(activeMonth.id);
    let selectedColor = existing ? existing.color : U.nextColor(currentCats.map((c) => c.color));

    const swatches = U.CATEGORY_COLORS.map(
      (c) => `<button type="button" class="color-swatch ${c.toLowerCase() === selectedColor.toLowerCase() ? 'selected' : ''}" data-color="${c}" style="background:${c}" aria-label="Cor ${c}"></button>`
    ).join('');

    openModal(isEdit ? 'Editar Categoria' : 'Nova Categoria', `
      <form id="formCategory">
        <div class="form-group">
          <label class="form-label" for="catName">Nome da Categoria</label>
          <input id="catName" type="text" class="form-input" placeholder="Ex: Mercado, Internet, Academia, Cartão..." value="${U.escapeHtml(existing ? existing.name : '')}" required />
        </div>
        <div class="form-group">
          <label class="form-label">Cor no gráfico de pizza</label>
          <div class="color-picker-grid" id="colorGrid">${swatches}</div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-ghost" id="btnCancelModal">Cancelar</button>
          <button type="submit" class="btn btn-primary">${isEdit ? 'Salvar Alterações' : 'Adicionar Categoria'}</button>
        </div>
      </form>
    `, (body) => {
      body.querySelector('#btnCancelModal').addEventListener('click', closeModal);
      body.querySelectorAll('.color-swatch').forEach((sw) => {
        sw.addEventListener('click', () => {
          selectedColor = sw.dataset.color;
          body.querySelectorAll('.color-swatch').forEach((x) => x.classList.remove('selected'));
          sw.classList.add('selected');
        });
      });

      body.querySelector('#formCategory').addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = body.querySelector('#catName').value.trim();
        try {
          if (isEdit) {
            await store.updateCategory(existing.id, { name, color: selectedColor });
            showToast('Categoria atualizada!', 'success');
          } else {
            await store.addCategory(activeMonth.id, { name, color: selectedColor });
            showToast(`Categoria "${name}" criada!`, 'success');
          }
          closeModal();
        } catch (err) {
          showToast(err.message || 'Erro ao salvar categoria.', 'error');
        }
      });
    });
  }

  function openExpenseModal(preselectedCatId, existing) {
    const activeMonth = store.getMonthById(state.activeMonthId);
    if (!activeMonth) return;
    const cats = store.getCategories(activeMonth.id);
    if (cats.length === 0) {
      showToast('Crie ao menos uma categoria antes de lançar um gasto.', 'error');
      openCategoryModal(null);
      return;
    }

    const isEdit = Boolean(existing);
    const activeCatId = (existing && existing.category_id) || preselectedCatId || cats[0].id;
    const defaultDate = existing ? existing.date : U.getTodayISO();
    const timeSourceLabel = U.getTimeSource() === 'internet' ? 'internet' : 'dispositivo';

    const catOptions = cats
      .map((c) => `<option value="${U.escapeHtml(c.id)}" ${c.id === activeCatId ? 'selected' : ''}>${U.escapeHtml(c.name)}</option>`)
      .join('');

    openModal(isEdit ? 'Editar Lançamento' : 'Novo Lançamento de Gasto', `
      <form id="formExpense">
        <div class="form-group">
          <label class="form-label" for="expCategory">Categoria</label>
          <select id="expCategory" class="form-select" required>${catOptions}</select>
        </div>

        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="expAmount">Valor (R$)</label>
            <input id="expAmount" type="text" inputmode="decimal" class="form-input" placeholder="0,00" value="${existing ? U.formatCurrencyInput(existing.amount) : ''}" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="expDate" style="display:flex;justify-content:space-between;align-items:center;">
              <span>Dia do lançamento</span>
              <button type="button" id="btnUseToday" style="background:none;border:none;color:var(--accent);font-size:11.5px;font-weight:700;padding:0;">Usar hoje</button>
            </label>
            <input id="expDate" type="date" class="form-input" value="${U.escapeHtml(defaultDate)}" required />
          </div>
        </div>
        ${!isEdit ? `<div class="form-hint" id="expDateHint" style="margin:-6px 0 12px;">📅 Data preenchida automaticamente com o dia atual (${U.escapeHtml(timeSourceLabel)}).</div>` : ''}

        <div class="form-group">
          <label class="form-label" for="expDesc">Descrição (opcional)</label>
          <input id="expDesc" type="text" class="form-input" placeholder="Ex: Mensalidade, Uber, Recarga bilhete..." value="${U.escapeHtml(existing ? existing.description : '')}" />
          <div class="form-hint">Se deixar em branco, o nome da categoria será usado automaticamente.</div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn btn-ghost" id="btnCancelModal">Cancelar</button>
          <button type="submit" class="btn btn-primary">${isEdit ? 'Salvar Alterações' : 'Registrar Gasto'}</button>
        </div>
      </form>
    `, (body) => {
      body.querySelector('#btnCancelModal').addEventListener('click', closeModal);
      const dateInput = body.querySelector('#expDate');
      const useTodayBtn = body.querySelector('#btnUseToday');
      if (useTodayBtn) {
        useTodayBtn.addEventListener('click', () => {
          dateInput.value = U.getTodayISO();
        });
      }
      if (!isEdit && U.getTimeSource() !== 'internet') {
        U.syncCurrentTime().then(() => {
          const hint = body.querySelector('#expDateHint');
          if (hint && document.body.contains(hint)) {
            if (!dateInput.dataset.userEdited) {
              dateInput.value = U.getTodayISO();
            }
            hint.textContent = `📅 Data preenchida automaticamente com o dia atual (${U.getTimeSource() === 'internet' ? 'internet' : 'dispositivo'}).`;
          }
        });
      }
      dateInput.addEventListener('change', () => {
        dateInput.dataset.userEdited = '1';
      });
      const amtInput = body.querySelector('#expAmount');
      setTimeout(() => { amtInput.focus(); if (isEdit) amtInput.select(); }, 70);

      body.querySelector('#formExpense').addEventListener('submit', async (e) => {
        e.preventDefault();
        const categoryId = body.querySelector('#expCategory').value;
        const amount = body.querySelector('#expAmount').value;
        const date = body.querySelector('#expDate').value;
        const description = body.querySelector('#expDesc').value.trim();

        try {
          if (isEdit) {
            await store.updateExpense(existing.id, { category_id: categoryId, amount, date, description });
            showToast('Lançamento atualizado!', 'success');
          } else {
            await store.addExpense(activeMonth.id, categoryId, { amount, date, description });
            showToast('Gasto registrado!', 'success');
          }
          closeModal();
        } catch (err) {
          showToast(err.message || 'Erro ao salvar lançamento.', 'error');
        }
      });
    });
  }

  function openAddYearModal() {
    const years = store.getYears();
    const nextYear = Math.max(...years) + 1;
    openModal('Adicionar Outro Ano', `
      <form id="formAddYear">
        <div class="form-group">
          <label class="form-label" for="newYearInput">Qual ano deseja adicionar?</label>
          <input id="newYearInput" type="number" class="form-input" min="2000" max="2100" value="${nextYear}" required />
          <div class="form-hint">Ao adicionar um novo ano, você poderá criar meses nele normalmente (padrão atual: 2027).</div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-ghost" id="btnCancelModal">Cancelar</button>
          <button type="submit" class="btn btn-primary">Ir para este Ano</button>
        </div>
      </form>
    `, (body) => {
      body.querySelector('#btnCancelModal').addEventListener('click', closeModal);
      body.querySelector('#formAddYear').addEventListener('submit', (e) => {
        e.preventDefault();
        const val = parseInt(body.querySelector('#newYearInput').value, 10);
        if (!val || val < 2000 || val > 2100) return;
        state.activeYear = val;
        const ms = store.getMonthsByYear(val);
        state.activeMonthId = ms.length > 0 ? ms[0].id : null;
        closeModal();
        render();
        if (ms.length === 0) openNewMonthModal();
      });
    });
  }

  // =========================================================================
  // Cloud Sync (Supabase) & Backup Modal
  // =========================================================================
  function openCloudModal(initialTab) {
    let activeTab = initialTab || 'cloud';

    function renderCloudModalContent(body) {
      const cfg = store.getSupabaseConfig();
      const supaLoaded = Boolean(global.supabase && typeof global.supabase.createClient === 'function');

      let tabBody = '';

      if (activeTab === 'cloud') {
        if (!supaLoaded) {
          tabBody = `
            <div class="info-banner warn">
              ⚠️ Você parece estar offline (biblioteca do Supabase não carregou). Seus dados continuam funcionando normalmente no <strong>Modo Local</strong>.
            </div>
          `;
        } else if (store.mode === 'cloud' && store.user) {
          tabBody = `
            <div class="info-banner success">
              ✅ <strong>Sincronização na Nuvem Ativa!</strong><br/>
              Conectado como <strong>${U.escapeHtml(store.user.email)}</strong>. Tudo que você lançar no PC aparece no celular e vice-versa.
            </div>

            <div style="display:flex;flex-direction:column;gap:10px;">
              <button type="button" class="btn btn-primary" id="btnSyncNow">🔄 Sincronizar Agora</button>
              ${store.hasLocalData() ? `<button type="button" class="btn btn-soft" id="btnMigrateLocal">⬆️ Enviar dados salvos no Modo Local para a Nuvem</button>` : ''}
              <button type="button" class="btn btn-danger-ghost" id="btnSignOut">Sair da Conta</button>
            </div>
          `;
        } else if (cfg.configured) {
          tabBody = `
            <div class="info-banner">
              ☁️ <strong>Supabase conectado!</strong> Entre na sua conta ou crie uma nova para sincronizar PC e celular.
            </div>
            <form id="formAuth">
              <div class="form-group">
                <label class="form-label" for="authEmail">E-mail</label>
                <input id="authEmail" type="email" class="form-input" placeholder="seu@email.com" required />
              </div>
              <div class="form-group">
                <label class="form-label" for="authPass">Senha (mín. 6 caracteres)</label>
                <input id="authPass" type="password" class="form-input" minlength="6" placeholder="••••••" required />
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px;">
                <button type="submit" class="btn btn-primary" style="flex:1;" data-action="signin">Entrar</button>
                <button type="button" class="btn btn-soft" style="flex:1;" id="btnSignUp">Criar Conta</button>
              </div>
            </form>
            ${!cfg.fromFile ? `
              <div class="divider"></div>
              <button type="button" class="btn btn-ghost btn-sm" id="btnEditSupaCfg">Alterar URL / Chave do Supabase</button>
            ` : ''}
          `;
        } else {
          tabBody = `
            <div class="info-banner">
              📱 <strong>Sincronize PC e Celular gratuitamente com Supabase:</strong><br/>
              1. Crie um projeto gratuito em <strong>supabase.com</strong>.<br/>
              2. No <strong>SQL Editor</strong>, cole o arquivo <code>supabase/schema.sql</code> e clique em Run.<br/>
              3. Em <strong>Project Settings → API</strong>, copie a <strong>Project URL</strong> e a chave <strong>anon public</strong> abaixo (ou salve em <code>js/config.js</code> antes de publicar).
            </div>
            <form id="formSupaConfig">
              <div class="form-group">
                <label class="form-label" for="supaUrl">Supabase Project URL</label>
                <input id="supaUrl" type="url" class="form-input" placeholder="https://seu-projeto.supabase.co" value="${U.escapeHtml(cfg.url)}" required />
              </div>
              <div class="form-group">
                <label class="form-label" for="supaKey">Supabase Anon Public Key</label>
                <input id="supaKey" type="text" class="form-input" placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6..." value="${U.escapeHtml(cfg.anonKey)}" required />
              </div>
              <div class="modal-footer">
                <button type="button" class="btn btn-ghost" id="btnCancelModal">Continuar no Modo Local</button>
                <button type="submit" class="btn btn-primary">Conectar Supabase</button>
              </div>
            </form>
          `;
        }
      } else {
        tabBody = `
          <div class="info-banner">
            💾 Faça uma cópia de segurança dos seus meses, recebimentos, categorias e lançamentos em formato JSON a qualquer momento.
          </div>
          <div style="display:flex;flex-direction:column;gap:10px;">
            <button type="button" class="btn btn-primary" id="btnExportJson">⬇️ Baixar Backup (.json)</button>
            ${store.mode === 'local' ? `
              <label class="btn btn-ghost" style="cursor:pointer;">
                ⬆️ Restaurar Backup (.json)
                <input type="file" id="inputImportJson" accept=".json,application/json" style="display:none;" />
              </label>
            ` : `<p class="form-hint">Para restaurar um arquivo JSON, saia para o Modo Local, importe o arquivo e depois use "Enviar dados locais para a Nuvem".</p>`}
          </div>
        `;
      }

      body.innerHTML = `
        <div class="modal-tabs">
          <button type="button" class="modal-tab ${activeTab === 'cloud' ? 'active' : ''}" data-tab="cloud">☁️ Nuvem (PC + Celular)</button>
          <button type="button" class="modal-tab ${activeTab === 'backup' ? 'active' : ''}" data-tab="backup">💾 Backup JSON</button>
        </div>
        <div id="cloudTabInner">${tabBody}</div>
      `;

      body.querySelectorAll('.modal-tab').forEach((tabBtn) => {
        tabBtn.addEventListener('click', () => {
          activeTab = tabBtn.dataset.tab;
          renderCloudModalContent(body);
        });
      });

      const cancelBtn = body.querySelector('#btnCancelModal');
      if (cancelBtn) cancelBtn.addEventListener('click', closeModal);

      // Form Supabase Config
      const cfgForm = body.querySelector('#formSupaConfig');
      if (cfgForm) {
        cfgForm.addEventListener('submit', (e) => {
          e.preventDefault();
          const url = body.querySelector('#supaUrl').value.trim();
          const key = body.querySelector('#supaKey').value.trim();
          store.saveSupabaseConfig(url, key);
          showToast('Supabase configurado! Agora faça login ou crie sua conta.', 'success');
          renderCloudModalContent(body);
        });
      }

      // Edit Supabase Config
      const editCfgBtn = body.querySelector('#btnEditSupaCfg');
      if (editCfgBtn) {
        editCfgBtn.addEventListener('click', () => {
          store.saveSupabaseConfig('', '');
          renderCloudModalContent(body);
        });
      }

      // Auth Form
      const authForm = body.querySelector('#formAuth');
      if (authForm) {
        authForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          const email = body.querySelector('#authEmail').value.trim();
          const pass = body.querySelector('#authPass').value;
          try {
            await store.signIn(email, pass);
            showToast('Conectado à nuvem com sucesso!', 'success');
            closeModal();
          } catch (err) {
            showToast(err.message || 'E-mail ou senha inválidos.', 'error');
          }
        });

        const signUpBtn = body.querySelector('#btnSignUp');
        if (signUpBtn) {
          signUpBtn.addEventListener('click', async () => {
            const email = body.querySelector('#authEmail').value.trim();
            const pass = body.querySelector('#authPass').value;
            if (!email || pass.length < 6) {
              showToast('Informe um e-mail válido e senha com pelo menos 6 caracteres.', 'error');
              return;
            }
            try {
              const res = await store.signUp(email, pass);
              if (res.session) {
                showToast('Conta criada e conectada!', 'success');
                closeModal();
              } else {
                showToast('Conta criada! Verifique seu e-mail para confirmar (ou desative a confirmação de e-mail no Supabase).', 'success');
              }
            } catch (err) {
              showToast(err.message || 'Erro ao criar conta.', 'error');
            }
          });
        }
      }

      // Signed-in actions
      const syncNowBtn = body.querySelector('#btnSyncNow');
      if (syncNowBtn) {
        syncNowBtn.addEventListener('click', async () => {
          try {
            await store.syncFromCloud();
            showToast('Dados sincronizados com a nuvem!', 'success');
          } catch (err) {
            showToast(err.message || 'Erro ao sincronizar.', 'error');
          }
        });
      }

      const migrateBtn = body.querySelector('#btnMigrateLocal');
      if (migrateBtn) {
        migrateBtn.addEventListener('click', async () => {
          if (!confirm('Enviar os meses salvos no Modo Local deste aparelho para sua conta na nuvem?')) return;
          try {
            const count = await store.migrateLocalToCloud();
            showToast(count > 0 ? `${count} mês(es) enviados para a nuvem!` : 'Os meses locais já existem na nuvem.', 'success');
          } catch (err) {
            showToast(err.message || 'Erro na migração.', 'error');
          }
        });
      }

      const signOutBtn = body.querySelector('#btnSignOut');
      if (signOutBtn) {
        signOutBtn.addEventListener('click', async () => {
          await store.signOut();
          showToast('Desconectado. Voltando ao Modo Local.');
          renderCloudModalContent(body);
        });
      }

      // Backup actions
      const exportBtn = body.querySelector('#btnExportJson');
      if (exportBtn) {
        exportBtn.addEventListener('click', () => {
          const blob = new Blob([store.exportJSON()], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `financi-backup-${new Date().toISOString().slice(0, 10)}.json`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          URL.revokeObjectURL(url);
          showToast('Backup baixado!', 'success');
        });
      }

      const importInput = body.querySelector('#inputImportJson');
      if (importInput) {
        importInput.addEventListener('change', (e) => {
          const file = e.target.files && e.target.files[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = () => {
            try {
              store.importJSON(String(reader.result || ''));
              showToast('Backup restaurado com sucesso!', 'success');
              closeModal();
            } catch (err) {
              showToast(err.message || 'Arquivo inválido.', 'error');
            }
          };
          reader.readAsText(file);
        });
      }
    }

    openModal('Nuvem & Backup', '', renderCloudModalContent);
  }

  // =========================================================================
  // Top-level Bindings & Init
  // =========================================================================
  el.yearSelect.addEventListener('change', () => {
    state.activeYear = parseInt(el.yearSelect.value, 10);
    const months = store.getMonthsByYear(state.activeYear);
    state.activeMonthId = months.length > 0 ? months[months.length - 1].id : null;
    render();
  });

  el.btnAddYear.addEventListener('click', openAddYearModal);
  el.btnNewMonth.addEventListener('click', openNewMonthModal);
  el.btnCloudSync.addEventListener('click', () => openCloudModal('cloud'));

  function render() {
    ensureValidSelection();
    renderHeader();
    renderMonthStrip();
    renderDashboard();
  }

  store.subscribe(render);

  let lastAutoSyncAt = 0;
  function maybeAutoSync() {
    if (store.mode !== 'cloud' || !store.user || store.syncing) return;
    if (document.visibilityState === 'hidden') return;
    const now = Date.now();
    if (now - lastAutoSyncAt < 5000) return;
    lastAutoSyncAt = now;
    store.syncFromCloud().catch(() => {});
  }

  document.addEventListener('visibilitychange', maybeAutoSync);
  window.addEventListener('focus', maybeAutoSync);
  window.addEventListener('online', maybeAutoSync);

  async function bootstrap() {
    initTheme();
    U.syncCurrentTime();
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
    await store.init();
    lastAutoSyncAt = Date.now();
    render();
  }

  bootstrap();
})(window);
