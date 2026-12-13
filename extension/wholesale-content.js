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

  function visible(el) {
    if (!(el instanceof Element)) return false;
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && el.getClientRects().length > 0;
  }
  function textOf(el) { return String(el?.value || el?.innerText || el?.textContent || '').trim(); }
  function upharmLoginRequired() {
    const path = location.pathname.toLocaleLowerCase('en');
    const pageText = normalize(document.body?.innerText || '');
    if (/login|signin|memberlogin/.test(path)) return true;
    if (/로그인이필요|로그인후이용|로그인후사용|세션이만료|다시로그인/.test(pageText)) return true;
    const password = [...document.querySelectorAll('input[type="password"]')].some(visible);
    return password && /로그인|아이디|비밀번호/.test(document.body?.innerText || '');
  }
  async function ensureUpharmShindeokActive() {
    let active = query('#noton .menuinner.active');
    if (active?.dataset.corpid === 'SD') return { ok: true };
    const shindeok = [...document.querySelectorAll('#noton .menuinner[data-corpid="SD"]')].find(visible);
    if (!shindeok) {
      return { ok: false, error: '현재 선택 도매상이 신덕약품(SD)이 아닙니다. 도매상 탭에서 신덕약품을 선택한 뒤 다시 실행하세요.' };
    }
    shindeok.click();
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline) {
      active = query('#noton .menuinner.active');
      if (active?.dataset.corpid === 'SD') return { ok: true };
      await sleep(150);
    }
    return { ok: false, error: '신덕약품(SD) 탭을 선택했지만 활성 상태가 확인되지 않았습니다. 도매상을 직접 선택하고 다시 실행하세요.' };
  }
  function findWosMenu() {
    const candidates = [...document.querySelectorAll('a,button,[role="tab"],[role="menuitem"],[onclick],li,div,span,strong')]
      .filter(visible)
      .filter(el => {
        const label = normalize(textOf(el) || el.getAttribute('aria-label') || el.title);
        return label === 'wos' || label === 'wos간편주문' || label === 'wossimpleorder';
      })
      .filter(el => ![...el.children].some(child => {
        const label=normalize(textOf(child));
        return label==='wos'||label==='wos간편주문'||label==='wossimpleorder';
      }));
    const unique = [...new Set(candidates.map(el => el.closest('a,button,[role="tab"],[role="menuitem"],[onclick]') || el))];
    return unique.length === 1 ? unique[0] : null;
  }
  async function openUpharmSimpleOrder() {
    if (upharmLoginRequired()) return { ok: false, loginRequired: true, error: '유팜몰 로그인 필요 · 자동 로그인은 실행하지 않았습니다.' };
    if (location.pathname.toLocaleLowerCase('en').includes('/wosn/shop/cust/simpleorder')) return { ok: true };
    const path = location.pathname;
    if (path !== '/' && path !== '') return { ok: false, error: `유팜몰 메인 화면이 아닙니다(${path}). 간편주문 화면 진입을 확인하세요.` };
    const menu = findWosMenu();
    if (!menu) return { ok: false, error: '유팜몰 메인 화면에서 W.O.S 탭/메뉴를 찾지 못했습니다. 화면에서 간편주문 메뉴를 확인하세요.' };
    menu.click();
    return { ok: true, navigating: true };
  }
  function searchControls(root = document) {
    return [...root.querySelectorAll('button,a,input[type="button"],input[type="submit"],[role="button"]')]
      .filter(visible)
      .filter(el => normalize(textOf(el) || el.getAttribute('aria-label') || el.title) === normalize('검색'));
  }
  function textInputs(root = document) {
    return [...root.querySelectorAll('input:not([type]),input[type="text"],input[type="search"]')]
      .filter(el => visible(el) && !el.disabled && !el.readOnly);
  }
  function findUpharmSearchArea() {
    const exactInput = query('#itemName');
    const exactButton = query('#btnSearch');
    if (exactInput || exactButton) {
      return visible(exactInput) && !exactInput.disabled && visible(exactButton) && !exactButton.disabled
        ? { input: exactInput, button: exactButton }
        : null;
    }
    const buttons = searchControls();
    const labels = [...document.querySelectorAll('label,th,td,span,strong,b,div')]
      .filter(el => visible(el) && normalize(el.textContent) === normalize('제조사명'));
    for (const label of labels) {
      let ancestor = label;
      for (let depth = 0; ancestor && depth < 8; depth++, ancestor = ancestor.parentElement) {
        const button = buttons.find(candidate => ancestor.contains(candidate));
        if (!button) continue;
        const inputs = textInputs(ancestor).filter(input => !input.closest('table tbody'));
        if (inputs.length) return { input: inputs[0], button };
      }
    }
    for (const button of buttons) {
      let ancestor = button;
      for (let depth = 0; ancestor && depth < 7; depth++, ancestor = ancestor.parentElement) {
        const inputs = textInputs(ancestor).filter(input => !input.closest('table tbody'));
        if (inputs.length) return { input: inputs[0], button };
      }
    }
    return null;
  }
  function upharmSearchAreaError() {
    const input = query('#itemName'), button = query('#btnSearch');
    if (!input) return '검색 입력칸 #itemName을 찾지 못했습니다. 간편주문 화면을 확인하세요.';
    if (!button) return '검색 버튼 #btnSearch를 찾지 못했습니다. 간편주문 화면을 확인하세요.';
    return '검색 입력칸 #itemName 또는 검색 버튼 #btnSearch가 숨겨져 있거나 비활성 상태입니다. 화면을 확인하세요.';
  }
  function findUpharmTable() {
    const table = query('#list1');
    const tbody = table?.querySelector('tbody');
    if (!table || !tbody || !visible(table)) return null;
    const allRows = [...tbody.querySelectorAll('tr')];
    const rows = allRows.filter(row => {
      const cells = [...row.querySelectorAll(':scope > td')];
      if (cells.length < 9) return false;
      const label = normalize(row.innerText || row.textContent);
      if (label.includes(normalize('검색된 상품이 없습니다')) || label.includes(normalize('상품을 조회하십시오'))) return false;
      return !!textOf(cells[2]);
    });
    const signature = allRows.map(row => `${row.innerText || row.textContent}|${[...row.querySelectorAll('input')].map(input => input.value).join(',')}`).join('\n');
    return { table, tbody, allRows, rows, signature };
  }
  function tableSignature(info) { return info?.signature ?? null; }
  async function waitForUpharmTable(previousSignature, sameQuery, timeoutMs = 14000) {
    const deadline = Date.now() + timeoutMs;
    let lastSignature = '';
    let stablePasses = 0;
    while (Date.now() < deadline) {
      const info = findUpharmTable();
      const signature = tableSignature(info);
      const refreshed = signature !== null && (signature !== previousSignature || sameQuery);
      if (refreshed && signature === lastSignature) stablePasses++;
      else stablePasses = 0;
      if (refreshed && stablePasses >= 2) return info;
      lastSignature = signature;
      await sleep(300);
    }
    return null;
  }
  function packEquivalent(actual, requested) {
    const clean = value => String(value || '').toLocaleLowerCase('ko').replace(/[\s\-_,./()[\]]/g, '');
    const parse = value => {
      const text = clean(value);
      const match = text.match(/^(\d+(?:\.\d+)?)(.*)$/);
      if (!match) return null;
      const suffix = match[2];
      const aliases = {
        '': '', t: 'tablet', 정: 'tablet', 정제: 'tablet', tab: 'tablet', tablet: 'tablet', tablets: 'tablet',
        tb: 'tablet', t병: 'tablet', 정병: 'tablet', 정제병: 'tablet',
        c: 'capsule', 캡: 'capsule', 캡슐: 'capsule', 캡슐제: 'capsule', cap: 'capsule', caps: 'capsule', capsule: 'capsule', capsules: 'capsule',
        cb: 'capsule', c병: 'capsule', 캡슐병: 'capsule', 캡슐제병: 'capsule', b: '', 병: ''
      };
      if (!Object.prototype.hasOwnProperty.call(aliases, suffix)) return null;
      return { count: Number(match[1]), unit: aliases[suffix] };
    };
    const left = parse(actual), right = parse(requested);
    if (!left || !right || left.count !== right.count) return false;
    return !left.unit || !right.unit || left.unit === right.unit;
  }
  function matchingUpharmRows(info, order) {
    const codeIndex = 0, nameIndex = 2, packIndex = 4, stockIndex = 6, quantityIndex = 7;
    const matched = info.rows.filter(row => {
      const cells = [...row.querySelectorAll(':scope > td')];
      if (cells.length < 9) return false;
      const packMatches = packEquivalent(textOf(cells[packIndex]), order.pack)
        || normalize(textOf(cells[packIndex])) === normalize(order.pack);
      if (order.code) return normalize(textOf(cells[codeIndex])) === normalize(order.code) && packMatches;
      return normalize(textOf(cells[nameIndex])) === normalize(order.name) && packMatches;
    });
    const inStock = matched.filter(row => {
      const text = textOf(row.querySelector(':scope > td:nth-child(7)')).replace(/,/g, '').trim();
      return /^\d+(?:\.\d+)?$/.test(text) && Number(text) > 0;
    });
    const stocked = inStock.filter(row => {
      const cells = [...row.querySelectorAll(':scope > td')];
      return !row.matches('.disabled,.disable,[disabled],[aria-disabled="true"]')
        && !/disabled|sold.?out|unavailable/i.test(String(row.className || ''))
        && !cells[7].querySelector('input:disabled')
        && !cells[8].querySelector('button:disabled');
    });
    return { matched, inStock, stocked, nameIndex, packIndex, codeIndex, stockIndex, quantityIndex };
  }
  function upharmRowCartButton(row) {
    const button = row.querySelector(':scope > td:nth-child(9) button');
    if (!button) return null;
    const cartImage = [...button.querySelectorAll('img')].some(image => /cart\.png/i.test(image.getAttribute('src') || ''));
    return cartImage ? button : null;
  }
  function countCartItems() {
    const value = textOf(query('#totalItemCnt'));
    const number = value.replace(/,/g, '').match(/\d+/);
    return number ? Number(number[0]) : null;
  }
  function cartSignature() {
    const cart = query('#cartList');
    if (!cart) return null;
    const values = [...cart.querySelectorAll('input,select')].map(el => el.value).join('|');
    return `${cart.innerText || cart.textContent}|${values}|${cart.children.length}`;
  }
  function observeCartBeforeAdd() {
    const cart = query('#cartList'), count = query('#totalItemCnt');
    let changed = false;
    const observer = new MutationObserver(() => { changed = true; });
    for (const target of [cart, count].filter(Boolean)) observer.observe(target, { subtree: true, childList: true, characterData: true, attributes: true });
    return { observer, get changed() { return changed; }, count: countCartItems(), signature: cartSignature() };
  }
  async function waitForCartUpdate(before, timeoutMs = 5000) {
    const deadline = Date.now() + timeoutMs;
    try {
      while (Date.now() < deadline) {
        const count = countCartItems(), signature = cartSignature();
        if (before.changed || (count !== null && before.count !== null && count > before.count) || (signature !== null && signature !== before.signature)) return true;
        await sleep(150);
      }
      return false;
    } finally { before.observer.disconnect(); }
  }
  async function upharmReportAll(message, orders, status, text) {
    for (const order of orders) await report(message, order, status, text);
  }
  async function runUpharmQueue(message) {
    const orders = message.orders || [];
    if (upharmLoginRequired()) {
      await upharmReportAll(message, orders, 'login_required', '유팜몰 로그인 필요');
      return;
    }
    if (!location.pathname.toLocaleLowerCase('en').includes('/wosn/shop/cust/simpleorder')) {
      await upharmReportAll(message, orders, 'manual_review', '유팜몰 간편주문 화면이 아닙니다. 수동 확인 필요');
      return;
    }
    const vendor = await ensureUpharmShindeokActive();
    if (!vendor.ok) {
      await upharmReportAll(message, orders, 'manual_review', vendor.error);
      return;
    }
    const area = findUpharmSearchArea();
    if (!area) {
      await upharmReportAll(message, orders, 'manual_review', upharmSearchAreaError());
      return;
    }
    let previousQuery = '';
    for (let index = 0; index < orders.length; index++) {
      const order = orders[index];
      try {
        if (upharmLoginRequired()) {
          await upharmReportAll(message, orders.slice(index), 'login_required', '유팜몰 로그인 필요');
          break;
        }
        await report(message, order, 'searching', '유팜몰 상품 검색 중');
        const sameQuery = normalize(textOf(area.input)) === normalize(order.name) && previousQuery === normalize(order.name);
        const before = tableSignature(findUpharmTable());
        setField(area.input, order.name);
        area.button.click();
        const info = await waitForUpharmTable(before, sameQuery);
        if (!info) {
          await report(message, order, 'manual_review', '#list1 tbody를 찾지 못했거나 검색 후 tr 결과가 갱신되지 않았습니다. 화면을 확인하고 수동 확인 필요');
          previousQuery = normalize(order.name);
          continue;
        }
        const candidates = matchingUpharmRows(info, order);
        if (candidates.stocked.length !== 1) {
          const productRows = info.rows;
          const key = order.code ? '보험코드·규격' : '상품명·규격';
          const note = candidates.stocked.length > 1
            ? `${key} 일치 및 재고 있는 후보가 ${candidates.stocked.length}개입니다. 임의로 담지 않고 수동 확인 필요`
            : candidates.matched.length > 0
              ? `${key} 일치 품목이 있으나 재고 0 또는 비활성 행입니다. 수동 확인 필요`
              : productRows.length === 0
                ? '검색 결과가 0건입니다. 약품명 검색어와 유팜몰 검색 상태를 확인하세요.'
                : `검색 결과 ${productRows.length}건에서 ${key} 일치 품목을 찾지 못했습니다. 수동 확인 필요`;
          await report(message, order, 'manual_review', note);
          previousQuery = normalize(order.name);
          continue;
        }
        const row = candidates.stocked[0];
        const quantityInput = [...row.querySelectorAll(':scope > td:nth-child(8) input:not([type="hidden"])')].find(visible);
        const cart = upharmRowCartButton(row);
        if (!quantityInput || quantityInput.disabled || !cart) {
          await report(message, order, 'manual_review', '수량 입력칸 또는 행별 장바구니 아이콘을 특정하지 못했습니다. 수동 확인 필요');
          previousQuery = normalize(order.name);
          continue;
        }
        setField(quantityInput, order.quantity);
        const cartBefore = observeCartBeforeAdd();
        cart.click();
        const added = await waitForCartUpdate(cartBefore);
        if (!added) {
          await report(message, order, 'manual_review', '행별 장바구니 버튼을 눌렀지만 #totalItemCnt 증가 또는 #cartList 갱신을 확인하지 못했습니다. 장바구니를 확인하세요.');
          previousQuery = normalize(order.name);
          continue;
        }
        await report(message, order, 'carted', '장바구니 반영을 확인했습니다. 주문하기는 누르지 않았습니다.');
        previousQuery = normalize(order.name);
      } catch (error) {
        await report(message, order, 'manual_review', `${error.message || '유팜몰 처리 중 오류'} · 수동 확인 필요`);
        previousQuery = normalize(order.name);
      }
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'OPEN_UPHARM_SIMPLE_ORDER') {
      openUpharmSimpleOrder().then(sendResponse).catch(error => sendResponse({ ok: false, error: error.message || 'W.O.S 메뉴 진입 실패' }));
      return true;
    }
    if (message?.type !== 'RUN_VENDOR_QUEUE') return;
    const runner = message.adapter === 'upharm-wos' ? runUpharmQueue : runQueue;
    runner(message).catch(error => console.error('거래처 주문 처리 실패', error));
    sendResponse({ ok: true });
  });
})();
