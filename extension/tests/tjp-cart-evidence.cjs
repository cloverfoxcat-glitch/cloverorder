'use strict';
// EDI-less eight-column cart supplied by the user, with synthetic medicine data.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CLOVER_TEST_CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  const page=await browser.newPage();
  await page.setContent(`<input id="setPqty" value="6"><button onclick="window.finalClicks++">주문전송</button><table id="table_id_1"><thead><tr><th>보험코드</th><th>상품명</th><th>규격</th><th>수량</th></tr></thead><tbody><tr><td>123456789</td><td>검증정 2/500mg (30정)</td><td>30T</td><td>999</td></tr></tbody></table><table id="daily_orders"><thead><tr>${['주문일자','제조사','상품명','규격','수량','단가','금액','출고'].map(t=>'<th>'+t+'</th>').join('')}</tr></thead><tbody></tbody></table>`);
  await page.evaluate(()=>{window.finalClicks=0;window.chrome={runtime:{getManifest:()=>({version:'test'}),onMessage:{addListener(listener){window.cartListener=listener;}},sendMessage:async()=>({ok:true})}}});
  await page.addScriptTag({path:path.resolve(__dirname,'../matcher-core.js')});
  const source=fs.readFileSync(path.resolve(__dirname,'../wholesale-content.js'),'utf8').replace(/\}\)\(\);\s*$/,'globalThis.tjpTest={snapshot:tjpCartSnapshot,selected:selectedCartOrder,wait:waitForTjpCartUpdate};})();');
  await page.addScriptTag({content:source});
  const result=await page.evaluate(async()=>{
   const order={id:'test',name:'검증정 2/500mg',code:'123456789',pack:'30T',quantity:6,selectionVerified:true},selection={name:'검증정 2/500mg (30정)',code:order.code,pack:'30T'},bound=tjpTest.selected(order,selection);
   const html=(qty,pack='30T',name=selection.name)=>`<tr><td>2027-01-02</td><td>검증제약</td><td>${name}</td><td>${pack}</td><td>${qty}</td><td>1000</td><td>6000</td><td>분당</td></tr>`;
   const set=(qty,pack,name)=>document.querySelector('#daily_orders tbody').innerHTML=html(qty,pack,name);
   const initial=tjpTest.snapshot(bound);set(2);const baseline=tjpTest.snapshot(bound);set(8);const after=tjpTest.snapshot(bound);
   const confirms=(a,b,w=bound)=>CloverOrderMatcher.comparison.confirms(a,b,w);
   const same=confirms(after,after);set(8,'100T');const wrongPack=confirms(baseline,tjpTest.snapshot(bound));
   set(7);const insufficient=confirms(baseline,tjpTest.snapshot(bound));set(8,'30T','다른검증정 2/500mg');const wrongName=confirms(baseline,tjpTest.snapshot(bound));
   set(2);const waitBefore=tjpTest.snapshot(bound);setTimeout(()=>{const old=document.querySelector('#daily_orders');const next=old.cloneNode(true);next.querySelector('tbody').innerHTML=html(8);old.replaceWith(next);},30);
   const rerendered=await tjpTest.wait(bound,waitBefore,'',1000);
   const diagnostic=await new Promise(resolve=>cartListener({type:'GET_CART_DIAGNOSTIC',adapter:'tjp-darami',order:bound},{},resolve));
   set(8,'100T');const rejectedWait=await tjpTest.wait(bound,baseline,'',100);
   const beforeWrongCode=tjpTest.selected(order,{...selection,code:'123456788'});
   return {initialRows:initial.rows.length,after,delta:confirms(baseline,after),same,wrongPack,insufficient,wrongName,rerendered:!!rerendered,rejectedWait:!!rejectedWait,diagnostic,wrongCodeAlias:beforeWrongCode!==order,finalClicks};
  });
  assert.equal(result.initialRows,0,'search rows must never enter cart baseline');
  assert.equal(result.after.rows[0].code,'');assert.equal(result.after.rows[0].quantity,8);
  assert.equal(result.delta,true);for(const key of ['same','wrongPack','insufficient','wrongName','rejectedWait','wrongCodeAlias'])assert.equal(result[key],false,key);
  assert.equal(result.rerendered,true);assert.equal(result.diagnostic.ok,true);assert.equal(result.diagnostic.cartRead.rootFound,true);
  assert.equal(result.diagnostic.cartRead.parsedRows.length,1);assert.equal(result.diagnostic.snapshot.rows[0].quantity,8);
  assert.match(result.diagnostic.cartRead.roots[0].rawText,/검증제약/);assert.equal(result.finalClicks,0);
  console.log('PASS TJP DOM: EDI-less 8-column cart, exact search selection, actual delta, unchanged/wrong pack/name/insufficient rejection, DataTables-style rerender, read-only diagnostic, final send clicks 0.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
