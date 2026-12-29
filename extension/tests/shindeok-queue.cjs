const {chromium}=require('playwright'),fs=require('fs'),assert=require('assert/strict');
const core=fs.readFileSync(require('path').resolve(__dirname,'../matcher-core.js'),'utf8');
const content=fs.readFileSync(require('path').resolve(__dirname,'../wholesale-content.js'),'utf8').replace(/\}\)\(\);\s*$/,'globalThis.testAPI={runUpharmQueue};})();');
(async()=>{
 const browser=await chromium.launch({headless:true,channel:'chromium',args:['--no-sandbox']});
 try{
  const page=await browser.newPage();
  await page.route('**/*',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><meta charset="utf-8"><input id="itemName"><button id="btnSearch">검색</button><table id="list1"><tbody></tbody></table><div id="cartList"></div><span id="totalItemCnt">0</span><button id="final">최종 주문하기</button><script>
   window.cartClicks=[];window.finalClicks=0;document.querySelector('#final').onclick=()=>finalClicks++;
   document.querySelector('#btnSearch').onclick=()=>{document.querySelector('tbody').innerHTML=['30C','300C'].map(pack=>'<tr><td>693902650</td><td></td><td>아셀리온캡슐 100mg</td><td></td><td>'+pack+'</td><td></td><td>10</td><td><input type="text" value="1"></td><td><button data-pack="'+pack+'"><img src="cart.png" width="12" height="12">담기</button></td></tr>').join('');document.querySelectorAll('td button').forEach(button=>button.onclick=()=>{cartClicks.push(button.dataset.pack);document.querySelector('#totalItemCnt').textContent=cartClicks.length;document.querySelector('#cartList').innerHTML='<table><thead><tr><th>보험코드</th><th>상품명</th><th>규격</th><th>수량</th></tr></thead><tbody>'+cartClicks.map(pack=>'<tr><td>693902650</td><td>아셀리온캡슐 100mg</td><td>'+pack+'</td><td><input name=cart_qty value=1></td></tr>').join('')+'</tbody></table>';});};
  </script>`}));
  await page.goto('https://wholesale-fixture.test/WosN/Shop/Cust/SimpleOrder');
  await page.evaluate(()=>{window.events=[];const listeners=new Set();window.chrome={runtime:{getManifest:()=>({version:'0.1.60'}),onMessage:{addListener:fn=>listeners.add(fn),hasListener:fn=>listeners.has(fn),removeListener:fn=>listeners.delete(fn)},sendMessage:async message=>{events.push(message);return {ok:!(message.type==='UPHARM_QUEUE_PROGRESS'&&message.itemId==='deny'&&message.phase==='cart')};}}};});
  await page.addScriptTag({content:core});await page.addScriptTag({content});
  const result=await page.evaluate(async()=>{const orders=[['a','30C'],['b','300C'],['deny','30C'],['never','30C']].map(([id,pack])=>({id,pack,code:'693902650',name:'아셀리온캡슐 100mg',quantity:1,supplier:'신덕'}));await testAPI.runUpharmQueue({jobId:'j',groupId:'g',executionId:'run',adapter:'upharm-wos',orders});return {cartClicks,finalClicks,events};});
  assert.deepEqual(result.cartClicks,['30C','300C']);assert.equal(result.finalClicks,0);
  assert.equal(result.events.some(e=>e.itemId==='never'),false);
  assert.deepEqual(result.events.filter(e=>e.status==='carted').map(e=>e.itemId),['a','b']);
  for(const id of ['a','b'])assert.deepEqual(result.events.filter(e=>e.type==='UPHARM_QUEUE_PROGRESS'&&e.itemId===id).map(e=>e.phase),['claim','search','cart']);
  console.log('Browser fixture: exact 30C/300C basket additions; denied permit stops remaining queue; final order untouched.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
