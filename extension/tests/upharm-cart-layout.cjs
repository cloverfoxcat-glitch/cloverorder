'use strict';
// Synthetic DOM reproduces the detached four-column cart header in the supplied diagnostic.
const assert=require('node:assert/strict'),path=require('node:path');
const {chromium}=require('playwright'),matcher=require('../matcher-core.js');
const root=path.resolve(__dirname,'..');
const order={id:'synthetic-ente',name:'엔테론정 150mg',code:'645301210',pack:'300T',quantity:5,selectionVerified:true};
const header='<table><thead><tr><th></th><th>상품명/규격</th><th>수량</th><th>판매금액</th></tr></thead></table>';
const row=({name=order.name,pack='300T',quantity=5,code=''})=>`<tr><td><input type="checkbox">${code?`<input type="hidden" name="ediCode" value="${code}">`:''}</td><td>${name}<br>${pack}</td><td><input name="cartAmount" value="${quantity}"></td><td><input type="text" name="saleAmount" value="499500" readonly></td></tr>`;
const fixture=(rows,head=header)=>`<!doctype html><meta charset="utf-8"><section>${head}<div><table id="cartList"><tbody>${rows}</tbody></table></div><span id="totalItemCnt">19</span></section>`;
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CLOVER_TEST_CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  const page=await browser.newPage();
  async function inspect(html,wanted=order){
   await page.goto('about:blank');await page.setContent(html);
   await page.evaluate(()=>{window.chrome={runtime:{getManifest:()=>({version:'test'}),sendMessage:async()=>({ok:true}),onMessage:{addListener(listener){window.diagnosticListener=listener;},removeListener(){}}}};});
   await page.addScriptTag({path:path.join(root,'matcher-core.js')});await page.addScriptTag({path:path.join(root,'wholesale-content.js')});
   return page.evaluate(order=>new Promise(resolve=>diagnosticListener({type:'GET_CART_DIAGNOSTIC',adapter:'upharm-wos',order},{},resolve)),wanted);
  }
  const unrelated=Array.from({length:18},(_,i)=>row({name:'합성다른검사정 '+i,pack:'100T',quantity:1})).join('');
  const result=await inspect(fixture(row({})+unrelated));
  assert.equal(result.ok,true);assert.equal(result.snapshot.rows.length,1,'detached cart header must yield the requested row');
  assert.equal(result.cartRead.rawRowCount,19);assert.equal(result.cartRead.parsedRowCount,19);assert.equal(result.cartRead.identityMatchedRowCount,1);
  const found=result.snapshot.rows[0];assert.equal(found.name,order.name);assert.equal(found.pack,'300T');assert.equal(found.quantity,5);
  assert.equal(matcher.confirmsCartSnapshotAdd({rows:[]},result.snapshot,order),true);
  assert.equal(matcher.confirmsCartSnapshotAdd({rows:[{...found,quantity:1}]},result.snapshot,order),false,'existing quantity is not a new five-item increase');
  for(const display of ['(300T)','[300T]','300 T']){const formatted=await inspect(fixture(row({pack:display})));assert.equal(formatted.snapshot.rows[0]?.name,order.name,display);assert.equal(formatted.snapshot.rows[0]?.pack,'300T',display);}
  const hiddenMetadata=await inspect(fixture(row({}).replace('<tr>','<tr><td style="display:none"><input type="hidden" name="ediCode" value="645301210"></td>')));assert.equal(hiddenMetadata.snapshot.rows[0].quantity,5);assert.equal(hiddenMetadata.snapshot.rows[0].code,order.code);
  const wrongCode=await inspect(fixture(row({code:'111111111'})));assert.equal(wrongCode.snapshot.rows.length,0,'different insurance code must override a matching name');
  const wrongPack=await inspect(fixture(row({pack:'100T',code:order.code})));assert.equal(matcher.confirmsCartSnapshotAdd({rows:[]},wrongPack.snapshot,order),false);
  const noRequestedPack=await inspect(fixture(row({})),{...order,pack:''});assert.equal(matcher.confirmsCartSnapshotAdd({rows:[]},noRequestedPack.snapshot,{...order,pack:''}),false);
  const misleading='<table><thead><tr><th></th><th>상품명/규격</th><th>판매금액</th><th>수량</th></tr></thead></table>';
  const nearestHeader=await inspect(fixture(row({}),header+misleading));assert.equal(nearestHeader.snapshot.rows.length,0,'do not skip the adjacent header and borrow another mapping');
  console.log('PASS detached header: 19 raw cart rows; exact name/pack/quantity recovered; insurance-code conflict, wrong pack, missing request pack and old quantity rejected.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
