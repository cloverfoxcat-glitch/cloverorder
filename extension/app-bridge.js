(() => {
  const trustedPage = () => {
    const url = new URL(location.href);
    if (url.origin === 'https://cloverfoxcat-glitch.github.io') return url.pathname.startsWith('/cloverorder/');
    return url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  };
  if (!trustedPage()) return;

  const source = 'cloverorder-extension';
  const bridgeVersion='0.1.89';
  const nonces = new Set();
  const sendPageMessage = (payload, targetOrigin) => window.postMessage({ source, ...payload }, targetOrigin);

  chrome.runtime.onMessage.addListener(message => {
    if(message?.type==='APP_QUEUE_STOPPED')sendPageMessage({type:'CLOVERORDER_QUEUE_STOPPED',...message.payload},location.origin);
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
        sendPageMessage({ type: 'CLOVERORDER_EXTENSION_PONG', nonce: message.nonce, version: 1, extensionVersion: String(response.version||''),bridgeVersion,cartDiagnosticProtocol:1,cartEvidenceProtocol:Number(response.cartEvidenceProtocol)||0,queueControlProtocol:Number(response.queueControlProtocol)||0,queueStateProtocol:Number(response.queueStateProtocol)||0,commonComparisonProtocol:Number(response.commonComparisonProtocol)||0 }, event.origin);
        if(Array.isArray(message.resultsFor)&&message.resultsFor.length){const stored=await chrome.runtime.sendMessage({type:'GET_CONFIRMED_CART_RESULTS',queries:message.resultsFor});if(stored?.ok)sendPageMessage({type:'CLOVERORDER_CONFIRMED_CART_RESULTS',results:stored.results||[]},event.origin);}
      } catch {
        // Extension runtime may be shutting down; the page will retry its ping.
      }
      return;
    }

    if(message.type==='CLOVERORDER_STOP_CART_QUEUE'&&nonces.has(message.nonce)){
      let result;try{result=await chrome.runtime.sendMessage({type:'STOP_CART_QUEUE'});}catch(error){result={ok:false,error:error?.message||'중지 연결 실패'};}
      sendPageMessage({type:'CLOVERORDER_STOP_CART_QUEUE',requestId:message.requestId,result},event.origin);return;
    }
    if(message.type==='CLOVERORDER_CART_REQUEST_STATES'&&nonces.has(message.nonce)){
      let result;try{result=await chrome.runtime.sendMessage({type:'GET_CART_REQUEST_STATES',orders:message.orders});}catch{result={ok:false};}
      sendPageMessage({type:'CLOVERORDER_CART_REQUEST_STATES',requestId:message.requestId,result},event.origin);return;
    }
    if(message.type==='CLOVERORDER_ORDER_DIAGNOSTIC'&&nonces.has(message.nonce)){
      let result;try{result=await chrome.runtime.sendMessage({type:'GET_ORDER_DIAGNOSTIC',order:message.order,jobId:message.jobId||''});}catch(error){result={ok:false,reason:error?.message||'확장 진단 연결 실패'};}
      sendPageMessage({type:'CLOVERORDER_ORDER_DIAGNOSTIC',requestId:message.requestId,result:result||{ok:false,reason:'실행 중인 확장에 진단 기능이 없습니다.'}},event.origin);return;
    }
    if (message.type !== 'CLOVERORDER_APPROVED_MANUAL_ORDERS' || !nonces.has(message.nonce)) return;
    const orders = Array.isArray(message.orders) ? message.orders : [];
    if (!orders.length || orders.length > 250) {
      sendPageMessage({ type: 'CLOVERORDER_QUEUE_RECEIVED', ok: false, error: '주문 항목 수를 확인해주세요.', orderIds: orders.map(order=>String(order?.id||'')) }, event.origin);
      return;
    }
    try {
      const response = await chrome.runtime.sendMessage({ type: 'QUEUE_APPROVED_ORDERS', version: 1,cartEvidenceProtocol:message.cartEvidenceProtocol, orders });
      sendPageMessage({
        type: 'CLOVERORDER_QUEUE_RECEIVED',
        ok: !!response?.ok,
        count: response?.count || 0,
        jobId: response?.jobId || '',
        queueMessage:response?.queueMessage||'',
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
