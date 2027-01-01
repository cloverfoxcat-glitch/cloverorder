// Shared browser scope: prices. Built together as one classic script.

function positiveInsurancePrice(value) {
  if (!['number', 'string'].includes(typeof value) || String(value).trim() === '') return null;
  const price = Number(value);
  return Number.isFinite(price) && price > 0 ? price : null;
}

function normalizeUnitPriceKey(code, pack) {
  const insuranceCode = productCodeKey(code);
  const unit = String(pack || '')
    .normalize('NFKC')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
  return insuranceCode && unit ? `${insuranceCode}|${unit}` : '';
}

function normalizeUnitPrices(value) {
  let entries = value;
  if (typeof entries === 'string') {
    try {
      entries = JSON.parse(entries);
    } catch {
      return {};
    }
  }
  const result = {};
  for (const [raw, entry] of Object.entries(
    entries && typeof entries === 'object' && !Array.isArray(entries) ? entries : {},
  )) {
    const [code, ...packParts] = String(raw || '').split('|'),
      key = normalizeUnitPriceKey(code, packParts.join('|'));
    const price = positiveInsurancePrice(entry?.price),
      date = String(entry?.date || '').trim(),
      rawSource = String(entry?.source || '').trim();
    const source = rawSource === '수동' ? '수동' : normalizeOrderSupplier(rawSource);
    if (
      !key ||
      price === null ||
      !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date) ||
      !(source === '수동' || ORDER_SUPPLIERS.includes(source))
    )
      continue;
    const previous = result[key];
    if (
      previous &&
      (previous.date > date ||
        (previous.date === date && previous.source === '수동' && source !== '수동'))
    )
      continue;
    result[key] = { price, date, source };
  }
  return result;
}

function mergeUnitPrices(existing, incoming) {
  const merged = normalizeUnitPrices(existing);
  for (const [key, entry] of Object.entries(normalizeUnitPrices(incoming))) {
    const previous = merged[key];
    if (
      !previous ||
      entry.date > previous.date ||
      (entry.date === previous.date && entry.source === '수동') ||
      (entry.date === previous.date && previous.source !== '수동')
    )
      merged[key] = entry;
  }
  return merged;
}

function loadUnitPrices() {
  try {
    return normalizeUnitPrices(JSON.parse(localStorage.getItem(UNIT_PRICES_KEY) || '{}'));
  } catch {
    return {};
  }
}

function unitPriceFor(code, pack) {
  const key = normalizeUnitPriceKey(code, pack);
  return (key && state.unitPrices[key]) || null;
}

function insurancePriceProduct(order) {
  const byId = state.master.find(product => product.id === order?.productId);
  const code = productCodeKey(order?.code);
  if (byId && (!code || productCodeKey(byId.code) === code)) return byId;
  const product = resolveProductMatch({ code: order?.code || '', name: order?.name || '' }).product;
  if (!product) return null;
  if (code) return productCodeKey(product.code) === code ? product : null;
  const names = globalThis.CloverOrderMatcher.medicineNames;
  return [product.name, ...names.searchAliases(product.name, product.aliases || [])].some(name => names.key(name) === names.key(order?.name)) ? product : null;
}

function productHasNoInsurancePrice(product, pack) {
  const synced = state.packProductSettings?.[product?.id]?.[packSettingKey(pack)];
  return (Object.hasOwn(synced || {}, 'insurancePriceNone') ? synced : packSettingsFor(product, pack))?.insurancePriceNone === true;
}

function orderHasNoInsurancePrice(order) {
  return productHasNoInsurancePrice(insurancePriceProduct(order), order?.pack);
}

function insurancePriceMissing(order) {
  return !orderHasNoInsurancePrice(order) && !positiveInsurancePrice(unitPriceFor(order?.code, order?.pack)?.price);
}

function clearConfirmedNoInsurancePrices() {
  const settings = Object.fromEntries(state.master.map(product => [product.id, { ...(product.packSettings || {}) }]));
  for (const [id, packs] of Object.entries(state.packProductSettings || {})) {
    settings[id] ||= {};
    for (const [pack, config] of Object.entries(packs)) settings[id][pack] = { ...(settings[id][pack] || {}), ...config };
  }
  for (const [id, packs] of Object.entries(settings)) for (const [pack, config] of Object.entries(packs || {})) {
    if (config?.insurancePriceNone !== true) continue;
    const code = config.insurancePriceCode || state.master.find(product => product.id === id)?.code;
    const key = normalizeUnitPriceKey(code, pack);
    if (key) delete state.unitPrices[key];
  }
}

function setOrderNoInsurancePrice(order, confirmed) {
  const pack = String(order?.pack || '').trim();
  if (!pack) return false;
  let product = insurancePriceProduct(order);
  if (!product) {
    if (!confirmed) return false;
    product = normalizeProduct({ name: order.name, code: order.code, packs: [pack], supplier: order.supplier });
    state.master.push(product);
  }
  const key = packSettingKey(pack);
  product.packSettings = { ...(product.packSettings || {}), [key]: {
    ...(product.packSettings?.[key] || {}), ...(state.packProductSettings?.[product.id]?.[key] || {}), insurancePriceNone: confirmed === true,
    insurancePriceCode: productCodeKey(order.code || product.code),
  } };
  product.packs = [...new Set([...(product.packs || []), pack])];
  state.packProductSettings = { ...state.packProductSettings, [product.id]: product.packSettings };
  order.productId = product.id;
  clearConfirmedNoInsurancePrices();
  saveMaster([product.id]);
  return true;
}

// Only a validated selected supplier price is portable purchase metadata.
// It is never written into the insurance price map.
function validatedPurchasePrice(order, comparison) {
  if (!comparison || comparison.protocol !== 1 || comparison.successCount !== 4 || comparison.failureCount !== 0 ||
      !FALLBACK_SUPPLIERS.includes(comparison.winner) || comparison.winner !== normalizeOrderSupplier(order?.supplier) ||
      !Number.isFinite(comparison.price) || comparison.price <= 0 ||
      insuranceCodeDigits(comparison.code) !== insuranceCodeDigits(order?.code) ||
      normalizeOrderPack(comparison.pack) !== normalizeOrderPack(order?.pack)) return null;
  return { protocol: 1, successCount: 4, failureCount: 0, winner: comparison.winner,
    price: comparison.price, code: String(order.code || ''), pack: normalizeOrderPack(order.pack),
    date: /^\d{4}-\d{2}-\d{2}$/.test(comparison.date || '') ? comparison.date : todayLocal() };
}

// Comparison quotes are not insurance prices. Keep their local receipt separate
// so a server snapshot cannot erase the selected price or disable future comparisons.
function rememberComparisonPrice(order, comparison) {
  const key = `cloverorder.comparison-prices.v1:${state.syncConfig.roomKey}`;
  try {
    const stored = JSON.parse(localStorage.getItem(key) || '{}');
    if (comparison) stored[order.id] = comparison; else delete stored[order.id];
    localStorage.setItem(key, JSON.stringify(stored));
  } catch { console.warn('비교 단가 보관 실패'); }
}
function storedComparisonPrice(order) {
  try { return JSON.parse(localStorage.getItem(`cloverorder.comparison-prices.v1:${state.syncConfig.roomKey}`) || '{}')[order.id] || null; }
  catch { return null; }
}

function orderPrice(order) {
  const comparison = validatedPurchasePrice(order, order.priceComparison || (orderNeedsLowestPriceCompare(order) ? storedComparisonPrice(order) : null));
  if (comparison) return { price: comparison.price, date: comparison.date, source: comparison.winner, kind: 'wholesale' };
  return orderHasNoInsurancePrice(order) ? null : unitPriceFor(order.code, order.pack);
}

function summarizeOrderPrices(orders) {
  let total = 0,
    unknown = 0;
  for (const order of orders) {
    const price = orderPrice(order);
    if (price) total += price.price * (Number(order.quantity) || 0);
    if (insurancePriceMissing(order)) unknown++;
  }
  return { total, unknown };
}

function saveProductInsurancePrice(code, pack, value) {
  const key = normalizeUnitPriceKey(code, pack), price = positiveInsurancePrice(value);
  if (!key) return;
  if (price === null) delete state.unitPrices[key];
  else state.unitPrices = { ...state.unitPrices, [key]: { price, date: todayLocal(), source: '수동' } };
  persistUnitPrices();
}

function persistUnitPrices() {
  state.unitPrices = normalizeUnitPrices(state.unitPrices);
  clearConfirmedNoInsurancePrices();
  localStorage.setItem(UNIT_PRICES_KEY, JSON.stringify(state.unitPrices));
  persistSupplierSettingsLocally(new Date().toISOString());
  void syncSupplierSettingsToSupabase();
}

function saveOrderUnitPrice(orderId, value) {
  const order = state.orders.find((item) => item.id === orderId);
  if (!order) return;
  const priceText = String(value ?? '').trim(),
    key = normalizeUnitPriceKey(order.code, order.pack);
  if (!key) {
    toast('단가를 저장하려면 보험코드와 규격이 필요합니다.');
    refreshOrders(true);
    return;
  }
  if (!priceText) {
    toast('단가를 입력해주세요.');
    return;
  }
  const price = Number(priceText);
  if (!Number.isFinite(price) || price < 0) {
    toast('0 이상의 단가를 입력해주세요.');
    return;
  }
  state.unitPrices = { ...state.unitPrices, [key]: { price, date: todayLocal(), source: '수동' } };
  persistUnitPrices();
  renderVendorCartGroups(readyCartOrders());
  toast(`${order.name} · 단가 저장`);
}

function openMissingUnitPricesDialog() {
  const orders = readyCartOrders(visibleOrders()).filter(insurancePriceMissing),
    dialog = $('missing-unit-prices-dialog');
  if (!orders.length) return toast('단가 미확인 품목이 없습니다.');
  $('missing-unit-prices-count').textContent = orders.length;
  $('missing-unit-prices-list').innerHTML = orders
    .map((order) => {
      const key = normalizeUnitPriceKey(order.code, order.pack);
      return `<div class="missing-unit-price-row"><span class="missing-unit-price-product"><strong>${escapeHtml(order.name)}</strong><small>${escapeHtml(order.pack || '규격 없음')} · ${escapeHtml(order.supplier || '도매처 없음')} · 수량 ${Number(order.quantity) || 1}${order.code ? ` · Code ${escapeHtml(order.code)}` : ' · 보험 Code 없음'}</small>${key ? '' : '<small class="missing-unit-price-warning">숫자 약가는 보험 Code와 규격이 필요합니다. 비급여/일반이면 아래에서 확정하세요.</small>'}<label class="inline-check"><input type="checkbox" data-no-insurance-order="${escapeHtml(order.id)}" /> 보험 약가 없음(비급여/일반) 확정</label></span><span class="missing-unit-price-entry"><span>₩</span><input class="missing-unit-price-value" data-price-code="${escapeHtml(order.code)}" data-price-pack="${escapeHtml(order.pack)}" type="number" min="0" step="1" inputmode="numeric" aria-label="${escapeHtml(order.name)} 보험 약가" placeholder="보험 약가" ${key ? '' : 'disabled'} /></span></div>`;
    })
    .join('');
  $('missing-unit-prices-list').querySelectorAll('[data-no-insurance-order]').forEach(checkbox => {
    checkbox.onchange = () => {
      const input = checkbox.closest('.missing-unit-price-row').querySelector('.missing-unit-price-value');
      input.disabled = checkbox.checked || !normalizeUnitPriceKey(input.dataset.priceCode, input.dataset.pricePack);
    };
  });
  dialog.showModal();
  requestAnimationFrame(() =>
    $('missing-unit-prices-list')
      .querySelector('.missing-unit-price-value:not(:disabled)')
      ?.focus(),
  );
}

function saveMissingUnitPricesDialog() {
  const inputs = [...$('missing-unit-prices-list').querySelectorAll('.missing-unit-price-value')],
    updates = {},
    confirmations = [...$('missing-unit-prices-list').querySelectorAll('[data-no-insurance-order]:checked')];
  for (const input of inputs) {
    if (input.disabled) continue;
    const raw = input.value.trim();
    if (!raw) continue;
    const key = normalizeUnitPriceKey(input.dataset.priceCode, input.dataset.pricePack),
      price = Number(raw);
    if (!key) {
      toast('보험 Code와 규격이 없는 품목은 단가를 저장할 수 없습니다.');
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      toast('단가는 0 이상의 숫자로 입력해주세요.');
      input.focus();
      return;
    }
    updates[key] = { price, date: todayLocal(), source: '수동' };
  }
  const count = Object.keys(updates).length;
  if (!count && !confirmations.length) return toast('보험 약가를 입력하거나 보험 약가 없음으로 확정해주세요.');
  for (const checkbox of confirmations) {
    const order = state.orders.find(item => String(item.id) === checkbox.dataset.noInsuranceOrder);
    if (!order || !setOrderNoInsurancePrice(order, true)) return toast('확정할 품목의 포장규격을 확인해주세요.');
  }
  state.unitPrices = { ...state.unitPrices, ...updates };
  persistUnitPrices();
  if (confirmations.length) saveOrders(confirmations.map(checkbox => checkbox.dataset.noInsuranceOrder));
  $('missing-unit-prices-dialog').close();
  refreshOrders();
  toast(`보험 약가 ${count}건 · 약가 없음 ${confirmations.length}건 저장`);
}
