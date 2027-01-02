// Build first, then: node web/tests/duplicate-lifecycle.browser.cjs
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});try{
 const root='https://cloverfoxcat-glitch.github.io/cloverorder/',dist=path.resolve(__dirname,'../dist');
 async function boot(){
  const context=await browser.newContext({viewport:{width:959,height:901},serviceWorkers:'block'}),errors=[];
  await context.addInitScript(()=>{localStorage.setItem('cloverorder.supabase.config.v1',JSON.stringify({url:'https://example.invalid',anonKey:'',roomKey:'duplicate-lifecycle'}));const info=console.info;console.info=(...args)=>{if(args[0]==='[CloverOrder Perf]')window.__appReady=true;info(...args)};});
  await context.route('**/*',r=>{const u=new URL(r.request().url()),file=u.pathname.slice('/cloverorder/'.length)||'index.html';if(!u.href.startsWith(root)||!['index.html','app.js','style.css','manifest.webmanifest','sw.js','icons/icon-192.png','icons/icon-512.png'].includes(file))return r.abort();return r.fulfill({body:fs.readFileSync(path.join(dist,file)),contentType:file.endsWith('.html')?'text/html':file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'application/octet-stream'});});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.clock.setFixedTime(new Date('2027-01-03T03:00:00Z'));await page.goto(root);await page.waitForFunction(()=>window.__appReady);
  await page.evaluate(()=>{state.master=[normalizeProduct({id:'m',name:'팔팔정 100mg',code:'643506240',packs:['8T'],supplier:'신덕',supplierSource:'manual',manualWholesaler:true,orderType:'manual'})];state.orders=[{id:'existing',productId:'m',name:'팔팔정 100mg',code:'643506240',pack:'8T',quantity:1,supplier:'신덕',status:'확정',workDate:todayLocal()}];saveMaster(['m']);saveOrders(['existing']);refreshOrders(true);});
  return{context,page,errors};
 }
 async function add(page){await page.locator('#desktop-add-order-open').click();await page.locator('#quick-order-name').fill('팔팔정 100');await page.locator('[data-quick-product="m"]').click();await page.locator('#quick-order-form [type="submit"]').click();assert.equal(await page.locator('#duplicate-order-dialog').isVisible(),true);}
 async function check(page,quantities){assert.equal(await page.locator('#duplicate-order-dialog').isVisible(),false);assert.equal(await page.evaluate(()=>state.duplicateQueue.length),0);assert.deepEqual(await page.locator('.cart-order-quantity').evaluateAll(nodes=>nodes.map(n=>Number(n.value)).sort()),quantities);assert.equal(await page.evaluate(()=>loadOrderOutboxState(state.syncConfig.roomKey).incoming.length),0);}
 async function reload(page,hard=false){if(hard){const cdp=await page.context().newCDPSession(page);await Promise.all([page.waitForEvent('domcontentloaded'),cdp.send('Page.reload',{ignoreCache:true})]);await cdp.detach();}else await page.reload();await page.waitForFunction(()=>window.__appReady);}
 for(const action of ['close','escape','merge','separate']){
  const{context,page,errors}=await boot();await add(page);assert.equal(await page.evaluate(()=>loadOrderOutboxState(state.syncConfig.roomKey).incoming.length),0);
  if(action==='close')await page.locator('[data-close="duplicate-order-dialog"]').click();else if(action==='escape')await page.keyboard.press('Escape');else await page.locator(action==='merge'?'#duplicate-merge':'#duplicate-keep').click();
  await page.waitForFunction(()=>state.duplicatePending===null);const expected=action==='merge'?[2]:action==='separate'?[1,1]:[1];await check(page,expected);
  await reload(page);await check(page,expected);await reload(page,true);await check(page,expected);
  await add(page);await page.keyboard.press('Escape');await page.waitForFunction(()=>state.duplicatePending===null);await check(page,expected);
  assert.deepEqual(errors,[]);await context.close();console.log('PASS '+action+': request absent from memory/storage after processing; normal/hard reload no popup; saved result retained; fresh user addition still prompts.');
 }
 {
  const{context,page,errors}=await boot();await add(page);await reload(page);await check(page,[1]);
  await page.evaluate(()=>{const key=ORDER_OUTBOX_PREFIX+state.syncConfig.roomKey,box=loadOrderOutboxState(state.syncConfig.roomKey);localStorage.setItem(key,JSON.stringify({...box,incoming:[{...state.orders[0],id:'legacy-unresolved'}]}));});
  await reload(page,true);await check(page,[1]);assert.deepEqual(errors,[]);await context.close();console.log('PASS unresolved/legacy startup: unconfirmed requests discarded, existing pending quantity1 retained, no auto dialog.');
 }
 {
  const{context,page,errors}=await boot(),peer=await context.newPage();await peer.goto(root);await peer.waitForFunction(()=>window.__appReady);
  await peer.evaluate(()=>{const key=ORDER_OUTBOX_PREFIX+state.syncConfig.roomKey,box=loadOrderOutboxState(state.syncConfig.roomKey);localStorage.setItem(key,JSON.stringify({...box,incoming:[{id:'stale-peer',name:'old',pack:'8T',quantity:1}]}));});
  await page.waitForFunction(()=>loadOrderOutboxState(state.syncConfig.roomKey).incoming.length===0);await check(page,[1]);
  await add(page);const applied=await page.evaluate(()=>({order:{...state.duplicatePending.order},row:orderToRow(state.duplicatePending.order)}));
  await peer.evaluate(({order})=>{const key=ORDER_OUTBOX_PREFIX+state.syncConfig.roomKey,box=loadOrderOutboxState(state.syncConfig.roomKey);localStorage.setItem(key,JSON.stringify({...box,pending:[...box.pending,{id:order.id,revision:'peer',order}],incoming:[order]}));},applied);
  await page.evaluate(({row})=>{applyOrderEvent({eventType:'INSERT',new:row});refreshOrders(true);},applied);
  await page.locator('#duplicate-merge').click();await page.waitForFunction(()=>state.duplicatePending===null);await check(page,[1,1]);await reload(page,true);await check(page,[1,1]);assert.deepEqual(errors,[]);await context.close();console.log('PASS sibling storage + Realtime: stale incoming never imported; already applied request is not merged twice; durable orders retained after reload.');
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1;});
