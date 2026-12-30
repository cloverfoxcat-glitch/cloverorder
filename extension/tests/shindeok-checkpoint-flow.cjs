'use strict';
// Real unpacked extension + built web app; all vendor/network traffic is synthetic.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../..');
const artifacts=path.join(root,'.test-artifacts');
fs.mkdirSync(artifacts,{recursive:true});
const profile=fs.mkdtempSync(path.join(artifacts,'shindeok-checkpoint-'));
const appURL='https://cloverfoxcat-glitch.github.io/cloverorder/';
const vendorURL='https://www.upharmmall.co.kr/WosN/Shop/Cust/SimpleOrder';
const detached=process.env.CLOVER_TEST_CART_LAYOUT==='detached';
const reconnected=process.env.CLOVER_TEST_RECONNECTED_CART==='1';
const mixed=process.env.CLOVER_TEST_MIXED_PENDING==='1';
const stopped=mixed||process.env.CLOVER_TEST_STOPPED_PENDING==='1';
const count=stopped?46:36;
const existingCount=mixed?19:0;
const failure='[신덕] 실제검색어: 693900080 / 검색건수: 3 / 실패사유: 담기확인실패 · 담기 전 기준 수량을 저장하지 못해 중복 방지를 위해 담기를 중단했습니다. · 수동 확인 필요';
const products=Array.from({length:count},(_,i)=>({id:'checkpoint-'+i,name:i===0?'트라젠타DUO':i===1?'올메텍':'합성검증정'+i,code:String(693900080+i),pack:'30T',packs:['30T'],quantity:1,supplier:'신덕',orderType:'manual',lowestPriceCompare:false}));
if(detached)Object.assign(products[0],{name:'엔테론정 150mg',code:'645301210',pack:'300T',packs:['300T'],quantity:5});
function vendorRuntime({products,existingCount,detached}){
  const realNow=Date.now.bind(Date),started=realNow(),later=window.setTimeout.bind(window);
  Date.now=()=>started+(realNow()-started)*4;
  window.setTimeout=(callback,delay,...args)=>later(callback,Math.max(1,delay/4),...args);
  window.cartClicks=0;window.finalClicks=0;window.queries=[];window.cartState=Object.fromEntries(products.slice(0,existingCount).map(p=>[p.code,p.quantity]));
  function renderCart(){
    document.querySelector('#totalItemCnt').textContent=Object.keys(cartState).length;
    document.querySelector('#cartList').innerHTML=detached
      ? '<tbody>'+products.filter(product=>cartState[product.code]).map(product=>`<tr><td><input type="checkbox"></td><td>${product.name}<br>${product.pack}</td><td><input name="cartAmount" value="${cartState[product.code]}"></td><td><input name="saleAmount" value="499500" readonly></td></tr>`).join('')+'</tbody>'
      : '<table><thead><tr><th>보험코드</th><th>상품명</th><th>규격</th><th>수량</th></tr></thead><tbody>'+products.filter(product=>cartState[product.code]).map(product=>`<tr><td>${product.code}</td><td>${product.name}</td><td>${product.pack}</td><td><input name="cart_qty" value="${cartState[product.code]}"></td></tr>`).join('')+'</tbody></table>';
  }
  renderCart();
  document.querySelector('#final-order').onclick=()=>finalClicks++;
  document.querySelector('#btnSearch').onclick=()=>{
    const term=document.querySelector('#itemName').value;queries.push(term);
    const found=products.filter(item=>item.code===term||item.name===term);
    document.querySelector('#list1 tbody').innerHTML=found.map(item=>`<tr><td>${item.code}</td><td>합성제약</td><td>${item.name}</td><td></td><td>${item.pack}</td><td>1000</td><td>500</td><td><input value="1"></td><td><button data-code="${item.code}"><img src="cart.png">담기</button></td></tr>`).join('');
    for(const button of document.querySelectorAll('#list1 button'))button.onclick=()=>{
      const item=products.find(product=>product.code===button.dataset.code);
      const quantity=Number(button.closest('tr').querySelector('input').value);
      cartClicks++;cartState[item.code]=(cartState[item.code]||0)+quantity;
      renderCart();
    };
  };
}
(async()=>{
  const context=await chromium.launchPersistentContext(profile,{headless:true,channel:'chromium',...(process.env.CLOVER_TEST_CHROMIUM?{executablePath:process.env.CLOVER_TEST_CHROMIUM}:{}),ignoreDefaultArgs:['--disable-extensions'],args:['--no-sandbox','--proxy-server=direct://','--host-resolver-rules=MAP * ~NOTFOUND',`--disable-extensions-except=${path.join(root,'extension')}`,`--load-extension=${path.join(root,'extension')}`]});
  try{
    await context.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.protocol==='chrome-extension:')return route.continue();
      if(url.origin==='https://cloverfoxcat-glitch.github.io'){
        const file=path.join(root,'web/dist',url.pathname.replace(/^\/cloverorder\//,'')||'index.html');
        return fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({body:fs.readFileSync(file),contentType:{'.js':'text/javascript','.css':'text/css','.html':'text/html'}[path.extname(file)]||'application/octet-stream'}):route.fulfill({status:404,body:''});
      }
      if(url.hostname==='www.upharmmall.co.kr'&&!/\.png$/.test(url.pathname))return route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><meta charset="utf-8"><input id="itemName"><button id="btnSearch">검색</button><table id="list1"><tbody></tbody></table>'+(detached?'<section><table><thead><tr><th></th><th>상품명/규격</th><th>수량</th><th>판매금액</th></tr></thead></table><div><table id="cartList"></table></div></section>':'<div id="cartList"></div>')+'<span id="totalItemCnt">0</span><button id="final-order">최종 주문하기</button><script>('+vendorRuntime.toString()+')('+JSON.stringify({products,existingCount,detached})+')</script>'});
      return route.abort();
    });
    await context.addInitScript(({products,failure,stopped})=>{
      if(location.hostname!=='cloverfoxcat-glitch.github.io'||localStorage.getItem('checkpoint-seeded'))return;
      const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul'}).format(new Date());
      const orders=products.map(product=>({...product,workDate:today,status:'거래처 확인 필요',extensionMessage:stopped?'거래처 연결이 끊겨 장바구니 반영을 확인하지 못했습니다.':failure,supplierFailures:{신덕:{kind:stopped?'cart_unconfirmed':'unknown'}},lastAddedAt:Date.now()-3000,updatedAt:new Date().toISOString()}));
      localStorage.setItem('cloverorder.master.room.v1:clover',JSON.stringify(products));
      localStorage.setItem('cloverorder.orders.cache.v1:clover',JSON.stringify(orders));
      if(stopped)localStorage.setItem('cloverorder.cart-requests.v1',JSON.stringify(Object.fromEntries(orders.map(o=>[o.id,{jobId:'stopped',createdAt:Date.now()-1000,expiresAt:Date.now()+600000,supplier:'신덕',code:o.code,pack:o.pack,quantity:o.quantity,orderQuantity:o.quantity}]))));
      localStorage.setItem('checkpoint-seeded','1');
    },{products,failure,stopped});
    const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
    const vendor=await context.newPage();await vendor.goto(vendorURL);
    if(stopped)await worker.evaluate(async({products,existingCount,vendorURL,reconnected})=>{const tab=(await chrome.tabs.query({url:vendorURL}))[0];await chrome.storage.local.set({'cloverorder.extension.state.v1':{vendors:[],jobs:[{id:'stopped',createdAt:new Date().toISOString(),sourceTabId:0,groups:[{id:'stopped-group',supplier:'신덕(유팜몰 통합 WOS)',vendorKey:'신덕',adapter:'upharm-wos',upharmClaimProtocol:1,executionId:'',status:'manual_review',orders:products.map((o,i)=>({...o,status:i<existingCount?'manual_review':'waiting',...(i<existingCount?{cartStarted:true,cartCheckpoint:{tabId:reconnected?999999:tab.id,order:{...o,selectionVerified:true},snapshot:{rows:[]}}}:{})}))}]}]}});},{products,existingCount,vendorURL,reconnected});
    const app=await context.newPage();await app.goto(appURL);
    await app.waitForFunction(count=>typeof state!=='undefined'&&state.extensionConnected&&state.extensionEvidenceProtocol===1&&state.orders.length===count,count);
    assert.equal(await vendor.evaluate(()=>cartClicks),0,'startup must not replay old failures');
    const toolbarCount=await app.locator('#cart-order-count').textContent();
    await app.evaluate(()=>Promise.all([sendCartOrders(state.orders,'신덕'),sendCartOrders(state.orders,'신덕')]));
    await app.waitForFunction(count=>state.orders.length===count&&state.orders.every(order=>!!order.cartedAt),count,{timeout:90000});
    const results=await app.evaluate(()=>state.orders.map(order=>({code:order.code,pack:order.pack,quantity:order.quantity,status:order.status})));
    const cart=await vendor.evaluate(()=>({clicks:cartClicks,final:finalClicks,rows:cartState}));
    assert.equal(cart.clicks,count-existingCount);assert.equal(cart.final,0);
    const queries=await vendor.evaluate(()=>window.queries);assert.equal(queries.length,count-existingCount);assert.ok(products.slice(0,existingCount).every(p=>!queries.includes(p.code)),'already carted items must not be searched or added again');
    assert.equal(Object.keys(cart.rows).length,count);assert.ok(products.every(product=>cart.rows[product.code]===product.quantity));
    assert.ok(results.every(order=>products.some(product=>product.code===order.code&&product.pack===order.pack&&product.quantity===order.quantity)));
    assert.equal(await app.locator('#cart-order-count').textContent(),toolbarCount);
    await app.evaluate(()=>sendCartOrders(state.orders,'신덕'));
    assert.equal(await vendor.evaluate(()=>cartClicks),count-existingCount,'completed orders must not be resent');
    const stored=await worker.evaluate(async()=>{const saved=await chrome.storage.local.get('cloverorder.extension.state.v1');return saved['cloverorder.extension.state.v1'];});
    assert.equal(stored.jobs.length,stopped?2:1);
    assert.ok(stored.jobs[0].groups[0].orders.every(order=>order.cartProof?.kind==='quantity_delta'));
    console.log(`PASS real web + extension: ${count} ${stopped?'stopped pending items':'legacy preflight failures'} recovered on user send; ${existingCount} already carted reconciled, ${count-existingCount} exact-code/pack additions and quantity proofs; no startup replay, duplicate basket or final order; toolbar count preserved.`);
  }finally{await context.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
