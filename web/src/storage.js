// Shared browser scope: storage. Built together as one classic script.

// 로컬·방별 제한된 유입 이력. 기존 주문의 관찰과 실제 입력을 구분하며 주문을 만들지 않는다.
function recordOrderArrival(source, order, previous, roomKey) {
  const code = insuranceCodeDigits(order?.code);
  if (!roomKey || (code ? code !== '693902650' : canonical(order?.name) !== canonical('아셀리온캡슐 100mg'))) return;
  try {
    const safeId = value => /^[A-Za-z0-9-]{1,80}$/.test(String(value || '')) ? String(value) : '[비표준 ID]',
      snapshot = item => item ? {
        pack: /^\d+C$/i.test(normalizeOrderPack(item.pack)) ? normalizeOrderPack(item.pack).toUpperCase() : '미지정/기타',
        quantity: Number(item.quantity) || 0,
        supplier: ['신덕','지오팜','티제이팜','백제약품','청원양행'].includes(item.supplier) ? item.supplier : '기타/미지정',
        status: ['확정','검토 필요','거래처 확인 필요','전 도매처 품절','장바구니 담기 완료'].includes(item.status) ? item.status : '기타',
        carted: !!item.cartedAt,
      } : null,
      sources = ['cache-restore','outbox-restore','incoming-restore','quick-entry','barcode-entry','incoming-insert','barcode-merge','remote-merge','remote-snapshot','catalog-identity'],
      event = { source: sources.includes(source) ? source : 'unknown', orderId: safeId(order.id), code: '693902650', current: snapshot(order), previous: snapshot(previous) },
      key = `cloverorder.arrival-trace.v1:${roomKey}`,
      stored = JSON.parse(localStorage.getItem(key) || '[]'),
      history = Array.isArray(stored) ? stored.slice(-79) : [],
      last = history.at(-1), signature = JSON.stringify(event);
    if (last?.signature === signature) { last.seen = (Number(last.seen) || 1) + 1; last.at = Date.now(); }
    else history.push({ ...event, signature, seen: 1, at: Date.now(), webBuild: 'otc-compare-review-0.1.61' });
    localStorage.setItem(key, JSON.stringify(history));
  } catch { /* 진단 저장 실패가 주문 처리나 저장을 막지 않는다. */ }
}
function orderArrivalTrace(order) {
  try {
    const stored = JSON.parse(localStorage.getItem(`cloverorder.arrival-trace.v1:${state.syncConfig.roomKey}`) || '[]');
    return Array.isArray(stored) ? stored.filter(entry => entry.orderId === String(order.id)).slice(-12).map(({signature,...entry}) => entry) : [];
  } catch { return []; }
}

function loadCachedOrders(roomKey) {
  try {
    const rows = JSON.parse(localStorage.getItem(`${ORDER_CACHE_PREFIX}${roomKey}`) || '[]');
    return Array.isArray(rows)
      ? rows.filter(shouldShowOrderOnTodayScreen).map((order) => ({
          ...normalizeStoredOrder(order),
          lastAddedAt:
            Number(order.lastAddedAt) ||
            Date.parse(order.createdAt || order.updatedAt || '') ||
            Date.now(),
        }))
      : [];
  } catch {
    return [];
  }
}

function loadOrderOutboxState(roomKey) {
  try {
    const stored = JSON.parse(localStorage.getItem(`${ORDER_OUTBOX_PREFIX}${roomKey}`) || 'null');
    if (Array.isArray(stored))
      return {
        pending: stored.map((row) =>
          row?.order ? row : { id: row?.id, revision: 'legacy', order: row },
        ),
        incoming: [],
      };
    return {
      pending: Array.isArray(stored?.pending) ? stored.pending : [],
      incoming: Array.isArray(stored?.incoming) ? stored.incoming : [],
    };
  } catch {
    return { pending: [], incoming: [] };
  }
}

function loadPendingOrderUpserts(roomKey) {
  const deleted = loadOrderTombstones(roomKey);
  return loadOrderOutboxState(roomKey).pending.filter((row) => row.order?.id && !row.blockedMissing && !deleted.has(row.order.id));
}

function loadLocalOrders(roomKey, tombstones) {
  const cached = loadCachedOrders(roomKey),
    pending = loadPendingOrderUpserts(roomKey),
    pendingIds = new Set(pending.map((row) => row.order.id)),
    byId = new Map(
      cached.filter((order) => !tombstones.has(order.id)).map((order) => [order.id, order]),
    );
  for (const row of pending)
    if (!tombstones.has(row.order.id) && shouldShowOrderOnTodayScreen(row.order))
      byId.set(row.order.id, normalizeStoredOrder(row.order));
  for (const order of byId.values()) recordOrderArrival(pendingIds.has(order.id) ? 'outbox-restore' : 'cache-restore', order, null, roomKey);
  const pendingRows = pending
    .map((row) => byId.get(row.order.id))
    .filter(Boolean)
    .sort(compareIncomingOrderPlacement);
  return [...pendingRows, ...[...byId.values()].filter((order) => !pendingIds.has(order.id))];
}

function loadIncomingOrderQueue(roomKey) {
  // Decisions belong to the current page, not to the durable order outbox.
  // Drop legacy temporary inputs without touching committed pending upserts.
  const outbox = loadOrderOutboxState(roomKey);
  if (outbox.incoming.length) {
    try { localStorage.setItem(`${ORDER_OUTBOX_PREFIX}${roomKey}`, JSON.stringify({ pending: outbox.pending, incoming: [] })); }
    catch (error) { console.warn('[CloverOrder Orders] temporary queue cleanup failed', error.name); }
  }
  return [];
}

function loadOrderTombstones(roomKey) {
  try {
    const ids = JSON.parse(localStorage.getItem(`${ORDER_TOMBSTONE_PREFIX}${roomKey}`) || '[]');
    return new Set(Array.isArray(ids) ? ids.map(String) : []);
  } catch {
    return new Set();
  }
}

function loadPendingOrderDeletes(roomKey) {
  try {
    const ids = JSON.parse(
      localStorage.getItem(`${ORDER_DELETE_PENDING_PREFIX}${roomKey}`) || '[]',
    );
    return new Set(Array.isArray(ids) ? ids.map(String) : []);
  } catch {
    return new Set();
  }
}

function loadPendingCartRequests() {
  try {
    const requests = JSON.parse(localStorage.getItem(CART_REQUESTS_KEY) || '{}');
    return requests && typeof requests === 'object' && !Array.isArray(requests) ? requests : {};
  } catch {
    return {};
  }
}

function savePendingCartRequests(requests) {
  localStorage.setItem(CART_REQUESTS_KEY, JSON.stringify(requests));
}

function markCartRequests(orders) {
  const now = Date.now(),
    requests = loadPendingCartRequests();
  for (const order of orders)
    requests[order.id] = {
      createdAt: now,
      code: String(order.code || ''),
      pack: normalizeOrderPack(order.pack),
      quantity: Number(order.retryQuantity) || Number(order.quantity),
      orderQuantity: Number(order.quantity),
      expiresAt: now + CART_REQUEST_TTL_MS,
      supplier: normalizeOrderSupplier(order.supplier),
      lowestPriceCompare: orderNeedsLowestPriceCompare(order),
      executionVersion: state.extensionVersion || '',
    };
  for (const [id, request] of Object.entries(requests))
    if (
      !Number.isFinite(Number(request?.expiresAt)) ||
      Number(request.expiresAt) + 24 * 60 * 60 * 1000 <= now
    )
      delete requests[id];
  savePendingCartRequests(requests);
}

function pendingCartRequest(orderId) {
  const requests = loadPendingCartRequests(),
    request = requests[orderId];
  if (!request || request.retired === true) return null;
  if (!Number.isFinite(Number(request.expiresAt)) || Number(request.expiresAt) <= Date.now()) {
    return null;
  }
  return request;
}

function clearCartRequest(orderId) {
  const requests = loadPendingCartRequests();
  if (!Object.hasOwn(requests, orderId)) return;
  delete requests[orderId];
  savePendingCartRequests(requests);
}

function retireCartRequest(orderId) {
  const requests = loadPendingCartRequests();
  if (!requests[orderId]) return;
  requests[orderId].expiresAt = Date.now() - 1;
  requests[orderId].retired = true;
  savePendingCartRequests(requests);
}

function cacheOrders() {
  state.orders = state.orders.filter((order) => !currentOrderTombstones().has(order.id));
  for (const order of state.orders) {
    order.workDate = order.workDate || todayLocal();
    order.sourceDevice = order.sourceDevice || getDeviceId();
  }
  clearTimeout(orderCacheSaveTimer);
  orderCacheSaveTimer = setTimeout(
    () =>
      localStorage.setItem(
        `${ORDER_CACHE_PREFIX}${state.syncConfig.roomKey}`,
        JSON.stringify(state.orders),
      ),
    500,
  );
}

function currentOrderTombstones() {
  for (const id of loadOrderTombstones(state.syncConfig.roomKey)) state.orderTombstones.add(id);
  return state.orderTombstones;
}

function persistPendingOrderUpserts(ids = [], deletedIds = [], completedIncomingIds = []) {
  const key = `${ORDER_OUTBOX_PREFIX}${state.syncConfig.roomKey}`,
    outbox = loadOrderOutboxState(state.syncConfig.roomKey),
    byId = new Map(
      outbox.pending.filter(row => row.order?.id).map((row) => [row.order.id, row]),
    ),
    orderById = new Map(state.orders.map((order) => [order.id, order]));
  for (const id of deletedIds) byId.delete(id);
  for (const id of ids) {
    const order = orderById.get(id);
    if (order && !currentOrderTombstones().has(id))
      byId.set(id, { id, revision: crypto.randomUUID(), ...(byId.get(id)?.blockedMissing ? { blockedMissing: true } : {}), order: { ...order } });
  }
  localStorage.setItem(
    key,
    JSON.stringify({
      pending: [...byId.values()],
      incoming: [],
    }),
  );
}

function acknowledgePendingOrderUpserts(revisions) {
  const key = `${ORDER_OUTBOX_PREFIX}${state.syncConfig.roomKey}`,
    outbox = loadOrderOutboxState(state.syncConfig.roomKey),
    records = outbox.pending,
    removed = new Set();
  const remaining = records.filter((row) => {
    if (revisions.get(row.order.id) !== row.revision) return true;
    removed.add(row.order.id);
    return false;
  });
  if (removed.size)
    localStorage.setItem(key, JSON.stringify({ pending: remaining, incoming: [] }));
  return removed;
}

// Preserve the legacy call contract while keeping unconfirmed decisions memory-only.
function persistIncomingOrderQueue() {
  const key = `${ORDER_OUTBOX_PREFIX}${state.syncConfig.roomKey}`,
    outbox = loadOrderOutboxState(state.syncConfig.roomKey);
  localStorage.setItem(
    key,
    JSON.stringify({ pending: outbox.pending, incoming: [] }),
  );
}

function markOrdersDeleted(ids) {
  const tombstones = currentOrderTombstones();
  let changed = false;
  for (const id of ids)
    if (id && !tombstones.has(id)) {
      tombstones.add(id);
      changed = true;
    }
  if (changed) {
    state.orderSnapshotGeneration++;
    localStorage.setItem(
      `${ORDER_TOMBSTONE_PREFIX}${state.syncConfig.roomKey}`,
      JSON.stringify([...tombstones]),
    );
  }
  state.orders = state.orders.filter((order) => !tombstones.has(order.id));
  state.monthOrders = state.monthOrders.filter((order) => !tombstones.has(order.id));
  state.duplicateQueue = state.duplicateQueue.filter(order => !tombstones.has(order.id));
  for (const id of tombstones) state.syncPendingOrders.delete(id);
  persistPendingOrderUpserts([], [...tombstones]);
  // Persist removal now, including an interrupted tab close during a resync.
  clearTimeout(orderCacheSaveTimer);
  localStorage.setItem(`${ORDER_CACHE_PREFIX}${state.syncConfig.roomKey}`, JSON.stringify(state.orders));
  return tombstones;
}

function receiveOrderTombstones(ids) {
  markOrdersDeleted(ids || []);
  refreshOrders();
}

// Legacy queued writes have no reliable "new unsent" provenance. Preserve their
// data for recovery, but never recreate a server-missing ID from an old outbox.
function quarantineMissingOrderUpserts(ids) {
  const blocked = new Set(ids), key = `${ORDER_OUTBOX_PREFIX}${state.syncConfig.roomKey}`,
    outbox = loadOrderOutboxState(state.syncConfig.roomKey);
  localStorage.setItem(key, JSON.stringify({ ...outbox, incoming: [], pending: outbox.pending.map(row =>
    blocked.has(row.order?.id) ? { ...row, blockedMissing: true } : row) }));
  state.orders = state.orders.filter(order => !blocked.has(order.id));
  for (const id of blocked) state.syncPendingOrders.delete(id);
  clearTimeout(orderCacheSaveTimer);
  localStorage.setItem(`${ORDER_CACHE_PREFIX}${state.syncConfig.roomKey}`, JSON.stringify(state.orders));
  if (blocked.size) toast(`서버에 없는 이전 전송 ${blocked.size}건은 자동 복원을 보류했습니다. 원본은 이 기기에 보관했습니다.`);
}

function persistPendingOrderDeletes(removedIds = []) {
  const key = `${ORDER_DELETE_PENDING_PREFIX}${state.syncConfig.roomKey}`,
    merged = loadPendingOrderDeletes(state.syncConfig.roomKey);
  for (const id of state.syncPendingDeletes) merged.add(id);
  for (const id of removedIds) {
    merged.delete(id);
    state.syncPendingDeletes.delete(id);
  }
  state.syncPendingDeletes = new Set(merged);
  localStorage.setItem(key, JSON.stringify([...merged]));
}

function compareIncomingOrderPlacement(a, b) {
  const addedA = Number(a.lastAddedAt) || Date.parse(a.createdAt || a.updatedAt || '') || 0,
    addedB = Number(b.lastAddedAt) || Date.parse(b.createdAt || b.updatedAt || '') || 0;
  if (addedA !== addedB) return addedB - addedA;
  if (a.arrivalBatchId && a.arrivalBatchId === b.arrivalBatchId)
    return Number(a.arrivalBatchIndex || 0) - Number(b.arrivalBatchIndex || 0);
  return (Date.parse(b.updatedAt || 0) || 0) - (Date.parse(a.updatedAt || 0) || 0);
}

function saveOrders(ids = [], deletedIds = [], completedIncomingIds = []) {
  if (ids.length) state.orderSnapshotGeneration++;
  const now = new Date().toISOString();
  const orderById = new Map(state.orders.map((order) => [order.id, order]));
  for (const id of ids) {
    const order = orderById.get(id);
    if (order) {
      Object.assign(order, normalizeStoredOrder(order));
      order.updatedAt = now;
      order.workDate = order.workDate || todayLocal();
      order.sourceDevice = order.sourceDevice || getDeviceId();
    }
  }
  if (deletedIds.length) markOrdersDeleted(deletedIds);
  state.orderOutboxWriteFailed = false;
  try {
    persistPendingOrderUpserts(ids, deletedIds, completedIncomingIds);
  } catch (error) {
    state.orderOutboxWriteFailed = true;
    console.error('[CloverOrder Orders] local outbox write failed', error);
    toast('⚠ 주문 로컬 저장에 실패했습니다. 저장 공간을 확인해주세요.');
  }
  cacheOrders();
  ids.forEach((id) => {
    if (currentOrderTombstones().has(id)) return;
    state.syncPendingDeletes.delete(id);
    state.syncPendingOrders.add(id);
  });
  deletedIds.forEach((id) => {
    state.syncPendingOrders.delete(id);
    state.syncPendingDeletes.add(id);
  });
  if (deletedIds.length) persistPendingOrderDeletes();
  syncStatus();
  const result = new Promise((resolve) => state.syncOrderWaiters.push(resolve));
  clearTimeout(state.syncOrderTimer);
  if (!state.syncClient) {
    const waiters = state.syncOrderWaiters.splice(0);
    waiters.forEach((resolve) => resolve(false));
    return Promise.resolve(false);
  }
  if (deletedIds.length) flushPendingOrderSync();
  else
    state.syncOrderTimer = setTimeout(() => {
      if (state.composing || Date.now() < state.compositionQuietUntil) {
        state.syncOrderTimer = setTimeout(() => flushPendingOrderSync(), 500);
        return;
      }
      flushPendingOrderSync();
    }, 500);
  return result;
}
