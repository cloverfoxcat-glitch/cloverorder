// Physical package identity is independent of EDI, display names and insurance prices.
function normalizeGtin14(value) {
  const text = String(value || '').normalize('NFKC').trim();
  return /^\d{14}$/.test(text) ? text : '';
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
  return JSON.stringify(remote) !== JSON.stringify(state.gtinPackaging);
}
function scannedPackageIdentity(scanCode) {
  const gtin14 = scannedGtin14(scanCode);
  return { gtin14, packType: gtin14 ? normalizePackType(state.gtinPackaging?.[gtin14]?.packType) : '' };
}
function packageIdentityMarkup(value) {
  const identity = packageIdentity(value);
  if (!identity.gtin14 && !identity.packType) return '';
  return `${identity.packType ? `<em class="package-identity-badge">[${identity.packType === 'B' ? '병' : 'PTP'}]</em>` : ''}${identity.gtin14 ? `<small class="package-gtin">GTIN ${identity.gtin14}</small>` : ''}`;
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
  const drafts = Object.fromEntries([...target.querySelectorAll('[data-gtin-type]')].map(node=>[node.dataset.gtinType,node.value])),
    gtins = [...new Set(list($('product-barcodes').value).map(scannedGtin14).filter(Boolean))];
  target.innerHTML = gtins.length ? `<p class="small">GTIN별 실물 포장을 지정하세요. 번호만 보고 포장을 추측하지 않습니다.</p>${gtins.map(gtin=>{
    const selected = Object.hasOwn(drafts,gtin) ? drafts[gtin] : state.gtinPackaging?.[gtin]?.packType || '';
    return `<label class="gtin-packaging-row"><span>GTIN ${gtin}</span><select data-gtin-type="${gtin}"><option value="">미지정 · 담기 보류</option><option value="PTP" ${selected === 'PTP' ? 'selected' : ''}>PTP</option><option value="B" ${selected === 'B' ? 'selected' : ''}>병(B)</option></select></label>`;
  }).join('')}` : '';
}
function saveGtinPackagingEditor() {
  if (!$('product-gtin-packaging')) return;
  mergeGtinPackaging();
  let version = Math.max(0,...Object.values(state.gtinPackaging).map(entry=>entry.version));
  const pack = $('product-pack-scope').value || (list($('product-packs').value).length === 1 ? list($('product-packs').value)[0] : '');
  $('product-gtin-packaging').querySelectorAll('[data-gtin-type]').forEach(node=>{
    const gtin = normalizeGtin14(node.dataset.gtinType), packType = normalizePackType(node.value), previous = state.gtinPackaging[gtin];
    if (gtin && (!previous || previous.packType !== packType || pack && previous.pack !== normalizeOrderPack(pack)))
      state.gtinPackaging[gtin] = { packType, pack: normalizeOrderPack(pack || previous?.pack), version:++version, actor:`${getDeviceId()}:${crypto.randomUUID()}` };
  });
  localStorage.setItem(packagingKey(state.syncConfig.roomKey), JSON.stringify(state.gtinPackaging));
}
