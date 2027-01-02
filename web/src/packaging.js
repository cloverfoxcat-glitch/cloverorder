// Physical package identity is independent of EDI, display names and insurance prices.
function normalizeGtin14(value) {
  const text = String(value || '').normalize('NFKC').trim();
  return /^\d{13}$/.test(text) ? '0'+text : /^\d{14}$/.test(text) ? text : '';
}
function scannedGtin14(value) { return normalizeGtin14(extractScannedCode(value)); }
function normalizePackType(value) { return ['PTP', 'B'].includes(value) ? value : ''; }
function packageIdentity(value) {
  return { gtin14: normalizeGtin14(value?.gtin14), packType: normalizePackType(value?.packType) };
}
function packagingKey(room = loadSyncConfig().roomKey) { return `cloverorder.gtin-packaging.v1:${room}`; }
function normalizeGtinPackaging(value) {
  const result = {};
  for (const [key, entry] of Object.entries(value && typeof value === 'object' && !Array.isArray(value) ? value : {})) {
    const gtin = normalizeGtin14(key);
    if (!gtin || !entry || typeof entry !== 'object') continue;
    if (result[gtin] && result[gtin].version > (Number(entry.version)||0)) continue;
    result[gtin] = { packType: normalizePackType(entry.packType), pack: normalizeOrderPack(entry.pack),
      version: Number.isSafeInteger(entry.version) && entry.version >= 0 ? entry.version : 0, actor: String(entry.actor || '').slice(0,160) };
  }
  return Object.fromEntries(Object.entries(result).sort(([a],[b])=>a.localeCompare(b)));
}
function loadGtinPackaging(room = loadSyncConfig().roomKey) {
  try { return normalizeGtinPackaging(JSON.parse(localStorage.getItem(packagingKey(room)) || '{}')); } catch { return {}; }
}
function mergeGtinPackaging(incoming) {
  const remote = normalizeGtinPackaging(incoming), result = {};
  for (const source of [state.gtinPackaging, loadGtinPackaging(state.syncConfig.roomKey), remote]) {
    for (const [gtin, entry] of Object.entries(normalizeGtinPackaging(source))) {
      const previous = result[gtin];
      if (!previous || entry.version > previous.version || entry.version === previous.version && JSON.stringify(entry) > JSON.stringify(previous)) result[gtin] = entry;
    }
  }
  state.gtinPackaging = normalizeGtinPackaging(result);
  localStorage.setItem(packagingKey(state.syncConfig.roomKey), JSON.stringify(state.gtinPackaging));
  applyGtinPackagingToOrders();
  return JSON.stringify(remote) !== JSON.stringify(state.gtinPackaging);
}
function scannedPackageIdentity(scanCode) {
  const gtin14 = scannedGtin14(scanCode);
  return { gtin14, packType: gtin14 ? normalizePackType(state.gtinPackaging?.[gtin14]?.packType) : '' };
}
function configuredPackageIdentity(value) {
  const identity = packageIdentity(value), config = state.gtinPackaging?.[identity.gtin14];
  if (config && (!config.pack || !value?.pack || canonical(config.pack) === canonical(value.pack))) identity.packType = normalizePackType(config.packType);
  return identity;
}
function applyGtinPackagingToOrders() {
  const changed = [];
  for (const order of state.orders) {
    if (!normalizeGtin14(order.gtin14) || pendingCartRequest(order.id) || preparingCartOrders.has(String(order.id))) continue;
    const identity = configuredPackageIdentity(order);
    if (identity.packType !== normalizePackType(order.packType)) { order.packType = identity.packType; changed.push(order.id); }
  }
  if (changed.length) { saveOrders(changed); refreshOrders(); }
  let queuedChanged = false;
  for (const order of state.duplicateQueue) {
    const identity = configuredPackageIdentity(order);
    if (identity.packType !== normalizePackType(order.packType)) { order.packType = identity.packType; queuedChanged = true; }
  }
  if (queuedChanged) persistIncomingOrderQueue();
}
function productPackagingGtins(product, pack, rawBarcodes) {
  const orders = [...state.orders, ...(state.monthOrders || [])].filter(order =>
    product && (order.productId === product.id || productCodeKey(product.code) && productCodeKey(product.code) === productCodeKey(order.code)) &&
    (!pack || canonical(order.pack) === canonical(pack)));
  const barcodes = [...list(rawBarcodes), ...(product?.barcodes || []), ...orders.map(order => order.gtin14)];
  return [...new Set(barcodes.map(scannedGtin14).filter(Boolean))].filter(gtin =>
    !pack || !state.gtinPackaging?.[gtin]?.pack || canonical(state.gtinPackaging[gtin].pack) === canonical(pack));
}
function packageIdentityMarkup(value, showGtin = false) {
  const running = value?.id && (pendingCartRequest(value.id) || preparingCartOrders.has(String(value.id)));
  const identity = running ? packageIdentity(value) : configuredPackageIdentity(value);
  if (!identity.gtin14 && !identity.packType) return '';
  return `${identity.packType ? `<em class="package-identity-badge" title="${identity.gtin14 ? `GTIN ${identity.gtin14}` : '포장형태'}">[${identity.packType === 'B' ? '병' : 'PTP'}]</em>` : ''}${showGtin && identity.gtin14 ? `<small class="package-gtin">GTIN ${identity.gtin14}</small>` : ''}`;
}
function preferredOrderContainer(order, product, pack) {
  const identity = packageIdentity(order);
  if (identity.packType) return identity.packType === 'PTP' ? 'ptp' : 'bottle';
  // An identified GTIN with unknown physical packaging must remain unassigned.
  return identity.gtin14 ? '' : packSettingsFor(product, pack)?.defaultContainer || '';
}
function renderGtinPackagingEditor() {
  const target = $('product-gtin-packaging');
  if (!target) return;
  const nodes = [...target.querySelectorAll('[data-gtin-type]')],
    originalTypes = Object.fromEntries(nodes.map(node=>[node.dataset.gtinType,node.dataset.originalType || ''])),
    drafts = Object.fromEntries(nodes.map(node=>[node.dataset.gtinType,node.value])),
    product = state.master.find(item => item.id === $('product-id').value),
    gtins = productPackagingGtins(product, $('product-pack-scope').value, $('product-barcodes').value);
  target.innerHTML = gtins.length ? `<h3>포장형태 (GTIN-14별)</h3><p class="small">GTIN별 실물 포장을 지정하세요. 번호만 보고 포장을 추측하지 않습니다.</p>${gtins.map(gtin=>{
    const selected = Object.hasOwn(drafts,gtin) ? drafts[gtin] : state.gtinPackaging?.[gtin]?.packType || '';
    return `<label class="gtin-packaging-row"><span>GTIN-14 <code>${gtin}</code></span><select aria-label="GTIN ${gtin} 포장형태" data-gtin-type="${gtin}"><option value="">미지정 · 담기 보류</option><option value="PTP" ${selected === 'PTP' ? 'selected' : ''}>PTP</option><option value="B" ${selected === 'B' ? 'selected' : ''}>병(B)</option></select></label>`;
  }).join('')}` : '<h3>포장형태 (GTIN-14별)</h3><p class="small">QR을 스캔하거나 Barcode/QR에 GTIN-14를 등록하면 포장형태를 지정할 수 있습니다.</p>';
  target.querySelectorAll('[data-gtin-type]').forEach(node => { node.dataset.originalType = Object.hasOwn(originalTypes,node.dataset.gtinType) ? originalTypes[node.dataset.gtinType] : state.gtinPackaging?.[node.dataset.gtinType]?.packType || ''; });
}
function saveGtinPackagingEditor() {
  if (!$('product-gtin-packaging')) return;
  mergeGtinPackaging();
  let version = Math.max(0,...Object.values(state.gtinPackaging).map(entry=>entry.version));
  const pack = $('product-pack-scope').value || (list($('product-packs').value).length === 1 ? list($('product-packs').value)[0] : '');
  $('product-gtin-packaging').querySelectorAll('[data-gtin-type]').forEach(node=>{
    const gtin = normalizeGtin14(node.dataset.gtinType), packType = normalizePackType(node.value), previous = state.gtinPackaging[gtin];
    if (node.value === node.dataset.originalType && previous) return;
    if (gtin && (!previous || previous.packType !== packType || pack && previous.pack !== normalizeOrderPack(pack)))
      state.gtinPackaging[gtin] = { packType, pack: normalizeOrderPack(pack || previous?.pack), version:++version, actor:`${getDeviceId()}:${crypto.randomUUID()}` };
  });
  localStorage.setItem(packagingKey(state.syncConfig.roomKey), JSON.stringify(state.gtinPackaging));
  applyGtinPackagingToOrders();
}
