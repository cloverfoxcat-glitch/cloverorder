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
  refreshOrders();
  $('quick-order-dialog').close();
  resetQuickOrderDialog();
  toast('주문 목록에 품목을 추가했습니다.');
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

function queueIncomingOrders(orders) {
  const batchId = crypto.randomUUID(),
    batchAddedAt = Date.now();
  state.duplicateQueue.push(
    ...orders.map((order, index) => ({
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
  if (state.duplicatePending || !state.duplicateQueue.length) return;
  const order = state.duplicateQueue[0];
  if (currentOrderTombstones().has(order.id)) {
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
  const existing = state.orders.find(
    (item) =>
      isTodayOrderDate(item.workDate) &&
      (item.cartedAt || item.pendingDuplicateMerge) &&
      orderMatchesProduct(item, order),
  );
  if (existing) {
    state.duplicatePending = { existingId: existing.id, order };
    $('duplicate-order-message').textContent =
      `${order.name}은(는) 오늘 이미 ${existing.quantity}개 장바구니에 담겼습니다. 추가 주문 수량을 합산할까요?`;
    $('duplicate-order-dialog').showModal();
    return;
  }
  if (samePack) order.duplicateWarning = true;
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
  processIncomingOrderQueue();
}

function resolveIncomingDuplicate(merge) {
  const pending = state.duplicatePending;
  if (!pending) return;
  const existing = state.orders.find((item) => item.id === pending.existingId);
  if (merge && existing) {
    const previous = { ...existing, attemptedSuppliers: [...(existing.attemptedSuppliers || [])] },
      added = Number(pending.order.quantity || 1);
    if (Number(existing.quantity || 0) + added > 999)
      return toast('합산 수량은 999개를 넘을 수 없습니다. 그대로 담거나 수량을 확인해주세요.');
    existing.quantity = Number(existing.quantity || 0) + added;
    existing.retryQuantity = Number(existing.retryQuantity || 0) + added;
    existing.pendingDuplicateMerge = true;
    existing.supplier = pending.order.supplier;
    existing.supplierRuleKeyword = pending.order.supplierRuleKeyword || '';
    existing.supplierManuallySelected = !!pending.order.supplierManuallySelected;
    existing.fixedSupplier = !!pending.order.fixedSupplier;
    existing.status = '확정';
    existing.cartedAt = '';
    existing.cartedSupplier = '';
    existing.attemptedSuppliers = [];
    existing.retryExhausted = false;
    moveOrderToIncomingPosition(existing, pending.order);
    saveOrders([existing.id], [], [pending.order.id]);
    if (state.orderOutboxWriteFailed) {
      Object.assign(existing, previous);
      cacheOrders();
      refreshOrders();
      return;
    }
  } else {
    if (existing) {
      pending.order.duplicateWarning = true;
      pending.order.duplicateOf = existing.id;
    }
    insertIncomingOrderAtTop(pending.order);
    saveOrders([pending.order.id], [], [pending.order.id]);
    if (state.orderOutboxWriteFailed) {
      state.orders = state.orders.filter((item) => item.id !== pending.order.id);
      cacheOrders();
      refreshOrders();
      return;
    }
  }
  state.duplicateQueue.shift();
  persistIncomingOrderQueue();
  state.duplicatePending = null;
  $('duplicate-order-dialog').close();
  refreshOrders();
  processIncomingOrderQueue();
}
