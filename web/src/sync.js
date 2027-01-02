// Shared browser scope: sync. Built together as one classic script.

function loadSyncConfig() {
  try {
    return {
      url: DEFAULT_SUPABASE_URL,
      anonKey: '',
      roomKey: 'clover',
      ...JSON.parse(localStorage.getItem(SYNC_CONFIG_KEY) || '{}'),
    };
  } catch {
    return { url: DEFAULT_SUPABASE_URL, anonKey: '', roomKey: 'clover' };
  }
}

function rememberLocalEcho(kind, id, updatedAt) {
  if (!id || !updatedAt) return;
  const map = state.localEchoes[kind];
  let versions = map.get(id);
  if (!versions) {
    versions = new Map();
    map.set(id, versions);
  }
  const expiresAt = Date.now() + 15000;
  versions.set(updatedAt, expiresAt);
  setTimeout(() => {
    if (versions.get(updatedAt) !== expiresAt) return;
    versions.delete(updatedAt);
    if (!versions.size) map.delete(id);
  }, 15000);
}

function consumeLocalEcho(kind, row) {
  const versions = state.localEchoes[kind].get(row?.id);
  if (!versions || !row?.updated_at) return false;
  const incoming = Date.parse(row.updated_at);
  const match = [...versions].find(
    ([version, expiresAt]) => expiresAt > Date.now() && Date.parse(version) === incoming,
  );
  return !!match;
}

function syncStatus(label = '') {
  const online = globalThis.navigator?.onLine !== false,
    joined = String(state.syncChannel?.state || '').toLowerCase() === 'joined',
    socket = state.syncClient?.realtime?.isConnected?.() !== false,
    subscribed = online && socket && joined && state.syncRealtimeStatus === 'SUBSCRIBED',
    pending = new Set([...state.syncPendingOrders, ...loadPendingOrderUpserts(state.syncConfig.roomKey).map(row => row.order.id), ...state.syncPendingDeletes]).size + state.syncPendingMasters.size;
  let badge;
  if (!state.syncConfig.anonKey) badge = '이 기기에 저장';
  else if (!online) badge = '실시간 연결 끊김 · Offline';
  else if (state.orderOutboxWriteFailed) badge = '이 기기 주문 저장 오류';
  else if (state.syncDataError) badge = '서버 동기화 오류';
  else if (!subscribed) badge = state.syncRealtimeStatus === 'CONNECTING' ? '실시간 연결 중' : '실시간 연결 끊김';
  else if (state.syncInFlight || state.syncServerResetting || !state.syncSnapshotReady) badge = '서버 재조회 중';
  else if (state.deferredRemoteEvents.length) badge = '편집 종료 후 반영 대기';
  else if (pending) badge = `서버 전송 대기 ${pending}건`;
  else badge = '실시간 동기화 중';
  const connected = subscribed && state.syncSnapshotReady && !state.orderOutboxWriteFailed && !state.syncDataError && !state.syncInFlight && !state.syncServerResetting && !state.deferredRemoteEvents.length && !pending;
  state.syncReady = connected;
  if ($('sync-status')) {
    $('sync-status').textContent = state.syncDataError ? `서버 동기화 오류 · ${state.syncDataError}` : label || badge;
    $('sync-status').classList.toggle('is-online', connected);
  }
  if ($('local-badge-text')) $('local-badge-text').textContent = `실시간 동기화 ${connected ? 'O' : 'X'}`;
  if ($('local-badge')) {
    $('local-badge').classList.toggle('is-synced', connected);
    $('local-badge').title = `상태: ${badge} · 동기화 Code: ${state.syncConfig.roomKey} · 구독: ${state.syncRealtimeStatus} · 서버 조회: ${state.syncLastSnapshotAt || '미확인'}`;
  }
}

const syncFeatureChecks = new WeakMap();
async function ensureSyncFeatures(client) {
  if (!syncFeatureChecks.has(client)) syncFeatureChecks.set(client, Promise.all(
    ['pharmacy_master','pharmacy_orders'].map(async table => {
      const { error } = await client.from(table).select('deleted_at').limit(0);
      if (error && !['42703','PGRST204'].includes(error.code)) throw error;
      return [table, !error];
    }),
  ).then(Object.fromEntries).catch(error => { syncFeatureChecks.delete(client); throw error; }));
  const features = await syncFeatureChecks.get(client);
  if (state.syncClient === client) state.syncSoftDelete = features;
  return features;
}
function syncedDeleteQuery(table, client = state.syncClient) {
  const query = client.from(table);
  return state.syncSoftDelete?.[table] ? query.update({ deleted_at: new Date().toISOString() }) : query.delete();
}
function serverTimedSyncRow(table, row) {
  // The optional migration installs deleted_at and the server timestamp trigger together.
  if (!state.syncSoftDelete?.[table]) return row;
  const { updated_at, ...serverRow } = row;
  return serverRow;
}
function syncRowContent(row) {
  const { updated_at, deleted_at, ...content } = row;
  return JSON.stringify(content);
}
function rememberServerOrderVersions(rows) {
  const versions = new Map((rows || []).filter(row => !row.deleted_at).map(row => [row.id, row.updated_at])),
    key = `${ORDER_OUTBOX_PREFIX}${state.syncConfig.roomKey}`, outbox = loadOrderOutboxState(state.syncConfig.roomKey);
  for (const order of state.orders) if (versions.has(order.id)) {
    order.syncLocalCreate = false;
    order.syncServerUpdatedAt = versions.get(order.id);
  }
  if (outbox.pending.some(row => versions.has(row.order?.id)))
    localStorage.setItem(key, JSON.stringify({ ...outbox, incoming: [], pending: outbox.pending.map(row => versions.has(row.order?.id)
      ? { ...row, order: { ...row.order, syncLocalCreate: false, syncServerUpdatedAt: versions.get(row.order.id) } } : row) }));
}
function adoptServerWrites(kind, sent, received) {
  if (kind === 'orders') rememberServerOrderVersions(received);
  const serialize = kind === 'orders' ? orderToRow : masterToRow,
    source = kind === 'orders' ? state.orders : state.master,
    sentById = new Map(sent.map(row => [row.id, row])), confirmed = [];
  for (const row of received || []) {
    if (row.deleted_at) {
      if (kind === 'orders') markOrdersDeleted([row.id]);
      else { state.master = state.master.filter(item => item.id !== row.id); state.syncPendingMasters.delete(row.id); }
      continue;
    }
    const current = source.find(item => item.id === row.id), previous = sentById.get(row.id);
    if (!current || !previous || syncRowContent(serialize(current)) !== syncRowContent(previous)) continue;
    if (row.updated_at) { current.updatedAt = row.updated_at; rememberLocalEcho(kind, row.id, row.updated_at); }
    confirmed.push(row.id);
  }
  if (kind === 'orders') cacheOrders(); else storeMasterCache();
  return confirmed;
}
function pendingLocalOrder(id) {
  return state.syncPendingOrders.has(id) || loadPendingOrderUpserts(state.syncConfig.roomKey).some(row => row.order.id === id);
}
function requestSyncResync() {
  if (!state.syncClient && !state.syncConfig.anonKey) return;
  state.syncResyncRequested = true;
  if (state.syncResyncTimer) return;
  state.syncResyncTimer = setTimeout(async () => {
    state.syncResyncTimer = null;
    if (state.syncInFlight) { await state.syncInFlight.catch(() => {}); }
    if (!state.syncResyncRequested || !state.syncConfig.anonKey) return;
    state.syncResyncRequested = false;
    state.monthOrdersKey = '';
    await syncNow();
  }, 150);
}

function orderToRow(order) {
  const product = state.master.find((item) => item.id === order.productId),
    orderCode = String(order.code || product?.code || '').trim(),
    lowestPriceCompare = orderNeedsLowestPriceCompare({ ...order, code: orderCode });
  const baseStatus = order.cartedAt
    ? `장바구니 담기 완료 · ${order.cartedAt} · ${order.cartedSupplier || order.supplier || ''}`
    : order.extensionMessage && !order.cartedAt
      ? `${order.status || '검토 필요'} · ${order.extensionMessage}`
      : order.status || '검토 필요';
  const barcodeSuffix = order.scannedBarcode
    ? ` · [SCAN:${String(order.scannedBarcode).replace(/\D/g, '')}]`
    : '';
  const codeDigits = insuranceCodeDigits(orderCode),
    insuranceSuffix = /^\d{6,}$/.test(codeDigits) ? ` · [INS:${codeDigits}]` : '';
  const manualSupplierSuffix = order.supplierManuallySelected ? ' · [SUPPLIER:MANUAL]' : '',
    ruleSuffix =
      order.supplierRuleKeyword && !order.supplierManuallySelected
        ? ` · [RULE:${encodeURIComponent(order.supplierRuleKeyword)}]`
        : '';
  const arrivalSuffix =
    order.arrivalBatchId && Number.isInteger(Number(order.arrivalBatchIndex))
      ? ` · [ENTRY:${order.arrivalBatchId}:${Number(order.arrivalBatchIndex)}]`
      : '';
  const lastAddedAt =
      Number(order.lastAddedAt) ||
      Date.parse(order.lastAddedAt || order.createdAt || order.updatedAt || '') ||
      Date.now(),
    addedSuffix = ` · [ADDED:${lastAddedAt}]`;
  const attemptedSuppliers = normalizeAttemptedSuppliers(order.attemptedSuppliers),
    attemptedSupplierSuffix = attemptedSuppliers.length
      ? ` · [TRIED:${attemptedSuppliers.join('|')}]`
      : '';
  const retry = Number(order.retryQuantity),
    retrySuffix = !order.cartedAt && Number.isInteger(retry) && retry > 0 && retry <= Number(order.quantity)
      ? ` · [RETRY:${retry}]` : '',
    attempt = /^[0-9]+(?:\.[0-9]+){1,3}$/.test(order.extensionAttemptVersion || '') &&
      /^[A-Za-z0-9-]{1,64}$/.test(order.extensionAttemptJobId || '')
      ? ` · [EXT:${order.extensionAttemptVersion}:${order.extensionAttemptJobId}:${Number(order.extensionAttemptAt) || 0}]` : '';
  const purchase = validatedPurchasePrice(order, order.priceComparison || storedComparisonPrice(order)),
    purchaseSuffix = purchase ? ` · [BUY:${encodeURIComponent(JSON.stringify(purchase))}]` : '';
  return {
    id: order.id,
    room_key: state.syncConfig.roomKey,
    work_date: order.workDate || todayLocal(),
    drug_name: order.name,
    unit: normalizeOrderPack(order.pack),
    qty: Number(order.quantity) || 1,
    order_mode: lowestPriceCompare ? 'lowest_price' : order.orderType || 'unclassified',
    wholesaler: order.supplier || '',
    approved: order.status === '확정',
    status: `${baseStatus}${barcodeSuffix}${insuranceSuffix}${manualSupplierSuffix}${ruleSuffix}${arrivalSuffix}${addedSuffix}${attemptedSupplierSuffix}${retrySuffix}${attempt}${purchaseSuffix}${packageIdentity(order).gtin14 || packageIdentity(order).packType ? ` · [PKG:${packageIdentity(order).gtin14}:${packageIdentity(order).packType}]` : ''}`,
    source_device: order.sourceDevice || getDeviceId(),
    updated_at: order.updatedAt || new Date().toISOString(),
  };
}

function masterToRow(product) {
  return {
    id: product.id,
    room_key: state.syncConfig.roomKey,
    drug_name: product.name,
    order_mode: product.lowestPriceCompare ? 'lowest_price' : product.orderType || 'unclassified',
    allowed_units: product.packs || [],
    wholesaler: product.supplier || '',
    insurance_code: product.code || '',
    updated_at: product.updatedAt || new Date().toISOString(),
  };
}

function remoteMaster(row) {
  const current = buildMasterIndex().byId.get(row.id);
  const product = normalizeProduct({
    id: row.id,
    code: row.insurance_code,
    name: row.drug_name,
    manufacturer: current?.manufacturer || '',
    aliases: current?.aliases || [],
    barcodes: current?.barcodes || [],
    packs: row.allowed_units || [],
    packSettings: current?.packSettings || state.packProductSettings?.[row.id] || {},
    orderType: row.order_mode,
    supplier: row.wholesaler,
    lowestPriceCompare: row.order_mode === 'lowest_price',
    supplierSource: current?.supplierSource || '',
    supplierRuleKeyword: current?.supplierRuleKeyword || '',
    fixedSupplier: current?.fixedSupplier || false,
    updatedAt: row.updated_at,
  });
  const manualSupplier = configuredManualWholesaler(product);
  if (manualSupplier) {
    product.supplier = manualSupplier;
    product.supplierSource = 'manual';
    product.supplierRuleKeyword = '';
    product.manualWholesaler = true;
    product.fixedSupplier = true;
  }
  restoreProductManufacturer(product, true);
  return product;
}

function remoteOrder(
  row,
  orderById = new Map(state.orders.map((order) => [order.id, order])),
  productById = buildMasterIndex().byId,
) {
  const pack = normalizeOrderPack(row.unit),
    current = orderById.get(row.id),
    currentIsNewer =
      !!current && pendingLocalOrder(current.id);
  const packageMarker = String(row.status || '').match(/ · \[PKG:(\d{14})?:(PTP|B)?\]/);
  const identity = configuredPackageIdentity(packageMarker ? {gtin14:packageMarker[1],packType:packageMarker[2],pack} : {...packageIdentity(current),pack});
  const rawStatus = String(row.status || '검토 필요'),
    insuranceMarker = rawStatus.match(/ · \[INS:(\d{6,20})\]/),
    codeFromMarker = insuranceMarker?.[1] || current?.code || '';
  const codedMatch = codeFromMarker
      ? resolveProductMatch({ code: codeFromMarker, name: row.drug_name })
      : null,
    match = codedMatch?.product ? codedMatch : resolveProductMatch({ name: row.drug_name }),
    currentProduct = current?.productId ? productById.get(current.productId) : null,
    product = codedMatch?.product || currentProduct || match.product;
  const approved = row.approved === true || row.approved === 'true',
    rawType = ['auto', 'manual', 'unclassified', 'lowest_price'].includes(row.order_mode)
      ? row.order_mode
      : 'unclassified';
  const code = codeFromMarker || product?.code || '',
    type = rawType,
    lowestPriceCompare = rawType === 'lowest_price';
  const scanMarker = rawStatus.match(/ · \[SCAN:(\d{6,20})\]/),
    entryMarker = rawStatus.match(/ · \[ENTRY:([A-Za-z0-9-]{1,64}):(\d+)\]/),
    addedMarker = rawStatus.match(/ · \[ADDED:(\d{10,16})\]/),
    triedMarker = rawStatus.match(/ · \[TRIED:([^\]]+)\]/),
    retryMarker = rawStatus.match(/ · \[RETRY:(\d+)\]/),
    extensionMarker = rawStatus.match(/ · \[EXT:([\d.]+):([A-Za-z0-9-]{1,64}):(\d+)\]/),
    attemptedSuppliers = triedMarker
      ? normalizeAttemptedSuppliers(triedMarker[1].split('|'))
      : normalizeAttemptedSuppliers(current?.attemptedSuppliers);
  const ruleMarker = rawStatus.match(/ · \[RULE:([^\]]+)\]/);
  let supplierRuleKeyword = '';
  if (!rawStatus.includes(' · [SUPPLIER:MANUAL]')) {
    try {
      supplierRuleKeyword = ruleMarker
        ? decodeURIComponent(ruleMarker[1])
        : current?.supplierRuleKeyword || '';
    } catch {
      supplierRuleKeyword = '';
    }
  }
  const supplierManuallySelected =
      rawStatus.includes(' · [SUPPLIER:MANUAL]') ||
      (!ruleMarker && !!current?.supplierManuallySelected),
    storedStatus = rawStatus
      .replace(/ · \[SCAN:\d{6,20}\]/, '')
      .replace(/ · \[INS:\d{6,20}\]/, '')
      .replace(/ · \[ENTRY:[A-Za-z0-9-]{1,64}:\d+\]/, '')
      .replace(/ · \[ADDED:\d{10,16}\]/, '')
      .replace(/ · \[TRIED:[^\]]+\]/, '')
      .replace(/ · \[RETRY:\d+\]/, '')
      .replace(/ · \[EXT:[\d.]+:[A-Za-z0-9-]{1,64}:\d+\]/, '')
      .replace(' · [SUPPLIER:MANUAL]', '')
      .replace(/ · \[RULE:[^\]]+\]/, '')
      .replace(/ · \[BUY:[^\]]+\]/, '')
      .replace(/ · \[PKG:(\d{14})?:(PTP|B)?\]/, '');
  const carted = storedStatus.match(/^장바구니 담기 완료 · (\d{4}-\d{2}-\d{2}) · (.*)$/),
    failure = storedStatus.match(/^(확정|검토 필요|거래처 확인 필요|전 도매처 품절) · (.*)$/),
    status = failure?.[1] || storedStatus;
  let purchase = null;
  try {
    const marker = rawStatus.match(/ · \[BUY:([^\]]+)\]/);
    if (marker) purchase = validatedPurchasePrice({ code, pack, supplier: row.wholesaler }, JSON.parse(decodeURIComponent(marker[1])));
  } catch {}
  const retryValue = !carted ? Number(retryMarker?.[1] || (currentIsNewer ? current?.retryQuantity : 0)) : 0;
  const retryQuantity = Number.isInteger(retryValue) && retryValue > 0 && retryValue <= Number(row.qty) ? retryValue : undefined;
  return {
    id: row.id,
    productId: product?.id || '',
    code,
    name: row.drug_name,
    pack,
    quantity: Number(row.qty) || 1,
    supplier: row.wholesaler || '',
    customSupplier: '',
    customSupplierActive: false,
    supplierManuallySelected,
    supplierRuleKeyword,
    fixedSupplier: !!supplierRuleKeyword || (supplierManuallySelected && !!current?.fixedSupplier),
    customPack: pack,
    customPackActive: false,
    orderType: type,
    lowestPriceCompare,
    priceComparison: purchase,
    status: approved ? '확정' : status,
    extensionMessage: failure?.[2] || current?.extensionMessage || '',
    attemptedSuppliers,
    matchNeedsReview: codedMatch?.product
      ? false
      : (current?.matchNeedsReview ?? match.matchNeedsReview),
    matchSuggestions:
      current?.matchSuggestions || match.candidates.map((candidate) => candidate.product.id),
    cartedAt: carted?.[1] || (currentIsNewer ? current?.cartedAt : ''),
    cartedSupplier: carted?.[2] || (currentIsNewer ? current?.cartedSupplier : ''),
    compareStatus: current?.compareStatus || '',
    supplierFailures: current?.supplierFailures || {},
    retryQuantity,
    pendingDuplicateMerge: !!retryQuantity,
    extensionAttemptVersion: extensionMarker?.[1] || current?.extensionAttemptVersion || '',
    extensionAttemptJobId: extensionMarker?.[2] || current?.extensionAttemptJobId || '',
    extensionAttemptAt: Number(extensionMarker?.[3]) || Number(current?.extensionAttemptAt) || 0,
    scannedBarcode: current?.scannedBarcode || scanMarker?.[1] || '',
    ...identity,
    arrivalBatchId: entryMarker?.[1] || (currentIsNewer ? current?.arrivalBatchId || '' : ''),
    arrivalBatchIndex: entryMarker
      ? Number(entryMarker[2])
      : currentIsNewer
        ? current?.arrivalBatchIndex
        : undefined,
    lastAddedAt:
      Number(addedMarker?.[1]) ||
      Number(current?.lastAddedAt) ||
      Date.parse(current?.createdAt || current?.updatedAt || row.updated_at || '') ||
      Date.now(),
    workDate: row.work_date,
    sourceDevice: row.source_device || '',
    syncLocalCreate: false,
    syncServerUpdatedAt: row.updated_at,
    updatedAt: row.updated_at,
  };
}

function mergeMasterRows(rows) {
  const removed = new Set(rows.filter(row => row?.deleted_at).map(row => row.id));
  for (const id of removed) state.syncPendingMasters.delete(id);
  const byId = new Map(state.master.filter(p => !removed.has(p.id)).map((p) => [p.id, p])),
    supplierRepairs = [];
  for (const row of rows) {
    if (!row?.id || row.deleted_at || !row.drug_name || isSupplierSettingsRow(row)) continue;
    if (state.syncPendingMasters.has(row.id) && byId.has(row.id)) continue;
    const product = remoteMaster(row);
    if (
      row.wholesaler &&
      !product.manualWholesaler &&
      normalizeOrderSupplier(row.wholesaler) !== product.supplier
    )
      supplierRepairs.push(product.id);
    byId.set(row.id, product);
  }
  const before = [...byId.values()],
    deduped = deduplicateMasterProducts(before),
    keepIds = new Set(deduped.map((p) => p.id));
  state.master = deduped;
  collectProductManufacturers(state.master);
  applySupplierRulesToMaster({ notify: false });
  storeMasterCache();
  renderMaster();
  updateCounts();
  refreshOrders();
  repairAselionCatalog();
  if (supplierRepairs.length) queueMasterSync(supplierRepairs.filter((id) => keepIds.has(id)));
  deleteSupabaseMasterIds(
    before.filter((product) => !keepIds.has(product.id)).map((product) => product.id),
  );
}

function replaceMasterRows(rows, localChangesAfter = Date.now(), { serverOnly = false } = {}) {
  const rawRows = (rows || []).filter(
      (row) => row?.id && !row.deleted_at && row.drug_name && !isSupplierSettingsRow(row),
    ),
    supplierRepairs = [],
    remoteRows = rawRows.map((row) => {
      const product = remoteMaster(row);
      if (
        row.wholesaler &&
        !product.manualWholesaler &&
        normalizeOrderSupplier(row.wholesaler) !== product.supplier
      )
        supplierRepairs.push(product.id);
      return product;
    });
  const byId = new Map(remoteRows.map((product) => [product.id, product]));
  const retainedPending = new Set();
  const removed = new Set((rows || []).filter(row => row?.deleted_at).map(row => row.id));
  for (const product of state.master) {
    if (serverOnly || removed.has(product.id) || !state.syncPendingMasters.has(product.id)) continue;
    byId.set(product.id, product);
    retainedPending.add(product.id);
  }
  state.syncPendingMasters = retainedPending;
  const before = [...byId.values()],
    deduped = deduplicateMasterProducts(before),
    keepIds = new Set(deduped.map((product) => product.id));
  const remoteDuplicateIds = rawRows.filter((row) => !keepIds.has(row.id)).map((row) => row.id);
  state.masterSnapshotReady = true;
  state.master = deduped;
  collectProductManufacturers(state.master);
  if (!serverOnly) applySupplierRulesToMaster({ notify: false });
  storeMasterCache();
  renderMaster();
  updateCounts();
  refreshOrders();
  if (!serverOnly) repairAselionCatalog();
  if (!serverOnly && supplierRepairs.length) queueMasterSync(supplierRepairs.filter((id) => keepIds.has(id)));
  if (!serverOnly) deleteSupabaseMasterIds(remoteDuplicateIds);
}

function deleteSupabaseMasterIds(ids) {
  if (state.syncServerResetting) return;
  if (!state.syncClient || !ids?.length) return;
  syncedDeleteQuery('pharmacy_master')
    .in('id', [...new Set(ids)])
    .eq('room_key', state.syncConfig.roomKey)
    .then(({ error }) => {
      if (error) console.warn('Supabase 중복 약품 정리 실패', error.message);
    });
}

function backfillSelectedPurchasePrices(rows) {
  const changed = [], tombstones = currentOrderTombstones(), byId = new Map(state.orders.map(order => [order.id, order]));
  for (const row of rows || []) {
    if (!row?.id || row.deleted_at || / · \[BUY:/.test(row.status || '') || tombstones.has(row.id) || pendingLocalOrder(row.id)) continue;
    const order = byId.get(row.id);
    if (!order || String(order.name) !== String(row.drug_name) || normalizeOrderPack(order.pack) !== normalizeOrderPack(row.unit) || normalizeOrderSupplier(order.supplier) !== normalizeOrderSupplier(row.wholesaler)) continue;
    const purchase = validatedPurchasePrice(order, order.priceComparison || storedComparisonPrice(order));
    if (!purchase) continue;
    order.priceComparison = purchase;
    changed.push(order.id);
  }
  if (changed.length) saveOrders(changed);
}

function isOlderServerOrderRow(row, current) {
  // Compare acknowledged server versions, never a PC's local clock.
  const known = Date.parse(current?.syncServerUpdatedAt || ''), incoming = Date.parse(row?.updated_at || '');
  return Number.isFinite(known) && Number.isFinite(incoming) && incoming < known;
}

function mergeOrderRows(rows) {
  const removed = (rows || []).filter(row => row?.deleted_at).map(row => row.id);
  if (removed.length) markOrdersDeleted(removed);
  const tombstones = currentOrderTombstones(),
    byId = new Map(state.orders.filter((order) => !tombstones.has(order.id)).map((o) => [o.id, o])),
    orderById = new Map(byId),
    pendingById = new Map(loadPendingOrderUpserts(state.syncConfig.roomKey).map(record => [record.order.id, normalizeStoredOrder(record.order)])),
    productById = buildMasterIndex().byId,
    existingIds = new Set(byId.keys()),
    additions = [],
    repositioned = [],
    staleCompleted = [];
  for (const row of rows) {
    if (!row?.id || tombstones.has(row.id) || !row.drug_name) continue;
    if (isOlderServerOrderRow(row, byId.get(row.id))) continue;
    const remote = remoteOrder(row, orderById, productById),
      local = byId.get(row.id),
      chosen =
        pendingById.get(row.id) || (local && state.syncPendingOrders.has(local.id) ? local : remote);
    if (!shouldShowOrderOnTodayScreen(chosen)) {
      if (isPreviousCompletedOrder(chosen)) staleCompleted.push(chosen);
      byId.delete(row.id);
      continue;
    }
    recordOrderArrival('remote-merge', chosen, local, state.syncConfig.roomKey);
    byId.set(row.id, chosen);
    if (!existingIds.has(row.id)) {
      existingIds.add(row.id);
      additions.push(chosen);
    } else if (
      local &&
      ((Number(chosen.lastAddedAt) || 0) > (Number(local.lastAddedAt) || 0) ||
        (chosen.arrivalBatchId && chosen.arrivalBatchId !== local.arrivalBatchId))
    )
      repositioned.push(chosen);
  }
  const promoted = new Map([...additions, ...repositioned].map((order) => [order.id, order])),
    promotedIds = new Set(promoted.keys()),
    orderedPromoted = [...promoted.values()].sort(compareIncomingOrderPlacement);
  state.orders = [
    ...orderedPromoted,
    ...[...byId.values()].filter((order) => !promotedIds.has(order.id)),
  ].filter(shouldShowOrderOnTodayScreen);
  applySupplierRulesToOrders();
  cacheOrders();
  cleanupPreviousCompletedOrders(staleCompleted);
  backfillSelectedPurchasePrices(rows);
  refreshOrders();
}

function replaceOrderRows(rows, localChangesAfter = Date.now(), { serverOnly = false } = {}) {
  const removed = (rows || []).filter(row => row?.deleted_at).map(row => row.id);
  if (removed.length) markOrdersDeleted(removed);
  const tombstones = currentOrderTombstones(),
    byId = new Map(),
    previousById = new Map(state.orders.map((order) => [order.id, order])),
    productById = buildMasterIndex().byId,
    existingIds = [...previousById.keys()],
    staleCompleted = [];
  for (const row of rows || []) {
    if (!row?.id || tombstones.has(row.id) || !row.drug_name) continue;
    const previous = previousById.get(row.id);
    const order = !serverOnly && isOlderServerOrderRow(row, previous) ? previous : remoteOrder(row, previousById, productById);
    if (shouldShowOrderOnTodayScreen(order)) {
      recordOrderArrival('remote-snapshot', order, previousById.get(row.id), state.syncConfig.roomKey);
      byId.set(row.id, order);
    }
    else if (isPreviousCompletedOrder(order)) staleCompleted.push(order);
  }
  const snapshotStartedAt = Number(localChangesAfter) || 0;
  const localCandidates = new Map(state.orders.map(order => [order.id, order]));
  if (!serverOnly) for (const record of loadPendingOrderUpserts(state.syncConfig.roomKey)) localCandidates.set(record.order.id, normalizeStoredOrder(record.order));
  for (const order of localCandidates.values()) {
    if (serverOnly || tombstones.has(order.id) || !shouldShowOrderOnTodayScreen(order)) continue;
    const changedDuringSnapshot = (Date.parse(order.updatedAt || '') || 0) >= snapshotStartedAt;
    if (!pendingLocalOrder(order.id) && !changedDuringSnapshot) continue;
    byId.set(order.id, order);
  }
  const known = existingIds.filter((id) => byId.has(id)),
    knownSet = new Set(known),
    newOrders = [...byId.values()].filter((order) => !knownSet.has(order.id)),
    repositioned = known
      .map((id) => ({ order: byId.get(id), previous: previousById.get(id) }))
      .filter(
        ({ order, previous }) =>
          order &&
          previous &&
          ((Number(order.lastAddedAt) || 0) > (Number(previous.lastAddedAt) || 0) ||
            (order.arrivalBatchId && order.arrivalBatchId !== previous.arrivalBatchId)),
      )
      .map(({ order }) => order),
    promoted = new Map([...newOrders, ...repositioned].map((order) => [order.id, order])),
    promotedIds = new Set(promoted.keys());
  state.orders = [
    ...[...promoted.values()].sort(compareIncomingOrderPlacement),
    ...known.map((id) => byId.get(id)).filter((order) => !promotedIds.has(order.id)),
  ].filter(shouldShowOrderOnTodayScreen);
  if (!serverOnly) applySupplierRulesToOrders();
  cacheOrders();
  cleanupPreviousCompletedOrders(staleCompleted);
  if (!serverOnly) backfillSelectedPurchasePrices(rows);
  refreshOrders();
}

async function fetchAllSupabaseRows(buildQuery, pageSize = 1000) {
  const rows = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await buildQuery(offset, offset + pageSize - 1);
    if (error) throw error;
    const page = data || [];
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

async function ensureSyncClient(config) {
  const signature = `${config.url}|${config.anonKey}`;
  if (state.syncClient && syncClientSignature === signature) return state.syncClient;
  if (state.syncClient) {
    const channels = state.syncClient.getChannels?.() || [],
      oldRoom = state.syncChannelRoom;
    for (const channel of channels)
      if (
        channel === state.syncChannel ||
        (oldRoom && realtimeChannelName(channel) === `pharmacy-room-${oldRoom}`)
      )
        await state.syncClient.removeChannel(channel);
    state.syncChannel = null;
    state.syncChannelRoom = '';
  }
  const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
  state.syncClient = createClient(config.url, config.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    realtime: { params: { eventsPerSecond: 10 } },
  });
  state.syncRealtimeStatus = 'CONNECTING';
  syncClientSignature = signature;
  return state.syncClient;
}

function realtimeChannelName(channel) {
  return String(channel?.topic || '').replace(/^realtime:/, '');
}

function channelIsJoinedOrJoining(channel) {
  return ['joined', 'joining'].includes(String(channel?.state || '').toLowerCase());
}

async function removeRoomChannels(client, roomKey) {
  if (!client) return;
  const name = `pharmacy-room-${roomKey}`,
    channels = new Set(client.getChannels?.() || []);
  if (state.syncChannel && state.syncChannelRoom === roomKey) channels.add(state.syncChannel);
  for (const channel of channels)
    if (
      (channel === state.syncChannel && state.syncChannelRoom === roomKey) ||
      realtimeChannelName(channel) === name
    )
      await client.removeChannel(channel);
  if (state.syncChannelRoom === roomKey) {
    state.syncChannel = null;
    state.syncChannelRoom = '';
  }
}

async function ensureRealtimeChannel(client, roomKey) {
  const name = `pharmacy-room-${roomKey}`,
    channels = client.getChannels?.() || [],
    matching = channels.filter((channel) => realtimeChannelName(channel) === name);
  const referenced =
    state.syncChannel && state.syncChannelRoom === roomKey ? state.syncChannel : null;
  const reusableAllowed = client.realtime?.isConnected?.() !== false && !['CHANNEL_ERROR','TIMED_OUT','CLOSED','OFFLINE'].includes(state.syncRealtimeStatus),
    usable = channel => reusableAllowed && channelIsJoinedOrJoining(channel) && (String(channel.state).toLowerCase() !== 'joining' || Date.now() - state.syncChannelStartedAt < 10000);
  const reusable =
    referenced && usable(referenced)
      ? referenced
      : null;
  if (reusable) {
    for (const channel of matching) if (channel !== reusable) await client.removeChannel(channel);
    state.syncChannel = reusable;
    state.syncChannelRoom = roomKey;
    return reusable;
  }
  for (const channel of matching) await client.removeChannel(channel);
  if (referenced && !matching.includes(referenced)) await client.removeChannel(referenced);
  if (state.syncChannel === referenced) {
    state.syncChannel = null;
    state.syncChannelRoom = '';
  }
  let channel = client
    .channel(name)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'pharmacy_master', filter: `room_key=eq.${roomKey}` },
      applyMasterEvent,
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'pharmacy_orders', filter: `room_key=eq.${roomKey}` },
      applyOrderEvent,
    );
  state.syncChannel = channel;
  state.syncChannelRoom = roomKey;
  state.syncChannelStartedAt = Date.now();
  state.syncRealtimeStatus = 'CONNECTING';
  syncStatus('실시간 연결 중');
  channel.subscribe((status, error) => {
    if (state.syncChannel !== channel || state.syncChannelRoom !== roomKey || state.syncClient !== client) return;
    state.syncRealtimeStatus = status;
    if (status === 'SUBSCRIBED') {
      state.syncSnapshotReady = false;
      syncStatus('실시간 구독됨 · 서버 재조회 중');
      requestSyncResync();
    } else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) {
      state.syncSnapshotReady = false;
      syncStatus(`실시간 연결 끊김 · ${status}${error?.message ? ' · ' + error.message : ''}`);
    }
  });
  return channel;
}

async function syncMasterRows(ids) {
  if (!state.syncClient || !ids.length) return;
  const rows = ids
    .map((id) => state.master.find((p) => p.id === id))
    .filter(Boolean)
    .map(masterToRow).map(row => serverTimedSyncRow('pharmacy_master', row));
  if (!rows.length) return;
  rows.forEach((row) => rememberLocalEcho('masters', row.id, row.updated_at));
  const { data, error } = await state.syncClient
    .from('pharmacy_master')
    .upsert(rows, { onConflict: 'id' }).select('*');
  if (error) throw error;
  return adoptServerWrites('masters', rows, data);
}

async function readServerOrdersByIds(ids) {
  const rows = [], unique = [...new Set(ids)];
  for (let offset = 0; offset < unique.length; offset += 200) {
    const { data, error } = await state.syncClient.from('pharmacy_orders').select('*')
      .eq('room_key', state.syncConfig.roomKey).in('id', unique.slice(offset, offset + 200));
    if (error) throw error;
    rows.push(...(data || []));
  }
  return rows;
}

async function reconcileServerOrderPresence(ids) {
  const requested = [...new Set(ids)], rows = await readServerOrdersByIds(requested),
    byId = new Map(rows.map(row => [row.id, row])),
    pending = new Map(loadPendingOrderUpserts(state.syncConfig.roomKey).map(row => [row.order.id, row])),
    local = new Map(state.orders.map(order => [order.id, order])), removed = [], blocked = [];
  for (const id of requested) {
    const remote = byId.get(id), record = pending.get(id), order = local.get(id) || record?.order;
    if (remote?.deleted_at) removed.push(id);
    else if (!remote && order) {
      if (record && order.syncLocalCreate === true && !order.syncServerUpdatedAt) continue;
      if (record && !order.syncServerUpdatedAt) blocked.push(id);
      else removed.push(id);
    }
  }
  if (removed.length) markOrdersDeleted(removed);
  if (blocked.length) quarantineMissingOrderUpserts(blocked);
  rememberServerOrderVersions(rows);
  return byId;
}

async function syncOrderDeletes(ids) {
  const unique = [...new Set(ids)];
  if (!unique.length) return;
  const existing = await readServerOrdersByIds(unique), byId = new Map(existing.map(row => [row.id, row]));
  if (state.syncSoftDelete.pharmacy_orders) {
    const missing = unique.filter(id => !byId.has(id));
    // A prior hard delete has no row to UPDATE. Retain its ID as a tombstone in
    // the existing orders table so another offline client cannot reinsert it.
    if (missing.length) {
      const rows = missing.map(id => ({ id, room_key: state.syncConfig.roomKey, work_date: todayLocal(),
        drug_name: '[삭제된 주문]', unit: '', qty: 1, order_mode: 'manual', wholesaler: '', approved: false,
        status: '삭제됨', source_device: getDeviceId(), deleted_at: new Date().toISOString() }));
      const { error } = await state.syncClient.from('pharmacy_orders').upsert(rows, { onConflict: 'id', ignoreDuplicates: true });
      if (error) throw error;
    }
    const active = unique.filter(id => !byId.get(id)?.deleted_at);
    if (active.length) {
      const { error } = await syncedDeleteQuery('pharmacy_orders').in('id', active).eq('room_key', state.syncConfig.roomKey);
      if (error) throw error;
    }
  } else if (existing.length) {
    const { error } = await syncedDeleteQuery('pharmacy_orders').in('id', unique).eq('room_key', state.syncConfig.roomKey);
    if (error) throw error;
  }
  const after = await readServerOrdersByIds(unique), confirmed = new Map(after.map(row => [row.id, row]));
  if (unique.some(id => state.syncSoftDelete.pharmacy_orders ? !confirmed.get(id)?.deleted_at : confirmed.has(id)))
    throw new Error('서버 삭제 반영을 확인하지 못했습니다. 삭제 요청을 보관하고 다시 동기화합니다.');
}

async function syncOrderRows(ids) {
  if (!state.syncClient || !ids.length) return [];
  await reconcileServerOrderPresence(ids);
  const tombstones = currentOrderTombstones(),
    ordersById = new Map(state.orders.map((order) => [order.id, order]));
  for (const row of loadPendingOrderUpserts(state.syncConfig.roomKey))
    ordersById.set(row.order.id, row.order);
  const pendingIds = new Set(loadPendingOrderUpserts(state.syncConfig.roomKey).map(row => row.order.id));
  const blocked = new Set(loadOrderOutboxState(state.syncConfig.roomKey).pending.filter(row => row.blockedMissing).map(row => row.order?.id));
  const rows = ids
    .filter((id) => pendingIds.has(id) && !tombstones.has(id) && !blocked.has(id))
    .map((id) => ordersById.get(id))
    .filter(Boolean)
    .map(orderToRow).map(row => serverTimedSyncRow('pharmacy_orders', row));
  if (!rows.length) return [];
  rows.forEach((row) => rememberLocalEcho('orders', row.id, row.updated_at));
  const { data, error } = await state.syncClient
    .from('pharmacy_orders')
    .upsert(rows, { onConflict: 'id' }).select('*');
  if (error) throw error;
  const received = new Set((data || []).map(row => row.id));
  if (rows.some(row => !received.has(row.id))) throw new Error('서버 주문 저장 응답이 누락됐습니다. 전송 큐를 유지합니다.');
  adoptServerWrites('orders', rows, data);
  return [...received];
}

function flushPendingOrderSync() {
  if (state.syncServerResetting) return state.syncOrderQueue;
  clearTimeout(state.syncOrderTimer);
  state.syncOrderTimer = null;
  if (!state.syncClient) {
    const waiters = state.syncOrderWaiters.splice(0);
    waiters.forEach((resolve) => resolve(false));
    return Promise.resolve(false);
  }
  const upserts = [...state.syncPendingOrders],
    deletes = [...state.syncPendingDeletes],
    waiters = state.syncOrderWaiters.splice(0);
  state.syncPendingOrders.clear();
  state.syncPendingDeletes.clear();
  if (!upserts.length && !deletes.length) return state.syncOrderQueue;
  const operation = state.syncOrderQueue
    .catch(() => {})
    .then(async () => {
      if (state.syncServerResetting) {
        for (const id of upserts) state.syncPendingOrders.add(id);
        for (const id of deletes) state.syncPendingDeletes.add(id);
        return false;
      }
      await ensureSyncFeatures(state.syncClient);
      const outboxById = new Map(
          loadPendingOrderUpserts(state.syncConfig.roomKey).map((row) => [row.order.id, row]),
        ),
        sentRevisions = new Map(
          upserts
            .map((id) => [id, outboxById.get(id)?.revision])
            .filter(([, revision]) => revision),
        );
      // Deletion is independent of, and must not be blocked by, an unrelated upsert failure.
      await syncOrderDeletes(deletes);
      persistPendingOrderDeletes(deletes);
      const written = new Set(await syncOrderRows(upserts));
      for (const id of acknowledgePendingOrderUpserts(new Map([...sentRevisions].filter(([id]) => written.has(id)))))
        state.syncPendingOrders.delete(id);
      return true;
    });
  state.syncOrderQueue = operation;
  operation.then(
    (ok) => { syncStatus(); if (state.syncDataError) requestSyncResync(); waiters.forEach((resolve) => resolve(ok !== false)); },
    (error) => {
      for (const id of upserts)
        if (!currentOrderTombstones().has(id) && !loadOrderOutboxState(state.syncConfig.roomKey).pending.some(row => row.order?.id === id && row.blockedMissing)) state.syncPendingOrders.add(id);
      for (const id of deletes) if (loadPendingOrderDeletes(state.syncConfig.roomKey).has(id)) state.syncPendingDeletes.add(id);
      persistPendingOrderDeletes();
      state.syncDataError = error.message || '주문 저장 실패';
      syncStatus();
      console.warn('Supabase 주문 동기화 실패', error.message);
      waiters.forEach((resolve) => resolve(false));
    },
  );
  return operation;
}

function queueMasterSync(ids) {
  if (!ids?.length) return;
  ids.forEach((id) => state.syncPendingMasters.add(id));
  if (state.syncServerResetting) return;
  syncStatus();
  clearTimeout(state.syncMasterTimer);
  if (!state.syncClient || !state.masterSnapshotReady) return;
  const flush = () => {
    if (state.composing || Date.now() < state.compositionQuietUntil) {
      state.syncMasterTimer = setTimeout(flush, 500);
      return;
    }
    flushPendingMasterSync();
  };
  state.syncMasterTimer = setTimeout(flush, 500);
}

function flushPendingMasterSync() {
  if (state.syncServerResetting) return state.syncMasterQueue;
  if (!state.syncClient || !state.masterSnapshotReady) return state.syncMasterQueue;
  const pending = [...state.syncPendingMasters].filter((id) =>
    state.master.some((product) => product.id === id),
  );
  if (!pending.length) return state.syncMasterQueue;
  state.syncMasterQueue = state.syncMasterQueue
    .then(async () => {
      if (state.syncServerResetting) return;
      for (const id of await syncMasterRows(pending) || []) state.syncPendingMasters.delete(id);
      syncStatus();
      if (state.syncDataError) requestSyncResync();
    })
    .catch((error) => {
      state.syncDataError = error.message || '약품 저장 실패';
      syncStatus();
      console.warn('Supabase 약품 동기화 실패', error.message);
    });
  return state.syncMasterQueue;
}

function applyMasterEvent(payload) {
  if (payload.eventType !== 'DELETE' && consumeLocalEcho('masters', payload.new)) return;
  if (state.composing || Date.now() < state.compositionQuietUntil) {
    state.deferredRemoteEvents.push({ kind: 'master', payload });
    scheduleUiFlush(500);
    return;
  }
  applyMasterEventNow(payload);
}

function applyOrderEvent(payload) {
  if (payload.eventType !== 'DELETE' && consumeLocalEcho('orders', payload.new)) return;
  if (payload.eventType === 'DELETE' && payload.old?.id) markOrdersDeleted([payload.old.id]);
  else if (payload.new?.room_key === state.syncConfig.roomKey) state.orderSnapshotGeneration++;
  if (state.composing || Date.now() < state.compositionQuietUntil) {
    state.deferredRemoteEvents.push({ kind: 'orders', payload });
    scheduleUiFlush(500);
    return;
  }
  applyOrderEventNow(payload);
}

function applyMasterEventNow(payload) {
  if (payload.eventType === 'DELETE' || payload.new?.deleted_at) {
    const id = payload.old?.id || payload.new?.id;
    if (id === SUPPLIER_SETTINGS_PRODUCT_ID) return;
    state.syncPendingMasters.delete(id);
    state.master = state.master.filter((p) => p.id !== id);
    storeMasterCache();
    renderMaster();
    updateCounts();
    return;
  }
  if (payload.new?.room_key === state.syncConfig.roomKey) {
    if (isSupplierSettingsRow(payload.new)) {
      void reconcileSupplierSettingsRow(payload.new);
      return;
    }
    mergeMasterRows([payload.new]);
  }
}

function applyOrderEventNow(payload) {
  if (payload.eventType === 'DELETE' || payload.new?.deleted_at) {
    markOrdersDeleted([payload.old?.id || payload.new?.id]);
    cacheOrders();
    refreshOrders();
    return;
  }
  if (
    payload.new?.room_key === state.syncConfig.roomKey &&
    !currentOrderTombstones().has(payload.new?.id)
  )
    mergeOrderRows([payload.new]);
}

async function performSyncNow({ serverOnly = false } = {}) {
  while (state.composing || Date.now() < state.compositionQuietUntil)
    await new Promise((resolve) => setTimeout(resolve, 100));
  const config = state.syncConfig;
  if (!config.url || !config.anonKey || !config.roomKey) {
    if (state.syncClient && state.syncChannelRoom)
      await removeRoomChannels(state.syncClient, state.syncChannelRoom);
    state.syncChannel = null;
    state.syncChannelRoom = '';
    state.syncClient = null;
    state.syncRealtimeStatus = 'CLOSED';
    syncClientSignature = '';
    syncStatus('Offline · URL, Key, 동기화 Code를 입력하세요.');
    return false;
  }
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(config.roomKey)) {
    syncStatus('Offline · 동기화 Code는 영문·숫자·-_만 사용할 수 있습니다.');
    return false;
  }
  state.masterSnapshotReady = false;
  if (!state.syncReady) syncStatus('연결 중…');
  try {
    const client = await ensureSyncClient(config);
    await ensureSyncFeatures(client);
    if (!serverOnly) {
      await reconcileServerOrderPresence([...state.orders.map(order => order.id), ...loadPendingOrderUpserts(config.roomKey).map(row => row.order.id)]);
      for (const record of loadPendingOrderUpserts(config.roomKey)) state.syncPendingOrders.add(record.order.id);
      for (const id of currentOrderTombstones()) state.syncPendingDeletes.add(id);
      persistPendingOrderDeletes();
      await flushPendingOrderSync();
    }
    if (state.syncChannelRoom && state.syncChannelRoom !== config.roomKey)
      await removeRoomChannels(client, state.syncChannelRoom);
    const localChangesAfter = Date.now(),
      orderGeneration = state.orderSnapshotGeneration,
      masterVersion = serverOnly ? JSON.stringify(state.master.map(product => [product.id, product.updatedAt])) : '',
      today = todayLocal(),
      monthStart = `${today.slice(0, 7)}-01`,
      monthKey = `${config.roomKey}:${today.slice(0, 7)}`;
    const monthOrdersRequest =
      !serverOnly && state.monthOrdersKey === monthKey
        ? Promise.resolve(null)
        : today === monthStart
          ? Promise.resolve([])
          : fetchAllSupabaseRows((from, to) =>
              client
                .from('pharmacy_orders')
                .select('*')
                .eq('room_key', config.roomKey)
                .gte('work_date', monthStart)
                .lt('work_date', today)
                .order('work_date', { ascending: true })
                .range(from, to),
            );
    const previousPendingRequest = fetchAllSupabaseRows((from, to) =>
      client
        .from('pharmacy_orders')
        .select('*')
        .eq('room_key', config.roomKey)
        .lt('work_date', today)
        .or('status.is.null,status.not.like.장바구니 담기 완료%')
        .order('work_date', { ascending: false })
        .range(from, to),
    );
    const [masters, orders, previousPending, monthOrders] = await Promise.all([
      fetchAllSupabaseRows((from, to) =>
        client
          .from('pharmacy_master')
          .select('*')
          .eq('room_key', config.roomKey)
          .order('id', { ascending: true })
          .range(from, to),
      ),
      client
        .from('pharmacy_orders')
        .select('*')
        .eq('room_key', config.roomKey)
        .eq('work_date', today),
      previousPendingRequest,
      monthOrdersRequest,
    ]);
    if (orders.error) throw orders.error;
    if (previousPending.error) throw previousPending.error;
    const screenOrderRows = [...(orders.data || []), ...(previousPending || [])];
    if (serverOnly) {
      if (orderGeneration !== state.orderSnapshotGeneration || state.composing || masterVersion !== JSON.stringify(state.master.map(product => [product.id, product.updatedAt])))
        throw new Error('조회 중 주문이 변경됐습니다. 서버 기준 다시 동기화를 다시 눌러주세요.');
      commitServerCacheReset();
      const settingsRow = masters.find(isSupplierSettingsRow);
      if (settingsRow) applySupplierSettingsPayload(decodeSupplierSettingsRow(settingsRow), settingsRow.updated_at);
    } else await reconcileSupplierSettingsRow(masters.find(isSupplierSettingsRow) || null);
    let orderSnapshotApplied = false;
    const deferredSnapshot = !serverOnly && (state.composing || Date.now() < state.compositionQuietUntil);
    if (deferredSnapshot) {
      state.deferredRemoteEvents.push(
        { kind: 'masterRows', rows: masters, localChangesAfter },
        {
          kind: 'orderRows',
          rows: screenOrderRows,
          localChangesAfter,
          generation: orderGeneration,
        },
      );
      scheduleUiFlush(500);
    } else {
      replaceMasterRows(masters, localChangesAfter, { serverOnly });
      if (serverOnly || orderGeneration === state.orderSnapshotGeneration) {
        replaceOrderRows(screenOrderRows, localChangesAfter, { serverOnly });
        orderSnapshotApplied = true;
      }
      if (monthOrders !== null) {
        const orderById = new Map(state.orders.map((order) => [order.id, order])),
          productById = buildMasterIndex().byId;
        state.monthOrders = (monthOrders || []).filter(row => !row.deleted_at && !currentOrderTombstones().has(row.id)).map((row) =>
          remoteOrder(row, orderById, productById),
        );
        state.monthOrdersKey = monthKey;
      }
      refreshOrders();
      clearTimeout(state.syncMasterTimer);
      if (!serverOnly) await flushPendingMasterSync();
    }
    cacheOrders();
    await ensureRealtimeChannel(client, config.roomKey);
    state.syncSnapshotReady = orderSnapshotApplied || deferredSnapshot;
    if (!orderSnapshotApplied && !deferredSnapshot) requestSyncResync();
    state.syncLastSnapshotAt = new Date().toISOString();
    if (!state.syncPendingOrders.size && !state.syncPendingMasters.size && !state.syncPendingDeletes.size && !loadPendingOrderUpserts(config.roomKey).length) state.syncDataError = '';
    if (serverOnly) persistServerCachesNow();
    syncStatus('서버 목록 조회 완료');
    return true;
  } catch (error) {
    state.syncDataError = error.message || '서버 조회 실패';
    state.syncSnapshotReady = false;
    syncStatus();
    console.warn('Supabase 연결 실패', error);
    return false;
  }
}

async function syncNow(options = {}) {
  if (state.syncServerResetting && !options.serverOnly) return false;
  if (state.syncInFlight) return state.syncInFlight;
  const run = Promise.resolve().then(() => performSyncNow(options));
  state.syncInFlight = run;
  try {
    return await run;
  } finally {
    if (state.syncInFlight === run) state.syncInFlight = null;
    syncStatus();
  }
}

function persistServerCachesNow() {
  clearTimeout(orderCacheSaveTimer);
  clearTimeout(masterCacheSaveTimer);
  localStorage.setItem(`${ORDER_CACHE_PREFIX}${state.syncConfig.roomKey}`, JSON.stringify(state.orders));
  const master = JSON.stringify(state.master);
  localStorage.setItem(`${MASTER_ROOM_PREFIX}${state.syncConfig.roomKey}`, master);
  localStorage.setItem(MASTER_KEY, master);
  localStorage.setItem(MASTER_ROOM_CURRENT_KEY, state.syncConfig.roomKey);
}

function commitServerCacheReset() {
  const room = state.syncConfig.roomKey, key = `cloverorder.server-resync-backup.v1:${room}`,
    outbox = loadOrderOutboxState(room), backup = { at: new Date().toISOString(), roomKey: room,
      orders: state.orders, pendingMasters: state.master.filter(product => state.syncPendingMasters.has(product.id)),
      outbox, deletes: [...state.syncPendingDeletes], tombstones: [...currentOrderTombstones()] };
  let previous = [];
  try { const stored = JSON.parse(localStorage.getItem(key) || '[]'); if (Array.isArray(stored)) previous = stored.slice(-1); } catch {}
  // Back up before clearing anything. A full storage/quota failure aborts the reset.
  localStorage.setItem(key, JSON.stringify([...previous, backup]));
  localStorage.setItem(`${ORDER_OUTBOX_PREFIX}${room}`, JSON.stringify({ pending: [], incoming: [] }));
  state.syncPendingOrders.clear();
  state.syncPendingMasters.clear();
  state.orderOutboxWriteFailed = false;
  state.duplicateQueue = [];
  state.duplicatePending = null;
  $('duplicate-order-dialog')?.close();
  state.deferredRemoteEvents = [];
  state.orderSnapshotGeneration++;
  state.orders = [];
  state.master = [];
  state.monthOrders = [];
  state.monthOrdersKey = '';
  persistServerCachesNow();
}

async function resyncFromServer() {
  if (state.syncServerResetting) return false;
  if (!state.syncConfig.anonKey) { toast('동기화 설정을 저장한 뒤 다시 눌러주세요.'); return false; }
  const button = $('sync-from-server');
  state.syncServerResetting = true;
  if (button) button.disabled = true;
  clearTimeout(state.syncOrderTimer);
  clearTimeout(state.syncMasterTimer);
  let ok = false;
  try {
    if (state.syncInFlight) await state.syncInFlight.catch(() => {});
    await Promise.all([state.syncOrderQueue.catch(() => {}), state.syncMasterQueue.catch(() => {})]);
    syncStatus('서버 기준으로 다시 동기화 중');
    ok = await syncNow({ serverOnly: true });
    toast(ok ? '서버 기준으로 다시 불러왔습니다. 기존 기기 내용은 복구용으로 보관했습니다.' : '서버 재조회에 실패했습니다. 동기화 설정의 오류를 확인해주세요.');
    return ok;
  } finally {
    state.syncServerResetting = false;
    if (button) button.disabled = false;
    syncStatus();
    if (!ok && (state.syncPendingOrders.size || state.syncPendingDeletes.size))
      state.syncOrderTimer = setTimeout(() => flushPendingOrderSync(), 500);
    if (!ok && state.syncPendingMasters.size) state.syncMasterTimer = setTimeout(() => flushPendingMasterSync(), 500);
  }
}

function saveSyncConfig() {
  const config = {
    url: $('supabase-url').value.trim().replace(/\/$/, ''),
    anonKey: $('supabase-key').value.trim(),
    roomKey: $('supabase-room').value.trim() || 'clover',
  };
  const changed =
    config.url !== state.syncConfig.url ||
    config.anonKey !== state.syncConfig.anonKey ||
    config.roomKey !== state.syncConfig.roomKey;
  localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(config));
  const roomChanged = config.roomKey !== state.syncConfig.roomKey;
  state.syncConfig = config;
  if (roomChanged) {
    state.masterSnapshotReady = false;
    state.orderSnapshotGeneration++;
    state.orderTombstones = loadOrderTombstones(config.roomKey);
    state.syncPendingDeletes = loadPendingOrderDeletes(config.roomKey);
  }
  if (changed) {
    state.syncRealtimeStatus = 'CONNECTING';
    state.syncReady = false;
    syncStatus('연결 중…');
  }
  if (roomChanged) {
    clearTimeout(cartHistorySaveTimer);
    state.cartHistory = loadCartHistory(config.roomKey);
    state.gtinPackaging = loadGtinPackaging(config.roomKey);
    state.supplierFinance = loadSupplierFinance(config.roomKey);
    state.monthOrders = [];
    state.monthOrdersKey = '';
    state.master = loadMasterForRoom(config.roomKey);
    state.orders = loadLocalOrders(config.roomKey, state.orderTombstones);
    state.syncPendingOrders = new Set(
      loadPendingOrderUpserts(config.roomKey).map((row) => row.order.id),
    );
    state.duplicateQueue = loadIncomingOrderQueue(config.roomKey);
    renderMaster();
    refreshOrders();
    updateCounts();
    processIncomingOrderQueue();
  }
  return syncNow();
}

function initializeSync() {
  $('supabase-url').value = state.syncConfig.url;
  $('supabase-key').value = state.syncConfig.anonKey;
  $('supabase-room').value = state.syncConfig.roomKey;
  if (state.syncConfig.anonKey)
    syncNow().then((ok) => {
      if (!ok) {
        cleanupPreviousCompletedOrders();
        refreshOrders();
      }
    });
  else {
    cleanupPreviousCompletedOrders();
    refreshOrders();
    syncStatus('Offline · Supabase Key를 입력하세요.');
  }
}
