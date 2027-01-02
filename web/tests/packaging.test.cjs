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


function fixture() {
 const app=financeApp();app.run(`globalThis.g1='01234567890123';globalThis.g2='11234567890123';state.master=[normalizeProduct({id:'pkg',name:'검증정 HR',code:'123456789',packs:['100T'],barcodes:[g1,g2],supplier:'신덕',supplierSource:'manual',manualWholesaler:true,orderType:'manual'})];state.gtinPackaging={[g1]:{packType:'PTP',pack:'100T',version:1,actor:'a'},[g2]:{packType:'B',pack:'100T',version:2,actor:'a'}};state.unitPrices={'123456789|100T':{price:1000,date:todayLocal(),source:'수동'}};saveMaster=()=>{};revealScannedOrder=()=>{};`);return app;
}
test('GTIN: GS1 괄호·FNC1·Digital Link·원문14자리의 앞자리 0 보존, EAN13/EDI는 추측 확장하지 않음',()=>{
 const {run}=fixture();
 for(const raw of ['(01)01234567890123(17)280101(10)LOT','\x1d010123456789012317280101','https://example.invalid/01/01234567890123/21/test','01234567890123'])assert.equal(run(`scannedGtin14(${JSON.stringify(raw)})`),'01234567890123');
 assert.equal(run(`scannedGtin14('1234567890123')`),'');assert.equal(run(`scannedGtin14('123456789')`),'');
});
test('GTIN: 동일 EDI/100T의 PTP·병은 별도 행, 같은 GTIN 반복은 해당 행만 합산',()=>{
 const {run,json}=fixture();run(`addScannedProduct(state.master[0],'(01)'+g1);addScannedProduct(state.master[0],'(01)'+g2);addScannedProduct(state.master[0],'(01)'+g1);`);
 assert.equal(run('state.orders.length'),2);
 assert.deepEqual(json('state.orders.map(o=>[o.gtin14,o.packType,o.quantity]).sort()'),[['01234567890123','PTP',2],['11234567890123','B',1]]);
 assert.ok(json('state.orders.map(o=>o.name)').every(name=>name==='검증정 HR'));
});
test('GTIN: 완료 PTP 재스캔은 PTP만 대기로 증가, 병 완료·수량은 유지',()=>{
 const {run,json}=fixture();run(`addScannedProduct(state.master[0],g1);addScannedProduct(state.master[0],g2);state.orders.forEach(o=>{o.cartedAt=todayLocal();o.status='장바구니 담기 완료'});addScannedProduct(state.master[0],g1);`);
 assert.deepEqual(json(`state.orders.map(o=>[o.packType,o.quantity,!!o.cartedAt]).sort()`),[['B',1,true],['PTP',2,false]]);
 assert.equal(run(`state.orders.find(o=>o.packType==='PTP').retryQuantity`),1);
});
test('GTIN: 다른 GTIN 또는 포장·규격은 합산 금지, 구버전 빈 필드는 기존 EDI+규격 비교 유지',()=>{
 const {run}=fixture();run(`globalThis.a={code:'123456789',pack:'100T',name:'원문'};`);
 assert.equal(run('orderMatchesProduct(a,{...a,gtin14:undefined,packType:undefined})'),true);
 for(const other of ["{...a,gtin14:g1}","{...a,packType:'PTP'}","{...a,pack:'30T'}"])assert.equal(run(`orderMatchesProduct(a,${other})`),false);
 assert.equal(run(`orderMatchesProduct({...a,gtin14:g1},{...a,gtin14:g2})`),false);
 assert.equal(run(`orderMatchesProduct({...a,gtin14:g1,packType:'PTP'},{...a,gtin14:g1,packType:'B'})`),false);
});
test('GTIN: 주문 JSON 표식 왕복·보험 약가 불변·로컬 새로고침 보존',()=>{
 const {run,json,storage}=fixture();run(`addScannedProduct(state.master[0],g1);addScannedProduct(state.master[0],g2);globalThis.before=JSON.stringify(state.unitPrices);globalThis.rows=state.orders.map(orderToRow);globalThis.remote=rows.map(row=>remoteOrder(row,new Map(),buildMasterIndex().byId));`);
 assert.deepEqual(json('remote.map(packageIdentity).sort((a,b)=>a.gtin14.localeCompare(b.gtin14))'),[{gtin14:'01234567890123',packType:'PTP'},{gtin14:'11234567890123',packType:'B'}]);
 assert.equal(run('JSON.stringify(state.unitPrices)===before'),true);
 run('cacheOrders();');assert.ok(storage.size>0);
 assert.ok(json('rows').every(row=>!Object.hasOwn(row,'gtin14')&&!Object.hasOwn(row,'packType')));
 assert.equal(run(`remoteOrder({...rows[0],status:'확정'},new Map(),buildMasterIndex().byId).gtin14`),'');
});
test('GTIN: 처리 내역도 동일 시각/EDI/규격에서 다른 포장을 별도 유지·동기화',()=>{
 const {run,json}=fixture();run(`globalThis.t=Date.now();Date.now=()=>t;appendCartHistory({name:'검증',code:'123456789',pack:'100T',quantity:1,gtin14:g1,packType:'PTP'},'신덕','담기 완료','확인');appendCartHistory({name:'검증',code:'123456789',pack:'100T',quantity:1,gtin14:g2,packType:'B'},'신덕','담기 완료','확인');mergeCartHistory(state.cartHistory);`);
 assert.equal(run('state.cartHistory.length'),2);assert.deepEqual(json('state.cartHistory.map(r=>r.packType).sort()'),['B','PTP']);
 assert.equal(run('JSON.parse(supplierSettingsRow().drug_name).cartHistory.length'),2);
 assert.match(run('packageIdentityMarkup(state.cartHistory[0])'),/GTIN/);
});
test('GTIN: 설정 병합·미지정 보류·기존 preferredContainer 채널만 사용',()=>{
 const {run}=fixture();assert.equal(run(`preferredOrderContainer({gtin14:g1,packType:'PTP'},state.master[0],'100T')`),'ptp');
 assert.equal(run(`preferredOrderContainer({gtin14:g2,packType:'B'},state.master[0],'100T')`),'bottle');
 assert.equal(run(`preferredOrderContainer({gtin14:g1},state.master[0],'100T')`),'');
 run(`mergeGtinPackaging({[g1]:{packType:'B',version:0},[g2]:{packType:'B',version:2,actor:'a'}});`);
 assert.equal(run('state.gtinPackaging[g1].packType'),'PTP');
 assert.equal(run('loadGtinPackaging()[g1].packType'),'PTP');
 assert.equal(run(`Object.keys(loadGtinPackaging('another-room')).length`),0);
});
