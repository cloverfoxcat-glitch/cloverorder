// Shared browser scope: supplier-settings. Built together as one classic script.

function loadSupplierRules() {
  try {
    return supplierRulesFromStates(readSupplierRuleStates(normalizeSupplierRules(JSON.parse(localStorage.getItem(SUPPLIER_RULES_KEY) || '[]'))));
  } catch {
    return [];
  }
}

function supplierRuleStatesKey() {
  return `cloverorder.supplier-rule-states.v1:${loadSyncConfig().roomKey}`;
}
function normalizeSupplierRuleStates(value, rules = []) {
  const states = Object.create(null);
  for (const entry of Object.values(value && typeof value === 'object' && !Array.isArray(value) ? value : {})) {
    const keyword = String(entry?.keyword || '').trim(), key = canonical(keyword),
      supplier = normalizeOrderSupplier(entry?.supplier), version = Number(entry?.version);
    if (!key || !Number.isSafeInteger(version) || version < 0 || (!entry.deleted && !ORDER_SUPPLIERS.includes(supplier))) continue;
    states[key] = { keyword, supplier: entry.deleted ? '' : supplier, deleted: entry.deleted === true, version, actor: String(entry.actor || '').slice(0, 100) };
  }
  for (const rule of normalizeSupplierRules(rules)) {
    const key = canonical(rule.keyword);
    if (!states[key]) states[key] = { keyword: rule.keyword, supplier: rule.supplier, deleted: false, version: 0, actor: '' };
  }
  return states;
}
function readSupplierRuleStates(rules = []) {
  let stored = {};
  try { stored = JSON.parse(localStorage.getItem(supplierRuleStatesKey()) || '{}'); } catch {}
  return normalizeSupplierRuleStates(stored, rules);
}
function supplierRulesFromStates(states) {
  return normalizeSupplierRules(Object.values(states).filter(entry => !entry.deleted));
}
function supplierRuleStateRank(entry) {
  return JSON.stringify([entry.actor, entry.deleted, entry.supplier, entry.keyword]);
}
function supplierRuleStatesSignature(states) {
  return JSON.stringify(Object.entries(states).sort(([left], [right]) => left.localeCompare(right)));
}
function mergeSyncedSupplierRules(payload) {
  const local = readSupplierRuleStates(state.supplierRules),
    remote = normalizeSupplierRuleStates(payload?.supplierRuleStates, payload?.supplierRules),
    merged = Object.assign(Object.create(null), local);
  for (const [key, incoming] of Object.entries(remote)) {
    const current = merged[key];
    if (!current || incoming.version > current.version ||
      incoming.version === current.version && supplierRuleStateRank(incoming) > supplierRuleStateRank(current)) merged[key] = incoming;
  }
  localStorage.setItem(supplierRuleStatesKey(), JSON.stringify(merged));
  return { rules: supplierRulesFromStates(merged), needsWriteBack: supplierRuleStatesSignature(merged) !== supplierRuleStatesSignature(remote) };
}
function recordSupplierRuleChanges() {
  const previous = readSupplierRuleStates(loadSupplierRules()),
    next = new Map(normalizeSupplierRules(state.supplierRules).map(rule => [canonical(rule.keyword), rule]));
  let version = Math.max(0, ...Object.values(previous).map(entry => entry.version));
  for (const key of new Set([...Object.keys(previous), ...next.keys()])) {
    const before = previous[key], after = next.get(key);
    if (after && before && !before.deleted && before.keyword === after.keyword && before.supplier === after.supplier ||
      !after && (!before || before.deleted)) continue;
    previous[key] = { keyword: after?.keyword || before.keyword, supplier: after?.supplier || '', deleted: !after,
      version: ++version, actor: `${getDeviceId()}:${crypto.randomUUID()}` };
  }
  localStorage.setItem(supplierRuleStatesKey(), JSON.stringify(previous));
  state.supplierRules = supplierRulesFromStates(previous);
}

function normalizeSupplierPriority(value) {
  const entries = Array.isArray(value)
    ? value.map((item) => (typeof item === 'string' ? item : item?.supplier))
    : [];
  const priority = [
    ...new Set(entries.filter((supplier) => FALLBACK_SUPPLIERS.includes(supplier))),
  ];
  for (const supplier of DEFAULT_SUPPLIER_PRIORITY)
    if (!priority.includes(supplier)) priority.push(supplier);
  return priority;
}

function hasLegacyDefaultSupplierPriority(value) {
  const entries = Array.isArray(value)
    ? value.map((item) => (typeof item === 'string' ? item : item?.supplier))
    : [];
  return entries.some((supplier) => !FALLBACK_SUPPLIERS.includes(supplier));
}

function defaultSupplierPriority() {
  return [...DEFAULT_SUPPLIER_PRIORITY];
}

function loadSupplierPriority() {
  if (localStorage.getItem(SUPPLIER_PRIORITY_VERSION_KEY) !== SUPPLIER_PRIORITY_VERSION) {
    let migrated = defaultSupplierPriority();
    try {
      const old = JSON.parse(localStorage.getItem(SUPPLIER_PRIORITY_KEY) || 'null');
      if (Array.isArray(old)) {
        const kept = old
          .map((item) => (typeof item === 'string' ? item : item?.supplier))
          .filter((supplier) => FALLBACK_SUPPLIERS.includes(supplier));
        if (kept.length) migrated = normalizeSupplierPriority(kept);
      }
    } catch {}
    localStorage.setItem(SUPPLIER_PRIORITY_KEY, JSON.stringify(migrated));
    localStorage.setItem(SUPPLIER_PRIORITY_VERSION_KEY, SUPPLIER_PRIORITY_VERSION);
    return migrated;
  }
  try {
    const value = JSON.parse(localStorage.getItem(SUPPLIER_PRIORITY_KEY) || 'null');
    if (!Array.isArray(value)) return defaultSupplierPriority();
    return normalizeSupplierPriority(value);
  } catch {
    return defaultSupplierPriority();
  }
}

function persistSupplierSettingsLocally(updatedAt = new Date().toISOString()) {
  state.supplierRules = normalizeSupplierRules(state.supplierRules);
  state.supplierPriority = normalizeSupplierPriority(state.supplierPriority);
  localStorage.setItem(SUPPLIER_RULES_KEY, JSON.stringify(state.supplierRules));
  localStorage.setItem(SUPPLIER_PRIORITY_KEY, JSON.stringify(state.supplierPriority));
  state.barcodePacks = normalizeBarcodePackMap(state.barcodePacks);
  localStorage.setItem(BARCODE_PACKS_KEY, JSON.stringify(state.barcodePacks));
  state.barcodePackVerified = normalizeBarcodePackVerified(
    state.barcodePackVerified,
    state.barcodePacks,
  );
  localStorage.setItem(BARCODE_PACK_VERIFIED_KEY, JSON.stringify(state.barcodePackVerified));
  state.productManufacturers = normalizeProductManufacturers(state.productManufacturers);
  localStorage.setItem(PRODUCT_MANUFACTURERS_KEY, JSON.stringify(state.productManufacturers));
  state.packProductSettings = normalizePackProductSettings(state.packProductSettings);
  localStorage.setItem(PACK_PRODUCT_SETTINGS_KEY, JSON.stringify(state.packProductSettings));
  state.unitPrices = normalizeUnitPrices(state.unitPrices);
  localStorage.setItem(UNIT_PRICES_KEY, JSON.stringify(state.unitPrices));
  state.supplierMatchMappings = normalizeSupplierMatchMappings(state.supplierMatchMappings);
  localStorage.setItem(SUPPLIER_MATCH_MAPPINGS_KEY, JSON.stringify(state.supplierMatchMappings));
  state.manualWholesalers = normalizeManualWholesalers(state.manualWholesalers);
  localStorage.setItem(MANUAL_WHOLESALERS_KEY, JSON.stringify(state.manualWholesalers));
  localStorage.setItem(SUPPLIER_PRIORITY_VERSION_KEY, SUPPLIER_PRIORITY_VERSION);
  localStorage.setItem(SUPPLIER_PRIORITY_UPDATED_KEY, updatedAt);
}

function normalizeSupplierRules(rules) {
  const normalized = [],
    seen = new Set();
  for (const rule of Array.isArray(rules) ? rules : []) {
    const keyword = String(rule?.keyword || '').trim(),
      supplier = normalizeOrderSupplier(rule?.supplier);
    if (!keyword || !ORDER_SUPPLIERS.includes(supplier)) continue;
    const key = canonical(keyword);
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push({ keyword, supplier, fixed: true });
  }
  return normalized;
}

function supplierMatchKey(supplier, code, pack) {
  const vendor = normalizeOrderSupplier(supplier),
    insurance = String(code || '')
      .normalize('NFKC')
      .replace(/\D/g, '')
      .replace(/^0+(?=\d)/, ''),
    unit = String(pack || '')
      .normalize('NFKC')
      .toLocaleUpperCase('ko')
      .replace(/[\s\p{P}\p{S}]/gu, '');
  return vendor && insurance && unit ? `${vendor}|${insurance}|${unit}` : '';
}

function orderManualMapping(order, supplier, code, pack) {
  const mapping = order?.manualMapping;
  if (
    !mapping ||
    normalizeOrderSupplier(mapping.supplier) !== normalizeOrderSupplier(supplier) ||
    insuranceCodeDigits(mapping.code) !== insuranceCodeDigits(code) ||
    canonical(mapping.pack) !== canonical(pack)
  )
    return null;
  return mapping;
}

function normalizeSupplierMatchMappings(value) {
  const result = {};
  for (const entry of Object.values(
    value && typeof value === 'object' && !Array.isArray(value) ? value : {},
  )) {
    const supplier = normalizeOrderSupplier(entry?.supplier),
      code = String(entry?.code || '').trim(),
      pack = String(entry?.pack || '').trim(),
      vendorName = String(entry?.vendorName || '').trim(),
      vendorPack = String(entry?.vendorPack || '').trim(),
      vendorCode = String(entry?.vendorCode || '').trim(),
      vendorRowSignature = String(entry?.vendorRowSignature || '').slice(0, 600),
      key = supplierMatchKey(supplier, code, pack);
    if (key && vendorName && vendorPack)
      result[key] = {
        supplier,
        code,
        pack,
        vendorCode,
        vendorName,
        vendorPack,
        vendorRowSignature,
      };
  }
  return result;
}

function loadSupplierMatchMappings() {
  try {
    return normalizeSupplierMatchMappings(
      JSON.parse(localStorage.getItem(SUPPLIER_MATCH_MAPPINGS_KEY) || '{}'),
    );
  } catch {
    return {};
  }
}

function normalizeManualWholesalers(value) {
  const result = {};
  for (const [raw, supplierValue] of Object.entries(
    value && typeof value === 'object' ? value : {},
  )) {
    const key = String(raw || '').trim(),
      supplier = normalizeOrderSupplier(supplierValue);
    if (key && ORDER_SUPPLIERS.includes(supplier)) result[key] = supplier;
  }
  return result;
}

function loadManualWholesalers() {
  try {
    return normalizeManualWholesalers(
      JSON.parse(localStorage.getItem(MANUAL_WHOLESALERS_KEY) || '{}'),
    );
  } catch {
    return {};
  }
}

function packSettingKey(pack) {
  return String(pack || '')
    .normalize('NFKC')
    .toLocaleUpperCase('ko')
    .replace(/[\s\p{P}\p{S}]/gu, '');
}

function normalizePackSettings(value) {
  const result = {};
  for (const [raw, entry] of Object.entries(
    value && typeof value === 'object' && !Array.isArray(value) ? value : {},
  )) {
    const key = packSettingKey(raw);
    if (!key || !entry || typeof entry !== 'object') continue;
    const supplier = normalizeOrderSupplier(entry.supplier || ''),
      barcodes = list(entry.barcodes || []);
    result[key] = {
      supplier: ORDER_SUPPLIERS.includes(supplier) ? supplier : '',
      ...(Object.hasOwn(entry, 'supplierRulePolicy') ? { supplierRulePolicy: ['compare','individual'].includes(entry.supplierRulePolicy) ? entry.supplierRulePolicy : '' } : {}),
      supplierSource: String(entry.supplierSource || '').trim(),
      supplierOverride: !!entry.supplierOverride,
      manualWholesaler: !!entry.manualWholesaler && ORDER_SUPPLIERS.includes(supplier),
      fixedSupplier: !!entry.fixedSupplier && ORDER_SUPPLIERS.includes(supplier),
      orderType: ['auto', 'manual', 'unclassified', 'lowest_price'].includes(entry.orderType)
        ? entry.orderType
        : '',
      lowestPriceCompare: !!entry.lowestPriceCompare,
      defaultContainer: ['bottle','ptp','any'].includes(entry.defaultContainer) ? entry.defaultContainer : '',
      barcodes,
      ...(Object.hasOwn(entry, 'insurancePriceNone') ? { insurancePriceNone: entry.insurancePriceNone === true, insurancePriceCode: productCodeKey(entry.insurancePriceCode || '') } : {}),
    };
  }
  return result;
}

function packSettingsFor(product, pack) {
  return product?.packSettings?.[packSettingKey(pack)] || null;
}

function supplierRoutingPolicy(product, pack = '') {
  return packSettingsFor(product, pack)?.supplierRulePolicy || '';
}
function saveSupplierRoutingPolicy(product, pack, policy, supplier) {
  const scopes = pack ? [pack] : product.packs, resetIds = [];
  for (const scope of scopes) {
    const key = packSettingKey(scope), entry = product.packSettings?.[key] || {};
    if (!policy && !Object.hasOwn(entry, 'supplierRulePolicy')) continue;
    product.packSettings = { ...(product.packSettings || {}), [key]: {
      ...entry, supplierRulePolicy: policy,
      ...(policy ? { supplier: policy === 'compare' ? FALLBACK_SUPPLIERS[0] : supplier,
        supplierSource: policy === 'individual' ? 'manual' : '', supplierOverride: true,
        manualWholesaler: policy === 'individual', fixedSupplier: policy === 'individual',
        lowestPriceCompare: policy === 'compare', orderType: policy === 'compare' ? 'lowest_price' : 'manual' } :
        { manualWholesaler:false, fixedSupplier:false, supplierOverride:true, lowestPriceCompare:false, orderType:'manual' }),
    } };
  }
  if (!policy) for (const order of state.orders) {
    if ((order.productId === product.id || productCodeKey(product.code) && productCodeKey(order.code) === productCodeKey(product.code)) && (!pack || packSettingKey(order.pack) === packSettingKey(pack)) && isPendingOrder(order) && errorResolutionKind(order) !== 'cart-confirmation' && !pendingCartRequest(order.id)) {
      order.supplierManuallySelected = false; order.lowestPriceCompare = false; order.orderType = 'manual'; resetIds.push(order.id);
    }
  }
  state.packProductSettings = {...state.packProductSettings, [product.id]: product.packSettings};
  persistSupplierSettingsLocally(new Date().toISOString());
  void syncSupplierSettingsToSupabase();
  applySupplierRulesToOrders();
  if (resetIds.length) saveOrders(resetIds);
}

function manualWholesalerKeys(product, pack = '') {
  const scoped = packSettingKey(pack);
  return [
    ...(scoped
      ? [
          `pack:${String(product?.id || '').trim()}:${scoped}`,
          `pack-code:${insuranceCodeDigits(product?.code || '')}:${scoped}`,
        ]
      : []),
    `id:${String(product?.id || '').trim()}`,
    `code:${insuranceCodeDigits(product?.code || '')}`,
  ].filter((key) => !key.endsWith(':'));
}

function configuredManualWholesaler(product, pack = '') {
  if (!product) return '';
  if (supplierRoutingPolicy(product, pack) === 'compare') return '';
  const scoped = packSettingsFor(product, pack),
    scopedSupplier = normalizeOrderSupplier(scoped?.supplier || '');
  if (scoped?.supplierOverride)
    return scoped.manualWholesaler && ORDER_SUPPLIERS.includes(scopedSupplier)
      ? scopedSupplier
      : '';
  if (
    scoped &&
    scopedSupplier &&
    ORDER_SUPPLIERS.includes(scopedSupplier) &&
    scoped.manualWholesaler
  )
    return scopedSupplier;
  if (pack)
    for (const key of manualWholesalerKeys(product, pack).slice(0, 2)) {
      const stored = state.manualWholesalers?.[key];
      if (stored) return stored;
    }
  const supplier = normalizeOrderSupplier(product.supplier || '');
  if (
    supplier &&
    ORDER_SUPPLIERS.includes(supplier) &&
    !product.supplierRuleKeyword &&
    product.supplierSource !== 'rule' &&
    (product.manualWholesaler || product.supplierSource === 'manual' || product.fixedSupplier)
  )
    return supplier;
  for (const key of manualWholesalerKeys(product)) {
    const stored = state.manualWholesalers?.[key];
    if (stored) return stored;
  }
  return '';
}

function restoreManualWholesaler(product) {
  const supplier = configuredManualWholesaler(product);
  if (!supplier) return false;
  product.supplier = supplier;
  product.supplierSource = 'manual';
  product.supplierRuleKeyword = '';
  product.manualWholesaler = true;
  product.fixedSupplier = true;
  return true;
}

function saveManualWholesalerConfiguration(product, supplier, pack = '') {
  const keys = manualWholesalerKeys(product, pack),
    normalized = normalizeOrderSupplier(supplier);
  state.manualWholesalers = normalizeManualWholesalers(state.manualWholesalers);
  for (const key of keys) {
    if (normalized && ORDER_SUPPLIERS.includes(normalized))
      state.manualWholesalers[key] = normalized;
    else delete state.manualWholesalers[key];
  }
  if (pack) {
    const key = packSettingKey(pack),
      entry = product.packSettings?.[key] || {};
    product.packSettings = {
      ...(product.packSettings || {}),
      [key]: {
        ...entry,
        supplier: ORDER_SUPPLIERS.includes(normalized) ? normalized : '',
        supplierSource: normalized ? 'manual' : '',
        supplierOverride: true,
        manualWholesaler: !!(normalized && ORDER_SUPPLIERS.includes(normalized)),
        fixedSupplier: !!(normalized && ORDER_SUPPLIERS.includes(normalized)),
      },
    };
  } else {
    product.manualWholesaler = !!(normalized && ORDER_SUPPLIERS.includes(normalized));
    product.supplierSource = product.manualWholesaler
      ? 'manual'
      : product.supplier
        ? 'default'
        : '';
    product.supplierRuleKeyword = '';
    product.fixedSupplier = product.manualWholesaler;
  }
  persistSupplierSettingsLocally(new Date().toISOString());
  void syncSupplierSettingsToSupabase();
}

function productManufacturerKeys(product) {
  return [
    `id:${String(product?.id || '').trim()}`,
    `code:${canonical(product?.code || '')}`,
  ].filter((key) => !key.endsWith(':'));
}

function manufacturerFromSettings(product) {
  const map = state.productManufacturers || {};
  for (const key of productManufacturerKeys(product)) {
    if (map[key]) return map[key];
  }
  return '';
}

function restoreProductManufacturer(product, overwrite = false) {
  if (!product) return '';
  const stored = manufacturerFromSettings(product);
  if (stored && (overwrite || !String(product.manufacturer || '').trim()))
    product.manufacturer = stored;
  return String(product.manufacturer || '').trim();
}

function collectProductManufacturers(products = state.master, { sync = true } = {}) {
  const next = normalizeProductManufacturers(state.productManufacturers);
  for (const product of products || []) {
    const manufacturer = String(product?.manufacturer || '').trim();
    if (!manufacturer) continue;
    for (const key of productManufacturerKeys(product)) next[key] = manufacturer;
  }
  if (JSON.stringify(next) === JSON.stringify(state.productManufacturers)) return false;
  state.productManufacturers = next;
  persistSupplierSettingsLocally(new Date().toISOString());
  if (sync) void syncSupplierSettingsToSupabase();
  return true;
}

function supplierSettingsRow() {
  const updatedAt = localStorage.getItem(SUPPLIER_PRIORITY_UPDATED_KEY) || new Date().toISOString();
  return {
    id: SUPPLIER_SETTINGS_PRODUCT_ID,
    room_key: state.syncConfig.roomKey,
    drug_name: JSON.stringify({
      type: SUPPLIER_SETTINGS_MARKER,
      supplierPriority: enabledSupplierPriority(),
      supplierRules: normalizeSupplierRules(state.supplierRules),
      ...(Object.values(state.supplierFinance || {}).some(entries => Object.keys(entries).length) ? { supplierFinance: normalizeSupplierFinance(state.supplierFinance) } : {}),
      gtinPackaging: normalizeGtinPackaging(state.gtinPackaging),
      cartHistory: normalizeCartHistory(state.cartHistory),
      supplierRuleStates: readSupplierRuleStates(state.supplierRules),
      barcodePacks: normalizeBarcodePackMap(state.barcodePacks),
      barcodePackVerified: normalizeBarcodePackVerified(
        state.barcodePackVerified,
        state.barcodePacks,
      ),
      productManufacturers: normalizeProductManufacturers(state.productManufacturers),
      packProductSettings: normalizePackProductSettings({
        ...state.packProductSettings,
        ...Object.fromEntries(
          state.master
            .filter((product) => Object.keys(product.packSettings || {}).length)
            .map((product) => [product.id, product.packSettings]),
        ),
      }),
      unitPrices: normalizeUnitPrices(state.unitPrices),
      supplierMatchMappings: normalizeSupplierMatchMappings(state.supplierMatchMappings),
      manualWholesalers: normalizeManualWholesalers(state.manualWholesalers),
    }),
    order_mode: 'manual',
    allowed_units: [],
    wholesaler: '',
    insurance_code: '__CLOVER_SETTINGS__',
    updated_at: updatedAt,
  };
}

function saveSupplierMatchMapping(mapping) {
  const key = supplierMatchKey(mapping?.supplier, mapping?.code, mapping?.pack);
  if (!key) return false;
  state.supplierMatchMappings = normalizeSupplierMatchMappings({
    ...state.supplierMatchMappings,
    [key]: mapping,
  });
  const updatedAt = new Date().toISOString();
  persistSupplierSettingsLocally(updatedAt);
  return true;
}

function saveSupplierRules() {
  recordSupplierRuleChanges();
  state.supplierRules = normalizeSupplierRules(state.supplierRules);
  const updatedAt = new Date().toISOString();
  persistSupplierSettingsLocally(updatedAt);
  renderSupplierRules();
  syncSupplierSettingsToSupabase();
}

function saveBarcodePackMapping(code, pack) {
  const key = normalizeBarcodeKey(code),
    unit = String(pack || '').trim();
  if (!key || !unit) return false;
  const changed = state.barcodePacks[key] !== unit || state.barcodePackVerified[key] !== unit;
  if (!changed) return false;
  state.barcodePacks = { ...state.barcodePacks, [key]: unit };
  state.barcodePackVerified = { ...state.barcodePackVerified, [key]: unit };
  const updatedAt = new Date().toISOString();
  persistSupplierSettingsLocally(updatedAt);
  void syncSupplierSettingsToSupabase();
  return true;
}

function saveSupplierPriority() {
  state.supplierPriority = normalizeSupplierPriority(state.supplierPriority);
  const updatedAt = new Date().toISOString();
  persistSupplierSettingsLocally(updatedAt);
  renderSupplierPriority();
  renderVendorCartGroups(readyCartOrders());
  syncSupplierSettingsToSupabase();
}

function enabledSupplierPriority() {
  return normalizeSupplierPriority(state.supplierPriority);
}

function isSupplierSettingsRow(row) {
  return row?.id === SUPPLIER_SETTINGS_PRODUCT_ID || row?.insurance_code === '__CLOVER_SETTINGS__';
}

function decodeSupplierSettingsRow(row) {
  try {
    const payload = JSON.parse(row?.drug_name || '{}');
    return payload?.type === SUPPLIER_SETTINGS_MARKER ? payload : null;
  } catch {
    return null;
  }
}

function applySupplierSettingsPayload(payload, updatedAt) {
  if (!payload || typeof payload !== 'object') return false;
  mergeGtinPackaging(payload.gtinPackaging);
  mergeCartHistory(payload.cartHistory);
  mergeSupplierFinance(payload.supplierFinance);
  state.supplierPriority = normalizeSupplierPriority(payload.supplierPriority);
  state.supplierRules = mergeSyncedSupplierRules(payload).rules;
  if (Object.hasOwn(payload, 'supplierMatchMappings'))
    state.supplierMatchMappings = normalizeSupplierMatchMappings(payload.supplierMatchMappings);
  if (Object.hasOwn(payload, 'manualWholesalers'))
    state.manualWholesalers = normalizeManualWholesalers(payload.manualWholesalers);
  if (Object.hasOwn(payload, 'packProductSettings')) {
    state.packProductSettings = normalizePackProductSettings(payload.packProductSettings);
    for (const product of state.master) {
      const settings = state.packProductSettings[product.id];
      if (settings) product.packSettings = { ...(product.packSettings || {}), ...settings };
    }
  }

  state.barcodePacks = normalizeBarcodePackMap(payload.barcodePacks);
  state.barcodePackVerified = normalizeBarcodePackVerified(
    payload.barcodePackVerified,
    state.barcodePacks,
  );
  state.productManufacturers = Object.prototype.hasOwnProperty.call(payload, 'productManufacturers')
    ? normalizeProductManufacturers(payload.productManufacturers)
    : normalizeProductManufacturers(state.productManufacturers);
  if (Object.prototype.hasOwnProperty.call(payload, 'unitPrices'))
    state.unitPrices = mergeUnitPrices(state.unitPrices, payload.unitPrices);
  clearConfirmedNoInsurancePrices();
  persistSupplierSettingsLocally(updatedAt || new Date().toISOString());
  for (const product of state.master) {
    restoreProductManufacturer(product, true);
    restoreManualWholesaler(product);
  }
  applySupplierRulesToMaster({ notify: false });
  applySupplierRulesToOrders();
  storeMasterCache();
  renderMaster();
  updateCounts();
  localStorage.setItem(SUPPLIER_SETTINGS_MIGRATED_KEY, '1');
  renderSupplierPriority();
  renderSupplierRules();
  renderVendorCartGroups(readyCartOrders());
  return true;
}

function mergeSupplierRules(localRules, remoteRules) {
  const merged = normalizeSupplierRules(remoteRules),
    byKeyword = new Map(merged.map((rule, index) => [canonical(rule.keyword), index]));
  for (const rule of normalizeSupplierRules(localRules)) {
    const key = canonical(rule.keyword);
    if (byKeyword.has(key)) merged[byKeyword.get(key)] = rule;
    else {
      byKeyword.set(key, merged.length);
      merged.push(rule);
    }
  }
  return merged;
}

async function syncSupplierSettingsToSupabase() {
  if (state.syncServerResetting) return false;
  if (!state.syncClient) return;
  state.supplierPriorityQueue = state.supplierPriorityQueue
    .then(async () => {
      const client = state.syncClient, roomKey = state.syncConfig.roomKey;
      if (!client) return false;
      const { data: latest, error: readError } = await client.from('pharmacy_master').select('*')
        .eq('id', SUPPLIER_SETTINGS_PRODUCT_ID).eq('room_key', roomKey).maybeSingle();
      if (readError) throw readError;
      if (state.syncClient !== client || state.syncConfig.roomKey !== roomKey) return false;
      const latestPayload = decodeSupplierSettingsRow(latest) || {};
      mergeGtinPackaging(latestPayload.gtinPackaging);
      mergeCartHistory(latestPayload.cartHistory);
      const financeMerge = mergeSupplierFinance(latestPayload.supplierFinance);
      if (financeMerge.changed) renderVendorCartGroups(readyCartOrders());
      state.supplierRules = mergeSyncedSupplierRules(latestPayload).rules;
      localStorage.setItem(SUPPLIER_RULES_KEY, JSON.stringify(state.supplierRules));
      renderSupplierRules();
      const sent = supplierSettingsRow();
      const { data, error } = await client
        .from('pharmacy_master')
        .upsert(serverTimedSyncRow('pharmacy_master', sent), { onConflict: 'id' }).select('updated_at');
      if (error) throw error;
      if (data?.[0]?.updated_at && syncRowContent(supplierSettingsRow()) === syncRowContent(sent))
        localStorage.setItem(SUPPLIER_PRIORITY_UPDATED_KEY, data[0].updated_at);
      localStorage.setItem(SUPPLIER_SETTINGS_MIGRATED_KEY, '1');
      return true;
    })
    .catch((error) => {
      console.warn('Supabase 거래처 설정 저장 실패', error.message);
      return false;
    });
  return state.supplierPriorityQueue;
}

async function reconcileSupplierSettingsRow(row) {
  const migrated = localStorage.getItem(SUPPLIER_SETTINGS_MIGRATED_KEY) === '1';
  if (!migrated || !row) collectProductManufacturers(state.master, { sync: false });
  const localTime = Date.parse(localStorage.getItem(SUPPLIER_PRIORITY_UPDATED_KEY) || '') || 0;
  const hasLocalSettings =
    state.supplierRules.length > 0 ||
    Object.keys(state.barcodePacks).length > 0 ||
    Object.keys(state.productManufacturers).length > 0 ||
    Object.keys(state.supplierMatchMappings).length > 0 ||
    Object.keys(state.manualWholesalers).length > 0 ||
    localTime > 0;
  if (!row) {
    applySupplierRulesToMaster({ notify: false });
    await syncSupplierSettingsToSupabase();
    return;
  }
  const remote = decodeSupplierSettingsRow(row) || {};
  if (mergeGtinPackaging(remote.gtinPackaging)) void syncSupplierSettingsToSupabase();
  const historyMerge = mergeCartHistory(remote.cartHistory);
  if (historyMerge.needsWriteBack) void syncSupplierSettingsToSupabase();
  const financeMerge = mergeSupplierFinance(remote.supplierFinance);
  if (financeMerge.changed) renderVendorCartGroups(readyCartOrders());
  if (financeMerge.needsWriteBack) void syncSupplierSettingsToSupabase();
  const mergedRules = mergeSyncedSupplierRules(remote);
  state.supplierRules = mergedRules.rules;
  localStorage.setItem(SUPPLIER_RULES_KEY, JSON.stringify(state.supplierRules));
  renderSupplierRules();
  // Heal older full snapshots that omitted rules; only explicit per-rule deletes remove them.
  if (mergedRules.needsWriteBack) void syncSupplierSettingsToSupabase();
  const migrateRemotePriority = hasLegacyDefaultSupplierPriority(remote.supplierPriority);
  if (!migrated && hasLocalSettings) {
    const remoteTime = Date.parse(row.updated_at || '') || 0,
      localWins = localTime >= remoteTime;
    state.supplierPriority = localWins
      ? normalizeSupplierPriority(state.supplierPriority)
      : normalizeSupplierPriority(remote.supplierPriority);
    state.supplierRules = mergedRules.rules;

    state.barcodePacks = {
      ...normalizeBarcodePackMap(remote.barcodePacks),
      ...normalizeBarcodePackMap(state.barcodePacks),
    };
    state.barcodePackVerified = normalizeBarcodePackVerified(
      {
        ...normalizeBarcodePackVerified(remote.barcodePackVerified, state.barcodePacks),
        ...normalizeBarcodePackVerified(state.barcodePackVerified, state.barcodePacks),
      },
      state.barcodePacks,
    );
    state.productManufacturers = {
      ...normalizeProductManufacturers(remote.productManufacturers),
      ...normalizeProductManufacturers(state.productManufacturers),
    };
    state.unitPrices = mergeUnitPrices(remote.unitPrices, state.unitPrices);
    state.supplierMatchMappings = {
      ...normalizeSupplierMatchMappings(remote.supplierMatchMappings),
      ...normalizeSupplierMatchMappings(state.supplierMatchMappings),
    };
    state.manualWholesalers = {
      ...normalizeManualWholesalers(remote.manualWholesalers),
      ...normalizeManualWholesalers(state.manualWholesalers),
    };
    const updatedAt = new Date(Math.max(Date.now(), remoteTime, localTime + 1)).toISOString();
    persistSupplierSettingsLocally(updatedAt);
    for (const product of state.master) {
      restoreProductManufacturer(product, true);
      restoreManualWholesaler(product);
    }
    applySupplierRulesToMaster({ notify: false });
    storeMasterCache();
    renderMaster();
    updateCounts();
    renderSupplierPriority();
    renderSupplierRules();
    renderVendorCartGroups(readyCartOrders());
    await syncSupplierSettingsToSupabase();
    return;
  }
  const remoteTime = Date.parse(row.updated_at || '') || 0;
  if (!migrated || remoteTime > localTime) {
    applySupplierSettingsPayload(remote, row.updated_at);
    if (migrateRemotePriority) {
      const updatedAt = new Date(Math.max(Date.now(), remoteTime + 1)).toISOString();
      persistSupplierSettingsLocally(updatedAt);
      await syncSupplierSettingsToSupabase();
    }
    return;
  }
  const mergedUnitPrices = mergeUnitPrices(remote.unitPrices, state.unitPrices);
  const pricesChanged = JSON.stringify(mergedUnitPrices) !== JSON.stringify(state.unitPrices);
  if (pricesChanged) {
    state.unitPrices = mergedUnitPrices;
    const updatedAt = new Date(Math.max(Date.now(), remoteTime, localTime + 1)).toISOString();
    persistSupplierSettingsLocally(updatedAt);
    renderVendorCartGroups(readyCartOrders());
    await syncSupplierSettingsToSupabase();
    return;
  }
  const mergedMatchMappings = {
    ...normalizeSupplierMatchMappings(remote.supplierMatchMappings),
    ...normalizeSupplierMatchMappings(state.supplierMatchMappings),
  };
  if (JSON.stringify(mergedMatchMappings) !== JSON.stringify(state.supplierMatchMappings)) {
    state.supplierMatchMappings = mergedMatchMappings;
    const updatedAt = new Date(Math.max(Date.now(), remoteTime, localTime + 1)).toISOString();
    persistSupplierSettingsLocally(updatedAt);
    await syncSupplierSettingsToSupabase();
    return;
  }
  const mergedManualWholesalers = {
    ...normalizeManualWholesalers(remote.manualWholesalers),
    ...normalizeManualWholesalers(state.manualWholesalers),
  };
  if (JSON.stringify(mergedManualWholesalers) !== JSON.stringify(state.manualWholesalers)) {
    state.manualWholesalers = mergedManualWholesalers;
    for (const product of state.master) restoreManualWholesaler(product);
    const updatedAt = new Date(Math.max(Date.now(), remoteTime, localTime + 1)).toISOString();
    persistSupplierSettingsLocally(updatedAt);
    storeMasterCache();
    renderMaster();
    await syncSupplierSettingsToSupabase();
    return;
  }
  if (localTime > remoteTime) await syncSupplierSettingsToSupabase();
}

function normalizeOrderSupplier(value) {
  const raw = String(value || '').trim();
  const key = canonical(raw);
  if (key.includes('신덕') || key.includes('유팜몰') || key.includes('upharm')) return '신덕';
  if (key.includes('티제이') || key.includes('tjp') || key.includes('다람이')) return '티제이팜';
  if (key.includes('백제') || key.includes('ibjp')) return '백제약품';
  if (key.includes('청원') || key.includes('chungone')) return '청원양행';
  if (key.includes('지오팜') || key.includes('geopharm')) return '지오팜';
  return raw;
}

function normalizeAttemptedSuppliers(value) {
  return [
    ...new Set(
      (Array.isArray(value) ? value : [])
        .map(normalizeOrderSupplier)
        .filter((supplier) => ORDER_SUPPLIERS.includes(supplier)),
    ),
  ];
}

function supplierRuleFor(productOrName) {
  const product =
    typeof productOrName === 'string'
      ? findProduct({ name: productOrName }) || { name: productOrName }
      : productOrName;
  return supplierRuleForCompiled(product, compiledSupplierRules());
}

function compiledSupplierRules() {
  if (supplierRuleSource === state.supplierRules) return compiledSupplierRuleIndex;
  const rules = (state.supplierRules || [])
      .map((value) => ({ key: canonical(value.keyword), value }))
      .filter((rule) => rule.key),
    nodes = [{ next: new Map(), fail: 0, bestIndex: Number.POSITIVE_INFINITY }];
  rules.forEach((rule, index) => {
    let node = 0;
    for (const char of rule.key) {
      let next = nodes[node].next.get(char);
      if (next === undefined) {
        next = nodes.length;
        nodes[node].next.set(char, next);
        nodes.push({ next: new Map(), fail: 0, bestIndex: Number.POSITIVE_INFINITY });
      }
      node = next;
    }
    nodes[node].bestIndex = Math.min(nodes[node].bestIndex, index);
  });
  const queue = [];
  for (const child of nodes[0].next.values()) queue.push(child);
  for (let head = 0; head < queue.length; head++) {
    const parent = queue[head];
    for (const [char, child] of nodes[parent].next) {
      let fallback = nodes[parent].fail;
      while (fallback && !nodes[fallback].next.has(char)) fallback = nodes[fallback].fail;
      nodes[child].fail = nodes[fallback].next.get(char) ?? 0;
      nodes[child].bestIndex = Math.min(nodes[child].bestIndex, nodes[nodes[child].fail].bestIndex);
      queue.push(child);
    }
  }
  compiledSupplierRuleIndex = { rules, nodes };
  supplierRuleSource = state.supplierRules;
  return compiledSupplierRuleIndex;
}

function findCompiledSupplierRule(text, index = compiledSupplierRules()) {
  if (index.rules.length <= 8) {
    for (const rule of index.rules) if (text.includes(rule.key)) return rule.value;
    return null;
  }
  let node = 0,
    best = Number.POSITIVE_INFINITY;
  for (const char of text) {
    while (node && !index.nodes[node].next.has(char)) node = index.nodes[node].fail;
    node = index.nodes[node].next.get(char) ?? 0;
    best = Math.min(best, index.nodes[node].bestIndex);
  }
  return Number.isFinite(best) ? index.rules[best].value : null;
}

function defaultOrderSupplier(productOrName, explicit = '', pack = '') {
  if (explicit) return normalizeOrderSupplier(explicit);
  if (supplierRoutingPolicy(productOrName, pack) === 'compare') return FALLBACK_SUPPLIERS[0];
  return (
    configuredManualWholesaler(productOrName, pack) ||
    supplierRuleFor(productOrName)?.supplier ||
    '신덕'
  );
}

function applySupplierRulesToOrders(
  orders = state.orders,
  matchedRules = null,
  { persist = true } = {},
) {
  const changed = [],
    productsById = buildMasterIndex().byId,
    rules = compiledSupplierRules();
  for (const order of orders || []) {
    if (!isPendingOrder(order) || isGloballyOutOfStock(order) || pendingCartRequest(order.id))
      continue;
    const product =
      (String(order.code || '').trim() ? findProduct(order) : productsById.get(order.productId)) ||
      findProduct(order);
    const policy = supplierRoutingPolicy(product, order.pack);
    if (policy && errorResolutionKind(order) === 'cart-confirmation') continue;
    if (order.supplierManuallySelected && !order.supplierRuleKeyword && !policy) continue;
    const manualSupplier = configuredManualWholesaler(product, order.pack),
      rule =
        policy ? null : product && matchedRules?.has(product.id)
          ? matchedRules.get(product.id)
          : supplierRuleForCompiled(product || order, rules);
    const supplier = policy === 'compare' ? FALLBACK_SUPPLIERS[0] : manualSupplier || rule?.supplier || (order.supplierRuleKeyword ? '신덕' : '');
    if (!supplier) continue;
    const keyword = manualSupplier ? '' : rule?.keyword || '',
      fixed = !!(manualSupplier || rule),
      manual = !!manualSupplier;
    const supplierChanged = normalizeOrderSupplier(order.supplier) !== supplier;
    if (
      !supplierChanged &&
      order.supplierRuleKeyword === keyword &&
      !!order.fixedSupplier === fixed &&
      !!order.supplierManuallySelected === manual &&
      (!policy || !!order.lowestPriceCompare === (policy === 'compare'))
    )
      continue;
    order.supplier = supplier;
    if (policy) { order.lowestPriceCompare = policy === 'compare'; order.orderType = policy === 'compare' ? 'lowest_price' : 'manual'; }
    order.fixedSupplier = fixed;
    order.supplierManuallySelected = manual;
    order.supplierRuleKeyword = keyword;
    if (supplier === EXCLUSIVE_SUPPLIER) {
      order.lowestPriceCompare = false;
      if (order.orderType === 'lowest_price') order.orderType = 'manual';
    }
    if (supplierChanged) {
      order.attemptedSuppliers = [];
      order.retryExhausted = false;
      order.extensionMessage = '';
      order.matchCandidates = [];
      delete order.stockOffers;
      delete order.supplierFailures;
      order.status = orderCanEnterCart(order) ? '확정' : '검토 필요';
    }
    order.updatedAt = new Date().toISOString();
    changed.push(order.id);
  }
  if (persist && changed.length) saveOrders(changed);
  return changed;
}

function supplierRuleForCompiled(product, rules, restore = true) {
  if (!product) return null;
  if (restore) restoreProductManufacturer(product, true);
  const names = [product.name, ...(product.aliases || [])].flatMap(medicineNameVariants),
    manufacturer = product.manufacturer || '';
  const text = canonical(
    [
      product.code,
      manufacturer,
      ...names,
      ...names.map((name) => `${manufacturer} ${name}`),
      ...names.map((name) => `${name} ${manufacturer}`),
    ]
      .filter(Boolean)
      .join('|'),
  );
  return findCompiledSupplierRule(text, rules);
}

function renderSupplierRules() {
  const query = $('supplier-rule-keyword')?.value || '';
  renderSupplierRuleKeywordOptions(query);
  const target = $('supplier-rules-list');
  if (!target) return;
  const rules = state.supplierRules.map((rule, index) => ({ rule, index }));
  target.innerHTML =
    rules
      .map(
        ({ rule, index }) =>
          `<div class="supplier-rule-row"><strong>${escapeHtml(rule.keyword)}</strong><span>→ ${escapeHtml(rule.supplier)}</span><button type="button" class="text-button" data-rule-edit="${index}">수정</button><button type="button" class="text-button danger-text" data-rule-delete="${index}">삭제</button></div>`,
      )
      .join('') || '<p class="list-empty">등록된 거래처 규칙이 없습니다.</p>';
  target.querySelectorAll('[data-rule-edit]').forEach(
    (button) =>
      (button.onclick = () => {
        const rule = state.supplierRules[Number(button.dataset.ruleEdit)];
        $('supplier-rule-keyword').value = rule.keyword;
        $('supplier-rule-vendor').value = rule.supplier;
        $('supplier-rule-save').dataset.editIndex = button.dataset.ruleEdit;
        $('supplier-rule-save').dataset.editKeyword = canonical(rule.keyword);
        $('supplier-rule-save').textContent = '규칙 수정';
        renderSupplierRules();
        $('supplier-rule-keyword').focus();
      }),
  );
  target
    .querySelectorAll('[data-rule-delete]')
    .forEach(
      (button) => (button.onclick = () => removeSupplierRules([Number(button.dataset.ruleDelete)])),
    );
}

function supplierRuleKeywordCandidates(query = '') {
  const term = canonical(String(query).normalize('NFKC')), candidates = new Map();
  for (const product of state.master) {
    for (const [value, kind] of [[product.name, '약품'], [product.manufacturer || manufacturerFromSettings(product), '제약사']]) {
      const text = String(value || '').trim(), key = canonical(text.normalize('NFKC'));
      if (text && key && (!term || key.includes(term)) && !candidates.has(key)) candidates.set(key, { value: text, kind });
    }
  }
  return [...candidates.values()].sort((a,b)=>{
    const rank = value => canonical(value) === term ? 0 : canonical(value).startsWith(term) ? 1 : 2;
    return rank(a.value)-rank(b.value) || a.value.localeCompare(b.value,'ko');
  }).slice(0,60);
}
function hideSupplierRuleKeywordOptions() {
  const target = $('supplier-rule-keyword-options'), input = $('supplier-rule-keyword');
  if (target) target.hidden = true;
  if (input) { input.setAttribute('aria-expanded','false'); input.removeAttribute?.('aria-activedescendant'); input.dataset.ruleOptionIndex = '-1'; }
}
function chooseSupplierRuleKeyword(index) {
  const input = $('supplier-rule-keyword'), candidate = supplierRuleKeywordCandidates(input?.value || '')[index];
  if (!candidate || !input) return false;
  input.value = candidate.value;
  input.focus?.();
  input.dataset.ruleOptionsClosed = 'true';
  hideSupplierRuleKeywordOptions();
  return true;
}
function renderSupplierRuleKeywordOptions(query = '') {
  const target = $('supplier-rule-keyword-options'), input = $('supplier-rule-keyword');
  if (!target || !input) return;
  const candidates = supplierRuleKeywordCandidates(query);
  target.innerHTML = candidates.length ? candidates.map((entry,index)=>
    `<button type="button" role="option" aria-selected="false" tabindex="-1" id="supplier-rule-option-${index}" data-rule-keyword-index="${index}"><strong>${escapeHtml(entry.value)}</strong><small>${entry.kind}</small></button>`
  ).join('') : '<p class="supplier-rule-no-results" role="status">일치하는 등록 약품명·제약사가 없습니다.</p>';
  target.querySelectorAll('[data-rule-keyword-index]').forEach(button=>{
    button.onmousedown = event => event.preventDefault();
    button.onclick = () => chooseSupplierRuleKeyword(Number(button.dataset.ruleKeywordIndex));
  });
  const show = document.activeElement === input && input.dataset.ruleOptionsClosed !== 'true';
  target.hidden = !show;
  input.setAttribute('aria-expanded',String(show));
  input.dataset.ruleOptionIndex = '-1';
  input.removeAttribute?.('aria-activedescendant');
}
function handleSupplierRuleKeywordKeydown(event) {
  const input = $('supplier-rule-keyword'), target = $('supplier-rule-keyword-options');
  if (event.isComposing || event.keyCode === 229 || state.composing) return;
  if (event.key === 'Escape') { event.preventDefault(); input.dataset.ruleOptionsClosed = 'true'; hideSupplierRuleKeywordOptions(); return; }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    if (target.hidden) { input.dataset.ruleOptionsClosed = 'false'; renderSupplierRuleKeywordOptions(input.value); }
    const count = supplierRuleKeywordCandidates(input.value).length;
    if (!count) return;
    const previous = Number(input.dataset.ruleOptionIndex ?? -1),
      index = previous < 0 ? event.key === 'ArrowDown' ? 0 : count-1 : (previous+(event.key === 'ArrowDown' ? 1 : -1)+count)%count;
    input.dataset.ruleOptionIndex = String(index);
    input.setAttribute('aria-activedescendant',`supplier-rule-option-${index}`);
    target.querySelectorAll('[data-rule-keyword-index]').forEach((button,i)=>{
      button.setAttribute('aria-selected',String(i===index));
      if (i===index) button.scrollIntoView?.({block:'nearest'});
    });
  } else if (event.key === 'Enter') {
    event.preventDefault();
    if (!target.hidden && chooseSupplierRuleKeyword(Math.max(0,Number(input.dataset.ruleOptionIndex ?? -1)))) return;
    saveSupplierRule();
  }
}

function removeSupplierRules(indexes) {
  const removed = indexes.map((index) => state.supplierRules[index]).filter(Boolean);
  if (!removed.length) return;
  state.supplierRules = state.supplierRules.filter((_, index) => !indexes.includes(index));
  saveSupplierRules();
  applySupplierRulesToMaster({ notify: false });
}

function renderSupplierPriority() {
  const target = $('supplier-priority-list');
  if (!target) return;
  state.supplierPriority = normalizeSupplierPriority(state.supplierPriority);
  target.innerHTML = state.supplierPriority
    .map(
      (supplier, index) =>
        `<div class="priority-row"><strong>${escapeHtml(supplier)}</strong><label class="priority-select-label"><span class="sr-only">${escapeHtml(supplier)} 순위</span><select class="priority-select" data-priority-supplier="${escapeHtml(supplier)}" aria-label="${escapeHtml(supplier)} 순위">${state.supplierPriority.map((_, rank) => `<option value="${rank + 1}" ${index === rank ? 'selected' : ''}>${rank + 1}순위</option>`).join('')}</select></label></div>`,
    )
    .join('');
  target.querySelectorAll('[data-priority-supplier]').forEach(
    (select) =>
      (select.onchange = () => {
        const currentIndex = state.supplierPriority.indexOf(select.dataset.prioritySupplier),
          nextIndex = Number(select.value) - 1;
        if (
          currentIndex < 0 ||
          nextIndex < 0 ||
          nextIndex >= state.supplierPriority.length ||
          currentIndex === nextIndex
        )
          return;
        const [supplier] = state.supplierPriority.splice(currentIndex, 1);
        state.supplierPriority.splice(nextIndex, 0, supplier);
        saveSupplierPriority();
      }),
  );
}

function saveSupplierRule() {
  const keyword = $('supplier-rule-keyword').value.trim(),
    supplier = $('supplier-rule-vendor').value;
  if (!keyword || !ORDER_SUPPLIERS.includes(supplier))
    return toast('keyword와 지정 도매처를 선택해주세요.');
  const editing = $('supplier-rule-save').dataset,
    index = editing.editKeyword ? state.supplierRules.findIndex(rule => canonical(rule.keyword) === editing.editKeyword) : Number(editing.editIndex);
  const duplicate = state.supplierRules.findIndex(
    (item, i) => i !== index && canonical(item.keyword) === canonical(keyword),
  );
  if (duplicate >= 0) return toast('같은 keyword 규칙이 이미 등록되어 있습니다.');
  const rule = { keyword, supplier, fixed: true };
  if (Number.isInteger(index) && index >= 0 && index < state.supplierRules.length)
    state.supplierRules[index] = rule;
  else state.supplierRules.push(rule);
  delete $('supplier-rule-save').dataset.editIndex;
  delete $('supplier-rule-save').dataset.editKeyword;
  $('supplier-rule-save').textContent = '규칙 등록';
  $('supplier-rule-keyword').value = '';
  $('supplier-rule-vendor').value = '';
  saveSupplierRules();
  applySupplierRulesToMaster({ notify: false });
  toast('거래처 규칙을 저장하고 일치 품목에 적용했습니다.');
}

function applySupplierRulesToMaster({ notify = true } = {}) {
  const changed = [],
    matchedRules = new Map(),
    rules = compiledSupplierRules(),
    manufacturerMap = state.productManufacturers || {};
  let needsManufacturerCollect = false;
  for (const product of state.master) {
    restoreProductManufacturer(product, true);
    restoreManualWholesaler(product);
    const manufacturer = String(product.manufacturer || '').trim();
    if (
      manufacturer &&
      productManufacturerKeys(product).some((key) => manufacturerMap[key] !== manufacturer)
    )
      needsManufacturerCollect = true;
    const rule = supplierRuleForCompiled(product, rules, false);
    if (rule) matchedRules.set(product.id, rule);
    if (configuredManualWholesaler(product)) continue;
    if (rule) {
      if (
        product.supplier === rule.supplier &&
        product.supplierSource === 'rule' &&
        product.supplierRuleKeyword === rule.keyword &&
        product.fixedSupplier &&
        !product.manualWholesaler
      )
        continue;
      product.supplier = rule.supplier;
      product.supplierSource = 'rule';
      product.supplierRuleKeyword = rule.keyword;
      product.manualWholesaler = false;
      product.fixedSupplier = true;
      changed.push(product.id);
    } else if (product.supplierSource === 'rule' || product.supplierRuleKeyword) {
      product.supplier = '신덕';
      product.supplierSource = 'default';
      product.supplierRuleKeyword = '';
      product.manualWholesaler = false;
      product.fixedSupplier = false;
      changed.push(product.id);
    }
  }
  if (changed.length) {
    saveMaster(changed, { deduplicate: false, collectManufacturers: needsManufacturerCollect });
    if (notify) toast(`${changed.length}개 품목에 거래처 규칙을 적용했습니다.`);
  } else if (notify) toast('적용할 약품이 없습니다.');
  applySupplierRulesToOrders(state.orders, matchedRules);
  return changed;
}
