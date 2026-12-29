// Shared browser scope: catalog. Built together as one classic script.

function buildMasterIndex() {
  if (masterIndexSource === state.master) return masterIndex;
  const byId = new Map(),
    byCode = new Map(),
    byName = new Map();
  for (const product of state.master) {
    byId.set(product.id, product);
    const code = productCodeKey(product.code);
    if (code && !byCode.has(code)) byCode.set(code, product);
    for (const name of [product.name, ...(product.aliases || [])])
      for (const key of medicineNameKeys(name)) {
        const rows = byName.get(key) || [];
        rows.push(product);
        byName.set(key, rows);
      }
  }
  masterIndex = { byId, byCode, byName };
  masterIndexSource = state.master;
  return masterIndex;
}

function normalizeBarcodeKey(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (/^0\d{13}$/.test(digits)) digits = digits.slice(1);
  return digits;
}

function normalizeBarcodePackMap(value) {
  const result = {};
  for (const [raw, pack] of Object.entries(value && typeof value === 'object' ? value : {})) {
    const code = normalizeBarcodeKey(raw),
      unit = String(pack || '').trim();
    if (code && unit) result[code] = unit;
  }
  return result;
}

function loadBarcodePacks() {
  try {
    return normalizeBarcodePackMap(JSON.parse(localStorage.getItem(BARCODE_PACKS_KEY) || '{}'));
  } catch {
    return {};
  }
}

function normalizeBarcodePackVerified(value, mappings = state.barcodePacks) {
  const result = {},
    map = normalizeBarcodePackMap(mappings);
  for (const [raw, pack] of Object.entries(value && typeof value === 'object' ? value : {})) {
    const code = normalizeBarcodeKey(raw),
      unit = String(pack || '').trim();
    if (code && unit && map[code] === unit) result[code] = unit;
  }
  return result;
}

function loadBarcodePackVerified() {
  try {
    return normalizeBarcodePackVerified(
      JSON.parse(localStorage.getItem(BARCODE_PACK_VERIFIED_KEY) || '{}'),
      loadBarcodePacks(),
    );
  } catch {
    return {};
  }
}

function normalizeProductManufacturers(value) {
  const result = {};
  for (const [key, manufacturer] of Object.entries(
    value && typeof value === 'object' ? value : {},
  )) {
    const cleanKey = String(key || '').trim(),
      name = String(manufacturer || '').trim();
    if (cleanKey && name) result[cleanKey] = name;
  }
  return result;
}

function loadProductManufacturers() {
  try {
    return normalizeProductManufacturers(
      JSON.parse(localStorage.getItem(PRODUCT_MANUFACTURERS_KEY) || '{}'),
    );
  } catch {
    return {};
  }
}

function normalizePackProductSettings(value) {
  const result = {};
  for (const [id, settings] of Object.entries(
    value && typeof value === 'object' && !Array.isArray(value) ? value : {},
  )) {
    const cleanId = String(id || '').trim(),
      normalized = normalizePackSettings(settings);
    if (cleanId && Object.keys(normalized).length) result[cleanId] = normalized;
  }
  return result;
}

function loadPackProductSettings() {
  try {
    return normalizePackProductSettings(
      JSON.parse(localStorage.getItem(PACK_PRODUCT_SETTINGS_KEY) || '{}'),
    );
  } catch {
    return {};
  }
}

function normalizeProduct(p = {}) {
  const code = String(p.code || p.insuranceCode || '').trim(),
    hasInsuranceCode = /^\d{6,}$/.test(insuranceCodeDigits(code)),
    rawType = ['auto', 'manual', 'unclassified', 'lowest_price'].includes(p.orderType)
      ? p.orderType
      : 'unclassified',
    lowestPriceCompare =
      !hasInsuranceCode && (!!p.lowestPriceCompare || rawType === 'lowest_price'),
    type = hasInsuranceCode && rawType === 'lowest_price' ? 'manual' : rawType;
  const rawSupplier = String(p.supplier || p.wholesaler || '').trim(),
    source = String(p.supplierSource || '').trim(),
    supplierRuleKeyword = String(p.supplierRuleKeyword || '').trim(),
    ruleAssigned = !!supplierRuleKeyword && (source === 'rule' || source === 'manual'),
    manualWholesaler =
      !!rawSupplier &&
      !ruleAssigned &&
      !!(p.manualWholesaler || source === 'manual' || p.fixedSupplier),
    supplier = manualWholesaler || ruleAssigned ? rawSupplier : rawSupplier ? '신덕' : '';
  return {
    id: p.id || crypto.randomUUID(),
    code,
    name: String(p.name || p.drugName || '').trim(),
    manufacturer: String(p.manufacturer || p.company || '').trim(),
    aliases: list(p.aliases || p.abbreviations),
    barcodes: list(p.barcodes || p.barcode),
    packs: list(p.packs || p.allowedPacks || p.specifications),
    packSettings: normalizePackSettings(p.packSettings),
    supplier,
    supplierSource: manualWholesaler ? 'manual' : ruleAssigned ? 'rule' : supplier ? 'default' : '',
    supplierRuleKeyword: ruleAssigned ? supplierRuleKeyword : '',
    manualWholesaler,
    fixedSupplier: manualWholesaler || ruleAssigned,
    orderType: type,
    lowestPriceCompare,
    updatedAt: String(p.updatedAt || '1970-01-01T00:00:00.000Z'),
  };
}

function masterIdentity(product) {
  const code = productCodeKey(product.code),
    name = String(product.name || '')
      .normalize('NFKC')
      .toLocaleLowerCase('ko')
      .replace(/[\s\p{P}\p{S}]/gu, '');
  return code ? `code:${code}` : `name:${name}`;
}

function deduplicateMasterProducts(products) {
  const byId = new Map();
  for (const value of products || []) {
    const product = normalizeProduct(value);
    if (!product.name) continue;
    const previous = byId.get(product.id);
    if (!previous || Date.parse(product.updatedAt || 0) > Date.parse(previous.updatedAt || 0))
      byId.set(product.id, product);
  }
  const groups = new Map();
  for (const product of byId.values()) {
    const key = masterIdentity(product);
    if (key === 'name:') continue;
    const group = groups.get(key) || [];
    group.push(product);
    groups.set(key, group);
  }
  const result = [];
  for (const group of groups.values()) {
    group.sort((a, b) => Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0));
    const winner = { ...group[0] };
    for (const other of group.slice(1)) {
      for (const field of [
        'code',
        'manufacturer',
        'supplier',
        'supplierSource',
        'supplierRuleKeyword',
      ])
        if (!winner[field] && other[field]) winner[field] = other[field];
      for (const field of ['aliases', 'barcodes', 'packs'])
        winner[field] = [...new Set([...(winner[field] || []), ...(other[field] || [])])];
      winner.packSettings = { ...(other.packSettings || {}), ...(winner.packSettings || {}) };
      if (other.manualWholesaler && !winner.manualWholesaler) {
        winner.supplier = other.supplier;
        winner.supplierSource = 'manual';
        winner.supplierRuleKeyword = '';
        winner.manualWholesaler = true;
        winner.fixedSupplier = true;
      } else if (
        !winner.manualWholesaler &&
        winner.supplier &&
        other.supplier &&
        !other.manualWholesaler
      )
        winner.supplier = '신덕';
    }
    result.push(winner);
  }
  return result;
}

function isAselionMasterProduct(product) {
  const code = productCodeKey(product?.code);
  return code
    ? code === ASELION_INSURANCE_CODE
    : canonical(product?.name) === ASELION_CANONICAL_NAME;
}

function repairAselionCatalog() {
  const matches = state.master.filter(isAselionMasterProduct),
    ordered = [...matches].sort(
      (a, b) =>
        (insuranceCodeDigits(b.code) === ASELION_INSURANCE_CODE ? 1 : 0) -
          (insuranceCodeDigits(a.code) === ASELION_INSURANCE_CODE ? 1 : 0) ||
        (Date.parse(b.updatedAt || 0) || 0) - (Date.parse(a.updatedAt || 0) || 0),
    );
  let product = ordered[0],
    changedMaster = false;
  if (!product) {
    product = normalizeProduct({
      id: crypto.randomUUID(),
      name: '아셀리온캡슐 100mg',
      supplier: '신덕',
      supplierSource: 'default',
    });
    state.master.push(product);
    matches.push(product);
    changedMaster = true;
  }
  const manualSupplier =
      ordered.map(configuredManualWholesaler).find(Boolean) ||
      configuredManualWholesaler(product) ||
      state.manualWholesalers?.[`code:${ASELION_INSURANCE_CODE}`] ||
      '',
    aliases = [...new Set(matches.flatMap((item) => item.aliases || []))],
    barcodes = [...new Set(matches.flatMap((item) => item.barcodes || []))],
    packs = [...new Set(['100C', '30C', '300C', ...matches.flatMap((item) => item.packs || [])])];
  const corrected = normalizeProduct({
    ...product,
    name: '아셀리온캡슐 100mg',
    code: ASELION_INSURANCE_CODE,
    manufacturer: '셀트리온제약',
    aliases,
    barcodes,
    packs,
    orderType: 'manual',
    lowestPriceCompare: false,
    supplier: manualSupplier || '신덕',
    supplierSource: manualSupplier ? 'manual' : 'default',
    manualWholesaler: !!manualSupplier,
    fixedSupplier: !!manualSupplier,
    updatedAt: product.updatedAt,
  });
  if (JSON.stringify(corrected) !== JSON.stringify(product)) {
    Object.assign(product, corrected);
    changedMaster = true;
  }
  const duplicateIds = matches.filter((item) => item.id !== product.id).map((item) => item.id);
  if (duplicateIds.length) {
    state.master = state.master.filter((item) => !duplicateIds.includes(item.id));
    changedMaster = true;
    deleteSupabaseMasterIds(duplicateIds);
  }
  if (
    manualSupplier &&
    !manualWholesalerKeys(product).every((key) => state.manualWholesalers?.[key] === manualSupplier)
  )
    saveManualWholesalerConfiguration(product, manualSupplier);
  const expectedPrices = {};
  for (const pack of packs) {
    const match = String(pack)
      .normalize('NFKC')
      .trim()
      .toUpperCase()
      .replace(/\s+/g, '')
      .match(/^(\d+)C$/);
    if (match)
      expectedPrices[normalizeUnitPriceKey(ASELION_INSURANCE_CODE, pack)] = Number(match[1]) * 179;
  }
  let changedPrices = false;
  state.unitPrices = { ...state.unitPrices };
  for (const [key, price] of Object.entries(expectedPrices)) {
    const current = state.unitPrices[key];
    if (!current) {
      state.unitPrices[key] = { price, date: todayLocal(), source: '수동' };
      changedPrices = true;
    }
  }
  if (changedMaster) saveMaster([product.id]);
  if (changedPrices) persistUnitPrices();
  const matchingOrders = state.orders.filter(
      (order) =>
        isAselionMasterProduct(order) ||
        (!String(order.code || '').trim() && matches.some((item) => item.id === order.productId)),
    ),
    changedOrderIds = [];
  // 주문 규격은 마스터 보정으로 변경하지 않는다. 미지정 규격도 추정하지 않는다.
  for (const order of matchingOrders) {
    let changed = false;
    if (order.productId !== product.id) {
      order.productId = product.id;
      changed = true;
    }
    if (insuranceCodeDigits(order.code) !== ASELION_INSURANCE_CODE) {
      order.code = ASELION_INSURANCE_CODE;
      changed = true;
    }
    if (manualSupplier) {
      if (normalizeOrderSupplier(order.supplier) !== manualSupplier) {
        order.supplier = manualSupplier;
        changed = true;
      }
      order.supplierManuallySelected = true;
      order.fixedSupplier = true;
    } else if (!order.cartedAt && !order.supplierManuallySelected && !order.fixedSupplier) {
      if (order.supplier !== '신덕' || (order.attemptedSuppliers || []).length) {
        order.supplier = '신덕';
        order.attemptedSuppliers = [];
        changed = true;
      }
      order.retryExhausted = false;
      if (order.extensionMessage || order.matchNeedsReview) {
        order.extensionMessage = '';
        order.matchNeedsReview = false;
        order.matchSuggestions = [];
        changed = true;
      }
      if (order.status !== '확정' && order.status !== '검토 필요') {
        order.status = orderCanEnterCart(order) ? '확정' : '검토 필요';
        changed = true;
      }
    }
    if (changed) changedOrderIds.push(order.id);
  }
  if (changedOrderIds.length) saveOrders(changedOrderIds);
  return changedMaster || changedPrices || changedOrderIds.length > 0;
}

function parseMasterCache(raw) {
  try {
    const value = JSON.parse(raw || '[]');
    return Array.isArray(value)
      ? deduplicateMasterProducts(
          value.filter(
            (p) =>
              p &&
              p.name &&
              p.id !== SUPPLIER_SETTINGS_PRODUCT_ID &&
              p.code !== '__CLOVER_SETTINGS__',
          ),
        )
      : [];
  } catch {
    return [];
  }
}

function loadMasterForRoom(roomKey) {
  const scopedKey = `${MASTER_ROOM_PREFIX}${roomKey}`;
  const scoped = localStorage.getItem(scopedKey);
  if (scoped !== null) return parseMasterCache(scoped);
  const currentRoom = localStorage.getItem(MASTER_ROOM_CURRENT_KEY);
  const legacy = localStorage.getItem(MASTER_KEY);
  if (!currentRoom || currentRoom === roomKey) {
    if (legacy !== null) localStorage.setItem(scopedKey, legacy);
    localStorage.setItem(MASTER_ROOM_CURRENT_KEY, roomKey);
    return parseMasterCache(legacy);
  }
  return [];
}

function loadMaster() {
  return loadMasterForRoom(loadSyncConfig().roomKey);
}

function storeMasterCache({ deduplicate = true } = {}) {
  const products = state.master.filter(
    (product) =>
      product.id !== SUPPLIER_SETTINGS_PRODUCT_ID && product.code !== '__CLOVER_SETTINGS__',
  );
  state.master = deduplicate ? deduplicateMasterProducts(products) : products;
  masterIndexSource = null;
  clearTimeout(masterCacheSaveTimer);
  masterCacheSaveTimer = setTimeout(() => {
    const value = JSON.stringify(state.master);
    localStorage.setItem(MASTER_KEY, value);
    localStorage.setItem(`${MASTER_ROOM_PREFIX}${state.syncConfig.roomKey}`, value);
    localStorage.setItem(MASTER_ROOM_CURRENT_KEY, state.syncConfig.roomKey);
  }, 500);
}

function saveMaster(
  changedIds = state.master.map((p) => p.id),
  { deduplicate = true, collectManufacturers = true } = {},
) {
  const now = new Date().toISOString(),
    changedSet = new Set(changedIds),
    beforeIds = new Set(state.master.map((p) => p.id));
  for (const p of state.master) if (changedSet.has(p.id)) p.updatedAt = now;
  if (deduplicate) state.master = deduplicateMasterProducts(state.master);
  const keepIds = new Set(state.master.map((p) => p.id)),
    removedIds = [...beforeIds].filter((id) => !keepIds.has(id));
  if (collectManufacturers) collectProductManufacturers(state.master);
  storeMasterCache({ deduplicate: false });
  renderMaster();
  updateCounts();
  queueMasterSync([...changedSet].filter((id) => keepIds.has(id)));
  deleteSupabaseMasterIds(removedIds);
}

function medicineNameVariants(value) {
  const original = String(value || '').trim();
  if (!original) return [];
  const variants = new Set([original]),
    add = (pattern, replacement) => {
      for (const name of [...variants]) {
        const next = name.replace(pattern, replacement);
        if (next !== name) variants.add(next);
      }
    };
  add(/([가-힣])엠(?=[가-힣\d\s]|$)/g, '$1M');
  add(/([가-힣])M(?=[가-힣\d\s]|$)/gi, '$1엠');
  add(/에스알/gi, 'SR');
  add(/sr/gi, '에스알');
  add(/연질캡슐(?=$|\s|\d)/i, '연질C');
  add(/연질c(?=$|\s|\d)/i, '연질캡슐');
  return [...variants];
}

function medicineNameKeys(values) {
  return [
    ...new Set(
      (Array.isArray(values) ? values : [values])
        .flatMap(medicineNameVariants)
        .map(canonical)
        .filter(Boolean),
    ),
  ];
}

function medicineNamesStartCompatible(leftValues, rightValues) {
  const left = medicineNameKeys(leftValues),
    right = medicineNameKeys(rightValues);
  return left.some((a) =>
    right.some((b) => {
      const shared = [...a].reduce(
          (count, char, index) => (count === index && char === b[index] ? count + 1 : count),
          0,
        ),
        shorter = Math.min([...a].length, [...b].length);
      return (
        ((a === b || a.startsWith(b) || b.startsWith(a)) && shorter >= 3) ||
        (shared >= Math.min(4, shorter) && shorter >= 3)
      );
    }),
  );
}

function findProduct(item) {
  return resolveProductMatch(item).product;
}

function resolveProductMatch(item) {
  const code = productCodeKey(item.code),
    names = medicineNameKeys(item.name),
    hasCode = !!code;
  const productNames = (product) => [product.name, ...(product.aliases || [])];
  const index = buildMasterIndex(),
    byCode = code ? index.byCode.get(code) : null;
  if (byCode) return { product: byCode, candidates: [], matchNeedsReview: false, source: 'code' };
  if (!names.length)
    return { product: null, candidates: [], matchNeedsReview: false, source: 'none' };
  const exactById = new Map();
  for (const name of names)
    for (const product of index.byName.get(name) || []) exactById.set(product.id, product);
  const exact = [...exactById.values()];
  if (exact.length === 1) {
    if (hasCode)
      return {
        product: null,
        candidates: [{ product: exact[0], score: 100, reason: '보험코드와 약품명 불일치' }],
        matchNeedsReview: true,
        source: 'code-name-mismatch',
      };
    return { product: exact[0], candidates: [], matchNeedsReview: false, source: 'exact' };
  }
  if (exact.length > 1)
    return {
      product: null,
      candidates: exact
        .slice(0, 5)
        .map((product) => ({ product, score: 100, reason: '정확한 이름 중복' })),
      matchNeedsReview: true,
      source: 'ambiguous',
    };
  if (names.every((name) => name.length < 2))
    return { product: null, candidates: [], matchNeedsReview: false, source: 'none' };
  const included = state.master.filter(
    (product) =>
      medicineNamesStartCompatible(item.name, productNames(product)) &&
      medicineNameKeys(productNames(product)).some((term) =>
        names.some((name) => term.includes(name)),
      ),
  );
  if (included.length === 1 && hasCode)
    return {
      product: null,
      candidates: [{ product: included[0], score: 80, reason: '보험코드와 약품명 불일치' }],
      matchNeedsReview: true,
      source: 'code-name-mismatch',
    };
  if (included.length === 1)
    return { product: included[0], candidates: [], matchNeedsReview: false, source: 'included' };
  if (included.length > 1)
    return {
      product: null,
      candidates: included
        .slice(0, 5)
        .map((product) => ({ product, score: 80, reason: '약품명 부분 일치' })),
      matchNeedsReview: true,
      source: 'ambiguous',
    };
  return { product: null, candidates: [], matchNeedsReview: false, source: 'none' };
}

function typeLabel(type) {
  return ORDER_TYPES[type] || ORDER_TYPES.unclassified;
}

function learnOrderPack(order) {
  const pack = String(order?.pack || '').trim();
  if (!pack) return null;
  const product = state.master.find((item) => item.id === order.productId) || findProduct(order);
  if (!product) return null;
  if (!product.packs.some((unit) => canonical(unit) === canonical(pack))) {
    product.packs = [...product.packs, pack];
    saveMaster([product.id]);
  }
  if (order.scannedBarcode) saveBarcodePackMapping(order.scannedBarcode, pack);
  return product;
}

function rememberCartOrderInMaster(order) {
  let product = state.master.find((item) => item.id === order.productId) || findProduct(order);
  if (!product) {
    product = normalizeProduct({
      code: order.code,
      name: order.name,
      orderType: order.orderType || 'unclassified',
      supplier: '신덕',
    });
    state.master.push(product);
    order.productId = product.id;
  }
  if (order.pack && !product.packs.some((pack) => canonical(pack) === canonical(order.pack)))
    product.packs = [...product.packs, order.pack];
  restoreManualWholesaler(product);
  return product;
}
