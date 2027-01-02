// Shared browser scope: catalog-view. Built together as one classic script.

function renderQuickOrderProductResults(query) {
  const target = $('quick-order-product-results'),
    needle = canonical(query);
  if (!needle) {
    target.innerHTML = '';
    target.hidden = true;
    renderQuickOrderPackOptions();
    return;
  }
  const matches = state.master
    .filter((product) => canonical([product.name, product.code].join(' ')).includes(needle) || globalThis.CloverOrderMatcher.medicineNames.key(product.name).includes(globalThis.CloverOrderMatcher.medicineNames.key(query)))
    .slice(0, 8);
  target.innerHTML = matches
    .map(
      (product) =>
        `<button type="button" class="quick-order-option" data-quick-product="${escapeHtml(product.id)}"><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(product.code || '보험 Code 미등록')} · ${escapeHtml(product.packs.join(', ') || '규격 미등록')}</small></button>`,
    )
    .join('');
  target.hidden = !matches.length;
  target.querySelectorAll('[data-quick-product]').forEach(
    (button) =>
      (button.onclick = () => {
        const product = state.master.find((item) => item.id === button.dataset.quickProduct);
        if (!product) return;
        applyQuickOrderProduct(product);
        $('quick-order-pack').focus();
      }),
  );
  renderQuickOrderPackOptions();
}

function exactQuickOrderProduct(query) {
  return findProduct({ name: query });
}

function applyQuickOrderProduct(product, preserveName = false) {
  const target = $('quick-order-product-results'),
    supplierSelect = $('quick-order-supplier');
  if ($('quick-order-name').dataset.productId === product.id) {
    if (!preserveName) $('quick-order-name').value = product.name;
    if (target) target.hidden = true;
    renderQuickOrderPackOptions();
    return;
  }
  $('quick-order-lowest-price-compare').checked = !!product.lowestPriceCompare;
  if (!preserveName) $('quick-order-name').value = product.name;
  $('quick-order-name').dataset.productId = product.id;
  $('quick-order-code').value = product.code || '';
  $('quick-order-pack').value = '';
  const supplier = defaultOrderSupplier(product);
  supplierSelect.value =
    supplier && [...supplierSelect.options].some((option) => option.value === supplier)
      ? supplier
      : '';
  supplierSelect.dataset.manuallySelected = 'false';
  const useCustomSupplier = supplierSelect.value === '__new__';
  $('quick-order-new-supplier').hidden = !useCustomSupplier;
  $('quick-order-new-supplier').required = useCustomSupplier;
  if (target) target.hidden = true;
  renderQuickOrderPackOptions();
}

function renderQuickOrderPackOptions() {
  const target = $('quick-order-pack-options');
  if (!target) return;
  const product = state.master.find((item) => item.id === $('quick-order-name').dataset.productId);
  const packs = product?.packs || [];
  if (!packs.length) {
    target.innerHTML = '';
    target.hidden = true;
    return;
  }
  if (packs.length === 1 && !$('quick-order-pack').value) $('quick-order-pack').value = packs[0];
  target.hidden = false;
  target.innerHTML = packs
    .map((pack) => {
      const selected = packSettingKey(pack) === packSettingKey($('quick-order-pack').value);
      return `<button type="button" class="quick-pack-option${selected ? ' selected' : ''}" data-quick-pack="${escapeHtml(pack)}" aria-pressed="${selected}">${escapeHtml(pack)}</button>`;
    })
    .join('');
  target.querySelectorAll('[data-quick-pack]').forEach(
    (button) =>
      (button.onclick = () => {
        const pack = button.dataset.quickPack,
          config = packSettingsFor(product, pack),
          supplier = defaultOrderSupplier(product, '', pack);
        $('quick-order-pack').value = pack;
        $('quick-order-lowest-price-compare').checked = config
          ? !!config.lowestPriceCompare
          : !!product?.lowestPriceCompare;
        const select = $('quick-order-supplier');
        select.value =
          supplier && [...select.options].some((option) => option.value === supplier)
            ? supplier
            : '';
        select.dataset.manuallySelected = 'false';
        target.querySelectorAll('.quick-pack-option').forEach((option) => {
          const selected = option === button;
          option.classList.toggle('selected', selected);
          option.setAttribute('aria-pressed', String(selected));
        });
      }),
  );
}

function renderQuickOrderSupplierOptions() {
  const select = $('quick-order-supplier'),
    selected = select.value;
  const suppliers = [
    ...new Set([
      ...ORDER_SUPPLIERS,
      ...state.master.map((product) => normalizeOrderSupplier(product.supplier)).filter(Boolean),
    ]),
  ];
  select.innerHTML =
    '<option value="">도매처 선택</option>' +
    suppliers
      .map((supplier) => `<option value="${escapeHtml(supplier)}">${escapeHtml(supplier)}</option>`)
      .join('') +
    '<option value="__new__">새 도매처 직접 입력</option>';
  select.value = suppliers.includes(selected) ? selected : '';
  $('quick-order-new-supplier').hidden = select.value !== '__new__';
  $('quick-order-new-supplier').required = select.value === '__new__';
}

function resetQuickOrderDialog() {
  $('quick-order-form').reset();
  $('quick-order-dialog').querySelector('h2').textContent = '주문 품목 직접 추가';
  $('quick-order-form').querySelector('[type="submit"]').textContent = '주문에 추가';
  $('quick-order-name').dataset.productId = '';
  $('quick-order-product-results').innerHTML = '';
  $('quick-order-product-results').hidden = true;
  $('quick-order-pack-options').innerHTML = '';
  $('quick-order-pack-options').hidden = true;
  $('quick-order-quantity').value = '1';
  $('quick-order-supplier').dataset.manuallySelected = 'false';
  renderQuickOrderSupplierOptions();
}

function masterSearchEntries(query) {
  const matches = query
    ? state.master
        .filter((p) =>
          [
            p.code,
            p.name,
            p.manufacturer,
            ...p.barcodes,
            ...p.packs,
            p.supplier,
            typeLabel(p.orderType),
            p.lowestPriceCompare ? '최저가 비교' : '',
          ]
            .join(' ')
            .toLocaleLowerCase('ko')
            .includes(query) || globalThis.CloverOrderMatcher.medicineNames.key(p.name).includes(globalThis.CloverOrderMatcher.medicineNames.key(query)),
        )
        .sort((a, b) => a.name.localeCompare(b.name, 'ko', { sensitivity: 'base' }))
    : [];
  if (!state.masterSettingsMode) return matches;
  return matches.flatMap((product) => {
    const packs = [
      ...new Set(
        product.packs.flatMap((value) =>
          String(value)
            .split(/[,，]/)
            .map((pack) => pack.trim())
            .filter(Boolean),
        ),
      ),
    ];
    return (packs.length ? packs : ['']).map((pack) => ({ product, pack }));
  });
}

function renderMaster(force = false) {
  const active = !!$('master-list-dialog')?.open;
  if (!force && !active) {
    state.pendingMasterRender = true;
    return;
  }
  if (!force && (state.composing || isEditingRenderedList('master'))) {
    state.pendingMasterRender = true;
    scheduleUiFlush();
    return;
  }
  const query = $('master-search').value.toLocaleLowerCase('ko').trim();
  const entries = masterSearchEntries(query);
  const pageSize = 6,
    pageCount = Math.ceil(entries.length / pageSize);
  state.masterPage = Math.min(state.masterPage, Math.max(0, pageCount - 1));
  const start = state.masterPage * pageSize,
    visibleEntries = entries.slice(start, start + pageSize);
  const cards = visibleEntries.map((entry) => {
    const p = state.masterSettingsMode ? entry.product : entry,
      pack = state.masterSettingsMode ? entry.pack : '',
      config = pack ? packSettingsFor(p, pack) : null,
      price = pack ? positiveInsurancePrice(unitPriceFor(p.code, pack)?.price) : null,
      supplier = normalizeOrderSupplier(config?.supplier || p.supplier),
      barcodes = [...new Set([...(p.barcodes || []), ...(config?.barcodes || [])])],
      containerNames = { bottle: '병(B)', ptp: 'PTP(P)', any: '무관' },
      containers = (pack ? [pack] : p.packs).map(value =>
        `${value}: ${containerNames[packSettingsFor(p, value)?.defaultContainer] || '미지정'}`);
    return `<article class="master-item" data-id="${escapeHtml(p.id)}"${pack ? ` data-pack="${escapeHtml(pack)}"` : ''}><div class="master-item-title"><div><strong>${escapeHtml(p.name)}${pack ? ` (${escapeHtml(pack)})` : ''}</strong><small>${escapeHtml(p.code || '보험 Code 미등록')}</small></div><div class="master-item-actions"><button type="button" class="text-button edit-product" data-id="${escapeHtml(p.id)}" data-pack="${escapeHtml(pack)}">상세 수정</button><button type="button" class="text-button danger-text delete-product" data-id="${escapeHtml(p.id)}">삭제</button></div></div><div class="master-item-meta"><div><span>기본 규격</span><p>${escapeHtml(pack || p.packs.join(', ') || '미등록')}</p></div><div><span>주거래도매처</span><p>${escapeHtml(supplier || '미등록')}</p></div><div><span>제약사</span><p>${escapeHtml(p.manufacturer || '미등록')}</p></div><div><span>보험 약가</span><p>${!pack && p.packs.length ? '규격별 상세 확인' : productHasNoInsurancePrice(p, pack) ? '없음(비급여/일반)' : price === null ? '미등록' : `${escapeHtml(price.toLocaleString('ko-KR'))}원`}</p></div><div class="master-item-wide"><span>Barcode/QR</span><p>${escapeHtml(barcodes.join(', ') || '미등록')}${barcodes.map(scannedGtin14).filter(Boolean).map(gtin=>packageIdentityMarkup({gtin14:gtin,packType:state.gtinPackaging?.[gtin]?.packType},true)).join('')}</p></div><div class="master-item-wide"><span>기본 용기(규격별)</span><p>${containers.length ? containers.map(escapeHtml).join('<br>') : '규격 미등록 · 용기 미지정'}</p></div><div><span>비교 설정</span><p>${(config?.lowestPriceCompare ?? p.lowestPriceCompare) ? '최저가 비교' : '미설정'}</p></div></div></article>`;
  }).join('');
  $('master-rows').innerHTML = cards
    ? `<div class="master-results-grid">${cards}</div>`
    : `<p class="master-search-empty">${query ? (state.master.length ? '검색 결과가 없습니다.' : '등록된 약품이 없습니다.') : '검색어를 입력하면 관련 약품이 표시됩니다.'}</p>`;
  $('master-dialog-count').textContent = entries.length;
  $('master-page-indicator').textContent = entries.length
    ? `${start + 1}–${Math.min(start + pageSize, entries.length)} / ${entries.length}`
    : query
      ? '검색 결과 0개'
      : '검색어 입력';
  document
    .querySelectorAll('#master-prev,[data-master-prev]')
    .forEach((button) => (button.disabled = state.masterPage <= 0));
  document
    .querySelectorAll('#master-next,[data-master-next]')
    .forEach((button) => (button.disabled = state.masterPage >= pageCount - 1));
  $('master-open').disabled = !state.master.length;
  $('master-total').textContent = query ? `${entries.length}개 검색 결과` : '검색어를 입력하세요.';
  $('master-empty').classList.toggle('hidden', state.master.length > 0);
  $('master-empty').textContent = state.master.length
    ? ''
    : '등록된 약품이 없습니다. 약품 CSV를 가져오거나 품목을 추가하세요.';
  document
    .querySelectorAll('.edit-product')
    .forEach(
      (button) =>
        (button.onclick = () => openProduct(button.dataset.id, button.dataset.pack || '')),
    );
  $('master-rows').querySelectorAll('.delete-product').forEach(button => {
    button.disabled = deletingMasterProducts.has(button.dataset.id);
    button.onclick = () => deleteMasterProduct(button.dataset.id);
  });
}

const deletingMasterProducts = new Set();
async function deleteMasterProduct(id) {
  if (deletingMasterProducts.has(id) || state.syncServerResetting) return false;
  const product = state.master.find(item => item.id === id);
  if (!product) return false;
  const packs = product.packs?.length ? `\n등록 규격: ${product.packs.join(', ')}${product.packs.length > 1 ? ' (모든 규격 함께 삭제)' : ''}` : '';
  if (!window.confirm(`${product.name}${packs}\n이 약품을 약품 목록에서 삭제할까요? 기존 주문 내역은 유지됩니다.`)) return false;
  deletingMasterProducts.add(id);
  const room = state.syncConfig.roomKey;
  try {
    // Drain existing master writes before using the established room-scoped delete path.
    if (state.syncInFlight) await state.syncInFlight.catch(() => {});
    await state.syncMasterQueue.catch(() => {});
    if (state.syncConfig.roomKey !== room || state.syncServerResetting) throw new Error('동기화 설정이 변경됐습니다. 다시 시도해주세요.');
    if (state.syncClient || state.syncConfig.anonKey) {
      const client = state.syncClient || await ensureSyncClient(state.syncConfig);
      await ensureSyncFeatures(client);
      const { error } = await syncedDeleteQuery('pharmacy_master', client).eq('id', id).eq('room_key', room);
      if (error) throw error;
      let verification = client.from('pharmacy_master').select('id').eq('id', id).eq('room_key', room);
      if (state.syncSoftDelete.pharmacy_master) verification = verification.is('deleted_at', null);
      const { data, error: verifyError } = await verification;
      if (verifyError) throw verifyError;
      if (data?.length) throw new Error('서버에 약품이 남아 있습니다. 삭제 권한을 확인해주세요.');
    }
    if (state.syncConfig.roomKey !== room) throw new Error('동기화 설정이 변경됐습니다. 현재 목록을 다시 확인해주세요.');
    state.syncPendingMasters.delete(id);
    state.master = state.master.filter(item => item.id !== id);
    storeMasterCache({ deduplicate: false });
    if ($('product-id').value === id) $('product-dialog').close();
    renderMaster(true);updateCounts();
    toast('약품을 삭제했습니다.');return true;
  } catch (error) {
    toast(`약품 삭제 실패 · ${error.message || '연결을 확인해주세요.'}`);return false;
  } finally { deletingMasterProducts.delete(id); }
}

function renderProductNameOptions(query) {
  const target = $('product-name-options');
  if (!target) return;
  const text = canonical(query);
  if (!text || ($('product-pack-scope').value.trim() && $('product-id').value)) {
    target.hidden = true;
    target.innerHTML = '';
    return;
  }
  const matches = state.master
    .filter((product) => canonical(product.name).includes(text) || globalThis.CloverOrderMatcher.medicineNames.key(product.name).includes(globalThis.CloverOrderMatcher.medicineNames.key(query)))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko', { sensitivity: 'base' }))
    .slice(0, 10);
  target.innerHTML = matches
    .map(
      (product) =>
        `<button type="button" class="product-name-option" role="option" data-product-suggestion="${escapeHtml(product.id)}"><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(product.code || '보험 Code 미등록')} · ${escapeHtml(product.manufacturer || '제약사 미등록')} · ${escapeHtml(product.packs.join(', ') || '규격 미등록')}</small></button>`,
    )
    .join('');
  target.hidden = !matches.length;
  target.querySelectorAll('[data-product-suggestion]').forEach((button) => {
    button.onmousedown = (event) => event.preventDefault();
    button.onclick = () => {
      const product = state.master.find((item) => item.id === button.dataset.productSuggestion);
      if (!product) return;
      $('product-id').value = product.id;
      $('product-code').value = product.code;
      $('product-name').value = product.name;
      $('product-manufacturer').value = product.manufacturer || '';
      $('product-barcodes').value = product.barcodes.join(', ');
      $('product-packs').value = product.packs.join(', ');
      $('product-type').value = product.orderType;
      $('product-supplier').value = product.supplier;
      $('product-dialog-title').textContent = '약품 정보 수정';
      $('product-delete').hidden = false;
      target.hidden = true;
    };
  });
}

function renderProductSupplierOptions() {
  const target = $('product-supplier-options');
  if (!target) return;
  const suppliers = [
    ...new Set([
      ...ORDER_SUPPLIERS,
      ...state.master.map((product) => normalizeOrderSupplier(product.supplier)).filter(Boolean),
    ]),
  ].sort((a, b) => a.localeCompare(b, 'ko'));
  target.innerHTML = suppliers
    .map((supplier) => `<option value="${escapeHtml(supplier)}"></option>`)
    .join('');
}

function openProduct(id = '', pack = '') {
  const p = state.master.find((x) => x.id === id),
    scopedPack = String(pack || '').trim(),
    config = scopedPack ? packSettingsFor(p, scopedPack) : null;
  $('product-form').reset();
  renderProductSupplierOptions();
  $('product-id').value = p?.id || '';
  $('product-delete').hidden = !p;
  $('product-pack-scope').value = scopedPack;
  $('product-dialog-title').textContent = p
    ? `약품 정보 수정${scopedPack ? ` · ${scopedPack}` : ''}`
    : '약품 추가';
  for (const field of ['product-code', 'product-manufacturer', 'product-packs'])
    $(field).disabled = !!scopedPack;
  $('product-name').disabled = false;
  $('product-insurance-none').disabled = !scopedPack;
  $('product-insurance-none').checked = productHasNoInsurancePrice(p, scopedPack);
  $('product-unit-price').disabled = !scopedPack || productHasNoInsurancePrice(p, scopedPack);
  $('product-default-container').disabled = !scopedPack;
  $('product-default-container').value = config?.defaultContainer || '';
  $('product-default-container').title = scopedPack ? '이 포장 수량에 사용할 기본 용기' : '약품 설정에서 규격별 상세 수정을 눌러 지정해주세요.';
  if (p) {
    $('product-code').value = p.code;
    $('product-name').value = p.name;
    $('product-manufacturer').value = p.manufacturer || '';
    $('product-barcodes').value = (config?.barcodes || p.barcodes).join(', ');
    $('product-packs').value = scopedPack || p.packs.join(', ');
    $('product-type').value = config?.orderType || p.orderType;
    $('product-lowest-price-compare').checked = config?.lowestPriceCompare ?? p.lowestPriceCompare;
    $('product-supplier').value = config?.supplier ?? p.supplier;
    $('product-unit-price').value = scopedPack
      ? (productHasNoInsurancePrice(p, scopedPack) ? '' : positiveInsurancePrice(unitPriceFor(p.code, scopedPack)?.price) ?? '')
      : '';
  }
  $('product-supplier-rule-policy').value = scopedPack ? supplierRoutingPolicy(p, scopedPack) : (p?.packs?.length && p.packs.every(pack=>supplierRoutingPolicy(p,pack)===supplierRoutingPolicy(p,p.packs[0])) ? supplierRoutingPolicy(p,p.packs[0]) : '');
  $('product-supplier-rule-policy').dataset.edited = 'false';
  $('product-supplier').dataset.originalSupplier = $('product-supplier').value;
  $('product-supplier').dataset.packSupplierEdited = 'false';
  if (!scopedPack) $('product-unit-price').value = '';
  $('product-name-options').hidden = true;
  $('product-name-options').innerHTML = '';
  if ($('product-gtin-packaging')) $('product-gtin-packaging').innerHTML = '';
  renderGtinPackagingEditor();
  $('product-dialog').showModal();
}

function exportMasterCsv() {
  download(
    '전체약품-목록.csv',
    csvRows([
      ['보험 Code', '약품명', '허용 규격', '주문 구분', '주거래 도매처', '제약사', 'Barcode'],
      ...state.master.map((p) => [
        p.code,
        p.name,
        p.packs.join('|'),
        typeLabel(p.orderType),
        p.supplier,
        p.manufacturer,
        p.barcodes.join('|'),
      ]),
    ]),
    'text/csv;charset=utf-8',
  );
}

function importMaster(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      let incoming = [];
      const text = String(reader.result).replace(/^\ufeff/, '');
      if (file.name.toLowerCase().endsWith('.json')) {
        const data = JSON.parse(text);
        incoming = Array.isArray(data) ? data : data.products || data.master;
        if (!Array.isArray(incoming)) throw Error('JSON 안에 products 배열이 없습니다.');
      } else {
        const rows = parseCsv(text);
        const headers = rows.shift().map(canonical);
        const idx = {
          code: headerIndex(headers, [
            '보험 Code',
            '보험코드',
            '약품 Code',
            '약품코드',
            'Code',
            '코드',
            'code',
            'drugcode',
          ]),
          name: headerIndex(headers, ['약품명', '제품명', '약품', '품목명', 'name', 'drugname']),
          packs: headerIndex(headers, ['허용규격', '규격', '포장단위', '팩단위', 'packs']),
          type: headerIndex(headers, ['주문구분', '구분', 'ordertype']),
          supplier: headerIndex(headers, ['주거래도매처', '도매처', '거래처', 'supplier']),
          manufacturer: headerIndex(headers, ['제약사', '제조사', 'manufacturer']),
          barcodes: headerIndex(headers, ['Barcode', '바코드', 'Barcodeqr', 'barcode', 'barcodes']),
        };
        if (idx.name < 0) throw Error('약품명/제품명/품목명 열을 찾지 못했습니다.');
        const backup = idx.type >= 0;
        incoming = rows
          .filter((r) => r.some((x) => x.trim()))
          .map((r) => ({
            code: idx.code >= 0 ? r[idx.code] : '',
            name: r[idx.name] || '',
            packs: idx.packs >= 0 ? r[idx.packs] : '',
            orderType: backup ? parseType(r[idx.type]) : 'unclassified',
            supplier: idx.supplier >= 0 ? r[idx.supplier] : '',
            manufacturer: idx.manufacturer >= 0 ? r[idx.manufacturer] : '',
            barcodes: idx.barcodes >= 0 ? r[idx.barcodes] : '',
          }));
      }
      const products = incoming.map((p) => normalizeProduct(p)).filter((p) => p.name);
      if (!products.length) throw Error('가져올 약품이 없습니다.');
      const merged = state.master.map((product) => ({ ...product }));
      const changedIds = new Set();
      const importedAt = new Date().toISOString();
      for (const product of products) {
        const codeKey = canonical(product.code);
        const nameKey = canonical(product.name);
        let existing =
          (codeKey && merged.find((item) => canonical(item.code) === codeKey)) ||
          merged.find((item) => canonical(item.name) === nameKey) ||
          merged.find((item) => item.id === product.id);
        if (existing) {
          Object.assign(existing, { ...product, id: existing.id, updatedAt: importedAt });
          changedIds.add(existing.id);
        } else {
          product.updatedAt = importedAt;
          merged.push(product);
          changedIds.add(product.id);
        }
      }
      state.master = merged;
      saveMaster([...changedIds]);
      toast(`${products.length}개 약품을 가져와 기존 보험 Code·약품명 항목은 갱신했습니다.`);
    } catch (e) {
      toast(`가져오기 실패: ${e.message}`);
    }
  };
  reader.readAsText(file);
}

async function clearMaster() {
  if (!window.confirm(`현재 동기화 Code(${state.syncConfig.roomKey})의 약품 목록을 비울까요?`))
    return;
  if (state.syncInFlight) await state.syncInFlight.catch(() => {});
  clearTimeout(state.syncMasterTimer);
  state.syncPendingMasters.clear();
  await state.syncMasterQueue.catch(() => {});
  try {
    if (state.syncConfig.anonKey) {
      const client = await ensureSyncClient(state.syncConfig);
      await ensureSyncFeatures(client);
      const { error } = await syncedDeleteQuery('pharmacy_master', client)
        .eq('room_key', state.syncConfig.roomKey)
        .neq('id', SUPPLIER_SETTINGS_PRODUCT_ID);
      if (error) throw error;
      let verification = client.from('pharmacy_master').select('id');
      if (state.syncSoftDelete.pharmacy_master) verification = verification.is('deleted_at', null);
      const { data: remaining, error: verifyError } = await verification
        .eq('room_key', state.syncConfig.roomKey)
        .neq('id', SUPPLIER_SETTINGS_PRODUCT_ID);
      if (verifyError) throw verifyError;
      if (remaining?.length)
        throw Error('Supabase에 약품 목록이 남아 있습니다. Table 권한을 확인해주세요.');
    }
    state.master = [];
    state.syncPendingMasters.clear();
    state.masterSnapshotReady = !!state.syncConfig.anonKey;
    localStorage.removeItem(`${MASTER_ROOM_PREFIX}${state.syncConfig.roomKey}`);
    const currentRoom = localStorage.getItem(MASTER_ROOM_CURRENT_KEY);
    if (!currentRoom || currentRoom === state.syncConfig.roomKey) {
      localStorage.removeItem(MASTER_KEY);
      localStorage.removeItem(MASTER_ROOM_CURRENT_KEY);
    }
    renderMaster(true);
    updateCounts();
    toast(
      state.syncConfig.anonKey
        ? '이 기기와 현재 동기화 Code의 약품 목록을 비웠습니다.'
        : '이 기기의 약품 목록을 비웠습니다. Supabase 비우기는 설정에서 Key를 입력한 뒤 다시 실행하세요.',
    );
  } catch (error) {
    toast(`약품 목록 비우기 실패: ${error.message || 'Supabase 연결을 확인해주세요.'}`);
  }
}
