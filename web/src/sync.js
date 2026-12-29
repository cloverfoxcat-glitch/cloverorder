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

function syncStatus(label, connected = false) {
  state.syncReady = connected;
  if ($('sync-status')) {
    $('sync-status').textContent = label;
    $('sync-status').classList.toggle('is-online', connected);
  }
  if ($('local-badge-text'))
    $('local-badge-text').textContent = connected ? '실시간 동기화 중' : '이 기기에 저장';
  if ($('local-badge')) $('local-badge').classList.toggle('is-synced', connected);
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
    status: `${baseStatus}${barcodeSuffix}${insuranceSuffix}${manualSupplierSuffix}${ruleSuffix}${arrivalSuffix}${addedSuffix}${attemptedSupplierSuffix}${retrySuffix}${attempt}`,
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
      !!current &&
      (Date.parse(current.updatedAt || 0) || 0) > (Date.parse(row.updated_at || 0) || 0);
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
    hasInsuranceCode = /^\d{6,}$/.test(insuranceCodeDigits(code)),
    type = hasInsuranceCode && rawType === 'lowest_price' ? 'manual' : rawType,
    lowestPriceCompare =
      !hasInsuranceCode && (rawType === 'lowest_price' || !!current?.lowestPriceCompare);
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
      .replace(/ · \[RULE:[^\]]+\]/, '');
  const carted = storedStatus.match(/^장바구니 담기 완료 · (\d{4}-\d{2}-\d{2}) · (.*)$/),
    failure = storedStatus.match(/^(확정|검토 필요|거래처 확인 필요|전 도매처 품절) · (.*)$/),
    status = failure?.[1] || storedStatus;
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
    updatedAt: row.updated_at,
  };
}

function mergeMasterRows(rows) {
  const byId = new Map(state.master.map((p) => [p.id, p])),
    supplierRepairs = [];
  for (const row of rows) {
    if (!row?.id || !row.drug_name || isSupplierSettingsRow(row)) continue;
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

function replaceMasterRows(rows, localChangesAfter = Date.now()) {
  const rawRows = (rows || []).filter(
      (row) => row?.id && row.drug_name && !isSupplierSettingsRow(row),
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
  for (const product of state.master) {
    if (!state.syncPendingMasters.has(product.id)) continue;
    if (Date.parse(product.updatedAt || 0) >= localChangesAfter) {
      byId.set(product.id, product);
      retainedPending.add(product.id);
    }
  }
  state.syncPendingMasters = retainedPending;
  const before = [...byId.values()],
    deduped = deduplicateMasterProducts(before),
    keepIds = new Set(deduped.map((product) => product.id));
  const remoteDuplicateIds = rawRows.filter((row) => !keepIds.has(row.id)).map((row) => row.id);
  state.masterSnapshotReady = true;
  state.master = deduped;
  collectProductManufacturers(state.master);
  applySupplierRulesToMaster({ notify: false });
  storeMasterCache();
  renderMaster();
  updateCounts();
  refreshOrders();
  repairAselionCatalog();
  if (supplierRepairs.length) queueMasterSync(supplierRepairs.filter((id) => keepIds.has(id)));
  deleteSupabaseMasterIds(remoteDuplicateIds);
}

function deleteSupabaseMasterIds(ids) {
  if (!state.syncClient || !ids?.length) return;
  state.syncClient
    .from('pharmacy_master')
    .delete()
    .in('id', [...new Set(ids)])
    .eq('room_key', state.syncConfig.roomKey)
    .then(({ error }) => {
      if (error) console.warn('Supabase 중복 약품 정리 실패', error.message);
    });
}

function mergeOrderRows(rows) {
  const tombstones = currentOrderTombstones(),
    byId = new Map(state.orders.filter((order) => !tombstones.has(order.id)).map((o) => [o.id, o])),
    orderById = new Map(byId),
    productById = buildMasterIndex().byId,
    existingIds = new Set(byId.keys()),
    additions = [],
    repositioned = [],
    staleCompleted = [];
  for (const row of rows) {
    if (!row?.id || tombstones.has(row.id) || !row.drug_name) continue;
    const remote = remoteOrder(row, orderById, productById),
      local = byId.get(row.id),
      chosen =
        local && Date.parse(local.updatedAt || 0) > Date.parse(remote.updatedAt || 0)
          ? local
          : remote;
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
  refreshOrders();
}

function replaceOrderRows(rows, localChangesAfter = Date.now()) {
  const tombstones = currentOrderTombstones(),
    byId = new Map(),
    previousById = new Map(state.orders.map((order) => [order.id, order])),
    productById = buildMasterIndex().byId,
    existingIds = [...previousById.keys()],
    staleCompleted = [];
  for (const row of rows || []) {
    if (!row?.id || tombstones.has(row.id) || !row.drug_name) continue;
    const order = remoteOrder(row, previousById, productById);
    if (shouldShowOrderOnTodayScreen(order)) {
      recordOrderArrival('remote-snapshot', order, previousById.get(row.id), state.syncConfig.roomKey);
      byId.set(row.id, order);
    }
    else if (isPreviousCompletedOrder(order)) staleCompleted.push(order);
  }
  const snapshotStartedAt = Number(localChangesAfter) || 0;
  for (const order of state.orders) {
    if (tombstones.has(order.id) || !shouldShowOrderOnTodayScreen(order)) continue;
    const changedDuringSnapshot = (Date.parse(order.updatedAt || '') || 0) >= snapshotStartedAt;
    if (!state.syncPendingOrders.has(order.id) && !changedDuringSnapshot) continue;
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
  applySupplierRulesToOrders();
  cacheOrders();
  cleanupPreviousCompletedOrders(staleCompleted);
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
  const reusable =
    referenced && channelIsJoinedOrJoining(referenced)
      ? referenced
      : matching.find((channel) => channelIsJoinedOrJoining(channel));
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
  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') {
      syncStatus('연결됨', true);
    } else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) {
      if (state.syncChannel === channel) {
        state.syncChannel = null;
        state.syncChannelRoom = '';
      }
      syncStatus('Offline');
    }
  });
  return channel;
}

async function syncMasterRows(ids) {
  if (!state.syncClient || !ids.length) return;
  const rows = ids
    .map((id) => state.master.find((p) => p.id === id))
    .filter(Boolean)
    .map(masterToRow);
  if (!rows.length) return;
  rows.forEach((row) => rememberLocalEcho('masters', row.id, row.updated_at));
  const { error } = await state.syncClient
    .from('pharmacy_master')
    .upsert(rows, { onConflict: 'id' });
  if (error) throw error;
}

async function syncOrderRows(ids) {
  if (!state.syncClient || !ids.length) return;
  const tombstones = currentOrderTombstones(),
    ordersById = new Map(state.orders.map((order) => [order.id, order]));
  for (const row of loadPendingOrderUpserts(state.syncConfig.roomKey))
    if (!ordersById.has(row.order.id)) ordersById.set(row.order.id, row.order);
  const rows = ids
    .filter((id) => !tombstones.has(id))
    .map((id) => ordersById.get(id))
    .filter(Boolean)
    .map(orderToRow);
  if (!rows.length) return;
  rows.forEach((row) => rememberLocalEcho('orders', row.id, row.updated_at));
  const { error } = await state.syncClient
    .from('pharmacy_orders')
    .upsert(rows, { onConflict: 'id' });
  if (error) throw error;
}

function flushPendingOrderSync() {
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
      const outboxById = new Map(
          loadPendingOrderUpserts(state.syncConfig.roomKey).map((row) => [row.order.id, row]),
        ),
        sentRevisions = new Map(
          upserts
            .map((id) => [id, outboxById.get(id)?.revision])
            .filter(([, revision]) => revision),
        );
      await syncOrderRows(upserts);
      for (const id of acknowledgePendingOrderUpserts(sentRevisions))
        state.syncPendingOrders.delete(id);
      if (deletes.length) {
        const { error } = await state.syncClient
          .from('pharmacy_orders')
          .delete()
          .in('id', deletes)
          .eq('room_key', state.syncConfig.roomKey);
        if (error) throw error;
      }
      persistPendingOrderDeletes(deletes);
      return true;
    });
  state.syncOrderQueue = operation;
  operation.then(
    () => waiters.forEach((resolve) => resolve(true)),
    (error) => {
      for (const id of upserts)
        if (!currentOrderTombstones().has(id)) state.syncPendingOrders.add(id);
      for (const id of deletes) state.syncPendingDeletes.add(id);
      persistPendingOrderDeletes();
      syncStatus('Offline');
      console.warn('Supabase 주문 동기화 실패', error.message);
      waiters.forEach((resolve) => resolve(false));
    },
  );
  return operation;
}

function queueMasterSync(ids) {
  if (!state.syncClient || !ids?.length) return;
  ids.forEach((id) => state.syncPendingMasters.add(id));
  clearTimeout(state.syncMasterTimer);
  if (!state.masterSnapshotReady) return;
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
  if (!state.syncClient || !state.masterSnapshotReady) return state.syncMasterQueue;
  const pending = [...state.syncPendingMasters].filter((id) =>
    state.master.some((product) => product.id === id),
  );
  state.syncPendingMasters.clear();
  if (!pending.length) return state.syncMasterQueue;
  state.syncMasterQueue = state.syncMasterQueue
    .then(() => syncMasterRows(pending))
    .catch((error) => {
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
  if (payload.eventType === 'DELETE') {
    if (payload.old?.id === SUPPLIER_SETTINGS_PRODUCT_ID) return;
    state.master = state.master.filter((p) => p.id !== payload.old?.id);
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
  if (payload.eventType === 'DELETE') {
    markOrdersDeleted([payload.old?.id]);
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

async function performSyncNow() {
  while (state.composing || Date.now() < state.compositionQuietUntil)
    await new Promise((resolve) => setTimeout(resolve, 100));
  const config = state.syncConfig;
  if (!config.url || !config.anonKey || !config.roomKey) {
    if (state.syncClient && state.syncChannelRoom)
      await removeRoomChannels(state.syncClient, state.syncChannelRoom);
    state.syncChannel = null;
    state.syncChannelRoom = '';
    state.syncClient = null;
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
    await flushPendingOrderSync();
    if (state.syncChannelRoom && state.syncChannelRoom !== config.roomKey)
      await removeRoomChannels(client, state.syncChannelRoom);
    const localChangesAfter = Date.now(),
      orderGeneration = state.orderSnapshotGeneration,
      today = todayLocal(),
      monthStart = `${today.slice(0, 7)}-01`,
      monthKey = `${config.roomKey}:${today.slice(0, 7)}`;
    const monthOrdersRequest =
      state.monthOrdersKey === monthKey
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
    await reconcileSupplierSettingsRow(masters.find(isSupplierSettingsRow) || null);
    if (state.composing || Date.now() < state.compositionQuietUntil) {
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
      replaceMasterRows(masters, localChangesAfter);
      if (orderGeneration === state.orderSnapshotGeneration)
        replaceOrderRows(screenOrderRows, localChangesAfter);
      if (monthOrders !== null) {
        const orderById = new Map(state.orders.map((order) => [order.id, order])),
          productById = buildMasterIndex().byId;
        state.monthOrders = (monthOrders || []).map((row) =>
          remoteOrder(row, orderById, productById),
        );
        state.monthOrdersKey = monthKey;
      }
      refreshOrders();
      clearTimeout(state.syncMasterTimer);
      await flushPendingMasterSync();
    }
    cacheOrders();
    const realtimeChannel = await ensureRealtimeChannel(client, config.roomKey);
    if (String(realtimeChannel?.state || '').toLowerCase() === 'joined') syncStatus('연결됨', true);
    if (state.syncReady) $('sync-status').textContent = '연결됨 · 지금 동기화 완료';
    else $('sync-status').textContent = 'Data 동기화 완료 · 실시간 연결 중';
    return true;
  } catch (error) {
    syncStatus(`Offline · ${error.message || '연결 실패'}`);
    console.warn('Supabase 연결 실패', error);
    return false;
  }
}

async function syncNow() {
  if (state.syncInFlight) return state.syncInFlight;
  const run = Promise.resolve().then(() => performSyncNow());
  state.syncInFlight = run;
  try {
    return await run;
  } finally {
    if (state.syncInFlight === run) state.syncInFlight = null;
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
    state.syncReady = false;
    syncStatus('연결 중…');
  }
  if (roomChanged) {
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
