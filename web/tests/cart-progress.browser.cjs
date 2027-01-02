const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 try {
  const context=await browser.newContext({viewport:{width:959,height:901},serviceWorkers:'block'});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(/Init.*failed/.test(message.text()))errors.push(message.text());});
  await page.addInitScript(()=>{
   localStorage.setItem('cloverorder.supabase.config.v1',JSON.stringify({url:'https://example.invalid',anonKey:'',roomKey:'settlement-test'}));
   const info=console.info;console.info=(...args)=>{if(args[0]==='[CloverOrder Perf]')window.__appReady=true;info(...args)};
  });
  const root='https://cloverfoxcat-glitch.github.io/cloverorder/';
  await page.route('**/*',route=>{
   const url=new URL(route.request().url()),file=url.pathname.slice('/cloverorder/'.length)||'index.html';
   if(!url.href.startsWith(root)||!['index.html','app.js','style.css','manifest.webmanifest','sw.js','icons/icon-192.png','icons/icon-512.png'].includes(file))return route.abort();
   const type=file.endsWith('.css')?'text/css':file.endsWith('.js')?'text/javascript':file.endsWith('.html')?'text/html':file.endsWith('.png')?'image/png':'application/json';
   return route.fulfill({body:fs.readFileSync(path.resolve(__dirname,'../dist',file)),contentType:type});
  });
  await page.goto(root);await page.waitForFunction(()=>window.__appReady);




  await page.evaluate(()=>{
   state.master=[normalizeProduct({id:'p',name:'검증정 10mg',code:'123456789',packs:['30T'],supplier:'신덕',orderType:'manual',manualWholesaler:true})];state.orders=[{id:'o',productId:'p',name:'검증정 10mg',code:'123456789',pack:'30T',quantity:1,supplier:'신덕',status:'확정',workDate:todayLocal()}];refreshOrders(true);
   window.flashes=[];new MutationObserver(()=>{const panel=document.querySelector('#cart-progress');if(!panel.hidden)flashes.push(panel.textContent);}).observe(document.querySelector('#cart-progress'),{attributes:true,subtree:true,childList:true});
   sendCartOrdersPrepared=async()=>new Promise(resolve=>setTimeout(resolve,300));
  });
  const send=page.locator('#send-cart-orders'),panel=page.locator('#cart-progress'),cards=page.locator('.vendor-cart-supplier-list');
  const before=await cards.boundingBox();await send.click();assert.equal(await send.isDisabled(),true);assert.equal(await panel.isVisible(),false);
  await page.waitForFunction(()=>cartPreparation===null);assert.equal(await panel.isVisible(),false);assert.equal(await send.isDisabled(),false);assert.equal(await page.evaluate(()=>flashes.length),0);assert.equal((await cards.boundingBox()).y,before.y);
  await page.evaluate(()=>{sendCartOrdersPrepared=()=>new Promise(resolve=>window.releasePreparation=resolve);});await send.click();
  await page.waitForFunction(()=>!document.querySelector('#cart-progress').hidden);assert.ok(await page.evaluate(()=>Date.now()-cartPreparation.startedAt)>=1500);assert.equal(await page.locator('#stop-cart-queue').isVisible(),true);assert.equal((await cards.boundingBox()).y,before.y);assert.match(await page.locator('#cart-progress-label').innerText(),/경과 [1-9]/);
  const barBox=await panel.boundingBox();assert.ok(Math.abs(barBox.x+barBox.width/2-959/2)<1);assert.ok(Math.abs(901-barBox.y-barBox.height-16)<1);assert.equal(await panel.evaluate(el=>el.parentElement===document.body),true);
  const row=page.locator('.cart-order-row').first(),rowBox=await row.boundingBox();assert.ok(rowBox.y+rowBox.height<=barBox.y);
  await row.locator('[data-quantity-step="1"]').click();assert.equal(await page.locator('.cart-order-quantity').inputValue(),'2');await page.locator('[data-quantity-step="-1"]').first().click();await page.locator('[data-select-vendor="신덕"]').click();await page.locator('.delete-row').first().click({trial:true});
  await page.locator('#stop-cart-queue').click();await page.evaluate(()=>releasePreparation(true));await page.waitForFunction(()=>!cartPreparation&&!cartStopPending);assert.equal(await panel.isVisible(),false);assert.equal(await send.isDisabled(),false);
  await page.evaluate(()=>{sendCartOrdersPrepared=async()=>cartPreparationFailure('검증 연결 오류');});await send.click();assert.equal(await panel.isVisible(),true);assert.match(await page.locator('#cart-progress-label').innerText(),/검증 연결 오류/);assert.equal((await cards.boundingBox()).y,before.y);await page.locator('#stop-cart-queue').click();assert.equal(await panel.isVisible(),false);
  for(const size of [{width:959,height:901},{width:390,height:620}]){
   await page.setViewportSize(size);await page.evaluate(()=>{const sample=state.orders[0];state.orders=Array.from({length:25},(_,i)=>({...sample,id:'long-'+i,quantity:1}));refreshOrders(true);cartPreparation={startedAt:Date.now()-2000};renderCartProgress();window.scrollTo(0,document.documentElement.scrollHeight);});
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));const b=await panel.boundingBox(),last=page.locator('.cart-order-row').last(),r=await last.boundingBox();assert.ok(Math.abs(size.height-b.y-b.height-16)<1);assert.ok(Math.abs(b.x+b.width/2-size.width/2)<1);assert.ok(r.y+r.height<=b.y,'last card must scroll above footer safe area');
   const covered=await page.locator('.cart-order-row').evaluateAll(rows=>{const b=document.querySelector('#cart-progress').getBoundingClientRect();return rows.some(el=>{const r=el.getBoundingClientRect();return r.y<b.bottom&&r.bottom>b.y&&r.x<b.right&&r.right>b.x;});});assert.equal(covered,false);
   const clickedId=await last.getAttribute('data-order');await last.locator('[data-quantity-step="1"]').click();await page.waitForFunction(id=>document.querySelector('[data-field="quantity"][data-order="'+id+'"]')?.value==='2',clickedId);await page.locator('#stop-cart-queue').click();
  }
  await page.setViewportSize({width:959,height:901});await page.evaluate(()=>window.scrollTo(0,0));
  assert.equal(await page.locator('main > nav.tabs').evaluate(el=>el.getBoundingClientRect().height),33);assert.deepEqual(errors,[]);
  console.log('PASS progress click E2E: 300ms preparation has no 0-second banner, button disables/restores; >=1500ms shows progress/stop; stop cancels preparation; immediate error shown; body-level viewport bottom16/center; card controls click through, last cards unobstructed desktop/mobile with safe area; card y and top33px unchanged; runtime errors0.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
