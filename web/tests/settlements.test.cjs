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
  run(`state.master=[];state.orders=[];state.monthOrders=[];todayLocal=()=> '2024-02-29';`);
  return { run, json, element, storage };
}

const knownLedger = (overrides = {}) => ({ status: 'ok', amount: 123000, periodStart: '2024-02-01', periodEnd: '2024-02-29',
  fetchedAt: '2024-02-29T00:00:00Z', source: 'vendor_ledger', inputMethod: 'manual', version: 2, actor: 'one', ...overrides });

test('정산: 2월 평년/윤년·30일 월·연도 경계 및 end/null 달력월', () => {
  const { json } = financeApp();
  const cases = [
    [31,'2023-02-28','2023-02-01','2023-02-28'],
    [31,'2024-02-29','2024-02-01','2024-02-29'],
    [31,'2024-04-30','2024-04-01','2024-04-30'],
    [30,'2024-02-29','2024-01-31','2024-02-29'],
    [29,'2023-03-01','2023-03-01','2023-03-29'],
    [null,'2024-02-29','2024-02-01','2024-02-29'],
    ['end','2024-02-29','2024-02-01','2024-02-29'],
    [25,'2025-01-01','2024-12-26','2025-01-25'],
  ];
  for (const [day,date,periodStart,periodEnd] of cases)
    assert.deepEqual(json(`settlementPeriod(${JSON.stringify(day)},'${date}')`), { periodStart, periodEnd });
});

test('정산: 마감 당일은 현재 주기, 다음날부터 다음 주기; 매월 결제일도 말일 보정', () => {
  const { json, run } = financeApp();
  assert.deepEqual(json(`settlementPeriod(25,'2024-02-25')`), { periodStart:'2024-01-26',periodEnd:'2024-02-25' });
  assert.deepEqual(json(`settlementPeriod(25,'2024-02-26')`), { periodStart:'2024-02-26',periodEnd:'2024-03-25' });
  assert.deepEqual(json(`settlementPeriod(31,'2024-03-01')`), { periodStart:'2024-03-01',periodEnd:'2024-03-31' });
  for (const [day,date,expected] of [[31,'2023-02-28','2023-02-28'],[31,'2024-02-29','2024-02-29'],[31,'2024-04-30','2024-04-30'],[25,'2024-02-26','2024-03-25'],['end','2024-01-31','2024-01-31']])
    assert.equal(run(`settlementPaymentDate(${JSON.stringify(day)},'${date}')`),expected);
});

test('정산: 잘못된 날짜/금액은 유한한 기본값, 0원 원장은 조회된 금액이며 null은 미조회', () => {
  const { run, json } = financeApp();
  for (const value of ['NaN','Infinity','-10','garbage',null,{},'']) assert.equal(run(`settlementNumber(${JSON.stringify(value)})`),0);
  assert.equal(run(`settlementNumber('１２,０００')`),12000);
  assert.equal(run(`settlementMoney(NaN)`),'₩0');
  for (const value of [0,32,-1,'abc',null,'']) assert.equal(run(`settlementDay(${JSON.stringify(value)})`),null);
  assert.equal(run(`settlementDate('2024-02-30')`),'');
  run(`state.supplierFinance={ledgers:{'신덕':${JSON.stringify(knownLedger({amount:0}))}}};`);
  assert.equal(run(`settlementLedger('신덕').status`),'ok');
  assert.equal(run(`settlementLedger('신덕').amount`),0);
  run(`state.supplierFinance.ledgers['신덕'].amount=null;`);
  assert.equal(run(`settlementLedger('신덕').amount`),null);
  assert.equal(json(`settlementLedger('신덕')`).status,'error');
});

test('정산: 앱 금액으로 원장 미조회/실패를 채우지 않고 기간이 바뀌면 이전 원장도 합계 제외', () => {
  const { run, element } = financeApp();
  run(`orderPrice=()=>({price:50000});state.orders=[{id:'one',supplier:'신덕',workDate:todayLocal(),quantity:2}];`);
  assert.equal(run(`settlementDaily('신덕').total`),100000);
  assert.equal(run(`settlementLedger('신덕').amount`),null);
  assert.match(run(`settlementTabFooter('신덕')`),/원장 미조회/);
  run(`state.supplierFinance={ledgers:{'신덕':${JSON.stringify(knownLedger())},'지오팜':${JSON.stringify(knownLedger({status:'error',amount:999999}))}}};renderSupplierFinanceSummary();`);
  assert.match(element('supplier-finance-summary').innerHTML,/1 \/ 5곳 확인/);
  assert.match(element('supplier-finance-summary').innerHTML,/₩123,000/);
  assert.doesNotMatch(element('supplier-finance-summary').innerHTML,/999,999/);
  run(`todayLocal=()=> '2024-03-01';renderSupplierFinanceSummary();`);
  assert.equal(run(`settlementLedger('신덕').amount`),null);
  assert.match(element('supplier-finance-summary').innerHTML,/0 \/ 5곳 확인/);
  assert.doesNotMatch(element('supplier-finance-summary').innerHTML,/₩123,000/);
});

test('정산: 일 한도 잔여/동액/초과/없음 및 이전 대기·월 기록 중복·삭제·품절 제외', () => {
  const { run, json } = financeApp();
  run(`orderPrice=()=>({price:1000});state.orders=[{id:'today',supplier:'신덕',workDate:todayLocal(),quantity:2},{id:'old-pending',supplier:'신덕',workDate:'2024-02-28',quantity:99},{id:'soldout',supplier:'신덕',workDate:todayLocal(),quantity:50,status:'전 도매처 품절'},{id:'deleted',supplier:'신덕',workDate:todayLocal(),quantity:9}];state.orderTombstones.add('deleted');state.monthOrders=[{id:'today',supplier:'신덕',workDate:todayLocal(),quantity:8}];state.supplierFinance={settings:{'신덕':{dailyLimit:3000}}};`);
  assert.deepEqual(json(`[settlementDaily('신덕').total,settlementDaily('신덕').remaining,settlementDaily('신덕').label]`),[2000,1000,'66%']);
  run(`state.supplierFinance.settings['신덕'].dailyLimit=2000;`);
  assert.equal(run(`settlementDaily('신덕').exceeded`),false);
  assert.equal(run(`settlementDaily('신덕').label`),'100%');
  run(`state.supplierFinance.settings['신덕'].dailyLimit=1000;`);
  assert.deepEqual(json(`[settlementDaily('신덕').over,settlementDaily('신덕').label]`),[1000,'한도초과']);
  for (const limit of [0,'',null,'NaN']) {
    run(`state.supplierFinance.settings['신덕'].dailyLimit=${JSON.stringify(limit)};`);
    assert.equal(run(`settlementDaily('신덕').label`),'한도없음');
    assert.doesNotMatch(run(`settlementWorkBadges('신덕')`),/<progress/);
  }
  run(`orderPrice=()=>({price:Infinity});state.orders[0].quantity='NaN';`);
  assert.equal(run(`settlementDaily('신덕').total`),0);
  assert.doesNotMatch(run(`settlementWorkBadges('신덕')`),/NaN|Infinity/);
});

test('정산: 청원은 정산 5곳에 포함, 비교 순서는 4곳 그대로, 표시·보험 약가·전송 함수 미변경', () => {
  const { run, json, element } = financeApp();
  run(`globalThis.before=JSON.stringify(state.unitPrices);globalThis.sendBefore=String(sendCartOrders);state.supplierFinance={settings:{[EXCLUSIVE_SUPPLIER]:{dailyLimit:1}}};orderPrice=()=>({price:100});state.orders=[{id:'c',supplier:EXCLUSIVE_SUPPLIER,name:'원본HR정',pack:'100T',workDate:todayLocal(),quantity:1}];renderSupplierFinanceSummary();`);
  assert.equal(run(`settlementDaily(EXCLUSIVE_SUPPLIER).exceeded`),true);
  assert.equal(run(`JSON.stringify(state.unitPrices)===before`),true);
  assert.equal(run(`String(sendCartOrders)===sendBefore`),true);
  assert.equal(run(`state.orders[0].name`),'원본HR정');
  assert.deepEqual(json(`enabledSupplierPriority()`),['신덕','지오팜','티제이팜','백제약품']);
  assert.match(element('supplier-finance-summary').innerHTML,/4곳 비교 제외 · 정산 포함/);
  assert.equal(json(`settlementSuppliers()`).length,5);
});

test('정산: 독립 설정/원장 버전 병합, 명시 미조회 초기화는 오래된 정상값으로 복구되지 않음', () => {
  const { run, json } = financeApp();
  run(`state.supplierFinance={settings:{'신덕':{dailyLimit:2000,version:3,actor:'a'}},ledgers:{'신덕':${JSON.stringify(knownLedger())}}};mergeSupplierFinance({settings:{'신덕':{dailyLimit:1,version:2,actor:'z'},'지오팜':{paymentDay:'end',version:1,actor:'b'}},ledgers:{'신덕':{status:'unfetched',amount:null,version:4,actor:'b'}}});`);
  assert.equal(run(`settlementSettings('신덕').dailyLimit`),2000);
  assert.equal(run(`settlementSettings('지오팜').paymentDay`),'end');
  run(`mergeSupplierFinance({ledgers:{'신덕':${JSON.stringify(knownLedger())}}});`);
  assert.equal(run(`settlementLedger('신덕').amount`),null);
  const value=json(`state.supplierFinance`);
  assert.deepEqual(json(`loadSupplierFinance(state.syncConfig.roomKey)`),value);
  assert.equal(run(`mergeSupplierFinance(state.supplierFinance).needsWriteBack`),false);
});

test('정산: 구버전 선택 필드 누락은 보존하고 방별로 분리, 기존 설정 JSON에만 추가', () => {
  const { run, json, storage } = financeApp();
  run(`state.supplierFinance={settings:{'신덕':{paymentDay:31,dailyLimit:5000,version:1,actor:'a'}},ledgers:{'신덕':${JSON.stringify(knownLedger())}}};mergeSupplierFinance();globalThis.payload=JSON.parse(supplierSettingsRow().drug_name);globalThis.before=JSON.stringify(state.unitPrices);renderMaster=()=>{};updateCounts=()=>{};applySupplierRulesToMaster=()=>{};applySupplierRulesToOrders=()=>{};storeMasterCache=()=>{};applySupplierSettingsPayload({type:SUPPLIER_SETTINGS_MARKER},new Date().toISOString());`);
  assert.equal(run(`settlementSettings('신덕').dailyLimit`),5000);
  assert.equal(run(`JSON.stringify(state.unitPrices)===before`),true);
  assert.equal(run(`payload.supplierFinance.ledgers['신덕'].amount`),123000);
  assert.deepEqual(json(`loadSupplierFinance('another-room')`),{settings:{},ledgers:{}});
  assert.ok(storage.has('cloverorder.supplier-finance.v1:clover'));
  const restored=financeApp([...storage]);
  assert.equal(restored.run(`settlementSettings('신덕').paymentDay`),31);
  assert.equal(restored.run(`settlementLedger('신덕').amount`),123000);
});

test('정산: 저장 직전 최신 서버 설정을 읽어 다른 거래처·독립 원장값을 보존해서 동기화', async () => {
  const { run, json } = financeApp();
  run(`state.supplierFinance={settings:{'신덕':{dailyLimit:3000,version:5,actor:'local'}}};globalThis.written=null;globalThis.remoteRow={drug_name:JSON.stringify({type:SUPPLIER_SETTINGS_MARKER,supplierFinance:{settings:{'지오팜':{paymentDay:20,version:6,actor:'remote'}},ledgers:{'신덕':${JSON.stringify(knownLedger())}}}})};state.syncClient={from:()=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:remoteRow,error:null}),upsert(row){written=row;return{select:async()=>({data:[{updated_at:'2024-02-29T00:00:00Z'}],error:null})}}})};`);
  assert.equal(await run(`syncSupplierSettingsToSupabase()`),true);
  const payload=json(`JSON.parse(written.drug_name)`);
  assert.equal(payload.supplierFinance.settings['신덕'].dailyLimit,3000);
  assert.equal(payload.supplierFinance.settings['지오팜'].paymentDay,20);
  assert.equal(payload.supplierFinance.ledgers['신덕'].amount,123000);
  assert.equal(run(`written.insurance_code`),'__CLOVER_SETTINGS__');
});
