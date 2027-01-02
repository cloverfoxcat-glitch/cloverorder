// Shared browser scope: orders. Built together as one classic script.

function isPendingOrder(order) {
  return !order?.cartedAt && !/^장바구니 담기 완료(?:\s|$)/.test(String(order?.status || ''));
}

function shouldShowOrderOnTodayScreen(order) {
  const date = String(order?.workDate || ''),
    today = todayLocal();
  return (
    date === today || (/^\d{4}-\d{2}-\d{2}$/.test(date) && date < today && isPendingOrder(order))
  );
}

function normalizeStoredOrder(order) {
  if (!order) return order;
  const normalized = { ...order, ...packageIdentity(order), pack: normalizeOrderPack(order.pack) };
  return { ...normalized, lowestPriceCompare: !!order.lowestPriceCompare || order.orderType === 'lowest_price' };
}

function visibleOrders() {
  return state.orders.filter(shouldShowOrderOnTodayScreen);
}

function isUnassignedCartHold(order) {
  return isPendingOrder(order) && !String(order?.supplier || '').trim() &&
    (order?.confirmationPending === true || errorResolutionKind(order) === 'cart-confirmation');
}

function orderCanEnterCart(order) {
  return !!(
    !isUnassignedCartHold(order) && !order.matchNeedsReview &&
    String(order.pack || '').trim() &&
    (orderNeedsLowestPriceCompare(order) ||
      ORDER_SUPPLIERS.includes(normalizeOrderSupplier(order.supplier))) &&
    Number.isInteger(Number(order.quantity)) &&
    Number(order.quantity) > 0
  );
}

function orderInsurancePrice(order) {
  if (orderHasNoInsurancePrice(order)) return null;
  const entry = unitPriceFor(order?.code, order?.pack);
  return entry && Number.isFinite(Number(entry.price)) ? Number(entry.price) : null;
}

function orderNeedsLowestPriceCompare(order) {
  const byId = state.master.find(item => item.id === order?.productId),
    code = productCodeKey(order?.code),
    product = !code || productCodeKey(byId?.code) === code ? byId : state.master.find(item => productCodeKey(item.code) === code),
    scoped = packSettingsFor(product, order?.pack),
    explicit = scoped ? scoped.lowestPriceCompare || scoped.orderType === 'lowest_price' : product?.lowestPriceCompare || product?.orderType === 'lowest_price';
  const policy = supplierRoutingPolicy(product, order?.pack);
  if (policy) return policy === 'compare';
  if (order?.lowestPriceCompare || order?.orderType === 'lowest_price') return true;
  if (explicit) return true;
  const rawCode = String(order?.code || product?.code || '').normalize('NFKC').replace(/[\s-]/g,''),
    validCode = /^\d{9}$/.test(rawCode) && !/^0+$/.test(rawCode),
    insurancePrice = orderInsurancePrice({ ...order, code: order?.code || product?.code || '' });
  return !validCode || insurancePrice === null || insurancePrice <= 0;
}

function isGloballyOutOfStock(order) {
  return String(order?.status || '').trim() === '전 도매처 품절';
}

function readyCartOrders(orders = visibleOrders()) {
  return orders.filter((order) => !isGloballyOutOfStock(order) && orderCanEnterCart(order));
}

function ordersForSupplier(supplier, orders = readyCartOrders()) {
  return orders.filter((order) => normalizeOrderSupplier(order.supplier) === supplier);
}

function invalidateOrderStockEvidence(order) {
  delete order.supplierFailures;
  delete order.stockOffers;
  order.attemptedSuppliers = [];
  order.retryExhausted = false;
  clearCartRequest(order.id);
}

function updateOrderField(id, field, value, renderImmediately = false) {
  const o = state.orders.find((x) => x.id === id);
  if (!o) return;
  const previousPack = normalizeOrderPack(o.pack),
    previousQuantity = Number(o.quantity);
  if (field === 'quantity') {
    const quantity = Number(value);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
      toast('수량은 1~999 사이의 정수로 입력해주세요.');
      refreshOrders(true);
      return;
    }
    o.quantity = quantity;
  }
  if (field === 'orderType') {
    o.orderType = value;
    o.lowestPriceCompare = value === 'lowest_price';
    const p = state.master.find((x) => x.id === o.productId);
    if (p) {
      p.orderType = value;
      p.lowestPriceCompare = value === 'lowest_price';
      saveMaster([p.id]);
    }
    o.status = '검토 필요';
    saveOrders([id]);
    refreshOrders();
    return;
  }
  if (field === 'pack') {
    if (value === '__custom__') {
      o.customPackActive = true;
      o.customPack = o.pack || '';
      refreshOrders(true);
      document.querySelector(`[data-field="customPack"][data-order="${CSS.escape(id)}"]`)?.focus();
      return;
    }
    o.pack = value;
    o.customPack = value;
    o.customPackActive = false;
  }
  if (field === 'supplier') {
    if (value === '__custom__') {
      o.customSupplierActive = true;
      o.supplier = '';
      refreshOrders(true);
      document
        .querySelector(`[data-field="customSupplier"][data-order="${CSS.escape(id)}"]`)
        ?.focus();
      return;
    }
    o.supplier = normalizeOrderSupplier(value);
    o.supplierRuleKeyword = '';
    o.customSupplier = '';
    o.customSupplierActive = false;
    o.supplierManuallySelected = true;
    if (o.supplier === EXCLUSIVE_SUPPLIER) {
      o.lowestPriceCompare = false;
      if (o.orderType === 'lowest_price') o.orderType = 'unclassified';
    }
  }
  if (field === 'customSupplier') {
    o.customSupplier = value;
    o.supplier = value;
    o.supplierRuleKeyword = '';
    o.customSupplierActive = false;
    o.supplierManuallySelected = true;
  }
  if (field === 'customPack') {
    o.customPack = value;
    o.pack = value.trim();
    o.customPackActive = true;
  }
  if (
    (['pack', 'customPack'].includes(field) && normalizeOrderPack(o.pack) !== previousPack) ||
    (field === 'quantity' && Number(o.quantity) !== previousQuantity)
  )
    invalidateOrderStockEvidence(o);
  if ((field === 'pack' || field === 'customPack') && o.pack) learnOrderPack(o);
  if (field === 'supplier' || field === 'pack' || field === 'customPack' || field === 'quantity') {
    if (o.cartedAt) {
      o.cartedAt = '';
      o.attemptedSuppliers = [];
      delete o.retryQuantity;
      delete o.pendingDuplicateMerge;
    }
    if (field === 'supplier') {
      o.retryExhausted = false;
      o.fixedSupplier = false;
      const product = state.master.find((item) => item.id === o.productId);
      const rule = supplierRuleFor(product);
      if (rule?.fixed && rule.supplier === normalizeOrderSupplier(value)) o.fixedSupplier = true;
    }
  }
  if (orderCanEnterCart(o)) {
    o.status = '확정';
    const product = rememberCartOrderInMaster(o);
    saveMaster([product.id]);
  } else o.status = '검토 필요';
  saveOrders([id]);
  refreshOrders(renderImmediately);
  if (field === 'quantity' || field === 'supplier') {
    const card = document.querySelector(`#vendor-cart-groups [data-order="${CSS.escape(id)}"]`);
    if (card) {
      card.classList.remove('order-edit-pulse');
      void card.offsetWidth;
      card.classList.add('order-edit-pulse');
      setTimeout(() => card.classList.remove('order-edit-pulse'), 850);
    }
  }
}

function handleOrderAction(action, id) {
  const o = state.orders.find((x) => x.id === id);
  if (!o) return;
  const previousQuantity = Number(o.quantity);
  if (action === 'delete') {
    state.orders = state.orders.filter((x) => x.id !== id);
    saveOrders([], [id]);
    refreshOrders();
    return;
  }
  if (action === 'increase') o.quantity = Number(o.quantity || 0) + 1;
  if (action === 'decrease') o.quantity = Math.max(1, Number(o.quantity || 1) - 1);
  if (action === 'increase' || action === 'decrease') {
    if (Number(o.quantity) !== previousQuantity) invalidateOrderStockEvidence(o);
    o.status = '검토 필요';
    saveOrders([id]);
    refreshOrders();
    return;
  }
  if (action === 'toggle-status') {
    if (o.status === '확정') {
      o.status = '검토 필요';
      saveOrders([id]);
    } else {
      const quantity = Number(o.quantity);
      const pack = String(o.pack || '').trim();
      const supplier = String(
        o.supplier ||
          defaultOrderSupplier(state.master.find((item) => item.id === o.productId) || o),
      ).trim();
      if (!pack || !supplier || !Number.isInteger(quantity) || quantity < 1) {
        toast('규격, 도매처와 1개 이상의 수량을 확인한 뒤 장바구니를 확정하세요.');
        return;
      }
      o.pack = pack;
      o.customPack = pack;
      o.customPackActive = false;
      o.quantity = quantity;
      o.supplier = normalizeOrderSupplier(supplier);
      o.status = '확정';
      const p = rememberCartOrderInMaster(o);
      saveMaster([p.id]);
      saveOrders([id]);
    }
    refreshOrders();
    return;
  }
}

function isPreCartCheckpointFailure(order) {
  return !order?.cartedAt &&
    order?.supplierFailures?.[normalizeOrderSupplier(order.supplier)]?.kind !== 'cart_unconfirmed' &&
    /담기 전 기준 수량을 저장하지 못해 중복 방지를 위해 담기를 중단했습니다/.test(String(order?.extensionMessage || ''));
}

function recoverPreCartCheckpointFailures(orders) {
  const changed = [];
  for (const order of orders) {
    if (!isPendingOrder(order) || !isPreCartCheckpointFailure(order)) continue;
    const request = pendingCartRequest(order.id);
    // An old error must never unlock a newer, possibly running cart attempt.
    if (request && Number(request.createdAt) !== Number(order.extensionAttemptAt)) continue;
    order.status = '확정';
    order.extensionMessage = '';
    order.retryExhausted = false;
    const supplier = normalizeOrderSupplier(order.supplier);
    if (['unknown', 'cart_preflight'].includes(order.supplierFailures?.[supplier]?.kind))
      delete order.supplierFailures[supplier];
    clearCartRequest(order.id);
    changed.push(order.id);
  }
  if (changed.length) saveOrders(changed);
  return changed;
}

function errorResolutionKind(order) {
  if (isPreCartCheckpointFailure(order)) return 'search';
  const message = String(order?.extensionMessage || '');
  if (
    order?.supplierFailures?.[normalizeOrderSupplier(order.supplier)]?.kind ===
      'cart_unconfirmed' ||
    /장바구니.*(?:확인.*못|확인.*필요|확인.*실패)|완료 신호를 확인하지 못|담기\s*확인\s*(?:필요|실패)|반영 확인 실패|거래처 담기 확인 필요|실패사유:\s*담기확인실패/i.test(
      message,
    )
  )
    return 'cart-confirmation';
  if (
    /후보(?:가|\s*)\s*\d+개|후보.*여러|동일 .* 후보 \d+행/i.test(message) ||
    (order?.matchCandidates || []).length > 1
  )
    return 'candidates';
  return 'search';
}

function openOrderErrorDialog(id) {
  const order = state.orders.find((item) => String(item.id) === String(id));
  if (!order || !order.extensionMessage) return;
  const confirmation = errorResolutionKind(order) === 'cart-confirmation';
  let review = confirmation
    ? null
    : pendingSupplierMatchReviews.find((item) => String(item.order?.id) === String(id));
  if (
    !confirmation &&
    !review &&
    Array.isArray(order.matchCandidates) &&
    order.matchCandidates.length
  ) {
    review = {
      order: {
        id: order.id,
        name: order.name,
        code: order.code,
        pack: order.pack,
        quantity: order.quantity,
        productId: order.productId || '',
      },
      supplier: order.supplier,
      reason: order.extensionMessage,
      candidates: order.matchCandidates,
    };
    pendingSupplierMatchReviews.push(review);
  }
  if (review) {
    renderSupplierMatchReviews(String(id));
    return;
  }
  orderErrorDialogId = String(id);
  renderOrderErrorDialog();
  const dialog = $('order-error-dialog');
  if (dialog && !dialog.open) dialog.showModal();
}

function closeOrderErrorDialog() {
  const dialog = $('order-error-dialog');
  if (dialog?.open) dialog.close();
  orderErrorDialogId = '';
}

function renderOrderErrorDialog() {
  const order = state.orders.find((item) => String(item.id) === orderErrorDialogId),
    content = $('order-error-content');
  if (!order || !content) {
    closeOrderErrorDialog();
    return;
  }
  const supplier = normalizeOrderSupplier(order.supplier),
    kind = errorResolutionKind(order),
    candidates = Array.isArray(order.matchCandidates) ? order.matchCandidates : [],
    requestedCode = supplierReviewCode(order.code),
    safeCandidates = candidates.filter((candidate) => {
      const code = supplierCandidateCode(candidate);
      return !requestedCode || !code || code === requestedCode;
    }),
    blockedCandidates = candidates.filter(
      (candidate) =>
        requestedCode &&
        supplierCandidateCode(candidate) &&
        supplierCandidateCode(candidate) !== requestedCode,
    );
  const candidateRows = safeCandidates
    .map((candidate) => {
      const index = candidates.indexOf(candidate),
        stock =
          candidate.stock === null || candidate.stock === undefined
            ? '확인 불가'
            : Number(candidate.stock) > 0
              ? Number(candidate.stock).toLocaleString('ko-KR')
              : '0',
        rowId = candidate.vendorRowSignature || candidate.vendorCode || '행 ID 미제공';
      return `<button type="button" class="order-error-candidate" data-error-candidate="${index}"><strong>${escapeHtml(candidate.vendorName || '상품명 미확인')}</strong><span>제약사 ${escapeHtml(candidate.vendorManufacturer || '확인 불가')} · 규격 ${escapeHtml(candidate.vendorPack || '확인 불가')}</span><span>보험코드 ${escapeHtml(supplierCandidateCode(candidate) || '미등록')} · 단가 ${candidate.price === null || candidate.price === undefined ? '미확인' : `₩${Number(candidate.price).toLocaleString('ko-KR')}`} · 재고 ${escapeHtml(stock)}</span><small title="${escapeHtml(rowId)}">행 ${escapeHtml(String(rowId).slice(0, 120))}</small><em>이 후보로 담기</em></button>`;
    })
    .join('');
  const diagnosticContent = ['신덕', '백제약품', '청원양행', '티제이팜'].includes(supplier)
    ? `<section class="order-error-section"><p>확장 버전: ${escapeHtml(state.extensionVersion || '연결 확인 필요')} · 연결 코드 ${escapeHtml(state.extensionBridgeVersion || '확인 필요')}</p><div class="order-error-actions"><button type="button" class="button secondary" data-error-check-cart>담김 재확인</button><button type="button" class="button secondary" data-error-diagnostic>진단 복사</button></div><p class="small" id="order-error-diagnostic-status"></p><textarea id="order-error-diagnostic-text" class="order-error-diagnostic-text" aria-label="오류 진단 정보" readonly hidden></textarea></section>`
    : '';
  const modeContent =
    kind === 'candidates'
      ? `<section class="order-error-section"><h3>일치 후보 선택</h3><p class="small">보험코드가 다른 후보는 제외했습니다. 후보를 선택하면 해당 거래처에서 다시 담기를 시도합니다.</p>${candidateRows || '<p class="small">선택 가능한 일치 후보가 없습니다. 직접 검색어나 약품 설정을 확인하세요.</p>'}${blockedCandidates.length ? `<p class="order-error-blocked">보험코드 불일치 후보 ${blockedCandidates.length}개는 선택할 수 없습니다.</p>` : ''}</section>`
      : kind === 'cart-confirmation'
        ? `<section class="order-error-section"><p>거래처 장바구니에 실제로 들어갔는지 확인한 뒤 완료 처리하거나 다시 담기를 선택하세요.</p><div class="order-error-actions"><button type="button" class="button primary" data-error-mark-complete>이미 담김 (완료 처리)</button><button type="button" class="button secondary" data-error-retry>다시 담기</button></div></section>`
        : `<section class="order-error-section"><label class="order-error-search-label">직접 검색어로 재시도<input type="search" id="order-error-search-term" maxlength="100" placeholder="예: 아셀리온" value="${escapeHtml(order.manualSearchTerm || '')}" /></label><button type="button" class="button primary" data-error-search>직접 검색어로 재시도</button><div class="order-error-actions"><button type="button" class="button secondary" data-error-edit>약품 설정 열기</button><button type="button" class="button secondary" data-error-copy>약품명 복사</button></div></section>`;
  content.innerHTML = `<section class="order-error-summary"><div><strong>${escapeHtml(order.name)}</strong><span>규격 ${escapeHtml(order.pack || '미등록')} · 수량 ${escapeHtml(order.quantity)}개</span></div><dl><dt>보험코드</dt><dd>${escapeHtml(order.code || '미등록')}</dd><dt>현재 거래처</dt><dd>${escapeHtml(supplier || '미지정')}</dd></dl><p>${escapeHtml(order.extensionMessage)}</p></section>${modeContent}${diagnosticContent}<section class="order-error-section order-error-common"><h3>공통 작업</h3><label class="order-error-supplier-label">다른 거래처 선택<select id="order-error-supplier">${ORDER_SUPPLIERS.map((name) => `<option value="${escapeHtml(name)}" ${name === supplier ? 'selected' : ''}>${escapeHtml(name)}</option>`).join('')}</select></label><div class="order-error-actions"><button type="button" class="button secondary" data-error-switch-retry>다른 거래처로 변경 후 재시도</button><button type="button" class="button secondary" data-error-out>전체 품절로 이동</button><button type="button" class="button secondary" data-error-clear>오류 문구 지우기</button><button type="button" class="button danger-quiet" data-error-delete>품목 삭제</button></div></section>`;
  content
    .querySelector('[data-error-check-cart]')
    ?.addEventListener('click', () => inspectPendingCart(order.id, false));
  content
    .querySelector('[data-error-diagnostic]')
    ?.addEventListener('click', () => inspectPendingCart(order.id, true));
  content
    .querySelectorAll('[data-error-candidate]')
    .forEach(
      (button) =>
        (button.onclick = () =>
          resolveOrderErrorCandidate(order.id, Number(button.dataset.errorCandidate))),
    );
  content.querySelector('[data-error-search]')?.addEventListener('click', () => {
    const term = String($('order-error-search-term')?.value || '').trim();
    if (!term) return toast('거래처에서 검색할 단어를 입력해주세요.');
    retryOrderFromError(order.id, { manualSearchTerm: term });
  });
  content
    .querySelector('[data-error-retry]')
    ?.addEventListener('click', () => retryOrderFromError(order.id));
  content
    .querySelector('[data-error-mark-complete]')
    ?.addEventListener('click', () => markErrorOrderCompleted(order.id));
  content
    .querySelector('[data-error-switch-retry]')
    ?.addEventListener('click', () =>
      retryOrderFromError(order.id, { supplier: $('order-error-supplier')?.value }),
    );
  content
    .querySelector('[data-error-out]')
    ?.addEventListener('click', () => moveErrorOrderToOutOfStock(order.id));
  content
    .querySelector('[data-error-clear]')
    ?.addEventListener('click', () => clearOrderError(order.id));
  content.querySelector('[data-error-delete]')?.addEventListener('click', () => {
    closeOrderErrorDialog();
    handleOrderAction('delete', order.id);
  });
  content
    .querySelector('[data-error-copy]')
    ?.addEventListener('click', () => copyOrderName(order.name));
  content
    .querySelector('[data-error-edit]')
    ?.addEventListener('click', () => openOrderProductSettings(order));
}

async function copyOrderName(name) {
  const value = String(name || '');
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    const input = document.createElement('textarea');
    input.value = value;
    input.style.position = 'fixed';
    input.style.opacity = '0';
    document.body.append(input);
    input.select();
    document.execCommand('copy');
    input.remove();
  }
  toast('약품명을 복사했습니다.');
}

async function retryOrderFromError(
  id,
  { supplier = null, manualSearchTerm = null, candidate = null } = {},
) {
  const order = state.orders.find((item) => String(item.id) === String(id));
  if (!order) return;
  const cartAbsenceConfirmed = errorResolutionKind(order) === 'cart-confirmation';
  if (cartAbsenceConfirmed &&
    !window.confirm('담김 여부가 불확실한 품목입니다. 거래처에서 미반영을 직접 확인했고 다시 담기를 실행할까요?')) return;
  if (!(await ensureExtensionConnection()))
    return toast('확장프로그램이 연결된 뒤 다시 시도해주세요.');
  const keepComparison = !supplier && !candidate && orderNeedsLowestPriceCompare(order);
  const targetSupplier = normalizeOrderSupplier(supplier || order.supplier);
  if (!ORDER_SUPPLIERS.includes(targetSupplier)) {
    toast('재시도할 거래처를 선택해주세요.');
    return;
  }
  if (candidate) {
    const expected = supplierReviewCode(order.code),
      actual = supplierCandidateCode(candidate);
    if (expected && actual && expected !== actual) {
      toast('보험코드가 다른 후보는 선택할 수 없습니다.');
      return;
    }
    const mapping = {
      supplier: targetSupplier,
      code: order.code || '',
      pack: order.pack || '',
      vendorCode: candidate.vendorCode || '',
      vendorName: candidate.vendorName || '',
      vendorPack: candidate.vendorPack || '',
      vendorRowSignature: candidate.vendorRowSignature || '',
    };
    order.manualMapping = mapping;
    if (supplierMatchKey(targetSupplier, order.code, order.pack)) saveSupplierMatchMapping(mapping);
  }
  if (manualSearchTerm !== null) order.manualSearchTerm = String(manualSearchTerm).trim();
  if (targetSupplier !== normalizeOrderSupplier(order.supplier)) order.fixedSupplier = false;
  order.supplier = targetSupplier;
  order.supplierRuleKeyword = '';
  order.supplierManuallySelected = !keepComparison;
  order.lowestPriceCompare = keepComparison;
  if (keepComparison) order.orderType = 'lowest_price';
  else if (order.orderType === 'lowest_price') order.orderType = 'manual';
  order.status = '확정';
  order.retryExhausted = false;
  order.extensionMessage = '';
  order.attemptedSuppliers = [];
  if (order.supplierFailures) delete order.supplierFailures[targetSupplier];
  clearCartRequest(order.id);
  order.updatedAt = new Date().toISOString();
  saveOrders([order.id]);
  refreshOrders();
  closeOrderErrorDialog();
  if(cartAbsenceConfirmed)order.cartAbsenceConfirmedAt=Date.now();
  await sendCartOrders([order], targetSupplier, { preserveStockOffers: true });
}

function resolveOrderErrorCandidate(id, index) {
  const order = state.orders.find((item) => String(item.id) === String(id)),
    candidate = order?.matchCandidates?.[index];
  if (!candidate) return toast('선택할 후보를 찾지 못했습니다. 다시 검색해주세요.');
  retryOrderFromError(id, { candidate });
}

function markErrorOrderCompleted(id) {
  const order = state.orders.find((item) => String(item.id) === String(id));
  if (!order) return;
  if (
    !window.confirm(
      '도매몰 장바구니에서 이 품목이 실제로 담긴 것을 확인했나요? 확인 후에만 완료로 이동합니다.',
    )
  )
    return;
  const supplier = normalizeOrderSupplier(order.supplier);
  appendCartHistory(
    order,
    supplier,
    '담기 완료',
    '사용자가 실제 거래처 장바구니를 확인 후 완료 처리했습니다.',
    order.quantity,
  );
  clearCartRequest(order.id);
  order.status = '장바구니 담기 완료';
  order.cartedAt = todayLocal();
  order.cartedSupplier = supplier;
  order.extensionMessage = '';
  order.pendingDuplicateMerge = false;
  order.retryExhausted = false;
  order.updatedAt = new Date().toISOString();
  saveOrders([order.id]);
  closeOrderErrorDialog();
  refreshOrders();
  toast(`${order.name} · 실제 장바구니 확인 후 완료 처리했습니다.`);
}

function moveErrorOrderToOutOfStock(id) {
  const order = state.orders.find((item) => String(item.id) === String(id));
  if (!order) return;
  if (!window.confirm('이 품목을 대기 목록에서 빼고 전체 품절 목록으로 이동할까요?')) return;
  clearCartRequest(order.id);
  order.status = '전 도매처 품절';
  order.supplier = '';
  order.retryExhausted = true;
  order.updatedAt = new Date().toISOString();
  saveOrders([order.id]);
  closeOrderErrorDialog();
  refreshOrders();
  toast(`${order.name}을 전체 품절 목록으로 이동했습니다.`);
}

function clearOrderError(id) {
  const order = state.orders.find((item) => String(item.id) === String(id));
  if (!order) return;
  if (errorResolutionKind(order) === 'cart-confirmation')
    return toast('담김 확인이 필요한 품목입니다. 담김 재확인 또는 미반영 확인 후 재시도를 눌러주세요.');
  order.extensionMessage = '';
  order.status = orderCanEnterCart(order) ? '확정' : '검토 필요';
  order.retryExhausted = false;
  order.updatedAt = new Date().toISOString();
  saveOrders([order.id]);
  closeOrderErrorDialog();
  refreshOrders();
  toast('오류 문구를 지웠습니다.');
}

function openOrderProductSettings(order) {
  closeOrderErrorDialog();
  const product = state.master.find((item) => item.id === order.productId);
  openProduct(product?.id || '');
  if (!product) {
    $('product-name').value = order.name || '';
    $('product-code').value = order.code || '';
    $('product-packs').value = order.pack || '';
    $('product-supplier').value = normalizeOrderSupplier(order.supplier);
  }
}

function deleteOrdersByIds(
  orders,
  label,
  { confirmDeletion = true, refresh = true, notify = true } = {},
) {
  const ids = [...new Set(orders.map((order) => order.id))];
  if (!ids.length) return toast('삭제할 주문 항목이 없습니다.');
  if (confirmDeletion && !confirm(`${label} ${ids.length}개 주문 항목을 모두 삭제할까요?`)) return;
  const removed = new Set(ids);
  state.orders = state.orders.filter((order) => !removed.has(order.id));
  const syncResult = saveOrders([], ids);
  if (refresh) refreshOrders();
  if (notify) toast(`${ids.length}개 주문 항목을 삭제했습니다.`);
  syncResult?.then((ok) => {
    if (!ok)
      toast(
        '이 기기에서는 삭제했지만 Supabase 삭제에 실패했습니다. 동기화 설정과 권한을 확인해주세요.',
      );
  });
}

function outOfStockHistory(order) {
  const sameText = (value) => canonical(value) === canonical(order.name);
  return (state.cartHistory || [])
    .filter(
      (row) =>
        sameText(row.medicineName) &&
        (!order.code || !row.code || canonical(row.code) === canonical(order.code)) &&
        (!order.pack || !row.pack || canonical(row.pack) === canonical(order.pack)) &&
        row.status !== '담기 완료' &&
        row.status !== '분할 담기',
    )
    .sort((a, b) => Number(b.timestamp) - Number(a.timestamp));
}

function outOfStockSummary(order) {
  const history = outOfStockHistory(order),
    latest = history[0],
    bySupplier = new Map();
  for (const row of history) {
    const supplier = normalizeOrderSupplier(row.supplier);
    if (ORDER_SUPPLIERS.includes(supplier) && !bySupplier.has(supplier))
      bySupplier.set(
        supplier,
        String(row.detail || row.status || '실패')
          .replace(/\s+/g, ' ')
          .slice(0, 100),
      );
  }
  const reasons = enabledSupplierPriority()
    .filter((supplier) => bySupplier.has(supplier))
    .map((supplier) => `${supplier}: ${bySupplier.get(supplier)}`);
  const timestamp = Number(latest?.timestamp) || Date.parse(order.updatedAt || '') || 0;
  const time = timestamp
    ? new Intl.DateTimeFormat('ko-KR', {
        timeZone: 'Asia/Seoul',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(new Date(timestamp))
    : '기록 없음';
  return {
    time,
    reason:
      reasons.join(' · ') ||
      String(order.extensionMessage || order.status || '전 도매처 재고 없음')
        .replace(/\s+/g, ' ')
        .slice(0, 180),
  };
}

function globallyOutOfStockOrders() {
  return state.orders
    .filter(isGloballyOutOfStock)
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
}

function renderGlobalOutOfStockDialog({ preserveSelection = false } = {}) {
  const orders = globallyOutOfStockOrders(),
    target = $('all-out-of-stock-list'),
    count = $('all-out-of-stock-dialog-count');
  if (!target) return;
  const previousSelection = preserveSelection
    ? new Map(
        [...target.querySelectorAll('[data-global-stock-select]')].map((input) => [
          input.dataset.globalStockSelect,
          input.checked,
        ]),
      )
    : null;
  if (count) count.textContent = String(orders.length);
  target.innerHTML = orders.length
    ? orders
        .map((order) => {
          const summary = outOfStockSummary(order),
            checked = previousSelection?.has(String(order.id))
              ? previousSelection.get(String(order.id))
              : true;
          return `<article class="all-out-of-stock-row" data-out-of-stock-row="${escapeHtml(order.id)}"><label class="all-out-of-stock-select"><input type="checkbox" data-global-stock-select="${escapeHtml(order.id)}" ${checked ? 'checked' : ''} aria-label="${escapeHtml(order.name)} 선택"></label><div class="all-out-of-stock-product"><strong>${escapeHtml(order.name)}</strong><small>${escapeHtml(order.pack || '규격 미등록')} · ${escapeHtml(order.quantity)}개${order.code ? ` · 보험코드 ${escapeHtml(order.code)}` : ''}</small><small>최종 확인 ${escapeHtml(summary.time)} · ${escapeHtml(summary.reason)}</small></div><div class="all-out-of-stock-row-actions"><button type="button" data-global-stock-retry="${escapeHtml(order.id)}">다시 시도</button><button type="button" class="danger" data-global-stock-delete="${escapeHtml(order.id)}">삭제</button></div></article>`;
        })
        .join('')
    : '<div class="all-out-of-stock-empty">전체 도매처에서 품절로 확정된 품목이 없습니다.</div>';
  target
    .querySelectorAll('[data-global-stock-retry]')
    .forEach(
      (button) =>
        (button.onclick = () => retryGloballyOutOfStock([button.dataset.globalStockRetry])),
    );
  target.querySelectorAll('[data-global-stock-delete]').forEach(
    (button) =>
      (button.onclick = () => {
        const order = state.orders.find(
          (item) =>
            String(item.id) === button.dataset.globalStockDelete && isGloballyOutOfStock(item),
        );
        if (order) deleteOrdersByIds([order], '전체 품절 품목');
        renderGlobalOutOfStockDialog();
      }),
  );
}

function retryGloballyOutOfStock(ids) {
  const wanted = new Set((ids || []).map(String)),
    orders = state.orders.filter(
      (order) => wanted.has(String(order.id)) && isGloballyOutOfStock(order),
    );
  if (!orders.length) return toast('재시도할 전체 품절 품목이 없습니다.');
  const firstSupplier = enabledSupplierPriority()[0] || DEFAULT_SUPPLIER_PRIORITY[0],
    changed = [];
  for (const order of orders) {
    order.supplier = firstSupplier;
    order.supplierManuallySelected = false;
    order.fixedSupplier = false;
    order.status = '확정';
    order.extensionMessage = '';
    order.attemptedSuppliers = [];
    order.retryExhausted = false;
    order.cartedAt = '';
    order.cartedSupplier = '';
    order.pendingDuplicateMerge = false;
    delete order.stockOffers;
    delete order.retryQuantity;
    order.updatedAt = new Date().toISOString();
    changed.push(order.id);
  }
  saveOrders(changed);
  refreshOrders(true);
  renderGlobalOutOfStockDialog();
  toast(`${orders.length}개 품목을 ${firstSupplier} 대기 목록으로 돌렸습니다.`);
}

async function copyGlobalOutOfStockSelection() {
  const ids = [
      ...document.querySelectorAll('#all-out-of-stock-list [data-global-stock-select]:checked'),
    ].map((input) => input.dataset.globalStockSelect),
    orders = globallyOutOfStockOrders().filter((order) => ids.includes(String(order.id)));
  if (!orders.length) return toast('복사할 품목을 선택해주세요.');
  const date = todayLocal().slice(5).replace('-', '/'),
    lines = orders.map(
      (order) =>
        `- ${order.name} (${order.pack}${order.code ? ` / ${order.code}` : ''}) · ${order.quantity}개`,
    ),
    text = `[클로버팜약국 품절 확인 요청 - ${date}]\n${lines.join('\n')}\n\n재고 확인 및 출고 가능 여부 부탁드립니다.`;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.append(textarea);
    textarea.select();
    document.execCommand('copy');
    textarea.remove();
  }
  toast('카톡용 문구 복사됨 · PC 카톡에 Ctrl+V 하세요');
}

function clearVendorOrders(supplier, mode) {
  const completed = mode === 'completed',
    orders = ordersForSupplier(supplier, readyCartOrders(visibleOrders())).filter((order) =>
      completed ? !!order.cartedAt : !order.cartedAt,
    );
  deleteOrdersByIds(orders, `${supplier} ${completed ? '완료' : '대기'} 항목`);
}

function isPreviousCompletedOrder(order, today = todayLocal()) {
  const completedDate = String(order?.cartedAt || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(completedDate) && completedDate < today;
}

function cleanupPreviousCompletedOrders(candidates = []) {
  const previousById = new Map(
      [...state.orders, ...candidates]
        .filter((order) => isPreviousCompletedOrder(order))
        .map((order) => [order.id, order]),
    ),
    previous = [...previousById.values()];
  if (!previous.length) return 0;
  const hidden = new Set(previous.map(order => order.id));
  state.orders = state.orders.filter(order => !hidden.has(order.id));
  cacheOrders();
  toast(`전날 완료 주문 ${previous.length}건을 오늘 목록에서 숨겼습니다. 서버 기록은 유지합니다.`);
  return previous.length;
}
