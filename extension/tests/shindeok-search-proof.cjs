'use strict';
// Synthetic vendor DOM/AJAX only; real web bundle and unpacked extension.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../..'),artifacts=path.join(root,'.test-artifacts');fs.mkdirSync(artifacts,{recursive:true});
const appURL='https://cloverfoxcat-glitch.github.io/cloverorder/',vendorURL='https://www.upharmmall.co.kr/WosN/Shop/Cust/SimpleOrder';
const products=[{id:'xyren',code:'111111111',name:'자이렌정 0.5mg',pack:'100T',quantity:1},{id:'zagubo',code:'222222222',name:'자큐보구강붕해정 20mg',pack:'28T',quantity:2},{id:'bonaring',code:'333333333',name:'보나링A정',pack:'500T',quantity:1}].map(p=>({...p,packs:[p.pack],supplier:'신덕',orderType:'manual'}));
function vendorRuntime({products,scenario}){
  const later=setTimeout.bind(window),realNow=Date.now.bind(Date),started=realNow();Date.now=()=>started+(realNow()-started)*4;window.setTimeout=(f,ms,...args)=>later(f,Math.max(1,ms/4),...args);
  window.queries=[];window.cartClicks=[];window.finalClicks=0;window.dialogEvents=0;
  window.cartState=scenario==='reconcile'?Object.fromEntries(products.map(p=>[p.code,p.quantity])):{'222222222':4};
  const handlers={};function jq(){return {on:(name,handler)=>{handlers[name]=handler;},off:()=>{}};}jq.fn={on(){}};jq.active=scenario==='unrelated-active'?1:0;window.jQuery=jq;
  window.addEventListener('message',event=>{if(event.data?.source==='cloverorder-dialog-bridge')dialogEvents++;});
  document.querySelector('#final-order').onclick=()=>finalClicks++;
  function cart(){
    document.querySelector('#cartList').innerHTML='<table><thead><tr><th>보험코드</th><th>제약사</th><th>상품명</th><th>분류</th><th>규격</th><th>단가</th><th>금액</th><th>수량</th><th>삭제</th></tr></thead><tbody>'+products.filter(p=>cartState[p.code]).map(p=>`<tr data-quantity="999"><td>${p.id==='xyren'?'':p.code}</td><td>합성제약</td><td>${p.name}${p.id==='xyren'?'*향':''}</td><td></td><td>${p.pack.replace(/T$/,'정')}</td><td>1000</td><td>1000</td><td><input type="hidden" name="original_qty" value="0"><input name="cart_qty" value="${cartState[p.code]}"></td><td><button>삭제</button></td></tr>`).join('')+'</tbody></table>';
    document.querySelector('#totalItemCnt').textContent=Object.keys(cartState).length;
  }
  function form(value=''){
    document.querySelector('#search-panel').innerHTML=`<input id="itemName" value="${value}"><button id="btnSearch">검색</button>`;
    document.querySelector('#btnSearch').onclick=search;
  }
  function rows(product){
    document.querySelector('#list1 tbody').innerHTML=product?`<tr><td>${product.code}</td><td>합성제약</td><td>${product.name}</td><td></td><td>${product.pack}</td><td>1000</td><td>500</td><td><input value="1"></td><td><button class="add"><img src="cart.png">담기</button></td></tr>`:'';
    const button=document.querySelector('#list1 .add');if(button)button.onclick=()=>{
      const quantity=Number(button.closest('tr').querySelector('input').value);cartClicks.push(product.code);cartState[product.code]=(cartState[product.code]||0)+quantity;
      window.alert('장바구니에 담았습니다.');
      const value=document.querySelector('#itemName').value;form(value);
      setTimeout(cart,500); // Alert precedes the visible quantity update.
    };
  }
  let firstXhr;
  function search(){
    const term=document.querySelector('#itemName').value,product=products.find(p=>p.code===term||p.name===term);queries.push(term);
    const xhr={readyState:1,status:0};jq.active++;handlers['ajaxSend.cloverOrderUpharmSearch']?.({},xhr,{data:{keyword:term}});
    if(!firstXhr)firstXhr=xhr;
    const complete=()=>{rows(product);xhr.readyState=4;xhr.status=200;jq.active--;handlers['ajaxComplete.cloverOrderUpharmSearch']?.({},xhr);};
    if(product?.id==='zagubo'&&scenario==='late-alert')setTimeout(()=>window.alert('장바구니에 담았습니다.'),100);
    if(product?.id==='zagubo'&&scenario==='late-before'){
      setTimeout(()=>{rows(products[0]);handlers['ajaxComplete.cloverOrderUpharmSearch']?.({},firstXhr);},100);
      setTimeout(complete,1800);
    }else if(product?.id==='zagubo'&&scenario==='late-after'){
      setTimeout(complete,100);
      setTimeout(()=>{rows(products[0]);handlers['ajaxComplete.cloverOrderUpharmSearch']?.({},firstXhr);},500);
    }else if(product?.id==='zagubo'&&scenario==='input-changed'){
      setTimeout(()=>{document.querySelector('#itemName').value=products[0].code;},100);setTimeout(complete,1000);
    }else setTimeout(complete,400);
  }
  form();cart();
}
(async()=>{
  const scenarios=['success','late-before','late-after','input-changed','late-alert','late-at-checkpoint','unrelated-active','reconcile'];
  const selected=process.env.CLOVER_SHINDEOK_SCENARIOS?.split(',')||scenarios;
  for(const scenario of selected){
    assert.ok(scenarios.includes(scenario),'unknown scenario');
    const profile=fs.mkdtempSync(path.join(artifacts,'shindeok-proof-'));
    const context=await chromium.launchPersistentContext(profile,{headless:true,channel:'chromium',...(process.env.CLOVER_TEST_CHROMIUM?{executablePath:process.env.CLOVER_TEST_CHROMIUM}:{}),ignoreDefaultArgs:['--disable-extensions'],args:['--no-sandbox','--proxy-server=direct://','--host-resolver-rules=MAP * ~NOTFOUND',`--disable-extensions-except=${path.join(root,'extension')}`,`--load-extension=${path.join(root,'extension')}`]});
    try{
      await context.route('**/*',route=>{
        const url=new URL(route.request().url());if(url.protocol==='chrome-extension:')return route.continue();
        if(url.origin==='https://cloverfoxcat-glitch.github.io'){
          const file=path.join(root,'web/dist',url.pathname.replace(/^\/cloverorder\//,'')||'index.html');
          return fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({body:fs.readFileSync(file),contentType:{'.js':'text/javascript','.css':'text/css','.html':'text/html'}[path.extname(file)]||'application/octet-stream'}):route.fulfill({status:404,body:''});
        }
        if(url.hostname==='www.upharmmall.co.kr'&&!/\.png$/.test(url.pathname))return route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><meta charset="utf-8"><div id="search-panel"></div><table id="list1"><tbody></tbody></table><div id="cartList"></div><span id="totalItemCnt">0</span><button id="final-order">최종 주문하기</button><script>('+vendorRuntime.toString()+')('+JSON.stringify({products,scenario})+')</script>'});
        return route.abort();
      });
      await context.addInitScript(({products,scenario})=>{
        if(location.hostname!=='cloverfoxcat-glitch.github.io'||localStorage.getItem('proof-seeded'))return;
        const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul'}).format(new Date());
        const orders=products.map(p=>({...p,workDate:today,status:'확정',lastAddedAt:Date.now()-3000,updatedAt:new Date().toISOString(),...(scenario==='reconcile'?{status:'거래처 확인 필요',extensionMessage:'행별 장바구니 버튼을 눌렀지만 #cartList에서 같은 상품·규격의 요청 수량 증가를 확인하지 못했습니다. 장바구니를 확인하세요.',supplierFailures:{신덕:{kind:'cart_unconfirmed'}}}:{} )}));
        localStorage.setItem('cloverorder.master.room.v1:clover',JSON.stringify(products));localStorage.setItem('cloverorder.orders.cache.v1:clover',JSON.stringify(orders));localStorage.setItem('proof-seeded','1');
      },{products,scenario});
      const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
      if(scenario==='late-at-checkpoint')await worker.evaluate(()=>{const original=storeVendorCartCheckpoint;storeVendorCartCheckpoint=async(message,sender)=>{const result=await original(message,sender);if(result?.ok&&message.itemId==='zagubo')await chrome.scripting.executeScript({target:{tabId:sender.tab.id},func:()=>{const row=document.querySelector('#list1 tbody tr');row.cells[0].textContent='111111111';row.cells[4].textContent='100T';}});return result;};});
      const vendor=await context.newPage();await vendor.goto(vendorURL);
      if(scenario==='reconcile'){
        await worker.evaluate(async({products,vendorURL})=>{
          const tab=(await chrome.tabs.query({url:vendorURL}))[0];
          const orders=products.map(p=>({...p,status:'manual_review',searchToken:'legacy',cartCheckpoint:{tabId:tab.id,order:{...p,selectionVerified:true},snapshot:{rows:[]}}}));
          await chrome.storage.local.set({'cloverorder.extension.state.v1':{vendors:[],jobs:[{id:'legacy',createdAt:new Date().toISOString(),groups:[{id:'legacy-group',supplier:'신덕(유팜몰 통합 WOS)',vendorKey:'신덕',tabId:tab.id,upharmClaimProtocol:1,executionId:'',orders}]}]}});
        },{products,vendorURL});
      }
      const app=await context.newPage();await app.goto(appURL);await app.waitForFunction(()=>typeof state!=='undefined'&&state.extensionConnected&&state.orders.length===3);
      if(scenario!=='reconcile')await app.evaluate(()=>sendCartOrders(state.orders,'신덕'));
      else await app.evaluate(()=>{state.cartRecheckLastAt=0;return recheckUnconfirmedCarts();});
      if(['late-after','input-changed','late-at-checkpoint'].includes(scenario)){
        await app.waitForFunction(()=>state.orders[0].cartedAt&&state.orders[1].extensionMessage.includes('검색 응답 순서 오류'),null,{timeout:30000});
        const values=await vendor.evaluate(()=>({queries,cartClicks,finalClicks}));
        assert.deepEqual(values.cartClicks,['111111111']);assert.equal(values.queries.includes('333333333'),false);assert.equal(values.finalClicks,0);
      }else{
        await app.waitForFunction(()=>state.orders.every(p=>!!p.cartedAt),null,{timeout:45000});
        const values=await vendor.evaluate(()=>({queries,cartClicks,finalClicks,dialogEvents,cartState}));
        assert.equal(values.finalClicks,0);
        if(scenario==='reconcile'){assert.equal(values.cartClicks.length,0);assert.equal(values.queries.length,0);}
        else {assert.deepEqual(values.cartClicks,products.map(p=>p.code));assert.deepEqual(values.queries,products.map(p=>p.code));assert.equal(values.cartState['222222222'],6);assert.equal(values.dialogEvents,scenario==='late-alert'?4:3);}
      }
      console.log('PASS '+scenario+': exact identity and quantity proof, no wrong/duplicate basket or final order');
    }finally{await context.close();}
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
