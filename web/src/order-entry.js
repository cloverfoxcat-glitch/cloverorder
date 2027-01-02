// Shared browser scope: order-entry. Built together as one classic script.

function prepareIncomingOrder(order) {
  order.syncLocalCreate = true;
  applySupplierRulesToOrders([order], null, { persist: false });
  if (orderCanEnterCart(order)) {
    order.status = '확정';
    const saved = rememberCartOrderInMaster(order);
    saveMaster([saved.id]);
  }
  return order;
}

function addQuickOrder(event) {
  event.preventDefault();
  const name = $('quick-order-name').value.trim();
  const code = $('quick-order-code').value.trim();
  const pack = normalizeOrderPack($('quick-order-pack').value);
  const quantity = Number($('quick-order-quantity').value);
  const supplierChoice = $('quick-order-supplier').value;
  const supplier = (
    supplierChoice === '__new__' ? $('quick-order-new-supplier').value : supplierChoice
  ).trim();
  const product =
    state.master.find((item) => item.id === $('quick-order-name').dataset.productId) ||
    resolveProductMatch({ code, name }).product;
  const match = product ? null : resolveProductMatch({ code, name });
  if (!name || !pack || !Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
    toast('약품명, 규격과 1~999 사이의 정수 수량을 확인해주세요.');
    return;
  }
  const manualSupplier = $('quick-order-supplier').dataset.manuallySelected === 'true',
    packSettings = packSettingsFor(product, pack),
    configuredSupplier = configuredManualWholesaler(product, pack);
  const resolvedSupplier = defaultOrderSupplier(
    product || name,
    manualSupplier ? supplier : '',
    pack,
  );
  const knownSupplier =
    state.master.some((item) => item.supplier === resolvedSupplier) ||
    ORDER_SUPPLIERS.includes(resolvedSupplier);
  const selectedCompare = packSettings
    ? !!packSettings.lowestPriceCompare
    : !!product?.lowestPriceCompare || $('quick-order-lowest-price-compare')?.checked;
  const scanCode = pendingDesktopBarcodeCode;
  if (scanCode && product) {
    rememberScannedBarcode(product, scanCode);
    saveBarcodePackMapping(scanCode, pack);
  }
  const order = {
    id: crypto.randomUUID(),
    productId: product?.id || '',
    code: code || product?.code || scanCode || '',
    name: product?.name || name,
    pack,
    quantity,
    supplier: resolvedSupplier || (selectedCompare ? enabledSupplierPriority()[0] : ''),
    customSupplier: resolvedSupplier,
    customSupplierActive: !!resolvedSupplier && !knownSupplier,
    supplierManuallySelected: manualSupplier || !!configuredSupplier,
    customPack: pack,
    customPackActive: !product?.packs.includes(pack),
    orderType: packSettings?.orderType || product?.orderType || 'unclassified',
    lowestPriceCompare: resolvedSupplier === EXCLUSIVE_SUPPLIER ? false : selectedCompare,
    fixedSupplier: !!configuredSupplier,
    attemptedSuppliers: [],
    matchNeedsReview: !!match?.matchNeedsReview,
    matchSuggestions: (match?.candidates || []).map((candidate) => candidate.product.id),
    status: '검토 필요',
    compareStatus: '',
    barcodeScan: !!scanCode,
    scannedBarcode: scanCode || '',
    ...(scanCode ? scannedPackageIdentity(scanCode) : {}),
    lastAddedAt: Date.now(),
    workDate: todayLocal(),
    sourceDevice: getDeviceId(),
    updatedAt: new Date().toISOString(),
  };
  prepareIncomingOrder(order);
  recordOrderArrival('quick-entry', order, null, state.syncConfig.roomKey);
  queueIncomingOrders([order]);
  pendingDesktopBarcodeCode = '';
  $('quick-order-dialog').close();
  resetQuickOrderDialog();
  const inserted = state.orders.find(item => item.id === order.id);
  if (inserted && !order.barcodeScan) {
    revealManualIncomingOrder(inserted);
  } else refreshOrders();
  if (!inserted && state.duplicatePending?.order.id !== order.id && !state.orderOutboxWriteFailed && state.duplicateQueue.some(item => item.id === order.id))
    toast('앞선 품목의 합산 확인 대기 중입니다. 확인 후 목록에 반영됩니다.');
}

function revealManualIncomingOrder(order) {
  selectedCartSupplier = normalizeOrderSupplier(order.supplier);
  cartListMode = 'pending';
  selectedCartPage = 0;
  refreshOrders(true);
}

function orderMatchesProduct(left, right) {
  const a = packageIdentity(left), b = packageIdentity(right);
  if (a.gtin14 !== b.gtin14 || a.packType !== b.packType) return false;
  const leftPack = canonical(String(left.pack || '').normalize('NFKC')),
    rightPack = canonical(String(right.pack || '').normalize('NFKC'));
  if (!leftPack || !rightPack || leftPack !== rightPack) return false;
  const leftCode = productCodeKey(left.code),
    rightCode = productCodeKey(right.code);
  if (leftCode && rightCode) return leftCode === rightCode;
  if (left.productId && right.productId && left.productId === right.productId) return true;
  return canonical(left.name) === canonical(right.name);
}

function manualOrderMatchesProduct(left, right) {
  if (!orderMatchesProduct(left, right)) return false;
  const container = order => {
    const product = state.master.find(item=>item.id===order.productId) || findProduct(order);
    return preferredOrderContainer({...order,...configuredPackageIdentity(order)},product,order.pack);
  };
  return container(left) === container(right);
}
function pendingManualDuplicate(order) {
  return state.orders.find(item=>isPendingOrder(item) && shouldShowOrderOnTodayScreen(item) && manualOrderMatchesProduct(item,order));
}
function completedManualDuplicate(order) {
  return state.orders.find(item=>!isPendingOrder(item) && isTodayOrderDate(item.workDate) && manualOrderMatchesProduct(item,order));
}
function markCompletedDuplicateNotice(order) {
  const completed = completedManualDuplicate(order);
  if (!completed) return;
  order.duplicateWarning = true;
  order.duplicateOf = completed.id;
}
function pendingManualQuantity(order) {
  const retry = Number(order.retryQuantity), quantity = Number(order.quantity);
  return Number.isInteger(retry) && retry > 0 && retry <= quantity ? retry : Number.isInteger(quantity) && quantity > 0 ? quantity : 0;
}

const handledIncomingOrderIds = new Set();

function queueIncomingOrders(orders) {
  const batchId = crypto.randomUUID(),
    batchAddedAt = Date.now();
  state.duplicateQueue.push(
    ...orders.filter(order => !handledIncomingOrderIds.has(order.id)).map((order, index) => ({
      ...normalizeStoredOrder(order),
      lastAddedAt: Number(order.lastAddedAt) || batchAddedAt,
      arrivalBatchId: batchId,
      arrivalBatchIndex: index,
    })),
  );
  try {
    persistIncomingOrderQueue();
  } catch (error) {
    console.error('[CloverOrder Orders] incoming queue write failed', error);
    toast('⚠ 스캔 대기 내용을 로컬에 저장하지 못했습니다. 저장 공간을 확인해주세요.');
  }
  processIncomingOrderQueue();
}

function insertIncomingOrderAtTop(order) {
  const previousIndex =
    Number(order.arrivalBatchIndex) > 0
      ? state.orders.findIndex(
          (item) =>
            item.arrivalBatchId === order.arrivalBatchId &&
            Number(item.arrivalBatchIndex) === Number(order.arrivalBatchIndex) - 1,
        )
      : -1;
  state.orders.splice(previousIndex >= 0 ? previousIndex + 1 : 0, 0, order);
}

function moveOrderToIncomingPosition(order, incoming) {
  const currentIndex = state.orders.indexOf(order);
  if (currentIndex >= 0) state.orders.splice(currentIndex, 1);
  order.lastAddedAt = Number(incoming.lastAddedAt) || Date.now();
  order.arrivalBatchId = incoming.arrivalBatchId;
  order.arrivalBatchIndex = incoming.arrivalBatchIndex;
  insertIncomingOrderAtTop(order);
}

function processIncomingOrderQueue() {
  if (state.duplicatePending) {
    if ($('duplicate-order-dialog').open) return;
    // Recover a closed dialog left behind by an interrupted/older UI without discarding its input.
    state.duplicatePending = null;
  }
  if (!state.duplicateQueue.length) return;
  const order = state.duplicateQueue[0];
  if (handledIncomingOrderIds.has(order.id) || currentOrderTombstones().has(order.id)) {
    state.duplicateQueue.shift();
    persistIncomingOrderQueue();
    processIncomingOrderQueue();
    return;
  }
  if (state.orders.some((item) => item.id === order.id)) {
    persistPendingOrderUpserts([], [], [order.id]);
    state.duplicateQueue.shift();
    persistIncomingOrderQueue();
    processIncomingOrderQueue();
    return;
  }
  const samePack = state.orders.find(
    (item) => isTodayOrderDate(item.workDate) && orderMatchesProduct(item, order),
  );
  if (order.barcodeScan && samePack) {
    const previous = { ...samePack, attemptedSuppliers: [...(samePack.attemptedSuppliers || [])] },
      increment = Number(order.quantity) || 1;
    if (Number(samePack.quantity || 0) + increment > 999) {
      toast('합산 수량은 999개를 넘을 수 없습니다. 주문 품목을 확인해주세요.');
      state.duplicateQueue.shift();
      persistIncomingOrderQueue();
      processIncomingOrderQueue();
      return;
    }
    const wasCarted = !!samePack.cartedAt || !!samePack.pendingDuplicateMerge;
    samePack.quantity = Number(samePack.quantity || 0) + increment;
    samePack.supplier = order.supplier;
    samePack.supplierRuleKeyword = order.supplierRuleKeyword || '';
    samePack.supplierManuallySelected = !!order.supplierManuallySelected;
    samePack.fixedSupplier = !!order.fixedSupplier;
    samePack.attemptedSuppliers = [];
    samePack.retryExhausted = false;
    if (wasCarted) {
      samePack.retryQuantity = Number(samePack.retryQuantity || 0) + increment;
      samePack.pendingDuplicateMerge = true;
      samePack.cartedAt = '';
      samePack.cartedSupplier = '';
      samePack.status = '확정';
    } else if (!samePack.supplierManuallySelected) {
      samePack.status = '확정';
      samePack.extensionMessage = '';
    }
    recordOrderArrival('barcode-merge', samePack, previous, state.syncConfig.roomKey);
    moveOrderToIncomingPosition(samePack, order);
    saveOrders([samePack.id], [], [order.id]);
    if (state.orderOutboxWriteFailed) {
      Object.assign(samePack, previous);
      cacheOrders();
      refreshOrders();
      return;
    }
    state.duplicateQueue.shift();
    persistIncomingOrderQueue();
    revealScannedOrder(samePack);
    processIncomingOrderQueue();
    return;
  }
  const existing = pendingManualDuplicate(order);
  if (existing) {
    state.duplicatePending = { existingId: existing.id, order };
    $('duplicate-order-title').textContent = '대기 품목 중복';
    $('duplicate-order-message').textContent =
      `${order.name} · ${order.pack} 대기에 ${pendingManualQuantity(existing)}개가 있습니다. 추가 ${order.quantity}개를 합산하거나 별도로 추가하세요.`;
    $('duplicate-order-dialog').showModal();
    return;
  }
  markCompletedDuplicateNotice(order);
  recordOrderArrival('incoming-insert', order, null, state.syncConfig.roomKey);
  insertIncomingOrderAtTop(order);
  saveOrders([order.id], [], [order.id]);
  if (state.orderOutboxWriteFailed) {
    state.orders = state.orders.filter((item) => item.id !== order.id);
    cacheOrders();
    refreshOrders();
    return;
  }
  state.duplicateQueue.shift();
  persistIncomingOrderQueue();
  if (order.barcodeScan) revealScannedOrder(order);
  else refreshOrders();
  if (order.duplicateWarning) toast(`${order.name} · 오늘 이미 담김 · 신규 ${order.quantity}개만 대기에 추가했습니다.`);
  else if (!order.barcodeScan) toast('주문 목록에 품목을 추가했습니다.');
  processIncomingOrderQueue();
}

function resolveIncomingDuplicate(merge) {
  const pending = state.duplicatePending;
  if (!pending) return;
  if (handledIncomingOrderIds.has(pending.order.id) || state.orders.some(order => order.id === pending.order.id)) {
    finishIncomingDuplicate(pending.order.id);
    refreshOrders(true);
    processIncomingOrderQueue();
    return;
  }
  // Re-read live pending state: the original target may have completed or been deleted while the dialog was open.
  const original = state.orders.find(item=>item.id===pending.existingId),
    existing = original && isPendingOrder(original) && manualOrderMatchesProduct(original,pending.order) ? original : pendingManualDuplicate(pending.order);
  if (merge && existing) {
    if (pendingCartRequest(existing.id) || preparingCartOrders.has(String(existing.id)) || errorResolutionKind(existing) === 'cart-confirmation')
      return toast('담기 처리 또는 담김 확인 중인 품목입니다. 확인이 끝난 뒤 합산해주세요.');
    const previous = { ...existing, attemptedSuppliers: [...(existing.attemptedSuppliers || [])] },
      added = Number(pending.order.quantity || 1);
    if (pendingManualQuantity(existing) + added > 999)
      return toast('합산 수량은 999개를 넘을 수 없습니다. 별도로 추가하거나 수량을 확인해주세요.');
    existing.quantity = pendingManualQuantity(existing) + added;
    delete existing.retryQuantity;
    delete existing.pendingDuplicateMerge;
    existing.status = orderCanEnterCart(existing) ? '확정' : '검토 필요';
    existing.extensionMessage = '';
    invalidateOrderStockEvidence(existing);
    recordOrderArrival('manual-merge', existing, previous, state.syncConfig.roomKey);
    moveOrderToIncomingPosition(existing, pending.order);
    saveOrders([existing.id], [], [pending.order.id]);
    if (state.orderOutboxWriteFailed) {
      Object.assign(existing, previous);
      cacheOrders();
      refreshOrders();
      return;
    }
  } else {
    markCompletedDuplicateNotice(pending.order);
    if (existing && !pending.order.duplicateOf) pending.order.duplicateOf = existing.id;
    insertIncomingOrderAtTop(pending.order);
    saveOrders([pending.order.id], [], [pending.order.id]);
    if (state.orderOutboxWriteFailed) {
      state.orders = state.orders.filter((item) => item.id !== pending.order.id);
      cacheOrders();
      refreshOrders();
      return;
    }
  }
  finishIncomingDuplicate(pending.order.id);
  revealManualIncomingOrder(merge && existing ? existing : pending.order);
  processIncomingOrderQueue();
}

function finishIncomingDuplicate(id) {
  handledIncomingOrderIds.add(id);
  state.duplicateQueue = state.duplicateQueue.filter(order => order.id !== id);
  persistIncomingOrderQueue();
  state.duplicatePending = null;
  $('duplicate-order-dialog').close();
}

// Dismissing a duplicate decision cancels only that new input, never the existing order.
function cancelIncomingDuplicate() {
  const pending = state.duplicatePending;
  if (!pending) return;
  const previousQueue = state.duplicateQueue;
  state.duplicateQueue = previousQueue.filter(order => order.id !== pending.order.id);
  try { persistIncomingOrderQueue(); }
  catch (error) {
    state.duplicateQueue = previousQueue;
    if (!$('duplicate-order-dialog').open) $('duplicate-order-dialog').showModal();
    toast('추가 취소를 저장하지 못했습니다. 저장 공간을 확인하고 다시 시도해주세요.');
    return;
  }
  handledIncomingOrderIds.add(pending.order.id);
  state.duplicatePending = null;
  $('duplicate-order-dialog').close();
  processIncomingOrderQueue();
  refreshOrders(true);
}
