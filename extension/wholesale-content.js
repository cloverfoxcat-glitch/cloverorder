(() => {
  if (globalThis.__cloverOrderWholesaleListener) return;
  globalThis.__cloverOrderWholesaleListener = true;

  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const normalize = value => String(value || '').toLocaleLowerCase('ko').replace(/[\s\-_,./()[\]]/g, '');
  function query(selector, root = document) {
    if (!selector) return null;
    try { return root.querySelector(selector); } catch { throw new Error(`잘못된 CSS 선택자: ${selector}`); }
  }
  function valueOf(el) { return el?.value ?? el?.textContent ?? ''; }
  function setField(el, value) {
    if (!el) throw new Error('설정한 입력 선택자를 찾지 못했습니다.');
    if (el instanceof HTMLSelectElement) {
      const wanted = normalize(value);
      const option = [...el.options].find(x => normalize(x.textContent).includes(wanted) || normalize(x.value) === wanted);
      if (!option) throw new Error(`규격 “${value}” 항목을 찾지 못했습니다.`);
      el.value = option.value;
    } else {
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set;
      if (setter) setter.call(el, String(value)); else el.value = String(value);
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  async function waitForResult(selector, name, timeoutMs = 12000) {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      const matches = [...document.querySelectorAll(selector)];
      const result = matches.find(el => normalize(el.textContent).includes(normalize(name)));
      if (result) return result;
      await sleep(300);
    }
    throw new Error(`검색 결과에서 “${name}”을 찾지 못했습니다.`);
  }
  async function report(message, order, status, text) {
    await chrome.runtime.sendMessage({ type: 'ITEM_STATUS', jobId: message.jobId, groupId: message.groupId, itemId: order.id, status, message: text });
  }
  async function runQueue(message) {
    const s = message.selectors || {};
    if (!s.searchInput || !s.resultItems || !s.packSelect || !s.quantityInput || !s.addButton) throw new Error('설정에서 searchInput, resultItems, packSelect, quantityInput, addButton 선택자를 지정하세요.');
    for (const order of message.orders || []) {
      try {
        await report(message, order, 'searching', '상품 검색 중');
        const search = query(s.searchInput);
        setField(search, order.name);
        if (s.searchButton) {
          const button = query(s.searchButton); if (!button) throw new Error('검색 버튼을 찾지 못했습니다.'); button.click();
        } else {
          search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
        }
        const result = await waitForResult(s.resultItems, order.name, Number(s.resultTimeoutMs) || 12000);
        const root = s.resultContainer ? query(s.resultContainer, result) || result : result;
        setField(query(s.packSelect, root) || query(s.packSelect), order.pack);
        setField(query(s.quantityInput, root) || query(s.quantityInput), order.quantity);
        const add = query(s.addButton, root) || query(s.addButton);
        if (!add) throw new Error('장바구니 담기 버튼을 찾지 못했습니다.');
        add.click();
        await sleep(Number(s.afterAddDelayMs) || 700);
        await report(message, order, 'carted', '장바구니 담기 완료');
      } catch (error) {
        await report(message, order, 'failed', error.message || '처리 실패');
      }
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'RUN_VENDOR_QUEUE') return;
    runQueue(message).catch(() => {});
    sendResponse({ ok: true });
  });
})();
