importScripts('matcher-core.js');
const Matcher=globalThis.CloverOrderMatcher;
const STORAGE_KEY = 'cloverorder.extension.state.v1';
const TRUSTED_APP_ORIGINS = new Set(['https://cloverfoxcat-glitch.github.io', 'http://localhost', 'http://127.0.0.1']);
const UPHARM_URL = 'https://www.upharmmall.co.kr/WosN/Shop/Cust/SimpleOrder';
const UPHARM_NAMES = new Set(['신덕', '신덕약품', '유팜몰', '신덕(유팜몰 통합 wos)']);
const TJP_URL = 'https://www.tjp.co.kr/Order/';
const BAIKJE_URL = 'https://ibjp.co.kr/dist/comOrd';
const CHUNGONE_URL = 'https://p.chungone.co.kr/order/order_list.asp';
const GEOPHARM_URL = 'https://orderpharm.geo-pharm.com/pharmorder/order.php';
const LOGIN_PREFLIGHT_ORDER = ['신덕','지오팜','티제이팜','백제약품','청원양행'];
const AUTOMATIC_FALLBACK_ORDER = ['신덕','지오팜','티제이팜','백제약품'];
let jobQueue = Promise.resolve();
const scheduledJobs=new Set();
// A lease is renewed by actual item progress, not by pings or queued requests.
const QUEUE_IDLE_MS=120000,jobControls=new Map(),quarantinedTabs=new Set();
class QueueStopped extends Error {constructor(message='작업 중지'){super(message);this.name='QueueStopped';}}
function assertJobActive(jobId){if(jobControls.get(jobId)?.stopped)throw new QueueStopped();}
function touchJob(jobId){const control=jobControls.get(jobId);if(control&&!control.stopped){clearTimeout(control.timer);control.activityAt=Date.now();control.timer=setTimeout(()=>{void stopQueuedJobs([jobId],'진행 신호 120초 시간초과 · 잠금 만료');},QUEUE_IDLE_MS);control.timer?.unref?.();}}
function createJobControl(jobId){let resolve;const stopped=new Promise(done=>{resolve=done;});const control={stopped:false,signal:stopped,resolve,timer:null};jobControls.set(jobId,control);return control;}
function withJobControl(jobId,promise){const control=jobControls.get(jobId);return control?Promise.race([promise,control.signal.then(()=>{throw new QueueStopped();})]):promise;}
function stopQueuedJobs(ids,reason='사용자 중지'){
  const targets=ids.filter(id=>!jobControls.get(id)?.stopped);
  for(const id of targets)if(!jobControls.has(id))Object.assign(createJobControl(id),{recovered:true});
  for(const id of targets){const c=jobControls.get(id);if(c){c.stopped=true;clearTimeout(c.timer);}}
  const stopping=stopQueuedJobsActive(targets,reason).finally(()=>{for(const id of targets)jobControls.get(id)?.resolve();});
  for(const id of targets){const c=jobControls.get(id);if(c)c.stopCompletion=stopping;}
  return stopping;
}
async function stopQueuedJobsActive(targets,reason){
  const notices=await serializeVendorProgress(async()=>{
    const state=await readState(),notices=[];
    for(const job of state.jobs.filter(job=>targets.includes(job.id))){
      job.stoppedAt=Date.now();job.stopReason=reason;
      for(const item of [...(job.compareOrders||[]),...(job.groups||[]).flatMap(group=>group.orders||[])])stopCartTimings(item.cartTimings);
      const orders=new Map(),unexecuted=new Set(),uncertain=new Set();
      for(const group of job.groups||[]){
        group.executionId='';
        for(const item of group.orders||[]){
          if(item.status==='carted'&&item.cartConfirmed)continue;
          const safe=(!jobControls.get(job.id)?.recovered&&!group.dispatchedAt)||(!group.tabId&&group.status==='waiting')||group.quoteOnly||group.upharmClaimProtocol===1&&item.status==='waiting'&&!item.cartStarted&&!item.cartCheckpoint;
          if(!orders.has(item.id)||!safe)orders.set(item.id,item);
          if(safe)unexecuted.add(item.id);else uncertain.add(item.id);
          item.status='manual_review';item.retryable=false;item.stockConfirmed=false;
          item.message=safe?`${reason} · 미실행 대기`:`${reason} · 담기확인필요 · 이미 담겼을 수 있어 자동 재전송하지 않습니다.`;
        }
        if(group.status!=='carted')group.status='manual_review';
      }
      for(const item of job.compareOrders||[]){
        if(item.status==='carted'&&item.cartConfirmed)continue;
        orders.set(item.id,item);if(!item.comparisonCartAttempted)unexecuted.add(item.id);else unexecuted.delete(item.id);
        item.status='manual_review';item.retryable=false;item.message=item.comparisonCartAttempted?`${reason} · 담기확인필요`:`${reason} · 비교 조회 중지 · 미실행 대기`;
      }
      for(const id of uncertain)unexecuted.delete(id);
      job.stopUnexecutedOrderIds=[...unexecuted];
      notices.push({jobId:job.id,sourceTabId:job.sourceTabId,tabIds:[...new Set(job.groups.filter(g=>g.tabId&&(g.dispatchedAt||jobControls.get(job.id)?.recovered)).map(g=>g.tabId))],orderIds:[...orders.keys()],unexecutedOrderIds:[...unexecuted],cartTimings:Object.fromEntries([...orders].filter(([,item])=>item.cartTimings).map(([id,item])=>[id,item.cartTimings])),message:reason});
    }
    await writeState(state);return notices;
  });
  await Promise.all(notices.map(async notice=>{
    // Stop is a separate message, so it can interrupt a pending RUN response.
    await Promise.allSettled(notice.tabIds.map(async tabId=>{
      quarantinedTabs.add(tabId);
      let acknowledged=false;
      try{const ack=await comparisonResponseDeadline(chrome.tabs.sendMessage(tabId,{type:'STOP_VENDOR_QUEUE',jobId:notice.jobId}),1500);acknowledged=ack?.ok===true&&ack.stopped===true;}catch{}
      if(acknowledged)quarantinedTabs.delete(tabId);
      else{
        // An older/disconnected content engine cannot acknowledge cancellation.
        // End that page's script once; any already-sent add remains unconfirmed.
        try{await comparisonResponseDeadline(chrome.tabs.reload(tabId),1500);}catch{}
      }
    }));
    scheduledJobs.delete(notice.jobId);
    if(notice.sourceTabId)try{await comparisonResponseDeadline(chrome.tabs.sendMessage(notice.sourceTabId,{type:'APP_QUEUE_STOPPED',payload:notice}),1500);}catch{}
  }));
  return {ok:true,jobs:notices.map(({sourceTabId,tabIds,...notice})=>notice)};
}
const chungoneCartCheckpoints=new Map();
let vendorProgressQueue=Promise.resolve();
function serializeVendorProgress(operation){const pending=vendorProgressQueue.catch(()=>{}).then(operation);vendorProgressQueue=pending;return pending;}

async function readState() {
  const data = await chrome.storage.local.get(STORAGE_KEY);
  return data[STORAGE_KEY] || { vendors: [], jobs: [] };
}
async function writeState(state) { await chrome.storage.local.set({ [STORAGE_KEY]: state }); }
function trustedAppSender(sender) {
  if (!sender.tab?.url) return false;
  try {
    const url = new URL(sender.tab.url);
    return TRUSTED_APP_ORIGINS.has(url.origin) && (url.origin !== 'https://cloverfoxcat-glitch.github.io' || url.pathname.startsWith('/cloverorder/'));
  } catch { return false; }
}
function cartElapsed(startedAt){return Math.max(0,Date.now()-startedAt);}
function safeWebCartTimings(value){
  const result={protocol:1,web:{}};
  if(Number.isFinite(value?.clickAt)&&value.clickAt>0)result.clickAt=value.clickAt;
  for(const key of ['connectionMs','requestStateMs','cartRecheckMs','preparationMs'])if(Number.isFinite(value?.web?.[key])&&value.web[key]>=0)result.web[key]=value.web[key];
  return result;
}
function stopCartTimings(timings){
  if(!timings)return;
  for(const query of Object.values(timings.suppliers||{}))if(query.status==='running'){query.durationMs=cartElapsed(query.startedAt);query.status='stopped';}
  if(timings.comparison?.addStartedAt&&!timings.comparison.winnerAddMs)timings.comparison.winnerAddMs=cartElapsed(timings.comparison.addStartedAt);
  if(timings.comparison?.startedAt&&!timings.comparison.endedAt){timings.comparison.endedAt=Date.now();timings.comparison.totalMs=cartElapsed(timings.comparison.startedAt);}
}
function safeOrder(order) {
  const name = String(order?.name || '').trim();
  const pack = String(order?.pack || '').trim();
  const quantity = Number(order?.quantity);
  if (!String(order?.supplier||'').trim()&&order?.confirmationPending===true)return null;
  if (!name || !pack || !Number.isInteger(quantity) || quantity < 1 || quantity > 999) return null;
  const aliases = Matcher.medicineNames.searchAliases(name,Array.isArray(order.aliases)?order.aliases:[]).slice(0,20);
  const packs = Array.isArray(order.packs) ? order.packs.map(x => String(x || '').trim()).filter(Boolean).slice(0, 20) : [];
  const manualMapping=order.manualMapping&&typeof order.manualMapping==='object'?{vendorCode:String(order.manualMapping.vendorCode||''),vendorName:String(order.manualMapping.vendorName||''),vendorPack:String(order.manualMapping.vendorPack||''),vendorRowSignature:String(order.manualMapping.vendorRowSignature||'').slice(0,600)}:null;
  const code=String(order.code||'').trim(),codeDigits=code.normalize('NFKC').replace(/\D/g,'').replace(/^0+(?=\d)/,''),fixedSupplier=!!order.fixedSupplier,manualSupplierSelection=!!order.manualSupplierSelection,supplier=String(order.supplier||'').trim(),cheongwonAssigned=vendorFor([],supplier)?.adapter==='chungone';
  const individualRoute=order.supplierRulePolicy==='individual'&&fixedSupplier&&manualSupplierSelection&&LOGIN_PREFLIGHT_ORDER.includes(supplier);
  const commonComparison=!individualRoute&&(!!order.lowestPriceCompare||!!order.commonComparison||!Matcher.comparison.validCode(code)||(Object.hasOwn(order,'insurancePrice')&&!(Number(order.insurancePrice)>0)));
  return {cartTimings:safeWebCartTimings(order.cartTimings), id: String(order.id||crypto.randomUUID()), productId:String(order.productId||''), code, name, aliases, pack, packs, quantity,...(individualRoute?{supplierRulePolicy:'individual'}:{}),catalogPolicy:commonComparison?1:0,manufacturer:String(order.manufacturer||'').slice(0,100),preferredContainer:['bottle','ptp','any'].includes(order.preferredContainer)?order.preferredContainer:'',allowUniqueContainer:false,cartAbsenceConfirmedAt:Number(order.cartAbsenceConfirmedAt)||0,lastAddedAt:Number(order.lastAddedAt)||0,orderQuantity:Number(order.orderQuantity)||quantity, supplier, fixedSupplier, manualSupplierSelection, manualSearchTerm:String(order.manualSearchTerm||'').normalize('NFKC').replace(/[()[\]{}]/g,' ').replace(/[^\p{L}\p{N}\s]/gu,' ').replace(/\s+/g,' ').trim().slice(0,100), attemptedSuppliers: Array.isArray(order.attemptedSuppliers)?order.attemptedSuppliers.map(String).slice(0,5):[], supplierPriority: Array.isArray(order.supplierPriority)?order.supplierPriority.map(String).filter(name=>AUTOMATIC_FALLBACK_ORDER.includes(name)).slice(0,4):[], manualMapping, lowestPriceCompare:commonComparison, commonComparison, insurancePrice:order.insurancePrice??null, status: 'waiting', message: '' };
}
function vendorFor(vendors, name) {
  const normalized = String(name || '').trim().toLocaleLowerCase('ko');
  const compact = normalized.replace(/[\s._-]/g, '');
  if (UPHARM_NAMES.has(normalized)) return { name: '신덕(유팜몰 통합 WOS)', url: UPHARM_URL, adapter: 'upharm-wos' };
  if (['티제이팜', '티제이', 'tjp', '다람이'].some(alias => compact.includes(alias))) return { name: '티제이팜(다람이)', url: TJP_URL, adapter: 'tjp-darami' };
  if (['백제약품', '백제', 'ibjp'].some(alias => compact.includes(alias))) return { name: '백제약품', url: BAIKJE_URL, adapter: 'baikje' };
  if (['청원양행', '청원', 'chungone'].some(alias => compact.includes(alias))) return { name: '청원양행', url: CHUNGONE_URL, adapter: 'chungone' };
  if (['지오팜', 'geopharm'].some(alias => compact.includes(alias)) || normalized.includes('geo-pharm')) return { name: '지오팜', url: GEOPHARM_URL, adapter: 'geopharm' };
  return vendors.find(v => String(v.name || '').trim().toLocaleLowerCase('ko') === normalized);
}
function originPattern(value) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('도매처 주소는 http/https URL이어야 합니다.');
  return `${url.protocol}//${url.host}/*`;
}
function waitForTab(tabId, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    let finished = false;
    const done = (error, tab) => {
      if (finished) return;
      finished = true; clearTimeout(timeout); chrome.tabs.onUpdated.removeListener(onUpdated);
      error ? reject(error) : resolve(tab);
    };
    const onUpdated = (updatedId, changeInfo, tab) => { if (updatedId === tabId && changeInfo.status === 'complete') done(null, tab); };
    const timeout = setTimeout(() => done(new Error('도매처 페이지 로딩 시간이 초과되었습니다.')), timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.get(tabId).then(tab => { if (tab.status === 'complete') done(null, tab); }).catch(error => done(error));
  });
}
function mutateGroup(jobId,groupId,mutate){return serializeVendorProgress(()=>mutateGroupUnlocked(jobId,groupId,mutate));}
async function mutateGroupUnlocked(jobId, groupId, mutate) {
  const state = await readState();
  const job = state.jobs.find(x => x.id === jobId); const group = job?.groups.find(x => x.id === groupId);
  if (!group) return;
  assertJobActive(jobId);mutate(group); await writeState(state);
}
function appendJobGroup(jobId,group){return serializeVendorProgress(async()=>{
  const state=await readState(),job=state.jobs.find(item=>item.id===jobId);if(!job)return false;
  assertJobActive(jobId);if(!job.groups.some(item=>item.id===group.id))job.groups.push(structuredClone(group));
  await writeState(state);return true;
});}
function mutateSavedOrder(jobId,groupId,orderId,mutate){return serializeVendorProgress(async()=>{
  const state=await readState(),job=state.jobs.find(item=>item.id===jobId),group=job?.groups.find(item=>item.id===groupId),order=group?.orders.find(item=>item.id===orderId);
  if(!order)return null;mutate(order);await writeState(state);return {job,group,order};
});}
function setGroupFailure(jobId,groupId,error){return serializeVendorProgress(()=>setGroupFailureUnlocked(jobId,groupId,error));}
async function setGroupFailureUnlocked(jobId, groupId, error) {
  const state=await readState();const job=state.jobs.find(x=>x.id===jobId);const group=job?.groups.find(x=>x.id===groupId);if(!group)return;
  const retryable=supplierFallbackReason(error);
  group.status='failed';group.message=error;
  for(const order of group.orders){
    if(['waiting','searching'].includes(order.status)){order.status='failed';order.message=error;order.failureKind=Matcher.failureKind(error);order.stockConfirmed=false;order.retryable=retryable;}
  }
  await writeState(state);
  if(!group.quoteOnly&&!group.comparisonAttempt)for(const order of group.orders.filter(item=>item.status==='failed'))await reportItemToApp(job,order,group.supplier);
}
function notifyVendorTabDisconnected(jobId,groupId,detail){return serializeVendorProgress(()=>notifyVendorTabDisconnectedUnlocked(jobId,groupId,detail));}
async function notifyVendorTabDisconnectedUnlocked(jobId,groupId,detail) {
  const state=await readState(),job=state.jobs.find(item=>item.id===jobId),group=job?.groups.find(item=>item.id===groupId);if(!group)return;
  const orderIds=[];
  for(const order of group.orders){
    if(!['waiting','searching'].includes(order.status))continue;
    order.status='manual_review';order.retryable=false;order.message=`거래처 탭 F5 새로고침 필요: ${String(detail||'재주입 후에도 연결되지 않음').slice(0,240)}`;orderIds.push(String(order.id));
  }
  group.status=orderIds.length?'manual_review':group.status;group.message=orderIds.length?'거래처 탭 응답이 끊겼습니다. F5 새로고침이 필요합니다.':group.message;
  await writeState(state);
  if(orderIds.length&&!group.quoteOnly&&!group.comparisonAttempt&&job.sourceTabId){
    try{await chrome.tabs.sendMessage(job.sourceTabId,{type:'APP_VENDOR_TAB_DISCONNECTED',payload:{jobId,groupId,supplier:group.supplier,orderIds,message:'확장 업데이트 후 거래처 탭을 F5로 새로고침해 주세요.'}});}catch{}
  }
}
async function reportQueueProgressToApp(job,group) {
  if(!job?.sourceTabId||group.quoteOnly||group.comparisonAttempt)return;
  const orderIds=group.orders.filter(order=>['waiting','searching'].includes(order.status)).map(order=>String(order.id));
  try{await chrome.tabs.sendMessage(job.sourceTabId,{type:'APP_QUEUE_PROGRESS',payload:{jobId:job.id,groupId:group.id,supplier:group.supplier,orderIds}});}catch{}
}
function claimUpharmProgress(message,sender){return serializeVendorProgress(()=>claimUpharmProgressUnlocked(message,sender));}
async function claimUpharmProgressUnlocked(message,sender) {
  const state=await readState(),job=state.jobs.find(item=>item.id===message.jobId),group=job?.groups.find(item=>item.id===message.groupId);
  if(job?.stoppedAt||!group||!isUpharmDomainTab(sender.tab)||group.tabId!==sender.tab.id||!message.executionId||group.executionId!==message.executionId)return {ok:false};
  const order=group.orders.find(item=>item.id===message.itemId);if(!order)return {ok:false};
  if(message.phase==='claim'){
    if(order.status!=='waiting')return {ok:false};
    order.status='searching';order.executionId=message.executionId;order.cartStarted=false;group.activeItemId=order.id;order.searchToken='';
  }else{
    if(order.status!=='searching'||order.executionId!==message.executionId||order.cartStarted)return {ok:false};
    if(group.upharmSearchProtocol===1){
      if(group.activeItemId!==order.id)return {ok:false};
      if(message.phase==='search'){
        if(!message.searchToken||!Number.isInteger(message.searchSequence)||message.searchSequence<=Number(group.lastSearchSequence||0)||!String(message.searchTerm||'').trim())return {ok:false};
        group.lastSearchSequence=message.searchSequence;group.searchToken=message.searchToken;order.searchToken=message.searchToken;order.searchSequence=message.searchSequence;order.searchTerm=String(message.searchTerm).slice(0,120);
      }else if(message.phase==='cart'&&(!order.searchToken||message.searchToken!==order.searchToken||message.searchToken!==group.searchToken))return {ok:false};
    }
    if(message.phase==='cart')order.cartStarted=true;
    else if(message.phase!=='search')return {ok:false};
  }
  touchJob(job.id);group.progressAt=Date.now();await writeState(state);await reportQueueProgressToApp(job,group);
  return {ok:true};
}
function interruptUpharmExecution(jobId,groupId,detail,options){return serializeVendorProgress(()=>interruptUpharmExecutionUnlocked(jobId,groupId,detail,options));}
async function interruptUpharmExecutionUnlocked(jobId,groupId,detail,{resume=false}={}) {
  const state=await readState(),job=state.jobs.find(item=>item.id===jobId),group=job?.groups.find(item=>item.id===groupId);if(!group)return [];
  const canResume=resume&&!!group.executionId&&group.upharmClaimProtocol===1;
  group.executionId='';
  const uncertain=group.orders.filter(order=>order.status==='searching');
  for(const order of uncertain){order.status='manual_review';order.retryable=false;order.stockConfirmed=false;order.failureKind='connection_error';order.message='신덕 처리 중 연결이 끊겨 담기 여부를 확인하지 못했습니다. 이 품목은 재전송하지 않았습니다. 장바구니를 확인하세요. ('+detail+')';}
  const waiting=group.orders.filter(order=>order.status==='waiting');
  group.status='manual_review';group.message=canResume&&waiting.length?'신덕 연결 복구 중 · 미실행 품목만 이어서 처리':'신덕 연결 확인 필요 · 미실행 품목은 대기에 유지';
  await writeState(state);
  for(const order of uncertain)await reportItemToApp(job,order,group.supplier);
  if(!canResume&&waiting.length&&job.sourceTabId){try{await chrome.tabs.sendMessage(job.sourceTabId,{type:'APP_VENDOR_TAB_DISCONNECTED',payload:{jobId,groupId,supplier:group.supplier,orderIds:waiting.map(order=>String(order.id)),unexecutedOrderIds:waiting.filter(order=>group.upharmClaimProtocol===1&&!order.cartStarted&&!order.cartCheckpoint).map(order=>String(order.id)),message:'신덕 작업이 중단돼 미실행 품목은 대기에 남겼습니다. 거래처 탭을 확인한 뒤 다시 담기를 눌러주세요.'}});}catch{}}
  return canResume?waiting:[];
}
function stopUpharmQueue(message,sender){return serializeVendorProgress(async()=>{
  const state=await readState(),group=state.jobs.find(job=>job.id===message.jobId)?.groups.find(group=>group.id===message.groupId);
  if(!group||!isUpharmDomainTab(sender.tab)||group.tabId!==sender.tab.id||!message.executionId||group.executionId!==message.executionId)return {ok:false};
  await interruptUpharmExecutionUnlocked(message.jobId,message.groupId,'선행 품목 검색·담김 결과 확인 필요',{resume:false});return {ok:true};
});}
async function waitForUpharmGroup(jobId,groupId,tabId,timeoutMs=180000) {
  let activityAt=Date.now(),signature='',sawLoading=false,reloaded=false;
  const onUpdated=(updatedId,changeInfo)=>{if(updatedId!==tabId)return;if(changeInfo.status==='loading')sawLoading=true;else if(sawLoading&&changeInfo.status==='complete')reloaded=true;};
  chrome.tabs.onUpdated.addListener(onUpdated);
  try{
    while(true){
      assertJobActive(jobId);
      const state=await readState(),job=state.jobs.find(item=>item.id===jobId),group=job?.groups.find(item=>item.id===groupId);
      if(!group||!group.executionId&&group.status==='manual_review')return {done:true};
      if(group.orders.length&&group.orders.every(order=>['carted','failed','login_required','manual_review'].includes(order.status)))return {done:true};
      const current=JSON.stringify([group.progressAt,group.orders.map(order=>[order.id,order.status,order.message])]);
      if(current!==signature){signature=current;activityAt=Date.now();}
      if(reloaded)return {done:false,reloaded:true};
      if(Date.now()-activityAt>=timeoutMs)return {done:false,timeout:true};
      try{const tab=await chrome.tabs.get(tabId);if(tab.status==='loading')sawLoading=true;}
      catch{return {done:false,closed:true};}
      await new Promise(resolve=>setTimeout(resolve,350));
    }
  }finally{chrome.tabs.onUpdated.removeListener(onUpdated);}
}

function isClosedTabMessageChannel(error) { return /message channel closed|asynchronous response by returning true|receiving end does not exist|could not establish connection|거래처 탭 F5 새로고침 필요|frame with id .* removed|tab.*closed/i.test(String(error?.message||error||'')); }
function supplierFallbackReason(detail) { return Matcher.canTryNextSupplier(detail); }
async function setMainWorldDialogInterception(tabId,active,tjpScope=null) {
  await chrome.scripting.executeScript({target:{tabId},world:'MAIN',args:[active,tjpScope],func:(enabled,tjpScope)=>{
    const isTjp=/(^|\.)tjp\.co\.kr$/i.test(location.hostname||'');
    const key='__cloverOrderDialogInterceptionV1';let bridge=window[key];
    if(!bridge){
      bridge={active:false,alert:window.alert.bind(window),confirm:window.confirm.bind(window),originalConfirm:window.confirm};
      Object.defineProperty(window,key,{value:bridge,configurable:false});
      window.alert=function(message){if(!bridge.active)return bridge.alert(message);window.postMessage({source:'cloverorder-dialog-bridge',type:'dialog',kind:'alert',at:Date.now(),message:String(message??'')},location.origin);};
      if(!isTjp)window.confirm=function(message){if(!bridge.active)return bridge.confirm(message);window.postMessage({source:'cloverorder-dialog-bridge',type:'dialog',kind:'confirm',at:Date.now(),message:String(message??'')},location.origin);return false;};
    }
    bridge.active=!!enabled;
    if(!isTjp)return;
    const scopeKey='__cloverOrderTjpCartConfirmV1';
    window[scopeKey]?.dispose();
    if(!enabled||!tjpScope?.token)return;
    // MAIN world only; save the exact function, not a bound/wrapped substitute.
    const original=bridge.originalConfirm||bridge.confirm;
    window.confirm=original;
    const scope={itemId:'',timer:null,original,token:tjpScope.token};
    const emit=(action,extra={})=>window.postMessage({source:'cloverorder-tjp-confirm-status',token:scope.token,itemId:scope.itemId,action,...extra},location.origin);
    const restore=()=>{clearTimeout(scope.timer);window.confirm=original;scope.itemId='';};
    const control=event=>{
      const data=event.data;
      if(event.source!==window||event.origin!==location.origin||data?.source!=='cloverorder-tjp-confirm-control'||data.token!==scope.token)return;
      if(data.action==='restore'){
        if(scope.itemId&&data.itemId!==scope.itemId)return;
        const itemId=scope.itemId||data.itemId;restore();emit('restored',{itemId});return;
      }
      if(data.action!=='arm'||typeof data.itemId!=='string'||!tjpScope.itemIds.includes(data.itemId))return;
      restore();scope.itemId=data.itemId;scope.expiresAt=Date.now()+45000;
      const wrapped=function(message){
        if(!scope.itemId||window.confirm!==wrapped||Date.now()>=scope.expiresAt){restore();return original.call(window,message);}
        const text=String(message??'').normalize('NFKC').replace(/\s+/g,' ').trim();
        const count=center=>{const match=text.match(new RegExp(center+'\\s*센터\\s*에서\\s*(\\d[\\d,]*)\\s*개'));return match?Number(match[1].replace(/,/g,'')):null;};
        const bundang=count('분당'),pyeongtaek=count('평택');
        const allowed=['분당센터','평택센터','출고됩니다'].every(word=>text.replace(/\s/g,'').includes(word))&&!/삭제|취소|결제|주문\s*(?:전송|확정|등록)|발주\s*확정/i.test(text)&&[bundang,pyeongtaek].every(n=>Number.isInteger(n)&&n>=0&&n<=999999);
        if(allowed){emit('shipping',{shipping:{bundang,pyeongtaek},message:text});return true;}
        emit('blocked',{message:'확인창 차단/수동 확인 필요 · '+text.slice(0,500)});return false;
      };
      window.confirm=wrapped;
      scope.timer=setTimeout(()=>{const itemId=scope.itemId;restore();emit('expired',{itemId,message:'티제이팜 출고 확인 구간 시간초과 · 수동 확인 필요'});},45000);
      emit('armed');
    };
    const hide=()=>restore();
    scope.dispose=()=>{restore();window.removeEventListener('message',control);window.removeEventListener('pagehide',hide);};
    window.addEventListener('message',control);window.addEventListener('pagehide',hide);window[scopeKey]=scope;
  }});
}
async function readUpharmSearchState(sender,{searchToken='',searchTerm='',beginSearch=false}={}){
  if(!isUpharmDomainTab(sender.tab))return {ok:false};
  const result=await chrome.scripting.executeScript({target:{tabId:sender.tab.id},world:'MAIN',args:[{searchToken:String(searchToken).slice(0,200),searchTerm:String(searchTerm).slice(0,120),beginSearch:beginSearch===true}],func:arm=>{
    const key='__cloverOrderUpharmSearchProbeV1',jq=window.jQuery;
    const probe=window[key]||(window[key]={sequence:0,requests:new WeakMap(),current:null});
    const normalize=value=>String(value??'').normalize('NFKC').replace(/\s/g,'').toLocaleLowerCase('ko');
    if(arm.beginSearch)probe.current={searchToken:arm.searchToken,term:normalize(arm.searchTerm),requestId:0,completed:false,foreignAfter:false};
    const matches=settings=>{
      const values=[];
      const collect=(value,depth=0)=>{if(depth>3)return;if(value&&typeof value==='object')for(const item of Object.values(value).slice(0,40))collect(item,depth+1);else if(value!==undefined&&value!==null)values.push(normalize(value));};
      if(typeof settings?.data==='string'){try{collect(JSON.parse(settings.data));}catch{try{collect([...new URLSearchParams(settings.data).values()]);}catch{}}}else collect(settings?.data);
      try{collect([...new URL(settings?.url||'',location.href).searchParams.values()]);}catch{}
      return !!probe.current?.term&&values.includes(probe.current.term);
    };
    if(jq?.fn?.on&&probe.jquery!==jq){
      probe.jquery?.(document).off('.cloverOrderUpharmSearch');
      jq(document).on('ajaxSend.cloverOrderUpharmSearch',(event,xhr,settings)=>{
        if(!probe.current||!matches(settings))return;
        const entry={searchToken:probe.current.searchToken,requestId:++probe.sequence};probe.requests.set(xhr,entry);
        probe.current.requestId=entry.requestId;probe.current.completed=false;probe.current.foreignAfter=false;
      });
      jq(document).on('ajaxComplete.cloverOrderUpharmSearch',(event,xhr)=>{
        const entry=probe.requests.get(xhr);if(!entry||!probe.current)return;
        if(entry.searchToken===probe.current.searchToken&&entry.requestId===probe.current.requestId){probe.current.completed=true;probe.current.status=Number(xhr?.status)||0;}
        else if(probe.current.completed)probe.current.foreignAfter=true;
      });
      probe.jquery=jq;
    }
    const current=probe.current;
    return {ok:true,searchToken:current?.searchToken||'',requestId:current?.requestId||0,observed:!!current?.requestId,completed:current?.completed===true,status:current?.status||0,foreignAfter:current?.foreignAfter===true,active:Number(jq?.active)||0,inputValue:document.querySelector('#itemName')?.value??null};
  }});
  return result?.[0]?.result||{ok:false};
}
async function armChungoneSearchProbe(sender,term) {
  if(!isChungoneDomainTab(sender.tab)||!String(term||'').trim())return {ok:false};
  const token=crypto.randomUUID();
  const result=await chrome.scripting.executeScript({target:{tabId:sender.tab.id},world:'MAIN',args:[String(term||'').slice(0,160),token],func:(term,token)=>{
    const key='__cloverOrderChungoneSearchProbeV1',clean=value=>String(value??'').normalize('NFKC').replace(/\s/g,'').toLowerCase();
    let probe=window[key];
    if(!probe){
      probe=window[key]={current:null,sequence:0};
      const matches=(url,body)=>{
        const values=[],collect=(value,depth=0)=>{if(value&&typeof value==='object'&&depth<3)for(const v of Object.values(value))collect(v,depth+1);else values.push(clean(value));};
        try{values.push(...[...new URL(url,location.href).searchParams.values()].map(clean));}catch{}
        if(typeof body==='string'){try{collect(JSON.parse(body));}catch{try{values.push(...[...new URLSearchParams(body).values()].map(clean));}catch{}}}
        else if(body?.values)try{values.push(...[...body.values()].map(clean));}catch{}
        else collect(body);
        return probe.current&&values.includes(probe.current.term);
      };
      const begin=()=>{const active=probe.current;if(!active)return null;active.requestId=++probe.sequence;window.postMessage({source:'cloverorder-chungone-search',token:active.token,started:true,completed:false},location.origin);return {...active};};
      const finish=(active,status,body)=>{
        if(!active||probe.current?.token!==active.token||probe.current?.requestId!==active.requestId)return;
        window.postMessage({source:'cloverorder-chungone-search',token:active.token,started:true,completed:true,status:Number(status)||0,hasBody:typeof body==='string'&&body.trim().length>0,loginRequired:/로그인(?:이)?\s*필요|type\s*=\s*["']password["']/i.test(body||'')},location.origin);
      };
      const proto=window.XMLHttpRequest?.prototype;
      if(proto){
        const open=proto.open,send=proto.send,urls=new WeakMap();
        proto.open=function(method,url,...rest){urls.set(this,url);return open.call(this,method,url,...rest);};
        proto.send=function(body){
          const active=matches(urls.get(this),body)?begin():null;
          if(active)this.addEventListener('loadend',()=>{let text='';try{text=this.responseText;}catch{}finish(active,this.status,text);},{once:true});
          return send.call(this,body);
        };
      }
      if(typeof window.fetch==='function'){
        const fetch=window.fetch;
        window.fetch=function(input,options){
          const active=matches(typeof input==='string'?input:input?.url,options?.body)?begin():null;
          const pending=fetch.apply(this,arguments);
          if(active)void pending.then(response=>{try{return response.clone().text().then(body=>finish(active,response.status,body),()=>finish(active,response.status,''));}catch{finish(active,response.status,'');}},()=>finish(active,0,'')).catch(()=>{});
          return pending;
        };
      }
      window.addEventListener('message',event=>{if(event.source===window&&event.origin===location.origin&&event.data?.source==='cloverorder-chungone-search-control'&&event.data.token===probe.current?.token)probe.current=null;});
    }
    probe.current={term:clean(term),token,requestId:0};return {ok:true,token};
  }});
  return result?.[0]?.result||{ok:false};
}

async function readGeoSearchState(sender,{beginSearch=false,searchTerm='',token=''}={}){
  if(!isGeopharmDomainTab(sender.tab))return {ok:false};
  const searchToken=beginSearch?crypto.randomUUID():String(token);
  const result=await chrome.scripting.executeScript({target:{tabId:sender.tab.id},world:'MAIN',args:[{beginSearch,searchTerm:String(searchTerm).slice(0,160),token:searchToken}],func:arm=>{
    const key='__cloverOrderGeoSearchProbeV1',clean=value=>String(value??'').normalize('NFKC').replace(/\s/g,'').toLocaleLowerCase('ko');
    const probe=window[key]||(window[key]={sequence:0,current:null,active:0});
    const values=(url,body)=>{
      const entries=[],collect=(value,depth=0)=>{if(depth>3)return;if(value&&typeof value==='object')for(const child of Object.values(value).slice(0,40))collect(child,depth+1);else entries.push(clean(value));};
      try{entries.push(...[...new URL(url,location.href).searchParams.values()].map(clean));}catch{}
      if(typeof body==='string'){try{collect(JSON.parse(body));}catch{try{entries.push(...[...new URLSearchParams(body).values()].map(clean));}catch{}}}
      else if(body?.values)try{entries.push(...[...body.values()].map(clean));}catch{}
      else collect(body);
      return entries;
    };
    if(!probe.installed){
      probe.installed=true;
      const begin=(url,body)=>{
        const current=probe.current;if(!current)return null;
        let path='';try{path=new URL(url,location.href).pathname;}catch{}
        const matched=values(url,body).includes(current.term),related=matched||!!current.path&&path===current.path;
        if(!related)return null;
        const entry={token:current.token,id:++probe.sequence,path,matched};probe.active++;
        if(matched){current.requestId=entry.id;current.path=path;current.completed=false;current.foreignAfter=false;}
        return entry;
      };
      const finish=(entry,status)=>{
        if(!entry)return;probe.active=Math.max(0,probe.active-1);
        const current=probe.current;if(!current)return;
        if(entry.matched&&entry.token===current.token&&entry.id===current.requestId){current.completed=true;current.status=Number(status)||0;}
        else if(entry.path===current.path)current.foreignAfter=true;
      };
      const proto=window.XMLHttpRequest?.prototype;
      if(proto){const open=proto.open,send=proto.send,urls=new WeakMap();
        proto.open=function(method,url,...rest){urls.set(this,url);return open.call(this,method,url,...rest);};
        proto.send=function(body){const entry=begin(urls.get(this),body);if(entry)this.addEventListener('loadend',()=>finish(entry,this.status),{once:true});return send.call(this,body);};
      }
      if(typeof window.fetch==='function'){
        const fetch=window.fetch;
        window.fetch=function(input,options){const entry=begin(typeof input==='string'?input:input?.url,options?.body),pending=fetch.apply(this,arguments);if(entry)void pending.then(response=>finish(entry,response.status),()=>finish(entry,0));return pending;};
      }
      // Geo can submit its search form directly into the list iframe instead of AJAX.
      const formBegin=form=>{
        const current=probe.current,frame=document.querySelector('#item_list_iframe');
        if(!current||!frame||form!==document.querySelector('form[name="f2"]'))return;
        let data;try{data=new FormData(form);}catch{return;}
        if(!values(form.action,data).includes(current.term))return;
        const target=form.target;if(!target||![frame.name,frame.id].includes(target))return;
        const doc=frame.contentDocument;
        current.requestId=++probe.sequence;current.completed=false;current.navigation={frame,before:doc,id:current.requestId,token:current.token,unloaded:false};
        try{frame.contentWindow.addEventListener('pagehide',()=>{if(probe.current?.navigation?.before===doc)probe.current.navigation.unloaded=true;},{once:true});}catch{}
      };
      document.addEventListener('submit',event=>formBegin(event.target),true);
      const nativeSubmit=window.HTMLFormElement?.prototype.submit;
      if(nativeSubmit)window.HTMLFormElement.prototype.submit=function(){formBegin(this);return nativeSubmit.call(this);};
    }
    if(arm.beginSearch)probe.current={token:arm.token,term:clean(arm.searchTerm),requestId:0,completed:false,status:0,foreignAfter:false};
    const current=probe.current;
    if(!current||current.token!==arm.token)return {ok:false};
    const nav=current.navigation;
    if(nav&&nav.id===current.requestId){
      try{const doc=nav.frame.contentDocument,urlMatches=values(doc.URL).includes(current.term);
        if(doc!==nav.before&&doc.readyState==='complete'&&(urlMatches||nav.unloaded)){current.completed=true;current.status=200;}
      }catch{}
    }
    return {ok:true,token:current.token,requestId:current.requestId,completed:current.completed,status:current.status,foreignAfter:current.foreignAfter,active:Math.max(probe.active,Number(window.jQuery?.active)||0)};
  }});
  return result?.[0]?.result||{ok:false};
}

async function readTjpSearchState(sender,{searchTerm='',beginSearch=false}={}){
  if(!isTjpDomainTab(sender.tab))return {ok:false,reason:'티제이팜 탭에서만 확인할 수 있습니다.'};
  const results=await chrome.scripting.executeScript({target:{tabId:sender.tab.id},world:'MAIN',args:[{searchTerm:String(searchTerm).slice(0,120),beginSearch:beginSearch===true}],func:(arm={})=>{
    const jq=window.jQuery,table=document.querySelector('#table_id_1');
    const settings=Array.from(jq?.fn?.dataTable?.settings||jq?.fn?.dataTableSettings||[]).find(item=>item.nTable===table);
    const key='__cloverOrderTjpSearchProbeV1';
    let probe=window[key];
    if(!probe){probe={started:0,completed:0};Object.defineProperty(window,key,{value:probe});}
    if(!probe.xhrIds){probe.xhrIds=new WeakMap();probe.nextXhr=0;probe.responses=0;probe.tableErrors=0;}
    if(!Number.isFinite(probe.draws))probe.draws=0;
    const queryKey=value=>String(value??'').normalize('NFKC').replace(/\s/g,'').toLocaleLowerCase('ko');
    if(!probe.requests)probe.requests=new Map();
    if(arm.beginSearch){probe.searchTerm=queryKey(arm.searchTerm);probe.targetXhr=null;probe.generation=(probe.generation||0)+1;probe.beginTableXhr=settings?.jqXHR;}
    const matchesSearch=settings=>{
      if(!probe.searchTerm)return false;
      const values=[],data=settings?.data;
      const collect=(value,depth=0)=>{
        if(typeof value==='string'||typeof value==='number')values.push(value);
        else if(value&&typeof value==='object'&&depth<2)for(const child of Object.values(value).slice(0,30))collect(child,depth+1);
      };
      if(typeof data==='string'&&data.length<=200000){
        try{collect(JSON.parse(data));}catch{try{values.push(...new URLSearchParams(data).values());}catch{}}
      }else if(data&&typeof data==='object')collect(data);
      try{values.push(...new URL(settings?.url||'',location.href).searchParams.values());}catch{}
      return values.some(value=>queryKey(value)===probe.searchTerm);
    };
    const xhrId=xhr=>{if(!xhr||typeof xhr!=='object')return 0;if(!probe.xhrIds.has(xhr))probe.xhrIds.set(xhr,++probe.nextXhr);return probe.xhrIds.get(xhr);};
    const resultSetSummary=value=>{
      const type=v=>v===null?'null':Array.isArray(v)?'array':typeof v,safeKey=key=>/password|token|auth|secret|cookie|^\d{6}/i.test(key)?'[제외]':String(key).slice(0,60);
      const summary={type:type(value),keys:[],arrays:[]};
      if(typeof value==='string'&&value.length<=2000000){try{value=JSON.parse(value);summary.decodedType=type(value);}catch{return summary;}}
      if(value&&typeof value==='object'&&!Array.isArray(value))summary.keys=Object.keys(value).slice(0,16).map(safeKey);
      const visit=(node,path,depth=0)=>{if(Array.isArray(node)){summary.arrays.push({path,rows:node.length});return;}if(node&&typeof node==='object'&&depth<3)for(const [key,child] of Object.entries(node).slice(0,16))visit(child,path+'.'+safeKey(key),depth+1);};
      visit(value,'ResultSet');summary.arrays=summary.arrays.slice(0,12);return summary;
    };
    const describe=(xhr,json,hasJson,depth=0)=>{
      let kind='unobserved',rows=null,resultSet=null;
      if(hasJson){
        if(json===null)kind='null';
        else if(Array.isArray(json)){kind='array';rows=json.length;}
        else if(json&&typeof json==='object'){
          if(depth<2&&Object.prototype.hasOwnProperty.call(json,'d')){
            let nested=json.d;
            if(typeof nested==='string'&&nested.length<=2000000){try{nested=JSON.parse(nested);}catch{return {xhrId:xhrId(xhr),status:Number(xhr?.status)||0,complete:xhr?.readyState===4,kind:'invalid_json',rows:null};}}
            return describe(xhr,nested,true,depth+1);
          }
          const data=Array.isArray(json.data)?json.data:Array.isArray(json.aaData)?json.aaData:null;
          if(Object.prototype.hasOwnProperty.call(json,'ResultSet')){
            resultSet=resultSetSummary(json.ResultSet);
            kind=resultSet.type==='null'||resultSet.decodedType==='null'?'null':resultSet.arrays.length===1?'array':'object';
            rows=kind==='array'?resultSet.arrays[0].rows:null;
          }else{kind=data?'array':('data' in json&&json.data===null||'aaData' in json&&json.aaData===null)?'null':'object';rows=data?.length??null;}
        }else kind='invalid_json';
      }else if(typeof xhr?.responseText==='string'&&xhr.responseText.length){
        if(xhr.responseText.length>2000000)kind='unobserved';
        else {try{return describe(xhr,JSON.parse(xhr.responseText),true);}catch{kind='invalid_json';}}
      }
      const shape=json&&typeof json==='object'&&!Array.isArray(json)?{...(resultSet?{StatusCode:{type:typeof json.StatusCode},ResultSet:resultSet}:{}),keys:Object.keys(json).slice(0,16).map(key=>/password|token|auth|secret|cookie|^\d{6}/i.test(key)?'[제외]':String(key).slice(0,60)),collections:Object.entries(json).filter(([,value])=>Array.isArray(value)||value===null).slice(0,12).map(([key,value])=>({key:/password|token|auth|secret|cookie/i.test(key)?'[제외]':String(key).slice(0,60),type:value===null?'null':'array',rows:Array.isArray(value)?value.length:null}))}:null;
      return {xhrId:xhrId(xhr),status:Number(xhr?.status)||0,complete:xhr?.readyState===4,kind,rows,...(shape?{shape}:{})};
    };
    if(jq?.fn?.on&&(probe.jquery!==jq||probe.listenerProtocol!==3||probe.table!==table)){
      if(probe.jquery)probe.jquery(document).off('.cloverOrderSearchProbe');
      jq(document).on('ajaxSend.cloverOrderSearchProbe',(event,xhr,request)=>{
        probe.started++;if(!xhr)return;const search=matchesSearch(request),id=xhrId(xhr);let path='';
        try{path=new URL(request?.url||'',location.href).pathname.replace(/\/[A-Za-z0-9_-]{24,}(?=\/|$)/g,'/[제외]');}catch{}
        probe.requests.set(id,{xhr,path,search,startedAt:Date.now(),generation:probe.generation||0});
        if(search)probe.targetXhr=xhr;
        for(const [oldId,entry] of probe.requests)if(probe.requests.size>80&&entry.xhr.readyState===4)probe.requests.delete(oldId);
      });
      jq(document).on('ajaxComplete.cloverOrderSearchProbe',(event,xhr)=>{probe.completed++;if(xhr&&xhr===probe.targetXhr){probe.responses++;probe.lastResponse=describe(xhr,xhr.responseJSON,xhr.responseJSON!==undefined);}});
      jq(document).on('xhr.dt.cloverOrderSearchProbe',(event,settings,json,xhr)=>{
        if(settings?.nTable!==table)return;
        probe.responses++;probe.lastResponse=describe(xhr,json,json!==undefined);
        if(xhr===probe.targetXhr||!probe.targetXhr&&xhr===settings.jqXHR&&xhr!==probe.beginTableXhr)probe.tableResponseGeneration=probe.generation;
      });
      jq(document).on('draw.dt.cloverOrderSearchProbe',(event,settings)=>{if(settings?.nTable===table){probe.draws++;probe.drawResponseId=probe.lastResponse?.xhrId||0;}});
      jq(document).on('error.dt.cloverOrderSearchProbe',(event,settings)=>{if(settings?.nTable===table)probe.tableErrors++;});
      probe.jquery=jq;probe.table=table;probe.listenerProtocol=3;
    }

    const xhrState=Number(settings?.jqXHR?.readyState),xhrPending=xhrState>0&&xhrState<4;
    const processing=!!settings&&(settings.bDrawing===true||settings.bInitialised===false||settings._bInitComplete===false||xhrPending);
    const xhr=settings?.jqXHR,complete=xhr?.readyState===4;
    const observed=complete?describe(xhr,xhr?.responseJSON,xhr?.responseJSON!==undefined):null;
    const response=probe.lastResponse&&(!observed||probe.lastResponse.xhrId>=observed.xhrId)?probe.lastResponse:observed;
    const pending=[...probe.requests.entries()].filter(([,entry])=>entry.xhr.readyState!==4).map(([id,entry])=>({xhrId:id,path:entry.path,role:entry.search?'search':'non_search',status:Number(entry.xhr.status)||0,readyState:Number(entry.xhr.readyState)||0,elapsedMs:Math.max(0,Date.now()-entry.startedAt)}));
    const activeSearchRequests=pending.filter(entry=>entry.role==='search').length;
    const own=probe.requests.get(response?.xhrId),currentResponse=!!probe.generation&&(own?.search&&own.generation===probe.generation&&probe.targetXhr===own.xhr||probe.tableResponseGeneration===probe.generation&&response?.xhrId===probe.lastResponse?.xhrId);
    const searchSettled=!!(currentResponse&&response?.complete&&response.status>=200&&response.status<300&&probe.drawResponseId===response.xhrId&&!xhrPending&&(!probe.targetXhr||probe.targetXhr.readyState===4)&&activeSearchRequests===0);
    return {ok:true,searchSettled,activeSearchRequests,pendingRequests:pending.slice(0,12),unattributedActive:Math.max(0,(Number(jq?.active)||0)-pending.length),documentReady:document.readyState==='complete',jqueryPresent:typeof jq==='function',jqueryActive:Number.isFinite(jq?.active)?Number(jq.active):null,tableKnown:!!settings,processing,searchPending:!!probe.targetXhr&&probe.targetXhr.readyState!==4,tableRequestPending:xhrPending,started:probe.started,completed:probe.completed,responseSequence:probe.responses,drawSequence:probe.draws,tableErrors:probe.tableErrors,response:response||null};
  }});
  return results?.[0]?.result||{ok:false,reason:'검색 요청 상태를 읽지 못했습니다.'};
}
async function reportItemToApp(job,order,supplier) {
  if(!job?.sourceTabId)return;
  try{await chrome.tabs.sendMessage(job.sourceTabId,{type:'APP_ITEM_STATUS',payload:{jobId:job.id,orderId:order.id,supplier:supplier||order.supplier,status:order.status,message:order.message||'',retryable:!!order.retryable,failureKind:order.failureKind||Matcher.failureKind(order.message,order.status),stockConfirmed:order.stockConfirmed===true,cartConfirmed:order.cartConfirmed===true,attemptedSuppliers:order.attemptedSuppliers||[],stockAvailable:Number.isFinite(order.stockAvailable)?order.stockAvailable:null,priceComparison:order.priceComparison||null,comparisonDiagnostics:order.comparisonDiagnostics||[],cartTimings:order.cartTimings||null,searchToken:order.searchToken||'',searchSequence:order.searchSequence||0,searchTerm:order.searchTerm||'',comparisonComplete:order.comparisonComplete===true,executionVersion:order.executionVersion||job.executionVersion||'unknown',cartProof:order.cartProof||null,code:order.code,pack:order.pack,quantity:order.quantity,candidates:Array.isArray(order.matchCandidates)?order.matchCandidates:[]}});}catch{}
}
function setGroupLoginRequired(jobId,groupId,message){return serializeVendorProgress(()=>setGroupLoginRequiredUnlocked(jobId,groupId,message));}
async function setGroupLoginRequiredUnlocked(jobId, groupId, message) {
  const state=await readState();const job=state.jobs.find(x=>x.id===jobId);const group=job?.groups.find(x=>x.id===groupId);if(!group)return;
  group.status='login_required';group.message=message;
  group.orders.forEach(order=>{if(['waiting','searching'].includes(order.status)){order.status='login_required';order.message=message;}});
  await writeState(state);
  if(!group.quoteOnly&&!group.comparisonAttempt)for(const order of group.orders.filter(item=>item.status==='login_required'))await reportItemToApp(job,order,group.supplier);
}
function isUpharmSimpleOrderTab(tab) {
  try { return new URL(tab.url).pathname.toLocaleLowerCase('en').includes('/wosn/shop/cust/simpleorder'); }
  catch { return false; }
}
function isUpharmHomeTab(tab) {
  try { return /^\/wosn\/shop\/home\/?$/i.test(new URL(tab.url).pathname); }
  catch { return false; }
}
function isUnavailableWholesaleReceiver(error) {
  return /receiving end does not exist|could not establish connection|no receiver|message (?:port|channel) closed|asynchronous response.*channel closed|matcher-core\.js is not loaded|extension context invalidated/i.test(String(error?.message||error||''));
}
async function injectWholesaleScripts(tabId) {
  await chrome.scripting.executeScript({target:{tabId},files:['matcher-core.js','wholesale-content.js']});
}
async function prepareWholesaleTabForRetry(tabId) {
  for(let attempt=0;attempt<2;attempt++){
    try{
      let tab=await chrome.tabs.get(tabId);
      const blank=!String(tab.url||'').trim()||/^about:blank(?:#.*)?$/i.test(String(tab.url||''));
      if(tab.discarded||blank){await chrome.tabs.reload(tabId);tab=await waitForTab(tabId,60000);}
      else if(tab.status!=='complete')tab=await waitForTab(tabId,60000);
      await injectWholesaleScripts(tabId);
      const ping=await chrome.tabs.sendMessage(tabId,{type:'PING'});
      if(!ping?.ok)throw new Error('거래처 content script PING 응답을 확인하지 못했습니다.');
      if(ping.version&&chrome.runtime.getManifest?.().version&&ping.version!==chrome.runtime.getManifest().version)throw new Error('거래처 실행 모듈이 이전 버전입니다. 진행 중인 담기 확인 후 거래처 탭을 F5로 새로고침하세요.');
      return ping;
    }catch(error){
      if(attempt||!(/PING|frame.*(?:removed|not found)|no frame/i.test(String(error?.message||''))||isUnavailableWholesaleReceiver(error)))throw error;
      await new Promise(resolve=>setTimeout(resolve,350));
    }
  }
}
function comparisonResponseDeadline(promise,timeoutMs=90000) {
  let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('비교 조회 응답 시간초과 · 새로고침 필요')),timeoutMs);})]).finally(()=>clearTimeout(timer));
}
async function reconnectGeoComparison(tabId,message){
  assertJobActive(message.jobId);
  const tab=await chrome.tabs.get(tabId);
  if(!tab||tab.discarded||!tab.url||/^(?:about:blank|chrome:|edge:)/i.test(tab.url)||!isGeopharmDomainTab(tab))throw new Error('지오팜 탭 비정상/새로고침 필요');
  if(isLoginUrl(tab.url))throw new Error('[지오팜] 로그인이 필요합니다.');
  await chrome.tabs.reload(tabId);await waitForTab(tabId,15000);await prepareWholesaleTabForRetry(tabId);
  const check=await comparisonResponseDeadline(chrome.tabs.sendMessage(tabId,{type:'CHECK_VENDOR_LOGIN',adapter:'geopharm'}),10000);
  if(check?.loginRequired)throw new Error('[지오팜] 로그인이 필요합니다.');
  if(check?.empty||check?.ready===false)throw new Error('지오팜 탭 비정상/새로고침 필요');
  assertJobActive(message.jobId);return comparisonResponseDeadline(chrome.tabs.sendMessage(tabId,{...message,comparisonReconnect:true}));
}
async function sendWholesaleMessage(tabId,message) {
  if(message?.jobId)assertJobActive(message.jobId);
  const baekjeRead=message?.type==='RUN_VENDOR_QUEUE'&&message.quoteOnly===true&&message.adapter==='baikje'&&message.orders?.every(order=>order.commonComparison);
  const baekjeTimeout=reason=>({ok:true,quotes:[],diagnostics:[],comparisonChecks:(message.orders||[]).map(order=>({orderId:order.id,supplier:String(message.supplier||'백제약품'),status:'failed',kind:'query_timeout',reason,attempts:[{term:String(order.name||''),phase:'background_response_timeout'}],rawRowCount:null,parsedRowCount:null,structure:[],screen:{unavailable:true,path:'',frameCount:null,loadingElements:[],resultTextLength:null,resultTextSummary:'content 응답 없음'}}))});
  const geoRead=message?.type==='RUN_VENDOR_QUEUE'&&message.quoteOnly===true&&message.adapter==='geopharm'&&message.orders?.every(order=>order.commonComparison);
  try { return await (message?.quoteOnly?comparisonResponseDeadline(chrome.tabs.sendMessage(tabId,message),baekjeRead?60000:90000):chrome.tabs.sendMessage(tabId,message)); }
  catch (error) {
    if(message?.jobId)assertJobActive(message.jobId);
    if(baekjeRead&&(isClosedTabMessageChannel(error)||/시간초과|time.?out|message port closed/i.test(String(error?.message||error))))return baekjeTimeout('백제약품 query_timeout · 60초 조회 응답 미완료 또는 메시지 채널 종료 · 새로고침 후 확인 필요');
    if(geoRead&&isClosedTabMessageChannel(error))return reconnectGeoComparison(tabId,message);
    if(!isUnavailableWholesaleReceiver(error))throw error;
    // A disconnected receiver may have already clicked a basket button. Never
    // replay a whole queue; only read-only/preflight messages can be retried.
    if(message?.type==='RUN_VENDOR_QUEUE')throw error;
    try { await prepareWholesaleTabForRetry(tabId); }
    catch (recoveryError) { throw new Error(`거래처 탭 F5 새로고침 필요: 자동 복구 실패 (${recoveryError?.message||'알 수 없는 오류'})`); }
    try { return await chrome.tabs.sendMessage(tabId,message); }
    catch (retryError) {
      if(isUnavailableWholesaleReceiver(retryError))throw new Error(`거래처 탭 F5 새로고침 필요: 재주입 후에도 수신기가 없습니다 (${retryError?.message||'Receiving end does not exist'})`);
      throw retryError;
    }
  }
}
function storeChungoneCheckpoint(message,sender){return storeVendorCartCheckpoint({...message,adapter:'chungone'},sender);}
function storeVendorCartCheckpoint(message,sender){return serializeVendorProgress(async()=>{
  const state=await readState(),job=state.jobs.find(item=>item.id===message.jobId),group=job?.groups.find(item=>item.id===message.groupId),item=group?.orders.find(item=>item.id===message.itemId);
  const vendor=group&&vendorFor(state.vendors,group.vendorKey||group.supplier);
  const checker={'chungone':isChungoneDomainTab,'baikje':isBaekjeDomainTab,'tjp-darami':isTjpDomainTab,'upharm-wos':isUpharmDomainTab,'geopharm':isGeopharmDomainTab}[message.adapter];
  const sourceMatches=!!checker&&checker(sender.tab);
  if(job?.stoppedAt||!item||!sourceMatches||vendor?.adapter!==message.adapter||group.tabId!==sender.tab.id||!Array.isArray(message.snapshot?.rows))return {ok:false};
  if(group.upharmSearchProtocol===1&&(group.executionId!==message.executionId||group.activeItemId!==item.id||!item.cartStarted||!item.searchToken||message.searchToken!==item.searchToken||message.searchToken!==group.searchToken))return {ok:false};
  const selected=Matcher.withCartSelection(item,message.selection);
  if(selected!==item)item.aliases=selected.aliases;
  if(item.commonComparison&&(item.comparisonComplete!==true||!item.comparisonSelection))return {ok:false};
  const identity=Matcher.comparison.cartOrder(item);
  const rows=message.snapshot.rows.filter(row=>Matcher.comparison.rowIdentity(row,{...item,selectionVerified:true}));
  const catalogSelection=message.adapter==='chungone'&&selected!==item?{name:String(message.selection.name||''),code:Matcher.normalizeCode(message.selection.code),pack:String(message.selection.pack||'')}:null;
  const checkpoint={...(catalogSelection?{catalogSelection}:{}),tabId:sender.tab.id,order:{id:item.id,name:item.name,aliases:item.aliases||[],code:item.code,pack:item.pack,quantity:item.quantity,selectionVerified:true},snapshot:{rows},...(item.commonComparison?{comparisonIdentity:identity}:{}),at:Date.now()};
  item.cartCheckpoint=checkpoint;await writeState(state);
  chungoneCartCheckpoints.set(chungoneCheckpointKey(message.jobId,message.groupId,message.itemId),checkpoint);
  return {ok:true};
});}
async function confirmedCartResults(queries,sender){
  if(!trustedAppSender(sender))return [];
  const state=await readState(),results=[];
  for(const query of (Array.isArray(queries)?queries:[]).slice(0,250)){
    const job=state.jobs.find(item=>item.id===query.jobId);if(!job)continue;
    const group=job.groups.find(group=>!group.quoteOnly&&group.orders.some(order=>order.id===query.orderId&&order.cartProof?.kind==='quantity_delta'));
    const order=job.compareOrders?.find(item=>item.id===query.orderId&&item.cartProof?.kind==='quantity_delta')||group?.orders.find(item=>item.id===query.orderId);
    if(order?.status!=='carted'||order.cartConfirmed!==true||order.cartProof?.kind!=='quantity_delta'||Matcher.normalizeCode(order.code)!==Matcher.normalizeCode(query.code)||String(order.pack||'').normalize('NFKC').trim()!==String(query.pack||'').normalize('NFKC').trim()||Number(order.quantity)!==Number(query.quantity))continue;
    results.push({jobId:job.id,orderId:order.id,supplier:order.supplier||group?.supplier,status:'carted',cartConfirmed:true,cartProof:order.cartProof,executionVersion:order.executionVersion||job.executionVersion||'unknown',message:order.message||'거래처 담기 완료 결과를 다시 반영했습니다.',code:order.code,pack:order.pack,quantity:order.quantity});
  }
  return results;
}
function chungoneCheckpointKey(jobId,groupId,itemId){return `${String(jobId)}:${String(groupId)}:${String(itemId)}`;}
function chungoneSnapshotConfirmsAdd(before,after,order){return Matcher.confirmsCartSnapshotAdd(before,after,order);}
async function recoverChungoneReload(tabId,jobId,groupId,orders){
  await waitForTab(tabId,60000);
  await injectWholesaleScripts(tabId);
  const latest=await readState(),currentGroup=latest.jobs.find(job=>job.id===jobId)?.groups.find(group=>group.id===groupId);
  const active=(orders||[]).map(order=>currentGroup?.orders.find(item=>item.id===order.id)||order).filter(order=>!(order.status==='carted'&&order.cartConfirmed===true));
  const targets=active.map(order=>chungoneCartCheckpoints.get(chungoneCheckpointKey(jobId,groupId,order.id))||order.cartCheckpoint).filter(Boolean);
  let state=null,lastError=null;const deadline=Date.now()+30000;
  while(Date.now()<deadline){
    try{state=await chrome.tabs.sendMessage(tabId,{type:'GET_CHUNGONE_ORDER_SNAPSHOT'});if(state?.ok&&state.snapshot&&targets.every(checkpoint=>chungoneSnapshotConfirmsAdd(checkpoint.snapshot,state.snapshot,checkpoint.order)))break;}
    catch(error){lastError=error;}
    await new Promise(resolve=>setTimeout(resolve,350));
  }
  if(!state?.snapshot)throw new Error(`청원양행 리로드 후 주문내역을 다시 읽지 못했습니다. ${lastError?.message||state?.error||''}`.trim());
  const confirmed=[],uncertain=[],recoveryEvidence=new Map();
  for(const supplied of orders||[]){
    const order=currentGroup?.orders.find(item=>item.id===supplied.id)||supplied;
    if(order.status==='carted'&&order.cartConfirmed===true)continue;
    const key=chungoneCheckpointKey(jobId,groupId,order.id),checkpoint=chungoneCartCheckpoints.get(key)||order.cartCheckpoint;
    if(!checkpoint||checkpoint.tabId!==tabId){uncertain.push(order);continue;}
    if(chungoneSnapshotConfirmsAdd(checkpoint.snapshot,state.snapshot,checkpoint.order||order)){confirmed.push(order);recoveryEvidence.set(order.id,checkpoint.snapshot);}
    else uncertain.push(order);
    chungoneCartCheckpoints.delete(key);
  }
  for(const order of confirmed)await updateItemStatus({type:'ITEM_STATUS',jobId,groupId,itemId:order.id,status:'carted',cartConfirmed:true,cartEvidence:{before:recoveryEvidence.get(order.id),after:state.snapshot,selectionVerified:true},retryable:false,message:'청원양행 ASP 페이지 리로드 후 주문내역 전후 스냅샷에서 품목 추가를 확인했습니다. 주문확정은 실행하지 않았습니다.'},{tab:{id:tabId}});
  if(uncertain.length){
    const detail='청원양행 페이지가 리로드되어 주문내역을 재확인했지만 품목 수량 증가를 확정하지 못했습니다. 중복 담기 방지를 위해 장바구니를 확인하세요.';
    for(const order of uncertain)await updateItemStatus({type:'ITEM_STATUS',jobId,groupId,itemId:order.id,status:'manual_review',cartConfirmed:false,retryable:false,message:detail},{tab:{id:tabId}});
  }
  return {ok:true,recoveredAfterReload:true,confirmed:confirmed.length,uncertain:uncertain.length};
}
async function isUpharmSimpleOrderSurface(tab) {
  if(isUpharmSimpleOrderTab(tab))return true;
  if(!isUpharmDomainTab(tab)||tab.status!=='complete')return false;
  try {
    const state=await sendWholesaleMessage(tab.id,{type:'CHECK_UPHARM_ORDER_TABLE'});
    return !!(state?.tableReady||state?.searchReady);
  } catch { return false; }
}
function isTjpDomainTab(tab) {
  try { const url=new URL(tab.url);return url.protocol==='https:'&&(url.hostname==='tjp.co.kr'||url.hostname.endsWith('.tjp.co.kr')); }
  catch { return false; }
}
function isTjpOrderTab(tab) {
  try { return isTjpDomainTab(tab)&&new URL(tab.url).pathname.toLocaleLowerCase('en').startsWith('/order/'); }
  catch { return false; }
}
function isUpharmLoginTab(tab) {
  try { return /login|signin|memberlogin/i.test(new URL(tab.url).pathname); }
  catch { return false; }
}
function isBaekjeDomainTab(tab) {
  try { const url=new URL(tab.url),host=url.hostname.toLocaleLowerCase('en');return url.protocol==='https:'&&(host==='ibjp.co.kr'||host.endsWith('.ibjp.co.kr')); }
  catch { return false; }
}
function isBaekjeOrderTab(tab) {
  try { return isBaekjeDomainTab(tab)&&new URL(tab.url).pathname.toLocaleLowerCase('en').startsWith('/dist/comord'); }
  catch { return false; }
}
async function getReusableBaekjeTab() {
  const tabs=await chrome.tabs.query({});
  const matching=tabs.filter(isBaekjeDomainTab);
  return matching.find(isBaekjeOrderTab)||matching[0]||null;
}
function isChungoneDomainTab(tab) {
  try { const url=new URL(tab.url);return url.protocol==='https:'&&url.hostname.toLocaleLowerCase('en')==='p.chungone.co.kr'; }
  catch { return false; }
}
function isChungoneOrderTab(tab) {
  try { return isChungoneDomainTab(tab)&&new URL(tab.url).pathname.toLocaleLowerCase('en').startsWith('/order/order_list.asp'); }
  catch { return false; }
}
function isGeopharmDomainTab(tab) {
  try { const url=new URL(tab.url);return url.protocol==='https:'&&url.hostname.toLocaleLowerCase('en')==='orderpharm.geo-pharm.com'; }
  catch { return false; }
}
function isGeopharmOrderTab(tab) {
  try { return isGeopharmDomainTab(tab)&&new URL(tab.url).pathname.toLocaleLowerCase('en').startsWith('/pharmorder/order.php'); }
  catch { return false; }
}
async function getReusableSupplierTab(matches,preferred) {
  const tabs=await chrome.tabs.query({});
  const matching=tabs.filter(matches);
  return matching.find(preferred)||matching[0]||null;
}
function isUpharmDomainTab(tab) {
  try {
    const url = new URL(tab.url);
    return url.protocol === 'https:' && (url.hostname === 'upharmmall.co.kr' || url.hostname.endsWith('.upharmmall.co.kr'));
  } catch { return false; }
}
async function inspectUpharmOrderTable(tab) {
  if (isUpharmLoginTab(tab)) return { loginRequired: true, tab };
  if (tab.status !== 'complete') return { loginRequired: false, tableReady: false, tab };
  const state = await sendWholesaleMessage(tab.id, { type: 'CHECK_UPHARM_ORDER_TABLE' });
  return { ...state, tab };
}
async function invokeUpharmShindeokMainWorld(tabId) {
  const results = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: () => {
    if (typeof window.RedirectWos === 'function') {
      window.RedirectWos('SD');
      return true;
    }
    const item = [...document.querySelectorAll('.submenu li[onclick],li[onclick]')].find(el => {
      const handler = String(el.getAttribute('onclick') || ''), label = String(el.innerText || el.textContent || '').replace(/\s+/g, '').trim();
      return /RedirectWos\s*\(\s*["']SD["']\s*\)/i.test(handler) || label === '신덕약품';
    });
    if (item) {
      item.addEventListener('click', event => event.stopPropagation(), { capture: true, once: true });
      item.click();
      return true;
    }
    return false;
  } });
  return results[0]?.result === true;
}
async function waitForUpharmDestination(tabId, initialTabIds, timeoutMs = 15000) {
  const startedAt = Date.now(), deadline = startedAt + timeoutMs;
  let fallbackAttempted = false;
  while (Date.now() < deadline) {
    const allTabs = await chrome.tabs.query({});
    const base = allTabs.find(tab => tab.id === tabId);
    const opened = allTabs.filter(tab => tab.id !== tabId && (!initialTabIds.has(tab.id) || tab.openerTabId === tabId) && (isUpharmDomainTab(tab) || tab.openerTabId === tabId));
    const upharmCandidates = opened.filter(isUpharmDomainTab);
    const candidates = [base, ...upharmCandidates].filter(Boolean);
    for (const candidate of candidates) {
      if (isUpharmLoginTab(candidate)) return candidate;
      try {
        const state = await inspectUpharmOrderTable(candidate);
        if (state.loginRequired) return { ...candidate, cloverLoginRequired: true };
        if (state.tableReady||state.searchReady||state.simpleOrderPage) return candidate;
      } catch {}
    }
    if (!fallbackAttempted && Date.now() - startedAt >= 3000) {
      const target = [...upharmCandidates, base].find(tab => tab && isUpharmDomainTab(tab) && isUpharmHomeTab(tab) && tab.status === 'complete');
      if (target) {
        await invokeUpharmShindeokMainWorld(target.id).catch(() => false);
        fallbackAttempted = true;
      }
    }
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  throw new Error('신덕약품 진입 후 15초 안에 주문 표(#list1 tbody)가 나타나지 않았습니다. 유팜몰 화면을 확인하세요.');
}
async function enterUpharmSimpleOrder(tabId,focus=true) {
  await waitForTab(tabId);
  let tab = await chrome.tabs.get(tabId);
  if (isUpharmLoginTab(tab)) return tab;
  // A reusable tab already on SimpleOrder must go straight to product search;
  // never run the W.O.S home menu redirect in this case.
  if(isUpharmSimpleOrderTab(tab))return tab;
  const initialTabIds = new Set((await chrome.tabs.query({})).map(item => item.id));
  let current;
  try {
    current = await sendWholesaleMessage(tabId, { type: 'OPEN_UPHARM_SIMPLE_ORDER' });
  } catch (error) {
    throw new Error(`유팜몰 신덕약품 메뉴를 실행하지 못했습니다: ${error.message || '확장프로그램 통신 실패'}`);
  }
  if (current?.loginRequired) return { ...tab, cloverLoginRequired: true };
  if (!current?.ok) throw new Error(current?.error || '유팜몰 신덕약품 메뉴를 찾지 못했습니다.');
  if(current?.searchReady)return tab;
  if (!current.tableReady) tab = await waitForUpharmDestination(tabId, initialTabIds, 15000);
  else tab = await chrome.tabs.get(tabId);
  if (isUpharmLoginTab(tab)) return tab;
  if (!await isUpharmSimpleOrderSurface(tab)) throw new Error(`유팜몰 W.O.S 신덕약품 화면에 도달하지 못했습니다. 현재 주소: ${tab.url || '확인 불가'}`);
  if(focus){await chrome.windows.update(tab.windowId, { focused: true });await chrome.tabs.update(tab.id, { active: true });}
  return tab;
}
async function getReusableUpharmTab() {
  const tabs = await chrome.tabs.query({ url: 'https://www.upharmmall.co.kr/*' });
  const simpleOrder = tabs.find(isUpharmSimpleOrderTab);
  if (simpleOrder) return simpleOrder;
  return tabs[0] || null;
}
function isLoginUrl(value) {
  try { const url=new URL(value);return /(?:login|logon|signin|sign-in|memberlogin|auth)/i.test(`${url.pathname} ${url.search}`); }
  catch { return false; }
}
function loginAssistVendorName(value) {
  try {
    const host=new URL(value).hostname.toLocaleLowerCase('en');
    if(host==='www.upharmmall.co.kr'||host.endsWith('.upharmmall.co.kr'))return '신덕';
    if(host==='tjp.co.kr'||host.endsWith('.tjp.co.kr'))return '티제이팜';
    if(host==='ibjp.co.kr'||host.endsWith('.ibjp.co.kr'))return '백제약품';
    if(host==='p.chungone.co.kr')return '청원양행';
    if(host==='orderpharm.geo-pharm.com')return '지오팜';
  } catch {}
  return '';
}
async function sendLoginAssistToTab(tab) {
  if(!tab?.id||!loginAssistVendorName(tab.url))return;
  try {
    if(tab.status!=='complete')tab=await waitForTab(tab.id,45000);
    await injectWholesaleScripts(tab.id);
    if(new URL(tab.url).hostname.toLocaleLowerCase('en')==='www.upharmmall.co.kr')try{await redirectLoggedInUpharmToShindeok(tab.id);}catch{}
    await sendWholesaleMessage(tab.id,{type:'RUN_VENDOR_LOGIN_ASSIST'});
  } catch {}
}
async function redirectLoggedInUpharmToShindeok(tabId) {
  await chrome.scripting.executeScript({target:{tabId},world:'MAIN',func:()=>{
    const path=location.pathname;
    if(path.toLocaleLowerCase('en').startsWith('/wosn/')&&!/^\/wosn\/shop\/home\/?$/i.test(path))return false;
    const visible=el=>{
      if(!el||el.offsetParent===null)return false;
      const style=getComputedStyle(el),rect=el.getBoundingClientRect();
      return style.visibility!=='hidden'&&style.display!=='none'&&rect.width>0&&rect.height>0;
    };
    const logout=[...document.querySelectorAll('button,a,input[type="button"],input[type="submit"],[onclick]')].some(el=>visible(el)&&/로그아웃|log\s*out/i.test(`${el.innerText||el.textContent||''} ${el.value||''} ${el.getAttribute('aria-label')||''} ${el.title||''}`));
    if(!logout){console.info('[CloverOrder AutoLogin]',location.hostname,'wos-sd-skipped','logout-control-not-visible');return false;}
    const cooldownKey='cloverorder.upharm.wos.sd.redirect-at.v2',now=Date.now();
    try{const last=Number(sessionStorage.getItem(cooldownKey)||0);if(last&&now-last<5000){console.info('[CloverOrder AutoLogin]',location.hostname,'wos-sd-skipped','cooldown');return false;}}catch{}
    const normalize=value=>String(value||'').normalize('NFKC').toLocaleLowerCase('ko').replace(/[\s\p{P}\p{S}]/gu,'');
    const menuItems=[...document.querySelectorAll('.top-tab .submenu li[onclick],.top-tab .submenu a,.top-tab .submenu button,.top-tab .submenu [role="menuitem"]')];
    const item=menuItems.find(el=>/RedirectWos\s*\(\s*["']SD["']\s*\)/i.test(String(el.getAttribute('onclick')||''))||normalize(el.innerText||el.textContent)==='신덕약품');
    if(!item&&typeof window.RedirectWos!=='function'){
      console.info('[CloverOrder AutoLogin]',location.hostname,'wos-sd-failed','top-menu-item-and-RedirectWos-not-found');return false;
    }
    try{sessionStorage.setItem(cooldownKey,String(now));}catch{}
    if(item){
      item.addEventListener('click',event=>event.stopPropagation(),{capture:true,once:true});
      item.click();
      console.info('[CloverOrder AutoLogin]',location.hostname,'wos-sd-menu-clicked','top-navigation');
      return true;
    }
    try{window.RedirectWos('SD');console.info('[CloverOrder AutoLogin]',location.hostname,'wos-sd-redirectwos-called','top-menu-item-not-found');return true;}
    catch(error){console.info('[CloverOrder AutoLogin]',location.hostname,'wos-sd-failed',`RedirectWos:${error?.name||'Error'}`);return false;}
  }});
}
async function focusLoginNotice(tabId,vendor) {
  try {
    const tab=await chrome.tabs.get(tabId);
    await chrome.windows.update(tab.windowId,{focused:true});
    await chrome.tabs.update(tabId,{active:true});
    await injectWholesaleScripts(tabId);
    await sendWholesaleMessage(tabId,{type:'SHOW_VENDOR_LOGIN_NOTICE',vendor});
  } catch {}
}
chrome.runtime.onStartup.addListener(async()=>{
  const tabs=await chrome.tabs.query({});
  for(const tab of tabs)if(loginAssistVendorName(tab.url))sendLoginAssistToTab(tab);
});
chrome.tabs.onUpdated.addListener((tabId,changeInfo,tab)=>{
  if(changeInfo.status==='complete'&&loginAssistVendorName(tab.url))sendLoginAssistToTab(tab);
});
function supplierTabKey(vendor) { return String(vendor.adapter||vendor.name||vendor.url); }
async function findReusableVendorTab(vendor,state) {
  const key=supplierTabKey(vendor),savedId=Number(state.supplierTabIds?.[key]);
  if(savedId){try{const saved=await chrome.tabs.get(savedId);if(isLoginUrl(saved.url)||new URL(saved.url).origin===new URL(vendor.url).origin)return saved;}catch{}}
  if(vendor.adapter==='upharm-wos')return getReusableUpharmTab();
  if(vendor.adapter==='tjp-darami')return getReusableTjpTab();
  if(vendor.adapter==='baikje')return getReusableBaekjeTab();
  if(vendor.adapter==='chungone')return getReusableSupplierTab(isChungoneDomainTab,isChungoneOrderTab);
  if(vendor.adapter==='geopharm')return getReusableSupplierTab(isGeopharmDomainTab,isGeopharmOrderTab);
  const origin=new URL(vendor.url).origin,tabs=await chrome.tabs.query({});
  return tabs.find(tab=>{try{return isLoginUrl(tab.url)||new URL(tab.url).origin===origin;}catch{return false;}})||null;
}
function tabIsVendorOrderPage(tab,vendor) {
  if(vendor.adapter==='upharm-wos')return isUpharmSimpleOrderTab(tab);
  if(vendor.adapter==='tjp-darami')return isTjpOrderTab(tab);
  if(vendor.adapter==='baikje')return isBaekjeOrderTab(tab);
  if(vendor.adapter==='chungone')return isChungoneOrderTab(tab);
  if(vendor.adapter==='geopharm')return isGeopharmOrderTab(tab);
  try{return new URL(tab.url).origin===new URL(vendor.url).origin;}catch{return false;}
}
async function inspectSupplierTab(tabId,vendor) {
  return sendWholesaleMessage(tabId,{type:'CHECK_VENDOR_LOGIN',adapter:vendor.adapter||''});
}
async function prepareSupplierTab(vendor,state) {
  const permission=originPattern(vendor.url);
  if(!await chrome.permissions.contains({origins:[permission]}))return {vendor:vendor.name,issue:`${vendor.name} 사이트 권한이 없습니다. 확장프로그램 설정에서 권한을 허용해주세요.`};
  let tab=await findReusableVendorTab(vendor,state);
  if(!tab){tab=await chrome.tabs.create({url:vendor.url,active:false});await waitForTab(tab.id);tab=await chrome.tabs.get(tab.id);}
  else if(!isLoginUrl(tab.url)&&!tabIsVendorOrderPage(tab,vendor)){
    tab=await chrome.tabs.update(tab.id,{url:vendor.url,active:false});await waitForTab(tab.id);tab=await chrome.tabs.get(tab.id);
  }else if(tab.status!=='complete'){
    await waitForTab(tab.id);tab=await chrome.tabs.get(tab.id);
  }
  const key=supplierTabKey(vendor);await serializeVendorProgress(async()=>{const latest=await readState();latest.supplierTabIds={...(latest.supplierTabIds||{}),[key]:tab.id};await writeState(latest);});
  if(isLoginUrl(tab.url))return {vendor:vendor.name,tabId:tab.id,loginRequired:true};
  let check=await inspectSupplierTab(tab.id,vendor);
  if(check?.empty||!check?.ready){
    await chrome.tabs.reload(tab.id);await waitForTab(tab.id);tab=await chrome.tabs.get(tab.id);
    if(isLoginUrl(tab.url))return {vendor:vendor.name,tabId:tab.id,loginRequired:true};
    check=await inspectSupplierTab(tab.id,vendor);
  }
  if(check?.loginRequired)return {vendor:vendor.name,tabId:tab.id,loginRequired:true};
  if(!check||check.empty||!check.ready)return {vendor:vendor.name,tabId:tab.id,issue:`${vendor.name} 화면을 확인할 수 없습니다. 도매상 탭을 새로고침한 뒤 다시 시도해주세요.`};
  return {vendor:vendor.name,tabId:tab.id,ready:true};
}
async function getReusableTjpTab() {
  return getReusableSupplierTab(isTjpDomainTab,isTjpOrderTab);
}
async function processGroup(jobId,groupId){
  assertJobActive(jobId);touchJob(jobId);
  return withJobControl(jobId,processGroupActive(jobId,groupId));
}
async function processGroupActive(jobId, groupId) {
  const state = await readState(); const job = state.jobs.find(x => x.id === jobId); const group = job?.groups.find(x => x.id === groupId);
  if (!group) return;
  if(!group.quoteOnly&&group.orders.length&&group.orders.every(order=>order.status==='carted'&&order.cartConfirmed===true))return {ok:true,quotes:[],diagnostics:[]};
  const vendor = vendorFor(state.vendors, group.vendorKey || group.supplier);
  if (!vendor) return setGroupFailure(jobId, groupId, `“${group.supplier}” 도매처 설정이 없습니다. 확장프로그램 설정에서 주소와 선택자를 등록하세요.`);
  let pattern;
  try { pattern = originPattern(vendor.url); } catch (error) { return setGroupFailure(jobId, groupId, error.message); }
  if (!await chrome.permissions.contains({ origins: [pattern] })) return setGroupFailure(jobId, groupId, `사이트 권한이 없습니다. 확장프로그램 설정에서 ${vendor.url} 권한을 허용하세요.`);

  const timing={startedAt:Date.now(),tabReadyMs:0,receiverReadyMs:0,requestMs:0};
  let dialogTabId=null;
  try {
    await mutateGroup(jobId, groupId, g => { g.startedAt=timing.startedAt;g.status = 'searching'; g.message = '도매처 탭 여는 중'; });
    let tab = vendor.adapter === 'upharm-wos' ? await getReusableUpharmTab()
      : vendor.adapter === 'tjp-darami' ? await getReusableTjpTab()
      : vendor.adapter === 'baikje' ? await getReusableBaekjeTab()
      : vendor.adapter === 'chungone' ? await getReusableSupplierTab(isChungoneDomainTab,isChungoneOrderTab)
      : vendor.adapter === 'geopharm' ? await getReusableSupplierTab(isGeopharmDomainTab,isGeopharmOrderTab)
      : null;
    if (tab) {
      if(!group.quoteOnly)tab = await chrome.tabs.update(tab.id, { active: true });
      if(vendor.adapter==='upharm-wos')tab=await enterUpharmSimpleOrder(tab.id,!group.quoteOnly);
      else if(vendor.adapter==='tjp-darami'&&!isTjpOrderTab(tab)){
        tab=await chrome.tabs.update(tab.id,{url:TJP_URL,active:!group.quoteOnly});
        await waitForTab(tab.id);tab=await chrome.tabs.get(tab.id);
      }
      else if(vendor.adapter==='baikje'&&!isBaekjeOrderTab(tab)){
        tab=await chrome.tabs.update(tab.id,{url:BAIKJE_URL,active:!group.quoteOnly});
        await waitForTab(tab.id);tab=await chrome.tabs.get(tab.id);
      }
      else if(vendor.adapter==='chungone'&&!isChungoneOrderTab(tab)){
        tab=await chrome.tabs.update(tab.id,{url:vendor.url||CHUNGONE_URL,active:!group.quoteOnly});
        await waitForTab(tab.id);tab=await chrome.tabs.get(tab.id);
      }
      else if(vendor.adapter==='geopharm'&&!isGeopharmOrderTab(tab)){
        tab=await chrome.tabs.update(tab.id,{url:vendor.url||GEOPHARM_URL,active:!group.quoteOnly});
        await waitForTab(tab.id);tab=await chrome.tabs.get(tab.id);
      }
    } else {
      tab = await chrome.tabs.create({ url: vendor.url, active: !group.quoteOnly });
      await waitForTab(tab.id);
      if (vendor.adapter === 'upharm-wos') tab = await enterUpharmSimpleOrder(tab.id,!group.quoteOnly);
    }
    if (vendor.adapter === 'upharm-wos' && (isUpharmLoginTab(tab) || tab.cloverLoginRequired)) {
      return setGroupLoginRequired(jobId, groupId, '[신덕] 로그인이 필요합니다.');
    }
    if (!await isUpharmSimpleOrderSurface(tab) && vendor.adapter === 'upharm-wos') {
      throw new Error(`유팜몰 간편주문 화면에 도달하지 못했습니다. 현재 주소: ${tab.url || '확인 불가'}`);
    }
    if(!group.quoteOnly)await chrome.tabs.update(tab.id, { active: true });
    await waitForTab(tab.id);
    timing.tabReadyMs=cartElapsed(timing.startedAt);
    await mutateGroup(jobId, groupId, g => { g.cartTiming=timing;g.tabId = tab.id; g.message = '상품 검색 시작'; });
    let sentOrders=[];
    const sendVendorQueue=async(orders,tjpOverlayRecoveryAttempt=false)=>{
      if(!group.quoteOnly){
        const current=await readState(),stored=current.jobs.find(job=>job.id===jobId)?.groups.find(item=>item.id===groupId);
        orders=orders.filter(order=>{const item=stored?.orders.find(item=>item.id===order.id);return item&&!(item.status==='carted'&&item.cartConfirmed===true);});
        if(!orders.length){await mutateGroup(jobId,groupId,g=>{g.status='carted';g.message='실제 목록 확인 완료 · 재전송 없음';});return {ok:true,quotes:[],diagnostics:[]};}
      }
      assertJobActive(jobId);sentOrders=orders;
      const receiverAt=Date.now(),receiver=await prepareWholesaleTabForRetry(tab.id);timing.receiverReadyMs+=cartElapsed(receiverAt);
      assertJobActive(jobId);
      if(quarantinedTabs.has(tab.id)){
        if(receiver.queueControlProtocol!==1||receiver.pendingQueueCount>0)throw new Error('이전 작업 중지 확인 불가 · 이 거래처 탭 F5 새로고침 필요');
        quarantinedTabs.delete(tab.id);
      }
      if(receiver.queueControlProtocol!==1)throw new Error('큐 중지 모듈 업데이트 필요 · 거래처 탭을 F5로 새로고침하세요.');
      let executionId='';
      if(vendor.adapter==='upharm-wos'&&!group.quoteOnly){
        if(receiver.upharmClaimProtocol!==1)throw new Error('신덕 연결 모듈 업데이트가 필요합니다. 확장 새로고침 후 신덕 탭을 F5로 새로고침하세요.');
        executionId=crypto.randomUUID();
        await mutateGroup(jobId,groupId,g=>{g.executionId=executionId;g.upharmClaimProtocol=1;g.upharmSearchProtocol=receiver.upharmSearchProtocol===1?1:0;g.lastSearchSequence=0;g.activeItemId='';g.searchToken='';g.progressAt=Date.now();});
      }
      assertJobActive(jobId);dialogTabId=tab.id;
      const tjpConfirmToken=vendor.adapter==='tjp-darami'&&!group.quoteOnly?crypto.randomUUID():'';
      await setMainWorldDialogInterception(tab.id,true,tjpConfirmToken?{token:tjpConfirmToken,itemIds:orders.map(order=>String(order.id))}:null);
      timing.prepareMs=cartElapsed(timing.startedAt);const clickAt=orders[0]?.cartTimings?.clickAt;if(clickAt)timing.clickToSearchRequestMs=Math.max(0,Date.now()-clickAt);
      await mutateGroup(jobId,groupId,g=>{g.dispatchedAt=Date.now();g.cartTiming={...timing};});
      assertJobActive(jobId);touchJob(jobId);let keepActive=false;const requestAt=Date.now();
      try{const response=await sendWholesaleMessage(tab.id,{type:'RUN_VENDOR_QUEUE',adapter:vendor.adapter||'generic',jobId,groupId,supplier:group.supplier,orders,quoteOnly:!!group.quoteOnly,selectors:vendor.selectors||{},tjpOverlayRecoveryAttempt,tjpConfirmToken,executionId,upharmSearchProtocol:vendor.adapter==='upharm-wos'?receiver.upharmSearchProtocol||0:0});keepActive=vendor.adapter==='upharm-wos'&&!group.quoteOnly&&response?.accepted===true;return response;}
      catch(error){if(vendor.adapter==='chungone'&&!group.quoteOnly&&isUnavailableWholesaleReceiver(error))return recoverChungoneReload(tab.id,jobId,groupId,orders);throw error;}
      finally{timing.requestMs+=cartElapsed(requestAt);if(!keepActive)await setMainWorldDialogInterception(tab.id,false).catch(()=>{});}
    };
    let result=await sendVendorQueue(group.orders);assertJobActive(jobId);
    // Read-only common comparison may reset an unfinished previous search once,
    // only when the current item has not clicked Search or any cart control.
    if(vendor.adapter==='tjp-darami'&&group.quoteOnly&&group.orders.every(order=>order.commonComparison)&&result?.tjpComparisonResetRequired){
      await chrome.tabs.reload(tab.id);await waitForTab(tab.id);tab=await chrome.tabs.get(tab.id);
      result=await sendVendorQueue(group.orders,true);assertJobActive(jobId);
    }
    if(vendor.adapter==='upharm-wos'&&!group.quoteOnly&&Number.isInteger(result?.upharmStoppedFrom)){await interruptUpharmExecution(jobId,groupId,'선행 품목 검색·담김 결과 확인 필요',{resume:false});return;}
    if(vendor.adapter==='upharm-wos'&&!group.quoteOnly&&result?.accepted){
      let recovered=false;
      while(result?.accepted){
        const progress=await waitForUpharmGroup(jobId,groupId,tab.id);
        if(progress.done)return;
        const pending=await interruptUpharmExecution(jobId,groupId,progress.reloaded?'페이지 새로고침':progress.closed?'탭 닫힘':'품목 진행 신호 시간초과',{resume:!recovered&&!progress.closed});
        if(!pending.length)return;
        recovered=true;
        await waitForTab(tab.id);tab=await chrome.tabs.get(tab.id);
        if(isUpharmLoginTab(tab))return setGroupLoginRequired(jobId,groupId,'[신덕] 로그인이 필요합니다.');
        result=await sendVendorQueue(pending);
      }
      if(!result?.ok)throw new Error(result?.error||'신덕 미실행 품목 연결 복구에 실패했습니다.');
      return;
    }
    if(vendor.adapter==='tjp-darami'&&(Number.isInteger(result?.tjpOverlayRecoveryFrom)||Number.isInteger(result?.tjpOverlayFailedFrom))){
      const from=result.tjpOverlayRecoveryFrom??result.tjpOverlayFailedFrom;
      for(const order of sentOrders.slice(from))await updateItemStatus({jobId,groupId,itemId:order.id,status:'manual_review',retryable:true,message:'티제이팜 검색 미확인 · 동일 탭 재검색 차단 · 로딩 타임아웃'},{tab:{id:tab.id}});
      result={ok:true,quotes:[],diagnostics:[{supplier:group.supplier,status:'manual_review',message:'티제이팜 검색 미확인 · 동일 탭 재검색 차단 · 로딩 타임아웃'}]};
    }
    if (!result?.ok) throw new Error(result?.error || '도매몰 자동 처리 엔진을 시작하지 못했습니다.');
    if(group.quoteOnly)return {quotes:result.quotes||[],diagnostics:result.diagnostics||[],comparisonChecks:result.comparisonChecks||[],timings:{...timing}};
  } catch (error) {
    if(error instanceof QueueStopped||jobControls.get(jobId)?.stopped)throw new QueueStopped();
    const message = error.message || '도매몰 탭 처리 실패';
    if(isClosedTabMessageChannel(error)&&vendor.adapter==='upharm-wos')await interruptUpharmExecution(jobId,groupId,message);
    else if(isClosedTabMessageChannel(error))await notifyVendorTabDisconnected(jobId,groupId,message);
    else if (/유팜몰 로그인 필요|\[[^\]]+\] 로그인이 필요합니다\.|(?:백제약품|청원양행|지오팜|티제이팜) 로그인 필요/.test(message)) await setGroupLoginRequired(jobId, groupId, message);
    else await setGroupFailure(jobId, groupId, message);
    if(group.quoteOnly)return {quotes:[],diagnostics:[{supplier:group.supplier,status:/로그인/.test(message)?'login_required':'failed',message}],timings:{...timing}};
  }finally{if(dialogTabId!==null)await setMainWorldDialogInterception(dialogTabId,false).catch(()=>{});}
}
async function processJob(jobId) {
  const state = await readState(); const job = state.jobs.find(x => x.id === jobId);
  if (!job) return;
  assertJobActive(jobId);
  const queueWaitMs=Math.max(0,Date.now()-(Date.parse(job.createdAt)||Date.now()));
  await serializeVendorProgress(async()=>{const state=await readState(),stored=state.jobs.find(j=>j.id===jobId);if(!stored)return;stored.queueWaitMs=queueWaitMs;for(const item of [...(stored.compareOrders||[]),...(stored.groups||[]).flatMap(g=>g.orders||[])]){item.cartTimings||={protocol:1,web:{}};item.cartTimings.extension={...item.cartTimings.extension,queueWaitMs};}await writeState(state);});
  for(const item of job.compareOrders||[]){item.cartTimings||={protocol:1,web:{}};item.cartTimings.extension={...item.cartTimings.extension,queueWaitMs};}
  const initialGroups=[...job.groups];
  for (const group of initialGroups){assertJobActive(jobId);await processGroup(job.id,group.id);}
  const fallbackOrder=AUTOMATIC_FALLBACK_ORDER;
  if(!job.sourceTabId)for(const initialGroup of initialGroups){
    const currentState=await readState(),currentJob=currentState.jobs.find(item=>item.id===jobId),storedGroup=currentJob?.groups.find(item=>item.id===initialGroup.id);
    if(!storedGroup||storedGroup.quoteOnly||storedGroup.comparisonAttempt)continue;
    for(const original of [...(storedGroup.orders||[])]){
      assertJobActive(jobId);
      if(!['failed','manual_review'].includes(original.status)||/로그인 필요/i.test(original.message||'')||!supplierFallbackReason(original.message))continue;
      const priority=fallbackOrder;
      const normalizedPriority=[...new Set(priority.map(name=>vendorFor(currentState.vendors,name)?.adapter||String(name).replace(/[\s._-]/g,'').toLowerCase()))];
      const originalAdapter=vendorFor(currentState.vendors,storedGroup.supplier)?.adapter||String(storedGroup.supplier).replace(/[\s._-]/g,'').toLowerCase();
      const start=normalizedPriority.indexOf(originalAdapter),ordered=start>=0?[...normalizedPriority.slice(start+1),...normalizedPriority.slice(0,start)]:normalizedPriority;
      const attempted=new Set([...(original.attemptedSuppliers||[]).map(name=>vendorFor(currentState.vendors,name)?.adapter||String(name).replace(/[\s._-]/g,'').toLowerCase()),originalAdapter]);
      const attempts=[`${storedGroup.supplier}: ${original.message||'최초 거래처 실패'}`];let recovered=false,eligibleComplete=true,allStockConfirmed=original.stockConfirmed===true;
      for(const adapter of ordered){
        assertJobActive(jobId);
        if(attempted.has(adapter))continue;
        const supplier=fallbackOrder.find(name=>(vendorFor(currentState.vendors,name)?.adapter||'')===adapter)||adapter;
        attempted.add(adapter);
        const retryOrder={...original,supplier,attemptedSuppliers:[...attempted],status:'waiting',message:'',retryable:false};
        const retryGroup={id:crypto.randomUUID(),supplier,vendorKey:supplier,orders:[retryOrder],status:'waiting',message:'이전 도매처 실패 후 안전 매칭 재시도',supplierFallbackAttempt:true};
        const beforeRetry=await readState(),beforeJob=beforeRetry.jobs.find(item=>item.id===jobId);if(!beforeJob)break;
        await appendJobGroup(jobId,retryGroup);
        await processGroup(jobId,retryGroup.id);
        const after=await readState(),afterJob=after.jobs.find(item=>item.id===jobId),finishedGroup=afterJob?.groups.find(item=>item.id===retryGroup.id),result=finishedGroup?.orders.find(item=>item.id===original.id);
        const latestOriginal=afterJob?.groups.find(item=>item.id===initialGroup.id)?.orders.find(item=>item.id===original.id);
        if(result?.status==='carted'&&result.cartConfirmed===true&&result.cartProof?.kind==='quantity_delta'){
          if(latestOriginal){const saved=await mutateSavedOrder(jobId,initialGroup.id,original.id,item=>{item.status='carted';item.cartConfirmed=result.cartConfirmed===true;item.cartProof=result.cartProof||null;item.executionVersion=result.executionVersion||'';item.supplier=supplier;item.message=`${supplier} 자동 대체 도매처에서 담기 완료. ${result.message||''}`.trim();item.attemptedSuppliers=[...attempted];});if(saved)await reportItemToApp(saved.job,saved.order,supplier);}
          recovered=true;break;
        }
        attempts.push(`${supplier}: ${result?.message||'안전 매칭/담기 실패'}`);allStockConfirmed=allStockConfirmed&&result?.stockConfirmed===true;
        if(result?.status==='login_required'){eligibleComplete=false;continue;}
        if(!supplierFallbackReason(result?.message||'')){eligibleComplete=false;break;}
      }
      if(!recovered){
        const finalState=await readState(),finalJob=finalState.jobs.find(item=>item.id===jobId),finalGroup=finalJob?.groups.find(item=>item.id===initialGroup.id),finalOrder=finalGroup?.orders.find(item=>item.id===original.id);
        if(finalOrder){const saved=await mutateSavedOrder(jobId,initialGroup.id,original.id,finalOrder=>{const allFallbackSuppliersAttempted=eligibleComplete&&normalizedPriority.every(adapter=>attempted.has(adapter));finalOrder.status=allFallbackSuppliersAttempted&&allStockConfirmed?'failed':'manual_review';finalOrder.retryable=allFallbackSuppliersAttempted&&allStockConfirmed;finalOrder.stockConfirmed=finalOrder.retryable;finalOrder.failureKind=finalOrder.retryable?'out_of_stock':'unknown';finalOrder.attemptedSuppliers=[...attempted];finalOrder.message=`${allFallbackSuppliersAttempted?'4곳 최종 실패':'자동 폴백 중단'}(검색0건·일치 행 없음·규격/코드 불일치·재고0 포함). ${attempts.join(' · ')}`.slice(0,1000);});if(saved)await reportItemToApp(saved.job,saved.order,saved.group.supplier);}
      }
    }
  }
  for(const order of job.compareOrders||[]){assertJobActive(jobId);await compareSupplierPrices(jobId,order);}
}

async function compareSupplierPrices(jobId,order) {
  const suppliers=AUTOMATIC_FALLBACK_ORDER,offers=[],checks=[];
  const persist=()=>serializeVendorProgress(async()=>{
    assertJobActive(jobId);
    const state=await readState(),job=state.jobs.find(item=>item.id===jobId);if(!job)return null;
    const stored=job.compareOrders?.find(item=>item.id===order.id);if(stored)Object.assign(stored,order);
    await writeState(state);return job;
  });
  const publish=async()=>{if(order.cartTimings?.comparison&&order.status!=='searching'){const t=order.cartTimings.comparison;t.endedAt=Date.now();t.totalMs=cartElapsed(t.startedAt);}const job=await persist();if(job)await reportItemToApp(job,order,order.supplier);};
  if(order.status==='carted'&&order.cartConfirmed===true&&order.cartProof?.kind==='quantity_delta')return;
  if(order.comparisonCartAttempted){order.status='manual_review';order.message='기존 비교 담기 결과 확인 필요 · 자동으로 다시 담지 않습니다.';await publish();return;}
  delete order.comparisonSelection;delete order.comparisonCodeEmpty;
  order.commonComparison=true;order.priceComparison=null;order.comparisonComplete=false;order.cartConfirmed=false;order.retryable=false;order.comparisonDiagnostics=[];
  const timings=order.cartTimings||(order.cartTimings={protocol:1,web:{}});
  timings.suppliers=Object.fromEntries(suppliers.map(supplier=>[supplier,{startedAt:Date.now(),durationMs:0,status:'running'}]));timings.comparison={startedAt:Date.now(),queryMs:0,selectionMs:0,winnerAddMs:0};
  order.status='searching';order.message='4곳 병렬 가격·재고 조회 준비 중';await publish();
  const settled=await Promise.allSettled(suppliers.map(async supplier=>{
    assertJobActive(jobId);
    const query=timings.suppliers[supplier];
    const group={id:crypto.randomUUID(),supplier,vendorKey:supplier,orders:[{...order,supplier}],status:'waiting',message:'공통 비교 전용 병렬 가격·재고 조회',quoteOnly:true};
    await appendJobGroup(jobId,group);
    let result;
    try{result=await processGroup(jobId,group.id);}catch(error){if(error instanceof QueueStopped||jobControls.get(jobId)?.stopped)throw error;result={quotes:[],diagnostics:[{message:diagnosticText(error?.message||'조회 응답 미확인')}]};}
    assertJobActive(jobId);touchJob(jobId);
    Object.assign(query,result?.timings||{},{startedAt:query.startedAt,durationMs:cartElapsed(query.startedAt)});
    order.attemptedSuppliers=[...new Set([...(order.attemptedSuppliers||[]),supplier])];
    const raw=(result?.comparisonChecks||[]).find(check=>check.orderId===order.id),
      reason=raw?.reason||(result?.diagnostics||[]).find(item=>item.status!=='searching')?.message||'조회·파싱 응답 미확인',
      check=raw?{...raw,supplier}:{supplier,orderId:order.id,status:'failed',kind:'query_failed',reason:diagnosticText(reason),candidates:[]};
    if(check.status==='ok'&&!['offer','empty','no_match','pack_unavailable','container_options','out_of_stock','invalid_price'].includes(check.kind)){check.status='failed';check.reason='읽기 실패: 조회 완료 상태를 검증하지 못했습니다.';}
    const containerQuotes=check.kind==='container_options'?(check.containerOptions||[]).map(selection=>({selection,price:selection.price,stockAvailable:selection.stock})):[];
    const candidates=[...(result?.quotes||[]),...containerQuotes].filter(quote=>{
      const selection=quote?.selection;
      return selection&&Number.isFinite(quote.price)&&quote.price>0&&Number.isFinite(quote.stockAvailable)&&quote.stockAvailable>=order.quantity&&quote.price===selection.price&&selection.stock===quote.stockAvailable&&selection.orderable!==false&&Matcher.comparison.identity(selection,{...order,comparisonCodeEmpty:selection.codeLookupEmpty===true});
    });
    if(check.status==='ok'&&check.kind==='offer'&&candidates.length!==1){check.status='failed';check.kind='invalid_offer';check.reason='후보 확인 필요: 단일 유효 견적을 검증하지 못했습니다.';}
    if(check.status==='ok'&&check.kind==='offer'&&candidates.length===1)offers.push({...candidates[0],supplier});
    if(check.status==='ok'&&check.kind==='container_options'){if(candidates.length!==containerQuotes.length||!candidates.length){check.status='failed';check.reason='용기 후보 단가·재고 읽기 실패';}else offers.push(...candidates.map(quote=>({...quote,supplier})));}
    query.status=check.status==='ok'?'ok':'failed';check.timings={...query};
    checks.push(check);checks.sort((a,b)=>suppliers.indexOf(a.supplier)-suppliers.indexOf(b.supplier));order.comparisonDiagnostics=[...checks];
    order.message=`4곳 병렬 조회 ${checks.length}/4 완료 · ${supplier} 응답 확인`;await publish();
  }));
  assertJobActive(jobId);
  for(const [index,result] of settled.entries())if(result.status==='rejected'){
    const supplier=suppliers[index],query=timings.suppliers[supplier]||{startedAt:Date.now()};
    query.durationMs=cartElapsed(query.startedAt);query.status='failed';timings.suppliers[supplier]=query;
    const previous=checks.findIndex(check=>check.supplier===supplier);if(previous>=0)checks.splice(previous,1);
    checks.push({supplier,orderId:order.id,status:'failed',kind:'query_failed',reason:diagnosticText(result.reason?.message||'조회 응답 미확인'),candidates:[],timings:{...query}});
  }
  checks.sort((a,b)=>suppliers.indexOf(a.supplier)-suppliers.indexOf(b.supplier));order.comparisonDiagnostics=[...checks];
  timings.comparison.queryMs=cartElapsed(timings.comparison.startedAt);
  const selectionAt=Date.now();
  order.comparisonComplete=true;
  const failed=checks.filter(check=>check.status!=='ok'),successCount=4-failed.length;
  if(failed.length){
    order.status='manual_review';order.failureKind='comparison_failed';
    order.message=`실패사유: 비교보류 · 4곳 조회 성공 ${successCount} / 실패 ${failed.length} · ${failed.map(check=>`${check.supplier}: ${check.reason||check.kind}`).join(' · ')}`;
    await publish();return;
  }
  const stocked=checks.flatMap(check=>check.candidates||[]).filter(candidate=>Number(candidate.stock)>0&&candidate.orderable!==false&&!candidate.excludedReason);
  const hasContainerTypes=checks.some(check=>(check.candidates||[]).some(candidate=>['bottle','ptp'].includes(candidate.container||candidate.catalog?.container)&&(!candidate.excludedReason||/^(?:재고0|품절|주문불가)/.test(candidate.excludedReason))))||offers.some(offer=>['bottle','ptp'].includes(offer.selection.catalog?.container));
  if(order.catalogPolicy===1&&hasContainerTypes&&!Matcher.comparison.containerOf(order)&&order.preferredContainer!=='any'){
    order.status='manual_review';order.failureKind='container_required';order.message='실패사유: 비교보류 · 기본 용기 지정 필요 · '+offers.map(offer=>`${offer.supplier} ${offer.selection.catalog?.container==='bottle'?'병(B)':offer.selection.catalog?.container==='ptp'?'PTP(P)':'용기 미확인'} ${offer.price.toLocaleString('ko-KR')}원/재고 ${offer.stockAvailable}`).join(' · ');await publish();return;
  }
  const designated=Matcher.comparison.containerOf(order);
  if(order.catalogPolicy===1&&designated&&!offers.length&&!stocked.some(candidate=>candidate.container===designated)&&checks.some(check=>check.otherContainerInStock)){
    order.status='manual_review';order.failureKind='specified_container_out_of_stock';order.message='실패사유: 비교보류 · 지정 용기 품절(타 용기 재고 있음) · '+(designated==='bottle'?'병(B)':'PTP(P)')+' 유지 · 자동 대체하지 않습니다.';await publish();return;
  }
  offers.sort((a,b)=>a.price-b.price||suppliers.indexOf(a.supplier)-suppliers.indexOf(b.supplier));
  if(!offers.length){
    order.status='manual_review';order.failureKind='comparison_no_offer';order.message='실패사유: 품절/미취급 · 4곳 정상 조회 · 동일 포장규격의 유효 재고·단가 후보 0건';await publish();return;
  }
  const quote=offers[0];timings.comparison.selectionMs=cartElapsed(selectionAt);
  order.supplier=quote.supplier;order.stockAvailable=quote.stockAvailable;order.comparisonSelection=quote.selection;order.comparisonContainer=quote.selection.catalog?.container||'';
  order.comparisonCodeEmpty=quote.selection.codeLookupEmpty===true;
  order.priceComparison={protocol:1,successCount:4,failureCount:0,winner:quote.supplier,price:quote.price,container:order.comparisonContainer,code:order.code||'',pack:order.pack,date:new Date().toISOString().slice(0,10),offers:offers.map(({supplier,price})=>({supplier,price})),summary:offers.filter(item=>item.supplier!==quote.supplier).map(item=>`${item.supplier} ${item.price.toLocaleString('ko-KR')}원`).join(' · ')};
  order.comparisonCartAttempted=true;timings.comparison.addStartedAt=Date.now();
  order.status='searching';order.message=`4곳 조회 성공 4 / 실패 0 · ${quote.supplier} 최저가 ${quote.price.toLocaleString('ko-KR')}원 배정 · 담기 확인 중`;
  await publish();
  const group={id:crypto.randomUUID(),supplier:quote.supplier,vendorKey:quote.supplier,orders:[{...order,status:'waiting',message:''}],status:'waiting',message:'4곳 정상 조회 후 검증한 최저가 1곳만 담기',comparisonAttempt:true};
  await appendJobGroup(jobId,group);
  let failure='장바구니 반영 미확인';const addAt=timings.comparison.addStartedAt;
  try{
    await processGroup(jobId,group.id);
    timings.comparison.winnerAddMs=cartElapsed(addAt);
    const state=await readState(),result=state.jobs.find(job=>job.id===jobId)?.groups.find(item=>item.id===group.id)?.orders.find(item=>item.id===order.id);
    if(result?.status==='carted'&&result.cartConfirmed===true&&result.cartProof?.kind==='quantity_delta'&&Matcher.normalizeCode(result.cartProof.code)===Matcher.normalizeCode(order.code)&&Matcher.comparison.pack(result.cartProof.pack)===Matcher.comparison.pack(order.pack)&&Number(result.cartProof.quantity)===Number(order.quantity)){
      if(result.tjpShipping)order.tjpShipping=result.tjpShipping;
      order.cartProof=result.cartProof;order.executionVersion=result.executionVersion;order.cartConfirmed=true;order.status='carted';order.message=result.message||'장바구니 담기 완료';await publish();return;
    }
    failure=result?.message||failure;
  }catch(error){timings.comparison.winnerAddMs=cartElapsed(addAt);failure=diagnosticText(error?.message||failure);}
  order.status='manual_review';order.cartConfirmed=false;order.failureKind='cart_unconfirmed';
  order.message=`최저가 ${quote.supplier} 배정 유지 · 담기/완료 확인 필요 · ${failure} · 다른 거래처에 재전송하지 않았습니다.`;
  await publish();
}

function queueOrders(orders,sourceTabId){return serializeVendorProgress(()=>queueOrdersUnlocked(orders,sourceTabId));}
async function queueOrdersUnlocked(orders, sourceTabId) {
  const state = await readState();
  const normalized = orders.map(safeOrder).filter(Boolean);
  if (!normalized.length) throw new Error('유효한 승인 항목이 없습니다.');
  const sameOrder=(item,order)=>item.id===order.id&&Matcher.normalizeCode(item.code)===Matcher.normalizeCode(order.code)&&item.pack===order.pack&&item.quantity===order.quantity;
  // A restarted worker cannot prove a stale cart attempt unexecuted. Retire its
  // searching label, but keep attempted adds blocked for manual confirmation.
  for(const prior of state.jobs.filter(job=>!scheduledJobs.has(job.id))){
    for(const item of prior.compareOrders||[])if(['waiting','searching'].includes(item.status)){
      item.status='manual_review';item.message=item.comparisonCartAttempted?'이전 담기 시도 확인 필요 · 자동 재실행 차단':'중단된 비교 조회 · 이전 searching 정리';
    }
  }
  for(const prior of state.jobs.filter(job=>!scheduledJobs.has(job.id)))for(const group of prior.groups||[]){for(const item of group.orders||[])if(item.commonComparison&&['waiting','searching'].includes(item.status)){item.status='manual_review';item.message=group.comparisonAttempt?'이전 담기 시도 확인 필요':'중단된 비교 조회';}if(group.orders?.some(item=>item.commonComparison)&&['waiting','searching'].includes(group.status))group.status='manual_review';}
  const uncertain=normalized.some(order=>state.jobs.some(job=>!scheduledJobs.has(job.id)&&(job.compareOrders||[]).some(item=>sameOrder(item,order)&&item.comparisonCartAttempted&&!item.cartConfirmed&&!(order.cartAbsenceConfirmedAt>=(Date.parse(job.createdAt)||0)&&Date.now()-order.cartAbsenceConfirmedAt>=0&&Date.now()-order.cartAbsenceConfirmedAt<60000))));
  if(uncertain){await writeState(state);throw new Error('장바구니 담기 확인 필요 · 이전 비교 담기 시도 확인 필요 · 중복 담기 방지를 위해 재실행을 차단했습니다.');}
  const active=state.jobs.filter(job=>scheduledJobs.has(job.id));
  if(normalized.some(order=>active.some(job=>[...(job.compareOrders||[]),...(job.groups||[]).flatMap(group=>group.orders||[])].some(item=>['waiting','searching'].includes(item.status)&&item.id===order.id&&!sameOrder(item,order)))))throw new Error('동일 주문 작업 처리 중 · 규격/수량 변경 작업은 완료 후 다시 시도하세요.');
  const duplicates=normalized.map(order=>active.find(job=>(job.compareOrders||[]).some(item=>['waiting','searching'].includes(item.status)&&sameOrder(item,order))||job.groups?.some(group=>(group.adapter!=='upharm-wos'||!!group.executionId||group.status==='waiting')&&group.orders?.some(item=>
    ['waiting','searching'].includes(item.status)&&sameOrder(item,order)&&item.supplier===order.supplier))));
  if(duplicates.every(Boolean)&&duplicates.every(job=>job.id===duplicates[0].id)){await writeState(state);return {ok:true,count:normalized.length,jobId:duplicates[0].id,orderIds:normalized.map(order=>order.id),deduplicated:true};}
  if(duplicates.some(Boolean))throw new Error('이미 처리 중인 품목이 포함되어 중복 대기열을 만들지 않았습니다.');
  const compareOrders=normalized.filter(order=>order.lowestPriceCompare);
  const regularOrders=normalized.filter(order=>!order.lowestPriceCompare);
  const groupsBySupplier = new Map();
  for (const order of regularOrders) {
    const supplier = order.supplier || '도매처 미지정';
    const vendor = vendorFor(state.vendors, supplier);
    const groupKey = vendor?.adapter || vendor?.name || supplier;
    if (!groupsBySupplier.has(groupKey)) groupsBySupplier.set(groupKey, { supplier: vendor?.name || supplier, vendorKey: supplier, adapter: vendor?.adapter || '', orders: [] });
    groupsBySupplier.get(groupKey).orders.push(order);
  }
  const job = {
    id: crypto.randomUUID(), createdAt: new Date().toISOString(), sourceTabId,executionVersion:chrome.runtime.getManifest?.().version||'unknown',
    groups: [...groupsBySupplier.values()].map(group => ({ id: crypto.randomUUID(), ...group, status: 'waiting', message: '대기 중', tabId: null })), compareOrders
  };
  state.jobs = [job, ...state.jobs].filter((item,index)=>index<15||scheduledJobs.has(item.id)||item.groups?.some(group=>group.orders?.some(order=>!(order.status==='carted'&&order.cartConfirmed))));
  await writeState(state);
  const ahead=active.flatMap(j=>j.groups||[]).find(g=>g.status==='searching'),aheadOrder=ahead?.orders.find(o=>o.status==='searching')||ahead?.orders[0];
  const queueMessage=active.length?`현재 ${ahead?.supplier||'앞선 거래처'}${aheadOrder?.name?' · '+aheadOrder.name:''} 실행 중 — 완료 후 진행`: '시작 준비 중 · 거래처 연결';
  scheduledJobs.add(job.id);const control=createJobControl(job.id);
  jobQueue=jobQueue.catch(()=>{}).then(()=>{assertJobActive(job.id);touchJob(job.id);return withJobControl(job.id,processJob(job.id));}).catch(error=>{if(!(error instanceof QueueStopped))console.error('주문 대기열 처리 실패',error);}).finally(async()=>{if(control.stopCompletion)await control.stopCompletion.catch(()=>{});clearTimeout(control.timer);scheduledJobs.delete(job.id);if(!control.stopped)jobControls.delete(job.id);});
  return {ok:true,count:normalized.length,jobId:job.id,orderIds:normalized.map(order=>order.id),queueMessage};
}
function updateItemStatus(message,sender,options={}){return serializeVendorProgress(()=>updateItemStatusUnlocked(message,sender,options));}
async function updateItemStatusUnlocked(message, sender, {readOnlyRecovery=false}={}) {
  const tabId = sender.tab?.id;
  const state = await readState(); const job = state.jobs.find(x => x.id === message.jobId);
  const group = job?.groups.find(x => x.id === message.groupId);
  if (!group || (group.tabId && group.tabId !== tabId)) return {accepted:false};
  if(job.stoppedAt&&!readOnlyRecovery)return {accepted:false,stopped:true};
  const item = group.orders.find(x => x.id === message.itemId);
  if (!item || !['searching', 'carted', 'failed', 'login_required', 'manual_review'].includes(message.status)) return {accepted:false};
  const evidence=message.cartEvidence;
  const evidenceVerified=message.cartConfirmed===true&&evidence?.selectionVerified===true&&Matcher.comparison.confirms(evidence.before,evidence.after,{...item,selectionVerified:true});
  if(item.status==='carted'&&item.cartConfirmed===true&&(item.cartProof?.kind==='quantity_delta'||!evidenceVerified))return {accepted:false,alreadyCarted:true};
  if(readOnlyRecovery&&!evidenceVerified)return {accepted:false};
  if(!readOnlyRecovery&&group.upharmSearchProtocol===1&&item.searchToken&&(group.activeItemId!==item.id||message.searchToken!==item.searchToken||message.searchToken!==group.searchToken))return {accepted:false};
  if(!readOnlyRecovery&&group.upharmClaimProtocol===1&&(!group.executionId||message.executionId!==group.executionId||item.status==='carted'))return {accepted:false};
  const acceptedStatus=message.status==='carted'&&!evidenceVerified?'manual_review':message.status;
  if(acceptedStatus==='carted'){delete item.cartCheckpoint;}
  if(acceptedStatus==='carted')chungoneCartCheckpoints.delete(chungoneCheckpointKey(message.jobId,message.groupId,message.itemId));
  touchJob(job.id);group.progressAt=Date.now();
  item.cartTimings||={protocol:1,web:{}};const measured=item.cartTimings.extension||={};
  measured.queueWaitMs=job.queueWaitMs||0;
  if(group.cartTiming)Object.assign(measured,{tabReadyMs:group.cartTiming.tabReadyMs,receiverReadyMs:group.cartTiming.receiverReadyMs});
  if(acceptedStatus==='searching'&&!measured.searchStartedAt){measured.searchStartedAt=Date.now();if(item.cartTimings.clickAt)measured.clickToSearchMs=Math.max(0,Date.now()-item.cartTimings.clickAt);}
  if(acceptedStatus!=='searching'&&measured.searchStartedAt)measured.searchAndCartMs=cartElapsed(measured.searchStartedAt);
  item.status = acceptedStatus; item.message = String(acceptedStatus==='manual_review'&&message.status==='carted'?'장바구니 반영 완료 신호를 확인하지 못했습니다. 품목은 대기 상태로 유지합니다.':message.message || '').slice(0, 1200);
  item.failureKind=Matcher.failureKind(item.message,acceptedStatus);
  item.stockConfirmed=message.stockConfirmed===true&&['out_of_stock','stock_shortage'].includes(item.failureKind);
  item.retryable = !!message.retryable&&supplierFallbackReason(item.message);
  item.cartConfirmed=acceptedStatus==='carted'&&message.cartConfirmed===true;
  if(isTjpDomainTab(sender.tab)&&message.tjpShipping&&['bundang','pyeongtaek'].every(key=>Number.isInteger(message.tjpShipping[key])&&message.tjpShipping[key]>=0&&message.tjpShipping[key]<=999999))item.tjpShipping={bundang:message.tjpShipping.bundang,pyeongtaek:message.tjpShipping.pyeongtaek};
  item.executionVersion=String(message.contentVersion||job.executionVersion||chrome.runtime.getManifest?.().version||'unknown');
  if(item.cartConfirmed)item.cartProof={kind:'quantity_delta',version:item.executionVersion,code:item.code||'',pack:item.pack,quantity:item.quantity,at:Date.now()};
  if(Number.isFinite(Number(message.stockAvailable))&&message.stockAvailable!==null)item.stockAvailable=Math.max(0,Number(message.stockAvailable));
  item.matchCandidates=Array.isArray(message.candidates)?message.candidates.slice(0,12).map(candidate=>{
    const codeValues=[candidate.insuranceCode,candidate.ediCode,candidate.insCode,candidate.basisPriceCode,candidate['기준가코드'],candidate.code],insuranceCode=codeValues.map(value=>String(value||'').normalize('NFKC').replace(/\D/g,'').replace(/^0+(?=\d)/,'')).find(value=>value.length>=6&&value.length<=12)||'',stockValue=candidate.stock??candidate.stockCount??candidate.availableStock,priceValue=candidate.price??candidate.unitPrice??candidate.salePrice;
    const numeric=value=>{if(value===undefined||value===null||value==='')return null;const match=String(value).normalize('NFKC').replace(/,/g,'').match(/-?\d+(?:\.\d+)?/);return match?Number(match[0]):null;};
    return {vendorCode:String(candidate.vendorCode||candidate.productCode||candidate.goodsCode||'').slice(0,100),vendorName:String(candidate.vendorName||candidate.productName||candidate.name||candidate.itemName||'').slice(0,160),vendorPack:String(candidate.vendorPack||candidate.pack||candidate.specification||candidate.unit||'').slice(0,80),vendorManufacturer:String(candidate.vendorManufacturer||candidate.manufacturer||candidate.company||candidate.maker||'').slice(0,120),vendorNote:String(candidate.vendorNote||candidate.note||candidate.remark||candidate.memo||'').slice(0,180),vendorRowSignature:String(candidate.vendorRowSignature||'').slice(0,600),insuranceCode,stock:numeric(stockValue),price:numeric(priceValue)};
  }).filter(candidate=>candidate.vendorName):[];
  group.status = group.orders.some(x => x.status === 'login_required') ? 'login_required'
    : group.orders.some(x => x.status === 'manual_review') ? 'manual_review'
      : group.orders.some(x => x.status === 'failed') ? 'failed'
        : group.orders.every(x => x.status === 'carted') ? 'carted' : 'searching';
  group.message = group.status === 'carted' ? '장바구니 담기 완료 · 결제하지 않았습니다.' : item.message || '품목 처리 중';
  await writeState(state);
  if(acceptedStatus==='searching')await reportQueueProgressToApp(job,group);
  if(!group.quoteOnly&&!group.comparisonAttempt)await reportItemToApp(job,item,group.supplier);
  return {accepted:true};
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  let responded=false;
  const reply=value=>{if(responded)return;responded=true;try{sendResponse(value);}catch{}};
  if(message?.type==='VENDOR_LOGIN_ASSIST_REQUIRED'){
    const tabId=sender.tab?.id,vendor=loginAssistVendorName(sender.tab?.url);
    if(tabId&&vendor)void focusLoginNotice(tabId,vendor);
    reply({ok:!!(tabId&&vendor)});return;
  }
  if(message?.type==='UPHARM_QUEUE_STOPPED'){void stopUpharmQueue(message,sender).then(reply,()=>reply({ok:false}));return true;}
  if(message?.type==='READ_UPHARM_SEARCH_STATE'){void readUpharmSearchState(sender,message).then(reply,()=>reply({ok:false}));return true;}
  if(message?.type==='PING'){reply({ok:true,version:chrome.runtime.getManifest().version,cartEvidenceProtocol:1,queueStateProtocol:1,queueControlProtocol:1,commonComparisonProtocol:1});return;}
  if(message?.type==='ARM_CHUNGONE_SEARCH_PROBE'){void armChungoneSearchProbe(sender,message.term).then(reply,()=>reply({ok:false}));return true;}
  if(message?.type==='READ_GEO_SEARCH_STATE'){void readGeoSearchState(sender,message).then(reply,()=>reply({ok:false}));return true;}
  if(message?.type==='READ_TJP_SEARCH_STATE'){
    void readTjpSearchState(sender,message).then(reply,()=>reply({ok:false,reason:'티제이팜 요청 상태 확인 불가'}));return true;
  }
  if(message?.type==='STOP_CART_QUEUE'){
    if(!trustedAppSender(sender)){reply({ok:false,error:'허용된 앱에서만 중지할 수 있습니다.'});return;}
    void serializeVendorProgress(async()=>{const state=await readState();return state.jobs.filter(job=>scheduledJobs.has(job.id)||!job.stoppedAt&&[...(job.compareOrders||[]),...(job.groups||[]).flatMap(g=>g.orders||[])].some(o=>['waiting','searching'].includes(o.status))).map(job=>job.id);}).then(ids=>stopQueuedJobs(ids)).then(reply,error=>reply({ok:false,error:error?.message||'중지 상태 저장 실패'}));return true;
  }
  if(message?.type==='QUEUE_APPROVED_ORDERS'){
    if(!trustedAppSender(sender)){reply({ok:false,error:'허용된 약국 주문작업대 페이지에서만 주문을 받을 수 있습니다.'});return;}
    if(message.cartEvidenceProtocol!==1){reply({ok:false,error:'웹과 확장 연결 코드가 이전 버전입니다. 앱을 새로고침한 뒤 다시 확인하세요.'});return;}
    void queueOrders(Array.isArray(message.orders)?message.orders.slice(0,250):[],sender.tab.id).then(reply,error=>reply({ok:false,error:error?.message||'주문 대기열을 저장하지 못했습니다.'}));
    return true;
  }
  if(message?.type==='UPHARM_QUEUE_PROGRESS'){
    void claimUpharmProgress(message,sender).then(reply,error=>reply({ok:false,error:error?.message||'신덕 진행 상태 저장 실패'}));return true;
  }
  if(message?.type==='ITEM_STATUS'){
    void updateItemStatus(message,sender).then(result=>reply({ok:true,...result}),error=>reply({ok:false,error:error?.message||'품목 상태를 저장하지 못했습니다.'}));
    return true;
  }
  if(message?.type==='CHUNGONE_CART_CHECKPOINT'){
    void storeChungoneCheckpoint(message,sender).then(reply,error=>reply({ok:false,error:error?.message||'청원양행 반영 확인 정보 저장 실패'}));return true;
  }
  if(message?.type==='VENDOR_CART_CHECKPOINT'){void storeVendorCartCheckpoint(message,sender).then(reply,error=>reply({ok:false,error:error?.message||'반영 확인 정보 저장 실패'}));return true;}
  if(message?.type==='GET_CART_REQUEST_STATES'){void serializeVendorProgress(()=>inspectCartRequestStates(message,sender)).then(reply,()=>reply({ok:false}));return true;}
  if(message?.type==='GET_ORDER_DIAGNOSTIC'){void inspectOrderDiagnostic(message,sender).then(reply,error=>reply({ok:false,reason:diagnosticText(error?.message||'진단 실패'),extensionVersion:chrome.runtime.getManifest().version}));return true;}
  if(message?.type==='GET_CONFIRMED_CART_RESULTS'){
    void confirmedCartResults(message.queries,sender).then(results=>reply({ok:true,results}),()=>reply({ok:false,results:[]}));return true;
  }
  if(message?.type==='GET_STATE'){
    void readState().then(reply,()=>reply({vendors:[],jobs:[]}));
    return true;
  }
});

function diagnosticText(value){
  return String(value||'').replace(/https?:\/\/[^\s)]+/gi,raw=>{try{const url=new URL(raw);return url.origin+url.pathname;}catch{return '[주소]';}}).replace(/((?:token|password|passwd|api[_-]?key)\s*[=:]\s*)[^\n·,;]+/gi,'$1[제외]').slice(0,2000);
}
async function inspectOrderDiagnostic(message,sender){
  if(!trustedAppSender(sender))return {ok:false,reason:'허용된 앱에서만 진단할 수 있습니다.'};
  const expected=message.order||{},requestedCode=Matcher.normalizeCode(expected.code),requestedPack=String(expected.pack||'').normalize('NFKC').trim(),requestedQuantity=Number(expected.quantity);
  if(!expected.id||!requestedPack||!Number.isInteger(requestedQuantity)||requestedQuantity<1||requestedQuantity>999)return {ok:false,reason:'확인할 품목 정보가 유효하지 않습니다.'};
  const state=await readState(),vendor=vendorFor(state.vendors,expected.supplier),adapter=vendor?.adapter;
  const result={ok:true,extensionVersion:chrome.runtime.getManifest().version,reason:'확인할 저장 작업이 없습니다.'};
  if(!['chungone','baikje','upharm-wos','geopharm','tjp-darami'].includes(adapter))return {...result,reason:'이 거래처는 담김 진단 대상이 아닙니다.'};
  const jobs=state.jobs||[],candidates=jobs.flatMap(job=>(job.groups||[]).filter(group=>vendorFor(state.vendors,group.supplier)?.adapter===adapter).flatMap(group=>(group.orders||[]).filter(item=>String(item.id)===String(expected.id)).map(item=>({job,group,item}))));
  const matches=item=>Matcher.normalizeCode(item.code)===requestedCode&&String(item.pack||'').normalize('NFKC').trim()===requestedPack&&Number(item.quantity)===requestedQuantity;
  const isFresh=job=>message.jobId===job.id||Number(expected.lastAddedAt)>0&&Date.parse(job.createdAt||'')>=Number(expected.lastAddedAt)-5000;
  const score=({job,group,item})=>(matches(item)&&isFresh(job)?1000:0)+(item.status==='carted'&&item.cartConfirmed===true&&item.cartProof?.kind==='quantity_delta'?100:0)+(Matcher.failureKind(item.message,item.status)==='cart_unconfirmed'?50:0)+(item.cartCheckpoint?20:0)+(group.tabId?5:0)+(message.jobId===job.id?1:0);
  candidates.sort((left,right)=>score(right)-score(left));
  const {job,group,item}=candidates[0]||{};
  const checkpoint=item&&(item.cartCheckpoint||chungoneCartCheckpoints.get(chungoneCheckpointKey(job.id,group.id,item.id)));
  const sameOrder=!!item&&matches(item),fresh=!!job&&isFresh(job);
  if(item)result.job={id:job.id,createdAt:job.createdAt||'',status:item.status,error:diagnosticText(item.message),hasBaseline:!!checkpoint,tjpShipping:item.tjpShipping||null,cartTimings:item.cartTimings||null,cartConfirmed:item.cartConfirmed===true,matchesCurrentOrder:sameOrder,afterLastAddition:fresh};
  result.relatedJobs=candidates.slice(0,6).map(({job,group,item})=>({id:job.id,status:item.status,hasTab:!!group.tabId,matchesCurrentOrder:matches(item),afterLastAddition:isFresh(job)}));
  if(checkpoint)result.baseline={order:{code:checkpoint.order?.code||'',pack:checkpoint.order?.pack||'',quantity:checkpoint.order?.quantity||0,selectionVerified:checkpoint.order?.selectionVerified===true},rows:(checkpoint.snapshot?.rows||[]).slice(0,8).map(row=>({name:String(row.name||'').slice(0,160),code:row.code||'',pack:row.pack||'',quantity:Number(row.quantity)||0}))};
  if(!sameOrder||!fresh)result.reason='저장된 작업과 현재 품목·규격·수량 또는 추가 시점이 달라 자동 완료로 바꾸지 않았습니다.';
  let page=null,readTab=null;
    try{
      const correctPage=adapter==='tjp-darami'?isTjpDomainTab:adapter==='chungone'?isChungoneDomainTab:adapter==='upharm-wos'?isUpharmDomainTab:adapter==='geopharm'?isGeopharmDomainTab:isBaekjeDomainTab;
      for(const id of [...new Set([checkpoint?.tabId,group?.tabId].filter(Boolean))]){try{const tab=await chrome.tabs.get(id);if(correctPage(tab)&&!isLoginUrl(tab.url)){readTab=tab;break;}}catch{}}
      if(!readTab)readTab=adapter==='tjp-darami'?await getReusableTjpTab():adapter==='chungone'?await getReusableSupplierTab(isChungoneDomainTab,isChungoneOrderTab):adapter==='upharm-wos'?await getReusableUpharmTab():adapter==='geopharm'?await getReusableSupplierTab(isGeopharmDomainTab,isGeopharmOrderTab):await getReusableBaekjeTab();
      if(!readTab||!correctPage(readTab)||isLoginUrl(readTab.url))throw new Error('열려 있는 거래처 주문 탭이 없습니다. 거래처 탭을 연 뒤 다시 확인하세요.');
      const tab=readTab;
      if(tab.status!=='complete')await waitForTab(tab.id,10000);
      await injectWholesaleScripts(tab.id);
      const ping=await chrome.tabs.sendMessage(tab.id,{type:'PING'});
      page=await chrome.tabs.sendMessage(tab.id,{type:'GET_CART_DIAGNOSTIC',adapter,order:{id:expected.id,code:expected.code,name:expected.name,aliases:item?.aliases||[],pack:requestedPack,quantity:requestedQuantity,...(adapter==='chungone'&&sameOrder&&checkpoint?.order?.selectionVerified===true?{cartCatalogSelection:checkpoint.catalogSelection||(checkpoint.order.aliases?.length?{name:checkpoint.order.aliases.at(-1),code:checkpoint.order.code,pack:checkpoint.order.pack}:null)}:{}),...(item?.commonComparison?{commonComparison:true,comparisonComplete:item.comparisonComplete,comparisonSelection:item.comparisonSelection}: {})}});
      result.contentVersion=String(ping?.version||'응답 없음');
      result.reconnectedTab=tab.id!==group?.tabId;
      if(page?.ok){result.page=page;}
      else result.page={ok:false,reason:'거래처 탭의 진단 응답을 받지 못했습니다.'};
    }catch(error){result.page={ok:false,reason:diagnosticText(error?.message||'거래처 탭 확인 실패')};}
  if(!item){result.reason=page?.ok?'실제 장바구니는 읽었지만 이 품목의 이전 담기 작업 기록이 없어 자동 완료·재전송을 보류했습니다.':result.page?.reason||'거래처 장바구니를 읽지 못했습니다.';return result;}
  const baselineMatches=checkpoint&&Matcher.normalizeCode(checkpoint.order?.code)===requestedCode&&String(checkpoint.order?.pack||'').normalize('NFKC').trim()===requestedPack&&Number(checkpoint.order?.quantity)===requestedQuantity;
  let confirmed=item.status==='carted'&&item.cartConfirmed===true&&item.cartProof?.kind==='quantity_delta';
  const sameCheckpointTab=!!checkpoint&&checkpoint.tabId===readTab?.id;
  const quantityDeltaMatches=!!(page?.ok&&baselineMatches&&Matcher.comparison.confirms(checkpoint.snapshot,page.snapshot,checkpoint.comparisonIdentity||checkpoint.order||item));
  let reconnectedCartVerified=false;
  // A stopped Shindeok attempt may outlive its tab. Reconcile the current server cart
  // only after two stable reads of the exact name/code/pack/quantity and saved delta.
  if(!sameCheckpointTab&&adapter==='upharm-wos'&&sameOrder&&fresh&&quantityDeltaMatches&&
    expected.confirmationPending===true&&checkpoint?.order?.selectionVerified===true&&
    !scheduledJobs.has(job.id)&&page?.cartRead?.rootFound===true&&
    Matcher.cartSnapshotHasQuantity(page.snapshot,checkpoint.comparisonIdentity||checkpoint.order)){
    try{
      await new Promise(resolve=>setTimeout(resolve,150));
      const second=await chrome.tabs.sendMessage(readTab.id,{type:'GET_CART_DIAGNOSTIC',adapter,order:{id:expected.id,code:expected.code,name:expected.name,aliases:item.aliases||[],pack:requestedPack,quantity:requestedQuantity}});
      reconnectedCartVerified=second?.ok===true&&second.cartRead?.rootFound===true&&
        JSON.stringify(second.snapshot?.rows)===JSON.stringify(page.snapshot.rows)&&
        Matcher.cartSnapshotHasQuantity(second.snapshot,checkpoint.comparisonIdentity||checkpoint.order)&&
        Matcher.comparison.confirms(checkpoint.snapshot,second.snapshot,checkpoint.comparisonIdentity||checkpoint.order);
    }catch{}
  }
  result.checks={baselineMatches:!!baselineMatches,sameCheckpointTab,quantityDeltaMatches,reconnectedCartVerified,matchedRowCount:page?.snapshot?.rows?.length||0};
  const quantityConfirmed=quantityDeltaMatches&&(sameCheckpointTab||reconnectedCartVerified);
  if(!confirmed&&sameOrder&&fresh&&quantityConfirmed){
    const saved=await updateItemStatus({jobId:job.id,groupId:group.id,itemId:item.id,status:'carted',cartConfirmed:true,cartEvidence:{before:checkpoint.snapshot,after:page.snapshot,selectionVerified:true},retryable:false,message:'읽기 전용 재확인에서 동일 품목·규격의 요청 수량 반영을 확인했습니다. 재전송하지 않았습니다.'},{tab:{id:group.tabId||readTab.id}},{readOnlyRecovery:true});
    if(saved?.accepted===true||saved?.alreadyCarted===true){
      const refreshed=await readState(),latest=refreshed.jobs.find(entry=>entry.id===job.id)?.groups.find(entry=>entry.id===group.id)?.orders.find(entry=>entry.id===item.id);
      if(latest)Object.assign(item,latest);
      confirmed=item.status==='carted'&&item.cartConfirmed===true&&item.cartProof?.kind==='quantity_delta';
    }
  }
  if(confirmed&&sameOrder&&fresh)await retireVerifiedWaitingOrders(expected,adapter,job.id,group.id);
  if(sameOrder&&fresh&&confirmed){result.receipt={jobId:job.id,orderId:item.id,supplier:expected.supplier,status:'carted',cartConfirmed:true,cartProof:item.cartProof,executionVersion:item.executionVersion||job.executionVersion||'unknown',code:item.code,pack:item.pack,quantity:item.quantity,message:'저장 결과 또는 실제 수량 증가를 재확인해 완료로 반영했습니다.'+(item.tjpShipping?.pyeongtaek>0?` · 평택센터 출고(익일배송) · 분당 ${item.tjpShipping.bundang} / 평택 ${item.tjpShipping.pyeongtaek}`:'')};result.reason='장바구니 반영 증거를 확인했습니다.';}
  else if(sameOrder&&fresh){
    if(!page?.ok)result.reason=result.page?.reason||'거래처 목록 확인이 필요합니다.';
    else if(!checkpoint)result.reason='현재 목록은 읽었지만 담기 전 기준 기록이 없어 이번 시도의 성공으로 확정하지 않았습니다. 기존 품목 존재만으로는 완료 처리하지 않습니다.';
    else if(!page.snapshot?.rows?.length){
      const read=page.cartRead;
      result.reason=read?.rootFound===false?'유팜몰 #cartList를 찾지 못했습니다.':read?.rawRowCount>0&&read.parsedRowCount===0?`장바구니 원본 ${read.rawRowCount}행에서 상품·규격·수량을 추출하지 못했습니다.`:read?.parsedRowCount>0?`장바구니 ${read.parsedRowCount}건을 읽었지만 요청 코드·상품명에 일치하는 행이 없습니다.`:'실제 장바구니에서 요청 품목과 일치하는 행을 읽지 못했습니다.';
    }else if(!quantityDeltaMatches)result.reason='담기 전후 같은 상품·규격의 요청 수량 증가를 확인하지 못했습니다.';
    else result.reason='재연결된 장바구니에서 동일 품목·규격·수량의 안정된 두 번 읽기를 확인하지 못했습니다.';
  }
  return result;
}

function retireVerifiedWaitingOrders(expected,adapter,verifiedJobId,verifiedGroupId){return serializeVendorProgress(async()=>{
  const state=await readState();let changed=false;
  for(const job of state.jobs||[]){
    if(job.id!==verifiedJobId&&(!Number(expected.lastAddedAt)||Date.parse(job.createdAt||'')<Number(expected.lastAddedAt)-5000))continue;
    for(const group of job.groups||[]){
      if(vendorFor(state.vendors,group.supplier)?.adapter!==adapter||job.id===verifiedJobId&&group.id===verifiedGroupId)continue;
      for(const item of group.orders||[]){
        if(item.status!=='waiting'||String(item.id)!==String(expected.id)||Matcher.normalizeCode(item.code)!==Matcher.normalizeCode(expected.code)||String(item.pack||'').normalize('NFKC').trim()!==String(expected.pack||'').normalize('NFKC').trim()||Number(item.quantity)!==Number(expected.quantity))continue;
        item.status='carted';item.cartConfirmed=true;item.retryable=false;item.message='실제 주문내역에서 확인되어 중복 대기를 완료로 정리했습니다. 다시 담지 않았습니다.';changed=true;
      }
      if(group.orders.length&&group.orders.every(item=>item.status==='carted')){group.status='carted';group.message='실제 목록 확인 완료 · 재전송 없음';}
    }
  }
  if(changed)await writeState(state);
});}

// Recover only persisted, never-executed Shindeok items. No page action or cart click.
async function inspectCartRequestStates(message,sender) {
  if(!trustedAppSender(sender))return {ok:false};
  const state=await readState();let changed=false;
  const items=(Array.isArray(message.orders)?message.orders.slice(0,250):[]).map(expected=>{
    const stopped=state.jobs.find(job=>job.id===expected.jobId&&job.stoppedAt);
    const stoppedItem=stopped&&[...(stopped.compareOrders||[]),...(stopped.groups||[]).flatMap(g=>g.orders||[])].find(item=>String(item.id)===String(expected.id)&&Matcher.normalizeCode(item.code)===Matcher.normalizeCode(expected.code)&&Matcher.comparison.pack(item.pack)===Matcher.comparison.pack(expected.pack)&&Number(item.quantity)===Number(expected.quantity));
    if(stoppedItem&&!(stoppedItem.status==='carted'&&stoppedItem.cartConfirmed))return {id:expected.id,jobId:stopped.id,state:(stopped.stopUnexecutedOrderIds||[]).includes(expected.id)?'unexecuted':'needs_confirmation'};
    const adapter=vendorFor(state.vendors,expected.supplier)?.adapter;
    const candidates=(state.jobs||[]).flatMap(job=>(job.groups||[]).filter(group=>!group.quoteOnly&&!group.comparisonAttempt&&vendorFor(state.vendors,group.supplier)?.adapter===adapter).flatMap(group=>(group.orders||[]).filter(item=>String(item.id)===String(expected.id)&&Matcher.normalizeCode(item.code)===Matcher.normalizeCode(expected.code)&&String(item.pack||'').normalize('NFKC').trim().toUpperCase()===String(expected.pack||'').normalize('NFKC').trim().toUpperCase()&&Number(item.quantity)===Number(expected.quantity)).map(item=>({job,group,item}))));
    const match=candidates.find(({job})=>expected.jobId?job.id===expected.jobId:Number(expected.lastAddedAt)>0&&Date.parse(job.createdAt||'')>=Number(expected.lastAddedAt)-5000);
    const result={id:expected.id,state:'unknown'};
    if(!match)return result;
    const otherActive=candidates.find(({job,group,item})=>scheduledJobs.has(job.id)&&['waiting','searching'].includes(item.status)&&(adapter!=='upharm-wos'||!!group.executionId||group.status==='waiting'));
    if(otherActive){result.jobId=otherActive.job.id;result.state='active';return result;}
    const {job,group,item}=match;result.jobId=job.id;
    const live=scheduledJobs.has(job.id)&&['waiting','searching'].includes(item.status)&&
      (adapter!=='upharm-wos'||!!group.executionId||group.status==='waiting');
    if(live){result.state='active';return result;}
    if(adapter==='upharm-wos'&&group.upharmClaimProtocol===1&&!item.cartStarted&&!item.cartCheckpoint&&!item.cartProof&&
      (item.status==='waiting'||item.cartStarted===false&&['searching','manual_review','failed','login_required'].includes(item.status))){
      // A restarted worker must revoke an old tab's claim token before allowing retry.
      if(group.executionId){group.executionId='';group.status='manual_review';changed=true;}
      result.state='unexecuted';
    }else result.state='needs_confirmation';
    return result;
  });
  if(changed)await writeState(state);
  return {ok:true,items};
}
