(function (global) {
  'use strict';

  const MONTH_NAMES = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
  ];

  const MONTH_SHORT = [
    'Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun',
    'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'
  ];

  const CATEGORY_COLORS = [
    '#6366f1', // Indigo (Faculdade)
    '#f59e0b', // Amber (Conta de Luz)
    '#06b6d4', // Cyan (Transporte)
    '#10b981', // Emerald
    '#f43f5e', // Rose
    '#8b5cf6', // Violet
    '#ec4899', // Pink
    '#3b82f6', // Blue
    '#14b8a6', // Teal
    '#f97316', // Orange
    '#84cc16', // Lime
    '#64748b'  // Slate
  ];

  const currencyFormatter = new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  function formatCurrency(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return currencyFormatter.format(0);
    return currencyFormatter.format(num);
  }

  function formatCurrencyInput(value) {
    const num = Number(value);
    if (!Number.isFinite(num) || num === 0) return '';
    return num.toFixed(2).replace('.', ',');
  }

  function parseCurrency(raw) {
    if (typeof raw === 'number') {
      return Number.isFinite(raw) ? Math.round(raw * 100) / 100 : 0;
    }
    if (!raw) return 0;
    let str = String(raw).trim().replace(/[R$\s]/g, '');
    if (!str) return 0;

    // Handle Brazilian format (1.234,56) vs US format (1234.56)
    const hasComma = str.includes(',');
    const hasDot = str.includes('.');
    if (hasComma && hasDot) {
      if (str.lastIndexOf(',') > str.lastIndexOf('.')) {
        str = str.replace(/\./g, '').replace(',', '.');
      } else {
        str = str.replace(/,/g, '');
      }
    } else if (hasComma) {
      str = str.replace(',', '.');
    }
    const parsed = parseFloat(str);
    if (!Number.isFinite(parsed) || parsed < 0) return 0;
    return Math.round(parsed * 100) / 100;
  }

  function daysInMonth(year, month) {
    return new Date(year, month, 0).getDate();
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function makeDateISO(year, month, day) {
    const maxDay = daysInMonth(year, month);
    const safeDay = Math.max(1, Math.min(Number(day) || 1, maxDay));
    return `${year}-${pad2(month)}-${pad2(safeDay)}`;
  }

  // =========================================================================
  // Automatic Current Date (Internet Time with Device Clock Fallback)
  // =========================================================================
  const timeState = {
    offsetMs: 0,
    source: 'device', // 'internet' | 'device'
    synced: false
  };

  async function syncCurrentTime() {
    const tz = (Intl.DateTimeFormat().resolvedOptions().timeZone) || 'America/Sao_Paulo';
    const endpoints = [
      {
        url: `https://timeapi.io/api/time/current/zone?timeZone=${encodeURIComponent(tz)}`,
        parse: (d) => {
          if (d && d.year && d.month && d.day) {
            return new Date(d.year, d.month - 1, d.day, d.hour || 0, d.minute || 0, d.seconds || 0).getTime();
          }
          return null;
        }
      },
      {
        url: 'https://worldtimeapi.org/api/ip',
        parse: (d) => (d && d.datetime ? Date.parse(d.datetime) : null)
      }
    ];

    for (const ep of endpoints) {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 2500) : null;
      try {
        const res = await fetch(ep.url, {
          cache: 'no-store',
          signal: ctrl ? ctrl.signal : undefined
        });
        if (timer) clearTimeout(timer);
        if (!res.ok) continue;
        const json = await res.json();
        const serverMs = ep.parse(json);
        if (serverMs && Number.isFinite(serverMs)) {
          timeState.offsetMs = serverMs - Date.now();
          timeState.source = 'internet';
          timeState.synced = true;
          return timeState;
        }
      } catch (_) {
        if (timer) clearTimeout(timer);
      }
    }

    timeState.offsetMs = 0;
    timeState.source = 'device';
    timeState.synced = true;
    return timeState;
  }

  function getNow() {
    return new Date(Date.now() + timeState.offsetMs);
  }

  function getTodayISO() {
    const now = getNow();
    return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  }

  function getTimeSource() {
    return timeState.source;
  }

  function defaultDateForMonth(year, month) {
    const now = getNow();
    return makeDateISO(year, month, now.getDate());
  }

  function formatDateBR(isoDate) {
    if (!isoDate) return '—';
    const parts = String(isoDate).slice(0, 10).split('-');
    if (parts.length !== 3) return isoDate;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }

  function formatDayMonth(isoDate) {
    if (!isoDate) return '—';
    const parts = String(isoDate).slice(0, 10).split('-');
    if (parts.length !== 3) return isoDate;
    return `${parts[2]}/${parts[1]}`;
  }

  function getDayFromISO(isoDate) {
    if (!isoDate) return 1;
    const parts = String(isoDate).slice(0, 10).split('-');
    return parseInt(parts[2], 10) || 1;
  }

  function uuid() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') {
      return global.crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function nextColor(existingColors) {
    const used = new Set((existingColors || []).map((c) => String(c).toLowerCase()));
    for (const c of CATEGORY_COLORS) {
      if (!used.has(c.toLowerCase())) return c;
    }
    return CATEGORY_COLORS[(existingColors || []).length % CATEGORY_COLORS.length];
  }

  global.FinanciUtils = {
    MONTH_NAMES,
    MONTH_SHORT,
    CATEGORY_COLORS,
    formatCurrency,
    formatCurrencyInput,
    parseCurrency,
    daysInMonth,
    pad2,
    makeDateISO,
    defaultDateForMonth,
    syncCurrentTime,
    getNow,
    getTodayISO,
    getTimeSource,
    formatDateBR,
    formatDayMonth,
    getDayFromISO,
    uuid,
    escapeHtml,
    nextColor
  };
})(window);
