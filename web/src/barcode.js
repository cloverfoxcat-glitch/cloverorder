// Shared browser scope: barcode. Built together as one classic script.

function scanCodeVariants(value) {
  const raw = String(value || '').trim(),
    digits = raw.replace(/\D/g, '');
  const code = /^\d{13,14}$/.test(digits) ? digits : digits;
  const variants = new Set(code ? [code] : []);
  if (/^0\d{13}$/.test(code)) variants.add(code.slice(1));
  if (/^\d{13}$/.test(code)) variants.add(`0${code}`);
  return variants;
}

function extractScannedCode(raw) {
  const text = String(raw || '')
    .trim()
    .replace(/^\]d2/i, '');
  const gs1 = text.match(/\(01\)\s*(\d{14})|(?:^|[\x1d\s])01\s*(\d{14})|\/01\/(\d{14})(?:\/|$)/);
  if (gs1) return gs1[1] || gs1[2] || gs1[3];
  return (
    text.match(/(?:^|\D)(\d{14})(?=\D|$)/)?.[1] ||
    text.match(/(?:^|\D)(\d{13})(?=\D|$)/)?.[1] ||
    text
  );
}

function findProductByScanCode(code) {
  const variants = scanCodeVariants(code);
  const exact = state.master.filter(
    (product) =>
      variants.has(String(product.code || '').replace(/\D/g, '')) ||
      product.barcodes.some((barcode) =>
        [...scanCodeVariants(barcode)].some((value) => variants.has(value)),
      ),
  );
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  const digits = extractScannedCode(code).replace(/\D/g, '');
  const insurancePrefix = /^880\d{10}$/.test(digits)
    ? digits.slice(3, 11)
    : /^0880\d{10}$/.test(digits)
      ? digits.slice(4, 12)
      : '';
  if (!insurancePrefix) return null;
  const candidates = state.master.filter(
    (product) =>
      String(product.code || '')
        .replace(/\D/g, '')
        .slice(0, 8) === insurancePrefix,
  );
  return candidates.length === 1 ? candidates[0] : null;
}

function rememberScannedBarcode(product, scanCode) {
  const barcode = extractScannedCode(scanCode),
    variants = scanCodeVariants(barcode);
  if (
    !barcode ||
    product.barcodes.some((value) =>
      [...scanCodeVariants(value)].some((variant) => variants.has(variant)),
    )
  )
    return;
  product.barcodes = [...product.barcodes, barcode];
  saveMaster([product.id]);
}

function packForScannedBarcode(product, scanCode) {
  const key = normalizeBarcodeKey(scanCode),
    mappings = normalizeBarcodePackMap(state.barcodePacks),
    verified = normalizeBarcodePackVerified(state.barcodePackVerified, mappings);
  if (key && verified[key] && mappings[key] === verified[key]) return verified[key];
  return product.packs.length === 1 ? product.packs[0] : '';
}

function addScannedProduct(product, scanCode) {
  rememberScannedBarcode(product, scanCode);
  const pack = packForScannedBarcode(product, scanCode),
    packSettings = packSettingsFor(product, pack),
    manualSupplier = configuredManualWholesaler(product, pack),
    supplier = defaultOrderSupplier(product, '', pack);
  const order = {
    id: crypto.randomUUID(),
    productId: product.id,
    code: product.code || scanCode,
    name: product.name,
    pack,
    quantity: 1,
    supplier,
    customSupplier: '',
    customSupplierActive: false,
    supplierManuallySelected: !!manualSupplier,
    customPack: pack,
    customPackActive: false,
    orderType: packSettings?.orderType || product.orderType || 'unclassified',
    lowestPriceCompare: !!(packSettings?.lowestPriceCompare ?? product.lowestPriceCompare),
    fixedSupplier: !!manualSupplier,
    attemptedSuppliers: [],
    scannedBarcode: extractScannedCode(scanCode),
    barcodeScan: true,
    status: '검토 필요',
    compareStatus: '',
    lastAddedAt: Date.now(),
    workDate: todayLocal(),
    sourceDevice: getDeviceId(),
    updatedAt: new Date().toISOString(),
  };
  prepareIncomingOrder(order);
  queueIncomingOrders([order]);
  setDesktopBarcodeStatus(`✅ 인식됨 · ${product.name} · 주문 목록에 반영됨`);
  return order;
}

function setDesktopBarcodeStatus(message) {
  toast(message);
}

function setSerialStatus(message, stateName = 'disconnected') {
  const button = $('serial-connect-button');
  if (!button) return;
  const connected = stateName === 'connected';
  button.textContent = connected ? 'COM port 연결O' : 'COM port 연결X';
  button.title = message;
  button.setAttribute('aria-label', `${button.textContent}: ${message}`);
  button.dataset.state = stateName;
  button.classList.toggle('primary', connected);
  button.classList.toggle('secondary', !connected);
}

function serialLog(status, detail = '') {
  console.info('[CloverOrder Serial]', status, detail);
}

function consumeSerialBarcodeText(text) {
  for (const character of text) {
    if (character === '\r' || character === '\n') {
      clearTimeout(state.serialFrameTimer);
      state.serialFrameTimer = null;
      const frame = state.serialBuffer.trim();
      state.serialBuffer = '';
      if (frame) processDesktopBarcodeScan(frame);
      continue;
    }
    if (character === '\0') continue;
    state.serialBuffer = (state.serialBuffer + character).slice(-256);
    clearTimeout(state.serialFrameTimer);
    state.serialFrameTimer = setTimeout(() => {
      const frame = state.serialBuffer.trim();
      state.serialBuffer = '';
      state.serialFrameTimer = null;
      if (frame) processDesktopBarcodeScan(frame);
    }, 100);
  }
}

async function readSerialBarcode(port) {
  let reader = null;
  const decoder = new TextDecoder();
  try {
    reader = port.readable.getReader();
    state.serialReader = reader;
    while (state.serialPort === port) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) consumeSerialBarcodeText(decoder.decode(value, { stream: true }));
    }
    const remaining = decoder.decode();
    if (remaining) consumeSerialBarcodeText(remaining);
    if (state.serialPort === port) {
      state.serialPort = null;
      setSerialStatus('USB CDC 스캐너 읽기 스트림이 종료되었습니다.', 'error');
      serialLog('stream-ended', 'readable stream closed');
    }
  } catch (error) {
    if (state.serialPort === port) {
      state.serialPort = null;
      setSerialStatus(`COM 연결이 끊겼습니다: ${error.message || '포트 읽기 오류'}`, 'error');
      serialLog('stream-error', error.message || String(error));
    }
  } finally {
    try {
      reader?.releaseLock();
    } catch {}
    if (state.serialReader === reader) state.serialReader = null;
    if (state.serialPort !== port) {
      try {
        await port.close();
      } catch {}
    }
    if (!state.serialPort && !state.serialReconnectPaused) scheduleSerialReconnect();
  }
}

async function disconnectSerialBarcode() {
  const port = state.serialPort;
  if (!port) return;
  state.serialReconnectPaused = true;
  clearTimeout(state.serialRetryTimer);
  state.serialRetryTimer = null;
  state.serialPort = null;
  clearTimeout(state.serialFrameTimer);
  state.serialFrameTimer = null;
  state.serialBuffer = '';
  try {
    await state.serialReader?.cancel();
  } catch {}
  try {
    await port.close();
  } catch {}
  setSerialStatus('USB CDC 스캐너 연결 해제됨 · 이 세션 자동 연결 중지');
  serialLog('manually-disconnected');
}

function rememberedSerialPortInfo() {
  try {
    return JSON.parse(localStorage.getItem(SERIAL_PORT_INFO_KEY) || 'null');
  } catch {
    return null;
  }
}

function serialPortMatchesInfo(port, info) {
  const actual = port.getInfo?.() || {};
  if (!info) return false;
  const hasVendor = info.usbVendorId != null,
    hasProduct = info.usbProductId != null;
  return (
    (hasVendor || hasProduct) &&
    (!hasVendor || actual.usbVendorId === info.usbVendorId) &&
    (!hasProduct || actual.usbProductId === info.usbProductId)
  );
}

async function openSerialBarcodePort(port, { automatic = false } = {}) {
  if (state.serialPort === port) {
    if (port.readable) {
      setSerialStatus('USB CDC 스캐너 연결됨', 'connected');
      if (!state.serialReader && !port.readable.locked) void readSerialBarcode(port);
      return true;
    }
    state.serialPort = null;
  }
  if (state.serialPort || state.serialIsConnecting) return false;
  state.serialIsConnecting = true;
  const savedBaudRate = Number(localStorage.getItem(SERIAL_BAUD_RATE_KEY)),
    baudRate = [9600, 115200, 57600, 38400, 19200].includes(savedBaudRate) ? savedBaudRate : 9600;
  try {
    if (port.readable) {
      state.serialPort = port;
      clearTimeout(state.serialRetryTimer);
      state.serialRetryTimer = null;
      setSerialStatus(`USB CDC 스캐너 연결됨${automatic ? ' · 자동 연결' : ''}`, 'connected');
      serialLog(
        'already-readable',
        port.readable.locked ? 'existing reader owns stream' : 'starting reader',
      );
      if (!port.readable.locked) void readSerialBarcode(port);
      return true;
    }
    serialLog('open-attempt', `automatic=${automatic} baudRate=${baudRate}`);
    await port.open({ baudRate, dataBits: 8, stopBits: 1, parity: 'none', flowControl: 'none' });
    state.serialPort = port;
    clearTimeout(state.serialRetryTimer);
    state.serialRetryTimer = null;
    const info = port.getInfo?.() || {};
    localStorage.setItem(
      SERIAL_PORT_INFO_KEY,
      JSON.stringify({
        usbVendorId: info.usbVendorId ?? null,
        usbProductId: info.usbProductId ?? null,
      }),
    );
    localStorage.setItem(SERIAL_BAUD_RATE_KEY, String(baudRate));
    setSerialStatus(
      `USB CDC 스캐너 연결됨 · ${baudRate} baud${automatic ? ' · 자동 연결' : ''}`,
      'connected',
    );
    serialLog('connected', `baudRate=${baudRate} automatic=${automatic}`);
    void readSerialBarcode(port);
    return true;
  } catch (error) {
    setSerialStatus(`COM 연결 실패: ${error.message || '포트를 확인하세요.'}`, 'error');
    serialLog('open-failed', error.message || String(error));
    return false;
  } finally {
    state.serialIsConnecting = false;
  }
}

function scheduleSerialReconnect() {
  if (
    state.serialRetryTimer ||
    state.serialPort ||
    state.serialReconnectPaused ||
    !('serial' in navigator)
  )
    return;
  const wait = Date.now() - Number(state.serialAutoStartedAt || Date.now()) < 60000 ? 1500 : 5000;
  state.serialRetryTimer = setTimeout(() => {
    state.serialRetryTimer = null;
    void reconnectRememberedSerialBarcode();
  }, wait);
}

async function reconnectRememberedSerialBarcode(connectingPort = null) {
  if (
    state.serialPort ||
    state.serialIsConnecting ||
    state.serialReconnectPaused ||
    state.serialReconnectInFlight ||
    !('serial' in navigator)
  )
    return false;
  clearTimeout(state.serialRetryTimer);
  state.serialRetryTimer = null;
  state.serialReconnectInFlight = true;
  let connected = false;
  try {
    const ports = await navigator.serial.getPorts();
    serialLog('getPorts', `count=${ports.length}`);
    if (state.serialPort || state.serialIsConnecting || state.serialReconnectPaused) return false;
    if (!ports.length) {
      setSerialStatus(
        '허용된 COM 포트가 없습니다. 리더기를 연결하고 COM 포트 연결을 눌러 권한을 허용하세요.',
        'disconnected',
      );
      serialLog('not-connected', 'no authorized ports');
      return false;
    }
    const remembered = rememberedSerialPortInfo(),
      matching = ports.filter((port) => serialPortMatchesInfo(port, remembered));
    const port =
      connectingPort &&
      ports.includes(connectingPort) &&
      (!remembered || serialPortMatchesInfo(connectingPort, remembered))
        ? connectingPort
        : matching[0] || ports[0];
    connected = await openSerialBarcodePort(port, { automatic: true });
    if (!connected) serialLog('retry-scheduled', 'port.open returned false');
    return connected;
  } catch (error) {
    setSerialStatus(
      `자동 COM 연결 실패: ${error.message || 'COM 포트 연결을 눌러 주세요.'}`,
      'error',
    );
    serialLog('getPorts-failed', error.message || String(error));
    return false;
  } finally {
    state.serialReconnectInFlight = false;
    if (!connected && !state.serialPort && !state.serialReconnectPaused) scheduleSerialReconnect();
  }
}

async function connectSerialBarcode() {
  if (state.serialPort) {
    await disconnectSerialBarcode();
    return;
  }
  if (!('serial' in navigator)) {
    setSerialStatus(
      '이 Browser는 Web Serial을 지원하지 않습니다. 최신 Chrome/Edge를 사용하세요.',
      'error',
    );
    return;
  }
  if (!window.isSecureContext) {
    setSerialStatus('HTTPS 보안 연결에서만 COM 포트를 사용할 수 있습니다.', 'error');
    return;
  }
  state.serialReconnectPaused = false;
  clearTimeout(state.serialRetryTimer);
  state.serialRetryTimer = null;
  const button = $('serial-connect-button');
  button.disabled = true;
  setSerialStatus('COM 포트 선택 대기 중…', 'connecting');
  try {
    const port = await navigator.serial.requestPort();
    await openSerialBarcodePort(port);
  } catch (error) {
    setSerialStatus(
      error.name === 'NotFoundError'
        ? 'COM 포트 선택이 취소되었습니다.'
        : `COM 연결 실패: ${error.message || '설정을 확인하세요.'}`,
      'error',
    );
  } finally {
    button.disabled = false;
  }
}

function bindSerialBarcode() {
  $('serial-connect-button').onclick = connectSerialBarcode;
  if (!('serial' in navigator))
    setSerialStatus('Web Serial 미지원 · Chrome/Edge 최신 버전 필요', 'unsupported');
  if ('serial' in navigator) {
    state.serialAutoStartedAt = Date.now();
    state.serialDisconnectHandler = (event) => {
      if (state.serialPort === event.target) {
        const port = state.serialPort,
          reader = state.serialReader;
        state.serialPort = null;
        state.serialReader = null;
        clearTimeout(state.serialFrameTimer);
        state.serialFrameTimer = null;
        state.serialBuffer = '';
        setSerialStatus('USB CDC 스캐너가 분리되었습니다.', 'error');
        serialLog('disconnected', port?.getInfo?.() || 'USB device removed');
        void (async () => {
          try {
            await reader?.cancel();
          } catch {}
          try {
            await port.close();
          } catch {}
          if (!state.serialReconnectPaused) void reconnectRememberedSerialBarcode();
        })();
        return;
      }
      if (!state.serialReconnectPaused && !state.serialPort)
        void reconnectRememberedSerialBarcode(event.target);
    };
    navigator.serial.addEventListener('disconnect', state.serialDisconnectHandler);
    navigator.serial.addEventListener('connect', (event) => {
      serialLog('usb-connect', event.target?.getInfo?.() || 'device connected');
      if (!state.serialReconnectPaused && !state.serialPort)
        void reconnectRememberedSerialBarcode(event.target);
    });
    serialLog('startup', 'automatic getPorts connection begins immediately');
    void reconnectRememberedSerialBarcode();
  }
  window.addEventListener('pagehide', () => {
    if (!state.serialPort) return;
    const port = state.serialPort;
    state.serialPort = null;
    void state.serialReader?.cancel().catch(() => {});
    void port.close().catch(() => {});
  });
}

function revealScannedOrder(order) {
  if (!order) return;
  cartOrderSort = 'entry';
  localStorage.setItem('cloverorder.cart-order-sort.v1', cartOrderSort);
  cartListMode = 'pending';
  selectedCartPage = 0;
  state.scannedOrderHighlightId =
    orderCanEnterCart(order) && ORDER_SUPPLIERS.includes(normalizeOrderSupplier(order.supplier))
      ? order.id
      : '';
  const supplier = normalizeOrderSupplier(order.supplier);
  if (orderCanEnterCart(order) && ORDER_SUPPLIERS.includes(supplier)) {
    selectedCartSupplier = supplier;
    const group = ordersForSupplier(supplier, readyCartOrders());
    const index = group.findIndex((item) => item.id === order.id);
    if (index >= 0) selectedCartPage = Math.floor(index / 25);
  }
  refreshOrders(true);
  requestAnimationFrame(() => {
    const card = document.querySelector(
      `#vendor-cart-groups [data-order="${CSS.escape(order.id)}"]`,
    );
    if (!card) {
      state.scannedOrderHighlightId = '';
      return;
    }
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    card.classList.remove('barcode-scan-highlight');
    void card.offsetWidth;
    card.classList.add('barcode-scan-highlight');
    clearTimeout(state.scannedOrderHighlightTimer);
    state.scannedOrderHighlightTimer = setTimeout(() => {
      state.scannedOrderHighlightId = '';
      document
        .querySelectorAll('#vendor-cart-groups .barcode-scan-highlight')
        .forEach((element) => element.classList.remove('barcode-scan-highlight'));
    }, 3000);
  });
}

function addDesktopScannedProduct(product, scanCode) {
  rememberScannedBarcode(product, scanCode);
  const incoming = {
    productId: product.id,
    code: product.code || scanCode,
    name: product.name,
    pack: packForScannedBarcode(product, scanCode),
  };
  const existing = state.orders.find(
    (order) => isTodayOrderDate(order.workDate) && orderMatchesProduct(order, incoming),
  );
  if (existing) {
    if (Number(existing.quantity || 0) >= 999) {
      setDesktopBarcodeStatus(`✅ 인식됨 · ${product.name} 수량이 이미 999개입니다.`);
      return;
    }
    addScannedProduct(product, scanCode);
    setDesktopBarcodeStatus(`✅ 인식됨 · ${product.name} 수량 ${Number(existing.quantity || 0)}개`);
    revealScannedOrder(existing);
    return;
  }
  const added = addScannedProduct(product, scanCode);
  setDesktopBarcodeStatus(`✅ 인식됨 · ${product.name} 주문 목록에 추가됨`);
  revealScannedOrder(added);
}

function openQuickOrderFromBarcode(code, product = null) {
  pendingDesktopBarcodeCode = extractScannedCode(code);
  resetQuickOrderDialog();
  $('quick-order-code').value = product?.code || pendingDesktopBarcodeCode;
  if (product) applyQuickOrderProduct(product);
  $('quick-order-dialog').querySelector('h2').textContent = '바코드 품목 확인';
  $('quick-order-form').querySelector('[type="submit"]').textContent = '바코드 품목 추가';
  $('quick-order-dialog').showModal();
  if (!product) $('quick-order-name').focus();
  else if (product.packs.length > 1) $('quick-order-pack').focus();
}

function processDesktopBarcodeScan(raw) {
  const code = extractScannedCode(raw);
  if (!code || code.length < 6) {
    setDesktopBarcodeStatus('Barcode를 확인할 수 없습니다. 6자 이상 Code를 읽어 주세요.');
    return false;
  }
  const now = Date.now();
  if (state.lastDesktopBarcodeCode === code && now - state.lastDesktopBarcodeAt < 300) return true;
  state.lastDesktopBarcodeCode = code;
  state.lastDesktopBarcodeAt = now;
  const product = findProductByScanCode(code);
  if (product && packForScannedBarcode(product, code)) addDesktopScannedProduct(product, code);
  else openQuickOrderFromBarcode(code, product);
  return true;
}

function handleDesktopBarcodeKeydown(event) {
  if (!$('orders-view').classList.contains('active')) {
    state.desktopBarcodeBuffer = '';
    return;
  }
  if (document.querySelector('dialog[open]')) {
    state.desktopBarcodeBuffer = '';
    return;
  }
  const target = event.target instanceof HTMLElement ? event.target : null;
  if (target?.closest('input,textarea,select,[contenteditable="true"]')) {
    state.desktopBarcodeBuffer = '';
    return;
  }
  if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing) {
    state.desktopBarcodeBuffer = '';
    return;
  }
  const now = Date.now();
  if (event.key === 'Enter') {
    const value = state.desktopBarcodeBuffer;
    state.desktopBarcodeBuffer = '';
    state.desktopBarcodeLastKeyAt = 0;
    if (value.length >= 6 && now - state.desktopBarcodeFirstKeyAt <= 1800) {
      event.preventDefault();
      processDesktopBarcodeScan(value);
    }
    return;
  }
  if (event.key.length !== 1) return;
  if (state.desktopBarcodeLastKeyAt && now - state.desktopBarcodeLastKeyAt > 120)
    state.desktopBarcodeBuffer = '';
  if (!state.desktopBarcodeBuffer) state.desktopBarcodeFirstKeyAt = now;
  state.desktopBarcodeBuffer = (state.desktopBarcodeBuffer + event.key).slice(-80);
  state.desktopBarcodeLastKeyAt = now;
}
