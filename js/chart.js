(function (global) {
  'use strict';

  const U = global.FinanciUtils;

  function polarToCartesian(cx, cy, r, angleDeg) {
    const rad = ((angleDeg - 90) * Math.PI) / 180;
    return {
      x: cx + r * Math.cos(rad),
      y: cy + r * Math.sin(rad)
    };
  }

  function describeArcPath(cx, cy, outerR, innerR, startAngle, endAngle) {
    const span = endAngle - startAngle;
    // Handle full circle cleanly (split into two 180-degree arcs)
    if (span >= 359.99) {
      const p1 = polarToCartesian(cx, cy, outerR, 0);
      const p2 = polarToCartesian(cx, cy, outerR, 180);
      const p3 = polarToCartesian(cx, cy, innerR, 180);
      const p4 = polarToCartesian(cx, cy, innerR, 0);
      return [
        `M ${p1.x} ${p1.y}`,
        `A ${outerR} ${outerR} 0 1 1 ${p2.x} ${p2.y}`,
        `A ${outerR} ${outerR} 0 1 1 ${p1.x} ${p1.y}`,
        `M ${p4.x} ${p4.y}`,
        `A ${innerR} ${innerR} 0 1 0 ${p3.x} ${p3.y}`,
        `A ${innerR} ${innerR} 0 1 0 ${p4.x} ${p4.y}`,
        'Z'
      ].join(' ');
    }

    const startOuter = polarToCartesian(cx, cy, outerR, startAngle);
    const endOuter = polarToCartesian(cx, cy, outerR, endAngle);
    const startInner = polarToCartesian(cx, cy, innerR, endAngle);
    const endInner = polarToCartesian(cx, cy, innerR, startAngle);
    const largeArc = span > 180 ? 1 : 0;

    return [
      `M ${startOuter.x} ${startOuter.y}`,
      `A ${outerR} ${outerR} 0 ${largeArc} 1 ${endOuter.x} ${endOuter.y}`,
      `L ${startInner.x} ${startInner.y}`,
      `A ${innerR} ${innerR} 0 ${largeArc} 0 ${endInner.x} ${endInner.y}`,
      'Z'
    ].join(' ');
  }

  function renderPieChart(container, items, totalExpenses, onSelectCategory) {
    if (!container) return;

    const slices = (items || [])
      .filter((x) => x.total > 0)
      .sort((a, b) => b.total - a.total);

    if (slices.length === 0 || totalExpenses <= 0) {
      container.innerHTML = `
        <div class="chart-empty">
          <div class="chart-empty-ring" aria-hidden="true">
            <svg viewBox="0 0 120 120" width="110" height="110">
              <circle cx="60" cy="60" r="44" fill="none" stroke="currentColor" stroke-width="14" stroke-dasharray="10 8" opacity="0.22"></circle>
            </svg>
          </div>
          <p class="chart-empty-title">Sem gastos lançados ainda</p>
          <p class="chart-empty-sub">Adicione lançamentos nas suas categorias para ver o gráfico de pizza aparecer automaticamente.</p>
        </div>
      `;
      return;
    }

    const cx = 110;
    const cy = 110;
    const outerR = 96;
    const innerR = 58;
    const gap = slices.length > 1 ? 1.4 : 0;

    let currentAngle = 0;
    const paths = slices.map((entry) => {
      const sweep = (entry.total / totalExpenses) * 360;
      const start = currentAngle + gap / 2;
      const end = currentAngle + Math.max(sweep - gap / 2, 0.8);
      currentAngle += sweep;
      const d = describeArcPath(cx, cy, outerR, innerR, start, Math.min(end, start + 359.99));
      return {
        id: entry.category.id,
        name: entry.category.name,
        color: entry.category.color,
        total: entry.total,
        percent: entry.percent,
        count: entry.items.length,
        d
      };
    });

    const svgPaths = paths
      .map(
        (p) => `
          <path
            class="pie-slice"
            data-cat-id="${U.escapeHtml(p.id)}"
            d="${p.d}"
            fill="${U.escapeHtml(p.color)}"
            tabindex="0"
            role="button"
            aria-label="${U.escapeHtml(p.name)}: ${U.formatCurrency(p.total)} (${p.percent.toFixed(1)}%)"
          ></path>
        `
      )
      .join('');

    const legendHtml = paths
      .map(
        (p) => `
          <button type="button" class="chart-legend-item" data-cat-id="${U.escapeHtml(p.id)}">
            <span class="chart-legend-left">
              <span class="color-dot" style="background:${U.escapeHtml(p.color)}"></span>
              <span class="chart-legend-name">${U.escapeHtml(p.name)}</span>
            </span>
            <span class="chart-legend-right">
              <span class="chart-legend-val">${U.formatCurrency(p.total)}</span>
              <span class="chart-legend-pct">${p.percent.toFixed(1)}%</span>
            </span>
          </button>
        `
      )
      .join('');

    container.innerHTML = `
      <div class="pie-wrapper">
        <div class="pie-svg-box">
          <svg viewBox="0 0 220 220" class="pie-svg" role="img" aria-label="Gráfico de pizza de gastos por categoria">
            ${svgPaths}
          </svg>
          <div class="pie-center" id="pieCenterInfo">
            <span class="pie-center-label">Total Gasto</span>
            <strong class="pie-center-value">${U.formatCurrency(totalExpenses)}</strong>
            <span class="pie-center-sub">${slices.length} ${slices.length === 1 ? 'categoria' : 'categorias'}</span>
          </div>
        </div>
        <div class="chart-legend">
          ${legendHtml}
        </div>
      </div>
    `;

    const centerEl = container.querySelector('#pieCenterInfo');
    const defaultCenterHtml = centerEl.innerHTML;
    const byId = new Map(paths.map((p) => [p.id, p]));

    function highlight(catId) {
      const sliceEls = container.querySelectorAll('.pie-slice');
      const legendEls = container.querySelectorAll('.chart-legend-item');
      if (!catId || !byId.has(catId)) {
        sliceEls.forEach((el) => el.classList.remove('active', 'dimmed'));
        legendEls.forEach((el) => el.classList.remove('active'));
        centerEl.innerHTML = defaultCenterHtml;
        return;
      }
      const item = byId.get(catId);
      sliceEls.forEach((el) => {
        const match = el.dataset.catId === catId;
        el.classList.toggle('active', match);
        el.classList.toggle('dimmed', !match);
      });
      legendEls.forEach((el) => {
        el.classList.toggle('active', el.dataset.catId === catId);
      });
      centerEl.innerHTML = `
        <span class="pie-center-label" style="color:${U.escapeHtml(item.color)}">${U.escapeHtml(item.name)}</span>
        <strong class="pie-center-value">${U.formatCurrency(item.total)}</strong>
        <span class="pie-center-sub">${item.percent.toFixed(1)}% do mês</span>
      `;
    }

    container.querySelectorAll('.pie-slice, .chart-legend-item').forEach((el) => {
      const catId = el.dataset.catId;
      el.addEventListener('mouseenter', () => highlight(catId));
      el.addEventListener('focus', () => highlight(catId));
      el.addEventListener('mouseleave', () => highlight(null));
      el.addEventListener('blur', () => highlight(null));
      el.addEventListener('click', () => {
        highlight(catId);
        if (typeof onSelectCategory === 'function') {
          onSelectCategory(catId);
        }
      });
    });
  }

  global.FinanciChart = { renderPieChart };
})(window);
