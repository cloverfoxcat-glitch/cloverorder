'use strict';
// All HTTP(S) traffic is fulfilled or blocked. Never use an existing browser profile.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const repo = path.resolve(__dirname, '../..');
const artifactDir = process.env.CLOVER_TEST_OUTPUT || path.join(repo, '.test-artifacts');
fs.mkdirSync(artifactDir, { recursive: true });
const profile = fs.mkdtempSync(path.join(artifactDir, 'profile-'));
const newOffline = process.env.CLOVER_TEST_TABS_MODE === 'new-offline';
const precreatedOnly = process.env.CLOVER_TEST_SCOPE === 'precreated';
const appURL = 'https://cloverfoxcat-glitch.github.io/cloverorder/';
const catalogue = [
  ['b-old','실로탄정 100mg','657805060','100T',1,'백제약품',10,'old'],
  ['c-old','로수젯정 10/10mg','700000000','30T',3,'청원양행',10,'old'],
  ['b-ok','검증정A 10mg','700000001','100T',1,'백제약품',10,'ok'],
  ['b-zero','유니토파정 100mg','700000002','300T',1,'백제약품',0,'zero'],
  ['t-zero','란투스주 솔로스타','652000581','5S',1,'티제이팜',0,'zero'],
  ['t-ok','검증정B 10mg','700000003','30T',1,'티제이팜',10,'ok'],
  ['t-uncertain','검증정C 10mg','700000004','30T',1,'티제이팜',10,'uncertain'],
  ['c-ok','검증캡슐A 1mg','700000005','30C',2,'청원양행',10,'ok'],
  ['c-uncertain','검증캡슐B 1mg','700000006','30C',1,'청원양행',10,'uncertain'],
].map(([id,name,code,pack,quantity,supplier,stock,behavior])=>({id,name,code,pack,quantity,supplier,stock,behavior}));

function fixtureHTML(supplier) {
  return '<!doctype html><meta charset="utf-8"><body>' +
    (supplier==='티제이팜'
      ? '<input name="radio_view" value="1" type="radio" checked><div id="search_div_1"><input id="search_name_1" placeholder="상품명/보험코드 입력"><input id="search_name_2" placeholder="제약사명 입력"><button type="button" id="search">검색</button></div><div id="overlay_1">조회중</div><table id="table_id_1"><thead><tr><th>제약사</th><th>상품명</th><th>규격</th><th>특성</th><th>보험코드</th><th>단가</th><th>분당재고</th><th>평택재고</th></tr></thead><tbody id="results"></tbody></table><input id="ItemName"><input id="setPqty" value="1"><button id="btnBasketSave">장바구니 담기</button><table id="table_id_2"><thead><tr><th>보험코드</th><th>상품명</th><th>규격</th><th>수량</th></tr></thead><tbody id="cart"></tbody></table>'
      : supplier==='백제약품'
        ? '<input id="searchInput" placeholder="품목명/보험코드"><button id="search">검색</button><table id="products"><thead><tr><th>보험코드</th><th>품목명</th><th>규격</th><th>재고</th><th>수량</th><th>담기</th></tr></thead><tbody id="results"></tbody></table><div id="cartPanel"><table><thead><tr><th>보험코드</th><th>상품명</th><th>규격</th><th>수량</th></tr></thead><tbody id="cart"></tbody></table></div>'
        : '<div id="loading-icon" style="display:none"></div><form id="search_form" onsubmit="return false"><input id="s_c11_med_nm"><input id="s_w11_mk_ven_nm"><input id="s_w11_med_cd" type="hidden"><button id="search" class="search-button" type="button">검색</button></form><form id="goods_form"><table><thead><tr><th>제약사</th><th>상품명/규격</th><th>기준가코드</th><th>%</th></tr></thead><tbody id="results"></tbody></table></form><div id="right-section"></div><form id="old_list_form"><h3>주문내역</h3><table><thead><tr><th>삭제</th><th>상품명/규격</th><th>수량</th><th>단가</th></tr></thead><tbody id="cart"></tbody></table></form>') +
    '<button id="final-order">최종 주문등록</button><script>(' + fixtureRuntime.toString() + ')(' + JSON.stringify(supplier) + ',' + JSON.stringify(catalogue.filter(item=>item.supplier===supplier)) + ')</script>';
}
function fixtureRuntime(supplier, items) {
  const realNow=Date.now.bind(Date),start=realNow(),later=setTimeout.bind(window);
  Date.now=()=>start+(realNow()-start)*15;
  window.setTimeout=(fn,delay,...args)=>later(fn,Math.max(1,delay/15),...args);
  window.counts=JSON.parse(sessionStorage.getItem('fixture-counts')||'{}');
  window.cartState=JSON.parse(sessionStorage.getItem('fixture-cart')||'null')||Object.fromEntries(items.filter(item=>['old','uncertain'].includes(item.behavior)||['b-ok','t-ok'].includes(item.id)).map(item=>[item.id,item.behavior==='ok'?2:item.quantity]));
  window.finalClicks=0;
  document.querySelector('#final-order').onclick=()=>{finalClicks++;};
  const save=()=>{sessionStorage.setItem('fixture-counts',JSON.stringify(counts));sessionStorage.setItem('fixture-cart',JSON.stringify(cartState));};
  const cart=document.querySelector('#cart');
  function renderCart(){
    cart.innerHTML=items.filter(item=>cartState[item.id]).map(item=>supplier==='청원양행'
      ? `<tr><td>×</td><td>${item.name.replace(/\s+/g,'').toUpperCase()} ${item.pack}</td><td><input value="${cartState[item.id]}"></td><td>1000</td></tr>`
      : `<tr data-code="${item.code}" data-pack="${item.pack}"><td>${item.code}</td><td>${item.name}</td><td>${item.pack}</td><td><input name="cart_qty" value="${cartState[item.id]}"></td></tr>`).join('');
  }
  renderCart();
  function add(item,quantity){
    counts[item.id]=(counts[item.id]||0)+1;save();
    setTimeout(()=>{
      if(item.behavior==='ok')cartState[item.id]=(cartState[item.id]||0)+Number(quantity);
      renderCart();save();
      window.postMessage({source:'cloverorder-dialog-bridge',type:'dialog',kind:'alert',at:Date.now(),message:'장바구니에 반영했습니다.'},location.origin);
    },100);
  }
  let selected=null;
  if(supplier==='티제이팜'){
    const handlers={};function jq(){return {on:(event,handler)=>{handlers[event]=handler;},off(){}};}
    jq.active=0;jq.fn={on(){},dataTable:{settings:[{nTable:document.querySelector('#table_id_1'),bDrawing:false,bInitialised:true,_bInitComplete:true,jqXHR:{readyState:4}}]}};window.jQuery=jq;
    document.querySelector('#btnBasketSave').onclick=()=>add(selected,document.querySelector('#setPqty').value);
  }
  document.querySelector('#search').onclick=()=>{
    const term=(document.querySelector(supplier==='티제이팜'?'#search_name_1':supplier==='백제약품'?'#searchInput':'#s_c11_med_nm').value||'').replace(/\s+/g,'').toLowerCase();
    const code=document.querySelector('#s_w11_med_cd')?.value;
    const found=items.filter(item=>item.code===term||item.code===code||item.name.replace(/\s+/g,'').toLowerCase().includes(term));
    document.querySelector('#results').innerHTML=found.map(item=>supplier==='티제이팜'
      ? `<tr data-id="${item.id}"><td>테스트</td><td>${item.name}</td><td>${item.id==='t-zero'?'3ml*5S':item.pack}</td><td></td><td>${item.code}</td><td>1000</td><td>${item.stock}</td><td>0</td></tr>`
      : supplier==='백제약품'
        ? `<tr data-id="${item.id}"><td class="td-code">${item.code}</td><td class="td-prd"><span class="td-prd_name">${item.name}</span></td><td class="td-unit">${item.pack}</td><td class="td-inven">${item.stock}</td><td class="td-qty"><input value="1"></td><td class="td-add"><button>담기</button></td></tr>`
        : `<tr data-id="${item.id}"><td>테스트</td><td>${item.name} ${item.pack}</td><td>${item.code}</td><td>0</td></tr>`).join('');
    if(supplier==='티제이팜')window.jQuery.fn.dataTable.settings[0].jqXHR={readyState:4,status:200,responseJSON:found.map(item=>({code:item.code,pack:item.pack}))};
    for(const row of document.querySelectorAll('#results tr')){
      const item=items.find(item=>item.id===row.dataset.id);
      if(supplier==='백제약품')row.querySelector('button').onclick=()=>add(item,row.querySelector('input').value);
      else row.onclick=()=>{
        selected=item;
        if(supplier==='티제이팜'){document.querySelector('#ItemName').value=item.name;document.querySelector('#setPqty').value='1';}
        else {document.querySelector('#right-section').innerHTML='<input id="order_cnt" value="1">';document.querySelector('#order_cnt').onkeypress=event=>{if(event.key==='Enter')add(item,event.target.value);};}
      };
    }
  };
}

(async()=>{
  let context;
  process.once('SIGINT',()=>{void context?.close().finally(()=>process.exit(130));});
  try{
    console.log('stage: launch isolated browser');
    const launchOptions={headless:true,channel:'chromium',...(process.env.CLOVER_TEST_CHROMIUM?{executablePath:process.env.CLOVER_TEST_CHROMIUM}:{}),ignoreDefaultArgs:['--disable-extensions'],args:['--no-sandbox','--proxy-server=direct://','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost',`--disable-extensions-except=${path.join(repo,'extension')}`,`--load-extension=${path.join(repo,'extension')}`]};
    context=await chromium.launchPersistentContext(profile,launchOptions);
    const fixtureRoute=route=>{
      const url=new URL(route.request().url());
      if(url.protocol==='chrome-extension:')return route.continue();
      if(url.origin==='https://cloverfoxcat-glitch.github.io'){
        const name=url.pathname.replace(/^\/cloverorder\//,'')||'index.html',file=path.join(repo,'web/dist',name);
        return fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({body:fs.readFileSync(file),contentType:{'.js':'text/javascript','.html':'text/html','.css':'text/css'}[path.extname(file)]||'application/octet-stream'}):route.fulfill({status:404,body:''});
      }
      const supplier=url.hostname==='ibjp.co.kr'?'백제약품':url.hostname==='p.chungone.co.kr'?'청원양행':url.hostname==='www.tjp.co.kr'?'티제이팜':null;
      return supplier&&!newOffline?route.fulfill({contentType:'text/html; charset=utf-8',body:fixtureHTML(supplier)}):route.abort();
    };
    await context.route('**/*',fixtureRoute);
    await context.setOffline(true);
    let worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
    console.log('stage: extension worker ready');
    const runtimeVersion=await worker.evaluate(()=>chrome.runtime.getManifest().version);
    await worker.evaluate(()=>chrome.storage.local.set({'cloverorder.extension.state.v1':{vendors:[],jobs:[]}}));
    for(const url of newOffline?[]:['https://ibjp.co.kr/dist/comOrd','https://www.tjp.co.kr/Order/','https://p.chungone.co.kr/order/order_list.asp']){
      const vendorPage=await context.newPage();await vendorPage.goto(url);
      await vendorPage.locator('#search').waitFor();
      const tabs=await worker.evaluate(()=>chrome.tabs.query({}));
      const tab=tabs.find(tab=>tab.url===url);assert.ok(tab,'fixture vendor tab must exist');
      await worker.evaluate(async id=>chrome.scripting.executeScript({target:{tabId:id},world:'ISOLATED',func:()=>{
        const now=Date.now.bind(Date),start=now(),later=setTimeout.bind(globalThis);Date.now=()=>start+(now()-start)*15;globalThis.setTimeout=(fn,delay,...args)=>later(fn,Math.max(1,delay/15),...args);
      }}),tab.id);
    }
    if(!newOffline)await worker.evaluate(()=>{chrome.tabs.create=async()=>{throw new Error('TEST GUARD: only pre-created offline fixture tabs are allowed');};});
    else await worker.evaluate(()=>{globalThis.createdFixtureTabs=[];const create=chrome.tabs.create.bind(chrome.tabs);chrome.tabs.create=async options=>{createdFixtureTabs.push(options.url);return create(options);};});
    await context.addInitScript(items=>{
      if(location.hostname!=='cloverfoxcat-glitch.github.io')return;
      if(localStorage.getItem('fixture-seeded'))return;
      const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),get=t=>parts.find(p=>p.type===t).value,today=`${get('year')}-${get('month')}-${get('day')}`;
      const orders=items.map(item=>({...item,productId:'master-'+item.id,status:item.behavior==='old'?'거래처 확인 필요':'확정',extensionMessage:item.behavior==='old'?'[과거 0.1.26] 장바구니 반영을 확인하지 못했습니다.':'',workDate:today,orderType:'manual',supplierManuallySelected:true,fixedSupplier:true,lastAddedAt:Date.now(),updatedAt:new Date().toISOString()}));
      localStorage.setItem('cloverorder.orders.cache.v1:clover',JSON.stringify(orders));
      localStorage.setItem('cloverorder.master.room.v1:clover',JSON.stringify(items.map(item=>({...item,id:'master-'+item.id,packs:[item.pack],supplierSource:'manual',manualWholesaler:true,orderType:'manual',barcodes:[],aliases:[]}))));
      localStorage.setItem('fixture-seeded','1');
    },catalogue);
    const app=await context.newPage();await app.goto(appURL);
    console.log('stage: app loaded');
    await app.waitForFunction(()=>state.extensionConnected,{timeout:15000});
    assert.equal(await app.evaluate(()=>state.extensionVersion),runtimeVersion);
    await app.evaluate(newOffline=>newOffline?sendCartOrders(state.orders.filter(order=>order.id==='b-ok')):Promise.all([sendCartOrders(readyCartOrders()),sendCartOrders(readyCartOrders())]),newOffline);
    console.log('stage: approved fixture queue submitted');
    if(newOffline){
      await app.waitForFunction(()=>!pendingCartRequest('b-ok'),null,{timeout:30000});
      const created=await worker.evaluate(()=>createdFixtureTabs);
      assert.deepEqual(created,['https://ibjp.co.kr/dist/comOrd']);
      const orders=await app.evaluate(()=>state.orders.map(order=>({id:order.id,done:!!order.cartedAt})));
      assert.equal(orders.length,9);assert.equal(orders.some(order=>order.done),false);
      const state=await worker.evaluate(()=>chrome.storage.local.get('cloverorder.extension.state.v1'));
      assert.equal(state['cloverorder.extension.state.v1'].jobs[0].groups[0].orders[0].cartConfirmed===true,false);
      fs.writeFileSync(path.join(artifactDir,'new-tab-offline-result.json'),JSON.stringify({created,orders},null,2));
      console.log('PASS new-tab OFFLINE FAILURE ONLY: real chrome.tabs.create invoked; load/receiver failure preserves all pending; no proven success. Successful new-tab loading is NOT covered.');
      return;
    }
    await app.waitForFunction(()=>state.orders.filter(order=>order.cartedAt).length===3,null,{timeout:90000});
    await app.waitForFunction(()=>!state.orders.some(order=>pendingCartRequest(order.id)),null,{timeout:90000});
    const result=await app.evaluate(()=>({orders:state.orders.map(order=>({id:order.id,pack:order.pack,quantity:order.quantity,done:!!order.cartedAt,status:order.status,error:order.extensionMessage})),count:document.querySelector('#cart-order-count').textContent}));
    assert.deepEqual(result.orders.filter(order=>order.done).map(order=>order.id).sort(),['b-ok','c-ok','t-ok']);
    assert.equal(result.orders.length,9);assert.equal(result.count,'9');
    const vendorState=[];
    for(const page of context.pages())if(['ibjp.co.kr','p.chungone.co.kr','www.tjp.co.kr'].includes(new URL(page.url()).hostname))vendorState.push(await page.evaluate(()=>({counts,finalClicks,cartState})));
    const counts=Object.assign({},...vendorState.map(item=>item.counts)),cart=Object.assign({},...vendorState.map(item=>item.cartState));
    assert.equal(cart['b-ok'],3);assert.equal(cart['t-ok'],3);assert.equal(cart['c-ok'],2);
    assert.equal(cart['b-old'],1);assert.equal(cart['c-old'],3);assert.equal(cart['t-uncertain'],1);assert.equal(cart['c-uncertain'],1);
    for(const id of ['b-ok','t-ok','t-uncertain','c-ok','c-uncertain'])assert.equal(counts[id],1,id+' must execute once');
    for(const id of ['b-old','c-old','b-zero','t-zero'])assert.equal(counts[id]||0,0,id+' must never be sent');
    assert.equal(vendorState.reduce((n,item)=>n+item.finalClicks,0),0);
    const saved=await worker.evaluate(()=>chrome.storage.local.get('cloverorder.extension.state.v1'));
    assert.equal(saved['cloverorder.extension.state.v1'].jobs.length,1,'double click must not create another job');
    assert.ok(result.orders.find(order=>order.id==='t-zero').error.includes('재고0품절'));
    fs.writeFileSync(path.join(artifactDir,'flow-result.json'),JSON.stringify({runtimeVersion,result,counts,profile},null,2));
    console.log('stage: pre-created fixture flow assertions passed; checking reload separately');
    if(precreatedOnly){
      for(const page of context.pages())if(['ibjp.co.kr','p.chungone.co.kr','www.tjp.co.kr'].includes(new URL(page.url()).hostname))await page.reload();
      await app.reload();await app.waitForFunction(()=>state.extensionConnected,null,{timeout:15000});
      assert.equal(await app.evaluate(()=>state.orders.filter(order=>order.cartedAt).length),3);
      assert.equal(await app.evaluate(()=>state.orders.length),9);
      if(process.env.CLOVER_TEST_RESTART==='1'){
      await context.close();
      context=await chromium.launchPersistentContext(profile,launchOptions);
      await context.route('**/*',fixtureRoute);await context.setOffline(true);
      const restartedWorker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
      const restartedApp=await context.newPage();await restartedApp.goto(appURL);
      await restartedApp.waitForFunction(()=>state.extensionConnected,null,{timeout:15000});
      assert.equal(await restartedApp.evaluate(()=>state.orders.length),9);
      assert.equal(await restartedApp.evaluate(()=>state.orders.filter(order=>order.cartedAt).length),3);
      assert.equal(await restartedWorker.evaluate(async()=>(await chrome.storage.local.get('cloverorder.extension.state.v1'))['cloverorder.extension.state.v1'].jobs.length),1);
      console.log('PASS browser process restart: same isolated profile preserves 9 records, 3 proven completions and 1 job without resubmission. This is not Edge extension-card reload.');
      }
      console.log('PASS PRE-CREATED TABS ONLY: partial success, exact stock zero, uncertain/legacy preservation, duplicate suppression and page refresh. New-tab success and extension runtime reload are NOT covered by this scope.');
      return;
    }
    // Actual unpacked-extension reload, not a simulated web response.
    const nextWorker=context.waitForEvent('serviceworker',{predicate:next=>next!==worker,timeout:15000});
    nextWorker.catch(()=>{}); // Retain the original failure without an unhandled secondary rejection.
    const extensionId=new URL(worker.url()).hostname;
    try{await worker.evaluate(()=>chrome.runtime.reload());}catch{}
    const popup=await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    worker=await nextWorker;
    await popup.close();
    assert.equal(await worker.evaluate(()=>chrome.runtime.getManifest().version),runtimeVersion);
    await app.reload();await app.waitForFunction(()=>state.extensionConnected,null,{timeout:15000});
    assert.equal(await app.evaluate(()=>state.orders.filter(order=>order.cartedAt).length),3);
    for(const page of context.pages())if(['ibjp.co.kr','p.chungone.co.kr','www.tjp.co.kr'].includes(new URL(page.url()).hostname))await page.reload();
    await app.reload();await app.waitForFunction(()=>state.extensionConnected,null,{timeout:15000});
    const after=await app.evaluate(()=>state.orders.map(order=>({id:order.id,pack:order.pack,quantity:order.quantity,done:!!order.cartedAt})));
    assert.deepEqual(after,result.orders.map(({id,pack,quantity,done})=>({id,pack,quantity,done})));
    console.log('PASS actual web + unpacked extension + worker + vendor fixtures: 3 proven successes, 2 exact stock-zero failures, 2 uncertain attempts, 2 legacy pending; double click once; no final order; reload preserved state.');
  }catch(error){
    const pages=[];
    for(const page of context?.pages()||[])try{
      pages.push({url:page.url(),data:await page.evaluate(()=>location.hostname==='cloverfoxcat-glitch.github.io'?{orders:state.orders.map(order=>({id:order.id,status:order.status,done:!!order.cartedAt,message:order.extensionMessage})),requests:loadPendingCartRequests()}:{counts:window.counts,cart:window.cartState,finalClicks:window.finalClicks,body:document.body?.innerText.slice(0,500)})});
    }catch{}
    const worker=context?.serviceWorkers()[0];
    const storage=worker?await worker.evaluate(()=>chrome.storage.local.get('cloverorder.extension.state.v1')).catch(()=>null):null;
    fs.writeFileSync(path.join(artifactDir,'flow-failure.json'),JSON.stringify({error:error.message,pages,storage},null,2));
    console.error('Flow failure evidence:',path.join(artifactDir,'flow-failure.json'));
    console.error(JSON.stringify(pages,null,2));
    throw error;
  }finally{await context?.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
