// Run after `npm run build`: node web/tests/manual-add.browser.cjs (isolated network/data).
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 try{
  const context=await browser.newContext({viewport:{width:959,height:901},serviceWorkers:'block'}),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(/Init.*failed/.test(m.text()))errors.push(m.text());});
  await page.clock.setFixedTime(new Date('2027-01-03T03:00:00Z'));
  await page.addInitScript(()=>{localStorage.setItem('cloverorder.supabase.config.v1',JSON.stringify({url:'https://example.invalid',anonKey:'',roomKey:'manual-add-e2e'}));const info=console.info;console.info=(...a)=>{if(a[0]==='[CloverOrder Perf]')window.__appReady=true;info(...a)};});
  const root='https://cloverfoxcat-glitch.github.io/cloverorder/',dist=path.resolve(__dirname,'../dist');
  await page.route('**/*',route=>{const u=new URL(route.request().url()),file=u.pathname.slice('/cloverorder/'.length)||'index.html';if(!u.href.startsWith(root)||!['index.html','app.js','style.css','manifest.webmanifest','sw.js','icons/icon-192.png','icons/icon-512.png'].includes(file))return route.abort();return route.fulfill({body:fs.readFileSync(path.join(dist,file)),contentType:file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':file.endsWith('.png')?'image/png':'application/json'});});
  await page.goto(root);await page.waitForFunction(()=>window.__appReady);
  await page.evaluate(()=>{
   state.master=[normalizeProduct({id:'m100',name:'팔팔정 100mg',code:'643506240',packs:['8T'],supplier:'신덕',supplierSource:'manual',manualWholesaler:true,orderType:'manual'}),normalizeProduct({id:'m50',name:'팔팔정 50mg',code:'643506250',packs:['8T'],supplier:'신덕',supplierSource:'manual',manualWholesaler:true,orderType:'manual'})];
   state.orders=[{id:'wait100',productId:'m100',name:'팔팔정 100mg',code:'643506240',pack:'8T',quantity:1,supplier:'신덕',status:'확정',workDate:todayLocal()}];refreshOrders(true);window.initialServerRow=orderToRow(state.orders[0]);
  });
  async function add(id){await page.locator('#desktop-add-order-open').click();await page.locator('#quick-order-name').fill(id==='m100'?'팔팔정 100':'팔팔정 50');await page.locator('[data-quick-product="'+id+'"]').click();await page.locator('#quick-order-quantity').fill('1');await page.locator('#quick-order-form [type="submit"]').click();}
  async function quantities(){return page.locator('.cart-order-row').evaluateAll(rows=>rows.map(row=>[row.querySelector('.cart-order-heading strong').firstChild.textContent.trim(),Number(row.querySelector('.cart-order-quantity').value)]).sort((a,b)=>a[0].localeCompare(b[0])));}
  const expected=[['팔팔정 100mg',2],['팔팔정 50mg',1]],dialog=page.locator('#duplicate-order-dialog');
  // Reproduce the original lock trigger using real close-button and Esc events.
  await add('m100');assert.equal(await dialog.isVisible(),true);await page.locator('[data-close="duplicate-order-dialog"]').click();
  await page.waitForFunction(()=>state.duplicatePending===null);assert.equal(await page.evaluate(()=>state.duplicateQueue.length),0);
  await page.locator('[data-cart-view="completed"]').click();
  await add('m50');assert.equal(await page.locator('.cart-order-row').count(),2);assert.match(await page.locator('[data-cart-view="pending"]').innerText(),/대기 \(2\)/);
  assert.deepEqual(await quantities(),[['팔팔정 100mg',1],['팔팔정 50mg',1]]);
  await add('m100');assert.equal(await dialog.isVisible(),true);await page.locator('#duplicate-merge').click();assert.deepEqual(await quantities(),expected);
  await add('m100');await page.keyboard.press('Escape');await page.waitForFunction(()=>state.duplicatePending===null);assert.deepEqual(await quantities(),expected);assert.equal(await page.evaluate(()=>loadIncomingOrderQueue(state.syncConfig.roomKey).length),0);
  // Real sync entrypoints: stale server event/snapshot cannot overwrite a pending local revision.
  await page.evaluate(()=>{applyOrderEvent({eventType:'UPDATE',new:initialServerRow});replaceOrderRows([initialServerRow],Date.now()-1000);refreshOrders(true);});assert.deepEqual(await quantities(),expected);
  await page.reload();await page.waitForFunction(()=>window.__appReady);assert.deepEqual(await quantities(),expected);
  // Acknowledge server writes, receive the same two rows through Realtime, then receive an older event.
  await page.evaluate(()=>{
   const rows=state.orders.map(o=>({...orderToRow(o),updated_at:new Date(Date.now()+5000).toISOString()})),revisions=new Map(loadPendingOrderUpserts(state.syncConfig.roomKey).map(r=>[r.order.id,r.revision]));
   rememberServerOrderVersions(rows);acknowledgePendingOrderUpserts(revisions);state.syncPendingOrders.clear();
   for(const row of rows)applyOrderEvent({eventType:'UPDATE',new:row});
   const older={...rows.find(r=>r.id==='wait100'),quantity:1,updated_at:new Date(Date.now()-1000).toISOString()};applyOrderEvent({eventType:'UPDATE',new:older});replaceOrderRows(rows,Date.now()-1000);refreshOrders(true);cacheOrders();
  });assert.deepEqual(await quantities(),expected);
  await page.waitForFunction(()=>{const cache=JSON.parse(localStorage.getItem(ORDER_CACHE_PREFIX+state.syncConfig.roomKey)||'[]');return cache.length===2&&cache.find(o=>o.id==='wait100')?.quantity===2;});
  await page.reload();await page.waitForFunction(()=>window.__appReady);assert.deepEqual(await quantities(),expected);
  // Multiple decisions: the old close event must not cancel the newly opened decision.
  await page.evaluate(()=>{const o=state.orders.find(o=>o.id==='wait100');queueIncomingOrders([{...o,id:crypto.randomUUID(),quantity:1},{...o,id:crypto.randomUUID(),quantity:1}]);});
  await page.locator('#duplicate-merge').click();await page.waitForTimeout(50);assert.equal(await dialog.isVisible(),true);await page.keyboard.press('Escape');await page.waitForFunction(()=>state.duplicatePending===null);
  assert.equal(await page.evaluate(()=>state.orders.find(o=>o.id==='wait100').quantity),3);
  assert.equal(await page.locator('main > nav.tabs').evaluate(el=>el.getBoundingClientRect().height),33);assert.deepEqual(errors,[]);
  console.log('PASS manual add Jan 3: close/Esc no queue lock; 100mg1 + 50mg1 immediately two pending cards; same 100mg confirms and merges to2; refresh, stale/full snapshot and acknowledged Realtime replay preserve names/codes/quantities; late close preserves next decision; top height33; runtime errors0.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
