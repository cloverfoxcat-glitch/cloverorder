const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const vm = require('node:vm');
const { test } = require('node:test');

function app(initialEntries = []) {
  const storage = new Map(initialEntries), elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, {
      value: '', dataset: {}, options: [], innerHTML: '', textContent: '', style: {}, classList: { toggle() {}, add() {}, remove() {} },
      setAttribute() {}, addEventListener() {}, querySelectorAll: () => [], close() {},
    });
    return elements.get(id);
  };
  const context = vm.createContext({
    console, crypto: { randomUUID }, HTMLElement: class {}, HTMLInputElement: class {},
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    window: { addEventListener() {}, location: { origin: 'https://test.invalid' }, postMessage() {} },
    document: { getElementById: element, querySelectorAll: () => [], querySelector: () => null },
    setTimeout: () => 1, clearTimeout() {}, requestAnimationFrame: () => 1, cancelAnimationFrame() {},
  });
  const source = require('../scripts/app-source.cjs').readAppSource();
  vm.runInContext(source.replace(/^void initializeApp\(\);$/m, ''), context);
  const run = code => vm.runInContext(code, context);
  const json = code => JSON.parse(run(`JSON.stringify(${code})`));
  run(`
    saveMaster=()=>{}; persistUnitPrices=()=>{};
    state.master=[normalizeProduct({id:'aselion',name:'아셀리온캡슐 100mg',code:'693902650',packs:['100C','30C','300C'],supplier:'신덕'})];
    state.extensionEvidenceProtocol=1;state.extensionCommonComparisonProtocol=1;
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

function supplierRuleApp() {
  const result = app();
  result.run(`
    state.master=[
      normalizeProduct({id:'rosuzet',name:'로수젯정 10/20mg',manufacturer:'한미약품',code:'643507800',packs:['30T','100T'],supplier:'신덕'}),
      normalizeProduct({id:'glia',name:'글리아티린연질캡슐',manufacturer:'종근당',code:'643300020',packs:['90C'],supplier:'신덕'})
    ];
    state.supplierRules=normalizeSupplierRules([{keyword:'한미약품',supplier:'청원양행',fixed:false},{keyword:'종근당 글리아티린 연질C',supplier:'청원양행',fixed:false}]);
    state.orders=state.master.flatMap(p=>p.packs.map(pack=>({id:p.id+pack,productId:p.id,code:p.code,name:p.name,pack,customPack:pack,quantity:1,supplier:'신덕',orderType:'manual',status:'확정',workDate:todayLocal(),sourceDevice:getDeviceId(),updatedAt:new Date().toISOString()})));
    state.unitPrices=normalizeUnitPrices({'643507800|30T':{price:32790,date:todayLocal(),source:'신덕'},'643507800|100T':{price:109300,date:todayLocal(),source:'신덕'},'643300020|90C':{price:30000,date:todayLocal(),source:'신덕'}});
  `);
  return result;
}

test('fixed:false로 저장된 규칙도 다시 로드하면 활성 지정 거래처로 적용', () => {
  const { run, json, storage } = supplierRuleApp();
  storage.set('cloverorder.supplier-rules.v1', JSON.stringify([{ keyword: '한미약품', supplier: '청원양행', fixed: false }]));
  run('state.supplierRules=loadSupplierRules();');
  assert.equal(run('state.supplierRules[0].fixed'), true);
  assert.equal(run('defaultOrderSupplier(state.master[0])'), '청원양행');
  run('applySupplierRulesToMaster({notify:false});');
  assert.deepEqual(json('state.orders.slice(0,2).map(o=>[o.supplier,o.fixedSupplier,o.supplierManuallySelected,o.pack,orderPrice(o).price])'), [
    ['청원양행', true, false, '30T', 32790], ['청원양행', true, false, '100T', 109300],
  ]);
});

test('제약사 저장 정보와 글리아티린 제형 표기를 복원해서 규칙 매칭', () => {
  const { run } = supplierRuleApp();
  run("state.productManufacturers={'id:rosuzet':'한미약품'};state.master[0].manufacturer='';");
  assert.equal(run('supplierRuleFor(state.master[0]).supplier'), '청원양행');
  assert.equal(run('supplierRuleFor(state.master[1]).supplier'), '청원양행');
  assert.equal(run("defaultOrderSupplier('로수젯정 10/20mg')"), '청원양행');
});

test('기존 대기만 이동하고 완료·직접 선택·처리 중 주문과 하단 총수량 유지', () => {
  const { run, json, element } = supplierRuleApp();
  run(`
    state.orders.push({...state.orders[0],id:'completed',cartedAt:todayLocal(),cartedSupplier:'신덕',status:'장바구니 담기 완료'});
    state.orders.push({...state.orders[0],id:'manual',supplierManuallySelected:true});
    state.orders.push({...state.orders[0],id:'inflight'});markCartRequests([state.orders.at(-1)]);
    globalThis.protectedOrders=JSON.stringify(state.orders.slice(-3));
    updateBottomBar();
  `);
  const count = element('cart-order-count').textContent;
  run('applySupplierRulesToMaster({notify:false});updateBottomBar();');
  assert.equal(run('JSON.stringify(state.orders.slice(-3))===protectedOrders'), true);
  assert.equal(element('cart-order-count').textContent, count);
  assert.deepEqual(json('state.orders.slice(0,3).map(o=>o.supplier)'), ['청원양행', '청원양행', '청원양행']);
  run("deleteOrdersByIds=orders=>globalThis.deletedIds=orders.map(o=>o.id);clearVendorOrders('청원양행','pending');");
  assert.deepEqual(json('deletedIds'), ['rosuzet30T', 'rosuzet100T', 'glia90C']);
  run("clearVendorOrders('신덕','completed');");
  assert.deepEqual(json('deletedIds'), ['completed']);
});

test('규칙 수정·삭제는 규칙으로 배정된 대기에 재적용하고 수동 설정은 유지', () => {
  const { run, json } = supplierRuleApp();
  run(`
    state.master[0].packSettings={'100T':{supplier:'백제약품',manualWholesaler:true,supplierOverride:true}};
    applySupplierRulesToMaster({notify:false});
  `);
  assert.deepEqual(json('state.orders.slice(0,2).map(o=>o.supplier)'), ['청원양행', '백제약품']);
  run("state.supplierRules=normalizeSupplierRules([{keyword:'한미약품',supplier:'지오팜'}]);applySupplierRulesToMaster({notify:false});");
  assert.deepEqual(json('state.orders.map(o=>o.supplier)'), ['지오팜', '백제약품', '신덕']);
  run('removeSupplierRules([0]);');
  assert.deepEqual(json('state.orders.map(o=>o.supplier)'), ['신덕', '백제약품', '신덕']);
});

test('규칙 배정 출처는 마스터 정규화·저장·Supabase 재수신에도 직접 선택으로 바뀌지 않음', () => {
  const { run, json } = supplierRuleApp();
  run(`
    applySupplierRulesToMaster({notify:false});state.master=state.master.map(normalizeProduct);
    globalThis.rows=state.orders.map(orderToRow);state.orders=[];
    state.orders=rows.map(row=>remoteOrder(row));applySupplierRulesToMaster({notify:false});
  `);
  assert.deepEqual(json('state.master.map(p=>[p.supplier,p.supplierSource,p.manualWholesaler])'), [
    ['청원양행', 'rule', false], ['청원양행', 'rule', false],
  ]);
  assert.equal(run("state.orders.every(o=>o.supplier==='청원양행'&&o.fixedSupplier&&!o.supplierManuallySelected&&!o.status.includes('[RULE:'))"), true);
  run("state.supplierRules=normalizeSupplierRules([{keyword:'한미약품',supplier:'티제이팜'}]);applySupplierRulesToMaster({notify:false});");
  assert.deepEqual(json('state.orders.map(o=>o.supplier)'), ['티제이팜', '티제이팜', '신덕']);
});

test('이전 rule→manual 플래그는 규칙으로 복원하고 진짜 수동 설정은 보존', () => {
  const { run } = supplierRuleApp();
  run("state.master[0]=normalizeProduct({...state.master[0],supplier:'신덕',supplierSource:'manual',supplierRuleKeyword:'한미약품',manualWholesaler:true,fixedSupplier:true});applySupplierRulesToMaster({notify:false});");
  assert.equal(run('state.master[0].supplier'), '청원양행');
  run("state.master[0]=normalizeProduct({...state.master[0],supplier:'티제이팜',supplierSource:'manual',supplierRuleKeyword:'',manualWholesaler:true});applySupplierRulesToMaster({notify:false});");
  assert.equal(run('state.master[0].supplier'), '티제이팜');
  assert.equal(run('defaultOrderSupplier(state.master[0])'), '티제이팜');
});

test('직접 추가와 바코드 추가도 기본 신덕보다 규칙이 우선하며 규격 유지', () => {
  const { run, json, element } = supplierRuleApp();
  run('state.orders=[];resetQuickOrderDialog=()=>{};refreshOrders=()=>{};');
  element('quick-order-name').value = '로수젯정 10/20mg';
  element('quick-order-name').dataset.productId = 'rosuzet';
  element('quick-order-code').value = '643507800';
  element('quick-order-pack').value = '30T';
  element('quick-order-quantity').value = '1';
  element('quick-order-supplier').value = '신덕';
  run('addQuickOrder({preventDefault(){}});');
  run("state.master[1].packs=['90C'];addScannedProduct(state.master[1],'8806433000200');");
  assert.deepEqual(json('state.orders.map(o=>[o.supplier,o.pack,o.fixedSupplier,o.supplierManuallySelected]).sort((a,b)=>a[1].localeCompare(b[1]))'), [
    ['청원양행', '30T', true, false], ['청원양행', '90C', true, false],
  ]);
});

test('확장 전송 직전 규칙 재확인으로 코드·규격 그대로 지정 거래처 고정 전달', async () => {
  const { run, json } = supplierRuleApp();
  run(`
    ensureExtensionConnection=async()=>true;markCartRequests=()=>{};beginCartProgress=()=>{};
    window.postMessage=payload=>globalThis.sentPayload=payload;
  `);
  await run('sendCartOrders(state.orders)');
  assert.deepEqual(json('sentPayload.orders.map(o=>[o.code,o.pack,o.supplier,o.fixedSupplier,o.manualSupplierSelection])'), [
    ['643507800', '30T', '청원양행', true, false], ['643507800', '100T', '청원양행', true, false], ['643300020', '90C', '청원양행', true, false],
  ]);
});

test('규칙 저장 버튼에서 키워드를 변경해도 이전 품목은 기본 거래처로 복원', () => {
  const { run, json, element } = supplierRuleApp();
  run('applySupplierRulesToMaster({notify:false});');
  element('supplier-rule-save').dataset.editIndex = '0';
  element('supplier-rule-keyword').value = '다른제약';
  element('supplier-rule-vendor').value = '지오팜';
  run('saveSupplierRule();');
  assert.deepEqual(json('state.orders.map(o=>o.supplier)'), ['신덕', '신덕', '청원양행']);
  assert.equal(run('state.master[0].supplierSource'), 'default');
  assert.equal(run('state.master[0].supplier'), '신덕');
});

test('신덕 장시간 진행 신호는 해당 대기 요청만 연장하고 주문·완료·다른 거래처는 유지', () => {
  const { run, json } = app();
  run(`
    state.orders.push({...state.orders[0],id:'completed',cartedAt:todayLocal()});
    savePendingCartRequests({'order-0':{jobId:'job',supplier:'신덕',expiresAt:1},'order-1':{supplier:'지오팜',expiresAt:1},completed:{supplier:'신덕',expiresAt:1}});
    globalThis.previousOrders=JSON.stringify(state.orders);
    extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:'CLOVERORDER_QUEUE_PROGRESS',jobId:'job',supplier:'신덕',orderIds:['order-0','order-1','completed','unknown']}});
  `);
  assert.equal(run('JSON.stringify(state.orders)===previousOrders'),true);
  const requests=json('loadPendingCartRequests()');
  assert.ok(requests['order-0'].expiresAt>Date.now());
  assert.equal(requests['order-1'].expiresAt,1);
  assert.equal(requests.completed.expiresAt,1);
  assert.equal(requests.unknown,undefined);
});

test('청원 완료 응답을 놓쳐도 동일 작업 영수증으로 대기에서 완료로 이동하고 숫자·규격·약가 유지',()=>{
  const {run,json,element}=app();
  run(`repairAselionCatalog();for(const order of state.orders)order.supplier='청원양행';markCartRequests(state.orders);const requests=loadPendingCartRequests();for(const request of Object.values(requests)){request.jobId='job';request.expiresAt=Date.now()-1;}savePendingCartRequests(requests);updateBottomBar();`);
  const count=element('cart-order-count').textContent;
  run(`extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:'CLOVERORDER_CONFIRMED_CART_RESULTS',results:[{jobId:'job',orderId:'order-0',supplier:'청원양행',status:'carted',cartConfirmed:true,cartProof:{kind:'quantity_delta',code:'693902650',pack:'30C',quantity:1},code:'693902650',pack:'30C',quantity:1}]}});updateBottomBar();`);
  assert.equal(run('state.orders[0].cartedAt'),run('todayLocal()'));
  assert.equal(run('state.orders[1].cartedAt||""'),'');
  assert.deepEqual(json('state.orders.map(o=>[o.pack,o.quantity,orderPrice(o).price])'),[['30C',1,5370],['300C',1,53700]]);
  assert.equal(element('cart-order-count').textContent,count);
  assert.equal(run('loadPendingCartRequests()["order-0"]'),undefined);
});

test('청원 완료 재조회는 다른 작업·코드·규격·수량 및 이미 완료된 주문에 적용하지 않음',()=>{
  const {run}=app();
  run(`repairAselionCatalog();state.orders[0].supplier='청원양행';markCartRequests([state.orders[0]]);const requests=loadPendingCartRequests();requests['order-0'].jobId='job';savePendingCartRequests(requests);globalThis.receipt={jobId:'job',orderId:'order-0',supplier:'청원양행',status:'carted',cartConfirmed:true,cartProof:{kind:'quantity_delta',code:'693902650',pack:'30C',quantity:1},code:'693902650',pack:'30C',quantity:1};`);
  for(const changed of [{jobId:'old'},{code:'999999999'},{pack:'300C'},{quantity:2},{cartConfirmed:false}]){
    run(`extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:'CLOVERORDER_CONFIRMED_CART_RESULTS',results:[{...receipt,...${JSON.stringify(changed)}}]}});`);
    assert.equal(run('state.orders[0].cartedAt||""'),'');
  }
  run(`state.orders[0].quantity=2;extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:'CLOVERORDER_CONFIRMED_CART_RESULTS',results:[receipt]}});`);
  assert.equal(run('state.orders[0].cartedAt||""'),'');
});

test('네 거래처 재고 0이 확인되면 마지막 백제를 직접 선택했어도 전체 품절로 이동',()=>{
  const {run,json,element}=app();
  run(`repairAselionCatalog();state.orders=[state.orders[0]];const order=state.orders[0];order.supplier='백제약품';order.fixedSupplier=true;order.supplierManuallySelected=true;order.supplierFailures=Object.fromEntries(FALLBACK_SUPPLIERS.slice(0,3).map(s=>[s,{kind:'out_of_stock',stockConfirmed:true}]));markCartRequests(state.orders);extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:'CLOVERORDER_ITEM_STATUS',orderId:order.id,supplier:'백제약품',status:'failed',failureKind:'out_of_stock',stockConfirmed:true,stockAvailable:0,retryable:false,message:'실패사유: 재고0품절 · 재고 0'}});updateBottomBar();`);
  assert.equal(run('state.orders[0].status'),'전 도매처 품절');
  assert.deepEqual(json('state.orders.map(o=>[o.pack,o.quantity,orderPrice(o).price])'),[['30C',1,5370]]);
  assert.equal(element('cart-order-count').textContent,'0');assert.equal(element('all-out-of-stock-count').textContent,'1');
});

test('백제 한 곳의 품절·다른 거래처 미확인 또는 일부 양수 재고는 전체 품절로 오인하지 않음',()=>{
  for(const partial of [false,true]){
    const {run}=app();
    run(`state.orders=[state.orders[0]];const order=state.orders[0];order.supplier='백제약품';order.fixedSupplier=true;order.supplierManuallySelected=true;order.quantity=2;order.supplierFailures=${partial?"Object.fromEntries(FALLBACK_SUPPLIERS.slice(0,3).map(s=>[s,{kind:'stock_shortage',stockConfirmed:true}]))":"{}"};order.stockOffers=${partial?"{신덕:1,지오팜:1,티제이팜:1}":"{}"};markCartRequests(state.orders);extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:'CLOVERORDER_ITEM_STATUS',orderId:order.id,supplier:'백제약품',status:'failed',failureKind:'out_of_stock',stockConfirmed:true,stockAvailable:0,retryable:false,message:'실패사유: 재고0품절 · 재고 0'}});`);
    assert.equal(run('isGloballyOutOfStock(state.orders[0])'),false);assert.equal(run('state.orders[0].quantity'),2);
  }
});

test('저장된 네 곳 재고 0 대기만 재분류하고 완료·미확인·진행 중 품목은 유지',()=>{
  const {run,json}=app();
  run(`const base={...state.orders[0],sourceDevice:getDeviceId()},proof=Object.fromEntries(FALLBACK_SUPPLIERS.map(s=>[s,{kind:'out_of_stock',stockConfirmed:true}]));state.orders=[{...base,id:'zero',supplier:'백제약품',supplierFailures:proof},{...base,id:'done',cartedAt:todayLocal(),supplierFailures:proof},{...base,id:'unknown'},{...base,id:'active',supplierFailures:proof}];markCartRequests([state.orders[3]]);globalThis.before=JSON.stringify(state.orders.slice(1));reconcileConfirmedStockFailures();`);
  assert.equal(run('state.orders[0].status'),'전 도매처 품절');assert.equal(run('JSON.stringify(state.orders.slice(1))===before'),true);
  assert.deepEqual(json('state.orders.map(o=>o.pack)'),['30C','30C','30C','30C']);
});

test('다른 규격의 이전 재고 기록이나 수량 수정 전 기록은 전체 품절 근거로 쓰지 않음',()=>{
  const {run}=app();
  run(`const order=state.orders[0];order.supplierFailures=Object.fromEntries(FALLBACK_SUPPLIERS.map(s=>[s,{kind:'out_of_stock',stockConfirmed:true,code:order.code,pack:'300C',quantity:1}]));`);
  assert.equal(run('allSuppliersStockConfirmed(state.orders[0])'),false);
  run(`markCartRequests([state.orders[0]]);handleOrderAction('increase','order-0');`);
  assert.equal(run('state.orders[0].supplierFailures'),undefined);assert.equal(run('loadPendingCartRequests()["order-0"]'),undefined);
});

test('백제 실로탄 100T의 놓친 완료 응답은 재전송 없이 완료로 복구',()=>{
  const {run}=app();
  run(`state.orders=[{...state.orders[0],id:'silotan',name:'실로탄정 100mg',code:'111111111',pack:'100T',quantity:1,supplier:'백제약품',extensionMessage:'백제약품 담기 확인 필요'}];markCartRequests(state.orders);const requests=loadPendingCartRequests();requests.silotan.jobId='job';requests.silotan.expiresAt=Date.now()-1;savePendingCartRequests(requests);globalThis.sent=0;window.postMessage=()=>sent++;extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:'CLOVERORDER_CONFIRMED_CART_RESULTS',results:[{jobId:'job',orderId:'silotan',supplier:'백제약품',status:'carted',cartConfirmed:true,cartProof:{kind:'quantity_delta',code:'111111111',pack:'100T',quantity:1},code:'111111111',pack:'100T',quantity:1}]}});`);
  assert.equal(run('state.orders[0].status'),'장바구니 담기 완료');assert.equal(run('state.orders[0].pack'),'100T');assert.equal(run('sent'),0);
});

test('백제·청원의 실제 담기 확인 오류는 수동 확인 필요 문구가 있어도 완료 확인 화면으로 분류',()=>{
  const {run}=app();
  for(const message of ['백제약품 오른쪽 장바구니에 품목이 추가된 것을 확인하지 못했습니다. 화면을 확인하세요.','청원양행 장바구니 반영을 확인하지 못했습니다. 주문은 대기 상태로 유지합니다. · 수동 확인 필요','거래처 담기 확인 필요','백제약품 담기 확인 필요','청원양행 담기 확인 필요']){
    assert.equal(run(`errorResolutionKind({supplier:'백제약품',extensionMessage:${JSON.stringify(message)},matchCandidates:[{},{}]})`),'cart-confirmation');
  }
  assert.equal(run(`errorResolutionKind({extensionMessage:'검색 결과 없음 · 수동 확인 필요'})`),'search');
});

test('옛 대기 진단에서 검증된 결과만 복구하고 규격 변경·삭제된 주문은 완료로 바꾸지 않음',()=>{
  const {run,json}=app();
  run(`state.orders[0].supplier='청원양행';globalThis.expected=cartDiagnosticOrder(state.orders[0]);globalThis.receipt={jobId:'old-job',orderId:'order-0',supplier:'청원양행',code:'693902650',pack:'30C',quantity:1,status:'carted',cartConfirmed:true,cartProof:{kind:'quantity_delta',code:'693902650',pack:'30C',quantity:1}};globalThis.sent=0;window.postMessage=()=>sent++;`);
  assert.equal(run(`applyVerifiedCartDiagnostic(state.orders[0],expected,{receipt:{...receipt,pack:'300C'}})`),false);
  assert.equal(run(`applyVerifiedCartDiagnostic(state.orders[0],expected,{receipt})`),true);
  assert.equal(run('state.orders[0].cartedAt'),run('todayLocal()'));assert.equal(run('sent'),0);
  assert.deepEqual(json('state.orders.map(o=>o.pack)'),['30C','300C']);
});

test('오류 진단 복사는 키·비밀번호·쿠키·URL 토큰을 포함하지 않음',()=>{
  const {run}=app();
  const text=run(`JSON.stringify(buildCartDiagnostic(state.orders[0],cartDiagnosticOrder(state.orders[0]),{ok:true,password:'PRIVATE_PASSWORD',apiKey:'PRIVATE_KEY',cookie:'PRIVATE_COOKIE',reason:'https://example.test/cart?token=PRIVATE_TOKEN',page:{quantity:1}}))`);
  for(const secret of ['PRIVATE_PASSWORD','PRIVATE_KEY','PRIVATE_COOKIE','PRIVATE_TOKEN'])assert.equal(text.includes(secret),false);
  assert.equal(text.includes('693902650'),true);
});

test('진단은 실제 실행 중인 이전 확장이나 이전 연결 코드를 감지하고 거래처 작업을 보내지 않음',async()=>{
  const {run}=app();
  run(`ensureExtensionConnection=async()=>true;globalThis.sent=0;window.postMessage=()=>sent++;state.extensionVersion='0.1.55';state.extensionDiagnosticProtocol=0;`);
  const oldExtension=await run(`requestCartDiagnostic(cartDiagnosticOrder(state.orders[0]))`);
  assert.match(oldExtension.reason,/0.1.56/);assert.equal(run('sent'),0);
  run(`state.extensionVersion='0.1.56';state.extensionBridgeVersion='확인 불가';`);
  const oldBridge=await run(`requestCartDiagnostic(cartDiagnosticOrder(state.orders[0]))`);
  assert.match(oldBridge.reason,/Ctrl\+Shift\+R/);assert.equal(run('sent'),0);
});

test('바코드 규격 확인창의 신규 추가와 기존 카드 합산 모두 저장된 카드 강조로 연결', () => {
  const { run, json, element } = supplierRuleApp();
  run(`state.orders=[];resetQuickOrderDialog=()=>{};refreshOrders=()=>{};
    globalThis.revealed=[];
    revealScannedOrder=order=>revealed.push({id:order.id,saved:state.orders.includes(order),quantity:order.quantity,pack:order.pack,supplier:order.supplier,price:orderPrice(order).price});`);
  element('quick-order-name').value = '로수젯정 10/20mg';
  element('quick-order-name').dataset.productId = 'rosuzet';
  element('quick-order-code').value = '643507800';
  element('quick-order-pack').value = '30T';
  element('quick-order-quantity').value = '1';
  element('quick-order-supplier').value = '신덕';
  for (let scan = 0; scan < 2; scan++)
    run("pendingDesktopBarcodeCode='8806435078000';addQuickOrder({preventDefault(){}});");
  const events = json('revealed');
  assert.equal(events.length, 2);
  assert.equal(events[0].id, events[1].id);
  assert.deepEqual(events.map(({ id, ...event }) => event), [
    {saved:true,quantity:1,pack:'30T',supplier:'청원양행',price:32790},
    {saved:true,quantity:2,pack:'30T',supplier:'청원양행',price:32790},
  ]);
  assert.equal(run('state.orders.length'), 1);
});

test('직접 인식·완료 카드 재스캔도 합산된 카드만 강조하고 저장 실패는 강조하지 않음', () => {
  const { run, json } = supplierRuleApp();
  run(`state.master[0].packs=['30T'];state.orders=[state.orders[0]];
    state.orders[0].cartedAt=todayLocal();state.orders[0].status='장바구니 담기 완료';
    state.orders[0].gtin14=normalizeGtin14('8806435078000');
    globalThis.revealed=[];revealScannedOrder=order=>revealed.push(order.id);
    addDesktopScannedProduct(state.master[0],'8806435078000');`);
  assert.deepEqual(json('revealed'), ['rosuzet30T']);
  assert.deepEqual(json('state.orders.map(o=>[o.quantity,o.retryQuantity,o.pack,o.cartedAt,orderPrice(o).price])'), [[2,1,'30T','',32790]]);
  run(`saveOrders=()=>{state.orderOutboxWriteFailed=true;};addDesktopScannedProduct(state.master[0],'8806435078000');`);
  assert.deepEqual(json('revealed'), ['rosuzet30T']);
  assert.equal(run('state.orders[0].quantity'), 2);
});

test('바코드 표시는 완료 카드를 제외한 실제 정렬로 페이지를 찾고 거래처·대기로 이동', () => {
  const { run, json } = supplierRuleApp();
  run(`state.orders=Array.from({length:60},(_,index)=>({...state.orders[0],id:'row-'+index,supplier:'청원양행',lastAddedAt:1000-index,cartedAt:index<30?todayLocal():''}));
    globalThis.highlighted='';highlightCartOrder=id=>{highlighted=id;};
    selectedCartSupplier='신덕';cartListMode='completed';cartOrderSort='name';
    revealScannedOrder(state.orders[59]);`);
  assert.deepEqual(json('[selectedCartSupplier,cartListMode,cartOrderSort,selectedCartPage,highlighted]'), ['청원양행','pending','entry',1,'row-59']);
});

test('연속 강조는 이전 프레임·타이머를 취소하고 다시 렌더된 현재 카드에서도 해제', () => {
  const { run, context } = app(), frames = new Map(), timers = new Map();
  let sequence = 0, scrolls = 0, removals = 0;
  context.requestAnimationFrame = callback => { const id = ++sequence; frames.set(id, callback); return id; };
  context.cancelAnimationFrame = id => frames.delete(id);
  context.setTimeout = callback => { const id = ++sequence; timers.set(id, callback); return id; };
  context.clearTimeout = id => timers.delete(id);
  context.CSS = { escape: value => value };
  context.document.querySelector = () => ({offsetWidth:20,scrollIntoView:options=>{assert.equal(options.block,'center');scrolls++;},classList:{add(){},remove(){}}});
  context.document.querySelectorAll = () => [{classList:{remove:()=>removals++}}];
  run('refreshOrders=()=>{};highlightCartOrder("first");highlightCartOrder("second");');
  assert.equal(frames.size, 1);
  const flush = () => {const callbacks=[...frames.values()];frames.clear();callbacks.forEach(callback=>callback());};
  flush();
  const staleTimer = [...timers.values()][0];
  run('highlightCartOrder("third");');
  assert.equal(timers.size, 0);
  staleTimer();
  assert.equal(run('state.scannedOrderHighlightId'), 'third');
  flush();
  assert.equal(scrolls, 2);
  [...timers.values()][0]();
  assert.equal(run('state.scannedOrderHighlightId'), '');
  assert.equal(removals, 1);
});

test('청원·백제 옛 담기 확인 대기는 자동 읽기 재확인으로 완료 이동하고 재전송하지 않음', async () => {
  const { run, json } = app();
  run(`repairAselionCatalog();globalThis.sentQueues=0;globalThis.checked=[];window.postMessage=()=>sentQueues++;
    state.orders.forEach((order,index)=>{order.supplier=index?'백제약품':'청원양행';order.status='거래처 확인 필요';order.extensionMessage='장바구니 반영을 확인하지 못했습니다.';});
    requestCartDiagnostic=async expected=>{checked.push(expected.id);return {receipt:{jobId:'verified-job',orderId:expected.id,supplier:expected.supplier,code:expected.code,pack:expected.pack,quantity:expected.quantity,status:'carted',cartConfirmed:true,cartProof:{kind:'quantity_delta',code:expected.code,pack:expected.pack,quantity:expected.quantity}}};};`);
  await run('recheckUnconfirmedCarts()');
  assert.equal(run('state.orders.every(order=>!!order.cartedAt)'), true);
  assert.deepEqual(json('checked'), ['order-0','order-1']);
  assert.equal(run('sentQueues'), 0);
  assert.deepEqual(json('state.orders.map(order=>[order.pack,order.quantity,orderPrice(order).price])'), [['30C',1,5370],['300C',1,53700]]);
  assert.equal(run('state.cartRecheckInFlight'), false);
});

test('자동 재확인은 검색·토큰·로딩 오류나 진행 중 주문을 완료로 바꾸지 않음', async () => {
  const { run } = app();
  run(`globalThis.checked=0;requestCartDiagnostic=async()=>{checked++;return {};};
    state.orders.forEach(order=>{order.supplier='청원양행';order.extensionMessage='토큰 만료 · 검색 로딩 시간초과';});`);
  await run('recheckUnconfirmedCarts()');
  assert.equal(run('checked'),0);
  run(`state.orders[0].extensionMessage='장바구니 반영을 확인하지 못했습니다.';markCartRequests([state.orders[0]]);`);
  await run('recheckUnconfirmedCarts()');
  assert.equal(run('checked'),0);
});

test('전체 담기는 담김 불확실 품목을 보존하고 연속 호출도 한 번만 전달', async () => {
  const {run,json}=app();
  run(`globalThis.payloads=[];ensureExtensionConnection=async()=>true;window.postMessage=message=>payloads.push(message);state.orders[0].extensionMessage='장바구니 반영을 확인하지 못했습니다.';`);
  await run('Promise.all([sendCartOrders(state.orders),sendCartOrders(state.orders)])');
  assert.deepEqual(json('payloads.map(message=>message.orders.map(order=>order.id))'),[['order-1']]);
  assert.equal(run('state.orders[0].cartedAt'),undefined);
});

test('부분 재주문 수량과 실제 처리 버전은 Supabase 저장·수신 후에도 보존', () => {
  const {run,json}=app();
  run(`Object.assign(state.orders[0],{quantity:3,retryQuantity:1,pendingDuplicateMerge:true,extensionAttemptVersion:'0.1.59',extensionAttemptJobId:'test-job',extensionAttemptAt:12345});
    globalThis.row=orderToRow(state.orders[0]);state.orders=[];globalThis.received=remoteOrder(row);`);
  assert.deepEqual(json('[received.quantity,received.retryQuantity,received.pendingDuplicateMerge,received.extensionAttemptVersion,received.extensionAttemptJobId]'),[3,1,true,'0.1.59','test-job']);
  assert.equal(run("received.status.includes('[RETRY:')||received.status.includes('[EXT:')"),false);
  run(`row.status=row.status.replace('[RETRY:1]','[RETRY:999]');globalThis.invalid=remoteOrder(row);`);
  assert.equal(run('invalid.retryQuantity'),undefined);
});

test('기존 오류에 현재 연결 버전을 소급 부여하지 않음',()=>{
  const {run}=app();
  run(`state.extensionVersion='0.1.59';state.orders[0].extensionMessage='과거 오류';`);
  assert.match(run('buildCartDiagnostic(state.orders[0],cartDiagnosticOrder(state.orders[0]),{}).attemptVersion'),/미기록/);
  assert.equal(run('state.orders[0].extensionAttemptVersion'),undefined);
});


test('증가 증거 없는 옛 완료 플래그는 실시간 응답·재조회·진단에서 모두 대기 보존',()=>{
  for(const mode of ['live','receipt','diagnostic']){
    const {run}=app();
    run(`state.orders=[state.orders[0]];markCartRequests(state.orders);globalThis.expected=cartDiagnosticOrder(state.orders[0]);globalThis.receipt={jobId:'job',orderId:'order-0',supplier:'신덕',code:'693902650',pack:'30C',quantity:1,status:'carted',cartConfirmed:true};const requests=loadPendingCartRequests();requests['order-0'].jobId='job';savePendingCartRequests(requests);`);
    if(mode==='diagnostic')assert.equal(run('applyVerifiedCartDiagnostic(state.orders[0],expected,{receipt})'),false);
    else run(`extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',${mode==='receipt'?"type:'CLOVERORDER_CONFIRMED_CART_RESULTS',results:[receipt]":"...receipt,type:'CLOVERORDER_ITEM_STATUS'"}}});`);
    assert.equal(run('state.orders[0].cartedAt||""'),'');
    assert.equal(run('state.orders.length'),1);
    assert.equal(run('state.orders[0].quantity'),1);
  }
});

test('증거 규약 없는 실행 확장에는 담기 요청을 보내지 않음',async()=>{
  const {run}=app();
  run(`ensureExtensionConnection=async()=>true;state.extensionEvidenceProtocol=0;state.extensionVersion='0.1.26';globalThis.sent=0;window.postMessage=()=>sent++;`);
  await run('sendCartOrders(state.orders)');
  assert.equal(run('sent'),0);
  assert.equal(run('Object.keys(loadPendingCartRequests()).length'),0);
});


test('확정 재고 0 이후 자동 거래처 전환은 종료된 요청을 내려놓고 지오팜에 정확히 한 번 전달',async()=>{
  const {run,json}=app();
  run(`state.orders=[state.orders[0]];ensureExtensionConnection=async()=>true;globalThis.payloads=[];window.postMessage=message=>payloads.push(message);markCartRequests(state.orders);const requests=loadPendingCartRequests();requests['order-0'].jobId='old';savePendingCartRequests(requests);
    globalThis.failure={source:'cloverorder-extension',type:'CLOVERORDER_ITEM_STATUS',jobId:'old',orderId:'order-0',supplier:'신덕',status:'failed',retryable:true,failureKind:'out_of_stock',stockConfirmed:true,stockAvailable:0,message:'실패사유: 재고0품절 · 재고 0'};
    extensionMessage({source:window,origin:window.location.origin,data:failure});`);
  await run('(async()=>{for(let i=0;i<30&&!payloads.length;i++)await Promise.resolve();})()');
  assert.deepEqual(json('payloads.map(message=>message.orders.map(order=>[order.id,order.supplier,order.pack,order.quantity]))'),[[['order-0','지오팜','30C',1]]]);
  assert.equal(run("pendingCartRequest('order-0').supplier"),'지오팜');
  run('extensionMessage({source:window,origin:window.location.origin,data:failure});');
  await run('(async()=>{for(let i=0;i<30&&!payloads.length;i++)await Promise.resolve();})()');
  assert.equal(run('payloads.length'),1);
  assert.equal(run('state.orders[0].cartedAt||""'),'');
});


test('응답 만료·확장 재연결 뒤에도 미확정 요청을 자동 재전송하지 않고 지연 증거로만 완료 복구',async()=>{
  const {run}=app();
  run(`state.orders=[state.orders[0]];ensureExtensionConnection=async()=>true;globalThis.sent=0;window.postMessage=()=>sent++;markCartRequests(state.orders);const requests=loadPendingCartRequests();requests['order-0'].jobId='late';requests['order-0'].expiresAt=Date.now()-1;savePendingCartRequests(requests);`);
  await run('sendCartOrders(state.orders)');
  assert.equal(run('sent'),0);
  assert.equal(run('state.orders[0].status'),'거래처 확인 필요');
  assert.equal(run('errorResolutionKind(state.orders[0])'),'cart-confirmation');
  run(`extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:'CLOVERORDER_CONFIRMED_CART_RESULTS',results:[{jobId:'late',orderId:'order-0',supplier:'신덕',status:'carted',cartConfirmed:true,code:'693902650',pack:'30C',quantity:1,cartProof:{kind:'quantity_delta',code:'693902650',pack:'30C',quantity:1}}]}});`);
  assert.equal(run('state.orders[0].cartedAt'),run('todayLocal()'));
});

test('거래처 연결 끊김 통지는 요청 서명을 보존하고 전체 담기 재전송을 막음',async()=>{
  const {run}=app();
  run(`state.orders=[state.orders[0]];ensureExtensionConnection=async()=>true;globalThis.sent=0;window.postMessage=()=>sent++;markCartRequests(state.orders);const r=loadPendingCartRequests();r['order-0'].jobId='job';savePendingCartRequests(r);extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:'CLOVERORDER_VENDOR_TAB_DISCONNECTED',jobId:'job',orderIds:['order-0']}});`);
  await run('sendCartOrders(state.orders)');
  assert.equal(run('sent'),0);
  assert.equal(run('state.orders[0].cartedAt||""'),'');
  assert.equal(run('loadPendingCartRequests()["order-0"].retired'),true);
  assert.equal(run('errorResolutionKind(state.orders[0])'),'cart-confirmation');
});

test('아셀리온 마스터 보정은 100C 기존 실패·품절·대체 거래처·불확실 상태를 신덕 신규 대기로 되돌리지 않음',()=>{
  const {run,json}=app();
  run(`repairAselionCatalog();state.orders.push({...state.orders[0],id:'old-100',pack:'100C',customPack:'100C',supplier:'백제약품',status:'전 도매처 품절',extensionMessage:'보험코드·100C 일치 재고 0',attemptedSuppliers:['신덕','지오팜','티제이팜','백제약품'],retryExhausted:true,supplierFailures:{백제약품:{kind:'out_of_stock',stockConfirmed:true}}});globalThis.before=JSON.stringify(state.orders);`);
  run('repairAselionCatalog();repairAselionCatalog();');
  assert.equal(run('JSON.stringify(state.orders)'),run('before'));
  assert.deepEqual(json('readyCartOrders(state.orders).map(order=>order.pack)'),['30C','300C']);
});

test('아셀리온 100C 기본 마스터·동일 코드가 있어도 초기 보정·동기화만으로 주문을 생성하지 않음',()=>{
  const {run,json}=app();
  run(`state.orders=[];state.master=[];repairAselionCatalog();globalThis.rows=state.master.map(masterToRow);replaceMasterRows(rows);mergeMasterRows(rows);repairAselionCatalog();`);
  assert.deepEqual(json('state.orders'),[]);
  assert.deepEqual(json('state.master[0].packs'),['100C','30C','300C']);
  assert.equal(run('state.master[0].supplier'),'신덕');
});

test('100C 원격 유입·outbox 복원은 동일 ID로 추적하고 같은 코드의 30C·300C를 덮어쓰지 않음',()=>{
  const {run,json}=app();
  run(`repairAselionCatalog();saveOrders(state.orders.map(order=>order.id));const row={id:'remote-100',drug_name:'아셀리온캡슐 100mg',unit:'100C',qty:1,wholesaler:'신덕',order_mode:'manual',status:'확정 · [INS:693902650]',work_date:todayLocal(),updated_at:new Date().toISOString()};globalThis.row100=row;mergeOrderRows([row]);mergeOrderRows([row]);saveOrders(['remote-100']);state.orders=loadLocalOrders(state.syncConfig.roomKey,currentOrderTombstones());repairAselionCatalog();`);
  assert.equal(run('state.orders.length'),3);
  assert.deepEqual(json('state.orders.map(o=>o.pack).sort()'),['100C','300C','30C']);
  const trace=json("orderArrivalTrace(state.orders.find(o=>o.id==='remote-100'))");
  assert.ok(trace.some(entry=>entry.source==='remote-merge'));
  assert.ok(trace.some(entry=>entry.source==='outbox-restore'));
  assert.ok(trace.every(entry=>entry.current.pack==='100C'));
  assert.equal(run("orderPrice(state.orders.find(o=>o.id==='order-0')).price"),5370);
  assert.equal(run("orderPrice(state.orders.find(o=>o.id==='order-1')).price"),53700);
});

test('명시적으로 삭제된 100C는 오래된 원격·outbox·캐시·마스터 보정으로 부활하지 않음',()=>{
  const {run,json}=app();
  run(`repairAselionCatalog();saveOrders(state.orders.map(order=>order.id));const order={...state.orders[0],id:'deleted-100',pack:'100C',customPack:'100C'};state.orders.push(order);globalThis.old100=orderToRow(order);saveOrders(['deleted-100']);markOrdersDeleted(['deleted-100']);mergeOrderRows([old100]);state.orders=loadLocalOrders(state.syncConfig.roomKey,currentOrderTombstones());replaceOrderRows([old100,...state.orders.map(orderToRow)]);repairAselionCatalog();`);
  assert.deepEqual(json('state.orders.map(order=>order.pack).sort()'),['300C','30C']);
});

test('100C 보정은 대체 거래처·담김 불확실·완료·수동 선택·규격별 설정을 모두 보존',()=>{
  const {run,json}=app();
  run(`repairAselionCatalog();state.orders=['지오팜','티제이팜','청원양행'].map((supplier,index)=>({...state.orders[0],id:'preserve-'+index,pack:'100C',supplier,status:index===2?'장바구니 담기 완료':'거래처 확인 필요',extensionMessage:'장바구니 반영을 확인하지 못했습니다.',attemptedSuppliers:['신덕'],retryExhausted:true,...(index===2?{cartedAt:todayLocal(),cartedSupplier:supplier,supplierManuallySelected:true}:{})}));globalThis.before=JSON.stringify(state.orders);state.master[0].supplier='신덕';state.master[0].packSettings={'100C':{supplier:'신덕',supplierOverride:true,manualWholesaler:true}};repairAselionCatalog();repairAselionCatalog();`);
  assert.equal(run('JSON.stringify(state.orders)'),run('before'));
  assert.deepEqual(json('state.orders.map(order=>order.pack)'),['100C','100C','100C']);
});

test('100C 명시 입력은 유지하며 진단 기록은 제한된 로컬 이력이고 주문을 임의 생성하지 않음',()=>{
  const {run,json,element}=app();
  run(`repairAselionCatalog();resetQuickOrderDialog=()=>{};globalThis.beforeIds=state.orders.map(order=>order.id);`);
  element('quick-order-name').value='아셀리온캡슐 100mg';element('quick-order-name').dataset.productId='aselion';
  element('quick-order-code').value='693902650';element('quick-order-pack').value='100C';element('quick-order-quantity').value='1';element('quick-order-supplier').value='신덕';
  run('addQuickOrder({preventDefault(){}});');
  const order=json("state.orders.find(order=>!beforeIds.includes(order.id))");
  assert.equal(order.pack,'100C');assert.equal(order.supplier,'신덕');
  assert.ok(json(`orderArrivalTrace(state.orders.find(item=>item.id===${JSON.stringify(order.id)}))`).some(entry=>entry.source==='quick-entry'));
  run(`globalThis.current=state.orders.find(order=>!beforeIds.includes(order.id));globalThis.before=JSON.stringify(state.orders);for(let i=0;i<110;i++)recordOrderArrival('quick-entry',{...current,id:'trace-'+i,password:'PRIVATE_PASSWORD',apiKey:'PRIVATE_KEY',scannedBarcode:'PRIVATE_BARCODE'},null,state.syncConfig.roomKey);`);
  assert.equal(run('JSON.stringify(state.orders)'),run('before'));
  assert.equal(run("JSON.parse(localStorage.getItem('cloverorder.arrival-trace.v1:'+state.syncConfig.roomKey)).length"),80);
  const diagnostic=run("JSON.stringify(buildCartDiagnostic(current,cartDiagnosticOrder(current),{}))");
  assert.equal(diagnostic.includes('PRIVATE_'),false);
  assert.equal(run("localStorage.getItem('cloverorder.arrival-trace.v1:'+state.syncConfig.roomKey).includes('PRIVATE_')"),false);
});


test('초기 캐시 복원 진단은 state 초기화 전에도 안전하고 원래 생성 원인으로 단정하지 않음',()=>{
  const seed={id:'cached-100',code:'693902650',name:'아셀리온캡슐 100mg',pack:'100C',quantity:1,supplier:'신덕',status:'확정',workDate:'2020-01-01'};
  const {storage}=app([['cloverorder.orders.cache.v1:clover',JSON.stringify([seed])]]);
  const trace=JSON.parse(storage.get('cloverorder.arrival-trace.v1:clover'));
  assert.equal(trace[0].source,'cache-restore');assert.equal(trace[0].orderId,'cached-100');assert.equal(trace[0].current.pack,'100C');
});

test('후시메드처럼 코드 있는 일반약의 명시적 최저가 설정은 마스터·저장·원격 수신·전송까지 유지',async()=>{
  const {run,json}=app();
  run(`state.master=[normalizeProduct({id:'otc',name:'후시메드연고 10g',code:'643600832',packs:['10g'],orderType:'lowest_price',lowestPriceCompare:true,supplier:'티제이팜'})];state.orders=[{...state.orders[0],id:'otc-order',productId:'otc',name:'후시메드연고 10g',code:'643600832',pack:'10g',customPack:'10g',supplier:'티제이팜',orderType:'lowest_price',lowestPriceCompare:true}];`);
  assert.equal(run('state.master[0].lowestPriceCompare'),true);
  run(`saveOrders(['otc-order']);globalThis.restored=remoteOrder(orderToRow(state.orders[0]));state.orders=[restored];ensureExtensionConnection=async()=>true;window.postMessage=message=>globalThis.sent=message;`);
  assert.equal(run('restored.lowestPriceCompare'),true);
  await run('sendCartOrders(state.orders)');
  assert.deepEqual(json('sent.orders.map(order=>[order.code,order.pack,order.lowestPriceCompare])'),[['643600832','10g',true]]);
});

test('유효 코드가 있어도 보험가가 없으면 자동 비교하고 양수 보험가의 급여약은 유지',()=>{
  const {run}=app();
  assert.equal(run("orderNeedsLowestPriceCompare({...state.orders[0],code:'643600832',lowestPriceCompare:false,orderType:'manual'})"),true);
  run("state.unitPrices['643600832|30C']={price:1000,date:todayLocal(),source:'수동'};");
  assert.equal(run("orderNeedsLowestPriceCompare({...state.orders[0],code:'643600832',lowestPriceCompare:false,orderType:'manual'})"),false);
  assert.equal(run("orderNeedsLowestPriceCompare({...state.orders[0],code:'643600832',lowestPriceCompare:true,orderType:'lowest_price'})"),true);
});

test('TJP 검색 응답 미확인은 담기 확인 필요로 표시하지 않고 검색 오류로 안내',()=>{
  const {run}=app();
  const detail='[티제이팜] 실제검색어: 643600832 / 검색건수: 미확인 / 실패사유: 로딩오류 · 티제이팜 검색 응답 오류 · 정상 빈 배열 응답을 확인하지 못했습니다.';
  assert.equal(run(`shortOrderFailureSummary(${JSON.stringify(detail)})`),'티제이팜 검색 응답 오류');
  assert.equal(run(`errorResolutionKind({extensionMessage:${JSON.stringify(detail)}})`),'search');
});

test('규격별 명시 비교 설정과 보험가 없는 다른 규격의 자동 비교를 함께 유지',()=>{
  const {run}=app();
  run(`state.master=[normalizeProduct({id:'otc',name:'후시메드연고',code:'643600832',packs:['10g','5g'],orderType:'manual',packSettings:{'10g':{orderType:'lowest_price',lowestPriceCompare:true},'5g':{orderType:'manual',lowestPriceCompare:false}}})];`);
  assert.equal(run("orderNeedsLowestPriceCompare({productId:'otc',code:'643600832',pack:'10g',supplier:'티제이팜'})"),true);
  assert.equal(run("orderNeedsLowestPriceCompare({productId:'otc',code:'643600832',pack:'5g',supplier:'티제이팜'})"),true);
  assert.equal(run("orderNeedsLowestPriceCompare({productId:'otc',code:'643600832',pack:'10g',supplier:'청원양행',lowestPriceCompare:true})"),true);
});

test('일반약 검색 오류 재시도는 비교 모드를 유지하고 명시 거래처 변경은 단일 담기로 전환',async()=>{
  for(const explicitSupplier of [false,true]){
    const {run}=app();
    run(`Object.assign(state.orders[0],{code:'643600832',name:'후시메드연고 10g',pack:'10g',supplier:'티제이팜',orderType:'lowest_price',lowestPriceCompare:true,extensionMessage:'티제이팜 검색 응답 오류'});ensureExtensionConnection=async()=>true;sendCartOrders=async orders=>globalThis.retried=orders[0];closeOrderErrorDialog=()=>{};`);
    await run(`retryOrderFromError('order-0',${explicitSupplier?"{supplier:'백제약품'}":"{manualSearchTerm:'후시메드연고'}"})`);
    assert.equal(run('retried.lowestPriceCompare'),!explicitSupplier);
    assert.equal(run('retried.orderType'),explicitSupplier?'manual':'lowest_price');
  }
});

test('최저가 설정을 사용자가 수동으로 바꾸면 오래된 비교 플래그를 다시 살리지 않음',()=>{
  const {run}=app();
  run(`state.orders[0].lowestPriceCompare=true;state.orders[0].orderType='lowest_price';state.master[0].lowestPriceCompare=true;state.master[0].orderType='lowest_price';updateOrderField('order-0','orderType','manual');`);
  assert.equal(run('state.orders[0].lowestPriceCompare'),false);
  assert.equal(run('state.master[0].lowestPriceCompare'),false);
});

function otcApp() {
  const fixture=app();
  fixture.run(`
    state.orders=[{...state.orders[0],productId:'husimed',code:'',name:'후시메드연고 10g',pack:'10g',customPack:'10g',quantity:2,supplier:'신덕',lowestPriceCompare:true}];
    markCartRequests(state.orders);
    globalThis.comparison={protocol:1,successCount:4,failureCount:0,winner:'백제약품',price:3200,code:'',pack:'10g',date:todayLocal(),offers:[{supplier:'백제약품',price:3200}]};
    globalThis.statusMessage={source:'cloverorder-extension',type:'CLOVERORDER_ITEM_STATUS',orderId:'order-0',supplier:'백제약품',comparisonComplete:true,priceComparison:comparison,executionVersion:'0.1.63',cartProof:{kind:'quantity_delta',code:'',pack:'10g',quantity:2},message:'최저가 거래처 확인'};
    globalThis.sendStatus=extra=>extensionMessage({source:window,origin:window.location.origin,data:{...statusMessage,...extra}});
  `);
  return fixture;
}

test('일반약 비교 완료 즉시 대기 거래처·단가·합계를 바꾸고 담기 완료까지 유지',()=>{
  const {run,json,element}=otcApp();
  run('updateBottomBar();');const count=element('cart-order-count').textContent;
  run(`sendStatus({status:'searching'});updateBottomBar();`);
  assert.equal(run('state.orders[0].supplier'),'백제약품');
  assert.equal(run('orderPrice(state.orders[0]).price'),3200);
  assert.deepEqual(json('summarizeOrderPrices(state.orders)'),{total:6400,unknown:1});
  assert.equal(run('loadPendingCartRequests()["order-0"].supplier'),'백제약품');
  assert.equal(element('cart-order-count').textContent,count);
  run(`sendStatus({status:'carted',cartConfirmed:true});updateBottomBar();`);
  assert.equal(run('state.orders[0].cartedSupplier'),'백제약품');
  assert.equal(run('orderPrice(state.orders[0]).price'),3200);
  assert.equal(element('cart-order-count').textContent,count);
});

test('일반약 비교 최종 확인 필요는 신덕 우선순위 재시도를 시작하지 않음',()=>{
  const {run}=otcApp();
  run(`globalThis.resends=0;sendCartOrders=()=>resends++;sendStatus({status:'manual_review',priceComparison:null,retryable:true,attemptedSuppliers:['신덕','지오팜','티제이팜','백제약품'],message:'최저가 자동 비교 확인 필요 · 신덕 검색0건'});`);
  assert.equal(run('resends'),0);assert.equal(run('state.orders[0].status'),'거래처 확인 필요');
  assert.equal(run('state.orders[0].cartedAt||""'),'');
});

test('최저가 배정 후 담기 미확인은 선택 거래처·단가를 유지하고 완료로 표시하지 않음',()=>{
  const {run}=otcApp();
  run(`sendStatus({status:'searching'});sendStatus({status:'manual_review',message:'장바구니 반영을 확인하지 못했습니다.',retryable:false});`);
  assert.equal(run('state.orders[0].supplier'),'백제약품');
  assert.equal(run('orderPrice(state.orders[0]).price'),3200);
  assert.equal(run('state.orders[0].status'),'거래처 확인 필요');
  assert.equal(run('state.orders[0].cartedAt||""'),'');
});

test('최저가 단가는 동일 코드·규격·거래처에만 적용되고 규격 변경 시 재사용하지 않음',()=>{
  const {run}=otcApp();
  run(`sendStatus({status:'searching',priceComparison:{...comparison,pack:'100g'}});`);
  assert.equal(run('state.orders[0].priceComparison'),null);
  assert.equal(run('state.orders[0].supplier'),'신덕');
  run(`sendStatus({status:'searching'});state.orders[0].pack='100g';`);
  assert.equal(run('orderPrice(state.orders[0])'),null);
  run(`state.orders[0].pack='10g';state.orders[0].supplier='지오팜';`);
  assert.equal(run('orderPrice(state.orders[0])'),null);
});

test('TJP 검색 전 미확인 차단만 다음 거래처 폴백 허용하고 일반 타임아웃은 유지',()=>{
  const {run}=app();
  assert.equal(run(`supplierFallbackReason('티제이팜 검색 미확인 · 동일 탭 재검색 차단 · 6초 타임아웃')`),true);
  assert.equal(run(`supplierFallbackReason('장바구니 반영 로딩 시간초과')`),false);
});


test('신덕 클릭 전 기준 저장 오류 36건은 미실행 대기로 복구하고 완료·실제 담김 미확인은 보존',()=>{
  const {run,json,element}=app();
  run(`
    globalThis.preflightError='[신덕] 실제검색어: 693900080 / 검색건수: 3 / 실패사유: 담기확인실패 · 담기 전 기준 수량을 저장하지 못해 중복 방지를 위해 담기를 중단했습니다. · 수동 확인 필요';
    state.orders=Array.from({length:36},(_,i)=>({...state.orders[0],id:'blocked-'+i,pack:i%2?'300C':'30C',quantity:i+1,status:'거래처 확인 필요',extensionMessage:preflightError,supplierFailures:{신덕:{kind:'unknown'}},retryExhausted:true}));
    state.orders.push({...state.orders[0],id:'completed',status:'장바구니 담기 완료',cartedAt:todayLocal()});
    state.orders.push({...state.orders[0],id:'uncertain',supplierFailures:{신덕:{kind:'cart_unconfirmed'}},extensionMessage:'행별 장바구니 버튼을 눌렀지만 요청 수량 증가를 확인하지 못했습니다.'});
    globalThis.before=state.orders.map(o=>[o.id,o.code,o.pack,o.quantity]);
    globalThis.posts=0;window.postMessage=()=>posts++;
    updateBottomBar();globalThis.toolbarCount=$('cart-order-count').textContent;
    globalThis.recovered=recoverPreCartCheckpointFailures(state.orders);
    updateBottomBar();
  `);
  assert.equal(run('recovered.length'),36);
  assert.deepEqual(json('state.orders.map(o=>[o.id,o.code,o.pack,o.quantity])'),json('before'));
  assert.equal(run('state.orders[36].cartedAt'),run('todayLocal()'));
  assert.equal(run('errorResolutionKind(state.orders[37])'),'cart-confirmation');
  assert.equal(element('cart-order-count').textContent,run('toolbarCount'));
  assert.equal(run('posts'),0);
});

test('신덕 저장 실패 36건은 사용자가 담기를 누르면 한 번만 전송하고 새 진행 중 요청은 잠금 유지',async()=>{
  const {run,json}=app();
  run(`
    state.orders=Array.from({length:36},(_,i)=>({...state.orders[0],id:'blocked-'+i,productId:'product-'+i,name:i===0?'트라젠타DUO':'올메텍',code:String(693900080+i),pack:'30T',quantity:1,supplier:'신덕',lowestPriceCompare:false,status:'거래처 확인 필요',extensionMessage:'담기 전 기준 수량을 저장하지 못해 중복 방지를 위해 담기를 중단했습니다.',supplierFailures:{신덕:{kind:'unknown'}}}));
    for(const order of state.orders)state.unitPrices[normalizeUnitPriceKey(order.code,order.pack)]={price:1000,date:todayLocal(),source:'수동'};
    ensureExtensionConnection=async()=>true;globalThis.payloads=[];window.postMessage=m=>payloads.push(m);
  `);
  await run(`sendCartOrders(state.orders,'신덕')`);
  assert.equal(run('payloads.length'),1);
  assert.equal(run('payloads[0].orders.length'),36);
  assert.equal(run('payloads[0].orders.every(o=>!o.lowestPriceCompare)'),true);
  assert.equal(run('Object.keys(loadPendingCartRequests()).length'),36);
  await run(`sendCartOrders(state.orders,'신덕')`);
  assert.equal(run('payloads.length'),1);
  assert.equal(json('state.orders.map(o=>o.extensionMessage)').some(Boolean),false);
});

test('준비 실패 문구가 남아도 새로 시작된 요청이나 실제 담김 미확인을 자동 해제하지 않음',()=>{
  const {run}=app();
  run(`
    state.orders=[state.orders[0]];const o=state.orders[0];
    o.extensionMessage='담기 전 기준 수량을 저장하지 못해 중복 방지를 위해 담기를 중단했습니다.';
    o.status='거래처 확인 필요';o.extensionAttemptAt=Date.now()-10000;
    markCartRequests(state.orders);
    globalThis.currentRequest=loadPendingCartRequests()[o.id];
    globalThis.recovered=recoverPreCartCheckpointFailures(state.orders);
  `);
  assert.equal(run('recovered.length'),0);
  assert.ok(run('pendingCartRequest(state.orders[0].id)'));
  assert.equal(run(`shortOrderFailureSummary(state.orders[0].extensionMessage)`),'거래처 담기 준비 오류');
  assert.equal(run(`errorResolutionKind({supplier:'신덕',supplierFailures:{신덕:{kind:'cart_unconfirmed'}},extensionMessage:state.orders[0].extensionMessage})`),'cart-confirmation');
});


test('신덕 담기 후 확인 실패는 규격 단어가 있어도 규격 불일치로 표시하지 않고 재전송 잠금 유지',()=>{
  const {run}=app();
  const detail='[신덕] 실제검색어: 642405190 / 검색건수: 1 / 실패사유: 담기확인실패 · 행별 장바구니 버튼을 눌렀지만 #cartList에서 같은 상품·규격의 요청 수량 증가를 확인하지 못했습니다. 장바구니를 확인하세요.';
  assert.equal(run(`shortOrderFailureSummary(${JSON.stringify(detail)})`),'신덕 담기확인실패');
  run(`state.orders[0].extensionMessage=${JSON.stringify(detail)};`);
  assert.equal(run('errorResolutionKind(state.orders[0])'),'cart-confirmation');
  assert.equal(run(`shortOrderFailureSummary('[신덕] 실패사유: 규격불일치 · 화면 300C / 요청 30C')`),'신덕 규격불일치');
});

test('같은 신덕 작업의 늦은 이전 품목 검색 상태가 진행 표시를 되돌리지 않음',()=>{
  const {run}=app();
  run(`markCartRequests(state.orders);const r=loadPendingCartRequests();for(const v of Object.values(r))v.jobId='job';savePendingCartRequests(r);globalThis.send=m=>extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:'CLOVERORDER_ITEM_STATUS',supplier:'신덕',jobId:'job',status:'searching',...m}});send({orderId:'order-1',searchSequence:2,searchToken:'b:2',message:'B 현재 검색'});send({orderId:'order-0',searchSequence:1,searchToken:'a:1',message:'A 이전 응답'});`);
  assert.equal(run('state.orders[1].extensionMessage'),'B 현재 검색');
  assert.notEqual(run('state.orders[0].extensionMessage'),'A 이전 응답');
});


test('대기 46건이 처리 잠금·담김 확인에 걸려도 대기 없음으로 안내하지 않음',async()=>{
  const {run}=app();
  run(`state.orders=Array.from({length:46},(_,i)=>({...state.orders[0],id:'pending-'+i,extensionMessage:'행별 장바구니 버튼을 눌렀지만 요청 수량 증가를 확인하지 못했습니다.',supplierFailures:{신덕:{kind:'cart_unconfirmed'}}}));globalThis.notices=[];toast=m=>notices.push(m);ensureExtensionConnection=async()=>true;`);
  await run(`sendCartOrders(state.orders)`);
  assert.equal(run(`notices.some(m=>/대기 주문이 없습니다|담을 주문이 없습니다/.test(m))`),false);
  assert.equal(run(`notices.some(m=>m.includes('46'))`),true);
});

test('사용자가 미반영을 확인한 재시도는 이전 cart_unconfirmed 판정을 해제하고 실제 전송',async()=>{
  const {run}=app();
  run(`state.orders=[state.orders[0]];state.orders[0].extensionMessage='장바구니 반영을 확인하지 못했습니다.';state.orders[0].supplierFailures={신덕:{kind:'cart_unconfirmed'}};window.confirm=()=>true;ensureExtensionConnection=async()=>true;globalThis.sent=[];window.postMessage=m=>sent.push(m);`);
  await run(`retryOrderFromError('order-0')`);
  assert.equal(run(`sent.filter(m=>m.type==='CLOVERORDER_APPROVED_MANUAL_ORDERS').length`),1);
});


test('확장이 미실행으로 확인한 46건만 잠금을 해제하고 연속 클릭은 한 번만 전송',async()=>{
  const {run,json}=app();
  run(`state.orders=Array.from({length:46},(_,i)=>({...state.orders[0],id:'pending-'+i,extensionMessage:'장바구니 반영을 확인하지 못했습니다.',supplierFailures:{신덕:{kind:'cart_unconfirmed'}}}));markCartRequests(state.orders);const r=loadPendingCartRequests();for(const v of Object.values(r))v.jobId='stopped';savePendingCartRequests(r);state.extensionQueueProtocol=1;ensureExtensionConnection=async()=>true;globalThis.sent=[];window.postMessage=m=>{if(m.type==='CLOVERORDER_CART_REQUEST_STATES')extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:m.type,requestId:m.requestId,result:{ok:true,items:m.orders.map(o=>({id:o.id,jobId:'stopped',state:'unexecuted'}))}}});else sent.push(m);};`);
  await run(`Promise.all([sendCartOrders(state.orders),sendCartOrders(state.orders)])`);
  assert.equal(run(`sent.filter(m=>m.type==='CLOVERORDER_APPROVED_MANUAL_ORDERS').length`),1);
  assert.equal(run(`sent[0].orders.length`),46);
  assert.equal(run(`state.orders.every(o=>!o.cartedAt&&errorResolutionKind(o)!=='cart-confirmation')`),true);
});

test('중단된 대기와 담기 시작 품목을 구분하고 오래된 중단·진행 통지는 새 잠금을 해제·연장하지 않음',()=>{
  const {run}=app();
  run(`markCartRequests(state.orders);const r=loadPendingCartRequests();for(const v of Object.values(r))v.jobId='new';savePendingCartRequests(r);globalThis.before=JSON.stringify(r);extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:'CLOVERORDER_VENDOR_TAB_DISCONNECTED',jobId:'old',orderIds:['order-0'],unexecutedOrderIds:['order-0']}});extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:'CLOVERORDER_QUEUE_PROGRESS',jobId:'old',supplier:'신덕',orderIds:['order-0']}});`);
  assert.equal(run(`JSON.stringify(loadPendingCartRequests())===before`),true);
  run(`extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:'CLOVERORDER_VENDOR_TAB_DISCONNECTED',jobId:'new',orderIds:['order-0','order-1'],unexecutedOrderIds:['order-0']}});`);
  assert.equal(run(`pendingCartRequest('order-0')`),null);
  assert.notEqual(run(`errorResolutionKind(state.orders[0])`),'cart-confirmation');
  assert.equal(run(`errorResolutionKind(state.orders[1])`),'cart-confirmation');
});

test('퇴역된 요청은 만료일이 미래여도 활성 전송 잠금으로 취급하지 않음',()=>{
  const {run}=app();run(`markCartRequests(state.orders);const r=loadPendingCartRequests();r['order-0'].retired=true;savePendingCartRequests(r);`);
  assert.equal(run(`pendingCartRequest('order-0')`),null);
});


test('작업 기록이 없어진 활성 잠금은 담김 확인으로 남기며 빈 메시지·실패 정보 없이도 자동 재전송하지 않음',async()=>{
  const {run}=app();
  run(`state.orders=[state.orders[0]];markCartRequests(state.orders);state.extensionQueueProtocol=1;ensureExtensionConnection=async()=>true;globalThis.sent=[];window.postMessage=m=>{if(m.type==='CLOVERORDER_CART_REQUEST_STATES')extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:m.type,requestId:m.requestId,result:{ok:true,items:[{id:'order-0',state:'unknown'}]}}});else sent.push(m);};`);
  await run(`sendCartOrders(state.orders)`);
  assert.equal(run(`sent.length`),0);
  assert.equal(run(`errorResolutionKind(state.orders[0])`),'cart-confirmation');
  assert.ok(run(`state.orders[0].extensionMessage.length`)>0);
  assert.equal(run(`loadPendingCartRequests()['order-0'].retired`),true);
});

test('대기 46건 중 이미 담긴 19건을 먼저 재확인해 완료 반영하고 미실행 27건만 전송',async()=>{
  const {run,json}=app();
  run(`state.orders=Array.from({length:46},(_,i)=>({...state.orders[0],id:'mixed-'+i,extensionMessage:'장바구니 반영을 확인하지 못했습니다.',supplierFailures:{신덕:{kind:'cart_unconfirmed'}}}));markCartRequests(state.orders);const r=loadPendingCartRequests();for(const v of Object.values(r))v.jobId='stopped';savePendingCartRequests(r);state.extensionQueueProtocol=1;state.extensionDiagnosticProtocol=1;ensureExtensionConnection=async()=>true;globalThis.events=[];window.postMessage=m=>{if(m.type==='CLOVERORDER_CART_REQUEST_STATES')extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:m.type,requestId:m.requestId,result:{ok:true,items:m.orders.map((o,i)=>({id:o.id,jobId:'stopped',state:i<19?'needs_confirmation':'unexecuted'}))}}});else if(m.type==='CLOVERORDER_ORDER_DIAGNOSTIC'){events.push({type:'read',id:m.order.id});const o=m.order;extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:m.type,requestId:m.requestId,result:{ok:true,receipt:{jobId:'stopped',orderId:o.id,supplier:o.supplier,status:'carted',cartConfirmed:true,code:o.code,pack:o.pack,quantity:o.quantity,cartProof:{kind:'quantity_delta',code:o.code,pack:o.pack,quantity:o.quantity}}}}});}else events.push({type:'send',orders:m.orders});};`);
  await run(`sendCartOrders(state.orders,'신덕')`);
  assert.equal(run(`state.orders.filter(o=>o.cartedAt).length`),19);
  assert.equal(run(`events.filter(e=>e.type==='send').length`),1);
  assert.deepEqual(json(`events.find(e=>e.type==='send').orders.map(o=>o.id)`),Array.from({length:27},(_,i)=>'mixed-'+(i+19)));
  assert.equal(run(`events.findIndex(e=>e.type==='send')`),19,'all read-only checks must precede new additions');
});

test('이 기기에 요청 기록이 없어도 동기화된 실제 시도 ID로 재확인하며 새 추가 이후의 옛 ID는 사용하지 않음',async()=>{
  const {run}=app();
  run(`state.orders=[state.orders[0]];Object.assign(state.orders[0],{lastAddedAt:10000,extensionAttemptAt:12000,extensionAttemptJobId:'stored-attempt'});state.extensionDiagnosticProtocol=1;state.extensionVersion='0.1.68';ensureExtensionConnection=async()=>true;globalThis.sent=[];window.postMessage=m=>{sent.push(m);extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:m.type,requestId:m.requestId,result:{ok:true}}});};`);
  await run(`requestCartDiagnostic(cartDiagnosticOrder(state.orders[0]))`);
  assert.equal(run(`sent[0].jobId`),'stored-attempt');
  run(`state.orders[0].lastAddedAt=30000`);
  assert.equal(run(`cartDiagnosticJobId(state.orders[0])`),'');
});

test('일괄 재확인에서 다른 규격 영수증·미확인 응답은 완료나 재전송으로 바꾸지 않고 원인을 남김',async()=>{
  const {run}=app();
  run(`state.orders=[state.orders[0]];Object.assign(state.orders[0],{extensionMessage:'장바구니 반영을 확인하지 못했습니다.',supplierFailures:{신덕:{kind:'cart_unconfirmed'}}});state.extensionDiagnosticProtocol=1;ensureExtensionConnection=async()=>true;globalThis.sent=[];requestCartDiagnostic=async o=>({ok:true,reason:'실제 목록은 읽었지만 다른 규격입니다.',receipt:{jobId:'old',orderId:o.id,supplier:o.supplier,status:'carted',cartConfirmed:true,code:o.code,pack:'300C',quantity:o.quantity,cartProof:{kind:'quantity_delta',code:o.code,pack:'300C',quantity:o.quantity}}});window.postMessage=m=>sent.push(m);`);
  await run(`sendCartOrders(state.orders,'신덕')`);
  assert.equal(run(`state.orders[0].cartedAt`),undefined);
  assert.equal(run(`sent.length`),0);
  assert.match(run(`state.orders[0].extensionMessage`),/다른 규격/);
});


test('일괄 재확인을 기다리는 중 새 요청이 시작되면 옛 영수증으로 완료 처리하거나 새 잠금을 지우지 않음',async()=>{
  const {run}=app();
  run(`state.orders=[state.orders[0]];state.orders[0].extensionMessage='장바구니 반영을 확인하지 못했습니다.';state.extensionDiagnosticProtocol=1;requestCartDiagnostic=expected=>new Promise(resolve=>{globalThis.deliver=()=>resolve({ok:true,receipt:{jobId:'old',orderId:expected.id,supplier:expected.supplier,status:'carted',cartConfirmed:true,code:expected.code,pack:expected.pack,quantity:expected.quantity,cartProof:{kind:'quantity_delta',code:expected.code,pack:expected.pack,quantity:expected.quantity}}});});globalThis.pendingRecovery=reconcileSelectedUnconfirmedCarts(state.orders);markCartRequests(state.orders);const r=loadPendingCartRequests();r['order-0'].jobId='new';savePendingCartRequests(r);deliver();`);
  const result=await run(`pendingRecovery`);
  assert.equal(result.recovered,0);
  assert.equal(run(`state.orders[0].cartedAt`),undefined);
  assert.equal(run(`pendingCartRequest('order-0').jobId`),'new');
});


test('중단 작업 조회가 unknown이어도 원래 실패 원문을 공통 안내로 덮어쓰지 않고 실제 재확인 원인을 덧붙임',async()=>{
  const {run}=app();
  run(`state.orders=[state.orders[0]];state.orders[0].extensionMessage='[신덕] 실제검색어: 693902650 / 실패사유: 담기확인실패 · 실제 원래 상세 오류';markCartRequests(state.orders);state.extensionQueueProtocol=1;state.extensionDiagnosticProtocol=1;ensureExtensionConnection=async()=>true;requestCartDiagnostic=async()=>({ok:true,reason:'저장된 기준 수량과 실제 수량 증가 불일치',job:{error:'거래처에서 읽은 상세 실패 원문'}});window.postMessage=m=>{if(m.type==='CLOVERORDER_CART_REQUEST_STATES')extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:m.type,requestId:m.requestId,result:{ok:true,items:[{id:'order-0',state:'unknown'}]}}});};`);
  await run(`sendCartOrders(state.orders,'신덕')`);
  assert.match(run(`state.orders[0].extensionMessage`),/실제 원래 상세 오류/);
  assert.match(run(`state.orders[0].extensionMessage`),/거래처에서 읽은 상세 실패 원문/);
  assert.match(run(`state.orders[0].extensionMessage`),/저장된 기준 수량과 실제 수량 증가 불일치/);
  assert.equal(run(`state.orders[0].cartedAt`),undefined);
});

test('삭제 동기화: 원격 삭제는 캐시·전송 큐·스캔 대기에서도 즉시 제거',()=>{
  const {run,json,storage}=app();
  run(`saveOrders(state.orders.map(o=>o.id));state.duplicateQueue=[{...state.orders[0]}];persistIncomingOrderQueue();state.monthOrders=[{...state.orders[0]}];applyOrderEventNow({eventType:'UPDATE',new:{id:'order-0',room_key:state.syncConfig.roomKey,deleted_at:'2026-12-31T00:00:00Z'}});`);
  assert.deepEqual(json('state.orders.map(o=>o.id)'),['order-1']);
  assert.deepEqual(json('loadPendingOrderUpserts(state.syncConfig.roomKey).map(r=>r.order.id)'),['order-1']);
  assert.deepEqual(json('loadOrderOutboxState(state.syncConfig.roomKey).incoming'),[]);
  assert.deepEqual(json('state.monthOrders'),[]);
  assert.deepEqual(JSON.parse(storage.get('cloverorder.orders.cache.v1:clover')).map(o=>o.id),['order-1']);
  run(`mergeOrderRows([{id:'order-0',drug_name:'아셀리온캡슐 100mg',unit:'30C',qty:1,work_date:todayLocal(),status:'확정'}]);`);
  assert.deepEqual(json('state.orders.map(o=>o.id)'),['order-1']);
});

test('삭제 동기화: 서버 부재는 제거하되 새 미전송은 유지하고 출처 불명 옛 큐는 원본 보관',async()=>{
  const {run,json,storage}=app();
  run(`state.orders[0].syncServerUpdatedAt='2026-12-30T00:00:00Z';state.orders[1].syncLocalCreate=true;state.orders.push({...state.orders[0],id:'legacy',syncServerUpdatedAt:''});saveOrders(state.orders.map(o=>o.id));state.orders.push({...state.orders[0],id:'future-cache',updatedAt:'2099-01-01T00:00:00Z'});readServerOrdersByIds=async()=>[];`);
  await run(`reconcileServerOrderPresence(['order-0','order-1','legacy','future-cache'])`);
  assert.deepEqual(json('state.orders.map(o=>o.id)'),['order-1']);
  assert.deepEqual(json('loadPendingOrderUpserts(state.syncConfig.roomKey).map(r=>r.order.id)'),['order-1']);
  assert.equal(run(`loadOrderOutboxState(state.syncConfig.roomKey).pending.find(r=>r.order.id==='legacy').blockedMissing`),true);
  assert.deepEqual(JSON.parse(storage.get('cloverorder.orders.cache.v1:clover')).map(o=>o.id),['order-1']);
  run(`state.orders=loadLocalOrders(state.syncConfig.roomKey,currentOrderTombstones());`);
  assert.deepEqual(json('state.orders.map(o=>o.id)'),['order-1']);
});

test('삭제 동기화: 무효 UPDATE는 성공 처리하지 않고 다른 저장 실패에도 완료된 삭제는 유지',async()=>{
  const {run,json}=app();
  run(`state.syncClient={from:()=>({update:()=>({in:()=>({eq:async()=>({error:null})})})})};state.syncSoftDelete.pharmacy_orders=true;readServerOrdersByIds=async()=>[{id:'deleted',deleted_at:null}];`);
  await assert.rejects(run(`syncOrderDeletes(['deleted'])`),/서버 삭제 반영/);
  run(`globalThis.operations=[];ensureSyncFeatures=async()=>{};syncOrderDeletes=async ids=>operations.push(['delete',...ids]);syncOrderRows=async()=>{operations.push(['upsert']);throw Error('저장 실패');};state.syncPendingDeletes.add('deleted');persistPendingOrderDeletes();state.syncPendingOrders.add('order-0');`);
  await assert.rejects(run('flushPendingOrderSync()'),/저장 실패/);
  assert.deepEqual(json('operations'),[['delete','deleted'],['upsert']]);
  assert.deepEqual(json('[...loadPendingOrderDeletes(state.syncConfig.roomKey)]'),[]);
  assert.equal(run(`state.syncPendingOrders.has('order-0')`),true);
});

test('삭제 동기화: 전날 완료는 오늘 화면에서만 숨기고 서버 삭제·삭제표시는 만들지 않음',()=>{
  const {run,json}=app();
  run(`todayLocal=()=> '2026-12-31';Object.assign(state.orders[0],{workDate:'2026-12-30',cartedAt:'2026-12-30'});state.orders[1].workDate=todayLocal();deleteOrdersByIds=()=>{throw Error('자동 서버 삭제 금지');};cleanupPreviousCompletedOrders();`);
  assert.deepEqual(json('state.orders.map(o=>o.id)'),['order-1']);
  assert.deepEqual(json('[...currentOrderTombstones()]'),[]);
  assert.deepEqual(json('[...state.syncPendingDeletes]'),[]);
});

test('서버 재동기화: 구독만 성공해도 조회 오류·끊긴 소켓·전송 대기는 초록불 금지',()=>{
  const {run,element}=app();
  run(`state.syncConfig.anonKey='test-only';state.syncChannel={state:'joined'};state.syncClient={realtime:{isConnected:()=>true}};state.syncRealtimeStatus='SUBSCRIBED';state.syncSnapshotReady=true;syncStatus();`);
  assert.equal(run('state.syncReady'),true);assert.equal(element('local-badge-text').textContent,'실시간 동기화 O');
  run(`state.syncDataError='조회 실패';syncStatus();`);
  assert.equal(run('state.syncReady'),false);assert.equal(element('local-badge-text').textContent,'실시간 동기화 X');assert.match(element('local-badge').title,/서버 동기화 오류/);
  run(`state.syncDataError='';state.syncClient.realtime.isConnected=()=>false;syncStatus();`);
  assert.equal(run('state.syncReady'),false);
  run(`state.syncClient.realtime.isConnected=()=>true;state.syncRealtimeStatus='TIMED_OUT';syncStatus();`);
  assert.equal(run('state.syncReady'),false);
  run(`state.syncRealtimeStatus='SUBSCRIBED';state.syncChannel.state='errored';syncStatus();`);
  assert.equal(run('state.syncReady'),false);
  run(`state.syncChannel.state='joined';state.syncPendingOrders.add('pending');syncStatus();`);
  assert.equal(run('state.syncReady'),false);assert.equal(element('local-badge-text').textContent,'실시간 동기화 X');assert.match(element('local-badge').title,/전송 대기/);
  run(`state.syncPendingOrders.clear();state.deferredRemoteEvents=[{kind:'orderRows'}];syncStatus();`);
  assert.equal(run('state.syncReady'),false);assert.equal(element('local-badge-text').textContent,'실시간 동기화 X');assert.match(element('local-badge').title,/반영 대기/);
});

test('서버 재동기화: 다른 창의 최신 outbox 수량·신규 품목을 옛 메모리로 덮지 않음',async()=>{
  const {run,json}=app();
  run(`state.orders=[state.orders[0]];saveOrders(['order-0']);const key=ORDER_OUTBOX_PREFIX+state.syncConfig.roomKey;const outbox=loadOrderOutboxState(state.syncConfig.roomKey);outbox.pending[0].order.quantity=3;outbox.pending.push({revision:'sibling-new',order:{...outbox.pending[0].order,id:'sibling-new',quantity:1}});localStorage.setItem(key,JSON.stringify(outbox));globalThis.remoteRow={...orderToRow(state.orders[0]),qty:1};mergeOrderRows([remoteRow]);`);
  assert.equal(run('state.orders[0].quantity'),3);
  run(`replaceOrderRows([remoteRow],Date.now()+10000);`);
  assert.deepEqual(json('state.orders.map(o=>[o.id,o.quantity]).sort()'),[['order-0',3],['sibling-new',1]]);
  run(`state.orders.find(o=>o.id==='order-0').quantity=1;globalThis.sentRows=[];reconcileServerOrderPresence=async()=>{};state.syncClient={from:()=>({upsert:rows=>{sentRows=rows;return{select:async()=>({data:rows,error:null})};}})};`);
  await run(`syncOrderRows(['order-0','sibling-new'])`);
  assert.deepEqual(json('sentRows.map(row=>[row.id,row.qty]).sort()'),[['order-0',3],['sibling-new',1]]);
});

test('서버 재동기화: 서버 조회 성공 후에만 캐시 교체, 옛 큐 보관, 서버 쓰기 없음',async()=>{
  const {run,json,storage,element}=app();
  run(`saveOrders(state.orders.map(o=>o.id));state.syncConfig.anonKey='test-only';globalThis.serverMaster=masterToRow(state.master[0]);globalThis.serverOrder={...orderToRow(state.orders[1]),id:'server-only',qty:2};
    state.syncClient={from:table=>{const filters={};const q={select:()=>q,eq:(k,v)=>{filters[k]=v;return q;},gte:()=>q,lt:()=>{filters.past=true;return q;},or:()=>q,order:()=>q,range:()=>q,then:(resolve,reject)=>Promise.resolve({data:table==='pharmacy_master'?[serverMaster]:filters.past?[]:[serverOrder],error:null}).then(resolve,reject),upsert:()=>{throw Error('서버 쓰기 금지');},delete:()=>{throw Error('서버 삭제 금지');},update:()=>{throw Error('서버 변경 금지');}};return q;}};
    ensureSyncClient=async()=>state.syncClient;ensureSyncFeatures=async()=>{};ensureRealtimeChannel=async()=>{state.syncChannel={state:'joined'};state.syncRealtimeStatus='SUBSCRIBED';return state.syncChannel;};globalThis.pendingReadCalls=0;readServerOrdersByIds=async()=>{pendingReadCalls++;return[];};flushPendingOrderSync();`);
  assert.equal(await run('resyncFromServer()'),true);
  assert.equal(run('pendingReadCalls'),0);
  assert.deepEqual(json('state.orders.map(o=>[o.id,o.quantity,o.pack])'),[['server-only',2,'300C']]);
  assert.deepEqual(json('loadPendingOrderUpserts(state.syncConfig.roomKey)'),[]);
  const backups=JSON.parse(storage.get('cloverorder.server-resync-backup.v1:clover'));
  assert.equal(backups.at(-1).orders.length,2);assert.equal(backups.at(-1).outbox.pending.length,2);
  assert.deepEqual(JSON.parse(storage.get('cloverorder.orders.cache.v1:clover')).map(o=>o.id),['server-only']);
  assert.equal(element('sync-from-server').disabled,false);
});

test('서버 재동기화: 조회 실패 시 기존 주문·미전송 큐·캐시 보존',async()=>{
  const {run,json,storage}=app();
  run(`saveOrders(state.orders.map(o=>o.id));state.syncConfig.anonKey='test-only';ensureSyncClient=async()=>({});ensureSyncFeatures=async()=>{};fetchAllSupabaseRows=async()=>{throw Error('연결 실패');};state.syncClient={from:()=>({select(){return this;},eq(){return this;},lt(){return this;},or(){return this;},order(){return this;},then:resolve=>Promise.resolve({data:[],error:null}).then(resolve)})};ensureSyncClient=async()=>state.syncClient;`);
  const previous=json('loadOrderOutboxState(state.syncConfig.roomKey)');
  assert.equal(await run('resyncFromServer()'),false);
  assert.equal(run('state.orders.length'),2);
  assert.deepEqual(json('loadOrderOutboxState(state.syncConfig.roomKey)'),previous);
  assert.equal(storage.has('cloverorder.server-resync-backup.v1:clover'),false);
  assert.equal(run('state.syncReady'),false);
});

test('공통 비교 분류·전달: 팔팔정·액티피드정·신규 품목은 이름 예외 없이 자동, 급여약은 일반 경로',async()=>{
  const {run,json}=app();
  run(`state.master=[];state.orders=[
    {id:'rx-uninsured',name:'팔팔정 50mg',code:'',pack:'4T'},
    {id:'otc-zero',name:'액티피드정',code:'643600001',pack:'1000T'},
    {id:'new-uncoded',name:'신규검증정 7.5mg',code:'INVALID',pack:'12정'},
    {id:'insured',name:'급여검증정 10mg',code:'123456789',pack:'30T'}
  ].map(o=>({...o,quantity:1,supplier:'신덕',orderType:'manual',lowestPriceCompare:false,supplierManuallySelected:true,status:'확정',workDate:todayLocal()}));
  state.unitPrices[normalizeUnitPriceKey('643600001','1000T')]={price:0,date:todayLocal(),source:'수동'};
  state.unitPrices[normalizeUnitPriceKey('123456789','30T')]={price:1000,date:todayLocal(),source:'수동'};
  ensureExtensionConnection=async()=>true;window.postMessage=m=>globalThis.commonPayload=m;`);
  assert.deepEqual(json('state.orders.map(orderNeedsLowestPriceCompare)'),[true,true,true,false]);
  await run('sendCartOrders(state.orders)');
  assert.deepEqual(json('commonPayload.orders.map(o=>[o.id,o.lowestPriceCompare,o.insurancePrice])'),[['rx-uninsured',true,null],['otc-zero',true,0],['new-uncoded',true,null],['insured',false,1000]]);
  run(`state.master=[normalizeProduct({id:'insured-master',code:'123456789',name:'급여검증정 10mg',packs:['30T'],lowestPriceCompare:true})];`);
  assert.equal(run(`orderNeedsLowestPriceCompare({...state.orders[3],productId:'insured-master'})`),true);
  run(`state.master=[normalizeProduct({id:'container-product',name:'신규용기검증정',code:'',packs:['500T'],packSettings:{'500T':{defaultContainer:'bottle'}}})];state.orders=[{id:'container-order',productId:'container-product',name:'신규용기검증정',code:'',pack:'500T',quantity:1,supplier:'신덕',workDate:todayLocal(),status:'확정'}];`);
  await run('sendCartOrders(state.orders)');
  assert.equal(run('commonPayload.orders[0].preferredContainer'),'bottle');assert.equal(run('commonPayload.orders[0].allowUniqueContainer'),false);
  assert.equal(run("normalizePackSettings(state.master[0].packSettings)['500T'].defaultContainer"),'bottle');

});

test('공통 비교 구버전 확장 차단은 급여약 일반 담기를 막지 않음',async()=>{
  const {run,json}=app();
  run(`state.orders=[{...state.orders[0],id:'insured'},{...state.orders[1],id:'uninsured',code:'',name:'신규검증정',pack:'4T'}];state.unitPrices['693902650|30C']={price:5370,date:todayLocal(),source:'수동'};state.extensionCommonComparisonProtocol=0;ensureExtensionConnection=async()=>true;window.postMessage=m=>globalThis.sentMixed=m;`);
  await run('sendCartOrders(state.orders)');
  assert.deepEqual(json('sentMixed.orders.map(o=>o.id)'),['insured']);
  assert.equal(run(`state.orders.find(o=>o.id==='uninsured').extensionMessage.includes('0.1.87')`),true);
});

test('공통 비교 단가는 재조회 뒤에도 유지하고 보험가로 저장하지 않아 다음 비교가 꺼지지 않음',()=>{
  const {run}=otcApp();
  run(`sendStatus({status:'searching'});globalThis.savedRow=orderToRow(state.orders[0]);state.orders=[remoteOrder(savedRow,new Map())];`);
  assert.equal(run('orderPrice(state.orders[0]).price'),3200);
  assert.equal(run('unitPriceFor(state.orders[0].code,state.orders[0].pack)'),null);
  assert.equal(run('orderNeedsLowestPriceCompare(state.orders[0])'),true);
  run(`rememberComparisonPrice(state.orders[0],null);state.orders[0].priceComparison=null;`);
  assert.equal(run('orderPrice(state.orders[0])'),null);
});


test('비교 진단은 빈 중간 신호·서버 재조회 후에도 성공 후보를 유지하고 미배정 확인 대기는 실행 큐에서 제외',async()=>{
  const {run,json}=app();
  run(`
    repairAselionCatalog();state.orders=state.orders.slice(0,1);state.orders[0].lastAddedAt=1700000000000;
    globalThis.hold={...state.orders[0],id:'held',supplier:'',sourceDevice:getDeviceId(),confirmationPending:true,extensionMessage:'장바구니 반영을 확인하지 못했습니다.',status:'거래처 확인 필요'};
    state.orders.push(hold);globalThis.holdBefore=JSON.stringify(hold);globalThis.recoveredIds=[];
    recoverStoppedCartOrders=async orders=>recoveredIds.push(...orders.map(o=>o.id));reconcileSelectedUnconfirmedCarts=async()=>({recovered:0});
    ensureExtensionConnection=async()=>true;window.postMessage=m=>globalThis.sent=m;
  `);
  await run('sendCartOrders(state.orders)');
  assert.deepEqual(json('sent.orders.map(o=>o.id)'),['order-0']);assert.deepEqual(json('recoveredIds'),['order-0']);
  assert.equal(run('JSON.stringify(hold)'),run('holdBefore'));assert.equal(run('readyCartOrders(state.orders).length'),1);
  run(`
    state.orders[0].lowestPriceCompare=true;markCartRequests([state.orders[0]]);
    const requests=loadPendingCartRequests();requests['order-0'].jobId='batch-074';savePendingCartRequests(requests);
    globalThis.checks=FALLBACK_SUPPLIERS.map(supplier=>({supplier,status:supplier==='티제이팜'?'failed':'ok',kind:supplier==='티제이팜'?'query_failed':'offer',reason:supplier==='티제이팜'?'조회 시간초과':'',candidates:supplier==='티제이팜'?[]:[{name:'신규검증정',pack:'30T',price:2000,stock:10,password:'PRIVATE_VALUE'}]}));
    globalThis.send=m=>extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:'CLOVERORDER_ITEM_STATUS',orderId:'order-0',supplier:'신덕',jobId:'batch-074',executionVersion:'0.1.74',status:'searching',...m}});
    send({comparisonDiagnostics:checks});send({comparisonDiagnostics:[]});
  `);
  assert.equal(run('comparisonDiagnosticsFor(state.orders[0]).length'),4);
  assert.equal(run("comparisonDiagnosticsFor(state.orders[0]).find(c=>c.supplier==='백제약품').candidates[0].price"),2000);
  run(`send({status:'manual_review',comparisonComplete:true,comparisonDiagnostics:[],message:'실패사유: 비교보류 · 4곳 조회 성공 3 / 실패 1 · 티제이팜: 조회 시간초과',retryable:false});globalThis.row=orderToRow(state.orders[0]);state.orders=[remoteOrder(row,new Map())];`);
  const diagnostic=json('buildCartDiagnostic(state.orders[0],cartDiagnosticOrder(state.orders[0]),{})');
  assert.equal(diagnostic.comparisonDiagnostics.length,4);
  assert.equal(diagnostic.comparisonDiagnostics.filter(c=>c.status==='ok').length,3);
  assert.deepEqual(diagnostic.comparisonDiagnostics[0].candidates[0],{name:'신규검증정',pack:'30T',price:2000,stock:10});
  assert.equal(JSON.stringify(diagnostic).includes('PRIVATE_VALUE'),false);
  run(`state.orders[0].pack='100T';state.orders[0].comparisonDiagnostics=[];`);
  assert.deepEqual(json('comparisonDiagnosticsFor(state.orders[0])'),[]);
});


test('0.1.77 기본 용기는 품목+포장 수량별 보존·전달하며 미지정과 무관은 구분',async()=>{
  const {run,json}=app();run(`
    state.master=[normalizeProduct({id:'a',name:'신규검증정',code:'',packs:['30T','300T'],packSettings:{'30T':{defaultContainer:'ptp'},'300T':{defaultContainer:'any'}}}),normalizeProduct({id:'b',name:'다른검증정',code:'',packs:['30T'],packSettings:{'30T':{defaultContainer:'bottle'}}})];
    globalThis.saved=JSON.stringify(state.master);state.master=JSON.parse(saved).map(normalizeProduct);
    state.orders=[['a','30T'],['a','300T'],['b','30T'],['a','500T']].map(([productId,pack],i)=>({id:'scope-'+i,productId,name:state.master.find(p=>p.id===productId).name,code:'',pack,quantity:1,supplier:'신덕',status:'확정',workDate:todayLocal()}));ensureExtensionConnection=async()=>true;window.postMessage=m=>globalThis.sentScope=m;
  `);
  await run('sendCartOrders(state.orders)');assert.deepEqual(json('sentScope.orders.map(o=>o.preferredContainer)'),['ptp','any','bottle','']);assert.equal(run('sentScope.orders.some(o=>o.allowUniqueContainer)'),false);
  assert.equal(run("packSettingsFor(state.master[0],'30T').defaultContainer"),'ptp');assert.equal(run("packSettingsFor(state.master[0],'300T').defaultContainer"),'any');
});


test('청원 0.1.79 카드 요약은 시간초과/미완료를 이전 검색0건 문구보다 우선하고 정상 0건은 유지',()=>{
  const {run}=app();
  const errors=['[청원양행] 시간초과 · 상품조회 결과 로딩 시간이 초과되었습니다. 이전 행을 검색 0건으로 처리하지 않았습니다.','[청원양행] 실패사유: 검색0건 · 실제 원인: 상품조회 결과 로딩 시간초과','[청원양행] 타임아웃 · 검색건수: 0'];
  for(const error of errors)assert.equal(run(`shortOrderFailureSummary(${JSON.stringify(error)})`),'청원양행 로딩 시간초과');
  assert.equal(run(`shortOrderFailureSummary('[청원양행] 로딩 미완료 · 이전 조회 행 미갱신')`),'청원양행 로딩 미완료');
  assert.equal(run(`shortOrderFailureSummary('[청원양행] 실패사유: 검색0건')`),'청원양행 검색0건');
});


test('큐 준비는 처음 1.5초 배너를 숨기고 버튼만 비활성, 지연 시 진행·중지 표시',async()=>{
  const {run,element}=app();
  run(`globalThis.releasePrepare=null;ensureExtensionConnection=()=>new Promise(r=>releasePrepare=r);globalThis.prepareResult=sendCartOrders(state.orders,'신덕');`);
  assert.equal(element('cart-progress').hidden,true);assert.equal(element('send-cart-orders').disabled,true);
  run(`cartPreparation.startedAt=Date.now()-400;renderCartProgress();`);assert.equal(element('cart-progress').hidden,true);
  run(`cartPreparation.startedAt=Date.now()-1600;renderCartProgress();`);assert.equal(element('cart-progress').hidden,false);assert.match(element('cart-progress-label').textContent,/시작 준비 중.*경과 1초/);
  run(`cartPreparation.startedAt=Date.now()-5000;cartProgressState={current:{supplier:'청원양행',name:'앞선 큐검증정'}};renderCartProgress();`);
  assert.match(element('cart-progress-label').textContent,/현재 청원양행 · 앞선 큐검증정 실행 중.*완료 후 진행.*경과 5초/);
  run(`cartPreparation.cancelled=true;cartProgressState=null;releasePrepare(true);`);await run('prepareResult');
});

test('큐 0.1.81: 준비 중 중지는 지연된 전송을 막고, 확실한 미실행만 다시 실행 가능',async()=>{
  const {run,json}=app();
  run(`globalThis.posts=[];window.postMessage=m=>{posts.push(m);if(m.type==='CLOVERORDER_STOP_CART_QUEUE')pendingCartDiagnostics.get(m.requestId)({ok:true,jobs:[]});};state.extensionQueueControlProtocol=1;globalThis.releasePrepare=null;ensureExtensionConnection=()=>new Promise(r=>releasePrepare=r);globalThis.prepareResult=sendCartOrders(state.orders);`);
  await run('stopCartQueue()');run('releasePrepare(true)');await run('prepareResult');
  assert.equal(run(`posts.some(m=>m.type==='CLOVERORDER_APPROVED_MANUAL_ORDERS')`),false);
  run(`markCartRequests(state.orders);const req=loadPendingCartRequests();Object.values(req).forEach(r=>r.jobId='stopped');savePendingCartRequests(req);applyStoppedCartQueue([{jobId:'stopped',orderIds:['order-0','order-1'],unexecutedOrderIds:['order-1'],message:'사용자 중지'}]);`);
  assert.deepEqual(json('state.orders.map(o=>[o.id,o.status])'),[['order-0','거래처 확인 필요'],['order-1','확정']]);
  assert.match(run('state.orders[0].extensionMessage'),/담기확인필요.*자동 재전송하지 않습니다/);assert.equal(run(`pendingCartRequest('order-1')`),null);
  run(`ensureExtensionConnection=async()=>true;recoverStoppedCartOrders=async()=>{};reconcileSelectedUnconfirmedCarts=async()=>({recovered:0});`);
  await run("sendCartOrders([state.orders[1]],'신덕')");
  assert.deepEqual(json(`posts.find(m=>m.type==='CLOVERORDER_APPROVED_MANUAL_ORDERS').orders.map(o=>o.id)`),['order-1']);
});


test('티제이팜 0.1.82: 완료 카드에 평택센터 익일배송과 분당/평택 수량 표시, 다른 품목은 기존 표시 유지',()=>{
  const {run}=app();run(`state.orders[0].cartedAt=todayLocal();state.orders[0].extensionMessage='티제이팜 장바구니 수량 반영 확인 · 평택센터 출고(익일배송) · 분당 0 / 평택 1';`);
  assert.match(run('extensionFailureMarkup(state.orders[0])'),/평택센터 출고\(익일배송\) · 분당 0 \/ 평택 1/);
  run(`state.orders[0].extensionMessage='장바구니 담기 완료';`);assert.equal(run('extensionFailureMarkup(state.orders[0])'),'');
});

test('약품 설정 0.1.83: 삭제 취소는 유지, 확인 1회 뒤 정확한 ID만 기존 서버 소프트 삭제·검증하고 주문은 유지',async()=>{
  const {run,json}=app();
  run(`state.master=[normalizeProduct({id:'target',name:'설정검증정',packs:['30T','300T']}),normalizeProduct({id:'other',name:'설정검증정',packs:['500T']})];
    state.syncPendingMasters=new Set(['target','other']);state.syncConfig.anonKey='';globalThis.calls=[];globalThis.confirms=[];window.confirm=text=>{confirms.push(text);return false;};
    globalThis.originalOrders=JSON.stringify(state.orders);`);
  assert.equal(await run(`deleteMasterProduct('target')`),false);assert.deepEqual(json('state.master.map(p=>p.id)'),['target','other']);assert.equal(run('confirms.length'),1);
  run(`window.confirm=text=>{confirms.push(text);return true;};ensureSyncFeatures=async()=>{};state.syncSoftDelete={pharmacy_master:true};
    state.syncClient={from(table){const call={table,filters:[]};calls.push(call);const q={update(v){call.update=v;return q;},delete(){call.deleted=true;return q;},select(v){call.select=v;return q;},eq(k,v){call.filters.push([k,v]);return q;},is(k,v){call.filters.push([k,v]);return q;},then(resolve){return Promise.resolve(resolve({data:[],error:null}));}};return q;}};`);
  assert.equal(await run(`deleteMasterProduct('target')`),true);assert.equal(run('confirms.length'),2);assert.match(run('confirms[1]'),/30T, 300T.*모든 규격 함께 삭제/);
  assert.deepEqual(json('state.master.map(p=>p.id)'),['other']);assert.deepEqual(json('[...state.syncPendingMasters]'),['other']);assert.equal(run('JSON.stringify(state.orders)===originalOrders'),true);
  assert.deepEqual(json('calls.map(c=>[c.table,c.filters])'),[['pharmacy_master',[['id','target'],['room_key','clover']]],['pharmacy_master',[['id','target'],['room_key','clover'],['deleted_at',null]]]]);
  assert.equal(run(`typeof calls[0].update.deleted_at`),'string');
});

test('약품 설정 0.1.83: 삭제 오류·서버 잔존 시 품목 유지, 중복 클릭은 확인창을 늘리지 않음',async()=>{
  for(const failure of ['error','remaining']){
    const {run,json}=app();run(`state.syncConfig.anonKey='';globalThis.confirms=0;window.confirm=()=>{confirms++;return true;};ensureSyncFeatures=async()=>{};globalThis.failure=${JSON.stringify(failure)};
      state.syncClient={from(){const q={update(){return q;},delete(){return q;},select(){return q;},eq(){return q;},is(){return q;},then(resolve){return Promise.resolve(resolve(failure==='error'?{error:{message:'삭제 오류'}}:{data:[{id:'aselion'}],error:null}));}};return q;}};globalThis.deleting=deleteMasterProduct('aselion');`);
    assert.equal(await run(`deleteMasterProduct('aselion')`),false);assert.equal(await run('deleting'),false);assert.deepEqual(json('state.master.map(p=>p.id)'),['aselion']);assert.equal(run('confirms'),1);
  }
});

test('약품 설정 0.1.83: 미입력·비숫자·0·음수 약가는 미등록으로 정규화하고 해당 규격만 비움',()=>{
  const {run,json}=app();run(`globalThis.bad=[undefined,null,'',' ','NaN','abc',NaN,Infinity,0,-1,true];`);
  assert.deepEqual(json('bad.map(positiveInsurancePrice)'),Array(11).fill(null));
  run(`state.unitPrices={'693902650|30C':{price:5370,date:todayLocal(),source:'수동'},'693902650|300C':{price:53700,date:todayLocal(),source:'수동'}};`);
  for(const invalid of ['', '문자', 0, -1]){
    run(`saveProductInsurancePrice('693902650','30C',${JSON.stringify(invalid)});`);assert.equal(run(`state.unitPrices['693902650|30C']`),undefined);assert.equal(run(`state.unitPrices['693902650|300C'].price`),53700);
  }
  run(`saveProductInsurancePrice('693902650','30C','5400');`);assert.equal(run(`state.unitPrices['693902650|30C'].price`),5400);
  run(`globalThis.rawPrices=Object.fromEntries(bad.map((price,i)=>['123456789|'+i+'T',{price,date:todayLocal(),source:'수동'}]));`);
  assert.deepEqual(json('normalizeUnitPrices(rawPrices)'),{});
});

test('약품 설정 0.1.83: 카드의 삭제·제약사·Barcode/QR·규격별 용기 표시와 NaN 방어',()=>{
  const {run,element}=app();
  run(`state.masterSettingsMode=true;state.master=[normalizeProduct({id:'display',name:'설정검증정',code:'123456789',manufacturer:'제약사<검증>',barcodes:['8801234567890','QR&검증'],packs:['30T','300T'],packSettings:{'30T':{defaultContainer:'ptp',barcodes:['SCOPED-30']},'300T':{defaultContainer:'bottle'}}}),normalizeProduct({id:'uncoded',name:'설정검증정 미등록',packs:['500T']})];state.unitPrices={'123456789|30T':{price:'NaN'},'123456789|300T':{price:5000}};`);
  element('master-search').value='설정검증';run('renderMaster(true)');
  const html=element('master-rows').innerHTML;
  assert.doesNotMatch(html,/NaN원|undefined원|Infinity원/);assert.match(html,/보험 약가<\/span><p>미등록/);assert.match(html,/5,000원/);
  assert.match(html,/제약사&lt;검증&gt;/);assert.match(html,/SCOPED-30/);assert.match(html,/8801234567890/);assert.match(html,/QR&amp;검증/);assert.match(html,/Barcode\/QR/);assert.match(html,/30T: PTP\(P\)/);assert.match(html,/300T: 병\(B\)/);
  assert.equal((html.match(/class="text-button danger-text delete-product"/g)||[]).length,3);assert.match(html,/master-results-grid/);
});


test('공통 약품명 0.1.84: 웹 검색·매칭은 M/DUO/+/ER 동치, 표시명·기존 코드 우선·제형 유지',()=>{
  const {run,json,element}=app();
  run(`state.master=[normalizeProduct({id:'m',name:'동치검증M서방정 10/1000mg',code:'123456789',packs:['30T']}),normalizeProduct({id:'duo',name:'동치검증DUO정',packs:['30T']}),normalizeProduct({id:'plus',name:'동치검증+정',packs:['30T']}),normalizeProduct({id:'er',name:'동치검증ER정',packs:['30T']})];globalThis.namesBefore=JSON.stringify(state.master.map(p=>p.name));`);
  for(const [query,id] of [['동치검증엠서방정10/1000mg','m'],['동치검증듀오정','duo'],['동치검증플러스정','plus'],['동치검증이알정','er']]){
    assert.equal(run(`resolveProductMatch({name:${JSON.stringify(query)}}).product.id`),id);element('master-search').value=query;run('renderMaster(true)');assert.match(element('master-rows').innerHTML,new RegExp('data-id="'+id+'"'));
  }
  assert.equal(run(`resolveProductMatch({name:'동치검증정'}).product`),null);assert.equal(run(`resolveProductMatch({code:'123456789',name:'다른 이름'}).product.id`),'m');assert.equal(run('JSON.stringify(state.master.map(p=>p.name))===namesBefore'),true);
  assert.deepEqual(json(`globalThis.CloverOrderMatcher.medicineNames.fallbackQueries('동치검증엠서방정')`),['동치검증엠서방정','동치검증M서방정','동치검증']);
});


test('속도 진단 0.1.85: 클릭→연결→요청 상태→기존 담김 재확인 ms와 전송/거래처/최저가 담기 시간을 진단 JSON에 보존',async()=>{
  const {run,json}=app();run(`globalThis.clock=1000;globalThis.Date=class extends Date {static now(){return clock;}};state.orders=[state.orders[0]];globalThis.sent=[];
    ensureExtensionConnection=async()=>{clock+=10;return true;};recoverStoppedCartOrders=async()=>{clock+=20;};reconcileSelectedUnconfirmedCarts=async()=>{clock+=30;return {checked:0,recovered:0};};window.postMessage=m=>sent.push(JSON.parse(JSON.stringify(m)));`);
  await run('sendCartOrders(state.orders)');assert.deepEqual(json(`sent[0].orders[0].cartTimings.web`),{connectionMs:10,requestStateMs:20,cartRecheckMs:30,preparationMs:60,dispatchedAt:1060});
  run(`clock+=5;extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:'CLOVERORDER_QUEUE_RECEIVED',ok:true,jobId:'timed',orderIds:['order-0']}});
    extensionMessage({source:window,origin:window.location.origin,data:{source:'cloverorder-extension',type:'CLOVERORDER_ITEM_STATUS',jobId:'timed',orderId:'order-0',supplier:'신덕',status:'searching',cartTimings:{protocol:1,clickAt:1000,web:{connectionMs:10},extension:{queueWaitMs:7},suppliers:{'지오팜':{durationMs:100}},comparison:{queryMs:100,winnerAddMs:15}}}});`);
  const timings=json('buildCartDiagnostic(state.orders[0],cartDiagnosticOrder(state.orders[0]),{}).timings');assert.equal(timings.web.bridgeMs,5);assert.equal(timings.web.requestStateMs,20);assert.equal(timings.extension.queueWaitMs,7);assert.equal(timings.suppliers['지오팜'].durationMs,100);assert.equal(timings.comparison.winnerAddMs,15);
  run(`const saved=state.orders[0];state.orders=[{...saved}];rememberCartTimings(state.orders,{clickAt:900,web:{connectionMs:999}},'');`);assert.equal(json('cartTimingsFor(state.orders[0])').web.connectionMs,10);
});

test('속도 진단 0.1.85: 준비/실행 중에는 무관한 거래처 자동 재확인을 시작·연속 실행하지 않음',async()=>{
  const {run}=app();run(`state.extensionDiagnosticProtocol=1;state.orders=state.orders.map((o,i)=>({...o,supplier:i?'백제약품':'신덕',status:'거래처 확인 필요',extensionMessage:'장바구니 담기 확인 필요'}));globalThis.checked=[];requestCartDiagnostic=async expected=>{checked.push(expected.supplier);return {ok:false};};cartPreparation={};`);
  await run('recheckUnconfirmedCarts()');assert.equal(run('checked.length'),0);
  run(`cartPreparation=null;globalThis.release=null;requestCartDiagnostic=expected=>{checked.push(expected.supplier);return new Promise(r=>release=r);};globalThis.scan=recheckUnconfirmedCarts();`);
  for(let i=0;i<30&&!run('release');i++)await Promise.resolve();assert.equal(run('checked.length'),1);run(`cartPreparation={};release({ok:false});`);await run('scan');assert.equal(run('checked.length'),1);
});

test('약품명 수정 0.1.85: 규격 상세에서 수동 이름 저장·취소, 코드/포장·다른 ID·기존 주문 유지',()=>{
  const {run,json,element}=app();
  run(`document.body={dataset:{}};globalThis.setInterval=()=>1;document.addEventListener=()=>{};document.querySelectorAll=()=>[];`);
  for(const id of ['quick-order-dialog','order-error-dialog'])element(id).addEventListener=()=>{};
  element('product-form').reset=()=>{};element('product-dialog').showModal=()=>{};
  run(`bind();state.syncConfig.anonKey='';state.syncClient=null;globalThis.savedIds=[];saveMaster=ids=>savedIds.push(ids);globalThis.ordersBefore=JSON.stringify(state.orders);state.master.push(normalizeProduct({id:'other',name:'다른 약품',code:'123456789',packs:['30T']}));openProduct('aselion','30C');`);
  assert.equal(element('product-name').disabled,false);assert.equal(element('product-code').disabled,true);assert.equal(element('product-packs').disabled,true);
  element('product-name').value='다른 약품';run(`renderProductNameOptions($('product-name').value);`);assert.equal(element('product-name-options').hidden,true);assert.equal(element('product-id').value,'aselion');
  element('product-dialog').close();assert.equal(run('state.master[0].name'),'아셀리온캡슐 100mg');
  run(`openProduct('aselion','30C');`);element('product-name').value='  수정한 표시명ER 100mg  ';run(`$('product-form').onsubmit({preventDefault(){}});`);
  assert.equal(run('state.master[0].name'),'수정한 표시명ER 100mg');assert.equal(run('state.master[0].code'),'693902650');assert.deepEqual(json('state.master[0].packs'),['100C','30C','300C']);assert.equal(run('state.master[1].name'),'다른 약품');assert.equal(run('JSON.stringify(state.orders)===ordersBefore'),true);assert.deepEqual(json('savedIds'),[['aselion']]);
  run(`openProduct('aselion','30C');`);element('product-name').value=' ';run(`$('product-form').onsubmit({preventDefault(){}});`);assert.equal(run('state.master[0].name'),'수정한 표시명ER 100mg');assert.equal(run('savedIds.length'),1);
});

test('이름 수정 0.1.86: 새 실행은 현재 마스터 HR명·유효 별칭만 전송, 완료/확인 중 주문명·수량·규격은 보존',async()=>{
  const {run,json}=app();run(`state.master[0].name='신규검증HR정 600mg';state.master[0].aliases=['신규검증H정 600mg','신규검증에이취알정 600mg'];state.orders[0].name='신규검증H정 600mg';state.orders[0].manualSearchTerm='신규검증H정';state.orders[1].cartedAt=todayLocal();state.orders[1].status='장바구니 담기 완료';globalThis.completed=JSON.stringify([state.orders[1].name,state.orders[1].code,state.orders[1].pack,state.orders[1].quantity,state.orders[1].cartedAt]);globalThis.sent=[];window.postMessage=m=>sent.push(m);ensureExtensionConnection=async()=>true;recoverStoppedCartOrders=async()=>{};reconcileSelectedUnconfirmedCarts=async()=>({checked:0,recovered:0});`);
  await run('sendCartOrders([state.orders[0]])');assert.equal(run('sent[0].orders[0].name'),'신규검증HR정 600mg');assert.deepEqual(json('sent[0].orders[0].aliases'),['신규검증에이취알정 600mg']);assert.equal(run('sent[0].orders[0].manualSearchTerm'),'');assert.equal(run('sent[0].orders[0].pack'),'30C');assert.equal(run('sent[0].orders[0].quantity'),1);assert.equal(run('JSON.stringify([state.orders[1].name,state.orders[1].code,state.orders[1].pack,state.orders[1].quantity,state.orders[1].cartedAt])===completed'),true);
  const diagnostic=json('buildCartDiagnostic(state.orders[0],cartDiagnosticOrder(state.orders[0]),{}).nameSettings');assert.equal(diagnostic.catalogName,'신규검증HR정 600mg');assert.deepEqual(diagnostic.excludedAliases,['신규검증H정 600mg']);assert.equal(diagnostic.sameCodeProducts.length,1);
});

test('지오팜 0.1.86: 담김 확인 필요 품목은 실행 전에 읽기 재확인, 완료 증거 있으면 추가 전송하지 않음',async()=>{
  const {run}=app();run(`state.orders=[{...state.orders[0],supplier:'지오팜',status:'거래처 확인 필요',extensionMessage:'지오팜 장바구니 반영 확인 실패',extensionAttemptJobId:'old-job',extensionAttemptVersion:'0.1.85'}];state.extensionDiagnosticProtocol=1;globalThis.nameBefore=state.orders[0].name;globalThis.checked=[];globalThis.sent=[];window.postMessage=m=>sent.push(m);ensureExtensionConnection=async()=>true;recoverStoppedCartOrders=async()=>{};requestCartDiagnostic=async expected=>{checked.push(expected);return {ok:false};};`);
  await run('sendCartOrders(state.orders)');assert.equal(run('checked.length'),1);assert.equal(run('checked[0].supplier'),'지오팜');assert.equal(run('sent.some(m=>m.type==="CLOVERORDER_APPROVED_MANUAL_ORDERS")'),false);assert.equal(run('state.orders[0].name===nameBefore'),true);
});

test('보험 약가 없음 0.1.87: 무코드도 규격별 확정·해제 및 새로고침 유지, 미확정 타 규격은 미확인',()=>{
  const first=app();first.element('missing-unit-prices-dialog').showModal=()=>{};
  first.run(`state.master=[normalizeProduct({id:'plain',name:'신규외용제',code:'',packs:['30T','300T']})];state.orders=['30T','300T'].map((pack,i)=>({id:'plain-'+i,productId:'plain',name:'신규외용제',code:'',pack,quantity:1,supplier:'티제이팜',status:'확정',orderType:'manual',workDate:todayLocal()}));`);
  assert.equal(first.run('insurancePriceMissing(state.orders[0])'),true);first.run('openMissingUnitPricesDialog()');assert.match(first.element('missing-unit-prices-list').innerHTML,/data-no-insurance-order="plain-0"/);assert.match(first.element('missing-unit-prices-list').innerHTML,/보험 Code 없음/);
  assert.equal(first.run('setOrderNoInsurancePrice(state.orders[0],true)'),true);first.run('persistSupplierSettingsLocally()');assert.deepEqual(first.json('summarizeOrderPrices(state.orders)'),{total:0,unknown:1});assert.equal(first.run('orderHasNoInsurancePrice(state.orders[1])'),false);
  const cold=app([...first.storage.entries()]);cold.run(`state.master=[normalizeProduct({id:'plain',name:'신규외용제',code:'',packs:['30T','300T']})];state.orders=[{id:'restored',productId:'plain',name:'신규외용제',code:'',pack:'30T',quantity:1,supplier:'티제이팜',status:'확정'}];`);
  assert.equal(cold.run('orderHasNoInsurancePrice(state.orders[0])'),true);assert.deepEqual(cold.json('summarizeOrderPrices(state.orders)'),{total:0,unknown:0});cold.run('setOrderNoInsurancePrice(state.orders[0],false)');assert.equal(cold.run('insurancePriceMissing(state.orders[0])'),true);
  const uncatalogued=app();uncatalogued.run(`state.master=[];state.orders=[{id:'new',name:'새로 추가한 무코드 품목',code:'',pack:'500T',quantity:1,supplier:'티제이팜'}];setOrderNoInsurancePrice(state.orders[0],true);`);assert.equal(uncatalogued.run('state.master[0].name'),'새로 추가한 무코드 품목');assert.equal(uncatalogued.run('orderHasNoInsurancePrice(state.orders[0])'),true);
});

test('보험 약가 없음 0.1.87: 도매가 106940는 보험가를 비운 채 주문 행으로 전달되어 캐시 없는 다른 창도 동일 합계',()=>{
  const first=app();first.run(`state.syncConfig.anonKey='';state.master=[normalizeProduct({id:'noninsured',name:'신규검증정(B)',code:'',packs:['500T']})];state.orders=[{id:'purchase-order',productId:'noninsured',code:'',name:'신규검증정(B)',pack:'500T',quantity:1,supplier:'티제이팜',cartedAt:todayLocal(),cartedSupplier:'티제이팜',workDate:todayLocal(),status:'장바구니 담기 완료',orderType:'lowest_price',priceComparison:{protocol:1,successCount:4,failureCount:0,winner:'티제이팜',price:106940,code:'',pack:'500T',date:todayLocal()}}];setOrderNoInsurancePrice(state.orders[0],true);globalThis.row=orderToRow(state.orders[0]);globalThis.payload=JSON.parse(supplierSettingsRow().drug_name);`);
  const row=first.json('row'),payload=first.json('payload');assert.match(row.status,/\[BUY:/);assert.equal(Object.hasOwn(row,'unit_price'),false);assert.equal(first.run('Object.keys(state.unitPrices).length'),0);
  const second=app();second.context.payload=payload;second.context.row=row;second.run(`state.syncConfig.anonKey='';state.master=[normalizeProduct({id:'noninsured',name:'신규검증정(B)',code:'',packs:['500T']})];applySupplierSettingsPayload(payload,new Date().toISOString());state.orders=[remoteOrder(row,new Map())];`);
  assert.deepEqual(second.json('summarizeOrderPrices(state.orders)'),{total:106940,unknown:0});assert.deepEqual(first.json('summarizeOrderPrices(state.orders)'),second.json('summarizeOrderPrices(state.orders)'));assert.equal(second.run('orderPrice(state.orders[0]).kind'),'wholesale');assert.equal(second.run(`storedComparisonPrice(state.orders[0])`),null);assert.equal(second.run(`unitPriceFor('', '500T')`),null);assert.doesNotMatch(second.run('state.orders[0].cartedSupplier'),/BUY/);
  second.run(`selectedCartSupplier='티제이팜';cartListMode='completed';renderVendorCartGroups(state.orders);`);assert.match(second.element('vendor-cart-groups').innerHTML,/도매가 ₩106,940/);assert.doesNotMatch(second.element('vendor-cart-groups').innerHTML,/보험 약가 ₩106,940/);
});

test('보험 약가 없음 0.1.87: 기존 급여 약가 유지·명시적 확정만 비우고 원격 옛 약가 재유입 차단, 해제 후 숫자 저장 가능',()=>{
  const {run,json,context}=app();run(`state.master=[normalizeProduct({id:'insured',name:'신규급여검증정',code:'123456789',packs:['30T','300T']})];state.orders=[{id:'insured-order',productId:'insured',name:'신규급여검증정',code:'123456789',pack:'30T',quantity:2,supplier:'신덕'}];state.unitPrices={'123456789|30T':{price:1000,date:todayLocal(),source:'수동'},'123456789|300T':{price:9000,date:todayLocal(),source:'수동'}};`);
  assert.deepEqual(json('summarizeOrderPrices(state.orders)'),{total:2000,unknown:0});run(`setOrderNoInsurancePrice(state.orders[0],true);globalThis.payload=JSON.parse(supplierSettingsRow().drug_name);payload.unitPrices['123456789|30T']={price:1000,date:todayLocal(),source:'수동'};applySupplierSettingsPayload(payload,new Date().toISOString());`);
  assert.equal(run(`unitPriceFor('123456789','30T')`),null);assert.equal(run(`unitPriceFor('123456789','300T').price`),9000);assert.equal(run('orderInsurancePrice(state.orders[0])'),null);assert.deepEqual(json('summarizeOrderPrices(state.orders)'),{total:0,unknown:0});run(`setOrderNoInsurancePrice(state.orders[0],false);saveProductInsurancePrice('123456789','30T','1200');`);assert.equal(run(`unitPriceFor('123456789','30T').price`),1200);assert.deepEqual(json('summarizeOrderPrices(state.orders)'),{total:2400,unknown:0});
  const repaired=app();repaired.run(`setOrderNoInsurancePrice(state.orders[0],true);repairAselionCatalog();`);assert.equal(repaired.run(`unitPriceFor('693902650','30C')`),null);assert.equal(repaired.run(`unitPriceFor('693902650','300C').price`),53700);
});

test('도매가 이관 0.1.87: 서버에 살아 있는 동일 품목·규격·거래처만 기존 로컬 견적을 보강, 삭제·누락·타 규격은 재생성하지 않음',()=>{
  const {run,json}=app();run(`state.orders=[{id:'quote',name:'신규검증정',code:'',pack:'500T',quantity:1,supplier:'티제이팜',status:'확정',workDate:todayLocal()}];rememberComparisonPrice(state.orders[0],{protocol:1,successCount:4,failureCount:0,winner:'티제이팜',price:106940,code:'',pack:'500T',date:todayLocal()});globalThis.saved=[];saveOrders=ids=>saved.push(ids);globalThis.row={id:'quote',drug_name:'신규검증정',unit:'500T',wholesaler:'티제이팜',status:'확정'};backfillSelectedPurchasePrices([{...row,deleted_at:'2027-01-01'}, {...row,id:'missing'}, {...row,unit:'30T'}]);`);
  assert.equal(run('saved.length'),0);run('backfillSelectedPurchasePrices([row])');assert.deepEqual(json('saved'),[['quote']]);assert.equal(run('state.orders.length'),1);run(`row.status=orderToRow(state.orders[0]).status;backfillSelectedPurchasePrices([row]);`);assert.equal(run('saved.length'),1);
});

test('웹 번들에도 동일 코드 펜 복합 규격 규칙을 포함하고 수량 증가 증거만 인정',()=>{
  const {run}=app();
  run(`globalThis.penRequest={name:'검증펜주100IU',code:'123456789',pack:'3ML*5PEN',quantity:2};`);
  for(const [name,pack,code,expected] of [
    ['검증펜주3mL','100UI/5pen','123456789',true],
    ['검증펜주100iu','5Pen','123456789',true],
    ['검증펜주1.5mL','5Pen','123456789',false],
    ['검증펜주3mL','3Pen','123456789',false],
    ['검증펜주3mL','5Pen','123456788',false],
  ]){
    run(`globalThis.penRow=${JSON.stringify({name,pack,code,quantity:2})};`);
    assert.equal(run('CloverOrderMatcher.penPackageMatch(penRow,penRequest)'),expected);
    assert.equal(run('CloverOrderMatcher.confirmsCartSnapshotAdd({rows:[]},{rows:[penRow]},penRequest)'),expected);
    assert.equal(run('CloverOrderMatcher.confirmsCartSnapshotAdd({rows:[penRow]},{rows:[penRow]},penRequest)'),false);
  }
});

test('준비가 즉시 완료되면 0초 대형 배너 없이 버튼이 복구됨',async()=>{
 const {run,element}=app();run(`sendCartOrdersPrepared=async()=>true;globalThis.result=sendCartOrders(state.orders);`);assert.equal(element('cart-progress').hidden,true);await run('result');assert.equal(element('cart-progress').hidden,true);assert.equal(element('send-cart-orders').disabled,false);assert.doesNotMatch(element('cart-progress-label').textContent,/경과 0초/);
});
test('빠른 준비 오류는 진행 안내를 즉시 표시하고 중지로 해제됨',async()=>{
 const {run,element}=app();await run(`sendCartOrdersPrepared=async()=>cartPreparationFailure('연결 오류');sendCartOrders(state.orders);`);assert.equal(element('cart-progress').hidden,false);assert.match(element('cart-progress-label').textContent,/연결 오류/);await run('stopCartQueue()');assert.equal(element('cart-progress').hidden,true);
});
