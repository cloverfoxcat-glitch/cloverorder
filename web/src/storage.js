// Shared browser scope: storage. Built together as one classic script.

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
  return loadOrderOutboxState(roomKey).pending.filter((row) => row.order?.id);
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
  const pendingRows = pending
    .map((row) => byId.get(row.order.id))
    .filter(Boolean)
    .sort(compareIncomingOrderPlacement);
  return [...pendingRows, ...[...byId.values()].filter((order) => !pendingIds.has(order.id))];
}

function loadIncomingOrderQueue(roomKey) {
  return loadOrderOutboxState(roomKey)
    .incoming.filter((order) => order?.id)
    .map(normalizeStoredOrder);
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
  if (!request) return null;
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
      loadPendingOrderUpserts(state.syncConfig.roomKey).map((row) => [row.order.id, row]),
    ),
    orderById = new Map(state.orders.map((order) => [order.id, order])),
    completed = new Set(completedIncomingIds);
  for (const id of deletedIds) byId.delete(id);
  for (const id of ids) {
    const order = orderById.get(id);
    if (order && !currentOrderTombstones().has(id))
      byId.set(id, { id, revision: crypto.randomUUID(), order: { ...order } });
  }
  localStorage.setItem(
    key,
    JSON.stringify({
      pending: [...byId.values()],
      incoming: outbox.incoming.filter((order) => !completed.has(order.id)),
    }),
  );
}

function acknowledgePendingOrderUpserts(revisions) {
  const key = `${ORDER_OUTBOX_PREFIX}${state.syncConfig.roomKey}`,
    outbox = loadOrderOutboxState(state.syncConfig.roomKey),
    records = loadPendingOrderUpserts(state.syncConfig.roomKey),
    removed = new Set();
  const remaining = records.filter((row) => {
    if (revisions.get(row.order.id) !== row.revision) return true;
    removed.add(row.order.id);
    return false;
  });
  if (removed.size)
    localStorage.setItem(key, JSON.stringify({ pending: remaining, incoming: outbox.incoming }));
  return removed;
}

function persistIncomingOrderQueue() {
  const key = `${ORDER_OUTBOX_PREFIX}${state.syncConfig.roomKey}`,
    outbox = loadOrderOutboxState(state.syncConfig.roomKey);
  localStorage.setItem(
    key,
    JSON.stringify({ pending: outbox.pending, incoming: state.duplicateQueue }),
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
  return tombstones;
}

function receiveOrderTombstones(ids) {
  let changed = false;
  for (const id of ids || [])
    if (id && !state.orderTombstones.has(id)) {
      state.orderTombstones.add(id);
      changed = true;
    }
  if (changed) state.orderSnapshotGeneration++;
  state.orders = state.orders.filter((order) => !state.orderTombstones.has(order.id));
  try {
    persistPendingOrderUpserts([], ids || []);
  } catch (error) {
    console.warn('[CloverOrder Orders] outbox tombstone cleanup failed', error);
  }
  for (const id of ids || []) state.syncPendingOrders.delete(id);
  cacheOrders();
  refreshOrders();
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
