'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const matcher = require('../matcher-core.js');

const tests = [];
function test(name, run) { tests.push({ name, run }); }

function wholesaleMatcher(overrides={}) {
  const windowHandlers={},messages=[],listeners=new Set();
  const context = vm.createContext({
    CloverOrderMatcher: matcher, console,
    document: {}, window: { addEventListener(type,handler) {windowHandlers[type]=handler;} },
    location:{origin:'https://test.invalid',pathname:'/Order/',search:'',href:'https://test.invalid/Order/'},
    setTimeout,clearTimeout,
    chrome: { runtime: { getManifest:()=>({version:'0.1.56'}),onMessage: { addListener:listener=>listeners.add(listener),hasListener:listener=>listeners.has(listener),removeListener:listener=>listeners.delete(listener) },sendMessage:async message=>messages.push(message) } },
    ...overrides,
  });
  const source = fs.readFileSync(path.join(__dirname, '..', 'wholesale-content.js'), 'utf8');
  vm.runInContext(source.replace(/\}\)\(\);\s*$/, 'globalThis.testMatcher={inside:code=>eval(code),withTjpCartConfirm,matchChungoneRows,chungoneSearchTerms,waitForTjpSearch,waitForTjpOverlayClear,searchTjpProducts,matchTjpProduct,matchBaekjeRows,extractUnitPrice,matchingUpharmRows,assertUpharmRequestedPack,chooseExactCodeRows,orderPackMatches,parseSupplierStock,upharmSearchTerms,searchOrderRows,report,rearmDialogCapture,visibleVendorAlertText,waitForGeoList,waitForBaekjeResults,searchBaekjeComparison,matchGeopharmRows,readGeoComparisonDetail,saveGeoComparisonQuote,geoComparisonDetailSnapshot,searchChungone,runBaekjeQueue,runChungoneQueue,runTjpQueueNow,tjpSearchControls,tjpVerifiedIdle,tjpFreshResponse,tjpCanUseRenderedEmpty,assertTjpSearchResponse,setRunner:runner=>{runQueue=runner;vendorLoginCheck=()=>({loginRequired:false});},getCapture:()=>activeDialogCapture};})();'), context);
  return {...context.testMatcher,context,windowHandlers,messages,listeners,evaluate:code=>vm.runInContext(code,context)};
}

function fastClock() {
  let now=1000,sequence=0;const cancelled=new Set();
  return {Date:class extends Date {static now(){return now;}},setTimeout(callback,ms){const id=++sequence;queueMicrotask(()=>{if(!cancelled.has(id)){now+=ms;callback();}});return id;},clearTimeout:id=>cancelled.add(id)};
}

function backgroundMatcher(overrides={}){
  let saved={vendors:[],jobs:[{id:'job',sourceTabId:1,groups:[{id:'group',supplier:'티제이팜',tabId:7,orders:[{id:'item',status:'searching'}]}]}]};
  const messages=[],context=vm.createContext({
    CloverOrderMatcher:matcher,importScripts(){},console,URL,setTimeout,clearTimeout,structuredClone,crypto:require('node:crypto'),
    chrome:{storage:{local:{get:async()=>({'cloverorder.extension.state.v1':structuredClone(saved)}),set:async value=>{saved=structuredClone(value['cloverorder.extension.state.v1']);}}},tabs:{onUpdated:{addListener(){},removeListener(){}},sendMessage:async(id,message)=>{messages.push(message);return{ok:true};}},runtime:{onStartup:{addListener(){}},onMessage:{addListener(){}}}},
    ...overrides,
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname,'..','background.js'),'utf8')+'\nglobalThis.api={readGeoSearchState,armChungoneSearchProbe,setMainWorldDialogInterception,inspectCartRequestStates,readUpharmSearchState,stopUpharmQueue,compareSupplierPrices,updateItemStatus,sendWholesaleMessage,claimUpharmProgress,interruptUpharmExecution,waitForUpharmGroup,prepareWholesaleTabForRetry,processGroup,recoverChungoneReload,storeChungoneCheckpoint,confirmedCartResults,inspectOrderDiagnostic,storeVendorCartCheckpoint,readTjpSearchState,queueOrders,appendJobGroup};',context);
  return{...context.api,context,messages,state:()=>saved,evaluate:code=>vm.runInContext(code,context)};
}

function upharmRow(pack, stock = 5, code = '693902650') {
  const cells = [code, '', '아셀리온캡슐 100mg', '', pack, '', stock, '', ''].map(value => ({innerText:String(value),querySelector:()=>({disabled:false})}));
  const button = {disabled:false,querySelectorAll:()=>[{getAttribute:()=>'/cart.png'}]};
  return {
    innerText:cells.map(cell=>cell.innerText).join(' '), className:'', matches:()=>false,
    querySelectorAll:()=>cells,
    querySelector:selector=>selector.includes('nth-child(7)')?cells[6]:button,
  };
}

test('단일 보험코드 행이어도 요청 포장과 다르면 거부', () => {
  const result = matcher.matchRows(
    { name: '오메틸큐티렛연질캡슐 (2g/80캡슐)', code: '644309320', pack: '2g/80캡슐' },
    [{ name: '오메틸큐티렛', code: '644309320', pack: '2g*56P', stock: 12 }]
  );
  assert.equal(result.item, undefined);
  assert.equal(result.error, '규격불일치');
});

test('후시메드: 상품명에 같은 중량이 있고 단일 포장 표기면 재고행 선택', () => {
  const result = matcher.matchRows({ name: '후시메드연고 10g', pack: '10g' }, [
    { name: '후시메드연고10G', pack: '1EA', stock: 196 },
    { name: '후시메드연고10G', pack: '1EA', stock: 0, note: '품절' }
  ]);
  assert.equal(result.item?.stock, 196);
});

test('심비코트: 괄호/특수문자 제거와 비율 용량 단계 생성', () => {
  const stages = matcher.searchStages({ name: '심비코트라피헬러 160/4.5 (120회)' });
  assert.equal(stages.full[0], '심비코트라피헬러 160 4 5');
  assert.ok(stages.noDose.some(term => term.includes('심비코트라피헬러')));
  assert.ok(matcher.searchTerms({ name: '심비코트라피헬러 160/4.5 (120회)' }).every(term => !/[()]/.test(term)));
});

test('트리돔: 복수 동일 코드/규격 후보에서 정상행, 재고 우선', () => {
  const result = matcher.matchRows({ name: '트리돔캡슐 50mg', code: '642102520', pack: '100C' }, [
    { name: '트리돔캡슐 50mg', code: '642102520', pack: '100C', stock: 4, note: '특가' },
    { name: '트리돔캡슐 50mg', code: '642102520', pack: '100C', stock: 7 },
    { name: '트리돔캡슐 50mg', code: '642102520', pack: '100C', stock: 0 }
  ]);
  assert.equal(result.item?.stock, 7);
});

test('아셀리온: 제형/숫자 단계 폴백어 생성', () => {
  const stages = matcher.searchStages({ name: '아셀리온캡슐 100mg' });
  assert.ok(stages.full.includes('아셀리온캡슐 100mg'));
  assert.ok(stages.noDose.includes('아셀리온캡슐'));
  assert.ok(stages.core.includes('아셀리온'));
  assert.ok(stages.prefix.some(term => term.startsWith('아셀')));
});

test('포장 문자열: 30C가 300C의 일부로 오인되지 않음', () => {
  const wholesale = fs.readFileSync(path.join(__dirname, '..', 'wholesale-content.js'), 'utf8');
  assert.match(wholesale, /function orderPackInProductName\(name,order\)\s*\{\s*const productPacks=extractPackSpecifications\(name\)/);
  assert.match(wholesale, /productPacks\.some\(productPack=>packEquivalent\(productPack,pack\)\)/);
});

test('아셀리온: 보험코드가 같아도 선택한 규격만 허용', () => {
  const rows = ['30C', '300C'].map((pack, index) => ({name:'아셀리온캡슐 100mg', code:'693902650', pack, stock:index+1}));
  for (const pack of ['30C', '300C']) {
    const order={name:'아셀리온캡슐 100mg',code:'０６９３９０２６５０',pack,packs:['100C','30C','300C']};
    assert.equal(matcher.matchRows(order,rows).item?.pack,pack);
    assert.equal(matcher.matchRows(order,rows.filter(row=>row.pack!==pack)).error,'규격불일치');
  }
  assert.equal(matcher.matchRows({code:'693902650',pack:'100C'},rows).error,'규격불일치');
  assert.equal(matcher.matchRows({code:'693902650',pack:'',packs:['300C']},rows).item,undefined);
  assert.equal(matcher.matchRows({code:'693902650',pack:'30C'},[{...rows[0],stock:0},rows[1]]).error,'재고0품절');
});

test('유팜몰은 요청 포장과 선택 행 포장을 마지막에 다시 확인', () => {
  const wholesale = fs.readFileSync(path.join(__dirname, '..', 'wholesale-content.js'), 'utf8');
  assert.match(wholesale, /function assertUpharmRequestedPack\(row,order\)/);
  assert.match(wholesale, /selectedPack=assertUpharmRequestedPack\(row,order\)/);
  assert.match(wholesale, /잘못된 규격을 담지 않았습니다/);
});

test('신덕 실제 행 매칭·최종 가드: 30C/300C 혼동 및 100C 대체 금지', () => {
  const api = wholesaleMatcher(), rows = [upharmRow('30C'), upharmRow('300C')];
  for (const [index,pack] of ['30C','300C'].entries()) {
    const order={code:'693902650',name:'아셀리온캡슐 100mg',pack,packs:['100C','30C','300C']};
    assert.equal(api.matchingUpharmRows({rows},order).selected,rows[index]);
    assert.equal(api.assertUpharmRequestedPack(rows[index],order),pack);
    assert.equal(api.matchingUpharmRows({rows:[rows[1-index]]},order).selected,null);
    assert.throws(()=>api.assertUpharmRequestedPack(rows[1-index],order),/규격 불일치/);
    const wrongMapping={...order,manualMapping:{vendorName:order.name,vendorPack:rows[1-index].querySelectorAll()[4].innerText}};
    assert.equal(api.matchingUpharmRows({rows},wrongMapping).selected,rows[index]);
  }
  const absent={code:'693902650',name:'아셀리온캡슐 100mg',pack:'100C'};
  assert.equal(api.matchingUpharmRows({rows},absent).selected,null);
  rows.forEach(row=>assert.throws(()=>api.assertUpharmRequestedPack(row,absent),/규격 불일치/));
});

test('신덕: 요청 30C가 품절이면 300C 재고로 대체하지 않음', () => {
  const api=wholesaleMatcher(),rows=[upharmRow('30C',0),upharmRow('300C',100)];
  const result=api.matchingUpharmRows({rows},{code:'693902650',name:'아셀리온캡슐 100mg',pack:'30C'});
  assert.equal(result.selected,null);
  assert.equal(result.zeroStock.length,1);
});

test('보험코드 일치로 누락·불명 규격이나 다른 포장 수량을 허용하지 않음', () => {
  const api=wholesaleMatcher(),order={code:'693902650',name:'아셀리온캡슐 100mg',pack:'30C'};
  assert.equal(api.orderPackMatches('30',order,order.code),true);
  for(const actual of ['300','규격 미확인',''])assert.equal(api.orderPackMatches(actual,order,order.code),false);
  assert.equal(api.orderPackMatches('30캡슐',order,order.code),true);
  assert.throws(()=>api.assertUpharmRequestedPack(upharmRow('300C'),{...order,pack:''}),/규격 불일치/);
});

test('공통 보험코드 선택: 단독 재고도 요청 규격 검사를 통과해야 함', () => {
  const api=wholesaleMatcher(),order={code:'693902650',pack:'30C'};
  const right={code:order.code,pack:'30C',stock:0},wrong={code:order.code,pack:'300C',stock:100};
  const select=rows=>api.chooseExactCodeRows(rows,order,'회귀 테스트',row=>api.orderPackMatches(row.pack,order,row.code));
  assert.equal(select([wrong]).item,undefined);
  assert.equal(select([right,wrong]).item,right);
  assert.equal(select([right,wrong]).outOfStock,true);
  assert.equal(select([{...right,stock:5},wrong]).item.pack,'30C');
});

test('보험코드 검색이 거래처 공통 검색어의 첫 단계이고 이름 폴백이 유지됨', () => {
  const api=wholesaleMatcher(),terms=api.upharmSearchTerms({name:'삼아리도멕스로션60g',code:'０６４５７００５５２',pack:'60g'});
  assert.equal(terms[0],'645700552');
  assert.ok(terms.includes('삼아리도멕스로션'));
  assert.ok(terms.includes('리도멕스'));
  assert.ok(terms.indexOf('삼아리도멕스로션')<terms.indexOf('삼아리도멕스로션60g'));
});

test('전체 품절은 네 거래처 순환 폴백 완료 후에만 확정', () => {
  const root = path.join(__dirname, '..');
  const background = fs.readFileSync(path.join(root, 'background.js'), 'utf8');
  const web = require('../../web/scripts/app-source.cjs').readAppSource();
  const compactWeb = web.replace(/\s+/g, '');
  assert.match(background, /allFallbackSuppliersAttempted=eligibleComplete&&normalizedPriority\.every/);
  assert.match(background, /finalOrder\.retryable=allFallbackSuppliersAttempted&&allStockConfirmed/);
  assert.match(compactWeb, /fallbackSequence=currentIndex>=0\?\[\.\.\.priority\.slice\(currentIndex\+1\),\.\.\.priority\.slice\(0,currentIndex\),?\]/);
  assert.match(web, /order\.status\s*=\s*'전 도매처 품절'/);
  assert.match(compactWeb, /canAutoFallback&&allSuppliersStockConfirmed\(order,priority\)/);
});

test('60g 규격은 허용하고 60ml·다른 g 수량·다른 보험코드 행은 거부',()=>{
  const api=wholesaleMatcher(),order={code:'645700552',name:'삼아리도멕스로션60g',pack:'60g'};
  assert.equal(api.orderPackMatches('60g',order,order.code),true);
  assert.equal(api.orderPackMatches('60ml',order,order.code),false);
  assert.equal(api.orderPackMatches('30g',order,order.code),false);
  assert.equal(api.orderPackMatches('0.1g',{...order,pack:'1g'},order.code),false);
  assert.equal(api.matchingUpharmRows({rows:[upharmRow('60g',10,order.code)]},order).selected!==null,true);
  assert.equal(api.matchingUpharmRows({rows:[upharmRow('60g',10,'111111111')]},order).selected,null);
  assert.equal(api.matchingUpharmRows({rows:[upharmRow('60g',10,'')]},order).selected,null);
});

test('재고 N/A·확인불가·조회 오류를 0으로 간주하지 않음',()=>{
  const api=wholesaleMatcher();
  for(const value of ['N/A','N','확인불가','주문 불가능','조회 실패 500','조회중'])assert.equal(api.parseSupplierStock(value),null);
  assert.equal(api.parseSupplierStock('0'),0);assert.equal(api.parseSupplierStock('품절'),0);assert.equal(api.parseSupplierStock('재고 12'),12);
});

test('검색0건·토큰·로딩·타임아웃 분류는 품절과 분리',()=>{
  for(const [text,kind] of [
    ['검색0건','search_empty'],['도매상 알림: 로그인 토큰이 만료되었습니다','token_error'],
    ['검색건수: 0 / iframe 로딩 시간이 초과되었습니다','timeout'],['조회중입니다.','loading_error'],
    ['실패사유: 보험코드불일치','code_mismatch'],['실패사유: 규격불일치','pack_mismatch'],
    ['실패사유: 재고0품절 · 보험코드·규격 일치 행의 재고가 0','out_of_stock'],
  ])assert.equal(matcher.failureKind(text),kind);
  for(const text of ['로그인 토큰 만료','iframe 로딩 시간 초과','조회중입니다.'])assert.equal(matcher.canTryNextSupplier(text),false);
});

test('검색의 일시 오류는 동일 검색어로 딱 1회 재시도하고 주문 객체를 전달',async()=>{
  const api=wholesaleMatcher(fastClock()),order={id:'retry',name:'리도멕스로션',code:'645700552',pack:'60g'};
  let attempts=0;
  const result=await api.searchOrderRows(order,async(term,received)=>{assert.equal(term,order.code);assert.equal(received,order);if(++attempts===1)throw Error('로그인 토큰이 만료되었습니다');return{rows:[{code:order.code,pack:order.pack}]};},rows=>({item:rows[0]}));
  assert.equal(attempts,2);assert.equal(result.matched.item.pack,'60g');
  attempts=0;
  await assert.rejects(api.searchOrderRows(order,async()=>{attempts++;throw Error('iframe 로딩 시간 초과');},()=>null),/초과/);
  assert.equal(attempts,2);
});

test('숨은 DOM 알림과 이전 시점 alert는 무시하고 새 활성 알림만 사용',()=>{
  const api=wholesaleMatcher(fastClock()),style={display:'block',visibility:'visible',opacity:'1'};
  const alert=hidden=>({nodeType:1,innerText:'로그인 토큰이 만료되었습니다',closest:()=>hidden?{}:null,getClientRects:()=>[{}],ownerDocument:{defaultView:{getComputedStyle:()=>style}}});
  assert.equal(api.visibleVendorAlertText({querySelectorAll:()=>[alert(true)]}),'');
  assert.match(api.visibleVendorAlertText({querySelectorAll:()=>[alert(false)]}),/토큰/);
  api.rearmDialogCapture({id:'alert'});
  const event={source:api.context.window,origin:'https://test.invalid',data:{source:'cloverorder-dialog-bridge',type:'dialog',at:999,message:'이전 alert'}};
  api.windowHandlers.message(event);assert.equal(api.getCapture().messages.length,0);
  api.windowHandlers.message({...event,data:{...event.data,at:1001,message:'새 alert'}});assert.equal(api.getCapture().messages[0],'새 alert');
});

test('같은 내용으로 재생성된 지오팜 iframe도 새 문서로 인식',async()=>{
  const row={innerText:'리도멕스로션 60g 645700552'},makeDoc=()=>({readyState:'complete',documentElement:{},body:{innerText:'리도멕스로션'},querySelector:()=>null,querySelectorAll:()=>[row]});
  const oldDoc=makeDoc(),newDoc=makeDoc(),frame={id:'item_list_iframe',contentDocument:newDoc},doc={querySelector:selector=>selector==='#item_list_iframe'?frame:null};
  const api=wholesaleMatcher({...fastClock(),document:doc});
  const result=await api.waitForGeoList(frame,oldDoc,`${row.innerText}|`,()=>false,3000);
  assert.equal(result.doc,newDoc);assert.equal(result.rows[0],row);
});

test('품절 문구 알림만으로 재고확정하지 않고 정확 행의 재고 0만 인정',async()=>{
  const api=wholesaleMatcher(fastClock()),message={jobId:'j',groupId:'g',supplier:'신덕'},order={id:'stock',supplier:'신덕'};
  await api.report(message,order,'manual_review','도매상 알림: 품절');
  assert.equal(api.messages.at(-1).stockConfirmed,false);
  await api.report(message,order,'failed','[신덕] 실제검색어: 645700552 / 검색건수: 1 / 실패사유: 재고0품절 · 보험코드·규격 일치 행의 재고가 0');
  assert.equal(api.messages.at(-1).stockConfirmed,true);
});

test('background는 오류 종류·재고 증거를 웹에 전달하고 타임아웃을 품절로 인정하지 않음',async()=>{
  const bg=backgroundMatcher(),sender={tab:{id:7}};
  await bg.updateItemStatus({jobId:'job',groupId:'group',itemId:'item',status:'failed',message:'검색건수: 0 / iframe 로딩 시간 초과',retryable:true,stockConfirmed:true},sender);
  assert.equal(bg.messages.at(-1).payload.failureKind,'timeout');
  assert.equal(bg.messages.at(-1).payload.stockConfirmed,false);
  assert.equal(bg.messages.at(-1).payload.retryable,false);
  await bg.updateItemStatus({jobId:'job',groupId:'group',itemId:'item',status:'failed',message:'실패사유: 재고0품절 · 재고 0',retryable:true,stockConfirmed:true},sender);
  assert.equal(bg.messages.at(-1).payload.failureKind,'out_of_stock');
  assert.equal(bg.messages.at(-1).payload.stockConfirmed,true);
});

test('담기 이후 응답 단절은 전체 주문 대기열을 재전송하지 않음',async()=>{
  const bg=backgroundMatcher();
  bg.evaluate(`globalThis.calls=0;chrome.tabs.sendMessage=async()=>{calls++;throw new Error('Receiving end does not exist');};prepareWholesaleTabForRetry=async()=>{throw new Error('should not replay');};`);
  await assert.rejects(bg.sendWholesaleMessage(7,{type:'RUN_VENDOR_QUEUE',adapter:'geopharm'}),/Receiving end/);
  assert.equal(bg.context.calls,1);
});

test('보험코드 불일치는 같은 이름/규격이어도 절대 선택하지 않음', () => {
  const result = matcher.matchRows({ name: '동일약품 10mg', code: '111111111', pack: '30T' }, [
    { name: '동일약품 10mg', code: '222222222', pack: '30T', stock: 99 }
  ]);
  assert.equal(result.item, undefined);
  assert.equal(result.error, '보험코드불일치');
  assert.equal(matcher.insuranceCompatible('111111111', '222222222'), false);
});

test('기본 자동 우선순위는 청원양행 없이 네 거래처로 고정', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
  const declaration = source.match(/const AUTOMATIC_FALLBACK_ORDER\s*=\s*\[([^\]]+)\]/);
  assert.ok(declaration, 'background.js fallback constant exists');
  assert.deepEqual([...declaration[1].matchAll(/'([^']+)'/g)].map(match => match[1]), ['신덕', '지오팜', '티제이팜', '백제약품']);
  assert.deepEqual(matcher.FALLBACK_ORDER, ['신덕', '지오팜', '티제이팜', '백제약품']);
});

test('유팜몰 탭은 SimpleOrder/상품검색 화면에서 메뉴 클릭을 건너뛰고 복구 주입 순서를 유지', () => {
  const root = path.join(__dirname, '..');
  const background = fs.readFileSync(path.join(root, 'background.js'), 'utf8');
  const wholesale = fs.readFileSync(path.join(root, 'wholesale-content.js'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  const vendorScripts = manifest.content_scripts.find(item => item.js.includes('wholesale-content.js')).js;
  assert.ok(vendorScripts.indexOf('matcher-core.js') < vendorScripts.indexOf('wholesale-content.js'));
  assert.match(background, /files:\['matcher-core\.js','wholesale-content\.js'\]/);
  assert.match(background, /Receiving end does not exist/i);
  assert.match(wholesale, /function hasUpharmProductSearch\(\)/);
  assert.match(wholesale, /if \(simpleOrderPage\|\|query\('#list1 tbody'\)\|\|hasUpharmProductSearch\(\)\) return/);
});

test('매칭 팝업은 카드 클릭으로만 열고 탭 연결 복구 실패는 묶음 안내로 전달', () => {
  const root = path.join(__dirname, '..');
  const background = fs.readFileSync(path.join(root, 'background.js'), 'utf8');
  const bridge = fs.readFileSync(path.join(root, 'app-bridge.js'), 'utf8');
  const web = require('../../web/scripts/app-source.cjs').readAppSource().replace(/\s+/g, '');
  const disconnected = background.match(/async function notifyVendorTabDisconnectedUnlocked\([\s\S]*?\n\}/)?.[0] || '';
  assert.match(background, /재주입 후에도 수신기가 없습니다/);
  assert.match(disconnected, /APP_VENDOR_TAB_DISCONNECTED/);
  assert.doesNotMatch(disconnected, /reportItemToApp/);
  assert.match(bridge, /CLOVERORDER_VENDOR_TAB_DISCONNECTED/);
  assert.match(web, /if\(openOrderId&&visibleReviews\.length&&!dialog\.open\)dialog\.showModal\(\)/);
  // Compact error UI now keeps candidates collapsed; verified saving is covered by the web UI regression.
  assert.doesNotMatch(web, /if\(pendingSupplierMatchReviews\.length&&!dialog\.open\)dialog\.showModal\(\)/);
});


test('신덕 진행 신호가 계속되면 전체 묶음 제한 시간을 넘어도 기다림',async()=>{
  const bg=backgroundMatcher(fastClock());
  bg.evaluate(`let reads=0;chrome.tabs.get=async()=>{reads++;if(reads%2===0){const state=await readState(),group=state.jobs[0].groups[0];group.progressAt=Date.now();if(reads>=10)group.orders[0].status='carted';await writeState(state);}return {id:7,status:'complete'};};`);
  const result=await bg.waitForUpharmGroup('job','group',7,1000);
  assert.equal(result.done,true);
  assert.ok(bg.evaluate('Date.now()')>2000,'total elapsed exceeds the old whole-batch deadline');
});

test('신덕 진행이 실제로 멈춘 경우에만 비활동 시간초과',async()=>{
  const bg=backgroundMatcher(fastClock());bg.evaluate(`chrome.tabs.get=async()=>({id:7,status:'complete'});`);
  const result=await bg.waitForUpharmGroup('job','group',7,1000);
  assert.equal(result.timeout,true);
});

test('신덕 실행권과 담기 허가는 정확 탭·작업에 한 번만 부여',async()=>{
  const bg=backgroundMatcher(),sender={tab:{id:7,url:'https://www.upharmmall.co.kr/WosN/Shop/Cust/SimpleOrder'}};
  bg.evaluate(`globalThis.setup=(async()=>{const state=await readState(),g=state.jobs[0].groups[0];g.supplier='신덕';g.executionId='run';g.upharmClaimProtocol=1;g.orders[0].status='waiting';await writeState(state);})();`);await bg.context.setup;
  const message={jobId:'job',groupId:'group',itemId:'item',executionId:'run',phase:'claim'};
  assert.equal((await bg.claimUpharmProgress({...message,executionId:'old'},sender)).ok,false);
  assert.equal((await bg.claimUpharmProgress(message,{tab:{...sender.tab,id:8}})).ok,false);
  const claims=await Promise.all([bg.claimUpharmProgress(message,sender),bg.claimUpharmProgress(message,sender)]);
  assert.deepEqual(claims.map(r=>r.ok),[true,false]);
  const permits=await Promise.all([bg.claimUpharmProgress({...message,phase:'cart'},sender),bg.claimUpharmProgress({...message,phase:'cart'},sender)]);
  assert.deepEqual(permits.map(r=>r.ok),[true,false]);
  assert.equal(bg.state().jobs[0].groups[0].orders[0].cartStarted,true);
});

test('신덕 중단은 완료를 유지하고 실행 중 품목을 재전송하지 않으며 미실행만 반환',async()=>{
  const bg=backgroundMatcher();
  await bg.evaluate(`(async()=>{const state=await readState(),g=state.jobs[0].groups[0];g.supplier='신덕';g.executionId='run';g.upharmClaimProtocol=1;g.orders=[{id:'done',status:'carted',cartConfirmed:true},{id:'current',status:'searching',cartStarted:true},{id:'waiting',status:'waiting'}];await writeState(state);})()`);
  const pending=await bg.interruptUpharmExecution('job','group','reload',{resume:true});
  assert.deepEqual(Array.from(pending,o=>o.id),['waiting']);
  const group=bg.state().jobs[0].groups[0];
  assert.equal(group.orders[0].status,'carted');assert.equal(group.orders[1].status,'manual_review');assert.equal(group.orders[1].stockConfirmed,false);assert.equal(group.orders[2].status,'waiting');assert.equal(group.executionId,'');
  await bg.updateItemStatus({jobId:'job',groupId:'group',itemId:'current',executionId:'run',status:'carted',cartConfirmed:true},{tab:{id:7}});
  assert.equal(bg.state().jobs[0].groups[0].orders[1].status,'manual_review','revoked execution cannot overwrite reconciled state');
});

test('이전 신덕 실행 프로토콜은 미실행 여부를 추정하여 자동 재전송하지 않음',async()=>{
  const bg=backgroundMatcher();
  await bg.evaluate(`(async()=>{const state=await readState();state.jobs[0].groups[0].orders=[{id:'waiting',status:'waiting'}];await writeState(state);})()`);
  assert.equal((await bg.interruptUpharmExecution('job','group','legacy reload',{resume:true})).length,0);
  assert.equal(bg.state().jobs[0].groups[0].orders[0].status,'waiting');
});

test('신덕 페이지 새로고침 복구는 미실행 주문만 딱 한 번 이어감',async()=>{
  const bg=backgroundMatcher();
  await bg.evaluate(`(async()=>{const state=await readState(),g=state.jobs[0].groups[0];g.supplier='신덕';g.orders=[{id:'done',status:'waiting'},{id:'current',status:'waiting'},{id:'waiting',status:'waiting'}];await writeState(state);})()`);
  bg.evaluate(`
    globalThis.sentQueues=[];globalThis.waitCalls=0;
    const tab={id:7,status:'complete',url:'https://www.upharmmall.co.kr/WosN/Shop/Cust/SimpleOrder'};
    chrome.permissions={contains:async()=>true};chrome.tabs.update=async()=>tab;chrome.tabs.get=async()=>tab;
    getReusableUpharmTab=async()=>tab;enterUpharmSimpleOrder=async()=>tab;isUpharmSimpleOrderSurface=async()=>true;waitForTab=async()=>tab;
    prepareWholesaleTabForRetry=async()=>({ok:true,upharmClaimProtocol:1,queueControlProtocol:1});setMainWorldDialogInterception=async()=>{};
    waitForUpharmGroup=async()=>++waitCalls===1?{done:false,reloaded:true}:{done:true};
    sendWholesaleMessage=async(id,message)=>{
      sentQueues.push(message.orders.map(o=>o.id));
      const state=await readState(),g=state.jobs[0].groups[0];
      if(sentQueues.length===1){g.orders[0].status='carted';g.orders[0].cartConfirmed=true;g.orders[1].status='searching';g.orders[1].cartStarted=true;}
      else g.orders[2].status='carted';
      await writeState(state);return {ok:true,accepted:true};
    };
  `);
  await bg.processGroup('job','group');
  assert.deepEqual(JSON.parse(bg.evaluate('JSON.stringify(sentQueues)')),[['done','current','waiting'],['waiting']]);
  assert.deepEqual(bg.state().jobs[0].groups[0].orders.map(o=>o.status),['carted','manual_review','carted']);
});

test('신덕 연결 준비 중 frame 교체는 읽기 확인과 주입만 한 번 재시도',async()=>{
  const bg=backgroundMatcher(fastClock());
  bg.evaluate(`globalThis.injects=0;chrome.tabs.get=async()=>({id:7,status:'complete',url:'https://www.upharmmall.co.kr/WosN/Shop/Cust/SimpleOrder'});chrome.scripting={executeScript:async()=>{injects++;if(injects===1)throw new Error('Frame with id 0 was removed');}};`);
  assert.equal((await bg.prepareWholesaleTabForRetry(7)).ok,true);
  assert.equal(bg.context.injects,2);
  assert.deepEqual(bg.messages.map(m=>m.type),['PING']);
});

test('이전 boolean 주입 표시를 복구하고 정상 수신기는 중복 등록하지 않음',()=>{
  const api=wholesaleMatcher({__cloverOrderWholesaleListener:true});
  assert.equal(api.listeners.size,1);
  const registration=api.context.__cloverOrderWholesaleListener;
  assert.equal(registration.version,'0.1.56');
  api.evaluate(fs.readFileSync(path.join(__dirname,'..','wholesale-content.js'),'utf8'));
  assert.equal(api.listeners.size,1);assert.equal(api.context.__cloverOrderWholesaleListener,registration);
  let ping;registration.listener({type:'PING'}, {},result=>{ping=result;});
  assert.equal(ping.upharmClaimProtocol,1);
});

test('matcher 로딩 실패는 연결 표시를 남기지 않아 재주입 가능',()=>{
  const context=vm.createContext({});
  const source=fs.readFileSync(path.join(__dirname,'..','wholesale-content.js'),'utf8');
  assert.throws(()=>vm.runInContext(source,context),/matcher-core.js is not loaded/);
  assert.equal(context.__cloverOrderWholesaleListener,undefined);
});


test('청원 담기 확인은 동일 코드·규격의 합산 수량이 요청량만큼 늘어야 함',()=>{
  const order={code:'643300020',name:'글리아티린',pack:'90C',quantity:2},row={code:'643300020',name:'글리아티린',pack:'90C',quantity:1};
  const before={rows:[row]},after={rows:[{...row,quantity:3}]};
  assert.equal(matcher.confirmsCartSnapshotAdd(before,after,order),true);
  assert.equal(matcher.confirmsCartSnapshotAdd(before,{rows:[{...row,quantity:2}]},order),false);
  assert.equal(matcher.confirmsCartSnapshotAdd(before,{rows:[{...row,code:'999999999',quantity:3}]},order),false);
  assert.equal(matcher.confirmsCartSnapshotAdd(before,{rows:[{...row,pack:'900C',quantity:3}]},order),false);
  assert.equal(matcher.confirmsCartSnapshotAdd(before,{...before,total:999999,count:99},order),false);
  assert.equal(matcher.confirmsCartSnapshotAdd({rows:[row]},{rows:[row,{...row,quantity:2}]},order),true);
});

test('청원 규격 미표시 주문내역은 검증된 선택과 단일 코드 행일 때만 확인',()=>{
  const order={code:'643300020',name:'글리아티린',pack:'90C',quantity:1},row={code:order.code,name:order.name,quantity:1};
  assert.equal(matcher.confirmsCartSnapshotAdd({rows:[]},{rows:[row]},order),false);
  assert.equal(matcher.confirmsCartSnapshotAdd({rows:[]},{rows:[row]},{...order,selectionVerified:true}),true);
  assert.equal(matcher.confirmsCartSnapshotAdd({rows:[]},{rows:[row,row]},{...order,selectionVerified:true}),false);
  assert.equal(matcher.confirmsCartSnapshotAdd({rows:[{...row,pack:'900C'}]},{rows:[{...row,quantity:2}]},{...order,selectionVerified:true}),false);
});

test('청원 페이지 리로드는 완료 품목을 대기로 되돌리지 않고 저장된 체크포인트로 확인',async()=>{
  const bg=backgroundMatcher(fastClock());
  await bg.evaluate(`(async()=>{const state=await readState(),g=state.jobs[0].groups[0];g.supplier='청원양행';g.orders=[{id:'done',status:'carted',cartConfirmed:true},{id:'pending',status:'searching',code:'643300020',pack:'90C',quantity:2,cartCheckpoint:{tabId:7,order:{code:'643300020',pack:'90C',quantity:2},snapshot:{rows:[{code:'643300020',pack:'90C',quantity:1}]}}}];await writeState(state);})()`);
  bg.evaluate(`waitForTab=async()=>({id:7,status:'complete'});injectWholesaleScripts=async()=>{};let reads=0;chrome.tabs.sendMessage=async(id,message)=>message.type==='GET_CHUNGONE_ORDER_SNAPSHOT'?{ok:true,snapshot:{rows:++reads===1?[]:[{code:'643300020',pack:'90C',quantity:3}]}}:{ok:true};`);
  const result=await bg.recoverChungoneReload(7,'job','group',[{id:'done'},{id:'pending'}]);
  assert.equal(result.confirmed,1);assert.equal(result.uncertain,0);
  assert.deepEqual(bg.state().jobs[0].groups[0].orders.map(o=>[o.id,o.status,o.cartConfirmed]),[['done','carted',true],['pending','carted',true]]);
});

test('청원 체크포인트는 새로고침 전에 저장하고 잘못된 탭은 거부',async()=>{
  const bg=backgroundMatcher(),message={jobId:'job',groupId:'group',itemId:'item',snapshot:{rows:[]}};
  assert.equal((await bg.storeChungoneCheckpoint(message,{tab:{id:8,url:'https://p.chungone.co.kr/order/order_list.asp'}})).ok,false);
  await bg.evaluate(`(async()=>{const state=await readState();state.jobs[0].groups[0].supplier='청원양행';await writeState(state);})()`);
  assert.equal((await bg.storeChungoneCheckpoint(message,{tab:{id:7,url:'https://p.chungone.co.kr/order/order_list.asp'}})).ok,true);
  assert.equal(bg.state().jobs[0].groups[0].orders[0].cartCheckpoint.tabId,7);
});

test('청원 완료 결과 조회는 승인 앱의 동일 작업·코드·규격·수량에만 응답',async()=>{
  const bg=backgroundMatcher(),sender={tab:{id:1,url:'https://cloverfoxcat-glitch.github.io/cloverorder/'}};
  await bg.evaluate(`(async()=>{const state=await readState(),g=state.jobs[0].groups[0];g.supplier='청원양행';Object.assign(g.orders[0],{status:'carted',cartConfirmed:true,cartProof:{kind:'quantity_delta'},code:'643300020',pack:'90C',quantity:2});await writeState(state);})()`);
  const query={jobId:'job',orderId:'item',code:'643300020',pack:'90C',quantity:2};
  assert.equal((await bg.confirmedCartResults([query],sender)).length,1);
  for(const changed of [{pack:'900C'},{quantity:3},{jobId:'old'},{code:'999999999'}])assert.equal((await bg.confirmedCartResults([{...query,...changed}],sender)).length,0);
  assert.equal((await bg.confirmedCartResults([query],{tab:{url:'https://example.test/'}})).length,0);
});


test('청원 정상 알림은 실제 동일 규격 수량 증가 증거가 있을 때만 완료로 유지',async()=>{
  const order={id:'item',code:'643300020',name:'글리아티린',pack:'90C',quantity:2},row={code:order.code,name:order.name,pack:'90C',quantity:1};
  for(const valid of [true,false]){
    const api=wholesaleMatcher(fastClock()),message={adapter:'chungone',supplier:'청원양행',jobId:'j',groupId:'g'};
    await api.report(message,order,'searching','검색중');api.getCapture().messages.push('장바구니에 반영했습니다.');
    await api.report(message,order,'carted','실제 반영 확인',[],undefined,{before:{rows:[row]},after:{rows:[{...row,pack:valid?'90C':'900C',quantity:3}]},selectionVerified:true});
    assert.equal(api.messages.at(-1).status,valid?'carted':'manual_review');
    assert.equal(api.messages.at(-1).cartConfirmed,valid);
  }
});


test('백제 정상 담기 알림은 정확한 코드·규격의 수량 증가가 확인될 때 완료',async()=>{
  const api=wholesaleMatcher(fastClock()),message={adapter:'baikje',supplier:'백제약품',jobId:'j',groupId:'g'},order={id:'silotan',code:'111111111',pack:'100T',quantity:1};
  await api.report(message,order,'searching','검색중');api.getCapture().messages.push('장바구니에 담았습니다.');
  await api.report(message,order,'carted','목록 반영 확인',[],undefined,{before:{rows:[{code:order.code,pack:'100T',quantity:1}]},after:{rows:[{code:order.code,pack:'100T',quantity:2}]},selectionVerified:true});
  assert.equal(api.messages.at(-1).status,'carted');assert.equal(api.messages.at(-1).cartConfirmed,true);
});

test('백제 정확 행 재고 0 증거는 팝업으로 지워지지 않고 알림만으로는 품절 확정하지 않음',async()=>{
  const message={adapter:'baikje',supplier:'백제약품',jobId:'j',groupId:'g'},order={id:'unito'};
  for(const confirmed of [true,false]){
    const api=wholesaleMatcher(fastClock());await api.report(message,order,'searching','검색중');api.getCapture().messages.push('재고가 없습니다.');
    await api.report(message,order,'failed',confirmed?'[백제약품] 실제검색어: 111111111 / 검색건수: 1 / 실패사유: 재고0품절 · 보험코드·규격 일치 행의 재고가 0':'도매상 알림: 재고가 없습니다.',[],confirmed?0:undefined);
    assert.equal(api.messages.at(-1).stockConfirmed,confirmed);
  }
});


test('백제 확인된 완료 결과도 동일 작업·규격 조회로 복구하고 미확정 결과는 제외',async()=>{
  const bg=backgroundMatcher(),sender={tab:{id:1,url:'https://cloverfoxcat-glitch.github.io/cloverorder/'}};
  await bg.evaluate(`(async()=>{const state=await readState(),g=state.jobs[0].groups[0];g.supplier='백제약품';Object.assign(g.orders[0],{status:'carted',cartConfirmed:true,cartProof:{kind:'quantity_delta'},code:'111111111',pack:'100T',quantity:1});await writeState(state);})()`);
  const query={jobId:'job',orderId:'item',code:'111111111',pack:'100T',quantity:1};
  assert.equal((await bg.confirmedCartResults([query],sender)).length,1);
  assert.equal((await bg.confirmedCartResults([{...query,pack:'1000T'}],sender)).length,0);
  await bg.evaluate(`(async()=>{const state=await readState();state.jobs[0].groups[0].orders[0].cartConfirmed=false;await writeState(state);})()`);
  assert.equal((await bg.confirmedCartResults([query],sender)).length,0);
});


test('읽기 전용 담김 재확인은 옛 대기의 저장 기준과 실제 증가가 일치할 때만 완료 복구',async()=>{
  const bg=backgroundMatcher(),sender={tab:{id:1,url:'https://cloverfoxcat-glitch.github.io/cloverorder/'}};
  await bg.evaluate(`(async()=>{const state=await readState(),job=state.jobs[0],g=job.groups[0];job.createdAt=new Date().toISOString();g.supplier='청원양행';g.orders=[{id:'item',name:'글리아티린',code:'111111111',pack:'90C',quantity:2,status:'manual_review',cartCheckpoint:{tabId:7,order:{code:'111111111',pack:'90C',quantity:2},snapshot:{rows:[{code:'111111111',pack:'90C',quantity:1}]}}}];await writeState(state);})()`);
  bg.evaluate(`chrome.runtime.getManifest=()=>({version:'0.1.56'});chrome.tabs.get=async()=>({id:7,status:'complete',url:'https://p.chungone.co.kr/order/order_list.asp'});chrome.tabs.reload=chrome.tabs.update=chrome.tabs.create=async()=>{throw new Error('read-only violation');};injectWholesaleScripts=async()=>{};globalThis.requests=[];chrome.tabs.sendMessage=async(id,message)=>{requests.push(message.type);if(message.type==='PING')return{ok:true,version:'0.1.56'};if(message.type==='GET_CART_DIAGNOSTIC')return{ok:true,snapshot:{rows:[{code:'111111111',pack:'90C',quantity:3}]},documents:[]};return {ok:true};};`);
  const result=await bg.inspectOrderDiagnostic({order:{id:'item',name:'글리아티린',code:'111111111',pack:'90C',quantity:2,supplier:'청원양행',lastAddedAt:Date.now()-1000}},sender);
  assert.equal(result.receipt.cartConfirmed,true);assert.equal(result.receipt.cartProof.kind,'quantity_delta');assert.equal(result.receipt.cartProof.code,'111111111');assert.equal(result.receipt.cartProof.pack,'90C');assert.equal(result.receipt.cartProof.quantity,2);assert.equal(bg.state().jobs[0].groups[0].orders[0].status,'carted');
  assert.deepEqual(JSON.parse(bg.evaluate('JSON.stringify(requests.filter(type=>type!=="APP_ITEM_STATUS"))')),['PING','GET_CART_DIAGNOSTIC']);
});

test('현재 장바구니에 상품이 있어도 담기 전 기준이 없으면 읽기 전용 확인이 완료를 추정하지 않음',async()=>{
  const bg=backgroundMatcher(),sender={tab:{id:1,url:'https://cloverfoxcat-glitch.github.io/cloverorder/'}};
  await bg.evaluate(`(async()=>{const state=await readState(),job=state.jobs[0],g=job.groups[0];job.createdAt=new Date().toISOString();g.supplier='백제약품';g.orders=[{id:'item',name:'실로탄정',code:'111111111',pack:'100T',quantity:1,status:'manual_review'}];await writeState(state);})()`);
  bg.evaluate(`chrome.runtime.getManifest=()=>({version:'0.1.56'});chrome.tabs.get=async()=>({id:7,status:'complete',url:'https://ibjp.co.kr/dist/comOrd'});injectWholesaleScripts=async()=>{};chrome.tabs.sendMessage=async(id,m)=>m.type==='PING'?{ok:true,version:'0.1.56'}:{ok:true,snapshot:{rows:[{code:'111111111',pack:'100T',quantity:99}]},documents:[]};`);
  const result=await bg.inspectOrderDiagnostic({order:{id:'item',name:'실로탄정',code:'111111111',pack:'100T',quantity:1,supplier:'백제약품',lastAddedAt:Date.now()-1000}},sender);
  assert.equal(result.receipt,undefined);assert.match(result.reason,/기준 기록/);assert.equal(bg.state().jobs[0].groups[0].orders[0].status,'manual_review');
  assert.equal((await bg.inspectOrderDiagnostic({order:{}},{tab:{url:'https://example.test/'}})).ok,false);
});

test('읽기 전용 재확인은 다른 규격의 이전 기준으로 완료 처리하지 않음',async()=>{
  const bg=backgroundMatcher(),sender={tab:{id:1,url:'https://cloverfoxcat-glitch.github.io/cloverorder/'}};
  await bg.evaluate(`(async()=>{const state=await readState(),job=state.jobs[0],g=job.groups[0];job.createdAt=new Date().toISOString();g.supplier='백제약품';g.orders=[{id:'item',code:'111111111',pack:'100T',quantity:1,status:'manual_review',cartCheckpoint:{tabId:7,order:{code:'111111111',pack:'1000T',quantity:1},snapshot:{rows:[]}}}];await writeState(state);})()`);
  bg.evaluate(`chrome.runtime.getManifest=()=>({version:'0.1.56'});chrome.tabs.get=async()=>({id:7,status:'complete',url:'https://ibjp.co.kr/dist/comOrd'});injectWholesaleScripts=async()=>{};chrome.tabs.sendMessage=async(id,m)=>m.type==='PING'?{ok:true,version:'0.1.56'}:{ok:true,snapshot:{rows:[{code:'111111111',pack:'1000T',quantity:1}]},documents:[]};`);
  const result=await bg.inspectOrderDiagnostic({jobId:'job',order:{id:'item',code:'111111111',pack:'100T',quantity:1,supplier:'백제약품',lastAddedAt:Date.now()-1000}},sender);
  assert.equal(result.receipt,undefined);assert.equal(bg.state().jobs[0].groups[0].orders[0].status,'manual_review');
});

test('청원 실제 주문내역: 코드 열 없이 상품명·함량·규격·수량을 정확히 확인',()=>{
  for(const [name,display,pack,quantity] of [
    ['로수젯정 10/10mg','로수젯정10/10MG 30T','30T',3],
    ['네오마릴정 1mg','네오마릴정1MG 30T','30T',1],
    ['한미탐스캡슐 0.4mg','한미탐스캡슐0.4MG 30C','30C',3],
  ]){
    const order={name,code:'643507490',pack,quantity,selectionVerified:true},row={name:display,code:'',pack,quantity};
    assert.equal(matcher.confirmsCartSnapshotAdd({rows:[]},{rows:[row]},order),true);
    assert.equal(matcher.cartSnapshotHasQuantity({rows:[row]},order),true);
    assert.equal(matcher.confirmsCartSnapshotAdd({rows:[row]},{rows:[row]},order),false);
    for(const changed of [{pack:'300T'},{name:display.replace('10/10','10/20').replace('0.4','4').replace('1MG','2MG')},{code:'999999999'},{quantity:quantity-1}])
      assert.equal(matcher.cartSnapshotHasQuantity({rows:[{...row,...changed}]},order),false);
    assert.equal(matcher.confirmsCartSnapshotAdd({rows:[]},{rows:[row]},{...order,selectionVerified:false}),false);
  }
});

test('재주입은 수신기 API 지원 여부와 무관하게 1개 엔진이며 동일 작업도 한 번만 실행',async()=>{
  const api=wholesaleMatcher();
  api.evaluate(`chrome.runtime.onMessage.hasListener=undefined;globalThis.runs=0;testMatcher.setRunner(async()=>{runs++;await Promise.resolve();return [];});`);
  const source=fs.readFileSync(path.join(__dirname,'..','wholesale-content.js'),'utf8');
  api.evaluate(source);api.evaluate(source);
  assert.equal(api.listeners.size,1);
  const listener=[...api.listeners][0],message={type:'RUN_VENDOR_QUEUE',adapter:'generic',jobId:'job',groupId:'group',orders:[{id:'item',code:'643507490',pack:'30C',quantity:3}]};
  const results=await Promise.all([new Promise(resolve=>listener(message,{},resolve)),new Promise(resolve=>listener(message,{},resolve))]);
  assert.equal(api.evaluate('runs'),1);assert.equal(results.every(result=>result.ok),true);
});

test('옛 담기 실패와 정확한 현재 주문내역이 있어도 기준 증가 증거가 없으면 자동 완료 금지',async()=>{
  for(const supplier of ['청원양행','백제약품']){
    const bg=backgroundMatcher(),sender={tab:{id:1,url:'https://cloverfoxcat-glitch.github.io/cloverorder/'}};
    await bg.evaluate(`(async()=>{const state=await readState(),job=state.jobs[0],g=job.groups[0];job.createdAt=new Date().toISOString();g.supplier=${JSON.stringify(supplier)};g.orders=[{id:'item',name:'실로탄정 100mg',code:'657805060',pack:'100T',quantity:1,status:'manual_review',message:'장바구니에 품목이 추가된 것을 확인하지 못했습니다.'}];await writeState(state);})()`);
    bg.evaluate(`chrome.runtime.getManifest=()=>({version:'0.1.57'});chrome.tabs.get=async()=>({id:7,status:'complete',url:${JSON.stringify(supplier==='청원양행'?'https://p.chungone.co.kr/order/order_list.asp':'https://ibjp.co.kr/dist/comOrd')}});injectWholesaleScripts=async()=>{};chrome.tabs.reload=chrome.tabs.create=chrome.tabs.update=async()=>{throw new Error('read-only violation');};chrome.tabs.sendMessage=async(id,m)=>m.type==='PING'?{ok:true,version:'0.1.57'}:{ok:true,snapshot:{rows:[{name:'실로탄정100MG 100T',code:'',pack:'100T',quantity:1}]}};`);
    const query={order:{id:'item',name:'실로탄정 100mg',code:'657805060',pack:'100T',quantity:1,orderQuantity:1,supplier,lastAddedAt:Date.now()-1000}};
    const result=await bg.inspectOrderDiagnostic(query,sender);
    assert.equal(result.receipt,undefined);assert.equal(bg.state().jobs[0].groups[0].orders[0].status,'manual_review');
  }
});

test('옛 대기 재확인은 부분 재주문의 총수량 부족이나 검색실패를 완료로 오인하지 않음',async()=>{
  for(const message of ['장바구니 반영을 확인하지 못했습니다.','상품 검색 결과 로딩 시간초과']){
    const bg=backgroundMatcher(),sender={tab:{url:'https://cloverfoxcat-glitch.github.io/cloverorder/'}};
    await bg.evaluate(`(async()=>{const s=await readState(),j=s.jobs[0],g=j.groups[0];j.createdAt=new Date().toISOString();g.supplier='청원양행';g.orders=[{id:'item',name:'한미탐스캡슐 0.4mg',code:'643507490',pack:'30C',quantity:1,status:'manual_review',message:${JSON.stringify(message)}}];await writeState(s);})()`);
    bg.evaluate(`chrome.runtime.getManifest=()=>({version:'0.1.57'});chrome.tabs.get=async()=>({id:7,status:'complete',url:'https://p.chungone.co.kr/order/order_list.asp'});injectWholesaleScripts=async()=>{};chrome.tabs.sendMessage=async(id,m)=>m.type==='PING'?{ok:true}:{ok:true,snapshot:{rows:[{name:'한미탐스캡슐0.4MG 30C',code:'',pack:'30C',quantity:1}]}};`);
    const result=await bg.inspectOrderDiagnostic({order:{id:'item',code:'643507490',name:'한미탐스캡슐 0.4mg',pack:'30C',quantity:1,orderQuantity:message.startsWith('장바구니')?3:1,supplier:'청원양행',lastAddedAt:Date.now()-1000}},sender);
    assert.equal(result.receipt,undefined);
  }
});

test('티제이팜 옛 엔진 복구 요청도 새로고침·재검색 없이 미확인 종료',async()=>{
  const bg=backgroundMatcher();
  await bg.evaluate(`(async()=>{const state=await readState(),g=state.jobs[0].groups[0];g.orders=[{id:'done',status:'carted',cartConfirmed:true},{id:'pending',status:'waiting'}];await writeState(state);})()`);
  bg.evaluate(`globalThis.reloads=0;globalThis.runs=[];const tab={id:7,status:'complete',url:'https://www.tjp.co.kr/Order/'};chrome.permissions={contains:async()=>true};getReusableTjpTab=async()=>tab;chrome.tabs.update=chrome.tabs.get=async()=>tab;chrome.tabs.reload=async()=>{reloads++;};waitForTab=async()=>tab;prepareWholesaleTabForRetry=async()=>({ok:true,queueControlProtocol:1});injectWholesaleScripts=async()=>{};setMainWorldDialogInterception=async()=>{};sendWholesaleMessage=async(id,message)=>{runs.push({ids:message.orders.map(order=>order.id),retry:message.tjpOverlayRecoveryAttempt});return runs.length===1?{ok:false,tjpOverlayRecoveryFrom:0}:{ok:true,tjpOverlayFailedFrom:0};};`);
  await bg.processGroup('job','group');
  assert.equal(bg.evaluate('reloads'),0);
  assert.deepEqual(JSON.parse(bg.evaluate('JSON.stringify(runs)')),[{ids:['pending'],retry:false}]);
  assert.equal(bg.state().jobs[0].groups[0].orders[0].cartConfirmed,true);
  assert.equal(bg.state().jobs[0].groups[0].status,'manual_review');
});

test('실로탄 실제 진단: 새 waiting에 가리지 않고 열린 탭을 읽되 기준 없는 과거 대기는 보존',async()=>{
  for(const olderAttempt of [true,false]){
    const bg=backgroundMatcher(),sender={tab:{url:'https://cloverfoxcat-glitch.github.io/cloverorder/'}};
    await bg.evaluate(`(async()=>{const state=await readState(),order={id:'silotan',name:'실로탄정 100mg',code:'657805060',pack:'100T',quantity:1};state.jobs=[{id:'new',createdAt:new Date().toISOString(),groups:[{id:'new-group',supplier:'백제약품',tabId:null,orders:[{...order,status:'waiting',message:''}]}]},...(${olderAttempt}?[{id:'attempted',createdAt:new Date(Date.now()-1000).toISOString(),groups:[{id:'old-group',supplier:'백제약품',tabId:7,orders:[{...order,status:'manual_review',message:'백제약품 오른쪽 장바구니에 품목이 추가된 것을 확인하지 못했습니다.'}]}]}]:[])];await writeState(state);})()`);
    bg.evaluate(`globalThis.readTabs=[];chrome.runtime.getManifest=()=>({version:'0.1.57'});chrome.tabs.get=async()=>{throw new Error('No tab with id');};chrome.tabs.query=async()=>[{id:12,url:'https://ibjp.co.kr/dist/comOrd',status:'complete'}];chrome.tabs.create=chrome.tabs.update=chrome.tabs.reload=async()=>{throw new Error('read-only violation');};injectWholesaleScripts=async id=>readTabs.push(id);chrome.tabs.sendMessage=async(id,m)=>m.type==='PING'?{ok:true,version:'0.1.57'}:{ok:true,snapshot:{rows:[{name:'실로탄정100MG 100T',code:'',pack:'100T',quantity:1}]}};`);
    const result=await bg.inspectOrderDiagnostic({jobId:'new',order:{id:'silotan',name:'실로탄정 100mg',code:'657805060',pack:'100T',quantity:1,orderQuantity:1,supplier:'백제약품',lastAddedAt:Date.now()-2000,confirmationPending:true}},sender);
    assert.equal(result.receipt,undefined);assert.equal(result.job.id,olderAttempt?'attempted':'new');
    assert.equal(result.reconnectedTab,true);assert.deepEqual(JSON.parse(bg.evaluate('JSON.stringify(readTabs)')),[12]);
    assert.deepEqual(bg.state().jobs.map(job=>job.groups[0].orders[0].status),olderAttempt?['waiting','manual_review']:['waiting']);
  }
});

test('새 waiting 작업만 있고 담기 확인 요청이 아니면 현재 장바구니 존재만으로 완료하지 않음',async()=>{
  const bg=backgroundMatcher(),sender={tab:{url:'https://cloverfoxcat-glitch.github.io/cloverorder/'}};
  await bg.evaluate(`(async()=>{const state=await readState(),j=state.jobs[0],g=j.groups[0];j.createdAt=new Date().toISOString();g.supplier='백제약품';g.tabId=null;g.orders=[{id:'item',name:'실로탄정 100mg',code:'657805060',pack:'100T',quantity:1,status:'waiting'}];await writeState(state);})()`);
  bg.evaluate(`chrome.runtime.getManifest=()=>({version:'0.1.57'});chrome.tabs.query=async()=>[{id:12,url:'https://ibjp.co.kr/dist/comOrd',status:'complete'}];injectWholesaleScripts=async()=>{};chrome.tabs.sendMessage=async(id,m)=>m.type==='PING'?{ok:true}:{ok:true,snapshot:{rows:[{name:'실로탄정100MG 100T',code:'',pack:'100T',quantity:1}]}};`);
  const result=await bg.inspectOrderDiagnostic({order:{id:'item',name:'실로탄정 100mg',code:'657805060',pack:'100T',quantity:1,supplier:'백제약품',lastAddedAt:Date.now()-1000}},sender);
  assert.equal(result.receipt,undefined);assert.equal(bg.state().jobs[0].groups[0].orders[0].status,'waiting');
});

test('열린 탭 재연결도 코드·규격·수량이 다른 장바구니를 완료 근거로 사용하지 않음',async()=>{
  for(const changed of [{code:'999999999'},{pack:'1000T'},{quantity:0}]){
    const bg=backgroundMatcher(),sender={tab:{url:'https://cloverfoxcat-glitch.github.io/cloverorder/'}};
    await bg.evaluate(`(async()=>{const s=await readState(),j=s.jobs[0],g=j.groups[0];j.createdAt=new Date().toISOString();g.supplier='백제약품';g.tabId=null;g.orders=[{id:'item',name:'실로탄정 100mg',code:'657805060',pack:'100T',quantity:1,status:'waiting'}];await writeState(s);})()`);
    bg.evaluate(`chrome.runtime.getManifest=()=>({version:'0.1.57'});chrome.tabs.query=async()=>[{id:12,url:'https://ibjp.co.kr/dist/comOrd',status:'complete'}];injectWholesaleScripts=async()=>{};chrome.tabs.sendMessage=async(id,m)=>m.type==='PING'?{ok:true}:{ok:true,snapshot:{rows:[{name:'실로탄정100MG 100T',code:'657805060',pack:'100T',quantity:1,...${JSON.stringify(changed)}}]}};`);
    const result=await bg.inspectOrderDiagnostic({order:{id:'item',name:'실로탄정 100mg',code:'657805060',pack:'100T',quantity:1,supplier:'백제약품',lastAddedAt:Date.now()-1000,confirmationPending:true}},sender);
    assert.equal(result.receipt,undefined);assert.equal(bg.state().jobs[0].groups[0].orders[0].status,'waiting');
  }
});

test('읽기 확인으로 완료된 작업의 늦은 검색 요청은 거부하고 거래처 엔진이 건너뜀',async()=>{
  const bg=backgroundMatcher();
  await bg.evaluate(`(async()=>{const state=await readState();Object.assign(state.jobs[0].groups[0].orders[0],{status:'carted',cartConfirmed:true});await writeState(state);})()`);
  const response=await bg.updateItemStatus({jobId:'job',groupId:'group',itemId:'item',status:'searching'},{tab:{id:7}});
  assert.equal(response.accepted,false);assert.equal(response.alreadyCarted,true);
  for(const runner of ['runBaekjeQueue','runChungoneQueue','runTjpQueueNow']){
    const api=wholesaleMatcher();api.evaluate(`chrome.runtime.sendMessage=async message=>{globalThis.onlyMessage=message;return {ok:true,accepted:false,alreadyCarted:true};};`);
    await api[runner]({orders:[{id:'item',code:'657805060',pack:'100T',quantity:1}]});
    assert.equal(api.evaluate('onlyMessage.status'),'searching');
  }
});

test('읽기 확인으로 전체 완료된 대기열은 거래처 탭 준비 없이 종료',async()=>{
  const bg=backgroundMatcher();
  await bg.evaluate(`(async()=>{const s=await readState(),g=s.jobs[0].groups[0];g.supplier='백제약품';g.status='carted';Object.assign(g.orders[0],{status:'carted',cartConfirmed:true});await writeState(s);})()`);
  const result=await bg.processGroup('job','group');
  assert.equal(result.ok,true);assert.equal(bg.messages.length,0);
});

test('티제이팜 실제 요청 상태는 MAIN 세계의 AJAX·DataTables 상태만 읽고 거래처 밖은 거부',async()=>{
  const bg=backgroundMatcher();
  bg.evaluate(`globalThis.handlers={};globalThis.probeCalls=0;const table={};globalThis.document={readyState:'complete',querySelector:selector=>selector==='#table_id_1'?table:null};
    const settings={nTable:table,bDrawing:false,bInitialised:true,_bInitComplete:true,jqXHR:{readyState:4}};
    function jq(){return {on:(event,handler)=>{handlers[event]=handler;},off:()=>{}};}jq.active=0;jq.fn={on(){},dataTable:{settings:[settings]}};globalThis.window={jQuery:jq};globalThis.settings=settings;
    chrome.scripting={executeScript:async({world,func,args=[]})=>{if(world!=='MAIN')throw new Error('wrong world');probeCalls++;return [{result:func(...args)}];}};`);
  const sender={tab:{id:7,url:'https://www.tjp.co.kr/Order/'}};
  const idle=await bg.readTjpSearchState(sender);
  assert.equal(idle.jqueryActive,0);assert.equal(idle.tableKnown,true);assert.equal(idle.processing,false);
  bg.evaluate(`handlers['ajaxSend.cloverOrderSearchProbe']();window.jQuery.active=1;settings.jqXHR.readyState=2;`);
  const busy=await bg.readTjpSearchState(sender);assert.equal(busy.started,1);assert.equal(busy.processing,true);assert.equal(busy.jqueryActive,1);
  bg.evaluate(`handlers['ajaxComplete.cloverOrderSearchProbe']();window.jQuery.active=0;settings.jqXHR.readyState=4;`);
  const done=await bg.readTjpSearchState(sender);assert.equal(done.completed,1);assert.equal(done.processing,false);
  assert.equal((await bg.readTjpSearchState({tab:{id:8,url:'https://example.test/'}})).ok,false);assert.equal(bg.evaluate('probeCalls'),3);
  assert.equal(Object.keys(done).some(key=>/url|token|cookie|body/i.test(key)),false);
  assert.deepEqual(Object.keys(done.response).sort(),['complete','kind','rows','status','xhrId']);
  bg.evaluate(`settings.jqXHR.status=200;settings.jqXHR.responseJSON={data:[{password:'PRIVATE_RESPONSE',url:'PRIVATE_URL'}]};settings.jqXHR.responseText='PRIVATE_BODY';`);
  const sanitized=await bg.readTjpSearchState(sender);
  assert.equal(sanitized.response.kind,'array');assert.equal(sanitized.response.rows,1);
  assert.equal(JSON.stringify(sanitized).includes('PRIVATE_'),false);
  bg.evaluate(`handlers['xhr.dt.cloverOrderSearchProbe']({},settings,null,{readyState:4,status:200,responseJSON:null});`);
  const eventNull=await bg.readTjpSearchState(sender);
  assert.equal(eventNull.response.kind,'null');assert.equal(eventNull.responseSequence,1);
  assert.ok(eventNull.response.xhrId>sanitized.response.xhrId);
});

test('티제이팜 로딩 표시 우회는 실제 AJAX·표 처리가 끝났다는 증거가 모두 있을 때만 허용',()=>{
  const api=wholesaleMatcher(),idle={ok:true,documentReady:true,jqueryPresent:true,tableKnown:true,jqueryActive:0,processing:false};
  assert.equal(api.tjpVerifiedIdle(idle),true);
  for(const changed of [{ok:false},{documentReady:false},{jqueryPresent:false},{tableKnown:false},{jqueryActive:1},{jqueryActive:null},{processing:true}])assert.equal(api.tjpVerifiedIdle({...idle,...changed}),false);
});

test('티제이팜 상품명/보험코드 입력칸은 고정 ID보다 실제 표시된 라벨로 선택',()=>{
  const input=placeholder=>({nodeType:1,type:'text',getAttribute:name=>name==='placeholder'?placeholder:null,getClientRects:()=>[{}],closest:()=>null});
  const product=input('상품명/보험코드 입력'),company=input('제약사명 입력'),button={};
  const scope={querySelectorAll:()=>[product,company]};
  const api=wholesaleMatcher({getComputedStyle:()=>({display:'block',visibility:'visible',opacity:'1'}),document:{querySelector:selector=>({'#search_div_1':scope,'#search_name_1':product,'#search_name_2':company,'#search_div_1 button':button})[selector]||null}});
  const fields=api.tjpSearchControls();assert.equal(fields.searchField,product);assert.equal(fields.nameField,company);assert.equal(fields.searchButton,button);
});

test('란투스 실제 규격 3ml*5S는 요청 5S만 허용하고 10S·5PEN 대체는 거부',()=>{
  const api=wholesaleMatcher(),order={code:'652000581',pack:'5S'};
  assert.equal(api.orderPackMatches('3ml*5S',order,order.code),true);
  assert.equal(api.orderPackMatches('3ml*10S',order,order.code),false);
  assert.equal(api.orderPackMatches('3ml*5PEN',order,order.code),false);
});

test('활성 동일 주문의 중복 전달은 같은 작업으로 합치고 새 대기열을 만들지 않음',async()=>{
  const bg=backgroundMatcher();bg.evaluate('processJob=async()=>new Promise(()=>{});');
  const input=[{id:'duplicate',name:'검증정',code:'777777777',pack:'30T',quantity:1,supplier:'백제약품'}];
  const [left,right]=await Promise.all([bg.queueOrders(input,1),bg.queueOrders(input,1)]);
  assert.equal(left.jobId,right.jobId);assert.equal(right.deduplicated,true);
  assert.equal(bg.state().jobs.filter(job=>job.id===left.jobId).length,1);
});

test('새 작업 저장·완료 결과 저장·비교 그룹 추가가 겹쳐도 서로 덮어쓰지 않음',async()=>{
  const bg=backgroundMatcher();
  await bg.evaluate(`(async()=>{const state=await readState();Object.assign(state.jobs[0].groups[0].orders[0],{name:'검증정',code:'111111111',pack:'30T',quantity:1});await writeState(state);})()`);
  bg.evaluate('processJob=async()=>new Promise(()=>{});');
  const [queued,done]=await Promise.all([
    bg.queueOrders([{id:'new',name:'다른검증정',code:'222222222',pack:'100T',quantity:1,supplier:'백제약품'}],1),
    bg.updateItemStatus({jobId:'job',groupId:'group',itemId:'item',status:'carted',cartConfirmed:true,cartEvidence:{before:{rows:[]},after:{rows:[{code:'111111111',pack:'30T',quantity:1}]},selectionVerified:true}},{tab:{id:7}}),
    bg.appendJobGroup('job',{id:'comparison',supplier:'지오팜',quoteOnly:true,orders:[]}),
  ]);
  assert.equal(done.accepted,true);assert.equal(bg.state().jobs.some(job=>job.id===queued.jobId),true);
  const original=bg.state().jobs.find(job=>job.id==='job');assert.equal(original.groups[0].orders[0].cartProof.kind,'quantity_delta');assert.equal(original.groups.some(group=>group.id==='comparison'),true);
});

test('저장된 cartConfirmed 플래그만 있는 옛 결과는 확인된 영수증으로 재사용하지 않음',async()=>{
  const bg=backgroundMatcher();
  await bg.evaluate(`(async()=>{const state=await readState(),g=state.jobs[0].groups[0];g.supplier='백제약품';Object.assign(g.orders[0],{code:'657805060',pack:'100T',quantity:1,status:'carted',cartConfirmed:true});await writeState(state);})()`);
  const receipts=await bg.confirmedCartResults([{jobId:'job',orderId:'item',code:'657805060',pack:'100T',quantity:1}],{tab:{url:'https://cloverfoxcat-glitch.github.io/cloverorder/'}});
  assert.equal(receipts.length,0);
});

test('최저가 비교의 확인된 성공은 원본 주문에도 완료 증거를 저장하고 영수증으로 재조회',async()=>{
  const bg=backgroundMatcher();
  await bg.evaluate(`(async()=>{const s=await readState();s.jobs=[{id:'compare',sourceTabId:1,groups:[],compareOrders:[{id:'item',name:'합성검증약',code:'',pack:'30T',quantity:1,supplier:'신덕',lowestPriceCompare:true,status:'waiting'}]}];await writeState(s);})()`);
  bg.evaluate(`processGroup=async(jobId,groupId)=>{const state=await readState(),job=state.jobs.find(job=>job.id===jobId),group=job.groups.find(group=>group.id===groupId);if(group.quoteOnly){const price=group.supplier==='지오팜'?100:200,order=group.orders[0];return {quotes:[{supplier:group.supplier,price,stockAvailable:10,selection:{name:order.name,code:order.code,pack:order.pack,price,stock:10}}],comparisonChecks:[{orderId:order.id,status:'ok',kind:'offer'}]};}await mutateGroup(jobId,groupId,g=>Object.assign(g.orders[0],{status:'carted',cartConfirmed:true,cartProof:{kind:'quantity_delta',code:group.orders[0].code,pack:group.orders[0].pack,quantity:group.orders[0].quantity},executionVersion:'0.1.72',message:'합성 검증 수량 증가 확인'}));return {ok:true};};`);
  await bg.evaluate("processJob('compare')");
  const original=bg.state().jobs[0].compareOrders[0];
  assert.equal(original.status,'carted');assert.equal(original.cartConfirmed,true);assert.equal(original.cartProof.kind,'quantity_delta');assert.equal(original.supplier,'지오팜');
  const receipts=await bg.confirmedCartResults([{jobId:'compare',orderId:'item',code:'',pack:'30T',quantity:1}],{tab:{url:'https://cloverfoxcat-glitch.github.io/cloverorder/'}});
  assert.equal(receipts.length,1);assert.equal(receipts[0].supplier,'지오팜');
});


test('빈 렌더링 증거 없는 TJP null·잘못된 JSON·DataTables 오류는 미확인 로딩 오류이며 품절·검색 0건 폴백 근거가 아님',()=>{
  const api=wholesaleMatcher(),before={responseSequence:0,tableErrors:0,response:{xhrId:1}};
  for(const response of [{xhrId:2,status:200,kind:'null'},{xhrId:2,status:200,kind:'invalid_json'},{xhrId:2,status:503,kind:'object'}]){
    let failure;try{api.assertTjpSearchResponse({responseSequence:1,tableErrors:0,response},before);}catch(error){failure=error;}
    assert.ok(failure);assert.equal(matcher.failureKind(failure),'loading_error');assert.equal(matcher.transientSearchFailure(failure),true);assert.equal(matcher.canTryNextSupplier(failure),false);
  }
  assert.throws(()=>api.assertTjpSearchResponse({tableErrors:1},before),/DataTables/);
});

test('TJP 다른 AJAX 완료·과거 null·기존 코드 행은 새 검색 응답의 증거가 아님',()=>{
  const api=wholesaleMatcher(),before={started:1,completed:1,responseSequence:2,tableErrors:0,response:{xhrId:3,status:200,kind:'null'}};
  const unrelated={...before,started:9,completed:9};
  assert.equal(api.tjpFreshResponse(unrelated,before),false);
  assert.doesNotThrow(()=>api.assertTjpSearchResponse(unrelated,before));
  assert.equal(api.tjpFreshResponse({...unrelated,responseSequence:3},before),true);
  assert.equal(api.tjpFreshResponse({...unrelated,response:{xhrId:4,kind:'array',rows:0}},before),true);
});


test('용기 무관을 명시한 일반약 요청은 코드·규격을 유지해 네 곳 견적 후 최저가 한 곳만 담음',async()=>{
  const bg=backgroundMatcher();
  bg.evaluate(`globalThis.calls=[];processJobOriginal=processJob;processJob=async()=>new Promise(()=>{});`);
  const queued=await bg.queueOrders([{id:'otc-item',name:'후시메드연고 10g',code:'643600832',pack:'10g',quantity:1,supplier:'티제이팜',lowestPriceCompare:true,preferredContainer:'any'}],1);
  const job=bg.state().jobs.find(job=>job.id===queued.jobId);assert.equal(job.compareOrders.length,1);assert.equal(job.groups.length,0);
  bg.evaluate(`processGroup=async(jobId,groupId)=>{const state=await readState(),job=state.jobs.find(job=>job.id===jobId),group=job.groups.find(group=>group.id===groupId),item=group.orders[0];calls.push({supplier:group.supplier,quote:!!group.quoteOnly,code:item.code,pack:item.pack});if(group.quoteOnly){const price=({'신덕':1400,'지오팜':1000,'티제이팜':950,'백제약품':1200})[group.supplier];return{quotes:[{supplier:group.supplier,price,stockAvailable:10,selection:{name:item.name,code:item.code,pack:item.pack,price,stock:10}}],comparisonChecks:[{orderId:item.id,status:'ok',kind:'offer'}]};}await mutateGroup(jobId,groupId,g=>Object.assign(g.orders[0],{status:'carted',cartConfirmed:true,cartProof:{kind:'quantity_delta',code:item.code,pack:item.pack,quantity:item.quantity},executionVersion:'0.1.61'}));return {ok:true};};`);
  await bg.evaluate(`processJobOriginal('${queued.jobId}')`);
  const calls=JSON.parse(bg.evaluate('JSON.stringify(calls)'));
  assert.deepEqual(calls.map(call=>[call.supplier,call.quote]),[['신덕',true],['지오팜',true],['티제이팜',true],['백제약품',true],['티제이팜',false]]);
  assert.equal(calls.every(call=>call.code==='643600832'&&call.pack==='10g'),true);
  const completed=bg.state().jobs.find(job=>job.id===queued.jobId).compareOrders[0];assert.equal(completed.supplier,'티제이팜');assert.equal(completed.status,'carted');assert.equal(completed.priceComparison.offers.length,4);
});


test('HTTP 2xx·요청 완료·새 빈 렌더링이 확인되면 JSON null도 0건 허용',()=>{
  const api=wholesaleMatcher(),before={responseSequence:1,response:{xhrId:1}},probe={ok:true,documentReady:true,jqueryPresent:true,tableKnown:true,jqueryActive:0,processing:false,responseSequence:2,response:{xhrId:2,status:200,complete:true,kind:'null'}};
  assert.equal(api.tjpCanUseRenderedEmpty(probe,before,{emptyRendered:true,freshRender:true}),true);
  for(const changed of [{response:{...probe.response,status:500}},{responseSequence:1,response:{...probe.response,xhrId:1}},{documentReady:false},{searchPending:true},{tableRequestPending:true},{response:{...probe.response,complete:false}},{response:{...probe.response,kind:'invalid_json'}}])assert.equal(api.tjpCanUseRenderedEmpty({...probe,...changed},before,{emptyRendered:true,freshRender:true}),false);
  for(const evidence of [{emptyRendered:false,freshRender:true},{emptyRendered:true,freshRender:false}])assert.equal(api.tjpCanUseRenderedEmpty(probe,before,evidence),false);
  assert.equal(api.tjpCanUseRenderedEmpty({...probe,jqueryActive:1,processing:true},before,{emptyRendered:true,freshRender:true}),false);
  assert.doesNotThrow(()=>api.assertTjpSearchResponse(probe,before,{allowRenderedEmpty:true}));
  assert.doesNotThrow(()=>api.assertTjpSearchResponse(probe,before));
});

function tjpFixture() {
  const api=wholesaleMatcher({...fastClock(),MutationObserver:class {observe(){} disconnect(){}}});
  api.inside(`
    globalThis.clicks=0;globalThis.priceReads=0;globalThis.currentRows=[];
    globalThis.field={value:'',shown:true};globalThis.button={shown:true,click(){clicks++;currentRows=[{innerText:'Loading...',querySelector:()=>null}];}};
    visible=el=>!!el?.shown;assertNoActiveSearchAlert=()=>{};
    vendorLoginCheck=()=>({loginRequired:false});
    document.querySelectorAll=()=>[];
    query=selector=>selector==='#search_name_1'||selector==='#search_name_2'?field:selector==='#search_div_1 button'?button:null;
    tjpRows=()=>currentRows;
    tjpEmptyTableRendered=()=>currentRows.some(row=>/No data available in table/.test(row.innerText));
    globalThis.probeState={ok:true,documentReady:true,jqueryPresent:true,tableKnown:true,jqueryActive:0,processing:false,responseSequence:0,drawSequence:0,tableErrors:0,response:{xhrId:1,status:200,complete:true,kind:'array',rows:1}};
    readTjpProbe=async()=>probeState;
    tjpSearchControls=()=>({nameField:field,searchField:field,searchButton:button});
    tjpProductPanelSnapshot=()=>({name:'직전약품',pack:'100T',price:'99999'});
    setField=(el,value)=>{el.value=value;};
    extractUnitPrice=()=>{priceReads++;return 99999;};
  `);
  return api;
}

test('TJP Loading 텍스트·processing·overlay는 각각 6초에 탈출',async()=>{
  for(const marker of ['text','processing','overlay']){
    const api=tjpFixture();
    api.inside(marker==='text'?`currentRows=[{innerText:'Loading...',querySelector:()=>null}];`:marker==='processing'?`document.querySelectorAll=()=>[{shown:true}];`:`query=()=>({shown:true});probeState.processing=true;`);
    const start=api.inside('Date.now()');
    await assert.rejects(api.waitForTjpSearch('old',{}),/6초 타임아웃/);
    assert.equal(api.inside('Date.now()')-start,6000);
  }
});

test('TJP 1회 타임아웃 뒤 같은 탭·같은 품목의 새 작업도 재검색·단가 추출 금지',async()=>{
  const api=tjpFixture(),order={id:'one',name:'후시메드연고 10g',pack:'10g'};
  await assert.rejects(api.searchTjpProducts('후시메',order),/재검색 차단/);
  assert.equal(api.inside('clicks'),1);
  assert.equal(api.inside('[...tjpStoppedSearches.values()][0].panelBefore.price'),'99999');
  await assert.rejects(api.searchTjpProducts('후시메드',{...order,id:'new-job'}),/재검색 차단/);
  assert.equal(api.inside('clicks'),1);assert.equal(api.inside('priceReads'),0);
  const msg={quoteOnly:true,supplier:'티제이팜',orders:[order]};
  const quotes=await api.runTjpQueueNow(msg);
  assert.equal(quotes.length,0);assert.equal(api.inside('priceReads'),0);
  assert.equal(msg.quoteDiagnostics[0].failureKind,'timeout');
  assert.equal(matcher.canTryNextSupplier(msg.quoteDiagnostics[0].message),true);
});

test('TJP 검색 전 이미 멈춘 스피너도 총 6초 이내 종료하며 검색 클릭 없음',async()=>{
  const api=tjpFixture();api.inside(`currentRows=[{innerText:'Loading...',querySelector:()=>null}];`);
  const start=api.inside('Date.now()');
  await assert.rejects(api.searchTjpProducts('후시메',{name:'후시메드연고 10g',pack:'10g'}),/재검색 차단/);
  assert.ok(api.inside('Date.now()')-start<=6000);assert.equal(api.inside('clicks'),0);
});

test('TJP No data available in table은 스피너가 남아도 즉시 정상 빈 결과',async()=>{
  const api=tjpFixture();
  api.inside(`currentRows=[{innerText:'No data available in table',querySelector:()=>null}];document.querySelectorAll=()=>[{shown:true}];`);
  api.inside(`probeState={...probeState,responseSequence:1,drawSequence:1,response:{xhrId:2,status:200,complete:true,kind:'object'}};`);
  const start=api.inside('Date.now()'),result=await api.waitForTjpSearch('직전약품',{},6000,{beforeProbe:{responseSequence:0,drawSequence:0}});
  assert.equal(result.emptyResponseConfirmed,true);assert.equal(api.inside('Date.now()'),start);
});

test('TJP 완료된 null 응답은 DOM·스피너와 무관하게 즉시 정상 빈 배열',async()=>{
  const api=tjpFixture();
  api.inside(`button.click=()=>{clicks++;probeState={...probeState,responseSequence:1,response:{xhrId:2,kind:'null',complete:true,status:200}};};`);
  const order={name:'후시메드연고 10g',pack:'10g'};
  const result=await api.searchTjpProducts('후시메',order);
  assert.equal(result.rows.length,0);assert.equal(result.empty,true);assert.equal(api.inside('clicks'),1);
  assert.equal(api.inside('priceReads'),0);
});

test('TJP 동일한 이전 결과와 직전 상품정보 단가는 새 결과로 인정하지 않음',async()=>{
  const api=tjpFixture();api.inside(`currentRows=[{innerText:'직전약품 100T 99999',querySelector:()=>null}];`);
  await assert.rejects(api.waitForTjpSearch('직전약품 100T 99999',{},6000,{beforeProbe:api.inside('probeState')}),/타임아웃/);
  assert.equal(api.inside('priceReads'),0);
});

function baekjeFixture() {
  const api=wholesaleMatcher();
  api.inside(`visible=()=>true;baekjeColumnCell=(row,key)=>({innerText:String(row[key]??'')});`);
  const row=(name='후시메드연고10G',pack='1EA',stock='196',code='')=>({name,pack,stock,code,querySelector:selector=>selector==='.td-prd_name'?{innerText:name}:null,querySelectorAll:()=>[],getAttribute:()=>null});
  return {api,row};
}

test('백제 실제 매처: 보험코드 없는 10G/1EA 두 행 중 196개 행만 선택',()=>{
  const {api,row}=baekjeFixture(),order={name:'후시메드연고 10g',pack:'10g'};
  const result=api.matchBaekjeRows([row(),row(undefined,undefined,'품절')],order);
  assert.equal(result.item?.stock,196);assert.equal(result.item?.code,'');
  assert.equal(api.matchBaekjeRows([row(undefined,undefined,'품절')],order).item,undefined);
});

test('백제 일반약 매칭: 다른 규격·비슷한 이름·보험코드·요청 규격 누락은 거부',()=>{
  const {api,row}=baekjeFixture(),order={name:'후시메드연고 10g',pack:'10g'};
  for(const changed of [row('후시메드연고100G'),row('후시메드연고1G'),row('다른연고10G'),row('후시메드크림10G'),row(undefined,undefined,'196','123456789')]){
    assert.equal(api.matchBaekjeRows([changed],order).item,undefined);
  }
  assert.equal(api.matchBaekjeRows([row()],{...order,pack:''}).item,undefined);
  assert.equal(api.matchBaekjeRows([row()],{...order,code:'123456789'}).item,undefined);
});

test('백제 보험코드는 이름보다 우선하며 요청 10G가 없으면 100G로 폴백하지 않음',()=>{
  const {api,row}=baekjeFixture(),order={name:'후시메드연고 10g',code:'123456789',pack:'10g'};
  assert.equal(api.matchBaekjeRows([row(undefined,'10G','196','123456789')],order).item?.code,order.code);
  assert.equal(api.matchBaekjeRows([row(undefined,'100G','196','123456789')],order).item,undefined);
});

test('단가는 단가 헤더 열을 읽으며 보험약가·재고·코드 숫자를 가격으로 추정하지 않음',()=>{
  const api=wholesaleMatcher();
  const cell=innerText=>({innerText}),headers=['보험코드','상품명','보험약가','단가','재고'].map(cell);
  const row={closest:()=>({querySelectorAll:()=>headers}),querySelectorAll:()=>['123456789','후시메드연고10G','0','3,200','196'].map(cell)};
  assert.equal(api.extractUnitPrice(row),3200);
  row.querySelectorAll=()=>['123456789','후시메드연고10G','0','미확인','196'].map(cell);
  assert.equal(api.extractUnitPrice(row),null);
});

async function compareFixture(quotes,failAdd={}) {
  const bg=backgroundMatcher();bg.context.quoteFixtures=quotes;bg.context.failAdd=failAdd;
  await bg.evaluate(`(async()=>{
    const state=await readState();state.jobs[0].groups=[];state.jobs[0].compareOrders=[{id:'otc',name:'후시메드연고 10g',pack:'10g',code:'',quantity:1,supplier:'신덕',lowestPriceCompare:true,supplierPriority:['백제약품','신덕']}];await writeState(state);
    globalThis.calls=[];
    processGroup=async(jobId,groupId)=>{
      const state=await readState(),job=state.jobs[0],group=job.groups.find(item=>item.id===groupId);calls.push({supplier:group.supplier,quoteOnly:!!group.quoteOnly});
      if(group.quoteOnly){const raw=quoteFixtures[group.supplier]||[],rows=raw.filter(q=>Number.isFinite(q.price)&&q.price>0&&Number.isFinite(q.stockAvailable)&&q.stockAvailable>=1),failed=raw.some(q=>q.stockAvailable===null||q.stockAvailable>0&&(q.price===null||!Number.isFinite(q.price)));return {quotes:rows.map(q=>({...q,selection:{name:group.orders[0].name,code:group.orders[0].code||'',pack:group.orders[0].pack,price:q.price,stock:q.stockAvailable}})),comparisonChecks:[{orderId:group.orders[0].id,supplier:group.supplier,status:failed?'failed':'ok',kind:failed?'price_unreadable':rows.length?'offer':'empty',reason:failed?'단가·재고 읽기 실패':'',candidates:raw}]};}
      Object.assign(group.orders[0],failAdd[group.supplier]||{status:'carted',cartConfirmed:true,cartProof:{kind:'quantity_delta',code:group.orders[0].code,pack:group.orders[0].pack,quantity:group.orders[0].quantity},executionVersion:'0.1.72',message:'장바구니 담기 완료'});job.savedDuringAttempt=true;await writeState(state);
    };
  })()`);
  return bg;
}
const offer=(price,stockAvailable=5)=>({price,stockAvailable});

test('일반약 4곳 정상 조회 후 신덕·TJP 0건이면 백제 최저가로 배정·단가 반영',async()=>{
  const bg=await compareFixture({'신덕':[],'지오팜':[offer(5000)],'티제이팜':[],'백제약품':[offer(3200,196)]});
  await bg.compareSupplierPrices('job',bg.state().jobs[0].compareOrders[0]);
  const job=bg.state().jobs[0],order=job.compareOrders[0];
  assert.equal(order.supplier,'백제약품');assert.equal(order.priceComparison.price,3200);assert.equal(order.status,'carted');
  assert.deepEqual(JSON.parse(bg.evaluate('JSON.stringify(calls.filter(c=>c.quoteOnly).map(c=>c.supplier))')),matcher.FALLBACK_ORDER);
  assert.equal(bg.evaluate('calls.filter(c=>!c.quoteOnly).length'),1);assert.equal(job.savedDuringAttempt,true);
  const assigned=bg.messages.find(m=>m.payload?.comparisonComplete&&m.payload.status==='searching');
  assert.equal(assigned.payload.supplier,'백제약품');assert.equal(assigned.payload.priceComparison.price,3200);
  assert.equal(bg.messages.at(-1).payload.cartConfirmed,true);
});

test('최저가 비교는 유효 단가·재고 확인된 후보만 사용하고 청원·미확인 거래처를 재검색하지 않음',async()=>{
  const bg=await compareFixture({'신덕':[offer(null)],'지오팜':[offer(1,0)],'티제이팜':[offer(Infinity)],'백제약품':[offer(3200)]});
  await bg.compareSupplierPrices('job',bg.state().jobs[0].compareOrders[0]);
  assert.equal(bg.state().jobs[0].compareOrders[0].status,'manual_review');
  assert.equal(bg.evaluate('calls.length'),4);
  assert.match(bg.state().jobs[0].compareOrders[0].message,/성공 2 \/ 실패 2/);
  const empty=await compareFixture({'신덕':[offer(null)],'지오팜':[offer(-1)],'티제이팜':[offer(20,null)],'백제약품':[]});
  await empty.compareSupplierPrices('job',empty.state().jobs[0].compareOrders[0]);
  assert.equal(empty.evaluate('calls.length'),4);
  const order=empty.state().jobs[0].compareOrders[0];
  assert.equal(order.status,'manual_review');assert.equal(order.retryable,false);assert.equal(order.priceComparison,null);
  assert.equal(empty.messages.at(-1).payload.comparisonComplete,true);
});

test('일반약 동가는 고정 우선순위 신덕→지오팜→티제이팜→백제 순으로만 결정',async()=>{
  for(let start=0;start<4;start++){
    const suppliers=matcher.FALLBACK_ORDER,fixtures=Object.fromEntries(suppliers.map((supplier,index)=>[supplier,index>=start?[offer(3200)]:[]]));
    const bg=await compareFixture(fixtures);await bg.compareSupplierPrices('job',bg.state().jobs[0].compareOrders[0]);
    assert.equal(bg.state().jobs[0].compareOrders[0].supplier,suppliers[start]);
  }
});

test('선정 후 재고가 바뀌면 배정을 유지하고 다른 거래처에 자동 담지 않음',async()=>{
  const bg=await compareFixture({'지오팜':[offer(5000)],'백제약품':[offer(3200)]},{'백제약품':{status:'failed',message:'실패사유: 재고0품절 · 재고 0'}});
  await bg.compareSupplierPrices('job',bg.state().jobs[0].compareOrders[0]);
  const order=bg.state().jobs[0].compareOrders[0];
  assert.equal(order.supplier,'백제약품');assert.equal(order.priceComparison.winner,'백제약품');assert.equal(order.priceComparison.price,3200);assert.equal(order.status,'manual_review');assert.equal(bg.evaluate('calls.filter(c=>!c.quoteOnly).length'),1);
});

test('최저가 배정 뒤 담기 결과 미확인은 신덕으로 복귀하거나 다른 거래처에 중복 담지 않음',async()=>{
  const bg=await compareFixture({'지오팜':[offer(5000)],'백제약품':[offer(3200)]},{'백제약품':{status:'manual_review',message:'장바구니 반영을 확인하지 못했습니다.'}});
  await bg.compareSupplierPrices('job',bg.state().jobs[0].compareOrders[0]);
  const order=bg.state().jobs[0].compareOrders[0];
  assert.equal(order.supplier,'백제약품');assert.equal(order.priceComparison.price,3200);assert.equal(order.status,'manual_review');
  assert.equal(bg.evaluate('calls.filter(c=>!c.quoteOnly).length'),1);
});


test('TJP 조회 실패라도 백제까지 확인하되 성공 3/실패 1로 담기 보류',async()=>{
  const bg=await compareFixture({'지오팜':[offer(5000)],'백제약품':[offer(3200)]});
  bg.evaluate(`globalThis.baseProcess=processGroup;processGroup=async(jobId,groupId)=>{const state=await readState(),group=state.jobs[0].groups.find(item=>item.id===groupId);if(group.quoteOnly&&group.supplier==='티제이팜')throw Error('조회 시간초과');return baseProcess(jobId,groupId);};`);
  await bg.compareSupplierPrices('job',bg.state().jobs[0].compareOrders[0]);
  const order=bg.state().jobs[0].compareOrders[0];
  assert.equal(order.status,'manual_review');assert.equal(order.priceComparison,null);
  assert.match(order.message,/성공 3 \/ 실패 1/);assert.match(order.message,/티제이팜/);assert.equal(bg.evaluate('calls.filter(c=>!c.quoteOnly).length'),0);
  assert.equal(order.comparisonDiagnostics.length,4);assert.equal(order.comparisonDiagnostics.find(c=>c.supplier==='백제약품').candidates[0].price,3200);
});

test('신덕 실제 대기열의 표시 이름으로 생성된 36건 모두 담기 전 기준 저장 허용',async()=>{
  const bg=backgroundMatcher();bg.evaluate('processJob=async()=>{}');
  const orders=Array.from({length:36},(_,index)=>({id:'shindeok-'+index,name:index===0?'트라젠타DUO':'올메텍',code:String(693900080+index),pack:'30T',quantity:1,supplier:'신덕'}));
  const queued=await bg.queueOrders(orders,1),job=bg.state().jobs.find(item=>item.id===queued.jobId),group=job.groups[0];
  assert.equal(group.supplier,'신덕(유팜몰 통합 WOS)');assert.equal(group.vendorKey,'신덕');
  await bg.evaluate(`mutateGroup('${queued.jobId}','${group.id}',g=>{g.tabId=7;})`);
  for(const order of orders){
    const result=await bg.storeVendorCartCheckpoint({adapter:'upharm-wos',jobId:queued.jobId,groupId:group.id,itemId:order.id,snapshot:{rows:[]}},{tab:{id:7,url:'https://www.upharmmall.co.kr/WosN/Shop/Cust/SimpleOrder'}});
    assert.equal(result.ok,true,order.id+' must reach its basket click');
  }
  assert.equal(bg.state().jobs.find(item=>item.id===queued.jobId).groups[0].orders.filter(item=>item.cartCheckpoint).length,36);
});

test('신덕 표시 이름 복원도 허용하되 잘못된 거래처·탭의 기준 저장은 계속 거부',async()=>{
  const bg=backgroundMatcher();
  await bg.evaluate(`(async()=>{const s=await readState(),g=s.jobs[0].groups[0];g.supplier='신덕(유팜몰 통합 WOS)';g.orders=[{id:'item',name:'트라젠타DUO',code:'693900080',pack:'30T',quantity:1}];await writeState(s);})()`);
  const message={adapter:'upharm-wos',jobId:'job',groupId:'group',itemId:'item',snapshot:{rows:[]}};
  assert.equal((await bg.storeVendorCartCheckpoint(message,{tab:{id:7,url:'https://www.upharmmall.co.kr/WosN/Shop/Cust/SimpleOrder'}})).ok,true);
  assert.equal((await bg.storeVendorCartCheckpoint(message,{tab:{id:8,url:'https://www.upharmmall.co.kr/WosN/Shop/Cust/SimpleOrder'}})).ok,false);
  assert.equal((await bg.storeVendorCartCheckpoint(message,{tab:{id:7,url:'https://ibjp.co.kr/dist/comOrd'}})).ok,false);
  assert.equal(matcher.failureKind('담기 전 기준 수량을 저장하지 못해 중복 방지를 위해 담기를 중단했습니다.'),'cart_preflight');
});

test('담기 증거는 100정/100T·28정/28T를 같은 포장으로 읽되 30/300·다른 코드는 거부',()=>{
  for(const [pack,actual] of [['100T','100정'],['28T','28정'],['500T','500정'],['30C','30캡슐']]){
    const order={code:'111111111',name:'합성검증정',pack,quantity:1,selectionVerified:true};
    const row={code:order.code,name:order.name,pack:actual,quantity:2};
    assert.equal(matcher.confirmsCartSnapshotAdd({rows:[{...row,quantity:1}]},{rows:[row]},order),true);
    assert.equal(matcher.confirmsCartSnapshotAdd({rows:[row]},{rows:[row]},order),false);
    assert.equal(matcher.confirmsCartSnapshotAdd({rows:[]},{rows:[{...row,code:'222222222'}]},order),false);
  }
  assert.equal(matcher.confirmsCartSnapshotAdd({rows:[]},{rows:[{code:'111111111',name:'아셀리온',pack:'300캡슐',quantity:1}]},{code:'111111111',name:'아셀리온',pack:'30C',quantity:1,selectionVerified:true}),false);
});

test('보험코드 없는 장바구니 이름은 향정 표기·포장 표기만 정리하고 함량 차이는 거부',()=>{
  const order={code:'',name:'자이렌정 0.5mg',pack:'100T',quantity:1,selectionVerified:true};
  const snapshot=name=>({rows:[{code:'',name,pack:'100정',quantity:1}]});
  assert.equal(matcher.confirmsCartSnapshotAdd({rows:[]},snapshot('자이렌정0.5mg*향 100정'),order),true);
  assert.equal(matcher.confirmsCartSnapshotAdd({rows:[]},snapshot('자이렌정0.25mg*향 100정'),order),false);
});

test('신덕 요청 순번·토큰이 맞는 현재 품목만 검색·담기 허가 및 상태 반영',async()=>{
  const bg=backgroundMatcher(),sender={tab:{id:7,url:'https://www.upharmmall.co.kr/WosN/Shop/Cust/SimpleOrder'}};
  await bg.evaluate(`(async()=>{const s=await readState(),g=s.jobs[0].groups[0];Object.assign(g,{supplier:'신덕',executionId:'run',upharmClaimProtocol:1,upharmSearchProtocol:1,orders:[{id:'a',status:'waiting'},{id:'b',status:'waiting'}]});await writeState(s);})()`);
  const base={jobId:'job',groupId:'group',executionId:'run'};
  assert.equal((await bg.claimUpharmProgress({...base,itemId:'a',phase:'claim'},sender)).ok,true);
  assert.equal((await bg.claimUpharmProgress({...base,itemId:'a',phase:'search',searchToken:'a:1',searchSequence:1,searchTerm:'111111111'},sender)).ok,true);
  assert.equal((await bg.claimUpharmProgress({...base,itemId:'a',phase:'search',searchToken:'a:old',searchSequence:1,searchTerm:'111111111'},sender)).ok,false);
  assert.equal((await bg.claimUpharmProgress({...base,itemId:'a',phase:'cart',searchToken:'wrong'},sender)).ok,false);
  await bg.updateItemStatus({...base,itemId:'a',status:'manual_review',searchToken:'a:1',message:'검색 응답 확인 필요'},sender);
  await bg.claimUpharmProgress({...base,itemId:'b',phase:'claim'},sender);
  await bg.claimUpharmProgress({...base,itemId:'b',phase:'search',searchToken:'b:2',searchSequence:2,searchTerm:'222222222'},sender);
  assert.equal((await bg.updateItemStatus({...base,itemId:'a',status:'searching',searchToken:'a:1'},sender)).accepted,false);
  assert.equal((await bg.updateItemStatus({...base,itemId:'b',status:'searching',searchToken:'b:2',message:'현재 검색'},sender)).accepted,true);
});

test('신덕 이미 담긴 미확인은 같은 탭의 저장 기준과 수량 증가만 읽어 완료 복구, 재전송 없음',async()=>{
  const bg=backgroundMatcher();
  await bg.evaluate(`(async()=>{const s=await readState(),g=s.jobs[0].groups[0],o={id:'item',name:'자큐보구강붕해정 20mg',code:'111111111',pack:'28T',quantity:2,selectionVerified:true};s.jobs[0].createdAt=new Date().toISOString();Object.assign(g,{supplier:'신덕(유팜몰 통합 WOS)',vendorKey:'신덕',upharmClaimProtocol:1,upharmSearchProtocol:1,executionId:'',status:'manual_review',orders:[{...o,status:'manual_review',message:'행별 장바구니 버튼을 눌렀지만 같은 상품·규격의 요청 수량 증가를 확인하지 못했습니다.',searchToken:'old:1',cartCheckpoint:{tabId:7,order:o,snapshot:{rows:[]}}}]});await writeState(s);})()`);
  bg.evaluate(`chrome.runtime.getManifest=()=>({version:'0.1.65'});chrome.tabs.get=async()=>({id:7,status:'complete',url:'https://www.upharmmall.co.kr/WosN/Shop/Cust/SimpleOrder'});chrome.tabs.update=chrome.tabs.reload=chrome.tabs.create=async()=>{throw Error('must be read only');};injectWholesaleScripts=async()=>{};chrome.tabs.sendMessage=async(id,m)=>m.type==='PING'?{ok:true,version:'0.1.65'}:{ok:true,snapshot:{rows:[{name:'자큐보구강붕해정20mg',code:'111111111',pack:'28정',quantity:2}]}};`);
  const result=await bg.inspectOrderDiagnostic({jobId:'job',order:{id:'item',supplier:'신덕',name:'자큐보구강붕해정 20mg',code:'111111111',pack:'28T',quantity:2}}, {tab:{url:'https://cloverfoxcat-glitch.github.io/cloverorder/'}});
  assert.equal(result.receipt?.cartConfirmed,true);assert.equal(result.receipt?.cartProof.kind,'quantity_delta');
  assert.equal(bg.state().jobs[0].groups[0].orders[0].status,'carted');
});

test('다음 검색 중 늦게 온 정상 담기 알림은 검색 중단·완료 증거로 사용하지 않음',()=>{
  const api=wholesaleMatcher(fastClock());api.rearmDialogCapture({id:'next'});
  api.windowHandlers.message({source:api.context.window,origin:'https://test.invalid',data:{source:'cloverorder-dialog-bridge',type:'dialog',at:1001,message:'장바구니에 담았습니다.'}});
  assert.equal(api.getCapture().messages.length,0);
  api.windowHandlers.message({source:api.context.window,origin:'https://test.invalid',data:{source:'cloverorder-dialog-bridge',type:'dialog',at:1001,message:'장바구니 추가에 실패했습니다.'}});
  assert.equal(api.getCapture().messages.length,1);
});


test('중단된 신덕 46건은 미실행 증거로만 복구하고 담기 시작·기준 기록·다른 규격·실행 중은 해제하지 않음',async()=>{
  const bg=backgroundMatcher();
  await bg.evaluate(`(async()=>{const state=await readState(),g=state.jobs[0].groups[0];g.supplier='신덕';g.upharmClaimProtocol=1;g.executionId='old-run';g.status='manual_review';g.orders=Array.from({length:46},(_,i)=>({id:'p'+i,code:'111111111',name:'검증정',pack:'30T',quantity:1,status:'waiting'}));g.orders.push({id:'started',code:'111111111',pack:'30T',quantity:1,status:'manual_review',cartStarted:true},{id:'baseline',code:'111111111',pack:'30T',quantity:1,status:'manual_review',cartStarted:false,cartCheckpoint:{}});await writeState(state);})()`);
  const sender={tab:{url:'https://cloverfoxcat-glitch.github.io/cloverorder/'}};
  const orders=Array.from({length:46},(_,i)=>({id:'p'+i,jobId:'job',supplier:'신덕',code:'111111111',pack:'30T',quantity:1}));
  orders.push(...['started','baseline'].map(id=>({...orders[0],id})),{...orders[0],pack:'300T'},{...orders[0],jobId:'other'});
  const result=await bg.inspectCartRequestStates({orders},sender);
  assert.equal(result.items.filter(o=>o.state==='unexecuted').length,46);
  assert.deepEqual(Array.from(result.items.slice(46),o=>o.state),['needs_confirmation','needs_confirmation','unknown','unknown']);
  assert.equal(bg.state().jobs[0].groups[0].executionId,'');
  assert.equal(bg.messages.length,0,'read-only recovery must not search or add');
  await bg.evaluate(`scheduledJobs.add('job');(async()=>{const state=await readState();state.jobs[0].groups[0].executionId='live';await writeState(state);})()`);
  assert.equal((await bg.inspectCartRequestStates({orders:[orders[0]]},sender)).items[0].state,'active');
  assert.equal((await bg.inspectCartRequestStates({orders}, {tab:{url:'https://evil.invalid/'}})).ok,false);
});


test('이전 작업 기록이 없어도 실제 신덕 장바구니를 읽고 원인을 반환하며 추정 완료·재전송하지 않음',async()=>{
  const bg=backgroundMatcher(),sender={tab:{id:1,url:'https://cloverfoxcat-glitch.github.io/cloverorder/'}};
  await bg.evaluate(`(async()=>{const state=await readState();state.jobs=[];await writeState(state);})()`);
  bg.evaluate(`chrome.runtime.getManifest=()=>({version:'0.1.68'});getReusableUpharmTab=async()=>({id:7,status:'complete',url:'https://www.upharmmall.co.kr/WosN/Shop/Cust/SimpleOrder'});injectWholesaleScripts=async()=>{};globalThis.reads=[];chrome.tabs.create=chrome.tabs.update=chrome.tabs.reload=async()=>{throw Error('must be read only');};chrome.tabs.sendMessage=async(id,m)=>{reads.push(m.type);return m.type==='PING'?{ok:true,version:'0.1.68'}:{ok:true,snapshot:{rows:[{name:'검사정',code:'111111111',pack:'200T',quantity:3}]}};};`);
  const result=await bg.inspectOrderDiagnostic({order:{id:'missing',name:'검사정',code:'111111111',pack:'200T',quantity:3,supplier:'신덕'}},sender);
  assert.deepEqual(JSON.parse(bg.evaluate('JSON.stringify(reads)')),['PING','GET_CART_DIAGNOSTIC']);
  assert.equal(result.page.snapshot.rows.length,1);
  assert.equal(result.receipt,undefined);
  assert.match(result.reason,/이전 담기 작업 기록/);
  assert.equal(bg.state().jobs.length,0);
});


test('신덕 재연결 탭은 중단된 동일 요청의 실제 규격·수량을 두 번 읽어 일치할 때만 복구',async()=>{
  for(const mode of ['stable','changed','different-code','different-pack','running','original-tab']){
    const bg=backgroundMatcher(),sender={tab:{id:1,url:'https://cloverfoxcat-glitch.github.io/cloverorder/'}};
    await bg.evaluate(`(async()=>{const s=await readState(),g=s.jobs[0].groups[0],order={id:'item',name:'엔테론정 150mg',code:'645301210',pack:'300T',quantity:5,selectionVerified:true};s.jobs[0].createdAt=new Date().toISOString();g.supplier='신덕';g.tabId=99;g.orders=[{...order,status:'manual_review',cartCheckpoint:{tabId:7,order,snapshot:{rows:[]}}}];await writeState(s);})()`);
    bg.evaluate(`globalThis.mode='${mode}';globalThis.reads=0;globalThis.readTabs=[];chrome.runtime.getManifest=()=>({version:'0.1.69'});getReusableUpharmTab=async()=>({id:12,status:'complete',url:'https://www.upharmmall.co.kr/WosN/Shop/Cust/SimpleOrder'});chrome.tabs.get=async id=>{if(mode==='original-tab'&&id===7)return{id:7,status:'complete',url:'https://www.upharmmall.co.kr/WosN/Shop/Cust/SimpleOrder'};throw Error('closed');};injectWholesaleScripts=async()=>{};chrome.tabs.create=chrome.tabs.reload=chrome.tabs.update=async()=>{throw Error('must be read only');};chrome.tabs.sendMessage=async(id,m)=>{if(m.type==='PING')return{ok:true,version:'0.1.69'};if(m.type!=='GET_CART_DIAGNOSTIC')return{ok:true};reads++;readTabs.push(id);return{ok:true,cartRead:{rootFound:true},snapshot:{rows:[{name:'엔테론정 150mg300T',code:mode==='different-code'?'111111111':'',pack:mode==='different-pack'?'100T':'300T',quantity:mode==='changed'&&reads>1?6:5}]}};};if(mode==='running')scheduledJobs.add('job');`);
    const result=await bg.inspectOrderDiagnostic({jobId:'job',order:{id:'item',name:'엔테론정 150mg',code:'645301210',pack:'300T',quantity:5,supplier:'신덕',confirmationPending:true}},sender);
    const accepted=['stable','original-tab'].includes(mode);
    assert.equal(!!result.receipt,accepted,mode);
    assert.equal(result.checks.reconnectedCartVerified,mode==='stable',mode);
    if(mode==='stable')assert.equal(bg.evaluate('reads'),2);
    if(mode==='original-tab'){assert.equal(bg.evaluate('readTabs[0]'),7);assert.equal(result.checks.sameCheckpointTab,true);}
    if(!accepted)assert.equal(bg.state().jobs[0].groups[0].orders[0].status,'manual_review',mode);
  }
});

test('청원 짧은 앱 이름은 코드·규격으로 확인한 도매상 이름만 연결',()=>{
  const order={name:'스파부틴정',code:'643501350',pack:'300T',quantity:1,selectionVerified:true};
  const selection={name:'스파부틴정100MG 300T',code:'643501350',pack:'300T'};
  const row={name:'스파부틴정100MG',code:'',pack:'300T',quantity:1};
  assert.equal(matcher.confirmsCartSnapshotAdd({rows:[]},{rows:[row]},order),false);
  const verified=matcher.withCartSelection(order,selection);
  assert.equal(matcher.confirmsCartSnapshotAdd({rows:[]},{rows:[row]},verified),true);
  assert.equal(matcher.confirmsCartSnapshotAdd({rows:[row]},{rows:[row]},verified),false);
  for(const changed of [{code:'643501600'},{pack:'30T'},{name:'스파부틴정50MG 300T'}]){
    const selected=matcher.withCartSelection(order,{...selection,...changed});
    assert.equal(matcher.confirmsCartSnapshotAdd({rows:[]},{rows:[row]},selected),false);
  }
  assert.equal(matcher.withCartSelection({...order,pack:''},selection).aliases,undefined);
  assert.equal(matcher.cartSnapshotHasQuantity({rows:[{...row,pack:'30T'}]},verified),false);
});

test('백제 광역 배송 안내는 담기 실패가 아니며 실제 오류·다른 거래처 알림은 유지',()=>{
  const api=wholesaleMatcher({location:{origin:'https://ibjp.co.kr',pathname:'/dist/comOrd'}});
  const notice='광역 주문 상품의 경우 배송에 2일 이내 소요될 수 있습니다.';
  const event=message=>({source:api.context.window,origin:api.context.location.origin,data:{source:'cloverorder-dialog-bridge',type:'dialog',message}});
  api.rearmDialogCapture({id:'regional'});
  api.windowHandlers.message(event(notice));assert.deepEqual(Array.from(api.getCapture().messages),[]);
  api.windowHandlers.message(event(notice+' 주문 실패'));assert.equal(api.getCapture().messages.length,1);
  api.context.location.origin='https://other.invalid';api.rearmDialogCapture({id:'other'});
  api.windowHandlers.message(event(notice));assert.equal(api.getCapture().messages.length,1);
});

test('공통 비교: 팔팔정·액티피드정·신규 무코드 품목은 같은 함수로 4곳 조회 후 한 곳만 담음',async()=>{
  const samples=[
    {name:'팔팔정 50mg',code:'',pack:'4T',vendorName:'팔팔정50MG 4정',vendorPack:'4정'},
    {name:'액티피드정',code:'643600001',pack:'1000정',vendorName:'액티피드정 1000T',vendorPack:'1000T'},
    {name:'신규검증정 7.5mg',code:'INVALID',pack:'12정',vendorName:'신규검증정7.5MG 12T',vendorPack:'12T'},
  ];
  for(const sample of samples){
    const order={...sample,id:'common',quantity:1,insurancePrice:0,manualSupplierSelection:true};
    const row={name:sample.vendorName,pack:sample.vendorPack,code:sample.code,price:1800,stock:10};
    assert.equal(matcher.comparison.select([row],order).check.kind,'offer',sample.name);
    const bg=await compareFixture({'신덕':[offer(2300)],'지오팜':[offer(2100)],'티제이팜':[offer(2000)],'백제약품':[offer(1800)]});
    await bg.evaluate(`(async()=>{const s=await readState();Object.assign(s.jobs[0].compareOrders[0],${JSON.stringify(order)});await writeState(s);})()`);
    assert.equal(bg.evaluate(`safeOrder(${JSON.stringify(order)}).commonComparison`),true);
    await bg.compareSupplierPrices('job',bg.state().jobs[0].compareOrders[0]);
    const finished=bg.state().jobs[0].compareOrders[0];
    assert.equal(finished.status,'carted',sample.name);assert.equal(finished.supplier,'백제약품');
    assert.equal(finished.priceComparison.price,1800);assert.equal(finished.priceComparison.successCount,4);
    assert.equal(finished.comparisonDiagnostics.length,4);
    assert.deepEqual(JSON.parse(bg.evaluate('JSON.stringify(calls.map(c=>c.supplier))')),['신덕','지오팜','티제이팜','백제약품','백제약품']);
    await bg.compareSupplierPrices('job',bg.state().jobs[0].compareOrders[0]);assert.equal(bg.evaluate('calls.length'),5);
  }
});

test('공통 비교: 다른 함량·제형·포장, 모호한 후보, 단가/재고 읽기 실패를 구분',()=>{
  const order={name:'신규검증정 7.5mg',code:'',pack:'4T',quantity:1};
  const row={name:'신규검증정7.5MG 4정',code:'',pack:'4정',price:1000,stock:10};
  for(const changed of [{pack:'40T'},{name:'신규검증정75mg 4정'},{name:'신규검증캡슐7.5mg 4정'},{pack:'4T×10'}])
    assert.equal(!!matcher.comparison.select([{...row,...changed}],order).item,false);
  assert.equal(matcher.comparison.select([row,{...row,price:500,stock:100}],order).check.kind,'ambiguous');
  assert.equal(matcher.comparison.select([{...row,price:null}],order).check.status,'failed');
  assert.equal(matcher.comparison.select([{...row,stock:null}],order).check.status,'failed');
  assert.equal(matcher.comparison.select([{...row,price:0}],order).check.kind,'invalid_price');
  assert.equal(matcher.comparison.select([{...row,stock:0}],order).check.kind,'out_of_stock');
  assert.equal(matcher.comparison.select([{...row,orderable:false}],order).check.kind,'out_of_stock');
  assert.equal(matcher.comparison.select([],order,{rawCount:3}).check.kind,'read_failed');
  assert.equal(matcher.comparison.select([],order).check.kind,'empty');
  assert.equal(matcher.comparison.select([row],{...order,pack:''}).item,undefined);
  const privateRow={...row,password:'PRIVATE_INPUT',patientName:'PRIVATE_INPUT',token:'PRIVATE_INPUT'};assert.equal(JSON.stringify(matcher.comparison.select([privateRow],order).check).includes('PRIVATE_INPUT'),false);
  assert.equal(matcher.comparison.confirms({rows:[]},{rows:[row]},{...order,commonComparison:true,selectionVerified:true}),false);
});

test('공통 비교: 코드 정상 0건 증거 뒤에만 이름 폴백, 코드가 있으면 다른 포장으로 우회 금지',()=>{
  const order={name:'신규검증정 7.5mg',code:'123456789',pack:'4T',quantity:1},
    row={name:'신규검증정7.5MG',code:'987654321',pack:'4정',price:1000,stock:10};
  assert.equal(matcher.comparison.select([row],order).item,undefined);
  assert.equal(matcher.comparison.select([row],{...order,comparisonCodeEmpty:true}).check.kind,'offer');
  assert.equal(matcher.comparison.select([{...row,code:order.code,pack:'40T'},row],{...order,comparisonCodeEmpty:true}).item,undefined);
  assert.equal(matcher.comparison.select([{...row,code:order.code}],order).check.kind,'offer');
});

test('공통 비교 백제 분기: 신규 이름·4정/4T와 1EA 안의 명시 포장만 읽고 단가는 가격 열 사용',()=>{
  const {api,row}=baekjeFixture();
  for(const name of ['팔팔정 50mg','액티피드정','신규검증정 7.5mg']){
    const actual=row(name+' 4정','1EA','10','');
    const table={querySelectorAll:()=>headers},headers=['보험코드','품목','규격','수량','담기','재고','제약회사','단가arrow_upward'].map(text=>({innerText:text,closest:()=>table}));
    const cells=['',name+' 4정','1EA','','담기','10','','1,800'].map(text=>({innerText:text}));
    actual.closest=()=>table;actual.querySelectorAll=selector=>selector.includes(':scope > td')?cells:[];
    const result=api.matchBaekjeRows([actual],{id:'new',name,pack:'4T',code:'',quantity:1,commonComparison:true});
    assert.equal(result.item.price,1800);assert.equal(matcher.comparison.pack(result.item.pack),'4t');
  }
});

test('공통 비교 신덕 분리 헤더: 보험코드·재고가 아니라 판매가 열만 읽음',()=>{
  const api=wholesaleMatcher(),cells=['123456789','제조사','신규검증정','','4T','1,800','196','',''].map(innerText=>({innerText}));
  const table={id:'list1',querySelectorAll:()=>[]};api.context.detachedPriceRow={closest:()=>table,querySelectorAll:selector=>selector===':scope > td'?cells:[]};
  assert.equal(api.inside('comparisonPrice(detachedPriceRow)'),1800);cells[5].innerText='단가 없음';assert.equal(api.inside('comparisonPrice(detachedPriceRow)'),null);
});

test('공통 비교 담기 확인: 검증된 거래처 코드·포장으로 수량 증가를 확인하고 원본 요청 증거 유지',async()=>{
  for(const changed of [{}, {pack:'40T'}, {code:'222222222'}, {quantity:0}]){
    const bg=backgroundMatcher();
    await bg.evaluate(`(async()=>{const s=await readState(),g=s.jobs[0].groups[0];g.supplier='백제약품';g.orders=[{id:'item',name:'신규검증정 7.5mg',code:'',pack:'4T',quantity:1,status:'searching',commonComparison:true,comparisonComplete:true,comparisonSelection:{name:'신규검증정7.5MG',code:'111111111',pack:'4정',price:1000,stock:10}}];await writeState(s);})()`);
    const after={name:'신규검증정7.5MG',code:'111111111',pack:'4정',quantity:1,...changed};
    await bg.updateItemStatus({jobId:'job',groupId:'group',itemId:'item',status:'carted',cartConfirmed:true,cartEvidence:{before:{rows:[]},after:{rows:[after]},selectionVerified:true}},{tab:{id:7}});
    const order=bg.state().jobs[0].groups[0].orders[0];
    assert.equal(order.cartConfirmed,Object.keys(changed).length===0);
    if(order.cartConfirmed){assert.equal(order.cartProof.code,'');assert.equal(order.cartProof.pack,'4T');}
  }
});


test('공통 비교: 다른 포장 수량·병/PTP 제외, 해당 규격 없음은 정상 조회로 나머지 최저가 담기',async()=>{
  const order={id:'otc',name:'포장검증정 10mg',code:'',pack:'10T',quantity:1};
  const wrong={name:'포장검증정10MG',code:'',pack:'30T',price:100,stock:100};
  const unavailable=matcher.comparison.select([wrong],order);
  assert.equal(unavailable.item,undefined);assert.equal(unavailable.check.status,'ok');
  assert.equal(unavailable.check.kind,'pack_unavailable');assert.equal(unavailable.check.reason,'해당 규격 없음');
  const same={...wrong,pack:'10정',price:3000};
  assert.equal(matcher.comparison.select([wrong,same],order).item.price,3000);
  assert.equal(matcher.comparison.pack('4정'),matcher.comparison.pack('4T'));
  assert.equal(matcher.comparison.pack('30캡슐'),matcher.comparison.pack('30C'));
  const bottleOrder={...order,pack:'30T 병'};
  for(const pack of ['30T PTP','30T','10T 병'])assert.equal(matcher.comparison.select([{...wrong,pack}],bottleOrder).item,undefined,pack);
  assert.equal(matcher.comparison.select([{...wrong,pack:'30정병'}],bottleOrder).check.kind,'offer');
  const proofOrder={...bottleOrder,commonComparison:true,comparisonComplete:true,comparisonSelection:{...wrong,pack:'30정병'}};
  for(const [rawPack,expected] of [['포장검증정10mg 30T 병',true],['포장검증정10mg 30T PTP',false]])
    assert.equal(matcher.comparison.confirms({rows:[]},{rows:[{...wrong,pack:'30T',rawPack,quantity:1}]},proofOrder),expected);
  const bg=await compareFixture({'지오팜':[offer(3000)],'티제이팜':[offer(2500)],'백제약품':[offer(2000)]});
  await bg.evaluate(`(async()=>{const s=await readState();Object.assign(s.jobs[0].compareOrders[0],${JSON.stringify(order)});await writeState(s);})()`);
  bg.evaluate(`const baseProcessGroup=processGroup;processGroup=async(jobId,groupId)=>{
    const s=await readState(),group=s.jobs[0].groups.find(g=>g.id===groupId);
    if(group.quoteOnly&&group.supplier==='신덕'){calls.push({supplier:group.supplier,quoteOnly:true});return {quotes:[],comparisonChecks:[{...${JSON.stringify(unavailable.check)},orderId:'otc'}]};}
    return baseProcessGroup(jobId,groupId);
  };`);
  await bg.compareSupplierPrices('job',bg.state().jobs[0].compareOrders[0]);
  const finished=bg.state().jobs[0].compareOrders[0];
  assert.equal(finished.status,'carted');assert.equal(finished.supplier,'백제약품');
  assert.equal(finished.priceComparison.price,2000);assert.equal(finished.priceComparison.successCount,4);assert.equal(finished.priceComparison.failureCount,0);
  assert.equal(finished.comparisonDiagnostics[0].kind,'pack_unavailable');
  assert.deepEqual(JSON.parse(bg.evaluate('JSON.stringify(calls.map(c=>c.supplier))')),['신덕','지오팜','티제이팜','백제약품','백제약품']);
});


test('공통 TJP: 지연 응답·조회중 알림을 기다리고 이전 요청 종료 뒤 다음 품목 진행, 검색 전 복구는 1회',async()=>{
  const api=tjpFixture();api.context.location.origin='https://www.tjp.co.kr';api.context.nativeDialog=api.windowHandlers.message;
  api.inside(`
    globalThis.queryAt=0;globalThis.previousClearAt=Infinity;
    button.click=()=>{clicks++;queryAt=Date.now();currentRows=[{innerText:'Loading...',querySelector:()=>null}];nativeDialog({source:window,origin:location.origin,data:{source:'cloverorder-dialog-bridge',type:'dialog',at:Date.now(),message:'조회중입니다.'}});};
    readTjpProbe=async()=>{
      const complete=clicks===1&&Date.now()>=previousClearAt||clicks===2&&Date.now()-queryAt>=9000;
      if(complete){currentRows=[{innerText:'정상 신규 결과',querySelectorAll:()=>Array(8).fill({}),querySelector:()=>null}];probeState={...probeState,jqueryActive:0,processing:false,responseSequence:clicks,response:{xhrId:clicks+1,status:200,complete:true,kind:'array',rows:1}};}
      else if(clicks)probeState={...probeState,jqueryActive:1,processing:true};
      return probeState;
    };
  `);
  const first={id:'first',name:'이전검증정',pack:'10T',commonComparison:true};api.rearmDialogCapture(first);
  const started=api.inside('Date.now()');
  await assert.rejects(api.searchTjpProducts(first.name,first),/30초 타임아웃/);
  assert.ok(api.inside('Date.now()')-started<=45000);assert.equal(api.inside('clicks'),1);
  api.inside('previousClearAt=Date.now()+8000');
  const next={id:'next',name:'다음검증정',pack:'30T',commonComparison:true};api.rearmDialogCapture(next);
  const before=api.inside('Date.now()'),result=await api.searchTjpProducts(next.name,next);
  assert.equal(result.rows.length,1);assert.ok(api.inside('Date.now()')-before>=17000);
  assert.equal(api.inside('clicks'),2);assert.equal(api.getCapture().messages.length,0);assert.equal(api.inside('priceReads'),0);
  assert.equal(api.inside('tjpStoppedSearches.size'),1);
  const bg=backgroundMatcher();
  await bg.evaluate(`(async()=>{const s=await readState(),g=s.jobs[0].groups[0];g.quoteOnly=true;g.orders=[{id:'next',commonComparison:true,status:'waiting'}];await writeState(s);})()`);
  bg.evaluate(`globalThis.reloads=0;globalThis.runs=[];const tab={id:7,status:'complete',url:'https://www.tjp.co.kr/Order/'};chrome.permissions={contains:async()=>true};getReusableTjpTab=async()=>tab;chrome.tabs.update=chrome.tabs.get=async()=>tab;chrome.tabs.reload=async()=>{reloads++;};waitForTab=async()=>tab;prepareWholesaleTabForRetry=async()=>({ok:true,queueControlProtocol:1});setMainWorldDialogInterception=async()=>{};sendWholesaleMessage=async(id,m)=>{runs.push(m);return {ok:true,tjpComparisonResetRequired:true};};`);
  await bg.processGroup('job','group');
  assert.equal(bg.evaluate('reloads'),1);assert.equal(bg.evaluate('runs.length'),2);
  assert.equal(bg.evaluate('runs.every(m=>m.quoteOnly)'),true);
});

test('공통 백제: 비보험코드는 기본 품명으로 검색·미반응 1회 재검색, 정상 0건과 실제 실패 구분',async()=>{
  const {api,row}=baekjeFixture();api.context.candidate=row('신규복합검증정40MG','500T','5','123456789');
  api.inside(`globalThis.searches=[];comparisonPrice=()=>2500;searchBaekje=async(term)=>{searches.push(term);if(searches.length===1)throw Error('백제약품 상품 검색 결과를 기다리는 시간이 초과되었습니다. (검색창 1/버튼 1/왼쪽행 14)');return {rows:[candidate],empty:false};};`);
  const order={id:'new',name:'신규복합검증정 40mg',code:'8801234567890',pack:'500T',quantity:1,commonComparison:true};
  const found=await api.searchBaekjeComparison(order);
  assert.equal(found.matched.item.price,2500);assert.equal(found.matched.item.pack,'500T');
  assert.deepEqual(JSON.parse(api.inside('JSON.stringify(searches)')),['신규복합검증정','신규복합검증정']);
  assert.equal(order.code,'8801234567890');
  api.inside(`searches=[];baekjeSearchTable=()=>({table:{querySelectorAll:()=>[]}});searchBaekje=async(term)=>{searches.push(term);return {rows:[],empty:true};};`);
  const empty=await api.searchBaekjeComparison(order);
  assert.equal(empty.matched.comparisonCheck.status,'ok');assert.equal(empty.matched.comparisonCheck.kind,'pack_unavailable');assert.equal(api.inside('searches.length'),1);
  api.inside(`searches=[];searchBaekje=async(term)=>{searches.push(term);throw Error('검색 결과 시간 초과');};`);
  await assert.rejects(api.searchBaekjeComparison(order),/시간 초과/);assert.equal(api.inside('searches.length'),2);
  api.inside(`searches=[];searchBaekje=async(term)=>{searches.push(term);throw Error('로그인이 필요합니다.');};`);
  await assert.rejects(api.searchBaekjeComparison(order),/로그인/);assert.equal(api.inside('searches.length'),1);
  const bg=backgroundMatcher();bg.context.held={...order,supplier:'',confirmationPending:true};
  assert.equal(bg.evaluate('safeOrder(held)'),null);
  assert.equal(bg.evaluate('!!safeOrder({...held,confirmationPending:false})'),true);
});


function geoComparisonFixture(){
  const api=wholesaleMatcher({...fastClock(),MutationObserver:class {observe(){} disconnect(){}}});
  api.inside(`
    visible=geoElementVisible=()=>true;geoDocumentLoaded=geoLoadingHidden=()=>true;
    globalThis.order={id:'otc',name:'신규검증정',code:'',pack:'60T',quantity:1,commonComparison:true,insurancePrice:0};
    globalThis.makeDetail=fields=>{
      const labels={name:'제품명',productCode:'제품코드',pack:'규격구분',price:'단 가',basis:'기준가',stock:'재고수량'};
      const rows=Object.entries(labels).map(([key,label])=>{const cells=[{innerText:label},{get innerText(){return String(fields[key]??'');},querySelector:()=>null}];return {querySelectorAll:()=>cells};});
      const quantity={value:1},add={disabled:false},form={querySelectorAll:selector=>selector==='tr'?rows:[],querySelector:()=>null};
      return {body:{},querySelector:selector=>selector==='#item_form'?form:selector.includes('item_order_count')?quantity:selector==='#btn_add_cart'?add:null};
    };
    globalThis.fields={name:'신규검증정60mg(병)',productCode:'GP-60',pack:'60T',price:'4,840',basis:'99,999',stock:'8'};
    globalThis.panel=makeDetail({name:'이전약품정',productCode:'OLD',pack:'10T',price:'1',stock:'99'});
    globalThis.frame={};globalThis.clicks=0;globalThis.onSelect=()=>{panel=makeDetail(fields);};
    globalThis.radio={value:'GP-60',className:'item_code',click(){clicks++;onSelect();}};
    globalThis.cells=['','삼일제약','신규검증정60mg(병) 60T 삼일제약','60T','','99'].map(innerText=>({innerText,querySelector:()=>null}));
    globalThis.row={innerText:cells.map(c=>c.innerText).join(' '),querySelectorAll:()=>cells,querySelector:selector=>selector.includes('input')?radio:null,getAttribute:()=>null};
    geoFrameDocument=()=>panel;query=selector=>selector==='#order_item_view_iframe'?frame:null;
    searchDiagnostics.set(order.id,{supplier:'지오팜',term:'신규검증정'});
    globalThis.matched=matchGeopharmRows([row],order);globalThis.item=matched.item;
  `);
  return api;
}

test('지오팜 공통: 왼쪽 단가 없음·EDI 공란·부가 표기 후보를 클릭하고 상세 단가 4840/재고를 읽어 백제 5000보다 우선',async()=>{
  const api=geoComparisonFixture();
  assert.equal(api.inside('!!item'),true);assert.equal(api.inside('item.code'),'');assert.equal(api.inside('item.price'),null);
  const detail=await api.readGeoComparisonDetail(api.inside('item'),api.inside('order'));
  assert.equal(detail.snapshot.price,4840);assert.equal(detail.snapshot.stock,8);assert.equal(api.inside('clicks'),1);
  api.context.detail=detail;api.inside(`globalThis.message={quoteOnly:true,supplier:'지오팜'},quotes=[];saveGeoComparisonQuote(message,order,item,detail,quotes);`);
  const result=JSON.parse(api.inside('JSON.stringify({quotes,comparisonChecks:message.comparisonChecks})'));
  assert.equal(result.comparisonChecks[0].detail.identityMatched,true);assert.equal(result.comparisonChecks[0].candidateRowCount,1);
  assert.equal(result.quotes[0].price,4840);assert.equal(result.quotes[0].stockAvailable,8);
  const order=JSON.parse(api.inside('JSON.stringify(order)')),selection=result.quotes[0].selection;
  assert.equal(matcher.comparison.identity(selection,order),true);
  assert.equal(matcher.comparison.identity({...selection,pack:'10T'},order),false);
  assert.equal(api.inside('matchGeopharmRows([row,row],order).comparisonCheck.kind'),'ambiguous');
  assert.equal(matcher.comparison.confirms({rows:[]},{rows:[{name:'신규검증정60mg(병) 60T 삼일제약',pack:'60T',rawPack:'신규검증정60mg(병) 60T 삼일제약',code:'',quantity:1}]},{...order,comparisonComplete:true,comparisonSelection:selection}),true);
  const bg=await compareFixture({'백제약품':[offer(5000)]});bg.context.geoResult=result;
  await bg.evaluate(`(async()=>{const s=await readState();Object.assign(s.jobs[0].compareOrders[0],${JSON.stringify(order)});await writeState(s);})()`);
  bg.evaluate(`const original=processGroup;processGroup=async(jobId,groupId)=>{const s=await readState(),g=s.jobs[0].groups.find(g=>g.id===groupId);if(g.quoteOnly&&g.supplier==='지오팜'){calls.push({supplier:g.supplier,quoteOnly:true});return geoResult;}return original(jobId,groupId);};`);
  await bg.compareSupplierPrices('job',bg.state().jobs[0].compareOrders[0]);
  const finished=bg.state().jobs[0].compareOrders[0];assert.equal(finished.status,'carted');assert.equal(finished.supplier,'지오팜');assert.equal(finished.priceComparison.price,4840);
  for(const change of [{pack:'10T'},{pack:'90ml'},{pack:'500ml'},{name:'신규검증캡슐60mg(병) 60T 삼일제약'},{name:'복합신규검증정60mg(병) 60T 삼일제약'}])assert.equal(matcher.comparison.geoInfo({name:'신규검증정60mg(병) 60T 삼일제약',pack:'60T',company:'삼일제약',...change},order).matches,false);
  assert.equal(matcher.comparison.geoInfo({name:'신규검증정60mg(PTP) 60T 삼일제약',pack:'60T',company:'삼일제약'},{...order,pack:'60T 병'}).matches,false);
});

test('지오팜 공통: 동일 규격 후보의 상세 미갱신은 미취급 대신 조회 실패로 기록하고 다른 거래처 담기 보류',async()=>{
  const api=geoComparisonFixture();api.inside('onSelect=()=>{}');
  await assert.rejects(api.readGeoComparisonDetail(api.inside('item'),api.inside('order'),1500),/조회 실패.*상세 패널 미갱신/);
  const check=JSON.parse(api.inside('JSON.stringify(comparisonAudits.get(order.id))'));
  assert.equal(check.status,'failed');assert.equal(check.kind,'detail_unverified');assert.equal(check.detail.clicked,true);
  assert.equal(check.detail.detailUpdated,false);assert.equal(check.detail.identityMatched,false);assert.ok(check.candidates[0].excludedReason);
  const bg=await compareFixture({'신덕':[offer(6000)],'티제이팜':[offer(7000)],'백제약품':[offer(5000)]});bg.context.geoCheck=check;
  bg.evaluate(`const original=processGroup;processGroup=async(jobId,groupId)=>{const s=await readState(),g=s.jobs[0].groups.find(g=>g.id===groupId);if(g.quoteOnly&&g.supplier==='지오팜')return {quotes:[],comparisonChecks:[{...geoCheck,orderId:g.orders[0].id}]};return original(jobId,groupId);};`);
  await bg.compareSupplierPrices('job',bg.state().jobs[0].compareOrders[0]);
  const finished=bg.state().jobs[0].compareOrders[0];assert.equal(finished.status,'manual_review');assert.match(finished.message,/성공 3 \/ 실패 1/);assert.equal(bg.evaluate('calls.filter(c=>!c.quoteOnly).length'),0);
  assert.equal(finished.comparisonDiagnostics.find(c=>c.supplier==='백제약품').candidates[0].price,5000);
});

test('지오팜 공통: 이전 행 단가는 제품코드·품명·규격이 갱신되기 전 채택 금지, TJP 함량 누락 후보는 반복 검색 중단',async()=>{
  for(const changed of [{productCode:'OLD'},{name:'다른약품정60mg(병)'},{pack:'10T'}]){
    const api=geoComparisonFixture();api.context.changed=changed;api.inside('fields={...fields,...changed,price:1}');
    await assert.rejects(api.readGeoComparisonDetail(api.inside('item'),api.inside('order'),1500),/조회 실패/);
    assert.equal(api.inside('comparisonAudits.get(order.id).detail.identityMatched'),false);
    assert.equal(api.inside('comparisonAudits.get(order.id).status'),'failed');
  }
  const delayed=geoComparisonFixture();delayed.inside(`
    globalThis.liveFields={name:'이전약품정',productCode:'OLD',pack:'10T',price:'1',stock:'99'};panel=makeDetail(liveFields);globalThis.updateAt=Infinity;
    onSelect=()=>{Object.assign(liveFields,{name:fields.name,productCode:fields.productCode,pack:fields.pack});updateAt=Date.now()+1200;};
    geoFrameDocument=()=>{if(Date.now()>=updateAt)Object.assign(liveFields,{price:fields.price,stock:fields.stock});return panel;};
  `);
  const start=delayed.inside('Date.now()'),fresh=await delayed.readGeoComparisonDetail(delayed.inside('item'),delayed.inside('order'),3000);
  assert.equal(fresh.snapshot.price,4840);assert.equal(fresh.snapshot.stock,8);assert.ok(delayed.inside('Date.now()')-start>=1200);
  const api=geoComparisonFixture();api.inside(`
    comparisonPrice=()=>106940;
    globalThis.tjpOrder={id:'tjp',name:'신규복합검증정 40mg',code:'8801234567890',pack:'500T',quantity:1,commonComparison:true};
    globalThis.searches=0;
  `);
  const result=await api.searchOrderRows(api.inside('tjpOrder'),async()=>{api.inside('searches++');return {rows:[{}]};},()=>api.inside(`comparisonMatch([{name:'신규복합검증정(B)',rawPack:'500T',pack:'500T',stock:16,company:'제약사'}],tjpOrder,'티제이팜')`));
  assert.equal(api.inside('searches'),1);assert.equal(result.matched.comparisonCheck.kind,'candidate_unverified');assert.match(result.matched.error,/후보 확인 필요/);
  assert.equal(result.matched.comparisonCheck.candidates[0].price,106940);
});


async function catalogCompareFixture(rows,overrides={}){
  const bg=await compareFixture({});bg.context.catalogRows=rows;bg.context.selectCatalog=(items,order)=>matcher.comparison.select(items,order);
  await bg.evaluate(`(async()=>{const s=await readState();Object.assign(s.jobs[0].compareOrders[0],{name:'신규복합검증정 40mg',code:'',pack:'500T',catalogPolicy:1,commonComparison:true,allowUniqueContainer:true},${JSON.stringify(overrides)});await writeState(s);})()`);
  bg.evaluate(`const cartProcess=processGroup;processGroup=async(jobId,groupId)=>{const s=await readState(),g=s.jobs[0].groups.find(g=>g.id===groupId);if(!g.quoteOnly)return cartProcess(jobId,groupId);calls.push({supplier:g.supplier,quoteOnly:true});const o=g.orders[0],r=selectCatalog(catalogRows[g.supplier]||[],o);return {quotes:r.item?[{supplier:g.supplier,price:r.item.price,stockAvailable:r.item.stock,selection:{...CloverOrderMatcher.comparison.summary(r.item),codeLookupEmpty:true}}]:[],comparisonChecks:[{...r.check,orderId:o.id,supplier:g.supplier}]};};`);
  return bg;
}
const catalogBottle={name:'신규복합검증정(B)',pack:'500T/B',company:'제약사',stock:16,price:106940};

test('공통 0.1.77: 용기 미지정은 유일 재고도 보류, 지정/무관 설정과 같은 수량 검증 유지',async()=>{
  const rows=[catalogBottle,{...catalogBottle,name:'신규복합검증정(P)',pack:'500T/P',stock:0,price:110000},{...catalogBottle,pack:'10T',price:1}];
  const unique=await catalogCompareFixture({'신덕':rows});await unique.compareSupplierPrices('job',unique.state().jobs[0].compareOrders[0]);
  assert.equal(unique.state().jobs[0].compareOrders[0].failureKind,'container_required');assert.equal(unique.evaluate('calls.some(c=>!c.quoteOnly)'),false);
  const specified=await catalogCompareFixture({'신덕':rows},{preferredContainer:'bottle'});await specified.compareSupplierPrices('job',specified.state().jobs[0].compareOrders[0]);
  const done=specified.state().jobs[0].compareOrders[0];assert.equal(done.status,'carted');assert.equal(done.priceComparison.price,106940);assert.equal(done.comparisonContainer,'bottle');
  assert.equal(matcher.comparison.pack('500T/B'),matcher.comparison.pack('500정 병'));assert.notEqual(matcher.comparison.pack('500T/B'),matcher.comparison.pack('500T/P'));
  const other={...catalogBottle,name:'신규복합검증정(P)',pack:'500T/P',stock:5,price:100000};
  for(const preferredContainer of ['', 'bottle','any']){
    const bg=await catalogCompareFixture({'신덕':[catalogBottle],'티제이팜':[other]},{preferredContainer});await bg.compareSupplierPrices('job',bg.state().jobs[0].compareOrders[0]);const o=bg.state().jobs[0].compareOrders[0];
    if(!preferredContainer){assert.equal(o.failureKind,'container_required');assert.match(o.message,/병\(B\).*PTP\(P\)/);assert.equal(bg.evaluate('calls.some(c=>!c.quoteOnly)'),false);}
    else{assert.equal(o.status,'carted');assert.equal(o.supplier,preferredContainer==='any'?'티제이팜':'신덕');}
  }
  assert.equal(matcher.comparison.confirms({rows:[]},{rows:[{name:catalogBottle.name,code:'',pack:'500T',rawPack:'500T/B',quantity:1}]},done),true);
  assert.equal(matcher.comparison.confirms({rows:[]},{rows:[{name:'신규복합검증정(P)',code:'',pack:'500T',rawPack:'500T/P',quantity:1}]},done),false);
  const invalidPriceOther=await catalogCompareFixture({'신덕':[catalogBottle,{...other,price:0}]});await invalidPriceOther.compareSupplierPrices('job',invalidPriceOther.state().jobs[0].compareOrders[0]);assert.equal(invalidPriceOther.state().jobs[0].compareOrders[0].failureKind,'container_required');
  const api=wholesaleMatcher();api.inside('visible=()=>true;comparisonPrice=()=>106940');api.context.checkOrder={name:'신규복합검증정 40mg',code:'',pack:'500T',quantity:1,catalogPolicy:1};api.context.sample={...catalogBottle,row:{querySelectorAll:()=>[]}};
  api.inside(`searchDiagnostics.set(undefined,{term:'신규복합검증정'});comparisonMatch([sample],checkOrder,'신덕');comparisonMatch([sample],checkOrder,'신덕');`);
  assert.equal(api.inside('comparisonAudits.get(undefined).attempts.length'),1);
});

test('공통 0.1.76: 함량 생략은 같은 기본 품명·포장·제조사 및 다른 함량 부재 때만 허용, 상세/담기 증거도 유지',async()=>{
  const order={id:'o',name:'신규복합검증정 40mg',pack:'500T',quantity:1,catalogPolicy:1,manufacturer:'제약사'};
  const match=matcher.comparison.select([catalogBottle],order);assert.equal(match.check.kind,'offer');assert.equal(match.item.catalog.rule,'strength_omitted_single_match');assert.equal(match.check.candidates[0].matchRule,'strength_omitted_single_match');
  for(const other of [{...catalogBottle,name:'신규복합검증정 20mg 비급여',pack:'10T',stock:0},{...catalogBottle,name:'신규복합검증정 80mg',pack:'500T'}])assert.equal(matcher.comparison.select([catalogBottle,other],order).check.kind,'strength_ambiguous');
  assert.equal(matcher.comparison.select([{...catalogBottle,company:'다른제약사'}],order).item,undefined);
  const api=geoComparisonFixture();api.inside(`order={...order,name:'신규검증정 60mg',catalogPolicy:1};matched=matchGeopharmRows([row],order);item=matched.item;`);
  const detail=await api.readGeoComparisonDetail(api.inside('item'),api.inside('order'));api.context.detail=detail;api.inside(`globalThis.message={quoteOnly:true,supplier:'지오팜'},quotes=[];saveGeoComparisonQuote(message,order,item,detail,quotes);`);
  assert.equal(api.inside('quotes[0].price'),4840);assert.equal(api.inside('quotes[0].selection.catalog.container'),'bottle');
});

test('지오팜 0.1.76: 조회 채널 종료는 URL/로그인 확인 후 1회 재연결, 빈 탭은 명시하고 담기 재전송 금지',async()=>{
  for(const mode of ['recover','twice','blank','login']){
    const bg=backgroundMatcher();bg.context.mode=mode;
    bg.evaluate(`globalThis.runs=0;globalThis.reloads=0;chrome.tabs.get=async()=>({id:7,status:'complete',url:mode==='blank'?'about:blank':mode==='login'?'https://orderpharm.geo-pharm.com/login':'https://orderpharm.geo-pharm.com/order'});chrome.tabs.reload=async()=>{reloads++;};waitForTab=async()=>({});prepareWholesaleTabForRetry=async()=>({ok:true,queueControlProtocol:1});chrome.tabs.sendMessage=async(id,m)=>{if(m.type==='CHECK_VENDOR_LOGIN')return {ready:true,empty:false,loginRequired:false};runs++;if(runs===1||mode==='twice')throw Error('message channel closed before a response was received');return {ok:true,quotes:[]};};`);
    const message={type:'RUN_VENDOR_QUEUE',adapter:'geopharm',quoteOnly:true,orders:[{commonComparison:true}]};
    if(mode==='recover'){assert.equal((await bg.sendWholesaleMessage(7,message)).ok,true);assert.equal(bg.evaluate('runs'),2);assert.equal(bg.evaluate('reloads'),1);}
    else await assert.rejects(bg.sendWholesaleMessage(7,message),mode==='blank'?/탭 비정상\/새로고침 필요/:mode==='login'?/로그인/:/channel closed/);
    assert.ok(bg.evaluate('reloads')<=1);assert.ok(bg.evaluate('runs')<=2);
  }
  const bg=backgroundMatcher();bg.evaluate(`globalThis.runs=0;chrome.tabs.sendMessage=async()=>{runs++;throw Error('message channel closed before a response was received');};chrome.tabs.reload=async()=>{throw Error('must not reload add');};`);
  await assert.rejects(bg.sendWholesaleMessage(7,{type:'RUN_VENDOR_QUEUE',adapter:'geopharm',quoteOnly:false,orders:[{commonComparison:true}]}),/channel closed/);assert.equal(bg.evaluate('runs'),1);
});

test('백제 0.1.76: 빈 스켈레톤 행은 완료가 아니며 상한 후 실패 진단을 남기고 전체 비교 종료',async()=>{
  const api=wholesaleMatcher(fastClock());api.inside(`
    globalThis.doc={body:{}};globalThis.blank={innerText:'',className:'q-skeleton'};visible=()=>true;vendorPageLoading=()=>false;baekjeSearchTable=()=>({table:{ownerDocument:doc,querySelectorAll:()=>[]}});baekjeSignature=()=>'';baekjeRows=()=>[blank];baekjeTableHasNoResults=()=>false;baekjeSearchDebugInfo=()=> '검색창 1/버튼 1/왼쪽행 14';
    globalThis.o={id:'otc',name:'신규검증정',code:'8801234567890',pack:'500T',quantity:1,commonComparison:true,catalogPolicy:1};
    searchBaekje=()=>waitForBaekjeResults('',o,1500,{previousDocument:doc,sameQuery:true});
  `);
  await assert.rejects(api.waitForBaekjeResults('',api.inside('o'),1500,{sameQuery:true}),/로딩 미완료\/행 텍스트 없음/);
  const msg={supplier:'백제약품',quoteOnly:true,orders:[api.inside('o')]};await api.runBaekjeQueue(msg);
  assert.equal(msg.comparisonChecks[0].status,'failed');assert.match(msg.comparisonChecks[0].reason,/로딩 미완료\/행 텍스트 없음/);
  const bg=await compareFixture({'신덕':[offer(1000)],'지오팜':[offer(1000)],'티제이팜':[offer(1000)]});bg.context.failedCheck=msg.comparisonChecks[0];
  bg.evaluate(`const previous=processGroup;processGroup=async(j,g)=>{const s=await readState(),group=s.jobs[0].groups.find(v=>v.id===g);if(group.supplier==='백제약품')return {quotes:[],comparisonChecks:[failedCheck]};return previous(j,g);};`);
  await bg.compareSupplierPrices('job',bg.state().jobs[0].compareOrders[0]);const done=bg.state().jobs[0].compareOrders[0];
  assert.equal(done.comparisonDiagnostics.length,4);assert.equal(done.comparisonDiagnostics.at(-1).status,'failed');assert.equal(bg.evaluate('calls.some(c=>!c.quoteOnly)'),false);
});

test('공통 0.1.76: 비교/add 동일 주문 잠금과 stale searching 정리, 불확실한 담기 시도는 재실행 차단',async()=>{
  const bg=backgroundMatcher();bg.evaluate('processJob=async()=>new Promise(()=>{})');
  const order={id:'duplicate',name:'신규검증정',code:'',pack:'500T',quantity:1,supplier:'신덕',commonComparison:true,allowUniqueContainer:true};
  const first=await bg.queueOrders([order],1),second=await bg.queueOrders([order],2);
  assert.equal(first.jobId,second.jobId);assert.equal(second.deduplicated,true);
  await assert.rejects(bg.queueOrders([{...order,quantity:2}],1),/동일 주문 작업 처리 중/);
  const stale=backgroundMatcher();stale.context.oldOrder=order;
  await stale.evaluate(`(async()=>{const s=await readState();s.jobs=[{id:'old',groups:[{id:'old-group',quoteOnly:true,status:'searching',orders:[{...oldOrder,status:'searching'}]}],compareOrders:[{...oldOrder,status:'searching'}]}];await writeState(s);processJob=async()=>{};})()`);
  await stale.queueOrders([order],1);assert.equal(stale.state().jobs.find(j=>j.id==='old').compareOrders[0].status,'manual_review');assert.equal(stale.state().jobs.find(j=>j.id==='old').groups[0].status,'manual_review');
  const uncertain=backgroundMatcher();uncertain.context.oldOrder=order;
  await uncertain.evaluate(`(async()=>{const s=await readState();s.jobs=[{id:'attempted',groups:[],compareOrders:[{...oldOrder,status:'searching',comparisonCartAttempted:true}]}];await writeState(s);})()`);
  await assert.rejects(uncertain.queueOrders([order],1),/이전 비교 담기 시도 확인 필요/);assert.equal(uncertain.state().jobs.length,1);
  uncertain.evaluate('processJob=async()=>{}');const acknowledged=await uncertain.queueOrders([{...order,cartAbsenceConfirmedAt:Date.now()}],1);assert.equal(acknowledged.ok,true);
});


test('공통 0.1.77: 지정 용기 품절은 타 용기 재고를 안내하고 대체 담기 금지',async()=>{
  const ptp={...catalogBottle,name:'신규복합검증정(P)',pack:'500T/P',stock:5};
  for(const preferredContainer of ['ptp','bottle']){
    const rows=preferredContainer==='ptp'?[catalogBottle,{...ptp,stock:0}]:[{...catalogBottle,stock:0},ptp];
    const bg=await catalogCompareFixture({'신덕':rows},{preferredContainer});await bg.compareSupplierPrices('job',bg.state().jobs[0].compareOrders[0]);
    const o=bg.state().jobs[0].compareOrders[0];assert.equal(o.failureKind,'specified_container_out_of_stock');assert.match(o.message,/지정 용기 품절\(타 용기 재고 있음\)/);assert.equal(bg.evaluate('calls.some(c=>!c.quoteOnly)'),false);
  }
  const wrongSize=await catalogCompareFixture({'신덕':[{...catalogBottle,pack:'10T'}]},{preferredContainer:'ptp'});await wrongSize.compareSupplierPrices('job',wrongSize.state().jobs[0].compareOrders[0]);assert.doesNotMatch(wrongSize.state().jobs[0].compareOrders[0].message,/타 용기 재고 있음/);
});


test('공통 단일 KIT 외용제: 3ML/1KIT·3mL·3ml은 동치이며 백제에서 용량을 함량으로 오인하지 않음',()=>{
  for(const pack of ['3ML/1KIT','3mL','3ml'])assert.equal(matcher.comparison.pack(pack),'3ml');
  const {api,row}=baekjeFixture();api.inside('comparisonPrice=()=>4840');
  const samples=[{name:'로세릴네일라카 (3ML/1KIT)',actual:'로세릴네일라카(3mL)',code:'655700102'},{name:'신규검증외용액 5% (3ML/1KIT)',actual:'신규검증외용액 5% 3ml',code:''}];
  for(const sample of samples){
    const order={id:'external',name:sample.name,code:sample.code,pack:'3ML/1KIT',quantity:1,commonComparison:true,catalogPolicy:1,preferredContainer:'any'};
    for(const pack of ['3ML/1KIT','3mL','3ml']){
      const result=api.matchBaekjeRows([row(sample.actual,pack,'10',sample.code)],order);
      assert.ok(result.item,`${sample.name} / ${pack}`);assert.equal(result.comparisonCheck.kind,'offer');assert.equal(result.item.catalog.strengthOmitted,false);
      const proof={...order,comparisonComplete:true,comparisonSelection:matcher.comparison.summary(result.item)};
      assert.equal(matcher.comparison.confirms({rows:[]},{rows:[{name:sample.actual,code:sample.code,pack:'3ml',quantity:1}]},proof),true);
    }
  }
});

test('단일 KIT 용량 동치는 다른 용량·2KIT·수량 없는 KIT·다중 포장·실제 농도·다른 제형을 허용하지 않음',()=>{
  const order={name:'신규검증외용액 5% (3ML/1KIT)',code:'',pack:'3ML/1KIT',quantity:1,catalogPolicy:1,preferredContainer:'any'};
  const candidate={name:'신규검증외용액 5% 3ml',pack:'3ml',code:'',price:4840,stock:10};
  for(const changed of [{pack:'6ml'},{pack:'3ML/2KIT'},{pack:'1KIT'},{pack:'3ml×2'},{pack:'3ml+3ml'},{name:'신규검증외용액 10% 3ml'},{name:'신규검증외용액 5% 6ml'},{name:'신규검증외용액 5% 3ml/2KIT'},{name:'신규검증크림 5% 3ml'}])assert.equal(matcher.comparison.select([{...candidate,...changed}],order).item,undefined,JSON.stringify(changed));
  assert.equal(matcher.comparison.select([{...candidate,name:'신규검증외용액 1mg/6ml'}],{...order,name:'신규검증외용액 1mg/3ml'}).item,undefined);
  assert.equal(matcher.comparison.select([{...candidate,name:'신규검증외용액 10% 3ml',code:'655700102'}],{...order,code:'655700102'}).item,undefined);
});


test('지오팜 0.1.79: 내부 제품코드는 EDI/바코드와 분리하고 규격구분 접미사 제거 후 상세 단가·재고 채택',async()=>{
  const samples=[
    {requestName:'복합파자임이중정 40mg',sourceName:'복합파자임이중정 500T 부광',code:'8806422005843',edi:'',pack:'500T',company:'부광약품(전',manufacturer:'부광약품',internal:'005617',detailPack:'500T / 일반-비보험',price:108000,stock:12},
    {requestName:'로세릴네일라카',sourceName:'로세릴네일라카125mg 3ml 갈더마코리아',code:'655700102',edi:'655700102',pack:'3ML/1KIT',company:'갈더마',manufacturer:'갈더마코리아',internal:'029700',detailPack:'3ml / 일반-보험',price:13877,stock:49},
  ];
  for(const sample of samples)for(const internalAvailable of [false,true]){
    const api=geoComparisonFixture();api.context.sample=sample;api.context.internalAvailable=internalAvailable;
    api.inside(`order={...order,name:sample.requestName,code:sample.code,pack:sample.pack,catalogPolicy:1,preferredContainer:'any',manufacturer:sample.manufacturer};cells[1].innerText=sample.company;cells[2].innerText=sample.sourceName;cells[3].innerText=sample.pack==='500T'?'500T':'3ml';cells[4].innerText=sample.edi;radio.value=internalAvailable?sample.internal:sample.code;fields={name:sample.sourceName,productCode:sample.internal,pack:sample.detailPack,price:String(sample.price),stock:String(sample.stock)};matched=matchGeopharmRows([row],order);item=matched.item;`);
    assert.ok(api.inside('item'));assert.equal(api.inside('item.sourceProductCode'),internalAvailable?sample.internal:'');
    const detail=await api.readGeoComparisonDetail(api.inside('item'),api.inside('order'),3000);assert.equal(detail.snapshot.price,sample.price);assert.equal(detail.snapshot.stock,sample.stock);assert.equal(matcher.comparison.pack(detail.snapshot.pack),matcher.comparison.pack(sample.pack));
    assert.equal(api.inside('comparisonAudits.get(order.id).detail.identityMatched'),true);assert.equal(api.inside('comparisonAudits.get(order.id).detail.productCodeCompared'),internalAvailable);
    api.context.detail=detail;api.inside(`globalThis.message={quoteOnly:true,supplier:'지오팜'},quotes=[];saveGeoComparisonQuote(message,order,item,detail,quotes);`);assert.equal(api.inside('quotes[0].price'),sample.price);
  }
  assert.equal(matcher.comparison.geoDetailPack('500T/B'),'500T/B');assert.equal(matcher.comparison.geoDetailPack('3ML/1KIT'),'3ML/1KIT');
  const unknown={...catalogBottle,name:'신규복합검증정',pack:'500T',price:108000,stock:12},soldPtp={...catalogBottle,name:'신규복합검증정(P)',pack:'500T/P',stock:0};
  const bg=await catalogCompareFixture({'신덕':[catalogBottle,soldPtp],'지오팜':[unknown]},{preferredContainer:'any'});await bg.compareSupplierPrices('job',bg.state().jobs[0].compareOrders[0]);const done=bg.state().jobs[0].compareOrders[0];assert.equal(done.status,'carted');assert.equal(done.priceComparison.offers.length,2);assert.equal(done.comparisonDiagnostics.find(check=>check.supplier==='지오팜').candidates[0].container,'');
  const unset=await catalogCompareFixture({'신덕':[catalogBottle,soldPtp],'지오팜':[unknown]});await unset.compareSupplierPrices('job',unset.state().jobs[0].compareOrders[0]);assert.equal(unset.state().jobs[0].compareOrders[0].failureKind,'container_required');assert.doesNotMatch(unset.state().jobs[0].compareOrders[0].message,/복수/);
});

test('공통 제조사 0.1.79: 법인/접미사 정리와 2글자 이상 prefix 허용, 동일 코드의 타사 행은 계속 제외',()=>{
  const order={name:'신규검증외용액',code:'655700102',pack:'3ml',quantity:1,catalogPolicy:1,preferredContainer:'any',manufacturer:'㈜갈더마코리아'};
  const row={name:'신규검증외용액 3ml',code:order.code,pack:'3ml',stock:10,price:13877};
  for(const company of ['갈더','갈더마','갈더마코리아','주식회사 갈더마코리아','갈더마코리아(주)'])assert.equal(matcher.comparison.select([{...row,company}],order).check.kind,'offer',company);
  for(const company of ['제이더블유신약','갈'])assert.equal(matcher.comparison.select([{...row,company}],order).item,undefined,company);
  const mixed=matcher.comparison.select([{...row,company:'제이더블유신약',stock:0},{...row,company:'갈더',stock:10}],order);assert.equal(mixed.item.company,'갈더');assert.equal(mixed.check.candidates[0].excludedReason,'제조사 불일치');
  assert.equal(matcher.comparison.select([{...row,code:'',company:'갈더',name:'신규검증외용액 3ml 갈더마코리아'}],{...order,code:''}).check.kind,'offer');
});

test('청원 0.1.79: 이전 정확 행도 새 갱신 증거 전 대기하고 검색 재조회는 한 번만 허용',async()=>{
  for(const recover of [false,true]){
    const api=wholesaleMatcher({...fastClock(),MutationObserver:class {observe(){} disconnect(){}}});api.context.recover=recover;
    api.inside(`globalThis.clicks=0;globalThis.field={value:''},button={click(){clicks++;}},oldRow={innerText:'이전 정확 행'};document.body={};visible=()=>true;query=s=>s==='#search_form .search-button'?button:field;setField=(el,v)=>el.value=v;chungoneSearchTable=()=>({});chungoneRows=()=>[oldRow];chungoneSignature=()=>recover&&clicks===2?'새 검색 갱신':'이전 정확 행';matchChungoneRows=()=>({item:{}});vendorPageLoading=()=>false;`);
    const order={id:'chungone',name:'신규검증정',code:'123456789',pack:'30T',quantity:1};
    const search=()=>api.searchOrderRows(order,term=>api.searchChungone(term,order,true),rows=>({item:rows[0]}),{terms:[order.code],exactTerms:true,maxSearchRetries:1});
    if(recover){const result=await search();assert.equal(result.result.rows.length,1);}else await assert.rejects(search(),/로딩 시간이 초과/);
    assert.equal(api.inside('clicks'),2);assert.ok(api.inside('Date.now()')>=22500);
  }
});


test('공통 0.1.80: 모든 후보에 병/PTP 구분이 없는 외용제·단일 KIT는 미지정이어도 최저가/동가 우선순위 담기',async()=>{
  const row={name:'신규검증외용액 (3ml)',pack:'3mL',code:'',company:'제약사',stock:10};
  for(const [prices,winner] of [[{'신덕':8000,'지오팜':7200,'티제이팜':6500,'백제약품':7000},'티제이팜'],[{'신덕':6500,'지오팜':6500,'티제이팜':6500,'백제약품':6500},'신덕']]){
    const rows=Object.fromEntries(Object.entries(prices).map(([supplier,price])=>[supplier,[{...row,price}]]));
    // An unrelated package's container is not a bottle/PTP choice for 3ml.
    rows['신덕'].push({...row,pack:'30T/B',price:1});
    const bg=await catalogCompareFixture(rows,{name:'신규검증외용액 (3ML/1KIT)',pack:'3ML/1KIT',preferredContainer:''});
    await bg.compareSupplierPrices('job',bg.state().jobs[0].compareOrders[0]);const done=bg.state().jobs[0].compareOrders[0];
    assert.equal(done.status,'carted');assert.equal(done.supplier,winner);assert.equal(done.priceComparison.price,6500);assert.equal(done.comparisonDiagnostics.length,4);assert.equal(done.priceComparison.successCount,4);assert.equal(done.priceComparison.failureCount,0);
    assert.equal(bg.evaluate('calls.filter(c=>c.quoteOnly).length'),4);assert.equal(bg.evaluate('calls.filter(c=>!c.quoteOnly).length'),1);
    assert.equal(done.comparisonDiagnostics.find(c=>c.supplier==='신덕').candidates.find(c=>c.pack==='30T/B').excludedReason,'해당 규격 없음');
    assert.equal(matcher.comparison.confirms({rows:[]},{rows:[{name:row.name,pack:'3ml',code:'',quantity:1}]},done),true);
  }
});

test('공통 0.1.80: 동일 포장 후보에 병/PTP가 하나라도 있으면 미지정 보류와 지정 용기 품절 대체 금지 유지',async()=>{
  for(const rows of [[catalogBottle],[{...catalogBottle,name:'신규복합검증정',pack:'500T'},{...catalogBottle,name:'신규복합검증정(P)',pack:'500T/P',stock:0}]]){
    const bg=await catalogCompareFixture({'신덕':rows},{preferredContainer:''});await bg.compareSupplierPrices('job',bg.state().jobs[0].compareOrders[0]);
    assert.equal(bg.state().jobs[0].compareOrders[0].failureKind,'container_required');assert.equal(bg.evaluate('calls.some(c=>!c.quoteOnly)'),false);
  }
  const bg=await catalogCompareFixture({'신덕':[catalogBottle]},{preferredContainer:'ptp'});await bg.compareSupplierPrices('job',bg.state().jobs[0].compareOrders[0]);
  assert.equal(bg.state().jobs[0].compareOrders[0].failureKind,'specified_container_out_of_stock');assert.match(bg.state().jobs[0].compareOrders[0].message,/지정 용기 품절\(타 용기 재고 있음\)/);assert.equal(bg.evaluate('calls.some(c=>!c.quoteOnly)'),false);
});

test('큐 0.1.81: 다른 거래처 대기는 즉시 현재 품목을 알리고, 중지 ACK 뒤 다음 거래처를 시작하며 늦은 상태는 거절',async()=>{
  const bg=backgroundMatcher();
  bg.evaluate(`globalThis.started=[];globalThis.releaseOld=null;processJob=async id=>{started.push(id);if(started.length===1){await mutateGroup(id,(await readState()).jobs.find(j=>j.id===id).groups[0].id,g=>{g.status='searching';g.tabId=7;g.dispatchedAt=Date.now();g.orders[0].status='searching';});await new Promise(r=>releaseOld=r);assertJobActive(id);}};chrome.tabs.sendMessage=async(id,m)=>{if(m.type==='STOP_VENDOR_QUEUE')return {ok:true,stopped:true};return {ok:true};};`);
  const base={id:'first',name:'큐검증정',code:'123456789',insurancePrice:100,pack:'30T',quantity:1,supplier:'신덕'};
  const first=await bg.queueOrders([base],1);
  for(let i=0;i<20&&!bg.evaluate('releaseOld');i++)await Promise.resolve();
  const second=await bg.queueOrders([{...base,id:'second',supplier:'백제약품'}],1);
  assert.match(second.queueMessage,/현재 신덕.* · 큐검증정 실행 중.*완료 후 진행/);
  bg.context.stopIds=[first.jobId,second.jobId];
  const result=await bg.evaluate('stopQueuedJobs(stopIds)');await bg.evaluate('jobQueue');
  assert.deepEqual(JSON.parse(JSON.stringify(result.jobs.find(j=>j.jobId===first.jobId).unexecutedOrderIds)),[]);
  assert.deepEqual(JSON.parse(JSON.stringify(result.jobs.find(j=>j.jobId===second.jobId).unexecutedOrderIds)),['second']);
  const old=bg.state().jobs.find(j=>j.id===first.jobId),group=old.groups[0];
  assert.equal((await bg.updateItemStatus({jobId:first.jobId,groupId:group.id,itemId:'first',status:'searching'},{tab:{id:7}})).accepted,false);
  const next=await bg.queueOrders([{...base,id:'next',supplier:'지오팜'}],1);await bg.evaluate('jobQueue');
  assert.equal(bg.evaluate('started.length'),2);assert.equal(bg.evaluate('started.at(-1)'),next.jobId);
  const reloaded=await bg.inspectCartRequestStates({orders:[{...base,jobId:first.jobId},{...base,id:'second',supplier:'백제약품',jobId:second.jobId}]},{tab:{id:2,url:'https://cloverfoxcat-glitch.github.io/cloverorder/'}});
  assert.deepEqual(JSON.parse(JSON.stringify(reloaded.items.map(item=>item.state))),['needs_confirmation','unexecuted']);
  assert.equal(bg.state().jobs.find(j=>j.id===first.jobId).groups[0].orders[0].status,'manual_review');
  bg.evaluate('releaseOld()');await Promise.resolve();
});

test('큐 0.1.81: 실제 진행 없는 120초 lease 만료로 잠금을 풀고 다음 거래처가 즉시 실행',async()=>{
  const timers=new Map();let seq=0;
  const bg=backgroundMatcher({setTimeout:(callback,ms)=>{const id=++seq;timers.set(id,{callback,ms});return id;},clearTimeout:id=>timers.delete(id)});
  bg.evaluate(`globalThis.started=[];processJob=async id=>{started.push(id);if(started.length===1)await new Promise(()=>{});};`);
  const order={id:'old',name:'큐검증정',code:'123456789',insurancePrice:100,pack:'30T',quantity:1,supplier:'신덕'};
  const first=await bg.queueOrders([order],1);for(let i=0;i<10&&!bg.evaluate('started.length');i++)await Promise.resolve();
  const lease=[...timers.values()].find(t=>t.ms===120000);assert.ok(lease);lease.callback();
  await bg.evaluate('jobQueue');assert.match(bg.state().jobs.find(j=>j.id===first.jobId).stopReason,/120초/);
  await bg.queueOrders([{...order,id:'next',supplier:'백제약품'}],1);await bg.evaluate('jobQueue');assert.equal(bg.evaluate('started.length'),2);
});

test('큐 0.1.81: 콘텐츠 중지는 로딩 대기를 깨고 담기 직전 토큰을 차단하며 다음 요청은 1회 실행',async()=>{
  const api=wholesaleMatcher({console:{...console,error(){}}});
  api.inside(`globalThis.started=false;globalThis.clicks=0;testMatcher.setRunner(async message=>{if(message.jobId==='old'){started=true;await sleep(60000);}assertBasketOnlyControl({innerText:'장바구니 담기'},message);clicks++;return [];});`);
  const listener=[...api.listeners][0];
  const old=new Promise(resolve=>listener({type:'RUN_VENDOR_QUEUE',jobId:'old',groupId:'g',adapter:'generic',orders:[]},{},resolve));
  for(let i=0;i<10&&!api.inside('started');i++)await Promise.resolve();assert.equal(api.inside('started'),true);
  let ack;listener({type:'STOP_VENDOR_QUEUE',jobId:'old'},{},value=>ack=value);assert.equal(ack.stopped,true);
  assert.equal((await old).ok,false);assert.equal(api.inside('clicks'),0);
  assert.throws(()=>api.inside(`assertBasketOnlyControl({innerText:'장바구니 담기'},{jobId:'old'})`),/중지/);
  const next=await new Promise(resolve=>listener({type:'RUN_VENDOR_QUEUE',jobId:'next',groupId:'g',adapter:'generic',orders:[]},{},resolve));
  assert.equal(next.ok,true);assert.equal(api.inside('clicks'),1);
});

async function tjpConfirmFixture(){
  const handlers=new Map(),timers=new Map(),events=[];let seq=0,nativeCalls=0;
  const origin='https://www.tjp.co.kr',originalConfirm=()=>{nativeCalls++;return false;};
  const win={alert(){},confirm:originalConfirm,addEventListener(type,fn){if(!handlers.has(type))handlers.set(type,new Set());handlers.get(type).add(fn);},removeEventListener(type,fn){handlers.get(type)?.delete(fn);},postMessage(data){events.push(data);queueMicrotask(()=>{for(const fn of [...(handlers.get('message')||[])])fn({source:win,origin,data});});}};
  const main=vm.createContext({window:win,location:{origin,hostname:'www.tjp.co.kr'},setTimeout:(fn,ms)=>{const id=++seq;timers.set(id,{fn,ms});return id;},clearTimeout:id=>timers.delete(id)});
  const bg=backgroundMatcher();bg.context.runMain=({world,func,args=[]})=>{assert.equal(world,'MAIN');main.args=args;return [{result:vm.runInContext('('+func.toString()+')(...args)',main)}];};
  bg.evaluate('chrome.scripting={executeScript:async options=>runMain(options)}');
  await bg.setMainWorldDialogInterception(7,true,{token:'confirm-test',itemIds:['item']});assert.equal(win.confirm,originalConfirm);
  const api=wholesaleMatcher({window:win,location:{origin,hostname:'www.tjp.co.kr',pathname:'/Order/',href:origin+'/Order/'}});
  const order={id:'item',name:'출고검증정',code:'123456789',pack:'30T',quantity:1,supplier:'티제이팜'};
  bg.context.order=order;await bg.evaluate(`(async()=>{const s=await readState();s.jobs[0].groups[0].orders=[{...order,status:'waiting'}];await writeState(s);})()`);
  api.context.order=order;api.context.nativeWindow=win;
  api.inside(`globalThis.cartQty=0;globalThis.confirmResult=null;globalThis.row={click(){}};globalThis.save={click(){confirmResult=nativeWindow.confirm(globalThis.confirmText);if(confirmResult)cartQty=1;}};
    searchOrderRows=async()=>({term:order.code,result:{rows:[row]},matched:{item:{name:order.name,row,stock:5},method:'insurance-code'}});
    insufficientStockReason=()=>'';waitForTjpSelectedItem=async()=>({quantity:{}});query=()=>save;setField=(el,v)=>el.value=v;
    visibleCartSuccessSignature=()=>'';saveCartBaseline=async()=>{};tjpCartSnapshot=()=>({rows:cartQty?[{...order,quantity:cartQty}]:[]});
    waitForTjpDuplicateModal=async()=>null;waitForTjpCartUpdate=async()=>cartQty?tjpCartSnapshot():false;`);
  api.context.forwardStatus=async payload=>{api.messages.push(payload);return bg.updateItemStatus(payload,{tab:{id:7,url:origin+'/Order/'}});};
  api.evaluate('chrome.runtime.sendMessage=forwardStatus');
  return {api,bg,win,timers,events,originalConfirm,nativeCalls:()=>nativeCalls,order,message:{jobId:'job',groupId:'group',supplier:'티제이팜',adapter:'tjp-darami',tjpConfirmToken:'confirm-test',orders:[order]}};
}

test('티제이팜 출고 confirm 0.1.82: MAIN 구간의 줄바꿈 센터 확인만 승인하고 수량 증거·진단·완료 메모 기록 후 원본 복구',async()=>{
  const f=await tjpConfirmFixture();f.api.context.confirmText='주문하신 제품은\n분당센터에서 0개,\n평택센터에서 1개가 출고됩니다.';
  await f.api.runTjpQueueNow(f.message);
  assert.equal(f.api.inside('confirmResult'),true);assert.equal(f.nativeCalls(),0);assert.equal(f.win.confirm,f.originalConfirm);
  const item=f.bg.state().jobs[0].groups[0].orders[0];assert.equal(item.status,'carted');assert.equal(item.cartConfirmed,true);assert.equal(item.cartProof.kind,'quantity_delta');
  assert.deepEqual(item.tjpShipping,{bundang:0,pyeongtaek:1});assert.match(item.message,/평택센터 출고\(익일배송\) · 분당 0 \/ 평택 1/);
  assert.equal(f.events.filter(e=>e.action==='shipping').length,1);assert.equal(f.timers.size,0);
  await f.bg.setMainWorldDialogInterception(7,false);assert.equal(f.win.confirm,f.originalConfirm);
});

test('티제이팜 출고 confirm 0.1.82: 주문 전송·삭제·다른 경고와 센터 토큰 혼합 경고는 승인하지 않고 수동 확인, 실패 뒤 원본 복구',async()=>{
  for(const text of ['주문을 전송하시겠습니까?','선택한 상품을 삭제하시겠습니까?','다른 경고입니다.','분당센터에서 0개 평택센터에서 1개가 출고됩니다. 삭제하시겠습니까?']){
    const f=await tjpConfirmFixture();f.api.context.confirmText=text;await f.api.runTjpQueueNow(f.message);
    const item=f.bg.state().jobs[0].groups[0].orders[0];assert.equal(f.api.inside('confirmResult'),false);assert.equal(f.nativeCalls(),0);assert.equal(item.status,'manual_review');assert.equal(item.cartConfirmed,false);assert.match(item.message,/확인창 차단\/수동 확인 필요/);assert.equal(f.win.confirm,f.originalConfirm);assert.equal(f.timers.size,0);
    await f.bg.setMainWorldDialogInterception(7,false);
  }
});

test('티제이팜 출고 confirm 0.1.82: 예외·중지·45초 상한·배경 finally 모두 원래 함수로 복구',async()=>{
  for(const ending of ['failure','stop','timeout','background']){
    const f=await tjpConfirmFixture();f.api.context.scopeMessage=f.message;f.api.context.order=f.order;
    if(ending==='failure'){
      await assert.rejects(f.api.withTjpCartConfirm(f.message,f.order,async()=>{throw Error('담기 예외');}),/담기 예외/);
    }else{
      f.api.inside(`globalThis.entered=false;globalThis.release=null;testMatcher.setRunner(async message=>withTjpCartConfirm(message,order,async()=>{entered=true;await new Promise(r=>release=r);return [];}));`);
      const listener=[...f.api.listeners][0];const pending=new Promise(resolve=>listener({...f.message,adapter:'generic',type:'RUN_VENDOR_QUEUE'},{},resolve));
      for(let i=0;i<30&&!f.api.inside('entered');i++)await Promise.resolve();assert.equal(f.api.inside('entered'),true);assert.notEqual(f.win.confirm,f.originalConfirm);
      if(ending==='stop')listener({type:'STOP_VENDOR_QUEUE',jobId:'job'},{},()=>{});
      if(ending==='timeout'){const timer=[...f.timers.values()].find(t=>t.ms===45000);assert.ok(timer);timer.fn();}
      if(ending==='background')await f.bg.setMainWorldDialogInterception(7,false);
      for(let i=0;i<10;i++)await Promise.resolve();assert.equal(f.win.confirm,f.originalConfirm);
      // Background group cleanup ends the pending channel; the real page is no longer reused.
      if(ending==='background'){f.api.inside('release()');await pending;}
      else{f.api.inside('release()');assert.equal((await pending).ok,false);}
    }
    assert.equal(f.win.confirm,f.originalConfirm);await f.bg.setMainWorldDialogInterception(7,false);assert.equal(f.timers.size,0);
  }
});

test('공통 표기 0.1.84: 경계/접미 동치 양방향, 함량·포장 및 원본 이름 유지',()=>{
  const cases=[['M','엠'],['DUO','듀오'],['PLUS','플러스'],['+','플러스'],['COMBI','콤비'],['FORTE','포르테'],['MAX','맥스'],['MINI','미니'],['PRO','프로'],['TRIPLE','트리플'],['ER','이알'],['SR','에스알'],['XR','엑스알'],['CR','씨알'],['DR','디알'],['OD','오디'],['DS','디에스'],['F','에프'],['H','에이치'],['S','에스'],['D','디'],['C','씨'],['G','지'],['L','엘'],['V','브이']];
  for(const [latin,korean] of cases){
    const a=Object.freeze({name:`검증${latin}정 10mg`,pack:'30T',quantity:1}),b=Object.freeze({name:`검증${korean}정10MG`,pack:'30T',stock:5});
    assert.equal(matcher.medicineNames.key(a.name),matcher.medicineNames.key(b.name),latin);assert.equal(matcher.comparison.sameName(a,b),true,latin);assert.equal(matcher.comparison.sameName(b,a),true,latin);
    assert.equal(matcher.matchRows(a,[b]).item,b,latin);assert.equal(a.name,`검증${latin}정 10mg`);assert.equal(b.name,`검증${korean}정10MG`);
  }
  assert.equal(matcher.medicineNames.key(' 검증(ER)정 '),matcher.medicineNames.key('검증이알정'));
  assert.equal(matcher.comparison.sameName({name:'검증M정 5/1000mg',pack:'30T'},{name:'검증엠정 10/1000mg',pack:'30T'}),false);
});

test('공통 표기 0.1.84: ER/일반·서방/일반 차단, 단어 내부·함량/포장 단위·산술 + 보호',()=>{
  for(const text of ['METFORMIN','PROZAC','HYPER','MINIMUM','엠티정','프로게스테론','디아제팜','10G','30C','3L','10+5mg','3ml+1kit'])assert.equal(matcher.medicineNames.key(text),text.toLowerCase(),text);
  assert.notEqual(matcher.medicineNames.key('M티정'),matcher.medicineNames.key('엠티정'));
  for(const release of ['검증ER정','검증정ER','검증이알정','검증서방정']){
    assert.equal(matcher.matchRows({name:'검증정',pack:'30T'},[{name:release,pack:'30T',stock:5}]).item,undefined,release);
    assert.equal(matcher.matchRows({name:release,pack:'30T'},[{name:'검증정',pack:'30T',stock:5}]).item,undefined,release);
  }
});

function chungoneNameRow(name,code){
  const cells=['종근당',name,code,'0','15,360','',''].map(text=>({innerText:text,className:'',getAttribute:()=>null}));
  const table={querySelectorAll:()=>['제약사','상품명/규격','기준가코드','%','기준가','재고수량',''].map(innerText=>({innerText}))};
  return {innerText:cells.map(c=>c.innerText).join(' '),querySelectorAll:()=>cells,querySelector:()=>null,closest:()=>table};
}

test('청원 0.1.84: 코드→원본→한글 동치→어간 각 1회, 5행 중 정확 코드·동치명·복합 함량·30T만 선택',async()=>{
  const api=wholesaleMatcher();api.inside('visible=()=>true');
  const order=Object.freeze({id:'alias',supplier:'청원양행',name:'엑시글루M서방정 10/1000mg',code:'643309170',pack:'30T',quantity:1});
  const rows=[chungoneNameRow('엑시글루엠서방정10/1000MG 30T','643309170'),chungoneNameRow('엑시글루엠서방정5/1000MG 30T','643309160'),chungoneNameRow('엑시글루엠서방정5/500MG 30T','643309150'),chungoneNameRow('엑시글루정10MG 30T','643309110'),chungoneNameRow('엑시글루엠서방정10/1000MG 90T','643309170')];
  assert.equal(api.matchChungoneRows(rows,order).item.row,rows[0]);
  for(const name of ['엑시글루엠서방정5/1000MG 30T','엑시글루엠서방정5/500MG 30T','엑시글루정10/1000MG 30T','엑시글루엠서방정10/1000MG 90T'])assert.equal(api.matchChungoneRows([chungoneNameRow(name,order.code)],order).item,undefined,name);
  const terms=api.chungoneSearchTerms(order);assert.deepEqual(Array.from(terms),['643309170','엑시글루M서방정','엑시글루엠서방정','엑시글루']);
  const queries=[];const found=await api.searchOrderRows(order,async term=>{queries.push(term);return {rows:term==='엑시글루'?rows:[],empty:term!=='엑시글루'};},api.matchChungoneRows,{terms,exactTerms:true});
  assert.deepEqual(queries,Array.from(terms));assert.equal(found.matched.item.row,rows[0]);assert.equal(order.name,'엑시글루M서방정 10/1000mg');
});

test('청원 0.1.84: 현재 정상 응답 0건은 DOM 무변화여도 1초 내 종료, 빈 화면/통신 실패는 0건으로 숨기지 않음',async()=>{
  for(const mode of ['empty','blank','error','loading']){
    const api=wholesaleMatcher({...fastClock(),MutationObserver:class {observe(){} disconnect(){}}});api.context.mode=mode;
    api.inside(`globalThis.field={value:''},table={},button={click(){if(mode!=='loading')Object.assign(activeChungoneProbe,{started:true,completed:true,status:mode==='error'?500:200,hasBody:mode!=='blank'});}},calls=0;
      document.body={};query=s=>s==='#search_form .search-button'?button:field;visible=()=>true;setField=(el,v)=>el.value=v;chungoneRows=()=>[];chungoneSignature=()=>'';chungoneSearchTable=()=>mode==='blank'?null:table;vendorPageLoading=()=>mode==='loading';beginChungoneProbe=async()=>({token:'fresh',started:false,completed:false});window.postMessage=()=>{};`);
    const start=api.inside('Date.now()'),pending=api.searchChungone('엑시글루',{},false);
    if(mode==='empty'){const result=await pending;assert.equal(result.empty,true);assert.equal(result.rows.length,0);assert.ok(api.inside('Date.now()')-start<1500);}
    else await assert.rejects(pending,mode==='loading'?/로딩 시간이 초과/:/읽기 실패/);
  }
});

test('청원 0.1.84: MAIN 검색 응답 추적은 현재 검색어/토큰만 완료로 기록하고 원본 요청·응답을 변경하지 않음',async()=>{
  const bg=backgroundMatcher();
  bg.evaluate(`globalThis.events=[];globalThis.handlers={};globalThis.location={origin:'https://p.chungone.co.kr',href:'https://p.chungone.co.kr/order/order_list.asp'};globalThis.URLSearchParams=globalThis.paramsCtor;
    class XHR {open(method,url){this.url=url;return 'open-result';}addEventListener(type,fn){this.done=fn;}send(body){this.sent=body;return 'send-result';}};
    globalThis.window={XMLHttpRequest:XHR,postMessage(data){events.push(data);},addEventListener(type,fn){handlers[type]=fn;}};
    chrome.scripting={executeScript:async({world,func,args=[]})=>{if(world!=='MAIN')throw Error('wrong world');return [{result:func(...args)}];}};`);
  bg.context.paramsCtor=URLSearchParams;bg.evaluate('globalThis.URLSearchParams=paramsCtor');
  const sender={tab:{id:7,url:'https://p.chungone.co.kr/order/order_list.asp'}};
  const first=await bg.armChungoneSearchProbe(sender,'검증M서방정');assert.equal(first.ok,true);
  bg.evaluate(`globalThis.old=new window.XMLHttpRequest();old.open('POST','/goods');globalThis.sendResult=old.send('s_c11_med_nm='+encodeURIComponent('검증M서방정'));`);assert.equal(bg.evaluate('sendResult'),'send-result');
  const second=await bg.armChungoneSearchProbe(sender,'검증엠서방정');bg.context.secondToken=second.token;
  bg.evaluate(`events=[];old.status=200;old.responseText='<table></table>';old.done();globalThis.fresh=new window.XMLHttpRequest();fresh.open('POST','/goods');fresh.send('s_c11_med_nm='+encodeURIComponent('검증엠서방정'));fresh.status=200;fresh.responseText='<table><tr><td>검색 결과가 없습니다</td></tr></table>';fresh.done();`);
  const events=bg.evaluate('events');assert.equal(events.length,2);assert.equal(events.every(e=>e.token===second.token),true);assert.equal(events[1].completed,true);assert.equal(events[1].hasBody,true);assert.equal(Object.hasOwn(events[1],'responseText'),false);
  assert.equal((await bg.armChungoneSearchProbe({tab:{id:9,url:'https://example.invalid/'}},'검증')).ok,false);
});

async function parallelComparisonFixture(){
  const bg=await compareFixture({'신덕':[offer(100)],'지오팜':[offer(80)],'티제이팜':[offer(80)],'백제약품':[offer(110)]});
  bg.evaluate(`globalThis.now=1000;globalThis.Date=class extends Date {static now(){return now;}};globalThis.started=[];globalThis.gates={};globalThis.rejects={};
    const originalGroup=processGroup;processGroup=async(jobId,groupId)=>{
      const s=await readState(),g=s.jobs[0].groups.find(g=>g.id===groupId);
      if(!g.quoteOnly){now+=15;return originalGroup(jobId,groupId);}
      started.push(g.supplier);const waiting=new Promise((resolve,reject)=>{gates[g.supplier]=resolve;rejects[g.supplier]=reject;});
      return withJobControl(jobId,waiting.then(()=>originalGroup(jobId,groupId)));
    };`);
  return bg;
}
async function drainUntil(bg,condition){for(let i=0;i<150&&!bg.evaluate(condition);i++)await Promise.resolve();assert.equal(!!bg.evaluate(condition),true,condition);}

test('병렬 비교 0.1.85: 4곳 모두 먼저 시작, 지연/실패 1곳과 무관하게 성공 후보·소요 시간을 보존하고 담기는 보류',async()=>{
  const bg=await parallelComparisonFixture();const pending=bg.compareSupplierPrices('job',bg.state().jobs[0].compareOrders[0]);
  await drainUntil(bg,'started.length===4');assert.equal(bg.evaluate('calls.length'),0);
  bg.evaluate(`now=1100;gates['신덕']();gates['지오팜']();gates['백제약품']();`);
  for(let i=0;i<150&&bg.state().jobs[0].compareOrders[0].comparisonDiagnostics?.length!==3;i++)await Promise.resolve();
  const partial=bg.state().jobs[0].compareOrders[0];assert.equal(partial.comparisonDiagnostics.length,3);assert.equal(partial.comparisonDiagnostics.find(c=>c.supplier==='지오팜').candidates[0].price,80);assert.equal(partial.cartTimings.suppliers['티제이팜'].status,'running');assert.equal(bg.evaluate('calls.some(c=>!c.quoteOnly)'),false);
  bg.evaluate(`now=1400;rejects['티제이팜'](new Error('조회 시간초과'));`);await pending;
  const done=bg.state().jobs[0].compareOrders[0];assert.equal(done.comparisonDiagnostics.length,4);assert.equal(done.cartTimings.comparison.queryMs,400);assert.equal(done.cartTimings.suppliers['신덕'].durationMs,100);assert.equal(done.cartTimings.suppliers['티제이팜'].durationMs,400);assert.equal(done.cartTimings.suppliers['티제이팜'].status,'failed');assert.equal(bg.evaluate('calls.some(c=>!c.quoteOnly)'),false);assert.match(done.message,/성공 3 \/ 실패 1/);
});

test('병렬 비교 0.1.85: 역순 응답·동가에도 기존 우선순위 최저가 1곳에만 담고 중복 재실행 0회',async()=>{
  const bg=await parallelComparisonFixture();const pending=bg.compareSupplierPrices('job',bg.state().jobs[0].compareOrders[0]);await drainUntil(bg,'started.length===4');
  bg.evaluate(`now=1200;gates['백제약품']();gates['티제이팜']();gates['지오팜']();`);
  for(let i=0;i<100&&bg.state().jobs[0].compareOrders[0].comparisonDiagnostics?.length!==3;i++)await Promise.resolve();assert.equal(bg.evaluate('calls.some(c=>!c.quoteOnly)'),false);
  bg.evaluate(`now=1500;gates['신덕']();`);await pending;const done=bg.state().jobs[0].compareOrders[0];assert.equal(done.status,'carted');assert.equal(done.supplier,'지오팜');assert.equal(done.cartTimings.comparison.queryMs,500);assert.equal(done.cartTimings.comparison.winnerAddMs,15);assert.equal(done.cartTimings.comparison.totalMs,515);
  assert.deepEqual(JSON.parse(JSON.stringify(bg.evaluate('calls.filter(c=>!c.quoteOnly)'))),[{supplier:'지오팜',quoteOnly:false}]);assert.equal(done.comparisonDiagnostics.every(c=>Number.isFinite(c.timings.durationMs)),true);
  await bg.compareSupplierPrices('job',done);assert.equal(bg.evaluate('calls.length'),5);
});

test('병렬 비교 0.1.85: 지연된 조회를 중지해도 먼저 끝난 결과·진단 시간 유지, 늦은 응답은 담기로 진행하지 않음',async()=>{
  const bg=await parallelComparisonFixture();bg.evaluate(`scheduledJobs.add('job');createJobControl('job');`);
  const pending=bg.compareSupplierPrices('job',bg.state().jobs[0].compareOrders[0]);const observed=pending.then(()=>null,error=>error);
  await drainUntil(bg,'started.length===4');bg.evaluate(`now=1100;gates['신덕']();gates['지오팜']();gates['백제약품']();`);
  for(let i=0;i<150&&bg.state().jobs[0].compareOrders[0].comparisonDiagnostics?.length!==3;i++)await Promise.resolve();
  bg.evaluate('now=1300');const stopped=await bg.evaluate(`stopQueuedJobs(['job'])`);assert.match((await observed).message,/작업 중지/);
  const done=bg.state().jobs[0].compareOrders[0];assert.equal(done.comparisonDiagnostics.length,3);assert.equal(done.cartTimings.suppliers['티제이팜'].status,'stopped');assert.equal(stopped.jobs[0].cartTimings.otc.comparison.totalMs,300);assert.equal(bg.evaluate('calls.some(c=>!c.quoteOnly)'),false);
  bg.evaluate(`gates['티제이팜']()`);for(let i=0;i<30;i++)await Promise.resolve();assert.equal(bg.evaluate('calls.some(c=>!c.quoteOnly)'),false);assert.equal(bg.state().jobs[0].compareOrders[0].status,'manual_review');
});


test('이름 수정 0.1.86: HR↔에이취알/에이치알, H는 구분하고 잔존 H 별칭 검색 차단',()=>{
  const names=matcher.medicineNames,original='신규검증HR정 600mg';
  for(const name of ['신규검증에이취알정 600mg','신규검증에이치알정 600mg'])assert.equal(names.key(original),names.key(name));
  assert.notEqual(names.key(original),names.key('신규검증H정 600mg'));
  assert.notEqual(names.key('SHRINE정'),names.key('S에이치알INE정'));
  assert.equal(names.toKorean('600mg 100T 3ML'),'600mg 100T 3ML');
  const order={name:original,code:'123456789',pack:'100T',quantity:1,selectionVerified:true,aliases:['신규검증H정 600mg','신규검증에이취알정 600mg']};
  assert.deepEqual(names.searchAliases(order.name,order.aliases),['신규검증에이취알정 600mg']);assert.equal(matcher.searchStages(order).full.some(term=>/H정/.test(term)),false);
  const row={name:'신규검증에이취알정600mg',code:'',pack:'100T',quantity:1};
  assert.equal(matcher.confirmsCartSnapshotAdd({rows:[]},{rows:[row]},order),true);
  for(const bad of [{name:'신규검증H정600mg'},{name:'신규검증에이취알정300mg'},{pack:'30T'},{code:'123456788'}])assert.equal(matcher.confirmsCartSnapshotAdd({rows:[]},{rows:[{...row,...bad}]},{...order,aliases:[]}),false);
  assert.equal(matcher.confirmsCartSnapshotAdd({rows:[row]},{rows:[row]},order),false);
});

test('지오팜 0.1.86: EDI 없는 주문예정 재확인도 저장된 동일 탭·품목·100T·수량 증가 증거로만 완료, 재담기 0회',async()=>{
  for(const mode of ['valid','catalog-short','same-quantity','other-pack','other-code','old-H','no-baseline']){
    const bg=backgroundMatcher();await bg.evaluate(`(async()=>{const s=await readState(),g=s.jobs[0].groups[0];g.supplier='지오팜';g.vendorKey='지오팜';g.status='manual_review';g.orders=[{id:'item',name:'신규검증HR정 600mg',code:'123456789',pack:'100T',quantity:1,status:'manual_review',cartCheckpoint:{tabId:7,order:{name:'신규검증HR정 600mg',code:'123456789',pack:'100T',quantity:1,selectionVerified:true},snapshot:{rows:[]}}}];await writeState(s);})()`);
    bg.context.mode=mode;bg.evaluate(`chrome.runtime.getManifest=()=>({version:'0.1.86'});chrome.tabs.get=async()=>({id:7,status:'complete',url:'https://orderpharm.geo-pharm.com/Order/'});injectWholesaleScripts=async()=>{};globalThis.calls=[];chrome.tabs.create=chrome.tabs.update=chrome.tabs.reload=async()=>{throw Error('read only');};chrome.tabs.sendMessage=async(id,m)=>{calls.push(m.type);return m.type==='PING'?{ok:true,version:'0.1.86'}:{ok:true,snapshot:{rows:[{name:mode==='old-H'?'신규검증H정600mg':mode==='catalog-short'?'신규검증에이취알정':'신규검증에이취알정600mg',code:mode==='other-code'?'123456788':'',pack:mode==='other-pack'?'30T':'100T',quantity:1}]}};};`);
    if(mode==='catalog-short')assert.equal((await bg.storeVendorCartCheckpoint({adapter:'geopharm',jobId:'job',groupId:'group',itemId:'item',selection:{name:'신규검증에이취알정100T',code:'123456789',pack:'100T'},snapshot:{rows:[]}},{tab:{id:7,url:'https://orderpharm.geo-pharm.com/Order/'}})).ok,true);
    if(mode==='same-quantity')await bg.evaluate(`(async()=>{const s=await readState();s.jobs[0].groups[0].orders[0].cartCheckpoint.snapshot.rows=[{name:'신규검증에이취알정600mg',code:'',pack:'100T',quantity:1}];await writeState(s);})()`);
    if(mode==='no-baseline')await bg.evaluate(`(async()=>{const s=await readState();delete s.jobs[0].groups[0].orders[0].cartCheckpoint;await writeState(s);})()`);
    const result=await bg.inspectOrderDiagnostic({jobId:'job',order:{id:'item',supplier:'지오팜',name:'신규검증HR정 600mg',code:'123456789',pack:'100T',quantity:1}},{tab:{url:'https://cloverfoxcat-glitch.github.io/cloverorder/'}});
    assert.equal(result.page?.snapshot.rows.length,1,mode);assert.equal(!!result.receipt?.cartConfirmed,['valid','catalog-short'].includes(mode),mode);assert.equal(bg.evaluate('calls.some(t=>t==="RUN_VENDOR_QUEUE")'),false);
  }
});

test('지오팜 0.1.86: 읽기 진단은 지오팜 주문예정 스냅샷과 문서 사용, 청원 파서로 우회하지 않음',()=>{
  const api=wholesaleMatcher();api.inside(`geoCartSnapshot=()=>({rows:[{name:'신규검증에이취알정600mg',code:'',pack:'100T',quantity:1}]});baekjeDocuments=()=>[];logVendorCartRead=(adapter,snapshot)=>({adapter,rootFound:true,parsedRowCount:snapshot.rows.length});chungoneOrderSnapshot=()=>{throw Error('wrong adapter');};`);
  const result=api.inside(`collectCartDiagnostic('geopharm',{name:'신규검증HR정 600mg',code:'123456789',pack:'100T',quantity:1})`);assert.equal(result.ok,true);assert.equal(result.snapshot.rows.length,1);assert.equal(result.cartRead.adapter,'geopharm');
});


const penOrder={name:'검증펜주 100IU',code:'123456789',pack:'3ML*5PEN',quantity:4,selectionVerified:true};
for(const [label,patch,expected] of [
  ['같은 용량·펜 수',{name:'검증펜주3mL',pack:'100UI/5pen'},true],
  ['용량 생략·같은 펜 수',{name:'검증펜주100iu',pack:'5Pen'},true],
  ['다른 용량',{name:'검증펜주1.5mL',pack:'5pen'},false],
  ['다른 펜 수',{name:'검증펜주3mL',pack:'3pen'},false],
  ['다른 코드',{name:'검증펜주3mL',pack:'5pen',code:'123456788'},false],
  ['용량 10mL',{name:'검증펜주',pack:'10mL*5PEN'},false],
  ['펜 수 10',{name:'검증펜주3mL',pack:'10Pen'},false],
  ['코드 없음',{name:'검증펜주3mL',pack:'5pen',code:''},false],
  ['규격 내 용량 충돌',{name:'검증펜주3mL',pack:'1.5ML*5Pen'},false],
  ['이름·규격 내 펜 수 충돌',{name:'검증펜주3mL 3Pen',pack:'5Pen'},false],
  ['펜 수 없음',{name:'검증펜주3mL',pack:'3mL'},false],
  ['동일 원문에도 용량 충돌',{name:'검증펜주1.5mL',pack:'3ML*5PEN'},false],
])test(`펜 복합 규격: ${label} — 검색·병렬 비교·실제 수량 증가를 같은 규칙으로 검증`,()=>{
  const row={code:penOrder.code,quantity:4,stock:12,price:1000,...patch},api=wholesaleMatcher();
  assert.equal(matcher.penPackageMatch(row,penOrder),expected);
  assert.equal(api.orderPackMatches(row.pack,penOrder,row.code,row.name),expected);
  assert.equal(!!matcher.matchRows(penOrder,[row]).item,expected);
  assert.equal(!!matcher.comparison.select([row],penOrder).item,expected);
  assert.equal(matcher.cartSnapshotHasQuantity({rows:[row]},penOrder),expected);
  assert.equal(matcher.confirmsCartSnapshotAdd({rows:[]},{rows:[row]},penOrder),expected);
  const common={...penOrder,commonComparison:true,comparisonComplete:true,comparisonSelection:{...row,code:penOrder.code}};
  assert.equal(matcher.comparison.confirms({rows:[]},{rows:[row]},common),expected);
});
test('펜 복합 규격: 실제 신덕 검색행 선택·담기 직전 재검증은 상품명 용량과 원본 규격 충돌도 거부',()=>{
  const api=wholesaleMatcher();
  for(const [name,pack,expected] of [['검증펜주3mL','100UI/5pen',true],['검증펜주100iu','5Pen',true],['검증펜주1.5mL','100UI/5pen',false],['검증펜주3mL','1.5mL*5pen',false],['검증펜주3mL','3Pen',false]]){
    const row=upharmRow(pack,12,penOrder.code);row.querySelectorAll()[2].innerText=name;
    assert.equal(!!api.matchingUpharmRows({rows:[row]},penOrder).selected,expected);
    if(expected)assert.doesNotThrow(()=>api.assertUpharmRequestedPack(row,penOrder));
    else assert.throws(()=>api.assertUpharmRequestedPack(row,penOrder),/규격 불일치/);
  }
});
test('펜 복합 규격: 기존 행·동일 수량은 새 담김 아님, 양쪽 표기 차이를 같은 기준으로 합산',()=>{
  const before={rows:[{code:penOrder.code,name:'검증펜주3mL',pack:'100UI/5pen',quantity:2}]};
  const after={rows:[{code:penOrder.code,name:'검증펜주',pack:'5Pen',quantity:6}]};
  assert.equal(matcher.confirmsCartSnapshotAdd(before,after,penOrder),true);
  assert.equal(matcher.confirmsCartSnapshotAdd(after,after,penOrder),false);
  assert.equal(matcher.confirmsCartSnapshotAdd(before,{rows:[{...after.rows[0],quantity:5}]},penOrder),false);
  assert.equal(matcher.confirmsCartSnapshotAdd({rows:[]},{rows:[{...after.rows[0],rawPack:'1.5mL*5pen'}]},penOrder),false);
  assert.equal(matcher.penPackageMatch(after.rows[0],{...penOrder,pack:'3 mL × 5 Pen'}),true);
  assert.equal(matcher.penPackageMatch(after.rows[0],{...penOrder,pack:'3ML*5S'}),null);
});
test('비교 조회 응답은 90초 상한에서 실패하며 타이머를 정리',async()=>{
  const timers=new Map();let seq=0;
  const bg=backgroundMatcher({setTimeout:(fn,ms)=>{timers.set(++seq,{fn,ms});return seq;},clearTimeout:id=>timers.delete(id)});
  const response=bg.evaluate('comparisonResponseDeadline(new Promise(()=>{}))');
  const observed=assert.rejects(response,/비교 조회 응답 시간초과/);
  const timer=[...timers.values()].find(t=>t.ms===90000);assert.ok(timer);timer.fn();
  await observed;assert.equal(timers.size,0);
});


test('티제이팜 EDI 없는 담김: 정확한 검색 행 이름을 실행·baseline·완료 증거에 연결하고 출고 confirm 유지',async()=>{
 const f=await tjpConfirmFixture();f.api.context.confirmText='주문하신 제품은\n분당센터에서 1개,\n평택센터에서 0개가 출고됩니다.';
 f.api.context.forwardBaseline=(m,o,a,snapshot,selection)=>f.bg.storeVendorCartCheckpoint({adapter:a,jobId:m.jobId,groupId:m.groupId,itemId:o.id,snapshot,selection},{tab:{id:7,url:'https://www.tjp.co.kr/Order/'}});
 f.api.inside(`searchOrderRows=async()=>({term:order.code,result:{rows:[row]},matched:{item:{name:order.name+' (30정)',code:order.code,pack:'30T',row,stock:5},method:'insurance-code'}});
  tjpCartSnapshot=()=>({rows:cartQty?[{name:order.name+' (30정)',code:'',pack:'30T',quantity:cartQty}]:[]});
  saveCartBaseline=async(...args)=>{const saved=await forwardBaseline(...args);if(!saved.ok)throw Error('baseline');};
  waitForTjpCartUpdate=async(o,b)=>{const after=tjpCartSnapshot(o);return CloverOrderMatcher.comparison.confirms(b,after,{...o,selectionVerified:true})?after:false;};`);
 await f.api.runTjpQueueNow(f.message);
 const item=f.bg.state().jobs[0].groups[0].orders[0];assert.equal(item.status,'carted');assert.equal(item.cartConfirmed,true);assert.equal(item.cartProof.kind,'quantity_delta');assert.ok(item.aliases.includes(f.order.name+' (30정)'));assert.equal(f.nativeCalls(),0);
});
test('티제이팜 읽기 진단: 저장 baseline 대비 EDI 없는 수량 증가만 완료·불변/다른 규격/기준 없음 거부, 재담기 0',async()=>{
 for(const mode of ['valid','unchanged','other-pack','other-name','no-baseline']){
  const bg=backgroundMatcher();await bg.evaluate(`(async()=>{const s=await readState(),g=s.jobs[0].groups[0];g.status='manual_review';g.orders=[{id:'item',name:'검증정 2/500mg',aliases:['검증정 2/500mg (30정)'],code:'123456789',pack:'30T',quantity:6,status:'manual_review',cartCheckpoint:{tabId:7,order:{name:'검증정 2/500mg',aliases:['검증정 2/500mg (30정)'],code:'123456789',pack:'30T',quantity:6,selectionVerified:true},snapshot:{rows:[{name:'검증정 2/500mg (30정)',code:'',pack:'30T',quantity:2}]}}}];await writeState(s);})()`);
  bg.context.mode=mode;bg.evaluate(`chrome.runtime.getManifest=()=>({version:'test'});chrome.tabs.get=async()=>({id:7,status:'complete',url:'https://tjp.co.kr/Order/'});injectWholesaleScripts=async()=>{};globalThis.calls=[];chrome.tabs.create=chrome.tabs.update=chrome.tabs.reload=async()=>{throw Error('read only');};chrome.tabs.sendMessage=async(id,m)=>{calls.push(m.type);return m.type==='PING'?{ok:true,version:'test'}:{ok:true,cartRead:{rootFound:true,parsedRows:[{name:'검증정 2/500mg (30정)',code:'',pack:'30T',quantity:8}]},snapshot:{rows:[{name:mode==='other-name'?'다른검증정':'검증정 2/500mg (30정)',code:'',pack:mode==='other-pack'?'100T':'30T',quantity:mode==='unchanged'?2:8}]}};};`);
  if(mode==='no-baseline')await bg.evaluate(`(async()=>{const s=await readState();delete s.jobs[0].groups[0].orders[0].cartCheckpoint;await writeState(s);})()`);
  const result=await bg.inspectOrderDiagnostic({jobId:'job',order:{id:'item',supplier:'티제이팜',name:'검증정 2/500mg',code:'123456789',pack:'30T',quantity:6}},{tab:{url:'https://cloverfoxcat-glitch.github.io/cloverorder/'}});
  assert.equal(result.page?.cartRead.rootFound,true,mode);assert.equal(!!result.receipt?.cartConfirmed,mode==='valid',mode);assert.equal(bg.evaluate('calls.includes("RUN_VENDOR_QUEUE")'),false);if(mode!=='no-baseline')assert.equal(result.baseline.rows[0].quantity,2);
 }
});
test('티제이팜 content 읽기 진단은 TJP snapshot과 parsedRows 사용, 다른 거래처 파서로 우회하지 않음',()=>{
 const api=wholesaleMatcher({document:{querySelectorAll:()=>[]}});api.inside(`tjpCartSnapshot=()=>({rows:[{name:'검증정 2/500mg',code:'',pack:'30T',quantity:6}]});chungoneOrderSnapshot=()=>{throw Error('wrong adapter');};logVendorCartRead=(adapter,snapshot)=>({adapter,rootFound:true,parsedRows:snapshot.rows});`);
 const result=api.inside(`collectCartDiagnostic('tjp-darami',{name:'검증정 2/500mg',code:'123456789',pack:'30T',quantity:6})`);assert.equal(result.ok,true);assert.equal(result.cartRead.adapter,'tjp-darami');assert.equal(result.snapshot.rows.length,1);
});


test('청원 코드·규격 단일 후보: DS/디에스·캡슐/캅셀과 생략된 함량은 300C에서만 허용',()=>{
 const api=wholesaleMatcher();api.inside('visible=()=>true');
 const order=Object.freeze({name:'검증DS장용캡슐',code:'123456789',pack:'300C',quantity:1});
 const rows=[chungoneNameRow('검증디에스장용캅셀250MG 100C',order.code),chungoneNameRow('검증디에스장용캅셀250MG 300C',order.code)];
 const result=api.matchChungoneRows(rows,order);assert.equal(result.item.row,rows[1]);assert.equal(result.item.name,'검증디에스장용캅셀250MG 300C');assert.equal(order.name,'검증DS장용캡슐');
 assert.equal(api.matchChungoneRows([rows[0]],order).item,undefined);
 assert.equal(api.matchChungoneRows([chungoneNameRow('검증디에스장용캅셀250MG 300C','123456788')],order).item,undefined);
});
test('청원 요청 함량이 명시되면 같은 함량만 허용, 다른 성분·제형·H/HR·DS/SR는 거부',()=>{
 const api=wholesaleMatcher();api.inside('visible=()=>true');
 const order={name:'검증DS장용캡슐 100mg',code:'123456789',pack:'300C',quantity:1};
 assert.ok(api.matchChungoneRows([chungoneNameRow('검증디에스장용캅셀100MG 300C',order.code)],order).item);
 for(const [request,candidate] of [
  [order.name,'검증디에스장용캅셀250MG 300C'],
  ['검증DS장용캡슐','다른디에스장용캅셀250MG 300C'],
  ['검증DS장용캡슐','검증디에스장용정250MG 300C'],
  ['검증H장용캡슐','검증HR장용캅셀250MG 300C'],
  ['검증HR장용캡슐','검증H장용캅셀250MG 300C'],
  ['검증DS장용캡슐','검증SR장용캅셀250MG 300C'],
 ])assert.equal(api.matchChungoneRows([chungoneNameRow(candidate,order.code)],{...order,name:request}).item,undefined,request+' / '+candidate);
});
test('청원 생략된 함량은 코드·요청 규격 후보 2개이면 보류, 다른 규격 행은 단일 후보 계산에서 제외',()=>{
 const api=wholesaleMatcher();api.inside('visible=()=>true');
 const order={name:'검증DS장용캡슐',code:'123456789',pack:'300C',quantity:1};
 const first=chungoneNameRow('검증디에스장용캅셀250MG 300C',order.code),second=chungoneNameRow('검증디에스장용캅셀500MG 300C',order.code);
 assert.equal(api.matchChungoneRows([first,second],order).item,undefined);
 assert.equal(api.matchChungoneRows([first,second],{...order,manualMapping:{vendorName:'검증디에스장용캅셀250MG 300C',vendorPack:'300C'}}).item,undefined);
 assert.equal(api.matchChungoneRows([first,chungoneNameRow('검증디에스장용캅셀500MG 100C',order.code)],order).item.row,first);
 assert.equal(api.matchChungoneRows([first],{...order,code:''}).item,undefined);
});
test('청원 함량 생략은 일반 단위 mg/g/mcg/IU와 양방향 캡슐 음차에서만 비교 키로 처리',()=>{
 const api=wholesaleMatcher();api.inside('visible=()=>true');
 for(const dose of ['250MG','0.25g','250mcg','100IU']){
  const order={name:'검증디에스장용캅셀',code:'123456789',pack:'300C',quantity:1};
  assert.ok(api.matchChungoneRows([chungoneNameRow('검증DS장용캡슐'+dose+' 300C',order.code)],order).item,dose);
 }
});


test('청원 검증된 검색 행 원문을 코드 없는 장바구니에 연결: 캅셀·추가 함량의 실제 수량 증가만 완료',()=>{
 const api=wholesaleMatcher();
 api.inside(`globalThis.selected={name:'검증디에스장용캅셀250MG 300C',code:'123456789',pack:'300C'};chungoneRows=()=>[];matchChungoneRows=()=>({item:selected});`);
 const order={name:'검증DS장용캡슐',code:'123456789',pack:'300C',quantity:1,selectionVerified:true};
 for(const [patch,expected] of [[{},true],[{pack:'100C'},false],[{name:'다른디에스장용캅셀250MG'},false],[{code:'123456788'},false]]){
  api.context.row={name:'검증디에스장용캅셀250MG',code:'',pack:'300C',quantity:1,...patch};api.context.order=order;
  const after=api.inside(`bindCartCatalogIdentity({rows:[row]},order,'chungone')`);
  assert.equal(matcher.confirmsCartSnapshotAdd({rows:[]},after,order),expected);
  assert.equal(matcher.confirmsCartSnapshotAdd(after,after,order),false);
  if(expected)assert.equal(after.rows[0].identitySource,'catalog-code-pack');
 }
 api.inside(`selected.code='123456788'`);assert.equal(api.inside(`bindCartCatalogIdentity({rows:[{name:'검증디에스장용캅셀250MG',code:'',pack:'300C',quantity:1}]},order,'chungone').rows[0].code`),'');
});


test('명시한 개별 거래처 정책은 비급여도 지정 경로 유지, 구버전/미승인 표시는 기존 4곳 비교 유지',()=>{
 const bg=backgroundMatcher();bg.context.raw={name:'검증정',code:'123456789',pack:'8T',quantity:1,supplier:'지오팜',insurancePrice:null};
 assert.equal(bg.evaluate('safeOrder(raw).commonComparison'),true);
 assert.equal(bg.evaluate("safeOrder({...raw,supplierRulePolicy:'individual',fixedSupplier:true,manualSupplierSelection:true}).commonComparison"),false);
 assert.equal(bg.evaluate("safeOrder({...raw,supplierRulePolicy:'individual',fixedSupplier:false,manualSupplierSelection:true}).commonComparison"),true);
 assert.equal(bg.evaluate("safeOrder({...raw,supplier:'알수없는곳',supplierRulePolicy:'individual',fixedSupplier:true,manualSupplierSelection:true}).commonComparison"),true);
 assert.equal(bg.evaluate("safeOrder({...raw,supplierRulePolicy:'compare',fixedSupplier:true,manualSupplierSelection:true}).commonComparison"),true);
});


test('지오팜 비보험 상세: 8T/전문-비보험 오남용은 8T, 자체 제품코드는 보험코드와 분리 검증',async()=>{
 const api=geoComparisonFixture();api.inside(`order={...order,name:'검증정 100mg',code:'123456789',pack:'8T',catalogPolicy:1,preferredContainer:'ptp',manufacturer:'검증제약'};cells[1].innerText='검증제약';cells[2].innerText='검증정100mg(PTP) 8T 검증제약';cells[3].innerText='8T';radio.value='049669';fields={name:'검증정100mg(PTP) 8T 검증제약',productCode:'049669',pack:'8T / 전문-비보험    오남용',price:'30000',stock:'27'};matched=matchGeopharmRows([row],order);item=matched.item;`);
 assert.ok(api.inside('item'));assert.equal(api.inside('item.code'),'');assert.equal(api.inside('item.sourceProductCode'),'049669');
 const detail=await api.readGeoComparisonDetail(api.inside('item'),api.inside('order'),3000);
 assert.equal(detail.snapshot.pack,'8T');assert.equal(detail.snapshot.price,30000);assert.equal(detail.snapshot.stock,27);
 assert.equal(matcher.comparison.geoIdentity(detail.selection,api.inside('order')),true);
 assert.equal(matcher.comparison.geoIdentity({...detail.selection,geo:{...detail.selection.geo,productCode:'049670'}},api.inside('order')),false);
 for(const raw of ['100T / 전문-비보험 오남용','8T/B','3ML/1KIT','8T / 전문-비보험 100T'])assert.notEqual(matcher.comparison.geoDetailPack(raw),'8T',raw);
});
test('티제이팜 코드 0건→이름 전환: 이전 빈 응답이 실제 진행 요청을 가리지 않고 입력·전후 상태를 기록',async()=>{
 const api=tjpFixture();api.inside(`globalThis.started=Date.now();globalThis.clickTimes=[];probeState={...probeState,response:{xhrId:1,status:200,complete:true,kind:'array',rows:0}};
 readTjpProbe=async()=>({...probeState,jqueryActive:clicks===0&&Date.now()-started<1500?1:0});
 button.click=()=>{clicks++;clickTimes.push(Date.now()-started);probeState={...probeState,responseSequence:clicks,response:{xhrId:clicks+1,status:200,complete:true,kind:'array',rows:clicks===1?0:1}};currentRows=clicks===1?[]:[{innerText:'검증정 8T',querySelectorAll:()=>Array(8).fill({}),querySelector:()=>null}];};`);
 const order={id:'switch',name:'검증정 100mg',code:'123456789',pack:'8T',commonComparison:true};
 assert.equal((await api.searchTjpProducts(order.code,order)).empty,true);
 assert.equal((await api.searchTjpProducts('검증정',order)).rows.length,1);
 assert.ok(api.inside('clickTimes[0]')>=1500);assert.equal(api.inside('clicks'),2);
 assert.equal(order.tjpSearchTransitions.length,2);assert.equal(order.tjpSearchTransitions[0].inputTerm,order.code);assert.equal(order.tjpSearchTransitions[1].inputTerm,'검증정');assert.equal(order.tjpSearchTransitions[1].after.response.rows,1);
 const stuck=tjpFixture();stuck.inside(`probeState={...probeState,jqueryActive:1,response:{xhrId:1,status:200,complete:true,kind:'array',rows:0}};`);
 await assert.rejects(stuck.searchTjpProducts('검증정',{name:'검증정',pack:'8T'}),/재검색 차단/);assert.equal(stuck.inside('clicks'),0);
});


test('백제 상품 행 선택은 검증된 상품 표로 한정하고 상세/메타표 행을 제외',()=>{
 const api=wholesaleMatcher();api.inside(`visible=()=>true;globalThis.productTable={};globalThis.metaTable={};globalThis.makeRow=table=>({innerText:'검증정 8T',matches:()=>false,querySelector:()=>null,querySelectorAll:()=>Array(3).fill({}),closest:selector=>selector==='table,[role="grid"]'?table:null});globalThis.actual=makeRow(productTable),meta=makeRow(metaTable);globalThis.doc={querySelectorAll:selector=>selector==='tr,[role="row"]'?[actual,meta]:[]};baekjeActiveDocument=doc;baekjeSearchTable=()=>({table:productTable});`);
 assert.equal(api.inside('baekjeRows().length'),1);assert.equal(api.inside('baekjeRows()[0]===actual'),true);
});


test('티제이팜 검색 표 재생성 후 MAIN 요청 감시를 현재 표로 연결하고 이전 표 이벤트는 제외',async()=>{
 const bg=backgroundMatcher();bg.evaluate(`globalThis.handlers={};globalThis.liveTable={};globalThis.document={readyState:'complete',querySelector:()=>liveTable};globalThis.settings={nTable:liveTable,bDrawing:false,bInitialised:true,_bInitComplete:true,jqXHR:{readyState:4}};function jq(){return{on:(event,handler)=>{handlers[event]=handler;},off:()=>{}};}jq.active=0;jq.fn={on(){},dataTable:{settings:[settings]}};globalThis.window={jQuery:jq};chrome.scripting={executeScript:async({func,args=[]})=>[{result:func(...args)}]};`);
 const sender={tab:{id:7,url:'https://www.tjp.co.kr/Order/'}};await bg.readTjpSearchState(sender);
 bg.evaluate(`globalThis.oldSettings={...settings};liveTable={};settings.nTable=liveTable;`);await bg.readTjpSearchState(sender);
 bg.evaluate(`handlers['xhr.dt.cloverOrderSearchProbe']({},oldSettings,[],{readyState:4,status:200});`);assert.equal((await bg.readTjpSearchState(sender)).responseSequence,0);
 bg.evaluate(`handlers['xhr.dt.cloverOrderSearchProbe']({},settings,[],{readyState:4,status:200});handlers['draw.dt.cloverOrderSearchProbe']({},settings);`);
 const result=await bg.readTjpSearchState(sender);assert.equal(result.responseSequence,1);assert.equal(result.drawSequence,1);assert.equal(result.response.rows,0);
});


test('지오팜 MAIN 요청 시퀀스는 검색어별 응답을 추적하고 늦은 이전 응답을 거부',async()=>{
 const bg=backgroundMatcher();bg.context.URLSearchParams=URLSearchParams;
 bg.evaluate(`globalThis.resolvers=[];globalThis.document={addEventListener(){},querySelector:()=>null};globalThis.location={href:'https://orderpharm.geo-pharm.com/order'};globalThis.window={fetch:()=>new Promise(resolve=>resolvers.push(resolve))};chrome.scripting={executeScript:async({func,args=[]})=>[{result:func(...args)}]};`);
 const sender={tab:{id:7,url:'https://orderpharm.geo-pharm.com/order'}};
 await bg.readGeoSearchState(sender,{beginSearch:true,searchTerm:'old'});bg.evaluate(`void window.fetch('/search?q=old')`);
 const current=await bg.readGeoSearchState(sender,{beginSearch:true,searchTerm:'new'});bg.evaluate(`void window.fetch('/search?q=new')`);
 bg.evaluate(`resolvers[1]({status:200})`);await Promise.resolve();let state=await bg.readGeoSearchState(sender,{token:current.token});assert.equal(state.completed,true);assert.equal(state.active,1);
 bg.evaluate(`resolvers[0]({status:200})`);await Promise.resolve();state=await bg.readGeoSearchState(sender,{token:current.token});assert.equal(state.active,0);assert.equal(state.foreignAfter,true);assert.ok(state.requestId>=2);
});
test('지오팜 stale: 로딩/본문 변화 또는 이전 응답으로는 현재 검색어 결과를 채택하지 않음',async()=>{
 const oldRow={innerText:'직전 품목 60T'},makeDoc=row=>({readyState:'complete',documentElement:{},body:{innerText:row.innerText},querySelector:()=>null,querySelectorAll:()=>[row]});
 const oldDoc=makeDoc(oldRow),frame={id:'item_list_iframe',contentDocument:oldDoc},doc={querySelector:selector=>selector==='#item_list_iframe'?frame:null};
 const api=wholesaleMatcher({...fastClock(),document:doc});
 api.inside(`chrome.runtime.sendMessage=async()=>({ok:true,token:'t',completed:true,status:200,active:0,foreignAfter:false});`);
 await assert.rejects(api.waitForGeoList(frame,oldDoc,oldRow.innerText+'|',()=>true,1200,{probe:{token:'t'},beforeRows:[oldRow]}),/이전 행.*시간초과/);
 frame.contentDocument=makeDoc({innerText:'새 품목 8T'});
 api.inside(`chrome.runtime.sendMessage=async()=>({ok:true,token:'t',completed:false,status:0,active:1});`);
 await assert.rejects(api.waitForGeoList(frame,oldDoc,oldRow.innerText+'|',()=>true,1200,{probe:{token:'t'}}),/응답 미확인/);
 api.inside(`chrome.runtime.sendMessage=async()=>({ok:true,token:'t',completed:true,status:200,active:0,foreignAfter:false});`);
 const result=await api.waitForGeoList(frame,oldDoc,oldRow.innerText+'|',()=>false,3000,{probe:{token:'t'}});assert.equal(result.rows[0].innerText,'새 품목 8T');
});
test('티제이팜 새 null/빈 draw도 jqueryActive가 남으면 반환·이름 재검색하지 않고 완료까지 대기',async()=>{
 const api=tjpFixture();api.inside(`globalThis.start=Date.now();probeState={...probeState,responseSequence:5,drawSequence:5,response:{xhrId:5,status:200,complete:true,kind:'null'}};readTjpProbe=async()=>({...probeState,jqueryActive:Date.now()-start<1800?1:0});`);
 const result=await api.waitForTjpSearch('old',{},6000,{beforeProbe:{responseSequence:4,response:{xhrId:4}}});
 assert.equal(result.emptyResponseConfirmed,true);assert.ok(api.inside('Date.now()-start')>=1800);assert.equal(api.inside('clicks'),0);
 const stuck=tjpFixture();stuck.inside(`probeState={...probeState,jqueryActive:1,responseSequence:5,response:{xhrId:5,status:200,complete:true,kind:'null'}};`);
 await assert.rejects(stuck.waitForTjpSearch('old',{},6000,{beforeProbe:{responseSequence:4}}),/타임아웃/);assert.equal(stuck.inside('clicks'),0);
});
test('백제 비교 응답은 60초 이내 query_timeout 반환, 채널 종료도 명확한 실패로 변환',async()=>{
 for(const mode of ['hung','channel']){
  const bg=backgroundMatcher(fastClock());bg.context.mode=mode;
  bg.evaluate(`chrome.tabs.sendMessage=()=>mode==='hung'?new Promise(()=>{}):Promise.reject(new Error('The message port closed before a response was received.'));`);
  const result=await bg.sendWholesaleMessage(7,{type:'RUN_VENDOR_QUEUE',adapter:'baikje',supplier:'백제약품',quoteOnly:true,orders:[{id:'x',commonComparison:true}]});
  assert.equal(result.ok,true);assert.equal(result.quotes.length,0);assert.equal(result.comparisonChecks[0].kind,'query_timeout');assert.match(result.comparisonChecks[0].reason,/60초/);
 }
});
test('청원 기존 장바구니 품목은 checkpoint 후 Enter/재담기 없이 manual_review',async()=>{
 const api=wholesaleMatcher({MutationObserver:class{observe(){}disconnect(){}}});
 api.inside(`report=async(m,o,status,text)=>{globalThis.outcome={status,text};return true;};searchOrderRows=async()=>({term:'123456789',result:{rows:[{}]},matched:{item:{row:{click(){}},name:'검증디에스장용캅셀250MG',code:'123456789',pack:'300C'}}});
 query=()=>({});rightSectionSignature=()=>'';waitForChungoneOrderCount=async()=>({dispatchEvent(){throw Error('must not press Enter')}});setField=()=>{};
 chungoneOrderSnapshot=()=>({rows:[{name:'검증디에스장용캅셀250MG',code:'123456789',pack:'300C',quantity:1}]});chrome.runtime.sendMessage=async m=>{globalThis.checkpoint=m;return {ok:true};};`);
 await api.runChungoneQueue({jobId:'j',groupId:'g',orders:[{id:'x',name:'검증DS장용캡슐',code:'123456789',pack:'300C',quantity:1}]});
 assert.equal(api.inside('outcome.status'),'manual_review');assert.match(api.inside('outcome.text'),/이미 청원 장바구니에 있음/);assert.equal(api.inside('checkpoint.selection.code'),'123456789');assert.equal(api.inside('checkpoint.snapshot.rows[0].quantity'),1);
});
test('청원 중복 차단은 같은 코드라도 다른 규격 100C에는 적용하지 않음',()=>{
 const api=wholesaleMatcher();api.inside(`globalThis.row={code:'123456789',pack:'100C',quantity:1};globalThis.order={code:'123456789',pack:'300C',selectionVerified:true};`);
 assert.equal(api.inside('Number(row.quantity)>0&&Matcher.comparison.pack(row.pack)===Matcher.comparison.pack(order.pack)&&Matcher.comparison.rowIdentity(row,order)'),false);
});
test('청원 inspection: 검색 표가 바뀌어도 저장한 코드·규격 검증 이름 연결, 수량 불변/다른 규격은 완료 거부',()=>{
 const api=wholesaleMatcher();api.inside(`chungoneRows=()=>[];matchChungoneRows=()=>({});globalThis.order={name:'검증DS장용캡슐',code:'123456789',pack:'300C',quantity:1,selectionVerified:true,cartCatalogSelection:{name:'검증디에스장용캅셀250MG',code:'123456789',pack:'300C'}};globalThis.row={name:'검증디에스장용캅셀250MG',code:'',pack:'300C',quantity:1};`);
 const result=api.inside(`bindCartCatalogIdentity({rows:[row]},order,'chungone')`),order=api.inside('order');
 assert.equal(result.rows[0].code,'123456789');assert.equal(matcher.confirmsCartSnapshotAdd({rows:[]},result,order),true);assert.equal(matcher.confirmsCartSnapshotAdd(result,result,order),false);
 api.inside(`row.pack='100C'`);assert.equal(matcher.confirmsCartSnapshotAdd({rows:[]},api.inside(`bindCartCatalogIdentity({rows:[row]},order,'chungone')`),order),false);
});

test('청원 background inspection은 검증 검색 행을 content에 전달하고 baseline 대비 증가만 완료',async()=>{
 for(const unchanged of [false,true]){
  const bg=backgroundMatcher();await bg.evaluate(`(async()=>{const s=await readState(),g=s.jobs[0].groups[0];g.supplier='청원양행';g.orders=[{id:'item',name:'검증DS장용캡슐',code:'123456789',pack:'300C',quantity:1,status:'manual_review',cartCheckpoint:{tabId:7,catalogSelection:{name:'검증디에스장용캅셀250MG',code:'123456789',pack:'300C'},order:{name:'검증DS장용캡슐',aliases:['검증디에스장용캅셀250MG'],code:'123456789',pack:'300C',quantity:1,selectionVerified:true},snapshot:{rows:${unchanged?"[{name:'검증디에스장용캅셀250MG',code:'123456789',pack:'300C',quantity:1}]":"[]"}}}}];await writeState(s);})()`);
  bg.evaluate(`chrome.runtime.getManifest=()=>({version:'test'});chrome.tabs.get=async()=>({id:7,status:'complete',url:'https://p.chungone.co.kr/order/order_list.asp'});injectWholesaleScripts=async()=>{};globalThis.calls=[];chrome.tabs.sendMessage=async(id,m)=>{calls.push(m);return m.type==='PING'?{ok:true,version:'test'}:{ok:true,cartRead:{rootFound:true},snapshot:{rows:[{name:m.order.cartCatalogSelection.name,code:m.order.cartCatalogSelection.code,pack:'300C',quantity:1}]}};};`);
  const result=await bg.inspectOrderDiagnostic({jobId:'job',order:{id:'item',supplier:'청원양행',name:'검증DS장용캡슐',code:'123456789',pack:'300C',quantity:1}},{tab:{url:'https://cloverfoxcat-glitch.github.io/cloverorder/'}});
  assert.equal(result.checks.matchedRowCount,1);assert.equal(result.checks.quantityDeltaMatches,!unchanged);assert.equal(!!result.receipt?.cartConfirmed,!unchanged);assert.equal(bg.evaluate("calls.some(m=>m.type==='RUN_VENDOR_QUEUE')"),false);
 }
});

test('TJP 현재 검색 완료+draw 후 비검색 요청 하나가 남아도 결과·다음 검색 준비로 진행, 민감 쿼리 제외',async()=>{
 const bg=backgroundMatcher();bg.context.URLSearchParams=URLSearchParams;
 bg.evaluate(`globalThis.handlers={};globalThis.table={};globalThis.document={readyState:'complete',querySelector:()=>table};globalThis.settings={nTable:table,bDrawing:false,bInitialised:true,_bInitComplete:true,jqXHR:{readyState:4}};globalThis.location={href:'https://tjp.co.kr/Order/'};function jq(){return{on:(name,handler)=>handlers[name]=handler,off(){}}}jq.active=0;jq.fn={on(){},dataTable:{settings:[settings]}};globalThis.window={jQuery:jq};chrome.scripting={executeScript:async({func,args=[]})=>[{result:func(...args)}]};`);
 const sender={tab:{id:7,url:'https://tjp.co.kr/Order/'}};await bg.readTjpSearchState(sender,{beginSearch:true,searchTerm:'123456789'});
 bg.evaluate(`globalThis.other={readyState:2,status:0};handlers['ajaxSend.cloverOrderSearchProbe']({},other,{url:'/status/heartbeat?token=PRIVATE_TOKEN',data:{ping:1}});globalThis.search={readyState:2,status:0};settings.jqXHR=search;handlers['ajaxSend.cloverOrderSearchProbe']({},search,{url:'/Order/search?secret=PRIVATE_SECRET',data:{keyword:'123456789'}});search.readyState=4;search.status=200;search.responseJSON=null;handlers['xhr.dt.cloverOrderSearchProbe']({},settings,null,search);handlers['draw.dt.cloverOrderSearchProbe']({},settings);handlers['ajaxComplete.cloverOrderSearchProbe']({},search);window.jQuery.active=1;`);
 const state=await bg.readTjpSearchState(sender);assert.equal(state.searchSettled,true);assert.equal(state.jqueryActive,1);assert.equal(state.activeSearchRequests,0);assert.equal(state.pendingRequests[0].path,'/status/heartbeat');assert.equal(state.pendingRequests[0].role,'non_search');assert.equal(JSON.stringify(state).includes('PRIVATE'),false);
 const api=tjpFixture();api.context.verified=state;api.inside('probeState=verified;');
 assert.equal((await api.waitForTjpSearch('old',{},2000,{beforeProbe:{responseSequence:0}})).emptyResponseConfirmed,true);
 await api.waitForTjpOverlayClear(2000);
 api.inside('probeState={...probeState,searchSettled:false,activeSearchRequests:1,searchPending:true};');await assert.rejects(api.waitForTjpSearch('old',{},1000,{beforeProbe:{responseSequence:0}}),/타임아웃/);
});
test('TJP object 응답은 값 없는 키/배열 구조로 진단하고 알 수 없는 객체를 빈 배열로 꾸미지 않음',async()=>{
 const bg=backgroundMatcher();bg.evaluate(`globalThis.handlers={};globalThis.table={};globalThis.document={readyState:'complete',querySelector:()=>table};globalThis.settings={nTable:table,bDrawing:false,bInitialised:true,_bInitComplete:true,jqXHR:{readyState:4,status:200,responseJSON:{result:{secret:'PRIVATE'},items:[{name:'PRIVATE_NAME'}],authToken:'PRIVATE_TOKEN'}}};function jq(){return{on:(n,h)=>handlers[n]=h,off(){}}}jq.active=0;jq.fn={on(){},dataTable:{settings:[settings]}};globalThis.window={jQuery:jq};chrome.scripting={executeScript:async({func,args=[]})=>[{result:func(...args)}]};`);
 const p=await bg.readTjpSearchState({tab:{id:7,url:'https://tjp.co.kr/Order/'}});assert.equal(p.response.kind,'object');assert.equal(p.response.rows,null);assert.ok(p.response.shape.keys.includes('items'));assert.equal(p.response.shape.collections[0].rows,1);assert.equal(JSON.stringify(p).includes('PRIVATE'),false);
});
test('백제 query_timeout 진단은 매칭 전에도 시도·원시 행·구조·로딩·결과·경로/프레임을 포함',()=>{
 const api=wholesaleMatcher({URL,...fastClock()});api.inside(`globalThis.cell={className:'unit',getAttribute:()=>null};globalThis.raw={tagName:'TR',className:'q-skeleton',querySelectorAll:()=>[cell]};globalThis.root={innerText:'결과 조회중',querySelectorAll:()=>[raw]};document.readyState='complete';document.URL='https://ibjp.co.kr/dist/comOrd?token=PRIVATE';document.querySelectorAll=s=>s==='iframe,frame'?[{}]:s==='#loading-icon'?[{shown:true}]:[];visible=n=>!!n?.shown;baekjeDocuments=()=>[document];baekjeSearchTable=()=>({table:{querySelector:()=>root}});baekjeRows=()=>[];baekjeTableHasNoResults=()=>false;globalThis.order={id:'q',baekjeAttempts:[{term:'검증정',startedAt:Date.now()-2000,phase:'검색 결과 대기'}]};globalThis.msg={adapter:'baikje',supplier:'백제약품'};saveComparisonCheck(msg,order,{status:'failed',kind:'query_timeout',reason:'조회 상한 시간초과'});`);
 const result=api.inside('msg.comparisonChecks[0]');assert.equal(result.attempts.length,1);assert.equal(result.rawRowCount,1);assert.equal(result.structure.length,1);assert.equal(result.screen.path,'/dist/comOrd');assert.equal(result.screen.frameCount,1);assert.equal(result.screen.loadingElements.find(e=>e.selector==='#loading-icon').visible,true);assert.ok(result.screen.resultTextLength>0);assert.equal(JSON.stringify(result).includes('PRIVATE'),false);
});
test('백제 정상 빈 결과의 placeholder는 상품 로딩 실패로 오판하지 않음',async()=>{
 const api=wholesaleMatcher(fastClock());api.inside(`globalThis.doc={};globalThis.placeholder={innerText:'',className:'loading-placeholder'};visible=()=>true;vendorPageLoading=()=>false;baekjeSearchTable=()=>({table:{ownerDocument:doc}});baekjeSignature=()=> 'fresh-empty';baekjeRows=()=>[placeholder];baekjeTableHasNoResults=()=>true;`);
 const result=await api.waitForBaekjeResults('old',{commonComparison:true},2000,{didMutate:()=>true});assert.equal(result.empty,true);assert.equal(result.rows.length,0);
});

test('백제 q-tr no-date 빈 결과는 이전과 동일한 서명·문서여도 즉시 종료하고 이름 fallback 진행',async()=>{
 const api=wholesaleMatcher(fastClock());api.inside(`globalThis.doc={readyState:'complete'};globalThis.emptyRow={className:'q-tr no-date',innerText:'검색된 결과가 없습니다.'};visible=()=>true;baekjeSearchTable=()=>({table:{ownerDocument:doc}});baekjeRows=()=>[];baekjeSignature=()=> 'unchanged-empty';baekjeTableHasNoResults=()=>true;baekjeSearchLoading=()=>false;globalThis.terms=[];globalThis.order={id:'empty',name:'검증정',code:'123456789',pack:'30T',supplier:'백제약품'};`);
 const start=api.inside('Date.now()');const empty=await api.waitForBaekjeResults('unchanged-empty',api.inside('order'),30000,{previousDocument:api.inside('doc'),didMutate:()=>false});assert.equal(empty.empty,true);assert.ok(api.inside('Date.now()')-start<500);
 api.inside(`globalThis.search=async term=>{terms.push(term);return terms.length===1?await waitForBaekjeResults('unchanged-empty',order,30000,{previousDocument:doc}):{rows:[{name:'검증정',code:'123456789',pack:'30T'}]};}`);
 const result=await api.searchOrderRows(api.inside('order'),api.inside('search'),rows=>({item:rows[0]}),{exactTerms:true,terms:['123456789','검증정']});assert.equal(result.term,'검증정');assert.deepEqual(Array.from(api.inside('terms')),['123456789','검증정']);
});
test('TJP 추적 밖 새 XHR 완료+draw 증가이면 responseSequence 불변·unattributedActive1에서도 0건 완료',async()=>{
 const api=tjpFixture();api.inside(`probeState={...probeState,jqueryActive:1,activeSearchRequests:0,pendingRequests:[],unattributedActive:1,searchSettled:false,drawSequence:5,responseSequence:4,response:{xhrId:3,status:200,complete:true,kind:'null'}};readTjpProbe=async()=>tjpApplyDrawProof(probeState);`);
 const result=await api.waitForTjpSearch('old',{},30000,{beforeProbe:{drawSequence:4,responseSequence:4,response:{xhrId:2}}});assert.equal(result.emptyResponseConfirmed,true);assert.equal(result.searchSettled,true);assert.equal(result.completionSource,'fresh_xhr_draw');await api.waitForTjpOverlayClear(2000);
 for(const patch of [{activeSearchRequests:1},{searchPending:true},{tableRequestPending:true},{drawSequence:4},{response:{xhrId:2,status:200,complete:true,kind:'null'}},{response:{xhrId:3,status:500,complete:true,kind:'null'}}]){
  api.context.patch=patch;assert.equal(api.inside(`tjpNewXhrDrawComplete({...probeState,...patch},{drawSequence:4,responseSequence:4,response:{xhrId:2}})`),false);
 }
});
test('TJP ResultSet 직·하위 배열/JSON 문자열/빈 값 구조는 검출하되 Message·실제 행 값은 진단에서 제외',async()=>{
 for(const [value,kind,rows] of [[[],'array',0],[{Table:[]},'array',0],[{Table:[{name:'PRIVATE_DRUG'}]},'array',1],[JSON.stringify({Table:[]}),'array',0],[null,'null',null],[{A:[],B:[]},'object',null]]){
  const bg=backgroundMatcher();bg.context.result=value;
  bg.evaluate(`globalThis.handlers={};globalThis.table={};globalThis.document={readyState:'complete',querySelector:()=>table};globalThis.settings={nTable:table,bDrawing:false,bInitialised:true,_bInitComplete:true,jqXHR:{readyState:4,status:200,responseJSON:{StatusCode:200,Message:'PRIVATE_MESSAGE',ResultSet:result}}};function jq(){return{on:(n,h)=>handlers[n]=h,off(){}}}jq.active=0;jq.fn={on(){},dataTable:{settings:[settings]}};globalThis.window={jQuery:jq};chrome.scripting={executeScript:async({func,args=[]})=>[{result:func(...args)}]};`);
  const r=(await bg.readTjpSearchState({tab:{id:7,url:'https://tjp.co.kr/Order/'}})).response;assert.equal(r.kind,kind);assert.equal(r.rows,rows);assert.equal(r.shape.StatusCode.type,'number');assert.ok(r.shape.keys.includes('ResultSet'));assert.ok(r.shape.ResultSet);assert.equal(JSON.stringify(r).includes('PRIVATE'),false);
 }
});

async function main(){
  let failed=0;
  for(const {name,run} of tests){try{await run();process.stdout.write(`✓ ${name}\n`);}catch(error){failed++;process.stderr.write(`✗ ${name}\n${error.stack}\n`);}}
  process.stdout.write(`${tests.length-failed}/${tests.length} matcher regression cases passed\n`);
  if(failed)process.exitCode=1;
}
main().catch(error=>{process.stderr.write(`${error.stack}\n`);process.exitCode=1;});
