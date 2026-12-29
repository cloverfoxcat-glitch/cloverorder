// DOM completion fixture only: searchOrderRows is stubbed; full search/worker is covered separately.
const {chromium}=require('playwright'),fs=require('fs'),assert=require('assert/strict');
const core=fs.readFileSync(require('path').resolve(__dirname,'../matcher-core.js'),'utf8');
const content=fs.readFileSync(require('path').resolve(__dirname,'../wholesale-content.js'),'utf8').replace(/\}\)\(\);\s*$/,`searchOrderRows=async(order)=>{const rows=[document.querySelector('#product')];if(window.zeroStock){window.postMessage({source:'cloverorder-dialog-bridge',type:'dialog',kind:'alert',at:Date.now(),message:'재고가 없습니다.'},location.origin);await new Promise(r=>setTimeout(r,0));}return {term:order.code,result:{rows},matched:matchBaekjeRows(rows,order)};};globalThis.testAPI={runBaekjeQueue,baekjeCartState};})();`);
(async()=>{const browser=await chromium.launch({headless:true,channel:'chromium',args:['--no-sandbox']});try{
 for(const scenario of ['input-value','iframe-replace','stock-zero']){
  const page=await browser.newPage(),zero=scenario==='stock-zero';
  await page.route('**/*',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><meta charset="utf-8"><table id="search"><thead><tr><th>보험코드</th><th>품목명</th><th>규격</th><th>재고</th><th>수량</th><th>담기</th></tr></thead><tbody><tr id="product"><td class="td-code">111111111</td><td class="td-prd"><span class="td-prd_name">실로탄정 100mg</span></td><td class="td-unit">100T</td><td class="td-inven">${zero?0:10}</td><td class="td-qty"><input type="text" value="1"></td><td class="td-add"><button id="add">담기</button></td></tr></tbody></table><iframe id="cartFrame" width="700" height="200"></iframe><button id="final">최종 주문하기</button><script>
   window.zeroStock=${zero};window.addClicks=0;window.finalClicks=0;
   window.cartMarkup=quantity=>'<div id="cartPanel"><table><thead><tr><th>보험코드</th><th>품목명</th><th>규격</th><th>수량</th></tr></thead><tbody><tr><td>111111111</td><td>실로탄정 100mg</td><td>100T</td><td><input name="cart_qty" value="'+quantity+'"></td></tr></tbody></table></div>';
   cartFrame.srcdoc=cartMarkup(1);document.querySelector('#final').onclick=()=>finalClicks++;
   add.onclick=()=>{addClicks++;window.postMessage({source:'cloverorder-dialog-bridge',type:'dialog',kind:'alert',at:Date.now(),message:'장바구니에 담았습니다.'},location.origin);setTimeout(()=>{if('${scenario}'==='iframe-replace')cartFrame.srcdoc=cartMarkup(2);else cartFrame.contentDocument.querySelector('input').value='2';},100);};
   </script>`}));
  await page.goto('https://baekje-fixture.test/dist/comOrd');await page.waitForFunction(()=>document.querySelector('iframe').contentDocument?.querySelector('input'));
  await page.evaluate(()=>{window.events=[];window.chrome={runtime:{getManifest:()=>({version:'0.1.60'}),onMessage:{addListener(){}},sendMessage:async m=>{events.push(m);return{ok:true};}}};});
  await page.addScriptTag({content:core});await page.addScriptTag({content});
  const result=await page.evaluate(async()=>{await testAPI.runBaekjeQueue({jobId:'j',groupId:'g',adapter:'baikje',supplier:'백제약품',orders:[{id:'silotan',code:'111111111',name:'실로탄정 100mg',pack:'100T',quantity:1}]});return {addClicks,finalClicks,events,snapshot:testAPI.baekjeCartState({code:'111111111',pack:'100T'})};});
  assert.equal(result.finalClicks,0);assert.equal(result.addClicks,zero?0:1);
  const status=result.events.filter(e=>e.type==='ITEM_STATUS').at(-1);
  assert.equal(status.status,zero?'failed':'carted');assert.equal(status.cartConfirmed,!zero);
  assert.equal(status.stockConfirmed,zero);
  if(!zero){assert.ok(status.cartEvidence);assert.equal(status.cartEvidence.before.rows[0].quantity,1);assert.equal(status.cartEvidence.after.rows[0].quantity,2);assert.equal(result.snapshot.rows.length,1);assert.equal(result.snapshot.rows[0].quantity,2);}
  console.log(scenario+': '+status.status+'; one basket action at most; final order untouched');await page.close();
 }
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
