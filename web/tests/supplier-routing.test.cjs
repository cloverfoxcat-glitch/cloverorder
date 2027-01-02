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

function setup(){const app=financeApp();app.run(`saveOrders=()=>{};syncSupplierSettingsToSupabase=()=>{};state.supplierRules=[{keyword:'검증제약',supplier:'청원양행'}];state.master=[normalizeProduct({id:'p',name:'검증정 50mg',manufacturer:'검증제약',code:'123456789',packs:['8T','30T'],supplier:'청원양행',supplierSource:'rule',supplierRuleKeyword:'검증제약'})];state.orders=[{id:'o',productId:'p',name:'검증정 50mg',code:'123456789',pack:'8T',quantity:1,supplier:'청원양행',supplierRuleKeyword:'검증제약',status:'확정'}];`);return app;}
test('제조사 규칙 예외: 기존 데이터는 유지하고 규격별 비교/지정 거래처가 제조사 규칙보다 우선',()=>{
 const {run,json}=setup();assert.equal(run(`defaultOrderSupplier(state.master[0],'','8T')`),'청원양행');
 run(`saveSupplierRoutingPolicy(state.master[0],'8T','compare','신덕')`);
 assert.equal(run(`defaultOrderSupplier(state.master[0],'','8T')`),'신덕');assert.equal(run(`defaultOrderSupplier(state.master[0],'','30T')`),'청원양행');
 assert.equal(run(`orderNeedsLowestPriceCompare(state.orders[0])`),true);assert.equal(run(`state.orders[0].supplierRuleKeyword`),'');assert.equal(run(`state.orders[0].supplier`),'신덕');
 run(`saveSupplierRoutingPolicy(state.master[0],'8T','individual','지오팜')`);
 assert.equal(run(`state.orders[0].supplier`),'지오팜');assert.equal(run(`orderNeedsLowestPriceCompare(state.orders[0])`),false);
 assert.equal(run(`configuredManualWholesaler(state.master[0],'8T')`),'지오팜');
 run(`applySupplierRulesToMaster({notify:false})`);assert.equal(run(`defaultOrderSupplier(state.master[0],'','8T')`),'지오팜');
 run(`saveSupplierRoutingPolicy(state.master[0],'8T','','')`);assert.equal(run(`state.orders[0].supplier`),'청원양행');
 assert.equal(run(`state.master[0].name`),'검증정 50mg');assert.deepEqual(json('state.unitPrices'),{});
});
test('제조사 규칙 예외: 설정 JSON·로컬·타 PC 적용 후 유지, 필드 없는 구버전은 기존 경로',()=>{
 const {run,json,storage}=setup();run(`saveSupplierRoutingPolicy(state.master[0],'8T','compare','신덕');globalThis.payload=JSON.parse(supplierSettingsRow().drug_name);`);
 assert.equal(run(`payload.packProductSettings.p['8T'].supplierRulePolicy`),'compare');
 assert.equal(json(`normalizePackSettings({'8T':{supplier:'신덕'}})`)['8T'].supplierRulePolicy,undefined);
 const remote=setup();remote.run(`applySupplierSettingsPayload(${JSON.stringify(json('payload'))},new Date().toISOString())`);
 assert.equal(remote.run(`supplierRoutingPolicy(state.master[0],'8T')`),'compare');assert.equal(remote.run(`orderNeedsLowestPriceCompare(state.orders[0])`),true);
 assert.ok([...storage.keys()].some(k=>k.includes('pack')));
});
test('EAN13는 GTIN14로 같은 포장 식별·목록·병/PTP 설정을 사용하고 원본 바코드는 보존',()=>{
 const {run,json}=setup();
 assert.equal(run(`normalizeGtin14('8801234567890')`),'08801234567890');assert.equal(run(`normalizeGtin14('08801234567890')`),'08801234567890');assert.equal(run(`normalizeGtin14('123456789')`),'');
 run(`state.master[0].barcodes=['8801234567890'];state.gtinPackaging={'08801234567890':{packType:'PTP',pack:'8T',version:1,actor:'a'}};`);
 assert.deepEqual(json(`productPackagingGtins(state.master[0],'8T','8801234567890')`),['08801234567890']);
 assert.equal(run(`scannedPackageIdentity('8801234567890').packType`),'PTP');assert.equal(run(`state.master[0].barcodes[0]`),'8801234567890');
 assert.equal(run(`normalizeGtinPackaging({'08801234567890':{packType:'PTP',version:2},'8801234567890':{packType:'B',version:1}})['08801234567890'].packType`),'PTP');
});

test('거래처 예외 변경은 완료·실행 중·실제 담김 미확정 주문을 재배정하지 않음',()=>{
 const {run,json}=setup();run(`state.orders=[{...state.orders[0],id:'done',cartedAt:todayLocal(),status:'장바구니 담기 완료'},{...state.orders[0],id:'running'},{...state.orders[0],id:'uncertain',status:'거래처 확인 필요',extensionMessage:'담기확인실패 · 실제 수량 반영 확인 필요'}];pendingCartRequest=id=>id==='running';saveSupplierRoutingPolicy(state.master[0],'8T','compare','신덕');`);
 assert.deepEqual(json('state.orders.map(o=>o.supplier)'),['청원양행','청원양행','청원양행']);
});
