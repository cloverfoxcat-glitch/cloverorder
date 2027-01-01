// Shared browser scope: orders-view. Built together as one classic script.

function displayOrderDate(order) {
  const overdue =
    order.workDate &&
    order.workDate < todayLocal() &&
    !order.cartedAt &&
    !isGloballyOutOfStock(order);
  return order.workDate && order.workDate !== todayLocal()
    ? `<span class="order-date-badge${overdue ? ' is-overdue' : ''}">${escapeHtml(order.workDate.slice(5).replace('-', '/'))}</span>`
    : '';
}

function tjpShippingNote(order){
  const match=String(order?.extensionMessage||'').match(/평택센터 출고\(익일배송\) · 분당 (\d+) \/ 평택 (\d+)/);
  return match&&Number(match[2])>0?match[0]:'';
}
function extensionFailureMarkup(order) {
  if(order.cartedAt&&tjpShippingNote(order))return `<em class="compare-badge" title="${escapeHtml(tjpShippingNote(order))}">${escapeHtml(tjpShippingNote(order))}</em>`;
  if (order.extensionMessage && !order.cartedAt) {
    const detail = String(order.extensionMessage),
      reason = /실패사유: 비교보류/.test(detail) ? detail.replace(/^실패사유: 비교보류\s*·\s*/, '비교 보류 · ') : shortOrderFailureSummary(detail);
    return `<span class="retry-error-wrap"><button type="button" class="retry-error-text" data-open-order-error="${escapeHtml(order.id)}" title="${escapeHtml(detail)}" aria-label="${escapeHtml(reason)} · 상세 오류 보기">${escapeHtml(reason)}</button><button type="button" class="retry-error-open" data-open-order-error="${escapeHtml(order.id)}" title="${escapeHtml(detail)}">해결</button></span>`;
  }
  if (order.status === '전 도매처 품절') return '<em class="retry-error">전 도매처 품절</em>';
  if (order.status === '거래처 확인 필요') return '<em class="retry-error">거래처 확인 필요</em>';
  return '';
}

function shortOrderFailureSummary(detail) {
  const text = String(detail || ''),
    supplier =
      text.match(/^\[([^\]]+)\]/)?.[1] ||
      text.match(/(신덕|지오팜|티제이팜|백제약품|청원양행)/)?.[1] ||
      '거래처';
  if (/실패사유: 품절\/미취급/.test(text)) return '4곳 품절/미취급';
  if(supplier==='청원양행'&&/시간\s*(?:이\s*)?초과|타임아웃|timeout/i.test(text))return `${supplier} 로딩 시간초과`;
  if(supplier==='청원양행'&&/로딩\s*미완료|이전\s*(?:조회\s*)?행.*미갱신/.test(text))return `${supplier} 로딩 미완료`;
  const explicit = text.match(/실패사유:\s*(검색0건|규격불일치|보험코드불일치|코드불일치|재고0품절|재고부족|담기확인실패|담기입력불가)/);
  if (explicit) return `${supplier} ${explicit[1]}`;
  let reason = '담기 확인 필요';
  if (/담기 전 기준 수량을 저장하지 못해/.test(text)) reason = '담기 준비 오류';
  else if (/신덕 검색 응답 순서 오류|검색순서오류/.test(text)) reason = '검색 순서 확인 필요';
  else if (/행별.*장바구니.*(?:눌렀|클릭)|장바구니.*수량.*증가.*확인하지 못|장바구니.*반영.*확인하지 못|완료 신호를 확인하지 못/.test(text)) reason = '담기확인실패';
  else if (/검색 응답 오류|검색건수\s*:\s*미확인|DataTables/i.test(text)) reason = '검색 응답 오류';
  else if (/#overlay_1|오버레이|로딩.*(?:지연|타임아웃)|타임아웃/i.test(text)) reason = '로딩 지연';
  else if (/No data available|No matching records|검색0건|검색\s*0\s*건|검색건수\s*[:：]\s*0|검색.*결과.*없|결과가 없습니다/i.test(text))
    reason = '검색 0건';
  else if (/품절|재고\s*0|재고 부족/i.test(text)) reason = '재고 없음';
  else if (/보험\s*코드|기준가코드|EDI/i.test(text)) reason = '보험코드 매칭 실패';
  else if (/규격|함량|포장/i.test(text)) reason = '규격 불일치';
  else if (/Receiving end|Could not establish connection|탭.*연결|응답.*끊/i.test(text))
    reason = '거래처 연결 끊김';
  return `${supplier} ${reason}`;
}

function renderOrders(force = false) {
  if (!force && (state.composing || isEditingRenderedList('orders'))) {
    state.pendingOrderRender = true;
    scheduleUiFlush();
    return;
  }
  let editor = null;
  if (force && isEditingRenderedList('orders')) {
    const active = document.activeElement,
      orderCard = active.closest('[data-order]');
    const field = active.dataset.field
      ? '[data-field]'
      : active.dataset.unitPriceOrder
        ? '[data-unit-price-order]'
        : '';
    if (orderCard && field) {
      editor = {
        orderId: orderCard.dataset.order,
        field: active.dataset.field || active.dataset.unitPriceOrder,
        value: active.value,
        tagName: active.tagName,
        selectionStart: active.selectionStart,
        selectionEnd: active.selectionEnd,
      };
    }
  }
  renderVendorCartGroups(readyCartOrders(visibleOrders()));
  if (editor) {
    const selector =
        editor.tagName === 'INPUT' &&
        editor.field &&
        document.querySelector(
          `#vendor-cart-groups [data-unit-price-order="${CSS.escape(editor.field)}"]`,
        )
          ? `[data-unit-price-order="${CSS.escape(editor.field)}"]`
          : `[data-field="${CSS.escape(editor.field)}"][data-order="${CSS.escape(editor.orderId)}"]`,
      replacement = $(`#vendor-cart-groups ${selector}`);
    if (replacement) {
      replacement.value = editor.value;
      replacement.focus({ preventScroll: true });
      if (Number.isInteger(editor.selectionStart) && Number.isInteger(editor.selectionEnd))
        try {
          replacement.setSelectionRange(editor.selectionStart, editor.selectionEnd);
        } catch {}
    }
  }
}

function updateBottomBar() {
  const visible = visibleOrders(),
    cartOrders = readyCartOrders(visible),
    ready = cartOrders.filter((order) => !order.cartedAt).length;
  const cartOrderCount = $('cart-order-count');
  if (cartOrderCount) cartOrderCount.textContent = String(cartOrders.length);
  const outOfStockCount = state.orders.filter(isGloballyOutOfStock).length,
    outOfStockButton = $('all-out-of-stock-open'),
    outOfStockBadge = $('all-out-of-stock-count');
  if (outOfStockButton) {
    outOfStockButton.classList.toggle('has-items', outOfStockCount > 0);
    outOfStockButton.setAttribute('aria-label', `전체 품절 ${outOfStockCount}건`);
    outOfStockButton.title = outOfStockCount
      ? `전체 품절 품목 ${outOfStockCount}건을 확인합니다.`
      : '전체 품절 품목이 없습니다.';
  }
  if (outOfStockBadge) outOfStockBadge.textContent = String(outOfStockCount);
  if ($('all-out-of-stock-dialog')?.open) renderGlobalOutOfStockDialog({ preserveSelection: true });
  const sendButton = $('send-cart-orders');
  if (sendButton) {
    sendButton.disabled = ready === 0;
    sendButton.title =
      ready === 0
        ? '담기 가능한 대기 품목이 없습니다.'
        : state.extensionConnected
          ? '전체 거래처 장바구니 담기를 시작합니다.'
          : '클릭하면 확장프로그램 연결을 확인합니다.';
    sendButton.setAttribute('aria-label', sendButton.title);
  }
  document.querySelectorAll('[data-send-vendor]').forEach((button) => {
    const hasPending = ordersForSupplier(button.dataset.sendVendor).some(
      (order) => !order.cartedAt,
    );
    button.disabled = !hasPending;
    button.title = hasPending
      ? state.extensionConnected
        ? `${button.dataset.sendVendor} 대기 품목을 담습니다.`
        : '클릭하면 확장프로그램 연결을 확인합니다.'
      : '담기 대기 품목이 없습니다.';
  });
}

function refreshOrders(force = false) {
  updateBottomBar();
  if (force) {
    cancelAnimationFrame(orderRenderFrame);
    orderRenderFrame = 0;
    renderOrders(true);
    return;
  }
  if (orderRenderFrame) return;
  orderRenderFrame = requestAnimationFrame(() => {
    orderRenderFrame = 0;
    renderOrders();
  });
}

function focusCartSearchOrder(orderId) {
  const order = state.orders.find(
    (item) => item.id === orderId && shouldShowOrderOnTodayScreen(item),
  );
  if (!order || !orderCanEnterCart(order)) return;
  const supplier = normalizeOrderSupplier(order.supplier);
  if (!ORDER_SUPPLIERS.includes(supplier)) return;
  selectedCartSupplier = supplier;
  cartListMode = order.cartedAt ? 'completed' : 'pending';
  const group = ordersForSupplier(supplier, readyCartOrders()).filter((item) =>
    cartListMode === 'completed' ? !!item.cartedAt : !item.cartedAt,
  );
  if (cartListMode === 'completed')
    group.sort(
      (a, b) =>
        a.name.localeCompare(b.name, 'ko', { sensitivity: 'base' }) ||
        String(a.code || '').localeCompare(String(b.code || ''), 'ko') ||
        String(a.pack || '').localeCompare(String(b.pack || ''), 'ko'),
    );
  else if (cartOrderSort === 'name')
    group.sort(
      (a, b) =>
        a.name.localeCompare(b.name, 'ko', { sensitivity: 'base' }) ||
        String(a.code || '').localeCompare(String(b.code || ''), 'ko') ||
        String(a.pack || '').localeCompare(String(b.pack || ''), 'ko'),
    );
  const index = group.findIndex((item) => item.id === order.id);
  selectedCartPage = index < 0 ? 0 : Math.floor(index / 25);
  highlightCartOrder(order.id);
}

function highlightCartOrder(orderId) {
  clearTimeout(state.scannedOrderHighlightTimer);
  cancelAnimationFrame(state.scannedOrderHighlightFrame);
  state.scannedOrderHighlightId = orderId;
  refreshOrders(true);
  state.scannedOrderHighlightFrame = requestAnimationFrame(() => {
    state.scannedOrderHighlightFrame = 0;
    if (state.scannedOrderHighlightId !== orderId) return;
    const card = document.querySelector(
      `#vendor-cart-groups .cart-order-row[data-order="${CSS.escape(orderId)}"]`,
    );
    if (!card) {
      state.scannedOrderHighlightId = '';
      return;
    }
    card.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    card.classList.remove('barcode-scan-highlight');
    void card.offsetWidth;
    card.classList.add('barcode-scan-highlight');
    state.scannedOrderHighlightTimer = setTimeout(() => {
      if (state.scannedOrderHighlightId !== orderId) return;
      state.scannedOrderHighlightId = '';
      document
        .querySelectorAll('#vendor-cart-groups .barcode-scan-highlight')
        .forEach((element) => element.classList.remove('barcode-scan-highlight'));
      state.scannedOrderHighlightTimer = 0;
    }, 3000);
  });
}

function searchCartOrder(query) {
  const term = canonical(query);
  if (!term) return toast('검색어를 입력한 뒤 Enter를 눌러주세요.');
  const matches = readyCartOrders()
    .filter((order) =>
      [order.name, order.code, order.pack, normalizeOrderSupplier(order.supplier)].some((value) =>
        canonical(value).includes(term),
      ),
    )
    .sort((a, b) => {
      const rank = (order) =>
        [order.name, order.code, order.pack].some((value) => canonical(value) === term)
          ? 0
          : [order.name, order.code, order.pack].some((value) => canonical(value).startsWith(term))
            ? 1
            : 2;
      return (
        rank(a) - rank(b) ||
        a.name.localeCompare(b.name, 'ko', { sensitivity: 'base' }) ||
        normalizeOrderSupplier(a.supplier).localeCompare(normalizeOrderSupplier(b.supplier), 'ko')
      );
    });
  if (!matches.length) return toast('일치하는 장바구니 약품이 없습니다.');
  focusCartSearchOrder(matches[0].id);
  if (matches.length > 1)
    toast(
      `${matches[0].name}으로 이동했습니다. ${matches.length}건이 검색되어 검색어를 더 입력하면 좁힐 수 있습니다.`,
    );
}

function bindCartOrderSearch() {
  const input = $('cart-search-input');
  input.addEventListener('input', () => {
    cartSearchQuery = input.value;
  });
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    cartSearchQuery = input.value;
    searchCartOrder(cartSearchQuery);
  });
}

function renderVendorCartGroups(orders) {
  const target = $('vendor-cart-groups');
  if (!target) return;
  const groups = [...enabledSupplierPriority(), EXCLUSIVE_SUPPLIER].map((supplier) => ({
    supplier,
    orders: ordersForSupplier(supplier, orders),
  }));
  const overall = summarizeOrderPrices(orders),
    overallSummary = $('cart-estimate-total');
  if (overallSummary)
    overallSummary.innerHTML = `<strong class="cart-total-amount ${overall.total > 0 ? '' : 'is-zero'}">₩${Number(overall.total || 0).toLocaleString('ko-KR')}</strong>${overall.unknown ? ` <button type="button" class="missing-unit-price-trigger" data-open-missing-unit-prices title="클릭하면 단가 미확인 품목명·규격·거래처를 확인합니다" aria-label="단가 미확인 ${overall.unknown}건 입력">· 단가 미확인 ${overall.unknown}건</button>` : ''}`;
  if (!ORDER_SUPPLIERS.includes(selectedCartSupplier))
    selectedCartSupplier =
      groups.find((group) => group.orders.length)?.supplier || ORDER_SUPPLIERS[0];
  const selected = groups.find((group) => group.supplier === selectedCartSupplier) || groups[0],
    supplier = selected.supplier,
    allGroup = [...selected.orders];
  const pendingOrders = allGroup.filter((order) => !order.cartedAt),
    completedOrders = allGroup.filter((order) => !!order.cartedAt),
    pendingEstimate = summarizeOrderPrices(pendingOrders),
    completedEstimate = summarizeOrderPrices(completedOrders);
  const group = allGroup.filter((order) =>
    cartListMode === 'completed' ? !!order.cartedAt : !order.cartedAt,
  );
  const selectedEstimate = summarizeOrderPrices(allGroup),
    effectiveSort = cartListMode === 'completed' ? 'name' : cartOrderSort;
  if (effectiveSort === 'name')
    group.sort(
      (a, b) =>
        a.name.localeCompare(b.name, 'ko', { sensitivity: 'base' }) ||
        String(a.code || '').localeCompare(String(b.code || ''), 'ko') ||
        String(a.pack || '').localeCompare(String(b.pack || ''), 'ko'),
    );
  else group.sort(compareIncomingOrderPlacement);
  const pageSize = 25,
    pageCount = Math.max(1, Math.ceil(group.length / pageSize));
  selectedCartPage = Math.min(selectedCartPage, pageCount - 1);
  const visibleOrders = group.slice(selectedCartPage * pageSize, (selectedCartPage + 1) * pageSize);
  const rows = group.length
    ? visibleOrders
        .map((order) => {
          const storedPrice = unitPriceFor(order.code, order.pack, order.supplier),
            price = orderPrice(order),
            quantity = Number(order.quantity) || 0;
          const unitPriceKey = normalizeUnitPriceKey(order.code, order.pack),
            priceEditor =
              orderHasNoInsurancePrice(order) || price?.kind === 'wholesale'
                ? `<div class="cart-order-price-editor"><span class="cart-unit-price-display">${price ? `도매가 ₩${Number(price.price).toLocaleString('ko-KR')} × ${quantity} = ₩${(Number(price.price) * quantity).toLocaleString('ko-KR')}` : '비급여'}</span></div>`
                : editingUnitPriceOrderId === order.id
                ? `<div class="cart-order-price-editor is-editing"><span class="cart-price-currency" aria-hidden="true">₩</span><input id="unit-price-${escapeHtml(order.id)}" class="cart-unit-price-input" data-unit-price-order="${escapeHtml(order.id)}" type="number" min="0" step="1" inputmode="numeric" aria-label="${escapeHtml(order.name)} 보험 약가 입력" value="${storedPrice ? escapeHtml(storedPrice.price) : ''}" placeholder="보험 약가" ${unitPriceKey ? '' : 'disabled'} /></div>`
                : `<div class="cart-order-price-editor"><button type="button" class="cart-unit-price-display ${price && Number(price.price) === 0 ? 'is-zero' : ''}" data-edit-unit-price="${escapeHtml(order.id)}" aria-label="${escapeHtml(order.name)} 보험 약가 편집" ${unitPriceKey ? '' : 'disabled'}>${price ? `보험 약가 ₩${Number(price.price).toLocaleString('ko-KR')} × ${quantity} = ₩${(Number(price.price) * quantity).toLocaleString('ko-KR')}` : '보험 약가 입력'}</button></div>`;
          const fullTitle = `${order.name} · ${order.pack}`;
          return `<article class="cart-order-row${state.scannedOrderHighlightId === order.id ? ' barcode-scan-highlight' : ''}${order.extensionMessage && !order.cartedAt ? ' has-extension-error' : ''}" data-order="${escapeHtml(order.id)}"><div class="cart-order-name"><div class="cart-order-heading"><strong title="${escapeHtml(fullTitle)}">${escapeHtml(order.name)}${order.duplicateWarning ? '<em class="duplicate-badge">오늘 이미 담김</em>' : ''}${order.cartedAt ? `<em class="carted-badge">${escapeHtml(completedOrderBadge(order))}</em>` : ''}</strong><span class="cart-order-pack" title="${escapeHtml(fullTitle)}">${escapeHtml(order.pack)}</span></div><small>${orderNeedsLowestPriceCompare(order) ? '<em class="compare-badge">최저가 자동 비교</em>' : ''}${order.priceComparison ? `<em class="price-compare-summary">최저가 ${escapeHtml(order.priceComparison.winner)} ${Number(order.priceComparison.price).toLocaleString('ko-KR')}원 · ${escapeHtml(order.priceComparison.summary || '')}</em>` : ''}${displayOrderDate(order)}${extensionFailureMarkup(order)}</small>${priceEditor}</div><div class="cart-edit-supplier"><select class="review-control" data-field="supplier" data-order="${escapeHtml(order.id)}" aria-label="도매처 변경">${ORDER_SUPPLIERS.map((name) => `<option value="${name}" ${name === normalizeOrderSupplier(order.supplier) ? 'selected' : ''}>${name}</option>`).join('')}</select></div><div class="cart-quantity-stepper"><button type="button" data-quantity-step="-1" data-order="${escapeHtml(order.id)}" aria-label="${escapeHtml(order.name)} 수량 감소" ${quantity <= 1 ? 'disabled' : ''}>−</button><input class="cart-order-quantity" type="number" min="1" max="999" step="1" data-field="quantity" data-order="${escapeHtml(order.id)}" aria-label="${escapeHtml(order.name)} 수량" value="${escapeHtml(order.quantity)}" /><button type="button" data-quantity-step="1" data-order="${escapeHtml(order.id)}" aria-label="${escapeHtml(order.name)} 수량 증가" ${quantity >= 999 ? 'disabled' : ''}>＋</button></div><button class="delete-row" data-action="delete" data-order="${escapeHtml(order.id)}" aria-label="주문 항목 삭제">×</button></article>`;
        })
        .join('')
    : `<div class="vendor-empty">${cartListMode === 'completed' ? '완료된 품목이 없습니다.' : '대기 중인 품목이 없습니다.'}</div>`;
  const money = (value) => `₩${Number(value || 0).toLocaleString('ko-KR')}`;
  const monthlyById = new Map();
  for (const order of [...(state.monthOrders || []), ...state.orders])
    if (String(order.workDate || '').startsWith(todayLocal().slice(0, 7)))
      monthlyById.set(order.id, order);
  const monthlyOrders = [...monthlyById.values()].filter((order) => !isGloballyOutOfStock(order));
  const monthlyOverall = summarizeOrderPrices(monthlyOrders),
    monthlyTotalNode = $('monthly-order-total');
  if (monthlyTotalNode)
    monthlyTotalNode.innerHTML = `<span>월누적</span><strong>₩${Number(monthlyOverall.total || 0).toLocaleString('ko-KR')}</strong>`;
  const supplierList = groups
    .map((item) => {
      const monthEstimate = summarizeOrderPrices(
          monthlyOrders.filter((order) => normalizeOrderSupplier(order.supplier) === item.supplier),
        ),
        pendingOrders = item.orders.filter((order) => !order.cartedAt),
        completedOrders = item.orders.filter((order) => !!order.cartedAt),
        pendingEstimate = summarizeOrderPrices(pendingOrders),
        completedEstimate = summarizeOrderPrices(completedOrders),
        pending = pendingOrders.length,
        completed = completedOrders.length,
        total = item.orders.length,
        tabState = total === 0 ? 'is-empty' : pending === 0 ? 'is-complete' : 'has-pending';
      return `<button type="button" class="vendor-supplier-option ${tabState} ${item.supplier === supplier ? 'active' : ''}" data-select-vendor="${item.supplier}" aria-pressed="${item.supplier === supplier}"><span class="supplier-tab-label"><span class="supplier-identity"><strong class="supplier-name">${item.supplier}</strong><span class="supplier-month-total ${monthEstimate.total > 0 ? '' : 'is-zero'}">${money(monthEstimate.total)}</span></span><span class="supplier-progress" aria-label="대기수량 ${pending}, 완료수량 ${completed}"><span class="supplier-metric pending"><small>대기(${pending})</small></span><span class="supplier-metric complete"><small>완료(${completed})</small></span></span><span class="supplier-estimates" aria-label="대기 금액 ${money(pendingEstimate.total)}, 완료 금액 ${money(completedEstimate.total)}"><span class="supplier-estimate pending ${pendingEstimate.total > 0 ? '' : 'is-zero'}"><strong>${money(pendingEstimate.total)}</strong></span><span class="supplier-estimate complete ${completedEstimate.total > 0 ? '' : 'is-zero'}"><strong>${money(completedEstimate.total)}</strong></span></span></span></button>`;
    })
    .join('');
  const sortControls =
    cartListMode === 'completed'
      ? '<span class="cart-sort-fixed">가나다순</span>'
      : `<span class="cart-sort-options" role="group" aria-label="주문 정렬"><button type="button" class="cart-sort-option ${cartOrderSort === 'entry' ? 'active' : ''}" data-cart-sort="entry" aria-pressed="${cartOrderSort === 'entry'}">입력순</button><button type="button" class="cart-sort-option ${cartOrderSort === 'name' ? 'active' : ''}" data-cart-sort="name" aria-pressed="${cartOrderSort === 'name'}">가나다순</button></span>`;
  const sendButton =
    cartListMode === 'pending'
      ? `<button type="button" class="button secondary vendor-send" data-send-vendor="${supplier}" ${!group.length ? 'disabled' : ''}>장바구니 담기</button>`
      : '';
  const pendingDeleteButton = `<button type="button" class="button danger-quiet bulk-delete" data-delete-vendor-pending="${supplier}" ${pendingOrders.length ? '' : 'disabled'} title="현재 거래처의 대기 목록만 삭제합니다.">대기 삭제${pendingOrders.length ? ` (${pendingOrders.length})` : ''}</button>`,
    completedDeleteButton = `<button type="button" class="button danger-quiet bulk-delete" data-delete-vendor-completed="${supplier}" ${completedOrders.length ? '' : 'disabled'} title="현재 거래처의 완료 목록만 삭제합니다.">완료 삭제${completedOrders.length ? ` (${completedOrders.length})` : ''}</button>`;
  target.innerHTML = `<nav class="vendor-cart-supplier-list" aria-label="거래처 선택">${supplierList}</nav><div class="vendor-cart-detail"><section class="vendor-cart-group"><header><div class="vendor-cart-title"><div class="vendor-cart-summary-line supplier-summary" data-supplier="${escapeHtml(supplier)}"><strong>${supplier}</strong><span class="amount ${selectedEstimate.total > 0 ? '' : 'is-zero'}">일 ${money(selectedEstimate.total)}</span><span class="cart-numeric">(${allGroup.length})</span></div><div class="vendor-cart-status-group" role="group" aria-label="대기 및 완료 주문"><button type="button" class="vendor-cart-summary-line cart-view-toggle ${cartListMode === 'pending' ? 'active' : ''}" data-cart-view="pending" aria-pressed="${cartListMode === 'pending'}"><span>대기 (${pendingOrders.length})</span><span class="amount ${pendingEstimate.total > 0 ? '' : 'is-zero'}">${money(pendingEstimate.total)}</span></button><button type="button" class="vendor-cart-summary-line cart-view-toggle ${cartListMode === 'completed' ? 'active' : ''}" data-cart-view="completed" aria-pressed="${cartListMode === 'completed'}"><span>완료 (${completedOrders.length})</span><span class="amount ${completedEstimate.total > 0 ? '' : 'is-zero'}">${money(completedEstimate.total)}</span></button></div></div><div class="vendor-header-actions">${sortControls}${pendingDeleteButton}${completedDeleteButton}${sendButton}</div></header><div class="vendor-cart-list">${rows}</div>${group.length > pageSize ? `<div class="vendor-cart-pagination"><button type="button" class="button secondary" data-cart-page="prev" ${selectedCartPage === 0 ? 'disabled' : ''}>← 이전 25개</button><span>${selectedCartPage * pageSize + 1}–${Math.min((selectedCartPage + 1) * pageSize, group.length)} / ${group.length}</span><button type="button" class="button secondary" data-cart-page="next" ${selectedCartPage >= pageCount - 1 ? 'disabled' : ''}>다음 25개 →</button></div>` : ''}</section></div>`;
  target.querySelectorAll('[data-select-vendor]').forEach(
    (button) =>
      (button.onclick = () => {
        selectedCartSupplier = button.dataset.selectVendor;
        cartListMode = 'pending';
        selectedCartPage = 0;
        renderVendorCartGroups(orders);
      }),
  );
  target.querySelectorAll('[data-cart-view]').forEach(
    (button) =>
      (button.onclick = () => {
        cartListMode = button.dataset.cartView;
        selectedCartPage = 0;
        renderVendorCartGroups(orders);
      }),
  );
  target.querySelectorAll('[data-cart-sort]').forEach(
    (button) =>
      (button.onclick = () => {
        cartOrderSort = button.dataset.cartSort;
        localStorage.setItem('cloverorder.cart-order-sort.v1', cartOrderSort);
        selectedCartPage = 0;
        renderVendorCartGroups(orders);
      }),
  );
  target.querySelectorAll('[data-cart-page]').forEach(
    (button) =>
      (button.onclick = () => {
        selectedCartPage += button.dataset.cartPage === 'next' ? 1 : -1;
        renderVendorCartGroups(orders);
      }),
  );
  target.querySelectorAll('[data-quantity-step]').forEach(
    (button) =>
      (button.onclick = () => {
        const order = state.orders.find((item) => String(item.id) === String(button.dataset.order));
        if (!order) return;
        const next = Math.max(
          1,
          Math.min(999, (Number(order.quantity) || 1) + Number(button.dataset.quantityStep)),
        );
        updateOrderField(order.id, 'quantity', String(next));
      }),
  );
  target.querySelectorAll('[data-edit-unit-price]').forEach(
    (button) =>
      (button.onclick = () => {
        editingUnitPriceOrderId = button.dataset.editUnitPrice;
        renderVendorCartGroups(orders);
        requestAnimationFrame(() => {
          const input = $(`unit-price-${editingUnitPriceOrderId}`);
          input?.focus();
          input?.select();
        });
      }),
  );
  target.querySelectorAll('[data-send-vendor]').forEach(
    (button) =>
      (button.onclick = () =>
        sendCartOrders(
          ordersForSupplier(button.dataset.sendVendor).filter((order) => !order.cartedAt),
          button.dataset.sendVendor,
        )),
  );
  target
    .querySelectorAll('[data-delete-vendor-pending]')
    .forEach(
      (button) =>
        (button.onclick = () => clearVendorOrders(button.dataset.deleteVendorPending, 'pending')),
    );
  target
    .querySelectorAll('[data-delete-vendor-completed]')
    .forEach(
      (button) =>
        (button.onclick = () =>
          clearVendorOrders(button.dataset.deleteVendorCompleted, 'completed')),
    );
  target
    .querySelectorAll('[data-action]')
    .forEach(
      (button) =>
        (button.onclick = () => handleOrderAction(button.dataset.action, button.dataset.order)),
    );
  target.querySelectorAll('[data-open-order-error]').forEach(
    (button) =>
      (button.onclick = (event) => {
        event.preventDefault();
        openOrderErrorDialog(button.dataset.openOrderError);
      }),
  );
  target.querySelectorAll('.cart-edit-supplier [data-field="supplier"]').forEach((select) => {
    const commit = () => {
      const value = select.value;
      if (select.dataset.committedSupplier === value) return;
      select.dataset.committedSupplier = value;
      updateOrderField(select.dataset.order, 'supplier', value, true);
    };
    select.oninput = commit;
    select.onchange = commit;
  });
  target
    .querySelectorAll('.review-supplier [data-field="supplier"]')
    .forEach(
      (select) =>
        (select.onchange = () => updateOrderField(select.dataset.order, 'supplier', select.value)),
    );
  target
    .querySelectorAll('[data-field="quantity"]')
    .forEach(
      (input) =>
        (input.onchange = () => updateOrderField(input.dataset.order, 'quantity', input.value)),
    );
  target.querySelectorAll('[data-unit-price-order]').forEach((input) => {
    const commit = () => {
      if (input.dataset.committed === 'true') return;
      input.dataset.committed = 'true';
      editingUnitPriceOrderId = '';
      saveOrderUnitPrice(input.dataset.unitPriceOrder, input.value);
      renderVendorCartGroups(readyCartOrders());
    };
    input.onblur = commit;
    input.onkeydown = (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        input.blur();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        editingUnitPriceOrderId = '';
        renderVendorCartGroups(readyCartOrders());
      }
    };
  });
}
