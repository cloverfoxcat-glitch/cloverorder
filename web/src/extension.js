// Shared browser scope: extension. Built together as one classic script.

function showVendorTabRefreshNotice(
  message = '확장 업데이트 후 거래처 탭을 F5로 새로고침해 주세요.',
) {
  const el = $('toast');
  if (!el) return;
  el.classList.add('is-top-notice');
  toast(message);
  clearTimeout(showVendorTabRefreshNotice.timer);
  showVendorTabRefreshNotice.timer = setTimeout(() => el.classList.remove('is-top-notice'), 3000);
}

let cartPreparation=null,cartProgressTimer=null,cartStopPending=false,cartProgressDelayTimer=null,cartProgressError='';
function delayCartProgress(panel,startedAt){
  const remaining=1500-(Date.now()-startedAt);
  if(remaining<=0)return false;
  panel.hidden=true;
  if(!cartProgressDelayTimer)cartProgressDelayTimer=setTimeout(()=>{cartProgressDelayTimer=null;renderCartProgress();},remaining);
  return true;
}
function cartPreparationFailure(message){cartProgressError=message;renderCartProgress();return toast(message);}
const stoppedCartQueues=new Map();
function startCartProgressTimer(){
  if(cartProgressTimer)return;
  const tick=()=>{cartProgressTimer=null;renderCartProgress();if(cartPreparation||cartProgressState)cartProgressTimer=setTimeout(tick,1000);};
  cartProgressTimer=setTimeout(tick,1000);
}
function cartElapsed(startedAt){return `경과 ${Math.max(0,Math.floor((Date.now()-startedAt)/1000))}초`;}
function renderCartProgress(activeOrder = null, supplier = '', detail = '') {
  const panel = $('cart-progress'),
    label = $('cart-progress-label'),
    bar = $('cart-progress-bar');
  if (!panel || !label || !bar) return;
  // backdrop-filter on the order stage creates a containing block for fixed descendants.
  if(document.body&&panel.parentElement!==document.body)document.body.append(panel);
  if(activeOrder&&cartProgressState){cartProgressState.current={id:activeOrder.id,name:activeOrder.name,supplier:normalizeOrderSupplier(supplier||activeOrder.supplier)};if(detail)cartProgressState.detail=detail;}
  const stop=$('stop-cart-queue');
  if(stop){stop.disabled=cartStopPending;stop.textContent=cartStopPending?'중지 중…':'중지';}
  if(cartStopPending){label.textContent='중지 요청 중 · 거래처 큐 확인';panel.hidden=false;return;}
  if(cartPreparation){
    if(!cartProgressError&&delayCartProgress(panel,Math.min(cartPreparation.startedAt,cartProgressState?.startedAt||Infinity)))return;
    const running=cartProgressState?.current;
    label.textContent=`${cartStopPending?'중지 요청 중':running?`현재 ${running.supplier} · ${running.name} 실행 중 — 완료 후 진행`:'시작 준비 중 · 확장 연결·기존 담김 확인'} · ${cartElapsed(cartPreparation.startedAt)}`;
    bar.style.width='4%';panel.hidden=false;return;
  }
  if (!cartProgressState) {
    clearTimeout(cartProgressDelayTimer);cartProgressDelayTimer=null;
    if(cartProgressError){label.textContent=cartProgressError;bar.style.width='4%';panel.hidden=false;}else panel.hidden=true;
    return;
  }
  const pending = cartProgressState.orderIds
    .map((id) => ({
      order: state.orders.find((item) => String(item.id) === String(id)),
      request: pendingCartRequest(id),
    }))
    .filter((item) => item.request && item.order);
  if (!pending.length) {
    cartProgressState = null;
    panel.hidden = true;
    return;
  }
  if(!/실패|오류|확인 필요|시간초과/.test(detail||cartProgressState.detail||'')&&delayCartProgress(panel,cartProgressState.startedAt))return;
  const current =
      (activeOrder &&
        pending.find((item) => String(item.order.id) === String(activeOrder.id))?.order) ||
      pending[0].order,
    total = cartProgressState.orderIds.length,
    done = total - pending.length,
    number = Math.min(total, done + 1),
    currentSupplier = normalizeOrderSupplier(supplier || current.supplier);
  if(activeOrder||!cartProgressState.current||!pending.some(item=>String(item.order.id)===String(cartProgressState.current.id)))cartProgressState.current={supplier:currentSupplier,name:current.name,id:current.id};
  if(detail)cartProgressState.detail=detail;
  const shown=cartProgressState.current;
  label.textContent = `${shown.supplier} · ${number}/${total} · ${shown.name}${cartProgressState.detail ? ` · ${cartProgressState.detail}` : ''} · ${cartElapsed(cartProgressState.startedAt)}`;
  bar.style.width = `${Math.max(4, Math.round((done / total) * 100))}%`;
  panel.hidden = false;
}

function beginCartProgress(orders) {
  const previous=cartProgressState?.orderIds.filter(id=>pendingCartRequest(id))||[];
  if(previous.length){cartProgressState.orderIds=[...new Set([...previous,...orders.map(order=>String(order.id))])];renderCartProgress();}
  else{cartProgressState={orderIds:orders.map(order=>String(order.id)),startedAt:cartPreparation?.startedAt||Date.now()};renderCartProgress(orders[0],orders[0]?.supplier);}
  startCartProgressTimer();
}

function ensureExtensionConnection(timeoutMs = 10000) {
  if (state.extensionConnected && Date.now() - state.extensionLastSeen < 25000)
    return Promise.resolve(true);
  if (extensionConnectionCheck) return extensionConnectionCheck;
  extensionConnectionCheck = new Promise((resolve) => {
    const deadline = Date.now() + timeoutMs;
    let nextPingAt = 0;
    const check = () => {
      if (state.extensionConnected && Date.now() - state.extensionLastSeen < 25000) {
        resolve(true);
        return;
      }
      if (Date.now() >= deadline) {
        resolve(false);
        return;
      }
      if (Date.now() >= nextPingAt) {
        pingExtension();
        nextPingAt = Date.now() + 1500;
      }
      setTimeout(check, 250);
    };
    check();
  }).finally(() => {
    extensionConnectionCheck = null;
  });
  return extensionConnectionCheck;
}

const preparingCartOrders = new Set();
function blockedCartOrdersNotice(orders) {
  const pending = orders.filter(order => isPendingOrder(order) && !order.cartedAt),
    active = pending.filter(order => pendingCartRequest(order.id)).length,
    confirmation = pending.filter(order => !pendingCartRequest(order.id) && errorResolutionKind(order) === 'cart-confirmation').length;
  return toast(pending.length
    ? `대기 ${pending.length}건 · 처리 중 ${active}건 · 담김 확인 필요 ${confirmation}건${pending.length > active + confirmation ? ' · 규격·수량·거래처 설정 확인 필요' : ''}`
    : '장바구니 대기 주문이 없습니다.');
}
async function recoverStoppedCartOrders(orders) {
  if (state.extensionQueueProtocol !== 1) return;
  const requests = loadPendingCartRequests(),
    queries = orders.filter(order => pendingCartRequest(order.id) || errorResolutionKind(order) === 'cart-confirmation')
      .map(order => ({ ...cartDiagnosticOrder(order), jobId: cartDiagnosticJobId(order, requests[order.id]), requestJobId: requests[order.id]?.jobId || '', requestCreatedAt: requests[order.id]?.createdAt || 0 }));
  if (!queries.length) return;
  const requestId = crypto.randomUUID();
  const response = new Promise(resolve => {
    const timer = setTimeout(() => { pendingCartDiagnostics.delete(requestId); resolve(null); }, 5000);
    pendingCartDiagnostics.set(requestId, result => { clearTimeout(timer); resolve(result); });
  });
  window.postMessage({source:'cloverorder-web',type:'CLOVERORDER_CART_REQUEST_STATES',version:1,nonce:state.extensionNonce,requestId,orders:queries},window.location.origin);
  const result = await response;
  if (!result?.ok) return;
  const changed = [];
  for (const entry of result.items || []) {
    const expected = queries.find(query => query.id === entry.id),
      order = state.orders.find(order => order.id === entry.id), current = loadPendingCartRequests()[entry.id];
    if (!expected || !order || order.cartedAt || !sameCartDiagnosticOrder(order, expected) ||
      (current?.jobId || '') !== expected.requestJobId || (current?.createdAt || 0) !== expected.requestCreatedAt) continue;
    if (entry.state === 'unexecuted' && entry.jobId) {
      clearCartRequest(order.id);
      if (order.supplierFailures) delete order.supplierFailures[normalizeOrderSupplier(order.supplier)];
      order.extensionMessage = ''; order.status = '확정'; order.retryExhausted = false; order.attemptedSuppliers = [];
      changed.push(order.id);
    } else if (entry.state !== 'active') {
      if (current && !current.retired) retireCartRequest(order.id);
      const supplier = normalizeOrderSupplier(order.supplier);
      order.supplierFailures = { ...order.supplierFailures, [supplier]: { ...order.supplierFailures?.[supplier], kind: 'cart_unconfirmed' } };
      order.status = '거래처 확인 필요';
      if (!order.extensionMessage) order.extensionMessage = '장바구니 반영을 확인하지 못했습니다. 해결에서 담김 재확인 또는 미반영 확인 후 재시도를 눌러주세요.';
      changed.push(order.id);
    }
  }
  if (changed.length) { saveOrders(changed); refreshOrders(); renderCartProgress(); }
}
function cartTimingCache(){try{const cache=JSON.parse(localStorage.getItem(`cloverorder.cart-timings.v1:${state.syncConfig.roomKey}`)||'{}');return cache&&typeof cache==='object'&&!Array.isArray(cache)?cache:{};}catch{return {};}}
function rememberCartTimings(orders,incoming,jobId='',reset=false){
  if(!incoming||typeof incoming!=='object'||Array.isArray(incoming))return;
  const cache=cartTimingCache();
  for(const order of orders){
    const identity=comparisonDiagnosticIdentity(order),previous=cache[order.id];
    if(!reset&&previous?.identity===identity&&previous.timings?.clickAt>incoming.clickAt)continue;
    const same=!reset&&previous?.identity===identity&&(!jobId||!previous.jobId||previous.jobId===jobId),old=same?previous.timings:{};
    cache[order.id]={identity,jobId:jobId||(same?previous.jobId:''),at:Date.now(),timings:{...old,...incoming,web:{...old?.web,...incoming.web},extension:{...old?.extension,...incoming.extension},comparison:{...old?.comparison,...incoming.comparison},suppliers:{...old?.suppliers,...incoming.suppliers}}};
  }
  try{localStorage.setItem(`cloverorder.cart-timings.v1:${state.syncConfig.roomKey}`,JSON.stringify(Object.fromEntries(Object.entries(cache).filter(([,entry])=>entry&&typeof entry==='object').sort((a,b)=>b[1].at-a[1].at).slice(0,100))));}catch{}
}
function cartTimingsFor(order){
  const entry=cartTimingCache()[order.id],jobId=cartDiagnosticJobId(order,loadPendingCartRequests()[order.id]);
  return entry?.identity===comparisonDiagnosticIdentity(order)&&(!entry.jobId||entry.jobId===jobId)?entry.timings:null;
}
async function measureCartPreparation(preparation,orders,key,operation){
  const started=Date.now();
  try{return await operation();}finally{if(preparation){preparation.timings.web[key]=Math.max(0,Date.now()-started);rememberCartTimings(orders,preparation.timings);}}
}
async function sendCartOrders(orders, supplier = '', options = {}) {
  const selected = [...new Map(orders.filter(order => !isUnassignedCartHold(order)).map(order => [String(order.id), order])).values()];
  if(!selected.length && orders.some(isUnassignedCartHold))return toast('미배정·담김 확인 필요 항목은 자동 실행에서 제외했습니다. 거래처와 기존 장바구니를 먼저 확인해주세요.');
  if(cartStopPending){renderCartProgress();return toast('중지 상태를 확인 중입니다.');}
  if(cartPreparation){renderCartProgress();return toast('시작 준비 중 · 기존 처리 상태를 확인 중입니다.');}
  const preparation={startedAt:Date.now(),cancelled:false,timings:{protocol:1,clickAt:Date.now(),web:{connectionMs:0,requestStateMs:0,cartRecheckMs:0}}};cartPreparation=preparation;cartProgressError='';updateBottomBar();
  rememberCartTimings(selected,preparation.timings,'',true);
  renderCartProgress();startCartProgressTimer();
  selected.forEach(order => preparingCartOrders.add(String(order.id)));
  try { return await sendCartOrdersPrepared(selected,supplier,{...options,preparation}); }
  catch(error){cartPreparationFailure(String(error?.message||'장바구니 준비 중 오류가 발생했습니다.'));}
  finally {if(cartPreparation===preparation){if(preparation.timings.web.preparationMs===undefined)preparation.timings.web.preparationMs=Math.max(0,Date.now()-preparation.startedAt);rememberCartTimings(selected,preparation.timings);cartPreparation=null;updateBottomBar();selected.forEach(order=>preparingCartOrders.delete(String(order.id)));renderCartProgress();}}
}
async function sendCartOrdersPrepared(orders, supplier = '', { preserveStockOffers = false,preparation } = {}) {
  orders = orders.filter(order => !isUnassignedCartHold(order));
  recoverPreCartCheckpointFailures(orders);
  preserveExpiredCartRequests();
  applySupplierRulesToOrders(orders);
  let ready = orders.filter((order) => orderCanEnterCart(order) && !order.cartedAt &&
    !pendingCartRequest(order.id) && errorResolutionKind(order) !== 'cart-confirmation');
  if (!ready.length && state.extensionQueueProtocol !== 1 && state.extensionDiagnosticProtocol !== 1) return blockedCartOrdersNotice(orders);
  if (!(await measureCartPreparation(preparation,orders,'connectionMs',()=>ensureExtensionConnection()))) {
    console.info('[CloverOrder Extension] ping-timeout', location.hostname);
    return cartPreparationFailure('확장프로그램이 응답하지 않습니다. 설치·사용 설정을 확인한 뒤 다시 눌러주세요.');
  }
  if(preparation?.cancelled)return;
  if (state.extensionEvidenceProtocol !== 1)
    return cartPreparationFailure(`실행 확장 ${state.extensionVersion || '미확인'}에 필요한 완료 증거 연결이 없습니다. 새 확장 적용 후 앱을 새로고침해주세요.`);
  await measureCartPreparation(preparation,orders,'requestStateMs',()=>recoverStoppedCartOrders(orders));
  if(preparation?.cancelled)return;
  const recovery = await measureCartPreparation(preparation,orders,'cartRecheckMs',()=>reconcileSelectedUnconfirmedCarts(orders));
  if(preparation?.cancelled)return;
  ready = orders.filter(order => state.orders.includes(order) && isPendingOrder(order) && orderCanEnterCart(order) && !order.cartedAt &&
    !pendingCartRequest(order.id) && errorResolutionKind(order) !== 'cart-confirmation');
  if (!ready.length) {
    if (recovery.recovered) return toast(`이미 담긴 ${recovery.recovered}건을 완료로 반영했습니다. 남은 대기 ${orders.filter(isPendingOrder).length}건입니다.`);
    return blockedCartOrdersNotice(orders);
  }
  const needsUpgrade = ready.filter(order => orderNeedsLowestPriceCompare(order) && state.extensionCommonComparisonProtocol !== 1);
  if (needsUpgrade.length) {
    for (const order of needsUpgrade) { order.extensionMessage = '4곳 공통 비교는 확장 0.1.87가 필요합니다. 기존 확장에 덮어쓰기 후 다시 로드하고 앱을 새로고침해주세요.'; order.status = '거래처 확인 필요'; }
    saveOrders(needsUpgrade.map(order => order.id));
    ready = ready.filter(order => !needsUpgrade.includes(order));
    refreshOrders();
    if (!ready.length) return toast('최저가 비교용 확장 0.1.87를 적용해주세요.');
  }
  if (!preserveStockOffers) {
    let changed = false;
    for (const order of ready) {
      if (order.stockOffers) {
        delete order.stockOffers;
        changed = true;
      }
      if (order.supplierFailures) {
        delete order.supplierFailures;
        changed = true;
      }
    }
    if (changed) saveOrders(ready.map((order) => order.id));
  }
  const payload = {
    source: 'cloverorder-web',
    type: 'CLOVERORDER_APPROVED_MANUAL_ORDERS',
    version: 1,
    cartEvidenceProtocol: 1,
    nonce: state.extensionNonce,
    orders: ready.map((order) => {
      const product = String(order.code || '').trim()
          ? resolveProductMatch({ code: order.code, name: order.name }).product
          : state.master.find((item) => item.id === order.productId) ||
            resolveProductMatch({ name: order.name }).product,
        code = String(order.code || product?.code || '').trim(),
        pack = normalizeOrderPack(order.pack),
        supplier = normalizeOrderSupplier(order.supplier);
      if(product && order.name!==product.name){
        order.name=product.name;
        if(order.manualSearchTerm&&!globalThis.CloverOrderMatcher.medicineNames.searchAliases(product.name,[order.manualSearchTerm]).length)delete order.manualSearchTerm;
      }
      if (code && insuranceCodeDigits(order.code) !== insuranceCodeDigits(code)) order.code = code;
      const lowestPriceCompare = orderNeedsLowestPriceCompare({ ...order, code });
      if (lowestPriceCompare && !order.lowestPriceCompare) {
        order.commonComparison = true;
        order.updatedAt = new Date().toISOString();
      }
      const mapping =
        state.supplierMatchMappings[supplierMatchKey(supplier, code, pack)] ||
        orderManualMapping(order, supplier, code, pack);
      return {
        cartTimings:preparation?.timings||null,
        id: order.id,
        productId: product?.id || order.productId || '',
        code,
        name: order.name,
        aliases: globalThis.CloverOrderMatcher.medicineNames.searchAliases(order.name,product?.aliases || []),
        pack,
        packs: product?.packs || [],
        quantity: Number(order.retryQuantity) || order.quantity,
        lowestPriceCompare,
        commonComparison: lowestPriceCompare,
        manufacturer: product?.manufacturer || state.master.find(item=>item.id===order.productId)?.manufacturer || '',
        ...packageIdentity(order),
        preferredContainer: preferredOrderContainer(order, product || state.master.find(item=>item.id===order.productId), pack),
        allowUniqueContainer: false,
        cartAbsenceConfirmedAt: Number(order.cartAbsenceConfirmedAt)||0,
        insurancePrice: orderInsurancePrice({ ...order, code }),
        supplier,
        fixedSupplier: !!order.fixedSupplier,
        manualSupplierSelection: !!order.supplierManuallySelected,
        supplierRulePolicy: supplierRoutingPolicy(product, pack),
        manualSearchTerm: order.manualSearchTerm || '',
        attemptedSuppliers: order.attemptedSuppliers || [],
        supplierPriority: FALLBACK_SUPPLIERS,
        manualMapping: mapping,
        lastAddedAt: Number(order.lastAddedAt) || 0,
        orderQuantity: Number(order.quantity),
        confirmationPending: errorResolutionKind(order) === 'cart-confirmation',
      };
    }),
  };
  ready.forEach(order=>delete order.cartAbsenceConfirmedAt);
  saveOrders(ready.map((order) => order.id));
  if(preparation){preparation.timings.web.preparationMs=Math.max(0,Date.now()-preparation.startedAt);preparation.timings.web.dispatchedAt=Date.now();rememberCartTimings(ready,preparation.timings);}
  markCartRequests(ready);
  beginCartProgress(ready);
  updateBottomBar();
  window.postMessage(payload, window.location.origin);
}

function applyStoppedCartQueue(jobs){
  const changed=[];
  for(const job of jobs||[]){stoppedCartQueues.set(job.jobId,job);}
  for(const job of jobs||[])for(const id of job.orderIds||[]){
    const order=state.orders.find(o=>String(o.id)===String(id)),request=loadPendingCartRequests()[id];
    if(!order||order.cartedAt||request?.jobId!==job.jobId||!cartRequestMatchesOrder(order,request))continue;
    if(job.cartTimings?.[id])rememberCartTimings([order],job.cartTimings[id],job.jobId);
    if((job.unexecutedOrderIds||[]).includes(id)){
      clearCartRequest(id);order.status='확정';order.extensionMessage='';order.retryExhausted=false;
      if(order.supplierFailures)delete order.supplierFailures[normalizeOrderSupplier(order.supplier)];
    }else{
      retireCartRequest(id);order.status='거래처 확인 필요';
      order.extensionMessage=`${job.message||'작업 중지'} · 담기확인필요 · 이미 담겼을 수 있어 자동 재전송하지 않습니다.`;
    }
    changed.push(id);
  }
  if(changed.length){saveOrders(changed);refreshOrders();}
  renderCartProgress();
}
async function stopCartQueue(){
  cartProgressError='';
  if(cartStopPending)return;
  if(cartPreparation){cartPreparation.cancelled=true;cartPreparation=null;preparingCartOrders.clear();}
  cartStopPending=true;renderCartProgress();
  try{
    if(!state.extensionQueueControlProtocol){toast('큐 중지는 확장 0.1.87 적용 후 사용할 수 있습니다. 준비 중 작업은 취소했습니다.');return;}
    const requestId=crypto.randomUUID(),result=await new Promise(resolve=>{
      const timer=setTimeout(()=>{pendingCartDiagnostics.delete(requestId);resolve({ok:false,error:'중지 응답 시간초과 · 담김 확인 전 재실행하지 마세요.'});},8000);
      pendingCartDiagnostics.set(requestId,result=>{clearTimeout(timer);resolve(result);});
      window.postMessage({source:'cloverorder-web',type:'CLOVERORDER_STOP_CART_QUEUE',version:1,nonce:state.extensionNonce,requestId},window.location.origin);
    });
    if(result?.ok){applyStoppedCartQueue(result.jobs);toast('큐를 중지했습니다. 미실행 품목은 다시 실행할 수 있습니다.');}
    else toast(result?.error||'중지 여부를 확인하지 못했습니다.');
  }finally{cartStopPending=false;updateBottomBar();renderCartProgress();}
}

function supplierFallbackReason(detail) {
  const message = String(detail || '');
  if (/티제이팜 검색 미확인.*동일 탭 재검색 차단/.test(message)) return true;
  if (/토큰|token|세션|타임아웃|timeout|시간(?:이)?\s*초과|로딩|조회중/i.test(message))
    return false;
  return (
    /(?:재고\s*(?:(?:가\s*)?0|(?:가\s*)?없(?:습니다|어요|음)|부족)|품절|주문\s*(?:불가|불가능)|주문할\s*수\s*없|담을\s*수\s*없|판매\s*(?:불가|중지)|out\s+of\s+stock|sold\s+out)/i.test(
      message,
    ) ||
    /신청\s*수량이\s*재고\s*수량보다\s*큽니다/i.test(message) ||
    /티제이팜\s*#overlay_1.*(?:타임아웃|재시도\s*실패)/i.test(message) ||
    /(?:검색(?:건수)?\s*[:：]?\s*0(?:\s*건)?|검색0건|검색(?:된)?\s*결과(?:가)?\s*(?:0\s*건|없(?:습니다|음)?)|결과\s*가\s*0\s*건|해당\s*상품이\s*없(?:습니다|음)?|no\s+results|no\s+data)/i.test(
      message,
    ) ||
    /(?:보험\s*코드|EDI|규격|함량|상품명|약어|포장).{0,100}(?:불일치|일치하지|찾지\s*못|없습니다|없음|없어|없다|후보가\s*여러|단일\s*후보가\s*없)|(?:불일치|일치하지|찾지\s*못|없습니다|없음|없어|없다).{0,100}(?:보험\s*코드|EDI|규격|함량|상품명|약어|포장)|No\s+tab\s+with\s+id|일치\s*행\s*없음|일치행없음|검색건수\s*:\s*0/i.test(
      message,
    )
  );
}

function allSuppliersStockConfirmed(order, priority = FALLBACK_SUPPLIERS) {
  return (
    priority.length > 0 &&
    priority.every((supplier) => {
      const evidence = order.supplierFailures?.[supplier];
      return (
        evidence?.stockConfirmed === true &&
        (!evidence.code ||
          insuranceCodeDigits(evidence.code) === insuranceCodeDigits(order.code)) &&
        (!evidence.pack || normalizeOrderPack(evidence.pack) === normalizeOrderPack(order.pack)) &&
        (!evidence.quantity ||
          evidence.quantity === (Number(order.retryQuantity) || Number(order.quantity)))
      );
    })
  );
}

function allSuppliersOutOfStock(order, priority = FALLBACK_SUPPLIERS) {
  return (
    allSuppliersStockConfirmed(order, priority) &&
    priority.every(
      (supplier) =>
        order.supplierFailures[supplier].kind === 'out_of_stock' ||
        order.stockOffers?.[supplier] === 0,
    )
  );
}
function markConfirmedGlobalOutOfStock(order) {
  if (!isPendingOrder(order) || !allSuppliersOutOfStock(order)) return false;
  order.supplier = '';
  order.status = '전 도매처 품절';
  order.retryExhausted = true;
  return true;
}
function reconcileConfirmedStockFailures() {
  const changed = [];
  for (const order of state.orders) {
    if (
      order.workDate !== todayLocal() ||
      isGloballyOutOfStock(order) ||
      pendingCartRequest(order.id)
    )
      continue;
    if (markConfirmedGlobalOutOfStock(order)) changed.push(order.id);
  }
  if (changed.length) saveOrders(changed);
  return changed;
}
function startAutomaticSplitOrder(order, priority) {
  const tried = new Set(normalizeAttemptedSuppliers(order.attemptedSuppliers || []));
  if (
    order.fixedSupplier ||
    !allSuppliersStockConfirmed(order, priority) ||
    priority.some((supplier) => !tried.has(supplier))
  )
    return false;
  const requested = Number(order.retryQuantity) || Number(order.quantity),
    offers = order.stockOffers || {};
  if (!Number.isInteger(requested) || requested < 1) return false;
  let remaining = requested;
  const allocations = [];
  for (const supplier of priority) {
    const available = Math.max(0, Math.floor(Number(offers[supplier]) || 0)),
      quantity = Math.min(remaining, available);
    if (quantity > 0) {
      allocations.push({ supplier, quantity });
      remaining -= quantity;
    }
    if (!remaining) break;
  }
  if (!allocations.length) return false;
  const allocationSummary = allocations
    .map((item) => `${item.supplier} ${item.quantity}개`)
    .join(' + ');
  appendCartHistory(
    { ...order, quantity: requested },
    allocationSummary,
    '분할 담기',
    `요청 ${requested}개 → ${allocationSummary} 담기${remaining ? ` · 전체 재고 부족 · 잔여 ${remaining}개` : ''}`,
    requested,
  );
  const template = { ...order, quantity: requested };
  order.quantity = allocations[0].quantity;
  order.supplier = allocations[0].supplier;
  order.historySplitBatch = true;
  order.status = '확정';
  order.extensionMessage = '';
  order.cartedAt = '';
  order.cartedSupplier = '';
  order.pendingDuplicateMerge = false;
  order.retryExhausted = false;
  order.attemptedSuppliers = [];
  delete order.retryQuantity;
  delete order.stockOffers;
  const send = [order],
    created = [];
  for (const allocation of allocations.slice(1)) {
    const part = {
      ...template,
      id: crypto.randomUUID(),
      syncLocalCreate: true,
      syncServerUpdatedAt: '',
      quantity: allocation.quantity,
      supplier: allocation.supplier,
      historySplitBatch: true,
      status: '확정',
      extensionMessage: '',
      cartedAt: '',
      cartedSupplier: '',
      attemptedSuppliers: [],
      retryExhausted: false,
      updatedAt: new Date().toISOString(),
    };
    delete part.retryQuantity;
    delete part.stockOffers;
    created.push(part);
    send.push(part);
  }
  if (remaining > 0) {
    const pending = {
      ...template,
      id: crypto.randomUUID(),
      syncLocalCreate: true,
      syncServerUpdatedAt: '',
      quantity: remaining,
      supplier: priority[0] || '신덕',
      status: '전 도매처 품절',
      extensionMessage: `전체 재고 부족 · 잔여 ${remaining}개`,
      cartedAt: '',
      cartedSupplier: '',
      attemptedSuppliers: [],
      retryExhausted: true,
      updatedAt: new Date().toISOString(),
    };
    delete pending.retryQuantity;
    delete pending.stockOffers;
    created.push(pending);
  }
  state.orders.push(...created);
  saveOrders([order.id, ...created.map((item) => item.id)]);
  refreshOrders();
  toast(
    `${order.name} · 재고에 맞춰 ${allocations.map((item) => `${item.supplier} ${item.quantity}개`).join(' + ')} 분할 담기를 시작합니다${remaining ? ` · 잔여 ${remaining}개` : ''}`,
  );
  sendCartOrders(send, '');
  return true;
}

function supplierReviewCode(value) {
  return String(value || '')
    .normalize('NFKC')
    .replace(/\D/g, '')
    .replace(/^0+(?=\d)/, '');
}

function supplierCandidateCode(candidate) {
  return (
    [
      candidate?.insuranceCode,
      candidate?.ediCode,
      candidate?.insCode,
      candidate?.basisPriceCode,
      candidate?.['기준가코드'],
      candidate?.code,
    ]
      .map(supplierReviewCode)
      .find((value) => value.length >= 6 && value.length <= 12) || ''
  );
}

function renderSupplierMatchReviews(openOrderId = '') {
  const dialog = $('supplier-match-dialog'),
    list = $('supplier-match-review-list');
  if (!dialog || !list) return;
  if (openOrderId) activeSupplierMatchReviewId = String(openOrderId);
  else if (!dialog.open) activeSupplierMatchReviewId = '';
  const visibleReviews = activeSupplierMatchReviewId
    ? pendingSupplierMatchReviews.filter(
        (item) => String(item.order?.id) === activeSupplierMatchReviewId,
      )
    : [];
  $('supplier-match-count').textContent = String(
    activeSupplierMatchReviewId ? visibleReviews.length : pendingSupplierMatchReviews.length,
  );
  list.innerHTML = visibleReviews
    .map((item, index) => {
      const order = item.order || {},
        supplier = normalizeOrderSupplier(item.supplier),
        allCandidates = Array.isArray(item.candidates) ? item.candidates : [],
        requestedCode = supplierReviewCode(order.code),
        candidates = allCandidates.filter(
          (candidate) => !requestedCode || supplierCandidateCode(candidate) === requestedCode,
        ),
        mismatches = allCandidates.filter(
          (candidate) => requestedCode && supplierCandidateCode(candidate) !== requestedCode,
        );
      const renderCandidate = (candidate, candidateIndex, disabled = false) =>
        `<div class="supplier-match-choice"><label class="supplier-match-candidate ${disabled ? 'is-code-mismatch' : ''}"><input type="radio" name="match-candidate-${index}" data-candidate-index="${candidateIndex}" ${disabled ? 'disabled' : ''} ${!disabled && candidateIndex === allCandidates.indexOf(candidates[0]) ? 'checked' : ''} /><strong>${escapeHtml(candidate.vendorName)}</strong><span class="candidate-meta">제약사 ${escapeHtml(candidate.vendorManufacturer || '확인 불가')}</span><span class="candidate-meta">규격 ${escapeHtml(candidate.vendorPack || '확인 불가')}</span><span class="candidate-meta">보험코드 ${escapeHtml(supplierCandidateCode(candidate) || '미등록')}${disabled ? ' · 보험코드 불일치(선택 불가)' : ''}</span><span class="candidate-meta">${candidate.stock === null || candidate.stock === undefined ? '재고 확인 불가' : Number(candidate.stock) > 0 ? `재고 ${Number(candidate.stock).toLocaleString('ko-KR')}` : '재고 없음'}</span><span class="candidate-meta">${candidate.price === null || candidate.price === undefined ? '단가 미확인' : `${Number(candidate.price).toLocaleString('ko-KR')}원`}</span>${candidate.vendorNote ? `<span class="candidate-meta">비고 ${escapeHtml(candidate.vendorNote)}</span>` : ''}</label>${disabled ? '' : `<button type="button" class="button secondary supplier-match-direct-save" data-match-candidate-save="${escapeHtml(order.id)}" data-candidate-index="${candidateIndex}">이 후보로 담기</button>`}</div>`;
      const emptyText = requestedCode
        ? '보험코드가 정확히 일치하는 후보가 없습니다. 코드를 확인하지 않은 이름 유사 후보는 선택할 수 없습니다.'
        : '표시할 검색 후보가 없습니다. 직접 검색어를 입력하거나 다음 거래처로 넘길 수 있습니다.';
      return `<article class="supplier-match-review" data-review-order="${escapeHtml(order.id)}"><div class="supplier-match-order"><strong>${escapeHtml(order.name)}</strong><span>보험코드 ${escapeHtml(order.code || '미등록')}</span><span>주문규격 ${escapeHtml(order.pack)}</span><span>수량 ${escapeHtml(order.quantity)}</span><span>${escapeHtml(supplier)}</span></div><p class="supplier-match-reason">${escapeHtml(item.reason || '검색 결과에서 상품을 확정하지 못했습니다.')}</p><div class="supplier-match-candidates">${candidates.map((candidate) => renderCandidate(candidate, allCandidates.indexOf(candidate))).join('') || `<p class="small">${emptyText}</p>`}${mismatches.length ? `<details class="supplier-match-mismatches"><summary>보험코드 불일치 후보 ${mismatches.length}건 (선택 불가)</summary>${mismatches.map((candidate) => renderCandidate(candidate, allCandidates.indexOf(candidate), true)).join('')}</details>` : ''}</div><div class="supplier-match-research"><label>직접 검색어 입력 후 재검색<input type="text" data-match-term="${escapeHtml(order.id)}" placeholder="예: 약품명 일부 또는 거래처 별칭" /></label><button type="button" class="button secondary" data-match-research="${escapeHtml(order.id)}">재검색</button><button type="button" class="button secondary" data-match-add-product="${escapeHtml(order.id)}">약품 설정에 새 매칭/품목 추가</button></div><div class="supplier-match-actions"><button type="button" class="button secondary" data-match-next="${escapeHtml(order.id)}">없음 / 다음 거래처로 넘기기</button><button type="button" class="button primary" data-match-save="${escapeHtml(order.id)}" ${candidates.length ? '' : 'disabled'}>매칭 저장 후 담기</button></div></article>`;
    })
    .join('');
  if (openOrderId && visibleReviews.length && !dialog.open) dialog.showModal();
  if (activeSupplierMatchReviewId && !visibleReviews.length) {
    activeSupplierMatchReviewId = '';
    if (dialog.open) dialog.close();
  }
  if (!pendingSupplierMatchReviews.length && dialog.open) dialog.close();
  list
    .querySelectorAll('[data-match-save]')
    .forEach(
      (button) =>
        (button.onclick = () => resolveSupplierMatch(button.dataset.matchSave, 'save', list)),
    );
  list
    .querySelectorAll('[data-match-candidate-save]')
    .forEach(
      (button) =>
        (button.onclick = () =>
          resolveSupplierMatch(
            button.dataset.matchCandidateSave,
            'save',
            list,
            Number(button.dataset.candidateIndex),
          )),
    );
  list
    .querySelectorAll('[data-match-next]')
    .forEach(
      (button) =>
        (button.onclick = () => resolveSupplierMatch(button.dataset.matchNext, 'next', list)),
    );
  list.querySelectorAll('[data-match-research]').forEach(
    (button) =>
      (button.onclick = () => {
        const id = button.dataset.matchResearch,
          review = pendingSupplierMatchReviews.find(
            (item) => String(item.order?.id) === String(id),
          ),
          order = state.orders.find((item) => String(item.id) === String(id)),
          card = button.closest('.supplier-match-review'),
          term = String(card?.querySelector('[data-match-term]')?.value || '').trim();
        if (!review || !order) return;
        if (!term) {
          toast('도매몰에서 다시 검색할 약품명이나 별칭을 입력해주세요.');
          return;
        }
        if (!state.extensionConnected) {
          toast('확장프로그램이 연결된 뒤 다시 검색해주세요.');
          return;
        }
        order.manualSearchTerm = term;
        order.supplier = normalizeOrderSupplier(review.supplier);
        order.matchNeedsReview = false;
        order.matchSuggestions = [];
        order.status = '확정';
        order.retryExhausted = false;
        pendingSupplierMatchReviews.splice(pendingSupplierMatchReviews.indexOf(review), 1);
        saveOrders([order.id]);
        refreshOrders();
        renderSupplierMatchReviews();
        sendCartOrders([order], order.supplier);
      }),
  );
  list.querySelectorAll('[data-match-add-product]').forEach(
    (button) =>
      (button.onclick = () => {
        const review = pendingSupplierMatchReviews.find(
          (item) => String(item.order?.id) === String(button.dataset.matchAddProduct),
        );
        if (!review) return;
        const order = review.order || {};
        $('supplier-match-dialog').close();
        openProduct(order.productId || '');
        if (!$('product-id').value) {
          $('product-name').value = order.name || '';
          $('product-code').value = order.code || '';
          $('product-packs').value = order.pack || '';
          $('product-supplier').value = normalizeOrderSupplier(review.supplier);
        }
        $('product-name').focus();
      }),
  );
}

async function resolveSupplierMatch(orderId, action, list, candidateIndexOverride = null) {
  const reviewIndex = pendingSupplierMatchReviews.findIndex(
    (item) => String(item.order?.id) === String(orderId),
  );
  if (reviewIndex < 0) return;
  const review = pendingSupplierMatchReviews[reviewIndex],
    order = state.orders.find((item) => String(item.id) === String(orderId));
  if (!order) {
    pendingSupplierMatchReviews.splice(reviewIndex, 1);
    renderSupplierMatchReviews();
    return;
  }
  if (!state.extensionConnected) {
    toast('확장프로그램이 연결된 뒤 다시 선택해주세요.');
    return;
  }
  const supplier = normalizeOrderSupplier(review.supplier),
    priority = enabledSupplierPriority();
  let nextSupplier = '';
  if (action === 'save') {
    const card = [...list.querySelectorAll('.supplier-match-review')].find(
      (element) => element.dataset.reviewOrder === String(orderId),
    );
    const selected = card?.querySelector('input[type="radio"]:checked'),
      candidateIndex = Number.isInteger(candidateIndexOverride)
        ? candidateIndexOverride
        : Number(selected?.dataset.candidateIndex),
      candidate = review.candidates?.[candidateIndex];
    if (!candidate) {
      toast('도매상 후보를 선택해주세요.');
      return;
    }
    if (
      supplierReviewCode(order.code) &&
      supplierCandidateCode(candidate) !== supplierReviewCode(order.code)
    ) {
      toast('보험코드가 일치하는 후보만 저장할 수 있습니다.');
      return;
    }
    const mapping = {
      supplier,
      code: order.code,
      pack: order.pack,
      vendorCode: candidate.vendorCode || '',
      vendorName: candidate.vendorName,
      vendorPack: candidate.vendorPack,
      vendorRowSignature: candidate.vendorRowSignature || '',
    };
    if (!saveSupplierMatchMapping(mapping)) {
      toast('매칭 정보를 저장하지 못했습니다.');
      return;
    }
    if (state.syncClient && !(await syncSupplierSettingsToSupabase()))
      toast('매칭은 이 기기에 저장했습니다. 다른 기기와 동기화는 확인이 필요합니다.');
  } else {
    const attempted = new Set(
      normalizeAttemptedSuppliers([...(order.attemptedSuppliers || []), supplier]),
    );
    nextSupplier = priority.find((name) => !attempted.has(name)) || '';
    if (!nextSupplier) {
      toast(`${order.name} · 다음 거래처가 없습니다.`);
      return;
    }
  }
  pendingSupplierMatchReviews.splice(reviewIndex, 1);
  if (action === 'save') {
    order.matchNeedsReview = false;
    order.matchSuggestions = [];
  }
  if (
    action === 'save' &&
    supplier === '지오팜' &&
    /규격\s*(?:불일치|다름)/i.test(order.extensionMessage || '')
  )
    order.extensionMessage = '';
  order.supplier = action === 'save' ? supplier : nextSupplier;
  order.status = '확정';
  order.retryExhausted = false;
  order.attemptedSuppliers = normalizeAttemptedSuppliers([
    ...(order.attemptedSuppliers || []),
    supplier,
  ]);
  saveOrders([order.id]);
  refreshOrders();
  renderSupplierMatchReviews();
  sendCartOrders([order], order.supplier);
}

function extensionMessage(event) {
  if (event.source !== window || event.origin !== window.location.origin) return;
  const data = event.data;
  if (!data || data.source !== 'cloverorder-extension') return;
  if (data.type === 'CLOVERORDER_EXTENSION_PONG' && data.nonce === state.extensionNonce) {
    const wasConnected = state.extensionConnected;
    state.extensionConnected = true;
    state.extensionVersion = String(data.extensionVersion || '');
    state.extensionBridgeVersion = String(data.bridgeVersion || '확인 불가');
    state.extensionDiagnosticProtocol = Number(data.cartDiagnosticProtocol) || 0;
    state.extensionEvidenceProtocol = Number(data.cartEvidenceProtocol) || 0;
    state.extensionCommonComparisonProtocol = Number(data.commonComparisonProtocol) || 0;
    state.extensionQueueProtocol = Number(data.queueStateProtocol) || 0;
    state.extensionQueueControlProtocol=Number(data.queueControlProtocol)||0;
    state.extensionLastSeen = Date.now();
    if (!wasConnected) updateBottomBar();
    updateExtensionVersionStatus();
    if (
      state.extensionDiagnosticProtocol === 1 &&
      state.extensionVersion.localeCompare('0.1.57', undefined, { numeric: true }) >= 0
    )
      void recheckUnconfirmedCarts();
    return;
  }
  if(data.type==='CLOVERORDER_QUEUE_STOPPED'){applyStoppedCartQueue([data]);return;}
  if (data.type === 'CLOVERORDER_STOP_CART_QUEUE' || data.type === 'CLOVERORDER_ORDER_DIAGNOSTIC' || data.type === 'CLOVERORDER_CART_REQUEST_STATES') {
    const complete = pendingCartDiagnostics.get(data.requestId);
    if (complete) {
      pendingCartDiagnostics.delete(data.requestId);
      complete(data.result || { ok: false, reason: '진단 응답 없음' });
    }
    return;
  }
  if (data.type === 'CLOVERORDER_QUEUE_RECEIVED') {
    updateBottomBar();
    if (data.ok) {
      if (data.jobId) {
        const requests = loadPendingCartRequests();
        for (const id of data.orderIds || []) if (requests[id]) {requests[id].jobId=data.jobId;const order=state.orders.find(o=>String(o.id)===String(id));if(order){const timing=cartTimingsFor(order);if(timing)rememberCartTimings([order],{...timing,web:{...timing.web,bridgeMs:Math.max(0,Date.now()-(timing.web.dispatchedAt||Date.now()))}},data.jobId);}}
        savePendingCartRequests(requests);
        if(stoppedCartQueues.has(data.jobId))applyStoppedCartQueue([stoppedCartQueues.get(data.jobId)]);
      }
      if(cartProgressState){cartProgressState.detail=data.queueMessage||'거래처 대기열 전달 완료';renderCartProgress();}
      toast(data.queueMessage||`${data.count || 0}개 승인 항목을 도매처별 대기열로 전달했습니다.`);
    } else {
      for (const id of data.orderIds || []) clearCartRequest(id);
      renderCartProgress();
      toast(data.error || 'Extension에 전달하지 못했습니다.');
    }
    return;
  }
  if (data.type === 'CLOVERORDER_MATCH_REVIEW_READY') {
    const incoming = Array.isArray(data.items) ? data.items : [];
    for (const item of incoming) {
      if (!item?.order?.id || !Array.isArray(item.candidates)) continue;
      const index = pendingSupplierMatchReviews.findIndex(
        (current) => String(current.order?.id) === String(item.order.id),
      );
      if (index >= 0) pendingSupplierMatchReviews[index] = item;
      else pendingSupplierMatchReviews.push(item);
    }
    return;
  }
  if (data.type === 'CLOVERORDER_QUEUE_PROGRESS') {
    const requests = loadPendingCartRequests(),
      supplier = normalizeOrderSupplier(data.supplier);
    for (const id of Array.isArray(data.orderIds) ? data.orderIds.map(String) : []) {
      const request = requests[id],
        order = state.orders.find((item) => String(item.id) === id);
      if (
        request &&
        request.retired !== true &&
        data.jobId && request.jobId === data.jobId &&
        order &&
        !order.cartedAt &&
        normalizeOrderSupplier(request.supplier) === supplier
      ) {
        request.expiresAt = Date.now() + CART_REQUEST_TTL_MS;
      }
    }
    savePendingCartRequests(requests);
    return;
  }
  if (data.type === 'CLOVERORDER_VENDOR_TAB_DISCONNECTED') {
    const ids = [...new Set((Array.isArray(data.orderIds) ? data.orderIds : []).map(String))],
      changed = [];
    for (const id of ids) {
      const order = state.orders.find((item) => String(item.id) === id);
      const request = loadPendingCartRequests()[id];
      if (!order || order.cartedAt || !data.jobId || request?.jobId !== data.jobId) continue;
      if ((data.unexecutedOrderIds || []).map(String).includes(id)) {
        clearCartRequest(id);
        if (order.supplierFailures) delete order.supplierFailures[normalizeOrderSupplier(order.supplier)];
        order.extensionMessage = ''; order.status = '확정'; order.retryExhausted = false;
        changed.push(id); continue;
      }
      retireCartRequest(id);
      order.status = '거래처 확인 필요';
      order.extensionMessage = data.message || '거래처 연결이 끊겨 장바구니 반영을 확인하지 못했습니다. 재전송하지 않고 대기를 유지했습니다.';
      order.matchCandidates = [];
      changed.push(id);
    }
    if (changed.length) {
      saveOrders(changed);
      refreshOrders();
    }
    renderCartProgress();
    showVendorTabRefreshNotice(
      data.message || '확장 업데이트 후 거래처 탭을 F5로 새로고침해 주세요.',
    );
    return;
  }
  if (data.type === 'CLOVERORDER_CONFIRMED_CART_RESULTS') {
    for (const result of Array.isArray(data.results) ? data.results : [])
      extensionMessage({
        source: window,
        origin: window.location.origin,
        data: {
          ...result,
          source: 'cloverorder-extension',
          type: 'CLOVERORDER_ITEM_STATUS',
          reconciled: true,
        },
      });
    return;
  }
  if (data.type === 'CLOVERORDER_ITEM_STATUS') {
    const order = state.orders.find((item) => item.id === data.orderId);
    if (!order) return;
    const stored = loadPendingCartRequests()[order.id];
    if (
      data.reconciled &&
      !(
        stored &&
        stored.jobId === data.jobId &&
        data.status === 'carted' &&
        data.cartConfirmed === true &&
        cartRequestMatchesOrder(order, stored) &&
        insuranceCodeDigits(data.code) === insuranceCodeDigits(stored.code) &&
        normalizeOrderPack(data.pack) === stored.pack &&
        Number(data.quantity) === stored.quantity
      )
    )
      return;
    const request = data.reconciled ? stored : pendingCartRequest(order.id);
    if (!request || (request.jobId && data.jobId && request.jobId !== data.jobId)) return;
    if (
      request.code !== undefined &&
      (insuranceCodeDigits(order.code) !== insuranceCodeDigits(request.code) ||
        normalizeOrderPack(order.pack) !== request.pack ||
        Number(order.quantity) !== request.orderQuantity)
    )
      return;
    const current = normalizeOrderSupplier(data.supplier || request.supplier || order.supplier);
    if (!request.lowestPriceCompare && request.supplier && current !== request.supplier) return;
    order.extensionAttemptVersion = String(data.executionVersion || request.executionVersion || '');
    order.extensionAttemptJobId = String(data.jobId || request.jobId || '');
    order.extensionAttemptAt = Number(request.createdAt) || 0;
    if (current === '신덕' && Number.isInteger(data.searchSequence) && data.searchSequence > 0) {
      const requests = loadPendingCartRequests();
      const latest = Math.max(0, ...Object.values(requests).filter(item => item.jobId === data.jobId).map(item => Number(item.searchSequence) || 0));
      if (data.status === 'searching' && data.searchSequence < latest) return;
      if (requests[order.id]) {
        requests[order.id].searchSequence = data.searchSequence;
        requests[order.id].searchToken = String(data.searchToken || '');
        savePendingCartRequests(requests);
      }
    }
    if(data.cartTimings)rememberCartTimings([order],data.cartTimings,data.jobId||request.jobId||'');
    order.extensionMessage = String(data.message || '');
    if (request.lowestPriceCompare && Array.isArray(data.comparisonDiagnostics)) rememberComparisonDiagnostics(order, data.comparisonDiagnostics, data.jobId || request.jobId || '');
    if (request.lowestPriceCompare && data.comparisonComplete === true) {
      const comparison = data.priceComparison;
      const valid =
        comparison && comparison.protocol === 1 && comparison.successCount === 4 && comparison.failureCount === 0 &&
        FALLBACK_SUPPLIERS.includes(current) &&
        comparison.winner === current &&
        Number.isFinite(comparison.price) && comparison.price > 0 &&
        insuranceCodeDigits(comparison.code) === insuranceCodeDigits(order.code) &&
        normalizeOrderPack(comparison.pack) === normalizeOrderPack(order.pack);
      order.priceComparison = valid ? comparison : null;
      rememberComparisonPrice(order, order.priceComparison);
      if (valid) {
        order.supplier = current;
        const requests = loadPendingCartRequests();
        if (requests[order.id]) {
          requests[order.id].supplier = current;
          savePendingCartRequests(requests);
        }
      }
      saveOrders([order.id]);
      refreshOrders();
    }
    if (Array.isArray(data.candidates)) order.matchCandidates = data.candidates;
    order.attemptedSuppliers = normalizeAttemptedSuppliers([
      ...(order.attemptedSuppliers || []),
      ...(Array.isArray(data.attemptedSuppliers) ? data.attemptedSuppliers : []),
    ]);
    renderCartProgress(order, current, order.extensionMessage);
    if (Number.isFinite(data.stockAvailable) && data.stockAvailable >= 0) {
      order.stockOffers = {
        ...(order.stockOffers || {}),
        [current]: Math.floor(data.stockAvailable),
      };
    }
    const proof = data.cartProof;
    const proofMatches = proof?.kind === 'quantity_delta' &&
      insuranceCodeDigits(proof.code) === insuranceCodeDigits(request.code) &&
      normalizeOrderPack(proof.pack) === request.pack && Number(proof.quantity) === request.quantity;
    if (data.status === 'carted' && (data.cartConfirmed !== true || !proofMatches)) {
      appendCartHistory(
        order,
        current,
        '담기 확인 실패',
        '도매몰 장바구니 반영 완료 신호를 받지 못했습니다. 대기 주문을 유지했습니다.',
        order.quantity,
      );
      retireCartRequest(order.id);
      order.status = '거래처 확인 필요';
      order.cartedAt = '';
      order.cartedSupplier = '';
      order.extensionMessage =
        '장바구니 반영 완료 신호를 확인하지 못했습니다. 대기 목록에 유지했습니다.';
      saveOrders([order.id]);
      refreshOrders();
      renderCartProgress();
      toast(`${order.name} · 장바구니 담기 확인이 없어 대기 상태로 유지했습니다.`);
      return;
    }
    if (data.status === 'carted') {
      appendCartHistory(
        order,
        current,
        cartHistoryStatus(order.extensionMessage, 'carted', false, !!order.historySplitBatch),
        order.extensionMessage || '장바구니 담기 완료',
        order.quantity,
      );
      clearCartRequest(order.id);
      order.supplier = current;
      order.status = '장바구니 담기 완료';
      order.cartedAt = todayLocal();
      order.cartedSupplier = current;
      order.pendingDuplicateMerge = false;
      delete order.retryQuantity;
      delete order.stockOffers;
      order.attemptedSuppliers = normalizeAttemptedSuppliers([
        ...(order.attemptedSuppliers || []),
        current,
      ]);
      saveOrders([order.id]);
      void flushPendingOrderSync();
      refreshOrders();
      renderCartProgress();
      toast(`${order.name} · ${current} 장바구니 담기 완료`);
      return;
    }
    if (['failed', 'manual_review', 'login_required'].includes(data.status)) {
      const kind = String(data.failureKind || 'unknown'),
        stockConfirmed =
          data.stockConfirmed === true && ['out_of_stock', 'stock_shortage'].includes(kind);
      if (stockConfirmed && kind === 'out_of_stock')
        order.stockOffers = { ...(order.stockOffers || {}), [current]: 0 };
      order.supplierFailures = {
        ...(order.supplierFailures || {}),
        [current]: {
          kind,
          stockConfirmed,
          code: order.code || '',
          pack: normalizeOrderPack(order.pack),
          quantity: Number(order.retryQuantity) || Number(order.quantity),
        },
      };
      order.attemptedSuppliers = normalizeAttemptedSuppliers([
        ...(order.attemptedSuppliers || []),
        current,
      ]);
      const priority = FALLBACK_SUPPLIERS,
        tried = new Set(order.attemptedSuppliers),
        currentIndex = priority.indexOf(current),
        fallbackSequence =
          currentIndex >= 0
            ? [...priority.slice(currentIndex + 1), ...priority.slice(0, currentIndex)]
            : priority,
        next = fallbackSequence.find((name) => !tried.has(name));
      const retryable =
          ['failed', 'manual_review'].includes(data.status) &&
          data.retryable === true &&
          supplierFallbackReason(order.extensionMessage),
        canAutoFallback =
          retryable &&
          !(request.lowestPriceCompare && data.comparisonComplete === true) &&
          !order.fixedSupplier &&
          !order.supplierManuallySelected &&
          current !== EXCLUSIVE_SUPPLIER;
      const failureStatus = cartHistoryStatus(
        order.extensionMessage,
        data.status,
        !!(canAutoFallback && next),
        !!order.historySplitBatch,
      );
      appendCartHistory(
        order,
        current,
        failureStatus,
        `${order.extensionMessage || '도매상 장바구니 처리 실패'}${canAutoFallback && next ? ` → ${next}로 전환` : ''}`,
        order.quantity,
      );
      if (markConfirmedGlobalOutOfStock(order)) {
        clearCartRequest(order.id);
        saveOrders([order.id]);
        refreshOrders();
        renderCartProgress();
        return;
      }
      retireCartRequest(order.id);
      if (canAutoFallback && next) {
        order.supplier = next;
        order.status = '확정';
        order.retryExhausted = false;
        saveOrders([order.id]);
        refreshOrders();
        toast(`${order.name} · ${current} 실패, ${next}로 다시 시도합니다.`);
        sendCartOrders([order], next, { preserveStockOffers: true });
        return;
      }
      renderCartProgress();
      if (canAutoFallback && startAutomaticSplitOrder(order, priority)) return;
      if (canAutoFallback && allSuppliersStockConfirmed(order, priority)) {
        order.supplier = '';
        order.status = '전 도매처 품절';
        order.retryExhausted = true;
      } else order.status = '거래처 확인 필요';
      saveOrders([order.id]);
      refreshOrders();
      toast(
        order.status === '전 도매처 품절'
          ? `${order.name} · 전 도매처 품절`
          : `${order.name} · ${order.fixedSupplier ? '고정 거래처에서 처리되지 않았습니다.' : order.extensionMessage || '거래처 확인 필요'}`,
      );
    }
  }
}

function updateExtensionVersionStatus() {
  const node = $('extension-version-status');
  if (node)
    node.textContent = `확장 버전: ${state.extensionConnected && state.extensionVersion ? `v${state.extensionVersion}` : '미연결'}`;
}

function cartRequestMatchesOrder(order, request) {
  return (
    Number(request.expiresAt) + 24 * 60 * 60 * 1000 > Date.now() &&
    isPendingOrder(order) &&
    insuranceCodeDigits(order.code) === insuranceCodeDigits(request.code) &&
    normalizeOrderPack(order.pack) === request.pack &&
    Number(order.quantity) === request.orderQuantity &&
    normalizeOrderSupplier(order.supplier) === request.supplier
  );
}
function preserveExpiredCartRequests() {
  const requests = loadPendingCartRequests(), changed = [];
  for (const order of state.orders) {
    const request = requests[order.id];
    if (!request || request.retired === true || Number(request.expiresAt) > Date.now() ||
      !cartRequestMatchesOrder(order, request) || errorResolutionKind(order) === 'cart-confirmation') continue;
    order.status = '거래처 확인 필요';
    order.extensionMessage = '처리 응답 기한이 지나 장바구니 반영을 확인하지 못했습니다. 중복 방지를 위해 대기를 유지했습니다.';
    changed.push(order.id);
  }
  if (changed.length) { saveOrders(changed); refreshOrders(); }
}
function pingExtension() {
  preserveExpiredCartRequests();
  const requests = loadPendingCartRequests();
  const resultsFor = state.orders
    .filter(
      (order) =>
        requests[order.id]?.jobId &&
        ORDER_SUPPLIERS.includes(requests[order.id].supplier) &&
        cartRequestMatchesOrder(order, requests[order.id]),
    )
    .map((order) => ({
      orderId: order.id,
      jobId: requests[order.id].jobId,
      code: requests[order.id].code,
      pack: requests[order.id].pack,
      quantity: requests[order.id].quantity,
    }));
  window.postMessage(
    {
      source: 'cloverorder-web',
      type: 'CLOVERORDER_EXTENSION_PING',
      version: 1,
      nonce: state.extensionNonce,
      resultsFor,
    },
    window.location.origin,
  );
}

function cartDiagnosticJobId(order, request) {
  if (request?.jobId) return request.jobId;
  // Synced orders retain the actual attempt ID even when this device has no local lease.
  const attemptedAt = Number(order?.extensionAttemptAt) || 0,
    addedAt = Number(order?.lastAddedAt) || Date.parse(order?.createdAt || '') || 0;
  return attemptedAt && addedAt && attemptedAt >= addedAt - 5000
    ? String(order.extensionAttemptJobId || '') : '';
}
async function reconcileSelectedUnconfirmedCarts(orders) {
  const summary = { checked: 0, recovered: 0 };
  if (state.extensionDiagnosticProtocol !== 1) return summary;
  const targets = orders.filter(order => state.orders.includes(order) && isPendingOrder(order) &&
    ['신덕','지오팜','백제약품','청원양행'].includes(normalizeOrderSupplier(order.supplier)) &&
    errorResolutionKind(order) === 'cart-confirmation' && !pendingCartRequest(order.id));
  let cursor = 0;
  const deadline = Date.now() + 12000, changed = [];
  // Complete the read-only phase before starting any new basket additions.
  await Promise.all(Array.from({length: Math.min(4, targets.length)}, async () => {
    while (cursor < targets.length && Date.now() < deadline) {
      const order = targets[cursor++];
      if (!state.orders.includes(order) || !isPendingOrder(order) || pendingCartRequest(order.id)) continue;
      const expected = cartDiagnosticOrder(order), previous = loadPendingCartRequests()[order.id];
      let result;
      try { result = await requestCartDiagnostic(expected, { timeoutMs: 12000 }); }
      catch { result = { ok: false, reason: '거래처 장바구니 재확인 응답을 받지 못했습니다.' }; }
      summary.checked++;
      const current = loadPendingCartRequests()[order.id];
      if (!state.orders.includes(order) || !sameCartDiagnosticOrder(order, expected) ||
        (current?.jobId || '') !== (previous?.jobId || '') ||
        (current?.createdAt || 0) !== (previous?.createdAt || 0) || pendingCartRequest(order.id)) continue;
      if (applyVerifiedCartDiagnostic(order, expected, result)) summary.recovered++;
      else {
        const supplier = normalizeOrderSupplier(order.supplier);
        let detail = order.extensionMessage || `[${supplier}] 담기 확인 필요`;
        for (const reason of [result?.job?.error, result?.reason || '요청 규격·수량의 실제 반영 근거를 확인하지 못했습니다.'])
          if (reason && !detail.includes(reason)) detail += ` · ${reason}`;
        order.extensionMessage = detail;
        order.status = '거래처 확인 필요';
        changed.push(order.id);
      }
    }
  }));
  if (changed.length) { saveOrders(changed); refreshOrders(); }
  return summary;
}
function cartDiagnosticOrder(order) {
  return {
    id: String(order.id),
    name: order.name,
    code: String(order.code || ''),
    pack: normalizeOrderPack(order.pack),
    quantity: Number(order.retryQuantity) || Number(order.quantity),
    orderQuantity: Number(order.quantity),
    supplier: normalizeOrderSupplier(order.supplier),
    confirmationPending: errorResolutionKind(order) === 'cart-confirmation',
    lastAddedAt:
      Number(order.lastAddedAt) || Date.parse(order.createdAt || order.updatedAt || '') || 0,
  };
}
function sameCartDiagnosticOrder(order, expected) {
  const current = cartDiagnosticOrder(order);
  return (
    isPendingOrder(order) &&
    ['id', 'code', 'pack', 'quantity', 'orderQuantity', 'supplier', 'lastAddedAt', 'confirmationPending'].every(
      (key) => current[key] === expected[key],
    )
  );
}
async function requestCartDiagnostic(expected, { timeoutMs = 15000 } = {}) {
  if (!(await ensureExtensionConnection()))
    return {
      ok: false,
      reason: '확장 연결 응답을 받지 못했습니다.',
      extensionVersion: state.extensionVersion,
    };
  const parts = String(state.extensionVersion || '')
    .split('.')
    .map(Number);
  if (parts[0] === 0 && parts[1] === 1 && parts[2] < 56)
    return {
      ok: false,
      reason: '실행 중인 확장에 읽기 전용 진단 기능이 없습니다. 0.1.56 적용이 필요합니다.',
      extensionVersion: state.extensionVersion,
    };
  if (state.extensionDiagnosticProtocol !== 1)
    return {
      ok: false,
      reason:
        '앱 탭의 연결 코드가 이전 버전입니다. 앱을 Ctrl+Shift+R로 새로고침한 뒤 진단을 다시 눌러주세요.',
      extensionVersion: state.extensionVersion,
      bridgeVersion: state.extensionBridgeVersion,
    };
  const requestId = crypto.randomUUID();
  const result = new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingCartDiagnostics.delete(requestId);
      resolve({
        ok: false,
        reason: '진단 응답 시간초과',
        extensionVersion: state.extensionVersion,
      });
    }, timeoutMs);
    pendingCartDiagnostics.set(requestId, (value) => {
      clearTimeout(timer);
      resolve(value);
    });
  });
  const request = loadPendingCartRequests()[expected.id];
  window.postMessage(
    {
      source: 'cloverorder-web',
      type: 'CLOVERORDER_ORDER_DIAGNOSTIC',
      version: 1,
      nonce: state.extensionNonce,
      requestId,
      order: expected,
      jobId: cartDiagnosticJobId(state.orders.find(order => String(order.id) === expected.id), request),
    },
    window.location.origin,
  );
  return result;
}
function applyVerifiedCartDiagnostic(order, expected, result) {
  const receipt = result?.receipt;
  if (
    !state.orders.includes(order) ||
    !sameCartDiagnosticOrder(order, expected) ||
    !receipt ||
    receipt.status !== 'carted' ||
    receipt.cartConfirmed !== true ||
    receipt.cartProof?.kind !== 'quantity_delta' ||
    insuranceCodeDigits(receipt.cartProof.code) !== insuranceCodeDigits(expected.code) ||
    normalizeOrderPack(receipt.cartProof.pack) !== expected.pack ||
    Number(receipt.cartProof.quantity) !== expected.quantity ||
    receipt.orderId !== order.id ||
    receipt.supplier !== expected.supplier ||
    insuranceCodeDigits(receipt.code) !== insuranceCodeDigits(expected.code) ||
    normalizeOrderPack(receipt.pack) !== expected.pack ||
    Number(receipt.quantity) !== expected.quantity ||
    !receipt.jobId
  )
    return false;
  const requests = loadPendingCartRequests();
  requests[order.id] = {
    jobId: receipt.jobId,
    code: expected.code,
    pack: expected.pack,
    quantity: expected.quantity,
    orderQuantity: expected.orderQuantity,
    supplier: expected.supplier,
    lowestPriceCompare: false,
    createdAt: Date.now(),
    expiresAt: Date.now() + CART_REQUEST_TTL_MS,
  };
  savePendingCartRequests(requests);
  extensionMessage({
    source: window,
    origin: window.location.origin,
    data: {
      ...receipt,
      source: 'cloverorder-extension',
      type: 'CLOVERORDER_ITEM_STATUS',
      reconciled: true,
    },
  });
  return !!order.cartedAt;
}
function diagnosticSafeText(value) {
  return String(value || '')
    .replace(/https?:\/\/[^\s)]+/gi, (raw) => {
      try {
        const url = new URL(raw);
        return url.origin + url.pathname;
      } catch {
        return '[주소]';
      }
    })
    .replace(/((?:token|password|passwd|api[_-]?key)\s*[=:]\s*)[^\n·,;]+/gi, '$1[제외]');
}
function sanitizeCartDiagnostic(value, depth = 0) {
  if (depth > 8) return '[생략]';
  if (typeof value === 'string') return diagnosticSafeText(value).slice(0, 2000);
  if (Array.isArray(value))
    return value.slice(0, 16).map((item) => sanitizeCartDiagnostic(item, depth + 1));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(
          ([key]) =>
            !/credential|secret|token|passw|passwd|cookie|authorization|api.?key|anon.?key|publishable.?key/i.test(
              key,
            ),
        )
        .map(([key, item]) => [key, sanitizeCartDiagnostic(item, depth + 1)]),
    );
  return value;
}
function comparisonDiagnosticIdentity(order) {
  return JSON.stringify([insuranceCodeDigits(order.code),normalizeOrderPack(order.pack),Number(order.quantity),Number(order.lastAddedAt)||0]);
}
function comparisonDiagnosticCache() {
  try{return JSON.parse(localStorage.getItem(`cloverorder.comparison-diagnostics.v1:${state.syncConfig.roomKey}`)||'{}');}catch{return {};}
}
function comparisonDiagnosticsFor(order) {
  const saved=comparisonDiagnosticCache()[order.id];
  if(saved?.identity===comparisonDiagnosticIdentity(order)&&saved.jobId===(order.extensionAttemptJobId||''))return saved.checks||[];
  return order.comparisonDiagnostics||[];
}
function rememberComparisonDiagnostics(order, checks, jobId) {
  const cache=comparisonDiagnosticCache(),identity=comparisonDiagnosticIdentity(order),previous=cache[order.id],
    same=previous?.identity===identity&&previous.jobId===jobId,
    bySupplier=new Map((same?previous.checks:[]).map(check=>[check.supplier,check]));
  // Intermediate empty status messages must never erase successful supplier candidates.
  for(const check of checks)if(FALLBACK_SUPPLIERS.includes(check.supplier))bySupplier.set(check.supplier,sanitizeCartDiagnostic(check));
  order.comparisonDiagnostics=FALLBACK_SUPPLIERS.filter(supplier=>bySupplier.has(supplier)).map(supplier=>bySupplier.get(supplier));
  cache[order.id]={identity,jobId,checks:order.comparisonDiagnostics,at:Date.now()};
  try{localStorage.setItem(`cloverorder.comparison-diagnostics.v1:${state.syncConfig.roomKey}`,JSON.stringify(Object.fromEntries(Object.entries(cache).sort((a,b)=>b[1].at-a[1].at).slice(0,100))));}catch{}
}
function buildCartDiagnostic(order, expected, result) {
  const checks = Object.fromEntries(
    FALLBACK_SUPPLIERS.map((supplier) => [
      supplier,
      {
        kind: order.supplierFailures?.[supplier]?.kind || '미확인',
        stockConfirmed: order.supplierFailures?.[supplier]?.stockConfirmed === true,
        available: order.stockOffers?.[supplier] ?? null,
        code: order.supplierFailures?.[supplier]?.code || '',
        pack: order.supplierFailures?.[supplier]?.pack || '',
        quantity: order.supplierFailures?.[supplier]?.quantity ?? null,
      },
    ]),
  );
  return {
    webBuild: 'rendered-empty-resultset-0.1.116',
    timings: sanitizeCartDiagnostic(cartTimingsFor(order)||result?.job?.cartTimings||null),
    nameSettings: (()=>{const product=state.master.find(p=>p.id===order.productId)||resolveProductMatch({code:order.code,name:order.name}).product;return {orderName:order.name,catalogName:product?.name||'',searchAliases:globalThis.CloverOrderMatcher.medicineNames.searchAliases(product?.name||order.name,product?.aliases||[]),excludedAliases:(product?.aliases||[]).filter(alias=>!globalThis.CloverOrderMatcher.medicineNames.searchAliases(product?.name||order.name,[alias]).length),sameCodeProducts:order.code?state.master.filter(p=>insuranceCodeDigits(p.code)===insuranceCodeDigits(order.code)).slice(0,8).map(p=>({id:p.id,name:p.name,packs:p.packs})):[]};})(),
    shippingNote: tjpShippingNote(order),
    comparisonDiagnostics: sanitizeCartDiagnostic(comparisonDiagnosticsFor(order)),
    extensionVersion: state.extensionVersion || '미연결',
    bridgeVersion: state.extensionBridgeVersion || '확인 불가',
    attemptVersion: order.extensionAttemptVersion || '미기록 · 현재 실행 버전과 별개',
    attemptJobId: order.extensionAttemptJobId || '',
    expected,
    status: order.status,
    error: diagnosticSafeText(order.extensionMessage),
    stockChecks: checks,
    arrivalTrace: orderArrivalTrace(order),
    inspection: sanitizeCartDiagnostic(result),
  };
}
async function inspectPendingCart(id, copy) {
  const order = state.orders.find((item) => String(item.id) === String(id));
  if (!order || !isPendingOrder(order)) return;
  const expected = cartDiagnosticOrder(order),
    status = $('order-error-diagnostic-status');
  if (status) status.textContent = '장바구니와 저장된 완료 결과를 읽는 중…';
  let result;
  try {
    result = comparisonDiagnosticsFor(order).length && /실패사유: (?:비교보류|품절\/미취급)/.test(order.extensionMessage || '')
      ? { ok: true, reason: '4곳 비교 단계에서 담기를 보류했습니다. 거래처별 후보·실패 진단을 확인하세요.' } : await requestCartDiagnostic(expected);
  } catch (error) {
    result = { ok: false, reason: diagnosticSafeText(error?.message || '진단 실패') };
  }
  const diagnostic = buildCartDiagnostic(order, expected, result),
    text = JSON.stringify(diagnostic, null, 2);
  if (!copy && applyVerifiedCartDiagnostic(order, expected, result)) {
    if (orderErrorDialogId === String(id)) closeOrderErrorDialog();
    toast('장바구니 반영 증거를 확인해 완료로 옮겼습니다.');
    return;
  }
  if (orderErrorDialogId !== String(id)) return;
  const field = $('order-error-diagnostic-text');
  if (field) {
    field.value = text;
  }
  if (status)
    status.textContent =
      result.reason ||
      '반영 완료 증거가 부족해 대기를 유지했습니다. 진단을 복사해 확인할 수 있습니다.';
  if (copy) {
    try {
      await navigator.clipboard.writeText(text);
      toast('진단을 복사했습니다. 이 대화에 붙여넣어 주세요.');
    } catch {
      if (field && !field.hidden) { field.focus(); field.select(); }
      toast('클립보드 복사 실패 · JSON 보기에서 선택해 복사해주세요.');
    }
  }
}

async function copyFailedCartDiagnostics() {
  const button = $('copy-failed-cart-diagnostics'),
    failed = visibleOrders().filter(order => isPendingOrder(order) && (order.extensionMessage || order.status === '거래처 확인 필요'));
  if (!failed.length) return toast('진단할 실패 품목이 없습니다.');
  if (button?.disabled) return;
  if (button) button.disabled = true;
  try {
    const items = [], connected = await ensureExtensionConnection();
    for (const order of failed) {
      const expected = cartDiagnosticOrder(order);
      let result = { ok: false, reason: connected ? '이 거래처는 읽기 진단 대상이 아닙니다.' : '확장 연결 응답을 받지 못했습니다.' };
      if (comparisonDiagnosticsFor(order).length && /실패사유: (?:비교보류|품절\/미취급)/.test(order.extensionMessage || '')) result = { ok: true, reason: '4곳 비교 단계 진단' };
      else if (connected && ['신덕','지오팜','백제약품','청원양행','티제이팜'].includes(expected.supplier)) {
        try { result = await requestCartDiagnostic(expected); }
        catch { result = { ok: false, reason: '진단 응답을 받지 못했습니다.' }; }
      }
      items.push(buildCartDiagnostic(order, expected, result));
      if (button) button.textContent = `실패 진단 ${items.length}/${failed.length}`;
    }
    const text = JSON.stringify({ version: 1, count: items.length, items }, null, 2);
    try { await navigator.clipboard.writeText(text); toast(`실패 ${items.length}건 진단을 복사했습니다.`); }
    catch {
      const link = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      link.href = url; link.download = 'CloverOrder-failed-diagnostics.json'; link.click(); URL.revokeObjectURL(url);
      toast('진단 파일을 저장했습니다.');
    }
  } finally { if (button) { button.disabled = false; button.textContent = '실패 품목 전체 진단 복사'; } }
}

async function recheckUnconfirmedCarts() {
  if (cartPreparation || cartProgressState || cartStopPending || state.cartRecheckInFlight || Date.now() - state.cartRecheckLastAt < 30000)
    return;
  const orders = state.orders.filter(
    (order) =>
      isPendingOrder(order) &&
      ['청원양행', '백제약품', '신덕', '지오팜'].includes(
        normalizeOrderSupplier(order.supplier),
      ) &&
      errorResolutionKind(order) === 'cart-confirmation' &&
      !pendingCartRequest(order.id),
  );
  if (!orders.length) return;
  state.cartRecheckInFlight = true;
  state.cartRecheckLastAt = Date.now();
  const start = state.cartRecheckCursor % orders.length;
  const targets = Array.from(
    { length: Math.min(6, orders.length) },
    (_, index) => orders[(start + index) % orders.length],
  );
  state.cartRecheckCursor = start + targets.length;
  try {
    for (const order of targets) {
      if(cartPreparation||cartProgressState||cartStopPending)break;
      const expected = cartDiagnosticOrder(order);
      try {
        const result = await requestCartDiagnostic(expected);
        applyVerifiedCartDiagnostic(order, expected, result);
      } catch (error) {
        console.info(
          '[CloverOrder Cart] read-only recheck unavailable',
          error?.name || 'Error',
        );
      }
    }
  } finally {
    state.cartRecheckInFlight = false;
  }
}
