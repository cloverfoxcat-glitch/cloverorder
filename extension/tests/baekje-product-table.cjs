'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch({headless:true,executablePath:'/usr/bin/chromium',args:['--no-sandbox']});try{
 const p=await b.newPage();
 const meta='<table id="detail-meta"><tbody>'+['박스입수','최소주문','최대주문','포장형태','입고일정'].map((v,i)=>'<tr><td>'+v+'</td><td>'+(i?'검증제약':'8T')+'</td></tr>').join('')+'</tbody></table>';
 await p.setContent('<meta charset="utf-8">'+meta+'<table id="products"><thead><tr><th>보험코드</th><th>품목명</th><th>규격</th><th>담기</th><th>재고</th><th>수량</th><th>단가</th></tr></thead><tbody><tr><td class="td-code">123456789</td><td class="td-prd_name">검증정 100mg</td><td class="td-unit">8T</td><td class="td-add"><button>담기</button></td><td class="td-stock">27</td><td class="td-qty"><input value="1"></td><td class="td-price">30000</td></tr></tbody></table><section id="basket"><table><tbody><tr><td>다른 장바구니 품목</td></tr></tbody></table></section>');
 await p.evaluate(()=>{window.chrome={runtime:{getManifest:()=>({version:'test'}),onMessage:{addListener(){}},sendMessage:async()=>({ok:true})}}});
 await p.addScriptTag({path:path.resolve(__dirname,'../matcher-core.js')});await p.addScriptTag({content:fs.readFileSync(path.resolve(__dirname,'../wholesale-content.js'),'utf8').replace(/\}\)\(\);\s*$/,'globalThis.test={baekjeRows,matchBaekjeRows,baekjeReadDiagnostic,waitForBaekjeResults,baekjeSignature};})();')});
 const r=await p.evaluate(()=>{const rows=test.baekjeRows(),result=test.matchBaekjeRows(rows,{id:'row',name:'검증정 100mg',code:'123456789',pack:'8T',quantity:1,commonComparison:true});return{rows:rows.length,item:result.item?{name:result.item.name,pack:result.item.pack,price:result.item.price}:null,check:result.comparisonCheck};});
 assert.equal(r.rows,1);assert.equal(r.item.name,'검증정 100mg');assert.equal(r.item.pack,'8T');assert.equal(r.item.price,30000);assert.equal(r.check.rawRowCount,1);assert.equal(r.check.parsedRowCount,1);assert.equal(r.check.kind,'offer');
 const detached=await p.evaluate(()=>{const tr=document.querySelector('#products tbody tr');const table=document.createElement('table');table.id='detached-products';table.innerHTML='<tbody></tbody>';table.querySelector('tbody').append(tr);document.body.append(table);return test.baekjeRows().map(row=>row.closest('table').id);});assert.deepEqual(detached,['detached-products']);
 console.log('PASS Baekje DOM: metadata and basket rows excluded; actual product table only, one 8T offer parsed at price30000.');
 const diagnostics=await p.evaluate(()=>test.baekjeReadDiagnostic({baekjeAttempts:[{term:'검증정',startedAt:Date.now()-1000,phase:'검색 결과 대기'}]}));
 assert.ok(diagnostics.attempts.length);assert.ok(diagnostics.rawRowCount>=1);assert.ok(diagnostics.structure.length);assert.ok(Array.isArray(diagnostics.screen.loadingElements));
 await p.evaluate(()=>{document.querySelector('#detached-products').remove();const body=document.querySelector('#products tbody');body.innerHTML='<tr class="q-tr no-date"><td colspan="7">검색된 결과가 없습니다.</td></tr>';const meta=document.querySelector('#detail-meta');meta.insertAdjacentHTML('beforeend','<tr><td><div aria-busy="true">입고일정 조회중</div></td></tr>');});
 const empty=await p.evaluate(async()=>{const r=await test.waitForBaekjeResults(test.baekjeSignature(),{commonComparison:true},2500,{didMutate:()=>false,previousDocument:document});return{empty:r.empty,rows:r.rows.length};});assert.deepEqual(empty,{empty:true,rows:0});
 console.log('PASS Baekje timeout diagnostics fields and fresh empty result survive unrelated metadata spinner; actual result/page loading remains guarded.');
 }finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1;});
