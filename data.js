/* Data Store, Persistence, Hashing, Formatting & Seed Data — KicksLab Tienda */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'kickslab_tienda_state_v1';

  // Pure JS deterministic SHA-256 (works offline on file:// without crypto.subtle)
  function sha256Hex(ascii) {
    function rightRotate(value, amount) {
      return (value >>> amount) | (value << (32 - amount));
    }
    const maxWord = Math.pow(2, 32);
    const lengthProperty = 'length';
    let i, j, result = '';
    const words = [];
    const utf8 = unescape(encodeURIComponent(String(ascii)));
    const bitLength = utf8[lengthProperty] * 8;
    const hash = [];
    const k = [];
    let primeCounter = 0;
    const isComposite = {};
    for (let candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (Math.pow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (Math.pow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    let msg = utf8 + '\x80';
    while (msg[lengthProperty] % 64 - 56) msg += '\x00';
    for (i = 0; i < msg[lengthProperty]; i++) {
      j = msg.charCodeAt(i);
      words[i >> 2] |= j << ((3 - i) % 4) * 8;
    }
    words[words[lengthProperty]] = (bitLength / maxWord) | 0;
    words[words[lengthProperty]] = bitLength;
    for (j = 0; j < words[lengthProperty];) {
      const w = words.slice(j, j += 16);
      const oldHash = hash.slice(0);
      for (i = 0; i < 64; i++) {
        const w15 = w[i - 15], w2 = w[i - 2];
        const a = hash[0], e = hash[4];
        const temp1 = hash[7]
          + (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25))
          + ((e & hash[5]) ^ ((~e) & hash[6]))
          + k[i]
          + (w[i] = (i < 16) ? w[i] : (
            w[i - 16]
            + (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3))
            + w[i - 7]
            + (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))
          ) | 0);
        const temp2 = (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22))
          + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash.unshift((temp1 + temp2) | 0);
        hash.pop();
        hash[4] = (hash[4] + temp1) | 0;
      }
      for (i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    for (i = 0; i < 8; i++) {
      for (j = 3; j + 1; j--) {
        const b = (hash[i] >> (j * 8)) & 255;
        result += ((b < 16) ? '0' : '') + b.toString(16);
      }
    }
    return result;
  }

  function hashPassword(password) {
    return sha256Hex('kickslab_salt_v1::' + String(password));
  }

  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function daysAgoIso(days, hour, minute) {
    const d = new Date();
    d.setDate(d.getDate() - days);
    d.setHours(hour != null ? hour : 14, minute != null ? minute : 30, 0, 0);
    return d.toISOString();
  }

  function calcCommissionAmount(salePrice, mode, inputVal) {
    const sp = Number(salePrice) || 0;
    const inp = Number(inputVal) || 0;
    if (mode === 'percent') return Math.round((sp * inp) / 100);
    return Math.round(inp);
  }

  function createSeedState() {
    const adminId = 'usr_admin_1';
    const sellerId = 'usr_seller_1';

    const products = [
      {
        id: 'p_af1_42',
        category: 'zapatillas',
        subType: 'Zapatilla',
        model: "Nike Air Force 1 '07",
        brand: 'Nike',
        sku: 'AF1-07-42',
        size: '42',
        color: 'Blanco',
        costValue: 58000,
        salePrice: 109990,
        commissionMode: 'percent',
        commissionInput: 8,
        commissionAmount: calcCommissionAmount(109990, 'percent', 8),
        otherCost: 2500,
        shippingCost: 4990,
        stock: 5,
        notes: 'Caja original incluida',
        createdAt: daysAgoIso(25, 10, 0)
      },
      {
        id: 'p_af1_41',
        category: 'zapatillas',
        subType: 'Zapatilla',
        model: "Nike Air Force 1 '07",
        brand: 'Nike',
        sku: 'AF1-07-41',
        size: '41',
        color: 'Blanco',
        costValue: 58000,
        salePrice: 109990,
        commissionMode: 'percent',
        commissionInput: 8,
        commissionAmount: calcCommissionAmount(109990, 'percent', 8),
        otherCost: 2500,
        shippingCost: 4990,
        stock: 2,
        notes: 'Stock bajo',
        createdAt: daysAgoIso(25, 10, 10)
      },
      {
        id: 'p_samba_40',
        category: 'zapatillas',
        subType: 'Zapatilla',
        model: 'Adidas Samba OG',
        brand: 'Adidas',
        sku: 'SMB-OG-40',
        size: '40',
        color: 'Negro',
        costValue: 54000,
        salePrice: 99990,
        commissionMode: 'amount',
        commissionInput: 7500,
        commissionAmount: 7500,
        otherCost: 2000,
        shippingCost: 4500,
        stock: 4,
        notes: 'Alta rotación',
        createdAt: daysAgoIso(22, 11, 20)
      },
      {
        id: 'p_dunk_39',
        category: 'zapatillas',
        subType: 'Zapatilla',
        model: 'Nike Dunk Low Panda',
        brand: 'Nike',
        sku: 'DNK-PND-39',
        size: '39',
        color: 'Blanco/Negro',
        costValue: 62000,
        salePrice: 119990,
        commissionMode: 'percent',
        commissionInput: 10,
        commissionAmount: calcCommissionAmount(119990, 'percent', 10),
        otherCost: 3000,
        shippingCost: 4990,
        stock: 3,
        notes: 'Edición clásica',
        createdAt: daysAgoIso(18, 12, 0)
      },
      {
        id: 'p_nb550_43',
        category: 'zapatillas',
        subType: 'Zapatilla',
        model: 'New Balance 550',
        brand: 'New Balance',
        sku: 'NB-550-43',
        size: '43',
        color: 'Gris',
        costValue: 59000,
        salePrice: 104990,
        commissionMode: 'percent',
        commissionInput: 7,
        commissionAmount: calcCommissionAmount(104990, 'percent', 7),
        otherCost: 2500,
        shippingCost: 4990,
        stock: 2,
        notes: 'Muy buscada',
        createdAt: daysAgoIso(15, 16, 0)
      },
      {
        id: 'p_pol_neg_l',
        category: 'ropa',
        subType: 'Polera',
        model: 'Polera Oversize Heavyweight',
        brand: 'KicksLab',
        sku: 'POL-OV-NG-L',
        size: 'L',
        color: 'Negro',
        costValue: 9500,
        salePrice: 24990,
        commissionMode: 'percent',
        commissionInput: 10,
        commissionAmount: calcCommissionAmount(24990, 'percent', 10),
        otherCost: 1200,
        shippingCost: 2990,
        stock: 9,
        notes: 'Algodón 260g',
        createdAt: daysAgoIso(20, 13, 0)
      },
      {
        id: 'p_pol_bla_m',
        category: 'ropa',
        subType: 'Polera',
        model: 'Polera Oversize Heavyweight',
        brand: 'KicksLab',
        sku: 'POL-OV-BL-M',
        size: 'M',
        color: 'Blanco',
        costValue: 9500,
        salePrice: 24990,
        commissionMode: 'percent',
        commissionInput: 10,
        commissionAmount: calcCommissionAmount(24990, 'percent', 10),
        otherCost: 1200,
        shippingCost: 2990,
        stock: 6,
        notes: 'Algodón 260g',
        createdAt: daysAgoIso(20, 13, 5)
      },
      {
        id: 'p_pol_gri_s',
        category: 'ropa',
        subType: 'Polera',
        model: 'Polera Graphic Street',
        brand: 'UrbanCo',
        sku: 'POL-GS-GR-S',
        size: 'S',
        color: 'Gris',
        costValue: 11000,
        salePrice: 27990,
        commissionMode: 'amount',
        commissionInput: 2800,
        commissionAmount: 2800,
        otherCost: 1000,
        shippingCost: 2990,
        stock: 4,
        notes: 'Estampado espalda',
        createdAt: daysAgoIso(14, 15, 0)
      },
      {
        id: 'p_sho_neg_m',
        category: 'ropa',
        subType: 'Short',
        model: 'Short Cargo Nylon',
        brand: 'UrbanCo',
        sku: 'SHO-CN-NG-M',
        size: 'M',
        color: 'Negro',
        costValue: 12500,
        salePrice: 29990,
        commissionMode: 'percent',
        commissionInput: 9,
        commissionAmount: calcCommissionAmount(29990, 'percent', 9),
        otherCost: 1200,
        shippingCost: 2990,
        stock: 7,
        notes: 'Repelente al agua',
        createdAt: daysAgoIso(12, 11, 0)
      },
      {
        id: 'p_sho_oli_l',
        category: 'ropa',
        subType: 'Short',
        model: 'Short Cargo Nylon',
        brand: 'UrbanCo',
        sku: 'SHO-CN-OL-L',
        size: 'L',
        color: 'Verde Oliva',
        costValue: 12500,
        salePrice: 29990,
        commissionMode: 'percent',
        commissionInput: 9,
        commissionAmount: calcCommissionAmount(29990, 'percent', 9),
        otherCost: 1200,
        shippingCost: 2990,
        stock: 2,
        notes: 'Últimas unidades',
        createdAt: daysAgoIso(12, 11, 10)
      },
      {
        id: 'p_acc_calc',
        category: 'otros',
        subType: 'Accesorio',
        model: 'Calcetines Crew Pack x3',
        brand: 'Nike',
        sku: 'ACC-CRW-3P',
        size: 'Única',
        color: 'Blanco',
        costValue: 4500,
        salePrice: 12990,
        commissionMode: 'percent',
        commissionInput: 6,
        commissionAmount: calcCommissionAmount(12990, 'percent', 6),
        otherCost: 500,
        shippingCost: 1990,
        stock: 14,
        notes: 'Pack 3 pares',
        createdAt: daysAgoIso(10, 9, 30)
      },
      {
        id: 'p_acc_kit',
        category: 'otros',
        subType: 'Accesorio',
        model: 'Kit Limpieza Sneakers',
        brand: 'CleanKicks',
        sku: 'ACC-KIT-01',
        size: 'Única',
        color: 'Transparente',
        costValue: 6800,
        salePrice: 16990,
        commissionMode: 'amount',
        commissionInput: 1500,
        commissionAmount: 1500,
        otherCost: 800,
        shippingCost: 2490,
        stock: 8,
        notes: 'Espuma + cepillo + paño',
        createdAt: daysAgoIso(10, 9, 40)
      },
      {
        id: 'p_acc_gor',
        category: 'otros',
        subType: 'Accesorio',
        model: 'Gorra Trucker Classic',
        brand: 'KicksLab',
        sku: 'ACC-GOR-NG',
        size: 'Única',
        color: 'Negro',
        costValue: 5900,
        salePrice: 15990,
        commissionMode: 'percent',
        commissionInput: 8,
        commissionAmount: calcCommissionAmount(15990, 'percent', 8),
        otherCost: 600,
        shippingCost: 2490,
        stock: 6,
        notes: 'Ajustable',
        createdAt: daysAgoIso(9, 14, 0)
      }
    ];
    // Ensure clean rounded commission on gorra
    products[products.length - 1].commissionAmount = calcCommissionAmount(15990, 'percent', 8);

    const promotions = [
      {
        id: 'promo_verano10',
        name: '10% en Ropa Streetwear',
        code: 'ROPA10',
        type: 'percent',
        value: 10,
        scope: 'ropa',
        minAmount: 0,
        minQty: 1,
        active: true,
        description: '10% de descuento en poleras y shorts',
        createdAt: daysAgoIso(15, 10, 0)
      },
      {
        id: 'promo_envio',
        name: 'Bono Envío Gratis',
        code: 'ENVIOFREE',
        type: 'fixed',
        value: 4990,
        scope: 'all',
        minAmount: 90000,
        minQty: 1,
        active: true,
        description: 'Descuento fijo sobre compras desde $90.000',
        createdAt: daysAgoIso(10, 12, 0)
      },
      {
        id: 'promo_2zap',
        name: 'Combo 2da Zapatilla 15%',
        code: 'KICKS15',
        type: 'percent',
        value: 15,
        scope: 'zapatillas',
        minAmount: 0,
        minQty: 2,
        active: true,
        description: '15% al llevar 2 o más pares de zapatillas',
        createdAt: daysAgoIso(8, 15, 0)
      }
    ];

    function makeSeedSale(folio, daysAgo, hr, min, lines, seller, payment, customer, promo) {
      const items = lines.map(l => {
        const p = products.find(x => x.id === l.productId);
        const lineSub = p.salePrice * l.qty;
        const itemDisc = l.itemDisc || 0;
        return {
          productId: p.id,
          category: p.category,
          subType: p.subType,
          model: p.model,
          size: p.size,
          color: p.color,
          qty: l.qty,
          unitPrice: p.salePrice,
          unitCostValue: p.costValue,
          unitCommission: p.commissionAmount,
          unitOther: p.otherCost,
          unitShipping: p.shippingCost,
          itemDiscountAmount: itemDisc,
          itemDiscountLabel: itemDisc > 0 ? 'Desc. ítem' : '',
          lineSubtotal: lineSub,
          lineTotal: Math.max(0, lineSub - itemDisc)
        };
      });
      const subtotal = items.reduce((s, it) => s + it.lineSubtotal, 0);
      const itemDiscSum = items.reduce((s, it) => s + it.itemDiscountAmount, 0);
      const promoDiscount = promo ? promo.discount : 0;
      const totalDiscount = itemDiscSum + promoDiscount;
      const total = Math.max(0, subtotal - totalDiscount);
      const totalCostValue = items.reduce((s, it) => s + it.unitCostValue * it.qty, 0);
      const totalCommission = items.reduce((s, it) => s + it.unitCommission * it.qty, 0);
      const totalOther = items.reduce((s, it) => s + it.unitOther * it.qty, 0);
      const totalShipping = items.reduce((s, it) => s + it.unitShipping * it.qty, 0);
      const totalCost = totalCostValue + totalCommission + totalOther + totalShipping;
      const netProfit = total - totalCost;
      const commissionPct = total > 0 ? (totalCommission / total) * 100 : 0;
      return {
        id: 'sale_' + folio,
        folio: folio,
        dateIso: daysAgoIso(daysAgo, hr, min),
        sellerId: seller.id,
        sellerName: seller.name,
        customer: customer || '',
        paymentMethod: payment,
        items: items,
        promoId: promo ? promo.id : null,
        promoName: promo ? promo.name : '',
        promoCode: promo ? promo.code : '',
        promoDiscount: promoDiscount,
        globalDiscountType: 'amount',
        globalDiscountValue: 0,
        globalDiscountAmount: 0,
        subtotal: subtotal,
        totalDiscount: totalDiscount,
        total: total,
        totalCostValue: totalCostValue,
        totalCommission: totalCommission,
        totalOther: totalOther,
        totalShipping: totalShipping,
        totalCost: totalCost,
        netProfit: netProfit,
        commissionPct: commissionPct,
        status: 'completed',
        voidReason: ''
      };
    }

    const adminRef = { id: adminId, name: 'Administrador' };
    const sellerRef = { id: sellerId, name: 'Matías Vega' };

    const sales = [
      makeSeedSale('000101', 6, 12, 15, [{ productId: 'p_af1_42', qty: 1 }, { productId: 'p_acc_calc', qty: 1 }], adminRef, 'Débito / Transf.', 'Camila Soto', null),
      makeSeedSale('000102', 5, 17, 40, [{ productId: 'p_pol_neg_l', qty: 2 }, { productId: 'p_sho_neg_m', qty: 1 }], sellerRef, 'Crédito', 'Diego Morales', { id: 'promo_verano10', name: '10% en Ropa Streetwear', code: 'ROPA10', discount: 7997 }),
      makeSeedSale('000103', 4, 15, 10, [{ productId: 'p_samba_40', qty: 1 }], adminRef, 'Efectivo', 'Lucas Pérez', null),
      makeSeedSale('000104', 3, 18, 5, [{ productId: 'p_dunk_39', qty: 1 }, { productId: 'p_acc_kit', qty: 1 }], sellerRef, 'Mercado Pago', 'Valentina Rojas', { id: 'promo_envio', name: 'Bono Envío Gratis', code: 'ENVIOFREE', discount: 4990 }),
      makeSeedSale('000105', 2, 13, 25, [{ productId: 'p_nb550_43', qty: 1 }, { productId: 'p_pol_bla_m', qty: 1 }], adminRef, 'Débito / Transf.', 'Tomás Silva', null),
      makeSeedSale('000106', 1, 16, 45, [{ productId: 'p_sho_oli_l', qty: 1 }, { productId: 'p_pol_gri_s', qty: 1 }, { productId: 'p_acc_gor', qty: 1 }], sellerRef, 'Crédito', 'Sofía Castro', null),
      makeSeedSale('000107', 0, 11, 20, [{ productId: 'p_af1_41', qty: 1 }, { productId: 'p_pol_neg_l', qty: 1 }], adminRef, 'Débito / Transf.', 'Benjamín Díaz', null)
    ];

    sales[sales.length - 2].paymentStatus = 'credit';
    sales[sales.length - 2].paidAmount = 20000;
    sales[sales.length - 2].balanceDue = Math.max(0, sales[sales.length - 2].total - 20000);
    sales[sales.length - 2].dueDate = daysAgoIso(-7, 18, 0).slice(0, 10);
    sales[sales.length - 2].payments = [{
      id: 'pay_seed_1',
      dateIso: sales[sales.length - 2].dateIso,
      amount: 20000,
      method: 'Crédito',
      note: 'Abono inicial'
    }];

    return {
      version: 2,
      nextFolio: 108,
      settings: {
        storeName: 'KicksLab Tienda',
        storePhone: '+56 9 1234 5678',
        receiptFooter: 'Comprobante informativo de control interno · Cambios dentro de 30 días con boleta.',
        currencySymbol: '$',
        currencyCode: 'CLP',
        theme: 'light',
        accent: 'emerald',
        density: 'normal',
        productView: 'grid',
        showCostsInSales: false,
        lowStockThreshold: 3,
        requireLoginOnStart: false
      },
      users: [
        {
          id: adminId,
          name: 'Administrador',
          username: 'admin',
          passwordHash: hashPassword('1234'),
          role: 'admin',
          createdAt: daysAgoIso(30, 9, 0)
        },
        {
          id: sellerId,
          name: 'Matías Vega',
          username: 'vendedor1',
          passwordHash: hashPassword('1234'),
          role: 'seller',
          createdAt: daysAgoIso(20, 9, 0)
        }
      ],
      currentUserId: adminId,
      products: products,
      promotions: promotions,
      sales: sales,
      expenses: [
        {
          id: 'exp_1',
          dateIso: daysAgoIso(5, 11, 0),
          category: 'Packaging / Bolsas',
          description: 'Pack 50 bolsas kraft + papel seda',
          amount: 18500,
          createdBy: 'Administrador'
        },
        {
          id: 'exp_2',
          dateIso: daysAgoIso(3, 10, 30),
          category: 'Publicidad / Redes',
          description: 'Campaña Instagram Reels zapatillas',
          amount: 25000,
          createdBy: 'Administrador'
        },
        {
          id: 'exp_3',
          dateIso: daysAgoIso(1, 15, 0),
          category: 'Transporte / Insumos',
          description: 'Cinta embalaje y despacho local',
          amount: 9500,
          createdBy: 'Administrador'
        }
      ]
    };
  }

  function migrateState(s) {
    if (!s || typeof s !== 'object') return createSeedState();
    if (!Array.isArray(s.expenses)) s.expenses = [];
    if (!s.settings) s.settings = {};
    if (s.settings.storePhone == null) s.settings.storePhone = '';
    if (s.settings.receiptFooter == null) {
      s.settings.receiptFooter = 'Comprobante informativo de control interno · Cambios dentro de 30 días.';
    }
    if (Array.isArray(s.sales)) {
      s.sales.forEach(sl => {
        if (!sl.paymentStatus) sl.paymentStatus = 'paid';
        if (sl.paidAmount == null) sl.paidAmount = sl.paymentStatus === 'credit' ? 0 : (Number(sl.total) || 0);
        if (sl.balanceDue == null) sl.balanceDue = Math.max(0, (Number(sl.total) || 0) - (Number(sl.paidAmount) || 0));
        if (!Array.isArray(sl.payments)) {
          sl.payments = sl.paidAmount > 0 ? [{
            id: 'pay_' + sl.id,
            dateIso: sl.dateIso,
            amount: sl.paidAmount,
            method: sl.paymentMethod || 'Efectivo',
            note: 'Pago inicial'
          }] : [];
        }
      });
    }
    s.version = 2;
    return s;
  }

  function loadState() {
    let raw = '';
    try {
      if (global.AndroidBridge && typeof global.AndroidBridge.loadState === 'function') {
        raw = global.AndroidBridge.loadState() || '';
      }
    } catch (e) {}
    if (!raw) {
      try { raw = localStorage.getItem(STORAGE_KEY) || ''; } catch (e) {}
    }
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.products) && Array.isArray(parsed.sales) && Array.isArray(parsed.users)) {
          return migrateState(parsed);
        }
      } catch (e) {}
    }
    const seeded = migrateState(createSeedState());
    saveState(seeded);
    return seeded;
  }

  function saveState(state) {
    const json = JSON.stringify(state);
    try { localStorage.setItem(STORAGE_KEY, json); } catch (e) {}
    try {
      if (global.AndroidBridge && typeof global.AndroidBridge.saveState === 'function') {
        global.AndroidBridge.saveState(json);
      }
    } catch (e) {}
  }

  function formatMoney(amount, settings) {
    const sym = (settings && settings.currencySymbol) || '$';
    const code = (settings && settings.currencyCode) || 'CLP';
    const n = Math.round(Number(amount) || 0);
    const abs = Math.abs(n);
    const sep = (code === 'USD' || code === 'MXN' || code === 'PEN') ? ',' : '.';
    const formatted = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, sep);
    return (n < 0 ? '-' : '') + sym + formatted;
  }

  function formatPct(val) {
    const n = Number(val) || 0;
    return n.toFixed(1) + '%';
  }

  function colorHex(name) {
    const s = String(name || '').toLowerCase();
    if (s.includes('blanco') && s.includes('negro')) return 'linear-gradient(135deg,#ffffff 50%,#111827 50%)';
    if (s.includes('negro')) return '#18181b';
    if (s.includes('blanco')) return '#f8fafc';
    if (s.includes('gris')) return '#94a3b8';
    if (s.includes('rojo')) return '#ef4444';
    if (s.includes('azul')) return '#3b82f6';
    if (s.includes('celeste')) return '#38bdf8';
    if (s.includes('oliva')) return '#6b8e23';
    if (s.includes('verde')) return '#22c55e';
    if (s.includes('amarillo')) return '#eab308';
    if (s.includes('naranja')) return '#f97316';
    if (s.includes('morado') || s.includes('violeta')) return '#8b5cf6';
    if (s.includes('rosado') || s.includes('rosa')) return '#ec4899';
    if (s.includes('café') || s.includes('cafe') || s.includes('marrón')) return '#92400e';
    if (s.includes('beige') || s.includes('crema')) return '#e7d5b9';
    if (s.includes('transparente')) return 'transparent';
    return '#64748b';
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function csvCell(val) {
    const s = String(val == null ? '' : val).replace(/"/g, '""');
    return '"' + s + '"';
  }

  global.KicksStore = {
    STORAGE_KEY,
    uid,
    hashPassword,
    calcCommissionAmount,
    createSeedState,
    loadState,
    saveState,
    formatMoney,
    formatPct,
    colorHex,
    escapeHtml,
    csvCell
  };
})(window);
