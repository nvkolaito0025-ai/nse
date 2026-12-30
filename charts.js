/* Pure SVG Offline Charts for Reports — KicksLab Tienda */
(function (global) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /**
   * Renders a clean dual-bar SVG chart for Daily Sales vs Total Cost.
   * rows: [{ label, revenue, cost, profit }]
   */
  function renderDailyChart(rows, fmtMoney) {
    if (!rows || rows.length === 0) {
      return '<div class="small text-muted" style="text-align:center;padding:18px 0;">Sin datos para graficar en este período.</div>';
    }
    const maxItems = rows.slice(-10);
    const maxVal = Math.max(1, ...maxItems.map(r => Math.max(r.revenue, r.cost)));
    const W = 360;
    const H = 175;
    const padL = 8, padR = 8, padT = 18, padB = 34;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const slotW = innerW / maxItems.length;
    const barW = Math.min(18, Math.max(5, slotW * 0.34));
    const gap = Math.max(2, barW * 0.18);

    let grid = '';
    for (let i = 0; i <= 3; i++) {
      const y = padT + (innerH * i) / 3;
      grid += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="currentColor" stroke-opacity="0.1" stroke-dasharray="3,3" />`;
    }

    let bars = '';
    maxItems.forEach((r, idx) => {
      const cx = padL + slotW * idx + slotW / 2;
      const revH = (r.revenue / maxVal) * innerH;
      const costH = (r.cost / maxVal) * innerH;
      const revY = padT + innerH - revH;
      const costY = padT + innerH - costH;
      const x1 = cx - barW - gap / 2;
      const x2 = cx + gap / 2;
      const shortVal = r.revenue >= 1000 ? Math.round(r.revenue / 1000) + 'k' : r.revenue;

      bars += `
        <rect x="${x1.toFixed(1)}" y="${revY.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, revH).toFixed(1)}" rx="3" fill="var(--accent)" />
        <rect x="${x2.toFixed(1)}" y="${costY.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, costH).toFixed(1)}" rx="3" fill="var(--info)" fill-opacity="0.78" />
        <text x="${cx.toFixed(1)}" y="${Math.max(10, revY - 4).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="700" fill="currentColor" fill-opacity="0.82">${esc(shortVal)}</text>
        <text x="${cx.toFixed(1)}" y="${(H - 16).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="600" fill="currentColor" fill-opacity="0.65">${esc(r.shortLabel)}</text>
      `;
    });

    const totalRev = maxItems.reduce((s, r) => s + r.revenue, 0);
    const legend = `
      <div class="chart-legend">
        <span class="legend-item"><span class="legend-swatch" style="background:var(--accent)"></span>Ventas</span>
        <span class="legend-item"><span class="legend-swatch" style="background:var(--info);opacity:.8"></span>Costo asociado</span>
        <span class="legend-item" style="margin-left:auto;font-weight:700;color:var(--text);">Total mostrado: ${esc(fmtMoney(totalRev))}</span>
      </div>
    `;

    return `
      <svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block;color:var(--text);" role="img" aria-label="Gráfico de ventas diarias">
        ${grid}
        ${bars}
      </svg>
      ${legend}
    `;
  }

  /**
   * Renders horizontal percentage bars for breakdown groups.
   * rows: [{ label, revenue, count, sharePct, commissionPct, profit, swatch }]
   */
  function renderHorizontalBars(rows, fmtMoney) {
    if (!rows || rows.length === 0) {
      return '<div class="small text-muted" style="text-align:center;padding:14px 0;">Sin ventas en esta categoría.</div>';
    }
    const maxRev = Math.max(1, ...rows.map(r => r.revenue));
    return `
      <div class="hbar-list">
        ${rows.slice(0, 10).map((r, i) => {
          const pctW = Math.max(3, Math.round((r.revenue / maxRev) * 100));
          const colors = ['var(--accent)', 'var(--info)', 'var(--success)', 'var(--warning)', '#8b5cf6', '#ec4899'];
          const bg = r.barColor || colors[i % colors.length];
          return `
            <div class="hbar-item">
              <div class="hbar-head">
                <span style="font-weight:700;display:inline-flex;align-items:center;gap:5px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                  ${r.colorDot ? `<span class="color-dot" style="background:${r.colorDot}"></span>` : ''}
                  ${esc(r.label)}
                  <span class="text-muted xs">(${r.qty} u.)</span>
                </span>
                <span style="font-weight:800;white-space:nowrap;">${esc(fmtMoney(r.revenue))} <span class="text-muted xs">${r.sharePct.toFixed(0)}%</span></span>
              </div>
              <div class="hbar-track">
                <div class="hbar-fill" style="width:${pctW}%;background:${bg};"></div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  /**
   * Stacked cost breakdown bar: product cost, commission, other, shipping.
   */
  function renderCostStack(costValue, commission, other, shipping, fmtMoney) {
    const total = costValue + commission + other + shipping;
    if (total <= 0) {
      return '<div class="small text-muted">Sin costos asociados en el período.</div>';
    }
    const pVal = (costValue / total) * 100;
    const pCom = (commission / total) * 100;
    const pOth = (other / total) * 100;
    const pShp = (shipping / total) * 100;
    return `
      <div class="stacked-bar" aria-label="Composición del costo asociado">
        <div class="stacked-seg" style="width:${pVal.toFixed(2)}%;background:#3b82f6;" title="Valor producto"></div>
        <div class="stacked-seg" style="width:${pCom.toFixed(2)}%;background:#f59e0b;" title="Comisión"></div>
        <div class="stacked-seg" style="width:${pOth.toFixed(2)}%;background:#8b5cf6;" title="Otros"></div>
        <div class="stacked-seg" style="width:${pShp.toFixed(2)}%;background:#10b981;" title="Envío"></div>
      </div>
      <div class="chart-legend" style="margin-top:6px;">
        <span class="legend-item"><span class="legend-swatch" style="background:#3b82f6"></span>Valor: <b>${esc(fmtMoney(costValue))}</b> (${pVal.toFixed(0)}%)</span>
        <span class="legend-item"><span class="legend-swatch" style="background:#f59e0b"></span>Comisión: <b>${esc(fmtMoney(commission))}</b> (${pCom.toFixed(0)}%)</span>
        <span class="legend-item"><span class="legend-swatch" style="background:#8b5cf6"></span>Otros: <b>${esc(fmtMoney(other))}</b> (${pOth.toFixed(0)}%)</span>
        <span class="legend-item"><span class="legend-swatch" style="background:#10b981"></span>Envío: <b>${esc(fmtMoney(shipping))}</b> (${pShp.toFixed(0)}%)</span>
      </div>
    `;
  }

  global.KicksCharts = {
    renderDailyChart,
    renderHorizontalBars,
    renderCostStack
  };
})(window);
