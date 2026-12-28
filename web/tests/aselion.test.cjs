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
      innerHTML: '', textContent: '', classList: { toggle() {}, add() {}, remove() {} },
      setAttribute() {}, querySelectorAll: () => [],
    });
    return elements.get(id);
  };
  const context = vm.createContext({
    console, crypto: { randomUUID },
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    window: { addEventListener() {}, location: { origin: 'https://test.invalid' }, postMessage() {} },
    document: { getElementById: element, querySelectorAll: () => [] },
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
