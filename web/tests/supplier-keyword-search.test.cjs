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


test('거래처 규칙 검색: 한 글자·공백·부분 약품명·제약사, 중복 제거와 정확 일치 우선',()=>{
 const {run,json}=financeApp();run(`state.master=[{name:'검증정 10mg',manufacturer:'검증제약'},{name:'검증정 20mg',manufacturer:'검증제약'},{name:'다른정',manufacturer:'다른제약'}];`);
 assert.ok(json(`supplierRuleKeywordCandidates('검')`).length>=3);
 assert.equal(json(`supplierRuleKeywordCandidates('검증 정10')`)[0].value,'검증정 10mg');
 assert.equal(json(`supplierRuleKeywordCandidates('검증제약')`).length,1);
 assert.equal(json(`supplierRuleKeywordCandidates('검증제약')`)[0].kind,'제약사');
 assert.equal(json(`supplierRuleKeywordCandidates('없는품목')`).length,0);
 assert.ok(json(`supplierRuleKeywordCandidates('')`).length>0);
});
test('거래처 규칙 검색: Enter는 후보 선택 후 닫고 다음 Enter에서만 등록, IME 조합은 등록하지 않음',()=>{
 const {run,element}=financeApp();run(`state.master=[{name:'검증정 10mg',manufacturer:'검증제약'}];globalThis.saves=0;saveSupplierRule=()=>saves++;document.activeElement=$('supplier-rule-keyword');`);
 element('supplier-rule-keyword').value='검증정';run(`renderSupplierRuleKeywordOptions('검증정');handleSupplierRuleKeywordKeydown({key:'Enter',preventDefault(){}});`);
 assert.equal(element('supplier-rule-keyword').value,'검증정 10mg');assert.equal(run('saves'),0);assert.equal(element('supplier-rule-keyword-options').hidden,true);
 run(`handleSupplierRuleKeywordKeydown({key:'Enter',preventDefault(){}});`);assert.equal(run('saves'),1);
 run(`handleSupplierRuleKeywordKeydown({key:'Enter',isComposing:true,preventDefault(){throw Error('IME intercepted')}});`);assert.equal(run('saves'),1);
});
test('거래처 규칙 검색: 방향키·Escape 및 결과 HTML 이스케이프',()=>{
 const {run,element}=financeApp();run(`state.master=[{name:'<검증>',manufacturer:'제약사'}];document.activeElement=$('supplier-rule-keyword');renderSupplierRuleKeywordOptions('');handleSupplierRuleKeywordKeydown({key:'ArrowDown',preventDefault(){}});`);
 assert.equal(element('supplier-rule-keyword').dataset.ruleOptionIndex,'0');assert.match(element('supplier-rule-keyword-options').innerHTML,/&lt;검증&gt;/);
 run(`handleSupplierRuleKeywordKeydown({key:'Escape',preventDefault(){}});`);assert.equal(element('supplier-rule-keyword-options').hidden,true);
});


test('티제이팜 담기확인실패 해결창과 전체 진단 복사에 읽기 진단 포함',async()=>{
 const {run,element}=financeApp();
 run(`state.orders=[{id:'tjp',name:'검증정 2/500mg',code:'123456789',pack:'30T',quantity:6,supplier:'티제이팜',status:'거래처 확인 필요',extensionMessage:'담기확인실패 · 동일 품목·규격 수량 증가 미확인'}];orderErrorDialogId='tjp';`);
 run('renderOrderErrorDialog()');
 assert.match(element('order-error-content').innerHTML,/data-error-diagnostic/);assert.match(element('order-error-content').innerHTML,/order-error-diagnostic-text/);
 run(`globalThis.reads=0;globalThis.copied='';ensureExtensionConnection=async()=>true;visibleOrders=()=>state.orders;requestCartDiagnostic=async()=>{reads++;return {ok:true,baseline:{rows:[]},page:{cartRead:{parsedRows:[{name:'검증정 2/500mg',pack:'30T',quantity:6}]}}};};globalThis.navigator={clipboard:{writeText:async text=>{copied=text;}}};`);
 await run('copyFailedCartDiagnostics()');assert.equal(run('reads'),1);assert.equal(run('JSON.parse(copied).items[0].inspection.ok'),true);assert.match(run('copied'),/parsedRows/);
});
