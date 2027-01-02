const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');
const { readAppSource } = require('../scripts/app-source.cjs');

function financeApp(initial = []) {
  const storage = new Map(initial), nodes = new Map();
  const element = id => {
    if (!nodes.has(id)) nodes.set(id, { style: {}, dataset: {}, innerHTML: '', value: '', classList: { toggle() {}, add() {}, remove() {} },
      querySelectorAll: () => [], querySelector: () => null, setAttribute() {}, addEventListener() {}, close() {} });
    return nodes.get(id);
  };
  const context = vm.createContext({ console, crypto: { randomUUID },
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    window: { addEventListener() {}, location: { origin: 'https://test.invalid' }, postMessage() {} },
    document: { getElementById: element, querySelectorAll: () => [], querySelector: () => null },
    setTimeout: () => 1, clearTimeout() {}, requestAnimationFrame: () => 1, cancelAnimationFrame() {} });
  vm.runInContext(readAppSource().replace(/^void initializeApp\(\);$/m, ''), context);
  const run = code => vm.runInContext(code, context), json = code => JSON.parse(run(`JSON.stringify(${code})`));
  run(`state.master=[];state.orders=[];state.monthOrders=[];`);
  return { run, json, element, storage };
}

test('늦은 원격 대기 행이 서버 반영 완료된 주문을 대기로 되돌려 2차 payload에 세 번째 항목을 포함시키는지',async()=>{
 const {run,json}=financeApp();
 run(`globalThis.sent=[];window.postMessage=p=>{if(p.type==='CLOVERORDER_APPROVED_MANUAL_ORDERS')sent.push(p)};ensureExtensionConnection=async()=>true;recoverStoppedCartOrders=async()=>{};reconcileSelectedUnconfirmedCarts=async()=>({recovered:0});state.extensionEvidenceProtocol=1;state.extensionCommonComparisonProtocol=1;globalThis.make=id=>({id,name:'검증 '+id,code:'12345678'+id.charCodeAt(0)%10,pack:'30T',quantity:1,supplier:'신덕',workDate:todayLocal(),status:'확정',orderType:'manual',lastAddedAt:Date.now()-60000});state.orders=['A','B'].map(make);globalThis.oldA=orderToRow(state.orders[0]);oldA.updated_at='2027-01-02T08:50:00Z';state.orders.forEach(o=>{o.status='장바구니 담기 완료';o.cartedAt=todayLocal();o.cartedSupplier='신덕';o.syncServerUpdatedAt='2027-01-02T08:51:00Z';});state.orders=[make('C'),make('D'),...state.orders];mergeOrderRows([oldA]);`);
 assert.equal(run("!!state.orders.find(o=>o.id==='A').cartedAt"),true);
 await run('sendCartOrders(readyCartOrders())');
 assert.deepEqual(json('sent[0].orders.map(o=>o.id)'),['C','D']);
});

test('서버 버전: 전체 스냅샷도 과거 응답으로 완료를 되돌리지 않고 최신 변경·삭제는 수용',()=>{
 const {run}=financeApp();run(`state.orders=[{id:'A',name:'검증 A',code:'123456789',pack:'30T',quantity:1,supplier:'신덕',workDate:todayLocal(),status:'장바구니 담기 완료',cartedAt:todayLocal(),syncServerUpdatedAt:'2027-01-02T08:51:00Z'}];globalThis.row=orderToRow(state.orders[0]);row.status='확정';row.updated_at='2027-01-02T08:50:00Z';replaceOrderRows([row],Date.now()+1000);`);
 assert.equal(run('!!state.orders[0].cartedAt'),true);
 run(`row.updated_at='2027-01-02T08:52:00Z';mergeOrderRows([row]);`);assert.equal(run('!!state.orders[0].cartedAt'),false);
 run(`row.deleted_at=new Date().toISOString();mergeOrderRows([row]);`);assert.equal(run('state.orders.length'),0);
});
test('서버 버전: 로컬 시각·버전 없는 구버전 행으로 임의 차단하지 않음',()=>{
 const {run}=financeApp();assert.equal(run(`isOlderServerOrderRow({updated_at:'2027-01-02T08:50:00Z'},{updatedAt:'2099-01-01T00:00:00Z'})`),false);
 assert.equal(run(`isOlderServerOrderRow({}, {syncServerUpdatedAt:'2027-01-02T08:51:00Z'})`),false);
 assert.equal(run(`isOlderServerOrderRow({updated_at:'2027-01-02T08:51:00Z'},{syncServerUpdatedAt:'2027-01-02T08:51:00Z'})`),false);
});

test('A/B 완료→삭제→C/D: stale 배열·늦은 콜백·원격 캐시가 새 payload/완료/신규 내역에 재등장하지 않음',async()=>{
 const {run,json}=financeApp();
 run(`globalThis.sent=[];window.postMessage=p=>{if(p.type==='CLOVERORDER_APPROVED_MANUAL_ORDERS')sent.push(p)};ensureExtensionConnection=async()=>true;recoverStoppedCartOrders=async()=>{};reconcileSelectedUnconfirmedCarts=async()=>({recovered:0});state.extensionEvidenceProtocol=1;state.extensionCommonComparisonProtocol=1;
 globalThis.make=(id)=>({id,name:'검증 '+id,code:'12345678'+id.charCodeAt(0)%10,pack:'100T',quantity:1,supplier:'신덕',workDate:todayLocal(),status:'확정',orderType:'manual'});
 state.orders=['A','B'].map(make);globalThis.first=[...state.orders];
 globalThis.done=o=>extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:'CLOVERORDER_ITEM_STATUS',orderId:o.id,supplier:'신덕',status:'carted',cartConfirmed:true,code:o.code,pack:o.pack,quantity:1,cartProof:{kind:'quantity_delta',code:o.code,pack:o.pack,quantity:1}}});`);
 await run('sendCartOrders(state.orders)');run('first.forEach(done);globalThis.oldRows=first.map(orderToRow);globalThis.oldHistory=JSON.parse(JSON.stringify(state.cartHistory));');
 assert.equal(run('state.orders.filter(o=>o.cartedAt).length'),2);
 run(`deleteOrdersByIds(first,'검증',{confirmDeletion:false,refresh:false,notify:false});first.forEach(done);mergeOrderRows(oldRows);mergeCartHistory(oldHistory);state.orders=['C','D'].map(make);`);
 await run('sendCartOrders([...first,...state.orders])');
 assert.deepEqual(json('sent[1].orders.map(o=>o.id)'),['C','D']);
 run('state.orders.forEach(done);first.forEach(done);mergeOrderRows(oldRows);mergeCartHistory(oldHistory);');
 assert.deepEqual(json('state.orders.map(o=>o.id)'),['C','D']);
 assert.equal(run('state.orders.filter(o=>o.cartedAt).length'),2);
 assert.equal(run('state.cartHistory.length'),4);
 assert.deepEqual(json('state.cartHistory.filter(r=>r.medicineName===first[0].name||r.medicineName===first[1].name).map(r=>r.timestamp).sort()'),json('oldHistory.map(r=>r.timestamp).sort()'));
});

