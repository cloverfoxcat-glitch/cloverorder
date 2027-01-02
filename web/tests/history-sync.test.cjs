const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');
const { readAppSource } = require('../scripts/app-source.cjs');

function financeApp(initial = []) {
  const storage = new Map(initial), nodes = new Map();
  const element = id => {
    if (!nodes.has(id)) nodes.set(id, { dataset: {}, innerHTML: '', value: '', classList: { toggle() {}, add() {}, remove() {} },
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


const order = {name:'검증 품목',code:'123456789',pack:'100T',quantity:2};
test('처리 내역: PC A → B 수신, B 추가 → A 병합, 고유 이벤트 중복 제거',()=>{
 const a=financeApp(),b=financeApp();
 a.run(`appendCartHistory(${JSON.stringify(order)},'청원양행','담기 완료','확인');`);
 const first=a.json('JSON.parse(supplierSettingsRow().drug_name).cartHistory');
 b.run(`mergeCartHistory(${JSON.stringify(first)});appendCartHistory(${JSON.stringify(order)},'신덕','오류','다른 이벤트');`);
 const second=b.json('JSON.parse(supplierSettingsRow().drug_name).cartHistory');
 a.run(`mergeCartHistory(${JSON.stringify(second)});mergeCartHistory(${JSON.stringify(second)});`);
 assert.equal(a.run('state.cartHistory.length'),2);assert.equal(b.run('state.cartHistory.length'),2);
 assert.deepEqual(a.json('state.cartHistory'),b.json('state.cartHistory'));
 a.run(`mergeCartHistory(state.cartHistory.map(row=>({...row,id:'duplicate-id'})));`);
 assert.equal(a.run('state.cartHistory.length'),2);
});
test('처리 내역: 빈/구버전 원격값은 삭제하지 않고 72시간 경과만 정리',()=>{
 const a=financeApp();a.run(`appendCartHistory(${JSON.stringify(order)},'신덕','담기 완료','확인');mergeCartHistory([]);mergeCartHistory(undefined);`);
 assert.equal(a.run('state.cartHistory.length'),1);
 a.run(`globalThis.baseNow=Date.now();Date.now=()=>baseNow+CART_HISTORY_RETENTION_MS;mergeCartHistory([]);`);
 assert.equal(a.run('state.cartHistory.length'),0);
});
test('처리 내역: 비우기는 현재 PC만 숨김, 원격 합계와 다른 PC 기록 보존·재수신에도 숨김 유지',()=>{
 const a=financeApp(),b=financeApp();a.run(`appendCartHistory(${JSON.stringify(order)},'신덕','담기 완료','확인');`);
 const rows=a.json('state.cartHistory');b.run(`mergeCartHistory(${JSON.stringify(rows)});`);
 a.run('clearLocalCartHistory();mergeCartHistory([]);');
 assert.equal(a.run('visibleCartHistory().length'),0);assert.equal(a.run('JSON.parse(supplierSettingsRow().drug_name).cartHistory.length'),1);
 assert.equal(b.run('visibleCartHistory().length'),1);
 const restored=financeApp([...a.storage]);assert.equal(restored.run('visibleCartHistory().length'),0);
});
test('처리 내역: 기존 localStorage 이관, 방 분리, 다른 날짜 N건 안내 및 KST 경계',()=>{
 const timestamp=Date.now()-86400000, row={id:'old',timestamp,date:'1900-01-01',medicineName:'검증',supplier:'신덕',status:'담기 완료'};
 const a=financeApp([['cloverorder.cart-history.v1',JSON.stringify([row])]]);
 assert.equal(a.run('state.cartHistory.length'),1);assert.deepEqual(a.json(`loadCartHistory('different-room')`),[]);
 const today=a.run('cartHistoryDate(Date.now())');a.element('history-date-from').value=today;a.element('history-date-to').value=today;
 a.run('renderCartHistory();');assert.match(a.element('history-empty').textContent,/다른 날짜 기록 1건 있음/);
 assert.equal(a.run(`cartHistoryDate(Date.parse('2027-01-01T15:00:00Z'))`),'2027-01-02');
 assert.equal(a.run(`cartHistoryDate(Date.parse('2027-01-01T14:59:59Z'))`),'2027-01-01');
});
test('처리 내역: 저장 직전 서버 최신 기록과 합쳐 기존 JSON 경로에 전송',async()=>{
 const a=financeApp(),b=financeApp();a.run(`appendCartHistory(${JSON.stringify(order)},'신덕','담기 완료','A');`);b.run(`appendCartHistory(${JSON.stringify(order)},'청원양행','담기 완료','B');`);
 const remote=a.json('supplierSettingsRow()');b.run(`globalThis.remote=${JSON.stringify(remote)};globalThis.sent=null;state.syncClient={from:()=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:remote}),upsert(row){sent=row;return{select:async()=>({data:[],error:null})}}})};`);
 assert.equal(await b.run('syncSupplierSettingsToSupabase()'),true);
 assert.equal(b.run('JSON.parse(sent.drug_name).cartHistory.length'),2);
 assert.equal(b.run('sent.insurance_code'),'__CLOVER_SETTINGS__');
});
