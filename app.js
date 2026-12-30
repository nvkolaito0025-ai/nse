/* KicksLab Tienda — Main Application Controller (4 Tabs, 100% Offline) */
(function () {
  'use strict';

  const S = window.KicksStore;
  const C = window.KicksCharts;
  const esc = S.escapeHtml;

  let state = S.loadState();

  // Ephemeral UI state
  const ui = {
    tab: 'sales',
    salesSub: 'pos', // pos | credit | promos | history
    salesSearch: '',
    salesCat: 'all',
    cart: [], // [{ productId, qty, discType: 'amount'|'percent', discValue: 0 }]
    selectedPromoId: '',
    promoCodeInput: '',
    globalDiscType: 'amount',
    globalDiscValue: 0,
    customer: '',
    paymentMethod: 'Débito / Transf.',
    salePaymentStatus: 'paid', // paid | credit
    creditInitialPayment: 0,
    creditDueDate: '',

    invSearch: '',
    invFilter: 'all', // all | zapatillas | ropa | polera | short | otros | low

    repPeriod: 'month', // today | 7d | month | all | custom
    repFrom: '',
    repTo: '',
    repGroup: 'type', // type | size | color | model
    repSub: 'summary', // summary | expenses

    loginError: '',
    lockedOut: Boolean(state.settings.requireLoginOnStart)
  };

  let modalBackHandler = null;
  let toastTimer = null;
  let activeScannerStream = null;
  let activeScannerRaf = null;
  let pendingPhotoCallback = null;

  // ---------- Helpers ----------
  function fmt(v) { return S.formatMoney(v, state.settings); }
  function pct(v) { return S.formatPct(v); }

  function currentUser() {
    if (ui.lockedOut || !state.currentUserId) return null;
    return state.users.find(u => u.id === state.currentUserId) || null;
  }

  function isAdmin() {
    const u = currentUser();
    return Boolean(u && u.role === 'admin');
  }

  function persist() {
    S.saveState(state);
    updateHeaderAndBadges();
  }

  function toast(msg) {
    try {
      if (window.AndroidBridge && window.AndroidBridge.vibrate) {
        // gentle optional feedback handled on actions
      }
    } catch (e) {}
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  function vibrate() {
    try {
      if (window.AndroidBridge && typeof window.AndroidBridge.vibrate === 'function') {
        window.AndroidBridge.vibrate();
      }
    } catch (e) {}
  }

  function applyTheme() {
    const st = state.settings;
    document.body.setAttribute('data-theme', st.theme || 'light');
    document.body.setAttribute('data-accent', st.accent || 'emerald');
    document.body.setAttribute('data-density', st.density || 'normal');
    const barHex = st.theme === 'light' ? '#FFFFFF' : (st.theme === 'contrast' ? '#000000' : '#171A21');
    const isDark = st.theme !== 'light';
    try {
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', barHex);
      if (window.AndroidBridge && typeof window.AndroidBridge.setThemeBars === 'function') {
        window.AndroidBridge.setThemeBars(barHex, isDark);
      }
    } catch (e) {}
  }

  function shareTextWhatsApp(text) {
    try {
      if (window.AndroidBridge && typeof window.AndroidBridge.shareText === 'function') {
        window.AndroidBridge.shareText(text, 'whatsapp');
        return;
      }
    } catch (e) {}
    if (navigator.share) {
      navigator.share({ text: text }).catch(() => {});
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => toast('Comprobante copiado para pegar en WhatsApp')).catch(() => {});
    } else {
      toast('Disponible para compartir en la app Android');
    }
  }

  function stopBarcodeScanner() {
    if (activeScannerRaf) {
      cancelAnimationFrame(activeScannerRaf);
      activeScannerRaf = null;
    }
    if (activeScannerStream) {
      activeScannerStream.getTracks().forEach(t => { try { t.stop(); } catch (e) {} });
      activeScannerStream = null;
    }
  }

  function categorySvgIcon(cat) {
    if (cat === 'zapatillas') {
      return '<svg viewBox="0 0 28 28" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 18L7 10H11L13.5 13L19 9L21.5 13L25 15V18H4Z"/><line x1="4" y1="21" x2="25" y2="21" stroke-width="2.2"/></svg>';
    }
    if (cat === 'ropa') {
      return '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M16 4l4 3-2 4-2-1v10H8V10l-2 1-2-4 4-3 2 2h4l2-2z"/></svg>';
    }
    return '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>';
  }

  function productThumbHtml(p, cls) {
    if (p && p.photoData) {
      return `<div class="${cls}"><img src="${p.photoData}" alt="${esc(p.model || '')}" /></div>`;
    }
    return `<div class="${cls}" style="color:${p && p.category === 'zapatillas' ? 'var(--accent)' : (p && p.category === 'ropa' ? 'var(--info)' : 'var(--warning)')};">${categorySvgIcon(p ? p.category : 'otros')}</div>`;
  }

  function compressPhotoFile(file, cb) {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 320;
        let w = img.width, h = img.height;
        if (w > h && w > maxDim) { h = Math.round((h * maxDim) / w); w = maxDim; }
        else if (h >= w && h > maxDim) { w = Math.round((w * maxDim) / h); h = maxDim; }
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        cb(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = () => toast('No se pudo leer la imagen');
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  }

  function openBarcodeScannerModal(onCode) {
    const html = `
      <div class="scanner-box">
        <video id="scanVideo" autoplay playsinline muted></video>
        <div class="scanner-reticle"></div>
        <div id="scanStatus" class="xs" style="position:absolute;bottom:8px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,0.68);color:#fff;padding:4px 10px;border-radius:999px;white-space:nowrap;">Apunta al código de barras...</div>
      </div>
      <div class="form-group">
        <label class="form-label">O ingresa el código / SKU manualmente</label>
        <div class="input-addon-row">
          <input id="manualScanInput" class="form-input" placeholder="Ej: AF1-07-42 o 780123456" />
          <button id="manualScanBtn" class="btn btn-accent btn-sm" type="button">Usar</button>
        </div>
      </div>
    `;
    openModal('Escanear Código de Barras', html, (body) => {
      const video = body.querySelector('#scanVideo');
      const status = body.querySelector('#scanStatus');
      const finishCode = (code) => {
        const clean = String(code || '').trim();
        if (!clean) return;
        stopBarcodeScanner();
        vibrate();
        closeModal();
        onCode(clean);
      };

      body.querySelector('#manualScanBtn').addEventListener('click', () => {
        finishCode(body.querySelector('#manualScanInput').value);
      });
      body.querySelector('#manualScanInput').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); finishCode(e.target.value); }
      });

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        status.textContent = 'Cámara no disponible · usa ingreso manual';
        return;
      }

      navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
        .then(stream => {
          activeScannerStream = stream;
          video.srcObject = stream;
          if (!('BarcodeDetector' in window)) {
            status.textContent = 'Escáner automático no soportado en este WebView · ingresa código manual';
            return;
          }
          const detector = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'code_128', 'code_39', 'qr_code', 'upc_a', 'upc_e'] });
          const scanLoop = () => {
            if (!activeScannerStream) return;
            if (video.readyState >= 2) {
              detector.detect(video).then(codes => {
                if (codes && codes.length > 0 && codes[0].rawValue) {
                  finishCode(codes[0].rawValue);
                  return;
                }
                activeScannerRaf = requestAnimationFrame(scanLoop);
              }).catch(() => {
                activeScannerRaf = requestAnimationFrame(scanLoop);
              });
            } else {
              activeScannerRaf = requestAnimationFrame(scanLoop);
            }
          };
          activeScannerRaf = requestAnimationFrame(scanLoop);
        })
        .catch(() => {
          status.textContent = 'Permiso de cámara requerido · usa ingreso manual';
        });
    });
  }

  function exportFile(filename, content, mimeType) {
    try {
      if (window.AndroidBridge && typeof window.AndroidBridge.exportFile === 'function') {
        window.AndroidBridge.exportFile(filename, content, mimeType);
        return;
      }
    } catch (e) {}
    // Fallback for desktop browser testing
    const bom = filename.endsWith('.csv') ? '\uFEFF' : '';
    const blob = new Blob([bom + content], { type: mimeType + ';charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 250);
    toast('Archivo descargado: ' + filename);
  }

  function printHtmlDoc(html, title) {
    try {
      if (window.AndroidBridge && typeof window.AndroidBridge.printHtml === 'function') {
        window.AndroidBridge.printHtml(html, title || 'Documento');
        return;
      }
    } catch (e) {}
    const w = window.open('', '_blank', 'width=420,height=640');
    if (w) {
      w.document.write(html);
      w.document.close();
      w.focus();
      w.print();
    } else {
      toast('Impresión disponible dentro de la app Android');
    }
  }

  function productTotalCost(p) {
    return (Number(p.costValue) || 0)
      + (Number(p.commissionAmount) || 0)
      + (Number(p.otherCost) || 0)
      + (Number(p.shippingCost) || 0);
  }

  function productCommissionPct(p) {
    const sp = Number(p.salePrice) || 0;
    if (sp <= 0) return 0;
    return ((Number(p.commissionAmount) || 0) / sp) * 100;
  }

  function productProfit(p) {
    return (Number(p.salePrice) || 0) - productTotalCost(p);
  }

  function catLabel(cat) {
    if (cat === 'zapatillas') return 'Zapatillas';
    if (cat === 'ropa') return 'Ropa';
    return 'Otros';
  }

  function catBadgeClass(cat) {
    if (cat === 'zapatillas') return 'cat-zapatillas';
    if (cat === 'ropa') return 'cat-ropa';
    return 'cat-otros';
  }

  function localDateKey(iso) {
    const d = new Date(iso);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function formatDateShort(iso) {
    const d = new Date(iso);
    return d.toLocaleDateString('es-CL', { day: '2-digit', month: 'short' });
  }

  function formatDateTime(iso) {
    const d = new Date(iso);
    return d.toLocaleString('es-CL', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  // ---------- Modal Engine ----------
  function openModal(title, htmlContent, onMount) {
    const overlay = document.getElementById('modalOverlay');
    const tEl = document.getElementById('modalTitle');
    const body = document.getElementById('modalBody');
    tEl.textContent = title;
    body.innerHTML = htmlContent;
    overlay.classList.remove('hidden');
    modalBackHandler = closeModal;
    if (typeof onMount === 'function') onMount(body);
  }

  function closeModal() {
    stopBarcodeScanner();
    document.getElementById('modalOverlay').classList.add('hidden');
    document.getElementById('modalBody').innerHTML = '';
    modalBackHandler = null;
  }

  // Android Hardware Back Button hook
  window.__handleAndroidBack = function () {
    const overlay = document.getElementById('modalOverlay');
    if (overlay && !overlay.classList.contains('hidden')) {
      closeModal();
      return true;
    }
    if (ui.tab !== 'sales') {
      switchTab('sales');
      return true;
    }
    return false;
  };

  // ---------- Header & Badges ----------
  function updateHeaderAndBadges() {
    const storeEl = document.getElementById('headerStoreName');
    const subEl = document.getElementById('headerSubtitle');
    const userAvatar = document.getElementById('headerUserAvatar');
    const userLabel = document.getElementById('headerUserLabel');
    const tabLabels = {
      sales: 'Punto de Venta y Promos',
      inventory: 'Gestión de Inventario',
      reports: 'Informes y Rentabilidad',
      settings: 'Cuenta y Personalización'
    };
    storeEl.textContent = state.settings.storeName || 'KicksLab Tienda';
    subEl.textContent = tabLabels[ui.tab] || '';

    const u = currentUser();
    if (u) {
      userAvatar.textContent = (u.name || u.username || 'U').charAt(0).toUpperCase();
      userLabel.textContent = u.name.split(' ')[0];
    } else {
      userAvatar.textContent = '?';
      userLabel.textContent = 'Ingresar';
    }

    // Cart badge + floating bar
    const totalQty = ui.cart.reduce((s, it) => s + it.qty, 0);
    const badge = document.getElementById('cartBadge');
    const floatBar = document.getElementById('floatingCartBar');
    const main = document.getElementById('mainContent');

    if (totalQty > 0) {
      badge.textContent = totalQty;
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }

    if (totalQty > 0 && ui.tab === 'sales' && ui.salesSub === 'pos') {
      const calc = computeCartTotals();
      document.getElementById('fcCount').textContent = totalQty + (totalQty === 1 ? ' producto' : ' productos');
      document.getElementById('fcTotal').textContent = fmt(calc.total);
      floatBar.classList.remove('hidden');
      main.classList.add('has-cart-bar');
    } else {
      floatBar.classList.add('hidden');
      main.classList.remove('has-cart-bar');
    }

    // Low stock dot
    const th = Number(state.settings.lowStockThreshold) || 3;
    const hasLow = state.products.some(p => Number(p.stock) <= th);
    document.getElementById('lowStockBadge').classList.toggle('hidden', !hasLow);
  }

  function switchTab(tabName) {
    if (ui.lockedOut && tabName !== 'settings') {
      toast('Inicia sesión para continuar');
      tabName = 'settings';
    }
    ui.tab = tabName;
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tabName));
    const target = document.getElementById('tab-' + tabName);
    if (target) target.classList.add('active');
    renderActiveTab();
    updateHeaderAndBadges();
    document.getElementById('mainContent').scrollTop = 0;
  }

  function renderActiveTab() {
    if (ui.tab === 'sales') renderSalesTab();
    else if (ui.tab === 'inventory') renderInventoryTab();
    else if (ui.tab === 'reports') renderReportsTab();
    else if (ui.tab === 'settings') renderSettingsTab();
  }

  // ---------- Cart & Promotion Engine ----------
  function getCartResolvedLines() {
    return ui.cart
      .map(entry => {
        const p = state.products.find(x => x.id === entry.productId);
        if (!p) return null;
        const qty = Math.min(entry.qty, Math.max(0, Number(p.stock) || 0));
        if (qty <= 0) return null;
        const lineSubtotal = (Number(p.salePrice) || 0) * qty;
        let itemDiscountAmount = 0;
        let itemDiscountLabel = '';
        if (entry.discValue > 0) {
          if (entry.discType === 'percent') {
            const pv = Math.min(100, Number(entry.discValue) || 0);
            itemDiscountAmount = Math.round((lineSubtotal * pv) / 100);
            itemDiscountLabel = pv + '%';
          } else {
            itemDiscountAmount = Math.min(lineSubtotal, Math.round(Number(entry.discValue) || 0));
            itemDiscountLabel = fmt(itemDiscountAmount);
          }
        }
        const lineAfterItemDisc = Math.max(0, lineSubtotal - itemDiscountAmount);
        return { entry, product: p, qty, lineSubtotal, itemDiscountAmount, itemDiscountLabel, lineAfterItemDisc };
      })
      .filter(Boolean);
  }

  function evaluatePromo(promo, lines, baseSubtotal) {
    if (!promo || !promo.active) return { eligible: false, discount: 0, reason: 'Promoción inactiva' };
    const scopeLines = promo.scope === 'all' ? lines : lines.filter(l => l.product.category === promo.scope);
    const scopeQty = scopeLines.reduce((s, l) => s + l.qty, 0);
    const scopeSub = scopeLines.reduce((s, l) => s + l.lineAfterItemDisc, 0);
    if (scopeLines.length === 0) {
      return { eligible: false, discount: 0, reason: 'Aplica solo a ' + catLabel(promo.scope) };
    }
    if ((Number(promo.minQty) || 0) > 1 && scopeQty < Number(promo.minQty)) {
      return { eligible: false, discount: 0, reason: 'Requiere mín. ' + promo.minQty + ' u.' };
    }
    if ((Number(promo.minAmount) || 0) > 0 && baseSubtotal < Number(promo.minAmount)) {
      return { eligible: false, discount: 0, reason: 'Compra mín. ' + fmt(promo.minAmount) };
    }
    let discount = 0;
    if (promo.type === 'percent') {
      discount = Math.round((scopeSub * Math.min(100, Number(promo.value) || 0)) / 100);
    } else if (promo.type === 'fixed') {
      discount = Math.min(scopeSub, Math.round(Number(promo.value) || 0));
    } else if (promo.type === 'bogo') {
      // 2x1: discount cheapest units for every pair in scope
      const unitPrices = [];
      scopeLines.forEach(l => {
        for (let i = 0; i < l.qty; i++) unitPrices.push(Number(l.product.salePrice) || 0);
      });
      unitPrices.sort((a, b) => a - b);
      const freeCount = Math.floor(unitPrices.length / 2);
      for (let i = 0; i < freeCount; i++) discount += unitPrices[i];
      discount = Math.min(scopeSub, Math.round(discount));
    }
    return { eligible: discount > 0, discount, reason: discount > 0 ? 'Aplicada' : 'Sin descuento aplicable' };
  }

  function computeCartTotals() {
    const lines = getCartResolvedLines();
    const subtotal = lines.reduce((s, l) => s + l.lineSubtotal, 0);
    const itemDiscSum = lines.reduce((s, l) => s + l.itemDiscountAmount, 0);
    const afterItemDisc = Math.max(0, subtotal - itemDiscSum);

    let promo = null;
    let promoEval = { eligible: false, discount: 0, reason: '' };
    if (ui.selectedPromoId) {
      promo = state.promotions.find(p => p.id === ui.selectedPromoId) || null;
      if (promo) promoEval = evaluatePromo(promo, lines, afterItemDisc);
    }
    const promoDiscount = promoEval.eligible ? promoEval.discount : 0;
    const afterPromo = Math.max(0, afterItemDisc - promoDiscount);

    let globalDiscountAmount = 0;
    if ((Number(ui.globalDiscValue) || 0) > 0) {
      if (ui.globalDiscType === 'percent') {
        globalDiscountAmount = Math.round((afterPromo * Math.min(100, Number(ui.globalDiscValue))) / 100);
      } else {
        globalDiscountAmount = Math.min(afterPromo, Math.round(Number(ui.globalDiscValue)));
      }
    }

    const totalDiscount = itemDiscSum + promoDiscount + globalDiscountAmount;
    const total = Math.max(0, subtotal - totalDiscount);

    const totalCostValue = lines.reduce((s, l) => s + (Number(l.product.costValue) || 0) * l.qty, 0);
    const totalCommission = lines.reduce((s, l) => s + (Number(l.product.commissionAmount) || 0) * l.qty, 0);
    const totalOther = lines.reduce((s, l) => s + (Number(l.product.otherCost) || 0) * l.qty, 0);
    const totalShipping = lines.reduce((s, l) => s + (Number(l.product.shippingCost) || 0) * l.qty, 0);
    const totalCost = totalCostValue + totalCommission + totalOther + totalShipping;
    const netProfit = total - totalCost;
    const commissionPct = total > 0 ? (totalCommission / total) * 100 : 0;

    return {
      lines, subtotal, itemDiscSum, promo, promoEval, promoDiscount,
      globalDiscountAmount, totalDiscount, total,
      totalCostValue, totalCommission, totalOther, totalShipping,
      totalCost, netProfit, commissionPct
    };
  }

  function addToCart(productId) {
    const p = state.products.find(x => x.id === productId);
    if (!p) return;
    if ((Number(p.stock) || 0) <= 0) {
      toast('Producto sin stock disponible');
      return;
    }
    const existing = ui.cart.find(c => c.productId === productId);
    if (existing) {
      if (existing.qty >= p.stock) {
        toast('Stock máximo alcanzado (' + p.stock + ')');
        return;
      }
      existing.qty += 1;
    } else {
      ui.cart.push({ productId, qty: 1, discType: 'amount', discValue: 0 });
    }
    vibrate();
    toast('Agregado: ' + p.model);
    updateHeaderAndBadges();
    renderSalesPosGrid();
  }

  // ==========================================================
  // TAB 1: VENTAS (POS + POR COBRAR + PROMOCIONES + HISTORIAL)
  // ==========================================================
  function renderSalesTab() {
    const el = document.getElementById('tab-sales');
    const activePromosCount = state.promotions.filter(p => p.active).length;
    const creditPendingCount = state.sales.filter(s => s.status !== 'voided' && (Number(s.balanceDue) || 0) > 0).length;
    el.innerHTML = `
      <div class="segmented">
        <button class="seg-btn ${ui.salesSub === 'pos' ? 'active' : ''}" data-sales-sub="pos" type="button">Vender</button>
        <button class="seg-btn ${ui.salesSub === 'credit' ? 'active' : ''}" data-sales-sub="credit" type="button">Por cobrar${creditPendingCount > 0 ? ' (' + creditPendingCount + ')' : ''}</button>
        <button class="seg-btn ${ui.salesSub === 'promos' ? 'active' : ''}" data-sales-sub="promos" type="button">Promos (${activePromosCount})</button>
        <button class="seg-btn ${ui.salesSub === 'history' ? 'active' : ''}" data-sales-sub="history" type="button">Historial</button>
      </div>
      <div id="salesSubContainer" style="display:flex;flex-direction:column;gap:var(--gap);"></div>
    `;

    el.querySelectorAll('[data-sales-sub]').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.salesSub = btn.dataset.salesSub;
        renderSalesTab();
        updateHeaderAndBadges();
      });
    });

    if (ui.salesSub === 'pos') renderSalesPos();
    else if (ui.salesSub === 'credit') renderSalesCredit();
    else if (ui.salesSub === 'promos') renderSalesPromos();
    else renderSalesHistory();
  }

  function renderSalesPos() {
    const box = document.getElementById('salesSubContainer');
    const todayKey = localDateKey(new Date().toISOString());
    const todaySales = state.sales.filter(s => s.status !== 'voided' && localDateKey(s.dateIso) === todayKey);
    const todayTotal = todaySales.reduce((s, x) => s + x.total, 0);
    const totalReceivable = state.sales
      .filter(s => s.status !== 'voided' && (Number(s.balanceDue) || 0) > 0)
      .reduce((s, x) => s + (Number(x.balanceDue) || 0), 0);

    box.innerHTML = `
      <div class="kpi-grid cols-3">
        <div class="kpi-card highlight">
          <div class="kpi-label">Hoy</div>
          <div class="kpi-value sm">${fmt(todayTotal)}</div>
          <div class="kpi-note">${todaySales.length} venta${todaySales.length === 1 ? '' : 's'}</div>
        </div>
        <div class="kpi-card clickable" id="kpiCartBtn">
          <div class="kpi-label">Carrito</div>
          <div class="kpi-value sm">${fmt(computeCartTotals().total)}</div>
          <div class="kpi-note text-accent fw-800">${ui.cart.reduce((s, c) => s + c.qty, 0)} u. · Cobrar</div>
        </div>
        <div class="kpi-card clickable" id="kpiCreditBtn">
          <div class="kpi-label">Por cobrar</div>
          <div class="kpi-value sm ${totalReceivable > 0 ? 'text-warning' : ''}">${fmt(totalReceivable)}</div>
          <div class="kpi-note">Ver saldos</div>
        </div>
      </div>

      <div class="toolbar">
        <div class="search-wrap">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input id="salesSearchInput" class="search-input" type="search" placeholder="Buscar modelo, SKU, talla, color..." value="${esc(ui.salesSearch)}" />
        </div>
        <button id="scanSaleCodeBtn" class="icon-btn" type="button" title="Escanear código de barras" aria-label="Escanear código">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><line x1="7" y1="12" x2="17" y2="12"/></svg>
        </button>
        <button id="openPromoQuickBtn" class="btn btn-sm" type="button" title="Promociones">Promo</button>
      </div>

      <div class="chips-row">
        ${[
          ['all', 'Todos'],
          ['zapatillas', 'Zapatillas'],
          ['ropa', 'Ropa'],
          ['otros', 'Accesorios / Otros']
        ].map(([k, lbl]) => `<button class="chip ${ui.salesCat === k ? 'active' : ''}" data-scat="${k}" type="button">${lbl}</button>`).join('')}
      </div>

      <div id="salesProductGrid" class="products-grid ${state.settings.productView === 'list' ? 'list-view' : ''}"></div>
    `;

    document.getElementById('kpiCartBtn').addEventListener('click', () => {
      if (ui.cart.length === 0) toast('Agrega productos al carrito primero');
      else openCartModal();
    });
    document.getElementById('kpiCreditBtn').addEventListener('click', () => {
      ui.salesSub = 'credit';
      renderSalesTab();
      updateHeaderAndBadges();
    });
    document.getElementById('scanSaleCodeBtn').addEventListener('click', () => {
      openBarcodeScannerModal((code) => {
        const lower = code.toLowerCase();
        const found = state.products.find(p => (p.sku || '').toLowerCase() === lower)
          || state.products.find(p => (p.model || '').toLowerCase().includes(lower));
        if (found) {
          addToCart(found.id);
        } else {
          ui.salesSearch = code;
          const inp = document.getElementById('salesSearchInput');
          if (inp) inp.value = code;
          renderSalesPosGrid();
          toast('No se encontró coincidencia exacta para: ' + code);
        }
      });
    });
    document.getElementById('salesSearchInput').addEventListener('input', (e) => {
      ui.salesSearch = e.target.value;
      renderSalesPosGrid();
    });
    document.getElementById('openPromoQuickBtn').addEventListener('click', () => {
      ui.salesSub = 'promos';
      renderSalesTab();
      updateHeaderAndBadges();
    });
    box.querySelectorAll('[data-scat]').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.salesCat = btn.dataset.scat;
        box.querySelectorAll('[data-scat]').forEach(b => b.classList.toggle('active', b === btn));
        renderSalesPosGrid();
      });
    });

    renderSalesPosGrid();
  }

  function renderSalesPosGrid() {
    const grid = document.getElementById('salesProductGrid');
    if (!grid) return;
    const q = ui.salesSearch.trim().toLowerCase();
    const list = state.products.filter(p => {
      if (ui.salesCat !== 'all' && p.category !== ui.salesCat) return false;
      if (!q) return true;
      const hay = [p.model, p.brand, p.sku, p.size, p.color, p.subType].join(' ').toLowerCase();
      return hay.includes(q);
    });

    if (list.length === 0) {
      grid.className = '';
      grid.innerHTML = `<div class="empty-state"><div class="fw-800">No se encontraron productos</div><div class="small">Prueba con otro filtro o agrega productos en la pestaña Inventario.</div></div>`;
      return;
    }
    grid.className = 'products-grid ' + (state.settings.productView === 'list' ? 'list-view' : '');
    const lowTh = Number(state.settings.lowStockThreshold) || 3;

    grid.innerHTML = list.map(p => {
      const stk = Number(p.stock) || 0;
      const stkCls = stk <= 0 ? 'stock-none' : (stk <= lowTh ? 'stock-low' : 'stock-ok');
      const inCart = ui.cart.find(c => c.productId === p.id);
      const showCost = state.settings.showCostsInSales && isAdmin();
      const isList = state.settings.productView === 'list';
      return `
        <div class="prod-card ${stk <= 0 ? 'out-stock' : ''}">
          ${productThumbHtml(p, 'prod-thumb')}
          ${isList ? `<div style="min-width:0;">` : ''}
          <div class="prod-top">
            <span class="cat-badge ${catBadgeClass(p.category)}">${esc(p.subType || catLabel(p.category))}</span>
            <span class="stock-pill ${stkCls}">${stk <= 0 ? 'Agotado' : 'Stk: ' + stk}</span>
          </div>
          <div class="prod-name">${esc(p.model)}</div>
          <div class="prod-meta">
            ${p.size ? `<span class="meta-tag">T: ${esc(p.size)}</span>` : ''}
            ${p.color ? `<span class="meta-tag"><span class="color-dot" style="background:${S.colorHex(p.color)}"></span>${esc(p.color)}</span>` : ''}
          </div>
          <div class="prod-footer">
            <div>
              <div class="prod-price">${fmt(p.salePrice)}</div>
              ${showCost ? `<div class="prod-cost-hint">Costo: ${fmt(productTotalCost(p))} · Gan: ${fmt(productProfit(p))}</div>` : ''}
            </div>
            <button class="btn ${inCart ? 'btn-accent' : ''} btn-xs" data-add-prod="${esc(p.id)}" ${stk <= 0 ? 'disabled' : ''} type="button">
              ${inCart ? '+1 (' + inCart.qty + ')' : '+ Agregar'}
            </button>
          </div>
          ${isList ? `</div>` : ''}
        </div>
      `;
    }).join('');

    grid.querySelectorAll('[data-add-prod]').forEach(btn => {
      btn.addEventListener('click', () => addToCart(btn.dataset.addProd));
    });
  }

  function openCartModal() {
    const calc = computeCartTotals();
    if (calc.lines.length === 0) {
      toast('El carrito está vacío');
      return;
    }
    const activePromos = state.promotions.filter(p => p.active);

    const html = `
      <div id="cartLinesWrap" style="display:flex;flex-direction:column;gap:8px;">
        ${calc.lines.map(l => {
          const p = l.product;
          return `
            <div class="cart-item" data-cline="${esc(p.id)}">
              <div class="cart-item-top">
                <div style="min-width:0;">
                  <div class="fw-800" style="font-size:0.86rem;">${esc(p.model)}</div>
                  <div class="xs text-muted">${esc(p.subType)} · Talla ${esc(p.size || '-')} · ${esc(p.color || '-')} · Unit: ${fmt(p.salePrice)}</div>
                </div>
                <button class="icon-btn" style="width:28px;height:28px;" data-cremove="${esc(p.id)}" type="button" aria-label="Quitar">✕</button>
              </div>
              <div class="row-between" style="flex-wrap:wrap;gap:6px;">
                <div class="qty-ctrl">
                  <button class="qty-btn" data-cdec="${esc(p.id)}" type="button">−</button>
                  <span style="min-width:22px;text-align:center;font-weight:800;">${l.qty}</span>
                  <button class="qty-btn" data-cinc="${esc(p.id)}" type="button">+</button>
                </div>
                <div class="input-addon-row" style="width:155px;">
                  <input class="form-input" style="padding:5px 7px;font-size:0.78rem;" type="number" min="0" step="any" placeholder="Desc." data-cidisc="${esc(p.id)}" value="${l.entry.discValue || ''}" />
                  <select class="form-select" style="width:52px;padding:5px 4px;font-size:0.75rem;" data-citype="${esc(p.id)}">
                    <option value="amount" ${l.entry.discType === 'amount' ? 'selected' : ''}>$</option>
                    <option value="percent" ${l.entry.discType === 'percent' ? 'selected' : ''}>%</option>
                  </select>
                </div>
                <div style="text-align:right;margin-left:auto;">
                  ${l.itemDiscountAmount > 0 ? `<div class="xs text-warning">-${fmt(l.itemDiscountAmount)}</div>` : ''}
                  <div class="fw-800" style="font-size:0.88rem;">${fmt(l.lineAfterItemDisc)}</div>
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>

      <div class="card" style="padding:10px;display:flex;flex-direction:column;gap:8px;">
        <div class="form-label">Promoción o Cupón</div>
        <select id="cartPromoSelect" class="form-select">
          <option value="">Sin promoción</option>
          ${activePromos.map(pr => {
            const ev = evaluatePromo(pr, calc.lines, Math.max(0, calc.subtotal - calc.itemDiscSum));
            return `<option value="${esc(pr.id)}" ${ui.selectedPromoId === pr.id ? 'selected' : ''}>${esc(pr.name)} [${esc(pr.code)}] ${ev.eligible ? '(-' + fmt(ev.discount) + ')' : '(' + ev.reason + ')'}</option>`;
          }).join('')}
        </select>
        <div class="input-addon-row">
          <input id="cartPromoCode" class="form-input" type="text" placeholder="Ingresar código promo (ej: ROPA10)" value="${esc(ui.promoCodeInput)}" style="text-transform:uppercase;" />
          <button id="applyPromoCodeBtn" class="btn btn-sm" type="button">Aplicar</button>
        </div>
        ${calc.promo && !calc.promoEval.eligible ? `<div class="xs text-warning">${esc(calc.promoEval.reason)}</div>` : ''}
      </div>

      <div class="form-grid">
        <div class="form-group">
          <label class="form-label">Descuento adicional</label>
          <div class="input-addon-row">
            <input id="cartGlobalDisc" class="form-input" type="number" min="0" step="any" placeholder="0" value="${ui.globalDiscValue || ''}" />
            <select id="cartGlobalDiscType" class="form-select" style="width:56px;">
              <option value="amount" ${ui.globalDiscType === 'amount' ? 'selected' : ''}>$</option>
              <option value="percent" ${ui.globalDiscType === 'percent' ? 'selected' : ''}>%</option>
            </select>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Método de pago</label>
          <select id="cartPayment" class="form-select">
            ${['Débito / Transf.', 'Efectivo', 'Crédito', 'Mercado Pago', 'Otro'].map(m => `<option value="${m}" ${ui.paymentMethod === m ? 'selected' : ''}>${m}</option>`).join('')}
          </select>
        </div>
        <div class="form-group full">
          <label class="form-label">Cliente ${ui.salePaymentStatus === 'credit' ? '*' : '(opcional)'}</label>
          <input id="cartCustomer" class="form-input" type="text" placeholder="Nombre del cliente" value="${esc(ui.customer)}" />
        </div>
        <div class="form-group full">
          <label class="form-label">Condición de cobro (estilo MiVentaPro)</label>
          <div class="segmented">
            <button type="button" class="seg-btn ${ui.salePaymentStatus === 'paid' ? 'active' : ''}" data-pstat="paid">Pagada</button>
            <button type="button" class="seg-btn ${ui.salePaymentStatus === 'credit' ? 'active' : ''}" data-pstat="credit">Por cobrar / Crédito</button>
          </div>
        </div>
        ${ui.salePaymentStatus === 'credit' ? `
          <div class="form-group">
            <label class="form-label">Abono inicial ($)</label>
            <input id="cartCreditInit" class="form-input" type="number" min="0" max="${calc.total}" value="${ui.creditInitialPayment || ''}" placeholder="0" />
          </div>
          <div class="form-group">
            <label class="form-label">Fecha vencimiento</label>
            <input id="cartCreditDue" class="form-input" type="date" value="${esc(ui.creditDueDate || '')}" />
          </div>
        ` : ''}
      </div>

      <div class="live-summary-box" style="grid-template-columns:1fr;">
        <div class="sum-line"><span class="text-muted">Subtotal</span><span>${fmt(calc.subtotal)}</span></div>
        ${calc.itemDiscSum > 0 ? `<div class="sum-line"><span class="text-warning">Desc. por producto</span><span class="text-warning">-${fmt(calc.itemDiscSum)}</span></div>` : ''}
        ${calc.promoDiscount > 0 ? `<div class="sum-line"><span class="text-accent">Promo (${esc(calc.promo.code)})</span><span class="text-accent">-${fmt(calc.promoDiscount)}</span></div>` : ''}
        ${calc.globalDiscountAmount > 0 ? `<div class="sum-line"><span class="text-warning">Descuento adicional</span><span class="text-warning">-${fmt(calc.globalDiscountAmount)}</span></div>` : ''}
        <div class="sum-line total"><span>Total a cobrar</span><span class="text-accent">${fmt(calc.total)}</span></div>
        ${isAdmin() ? `
          <div class="sum-line xs"><span class="text-muted">Costo asociado (valor+com+otros+envío)</span><span>${fmt(calc.totalCost)}</span></div>
          <div class="sum-line xs"><span class="text-muted">Comisión (${pct(calc.commissionPct)})</span><span>${fmt(calc.totalCommission)}</span></div>
          <div class="sum-line xs"><span class="text-muted">Ganancia neta estimada</span><span class="${calc.netProfit >= 0 ? 'text-success' : 'text-danger'} fw-800">${fmt(calc.netProfit)}</span></div>
        ` : ''}
      </div>

      <div class="row-between" style="gap:8px;">
        <button id="clearCartBtn" class="btn btn-danger" type="button">Vaciar</button>
        <button id="confirmSaleBtn" class="btn btn-accent" style="flex:1;" type="button">Confirmar Venta · ${fmt(calc.total)}</button>
      </div>
    `;

    openModal('Detalle de Venta', html, (body) => {
      const rerender = () => {
        updateHeaderAndBadges();
        renderSalesPosGrid();
        if (ui.cart.length === 0) closeModal();
        else openCartModal();
      };

      body.querySelectorAll('[data-cremove]').forEach(b => b.addEventListener('click', () => {
        ui.cart = ui.cart.filter(c => c.productId !== b.dataset.cremove);
        rerender();
      }));
      body.querySelectorAll('[data-cdec]').forEach(b => b.addEventListener('click', () => {
        const it = ui.cart.find(c => c.productId === b.dataset.cdec);
        if (!it) return;
        it.qty -= 1;
        if (it.qty <= 0) ui.cart = ui.cart.filter(c => c.productId !== b.dataset.cdec);
        rerender();
      }));
      body.querySelectorAll('[data-cinc]').forEach(b => b.addEventListener('click', () => {
        const it = ui.cart.find(c => c.productId === b.dataset.cinc);
        const p = state.products.find(x => x.id === b.dataset.cinc);
        if (!it || !p) return;
        if (it.qty >= p.stock) { toast('Stock máximo disponible'); return; }
        it.qty += 1;
        rerender();
      }));
      body.querySelectorAll('[data-cidisc]').forEach(inp => inp.addEventListener('change', () => {
        const it = ui.cart.find(c => c.productId === inp.dataset.cidisc);
        if (it) { it.discValue = Math.max(0, Number(inp.value) || 0); rerender(); }
      }));
      body.querySelectorAll('[data-citype]').forEach(sel => sel.addEventListener('change', () => {
        const it = ui.cart.find(c => c.productId === sel.dataset.citype);
        if (it) { it.discType = sel.value; rerender(); }
      }));
      body.querySelector('#cartPromoSelect').addEventListener('change', (e) => {
        ui.selectedPromoId = e.target.value;
        rerender();
      });
      body.querySelector('#applyPromoCodeBtn').addEventListener('click', () => {
        const code = (body.querySelector('#cartPromoCode').value || '').trim().toUpperCase();
        ui.promoCodeInput = code;
        if (!code) { ui.selectedPromoId = ''; rerender(); return; }
        const found = state.promotions.find(p => p.active && p.code.toUpperCase() === code);
        if (!found) { toast('Código promocional no encontrado'); return; }
        ui.selectedPromoId = found.id;
        toast('Promoción seleccionada: ' + found.name);
        rerender();
      });
      body.querySelector('#cartGlobalDisc').addEventListener('change', (e) => {
        ui.globalDiscValue = Math.max(0, Number(e.target.value) || 0);
        rerender();
      });
      body.querySelector('#cartGlobalDiscType').addEventListener('change', (e) => {
        ui.globalDiscType = e.target.value;
        rerender();
      });
      body.querySelector('#cartPayment').addEventListener('change', (e) => { ui.paymentMethod = e.target.value; });
      body.querySelector('#cartCustomer').addEventListener('input', (e) => { ui.customer = e.target.value; });
      body.querySelectorAll('[data-pstat]').forEach(btn => btn.addEventListener('click', () => {
        ui.salePaymentStatus = btn.dataset.pstat;
        rerender();
      }));
      const ciEl = body.querySelector('#cartCreditInit');
      if (ciEl) ciEl.addEventListener('input', (e) => { ui.creditInitialPayment = Math.max(0, Number(e.target.value) || 0); });
      const cdEl = body.querySelector('#cartCreditDue');
      if (cdEl) cdEl.addEventListener('change', (e) => { ui.creditDueDate = e.target.value; });
      body.querySelector('#clearCartBtn').addEventListener('click', () => {
        ui.cart = []; ui.selectedPromoId = ''; ui.promoCodeInput = ''; ui.globalDiscValue = 0;
        ui.salePaymentStatus = 'paid'; ui.creditInitialPayment = 0; ui.creditDueDate = '';
        rerender();
      });
      body.querySelector('#confirmSaleBtn').addEventListener('click', () => {
        const custEl = body.querySelector('#cartCustomer');
        const payEl = body.querySelector('#cartPayment');
        const gdEl = body.querySelector('#cartGlobalDisc');
        const gdtEl = body.querySelector('#cartGlobalDiscType');
        const ci2 = body.querySelector('#cartCreditInit');
        const cd2 = body.querySelector('#cartCreditDue');
        if (custEl) ui.customer = custEl.value;
        if (payEl) ui.paymentMethod = payEl.value;
        if (gdEl) ui.globalDiscValue = Math.max(0, Number(gdEl.value) || 0);
        if (gdtEl) ui.globalDiscType = gdtEl.value;
        if (ci2) ui.creditInitialPayment = Math.max(0, Number(ci2.value) || 0);
        if (cd2) ui.creditDueDate = cd2.value;
        if (ui.salePaymentStatus === 'credit' && !ui.customer.trim()) {
          toast('Ingresa el nombre del cliente para ventas por cobrar');
          return;
        }
        completeSale();
      });
    });
  }

  function completeSale() {
    const calc = computeCartTotals();
    if (calc.lines.length === 0) return;

    // Deduct stock
    for (const l of calc.lines) {
      const p = state.products.find(x => x.id === l.product.id);
      if (p) p.stock = Math.max(0, (Number(p.stock) || 0) - l.qty);
    }

    const folio = String(state.nextFolio || 1).padStart(6, '0');
    state.nextFolio = (Number(state.nextFolio) || 1) + 1;
    const u = currentUser();

    const isCredit = ui.salePaymentStatus === 'credit';
    const paidAmount = isCredit ? Math.min(calc.total, Math.max(0, Math.round(Number(ui.creditInitialPayment) || 0))) : calc.total;
    const balanceDue = Math.max(0, calc.total - paidAmount);
    const nowIso = new Date().toISOString();

    const sale = {
      id: S.uid('sale'),
      folio: folio,
      dateIso: nowIso,
      sellerId: u ? u.id : 'guest',
      sellerName: u ? u.name : 'Mostrador',
      customer: ui.customer.trim(),
      paymentMethod: ui.paymentMethod,
      paymentStatus: (isCredit && balanceDue > 0) ? 'credit' : 'paid',
      paidAmount: paidAmount,
      balanceDue: balanceDue,
      dueDate: isCredit ? (ui.creditDueDate || '') : '',
      payments: paidAmount > 0 ? [{
        id: S.uid('pay'),
        dateIso: nowIso,
        amount: paidAmount,
        method: ui.paymentMethod,
        note: isCredit ? 'Abono inicial' : 'Pago total'
      }] : [],
      items: calc.lines.map(l => ({
        productId: l.product.id,
        category: l.product.category,
        subType: l.product.subType,
        model: l.product.model,
        size: l.product.size,
        color: l.product.color,
        qty: l.qty,
        unitPrice: Number(l.product.salePrice) || 0,
        unitCostValue: Number(l.product.costValue) || 0,
        unitCommission: Number(l.product.commissionAmount) || 0,
        unitOther: Number(l.product.otherCost) || 0,
        unitShipping: Number(l.product.shippingCost) || 0,
        itemDiscountAmount: l.itemDiscountAmount,
        itemDiscountLabel: l.itemDiscountLabel,
        lineSubtotal: l.lineSubtotal,
        lineTotal: l.lineAfterItemDisc
      })),
      promoId: (calc.promo && calc.promoEval.eligible) ? calc.promo.id : null,
      promoName: (calc.promo && calc.promoEval.eligible) ? calc.promo.name : '',
      promoCode: (calc.promo && calc.promoEval.eligible) ? calc.promo.code : '',
      promoDiscount: calc.promoDiscount,
      globalDiscountType: ui.globalDiscType,
      globalDiscountValue: ui.globalDiscValue,
      globalDiscountAmount: calc.globalDiscountAmount,
      subtotal: calc.subtotal,
      totalDiscount: calc.totalDiscount,
      total: calc.total,
      totalCostValue: calc.totalCostValue,
      totalCommission: calc.totalCommission,
      totalOther: calc.totalOther,
      totalShipping: calc.totalShipping,
      totalCost: calc.totalCost,
      netProfit: calc.netProfit,
      commissionPct: calc.commissionPct,
      status: 'completed',
      voidReason: ''
    };

    state.sales.unshift(sale);
    ui.cart = [];
    ui.selectedPromoId = '';
    ui.promoCodeInput = '';
    ui.globalDiscValue = 0;
    ui.customer = '';
    ui.salePaymentStatus = 'paid';
    ui.creditInitialPayment = 0;
    ui.creditDueDate = '';
    persist();
    vibrate();
    renderSalesTab();
    toast('Venta #' + folio + ' registrada');
    openReceiptModal(sale);
  }

  function buildReceiptText(sale) {
    const lines = [];
    lines.push('*' + (state.settings.storeName || 'KicksLab Tienda') + '*');
    if (state.settings.storePhone) lines.push('Tel: ' + state.settings.storePhone);
    lines.push('Comprobante #' + sale.folio);
    lines.push('Fecha: ' + formatDateTime(sale.dateIso));
    if (sale.customer) lines.push('Cliente: ' + sale.customer);
    lines.push('Pago: ' + sale.paymentMethod + (sale.status === 'voided' ? ' (ANULADA)' : ''));
    lines.push('--------------------------');
    sale.items.forEach(it => {
      lines.push(it.qty + 'x ' + it.model + ' (' + (it.size || '-') + (it.color ? ' ' + it.color : '') + ') - ' + fmt(it.lineTotal));
    });
    lines.push('--------------------------');
    if (sale.totalDiscount > 0) {
      lines.push('Subtotal: ' + fmt(sale.subtotal));
      lines.push('Descuentos: -' + fmt(sale.totalDiscount));
    }
    lines.push('*TOTAL: ' + fmt(sale.total) + '*');
    if ((Number(sale.balanceDue) || 0) > 0) {
      lines.push('Abonado: ' + fmt(sale.paidAmount));
      lines.push('*SALDO PENDIENTE: ' + fmt(sale.balanceDue) + '*');
      if (sale.dueDate) lines.push('Vence: ' + sale.dueDate);
    }
    lines.push('');
    lines.push(state.settings.receiptFooter || '¡Gracias por tu compra!');
    return lines.join('\n');
  }

  function buildReceiptHtml(sale) {
    const rows = sale.items.map(it => `
      <tr>
        <td style="padding:3px 0;">${esc(it.model)}<br><small style="color:#555;">${esc(it.subType)} T:${esc(it.size || '-')} ${esc(it.color || '')} x${it.qty}</small></td>
        <td style="text-align:right;vertical-align:top;padding:3px 0;">${fmt(it.lineTotal)}</td>
      </tr>
    `).join('');
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Boleta ${esc(sale.folio)}</title></head>
      <body style="font-family:monospace;max-width:320px;margin:0 auto;padding:14px;color:#111;">
        <div style="text-align:center;">
          <h2 style="margin:0;">${esc(state.settings.storeName)}</h2>
          <div>Comprobante de Venta #${esc(sale.folio)}</div>
          <div style="font-size:12px;">${formatDateTime(sale.dateIso)}</div>
          ${sale.status === 'voided' ? '<div style="color:#dc2626;font-weight:bold;margin-top:4px;">*** VENTA ANULADA ***</div>' : ''}
        </div>
        <hr style="border:none;border-top:1px dashed #666;margin:10px 0;">
        <div><b>Vendedor:</b> ${esc(sale.sellerName)}</div>
        ${sale.customer ? `<div><b>Cliente:</b> ${esc(sale.customer)}</div>` : ''}
        <div><b>Pago:</b> ${esc(sale.paymentMethod)}</div>
        <hr style="border:none;border-top:1px dashed #666;margin:10px 0;">
        <table style="width:100%;border-collapse:collapse;font-size:13px;">${rows}</table>
        <hr style="border:none;border-top:1px dashed #666;margin:10px 0;">
        <div style="display:flex;justify-content:space-between;"><span>Subtotal</span><span>${fmt(sale.subtotal)}</span></div>
        ${sale.promoDiscount > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Promo ${esc(sale.promoCode)}</span><span>-${fmt(sale.promoDiscount)}</span></div>` : ''}
        ${sale.globalDiscountAmount > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Descuento extra</span><span>-${fmt(sale.globalDiscountAmount)}</span></div>` : ''}
        ${sale.totalDiscount > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Total descuentos</span><span>-${fmt(sale.totalDiscount)}</span></div>` : ''}
        <div style="display:flex;justify-content:space-between;font-size:16px;font-weight:bold;margin-top:6px;"><span>TOTAL</span><span>${fmt(sale.total)}</span></div>
        ${(Number(sale.balanceDue) || 0) > 0 ? `<div style="display:flex;justify-content:space-between;color:#b45309;font-weight:bold;"><span>SALDO PENDIENTE</span><span>${fmt(sale.balanceDue)}</span></div>` : ''}
        <hr style="border:none;border-top:1px dashed #666;margin:10px 0;">
        <div style="text-align:center;font-size:11px;">${esc(state.settings.receiptFooter || '¡Gracias por tu compra!')}</div>
      </body></html>`;
  }

  function openReceiptModal(sale) {
    const html = `
      <div class="receipt-paper">
        <div style="text-align:center;">
          <div style="font-size:1rem;font-weight:800;">${esc(state.settings.storeName)}</div>
          ${state.settings.storePhone ? `<div style="font-size:0.72rem;color:#475569;">${esc(state.settings.storePhone)}</div>` : ''}
          <div>Comprobante #${esc(sale.folio)}</div>
          <div style="color:#475569;">${formatDateTime(sale.dateIso)}</div>
          ${sale.status === 'voided' ? `<div style="color:#dc2626;font-weight:800;margin-top:4px;">VENTA ANULADA</div>` : ''}
        </div>
        <hr />
        <div><b>Vendedor:</b> ${esc(sale.sellerName)}</div>
        ${sale.customer ? `<div><b>Cliente:</b> ${esc(sale.customer)}</div>` : ''}
        <div><b>Pago:</b> ${esc(sale.paymentMethod)}</div>
        <hr />
        ${sale.items.map(it => `
          <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:5px;">
            <div>
              <div><b>${esc(it.qty)}x</b> ${esc(it.model)}</div>
              <div style="font-size:0.7rem;color:#475569;">${esc(it.subType)} · T:${esc(it.size || '-')} · ${esc(it.color || '-')}${it.itemDiscountAmount > 0 ? ' (desc -' + fmt(it.itemDiscountAmount) + ')' : ''}</div>
            </div>
            <div style="font-weight:700;white-space:nowrap;">${fmt(it.lineTotal)}</div>
          </div>
        `).join('')}
        <hr />
        <div style="display:flex;justify-content:space-between;"><span>Subtotal</span><span>${fmt(sale.subtotal)}</span></div>
        ${sale.promoDiscount > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Promo (${esc(sale.promoCode)})</span><span>-${fmt(sale.promoDiscount)}</span></div>` : ''}
        ${sale.globalDiscountAmount > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Desc. adicional</span><span>-${fmt(sale.globalDiscountAmount)}</span></div>` : ''}
        <div style="display:flex;justify-content:space-between;font-weight:800;font-size:0.95rem;margin-top:4px;"><span>TOTAL</span><span>${fmt(sale.total)}</span></div>
        ${(Number(sale.balanceDue) || 0) > 0 ? `
          <div style="display:flex;justify-content:space-between;color:#475569;"><span>Abonado</span><span>${fmt(sale.paidAmount)}</span></div>
          <div style="display:flex;justify-content:space-between;color:#b45309;font-weight:800;"><span>POR COBRAR</span><span>${fmt(sale.balanceDue)}</span></div>
        ` : ''}
        <hr />
        <div style="text-align:center;color:#475569;font-size:0.7rem;">${esc(state.settings.receiptFooter || '¡Gracias por tu compra!')}</div>
      </div>
      <div class="form-grid" style="gap:8px;">
        <button id="waReceiptBtn" class="btn btn-whatsapp" type="button">WhatsApp</button>
        <button id="printReceiptBtn" class="btn btn-accent" type="button">Imprimir / PDF</button>
        <button id="closeReceiptBtn" class="btn form-group full" type="button">Listo</button>
      </div>
    `;
    openModal('Comprobante #' + sale.folio, html, (body) => {
      body.querySelector('#waReceiptBtn').addEventListener('click', () => {
        shareTextWhatsApp(buildReceiptText(sale));
      });
      body.querySelector('#printReceiptBtn').addEventListener('click', () => {
        printHtmlDoc(buildReceiptHtml(sale), 'Boleta_' + sale.folio);
      });
      body.querySelector('#closeReceiptBtn').addEventListener('click', closeModal);
    });
  }

  // ---- Sales: Por Cobrar (Credit / Pending Payments, MiVentaPro style) ----
  function renderSalesCredit() {
    const box = document.getElementById('salesSubContainer');
    const credits = state.sales.filter(s => s.status !== 'voided' && (s.paymentStatus === 'credit' || (s.payments && s.payments.length > 1) || (Number(s.balanceDue) || 0) > 0));
    const pending = credits.filter(s => (Number(s.balanceDue) || 0) > 0);
    const totalDue = pending.reduce((s, x) => s + (Number(x.balanceDue) || 0), 0);

    box.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card highlight">
          <div class="kpi-label">Total por cobrar</div>
          <div class="kpi-value text-warning">${fmt(totalDue)}</div>
          <div class="kpi-note">${pending.length} cuenta${pending.length === 1 ? '' : 's'} pendiente${pending.length === 1 ? '' : 's'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Cobrado en créditos</div>
          <div class="kpi-value text-success">${fmt(credits.reduce((s, x) => s + (Number(x.paidAmount) || 0), 0))}</div>
          <div class="kpi-note">${credits.length} venta${credits.length === 1 ? '' : 's'} a crédito</div>
        </div>
      </div>

      ${credits.length === 0 ? `<div class="empty-state"><div class="fw-800">No hay ventas por cobrar</div><div class="small">Al confirmar una venta en el carrito puedes elegir "Por cobrar / Crédito" para registrar abonos.</div></div>` :
        credits.map(s => {
          const due = Number(s.balanceDue) || 0;
          return `
            <div class="credit-card ${due <= 0 ? 'paid' : ''}">
              <div class="row-between">
                <div>
                  <span class="fw-800">${esc(s.customer || 'Cliente')}</span>
                  <span class="xs text-muted"> · #${esc(s.folio)}</span>
                </div>
                <span class="${due > 0 ? 'badge-credit' : 'badge-paid'}">${due > 0 ? 'Pendiente' : 'Pagada'}</span>
              </div>
              <div class="small text-muted">${s.items.map(it => esc(it.qty + 'x ' + it.model)).join(', ')}</div>
              <div class="row-between small">
                <span>Total: <b>${fmt(s.total)}</b> · Abonado: <b class="text-success">${fmt(s.paidAmount)}</b></span>
                <span class="fw-800 ${due > 0 ? 'text-warning' : 'text-success'}">${due > 0 ? 'Saldo: ' + fmt(due) : 'Saldado'}</span>
              </div>
              ${s.dueDate ? `<div class="xs text-muted">Vencimiento: ${esc(s.dueDate)}</div>` : ''}
              <div class="inv-actions">
                ${due > 0 ? `<button class="btn btn-accent btn-xs" data-pay-credit="${esc(s.id)}" type="button">Registrar abono</button>` : ''}
                ${due > 0 ? `<button class="btn btn-whatsapp btn-xs" data-wa-credit="${esc(s.id)}" type="button">WhatsApp</button>` : ''}
                <button class="btn btn-xs" data-view-credit="${esc(s.id)}" type="button">Boleta</button>
              </div>
            </div>
          `;
        }).join('')}
    `;

    box.querySelectorAll('[data-pay-credit]').forEach(b => b.addEventListener('click', () => {
      const s = state.sales.find(x => x.id === b.dataset.payCredit);
      if (s) openCreditPaymentModal(s);
    }));
    box.querySelectorAll('[data-wa-credit]').forEach(b => b.addEventListener('click', () => {
      const s = state.sales.find(x => x.id === b.dataset.waCredit);
      if (s) shareTextWhatsApp(buildReceiptText(s));
    }));
    box.querySelectorAll('[data-view-credit]').forEach(b => b.addEventListener('click', () => {
      const s = state.sales.find(x => x.id === b.dataset.viewCredit);
      if (s) openReceiptModal(s);
    }));
  }

  function openCreditPaymentModal(sale) {
    const due = Number(sale.balanceDue) || 0;
    const html = `
      <div class="live-summary-box" style="grid-template-columns:1fr;">
        <div class="sum-line"><span class="text-muted">Cliente</span><b>${esc(sale.customer || 'Cliente')}</b></div>
        <div class="sum-line"><span class="text-muted">Total venta #${esc(sale.folio)}</span><b>${fmt(sale.total)}</b></div>
        <div class="sum-line"><span class="text-muted">Abonado hasta ahora</span><b class="text-success">${fmt(sale.paidAmount)}</b></div>
        <div class="sum-line total"><span>Saldo pendiente</span><span class="text-warning">${fmt(due)}</span></div>
      </div>
      <form id="creditPayForm" class="form-grid">
        <div class="form-group">
          <label class="form-label">Monto a abonar *</label>
          <input name="amount" class="form-input" type="number" min="1" max="${due}" required value="${due}" />
        </div>
        <div class="form-group">
          <label class="form-label">Método de pago</label>
          <select name="method" class="form-select">
            ${['Débito / Transf.', 'Efectivo', 'Crédito', 'Mercado Pago', 'Otro'].map(m => `<option value="${m}">${m}</option>`).join('')}
          </select>
        </div>
        <div class="form-group full">
          <label class="form-label">Nota (opcional)</label>
          <input name="note" class="form-input" placeholder="Ej: Transferencia BancoEstado" />
        </div>
        <div class="form-group full">
          <button class="btn btn-accent btn-block" type="submit">Guardar abono</button>
        </div>
      </form>
      ${(sale.payments && sale.payments.length > 0) ? `
        <div class="divider"></div>
        <div class="xs text-muted fw-800">HISTORIAL DE ABONOS</div>
        ${sale.payments.map(py => `<div class="sum-line xs"><span>${formatDateTime(py.dateIso)} · ${esc(py.method)}</span><b>${fmt(py.amount)}</b></div>`).join('')}
      ` : ''}
    `;
    openModal('Registrar Abono #' + sale.folio, html, (body) => {
      body.querySelector('#creditPayForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const amt = Math.min(due, Math.max(1, Math.round(Number(fd.get('amount')) || 0)));
        const method = String(fd.get('method') || 'Efectivo');
        const note = String(fd.get('note') || '').trim();
        if (!Array.isArray(sale.payments)) sale.payments = [];
        sale.payments.push({ id: S.uid('pay'), dateIso: new Date().toISOString(), amount: amt, method, note });
        sale.paidAmount = (Number(sale.paidAmount) || 0) + amt;
        sale.balanceDue = Math.max(0, (Number(sale.total) || 0) - sale.paidAmount);
        if (sale.balanceDue <= 0) sale.paymentStatus = 'paid';
        persist();
        closeModal();
        renderSalesTab();
        toast(sale.balanceDue <= 0 ? 'Venta saldada completamente' : 'Abono registrado · Saldo ' + fmt(sale.balanceDue));
      });
    });
  }

  // ---- Sales: Promociones Sub-view ----
  function renderSalesPromos() {
    const box = document.getElementById('salesSubContainer');
    const promoLabel = pr => {
      if (pr.type === 'percent') return pr.value + '% DCTO';
      if (pr.type === 'fixed') return '-' + fmt(pr.value);
      return '2x1';
    };

    box.innerHTML = `
      <div class="section-header">
        <div>
          <h3 class="section-title">Promociones y Códigos</h3>
          <div class="section-sub">Crea campañas y aplícalas directo al carrito</div>
        </div>
        <button id="newPromoBtn" class="btn btn-accent btn-sm" type="button">+ Nueva Promo</button>
      </div>
      ${state.promotions.length === 0 ? `<div class="empty-state">Aún no hay promociones creadas.</div>` : state.promotions.map(pr => `
        <div class="promo-card ${pr.active ? '' : 'inactive'}">
          <div class="row-between">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <span class="promo-code">${esc(pr.code)}</span>
              <span class="cat-badge ${pr.scope === 'all' ? 'cat-otros' : catBadgeClass(pr.scope)}">${pr.scope === 'all' ? 'Todo' : catLabel(pr.scope)}</span>
              <span class="stock-pill ${pr.active ? 'stock-ok' : 'stock-none'}">${pr.active ? 'Activa' : 'Pausada'}</span>
            </div>
            <div class="fw-800 text-accent">${promoLabel(pr)}</div>
          </div>
          <div class="fw-800">${esc(pr.name)}</div>
          <div class="small text-muted">${esc(pr.description || '')} ${pr.minAmount > 0 ? ' · Mín. ' + fmt(pr.minAmount) : ''} ${pr.minQty > 1 ? ' · Mín. ' + pr.minQty + ' u.' : ''}</div>
          <div class="inv-actions">
            ${pr.active ? `<button class="btn btn-accent btn-xs" data-apply-promo="${esc(pr.id)}" type="button">Usar en Venta</button>` : ''}
            <button class="btn btn-xs" data-toggle-promo="${esc(pr.id)}" type="button">${pr.active ? 'Pausar' : 'Activar'}</button>
            <button class="btn btn-xs" data-edit-promo="${esc(pr.id)}" type="button">Editar</button>
            <button class="btn btn-danger btn-xs" data-del-promo="${esc(pr.id)}" type="button">Eliminar</button>
          </div>
        </div>
      `).join('')}
    `;

    box.querySelector('#newPromoBtn').addEventListener('click', () => openPromoFormModal(null));
    box.querySelectorAll('[data-apply-promo]').forEach(b => b.addEventListener('click', () => {
      const pr = state.promotions.find(x => x.id === b.dataset.applyPromo);
      if (!pr) return;
      ui.selectedPromoId = pr.id;
      ui.promoCodeInput = pr.code;
      toast('Promo "' + pr.code + '" lista para el carrito');
      ui.salesSub = 'pos';
      renderSalesTab();
      updateHeaderAndBadges();
    }));
    box.querySelectorAll('[data-toggle-promo]').forEach(b => b.addEventListener('click', () => {
      const pr = state.promotions.find(x => x.id === b.dataset.togglePromo);
      if (!pr) return;
      pr.active = !pr.active;
      persist();
      renderSalesTab();
      toast(pr.active ? 'Promoción activada' : 'Promoción pausada');
    }));
    box.querySelectorAll('[data-edit-promo]').forEach(b => b.addEventListener('click', () => {
      const pr = state.promotions.find(x => x.id === b.dataset.editPromo);
      if (pr) openPromoFormModal(pr);
    }));
    box.querySelectorAll('[data-del-promo]').forEach(b => b.addEventListener('click', () => {
      state.promotions = state.promotions.filter(x => x.id !== b.dataset.delPromo);
      if (ui.selectedPromoId === b.dataset.delPromo) ui.selectedPromoId = '';
      persist();
      renderSalesTab();
      toast('Promoción eliminada');
    }));
  }

  function openPromoFormModal(promo) {
    const isEdit = Boolean(promo);
    const p = promo || { name: '', code: '', type: 'percent', value: 10, scope: 'all', minAmount: 0, minQty: 1, active: true, description: '' };
    const html = `
      <form id="promoForm" class="form-grid">
        <div class="form-group full">
          <label class="form-label">Nombre de la promoción *</label>
          <input name="name" class="form-input" required placeholder="Ej: Cyber Sneakers 15%" value="${esc(p.name)}" />
        </div>
        <div class="form-group">
          <label class="form-label">Código *</label>
          <input name="code" class="form-input" required placeholder="Ej: CYBER15" style="text-transform:uppercase;" value="${esc(p.code)}" />
        </div>
        <div class="form-group">
          <label class="form-label">Aplica a</label>
          <select name="scope" class="form-select">
            <option value="all" ${p.scope === 'all' ? 'selected' : ''}>Todos los productos</option>
            <option value="zapatillas" ${p.scope === 'zapatillas' ? 'selected' : ''}>Solo Zapatillas</option>
            <option value="ropa" ${p.scope === 'ropa' ? 'selected' : ''}>Solo Ropa (Poleras/Shorts)</option>
            <option value="otros" ${p.scope === 'otros' ? 'selected' : ''}>Solo Accesorios / Otros</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Tipo de promo</label>
          <select name="type" id="promoTypeSel" class="form-select">
            <option value="percent" ${p.type === 'percent' ? 'selected' : ''}>Porcentaje (%)</option>
            <option value="fixed" ${p.type === 'fixed' ? 'selected' : ''}>Monto fijo ($)</option>
            <option value="bogo" ${p.type === 'bogo' ? 'selected' : ''}>2x1 (lleva 2, paga 1)</option>
          </select>
        </div>
        <div class="form-group" id="promoValGroup">
          <label class="form-label">Valor descuento</label>
          <input name="value" class="form-input" type="number" min="0" step="any" value="${p.value}" />
        </div>
        <div class="form-group">
          <label class="form-label">Compra mínima ($)</label>
          <input name="minAmount" class="form-input" type="number" min="0" value="${p.minAmount || 0}" />
        </div>
        <div class="form-group">
          <label class="form-label">Unidades mínimas</label>
          <input name="minQty" class="form-input" type="number" min="1" value="${p.minQty || 1}" />
        </div>
        <div class="form-group full">
          <label class="form-label">Descripción</label>
          <input name="description" class="form-input" placeholder="Detalle corto de la promoción" value="${esc(p.description || '')}" />
        </div>
        <div class="form-group full">
          <button class="btn btn-accent btn-block" type="submit">${isEdit ? 'Guardar cambios' : 'Crear Promoción'}</button>
        </div>
      </form>
    `;
    openModal(isEdit ? 'Editar Promoción' : 'Nueva Promoción', html, (body) => {
      const typeSel = body.querySelector('#promoTypeSel');
      const valGrp = body.querySelector('#promoValGroup');
      const syncValVis = () => { valGrp.style.opacity = typeSel.value === 'bogo' ? '0.4' : '1'; };
      syncValVis();
      typeSel.addEventListener('change', syncValVis);

      body.querySelector('#promoForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const obj = {
          id: isEdit ? promo.id : S.uid('promo'),
          name: String(fd.get('name') || '').trim(),
          code: String(fd.get('code') || '').trim().toUpperCase(),
          scope: String(fd.get('scope') || 'all'),
          type: String(fd.get('type') || 'percent'),
          value: Math.max(0, Number(fd.get('value')) || 0),
          minAmount: Math.max(0, Number(fd.get('minAmount')) || 0),
          minQty: Math.max(1, Number(fd.get('minQty')) || 1),
          description: String(fd.get('description') || '').trim(),
          active: isEdit ? promo.active : true,
          createdAt: isEdit ? promo.createdAt : new Date().toISOString()
        };
        if (!obj.name || !obj.code) { toast('Completa nombre y código'); return; }
        if (isEdit) {
          const idx = state.promotions.findIndex(x => x.id === promo.id);
          if (idx >= 0) state.promotions[idx] = obj;
        } else {
          state.promotions.unshift(obj);
        }
        persist();
        closeModal();
        renderSalesTab();
        toast(isEdit ? 'Promoción actualizada' : 'Promoción creada');
      });
    });
  }

  // ---- Sales: Historial Sub-view ----
  function renderSalesHistory() {
    const box = document.getElementById('salesSubContainer');
    const recent = state.sales.slice(0, 60);
    box.innerHTML = `
      <div class="section-header">
        <div>
          <h3 class="section-title">Historial de Ventas</h3>
          <div class="section-sub">Últimas ${recent.length} transacciones registradas</div>
        </div>
      </div>
      ${recent.length === 0 ? `<div class="empty-state">No hay ventas registradas todavía.</div>` : recent.map(s => `
        <div class="sale-hist-card ${s.status === 'voided' ? 'voided' : ''}">
          <div class="row-between">
            <div>
              <span class="fw-800">#${esc(s.folio)}</span>
              <span class="xs text-muted"> · ${formatDateTime(s.dateIso)}</span>
              ${s.status === 'voided' ? `<span class="stock-pill stock-none" style="margin-left:4px;">Anulada</span>` : ((Number(s.balanceDue) || 0) > 0 ? `<span class="badge-credit" style="margin-left:4px;">Por cobrar ${fmt(s.balanceDue)}</span>` : '')}
            </div>
            <div class="fw-800 text-accent" style="font-size:0.96rem;">${fmt(s.total)}</div>
          </div>
          <div class="small text-muted">
            ${s.items.map(it => esc(it.qty + 'x ' + it.model)).join(', ')}
          </div>
          <div class="row-between xs text-muted" style="flex-wrap:wrap;gap:4px;">
            <span>${esc(s.paymentMethod)}${s.customer ? ' · ' + esc(s.customer) : ''} · ${esc(s.sellerName)}</span>
            ${s.totalDiscount > 0 ? `<span class="text-warning">Desc: -${fmt(s.totalDiscount)}</span>` : ''}
            ${isAdmin() ? `<span class="${s.netProfit >= 0 ? 'text-success' : 'text-danger'} fw-800">Gan: ${fmt(s.netProfit)}</span>` : ''}
          </div>
          <div class="inv-actions">
            <button class="btn btn-whatsapp btn-xs" data-wa-sale="${esc(s.id)}" type="button">WhatsApp</button>
            <button class="btn btn-xs" data-view-sale="${esc(s.id)}" type="button">Boleta / PDF</button>
            ${(isAdmin() && s.status !== 'voided') ? `<button class="btn btn-danger btn-xs" data-void-sale="${esc(s.id)}" type="button">Anular venta</button>` : ''}
          </div>
        </div>
      `).join('')}
    `;

    box.querySelectorAll('[data-wa-sale]').forEach(b => b.addEventListener('click', () => {
      const s = state.sales.find(x => x.id === b.dataset.waSale);
      if (s) shareTextWhatsApp(buildReceiptText(s));
    }));
    box.querySelectorAll('[data-view-sale]').forEach(b => b.addEventListener('click', () => {
      const s = state.sales.find(x => x.id === b.dataset.viewSale);
      if (s) openReceiptModal(s);
    }));
    box.querySelectorAll('[data-void-sale]').forEach(b => b.addEventListener('click', () => {
      const s = state.sales.find(x => x.id === b.dataset.voidSale);
      if (!s) return;
      openModal('Anular Venta #' + s.folio, `
        <div class="small text-muted">Esta acción marcará la venta como anulada y devolverá las unidades al stock del inventario.</div>
        <div class="form-group">
          <label class="form-label">Motivo (opcional)</label>
          <input id="voidReasonInput" class="form-input" placeholder="Ej: Error de cobro / Devolución" />
        </div>
        <div class="row-between">
          <button class="btn" id="cancelVoidBtn" type="button">Cancelar</button>
          <button class="btn btn-danger" id="confirmVoidBtn" type="button">Confirmar anulación</button>
        </div>
      `, (body) => {
        body.querySelector('#cancelVoidBtn').addEventListener('click', closeModal);
        body.querySelector('#confirmVoidBtn').addEventListener('click', () => {
          s.status = 'voided';
          s.voidReason = (body.querySelector('#voidReasonInput').value || '').trim();
          s.items.forEach(it => {
            const p = state.products.find(x => x.id === it.productId);
            if (p) p.stock = (Number(p.stock) || 0) + it.qty;
          });
          persist();
          closeModal();
          renderSalesTab();
          toast('Venta #' + s.folio + ' anulada y stock restaurado');
        });
      });
    }));
  }

  // ==========================================================
  // TAB 2: INVENTARIO
  // ==========================================================
  function renderInventoryTab() {
    const el = document.getElementById('tab-inventory');
    const totalUnits = state.products.reduce((s, p) => s + (Number(p.stock) || 0), 0);
    const invCost = state.products.reduce((s, p) => s + productTotalCost(p) * (Number(p.stock) || 0), 0);
    const invPot = state.products.reduce((s, p) => s + (Number(p.salePrice) || 0) * (Number(p.stock) || 0), 0);
    const lowTh = Number(state.settings.lowStockThreshold) || 3;
    const lowCount = state.products.filter(p => (Number(p.stock) || 0) <= lowTh).length;

    el.innerHTML = `
      <div class="section-header">
        <div>
          <h2 class="section-title">Inventario (${state.products.length})</h2>
          <div class="section-sub">${totalUnits} unidades en stock${lowCount > 0 ? ' · <span class="text-warning fw-800">' + lowCount + ' bajo stock</span>' : ''}</div>
        </div>
        <div class="row-wrap">
          <button id="exportInvCsvBtn" class="btn btn-sm" type="button">CSV</button>
          <button id="addProductBtn" class="btn btn-accent btn-sm" type="button">+ Producto</button>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Capital en costo</div>
          <div class="kpi-value sm">${fmt(invCost)}</div>
          <div class="kpi-note">valor + com + otros + envío</div>
        </div>
        <div class="kpi-card highlight">
          <div class="kpi-label">Venta potencial</div>
          <div class="kpi-value sm">${fmt(invPot)}</div>
          <div class="kpi-note">Ganancia est.: ${fmt(invPot - invCost)}</div>
        </div>
      </div>

      <div class="search-wrap">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input id="invSearchInput" class="search-input" type="search" placeholder="Buscar modelo, talla, color, SKU..." value="${esc(ui.invSearch)}" />
      </div>

      <div class="chips-row">
        ${[
          ['all', 'Todos'],
          ['zapatillas', 'Zapatillas'],
          ['ropa', 'Toda Ropa'],
          ['polera', 'Poleras'],
          ['short', 'Shorts'],
          ['otros', 'Otros'],
          ['low', 'Stock bajo']
        ].map(([k, lbl]) => `<button class="chip ${ui.invFilter === k ? 'active' : ''}" data-ifilt="${k}" type="button">${lbl}</button>`).join('')}
      </div>

      <div id="invList" style="display:flex;flex-direction:column;gap:9px;"></div>
    `;

    el.querySelector('#addProductBtn').addEventListener('click', () => openProductFormModal(null, 'zapatillas'));
    el.querySelector('#exportInvCsvBtn').addEventListener('click', exportInventoryCsv);
    el.querySelector('#invSearchInput').addEventListener('input', (e) => {
      ui.invSearch = e.target.value;
      renderInventoryList();
    });
    el.querySelectorAll('[data-ifilt]').forEach(btn => btn.addEventListener('click', () => {
      ui.invFilter = btn.dataset.ifilt;
      el.querySelectorAll('[data-ifilt]').forEach(b => b.classList.toggle('active', b === btn));
      renderInventoryList();
    }));

    renderInventoryList();
  }

  function renderInventoryList() {
    const wrap = document.getElementById('invList');
    if (!wrap) return;
    const q = ui.invSearch.trim().toLowerCase();
    const lowTh = Number(state.settings.lowStockThreshold) || 3;

    const list = state.products.filter(p => {
      if (ui.invFilter === 'zapatillas' && p.category !== 'zapatillas') return false;
      if (ui.invFilter === 'ropa' && p.category !== 'ropa') return false;
      if (ui.invFilter === 'polera' && String(p.subType).toLowerCase() !== 'polera') return false;
      if (ui.invFilter === 'short' && String(p.subType).toLowerCase() !== 'short') return false;
      if (ui.invFilter === 'otros' && p.category !== 'otros') return false;
      if (ui.invFilter === 'low' && (Number(p.stock) || 0) > lowTh) return false;
      if (!q) return true;
      return [p.model, p.brand, p.sku, p.size, p.color, p.subType, p.notes].join(' ').toLowerCase().includes(q);
    });

    if (list.length === 0) {
      wrap.innerHTML = `<div class="empty-state"><div class="fw-800">Sin productos en esta vista</div><div class="small">Agrega zapatillas, poleras, shorts o accesorios con "+ Producto".</div></div>`;
      return;
    }

    wrap.innerHTML = list.map(p => {
      const stk = Number(p.stock) || 0;
      const stkCls = stk <= 0 ? 'stock-none' : (stk <= lowTh ? 'stock-low' : 'stock-ok');
      const totCost = productTotalCost(p);
      const profit = productProfit(p);
      const margin = p.salePrice > 0 ? (profit / p.salePrice) * 100 : 0;
      const comPct = productCommissionPct(p);

      return `
        <div class="inv-card">
          <div class="inv-row-top">
            <div style="display:flex;gap:10px;min-width:0;flex:1;">
              ${productThumbHtml(p, 'inv-thumb')}
              <div style="min-width:0;">
                <div class="row-wrap" style="margin-bottom:4px;">
                  <span class="cat-badge ${catBadgeClass(p.category)}">${esc(p.subType || catLabel(p.category))}</span>
                  <span class="stock-pill ${stkCls}">Stock: ${stk}</span>
                  ${p.sku ? `<span class="xs text-muted">${esc(p.sku)}</span>` : ''}
                </div>
                <div class="fw-800" style="font-size:0.94rem;">${esc(p.model)}</div>
                <div class="prod-meta" style="margin-top:3px;">
                  ${p.size ? `<span class="meta-tag">Talla: ${esc(p.size)}</span>` : ''}
                  ${p.color ? `<span class="meta-tag"><span class="color-dot" style="background:${S.colorHex(p.color)}"></span>${esc(p.color)}</span>` : ''}
                  ${p.brand ? `<span class="meta-tag">${esc(p.brand)}</span>` : ''}
                </div>
              </div>
            </div>
            <div style="text-align:right;flex-shrink:0;">
              <div class="xs text-muted">Valor venta</div>
              <div class="fw-800 text-accent" style="font-size:1.05rem;">${fmt(p.salePrice)}</div>
            </div>
          </div>

          <div class="inv-stats-grid">
            <div class="inv-stat"><span class="inv-stat-label">Valor</span><span class="inv-stat-val">${fmt(p.costValue)}</span></div>
            <div class="inv-stat"><span class="inv-stat-label">Comisión (${comPct.toFixed(0)}%)</span><span class="inv-stat-val">${fmt(p.commissionAmount)}</span></div>
            <div class="inv-stat"><span class="inv-stat-label">Otros</span><span class="inv-stat-val">${fmt(p.otherCost)}</span></div>
            <div class="inv-stat"><span class="inv-stat-label">Envío</span><span class="inv-stat-val">${fmt(p.shippingCost)}</span></div>
          </div>

          <div class="inv-profit-bar">
            <span class="text-muted">Costo total: <b style="color:var(--text);">${fmt(totCost)}</b></span>
            <span class="${profit >= 0 ? 'text-success' : 'text-danger'} fw-800">Ganancia: ${fmt(profit)} (${pct(margin)})</span>
          </div>

          <div class="inv-actions">
            <button class="btn btn-xs" data-stk-dec="${esc(p.id)}" type="button">−1 Stk</button>
            <button class="btn btn-xs" data-stk-inc="${esc(p.id)}" type="button">+1 Stk</button>
            <button class="btn btn-xs" data-edit-prod="${esc(p.id)}" type="button">Editar</button>
            <button class="btn btn-xs" data-dup-prod="${esc(p.id)}" type="button">Duplicar talla</button>
            ${isAdmin() ? `<button class="btn btn-danger btn-xs" data-del-prod="${esc(p.id)}" type="button">Eliminar</button>` : ''}
          </div>
        </div>
      `;
    }).join('');

    wrap.querySelectorAll('[data-stk-dec]').forEach(b => b.addEventListener('click', () => {
      const p = state.products.find(x => x.id === b.dataset.stkDec);
      if (!p) return;
      p.stock = Math.max(0, (Number(p.stock) || 0) - 1);
      persist(); renderInventoryTab();
    }));
    wrap.querySelectorAll('[data-stk-inc]').forEach(b => b.addEventListener('click', () => {
      const p = state.products.find(x => x.id === b.dataset.stkInc);
      if (!p) return;
      p.stock = (Number(p.stock) || 0) + 1;
      persist(); renderInventoryTab();
    }));
    wrap.querySelectorAll('[data-edit-prod]').forEach(b => b.addEventListener('click', () => {
      const p = state.products.find(x => x.id === b.dataset.editProd);
      if (p) openProductFormModal(p);
    }));
    wrap.querySelectorAll('[data-dup-prod]').forEach(b => b.addEventListener('click', () => {
      const p = state.products.find(x => x.id === b.dataset.dupProd);
      if (!p) return;
      const clone = Object.assign({}, p, { id: null, sku: '', size: '' });
      openProductFormModal(clone, p.subType ? p.subType.toLowerCase() : p.category, true);
    }));
    wrap.querySelectorAll('[data-del-prod]').forEach(b => b.addEventListener('click', () => {
      const p = state.products.find(x => x.id === b.dataset.delProd);
      if (!p) return;
      openModal('Eliminar Producto', `
        <div class="small">¿Seguro que deseas eliminar <b>${esc(p.model)}</b> (Talla ${esc(p.size || '-')}) del inventario?</div>
        <div class="row-between">
          <button class="btn" id="cancelDelProd" type="button">Cancelar</button>
          <button class="btn btn-danger" id="confirmDelProd" type="button">Eliminar</button>
        </div>
      `, (body) => {
        body.querySelector('#cancelDelProd').addEventListener('click', closeModal);
        body.querySelector('#confirmDelProd').addEventListener('click', () => {
          state.products = state.products.filter(x => x.id !== p.id);
          ui.cart = ui.cart.filter(c => c.productId !== p.id);
          persist(); closeModal(); renderInventoryTab(); toast('Producto eliminado');
        });
      });
    }));
  }

  function openProductFormModal(product, defaultKind, isDuplicate) {
    const isEdit = Boolean(product && product.id && !isDuplicate);
    const kindInit = product
      ? (product.category === 'zapatillas' ? 'zapatilla' : (product.category === 'ropa' ? (String(product.subType).toLowerCase() === 'short' ? 'short' : 'polera') : 'otro'))
      : (defaultKind === 'zapatillas' ? 'zapatilla' : (defaultKind || 'zapatilla'));

    const p = product || {
      model: '', brand: '', sku: '', size: '', color: '',
      costValue: '', salePrice: '', commissionMode: 'percent', commissionInput: 8,
      otherCost: 0, shippingCost: 0, stock: 1, notes: ''
    };

    const html = `
      <form id="productForm" class="form-grid">
        <div class="form-group full">
          <label class="form-label">Tipo de producto *</label>
          <select id="pfKind" name="kind" class="form-select">
            <option value="zapatilla" ${kindInit === 'zapatilla' ? 'selected' : ''}>Zapatillas</option>
            <option value="polera" ${kindInit === 'polera' ? 'selected' : ''}>Polera (Ropa)</option>
            <option value="short" ${kindInit === 'short' ? 'selected' : ''}>Short (Ropa)</option>
            <option value="otro" ${kindInit === 'otro' ? 'selected' : ''}>Accesorio / Otro</option>
          </select>
        </div>

        <div class="form-group full">
          <label class="form-label" id="pfModelLabel">Modelo *</label>
          <input name="model" class="form-input" required placeholder="Ej: Nike Air Force 1 '07 / Polera Oversize" value="${esc(p.model || '')}" />
        </div>

        <div class="form-group" id="pfColorGroup">
          <label class="form-label" id="pfColorLabel">Color</label>
          <input name="color" list="colorSuggestions" class="form-input" placeholder="Ej: Negro, Blanco..." value="${esc(p.color || '')}" />
          <datalist id="colorSuggestions">
            <option value="Negro"></option><option value="Blanco"></option><option value="Gris"></option>
            <option value="Rojo"></option><option value="Azul"></option><option value="Verde Oliva"></option>
            <option value="Beige"></option><option value="Blanco/Negro"></option>
          </datalist>
        </div>

        <div class="form-group">
          <label class="form-label">Talla *</label>
          <input name="size" id="pfSize" list="sizeSuggestions" class="form-input" required placeholder="Ej: 42 / M / Única" value="${esc(p.size || '')}" />
          <datalist id="sizeSuggestions"></datalist>
        </div>

        <div class="form-group">
          <label class="form-label">Valor (costo compra) *</label>
          <input name="costValue" id="pfCostValue" class="form-input" type="number" min="0" step="any" required placeholder="0" value="${p.costValue === '' ? '' : p.costValue}" />
        </div>

        <div class="form-group">
          <label class="form-label">Valor venta *</label>
          <input name="salePrice" id="pfSalePrice" class="form-input" type="number" min="0" step="any" required placeholder="0" value="${p.salePrice === '' ? '' : p.salePrice}" />
        </div>

        <div class="form-group full">
          <label class="form-label">Comisión (porcentaje % o monto fijo $)</label>
          <div class="input-addon-row">
            <input name="commissionInput" id="pfComInput" class="form-input" type="number" min="0" step="any" placeholder="0" value="${p.commissionInput != null ? p.commissionInput : 0}" />
            <select name="commissionMode" id="pfComMode" class="form-select">
              <option value="percent" ${p.commissionMode === 'percent' ? 'selected' : ''}>%</option>
              <option value="amount" ${p.commissionMode === 'amount' ? 'selected' : ''}>$</option>
            </select>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Otros costos</label>
          <input name="otherCost" id="pfOther" class="form-input" type="number" min="0" step="any" placeholder="0" value="${p.otherCost != null ? p.otherCost : 0}" />
        </div>

        <div class="form-group">
          <label class="form-label">Envío</label>
          <input name="shippingCost" id="pfShip" class="form-input" type="number" min="0" step="any" placeholder="0" value="${p.shippingCost != null ? p.shippingCost : 0}" />
        </div>

        <div class="form-group">
          <label class="form-label">Stock disponible *</label>
          <input name="stock" class="form-input" type="number" min="0" step="1" required value="${p.stock != null ? p.stock : 1}" />
        </div>

        <div class="form-group">
          <label class="form-label">Marca (opcional)</label>
          <input name="brand" class="form-input" placeholder="Ej: Nike, Adidas" value="${esc(p.brand || '')}" />
        </div>

        <div class="form-group full">
          <label class="form-label">Foto del producto (opcional)</label>
          <div class="photo-picker-box">
            <div id="pfPhotoPreview" class="photo-preview">
              ${p.photoData ? `<img src="${p.photoData}" alt="Foto" />` : categorySvgIcon(kindInit === 'zapatilla' ? 'zapatillas' : (kindInit === 'otro' ? 'otros' : 'ropa'))}
            </div>
            <div class="row-wrap" style="flex:1;">
              <button id="pfPickPhotoBtn" class="btn btn-sm" type="button">Subir / Tomar foto</button>
              <button id="pfClearPhotoBtn" class="btn btn-ghost btn-xs ${p.photoData ? '' : 'hidden'}" type="button">Quitar</button>
            </div>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">SKU / Código de barras</label>
          <div class="input-addon-row">
            <input name="sku" id="pfSku" class="form-input" placeholder="Ej: AF1-42" value="${esc(p.sku || '')}" />
            <button id="pfGenSkuBtn" class="btn btn-xs" type="button" title="Generar código" style="padding:0 9px;">Gen</button>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Notas</label>
          <input name="notes" class="form-input" placeholder="Observaciones" value="${esc(p.notes || '')}" />
        </div>

        <div class="form-group full">
          <div class="live-summary-box">
            <div class="sum-line"><span class="text-muted xs">Comisión $</span><b id="pfLiveCom">$0</b></div>
            <div class="sum-line"><span class="text-muted xs">% Comisión</span><b id="pfLiveComPct">0.0%</b></div>
            <div class="sum-line"><span class="text-muted xs">Costo total</span><b id="pfLiveCost">$0</b></div>
            <div class="sum-line"><span class="text-muted xs">Ganancia</span><b id="pfLiveProfit" class="text-success">$0 (0%)</b></div>
          </div>
        </div>

        <div class="form-group full">
          <button class="btn btn-accent btn-block" type="submit">${isEdit ? 'Guardar cambios' : 'Agregar al inventario'}</button>
        </div>
      </form>
    `;

    openModal(isEdit ? 'Editar Producto' : (isDuplicate ? 'Duplicar con otra talla' : 'Agregar Producto'), html, (body) => {
      const kindSel = body.querySelector('#pfKind');
      const colorInp = body.querySelector('[name="color"]');
      const colorLbl = body.querySelector('#pfColorLabel');
      const modelLbl = body.querySelector('#pfModelLabel');
      const sizeDl = body.querySelector('#sizeSuggestions');

      const updateKindFields = () => {
        const k = kindSel.value;
        if (k === 'zapatilla') {
          modelLbl.textContent = 'Modelo de zapatilla *';
          colorLbl.textContent = 'Color (opcional)';
          colorInp.required = false;
          sizeDl.innerHTML = ['35','36','37','38','39','40','41','42','43','44','45','46'].map(s => `<option value="${s}"></option>`).join('');
        } else if (k === 'polera' || k === 'short') {
          modelLbl.textContent = (k === 'polera' ? 'Modelo / Nombre polera *' : 'Modelo / Nombre short *');
          colorLbl.textContent = 'Color *';
          colorInp.required = true;
          sizeDl.innerHTML = ['XS','S','M','L','XL','XXL'].map(s => `<option value="${s}"></option>`).join('');
        } else {
          modelLbl.textContent = 'Nombre / Modelo accesorio *';
          colorLbl.textContent = 'Color';
          colorInp.required = false;
          sizeDl.innerHTML = ['Única','S','M','L','XL'].map(s => `<option value="${s}"></option>`).join('');
        }
      };

      const updateLive = () => {
        const cv = Number(body.querySelector('#pfCostValue').value) || 0;
        const sp = Number(body.querySelector('#pfSalePrice').value) || 0;
        const ci = Number(body.querySelector('#pfComInput').value) || 0;
        const cm = body.querySelector('#pfComMode').value;
        const oth = Number(body.querySelector('#pfOther').value) || 0;
        const shp = Number(body.querySelector('#pfShip').value) || 0;
        const comAmt = S.calcCommissionAmount(sp, cm, ci);
        const totCost = cv + comAmt + oth + shp;
        const prof = sp - totCost;
        const marg = sp > 0 ? (prof / sp) * 100 : 0;
        const comPct = sp > 0 ? (comAmt / sp) * 100 : 0;
        body.querySelector('#pfLiveCom').textContent = fmt(comAmt);
        body.querySelector('#pfLiveComPct').textContent = pct(comPct);
        body.querySelector('#pfLiveCost').textContent = fmt(totCost);
        const pEl = body.querySelector('#pfLiveProfit');
        pEl.textContent = fmt(prof) + ' (' + pct(marg) + ')';
        pEl.className = prof >= 0 ? 'text-success' : 'text-danger';
      };

      kindSel.addEventListener('change', updateKindFields);
      ['#pfCostValue','#pfSalePrice','#pfComInput','#pfComMode','#pfOther','#pfShip'].forEach(sel => {
        body.querySelector(sel).addEventListener('input', updateLive);
        body.querySelector(sel).addEventListener('change', updateLive);
      });
      updateKindFields();
      updateLive();

      let currentPhotoData = p.photoData || '';
      const photoPreview = body.querySelector('#pfPhotoPreview');
      const clearPhotoBtn = body.querySelector('#pfClearPhotoBtn');
      body.querySelector('#pfPickPhotoBtn').addEventListener('click', () => {
        pendingPhotoCallback = (dataUrl) => {
          currentPhotoData = dataUrl;
          photoPreview.innerHTML = `<img src="${dataUrl}" alt="Foto" />`;
          clearPhotoBtn.classList.remove('hidden');
        };
        const inp = document.getElementById('hiddenPhotoInput');
        inp.value = '';
        inp.click();
      });
      clearPhotoBtn.addEventListener('click', () => {
        currentPhotoData = '';
        photoPreview.innerHTML = categorySvgIcon(kindSel.value === 'zapatilla' ? 'zapatillas' : (kindSel.value === 'otro' ? 'otros' : 'ropa'));
        clearPhotoBtn.classList.add('hidden');
      });
      body.querySelector('#pfGenSkuBtn').addEventListener('click', () => {
        const pref = kindSel.value === 'zapatilla' ? 'ZAP' : (kindSel.value === 'polera' ? 'POL' : (kindSel.value === 'short' ? 'SHO' : 'ACC'));
        const num = Math.floor(100000 + Math.random() * 900000);
        body.querySelector('#pfSku').value = pref + '-' + num;
      });

      body.querySelector('#productForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const k = String(fd.get('kind'));
        const category = k === 'zapatilla' ? 'zapatillas' : (k === 'polera' || k === 'short' ? 'ropa' : 'otros');
        const subType = k === 'zapatilla' ? 'Zapatilla' : (k === 'polera' ? 'Polera' : (k === 'short' ? 'Short' : 'Accesorio'));
        const salePrice = Math.max(0, Math.round(Number(fd.get('salePrice')) || 0));
        const commissionMode = String(fd.get('commissionMode') || 'percent');
        const commissionInput = Math.max(0, Number(fd.get('commissionInput')) || 0);
        const commissionAmount = S.calcCommissionAmount(salePrice, commissionMode, commissionInput);

        const obj = {
          id: isEdit ? product.id : S.uid('prod'),
          category,
          subType,
          model: String(fd.get('model') || '').trim(),
          brand: String(fd.get('brand') || '').trim(),
          sku: String(fd.get('sku') || '').trim(),
          size: String(fd.get('size') || '').trim(),
          color: String(fd.get('color') || '').trim() || (category === 'zapatillas' ? 'Sin especificar' : ''),
          costValue: Math.max(0, Math.round(Number(fd.get('costValue')) || 0)),
          salePrice,
          commissionMode,
          commissionInput,
          commissionAmount,
          otherCost: Math.max(0, Math.round(Number(fd.get('otherCost')) || 0)),
          shippingCost: Math.max(0, Math.round(Number(fd.get('shippingCost')) || 0)),
          stock: Math.max(0, Math.round(Number(fd.get('stock')) || 0)),
          notes: String(fd.get('notes') || '').trim(),
          photoData: currentPhotoData || '',
          createdAt: isEdit ? product.createdAt : new Date().toISOString()
        };

        if (isEdit) {
          const idx = state.products.findIndex(x => x.id === product.id);
          if (idx >= 0) state.products[idx] = obj;
        } else {
          state.products.unshift(obj);
        }
        persist();
        closeModal();
        renderInventoryTab();
        toast(isEdit ? 'Producto actualizado' : 'Producto agregado al inventario');
      });
    });
  }

  function exportInventoryCsv() {
    const headers = ['Categoría','Subtipo','Modelo','Marca','SKU','Talla','Color','Stock','Valor','Valor Venta','Comisión $','% Comisión','Otros','Envío','Costo Total','Ganancia Unit.'];
    const lines = [headers.map(S.csvCell).join(',')];
    state.products.forEach(p => {
      lines.push([
        catLabel(p.category), p.subType, p.model, p.brand, p.sku, p.size, p.color, p.stock,
        p.costValue, p.salePrice, p.commissionAmount, productCommissionPct(p).toFixed(1) + '%',
        p.otherCost, p.shippingCost, productTotalCost(p), productProfit(p)
      ].map(S.csvCell).join(','));
    });
    exportFile('inventario_' + localDateKey(new Date().toISOString()) + '.csv', lines.join('\r\n'), 'text/csv');
  }

  // ==========================================================
  // TAB 3: INFORMES
  // ==========================================================
  function getFilteredReportSales() {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return state.sales.filter(s => {
      if (s.status === 'voided') return false;
      const t = new Date(s.dateIso).getTime();
      if (ui.repPeriod === 'today') return t >= todayStart;
      if (ui.repPeriod === '7d') return t >= (todayStart - 6 * 86400000);
      if (ui.repPeriod === 'month') {
        const d = new Date(s.dateIso);
        return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
      }
      if (ui.repPeriod === 'custom') {
        if (ui.repFrom) {
          const fromT = new Date(ui.repFrom + 'T00:00:00').getTime();
          if (t < fromT) return false;
        }
        if (ui.repTo) {
          const toT = new Date(ui.repTo + 'T23:59:59').getTime();
          if (t > toT) return false;
        }
      }
      return true;
    });
  }

  function computeReportAggregates(salesList) {
    let totalRevenue = 0;
    let totalGross = 0;
    let totalDiscounts = 0;
    let totalCostValue = 0;
    let totalCommission = 0;
    let totalOther = 0;
    let totalShipping = 0;
    let totalUnits = 0;

    const dailyMap = {};
    const groupMaps = { type: {}, subType: {}, size: {}, color: {}, model: {} };

    function ensureBucket(map, key, extra) {
      if (!map[key]) {
        map[key] = Object.assign({
          label: key, qty: 0, revenue: 0, costValue: 0, commission: 0, other: 0, shipping: 0, totalCost: 0, profit: 0
        }, extra || {});
      }
      return map[key];
    }

    salesList.forEach(sale => {
      totalRevenue += sale.total;
      totalGross += sale.subtotal;
      totalDiscounts += sale.totalDiscount;
      totalCostValue += sale.totalCostValue;
      totalCommission += sale.totalCommission;
      totalOther += sale.totalOther;
      totalShipping += sale.totalShipping;

      const dayKey = localDateKey(sale.dateIso);
      const dayB = ensureBucket(dailyMap, dayKey, { salesCount: 0, shortLabel: formatDateShort(sale.dateIso) });
      dayB.salesCount += 1;
      dayB.revenue += sale.total;
      dayB.costValue += sale.totalCostValue;
      dayB.commission += sale.totalCommission;
      dayB.other += sale.totalOther;
      dayB.shipping += sale.totalShipping;
      dayB.totalCost += sale.totalCost;
      dayB.profit += sale.netProfit;

      // Allocate sale-level discount proportionally across items
      const sumLineAfterItem = sale.items.reduce((s, it) => s + it.lineTotal, 0) || 1;
      const saleLevelDisc = (Number(sale.promoDiscount) || 0) + (Number(sale.globalDiscountAmount) || 0);

      sale.items.forEach(it => {
        totalUnits += it.qty;
        dayB.qty += it.qty;
        const share = it.lineTotal / sumLineAfterItem;
        const netLineRev = Math.max(0, it.lineTotal - saleLevelDisc * share);
        const lVal = it.unitCostValue * it.qty;
        const lCom = it.unitCommission * it.qty;
        const lOth = it.unitOther * it.qty;
        const lShp = it.unitShipping * it.qty;
        const lCost = lVal + lCom + lOth + lShp;

        const addTo = (map, key, extra) => {
          const b = ensureBucket(map, key, extra);
          b.qty += it.qty;
          b.revenue += netLineRev;
          b.costValue += lVal;
          b.commission += lCom;
          b.other += lOth;
          b.shipping += lShp;
          b.totalCost += lCost;
          b.profit += (netLineRev - lCost);
        };

        addTo(groupMaps.type, catLabel(it.category));
        addTo(groupMaps.subType, it.subType || catLabel(it.category));
        addTo(groupMaps.size, it.size || 'Sin talla');
        const colName = it.color || 'Sin color';
        addTo(groupMaps.color, colName, { colorDot: S.colorHex(colName) });
        addTo(groupMaps.model, it.model || 'Sin modelo');
      });
    });

    const totalCost = totalCostValue + totalCommission + totalOther + totalShipping;
    const netProfit = totalRevenue - totalCost;
    const marginPct = totalRevenue > 0 ? (netProfit / totalRevenue) * 100 : 0;
    const avgCommissionPct = totalRevenue > 0 ? (totalCommission / totalRevenue) * 100 : 0;

    const finalize = (map) => Object.values(map)
      .map(b => Object.assign({}, b, {
        sharePct: totalRevenue > 0 ? (b.revenue / totalRevenue) * 100 : 0,
        commissionPct: b.revenue > 0 ? (b.commission / b.revenue) * 100 : 0,
        marginPct: b.revenue > 0 ? (b.profit / b.revenue) * 100 : 0
      }))
      .sort((a, b) => b.revenue - a.revenue);

    const dailyRows = Object.values(dailyMap)
      .map(b => Object.assign({}, b, {
        commissionPct: b.revenue > 0 ? (b.commission / b.revenue) * 100 : 0
      }))
      .sort((a, b) => a.label.localeCompare(b.label));

    return {
      salesCount: salesList.length,
      totalUnits, totalGross, totalDiscounts, totalRevenue,
      totalCostValue, totalCommission, totalOther, totalShipping,
      totalCost, netProfit, marginPct, avgCommissionPct,
      dailyRows,
      groups: {
        type: finalize(groupMaps.type),
        subType: finalize(groupMaps.subType),
        size: finalize(groupMaps.size),
        color: finalize(groupMaps.color),
        model: finalize(groupMaps.model)
      }
    };
  }

  function getFilteredExpenses() {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return (state.expenses || []).filter(ex => {
      const t = new Date(ex.dateIso).getTime();
      if (ui.repPeriod === 'today') return t >= todayStart;
      if (ui.repPeriod === '7d') return t >= (todayStart - 6 * 86400000);
      if (ui.repPeriod === 'month') {
        const d = new Date(ex.dateIso);
        return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
      }
      if (ui.repPeriod === 'custom') {
        if (ui.repFrom && t < new Date(ui.repFrom + 'T00:00:00').getTime()) return false;
        if (ui.repTo && t > new Date(ui.repTo + 'T23:59:59').getTime()) return false;
      }
      return true;
    });
  }

  function renderReportsTab() {
    const el = document.getElementById('tab-reports');
    const filtered = getFilteredReportSales();
    const filteredExpenses = getFilteredExpenses();
    const totalExpenses = filteredExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const totalReceivable = state.sales
      .filter(s => s.status !== 'voided' && (Number(s.balanceDue) || 0) > 0)
      .reduce((s, x) => s + (Number(x.balanceDue) || 0), 0);
    const agg = computeReportAggregates(filtered);
    agg.totalExpenses = totalExpenses;
    agg.realBalance = agg.netProfit - totalExpenses;
    agg.expensesList = filteredExpenses;

    const groupTitles = {
      type: 'Por Tipo de Producto (Zapatillas / Ropa / Otros)',
      size: 'Por Talla',
      color: 'Por Color',
      model: 'Por Modelo'
    };
    const activeRows = agg.groups[ui.repGroup] || [];

    el.innerHTML = `
      <div class="section-header">
        <div>
          <h2 class="section-title">Informes y Balance</h2>
          <div class="section-sub">${agg.salesCount} venta${agg.salesCount === 1 ? '' : 's'} · ${agg.totalUnits} unidad${agg.totalUnits === 1 ? '' : 'es'}</div>
        </div>
        <div class="row-wrap">
          <button id="exportRepCsvBtn" class="btn btn-sm" type="button">CSV</button>
          <button id="printRepBtn" class="btn btn-accent btn-sm" type="button">PDF</button>
        </div>
      </div>

      <div class="segmented">
        <button class="seg-btn ${ui.repSub === 'summary' ? 'active' : ''}" data-rsub="summary" type="button">Informes</button>
        <button class="seg-btn ${ui.repSub === 'expenses' ? 'active' : ''}" data-rsub="expenses" type="button">Gastos (${filteredExpenses.length})</button>
      </div>

      <div class="chips-row">
        ${[
          ['today', 'Hoy'],
          ['7d', 'Últimos 7 días'],
          ['month', 'Este mes'],
          ['all', 'Todo'],
          ['custom', 'Fechas']
        ].map(([k, lbl]) => `<button class="chip ${ui.repPeriod === k ? 'active' : ''}" data-rper="${k}" type="button">${lbl}</button>`).join('')}
      </div>

      ${ui.repPeriod === 'custom' ? `
        <div class="form-grid card" style="padding:10px;">
          <div class="form-group">
            <label class="form-label">Desde</label>
            <input id="repFromInp" class="form-input" type="date" value="${esc(ui.repFrom)}" />
          </div>
          <div class="form-group">
            <label class="form-label">Hasta</label>
            <input id="repToInp" class="form-input" type="date" value="${esc(ui.repTo)}" />
          </div>
        </div>
      ` : ''}

      <div class="kpi-grid">
        <div class="kpi-card highlight">
          <div class="kpi-label">Total Ventas</div>
          <div class="kpi-value">${fmt(agg.totalRevenue)}</div>
          <div class="kpi-note">Desc.: ${fmt(agg.totalDiscounts)} · Por cobrar: ${fmt(totalReceivable)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Costo Asociado</div>
          <div class="kpi-value">${fmt(agg.totalCost)}</div>
          <div class="kpi-note">Sobre ${agg.totalUnits} u. vendidas</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Comisiones</div>
          <div class="kpi-value text-warning">${pct(agg.avgCommissionPct)}</div>
          <div class="kpi-note">Total: ${fmt(agg.totalCommission)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Balance Neto Real</div>
          <div class="kpi-value ${agg.realBalance >= 0 ? 'text-success' : 'text-danger'}">${fmt(agg.realBalance)}</div>
          <div class="kpi-note">Util. ventas ${fmt(agg.netProfit)} − Gastos ${fmt(totalExpenses)}</div>
        </div>
      </div>

      ${ui.repSub === 'expenses' ? `
        <div class="section-header">
          <div>
            <h3 class="section-title">Gastos Operativos</h3>
            <div class="section-sub">Control de egresos tipo MiVentaPro</div>
          </div>
          <button id="addExpenseBtn" class="btn btn-accent btn-sm" type="button">+ Gasto</button>
        </div>
        ${filteredExpenses.length === 0 ? `<div class="empty-state"><div class="fw-800">Sin gastos en este período</div><div class="small">Registra arriendo, bolsas, publicidad, transporte u otros egresos para calcular tu balance real.</div></div>` :
          filteredExpenses.map(ex => `
            <div class="expense-row">
              <div style="min-width:0;">
                <div class="fw-800 small">${esc(ex.description || ex.category)}</div>
                <div class="xs text-muted">${esc(ex.category)} · ${formatDateShort(ex.dateIso)} · ${esc(ex.createdBy || 'Admin')}</div>
              </div>
              <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
                <span class="fw-800 text-danger">-${fmt(ex.amount)}</span>
                ${isAdmin() ? `<button class="btn btn-danger btn-xs" data-del-exp="${esc(ex.id)}" type="button">✕</button>` : ''}
              </div>
            </div>
          `).join('')}
      ` : `

      <!-- Cost Breakdown -->
      <div class="card">
        <div class="row-between">
          <h3 class="section-title">Desglose de Costo Asociado</h3>
          <span class="fw-800 small">${fmt(agg.totalCost)}</span>
        </div>
        ${C.renderCostStack(agg.totalCostValue, agg.totalCommission, agg.totalOther, agg.totalShipping, fmt)}
      </div>

      <!-- Daily Sales Chart + Table -->
      <div class="chart-box">
        <div class="row-between" style="margin-bottom:6px;">
          <h3 class="section-title">Ventas Diarias</h3>
          <span class="xs text-muted">${agg.dailyRows.length} día(s)</span>
        </div>
        ${C.renderDailyChart(agg.dailyRows, fmt)}
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Fecha</th>
              <th class="num">Ventas</th>
              <th class="num">Total</th>
              <th class="num">Costo Asoc.</th>
              <th class="num">Comisión</th>
              <th class="num">% Com.</th>
              <th class="num">Ganancia</th>
            </tr>
          </thead>
          <tbody>
            ${agg.dailyRows.length === 0 ? `<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:16px;">Sin ventas diarias en este rango</td></tr>` :
              agg.dailyRows.slice().reverse().map(d => `
                <tr>
                  <td><b>${esc(d.shortLabel)}</b></td>
                  <td class="num">${d.salesCount} (${d.qty}u)</td>
                  <td class="num"><b>${fmt(d.revenue)}</b></td>
                  <td class="num">${fmt(d.totalCost)}</td>
                  <td class="num">${fmt(d.commission)}</td>
                  <td class="num text-warning">${pct(d.commissionPct)}</td>
                  <td class="num ${d.profit >= 0 ? 'text-success' : 'text-danger'}"><b>${fmt(d.profit)}</b></td>
                </tr>
              `).join('')}
          </tbody>
          ${agg.dailyRows.length > 0 ? `
            <tfoot>
              <tr>
                <td>TOTAL</td>
                <td class="num">${agg.salesCount} (${agg.totalUnits}u)</td>
                <td class="num">${fmt(agg.totalRevenue)}</td>
                <td class="num">${fmt(agg.totalCost)}</td>
                <td class="num">${fmt(agg.totalCommission)}</td>
                <td class="num text-warning">${pct(agg.avgCommissionPct)}</td>
                <td class="num ${agg.netProfit >= 0 ? 'text-success' : 'text-danger'}">${fmt(agg.netProfit)}</td>
              </tr>
            </tfoot>
          ` : ''}
        </table>
      </div>

      <!-- Division Selector: Tipo / Talla / Color / Modelo -->
      <div class="card" style="display:flex;flex-direction:column;gap:10px;">
        <h3 class="section-title">Informe Dividido Por:</h3>
        <div class="segmented">
          <button class="seg-btn ${ui.repGroup === 'type' ? 'active' : ''}" data-rgrp="type" type="button">Tipo</button>
          <button class="seg-btn ${ui.repGroup === 'size' ? 'active' : ''}" data-rgrp="size" type="button">Talla</button>
          <button class="seg-btn ${ui.repGroup === 'color' ? 'active' : ''}" data-rgrp="color" type="button">Color</button>
          <button class="seg-btn ${ui.repGroup === 'model' ? 'active' : ''}" data-rgrp="model" type="button">Modelo</button>
        </div>
        <div class="small text-muted fw-800">${groupTitles[ui.repGroup]}</div>
        ${C.renderHorizontalBars(activeRows, fmt)}

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>${ui.repGroup === 'type' ? 'Tipo' : ui.repGroup === 'size' ? 'Talla' : ui.repGroup === 'color' ? 'Color' : 'Modelo'}</th>
                <th class="num">Unid.</th>
                <th class="num">Total Venta</th>
                <th class="num">Costo Asoc.</th>
                <th class="num">Comisión</th>
                <th class="num">% Com.</th>
                <th class="num">Ganancia</th>
              </tr>
            </thead>
            <tbody>
              ${activeRows.length === 0 ? `<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:14px;">Sin datos para mostrar</td></tr>` :
                activeRows.map(r => `
                  <tr>
                    <td>
                      <span style="display:inline-flex;align-items:center;gap:5px;font-weight:700;">
                        ${r.colorDot ? `<span class="color-dot" style="background:${r.colorDot}"></span>` : ''}
                        ${esc(r.label)}
                      </span>
                    </td>
                    <td class="num">${r.qty}</td>
                    <td class="num"><b>${fmt(r.revenue)}</b></td>
                    <td class="num">${fmt(r.totalCost)}</td>
                    <td class="num">${fmt(r.commission)}</td>
                    <td class="num text-warning">${pct(r.commissionPct)}</td>
                    <td class="num ${r.profit >= 0 ? 'text-success' : 'text-danger'}"><b>${fmt(r.profit)}</b></td>
                  </tr>
                `).join('')}
            </tbody>
          </table>
        </div>

        ${ui.repGroup === 'type' && agg.groups.subType.length > 0 ? `
          <div class="divider"></div>
          <div class="small text-muted fw-800">Detalle por subtipo (Poleras, Shorts, Zapatillas, Accesorios)</div>
          <div class="row-wrap">
            ${agg.groups.subType.map(st => `<span class="meta-tag">${esc(st.label)}: <b>${fmt(st.revenue)}</b> (${st.qty} u. · Com ${pct(st.commissionPct)})</span>`).join('')}
          </div>
        ` : ''}
      </div>
      `}
    `;

    el.querySelectorAll('[data-rsub]').forEach(btn => btn.addEventListener('click', () => {
      ui.repSub = btn.dataset.rsub;
      renderReportsTab();
    }));
    const addExpBtn = el.querySelector('#addExpenseBtn');
    if (addExpBtn) addExpBtn.addEventListener('click', openExpenseFormModal);
    el.querySelectorAll('[data-del-exp]').forEach(b => b.addEventListener('click', () => {
      state.expenses = (state.expenses || []).filter(x => x.id !== b.dataset.delExp);
      persist();
      renderReportsTab();
      toast('Gasto eliminado');
    }));

    el.querySelectorAll('[data-rper]').forEach(btn => btn.addEventListener('click', () => {
      ui.repPeriod = btn.dataset.rper;
      renderReportsTab();
    }));
    el.querySelectorAll('[data-rgrp]').forEach(btn => btn.addEventListener('click', () => {
      ui.repGroup = btn.dataset.rgrp;
      renderReportsTab();
    }));
    const fi = el.querySelector('#repFromInp');
    const ti = el.querySelector('#repToInp');
    if (fi) fi.addEventListener('change', () => { ui.repFrom = fi.value; renderReportsTab(); });
    if (ti) ti.addEventListener('change', () => { ui.repTo = ti.value; renderReportsTab(); });

    el.querySelector('#exportRepCsvBtn').addEventListener('click', () => exportReportCsv(agg));
    el.querySelector('#printRepBtn').addEventListener('click', () => printReportPdf(agg));
  }

  function openExpenseFormModal() {
    const html = `
      <form id="expenseForm" class="form-grid">
        <div class="form-group full">
          <label class="form-label">Categoría</label>
          <select name="category" class="form-select">
            <option>Packaging / Bolsas</option>
            <option>Publicidad / Redes</option>
            <option>Transporte / Insumos</option>
            <option>Arriendo / Servicios</option>
            <option>Comisiones plataforma</option>
            <option>Otros gastos</option>
          </select>
        </div>
        <div class="form-group full">
          <label class="form-label">Descripción *</label>
          <input name="description" class="form-input" required placeholder="Ej: Bolsas kraft x100 / Campaña Instagram" />
        </div>
        <div class="form-group">
          <label class="form-label">Monto *</label>
          <input name="amount" class="form-input" type="number" min="1" required placeholder="0" />
        </div>
        <div class="form-group">
          <label class="form-label">Fecha</label>
          <input name="date" class="form-input" type="date" value="${localDateKey(new Date().toISOString())}" />
        </div>
        <div class="form-group full">
          <button class="btn btn-accent btn-block" type="submit">Registrar gasto</button>
        </div>
      </form>
    `;
    openModal('Nuevo Gasto Operativo', html, (body) => {
      body.querySelector('#expenseForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const u = currentUser();
        const dStr = String(fd.get('date') || localDateKey(new Date().toISOString()));
        const ex = {
          id: S.uid('exp'),
          dateIso: new Date(dStr + 'T12:00:00').toISOString(),
          category: String(fd.get('category') || 'Otros gastos'),
          description: String(fd.get('description') || '').trim(),
          amount: Math.max(1, Math.round(Number(fd.get('amount')) || 0)),
          createdBy: u ? u.name : 'Admin'
        };
        if (!Array.isArray(state.expenses)) state.expenses = [];
        state.expenses.unshift(ex);
        persist();
        closeModal();
        renderReportsTab();
        toast('Gasto registrado');
      });
    });
  }

  function exportReportCsv(agg) {
    const lines = [];
    lines.push(['REPORTE DE VENTAS', state.settings.storeName, new Date().toLocaleDateString('es-CL')].map(S.csvCell).join(','));
    lines.push(['Total Ventas','Costo Asociado','Valor Productos','Comisiones','% Comisión','Otros','Envío','Ganancia Ventas','Gastos Operativos','Balance Neto Real','Margen %'].map(S.csvCell).join(','));
    lines.push([agg.totalRevenue, agg.totalCost, agg.totalCostValue, agg.totalCommission, pct(agg.avgCommissionPct), agg.totalOther, agg.totalShipping, agg.netProfit, agg.totalExpenses || 0, agg.realBalance != null ? agg.realBalance : agg.netProfit, pct(agg.marginPct)].map(S.csvCell).join(','));
    lines.push('');
    lines.push(['VENTAS DIARIAS'].map(S.csvCell).join(','));
    lines.push(['Fecha','Ventas','Unidades','Total Venta','Costo Asociado','Comisión','% Comisión','Ganancia'].map(S.csvCell).join(','));
    agg.dailyRows.forEach(d => lines.push([d.label, d.salesCount, d.qty, Math.round(d.revenue), Math.round(d.totalCost), Math.round(d.commission), pct(d.commissionPct), Math.round(d.profit)].map(S.csvCell).join(',')));

    const sections = [['TIPO PRODUCTO', agg.groups.type], ['TALLA', agg.groups.size], ['COLOR', agg.groups.color], ['MODELO', agg.groups.model]];
    sections.forEach(([title, rows]) => {
      lines.push('');
      lines.push([title].map(S.csvCell).join(','));
      lines.push(['Grupo','Unidades','Total Venta','Costo Asociado','Comisión','% Comisión','Ganancia'].map(S.csvCell).join(','));
      rows.forEach(r => lines.push([r.label, r.qty, Math.round(r.revenue), Math.round(r.totalCost), Math.round(r.commission), pct(r.commissionPct), Math.round(r.profit)].map(S.csvCell).join(',')));
    });
    if (agg.expensesList && agg.expensesList.length > 0) {
      lines.push('');
      lines.push(['GASTOS OPERATIVOS'].map(S.csvCell).join(','));
      lines.push(['Fecha','Categoría','Descripción','Monto'].map(S.csvCell).join(','));
      agg.expensesList.forEach(ex => lines.push([localDateKey(ex.dateIso), ex.category, ex.description, ex.amount].map(S.csvCell).join(',')));
    }
    exportFile('informe_ventas_' + localDateKey(new Date().toISOString()) + '.csv', lines.join('\r\n'), 'text/csv');
  }

  function printReportPdf(agg) {
    const tbl = (title, rows) => `
      <h3 style="margin:14px 0 6px;">${title}</h3>
      <table style="width:100%;border-collapse:collapse;font-size:12px;">
        <tr style="background:#f1f5f9;">
          <th style="text-align:left;padding:5px;border:1px solid #cbd5e1;">Grupo</th>
          <th style="text-align:right;padding:5px;border:1px solid #cbd5e1;">Unid.</th>
          <th style="text-align:right;padding:5px;border:1px solid #cbd5e1;">Venta</th>
          <th style="text-align:right;padding:5px;border:1px solid #cbd5e1;">Costo</th>
          <th style="text-align:right;padding:5px;border:1px solid #cbd5e1;">Comisión</th>
          <th style="text-align:right;padding:5px;border:1px solid #cbd5e1;">% Com.</th>
          <th style="text-align:right;padding:5px;border:1px solid #cbd5e1;">Ganancia</th>
        </tr>
        ${rows.map(r => `<tr>
          <td style="padding:5px;border:1px solid #e2e8f0;">${esc(r.label)}</td>
          <td style="text-align:right;padding:5px;border:1px solid #e2e8f0;">${r.qty}</td>
          <td style="text-align:right;padding:5px;border:1px solid #e2e8f0;">${fmt(r.revenue)}</td>
          <td style="text-align:right;padding:5px;border:1px solid #e2e8f0;">${fmt(r.totalCost)}</td>
          <td style="text-align:right;padding:5px;border:1px solid #e2e8f0;">${fmt(r.commission)}</td>
          <td style="text-align:right;padding:5px;border:1px solid #e2e8f0;">${pct(r.commissionPct)}</td>
          <td style="text-align:right;padding:5px;border:1px solid #e2e8f0;">${fmt(r.profit)}</td>
        </tr>`).join('')}
      </table>`;

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Informe ${esc(state.settings.storeName)}</title></head>
      <body style="font-family:Arial,sans-serif;padding:18px;color:#111;">
        <h2 style="margin:0;">Informe de Ventas — ${esc(state.settings.storeName)}</h2>
        <p style="color:#555;margin-top:4px;">Generado: ${new Date().toLocaleString('es-CL')} · ${agg.salesCount} ventas · ${agg.totalUnits} unidades</p>
        <p><b>Total Ventas:</b> ${fmt(agg.totalRevenue)} | <b>Costo Asociado:</b> ${fmt(agg.totalCost)} | <b>Comisiones:</b> ${fmt(agg.totalCommission)} (${pct(agg.avgCommissionPct)}) | <b>Util. Ventas:</b> ${fmt(agg.netProfit)} (${pct(agg.marginPct)}) | <b>Gastos Op.:</b> ${fmt(agg.totalExpenses || 0)} | <b>Balance Neto Real:</b> ${fmt(agg.realBalance != null ? agg.realBalance : agg.netProfit)}</p>
        ${tbl('Ventas Diarias', agg.dailyRows.map(d => Object.assign({}, d, { label: d.shortLabel })))}
        ${tbl('Por Tipo de Producto', agg.groups.type)}
        ${tbl('Por Talla', agg.groups.size)}
        ${tbl('Por Color', agg.groups.color)}
        ${tbl('Por Modelo', agg.groups.model)}
      </body></html>`;
    printHtmlDoc(html, 'Informe_' + localDateKey(new Date().toISOString()));
  }

  // ==========================================================
  // TAB 4: CUENTA, PERSONALIZACIÓN Y USUARIOS
  // ==========================================================
  function renderSettingsTab() {
    const el = document.getElementById('tab-settings');
    const u = currentUser();
    const st = state.settings;
    const accents = [
      ['orange', '#ff5a1f', 'Naranja'],
      ['blue', '#2563eb', 'Azul'],
      ['emerald', '#10b981', 'Esmeralda'],
      ['red', '#e11d48', 'Rojo'],
      ['violet', '#7c3aed', 'Violeta'],
      ['gold', '#d97706', 'Dorado']
    ];

    el.innerHTML = `
      <!-- 1. INICIAR / CERRAR SESIÓN -->
      <div class="card" style="display:flex;flex-direction:column;gap:10px;">
        <h3 class="section-title">Sesión de Usuario</h3>
        ${u ? `
          <div class="user-row">
            <div style="display:flex;align-items:center;gap:10px;min-width:0;">
              <div class="user-avatar-lg">${esc((u.name || u.username).charAt(0).toUpperCase())}</div>
              <div style="min-width:0;">
                <div class="fw-800" style="font-size:0.98rem;">${esc(u.name)}</div>
                <div class="small text-muted">@${esc(u.username)} · <span class="role-badge ${u.role === 'admin' ? 'role-admin' : 'role-seller'}">${u.role === 'admin' ? 'Administrador' : 'Vendedor'}</span></div>
              </div>
            </div>
          </div>
          <div class="row-wrap">
            <button id="changePassBtn" class="btn btn-sm" type="button">Cambiar clave</button>
            <button id="logoutBtn" class="btn btn-danger btn-sm" type="button">Cerrar sesión</button>
          </div>
        ` : `
          <div class="notice-banner info">
            <span>Acceso inicial de prueba: usuario <b>admin</b> / clave <b>1234</b></span>
          </div>
          <form id="loginForm" class="form-grid">
            <div class="form-group">
              <label class="form-label">Usuario</label>
              <input name="username" class="form-input" autocomplete="username" required placeholder="admin" />
            </div>
            <div class="form-group">
              <label class="form-label">Contraseña / PIN</label>
              <input name="password" type="password" class="form-input" autocomplete="current-password" required placeholder="••••" />
            </div>
            ${ui.loginError ? `<div class="form-group full xs text-danger fw-800">${esc(ui.loginError)}</div>` : ''}
            <div class="form-group full">
              <button class="btn btn-accent btn-block" type="submit">Iniciar sesión</button>
            </div>
          </form>
        `}
      </div>

      <!-- 2. PERSONALIZAR VISUALIZACIÓN -->
      <div class="card" style="display:flex;flex-direction:column;gap:11px;">
        <h3 class="section-title">Personalizar Visualización</h3>

        <div class="form-grid">
          <div class="form-group full">
            <label class="form-label">Nombre de la tienda</label>
            <input id="setStoreName" class="form-input" value="${esc(st.storeName)}" />
          </div>
          <div class="form-group full">
            <label class="form-label">Teléfono / WhatsApp (para comprobantes)</label>
            <input id="setStorePhone" class="form-input" placeholder="+56 9 1234 5678" value="${esc(st.storePhone || '')}" />
          </div>
          <div class="form-group full">
            <label class="form-label">Nota al pie del comprobante</label>
            <input id="setReceiptFooter" class="form-input" placeholder="Ej: Cambios dentro de 30 días" value="${esc(st.receiptFooter || '')}" />
          </div>
          <div class="form-group">
            <label class="form-label">Moneda</label>
            <select id="setCurrency" class="form-select">
              ${[
                ['CLP|$', 'CLP ($)'],
                ['USD|$', 'USD ($)'],
                ['MXN|$', 'MXN ($)'],
                ['ARS|$', 'ARS ($)'],
                ['PEN|S/', 'PEN (S/)'],
                ['EUR|€', 'EUR (€)']
              ].map(([val, lbl]) => `<option value="${val}" ${(st.currencyCode + '|' + st.currencySymbol) === val ? 'selected' : ''}>${lbl}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Alerta stock bajo (&lt;=)</label>
            <input id="setLowStock" class="form-input" type="number" min="0" value="${st.lowStockThreshold}" />
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Tema visual</label>
          <div class="segmented">
            <button class="seg-btn ${st.theme === 'dark' ? 'active' : ''}" data-theme-opt="dark" type="button">Oscuro</button>
            <button class="seg-btn ${st.theme === 'light' ? 'active' : ''}" data-theme-opt="light" type="button">Claro</button>
            <button class="seg-btn ${st.theme === 'contrast' ? 'active' : ''}" data-theme-opt="contrast" type="button">Alto contraste</button>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Color de acento</label>
          <div class="swatches-row">
            ${accents.map(([k, hex, lbl]) => `<button class="accent-swatch ${st.accent === k ? 'active' : ''}" data-accent-opt="${k}" style="background:${hex};" title="${lbl}" type="button" aria-label="${lbl}"></button>`).join('')}
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Tamaño de texto y tarjetas</label>
          <div class="segmented">
            <button class="seg-btn ${st.density === 'compact' ? 'active' : ''}" data-dens-opt="compact" type="button">Compacta</button>
            <button class="seg-btn ${st.density === 'normal' ? 'active' : ''}" data-dens-opt="normal" type="button">Normal</button>
            <button class="seg-btn ${st.density === 'large' ? 'active' : ''}" data-dens-opt="large" type="button">Grande</button>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Vista de productos en Ventas</label>
          <div class="segmented">
            <button class="seg-btn ${st.productView === 'grid' ? 'active' : ''}" data-view-opt="grid" type="button">Cuadrícula</button>
            <button class="seg-btn ${st.productView === 'list' ? 'active' : ''}" data-view-opt="list" type="button">Lista</button>
          </div>
        </div>

        <div>
          <div class="toggle-row">
            <div>
              <div class="fw-800 small">Mostrar costos internos en Ventas</div>
              <div class="xs text-muted">Solo visible para Administrador</div>
            </div>
            <label class="switch"><input id="togShowCosts" type="checkbox" ${st.showCostsInSales ? 'checked' : ''} /><span class="switch-slider"></span></label>
          </div>
          <div class="toggle-row">
            <div>
              <div class="fw-800 small">Exigir iniciar sesión al abrir la app</div>
              <div class="xs text-muted">Protege el acceso al iniciar</div>
            </div>
            <label class="switch"><input id="togReqLogin" type="checkbox" ${st.requireLoginOnStart ? 'checked' : ''} /><span class="switch-slider"></span></label>
          </div>
        </div>
      </div>

      <!-- 3. AGREGAR O QUITAR USUARIOS -->
      <div class="card" style="display:flex;flex-direction:column;gap:9px;">
        <div class="section-header">
          <div>
            <h3 class="section-title">Usuarios (${state.users.length})</h3>
            <div class="section-sub">${isAdmin() ? 'Administra accesos y roles' : 'Inicia sesión como Administrador para editar'}</div>
          </div>
          ${isAdmin() ? `<button id="addUserBtn" class="btn btn-accent btn-sm" type="button">+ Usuario</button>` : ''}
        </div>
        ${state.users.map(usr => `
          <div class="user-row">
            <div style="display:flex;align-items:center;gap:9px;min-width:0;">
              <div class="user-avatar-sm" style="width:32px;height:32px;font-size:0.85rem;">${esc((usr.name || usr.username).charAt(0).toUpperCase())}</div>
              <div style="min-width:0;">
                <div class="fw-800 small" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(usr.name)} ${u && u.id === usr.id ? '<span class="xs text-accent">(tú)</span>' : ''}</div>
                <div class="xs text-muted">@${esc(usr.username)} · <span class="role-badge ${usr.role === 'admin' ? 'role-admin' : 'role-seller'}">${usr.role === 'admin' ? 'Admin' : 'Vendedor'}</span></div>
              </div>
            </div>
            ${isAdmin() ? `
              <div class="row-wrap" style="gap:4px;">
                <button class="btn btn-xs" data-edit-usr="${esc(usr.id)}" type="button">Editar</button>
                <button class="btn btn-danger btn-xs" data-del-usr="${esc(usr.id)}" type="button">Quitar</button>
              </div>
            ` : ''}
          </div>
        `).join('')}
      </div>

      <!-- 4. RESPALDO Y DATOS -->
      <div class="card" style="display:flex;flex-direction:column;gap:9px;">
        <h3 class="section-title">Respaldo y Datos</h3>
        <div class="row-wrap">
          <button id="backupExportBtn" class="btn btn-sm" type="button">Exportar respaldo JSON</button>
          <button id="backupImportBtn" class="btn btn-sm" type="button">Importar respaldo</button>
        </div>
        ${isAdmin() ? `
          <div class="divider"></div>
          <div class="row-wrap">
            <button id="resetDemoBtn" class="btn btn-sm" type="button">Cargar datos de ejemplo</button>
            <button id="clearDataBtn" class="btn btn-danger btn-sm" type="button">Limpiar ventas e inventario</button>
          </div>
        ` : ''}
        <div class="xs text-muted">KicksLab Tienda v2.0 (ref. MiVentaPro) · Datos guardados localmente en el dispositivo (funciona 100% sin internet).</div>
      </div>
    `;

    // Auth listeners
    const loginForm = el.querySelector('#loginForm');
    if (loginForm) {
      loginForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const uname = String(fd.get('username') || '').trim().toLowerCase();
        const pass = String(fd.get('password') || '');
        const found = state.users.find(x => x.username.toLowerCase() === uname);
        if (!found || found.passwordHash !== S.hashPassword(pass)) {
          ui.loginError = 'Usuario o contraseña incorrectos.';
          renderSettingsTab();
          return;
        }
        ui.loginError = '';
        ui.lockedOut = false;
        state.currentUserId = found.id;
        persist();
        renderSettingsTab();
        toast('Bienvenido, ' + found.name);
      });
    }
    const logoutBtn = el.querySelector('#logoutBtn');
    if (logoutBtn) logoutBtn.addEventListener('click', () => {
      state.currentUserId = null;
      ui.loginError = '';
      if (state.settings.requireLoginOnStart) ui.lockedOut = true;
      persist();
      renderSettingsTab();
      toast('Sesión cerrada');
    });
    const cpBtn = el.querySelector('#changePassBtn');
    if (cpBtn) cpBtn.addEventListener('click', () => {
      openModal('Cambiar Contraseña', `
        <form id="cpForm" class="form-grid">
          <div class="form-group full">
            <label class="form-label">Nueva contraseña / PIN *</label>
            <input name="p1" type="password" class="form-input" required minlength="3" />
          </div>
          <div class="form-group full">
            <label class="form-label">Confirmar contraseña *</label>
            <input name="p2" type="password" class="form-input" required minlength="3" />
          </div>
          <div class="form-group full">
            <button class="btn btn-accent btn-block" type="submit">Actualizar</button>
          </div>
        </form>
      `, (body) => {
        body.querySelector('#cpForm').addEventListener('submit', (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const p1 = String(fd.get('p1'));
          const p2 = String(fd.get('p2'));
          if (p1 !== p2) { toast('Las contraseñas no coinciden'); return; }
          u.passwordHash = S.hashPassword(p1);
          persist(); closeModal(); toast('Contraseña actualizada');
        });
      });
    });

    // Display settings listeners
    el.querySelector('#setStoreName').addEventListener('change', (e) => {
      state.settings.storeName = e.target.value.trim() || 'KicksLab Tienda';
      persist();
      toast('Nombre actualizado');
    });
    el.querySelector('#setStorePhone').addEventListener('change', (e) => {
      state.settings.storePhone = e.target.value.trim();
      persist();
      toast('Teléfono actualizado');
    });
    el.querySelector('#setReceiptFooter').addEventListener('change', (e) => {
      state.settings.receiptFooter = e.target.value.trim();
      persist();
      toast('Pie de comprobante actualizado');
    });
    el.querySelector('#setCurrency').addEventListener('change', (e) => {
      const parts = e.target.value.split('|');
      state.settings.currencyCode = parts[0];
      state.settings.currencySymbol = parts[1];
      persist();
      toast('Moneda actualizada');
    });
    el.querySelector('#setLowStock').addEventListener('change', (e) => {
      state.settings.lowStockThreshold = Math.max(0, Number(e.target.value) || 0);
      persist();
    });
    el.querySelectorAll('[data-theme-opt]').forEach(b => b.addEventListener('click', () => {
      state.settings.theme = b.dataset.themeOpt;
      applyTheme(); persist(); renderSettingsTab();
    }));
    el.querySelectorAll('[data-accent-opt]').forEach(b => b.addEventListener('click', () => {
      state.settings.accent = b.dataset.accentOpt;
      applyTheme(); persist(); renderSettingsTab();
    }));
    el.querySelectorAll('[data-dens-opt]').forEach(b => b.addEventListener('click', () => {
      state.settings.density = b.dataset.densOpt;
      applyTheme(); persist(); renderSettingsTab();
    }));
    el.querySelectorAll('[data-view-opt]').forEach(b => b.addEventListener('click', () => {
      state.settings.productView = b.dataset.viewOpt;
      persist(); renderSettingsTab();
    }));
    el.querySelector('#togShowCosts').addEventListener('change', (e) => {
      state.settings.showCostsInSales = e.target.checked;
      persist();
    });
    el.querySelector('#togReqLogin').addEventListener('change', (e) => {
      state.settings.requireLoginOnStart = e.target.checked;
      persist();
    });

    // User management listeners
    const addUsr = el.querySelector('#addUserBtn');
    if (addUsr) addUsr.addEventListener('click', () => openUserFormModal(null));
    el.querySelectorAll('[data-edit-usr]').forEach(b => b.addEventListener('click', () => {
      const usr = state.users.find(x => x.id === b.dataset.editUsr);
      if (usr) openUserFormModal(usr);
    }));
    el.querySelectorAll('[data-del-usr]').forEach(b => b.addEventListener('click', () => {
      const usr = state.users.find(x => x.id === b.dataset.delUsr);
      if (!usr) return;
      const adminCount = state.users.filter(x => x.role === 'admin').length;
      if (usr.role === 'admin' && adminCount <= 1) {
        toast('No puedes quitar el último Administrador');
        return;
      }
      if (u && u.id === usr.id) {
        toast('No puedes eliminar el usuario con sesión activa');
        return;
      }
      state.users = state.users.filter(x => x.id !== usr.id);
      persist(); renderSettingsTab(); toast('Usuario eliminado');
    }));

    // Backup & Reset listeners
    el.querySelector('#backupExportBtn').addEventListener('click', () => {
      exportFile('respaldo_tienda_' + localDateKey(new Date().toISOString()) + '.json', JSON.stringify(state, null, 2), 'application/json');
    });
    el.querySelector('#backupImportBtn').addEventListener('click', () => {
      const fi = document.getElementById('hiddenFileInput');
      fi.value = '';
      fi.click();
    });
    const resetDemo = el.querySelector('#resetDemoBtn');
    if (resetDemo) resetDemo.addEventListener('click', () => {
      openModal('Restablecer Datos de Ejemplo', `
        <div class="small">Se cargará el catálogo de ejemplo, promociones, ventas de prueba y usuarios iniciales (<b>admin / 1234</b>).</div>
        <div class="row-between">
          <button class="btn" id="cRst" type="button">Cancelar</button>
          <button class="btn btn-accent" id="okRst" type="button">Restablecer</button>
        </div>
      `, (body) => {
        body.querySelector('#cRst').addEventListener('click', closeModal);
        body.querySelector('#okRst').addEventListener('click', () => {
          state = S.createSeedState();
          ui.cart = []; ui.lockedOut = false;
          applyTheme(); persist(); closeModal(); renderSettingsTab();
          toast('Datos de ejemplo restaurados');
        });
      });
    });
    const clearBtn = el.querySelector('#clearDataBtn');
    if (clearBtn) clearBtn.addEventListener('click', () => {
      openModal('Limpiar Ventas e Inventario', `
        <div class="small">Se borrarán todos los productos, ventas y promociones para empezar tu tienda desde cero. Se conservan los usuarios y la personalización.</div>
        <div class="row-between">
          <button class="btn" id="cClr" type="button">Cancelar</button>
          <button class="btn btn-danger" id="okClr" type="button">Limpiar todo</button>
        </div>
      `, (body) => {
        body.querySelector('#cClr').addEventListener('click', closeModal);
        body.querySelector('#okClr').addEventListener('click', () => {
          state.products = []; state.sales = []; state.promotions = []; state.expenses = []; state.nextFolio = 1;
          ui.cart = [];
          persist(); closeModal(); renderSettingsTab();
          toast('Tienda vaciada lista para comenzar');
        });
      });
    });
  }

  function openUserFormModal(usr) {
    const isEdit = Boolean(usr);
    const uObj = usr || { name: '', username: '', role: 'seller' };
    const html = `
      <form id="userForm" class="form-grid">
        <div class="form-group full">
          <label class="form-label">Nombre completo *</label>
          <input name="name" class="form-input" required placeholder="Ej: Sofía Morales" value="${esc(uObj.name)}" />
        </div>
        <div class="form-group">
          <label class="form-label">Usuario (login) *</label>
          <input name="username" class="form-input" required placeholder="sofia" value="${esc(uObj.username)}" ${isEdit ? 'readonly style="opacity:0.7"' : ''} />
        </div>
        <div class="form-group">
          <label class="form-label">Rol</label>
          <select name="role" class="form-select">
            <option value="seller" ${uObj.role === 'seller' ? 'selected' : ''}>Vendedor</option>
            <option value="admin" ${uObj.role === 'admin' ? 'selected' : ''}>Administrador</option>
          </select>
        </div>
        <div class="form-group full">
          <label class="form-label">${isEdit ? 'Nueva contraseña (dejar vacío para mantener)' : 'Contraseña / PIN *'}</label>
          <input name="password" type="password" class="form-input" ${isEdit ? '' : 'required'} minlength="3" placeholder="Mínimo 3 caracteres" />
        </div>
        <div class="form-group full">
          <button class="btn btn-accent btn-block" type="submit">${isEdit ? 'Guardar cambios' : 'Agregar usuario'}</button>
        </div>
      </form>
    `;
    openModal(isEdit ? 'Editar Usuario' : 'Nuevo Usuario', html, (body) => {
      body.querySelector('#userForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const name = String(fd.get('name') || '').trim();
        const username = String(fd.get('username') || '').trim().toLowerCase().replace(/\s+/g, '');
        const role = String(fd.get('role') || 'seller');
        const password = String(fd.get('password') || '');
        if (!name || !username) { toast('Completa nombre y usuario'); return; }
        if (isEdit) {
          const adminCount = state.users.filter(x => x.role === 'admin').length;
          if (usr.role === 'admin' && role !== 'admin' && adminCount <= 1) {
            toast('Debe existir al menos un Administrador');
            return;
          }
          usr.name = name;
          usr.role = role;
          if (password) usr.passwordHash = S.hashPassword(password);
        } else {
          if (state.users.some(x => x.username.toLowerCase() === username)) {
            toast('Ese nombre de usuario ya existe');
            return;
          }
          state.users.push({
            id: S.uid('usr'),
            name,
            username,
            passwordHash: S.hashPassword(password),
            role,
            createdAt: new Date().toISOString()
          });
        }
        persist(); closeModal(); renderSettingsTab();
        toast(isEdit ? 'Usuario actualizado' : 'Usuario agregado');
      });
    });
  }

  // ---------- Global Events & Init ----------
  function init() {
    applyTheme();

    // Bottom navigation tabs
    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.getElementById('headerUserBtn').addEventListener('click', () => switchTab('settings'));
    document.getElementById('fcOpenBtn').addEventListener('click', openCartModal);
    document.getElementById('modalCloseBtn').addEventListener('click', closeModal);
    document.getElementById('modalOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'modalOverlay') closeModal();
    });

    // File import listener (JSON backup)
    document.getElementById('hiddenFileInput').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (!parsed || !Array.isArray(parsed.products) || !Array.isArray(parsed.sales) || !Array.isArray(parsed.users)) {
            toast('Archivo de respaldo no válido');
            return;
          }
          state = parsed;
          ui.cart = [];
          applyTheme();
          persist();
          renderActiveTab();
          toast('Respaldo importado con éxito');
        } catch (err) {
          toast('Error al leer el archivo JSON');
        }
      };
      reader.readAsText(file);
    });

    // Product photo capture/upload listener
    document.getElementById('hiddenPhotoInput').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file || !pendingPhotoCallback) return;
      const cb = pendingPhotoCallback;
      pendingPhotoCallback = null;
      compressPhotoFile(file, cb);
    });

    if (ui.lockedOut) {
      ui.tab = 'settings';
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
      document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === 'settings'));
      document.getElementById('tab-settings').classList.add('active');
    }

    renderActiveTab();
    updateHeaderAndBadges();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
