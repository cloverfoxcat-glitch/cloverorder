// Application event bindings and startup.

function bind() {
  bindCompositionGuards();
  document.addEventListener('keydown', handleDesktopBarcodeKeydown);
  window.addEventListener('storage', (event) => {
    if (event.key === packagingKey(state.syncConfig.roomKey)) { mergeGtinPackaging(loadGtinPackaging(state.syncConfig.roomKey)); return; }
    if (event.key === cartHistoryStorageKey(state.syncConfig.roomKey)) {
      mergeCartHistory(loadCartHistory(state.syncConfig.roomKey));
      return;
    }
    if (event.key === supplierFinanceKey(state.syncConfig.roomKey)) {
      mergeSupplierFinance(loadSupplierFinance(state.syncConfig.roomKey));
      renderVendorCartGroups(readyCartOrders());
      return;
    }
    if (event.key === `${ORDER_OUTBOX_PREFIX}${state.syncConfig.roomKey}`) {
      // An older tab may still write temporary decisions; never import them.
      loadIncomingOrderQueue(state.syncConfig.roomKey);
      try {
        const signature = value => (JSON.parse(value || '{}').pending || []).map(row => [row.order?.id, row.revision]);
        if (JSON.stringify(signature(event.oldValue)) !== JSON.stringify(signature(event.newValue))) requestSyncResync();
      } catch {}
      return;
    }
    if (event.key !== `${ORDER_TOMBSTONE_PREFIX}${state.syncConfig.roomKey}` || !event.newValue)
      return;
    try {
      const ids = JSON.parse(event.newValue);
      if (Array.isArray(ids)) receiveOrderTombstones(ids.map(String));
    } catch {}
  });
  // Supplier settings DOM is built on demand when its tab is opened.
  $('today').textContent = displayTodayDate();
  window.addEventListener('message', extensionMessage);
  updateExtensionVersionStatus();
  pingExtension();
  setInterval(() => {
    if (state.extensionConnected && Date.now() - state.extensionLastSeen > 25000) {
      state.extensionConnected = false;
      state.extensionVersion = '';
      updateBottomBar();
      updateExtensionVersionStatus();
    }
    pingExtension();
  }, 10000);
  $('supplier-match-close').onclick = () => $('supplier-match-dialog').close();
  $('order-error-close').onclick = closeOrderErrorDialog;
  $('order-error-dialog').addEventListener('close', () => {
    if (!$('order-error-dialog').open) orderErrorDialogId = '';
  });
  document.querySelectorAll('.tab').forEach(
    (b) =>
      (b.onclick = () => {
        document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === b));
        document
          .querySelectorAll('.view')
          .forEach((x) => x.classList.toggle('active', x.id === `${b.dataset.view}-view`));
        if (b.dataset.view === 'history') renderCartHistory();
        if (b.dataset.view === 'payments') renderSupplierFinanceSummary();
        if (b.dataset.view === 'suppliers') {
          renderSupplierRules();
          renderSupplierPriority();
        }
      }),
  );
  bindCartHistory();
  bindCartOrderSearch();
  applyDeviceMode();
  $('finance-settings-open').onclick = openSupplierFinanceSettings;
  $('settings-open').onclick = () => {
    $('supabase-url').value = state.syncConfig.url;
    $('supabase-key').value = state.syncConfig.anonKey;
    $('supabase-room').value = state.syncConfig.roomKey;
    $('settings-dialog').showModal();
  };
  document
    .querySelectorAll('[data-close]')
    .forEach((b) => (b.onclick = () => {
      if (b.dataset.close === 'duplicate-order-dialog') cancelIncomingDuplicate();
      else $(b.dataset.close).close();
    }));
  $('all-out-of-stock-open').onclick = () => {
    renderGlobalOutOfStockDialog();
    $('all-out-of-stock-dialog').showModal();
  };
  $('all-out-of-stock-retry-all').onclick = () =>
    retryGloballyOutOfStock(globallyOutOfStockOrders().map((order) => order.id));
  $('all-out-of-stock-copy').onclick = copyGlobalOutOfStockSelection;
  const openQuickOrder = () => {
    pendingDesktopBarcodeCode = '';
    resetQuickOrderDialog();
    $('quick-order-dialog').showModal();
    $('quick-order-name').focus();
  };
  $('desktop-add-order-open').onclick = openQuickOrder;
  $('quick-order-dialog').addEventListener('close', () => {
    pendingDesktopBarcodeCode = '';
  });
  $('quick-order-form').onsubmit = addQuickOrder;
  $('quick-order-name').oninput = () => {
    const input = $('quick-order-name');
    input.dataset.productId = '';
    $('quick-order-code').value = '';
    $('quick-order-pack').value = '';
    renderQuickOrderProductResults(input.value);
  };
  $('quick-order-name').onkeydown = (event) => {
    if (event.key !== 'Enter') return;
    const target = $('quick-order-product-results'),
      option = target.querySelector('[data-quick-product]');
    if (target.hidden || !option) return;
    event.preventDefault();
    const product =
      exactQuickOrderProduct($('quick-order-name').value) ||
      state.master.find((item) => item.id === option.dataset.quickProduct);
    if (product) {
      applyQuickOrderProduct(product);
      $('quick-order-pack').focus();
    }
  };
  $('quick-order-name').onblur = () =>
    setTimeout(() => {
      const input = $('quick-order-name'),
        target = $('quick-order-product-results');
      if (target.contains(document.activeElement)) return;
      const product = exactQuickOrderProduct(input.value);
      if (product) applyQuickOrderProduct(product);
      else target.hidden = true;
    }, 120);
  $('quick-order-code').oninput = renderQuickOrderPackOptions;
  $('quick-order-pack').onfocus = renderQuickOrderPackOptions;
  $('quick-order-pack').oninput = renderQuickOrderPackOptions;
  $('quick-order-supplier').onchange = () => {
    const select = $('quick-order-supplier'),
      custom = select.value === '__new__';
    select.dataset.manuallySelected = 'true';
    $('quick-order-new-supplier').hidden = !custom;
    $('quick-order-new-supplier').required = custom;
    if (custom) $('quick-order-new-supplier').focus();
  };
  $('settings-form').onsubmit = (e) => {
    e.preventDefault();
    saveSyncConfig();
    $('settings-dialog').close();
    toast('동기화 설정을 저장했습니다.');
  };
  $('sync-now').onclick = () => saveSyncConfig();
  $('sync-from-server').onclick = () => {
    if ($('supabase-url').value.trim().replace(/\/$/, '') !== state.syncConfig.url ||
        $('supabase-key').value.trim() !== state.syncConfig.anonKey ||
        ($('supabase-room').value.trim() || 'clover') !== state.syncConfig.roomKey)
      return toast('변경한 동기화 설정을 먼저 저장한 뒤 눌러주세요.');
    return resyncFromServer();
  };
  $('add-product').onclick = () => openProduct();
  const openMasterList = (settings = false, initialQuery = '') => {
    state.masterSettingsMode = settings;
    state.masterPage = 0;
    $('master-search').value = String(initialQuery).trim();
    $('master-dialog-title').firstChild.textContent = settings
      ? '약품 설정 변경 '
      : '전체 약품 목록 ';
    renderMaster(true);
    $('master-list-dialog').showModal();
    $('master-search').focus();
  };
  $('master-open').onclick = () => openMasterList(false);
  const openSettingsSearch = () => openMasterList(true, $('master-settings-keyword').value);
  $('master-settings-open').onclick = openSettingsSearch;
  $('master-settings-search').onsubmit = event => {
    event.preventDefault();
    if (!state.composing) openSettingsSearch();
  };
  $('master-settings-keyword').onkeydown = event => {
    if (event.key === 'Enter' && (event.isComposing || event.keyCode === 229 || state.composing))
      event.preventDefault();
  };
  const changeMasterPage = (direction) => {
    const query = $('master-search').value.toLocaleLowerCase('ko').trim(),
      entries = masterSearchEntries(query),
      lastPage = Math.max(0, Math.ceil(entries.length / 6) - 1),
      next = Math.max(0, Math.min(lastPage, state.masterPage + direction));
    if (next === state.masterPage) return;
    state.masterPage = next;
    renderMaster(true);
    const list = $('master-rows');
    list.classList.remove('slide-left', 'slide-right');
    void list.offsetWidth;
    list.classList.add(direction > 0 ? 'slide-left' : 'slide-right');
  };
  $('master-prev').onclick = () => changeMasterPage(-1);
  $('master-next').onclick = () => changeMasterPage(1);
  document
    .querySelectorAll('[data-master-prev]')
    .forEach((button) => (button.onclick = () => changeMasterPage(-1)));
  document
    .querySelectorAll('[data-master-next]')
    .forEach((button) => (button.onclick = () => changeMasterPage(1)));
  $('clear-master').onclick = clearMaster;
  $('product-name').oninput = () => renderProductNameOptions($('product-name').value);
  $('product-name').onfocus = () => renderProductNameOptions($('product-name').value);
  $('product-name').onblur = () =>
    setTimeout(() => {
      $('product-name-options').hidden = true;
    }, 140);
  $('product-supplier').oninput = () => {
    $('product-supplier').dataset.packSupplierEdited = 'true';
  };
  $('product-supplier-rule-policy').onchange = () => {
    const policy = $('product-supplier-rule-policy').value;
    $('product-supplier-rule-policy').dataset.edited = 'true';
    if (policy) $('product-lowest-price-compare').checked = policy === 'compare';
    if (policy === 'compare') $('product-supplier').value = FALLBACK_SUPPLIERS[0];
  };
  $('product-insurance-none').onchange = () => { $('product-unit-price').disabled = !$('product-pack-scope').value || $('product-insurance-none').checked; };
  $('product-delete').onclick = () => deleteMasterProduct($('product-id').value);
  $('product-barcodes').addEventListener('input', renderGtinPackagingEditor);
  $('product-form').onsubmit = (e) => {
    e.preventDefault();
    const id = $('product-id').value || crypto.randomUUID(),
      previous = state.master.find((x) => x.id === id),
      scope = $('product-pack-scope').value.trim(),
      supplier = $('product-supplier').value.trim(),
      routingPolicy = $('product-supplier-rule-policy').value;
    if (routingPolicy === 'individual' && !ORDER_SUPPLIERS.includes(normalizeOrderSupplier(supplier))) return toast('개별 주거래처를 선택해주세요.');
    if (deletingMasterProducts.has(id)) return toast('약품 삭제 처리 중입니다.');
    if (scope && previous) {
      const name = $('product-name').value.trim();
      if (!name) return toast('약품명을 입력해주세요.');
      previous.aliases = globalThis.CloverOrderMatcher.medicineNames.searchAliases(name,previous.aliases || []).filter(alias=>name===previous.name||globalThis.CloverOrderMatcher.medicineNames.key(alias)!==globalThis.CloverOrderMatcher.medicineNames.key(previous.name));
      previous.name = name;
      saveGtinPackagingEditor();
      const key = packSettingKey(scope),
        barcodes = list($('product-barcodes').value),
        existing = previous.packSettings?.[key] || {},
        normalizedSupplier = normalizeOrderSupplier(supplier),
        supplierEdited = $('product-supplier').dataset.packSupplierEdited === 'true',
        manualWholesaler = !!supplier && (!!existing.manualWholesaler || supplierEdited);
      previous.packSettings = {
        ...(previous.packSettings || {}),
        [key]: {
          ...existing,
          supplier: normalizedSupplier,
          supplierSource: manualWholesaler ? 'manual' : '',
          supplierOverride: !!existing.supplierOverride || supplierEdited,
          manualWholesaler,
          fixedSupplier: manualWholesaler,
          orderType: $('product-lowest-price-compare').checked
            ? 'lowest_price'
            : $('product-type').value,
          lowestPriceCompare: $('product-lowest-price-compare').checked,
          defaultContainer: $('product-default-container').value,
          insurancePriceNone: $('product-insurance-none').checked,
          insurancePriceCode: productCodeKey(previous.code),
          barcodes,
        },
      };
      previous.barcodes = [...new Set([...(previous.barcodes || []), ...barcodes])];
      state.packProductSettings = { ...state.packProductSettings, [id]: previous.packSettings };
      previous.packs = [...new Set([...(previous.packs || []), scope])];
      if (!routingPolicy && !existing.supplierRulePolicy && $('product-supplier-rule-policy').dataset.edited !== 'true') {
        if (manualWholesaler || supplierEdited)
          saveManualWholesalerConfiguration(previous, manualWholesaler ? supplier : '', scope);
        else {
          state.manualWholesalers = normalizeManualWholesalers(state.manualWholesalers);
          for (const manualKey of manualWholesalerKeys(previous, scope))
            delete state.manualWholesalers[manualKey];
          persistSupplierSettingsLocally(new Date().toISOString());
          void syncSupplierSettingsToSupabase();
        }
      }
      saveProductInsurancePrice(previous.code, scope, $('product-insurance-none').checked ? '' : $('product-unit-price').value);
      for (const barcode of barcodes) saveBarcodePackMapping(barcode, scope);
      if (routingPolicy || $('product-supplier-rule-policy').dataset.edited === 'true') saveSupplierRoutingPolicy(previous, scope, routingPolicy, normalizeOrderSupplier(supplier));
      saveMaster([id]);
      $('product-dialog').close();
      toast(`${scope} 설정을 저장했습니다.`);
      return;
    }
    const sameSupplier =
        !!previous &&
        normalizeOrderSupplier(previous.supplier) === normalizeOrderSupplier(supplier),
      manualWholesaler =
        !!supplier && (sameSupplier ? !!configuredManualWholesaler(previous) : true);
    const product = normalizeProduct({
      id,
      code: $('product-code').value,
      name: $('product-name').value,
      aliases: globalThis.CloverOrderMatcher.medicineNames.searchAliases($('product-name').value,previous?.aliases || []).filter(alias=>!previous||$('product-name').value.trim()===previous.name||globalThis.CloverOrderMatcher.medicineNames.key(alias)!==globalThis.CloverOrderMatcher.medicineNames.key(previous.name)),
      manufacturer: $('product-manufacturer').value,
      barcodes: $('product-barcodes').value,
      packs: $('product-packs').value,
      orderType: $('product-lowest-price-compare').checked
        ? 'lowest_price'
        : $('product-type').value,
      lowestPriceCompare: $('product-lowest-price-compare').checked,
      supplier,
      supplierSource: manualWholesaler ? 'manual' : sameSupplier ? previous?.supplierSource : '',
      manualWholesaler,
      fixedSupplier: manualWholesaler,
      packSettings: previous?.packSettings,
      updatedAt: new Date().toISOString(),
    });
    saveGtinPackagingEditor();
    const i = state.master.findIndex((x) => x.id === id);
    if (i < 0) state.master.push(product);
    else state.master[i] = product;
    saveManualWholesalerConfiguration(product, manualWholesaler ? supplier : '');
    if (routingPolicy || $('product-supplier-rule-policy').dataset.edited === 'true') saveSupplierRoutingPolicy(product, '', routingPolicy, normalizeOrderSupplier(supplier));
    saveMaster([id]);
    $('product-dialog').close();
    toast('전체 약품 목록에 저장했습니다.');
  };
  $('master-search').oninput = handleMasterSearchInput;
  $('export-master-csv').onclick = exportMasterCsv;
  $('supplier-rule-save').onclick = saveSupplierRule;
  $('supplier-rules-apply').onclick = applySupplierRulesToMaster;
  $('supplier-rule-keyword').onkeydown = handleSupplierRuleKeywordKeydown;
  $('supplier-rule-keyword').onfocus = $('supplier-rule-keyword').oninput = () => {
    $('supplier-rule-keyword').dataset.ruleOptionsClosed = 'false';
    renderSupplierRuleKeywordOptions($('supplier-rule-keyword').value);
  };
  $('supplier-rule-keyword').onblur = () => setTimeout(() => {
    if (document.activeElement !== $('supplier-rule-keyword')) hideSupplierRuleKeywordOptions();
  }, 0);
  $('duplicate-order-dialog').addEventListener('cancel', event => {
    event.preventDefault();
    cancelIncomingDuplicate();
  });
  $('duplicate-order-dialog').addEventListener('close', () => {
    // An older close event must not cancel the next decision opened by the queue.
    if (!$('duplicate-order-dialog').open) cancelIncomingDuplicate();
  });
  $('duplicate-merge').onclick = () => resolveIncomingDuplicate(true);
  $('duplicate-keep').onclick = () => resolveIncomingDuplicate(false);
  $('import-master').onclick = () => {
    $('import-file').value = '';
    $('import-file').click();
  };
  $('import-file').onchange = (e) => e.target.files[0] && importMaster(e.target.files[0]);
  $('cart-estimate-total').onclick = (event) => {
    if (event.target.closest('[data-open-missing-unit-prices]')) openMissingUnitPricesDialog();
  };
  $('missing-unit-prices-save').onclick = saveMissingUnitPricesDialog;
  $('copy-failed-cart-diagnostics').onclick = copyFailedCartDiagnostics;
  $('stop-cart-queue').onclick=stopCartQueue;
  $('send-cart-orders').onclick = () => sendCartOrders(readyCartOrders());
  window.addEventListener('online', () => { syncStatus(); requestSyncResync(); });
  window.addEventListener('offline', () => { state.syncRealtimeStatus = 'OFFLINE'; syncStatus('실시간 연결 끊김 · Offline'); });
  window.addEventListener('focus', () => {
    cleanupPreviousCompletedOrders();
    requestSyncResync();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      cleanupPreviousCompletedOrders();
      requestSyncResync();
    }
  });
}

async function initializeApp() {
  const started = performance.now(),
    phases = {};
  let mark = performance.now();
  try {
    cleanupPreviousCompletedOrders();
  } catch (error) {
    console.error('[CloverOrder Init] previous completed cleanup failed', error);
  }
  setInterval(() => {
    try {
      cleanupPreviousCompletedOrders();
    } catch (error) {
      console.error('[CloverOrder Cleanup] previous completed cleanup failed', error);
    }
  }, 60_000);
  try {
    bindSerialBarcode();
  } catch (error) {
    console.error('[CloverOrder Serial] startup failed', error);
  }
  phases.serialKickoff = Math.round(performance.now() - mark);
  mark = performance.now();
  try {
    bind();
  } catch (error) {
    console.error('[CloverOrder Init] bind failed', error);
  }
  try {
    repairAselionCatalog();
  } catch (error) {
    console.error('[CloverOrder Init] 아셀리온 마스터 보정 실패', error);
  }
  try {
    reconcileConfirmedStockFailures();
  } catch (error) {
    console.error('[CloverOrder Init] stock reconciliation failed', error);
  }
  try {
    processIncomingOrderQueue();
  } catch (error) {
    console.error('[CloverOrder Init] pending scan restore failed', error);
  }
  try {
    refreshOrders(true);
    updateCounts();
  } catch (error) {
    console.error('[CloverOrder Init] first render failed', error);
    const target = $('vendor-cart-groups');
    if (target)
      target.innerHTML =
        '<p class="small center">주문 화면을 불러오지 못했습니다. 새로고침 후에도 계속되면 개발자 도구 로그를 확인하세요.</p>';
  }
  phases.visibleOrders = Math.round(performance.now() - mark);
  await new Promise((resolve) => setTimeout(resolve, 0));
  mark = performance.now();
  try {
    applySupplierRulesToMaster({ notify: false });
  } catch (error) {
    console.error('[CloverOrder Init] supplier rules failed', error);
  }
  phases.initialRules = Math.round(performance.now() - mark);
  mark = performance.now();
  try {
    void initializeSync();
  } catch (error) {
    console.error('[CloverOrder Init] sync startup failed', error);
  }
  phases.syncKickoff = Math.round(performance.now() - mark);
  console.info(
    '[CloverOrder Perf]',
    JSON.stringify({ startupMs: Math.round(performance.now() - started), ...phases }),
  );
}

window.addEventListener('pagehide', () => {
  if (masterCacheSaveTimer) {
    clearTimeout(masterCacheSaveTimer);
    const value = JSON.stringify(state.master);
    localStorage.setItem(MASTER_KEY, value);
    localStorage.setItem(`${MASTER_ROOM_PREFIX}${state.syncConfig.roomKey}`, value);
    localStorage.setItem(MASTER_ROOM_CURRENT_KEY, state.syncConfig.roomKey);
  }
  if (orderCacheSaveTimer) {
    clearTimeout(orderCacheSaveTimer);
    localStorage.setItem(
      `${ORDER_CACHE_PREFIX}${state.syncConfig.roomKey}`,
      JSON.stringify(state.orders),
    );
  }
});

void initializeApp();
