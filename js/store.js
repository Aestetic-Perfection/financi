(function (global) {
  'use strict';

  const U = global.FinanciUtils;

  const STORAGE_DATA_KEY = 'financi_data_v1';
  const STORAGE_META_KEY = 'financi_meta_v1';
  const STORAGE_SUPA_KEY = 'financi_supabase_cfg_v1';

  const DEFAULT_STARTER_CATEGORIES = [
    { name: 'Faculdade', color: '#6366f1' },
    { name: 'Conta de Luz', color: '#f59e0b' },
    { name: 'Transporte', color: '#06b6d4' }
  ];

  const DEFAULT_STARTER_INCOMES = [
    { title: 'Recebimento Dia 5', day_of_month: 5 },
    { title: 'Recebimento Dia 20', day_of_month: 20 }
  ];

  class FinanciStore {
    constructor() {
      this.data = { months: [], incomes: [], categories: [], expenses: [] };
      this.meta = { seeded: false, lastYear: (global.FINANCI_CONFIG && global.FINANCI_CONFIG.DEFAULT_YEAR) || 2027 };
      this.supabase = null;
      this.user = null;
      this.mode = 'local'; // 'local' | 'cloud'
      this.syncing = false;
      this.listeners = new Set();
    }

    subscribe(fn) {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    }

    emit() {
      this.listeners.forEach((fn) => {
        try { fn(); } catch (e) { console.error(e); }
      });
    }

    getSupabaseConfig() {
      const fileCfg = global.FINANCI_CONFIG || {};
      let saved = {};
      try {
        saved = JSON.parse(localStorage.getItem(STORAGE_SUPA_KEY) || '{}');
      } catch (_) {}
      const url = (fileCfg.SUPABASE_URL || saved.url || '').trim();
      const anonKey = (fileCfg.SUPABASE_ANON_KEY || saved.anonKey || '').trim();
      const fromFile = Boolean(fileCfg.SUPABASE_URL && fileCfg.SUPABASE_ANON_KEY);
      return { url, anonKey, configured: Boolean(url && anonKey), fromFile };
    }

    saveSupabaseConfig(url, anonKey) {
      const cleanUrl = String(url || '').trim().replace(/\/+$/, '');
      const cleanKey = String(anonKey || '').trim();
      if (!cleanUrl || !cleanKey) {
        localStorage.removeItem(STORAGE_SUPA_KEY);
      } else {
        localStorage.setItem(STORAGE_SUPA_KEY, JSON.stringify({ url: cleanUrl, anonKey: cleanKey }));
      }
      this._initSupabaseClient();
      this.emit();
    }

    _initSupabaseClient() {
      const cfg = this.getSupabaseConfig();
      if (cfg.configured && global.supabase && typeof global.supabase.createClient === 'function') {
        this.supabase = global.supabase.createClient(cfg.url, cfg.anonKey, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true
          }
        });
      } else {
        this.supabase = null;
      }
    }

    _loadLocal() {
      try {
        const rawData = localStorage.getItem(STORAGE_DATA_KEY);
        if (rawData) {
          const parsed = JSON.parse(rawData);
          this.data = {
            months: Array.isArray(parsed.months) ? parsed.months : [],
            incomes: Array.isArray(parsed.incomes) ? parsed.incomes : [],
            categories: Array.isArray(parsed.categories) ? parsed.categories : [],
            expenses: Array.isArray(parsed.expenses) ? parsed.expenses : []
          };
        }
        const rawMeta = localStorage.getItem(STORAGE_META_KEY);
        if (rawMeta) {
          this.meta = Object.assign(this.meta, JSON.parse(rawMeta));
        }
      } catch (e) {
        console.warn('Falha ao ler dados locais:', e);
      }
    }

    _saveLocal() {
      try {
        localStorage.setItem(STORAGE_DATA_KEY, JSON.stringify(this.data));
        localStorage.setItem(STORAGE_META_KEY, JSON.stringify(this.meta));
      } catch (e) {
        console.warn('Falha ao salvar dados locais:', e);
      }
    }

    hasLocalData() {
      try {
        const raw = localStorage.getItem(STORAGE_DATA_KEY);
        if (!raw) return false;
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed.months) && parsed.months.length > 0;
      } catch (_) {
        return false;
      }
    }

    async init() {
      this._loadLocal();
      this._initSupabaseClient();

      if (this.supabase) {
        try {
          const { data: sessionData } = await this.supabase.auth.getSession();
          if (sessionData && sessionData.session && sessionData.session.user) {
            this.user = sessionData.session.user;
            this.mode = 'cloud';
            await this.syncFromCloud();
            this.supabase.auth.onAuthStateChange(async (_event, session) => {
              const prevUserId = this.user ? this.user.id : null;
              const nextUserId = session && session.user ? session.user.id : null;
              this.user = session ? session.user : null;
              if (nextUserId && nextUserId !== prevUserId) {
                this.mode = 'cloud';
                await this.syncFromCloud();
              } else if (!nextUserId && prevUserId) {
                this.mode = 'local';
                this._loadLocal();
                this.emit();
              }
            });
            return;
          }
        } catch (err) {
          console.warn('Supabase session check failed, falling back to local mode:', err);
        }
      }

      this.mode = 'local';
      if (!this.meta.seeded && this.data.months.length === 0) {
        const defaultYear = (global.FINANCI_CONFIG && global.FINANCI_CONFIG.DEFAULT_YEAR) || 2027;
        await this.createMonth(defaultYear, 1, null, { silent: true });
        this.meta.seeded = true;
        this._saveLocal();
      }
      this.emit();
    }

    // -------------------------------------------------------------------------
    // Cloud Authentication & Sync
    // -------------------------------------------------------------------------
    async signIn(email, password) {
      if (!this.supabase) throw new Error('Supabase não está configurado.');
      const { data, error } = await this.supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      this.user = data.user;
      this.mode = 'cloud';
      await this.syncFromCloud();
      return data.user;
    }

    async signUp(email, password) {
      if (!this.supabase) throw new Error('Supabase não está configurado.');
      const { data, error } = await this.supabase.auth.signUp({ email, password });
      if (error) throw error;
      if (data.session && data.user) {
        this.user = data.user;
        this.mode = 'cloud';
        await this.syncFromCloud();
      }
      return data;
    }

    async signOut() {
      if (this.supabase) {
        await this.supabase.auth.signOut();
      }
      this.user = null;
      this.mode = 'local';
      this._loadLocal();
      this.emit();
    }

    async syncFromCloud() {
      if (!this.supabase || !this.user) return;
      this.syncing = true;
      this.emit();
      try {
        const [mRes, iRes, cRes, eRes] = await Promise.all([
          this.supabase.from('months').select('*').order('year', { ascending: true }).order('month', { ascending: true }),
          this.supabase.from('incomes').select('*').order('sort_order', { ascending: true }),
          this.supabase.from('categories').select('*').order('sort_order', { ascending: true }),
          this.supabase.from('expenses').select('*').order('date', { ascending: true })
        ]);

        if (mRes.error) throw mRes.error;
        if (iRes.error) throw iRes.error;
        if (cRes.error) throw cRes.error;
        if (eRes.error) throw eRes.error;

        this.data = {
          months: mRes.data || [],
          incomes: (iRes.data || []).map((x) => ({ ...x, amount: Number(x.amount) || 0 })),
          categories: cRes.data || [],
          expenses: (eRes.data || []).map((x) => ({ ...x, amount: Number(x.amount) || 0 }))
        };

        // If brand new cloud account with 0 months, seed Janeiro 2027 automatically
        if (this.data.months.length === 0) {
          const defaultYear = (global.FINANCI_CONFIG && global.FINANCI_CONFIG.DEFAULT_YEAR) || 2027;
          await this.createMonth(defaultYear, 1, null, { silent: true });
        }
      } finally {
        this.syncing = false;
        this.emit();
      }
    }

    async migrateLocalToCloud() {
      if (!this.supabase || !this.user) {
        throw new Error('Faça login na nuvem antes de enviar seus dados locais.');
      }
      const raw = localStorage.getItem(STORAGE_DATA_KEY);
      if (!raw) throw new Error('Nenhum dado local encontrado para migrar.');
      const localData = JSON.parse(raw);
      if (!localData.months || localData.months.length === 0) {
        throw new Error('Nenhum mês salvo localmente.');
      }

      this.syncing = true;
      this.emit();
      try {
        const monthIdMap = new Map();
        const catIdMap = new Map();

        for (const lm of localData.months) {
          const existing = this.data.months.find((m) => m.year === lm.year && m.month === lm.month);
          if (existing) {
            // Skip duplicate year/month so we don't clobber existing cloud data
            continue;
          }
          const newMonthId = U.uuid();
          const { error: mErr } = await this.supabase.from('months').insert({
            id: newMonthId,
            user_id: this.user.id,
            year: lm.year,
            month: lm.month
          });
          if (mErr) throw mErr;
          monthIdMap.set(lm.id, newMonthId);

          const lIncomes = (localData.incomes || []).filter((i) => i.month_id === lm.id);
          if (lIncomes.length) {
            const rows = lIncomes.map((i, idx) => ({
              id: U.uuid(),
              user_id: this.user.id,
              month_id: newMonthId,
              title: i.title,
              amount: Number(i.amount) || 0,
              day_of_month: Number(i.day_of_month) || 5,
              date: i.date || U.makeDateISO(lm.year, lm.month, i.day_of_month || 5),
              notes: i.notes || '',
              sort_order: typeof i.sort_order === 'number' ? i.sort_order : idx
            }));
            const { error: iErr } = await this.supabase.from('incomes').insert(rows);
            if (iErr) throw iErr;
          }

          const lCats = (localData.categories || []).filter((c) => c.month_id === lm.id);
          if (lCats.length) {
            const rows = lCats.map((c, idx) => {
              const newCatId = U.uuid();
              catIdMap.set(c.id, newCatId);
              return {
                id: newCatId,
                user_id: this.user.id,
                month_id: newMonthId,
                name: c.name,
                color: c.color || '#3b82f6',
                sort_order: typeof c.sort_order === 'number' ? c.sort_order : idx
              };
            });
            const { error: cErr } = await this.supabase.from('categories').insert(rows);
            if (cErr) throw cErr;
          }

          const lExps = (localData.expenses || []).filter((e) => e.month_id === lm.id && catIdMap.has(e.category_id));
          if (lExps.length) {
            const rows = lExps.map((e) => ({
              id: U.uuid(),
              user_id: this.user.id,
              month_id: newMonthId,
              category_id: catIdMap.get(e.category_id),
              description: e.description || '',
              amount: Number(e.amount) || 0,
              date: e.date || U.makeDateISO(lm.year, lm.month, 1)
            }));
            const { error: eErr } = await this.supabase.from('expenses').insert(rows);
            if (eErr) throw eErr;
          }
        }

        await this.syncFromCloud();
        return monthIdMap.size;
      } finally {
        this.syncing = false;
        this.emit();
      }
    }

    // -------------------------------------------------------------------------
    // Queries / Selectors
    // -------------------------------------------------------------------------
    getYears() {
      const set = new Set([(global.FINANCI_CONFIG && global.FINANCI_CONFIG.DEFAULT_YEAR) || 2027]);
      this.data.months.forEach((m) => set.add(Number(m.year)));
      return Array.from(set).sort((a, b) => a - b);
    }

    getMonthsByYear(year) {
      return this.data.months
        .filter((m) => Number(m.year) === Number(year))
        .sort((a, b) => a.month - b.month);
    }

    getAllMonthsSorted() {
      return [...this.data.months].sort((a, b) => (a.year - b.year) || (a.month - b.month));
    }

    getMonthById(monthId) {
      return this.data.months.find((m) => m.id === monthId) || null;
    }

    findPreviousMonth(year, month) {
      const targetKey = year * 12 + month;
      const sorted = this.getAllMonthsSorted();
      // Prefer the closest existing month BEFORE target
      const before = sorted.filter((m) => (m.year * 12 + m.month) < targetKey);
      if (before.length > 0) return before[before.length - 1];
      // Otherwise, fallback to the most recent month available
      return sorted.length > 0 ? sorted[sorted.length - 1] : null;
    }

    getIncomes(monthId) {
      return this.data.incomes
        .filter((i) => i.month_id === monthId)
        .sort((a, b) => (a.sort_order - b.sort_order) || (a.day_of_month - b.day_of_month));
    }

    getCategories(monthId) {
      return this.data.categories
        .filter((c) => c.month_id === monthId)
        .sort((a, b) => a.sort_order - b.sort_order);
    }

    getExpensesByMonth(monthId) {
      return this.data.expenses
        .filter((e) => e.month_id === monthId)
        .sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.created_at || '').localeCompare(String(b.created_at || '')));
    }

    getExpensesByCategory(categoryId) {
      return this.data.expenses
        .filter((e) => e.category_id === categoryId)
        .sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.created_at || '').localeCompare(String(b.created_at || '')));
    }

    getMonthSummary(monthId) {
      const incomes = this.getIncomes(monthId);
      const categories = this.getCategories(monthId);
      const expenses = this.getExpensesByMonth(monthId);

      const totalIncome = incomes.reduce((acc, i) => acc + (Number(i.amount) || 0), 0);
      const totalExpenses = expenses.reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
      const balance = totalIncome - totalExpenses;

      const byCategory = categories.map((cat) => {
        const items = expenses.filter((e) => e.category_id === cat.id);
        const total = items.reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
        const percent = totalExpenses > 0 ? (total / totalExpenses) * 100 : 0;
        return {
          category: cat,
          items,
          total,
          percent
        };
      });

      return {
        totalIncome,
        totalExpenses,
        balance,
        committedPercent: totalIncome > 0 ? (totalExpenses / totalIncome) * 100 : 0,
        incomes,
        categories,
        expenses,
        byCategory
      };
    }

    // -------------------------------------------------------------------------
    // Mutations — Months
    // -------------------------------------------------------------------------
    async createMonth(year, month, sourceMonthId, opts) {
      const y = Number(year);
      const m = Number(month);
      const exists = this.data.months.find((x) => x.year === y && x.month === m);
      if (exists) {
        throw new Error(`${U.MONTH_NAMES[m - 1]} de ${y} já existe.`);
      }

      const sourceMonth = sourceMonthId
        ? this.getMonthById(sourceMonthId)
        : this.findPreviousMonth(y, m);

      const monthObj = {
        id: U.uuid(),
        year: y,
        month: m,
        created_at: new Date().toISOString()
      };

      // Clone categories from previous month (preserving exact sort_order!) or seed defaults
      const prevCategories = sourceMonth ? this.getCategories(sourceMonth.id) : [];
      const newCategories = (prevCategories.length > 0 ? prevCategories : DEFAULT_STARTER_CATEGORIES).map((c, idx) => ({
        id: U.uuid(),
        month_id: monthObj.id,
        name: c.name,
        color: c.color,
        sort_order: idx,
        created_at: new Date().toISOString()
      }));

      // Clone income slots (Day 5, Day 20, or previous month's slots) with amount 0
      const prevIncomes = sourceMonth ? this.getIncomes(sourceMonth.id) : [];
      const incomeTemplates = prevIncomes.length > 0
        ? prevIncomes.map((i) => ({ title: i.title, day_of_month: i.day_of_month || U.getDayFromISO(i.date) || 5 }))
        : DEFAULT_STARTER_INCOMES;

      const newIncomes = incomeTemplates.map((inc, idx) => ({
        id: U.uuid(),
        month_id: monthObj.id,
        title: inc.title,
        amount: 0,
        day_of_month: inc.day_of_month,
        date: U.makeDateISO(y, m, inc.day_of_month),
        notes: '',
        sort_order: idx,
        created_at: new Date().toISOString()
      }));

      if (this.mode === 'cloud' && this.supabase && this.user) {
        const { error: mErr } = await this.supabase.from('months').insert({
          id: monthObj.id,
          user_id: this.user.id,
          year: y,
          month: m
        });
        if (mErr) throw mErr;

        if (newCategories.length) {
          const { error: cErr } = await this.supabase.from('categories').insert(
            newCategories.map((c) => ({
              id: c.id,
              user_id: this.user.id,
              month_id: c.month_id,
              name: c.name,
              color: c.color,
              sort_order: c.sort_order
            }))
          );
          if (cErr) throw cErr;
        }

        if (newIncomes.length) {
          const { error: iErr } = await this.supabase.from('incomes').insert(
            newIncomes.map((i) => ({
              id: i.id,
              user_id: this.user.id,
              month_id: i.month_id,
              title: i.title,
              amount: i.amount,
              day_of_month: i.day_of_month,
              date: i.date,
              notes: i.notes,
              sort_order: i.sort_order
            }))
          );
          if (iErr) throw iErr;
        }
      }

      this.data.months.push(monthObj);
      this.data.categories.push(...newCategories);
      this.data.incomes.push(...newIncomes);
      if (this.mode === 'local') this._saveLocal();
      if (!opts || !opts.silent) this.emit();
      return monthObj;
    }

    async deleteMonth(monthId) {
      if (this.mode === 'cloud' && this.supabase && this.user) {
        const { error } = await this.supabase.from('months').delete().eq('id', monthId);
        if (error) throw error;
      }
      this.data.months = this.data.months.filter((m) => m.id !== monthId);
      this.data.incomes = this.data.incomes.filter((i) => i.month_id !== monthId);
      this.data.categories = this.data.categories.filter((c) => c.month_id !== monthId);
      this.data.expenses = this.data.expenses.filter((e) => e.month_id !== monthId);
      if (this.mode === 'local') this._saveLocal();
      this.emit();
    }

    // -------------------------------------------------------------------------
    // Mutations — Incomes
    // -------------------------------------------------------------------------
    async addIncome(monthId, { title, amount, date, notes }) {
      const m = this.getMonthById(monthId);
      if (!m) throw new Error('Mês não encontrado.');
      const existing = this.getIncomes(monthId);
      const day = U.getDayFromISO(date);
      const item = {
        id: U.uuid(),
        month_id: monthId,
        title: String(title || 'Recebimento').trim(),
        amount: U.parseCurrency(amount),
        day_of_month: day,
        date: date || U.makeDateISO(m.year, m.month, day),
        notes: String(notes || '').trim(),
        sort_order: existing.length,
        created_at: new Date().toISOString()
      };

      if (this.mode === 'cloud' && this.supabase && this.user) {
        const { error } = await this.supabase.from('incomes').insert({
          id: item.id,
          user_id: this.user.id,
          month_id: item.month_id,
          title: item.title,
          amount: item.amount,
          day_of_month: item.day_of_month,
          date: item.date,
          notes: item.notes,
          sort_order: item.sort_order
        });
        if (error) throw error;
      }

      this.data.incomes.push(item);
      if (this.mode === 'local') this._saveLocal();
      this.emit();
      return item;
    }

    async updateIncome(incomeId, updates) {
      const idx = this.data.incomes.findIndex((i) => i.id === incomeId);
      if (idx === -1) return;
      const current = this.data.incomes[idx];
      const nextDate = updates.date !== undefined ? updates.date : current.date;
      const next = {
        ...current,
        title: updates.title !== undefined ? String(updates.title).trim() : current.title,
        amount: updates.amount !== undefined ? U.parseCurrency(updates.amount) : current.amount,
        date: nextDate,
        day_of_month: nextDate ? U.getDayFromISO(nextDate) : current.day_of_month,
        notes: updates.notes !== undefined ? String(updates.notes).trim() : current.notes
      };

      if (this.mode === 'cloud' && this.supabase && this.user) {
        const { error } = await this.supabase
          .from('incomes')
          .update({
            title: next.title,
            amount: next.amount,
            day_of_month: next.day_of_month,
            date: next.date,
            notes: next.notes
          })
          .eq('id', incomeId);
        if (error) throw error;
      }

      this.data.incomes[idx] = next;
      if (this.mode === 'local') this._saveLocal();
      this.emit();
      return next;
    }

    async deleteIncome(incomeId) {
      if (this.mode === 'cloud' && this.supabase && this.user) {
        const { error } = await this.supabase.from('incomes').delete().eq('id', incomeId);
        if (error) throw error;
      }
      this.data.incomes = this.data.incomes.filter((i) => i.id !== incomeId);
      if (this.mode === 'local') this._saveLocal();
      this.emit();
    }

    // -------------------------------------------------------------------------
    // Mutations — Categories (with drag-and-drop & arrow reordering)
    // -------------------------------------------------------------------------
    async addCategory(monthId, { name, color }) {
      const existing = this.getCategories(monthId);
      const item = {
        id: U.uuid(),
        month_id: monthId,
        name: String(name || '').trim(),
        color: color || U.nextColor(existing.map((c) => c.color)),
        sort_order: existing.length,
        created_at: new Date().toISOString()
      };
      if (!item.name) throw new Error('Informe o nome da categoria.');

      if (this.mode === 'cloud' && this.supabase && this.user) {
        const { error } = await this.supabase.from('categories').insert({
          id: item.id,
          user_id: this.user.id,
          month_id: item.month_id,
          name: item.name,
          color: item.color,
          sort_order: item.sort_order
        });
        if (error) throw error;
      }

      this.data.categories.push(item);
      if (this.mode === 'local') this._saveLocal();
      this.emit();
      return item;
    }

    async updateCategory(categoryId, updates) {
      const idx = this.data.categories.findIndex((c) => c.id === categoryId);
      if (idx === -1) return;
      const current = this.data.categories[idx];
      const next = {
        ...current,
        name: updates.name !== undefined ? String(updates.name).trim() : current.name,
        color: updates.color !== undefined ? updates.color : current.color
      };
      if (!next.name) throw new Error('Informe o nome da categoria.');

      if (this.mode === 'cloud' && this.supabase && this.user) {
        const { error } = await this.supabase
          .from('categories')
          .update({ name: next.name, color: next.color })
          .eq('id', categoryId);
        if (error) throw error;
      }

      this.data.categories[idx] = next;
      if (this.mode === 'local') this._saveLocal();
      this.emit();
      return next;
    }

    async deleteCategory(categoryId) {
      if (this.mode === 'cloud' && this.supabase && this.user) {
        const { error } = await this.supabase.from('categories').delete().eq('id', categoryId);
        if (error) throw error;
      }
      this.data.categories = this.data.categories.filter((c) => c.id !== categoryId);
      this.data.expenses = this.data.expenses.filter((e) => e.category_id !== categoryId);
      if (this.mode === 'local') this._saveLocal();
      this.emit();
    }

    async reorderCategories(monthId, orderedIds) {
      const orderMap = new Map();
      orderedIds.forEach((id, idx) => orderMap.set(id, idx));

      // Optimistic local update
      this.data.categories.forEach((c) => {
        if (c.month_id === monthId && orderMap.has(c.id)) {
          c.sort_order = orderMap.get(c.id);
        }
      });
      if (this.mode === 'local') this._saveLocal();
      this.emit();

      if (this.mode === 'cloud' && this.supabase && this.user) {
        const promises = orderedIds.map((id, idx) =>
          this.supabase.from('categories').update({ sort_order: idx }).eq('id', id)
        );
        const results = await Promise.all(promises);
        const failed = results.find((r) => r.error);
        if (failed) throw failed.error;
      }
    }

    async moveCategory(monthId, categoryId, direction) {
      const cats = this.getCategories(monthId);
      const idx = cats.findIndex((c) => c.id === categoryId);
      if (idx === -1) return;
      const targetIdx = idx + direction;
      if (targetIdx < 0 || targetIdx >= cats.length) return;
      const ids = cats.map((c) => c.id);
      const [moved] = ids.splice(idx, 1);
      ids.splice(targetIdx, 0, moved);
      await this.reorderCategories(monthId, ids);
    }

    // -------------------------------------------------------------------------
    // Mutations — Expenses (Lançamentos)
    // -------------------------------------------------------------------------
    async addExpense(monthId, categoryId, { description, amount, date }) {
      const cat = this.data.categories.find((c) => c.id === categoryId);
      const m = this.getMonthById(monthId);
      if (!cat || !m) throw new Error('Categoria ou mês inválido.');

      const parsedAmount = U.parseCurrency(amount);
      if (parsedAmount <= 0) throw new Error('Informe um valor maior que zero.');

      const item = {
        id: U.uuid(),
        month_id: monthId,
        category_id: categoryId,
        description: String(description || '').trim() || cat.name,
        amount: parsedAmount,
        date: date || U.getTodayISO(),
        created_at: new Date().toISOString()
      };

      if (this.mode === 'cloud' && this.supabase && this.user) {
        const { error } = await this.supabase.from('expenses').insert({
          id: item.id,
          user_id: this.user.id,
          month_id: item.month_id,
          category_id: item.category_id,
          description: item.description,
          amount: item.amount,
          date: item.date
        });
        if (error) throw error;
      }

      this.data.expenses.push(item);
      if (this.mode === 'local') this._saveLocal();
      this.emit();
      return item;
    }

    async updateExpense(expenseId, updates) {
      const idx = this.data.expenses.findIndex((e) => e.id === expenseId);
      if (idx === -1) return;
      const current = this.data.expenses[idx];
      const nextAmount = updates.amount !== undefined ? U.parseCurrency(updates.amount) : current.amount;
      if (nextAmount <= 0) throw new Error('Informe um valor maior que zero.');

      const nextCatId = updates.category_id || current.category_id;
      const cat = this.data.categories.find((c) => c.id === nextCatId);
      const next = {
        ...current,
        category_id: nextCatId,
        description: updates.description !== undefined ? (String(updates.description).trim() || (cat ? cat.name : '')) : current.description,
        amount: nextAmount,
        date: updates.date || current.date
      };

      if (this.mode === 'cloud' && this.supabase && this.user) {
        const { error } = await this.supabase
          .from('expenses')
          .update({
            category_id: next.category_id,
            description: next.description,
            amount: next.amount,
            date: next.date
          })
          .eq('id', expenseId);
        if (error) throw error;
      }

      this.data.expenses[idx] = next;
      if (this.mode === 'local') this._saveLocal();
      this.emit();
      return next;
    }

    async deleteExpense(expenseId) {
      if (this.mode === 'cloud' && this.supabase && this.user) {
        const { error } = await this.supabase.from('expenses').delete().eq('id', expenseId);
        if (error) throw error;
      }
      this.data.expenses = this.data.expenses.filter((e) => e.id !== expenseId);
      if (this.mode === 'local') this._saveLocal();
      this.emit();
    }

    // -------------------------------------------------------------------------
    // JSON Backup Export / Import (Local Mode)
    // -------------------------------------------------------------------------
    exportJSON() {
      return JSON.stringify({
        app: 'Financi',
        version: 1,
        exportedAt: new Date().toISOString(),
        data: this.data
      }, null, 2);
    }

    importJSON(rawText) {
      const parsed = JSON.parse(rawText);
      const payload = parsed.data || parsed;
      if (!Array.isArray(payload.months) || !Array.isArray(payload.categories)) {
        throw new Error('Arquivo de backup inválido.');
      }
      this.data = {
        months: payload.months || [],
        incomes: payload.incomes || [],
        categories: payload.categories || [],
        expenses: payload.expenses || []
      };
      this.meta.seeded = true;
      this._saveLocal();
      this.emit();
    }
  }

  global.FinanciStore = FinanciStore;
})(window);
