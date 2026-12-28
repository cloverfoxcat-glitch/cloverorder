const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { randomUUID } = require('node:crypto');
const vm = require('node:vm');
const { test } = require('node:test');

function app() {
  const storage = new Map(), elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, {
      value: '', dataset: {}, options: [], innerHTML: '', textContent: '', classList: { toggle() {}, add() {}, remove() {} },
      setAttribute() {}, querySelectorAll: () => [], close() {},
    });
    return elements.get(id);
  };
  const context = vm.createContext({
    console, crypto: { randomUUID },
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    window: { addEventListener() {}, location: { origin: 'https://test.invalid' }, postMessage() {} },
    document: { getElementById: element, querySelectorAll: () => [], querySelector: () => null },
    setTimeout: () => 1, clearTimeout() {}, requestAnimationFrame: () => 1, cancelAnimationFrame() {},
  });
  const source = readFileSync(resolve(__dirname, '../app.js'), 'utf8');
  vm.runInContext(source.replace(/^void initializeApp\(\);$/m, ''), context);
  const run = code => vm.runInContext(code, context);
  const json = code => JSON.parse(run(`JSON.stringify(${code})`));
  run(`
    saveMaster=()=>{}; persistUnitPrices=()=>{};
    state.master=[normalizeProduct({id:'aselion',name:'아셀리온캡슐 100mg',code:'693902650',packs:['100C','30C','300C'],supplier:'신덕'})];
    state.orders=['30C','300C'].map((pack,index)=>({id:'order-'+index,productId:'aselion',code:'693902650',name:'아셀리온캡슐 100mg',pack,customPack:pack,quantity:1,supplier:'신덕',orderType:'manual',status:'확정',workDate:todayLocal(),updatedAt:new Date().toISOString()}));
  `);
  return { context, run, json, element, storage };
}

test('반복 마스터 보정 후에도 30C/300C 두 주문의 규격·수량·약가를 유지', () => {
  const { run, json } = app();
  run('repairAselionCatalog(); repairAselionCatalog();');
  assert.deepEqual(json('state.orders.map(o=>[o.id,o.pack,o.customPack,o.quantity,orderPrice(o).price])'), [
    ['order-0', '30C', '30C', 1, 5370], ['order-1', '300C', '300C', 1, 53700],
  ]);
  assert.deepEqual(json('summarizeOrderPrices(state.orders)'), { total: 59070, unknown: 0 });
  assert.equal(run('orderMatchesProduct(...state.orders)'), false);
});

test('저장된 약가는 보정·동기화로 덮어쓰지 않고 규격별로 보존', () => {
  const { run, json } = app();
  run(`state.unitPrices=normalizeUnitPrices({'０６９３９０２６５０|３０Ｃ':{price:5400,date:'2026-12-01',source:'수동'},'693902650|300C':{price:53700,date:'2026-12-01',source:'신덕'}}); repairAselionCatalog();`);
  assert.deepEqual(json('state.orders.map(o=>orderPrice(o).price)'), [5400, 53700]);
  run(`delete state.unitPrices['693902650|30C'];`);
  assert.equal(run("unitPriceFor('693902650','30C')"), null);
});

test('다른 포장과 앞부분이 같아도 그 약가를 대신 사용하지 않음', () => {
  const { run } = app();
  run("state.unitPrices={'693902650|30C*10':{price:53700,date:'2026-12-01',source:'신덕'}};");
  assert.equal(run("unitPriceFor('693902650','30C')"), null);
  assert.equal(run("unitPriceFor('693902650','30C*10').price"), 53700);
});

test('같은 약품 재확인·마스터 규격 순서 변경에도 선택한 30C 유지', () => {
  const { run, element } = app();
  element('quick-order-name').dataset.productId = 'aselion';
  element('quick-order-pack').value = '30C';
  element('quick-order-supplier').value = '신덕';
  run("state.master[0].packs=['300C','30C'];applyQuickOrderProduct(state.master[0]);");
  assert.equal(element('quick-order-pack').value, '30C');
  assert.equal(element('quick-order-supplier').value, '신덕');
  assert.match(element('quick-order-pack-options').innerHTML, /data-quick-pack="30C" aria-pressed="true"/);
});

test('직접 추가부터 outbox·캐시 재로딩까지 동일 코드 30C/300C를 별도 저장', () => {
  const { run, json, element, storage } = app();
  run("state.orders=[];state.master[0].packs=['300C','30C'];repairAselionCatalog();resetQuickOrderDialog=()=>{};");
  element('quick-order-name').value = '아셀리온캡슐 100mg';
  element('quick-order-name').dataset.productId = 'aselion';
  element('quick-order-code').value = '693902650';
  element('quick-order-quantity').value = '1';
  element('quick-order-supplier').value = '신덕';
  for (const pack of ['３０Ｃ', '300C']) {
    element('quick-order-pack').value = pack;
    run('addQuickOrder({preventDefault(){}});');
  }
  assert.deepEqual(json('state.orders.map(o=>[o.pack,o.quantity,orderPrice(o).price]).sort()'), [['300C', 1, 53700], ['30C', 1, 5370]]);
  const outbox = JSON.parse(storage.get('cloverorder.orders.outbox.v1:clover'));
  assert.deepEqual(outbox.pending.map(row => row.order.pack).sort(), ['300C', '30C']);
  storage.set('cloverorder.orders.cache.v1:clover', JSON.stringify(outbox.pending.map(row => row.order)));
  run('state.orders=loadLocalOrders(state.syncConfig.roomKey,new Set());repairAselionCatalog();');
  assert.deepEqual(json('state.orders.map(o=>[o.pack,orderPrice(o).price]).sort()'), [['300C', 53700], ['30C', 5370]]);
});

test('미지정 규격을 300C나 마스터 첫 규격으로 추정하지 않음', () => {
  const { run } = app();
  run("state.orders[0].pack='';state.orders[0].customPack='';repairAselionCatalog();");
  assert.equal(run('state.orders[0].pack'), '');
  assert.equal(run('orderCanEnterCart(state.orders[0])'), false);
});

test('완료 주문은 규격·완료 상태·수량을 그대로 유지', () => {
  const { run, json } = app();
  run("state.orders[0].cartedAt=todayLocal();state.orders[0].status='장바구니 담기 완료';");
  const before = json('state.orders[0]');
  run('repairAselionCatalog();');
  assert.deepEqual(json('state.orders[0]'), before);
});

test('보험코드 정규화는 전각·선행 0을 통일하고 코드가 다른 동명 품목은 합치지 않음', () => {
  const { run } = app();
  assert.equal(run("resolveProductMatch({code:'０６９３９０２６５０',name:'다른 표기'}).product.id"), 'aselion');
  assert.equal(run("resolveProductMatch({code:'693902651',name:'아셀리온캡슐 100mg'}).product"), null);
  assert.equal(run("orderMatchesProduct(state.orders[0],{...state.orders[0],code:'693902651'})"), false);
  assert.equal(run("orderMatchesProduct(state.orders[0],{...state.orders[0],code:'０６９３９０２６５０',pack:'３０Ｃ'})"), true);
  run("state.orders[0].code='693902651';repairAselionCatalog();");
  assert.equal(run('state.orders[0].code'), '693902651');
});

test('Supabase 직렬화·재수신도 규격별 주문을 유지', () => {
  const { run, json } = app();
  run('repairAselionCatalog();state.orders=state.orders.map(o=>remoteOrder(orderToRow(o)));');
  assert.deepEqual(json('state.orders.map(o=>[o.pack,o.quantity,orderPrice(o).price])'), [['30C', 1, 5370], ['300C', 1, 53700]]);
});

test('선택한 규격 저장 후 도착한 오래된 300C 응답은 30C를 덮어쓰지 않음', () => {
  const { run } = app();
  run(`
    repairAselionCatalog();saveOrders(['order-0']);
    const staleRow={...orderToRow(state.orders[0]),unit:'300C',updated_at:new Date(Date.parse(state.orders[0].updatedAt)-1000).toISOString()};
    mergeOrderRows([staleRow]);
  `);
  assert.equal(run("state.orders.find(o=>o.id==='order-0').pack"), '30C');
  run('replaceOrderRows([staleRow],Date.now()+1000);');
  assert.equal(run("state.orders.find(o=>o.id==='order-0').pack"), '30C');
  assert.equal(run("orderPrice(state.orders.find(o=>o.id==='order-0')).price"), 5370);
});

test('확장 전송 payload와 저장 매칭도 30C/300C별로 분리', async () => {
  const { run, json } = app();
  run(`
    repairAselionCatalog();
    for(const o of state.orders)state.supplierMatchMappings[supplierMatchKey(o.supplier,o.code,o.pack)]={supplier:o.supplier,code:o.code,pack:o.pack,vendorPack:o.pack,vendorName:o.name};
    ensureExtensionConnection=async()=>true;markCartRequests=()=>{};beginCartProgress=()=>{};
    window.postMessage=payload=>globalThis.sentPayload=payload;
  `);
  await run('sendCartOrders(state.orders)');
  assert.deepEqual(json('sentPayload.orders.map(o=>[o.id,o.pack,o.quantity,o.manualMapping.vendorPack])'), [
    ['order-0', '30C', 1, '30C'], ['order-1', '300C', 1, '300C'],
  ]);
  assert.deepEqual(json('state.orders.map(o=>o.pack)'), ['30C', '300C']);
});

test('전송 시 stale productId보다 주문 보험코드가 우선', async () => {
  const { run, json } = app();
  run(`
    state.orders[0].code='693902651';
    ensureExtensionConnection=async()=>true;markCartRequests=()=>{};beginCartProgress=()=>{};
    window.postMessage=payload=>globalThis.sentPayload=payload;
  `);
  await run('sendCartOrders([state.orders[0]])');
  assert.equal(json('sentPayload.orders[0].code'), '693902651');
  assert.deepEqual(json('sentPayload.orders[0].aliases'), []);
});

test('신덕 대기 표시·하단 숫자와 대기 삭제/완료 삭제의 대상 유지', () => {
  const { run, element, json } = app();
  run('repairAselionCatalog();renderVendorCartGroups(state.orders);updateBottomBar();');
  const html = element('vendor-cart-groups').innerHTML;
  assert.match(html, />30C<[^]*?보험 약가 ₩5,370/);
  assert.match(html, />300C<[^]*?보험 약가 ₩53,700/);
  assert.equal(element('cart-order-count').textContent, '2');
  run(`
    state.orders.push({...state.orders[0],id:'completed',cartedAt:todayLocal(),status:'장바구니 담기 완료'});
    state.orders.push({...state.orders[0],id:'other-supplier',supplier:'지오팜'});
    deleteOrdersByIds=orders=>globalThis.deletedIds=orders.map(o=>o.id);
    clearVendorOrders('신덕','pending');
  `);
  assert.deepEqual(json('deletedIds'), ['order-0', 'order-1']);
  run("clearVendorOrders('신덕','completed');updateBottomBar();");
  assert.deepEqual(json('deletedIds'), ['completed']);
  assert.equal(element('cart-order-count').textContent, '4');
});

test('네 거래처 검색 0건은 전체 품절로 바꾸지 않고 대기 목록에 유지', () => {
  const { run, json } = app();
  run(`
    state.orders=[state.orders[0]];
    sendCartOrders=orders=>markCartRequests(orders);
    markCartRequests(state.orders);
    for(const supplier of FALLBACK_SUPPLIERS)extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:'CLOVERORDER_ITEM_STATUS',orderId:'order-0',supplier,status:'failed',message:'실패사유: 검색0건',failureKind:'search_empty',stockConfirmed:false,retryable:true}});
  `);
  assert.equal(run('state.orders[0].status'), '거래처 확인 필요');
  assert.equal(run('isGloballyOutOfStock(state.orders[0])'), false);
  assert.equal(run('readyCartOrders().length'), 1);
  assert.equal(json('state.orders[0].attemptedSuppliers').length, 4);
});

test('타임아웃·토큰·로그인 오류는 전체 품절과 분리', () => {
  for (const [failureKind,message] of [['timeout','iframe 로딩 시간 초과'],['token_error','로그인 토큰이 만료되었습니다'],['login_required','로그인이 필요합니다.']]) {
    const { run, context } = app();
    context.failureData={failureKind,message};
    run(`state.orders=[state.orders[0]];markCartRequests(state.orders);extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:'CLOVERORDER_ITEM_STATUS',orderId:'order-0',supplier:'신덕',status:'manual_review',...failureData,stockConfirmed:false,retryable:true}});`);
    assert.equal(run('state.orders[0].status'), '거래처 확인 필요');
    assert.equal(run('isGloballyOutOfStock(state.orders[0])'), false);
  }
});

test('네 거래처 모두 정확 행에서 재고 부족이 확인된 경우에만 전체 품절', () => {
  const { run } = app();
  run(`
    state.orders=[state.orders[0]];sendCartOrders=orders=>markCartRequests(orders);markCartRequests(state.orders);
    for(const supplier of FALLBACK_SUPPLIERS)extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:'CLOVERORDER_ITEM_STATUS',orderId:'order-0',supplier,status:'failed',message:'실패사유: 재고0품절 · 재고 0',failureKind:'out_of_stock',stockConfirmed:true,stockAvailable:0,retryable:true}});
  `);
  assert.equal(run('state.orders[0].status'), '전 도매처 품절');
  assert.equal(run('allSuppliersStockConfirmed(state.orders[0])'), true);
});

test('재고 확정 기록 없는 이전 확장 메시지만으로 전체 품절 처리하지 않음', () => {
  const { run } = app();
  run(`state.orders=[state.orders[0]];state.orders[0].attemptedSuppliers=[...FALLBACK_SUPPLIERS];state.orders[0].supplier='백제약품';markCartRequests(state.orders);extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:'CLOVERORDER_ITEM_STATUS',orderId:'order-0',supplier:'백제약품',status:'failed',message:'재고0품절',retryable:true}});`);
  assert.equal(run('state.orders[0].status'), '거래처 확인 필요');
});
