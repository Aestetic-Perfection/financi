(function (global) {
  'use strict';

  const U = global.FinanciUtils;

  const STORAGE_DATA_KEY = 'financi_data_v1';
  const STORAGE_META_KEY = 'financi_meta_v1';

  const DEFAULT_STARTER_CATEGORIES = [
    { name: 'Faculdade', color: '#6366f1' },
    { name: 'Conta de Luz', color: '#f59e0b' },
    { name: 'Transporte', color: '#06b6d4' }
  ];

  const DEFAULT_STARTER_INCOMES = [
    { title: 'Recebimento Dia 5', day_of_month: 5 },
    { title: 'Recebimento Dia 20', day_of_month: 20 },
    { title: 'Vale Transporte', day_of_month: 1 },
    { title: 'Vale Alimentação', day_of_month: 1 }
  ];

  const EXTRA_BENEFIT_INCOMES = [
    { title: 'Vale Transporte', day_of_month: 1, match: /vale[\s-]*transporte/i },
    { title: 'Vale Alimentação', day_of_month: 1, match: /vale[\s-]*alimenta/i }
  ];

  function translateFirebaseError(err) {
    const code = (err && err.code) || '';
    switch (code) {
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return 'E-mail ou senha incorretos.';
      case 'auth/email-already-in-use':
        return 'Este e-mail já tem uma conta cadastrada. Clique em "Entrar".';
      case 'auth/weak-password':
        return 'A senha precisa ter pelo menos 6 caracteres.';
      case 'auth/invalid-email':
        return 'Informe um endereço de e-mail válido.';
      case 'auth/too-many-requests':
        return 'Muitas tentativas seguidas. Aguarde alguns instantes e tente novamente.';
      case 'auth/network-request-failed':
        return 'Sem conexão com a internet no momento.';
      case 'permission-denied':
        return 'Permissão negada no banco de dados. Faça login novamente.';
      default:
        return (err && err.message) || 'Ocorreu um erro na sincronização.';
    }
  }

  class FinanciStore {
    constructor() {
      this.data = { months: [], incomes: [], categories: [], expenses: [] };
      this.meta = { seeded: false, lastYear: (global.FINANCI_CONFIG && global.FINANCI_CONFIG.DEFAULT_YEAR) || 2027 };
      this.auth = null;
      this.db = null;
      this.user = null;
      this.mode = 'local'; // 'local' | 'cloud'
      this.syncing = false;
      this.listeners = new Set();
      this._unsubscribers = [];
      this._cloudSeedAttempted = false;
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

    getCloudConfig() {
      const fb = global.FINANCI_CONFIG && global.FINANCI_CONFIG.FIREBASE;
      const configured = Boolean(fb && fb.apiKey && fb.projectId && fb.appId);
      const sdkLoaded = Boolean(global.firebase && typeof global.firebase.initializeApp === 'function');
      return { configured, sdkLoaded, projectId: fb ? fb.projectId : '' };
    }

    _initFirebase() {
      const cfg = this.getCloudConfig();
      if (!cfg.configured || !cfg.sdkLoaded) return false;
      try {
        if (!global.firebase.apps || global.firebase.apps.length === 0) {
          global.firebase.initializeApp(global.FINANCI_CONFIG.FIREBASE);
        }
        this.auth = global.firebase.auth();
        this.db = global.firebase.firestore();
        // Enable offline cache quietly if supported
        try {
          this.db.enablePersistence({ synchronizeTabs: true }).catch(() => {});
        } catch (_) {}
        return true;
      } catch (e) {
        console.warn('Falha ao inicializar Firebase:', e);
        return false;
      }
    }

    _userCol(name) {
      return this.db.collection('users').doc(this.user.uid).collection(name);
    }

    _detachListeners() {
      this._unsubscribers.forEach((u) => {
        try { u(); } catch (_) {}
      });
      this._unsubscribers = [];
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
        } else {
          this.data = { months: [], incomes: [], categories: [], expenses: [] };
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
      const hasFirebase = this._initFirebase();

      if (hasFirebase && this.auth) {
        await new Promise((resolve) => {
          let resolved = false;
          this.auth.onAuthStateChanged(async (user) => {
            const prevUid = this.user ? this.user.uid : null;
            const nextUid = user ? user.uid : null;
            this.user = user || null;

            if (nextUid && nextUid !== prevUid) {
              this.mode = 'cloud';
              this._cloudSeedAttempted = false;
              await this._startRealtimeSync();
            } else if (!nextUid) {
              this._detachListeners();
              this.mode = 'local';
              this._loadLocal();
              if (!this.meta.seeded && this.data.months.length === 0) {
                const defaultYear = (global.FINANCI_CONFIG && global.FINANCI_CONFIG.DEFAULT_YEAR) || 2027;
                await this.createMonth(defaultYear, 1, null, { silent: true });
                this.meta.seeded = true;
                this._saveLocal();
              } else {
                await this._ensureBenefitsMigration('local');
              }
              this.emit();
            }

            if (!resolved) {
              resolved = true;
              resolve();
            }
          });
        });
        return;
      }

      this.mode = 'local';
      if (!this.meta.seeded && this.data.months.length === 0) {
        const defaultYear = (global.FINANCI_CONFIG && global.FINANCI_CONFIG.DEFAULT_YEAR) || 2027;
        await this.createMonth(defaultYear, 1, null, { silent: true });
        this.meta.seeded = true;
        this._saveLocal();
      } else {
        await this._ensureBenefitsMigration('local');
      }
      this.emit();
    }

    async _ensureBenefitsMigration(scopeKey) {
      const flagKey = `financi_mig_vt_va_v1:${scopeKey}`;
      try {
        if (localStorage.getItem(flagKey) === '1') return;
      } catch (_) {}

      if (this.data.months.length === 0) {
        try { localStorage.setItem(flagKey, '1'); } catch (_) {}
        return;
      }

      const toAdd = [];
      const nowIso = new Date().toISOString();

      for (const m of this.data.months) {
        const existing = this.getIncomes(m.id);
        let nextOrder = existing.length;
        for (const b of EXTRA_BENEFIT_INCOMES) {
          const alreadyHas = existing.some((i) => b.match.test(String(i.title || '')));
          if (!alreadyHas) {
            toAdd.push({
              id: U.uuid(),
              month_id: m.id,
              title: b.title,
              amount: 0,
              day_of_month: b.day_of_month,
              date: U.makeDateISO(m.year, m.month, b.day_of_month),
              notes: '',
              sort_order: nextOrder++,
              created_at: nowIso
            });
          }
        }
      }

      if (toAdd.length > 0) {
        if (this.mode === 'cloud' && this.db && this.user) {
          try {
            const batch = this.db.batch();
            toAdd.forEach((item) => {
              batch.set(this._userCol('incomes').doc(item.id), {
                month_id: item.month_id,
                title: item.title,
                amount: item.amount,
                day_of_month: item.day_of_month,
                date: item.date,
                notes: item.notes,
                sort_order: item.sort_order,
                created_at: item.created_at
              });
            });
            await batch.commit();
          } catch (e) {
            console.warn('Falha ao adicionar VT/VA na nuvem:', e);
            return;
          }
        } else {
          this.data.incomes.push(...toAdd);
          this._saveLocal();
        }
      }

      try { localStorage.setItem(flagKey, '1'); } catch (_) {}
    }

    async _startRealtimeSync() {
      if (!this.db || !this.user) return;
      this._detachListeners();
      this.syncing = true;
      this.emit();

      const loaded = { months: false, incomes: false, categories: false, expenses: false };

      await new Promise((resolve) => {
        let initialDone = false;

        const checkInitial = async () => {
          if (initialDone) return;
          if (loaded.months && loaded.incomes && loaded.categories && loaded.expenses) {
            initialDone = true;
            this.syncing = false;
            if (this.data.months.length === 0 && !this._cloudSeedAttempted) {
              this._cloudSeedAttempted = true;
              try {
                const defaultYear = (global.FINANCI_CONFIG && global.FINANCI_CONFIG.DEFAULT_YEAR) || 2027;
                await this.createMonth(defaultYear, 1, null, { silent: true });
                try { localStorage.setItem(`financi_mig_vt_va_v1:${this.user.uid}`, '1'); } catch (_) {}
              } catch (e) {
                console.warn('Seed inicial na nuvem falhou:', e);
              }
            } else {
              await this._ensureBenefitsMigration(this.user.uid);
            }
            this.emit();
            resolve();
          }
        };

        const bindCol = (colName, mapFn) => {
          const unsub = this._userCol(colName).onSnapshot(
            (snap) => {
              this.data[colName] = snap.docs.map((d) => mapFn(d.id, d.data()));
              loaded[colName] = true;
              if (initialDone) {
                this.emit();
              } else {
                checkInitial();
              }
            },
            (err) => {
              console.error(`Firestore listener error (${colName}):`, err);
              loaded[colName] = true;
              checkInitial();
            }
          );
          this._unsubscribers.push(unsub);
        };

        bindCol('months', (id, d) => ({
          id,
          year: Number(d.year),
          month: Number(d.month),
          created_at: d.created_at || ''
        }));

        bindCol('incomes', (id, d) => ({
          id,
          month_id: d.month_id,
          title: d.title || '',
          amount: Number(d.amount) || 0,
          day_of_month: Number(d.day_of_month) || 5,
          date: d.date || '',
          notes: d.notes || '',
          sort_order: Number(d.sort_order) || 0,
          created_at: d.created_at || ''
        }));

        bindCol('categories', (id, d) => ({
          id,
          month_id: d.month_id,
          name: d.name || '',
          color: d.color || '#3b82f6',
          sort_order: Number(d.sort_order) || 0,
          created_at: d.created_at || ''
        }));

        bindCol('expenses', (id, d) => ({
          id,
          month_id: d.month_id,
          category_id: d.category_id,
          description: d.description || '',
          amount: Number(d.amount) || 0,
          date: d.date || '',
          created_at: d.created_at || ''
        }));
      });
    }

    async syncFromCloud() {
      if (!this.db || !this.user) return;
      await this._startRealtimeSync();
    }

    // -------------------------------------------------------------------------
    // Cloud Authentication
    // -------------------------------------------------------------------------
    async signIn(email, password) {
      if (!this.auth) throw new Error('Firebase não está disponível no momento.');
      try {
        const res = await this.auth.signInWithEmailAndPassword(email, password);
        return res.user;
      } catch (err) {
        throw new Error(translateFirebaseError(err));
      }
    }

    async signUp(email, password) {
      if (!this.auth) throw new Error('Firebase não está disponível no momento.');
      try {
        const res = await this.auth.createUserWithEmailAndPassword(email, password);
        return res.user;
      } catch (err) {
        throw new Error(translateFirebaseError(err));
      }
    }

    async sendPasswordReset(email) {
      if (!this.auth) throw new Error('Firebase não está disponível no momento.');
      try {
        await this.auth.sendPasswordResetEmail(email);
      } catch (err) {
        throw new Error(translateFirebaseError(err));
      }
    }

    async signOut() {
      this._detachListeners();
      if (this.auth) {
        await this.auth.signOut();
      }
      this.user = null;
      this.mode = 'local';
      this._loadLocal();
      this.emit();
    }

    async migrateLocalToCloud() {
      if (!this.db || !this.user) {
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
        let migratedMonths = 0;
        const catIdMap = new Map();

        for (const lm of localData.months) {
          const existing = this.data.months.find((m) => m.year === Number(lm.year) && m.month === Number(lm.month));
          if (existing) continue;

          const batch = this.db.batch();
          const newMonthId = U.uuid();
          const nowIso = new Date().toISOString();

          batch.set(this._userCol('months').doc(newMonthId), {
            year: Math.trunc(Number(lm.year)),
            month: Math.trunc(Number(lm.month)),
            created_at: String(lm.created_at || nowIso).slice(0, 40)
          });

          const lIncomes = (localData.incomes || []).filter((i) => i.month_id === lm.id);
          lIncomes.forEach((i, idx) => {
            const incId = U.uuid();
            const day = Math.max(1, Math.min(31, Math.trunc(Number(i.day_of_month) || 5)));
            batch.set(this._userCol('incomes').doc(incId), {
              month_id: newMonthId,
              title: String(i.title || 'Recebimento').trim().slice(0, 120) || 'Recebimento',
              amount: Math.max(0, Number(i.amount) || 0),
              day_of_month: day,
              date: String(i.date || U.makeDateISO(lm.year, lm.month, day)).slice(0, 20),
              notes: String(i.notes || '').slice(0, 500),
              sort_order: Math.max(0, Math.trunc(typeof i.sort_order === 'number' ? i.sort_order : idx)),
              created_at: String(i.created_at || nowIso).slice(0, 40)
            });
          });

          const lCats = (localData.categories || []).filter((c) => c.month_id === lm.id);
          lCats.forEach((c, idx) => {
            const newCatId = U.uuid();
            catIdMap.set(c.id, newCatId);
            batch.set(this._userCol('categories').doc(newCatId), {
              month_id: newMonthId,
              name: String(c.name || 'Categoria').trim().slice(0, 80) || 'Categoria',
              color: String(c.color || '#3b82f6').slice(0, 30),
              sort_order: Math.max(0, Math.trunc(typeof c.sort_order === 'number' ? c.sort_order : idx)),
              created_at: String(c.created_at || nowIso).slice(0, 40)
            });
          });

          const lExps = (localData.expenses || []).filter((e) => e.month_id === lm.id && catIdMap.has(e.category_id));
          lExps.forEach((e) => {
            const amt = Number(e.amount) || 0;
            if (amt <= 0) return;
            const expId = U.uuid();
            batch.set(this._userCol('expenses').doc(expId), {
              month_id: newMonthId,
              category_id: catIdMap.get(e.category_id),
              description: String(e.description || '').slice(0, 200),
              amount: amt,
              date: String(e.date || U.makeDateISO(lm.year, lm.month, 1)).slice(0, 20),
              created_at: String(e.created_at || nowIso).slice(0, 40)
            });
          });

          await batch.commit();
          migratedMonths += 1;
        }

        return migratedMonths;
      } catch (err) {
        throw new Error(translateFirebaseError(err));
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
      const before = sorted.filter((m) => (m.year * 12 + m.month) < targetKey);
      if (before.length > 0) return before[before.length - 1];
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
        return { category: cat, items, total, percent };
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
      const y = Math.trunc(Number(year));
      const m = Math.trunc(Number(month));
      const exists = this.data.months.find((x) => x.year === y && x.month === m);
      if (exists) {
        throw new Error(`${U.MONTH_NAMES[m - 1]} de ${y} já existe.`);
      }

      const sourceMonth = sourceMonthId
        ? this.getMonthById(sourceMonthId)
        : this.findPreviousMonth(y, m);

      const nowIso = new Date().toISOString();
      const monthObj = {
        id: U.uuid(),
        year: y,
        month: m,
        created_at: nowIso
      };

      const prevCategories = sourceMonth ? this.getCategories(sourceMonth.id) : [];
      const newCategories = (prevCategories.length > 0 ? prevCategories : DEFAULT_STARTER_CATEGORIES).map((c, idx) => ({
        id: U.uuid(),
        month_id: monthObj.id,
        name: String(c.name).trim().slice(0, 80),
        color: String(c.color || '#3b82f6').slice(0, 30),
        sort_order: idx,
        created_at: nowIso
      }));

      const prevIncomes = sourceMonth ? this.getIncomes(sourceMonth.id) : [];
      const incomeTemplates = prevIncomes.length > 0
        ? prevIncomes.map((i) => ({ title: i.title, day_of_month: i.day_of_month || U.getDayFromISO(i.date) || 5 }))
        : DEFAULT_STARTER_INCOMES;

      const newIncomes = incomeTemplates.map((inc, idx) => {
        const day = Math.max(1, Math.min(31, Math.trunc(Number(inc.day_of_month) || 5)));
        return {
          id: U.uuid(),
          month_id: monthObj.id,
          title: String(inc.title || 'Recebimento').trim().slice(0, 120),
          amount: 0,
          day_of_month: day,
          date: U.makeDateISO(y, m, day),
          notes: '',
          sort_order: idx,
          created_at: nowIso
        };
      });

      if (this.mode === 'cloud' && this.db && this.user) {
        try {
          const batch = this.db.batch();
          batch.set(this._userCol('months').doc(monthObj.id), {
            year: monthObj.year,
            month: monthObj.month,
            created_at: monthObj.created_at
          });

          newCategories.forEach((c) => {
            batch.set(this._userCol('categories').doc(c.id), {
              month_id: c.month_id,
              name: c.name,
              color: c.color,
              sort_order: c.sort_order,
              created_at: c.created_at
            });
          });

          newIncomes.forEach((i) => {
            batch.set(this._userCol('incomes').doc(i.id), {
              month_id: i.month_id,
              title: i.title,
              amount: i.amount,
              day_of_month: i.day_of_month,
              date: i.date,
              notes: i.notes,
              sort_order: i.sort_order,
              created_at: i.created_at
            });
          });

          await batch.commit();
          return monthObj;
        } catch (err) {
          throw new Error(translateFirebaseError(err));
        }
      }

      this.data.months.push(monthObj);
      this.data.categories.push(...newCategories);
      this.data.incomes.push(...newIncomes);
      this._saveLocal();
      if (!opts || !opts.silent) this.emit();
      return monthObj;
    }

    async deleteMonth(monthId) {
      if (this.mode === 'cloud' && this.db && this.user) {
        try {
          const batch = this.db.batch();
          batch.delete(this._userCol('months').doc(monthId));
          this.data.incomes.filter((i) => i.month_id === monthId).forEach((i) => {
            batch.delete(this._userCol('incomes').doc(i.id));
          });
          this.data.categories.filter((c) => c.month_id === monthId).forEach((c) => {
            batch.delete(this._userCol('categories').doc(c.id));
          });
          this.data.expenses.filter((e) => e.month_id === monthId).forEach((e) => {
            batch.delete(this._userCol('expenses').doc(e.id));
          });
          await batch.commit();
          return;
        } catch (err) {
          throw new Error(translateFirebaseError(err));
        }
      }
      this.data.months = this.data.months.filter((m) => m.id !== monthId);
      this.data.incomes = this.data.incomes.filter((i) => i.month_id !== monthId);
      this.data.categories = this.data.categories.filter((c) => c.month_id !== monthId);
      this.data.expenses = this.data.expenses.filter((e) => e.month_id !== monthId);
      this._saveLocal();
      this.emit();
    }

    // -------------------------------------------------------------------------
    // Mutations — Incomes
    // -------------------------------------------------------------------------
    async addIncome(monthId, { title, amount, date, notes }) {
      const m = this.getMonthById(monthId);
      if (!m) throw new Error('Mês não encontrado.');
      const existing = this.getIncomes(monthId);
      const day = Math.max(1, Math.min(31, Math.trunc(U.getDayFromISO(date) || 5)));
      const item = {
        id: U.uuid(),
        month_id: monthId,
        title: String(title || 'Recebimento').trim().slice(0, 120) || 'Recebimento',
        amount: U.parseCurrency(amount),
        day_of_month: day,
        date: String(date || U.makeDateISO(m.year, m.month, day)).slice(0, 20),
        notes: String(notes || '').trim().slice(0, 500),
        sort_order: existing.length,
        created_at: new Date().toISOString()
      };

      if (this.mode === 'cloud' && this.db && this.user) {
        try {
          await this._userCol('incomes').doc(item.id).set({
            month_id: item.month_id,
            title: item.title,
            amount: item.amount,
            day_of_month: item.day_of_month,
            date: item.date,
            notes: item.notes,
            sort_order: item.sort_order,
            created_at: item.created_at
          });
          return item;
        } catch (err) {
          throw new Error(translateFirebaseError(err));
        }
      }

      this.data.incomes.push(item);
      this._saveLocal();
      this.emit();
      return item;
    }

    async updateIncome(incomeId, updates) {
      const idx = this.data.incomes.findIndex((i) => i.id === incomeId);
      if (idx === -1) return;
      const current = this.data.incomes[idx];
      const nextDate = updates.date !== undefined ? String(updates.date).slice(0, 20) : current.date;
      const nextDay = nextDate ? Math.max(1, Math.min(31, Math.trunc(U.getDayFromISO(nextDate) || 5))) : current.day_of_month;
      const next = {
        ...current,
        title: updates.title !== undefined ? (String(updates.title).trim().slice(0, 120) || 'Recebimento') : current.title,
        amount: updates.amount !== undefined ? U.parseCurrency(updates.amount) : current.amount,
        date: nextDate,
        day_of_month: nextDay,
        notes: updates.notes !== undefined ? String(updates.notes).trim().slice(0, 500) : current.notes
      };

      if (this.mode === 'cloud' && this.db && this.user) {
        try {
          await this._userCol('incomes').doc(incomeId).update({
            title: next.title,
            amount: next.amount,
            day_of_month: next.day_of_month,
            date: next.date,
            notes: next.notes
          });
          return next;
        } catch (err) {
          throw new Error(translateFirebaseError(err));
        }
      }

      this.data.incomes[idx] = next;
      this._saveLocal();
      this.emit();
      return next;
    }

    async deleteIncome(incomeId) {
      if (this.mode === 'cloud' && this.db && this.user) {
        try {
          await this._userCol('incomes').doc(incomeId).delete();
          return;
        } catch (err) {
          throw new Error(translateFirebaseError(err));
        }
      }
      this.data.incomes = this.data.incomes.filter((i) => i.id !== incomeId);
      this._saveLocal();
      this.emit();
    }

    // -------------------------------------------------------------------------
    // Mutations — Categories (with drag-and-drop & arrow reordering)
    // -------------------------------------------------------------------------
    async addCategory(monthId, { name, color }) {
      const existing = this.getCategories(monthId);
      const cleanName = String(name || '').trim().slice(0, 80);
      if (!cleanName) throw new Error('Informe o nome da categoria.');
      const item = {
        id: U.uuid(),
        month_id: monthId,
        name: cleanName,
        color: String(color || U.nextColor(existing.map((c) => c.color))).slice(0, 30),
        sort_order: existing.length,
        created_at: new Date().toISOString()
      };

      if (this.mode === 'cloud' && this.db && this.user) {
        try {
          await this._userCol('categories').doc(item.id).set({
            month_id: item.month_id,
            name: item.name,
            color: item.color,
            sort_order: item.sort_order,
            created_at: item.created_at
          });
          return item;
        } catch (err) {
          throw new Error(translateFirebaseError(err));
        }
      }

      this.data.categories.push(item);
      this._saveLocal();
      this.emit();
      return item;
    }

    async updateCategory(categoryId, updates) {
      const idx = this.data.categories.findIndex((c) => c.id === categoryId);
      if (idx === -1) return;
      const current = this.data.categories[idx];
      const nextName = updates.name !== undefined ? String(updates.name).trim().slice(0, 80) : current.name;
      if (!nextName) throw new Error('Informe o nome da categoria.');
      const next = {
        ...current,
        name: nextName,
        color: updates.color !== undefined ? String(updates.color).slice(0, 30) : current.color
      };

      if (this.mode === 'cloud' && this.db && this.user) {
        try {
          await this._userCol('categories').doc(categoryId).update({
            name: next.name,
            color: next.color
          });
          return next;
        } catch (err) {
          throw new Error(translateFirebaseError(err));
        }
      }

      this.data.categories[idx] = next;
      this._saveLocal();
      this.emit();
      return next;
    }

    async deleteCategory(categoryId) {
      if (this.mode === 'cloud' && this.db && this.user) {
        try {
          const batch = this.db.batch();
          batch.delete(this._userCol('categories').doc(categoryId));
          this.data.expenses.filter((e) => e.category_id === categoryId).forEach((e) => {
            batch.delete(this._userCol('expenses').doc(e.id));
          });
          await batch.commit();
          return;
        } catch (err) {
          throw new Error(translateFirebaseError(err));
        }
      }
      this.data.categories = this.data.categories.filter((c) => c.id !== categoryId);
      this.data.expenses = this.data.expenses.filter((e) => e.category_id !== categoryId);
      this._saveLocal();
      this.emit();
    }

    async reorderCategories(monthId, orderedIds) {
      const orderMap = new Map();
      orderedIds.forEach((id, idx) => orderMap.set(id, idx));

      // Optimistic local update for instant UI responsiveness
      this.data.categories.forEach((c) => {
        if (c.month_id === monthId && orderMap.has(c.id)) {
          c.sort_order = orderMap.get(c.id);
        }
      });
      if (this.mode === 'local') this._saveLocal();
      this.emit();

      if (this.mode === 'cloud' && this.db && this.user) {
        try {
          const batch = this.db.batch();
          orderedIds.forEach((id, idx) => {
            batch.update(this._userCol('categories').doc(id), { sort_order: idx });
          });
          await batch.commit();
        } catch (err) {
          throw new Error(translateFirebaseError(err));
        }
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
        description: (String(description || '').trim() || cat.name).slice(0, 200),
        amount: parsedAmount,
        date: String(date || U.getTodayISO()).slice(0, 20),
        created_at: new Date().toISOString()
      };

      if (this.mode === 'cloud' && this.db && this.user) {
        try {
          await this._userCol('expenses').doc(item.id).set({
            month_id: item.month_id,
            category_id: item.category_id,
            description: item.description,
            amount: item.amount,
            date: item.date,
            created_at: item.created_at
          });
          return item;
        } catch (err) {
          throw new Error(translateFirebaseError(err));
        }
      }

      this.data.expenses.push(item);
      this._saveLocal();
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
        description: updates.description !== undefined
          ? (String(updates.description).trim() || (cat ? cat.name : '')).slice(0, 200)
          : current.description,
        amount: nextAmount,
        date: String(updates.date || current.date).slice(0, 20)
      };

      if (this.mode === 'cloud' && this.db && this.user) {
        try {
          await this._userCol('expenses').doc(expenseId).update({
            category_id: next.category_id,
            description: next.description,
            amount: next.amount,
            date: next.date
          });
          return next;
        } catch (err) {
          throw new Error(translateFirebaseError(err));
        }
      }

      this.data.expenses[idx] = next;
      this._saveLocal();
      this.emit();
      return next;
    }

    async deleteExpense(expenseId) {
      if (this.mode === 'cloud' && this.db && this.user) {
        try {
          await this._userCol('expenses').doc(expenseId).delete();
          return;
        } catch (err) {
          throw new Error(translateFirebaseError(err));
        }
      }
      this.data.expenses = this.data.expenses.filter((e) => e.id !== expenseId);
      this._saveLocal();
      this.emit();
    }

    // -------------------------------------------------------------------------
    // JSON Backup Export / Import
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
