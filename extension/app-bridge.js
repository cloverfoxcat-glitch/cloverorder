(() => {
  const trustedPage = () => {
    const url = new URL(location.href);
    if (url.origin === 'https://cloverfoxcat-glitch.github.io') return url.pathname.startsWith('/cloverorder/');
    return url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  };
  if (!trustedPage()) return;

  const source = 'cloverorder-extension';
  const nonces = new Set();
  const sendPageMessage = (payload, targetOrigin) => window.postMessage({ source, ...payload }, targetOrigin);

  chrome.runtime.onMessage.addListener(message => {
    if (message?.type === 'APP_QUEUE_PROGRESS') {
      sendPageMessage({ type: 'CLOVERORDER_QUEUE_PROGRESS', ...message.payload }, location.origin);
    }
    if (message?.type === 'APP_ITEM_STATUS') {
      sendPageMessage({ type: 'CLOVERORDER_ITEM_STATUS', ...message.payload }, location.origin);
    }
    if (message?.type === 'APP_MATCH_REVIEW_READY') {
      sendPageMessage({ type: 'CLOVERORDER_MATCH_REVIEW_READY', ...message.payload }, location.origin);
    }
    if (message?.type === 'APP_VENDOR_TAB_DISCONNECTED') {
      sendPageMessage({ type: 'CLOVERORDER_VENDOR_TAB_DISCONNECTED', ...message.payload }, location.origin);
    }
  });

  window.addEventListener('message', async event => {
    if (event.source !== window || event.origin !== location.origin || !trustedPage()) return;
    const message = event.data;
    if (!message || message.source !== 'cloverorder-web' || message.version !== 1) return;

    if (message.type === 'CLOVERORDER_EXTENSION_PING') {
      if (typeof message.nonce !== 'string' || message.nonce.length > 100) return;
      try {
        const response = await chrome.runtime.sendMessage({ type: 'PING' });
        if (!response?.ok) return;
        nonces.add(message.nonce);
        if (nonces.size > 8) nonces.delete(nonces.values().next().value);
        sendPageMessage({ type: 'CLOVERORDER_EXTENSION_PONG', nonce: message.nonce, version: 1, extensionVersion: String(response.version||'') }, event.origin);
        if(Array.isArray(message.resultsFor)&&message.resultsFor.length){const stored=await chrome.runtime.sendMessage({type:'GET_CONFIRMED_CART_RESULTS',queries:message.resultsFor});if(stored?.ok)sendPageMessage({type:'CLOVERORDER_CONFIRMED_CART_RESULTS',results:stored.results||[]},event.origin);}
      } catch {
        // Extension runtime may be shutting down; the page will retry its ping.
      }
      return;
    }

    if (message.type !== 'CLOVERORDER_APPROVED_MANUAL_ORDERS' || !nonces.has(message.nonce)) return;
    const orders = Array.isArray(message.orders) ? message.orders : [];
    if (!orders.length || orders.length > 250) {
      sendPageMessage({ type: 'CLOVERORDER_QUEUE_RECEIVED', ok: false, error: '주문 항목 수를 확인해주세요.', orderIds: orders.map(order=>String(order?.id||'')) }, event.origin);
      return;
    }
    try {
      const response = await chrome.runtime.sendMessage({ type: 'QUEUE_APPROVED_ORDERS', version: 1, orders });
      sendPageMessage({
        type: 'CLOVERORDER_QUEUE_RECEIVED',
        ok: !!response?.ok,
        count: response?.count || 0,
        jobId: response?.jobId || '',
        error: response?.error || '',
        loginRequired: response?.loginRequired || [],
        issues: response?.issues || [],
        orderIds: response?.orderIds || orders.map(order=>String(order.id))
      }, event.origin);
    } catch (error) {
      sendPageMessage({ type: 'CLOVERORDER_QUEUE_RECEIVED', ok: false, error: error.message || '확장프로그램 통신 실패', orderIds: orders.map(order=>String(order?.id||'')) }, event.origin);
    }
  });
})();
