const {chromium}=require('playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
const core=fs.readFileSync(require('path').resolve(__dirname,'../matcher-core.js'),'utf8');
const source=fs.readFileSync(require('path').resolve(__dirname,'../wholesale-content.js'),'utf8');
const instrumented=source.replace(/\}\)\(\);\s*$/,'globalThis.api={chungoneOrderSnapshot,searchChungone,matchChungoneRows,chungoneRows,runTjpQueueNow,baekjeCartState};})();');
(async()=>{const browser=await chromium.launch({headless:true,channel:'chromium',args:['--no-sandbox']});try{
  async function pageFor(html,url){
    const page=await browser.newPage();
    await page.route('**/*',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><meta charset="utf-8">'+html}));
    await page.goto(url);
    await page.evaluate(()=>{window.events=[];window.listeners=new Set();window.chrome={runtime:{getManifest:()=>({version:'0.1.60'}),onMessage:{addListener:listener=>listeners.add(listener),removeListener:listener=>listeners.delete(listener),hasListener:listener=>listeners.has(listener)},sendMessage:async message=>{events.push(message);return {ok:true};}}};const now=Date.now.bind(Date),start=now(),later=setTimeout.bind(window);Date.now=()=>start+(now()-start)*20;window.setTimeout=(fn,delay,...args)=>later(fn,Math.max(1,delay/20),...args);});
    await page.addScriptTag({content:core});await page.addScriptTag({content:instrumented});return page;
  }
  const product='<tr class="product"><td>한미약품</td><td>한미탐스캡슐0.4MG 30C</td><td>643507490</td><td>0.00</td></tr>';
  const html=`<div id="loading-icon" style="display:none"></div><form id="search_form" onsubmit="return false"><input id="s_c11_med_nm"><input id="s_w11_mk_ven_nm"><input id="s_w11_med_cd" type="hidden"><button type="button" class="search-button">검색</button></form><form id="goods_form"><table><thead><tr><th>제약사</th><th>상품명/규격</th><th>기준가코드</th><th>%</th></tr></thead><tbody>${product}</tbody></table></form><section id="right-section"></section><form id="old_list_form"><h3>주문내역</h3><table><thead><tr><th>삭제</th><th>상품명/규격</th><th>수량</th><th>단가</th></tr></thead><tbody><tr><td>×</td><td>로수젯정10/10MG 30T</td><td><input value="3"></td><td>32,610</td></tr><tr><td>×</td><td>한미탐스캡슐0.4MG 30C</td><td><input id="existing" value="3"></td><td>23,760</td></tr><tr><td>×</td><td>네오마릴정1MG 30T</td><td><input value="1"></td><td>2,970</td></tr></tbody></table></form><button id="final">최종 주문</button><script>window.searches=0;window.enters=0;window.finalClicks=0;document.querySelector('.search-button').onclick=()=>{searches++;const row=document.querySelector('.product');row.innerHTML=row.innerHTML;};document.querySelector('.product').onclick=()=>{document.querySelector('#right-section').innerHTML='<table><tr><td>한미탐스캡슐0.4MG 30C<input id="order_cnt" value="1"></td></tr></table>';order_cnt.onkeypress=e=>{if(e.key==='Enter'){enters++;existing.value=Number(existing.value)+Number(order_cnt.value);window.postMessage({source:'cloverorder-dialog-bridge',type:'dialog',at:Date.now(),message:'장바구니에 반영했습니다.'},location.origin);}};};document.querySelector('#final').onclick=()=>finalClicks++;</script>`;
  const page=await pageFor(html,'https://p.chungone.co.kr/order/order_list.asp');
  const snapshot=await page.evaluate(()=>api.chungoneOrderSnapshot());
  assert.deepEqual(snapshot.rows.map(row=>[row.name,row.code,row.pack,row.quantity]),[['로수젯정10/10MG','','30T',3],['한미탐스캡슐0.4MG','','30C',3],['네오마릴정1MG','','30T',1]]);
  const search=await page.evaluate(async()=>{const order={id:'hanmi',name:'한미탐스캡슐 0.4mg',code:'643507490',pack:'30C',quantity:2};const result=await api.searchChungone(order.code,order,true);return {count:result.rows.length,code:api.matchChungoneRows(result.rows,order).item.code,query:document.querySelector('#s_c11_med_nm').value,wrong:!!api.matchChungoneRows(result.rows,{...order,pack:'300C'}).item};});
  assert.deepEqual(search,{count:1,code:'643507490',query:'643507490',wrong:false});
  await page.addScriptTag({content:source});await page.addScriptTag({content:source});
  const queue=await page.evaluate(async()=>{existing.value=1;const order={id:'hanmi',name:'한미탐스캡슐 0.4mg',code:'643507490',pack:'30C',quantity:2};const message={type:'RUN_VENDOR_QUEUE',adapter:'chungone',supplier:'청원양행',jobId:'j',groupId:'g',orders:[order]},listener=[...listeners][0];await Promise.all([new Promise(resolve=>listener(message,{},resolve)),new Promise(resolve=>listener(message,{},resolve))]);return {listeners:listeners.size,enters,finalClicks,quantity:existing.value,statuses:events.filter(event=>event.type==='ITEM_STATUS').map(event=>event.status)};});
  assert.deepEqual(queue,{listeners:1,enters:0,finalClicks:0,quantity:'1',statuses:['searching','manual_review']});
  const fresh=await page.evaluate(async()=>{existing.value=0;const listener=[...listeners][0];await new Promise(resolve=>listener({type:'RUN_VENDOR_QUEUE',adapter:'chungone',supplier:'청원양행',jobId:'j2',groupId:'g2',orders:[{id:'fresh',name:'한미탐스캡슐 0.4mg',code:'643507490',pack:'30C',quantity:2}]},{},resolve));return {enters,finalClicks,quantity:existing.value,status:events.filter(event=>event.type==='ITEM_STATUS').at(-1).status};});
  assert.deepEqual(fresh,{enters:1,finalClicks:0,quantity:'2',status:'carted'});
  await page.close();console.log('PASS Chungone screenshot structure: no cart code, combined name/pack, input quantities, unchanged search row, hidden code input, singleton reinjection, existing-cart re-add blocked, fresh add delta confirmed once, exact 30C guard and no final order.');

  const b=await pageFor('<table id="basket"><thead><tr><th>상품명/규격</th><th>수량</th><th>단가</th></tr></thead><tbody><tr><td>실로탄정100MG 100T</td><td><input value="1"></td><td>41,500</td></tr></tbody></table>','https://ibjp.co.kr/dist/comOrd');
  const cart=await b.evaluate(()=>api.baekjeCartState({name:'실로탄정 100mg',code:'657805060',pack:'100T'}));
  assert.deepEqual(cart.rows.map(row=>[row.name,row.code,row.pack,row.quantity]),[['실로탄정100MG','','100T',1]]);
  await b.close();console.log('PASS Baekje combined-column read-only cart parsing; presence alone is not completion.');
}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
