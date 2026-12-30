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
const failure='[신덕] 실제검색어: 693900080 / 검색건수: 3 / 실패사유: 담기확인실패 · 담기 전 기준 수량을 저장하지 못해 중복 방지를 위해 담기를 중단했습니다. · 수동 확인 필요';
const products=Array.from({length:36},(_,i)=>({id:'checkpoint-'+i,name:i===0?'트라젠타DUO':i===1?'올메텍':'합성검증정'+i,code:String(693900080+i),pack:'30T',packs:['30T'],quantity:1,supplier:'신덕',orderType:'manual',lowestPriceCompare:false}));
function vendorRuntime(products){
  const realNow=Date.now.bind(Date),started=realNow(),later=window.setTimeout.bind(window);
  Date.now=()=>started+(realNow()-started)*4;
  window.setTimeout=(callback,delay,...args)=>later(callback,Math.max(1,delay/4),...args);
  window.cartClicks=0;window.finalClicks=0;window.cartState={};
  document.querySelector('#final-order').onclick=()=>finalClicks++;
  document.querySelector('#btnSearch').onclick=()=>{
    const term=document.querySelector('#itemName').value;
    const found=products.filter(item=>item.code===term||item.name===term);
    document.querySelector('#list1 tbody').innerHTML=found.map(item=>`<tr><td>${item.code}</td><td>합성제약</td><td>${item.name}</td><td></td><td>${item.pack}</td><td>1000</td><td>500</td><td><input value="1"></td><td><button data-code="${item.code}"><img src="cart.png">담기</button></td></tr>`).join('');
    for(const button of document.querySelectorAll('#list1 button'))button.onclick=()=>{
      const item=products.find(product=>product.code===button.dataset.code);
      const quantity=Number(button.closest('tr').querySelector('input').value);
      cartClicks++;cartState[item.code]=(cartState[item.code]||0)+quantity;
      document.querySelector('#totalItemCnt').textContent=Object.keys(cartState).length;
      document.querySelector('#cartList').innerHTML='<table><thead><tr><th>보험코드</th><th>상품명</th><th>규격</th><th>수량</th></tr></thead><tbody>'+products.filter(product=>cartState[product.code]).map(product=>`<tr><td>${product.code}</td><td>${product.name}</td><td>${product.pack}</td><td><input name="cart_qty" value="${cartState[product.code]}"></td></tr>`).join('')+'</tbody></table>';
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
      if(url.hostname==='www.upharmmall.co.kr'&&!/\.png$/.test(url.pathname))return route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><meta charset="utf-8"><input id="itemName"><button id="btnSearch">검색</button><table id="list1"><tbody></tbody></table><div id="cartList"></div><span id="totalItemCnt">0</span><button id="final-order">최종 주문하기</button><script>('+vendorRuntime.toString()+')('+JSON.stringify(products)+')</script>'});
      return route.abort();
    });
    await context.addInitScript(({products,failure})=>{
      if(location.hostname!=='cloverfoxcat-glitch.github.io'||localStorage.getItem('checkpoint-seeded'))return;
      const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul'}).format(new Date());
      const orders=products.map(product=>({...product,workDate:today,status:'거래처 확인 필요',extensionMessage:failure,supplierFailures:{신덕:{kind:'unknown'}},updatedAt:new Date().toISOString()}));
      localStorage.setItem('cloverorder.master.room.v1:clover',JSON.stringify(products));
      localStorage.setItem('cloverorder.orders.cache.v1:clover',JSON.stringify(orders));
      localStorage.setItem('checkpoint-seeded','1');
    },{products,failure});
    const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
    const vendor=await context.newPage();await vendor.goto(vendorURL);
    const app=await context.newPage();await app.goto(appURL);
    await app.waitForFunction(()=>typeof state!=='undefined'&&state.extensionConnected&&state.extensionEvidenceProtocol===1&&state.orders.length===36);
    assert.equal(await vendor.evaluate(()=>cartClicks),0,'startup must not replay old failures');
    const count=await app.locator('#cart-order-count').textContent();
    await app.evaluate(()=>sendCartOrders(state.orders,'신덕'));
    await app.waitForFunction(()=>state.orders.length===36&&state.orders.every(order=>!!order.cartedAt),null,{timeout:90000});
    const results=await app.evaluate(()=>state.orders.map(order=>({code:order.code,pack:order.pack,quantity:order.quantity,status:order.status})));
    const cart=await vendor.evaluate(()=>({clicks:cartClicks,final:finalClicks,rows:cartState}));
    assert.equal(cart.clicks,36);assert.equal(cart.final,0);
    assert.equal(Object.keys(cart.rows).length,36);assert.ok(Object.values(cart.rows).every(quantity=>quantity===1));
    assert.ok(results.every(order=>order.pack==='30T'&&order.quantity===1));
    assert.equal(await app.locator('#cart-order-count').textContent(),count);
    await app.evaluate(()=>sendCartOrders(state.orders,'신덕'));
    assert.equal(await vendor.evaluate(()=>cartClicks),36,'completed orders must not be resent');
    const stored=await worker.evaluate(async()=>{const saved=await chrome.storage.local.get('cloverorder.extension.state.v1');return saved['cloverorder.extension.state.v1'];});
    assert.equal(stored.jobs.length,1);
    assert.ok(stored.jobs[0].groups[0].orders.every(order=>order.cartProof?.kind==='quantity_delta'));
    console.log('PASS real web + extension: 36 legacy Shindeok preflight failures recovered on user send; 36 exact-code/pack basket additions; 36 quantity proofs; no startup replay, duplicate basket or final order; toolbar count preserved.');
  }finally{await context.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
