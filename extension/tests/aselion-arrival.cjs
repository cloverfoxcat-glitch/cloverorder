'use strict';
// Synthetic existing records only. All network traffic is fulfilled or blocked.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'../..'),origin='https://cloverfoxcat-glitch.github.io';
(async()=>{
  const browser=await chromium.launch({headless:true,channel:'chromium',args:['--no-sandbox','--proxy-server=direct://','--host-resolver-rules=MAP * ~NOTFOUND']});
  try{
    const page=await browser.newPage();
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
      const name=url.pathname.replace(/^\/cloverorder\//,'')||'index.html',file=path.join(repo,'web/dist',name);
      return fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({body:fs.readFileSync(file),contentType:{'.js':'text/javascript','.html':'text/html','.css':'text/css'}[path.extname(file)]||'application/octet-stream'}):route.fulfill({status:404,body:''});
    });
    await page.addInitScript(()=>{
      window.sentCartRequests=0;window.addEventListener('message',event=>{if(event.data?.type==='CLOVERORDER_APPROVED_MANUAL_ORDERS')sentCartRequests++;});
      if(localStorage.getItem('seeded'))return;
      const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),get=t=>parts.find(p=>p.type===t).value,today=`${get('year')}-${get('month')}-${get('day')}`;
      const product={id:'aselion',code:'693902650',name:'아셀리온캡슐 100mg',packs:['100C','30C','300C'],supplier:'신덕',orderType:'manual'};
      const orders=['30C','300C','100C'].map((pack,index)=>({id:'existing-'+pack,productId:'aselion',code:product.code,name:product.name,pack,quantity:1,supplier:index===2?'백제약품':'신덕',status:index===2?'전 도매처 품절':'확정',orderType:'manual',workDate:today,updatedAt:new Date().toISOString(),...(index===2?{extensionMessage:'보험코드·100C 일치 재고 0',attemptedSuppliers:['신덕','지오팜','티제이팜','백제약품'],retryExhausted:true}: {})}));
      localStorage.setItem('cloverorder.master.room.v1:clover',JSON.stringify([product]));
      localStorage.setItem('cloverorder.orders.cache.v1:clover',JSON.stringify(orders));localStorage.setItem('seeded','1');
    });
    await page.goto(origin+'/cloverorder/');
    await page.waitForFunction(()=>typeof state!=='undefined'&&state.orders.length===3);
    const read=()=>page.evaluate(()=>({orders:state.orders.map(o=>({id:o.id,pack:o.pack,quantity:o.quantity,supplier:o.supplier,status:o.status,error:o.extensionMessage||'',attempted:o.attemptedSuppliers||[],price:orderPrice(o).price})),ready:readyCartOrders().map(o=>o.pack).sort(),count:document.querySelector('#cart-order-count').textContent,sent:sentCartRequests}));
    const initial=await read();assert.deepEqual(initial.ready,['300C','30C']);assert.equal(initial.count,'2');assert.equal(initial.sent,0);
    const existing100=initial.orders.find(o=>o.pack==='100C');assert.equal(existing100.supplier,'백제약품');assert.equal(existing100.status,'전 도매처 품절');
    await page.evaluate(()=>{const rows=state.master.map(masterToRow);mergeMasterRows(rows);replaceMasterRows(rows);repairAselionCatalog();});
    assert.deepEqual(await read(),initial);
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('cloverorder.orders.cache.v1:clover')||'[]').length===3);
    await page.reload();await page.waitForFunction(()=>typeof state!=='undefined'&&state.orders.length===3);
    assert.deepEqual(await read(),initial);
    const trace=await page.evaluate(()=>orderArrivalTrace(state.orders.find(o=>o.pack==='100C')));
    assert.ok(trace.some(event=>event.source==='cache-restore'));assert.ok(trace.every(event=>event.current.pack==='100C'));
    console.log('PASS actual web bundle: existing 100C stock failure stays out of Shindeok pending across startup/master merge/snapshot/reload; 30C/300C prices and totals preserved; 3 existing records, 0 created, 0 cart transmissions; local cache-restoration diagnostic captured.');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
