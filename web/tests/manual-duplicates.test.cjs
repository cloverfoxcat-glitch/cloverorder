const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');
const { readAppSource } = require('../scripts/app-source.cjs');

function financeApp(initial = []) {
  const storage = new Map(initial), nodes = new Map();
  const element = id => {
    if (!nodes.has(id)) nodes.set(id, { style: {}, dataset: {}, innerHTML: '', value: '', classList: { toggle() {}, add() {}, remove() {} },
      querySelectorAll: () => [], querySelector: () => null, setAttribute() {}, addEventListener() {}, close() { this.open = false; }, showModal() { this.open = true; } });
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

function fixture() {
 const app=financeApp();
 app.run(`state.master=[normalizeProduct({id:'m',name:'검증정 10mg',code:'123456789',packs:['60T'],supplier:'신덕'})];
 saveMaster=()=>{};refreshOrders=()=>{};revealScannedOrder=()=>{};
 globalThis.notices=[];toast=text=>notices.push(text);
 globalThis.item=(id,extra={})=>({id,productId:'m',name:'검증정 10mg',code:'123456789',pack:'60T',quantity:1,supplier:'신덕',status:'확정',sourceDevice:'test',workDate:todayLocal(),...extra});`);
 return app;
}
test('직접 추가: 대기 1 + 신규 1은 확인 후 같은 카드 수량 2, 기존 거래처 유지',()=>{
 const {run,json,element}=fixture();
 run(`state.orders=[item('wait',{supplier:'지오팜',supplierManuallySelected:true})];queueIncomingOrders([item('new')]);`);
 assert.equal(element('duplicate-order-dialog').open,true);
 assert.equal(run('state.orders.length'),1);
 assert.equal(run('state.duplicatePending.existingId'),'wait');
 run('resolveIncomingDuplicate(true)');
 assert.deepEqual(json('state.orders.map(o=>[o.id,o.quantity,o.supplier])'),[['wait',2,'지오팜']]);
 assert.equal(run('state.orders[0].retryQuantity'),undefined);
 assert.equal(run('state.duplicateQueue.length'),0);
 assert.equal(run('state.duplicatePending'),null);
 assert.equal(element('duplicate-order-dialog').open,false);
});
test('직접 추가: 완료에만 1개 있으면 안내만 표시, 신규 대기 수량은 입력한 1개',()=>{
 const {run,json,element}=fixture();
 run(`state.orders=[item('done',{cartedAt:todayLocal(),status:'장바구니 담기 완료'})];globalThis.before=JSON.stringify(state.orders[0]);queueIncomingOrders([item('new')]);`);
 assert.equal(run('state.duplicatePending'),null);assert.notEqual(element('duplicate-order-dialog').open,true);
 assert.equal(run(`JSON.stringify(state.orders.find(o=>o.id==='done'))===before`),true);
 assert.deepEqual(json('state.orders.filter(isPendingOrder).map(o=>[o.id,o.quantity,o.duplicateWarning,o.duplicateOf])'),[['new',1,true,'done']]);
 assert.match(run('notices.at(-1)'),/오늘 이미 담김.*신규 1개/);
});
test('직접 추가: 오늘 이미 담김 배지가 있는 대기도 항상 확인하고 한 카드에 2개 합산',()=>{
 const {run,json}=fixture();
 run(`state.orders=[item('wait',{duplicateWarning:true,duplicateOf:'done'})];queueIncomingOrders([item('new')]);`);
 assert.equal(run('state.duplicatePending.existingId'),'wait');run('resolveIncomingDuplicate(true)');
 assert.deepEqual(json('state.orders.map(o=>[o.id,o.quantity,o.duplicateWarning])'),[['wait',2,true]]);
});
test('직접 추가: 완료 후 2회·3회 연속 추가도 방금 생성한 대기만 감지',()=>{
 const {run,json}=fixture();
 run(`state.orders=[item('done',{cartedAt:todayLocal(),status:'장바구니 담기 완료'})];queueIncomingOrders([item('a'),item('b'),item('c')]);`);
 assert.equal(run('state.duplicatePending.existingId'),'a');run('resolveIncomingDuplicate(true)');
 assert.equal(run('state.duplicatePending.existingId'),'a');run('resolveIncomingDuplicate(true)');
 assert.deepEqual(json('state.orders.map(o=>[o.id,o.quantity,isPendingOrder(o)])'),[['a',3,true],['done',1,false]]);
});
test('직접 추가: 별도 추가는 신규 수량으로 별도 행, 완료 없는 대기는 오늘 이미 담김으로 오표시하지 않음',()=>{
 const {run,json}=fixture();run(`state.orders=[item('wait')];queueIncomingOrders([item('new',{quantity:3})]);resolveIncomingDuplicate(false);`);
 assert.deepEqual(json('state.orders.map(o=>[o.id,o.quantity,!!o.duplicateWarning])'),[['new',3,false],['wait',1,false]]);
});
test('직접 추가: 다른 코드·규격·용기·GTIN은 합산하지 않음',()=>{
 for(const extra of [{code:'123456788'},{pack:'30T'},{packType:'PTP'},{gtin14:'01234567890123'}]) {
  const {run}=fixture();run(`state.orders=[item('wait')];queueIncomingOrders([item('new',${JSON.stringify(extra)})]);`);
  assert.equal(run('state.duplicatePending'),null,JSON.stringify(extra));assert.equal(run('state.orders.length'),2);
 }
});
test('직접 추가: 기존 규격별 용기 설정이 다른 품목은 합산하지 않음',()=>{
 const {run}=fixture();run(`state.master.push(normalizeProduct({...state.master[0],id:'b',packSettings:{'60T':{defaultContainer:'bottle'}}}));state.orders=[item('wait')];queueIncomingOrders([item('new',{productId:'b'})]);`);
 assert.equal(run('state.duplicatePending'),null);assert.equal(run('state.orders.length'),2);
});
test('직접 추가: 이전 날짜의 미완료 대기도 합산 대상으로 감지',()=>{
 const {run}=fixture();run(`state.orders=[item('wait',{workDate:'2020-01-01'})];queueIncomingOrders([item('new')]);`);
 assert.equal(run('state.duplicatePending.existingId'),'wait');run('resolveIncomingDuplicate(true)');assert.equal(run('state.orders[0].quantity'),2);
});
test('직접 추가: 확인창 중 기존 카드 완료 시 완료 수량 재사용 없이 신규 1개만 추가',()=>{
 const {run,json}=fixture();run(`state.orders=[item('wait')];queueIncomingOrders([item('new')]);state.orders[0].cartedAt=todayLocal();state.orders[0].status='장바구니 담기 완료';resolveIncomingDuplicate(true);`);
 assert.deepEqual(json('state.orders.map(o=>[o.id,o.quantity,isPendingOrder(o)])'),[['new',1,true],['wait',1,false]]);
});
test('직접 추가: 이전 누적/재시도 카드의 완료분은 새 대기 합산에서 제외',()=>{
 const {run}=fixture();run(`state.orders=[item('wait',{quantity:5,retryQuantity:1,pendingDuplicateMerge:true})];queueIncomingOrders([item('new')]);resolveIncomingDuplicate(true);`);
 assert.equal(run('state.orders.length'),1);assert.equal(run('state.orders[0].quantity'),2);assert.equal(run('state.orders[0].retryQuantity'),undefined);
});
test('직접 추가: 담기 진행 중 합산과 999 초과는 상태를 변경하지 않음',()=>{
 const {run}=fixture();run(`state.orders=[item('wait')];queueIncomingOrders([item('new')]);preparingCartOrders.add('wait');resolveIncomingDuplicate(true);`);
 assert.equal(run('state.orders[0].quantity'),1);assert.equal(run('state.duplicatePending.existingId'),'wait');
 run(`preparingCartOrders.clear();state.orders[0].quantity=999;resolveIncomingDuplicate(true);`);assert.equal(run('state.orders[0].quantity'),999);
});
test('직접 추가: 저장 실패 시 기존 대기 수량 복구 및 입력 큐 유지',()=>{
 const {run}=fixture();run(`state.orders=[item('wait')];queueIncomingOrders([item('new')]);saveOrders=()=>{state.orderOutboxWriteFailed=true};resolveIncomingDuplicate(true);`);
 assert.equal(run('state.orders[0].quantity'),1);assert.equal(run('state.orders.length'),1);assert.equal(run('state.duplicateQueue.length'),1);
});

test('중복 확인 닫기: 입력 1건만 취소하고 뒤의 다른 함량은 즉시 처리·저장',()=>{
 const {run,json,storage}=fixture();run(`state.orders=[item('wait')];queueIncomingOrders([item('cancel'),item('other',{name:'검증정 20mg',code:'123456788'})]);cancelIncomingDuplicate();`);
 assert.equal(run('state.duplicatePending'),null);assert.equal(run('state.duplicateQueue.length'),0);
 assert.deepEqual(json('state.orders.map(o=>[o.id,o.quantity])'),[['other',1],['wait',1]]);
 assert.equal(run('loadIncomingOrderQueue(state.syncConfig.roomKey).length'),0);
 assert.equal(run(`loadPendingOrderUpserts(state.syncConfig.roomKey).some(r=>r.order.id==='cancel')`),false);
});
test('중복 확인 닫기: 다음 중복 결정을 열어도 취소 입력만 제거하고 기존 수량 유지',()=>{
 const {run,element}=fixture();run(`state.orders=[item('wait')];queueIncomingOrders([item('a'),item('b')]);cancelIncomingDuplicate();`);
 assert.equal(run('state.duplicatePending.order.id'),'b');assert.equal(element('duplicate-order-dialog').open,true);
 run('resolveIncomingDuplicate(true)');assert.equal(run('state.orders[0].quantity'),2);assert.equal(run('state.orders.length'),1);
});
test('이전 닫힌 확인창 잠금은 입력을 잃지 않고 다시 확인하도록 복구',()=>{
 const {run,element}=fixture();run(`state.orders=[item('wait')];queueIncomingOrders([item('a')]);`);element('duplicate-order-dialog').open=false;
 run(`queueIncomingOrders([item('b',{code:'123456788',name:'검증정 20mg'})]);`);
 assert.equal(element('duplicate-order-dialog').open,true);assert.equal(run('state.duplicatePending.order.id'),'a');
 run('resolveIncomingDuplicate(true)');assert.equal(run(`state.orders.find(o=>o.id==='wait').quantity`),2);assert.equal(run(`state.orders.find(o=>o.id==='b').quantity`),1);
});
test('중복 취소 저장 실패: 입력 큐·확인 상태를 유지하여 입력 유실 방지',()=>{
 const {run,element}=fixture();run(`state.orders=[item('wait')];queueIncomingOrders([item('a')]);persistIncomingOrderQueue=()=>{throw Error('storage full')};cancelIncomingDuplicate();`);
 assert.equal(run('state.duplicateQueue.length'),1);assert.equal(run('state.duplicatePending.order.id'),'a');assert.equal(element('duplicate-order-dialog').open,true);
});

test('임시 중복 큐는 페이지 재진입 시 폐기하고 실제 pending 주문은 보존',()=>{
 const {run,json,storage}=fixture();run(`state.orders=[item('wait')];saveOrders(['wait']);globalThis.key=ORDER_OUTBOX_PREFIX+state.syncConfig.roomKey;globalThis.old=loadOrderOutboxState(state.syncConfig.roomKey);globalThis.savedPending=JSON.stringify(old.pending);localStorage.setItem(key,JSON.stringify({...old,incoming:[item('old-unresolved')]}));`);
 assert.deepEqual(json('loadIncomingOrderQueue(state.syncConfig.roomKey)'),[]);assert.equal(run('JSON.stringify(loadOrderOutboxState(state.syncConfig.roomKey).pending)===savedPending'),true);assert.deepEqual(json('loadOrderOutboxState(state.syncConfig.roomKey).incoming'),[]);assert.equal(run('state.orders[0].quantity'),1);
 const restored=financeApp([...storage]);assert.equal(restored.run('state.duplicateQueue.length'),0);assert.equal(restored.run(`loadLocalOrders(state.syncConfig.roomKey,new Set())[0].quantity`),1);
});
test('현재 페이지의 미처리 중복도 localStorage incoming에는 저장하지 않음',()=>{
 const {run,json}=fixture();run(`state.orders=[item('wait')];queueIncomingOrders([item('new')]);`);assert.equal(run('state.duplicateQueue.length'),1);assert.deepEqual(json('loadOrderOutboxState(state.syncConfig.roomKey).incoming'),[]);
});
for(const choice of ['merge','separate','cancel'])test(`처리된 중복 요청 ID 재수신은 다시 열거나 합산하지 않음: ${choice}`,()=>{
 const {run,json}=fixture();run(`state.orders=[item('wait')];queueIncomingOrders([item('new')]);`);run(choice==='cancel'?'cancelIncomingDuplicate()':`resolveIncomingDuplicate(${choice==='merge'})`);const result=json('state.orders.map(o=>[o.id,o.quantity])');
 run(`queueIncomingOrders([item('new')]);`);assert.equal(run('state.duplicatePending'),null);assert.equal(run('state.duplicateQueue.length'),0);assert.deepEqual(json('state.orders.map(o=>[o.id,o.quantity])'),result);assert.deepEqual(json('loadOrderOutboxState(state.syncConfig.roomKey).incoming'),[]);
});
test('확인 중 타 탭·실시간 동기화로 같은 요청 ID가 이미 반영되면 재합산하지 않음',()=>{
 const {run,json}=fixture();run(`state.orders=[item('wait')];queueIncomingOrders([item('new')]);state.orders.push(item('new'));resolveIncomingDuplicate(true);`);assert.deepEqual(json('state.orders.map(o=>[o.id,o.quantity])'),[['wait',1],['new',1]]);assert.equal(run('state.duplicatePending'),null);assert.equal(run('state.duplicateQueue.length'),0);
});
test('오래된 incoming을 기록한 다른 탭이 있어도 주문 저장·ack는 임시 큐를 되살리지 않음',()=>{
 const {run,json}=fixture();run(`state.orders=[item('wait')];saveOrders(['wait']);globalThis.key=ORDER_OUTBOX_PREFIX+state.syncConfig.roomKey;globalThis.box=loadOrderOutboxState(state.syncConfig.roomKey);localStorage.setItem(key,JSON.stringify({...box,incoming:[item('old')]}));persistIncomingOrderQueue();`);assert.deepEqual(json('loadOrderOutboxState(state.syncConfig.roomKey).incoming'),[]);assert.equal(run('loadPendingOrderUpserts(state.syncConfig.roomKey).length'),1);
});
