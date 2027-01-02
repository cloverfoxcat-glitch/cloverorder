(() => {
  const Matcher=globalThis.CloverOrderMatcher;
  if(!Matcher)throw new Error('CloverOrder matcher-core.js is not loaded.');
  const listenerVersion=chrome.runtime.getManifest?.().version||'unknown';
  const previousListener=globalThis.__cloverOrderWholesaleListener;
  if(previousListener?.version===listenerVersion&&previousListener.listener)return;
  if(previousListener?.pending>0)return; // Never replace an engine that may already be adding a basket item.
  if(previousListener?.listener&&!previousListener.requests)return; // Legacy engines have no cancellation state: require a page refresh.
  previousListener?.dispose?.();
  if(previousListener?.listener)try{chrome.runtime.onMessage.removeListener(previousListener.listener);}catch{};
  const runtime={version:listenerVersion,listener:null,pending:0,requests:new Map(),queue:Promise.resolve()};

  const cancelledJobs=previousListener?.cancelledJobs||new Set();runtime.cancelledJobs=cancelledJobs;
  let activeRun=null;
  class VendorQueueStopped extends Error {constructor(){super('사용자 중지 · 담기 동작 차단');this.name='VendorQueueStopped';}}
  function assertRunActive(message=activeRun){if(message&&(cancelledJobs.has(message.jobId)||message.comparisonExpired))throw new VendorQueueStopped();}
  let activeChungoneProbe=null;
  let activeTjpConfirmScope=null;
  function tjpConfirmControl(scope,action){window.postMessage({source:'cloverorder-tjp-confirm-control',token:scope.token,itemId:scope.itemId,action},location.origin);}
  async function withTjpCartConfirm(message,order,add){
    if(!message.tjpConfirmToken)throw new Error('티제이팜 출고 확인 모듈 업데이트 필요 · 거래처 탭 F5 새로고침 필요');
    const scope={token:message.tjpConfirmToken,itemId:String(order.id),order,blocked:'',ready:null,restored:null};activeTjpConfirmScope=scope;
    const wait=phase=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('티제이팜 확인창 '+phase+' 응답 시간초과 · 수동 확인 필요')),1500);scope[phase]=()=>{clearTimeout(timer);resolve();};});
    try{
      const ready=wait('ready');tjpConfirmControl(scope,'arm');await ready;assertRunActive(message);
      const result=await add(scope);assertRunActive(message);if(scope.blocked)throw new Error(scope.blocked);return result;
    }finally{
      const restored=wait('restored');tjpConfirmControl(scope,'restore');
      try{await restored;}finally{if(activeTjpConfirmScope===scope)activeTjpConfirmScope=null;}
    }
  }
  let activeDialogCapture=null;
  let activeTjpCartWaitCleanup=null;
  let tjpQueuePromise=Promise.resolve();
  let upharmSearchSequence=0,upharmProbeCache=null,upharmProbeAt=0;
  const TJP_SEARCH_TIMEOUT_MS=6000;
  const TJP_COMPARISON_TIMEOUT_MS=30000,TJP_COMPARISON_IDLE_MS=15000;
  const tjpStoppedSearches=previousListener?.tjpStoppedSearches||new Map();
  runtime.tjpStoppedSearches=tjpStoppedSearches;
  let activeTjpSearch=null;
  const searchDiagnostics=new Map();
  class PageDialogInterrupt extends Error { constructor(message){super(`도매상 팝업 알림: ${message}`);this.name='PageDialogInterrupt';} }
  const sleep = ms => new Promise((resolve,reject)=>{
    try{assertRunActive();}catch(error){reject(error);return;}
    const timer=setTimeout(resolve,ms),capture=activeDialogCapture,run=activeRun;
    if(run?.cancelSignal)run.cancelSignal.then(()=>{clearTimeout(timer);reject(new VendorQueueStopped());});
    if(capture)capture.signal.then(message=>{if(activeDialogCapture!==capture)return;clearTimeout(timer);reject(new PageDialogInterrupt(message));});
  });
  const dialogListener=event=>{
    if(event.source===window&&event.origin===location.origin&&event.data?.source==='cloverorder-chungone-search'){if(activeChungoneProbe?.token===event.data.token)Object.assign(activeChungoneProbe,event.data);return;}
    if(event.source===window&&event.origin===location.origin&&event.data?.source==='cloverorder-tjp-confirm-status'){
      const data=event.data,scope=activeTjpConfirmScope;
      if(!scope||data.token!==scope.token||String(data.itemId)!==scope.itemId)return;
      if(data.action==='armed'){scope.ready?.();return;}
      if(data.action==='restored'){scope.restored?.();return;}
      if(data.action==='shipping'&&data.shipping&&['bundang','pyeongtaek'].every(key=>Number.isInteger(data.shipping[key])&&data.shipping[key]>=0&&data.shipping[key]<=999999)){
        scope.order.tjpShipping={bundang:data.shipping.bundang,pyeongtaek:data.shipping.pyeongtaek};
        console.log('[CloverOrder TJP shipping] '+JSON.stringify({itemId:scope.itemId,...scope.order.tjpShipping}));return;
      }
      if(['blocked','expired'].includes(data.action)){
        scope.blocked=String(data.message||'확인창 차단/수동 확인 필요');
        console.log('[CloverOrder TJP confirm] '+JSON.stringify({itemId:scope.itemId,action:data.action,message:scope.blocked}));
        if(activeDialogCapture){activeDialogCapture.messages.push(scope.blocked);activeDialogCapture.resolve(scope.blocked);}return;
      }
      return;
    }
    if(event.source!==window||event.origin!==location.origin)return;
    const data=event.data;if(!data||data.source!=='cloverorder-dialog-bridge'||data.type!=='dialog'||!activeDialogCapture)return;
    if(Number.isFinite(data.at)&&data.at<activeDialogCapture.startedAt)return;
    const message=String(data.message||'').trim();if(!message)return;
    // A late success notice is never completion proof and must not interrupt the next query.
    if(/장바구니.*(?:담았습니다|담겼습니다|추가되었습니다|추가됐습니다|담기.*완료|추가.*완료)/i.test(message)&&!/실패|불가|오류|못|않|없/.test(message))return;
    // Delivery information is not a failed add; quantity evidence still decides completion.
    if(/^https?:\/\/(?:www\.)?ibjp\.co\.kr$/i.test(location.origin)&&/^광역\s*주문\s*상품의\s*경우\s*배송에\s*2일\s*이내\s*소요될\s*수\s*있습니다[.!]?$/u.test(message))return;
    if(activeDialogCapture.commonComparison&&/^https?:\/\/(?:www\.)?tjp\.co\.kr$/i.test(location.origin)&&tjpBusyNotice(message))return;
    activeDialogCapture.messages.push(message);activeDialogCapture.resolve(message);
  };
  window.addEventListener('message',dialogListener);
  runtime.dispose=()=>{if(activeTjpConfirmScope)tjpConfirmControl(activeTjpConfirmScope,'restore');window.removeEventListener?.('message',dialogListener);activeTjpCartWaitCleanup?.(false);};
  function rearmDialogCapture(order) {
    let resolve;const signal=new Promise(done=>{resolve=done;});
    activeDialogCapture={orderId:order.id,commonComparison:order.commonComparison===true,startedAt:Date.now(),messages:[],signal,resolve};
  }
  function visibleVendorAlertText(root=document) {
    return [...root.querySelectorAll('[role="alert"],[role="dialog"],.modal.show,.modal.in,.toast.show,[class*="notification"]')]
      .filter(visible).map(el=>String(el.innerText||'').trim())
      .filter(text=>/토큰|token|세션.*만료|로그인.*만료|조회중입니다/i.test(text)).join(' · ');
  }
  function assertNoActiveSearchAlert(root=document) {
    const text=visibleVendorAlertText(root);if(text)throw new Error(`도매상 활성 알림: ${text}`);
  }
  const normalize = value => String(value || '').toLocaleLowerCase('ko').replace(/[\s\-_,./()[\]]/g, '');
  function medicineNameVariants(value) {
    const variants=new Set(Matcher.medicineNames.variants(value));
    for(const name of [...variants]){
      variants.add(name.replace(/연질캡슐(?=$|\s|\d)/i,'연질C'));
      variants.add(name.replace(/연질c(?=$|\s|\d)/i,'연질캡슐'));
    }
    return [...variants];
  }
  const nameKey=value=>normalize(Matcher.medicineNames.toKorean(value));
  function orderNameTerms(order) {
    return [...new Set([order?.name,...(order?.aliases||[])].flatMap(medicineNameVariants).map(nameKey).filter(name=>name.length>=2))];
  }
  const normalizeInsuranceCode = value => String(value||'').normalize('NFKC').replace(/\D/g,'').replace(/^0+(?=\d)/,'');
  function query(selector, root = document) {
    if (!selector) return null;
    try { return root.querySelector(selector); } catch { throw new Error(`잘못된 CSS 선택자: ${selector}`); }
  }
  function assertBasketOnlyControl(el,message=activeRun) {
    assertRunActive(message);
    const label=[el?.innerText,el?.textContent,el?.getAttribute?.('aria-label'),el?.title,el?.id,el?.className,el?.value].filter(Boolean).join(' ');
    if(/주문\s*(?:하기|전송|등록)|최종\s*주문|발주\s*확정|결제\s*하기|(?:place|submit|send)\s*order|order\s*(?:submit|send|register)|check\s*out/i.test(label))throw new Error('최종 주문 전송 버튼은 자동으로 누르지 않습니다.');
  }
  function valueOf(el) { return el?.value ?? el?.textContent ?? ''; }
  function setField(el, value) {
    assertRunActive();
    if (!el) throw new Error('설정한 입력 선택자를 찾지 못했습니다.');
    const view=el.ownerDocument?.defaultView;
    if (view?.HTMLSelectElement&&el instanceof view.HTMLSelectElement) {
      const wanted = normalize(value);
      const option = [...el.options].find(x => normalize(x.textContent).includes(wanted) || normalize(x.value) === wanted);
      if (!option) {const available=[...el.options].map(item=>String(item.textContent||item.value||'').trim()).filter(Boolean);throw new Error(`규격 불일치: 화면 ${available.join(', ')||'선택 항목 없음'} / 요청 ${value}`);}
      el.value = option.value;
    } else {
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set;
      if (setter) setter.call(el, String(value)); else el.value = String(value);
    }
    const EventCtor=view?.Event||Event;
    el.dispatchEvent(new EventCtor('input', { bubbles: true }));
    el.dispatchEvent(new EventCtor('change', { bubbles: true }));
  }
  async function waitForResult(selector, name, previousSignature, didMutate=()=>false, timeoutMs = 12000) {
    const until=Date.now()+timeoutMs;let lastSignature='',stable=0;
    while(Date.now()<until){
      const matches=[...document.querySelectorAll(selector)],signature=matches.map(el=>(el.innerText||el.textContent||'').trim()).join('\n');
      stable=signature&&signature===lastSignature?stable+1:0;
      const result=matches.find(el=>nameKey(el.textContent).includes(nameKey(name)));
      if(result&&signature!==previousSignature&&stable>=2)return result;
      lastSignature=signature;await sleep(200);
    }
    throw new Error(`검색 결과에서 “${name}”을 찾지 못했습니다.`);
  }
  function observeMutations(target,{attributes=true}={}) {
    let changed=false;const Observer=target?.ownerDocument?.defaultView?.MutationObserver||MutationObserver;
    const observer=target?new Observer(()=>{changed=true;}):null;
    if(target)observer.observe(target,{subtree:true,childList:true,characterData:true,attributes});
    return {get changed(){return changed;},disconnect(){observer?.disconnect();}};
  }
  function drugNameSearchTerms(name) {
    const names=(typeof name==='object'&&name?[name.name,...(name.aliases||[])]:[name]).flatMap(medicineNameVariants),terms=[];
    const formPattern=/(?:캡슐제|캡슐|정제|정|산제|산|시럽|액제|액|주사제|주사|주|연고|크림|패치)$/i;
    const legacy={HCT:'에이치씨티',LC:'엘씨',B:'비'};
    for(const value of names){
      const original=String(value||'').trim(),compact=original.replace(/\s+/g,'');if(!compact)continue;
      const numberAt=compact.search(/\d/),withoutStrength=numberAt>0?compact.slice(0,numberAt):compact;
      const cleanCore=withoutStrength.replace(formPattern,'');
      const translated=Matcher.medicineNames.toKorean(cleanCore).replace(/(?:HCT|LC|B)$/i,token=>legacy[token.toUpperCase()]);
      const latin=Matcher.medicineNames.toLatin(cleanCore).replace(/(?:에이치씨티|엘씨|비)$/,(token)=>({'에이치씨티':'HCT','엘씨':'LC','비':'B'}[token]));
      const koreanCore=Matcher.medicineNames.fallbackQueries(withoutStrength).at(-1)||cleanCore.replace(/(?:에이치씨티|엘씨|HCT|LC)$/i,'').replace(formPattern,'');
      terms.push(original,compact,withoutStrength,cleanCore,translated,latin,koreanCore);
    }
    return [...new Set(terms.flatMap(medicineNameVariants).map(term=>String(term||'').trim()).filter(term=>Array.from(term).length>=2))];
  }
  function upharmSearchTerms(order) {
    return orderedSupplierSearchTerms(order);
  }
  function sanitizeSupplierSearchTerm(value) {
    // Keep decimal medicine strengths intact while still letting the shared
    // sanitizer remove all other punctuation.
    const protectedValue=String(value??'').normalize('NFKC').replace(/(?<=\d)\.(?=\d)/g,'CLOVERDECIMALPOINTTOKEN').replace(/\+/g,'CLOVERPLUSTOKEN');
    return Matcher.sanitize(protectedValue).replace(/CLOVERDECIMALPOINTTOKEN/g,'.').replace(/CLOVERPLUSTOKEN/g,'+');
  }
  function pureProductCore(value) {
    return String(value||'').normalize('NFKC')
      .replace(/\([^)]*(?:\)|$)|\[[^\]]*(?:\]|$)|\{[^}]*(?:\}|$)/g,' ')
      .replace(/\d+(?:[.,]\d+)?\s*(?:mcg|μg|µg|ug|㎍|mg|kg|g|ml|㎖|l|iu|%|meq)(?![a-z])/gi,' ')
      .replace(/\d+(?:[.,]\d+)?\s*(?:caps?|c|tabs?|t|ea|p|bt|개|정|병|포|매)(?![a-z])/gi,' ')
      .replace(/\d+(?:[.,]\d+)?\s*\/\s*\d+(?:[.,]\d+)?/g,' ')
      .replace(/\d+(?:[.,]\d+)?/g,' ')
      .replace(/[^\p{L}\s]/gu,' ').replace(/\s+/g,' ').trim()
      .replace(/(?:연질캡슐|캡슐제|캡슐|정제|정|연고|크림|로션|겔|젤|시럽|액제|액|주사제|주사|패치|흡입제|산제|산|tablet|capsule|ointment|cream|lotion|gel|syrup)$/i,'').trim();
  }
  function orderedSupplierSearchTerms(order,customTerms=null) {
    const rawNames=[order?.name,...(order?.aliases||[])],manualTerms=[order?.manualSearchTerm,...(customTerms||[])].filter(Boolean),codeTerm=order?.commonComparison&&!Matcher.comparison.validCode(order.code)?'':normalizeInsuranceCode(order?.code);
    const equivalence=Matcher.medicineNames.fallbackQueries(order?.name);
    if(equivalence.length)return [...new Set([...(codeTerm?[codeTerm]:[]),...equivalence,...manualTerms].map(sanitizeSupplierSearchTerm).filter(Boolean))];
    const basic=[...rawNames,...manualTerms].map(sanitizeSupplierSearchTerm).filter(Boolean);
    const withoutDose=rawNames.map(value=>String(value||'').normalize('NFKC')
      .replace(/\([^)]*(?:\)|$)|\[[^\]]*(?:\]|$)|\{[^}]*(?:\}|$)/g,' ')
      .replace(/\d+(?:[.,]\d+)?\s*\/\s*\d+(?:[.,]\d+)?\s*(?:mcg|μg|µg|ug|㎍|mg|kg|g|ml|㎖|l|iu|%|meq)?/gi,' ')
      .replace(/\d+(?:[.,]\d+)?\s*(?:mcg|μg|µg|ug|㎍|mg|kg|g|ml|㎖|l|iu|%|meq)(?![a-z])/gi,' ')
      .replace(/\d+(?:[.,]\d+)?\s*(?:caps?|c|tabs?|t|ea|p|bt|개|정|병|포|매)(?![a-z])/gi,' ')
      .replace(/\d+(?:[.,]\d+)?/g,' ')).map(sanitizeSupplierSearchTerm).map(value=>value.replace(/\s+/g,'')).filter(value=>Array.from(value).length>=2);
    const core=[...rawNames,...manualTerms].map(pureProductCore).flatMap(value=>[value,value.replace(/^삼아(?=[가-힣])/,'')]).filter(value=>Array.from(value).length>=2),prefix=core.flatMap(value=>[5,4,3].map(size=>Array.from(value).slice(0,size).join('')).filter(value=>Array.from(value).length>=3));
    const full=rawNames.map(sanitizeSupplierSearchTerm).filter(Boolean),expanded=full.flatMap(medicineNameVariants),aliases=drugNameSearchTerms(order);
    // Shorter queries only broaden searching; row selection still requires
    // the requested code and package, regardless of the successful query.
    return [...new Set([...(codeTerm?[codeTerm]:[]),...withoutDose,...basic,...core,...prefix,...Matcher.searchTerms(order,customTerms),...expanded,...aliases].map(sanitizeSupplierSearchTerm).filter(value=>value&&(/[\p{L}]/u.test(value)||/^\d{6,}$/.test(value))) )];
  }
  async function searchOrderRows(order,search,matchRows,{valid=()=>true,rowsOf=result=>result?.rows||[],terms:customTerms=null,exactTerms=false,retrySearchError=Matcher.transientSearchFailure,maxSearchRetries=1,searchRetryDelayMs=1500,onSearchRetry=null}={}) {
    const terms=[...new Set((exactTerms?(customTerms||[]):orderedSupplierSearchTerms(order,customTerms)).map(sanitizeSupplierSearchTerm).filter(term=>term&&(/[\p{L}]/u.test(term)||/^\d{6,}$/.test(term))&&valid(term)))];
    let result=null,matched=null,bestResult=null,bestMatched=null,bestTerm='',attempts=[],retries=0;
    for(const term of terms){
      searchDiagnostics.set(order.id,{supplier:String(order.supplier||'거래처'),term,count:0});
      while(true){
        try{result=await search(term,order);break;}
        catch(error){if(!retrySearchError?.(error)||retries>=maxSearchRetries)throw error;retries++;activeDialogCapture=null;await sleep(searchRetryDelayMs);await onSearchRetry?.(retries,error);rearmDialogCapture(order);}
      }
      const rows=rowsOf(result)||[];
      searchDiagnostics.set(order.id,{supplier:String(order.supplier||'거래처'),term,count:rows.length});
      attempts.push({term,count:rows.length});
      if(order.commonComparison&&!rows.length){
        comparisonEmptyCheck(order,order.comparisonAdapter||'',result);
        if(Matcher.comparison.validCode(order.code)&&normalizeInsuranceCode(term)===normalizeInsuranceCode(order.code))order.comparisonCodeEmpty=true;
      }
      if(!rows.length){console.info('[CloverOrder Match]',String(order.supplier||''),'search-zero-results',term);continue;}
      matched=matchRows(rows,order);
      bestResult=result;bestMatched=matched;bestTerm=term;
      if(matched?.item)return {result,matched,term};
      if(order.commonComparison&&(matched?.comparisonCheck?.status==='failed'||['pack_unavailable','container_options'].includes(matched?.comparisonCheck?.kind)))return {result,matched,term};
      console.info('[CloverOrder Match]',String(order.supplier||''),'no-safe-row',`${term}: ${matched?.error||'보험코드·함량·규격 조건 불일치'}`);
    }
    return {result:bestResult||result,matched:bestMatched||matched,term:bestTerm||terms.at(-1)||'',attempts};
  }
  function searchFailureText(supplier,searched,reason) {
    const term=String(searched?.term||'검색어 없음').trim(),count=Number(searched?.result?.rows?.length||0);
    return `[${supplier}] 실제검색어: ${term} / 검색건수: ${count} / 실패사유: ${reason}`;
  }
  function matchingFailureReason(matched) {
    const text=String(matched?.error||'');
    if(/규격|함량|포장/.test(text))return '규격불일치';
    if(/보험코드.*(?:불일치|찾지 못|없습니다|일치하는.*없)|기준가코드.*(?:불일치|찾지 못|없습니다|일치하는.*없)/.test(text))return '보험코드불일치';
    return '일치행없음';
  }
  function matchSavedVendorProduct(items,order) {
    const mapping=order?.manualMapping;if(!mapping?.vendorName||!mapping?.vendorPack)return null;
    const same=value=>String(value||'').normalize('NFKC').toLocaleLowerCase('ko').replace(/[\s\p{P}\p{S}]/gu,'');
    const code=value=>String(value||'').normalize('NFKC').replace(/[^\p{L}\p{N}]/gu,'').toLocaleLowerCase('ko');
    const signature=String(mapping.vendorRowSignature||'').trim(),signatureMatches=signature?(items||[]).filter(item=>vendorRowSignature(item.row)===signature):[];
    if(signatureMatches.length)return signatureMatches[0];
    const savedCode=code(mapping.vendorCode);
    const codeMatches=savedCode?(items||[]).filter(item=>code(item.vendorCode||supplierProductCode(item.row))===savedCode):[];
    if(codeMatches.length===1)return codeMatches[0];
    const name=same(mapping.vendorName),pack=same(mapping.vendorPack);
    const matches=(items||[]).filter(item=>same(item.name)===name&&same(item.pack)===pack);
    return matches.length===1?matches[0]:null;
  }
  function savedMatchForOrder(items,order) {
    const saved=matchSavedVendorProduct(items,order);if(!saved)return null;
    const requestedCode=normalizeInsuranceCode(order?.code),savedCode=normalizeInsuranceCode(saved.code);
    if(requestedCode&&savedCode!==requestedCode)return null;
    if(!orderPackMatches(saved.pack||saved.name,order,saved.code,saved.name))return null;
    return saved;
  }
  function insufficientStockReason(supplier,item,order) {
    if(item?.stock===null||item?.stock===undefined||String(item.stock).trim()==='')return '';
    const stock=Number(item.stock),quantity=Number(order?.quantity);
    if(!Number.isFinite(stock)||!Number.isFinite(quantity)||stock>=quantity)return '';
    return `${supplier} 재고 부족 ${stock}<${quantity}`;
  }
  function supplierProductCode(row) {
    if(!row)return '';
    return String(row.getAttribute('data-product-code')||row.getAttribute('data-goods-code')||row.querySelector('[name="product_code"],[name="goods_code"],[name="productCode"],[name="goodsCode"]')?.value||'').trim();
  }
  function vendorRowSignature(row) {
    if(!row)return '';
    const key=[row.id,row.getAttribute('data-row-key'),row.getAttribute('data-product-code'),row.getAttribute('data-goods-code')].filter(Boolean).join('|');
    const text=String(row.innerText||row.textContent||'').normalize('NFKC').replace(/\s+/g,' ').trim();
    return `${key}|${text}`.slice(0,600);
  }
  function reviewCandidateInsuranceCode(row,fallback='') {
    const values=[fallback,row?.getAttribute('data-insurance-code'),row?.getAttribute('data-edi-code'),row?.getAttribute('data-ins-code'),row?.getAttribute('data-basis-price-code'),...([...row?.querySelectorAll?.('[data-insurance-code],[data-edi-code],[data-ins-code],[data-basis-price-code],[name*="insurance" i],[name*="edi" i],[name*="insCode" i],[name*="기준가코드"]')||[]].flatMap(node=>[node.value,node.getAttribute('data-insurance-code'),node.getAttribute('data-edi-code'),node.getAttribute('data-ins-code'),node.getAttribute('data-basis-price-code'),node.textContent]))];
    for(const value of values){const digits=String(value||'').normalize('NFKC').replace(/\D/g,'').replace(/^0+(?=\d)/,'');if(digits.length>=6&&digits.length<=12)return digits;}
    return '';
  }
  const comparisonAudits=new Map(),comparisonAuditGroups=new Map();
  function comparisonPrice(row) {
    const parse=value=>{const text=String(value??'').normalize('NFKC').replace(/[,\s₩￦원]/g,'');return /^\d+(?:\.\d+)?$/.test(text)?Number(text):null;};
    const table=row?.closest?.('table'),headers=[...(table?.querySelectorAll('thead tr:last-child th,thead tr:last-child td,tr:first-child > th')||[])].filter(cell=>cell.closest?.('table')===table);
    const index=headers.findIndex(cell=>/^(?:(?:판매|공급|매입)?단가|판매가|공급가|매입가)$/.test(textOf(cell).replace(/arrow_(?:upward|downward)|[\s▲▼▴▾]/g,'')));
    if(index>=0)return parse(textOf(row.querySelectorAll(':scope > td,:scope > [role="gridcell"]')[index]));
    // WOS product headers are detached from #list1; its verified contract has
    // selling price at column 6, between package and stock.
    const cells=[...(row?.querySelectorAll?.(':scope > td')||[])];
    if(!headers.length&&table?.id==='list1'&&cells.length>=9)return parse(textOf(cells[5]));
    const nodes=[...(row?.querySelectorAll?.('[data-unit-price],.td-price,[class*="price" i],[id*="price" i],[name*="price" i]')||[])].filter(node=>!/insurance|insured|total|amount|보험|약가|합계|금액/i.test(`${node.id||''} ${node.name||''} ${node.className||''}`));
    const values=[...new Set(nodes.map(node=>parse(node.getAttribute?.('data-unit-price')??valueOf(node))).filter(value=>value!==null))];
    return values.length===1?values[0]:null;
  }
  function comparisonPack(raw,name) {
    return Matcher.comparison.packageSpec(String(raw||'').trim()||preferredPackSpecification('',name),name);
  }
  function comparisonItem(item) {
    const text=String(item.row?.innerText||item.row?.textContent||'');
    return {...item,pack:comparisonPack(item.rawPack||item.pack,item.name),price:comparisonPrice(item.row),orderable:!/품절|재고\s*없|주문\s*불가|판매\s*중지|공급\s*중단/.test(text)};
  }
  function comparisonMatch(items,order,supplier,{pricePending=false,rawRows=null}={}) {
    if(Matcher.comparison.validCode(order.code)&&items.some(item=>normalizeInsuranceCode(item.code)===normalizeInsuranceCode(order.code)))order.comparisonCodeEmpty=false;
    const parsed=items.map(comparisonItem),result=Matcher.comparison.select(parsed,order,{rawCount:rawRows?.length??items.length,pricePending});
    if(order.catalogPolicy!==1&&supplier==='티제이팜'&&!result.item&&result.check.status==='ok'&&parsed.some(item=>Matcher.comparison.geoInfo(item,order,{provisional:true}).matches)){
      result.error='후보 확인 필요: 동일 포장 행의 함량·용기 표기를 확정하지 못했습니다. 반복 검색을 중단합니다.';
      result.check={...result.check,status:'failed',kind:'candidate_unverified',reason:result.error};
    }
    const check={...result.check,supplier,orderId:order.id,structure:(rawRows||items.map(item=>item.row)).slice(0,12).map(row=>({tag:row?.tagName||'TR',className:String(row?.className||'').slice(0,80),columns:[...(row?.querySelectorAll?.(':scope > td')||[])].map((cell,index)=>({index,className:String(cell.className||'').slice(0,60)}))}))};
    const priorAttempts=comparisonAudits.get(order.id)?.attempts||[],attempt={term:searchDiagnostics.get(order.id)?.term||'',rawRowCount:check.rawRowCount,candidates:check.candidates};
    check.attempts=JSON.stringify(priorAttempts.at(-1))===JSON.stringify(attempt)?priorAttempts:[...priorAttempts,attempt].slice(-12);
    comparisonAudits.set(order.id,check);
    if(result.error)return {...result,comparisonCheck:check};
    return {...result,comparisonCheck:check};
  }
  function comparisonEmptyCheck(order,adapter,result) {
    const root=adapter==='baikje'?baekjeSearchTable()?.table:adapter==='tjp-darami'?query('#table_id_1 tbody'):adapter==='geopharm'?geoFrameDocument(query('#item_list_iframe')):result?.tbody||query('#list1');
    const raw=[...(root?.querySelectorAll?.('tbody tr,tr')||[])].filter(row=>visible(row)&&row.querySelectorAll(':scope > td').length>1&&!/no data available|no matching records|검색.*결과.*없/i.test(textOf(row)));
    const check={status:raw.length?'failed':'ok',kind:raw.length?'read_failed':'empty',supplier:String(order.supplier||''),orderId:order.id,rawRowCount:raw.length,parsedRowCount:0,candidates:[],structure:raw.slice(0,12).map(row=>({tag:row.tagName,className:String(row.className||'').slice(0,80),columns:[...row.querySelectorAll(':scope > td')].map((cell,index)=>({index,className:String(cell.className||'').slice(0,60)}))}))};
    check.attempts=[...(comparisonAudits.get(order.id)?.attempts||[]),{term:searchDiagnostics.get(order.id)?.term||'',rawRowCount:raw.length,candidates:[]}].slice(-12);
    comparisonAudits.set(order.id,check);
    if(raw.length)throw new Error('읽기 실패: 실제 상품 행은 있으나 비교 후보를 0건으로 읽었습니다.');
  }
  function baekjeReadDiagnostic(order) {
    const base={attempts:(order.baekjeAttempts||[]).map(attempt=>({...attempt,elapsedMs:Math.max(0,Date.now()-attempt.startedAt)})),rawRowCount:0,parsedRowCount:0,structure:[],screen:{path:'',frameCount:0,loadingElements:[],resultTextLength:0,resultTextSummary:''}};
    try{
      const docs=baekjeDocuments(),info=baekjeSearchTable(),root=info?.table?.querySelector('tbody')||info?.table,parsed=baekjeRows(),rows=[...new Set([...(root?.querySelectorAll('tr')||[]),...parsed])],text=String(root?.innerText||root?.textContent||parsed.map(textOf).join(' ')).replace(/\s+/g,' ').trim();
      const pathOf=doc=>{try{return new URL(doc.URL||location.href).pathname;}catch{return '';}};
      const selectors=['.wrap-loading','.el-loading-mask','.loading-mask','.loading-layer','#loading-icon','.dataTables_processing','[role="progressbar"]','[aria-busy="true"]'];
      base.rawRowCount=rows.length;base.parsedRowCount=parsed.length;
      base.structure=rows.slice(0,12).map(row=>({tag:row.tagName,className:String(row.className||'').slice(0,80),columns:[...row.querySelectorAll(':scope > td,:scope > th')].map((cell,index)=>({index,className:String(cell.className||'').slice(0,60),colspan:Number(cell.getAttribute('colspan'))||1}))}));
      base.screen={path:pathOf(document),frameCount:docs.reduce((n,doc)=>n+doc.querySelectorAll('iframe,frame').length,0),documents:docs.map(pathOf).slice(0,8),loadingElements:docs.flatMap((doc,index)=>selectors.map(selector=>{const nodes=[...doc.querySelectorAll(selector)];return {document:index,selector,count:nodes.length,visible:nodes.some(visible)};})),resultFound:!!root,resultTextLength:text.length,resultTextSummary:text.slice(0,240),emptyRendered:baekjeTableHasNoResults(info),documentReady:document.readyState==='complete'};
    }catch{base.screen.readError='화면 상태 일부 읽기 실패';}
    return base;
  }

  function saveComparisonCheck(message,order,check) {
    message.comparisonChecks=Array.isArray(message.comparisonChecks)?message.comparisonChecks:[];
    message.comparisonChecks=message.comparisonChecks.filter(item=>item.orderId!==order.id);
    const reason=String(check.reason||'');
    const safe={...check,...(message.adapter==='baikje'?baekjeReadDiagnostic(order):{}),...(order.tjpSearchTransitions?.length?{searchTransitions:order.tjpSearchTransitions}:{}),...(order.geoSearchEvidence?{searchEvidence:order.geoSearchEvidence}:{}),...(/로그인|세션|인증|토큰/i.test(reason)?{reason:'로그인·세션·인증 확인 필요'}:{}),orderId:order.id,supplier:String(message.supplier||order.supplier||check.supplier||'')};
    message.comparisonChecks.push(safe);
    console.log('[CloverOrder comparison] '+JSON.stringify(safe));
  }
  function captureComparisonQuote(message,order,item,quotes,detail=null) {
    if(message.comparisonExpired)return;
    const audit=comparisonAudits.get(order.id)||{status:'failed',kind:'read_failed',candidates:[]};
    const selected={...item,pack:comparisonPack(item.rawPack||item.pack,item.name),price:comparisonPrice(detail||item.row),orderable:item.orderable!==false};
    const result=Matcher.comparison.select([selected],order,{rawCount:1});
    const updatedCandidates=(audit.candidates||[]).map(candidate=>Matcher.comparison.name(candidate.name,candidate.pack)===Matcher.comparison.name(selected.name,selected.pack)&&Matcher.comparison.pack(candidate.pack)===Matcher.comparison.pack(selected.pack)?{...candidate,price:selected.price}:candidate);
    const check={...audit,...result.check,rawRowCount:audit.rawRowCount??1,parsedRowCount:audit.parsedRowCount??1,candidates:updatedCandidates.length?updatedCandidates:result.check.candidates};
    if(result.item){const selection={...Matcher.comparison.summary(selected),codeLookupEmpty:order.comparisonCodeEmpty===true};quotes.push({supplier:message.supplier,price:selected.price,stockAvailable:selected.stock,selection});check.selection=selection;}
    else check.reason=result.error;
    saveComparisonCheck(message,order,check);
  }
  function comparisonCartOrder(order){return Matcher.comparison.cartOrder(order);}
  function quoteEligible(item,order) {
    const stock=Number(item?.stock);
    return Number.isFinite(stock)&&stock>0;
  }
  function extractUnitPrice(row) {
    const parse=value=>{const text=String(value??'').normalize('NFKC').replace(/[,\s₩￦원]/g,'');if(!/^\d+(?:\.\d+)?$/.test(text))return null;const price=Number(text);return Number.isFinite(price)&&price>0?price:null;};
    const table=row.closest?.('table'),headers=[...(table?.querySelectorAll('thead tr:last-child th,thead tr:last-child td')||[])];
    if(!headers.length)headers.push(...(table?.querySelectorAll('tr:first-child > th')||[]));
    const priceColumn=headers.findIndex(cell=>/^(?:판매|공급|매입)?단가$|^(?:판매가|공급가|매입가)$/.test(textOf(cell).replace(/\s+/g,'')));
    if(priceColumn>=0)return parse(textOf(row.querySelectorAll(':scope > td,:scope > [role="gridcell"]')[priceColumn]));
    const nodes=[...row.querySelectorAll('[class*=price i],[id*=price i],[class*=단가],[class*=금액],[data-price]')];
    for(const node of nodes){if(/insurance|insured|total|amount|보험|약가|합계|금액/i.test(`${node.id||''} ${node.className||''}`))continue;const price=parse(node.getAttribute('data-price')??valueOf(node));if(price!==null)return price;}
    const rowText=String(row.innerText||row.textContent||''),currencyMatch=rowText.match(/(?:₩|￦)\s*([\d,]+)(?:\s*원)?|([\d,]+)\s*원/);
    const currencyPrice=Number(String(currencyMatch?.[1]||currencyMatch?.[2]||'').replace(/,/g,''));if(Number.isFinite(currencyPrice)&&currencyPrice>0)return currencyPrice;
    return null;
  }
  function stockQuote(supplier,item) {
    const price=extractUnitPrice(item.row);
    return {supplier,price:Number.isFinite(price)&&price>0?price:null,stockAvailable:item.stock};
  }
  function reviewCandidates(adapter,rows) {
    const candidates=[];
    for(const row of (rows||[]).filter(item=>item&&visible(item)).slice(0,40)){
      const cells=[...row.querySelectorAll(':scope > td,:scope > [role="gridcell"]')];let name='',pack='',code='',company='',stock=null;
      if(adapter==='tjp-darami'){company=textOf(cells[0]);name=textOf(cells[1]);pack=textOf(cells[2]);code=textOf(cells[4]);const first=tjpStock(textOf(cells[6])),second=tjpStock(textOf(cells[7]));stock=combineBranchStock(first,second);}
      else if(adapter==='baikje'){company=textOf(query('td.td-comp',row));name=textOf(query('.td-prd_name',row)||baekjeColumnCell(row,'name','td.td-prd'));pack=textOf(baekjeColumnCell(row,'pack','td.td-unit'));code=textOf(baekjeColumnCell(row,'code','td.td-code'));stock=baekjeStock(row);}
      else if(adapter==='chungone'){company=textOf(cells[0]);name=textOf(cells[1]);code=textOf(cells[2]);pack=textOf(row.querySelector('[class*="unit" i],[class*="spec" i],[class*="pack" i]'))||extractPackSpecifications(name).at(-1)||'';stock=chungoneStock(row);}
      else if(adapter==='geopharm'){company=textOf(cells[1]);const link=cells[2]?.querySelector('a');name=String(link?.getAttribute('title')||textOf(link)||textOf(cells[2])).trim();pack=textOf(cells[3]);code=textOf(cells[4]);stock=parseSupplierStock(textOf(cells[5]));}
      else if(adapter==='upharm-wos'){company=textOf(cells[1]);name=textOf(cells[2]);pack=textOf(cells[4]);code=textOf(cells[0]);stock=parseSupplierStock(textOf(cells[6]));}
      else {name=textOf(cells.find(cell=>String(cell.className||'').match(/name|product|goods/i))||cells[0]);pack=textOf(cells.find(cell=>String(cell.className||'').match(/pack|unit|spec/i))||cells[1]);code=textOf(cells.find(cell=>String(cell.className||'').match(/code|edi/i))||cells[2]);const parsed=(row.innerText||row.textContent||'').match(/(?:재고|수량)\s*[:：]?\s*(\d+)/);stock=parsed?Number(parsed[1]):null;}
      if(!name)continue;
      pack=preferredPackSpecification(pack,name);
      const vendorCode=supplierProductCode(row),insuranceCode=reviewCandidateInsuranceCode(row,code),vendorNote=textOf(row.querySelector('[class*="remark" i],[class*="note" i],[class*="memo" i],[class*="comment" i]'))||String(row.getAttribute('title')||row.innerText||row.textContent||'').normalize('NFKC').replace(/\s+/g,' ').trim().slice(0,180);
      candidates.push({vendorCode,vendorName:name,productName:name,vendorPack:pack||'규격 정보 없음',pack:pack||'규격 정보 없음',vendorManufacturer:company,vendorNote,vendorRowSignature:vendorRowSignature(row),insuranceCode,ediCode:insuranceCode,insCode:insuranceCode,basisPriceCode:adapter==='chungone'?insuranceCode:'', '기준가코드':adapter==='chungone'?insuranceCode:'',code:insuranceCode,stock,price:extractUnitPrice(row)});
    }
    return candidates.slice(0,12);
  }
  async function report(message, order, status, text, candidates=[],stockAvailable,cartEvidence=null) {
    assertRunActive(message);
    if(message.comparisonExpired&&message.quoteOnly)return false;
    const verifiedCart=status==='carted'&&cartEvidence&&Matcher.comparison.confirms(cartEvidence.before,cartEvidence.after,{...order,selectionVerified:cartEvidence.selectionVerified===true});
    const verifiedStock=['failed','manual_review'].includes(status)&&['out_of_stock','stock_shortage'].includes(Matcher.failureKind(text,status))&&(/실패사유:\s*재고0품절/.test(String(text||''))||Number.isFinite(stockAvailable)&&stockAvailable>=0);
    if(status==='searching'){
      rearmDialogCapture(order);
      if(order.commonComparison&&comparisonAuditGroups.get(order.id)!==message.groupId){comparisonAudits.delete(order.id);comparisonAuditGroups.set(order.id,message.groupId);}
    }else if(activeDialogCapture?.orderId===order.id){
      await new Promise(resolve=>setTimeout(resolve,0));
      if(activeDialogCapture.messages.length&&!verifiedCart&&!verifiedStock){
        const dialog=activeDialogCapture.messages.join(' · '),unavailable=supplierFallbackReason(dialog);
        status=unavailable?'failed':'manual_review';text=`도매상 알림: ${dialog}`;
      }
      activeDialogCapture=null;
    }
    const failureKind=['failed','manual_review','login_required'].includes(status)?Matcher.failureKind(text,status):'';
    if(message.quoteOnly&&order.commonComparison&&status!=='searching'){
      const audit=comparisonAudits.get(order.id);
      const fatal=/로그인|세션|토큰|시간.*초과|타임아웃|로딩|읽기 실패|단가 읽기/.test(String(text||''));
      saveComparisonCheck(message,order,{...(audit||{candidates:[],rawRowCount:0,parsedRowCount:0}),status:fatal||!audit?'failed':audit.status,kind:audit?.status==='failed'?audit.kind:fatal?'query_failed':audit?.kind||'read_failed',reason:!fatal&&audit?.kind==='pack_unavailable'?'해당 규격 없음':String(text||'').slice(0,500)});
    }
    if(message.quoteOnly){if(status!=='searching'){message.quoteDiagnostics=Array.isArray(message.quoteDiagnostics)?message.quoteDiagnostics:[];message.quoteDiagnostics.push({supplier:String(message.supplier||''),status:String(status||''),failureKind,message:String(text||'').slice(0,280)});}return;}
    let detail=String(text||'');
    if(order.tjpShipping?.pyeongtaek>0&&status!=='searching')detail+=` · 평택센터 출고(익일배송) · 분당 ${order.tjpShipping.bundang} / 평택 ${order.tjpShipping.pyeongtaek}`;
    if(['failed','manual_review','login_required'].includes(status)&&!/^\[[^\]]+\]\s*실제검색어:/u.test(detail)){
      const diagnostic=searchDiagnostics.get(order.id)||{supplier:String(order.supplier||message.supplier||'거래처'),term:'미실행',count:0};
      const reason=({search_stale:'검색순서오류',cart_preflight:'담기준비실패',token_error:'토큰오류',login_required:'로그인필요',timeout:'시간초과',loading_error:'로딩오류',search_empty:'검색0건',code_mismatch:'보험코드불일치',pack_mismatch:'규격불일치',out_of_stock:'재고0품절',stock_shortage:'재고부족',match_not_found:'일치행없음'})[failureKind]||'담기확인실패';
      detail=`[${diagnostic.supplier}] 실제검색어: ${diagnostic.term} / 검색건수: ${diagnostic.count===null?'미확인':diagnostic.count} / 실패사유: ${reason} · ${diagnostic.phase?`${diagnostic.phase} · `:''}${detail}`;
    }
    const retryable=['failed','manual_review'].includes(status)&&supplierFallbackReason(detail);
    // Only a matched row's explicit stock result is evidence of stock failure.
    const stockConfirmed=failureKind==='out_of_stock'&&/실패사유:\s*재고0품절/.test(String(text||''))
      ||failureKind==='stock_shortage'&&stockAvailable!==undefined&&Number.isFinite(Number(stockAvailable))&&Number(stockAvailable)>=0;
    const payload={searchToken:order.searchToken||'',searchSequence:order.searchSequence||0,searchTerm:order.searchTerm||'',contentVersion:listenerVersion,type:'ITEM_STATUS',executionId:message.executionId,jobId:message.jobId,groupId:message.groupId,itemId:order.id,status,message:detail,failureKind,stockConfirmed,retryable,cartConfirmed:status==='carted',candidates};
    if(order.tjpShipping)payload.tjpShipping={...order.tjpShipping};
    if(verifiedCart){
      const clean=snapshot=>({rows:(snapshot?.rows||[]).filter(row=>Matcher.comparison.rowIdentity(row,{...order,selectionVerified:true})).map(row=>({name:row.name,code:row.code,pack:row.pack,...(order.commonComparison?{rawPack:row.rawPack||row.pack}:{}),quantity:row.quantity}))});
      payload.cartEvidence={before:clean(cartEvidence.before),after:clean(cartEvidence.after),selectionVerified:true};
    }
    if(stockAvailable!==undefined&&Number.isFinite(Number(stockAvailable)))payload.stockAvailable=Number(stockAvailable);
    const response=await chrome.runtime.sendMessage(payload);
    return response?.accepted!==false;
  }
  async function saveCartBaseline(message,order,adapter,snapshot,selection=null){
    const response=await chrome.runtime.sendMessage({type:'VENDOR_CART_CHECKPOINT',executionId:message.executionId||'',searchToken:order.searchToken||'',adapter,jobId:message.jobId,groupId:message.groupId,itemId:order.id,snapshot,...(selection?{selection:{name:selection.name,code:selection.code,pack:selection.pack}}:{})});
    if(response?.ok!==true)throw new Error('담기 전 기준 수량을 저장하지 못해 중복 방지를 위해 담기를 중단했습니다.');
  }
  function supplierFallbackReason(detail) { return Matcher.canTryNextSupplier(detail); }
  async function runQueue(message) {
    const s = message.selectors || {};
    if (!s.searchInput || !s.resultItems || !s.packSelect || !s.quantityInput || !s.addButton) throw new Error('설정에서 searchInput, resultItems, packSelect, quantityInput, addButton 선택자를 지정하세요.');
    for (const order of message.orders || []) {
      try {
        if(await report(message, order, 'searching', '상품 검색 중')===false)continue;
        const search = query(s.searchInput);
        const resultNodes=[...document.querySelectorAll(s.resultItems)],previousSignature=resultNodes.map(el=>(el.innerText||el.textContent||'').trim()).join('\n');
        setField(search, order.name);
        const resultRoot=query(s.resultContainer)||query(s.resultItems)?.parentElement,observer=observeMutations(resultRoot);
        let result;
        try {
        if (s.searchButton) {
          const button = query(s.searchButton); if (!button) throw new Error('검색 버튼을 찾지 못했습니다.'); button.click();
        } else {
          search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
        }
        result=await waitForResult(s.resultItems,order.name,previousSignature,()=>observer.changed,Number(s.resultTimeoutMs)||12000);
        } finally { observer.disconnect(); }
        const root = s.resultContainer ? query(s.resultContainer, result) || result : result;
        setField(query(s.packSelect, root) || query(s.packSelect), order.pack);
        setField(query(s.quantityInput, root) || query(s.quantityInput), order.quantity);
        const add = query(s.addButton, root) || query(s.addButton);
        if (!add) throw new Error('장바구니 담기 버튼을 찾지 못했습니다.');
        const cartRoot=s.cartContainer?query(s.cartContainer):null;
        if(!cartRoot)throw new Error('장바구니 담기 완료를 확인할 기준이 없어 품목을 대기 상태로 유지합니다. selectors.cartContainer를 설정하세요.');
        const cartBefore=cartRowsSnapshot([cartRoot]);
        assertBasketOnlyControl(add,message);add.click();
        const receiptDeadline=Date.now()+(Number(s.afterAddTimeoutMs)||7000);let cartAfter=null;
        while(Date.now()<receiptDeadline){const after=cartRowsSnapshot([cartRoot]);if(Matcher.confirmsCartSnapshotAdd(cartBefore,after,{...order,selectionVerified:true})){cartAfter=after;break;}await new Promise(resolve=>setTimeout(resolve,150));}
        if(!cartAfter)throw new Error('장바구니에서 같은 품목·규격의 요청 수량 증가를 확인하지 못했습니다. 대기에 유지합니다.');
        await report(message,order,'carted','장바구니 요청 수량 증가 확인',[],undefined,{before:cartBefore,after:cartAfter,selectionVerified:true});
      } catch (error) {
        await report(message, order, 'failed', error.message || '처리 실패');
      }
    }
  }

  function validTjpNameQuery(value) {
    const name=String(value||'').trim();
    if(/^\d{6,}$/.test(name))return true;
    const korean=(name.match(/[가-힣ㄱ-ㅎㅏ-ㅣ]/g)||[]).length;
    const english=(name.match(/[a-z]/gi)||[]).length;
    return korean>=2||english>=3;
  }
  function tjpCanonical(value) {
    return Matcher.medicineNames.toKorean(value).toLocaleLowerCase('ko').replace(/[\s\p{P}\p{S}]/gu,'');
  }
  function tjpNameBase(value) {
    return tjpCanonical(String(value||'').normalize('NFKC').replace(/\([^)]*\)|\[[^\]]*\]|\{[^}]*\}/g,' ')
      .replace(/\d+(?:[.,]\d+)?\s*(?:mcg|μg|µg|ug|㎍|mg|kg|g|ml|㎖|l|iu|%|meq)(?![a-z])/gi,' ')
      .replace(/\d+(?:[.,]\d+)?\s*\/\s*\d+(?:[.,]\d+)?/g,' '));
  }
  function tjpStrengthSignature(value) {
    const text=String(value||'').normalize('NFKC').toLocaleLowerCase('en');
    const units={mcg:'ug','μg':'ug','µg':'ug',ug:'ug','㎍':'ug',mg:'mg',kg:'kg',g:'g',ml:'ml','㎖':'ml',l:'l',iu:'iu','%':'%',meq:'meq'};
    const strengths=[...text.matchAll(/(\d+(?:[.,]\d+)?)\s*(mcg|μg|µg|ug|㎍|mg|kg|g|ml|㎖|l|iu|%|meq)(?![a-z])/gi)]
      .map(match=>`${String(match[1]).replace(',','.')}${units[match[2].toLocaleLowerCase('en')]||match[2].toLocaleLowerCase('en')}`);
    const ratios=[...text.matchAll(/\b(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)/g)].map(match=>`${String(match[1]).replace(',','.')}/${String(match[2]).replace(',','.')}`);
    return [...new Set([...strengths,...ratios])].sort().join('|');
  }
  function tjpRows() { return [...(query('#table_id_1 tbody')?.querySelectorAll('tr')||[])]; }
  function tjpTableSignature() { return tjpRows().map(row=>(row.innerText||row.textContent||'').trim()).join('\n'); }
  function tjpSearchKey(order) {
    return JSON.stringify([normalizeInsuranceCode(order?.code),tjpCanonical(order?.name),normalize(order?.pack)]);
  }
  function tjpProductPanelSnapshot() {
    const read=selectors=>selectors.map(selector=>String(valueOf(query(selector))).trim()).filter(Boolean).join('|');
    return {name:read(['#ItemName']),pack:read(['#ItemUnit','#ItemSize','#ItemSpec','#ItemStandard']),price:read(['#ItemPrice','#ItemSalePrice','#setPrice'])};
  }
  function tjpStoppedDetail(error) {
    const detail=String(error?.message||error||'로딩 오류');
    return detail.startsWith('티제이팜 검색 미확인 · 동일 탭 재검색 차단')?detail:`티제이팜 검색 미확인 · 동일 탭 재검색 차단 · ${detail}`;
  }
  function tjpBusyNotice(text){return /^조회\s*중(?:입니다)?[.!…\s]*(?:잠시(?:만)?\s*기다려\s*주(?:세요|십시오)[.!\s]*)?$/i.test(String(text||'').trim());}
  function tjpSearchAlertPending(){
    if(!activeTjpSearch?.commonComparison){assertNoActiveSearchAlert();return false;}
    const alerts=visibleVendorAlertText().split(' · ').filter(Boolean),pending=alerts.filter(tjpBusyNotice);
    if(alerts.some(text=>!tjpBusyNotice(text)))assertNoActiveSearchAlert();
    return pending.length>0;
  }
  function tjpSearchTimeout() {
    const seconds=activeTjpSearch?.commonComparison?(activeTjpSearch.searchClicked?30:15):6;
    const error=new Error(`티제이팜 검색 미확인 · 동일 탭 재검색 차단 · Loading/조회중 ${seconds}초 타임아웃`);
    error.panelBefore=activeTjpSearch?.panelBefore||tjpProductPanelSnapshot();
    error.panelAfter=tjpProductPanelSnapshot();
    return error;
  }
  let tjpProbeCache=null,tjpProbeAt=0,tjpSettledDrawProof=null;
  function tjpApplyDrawProof(probe){
    const proof=tjpSettledDrawProof,r=probe?.response;
    return proof&&probe.ok===true&&probe.activeSearchRequests===0&&probe.searchPending!==true&&probe.tableRequestPending!==true&&r?.complete===true&&r.status>=200&&r.status<300&&r.xhrId===proof.xhrId&&Number(probe.drawSequence)>=proof.drawSequence?{...probe,searchSettled:true,completionSource:'fresh_xhr_draw'}:probe;
  }
  function tjpNewXhrDrawComplete(probe,before){
    const r=probe?.response;
    return !!(probe?.ok===true&&probe.documentReady===true&&probe.activeSearchRequests===0&&probe.searchPending!==true&&probe.tableRequestPending!==true&&r?.xhrId&&r.xhrId!==before?.response?.xhrId&&r.complete===true&&r.status>=200&&r.status<300&&Number(probe.drawSequence)>Number(before?.drawSequence));
  }
  async function readTjpProbe(force=false,searchTerm=null,timeoutMs=500){
    if(searchTerm!==null)tjpSettledDrawProof=null;
    if(!force&&tjpProbeCache&&Date.now()-tjpProbeAt<250)return tjpProbeCache;
    let timer;
    try{tjpProbeCache=await new Promise(resolve=>{
      timer=setTimeout(()=>resolve({ok:false}),Math.max(1,Math.min(500,timeoutMs)));
      Promise.resolve(chrome.runtime.sendMessage({type:'READ_TJP_SEARCH_STATE',...(searchTerm===null?{}:{searchTerm,beginSearch:true})})).then(resolve,()=>resolve({ok:false}));
    });}catch{tjpProbeCache={ok:false};}finally{clearTimeout(timer);}
    tjpProbeAt=Date.now();tjpProbeCache=tjpApplyDrawProof(tjpProbeCache);return tjpProbeCache;
  }
  function tjpGlobalIdle(probe){return probe?.jqueryActive===0||probe?.searchSettled===true&&probe.activeSearchRequests===0;}
  function tjpVerifiedIdle(probe){
    return probe?.ok===true&&probe.documentReady===true&&probe.jqueryPresent===true&&probe.tableKnown===true&&tjpGlobalIdle(probe)&&(probe.processing===false||probe.searchSettled===true);
  }
  function tjpCompletedEmptyResponse(probe){
    const response=probe?.response;
    return probe?.ok===true&&response?.complete===true&&response.status>=200&&response.status<300&&
      (response.kind==='null'||response.kind==='array'&&response.rows===0)&&tjpGlobalIdle(probe)&&probe.searchPending!==true&&probe.tableRequestPending!==true;
  }
  function tjpSearchBusy(probe){
    if(tjpCompletedEmptyResponse(probe))return false;
    if(probe?.searchSettled===true&&probe.activeSearchRequests===0&&probe.searchPending!==true&&probe.tableRequestPending!==true)return false;
    const active=probe?.ok===true&&(Number(probe.jqueryActive)>0||probe.processing===true||probe.searchPending===true||probe.tableRequestPending===true);
    const processing=[...document.querySelectorAll('#table_id_1_processing,.dataTables_processing')].some(visible);
    const loadingText=tjpRows().some(row=>/^loading(?:\s*(?:\.{1,3}|…))?$/i.test(textOf(row)));
    return active||processing||loadingText||visible(query('#overlay_1'))&&!tjpVerifiedIdle(probe);
  }
  function tjpSearchControls(){
    const scope=query('#search_div_1')||document;
    const inputs=[...scope.querySelectorAll('input')].filter(input=>visible(input)&&!input.disabled&&!['hidden','radio','checkbox','button','submit'].includes(input.type));
    const label=input=>[input.getAttribute('placeholder'),input.getAttribute('aria-label'),input.title].filter(Boolean).join(' ');
    const searchField=inputs.find(input=>/상품명|약품명|보험\s*코드/.test(label(input)))||query('#search_name_2');
    const nameField=inputs.find(input=>input!==searchField&&/제약|제조사/.test(label(input)))||query('#search_name_1');
    return {searchField,nameField,searchButton:query('#search_div_1 button')};
  }
  async function waitForTjpOverlayClear(timeoutMs=TJP_SEARCH_TIMEOUT_MS) {
    const deadline=Date.now()+Math.max(0,timeoutMs);let clearSince=0;
    while(Date.now()<deadline){
      const alertPending=tjpSearchAlertPending();
      const probe=await readTjpProbe(false,null,deadline-Date.now());
      if(Date.now()>=deadline)throw tjpSearchTimeout();
      if(alertPending||tjpSearchBusy(probe))clearSince=0;
      else if(!clearSince)clearSince=Date.now();
      else if(Date.now()-clearSince>=700)return probe;
      await sleep(Math.min(100,Math.max(0,deadline-Date.now())));
    }
    throw new Error(`티제이팜 검색 미확인 · 동일 탭 재검색 차단 · ${Math.round(timeoutMs/1000)}초 검색 전 요청 안정화 시간초과 (#overlay_1 표시 ${visible(query('#overlay_1'))?'있음':'없음'} · 실제 요청 ${tjpProbeCache?.jqueryActive??'미확인'} · 표 처리 ${tjpProbeCache?.processing===true?'진행중':tjpProbeCache?.tableKnown?'대기':'미확인'})`);
  }
  function tjpFreshResponse(probe,before){
    return Number(probe?.responseSequence)>Number(before?.responseSequence)||
      !!probe?.response?.xhrId&&probe.response.xhrId!==before?.response?.xhrId;
  }
  function tjpEmptyTableRendered(){
    const rows=tjpRows().filter(visible),cells=rows.flatMap(row=>[...row.querySelectorAll('td.dataTables_empty,td.dt-empty')]).filter(visible);
    if(rows.some(row=>row.querySelectorAll(':scope > td').length>=8&&!row.querySelector('td.dataTables_empty,td.dt-empty')))return false;
    return cells.some(cell=>/^(?:No data available in table|No matching records found|검색(?:된)?\s*결과(?:가)?\s*없(?:음|습니다)|조회(?:된)?\s*(?:데이터|결과)(?:가)?\s*없(?:음|습니다))[.!]?$/i.test(textOf(cell).trim()));
  }
  function tjpCanUseRenderedEmpty(probe,before,{emptyRendered=false,freshRender=false}={}){
    const status=Number(probe?.response?.status);
    return !!(emptyRendered&&freshRender&&status>=200&&status<300&&probe.response.kind!=='invalid_json'&&!(probe.response.kind==='array'&&probe.response.rows>0)&&
      probe?.ok===true&&probe.documentReady===true&&tjpGlobalIdle(probe)&&probe.searchPending!==true&&probe.tableRequestPending!==true&&probe.response.complete===true&&tjpFreshResponse(probe,before));
  }
  function assertTjpSearchResponse(probe,before,{allowRenderedEmpty=false,deferNull=false}={}){
    if(allowRenderedEmpty||tjpFreshResponse(probe,before)&&tjpCompletedEmptyResponse(probe))return;
    if(Number(probe?.tableErrors)>Number(before?.tableErrors))throw new Error('티제이팜 검색 응답 오류 · DataTables 처리 오류 · 검색건수 미확인');
    if(!tjpFreshResponse(probe,before))return;
    const response=probe.response,successfulNull=response?.kind==='null'&&response.status>=200&&response.status<300;
    if(successfulNull&&deferNull)return;
    if(response&&(['null','invalid_json'].includes(response.kind)||response.status>=400))
      throw new Error(`티제이팜 검색 응답 오류 (HTTP ${response.status||'미확인'} · ${response.kind==='null'?'JSON null':response.kind==='invalid_json'?'유효하지 않은 JSON':'요청 실패'}) · 검색건수 미확인`);
  }
  async function waitForTjpSearch(previousSignature,order,timeoutMs=TJP_SEARCH_TIMEOUT_MS,{beforeProbe=null,didMutate=()=>false}={}) {
    const deadline=Date.now()+Math.min(order?.commonComparison?TJP_COMPARISON_TIMEOUT_MS:TJP_SEARCH_TIMEOUT_MS,Math.max(0,timeoutMs));let lastSignature=null,stablePasses=0;
    while(Date.now()<deadline){
      let probe=await readTjpProbe(false,null,deadline-Date.now());
      if(Date.now()>=deadline)throw tjpSearchTimeout();
      if(tjpNewXhrDrawComplete(probe,beforeProbe)){tjpSettledDrawProof={xhrId:probe.response.xhrId,drawSequence:probe.drawSequence};probe=tjpApplyDrawProof(probe);tjpProbeCache=probe;}
      const emptyConfirmed=tjpCanUseRenderedEmpty(probe,beforeProbe,{
        emptyRendered:tjpEmptyTableRendered(),freshRender:didMutate()||Number(probe?.drawSequence)>Number(beforeProbe?.drawSequence),
      });
      if(tjpFreshResponse(probe,beforeProbe)&&tjpCompletedEmptyResponse(probe)||emptyConfirmed)return {...probe,emptyResponseConfirmed:true};
      if(tjpGlobalIdle(probe)&&probe.searchPending!==true&&probe.tableRequestPending!==true)assertTjpSearchResponse(probe,beforeProbe);
      const alertPending=tjpSearchAlertPending();
      const signature=tjpTableSignature(),fresh=tjpFreshResponse(probe,beforeProbe);
      if(!alertPending&&!tjpSearchBusy(probe)&&fresh&&(signature!==previousSignature||didMutate()||probe.response?.kind==='array')){
        stablePasses=signature===lastSignature?stablePasses+1:0;
        if(stablePasses>=2)return probe;
      }else stablePasses=0;
      lastSignature=signature;await sleep(Math.min(120,Math.max(0,deadline-Date.now())));
    }
    throw tjpSearchTimeout();
  }
  function tjpProbeSummary(probe) {
    if(!probe)return null;
    return {ok:probe.ok===true,jqueryActive:probe.jqueryActive??null,searchSettled:probe.searchSettled===true,completionSource:probe.completionSource||'',activeSearchRequests:probe.activeSearchRequests??null,pendingRequests:probe.pendingRequests||[],unattributedActive:probe.unattributedActive??null,processing:probe.processing===true,
      searchPending:probe.searchPending===true,tableRequestPending:probe.tableRequestPending===true,
      responseSequence:probe.responseSequence??null,drawSequence:probe.drawSequence??null,
      response:probe.response?{xhrId:probe.response.xhrId,status:probe.response.status,complete:probe.response.complete===true,kind:probe.response.kind,rows:probe.response.rows??null,...(probe.response.shape?{shape:probe.response.shape}:{})}:null};
  }
  async function searchTjpProducts(queryText,order) {
    const key=tjpSearchKey(order),stopped=tjpStoppedSearches.get(key);
    if(stopped)throw new Error(stopped.message);
    const transition={requestedTerm:String(queryText),startedAt:Date.now(),before:null,after:null,clicked:false};
    let deadline=Date.now()+(order.commonComparison?TJP_COMPARISON_IDLE_MS:TJP_SEARCH_TIMEOUT_MS);
    activeTjpSearch={panelBefore:tjpProductPanelSnapshot(),commonComparison:order.commonComparison===true,searchClicked:false};
    searchDiagnostics.set(order.id,{supplier:'티제이팜',term:queryText,count:null,phase:'검색 화면 준비'});
    try{
      await waitForVendorSearchReady('tjp-darami',Math.max(0,deadline-Date.now()));
      tjpSearchAlertPending();
      const view=query('input[name="radio_view"][value="1"]');
      if(view&&!view.checked){view.click();await sleep(Math.min(150,Math.max(0,deadline-Date.now())));}
      const {nameField,searchField,searchButton}=tjpSearchControls();
      if(!nameField||!searchField||!searchButton||!visible(searchField)||!visible(searchButton)||searchButton.disabled)throw new Error('티제이팜 검색 입력칸 또는 검색 버튼을 찾지 못했습니다.');
      searchDiagnostics.set(order.id,{supplier:'티제이팜',term:queryText,count:null,phase:'검색 전 요청 안정화'});
      await waitForTjpOverlayClear(deadline-Date.now());
      if(order.commonComparison)deadline=Date.now()+TJP_COMPARISON_TIMEOUT_MS;
      const beforeProbe=await readTjpProbe(true,queryText,deadline-Date.now());
      transition.before=tjpProbeSummary(beforeProbe);
      if(Date.now()>=deadline)throw tjpSearchTimeout();
      if(nameField!==searchField)setField(nameField,'');setField(searchField,queryText);
      activeTjpSearch.panelBefore=tjpProductPanelSnapshot();
      const previousSignature=tjpTableSignature();activeTjpSearch.observer=observeMutations(query('#table_id_1'),{attributes:false});
      searchDiagnostics.set(order.id,{supplier:'티제이팜',term:queryText,count:null,phase:'검색 후 결과 대기'});
      activeTjpSearch.searchClicked=true;transition.clicked=true;transition.inputTerm=String(valueOf(searchField));searchButton.click();
      const response=await waitForTjpSearch(previousSignature,order,deadline-Date.now(),{beforeProbe,didMutate:()=>activeTjpSearch.observer.changed});
      transition.after=tjpProbeSummary(response);
      if(response.emptyResponseConfirmed)return {rows:[],empty:true};
      const rows=tjpRows().filter(row=>row.querySelectorAll(':scope > td').length>=8);
      if(!rows.length)throw new Error('티제이팜 검색 응답 오류 · 정상 빈 배열 응답을 확인하지 못했습니다. 검색건수 미확인');
      return {rows,empty:false};
    }catch(error){
      transition.failure=String(error?.message||'검색 실패').slice(0,240);
      if(Matcher.transientSearchFailure(error)){
        const detail=tjpStoppedDetail(error);
        tjpStoppedSearches.set(key,{message:detail,panelBefore:activeTjpSearch?.panelBefore});
        const stoppedError=new Error(detail);stoppedError.tjpResetRequired=order.commonComparison===true&&activeTjpSearch?.searchClicked===false;throw stoppedError;
      }
      throw error;
    }finally{
      transition.inputTerm ??= String(valueOf(tjpSearchControls().searchField));
      transition.after ||= tjpProbeSummary(await readTjpProbe(true,null,250));
      transition.phase=searchDiagnostics.get(order.id)?.phase||'';transition.elapsedMs=Math.max(0,Date.now()-transition.startedAt);
      order.tjpSearchTransitions=[...(order.tjpSearchTransitions||[]),transition].slice(-12);
      activeTjpSearch?.observer?.disconnect();activeTjpSearch=null;
    }
  }
  function tjpStock(value) {
    return parseSupplierStock(value);
  }
  function combineBranchStock(first,second) {
    if(first>0||second>0)return (first>0?first:0)+(second>0?second:0);
    if(first===0&&second===0)return 0;
    return null;
  }
  function parseSupplierStock(value) {
    const raw=String(value??'').normalize('NFKC').replace(/,/g,'').trim();
    if(!raw)return null;
    if(/품절|재고\s*없음|재고없음/i.test(raw))return 0;
    if(/^(?:N(?:\/A)?|불가|확인불가|미확인)$/i.test(raw)||/불가|불가능|조회.*(?:실패|오류)|확인중|조회중/i.test(raw))return null;
    const numbers=[...raw.matchAll(/-?\d+(?:\.\d+)?/g)].map(match=>Number(match[0]));
    if(numbers.length){
      // Inventory text can contain a label followed by a count. A positive count
      // always wins over a neighboring zero (for example TJP warehouse branches).
      const positive=numbers.filter(number=>number>0);if(positive.length)return positive.reduce((sum,number)=>sum+number,0);
      if(numbers.every(number=>number===0))return 0;
    }
    if(/가능|(?:^|[\s:：])유(?:$|[\s])|\bY\b|100\s*\+/i.test(raw))return 1;
    return null;
  }
  function tjpPackMatches(actual,order,actualCode='',actualName='') {
    return orderPackMatches(actual,order,actualCode,actualName);
  }
  function tjpEditDistance(left,right) {
    const row=Array.from({length:right.length+1},(_,i)=>i);
    for(let i=1;i<=left.length;i++){
      let diagonal=row[0];row[0]=i;
      for(let j=1;j<=right.length;j++){const previous=row[j];row[j]=Math.min(row[j]+1,row[j-1]+1,diagonal+(left[i-1]===right[j-1]?0:1));diagonal=previous;}
    }
    return row[right.length];
  }
  function tjpNameScore(productName,order) {
    const product=nameKey(productName);if(!product)return 0;
    const names=orderNameTerms(order);
    return names.reduce((best,name)=>{
      if(name===product)return 1;
      if(name.includes(product)||product.includes(name))return Math.max(best,.9*Math.min(name.length,product.length)/Math.max(name.length,product.length));
      return Math.max(best,1-tjpEditDistance(name,product)/Math.max(name.length,product.length));
    },0);
  }
  function matchTjpProduct(rows,order) {
    const allItems=rows.map(row=>{
      const cells=[...row.querySelectorAll(':scope > td')],first=tjpStock(textOf(cells[6])),second=tjpStock(textOf(cells[7]));
      const stock=combineBranchStock(first,second);
      const company=textOf(cells[0]),name=textOf(cells[1]),rawPack=textOf(cells[2]),pack=preferredPackSpecification(rawPack,name);
      return {row,cells,company,name,rawPack,pack,code:normalizeInsuranceCode(textOf(cells[4])),branchStock:first,stock};
    }).filter(item=>visible(item.row));
    if(order.commonComparison)return comparisonMatch(allItems,order,'티제이팜',{rawRows:rows});
    const code=normalizeInsuranceCode(order.code);
    if(code){
      const codeRows=allItems.filter(item=>Matcher.insuranceCompatible(code,item.code)&&item.code===code),chosen=chooseExactCodeRows(codeRows,order,'티제이팜',item=>tjpPackMatches(item.rawPack||item.pack,order,item.code,item.name)||unitPackCodeMatch(item,order,codeRows.length));
      if(chosen?.item)return {item:chosen.item,method:'보험코드 정확 일치·규격',outOfStock:!!chosen.outOfStock};
      if(chosen?.error)return chosen;
      if(!codeRows.length)return {error:'수동 확인 필요(보험코드 불일치): 요청 보험코드와 정확히 일치하는 티제이팜 상품이 없습니다.'};
      return {error:codeRows.length===1?packMismatchMessage(codeRows[0].pack,order):'보험코드는 일치하지만 규격 후보가 여러 개입니다. 수동 확인 필요'};
    }
    const requestedNames=[order?.name,...(order?.aliases||[])].map(tjpNameBase).filter(Boolean),requestedStrength=tjpStrengthSignature(`${order?.name||''} ${order?.pack||''}`);
    const exactMatches=allItems.filter(item=>requestedNames.includes(tjpNameBase(item.name))&&tjpStrengthSignature(`${item.name||''} ${item.rawPack||item.pack||''}`)===requestedStrength&&sameProductForm(order?.name,item.name)&&!!String(order?.pack||'').trim()&&(tjpPackMatches(item.pack,order)||baekjeExternalUnitMatch(item,order)));
    const chosen=uniqueAfterStockFilter(exactMatches,'티제이팜','상품명·함량·규격');
    if(chosen?.item)return {item:chosen.item,method:'상품명·함량·규격 정확 일치',outOfStock:!!chosen.outOfStock};
    if(chosen?.error)return chosen;
    return {error:'수동 확인 필요(상품명·함량·규격 불일치): 정확히 일치하는 티제이팜 상품 1건을 찾지 못했습니다.'};
  }
  async function waitForTjpSelectedItem(expectedName,timeoutMs=8000) {
    const deadline=Date.now()+timeoutMs;
    while(Date.now()<deadline){
      const name=query('#ItemName'),quantity=query('#setPqty');
      const selectedName=nameKey(valueOf(name)),targetName=nameKey(expectedName);
      const nameMatches=selectedName&&(selectedName===targetName||selectedName.includes(targetName)||targetName.includes(selectedName));
      if(name&&quantity&&visible(name)&&visible(quantity)&&nameMatches&&String(valueOf(quantity)).trim())return {name,quantity};
      await sleep(120);
    }
    throw new Error('상품 행을 눌렀지만 #ItemName / #setPqty 입력값을 확인하지 못했습니다.');
  }
  async function waitForTjpDuplicateModal(timeoutMs=700) {
    const deadline=Date.now()+timeoutMs;
    // A normal success alert can arrive during duplicate-dialog polling. Keep the
    // item queue alive until the target quantity delta has actually been read.
    while(Date.now()<deadline){const modal=query('.modal-cart');if(visible(modal))return modal;await new Promise(resolve=>setTimeout(resolve,100));}
    return null;
  }
  function tjpCartRoots() {
    const searchTable=query('#table_id_1'),tables=[...document.querySelectorAll('table,[role="grid"]')].filter(table=>visible(table)&&table!==searchTable);
    const cartTables=tables.filter(table=>{
      const headers=directCartHeaders(table).map(cell=>textOf(cell).replace(/\s+/g,''));
      if(['주문일자','제조사','상품명','규격','수량','단가','금액','출고'].every(label=>headers.includes(label)))return true;
      if(['table_id_2','table_id_3'].includes(String(table.id||'')))return true;
      const identity=`${table.id||''} ${table.className||''} ${table.getAttribute('aria-label')||''}`;
      if(/cart|basket|장바구니/i.test(identity))return true;
      let parent=table.parentElement;
      for(let depth=0;parent&&depth<4;depth++,parent=parent.parentElement){const heading=String(parent.innerText||parent.textContent||'').slice(0,1000);if(/장바구니|basket|cart/i.test(heading))return true;}
      return false;
    });
    return cartTables;
  }
  function tjpCartSnapshot(order) {
    return cartRowsSnapshot(tjpCartRoots(),new Set([query('#table_id_1')]),'#setPqty');
  }
  async function waitForTjpCartUpdate(order,before,successBefore='',timeoutMs=30000) {
    const deadline=Date.now()+timeoutMs;
    while(Date.now()<deadline){
      const after=tjpCartSnapshot(order);
      if(Matcher.comparison.confirms(before,after,{...order,selectionVerified:true}))return after;
      await new Promise(resolve=>setTimeout(resolve,150));
    }
    return false;
  }
  function visibleCartSuccessSignature(root=document) {
    return [...root.querySelectorAll('[role="alert"],[role="status"],[class*="toast" i],[class*="alert-success" i],[class*="notification" i]')]
      .filter(el=>visible(el)&&/(?:장바구니|basket|cart).*(?:추가|담기|완료|반영)|(?:추가|담기|반영).*(?:완료|되었습니다|됐습니다)/i.test(textOf(el)))
      .map(textOf).join('|');
  }
  async function runTjpQueueNow(message) {
    const orders=message.orders||[];
    const quotes=[];
    for(let orderIndex=0;orderIndex<orders.length;orderIndex++){
      const order=orders[orderIndex];
      let cartAttempted=false;
      try{
        if(await report(message,order,'searching','티제이팜 상품 검색 중')===false)continue;
        const searched=await searchOrderRows(order,searchTjpProducts,matchTjpProduct,{valid:validTjpNameQuery,maxSearchRetries:0});
        searchDiagnostics.set(order.id,{supplier:'티제이팜',term:searched.term||'미실행',count:Number(searched.result?.rows?.length||0)});
        const results=searched.result,matched=searched.matched;
        if(!results||results.empty||results.rows.length===0){await report(message,order,'failed',searchFailureText('티제이팜',searched,`검색0건${normalizeInsuranceCode(order.code)?'':' · 앱 보험코드 없음'}`));continue;}
        if(!matched.item){const detail=matched.error||'상품과 규격을 확실히 매칭하지 못했습니다.';await report(message,order,'manual_review',searchFailureText('티제이팜',searched,`${normalizeInsuranceCode(order.code)?'':`앱 보험코드 없음 · `}${matchingFailureReason(matched)} · ${detail}`),reviewCandidates('tjp-darami',results.rows));continue;}
        if(matched.outOfStock){await report(message,order,'failed',searchFailureText('티제이팜',searched,'재고0품절 · 보험코드·규격 일치 행의 재고가 0'));continue;}
        const stockShortage=!message.quoteOnly&&insufficientStockReason('티제이팜',matched.item,order);if(stockShortage){await report(message,order,'failed',searchFailureText('티제이팜',searched,`재고부족 · ${stockShortage}`),[],matched.item.stock);continue;}
        if(message.quoteOnly){if(order.commonComparison)captureComparisonQuote(message,order,matched.item,quotes);else if(quoteEligible(matched.item,order)){quotes.push(stockQuote('티제이팜',matched.item));}continue;}
        matched.item.row.click();
        const fields=await waitForTjpSelectedItem(matched.item.name);
        const save=query('#btnBasketSave');
        if(!save){await report(message,order,'manual_review','#btnBasketSave 장바구니 버튼을 확인하지 못했습니다. 수동 확인 필요');continue;}
        if(save.disabled){await report(message,order,'manual_review','티제이팜 장바구니 버튼을 사용할 수 없습니다. 화면을 확인하고 수동 처리하세요.');continue;}
        // Carry only an exact-code/pack-verified search name into EDI-less cart proof.
        const selectedOrder=selectedCartOrder(order,matched.item);
        Object.assign(order,{aliases:selectedOrder.aliases});
        setField(fields.quantity,order.quantity);const successBefore=visibleCartSuccessSignature(),cartBefore=tjpCartSnapshot(order);await saveCartBaseline(message,order,'tjp-darami',cartBefore,matched.item);
        const cartAfter=await withTjpCartConfirm(message,order,async scope=>{
          assertBasketOnlyControl(save,message);cartAttempted=true;save.click();
          // Re-snapshot immediately after the click so fast AJAX updates and duplicate
          // quantity increments are observed before any dialog polling delay.
          const duplicate=await waitForTjpDuplicateModal();
          if(scope.blocked)throw new Error(scope.blocked);
          if(duplicate){
            const confirm=query('#ModalCartAdd_Btn',duplicate)||query('#ModalCartAdd_Btn');
            if(!confirm||confirm.disabled)throw new Error('중복 상품 수량 합산 버튼 #ModalCartAdd_Btn을 사용할 수 없습니다.');
            assertBasketOnlyControl(confirm,message);confirm.click();
          }
          if(scope.blocked)throw new Error(scope.blocked);
          const after=await waitForTjpCartUpdate(order,cartBefore,successBefore);
          if(scope.blocked)throw new Error(scope.blocked);return after;
        });
        if(!cartAfter)throw new Error('티제이팜 장바구니에서 같은 품목·규격의 요청 수량 증가를 확인하지 못했습니다. 품목 존재·전체 건수·금액만으로는 완료 처리하지 않고 대기를 유지합니다.');
        await report(message,order,'carted',`티제이팜 장바구니 수량 반영 확인 (${matched.method}). 주문 확정은 하지 않았습니다.`,[],undefined,{before:cartBefore,after:cartAfter,selectionVerified:true});
      }catch(error){
        if(!cartAttempted&&Matcher.transientSearchFailure(error)){
          const detail=tjpStoppedDetail(error);
          if(!tjpStoppedSearches.has(tjpSearchKey(order)))tjpStoppedSearches.set(tjpSearchKey(order),{message:detail,panelBefore:tjpProductPanelSnapshot()});
          activeDialogCapture=null;
          await report(message,order,'manual_review',detail);
          if(message.quoteOnly&&order.commonComparison&&error.tjpResetRequired){message.tjpComparisonResetRequired=true;break;}
          continue;
        }
        await report(message,order,'manual_review',`${error.message||'티제이팜 처리 중 오류'} · 수동 확인 필요`);
      }
    }
    return quotes;
  }
  function runTjpQueue(message) {
    const run=tjpQueuePromise.catch(()=>{}).then(()=>runTjpQueueNow(message));
    tjpQueuePromise=run.then(()=>undefined,()=>undefined);
    return run;
  }

  function requestedPacks(order) { const selected=String(order?.pack||'').trim();return selected?[selected]:[]; }
  function packMismatchMessage(actual,order) { return `규격 불일치: 화면 ${String(actual||'확인 불가').trim()} / 요청 ${String(order.pack||'확인 필요').trim()}`; }
  function isSingleUnitPack(value) { return /^1(?:ea|b|병|통|갑|개)$/i.test(String(value||'').split(/[\/／]/,1)[0].replace(/[\s\-_,.()[\]]/g,'')); }
  function isExternalSingleUnitPack(value) { return /^(?:1)?(?:ea|개|통|병|튜브|tube)$/i.test(String(value||'').normalize('NFKC').split(/[\/／]/,1)[0].replace(/[\s\-_,.()[\]]/g,'')); }
  function externalStrengthSignature(value) {
    const units={mcg:'ug','μg':'ug','µg':'ug',ug:'ug','㎍':'ug',mg:'mg',kg:'kg',g:'g',ml:'ml','㎖':'ml',l:'l'};
    return [...new Set([...String(value||'').normalize('NFKC').toLocaleLowerCase('en').matchAll(/(\d+(?:[.,]\d+)?)\s*(mcg|μg|µg|ug|㎍|mg|kg|g|ml|㎖|l)(?![a-z])/gi)]
      .map(match=>`${String(match[1]).replace(',','.')}${units[match[2].toLocaleLowerCase('en')]||match[2].toLocaleLowerCase('en')}`))].sort().join('|');
  }
  function externalProductNameBase(value) {
    return nameKey(String(value||'').normalize('NFKC').replace(/\([^)]*\)|\[[^\]]*\]|\{[^}]*\}/g,' ')
      .replace(/\d+(?:[.,]\d+)?\s*(?:mcg|μg|µg|ug|㎍|mg|kg|g|ml|㎖|l)(?![a-z])/gi,' '));
  }
  function baekjeExternalUnitMatch(item,order) {
    if(!String(order?.pack||'').trim()||!isExternalSingleUnitPack(item.pack))return false;
    const requestedStrength=externalStrengthSignature(`${order?.name||''} ${order?.pack||''}`);
    const actualStrength=externalStrengthSignature(`${item.name||''} ${item.pack||''}`);
    if(!requestedStrength||requestedStrength!==actualStrength)return false;
    const requestedBases=[order?.name,...(order?.aliases||[])].map(externalProductNameBase).filter(Boolean);
    return requestedBases.includes(externalProductNameBase(item.name))&&sameProductForm(order?.name,item.name);
  }
  function productForm(value) {
    const clean=String(value||'').normalize('NFKC').replace(/\([^)]*\)|\[[^\]]*\]|\{[^}]*\}/g,' ').replace(/\d+(?:[.,]\d+)?\s*(?:mcg|μg|µg|ug|㎍|mg|kg|g|ml|㎖|l|iu|%|meq)(?![a-z])/gi,' ').replace(/[\s\p{P}\p{S}]/gu,'').toLocaleLowerCase('ko');
    return clean.match(/(연질캡슐|캡슐제|캡슐|정제|정|연고|크림|로션|겔|젤|액제|액|시럽|패치)$/)?.[1]||'';
  }
  function sameProductForm(requested,actual) { const wanted=productForm(requested),found=productForm(actual);return !wanted||wanted===found; }
  function baekjeStrengthMatches(item,order) {
    const requested=tjpStrengthSignature(`${order?.name||''} ${order?.pack||''}`);
    return (!requested||requested===tjpStrengthSignature(`${item.name||''} ${item.pack||''}`))&&sameProductForm(order?.name,item.name);
  }
  function chooseExactCodeRows(rows,order,site,packMatches,basis='동일 보험코드·규격') {
    const matching=(rows||[]).filter(packMatches);
    const choice=uniqueAfterStockFilter(matching,site,basis);
    if(choice)return choice;
    return rows?.length?{error:`보험코드 일치 행 ${rows.length}개 중 요청 규격과 일치하는 행이 없습니다.`}:null;
  }
  function uniqueAfterStockFilter(items,site,basis) {
    const available=(items||[]).filter(item=>item.stock!==0);
    if(available.length===1)return {item:available[0]};
    if(available.length>1){
      const enriched=available.map(item=>({...item,name:`${item.name||''} ${item.row?.innerText||item.row?.textContent||''}`}));
      const chosen=Matcher.selectCandidates(enriched),normal=available.filter(item=>!(/반품불가|임박|유효|특가|할인|단기/i.test(`${item.vendorNote||''} ${item.row?.innerText||item.row?.textContent||''}`)));
      const preferred=normal.length?normal:available,numeric=preferred.filter(item=>Number.isFinite(Number(item.stock))&&item.stock!==null&&item.stock!==undefined);
      const detail=`재고 0 제외 + 동일 ${basis} 후보 ${available.length}행 중 ${normal.length?`일반 정상 행 ${normal.length}개 우선`:'일반 행 없음'}${numeric.length===preferred.length?' · 재고 최대':' · 재고 비교 불가 시 첫 정상 행'} 기준으로 1행 선택`;
      console.info('[CloverOrder Match]',site,'selected-safe-duplicate',detail);return {item:chosen,selectionReason:detail};
    }
    if(items?.length){const detail=`재고 0 제외 후 남은 행 없음 · 동일 ${basis} 재고 0 후보 ${items.length}개`;console.info('[CloverOrder Match]',site,'out-of-stock-rows',detail);return {item:items[0],outOfStock:true,selectionReason:detail};}
    return null;
  }
  function orderPackInProductName(name,order) {
    const productPacks=extractPackSpecifications(name);
    return requestedPacks(order).some(pack=>productPacks.some(productPack=>packEquivalent(productPack,pack)));
  }
  function unitPackCodeMatch(item,order,codeResultCount) {
    if(Matcher.penPackageSpec(order?.pack))return Matcher.penPackageMatch(item,order);
    if(!order.code||normalizeInsuranceCode(item.code)!==normalizeInsuranceCode(order.code)||!isSingleUnitPack(item.pack))return false;
    return orderPackInProductName(item.name,order);
  }
  function extractPackSpecifications(value) {
    const text=String(value||'').normalize('NFKC');
    const pattern=/(\d+(?:\.\d+)?)\s*(DOSES?|TABLETS?|TABS?|T|CAPSULES?|CAPS?|C|BTLS?|BOTTLES?|PENS?|PEN|S|VIALS?|V|AMPOULES?|AMPS?|A|MCG|MG|KG|ML|G|L|정제병|정병|정제|정|캡슐제병|캡슐병|캡슐제|캡슐|병|관|포|매|앰플|회|EA|개|P)(?![A-Z가-힣])/gi;
    return [...text.matchAll(pattern)].map(match=>`${match[1]}${match[2]}`);
  }
  function preferredPackSpecification(pack,name) {
    const raw=String(pack||'').normalize('NFKC').trim();
    if(/\d+\s*pens?(?![a-z])/i.test(raw)||/[×*]/.test(raw)&&/\d+\s*P\b/i.test(raw))return raw;
    return extractPackSpecifications(pack).at(-1)||extractPackSpecifications(name).at(-1)||String(pack||'').trim();
  }
  function isPackagingSpecification(value) {
    return extractPackSpecifications(value).length>0;
  }
  function orderPackMatches(actual,order,actualCode='',actualName='') {
    const pen=Matcher.penPackageMatch({pack:actual,name:actualName,code:actualCode},order);
    if(pen!==null)return pen;
    const normalizedActual=normalize(actual);
    return requestedPacks(order).some(pack=>{
      if(!isPackagingSpecification(pack)&&!/^\s*\d+(?:\.\d+)?\s*$/.test(String(pack||'')))return false;
      const normalizedPack=normalize(pack);
      const extracted=extractPackSpecifications(actual);
      const compound=value=>/[×*]/.test(String(value||''))&&/\d+\s*P\b/i.test(String(value||''));
      if(compound(actual)||compound(pack))return compound(actual)&&compound(pack)&&String(actual).normalize('NFKC').toLocaleLowerCase('en').replace(/[\s×]/g,'*')===String(pack).normalize('NFKC').toLocaleLowerCase('en').replace(/[\s×]/g,'*');
      return (isPackagingSpecification(actual)&&normalizedPack===normalizedActual)||packEquivalent(actual,pack)||extracted.some(spec=>packEquivalent(spec,pack));
    });
  }
  function bestNameMatch(items,order) {
    const ranked=items.map(item=>({...item,score:tjpNameScore(item.name,order)})).sort((a,b)=>b.score-a.score);
    if(!ranked.length||ranked[0].score<=0)return {error:'상품명 또는 약어와 일치하는 품목을 찾지 못했습니다. 수동 확인 필요'};
    if(ranked.length>1&&Math.abs(ranked[0].score-ranked[1].score)<.015)return {error:'상품명/규격 일치 후보가 여러 개입니다. 수동 확인 필요'};
    return {item:ranked[0]};
  }
  let baekjeActiveDocument=document;
  function baekjeDocuments() {
    const documents=[],pending=[document],seen=new Set();
    while(pending.length){const current=pending.shift();if(!current||seen.has(current))continue;seen.add(current);documents.push(current);
      for(const frame of current.querySelectorAll('iframe')){try{if(frame.contentDocument)pending.push(frame.contentDocument);}catch{}}
    }
    return documents;
  }
  function isBaekjeOrderSearchInput(el) {
    if(!visible(el)||el.disabled||el.readOnly||['password','hidden','checkbox','radio','submit','button'].includes(String(el.type||'').toLowerCase()))return false;
    const attributes=[el.getAttribute('placeholder'),el.getAttribute('aria-label'),el.getAttribute('title'),el.getAttribute('name'),el.id].filter(Boolean).join(' ');
    if(/제약회사|제조사|수량|장바구니|주문량/i.test(attributes))return false;
    if(/품목명|보험코|상품명|약품명/i.test(attributes))return true;
    if(/(?:search|item|goods|product|drug|med|insu|code)/i.test(attributes)&&!/qty|quantity|count/i.test(attributes))return true;
    for(let ancestor=el.parentElement,depth=0;ancestor&&depth<4;ancestor=ancestor.parentElement,depth++){
      const label=String(ancestor.innerText||ancestor.textContent||'').slice(0,180);
      if(/품목명|보험코드|상품명|약품명/.test(label)&&!/(?:장바구니|주문 수량)/.test(label))return true;
    }
    return false;
  }
  function baekjeSearchInputVisible(doc) { return [...doc.querySelectorAll('input')].some(isBaekjeOrderSearchInput); }
  function baekjeOrderRoute() { return /^\/dist\/comord(?:\/|$)/i.test(location.pathname); }
  function vendorPageLoading(doc=document) {
    if(!doc||doc.readyState==='loading'||!doc.body)return true;
    return [...doc.querySelectorAll('.wrap-loading,.el-loading-mask,.loading-mask,.loading-layer,#loading-icon,.dataTables_processing,[role="progressbar"],[aria-busy="true"]')]
      .some(el=>!el.classList.contains('display-none')&&visible(el));
  }
  async function waitForVendorSearchReady(adapter,timeoutMs=30000) {
    const deadline=Date.now()+timeoutMs;let stableSince=0,lastDocument=null;
    while(Date.now()<deadline){
      const check=vendorLoginCheck(adapter);if(check.loginRequired)throw new Error(`[${adapter}] 로그인이 필요합니다.`);
      let ready=false,doc=document;
      if(adapter==='tjp-darami'){const controls=tjpSearchControls();ready=visible(controls.searchField)&&visible(controls.searchButton)&&!tjpSearchAlertPending();}
      else if(adapter==='geopharm'){
        doc=geoFrameDocument(query('#item_list_iframe'));
        ready=visible(query('#item_name'))&&!!query('form[name="f2"]')&&geoDocumentLoaded(doc);
      }else if(adapter==='baikje'){
        const controls=findBaekjeSearchControls();doc=controls?.doc;
        ready=!!controls;
      }
      if(ready&&(adapter==='tjp-darami'?!tjpSearchBusy(await readTjpProbe(false,null,deadline-Date.now())):!vendorPageLoading(document)&&!vendorPageLoading(doc))){
        if(adapter==='tjp-darami'&&Date.now()>=deadline)throw tjpSearchTimeout();
        if(!stableSince||doc!==lastDocument)stableSince=Date.now();
        if(Date.now()-stableSince>=500)return;
      }else stableSince=0;
      lastDocument=doc;await sleep(Math.min(150,Math.max(0,deadline-Date.now())));
    }
    if(adapter==='tjp-darami')throw tjpSearchTimeout();
    throw new Error(`${adapter} 검색 화면·iframe 로딩 시간이 초과되었습니다.`);
  }
  function baekjeLoginRequired() {
    const documents=baekjeDocuments();
    const password=documents.some(doc=>[...doc.querySelectorAll('input[type="password"]')].some(visible));
    if(baekjeOrderRoute()&&!password)return false;
    if(documents.some(doc=>/로그아웃/.test(String(doc.body?.innerText||''))))return false;
    if(documents.some(baekjeSearchInputVisible))return false;
    const raw=documents.map(doc=>String(doc.body?.innerText||'')).join(' ');
    return password&&(/(?:로그인|아이디|비밀번호|password|sign.?in)/i.test(raw)||/(?:login|logon|signin|sign-in|memberlogin|auth)/i.test(`${location.pathname} ${location.search}`));
  }
  function findBaekjeSearchControls() {
    for(const doc of baekjeDocuments()){
      const inputs=[...doc.querySelectorAll('input')].filter(el=>isBaekjeOrderSearchInput(el)&&!el.disabled),buttons=[...doc.querySelectorAll('button,[role="button"],a,input[type="button"],input[type="submit"],[onclick]')].filter(el=>visible(el)&&!el.disabled&&/(?:검색|조회)/.test(textOf(el)||el.getAttribute('aria-label')||el.title||el.value||''));
      for(const input of inputs){
        const attrs=[input.getAttribute('placeholder'),input.getAttribute('aria-label'),input.getAttribute('name'),input.id].filter(Boolean).join(' '),labeled=/(?:품목명|보험코|상품명|약품명|search|item|goods|product|drug|med)/i.test(attrs);
        for(let scope=input.parentElement,depth=0;scope&&depth<6;scope=scope.parentElement,depth++){
          const button=buttons.find(candidate=>scope.contains(candidate));
          if(button&&labeled)return {input,button,doc};
        }
      }
      if(inputs.length===1&&buttons.length===1)return {input:inputs[0],button:buttons[0],doc};
    }
    return null;
  }
  async function waitForBaekjePage(timeoutMs=30000) {
    const deadline=Date.now()+timeoutMs;let last=null;
    while(Date.now()<deadline){
      const controls=findBaekjeSearchControls();
      if(controls&&!vendorPageLoading(document)&&!vendorPageLoading(controls.doc))return {loginRequired:false,empty:false,ready:true,controls,url:location.href};
      const loginRequired=baekjeLoginRequired();
      if(loginRequired)return {loginRequired:true,empty:false,ready:document.readyState==='complete',url:location.href};
      last=vendorLoginCheck('baikje');
      if(!baekjeOrderRoute()&&document.readyState==='complete'&&last.loginRequired)return last;
      await sleep(180);
    }
    const controls=findBaekjeSearchControls();
    if(controls)return {loginRequired:false,empty:false,ready:document.readyState==='complete',controls,url:location.href};
    const check=vendorLoginCheck('baikje');
    return {...check,loginRequired:baekjeLoginRequired(),empty:true,ready:document.readyState==='complete',url:location.href};
  }
  function baekjeSearchTable(doc=baekjeActiveDocument) {
    const documents=[doc,...baekjeDocuments()].filter((item,index,all)=>item&&all.indexOf(item)===index);
    for(const current of documents)for(const table of current.querySelectorAll('table')){
      if(!visible(table))continue;
      const headerRows=[...table.querySelectorAll('thead tr,tr')].filter(row=>row.closest('thead')||row.querySelector(':scope > th'));
      for(const headerRow of headerRows){
        const headers=[...headerRow.querySelectorAll(':scope > th,:scope > td')].map(cell=>normalize(textOf(cell)));
        const indexOf=predicate=>headers.findIndex(predicate);
        const columns={
          code:indexOf(text=>text.includes(normalize('보험코드'))),
          name:indexOf(text=>text.includes(normalize('품목'))||text.includes(normalize('상품'))),
          pack:indexOf(text=>text.includes(normalize('규격'))||text.includes(normalize('단위'))),
          add:indexOf(text=>text.includes(normalize('담기'))||text.includes(normalize('장바구니'))),
          stock:indexOf(text=>text.includes(normalize('재고'))),
          quantity:indexOf(text=>text.includes(normalize('수량')))
        };
        if([columns.code,columns.name,columns.pack,columns.add,columns.stock].every(index=>index>=0))return {table,headerRow,headers,columns};
      }
    }
    return null;
  }
  function baekjeRows() {
    const cartRoots=[];
    const headerTable=baekjeSearchTable()?.table,root=headerTable?.ownerDocument||baekjeActiveDocument;
    for(const el of root.querySelectorAll('h1,h2,h3,h4,h5,h6,strong,b,label,span,div,p')){
      if(!visible(el)||el.closest('table')===headerTable||!/^장바구니(?:\s*[（(].*[）)])?$/.test(String(el.innerText||el.textContent||'').trim()))continue;
      let parent=el;
      for(let depth=0;parent&&depth<5;depth++,parent=parent.parentElement){
        if(parent.querySelector('table,[role="grid"]')&&(!headerTable||!parent.contains(headerTable))){cartRoots.push(parent);break;}
      }
    }
    for(const el of root.querySelectorAll('[id*="cart" i],[class*="cart" i],[id*="basket" i],[class*="basket" i]')){
      if(visible(el)&&el.querySelector('table,[role="grid"]'))cartRoots.push(el);
    }
    const inCart=row=>cartRoots.some(root=>root===row||root.contains(row))
      ||!!row.closest('[id*="cart" i],[class*="cart" i],[id*="basket" i],[class*="basket" i]');
    return [...root.querySelectorAll('tr,[role="row"]')].filter(row=>{
      if(!visible(row)||row.hidden||row.matches('.jqgfirstrow,[hidden],[aria-hidden="true"]')||inCart(row))return false;
      const productCells=!!(row.querySelector(':scope > td.td-prd_name,:scope > td.td-prd')&&row.querySelector(':scope > td.td-unit')&&row.querySelector(':scope > td.td-add'));
      if(headerTable&&row.closest('table,[role="grid"]')!==headerTable&&!productCells)return false;
      if(!headerTable&&!productCells)return false;
      const cells=row.querySelectorAll(':scope > td,:scope > [role="gridcell"]');
      if(!cells.length)return false;
      const label=normalize(row.innerText||row.textContent);
      return !/검색된결과가없|검색결과가없|해당상품이없|조회된상품이없/.test(label);
    });
  }
  function baekjeColumnCell(row,key,classSelector) {
    const preferred=query(classSelector,row);if(preferred)return preferred;
    const index=baekjeSearchTable()?.columns[key];return Number.isInteger(index)?row.querySelectorAll(':scope > td,:scope > [role="gridcell"]')[index]||null:null;
  }
  function setBaekjeSearchInput(input,value) {
    const view=input.ownerDocument.defaultView,setter=Object.getOwnPropertyDescriptor(view.HTMLInputElement.prototype,'value')?.set;
    if(!setter)throw new Error('백제약품 검색 입력칸의 value setter를 찾지 못했습니다.');
    setter.call(input,String(value));
    input.dispatchEvent(new view.Event('input',{bubbles:true}));
    input.dispatchEvent(new view.Event('change',{bubbles:true}));
  }
  function pressEnter(el) {
    const view=el?.ownerDocument?.defaultView,KeyboardEventCtor=view?.KeyboardEvent||KeyboardEvent;
    for(const type of ['keydown','keypress','keyup'])el.dispatchEvent(new KeyboardEventCtor(type,{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true}));
  }
  function baekjeSignature() {
    const info=baekjeSearchTable(),empty=baekjeTableHasNoResults(info)?'empty':'';
    return `${info?'table':'no-table'}|${empty}|${baekjeRows().map(row=>(row.innerText||row.textContent||'').trim()).join('\n')}`;
  }
  function baekjeTableHasNoResults(info=baekjeSearchTable()) {
    if(!info)return false;
    const tbody=info.table.querySelector('tbody');
    if(!tbody||!visible(tbody))return false;
    const text=tbody.innerText||tbody.textContent||'';
    return /검색된\s*결과가\s*없|검색\s*결과가\s*없|해당\s*상품이\s*없|조회된\s*상품이\s*없|(?:검색|조회)(?:된)?\s*(?:결과|상품|데이터)(?:가|이)?\s*없/i.test(text);
  }
  function baekjeSearchDebugInfo() {
    const docs=baekjeDocuments();
    const inputs=docs.flatMap(doc=>[...doc.querySelectorAll('input')]).filter(input=>visible(input)&&isBaekjeOrderSearchInput(input)).length;
    const buttons=docs.flatMap(doc=>[...doc.querySelectorAll('button,[role="button"],a,input[type="button"]')])
      .filter(el=>visible(el)&&/검색/.test(textOf(el)||el.getAttribute('aria-label')||el.title||el.value||'')).length;
    return `검색창 ${inputs}/버튼 ${buttons}/왼쪽행 ${baekjeRows().length}`;
  }
  function baekjeSearchLoading(doc,table) {
    if(!table||!doc?.querySelectorAll)return vendorPageLoading(doc);
    if(doc.readyState==='loading')return true;
    return [...doc.querySelectorAll('.wrap-loading,.el-loading-mask,.loading-mask,.loading-layer,#loading-icon,.dataTables_processing,[role="progressbar"],[aria-busy="true"]')].some(node=>{
      const other=node.closest?.('table');
      if(other&&other!==table&&!other.contains(table)&&/박스입수|최소주문|최대주문|포장형태|입고일정/.test(textOf(other)))return false;
      return !node.classList?.contains('display-none')&&visible(node);
    });
  }
  async function waitForBaekjeResults(previousSignature,order,timeoutMs=30000,{didMutate=()=>false,previousDocument=null,sameQuery=false}={}) {
    const started=Date.now(),deadline=started+timeoutMs;let lastSignature=null,stable=0,lastDocument=null,sawLoading=false;
    while(Date.now()<deadline){
      assertRunActive();
      const table=baekjeSearchTable(),signature=baekjeSignature(),rows=baekjeRows(),empty=baekjeTableHasNoResults(table);
      const doc=table?.table?.ownerDocument,loading=baekjeSearchLoading(document,table?.table)||baekjeSearchLoading(doc,table?.table);
      if(loading)sawLoading=true;
      // A verified product table's explicit empty row is a completed zero result,
      // even when the preceding result was also empty and its signature is unchanged.
      if(table&&empty&&!loading&&doc?.readyState==='complete')return {rows:[],empty:true,completionSource:'rendered_empty'};
      const blankRows=!empty&&order.commonComparison&&rows.some(visible)&&rows.filter(visible).every(row=>!textOf(row)||/skeleton|placeholder|loading/i.test(String(row.className||'')));
      const ready=!!table&&!loading&&!blankRows&&(empty||rows.some(visible));
      stable=ready&&signature===lastSignature&&doc===lastDocument?stable+1:0;
      const refreshed=signature!==previousSignature||doc!==previousDocument||didMutate()||sawLoading||sameQuery&&Date.now()-started>=900;
      if(ready&&stable>=3&&refreshed){await sleep(100);return {rows:empty?[]:rows.filter(visible),empty};}
      lastSignature=signature;lastDocument=doc;await sleep(150);
    }
    const debug=baekjeSearchDebugInfo();
    if(order.commonComparison&&baekjeRows().filter(visible).some(row=>!textOf(row)||/skeleton|placeholder|loading/i.test(String(row.className||''))))throw new Error('백제약품 로딩 미완료/행 텍스트 없음 · 검색 결과 시간초과 ('+debug+')');
    if(!baekjeSearchTable())throw new Error(`백제약품 검색 결과 테이블을 찾지 못했습니다. 보험코드·품목·규격·담기·재고 헤더를 확인하세요. (${debug})`);
    throw new Error(`백제약품 상품 검색 결과를 기다리는 시간이 초과되었습니다. (${debug})`);
  }
  async function searchBaekje(queryText,order) {
    const attempt={term:String(queryText),startedAt:Date.now(),phase:'검색 화면 준비'};
    order.baekjeAttempts=[...(order.baekjeAttempts||[]),attempt].slice(-12);
    assertRunActive();
    await waitForVendorSearchReady('baikje');
    const controls=findBaekjeSearchControls();
    if(!controls)throw new Error('백제약품 검색 입력칸 또는 검색 버튼을 찾지 못했습니다.');
    const {input,button,doc}=controls;baekjeActiveDocument=doc;
    const before=baekjeSignature(),previousDocument=baekjeSearchTable()?.table?.ownerDocument||doc,sameQuery=normalize(valueOf(input))===normalize(queryText);
    setBaekjeSearchInput(input,'');await sleep(80);
    setBaekjeSearchInput(input,queryText);await sleep(80);
    const observer=observeMutations(baekjeSearchTable()?.table?.querySelector('tbody')||doc.body);
    try{assertRunActive();attempt.phase='검색 결과 대기';attempt.inputTerm=String(valueOf(input));button.click();const result=await waitForBaekjeResults(before,order,30000,{didMutate:()=>observer.changed,previousDocument,sameQuery});attempt.phase=result.empty?'정상 빈 결과':'검색 완료';return result;}
    catch(error){attempt.phase='조회 실패';attempt.reason=String(error?.message||'조회 실패').slice(0,180);throw error;}
    finally{observer.disconnect();}
  }
  async function searchBaekjeComparison(order) {
    const term=Matcher.searchStages(order).noDose[0]||Matcher.sanitize(order.name);
    if(!term)throw new Error('백제약품 기본 품명을 확인하지 못했습니다.');
    let result;
    for(let attempt=0;attempt<2;attempt++){
      searchDiagnostics.set(order.id,{supplier:'백제약품',term,count:null,phase:attempt?'기본 품명 1회 재검색':'비보험코드 제외 · 기본 품명 검색'});
      try{result=await searchBaekje(term,order);break;}
      catch(error){if(attempt||Matcher.failureKind(error)!=='timeout')throw error;rearmDialogCapture(order);}
    }
    searchDiagnostics.set(order.id,{supplier:'백제약품',term,count:result.rows.length});
    if(result.empty||!result.rows.length){
      comparisonEmptyCheck(order,'baikje',result);
      const check={...comparisonAudits.get(order.id),kind:'pack_unavailable',reason:'해당 규격 없음'};
      comparisonAudits.set(order.id,check);
      return {result,matched:{error:'해당 규격 없음',comparisonCheck:check},term};
    }
    return {result,matched:matchBaekjeRows(result.rows,order),term};
  }
  function baekjeStock(row) {
    const text=textOf(baekjeColumnCell(row,'stock','td.td-inven')).replace(/,/g,'').trim();
    return parseSupplierStock(text);
  }
  function matchBaekjeRows(rows,order) {
    const allItems=rows.map(row=>{const name=textOf(query('.td-prd_name',row)||baekjeColumnCell(row,'name','td.td-prd')),pack=preferredPackSpecification(textOf(baekjeColumnCell(row,'pack','td.td-unit')),name);return {row,code:normalizeInsuranceCode(textOf(baekjeColumnCell(row,'code','td.td-code'))),name,pack,...(order.commonComparison?{rawPack:textOf(baekjeColumnCell(row,'pack','td.td-unit'))}:{}),company:textOf(query('td.td-comp',row)),stock:baekjeStock(row)};}).filter(item=>visible(item.row));
    if(order.commonComparison)return comparisonMatch(allItems,order,'백제약품',{rawRows:rows});
    const code=normalizeInsuranceCode(order.code),safeItems=allItems.filter(item=>Matcher.insuranceCompatible(code,item.code)),codeRows=code?safeItems.filter(item=>item.code===code):[];
    const saved=savedMatchForOrder(safeItems.filter(item=>item.stock!==0&&(code||!item.code)),order);if(saved)return {item:saved,method:'저장된 도매상 매칭'};
    const exactChoice=chooseExactCodeRows(codeRows,order,'백제약품',item=>orderPackMatches(item.pack,order,item.code,item.name)||unitPackCodeMatch(item,order,codeRows.length));
    if(exactChoice?.item)return {item:exactChoice.item,method:'보험코드·규격',outOfStock:!!exactChoice.outOfStock};
    if(exactChoice?.error)return exactChoice;
    if(code)return {error:'보험코드 불일치: 요청 보험코드와 요청 규격이 모두 일치하는 백제약품 행이 없습니다.'};
    if(!String(order.pack||'').trim())return {error:'규격 불일치: 요청 규격이 없습니다.'};
    const requestedNames=[order.name,...(order.aliases||[])].map(externalProductNameBase).filter(Boolean);
    const matchingItems=safeItems.filter(item=>!item.code&&requestedNames.includes(externalProductNameBase(item.name))&&baekjeStrengthMatches(item,order)&&(orderPackMatches(item.pack,order)||baekjeExternalUnitMatch(item,order)));
    const available=matchingItems.filter(item=>item.stock!==0);
    const chosen=uniqueAfterStockFilter(available,'백제약품','일반약 상품명·함량·규격');
    if(chosen?.item)return {...chosen,method:'일반약 상품명·함량·규격 정확 일치'};
    if(matchingItems.length)return {error:'재고0품절: 일치하는 백제약품 일반약 행은 모두 품절입니다.'};
    return {error:'상품명·함량·규격 불일치: 보험코드 없는 일반약의 정확한 일치 행이 없습니다.'};
  }

  function baekjeCartRoots() {
    return [...new Set(baekjeDocuments().flatMap(doc=>{
      const rows=[...doc.querySelectorAll('.td-prd_cart')].map(cell=>cell.closest('tr')).filter(Boolean);
      if(rows.length)return rows;
      return [...doc.querySelectorAll('table')].filter(table=>{
        const headers=directCartHeaders(table).map(textOf).join(' ');
        return /상품명|품목|품명/.test(headers)&&/규격/.test(headers)&&/수량/.test(headers)&&/단\s*가/.test(headers)&&!/보험|재고|주문일자|매출일자/.test(headers);
      });
    }))];
  }
  function baekjeCartState(order) {
    const roots=baekjeCartRoots();
    // Quasar's cart has unnamed quantity inputs and a combined product/pack column.
    return bindCartCatalogIdentity(cartRowsSnapshot(roots,new Set(),'',{splitCombinedPack:true,headersFor:(_table,count)=>count===7?cartHeaderCells(['','품목 및 규격','제약회사','단가','수량','관심','삭제']):[]}),order,'baikje');
  }
  async function waitForBaekjeCart(order,beforeSnapshot,timeoutMs=30000) {
    const deadline=Date.now()+timeoutMs;
    while(Date.now()<deadline){
      const after=baekjeCartState(order);
      if(Matcher.comparison.confirms(beforeSnapshot,after,{...order,selectionVerified:true}))return after;
      // Alerts can precede a cart refresh. Read evidence without clicking again.
      await new Promise(resolve=>setTimeout(resolve,150));
    }
    return false;
  }
  async function runBaekjeQueue(message) {
    const quotes=[];
    for(const order of message.orders||[]){
      try{
        if(await report(message,order,'searching','백제약품 상품 검색 중')===false)continue;
        const searched=order.commonComparison&&String(order.code||'').trim()&&!Matcher.comparison.validCode(order.code)
          ?await searchBaekjeComparison(order):await searchOrderRows(order,term=>searchBaekje(term,order),matchBaekjeRows);
        searchDiagnostics.set(order.id,{supplier:'백제약품',term:searched.term||'미실행',count:Number(searched.result?.rows?.length||0)});
        const results=searched.result,matched=searched.matched;
        if(!results||results.empty||results.rows.length===0){await report(message,order,'manual_review',searchFailureText('백제약품',searched,`검색0건${normalizeInsuranceCode(order.code)?'':' · 앱 보험코드 없음'}`),[]);continue;}
        if(!matched.item){await report(message,order,'manual_review',searchFailureText('백제약품',searched,`${matchingFailureReason(matched)} · ${matched.error||'일치 행 없음'}`),reviewCandidates('baikje',results.rows));continue;}
        if(matched.outOfStock){await report(message,order,'failed',searchFailureText('백제약품',searched,'재고0품절 · 보험코드·규격 일치 행의 재고가 0'),[],0);continue;}
        const stockShortage=!message.quoteOnly&&insufficientStockReason('백제약품',matched.item,order);if(stockShortage){await report(message,order,'failed',searchFailureText('백제약품',searched,`재고부족 · ${stockShortage}`),[],matched.item.stock);continue;}
        if(message.quoteOnly){if(order.commonComparison)captureComparisonQuote(message,order,matched.item,quotes);else if(quoteEligible(matched.item,order)){quotes.push(stockQuote('백제약품',matched.item));}continue;}
        const quantityCell=baekjeColumnCell(matched.item.row,'quantity','td.td-qty');
        const quantity=(quantityCell?query('input',quantityCell):null)||query('td.td-qty input',matched.item.row);
        const addCell=baekjeColumnCell(matched.item.row,'add','td.td-add');
        const addScope=addCell||matched.item.row,addCandidates=[...addScope.querySelectorAll('button,[role="button"],a,span,input[type="button"],input[type="submit"]')];
        const add=addCandidates.find(el=>visible(el)&&!el.disabled&&/담기|장바구니|basket|add/i.test(`${textOf(el)} ${el.getAttribute('aria-label')||''} ${el.title||''} ${el.value||''}`))
          ||addCandidates.find(el=>visible(el)&&!el.disabled)||((addCell&&visible(addCell))?addCell:null);
        if(!quantity||!add||quantity.disabled||add.disabled){await report(message,order,'manual_review','백제약품 장바구니 입력을 사용할 수 없습니다. 화면을 확인하고 수동 처리하세요.');continue;}
        const selectedOrder=selectedCartOrder(order,matched.item);
        Object.assign(order,{aliases:selectedOrder.aliases});
        const cartBefore=baekjeCartState(order);
        const checkpoint=await chrome.runtime.sendMessage({type:'VENDOR_CART_CHECKPOINT',adapter:'baikje',jobId:message.jobId,groupId:message.groupId,itemId:order.id,selection:matched.item&&{name:matched.item.name,code:matched.item.code,pack:matched.item.pack},snapshot:cartBefore});
        if(checkpoint?.ok!==true)throw new Error('백제약품 반영 확인 정보를 저장하지 못해 담기를 중지했습니다.');
        setField(quantity,order.quantity);assertBasketOnlyControl(add,message);add.click();
        const cartAfter=await waitForBaekjeCart(order,cartBefore);
        if(!cartAfter){await report(message,order,'manual_review','백제약품 오른쪽 장바구니에 품목이 추가된 것을 확인하지 못했습니다. 화면을 확인하세요.');continue;}
        await report(message,order,'carted',`백제약품 장바구니 수량 반영 확인 (${matched.method}).`,[],undefined,{before:cartBefore,after:cartAfter,selectionVerified:true});
      }catch(error){const detail=error.message||'백제약품 처리 중 오류';await report(message,order,/로그인 필요|세션/i.test(detail)?'login_required':'manual_review',/로그인 필요|세션/i.test(detail)?detail:`${detail} · 수동 확인 필요`);}
    }
    return quotes;
  }
  function chungoneSearchTable() {
    return query('#goods_form table')||[...document.querySelectorAll('table')].find(table=>{
      const headers=[...table.querySelectorAll('th')].map(textOf).join(' ');
      return /기준가\s*코드|보험\s*코드|EDI/i.test(headers)&&/상품명|품명|약품명/.test(headers);
    });
  }
  function chungoneRows() { return [...(chungoneSearchTable()?.querySelectorAll('tbody tr')||[])].filter(row=>row.querySelectorAll(':scope > td').length>=3); }
  function chungoneSignature() { return chungoneRows().map(row=>(row.innerText||row.textContent||'').trim()).join('\n'); }
  function chungoneRowsMatchOrder(rows,order) {
    const code=normalizeInsuranceCode(order.code);
    const names=orderNameTerms(order);
    return rows.some(row=>{
      const cells=[...row.querySelectorAll('td')],rowCode=(textOf(cells[2]).match(/\d+/g)||[]).join('');
      if(code&&rowCode===code)return true;
      const rowName=nameKey(textOf(cells[1]));
      return names.some(name=>name===rowName||name.includes(rowName)||rowName.includes(name));
    });
  }
  function hasEmptyProductMessage(rows) { return /no\s*data\.?|해당\s*상품이\s*없|검색\s*결과가\s*없|검색된\s*상품이\s*없|조회된\s*상품이\s*없|(?:검색|조회)(?:된)?\s*(?:결과|상품|데이터)(?:가|이)?\s*없/i.test(rows.map(row=>row.innerText||row.textContent||'').join('\n')); }
  function chungoneStock(row) {
    const cell=[...row.querySelectorAll('td')].find(td=>/재고|stock|inven/i.test(String(td.className||'')))||row.querySelector('[data-stock],[class*="stock"],[class*="inven"],[class*="재고"]');
    if(!cell)return null;
    return parseSupplierStock(textOf(cell));
  }
  async function beginChungoneProbe(term) {
    let timer;try{
      const response=await Promise.race([chrome.runtime.sendMessage({type:'ARM_CHUNGONE_SEARCH_PROBE',term}),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),800);})]);
      return response?.ok&&response.token?{token:response.token,started:false,completed:false}:null;
    }finally{clearTimeout(timer);}
  }
  async function searchChungone(name,order,byCode=false) {
    const nameField=query('#s_c11_med_nm'),companyField=query('#s_w11_mk_ven_nm'),codeField=query('#s_w11_med_cd'),button=query('#search_form .search-button');
    if(!nameField||!button||!visible(button)||button.disabled)throw new Error('청원양행 검색 입력칸 또는 검색 버튼을 찾지 못했습니다.');
    const submitted=byCode?String(name).replace(/\D/g,''):cleanChungoneSearchTerm(name),separateCode=byCode&&codeField&&visible(codeField)&&!codeField.disabled;
    if(companyField)setField(companyField,'');
    if(codeField)setField(codeField,separateCode?submitted:'');
    setField(nameField,separateCode?'':submitted);
    const probe=await beginChungoneProbe(submitted);activeChungoneProbe=probe;
    const previous=chungoneSignature(),table=chungoneSearchTable(),root=table?.parentElement||table||document.body,observer=observeMutations(root);
    const started=Date.now(),deadline=started+20000;let last=null,stableSince=0,sawLoading=false;
    try{
      assertRunActive();button.click();
      while(Date.now()<deadline){
        const currentTable=chungoneSearchTable(),signature=chungoneSignature(),raw=chungoneRows().filter(visible),rows=raw.filter(row=>!hasEmptyProductMessage([row])),loading=vendorPageLoading()||!!(probe?.started&&!probe.completed);
        const response=probe?.completed&&probe.status>=200&&probe.status<300;
        if(probe?.completed&&(!response||probe.loginRequired||!probe.hasBody&&(rows.length||!currentTable)))throw new Error(probe.loginRequired?'[청원양행] 로그인이 필요합니다.':'청원양행 읽기 실패 · 검색 응답 오류 또는 빈 화면');
        if(response&&!currentTable)throw new Error('청원양행 읽기 실패 · 검색 표가 없는 빈 화면');
        if(response&&rows.length&&rows.every(row=>!textOf(row.querySelectorAll?.('td')?.[1])))throw new Error('청원양행 읽기 실패 · 로딩 행 텍스트 없음');
        if(loading){sawLoading=true;stableSince=0;}
        else if(signature!==last||!stableSince)stableSince=Date.now();
        const stable=!loading&&stableSince&&Date.now()-stableSince>=500,fresh=response&&rows.length===0||signature!==previous||observer.changed||sawLoading;
        if(stable&&fresh&&currentTable)return {rows,matched:false,empty:rows.length===0};
        last=signature;await sleep(150);
      }
      throw new Error('청원양행 상품조회 결과 로딩 시간이 초과되었습니다. 이전 행을 검색 0건으로 처리하지 않았습니다.');
    }finally{
      observer.disconnect();if(probe)window.postMessage({source:'cloverorder-chungone-search-control',token:probe.token},location.origin);
      if(activeChungoneProbe===probe)activeChungoneProbe=null;
    }
  }
  function cleanChungoneSearchTerm(value) {
    return sanitizeSupplierSearchTerm(value);
  }
  function chungoneSearchTerms(order) {
    const equivalence=Matcher.medicineNames.fallbackQueries(order?.name),code=normalizeInsuranceCode(order?.code);
    if(equivalence.length)return [...new Set([...(code?[code]:[]),...equivalence].map(sanitizeSupplierSearchTerm).filter(Boolean))];
    const staged=orderedSupplierSearchTerms(order),compact=[...staged,...drugNameSearchTerms(order)].map(term=>sanitizeSupplierSearchTerm(term).replace(/\s+/g,''));
    return [...new Set([...(code?[code]:[]),...compact,...staged].filter(term=>term&&(/[\p{L}]/u.test(term)||/^\d{6,}$/.test(term))))];
  }
  function chungoneEquivalentName(item,order,allowOmittedStrength=false) {
    // Only a comparison key: catalogue/order display names remain untouched.
    const form=value=>String(value||'').normalize('NFKC').replace(/캅셀/g,'캡슐');
    const wanted=Matcher.comparison.name(form(order.name),order.pack);
    const actual=Matcher.comparison.name(form(item.name),item.pack);
    if(actual===wanted)return true;
    if(!allowOmittedStrength||Matcher.comparison.strength(wanted))return false;
    const withoutStrength=form(item.name).replace(/\d+(?:\.\d+)?\s*(?:mcg|[µμ]g|ug|mg|kg|g|ml|l|iu|%|meq)(?![a-z])/gi,'');
    return Matcher.comparison.name(withoutStrength,item.pack)===wanted;
  }
  function matchChungoneRows(rows,order) {
    const items=rows.map(row=>{const cells=[...row.querySelectorAll('td')],name=textOf(cells[1]),pack=preferredPackSpecification(textOf(row.querySelector('[class*="unit" i],[class*="spec" i],[class*="pack" i]')),name),codes=chungoneRowInsuranceCodes(row);return {row,company:textOf(cells[0]),name,pack,code:codes[0]||'',codes,stock:chungoneStock(row)};}).filter(item=>visible(item.row));
    const strictAlias=Matcher.medicineNames.hasAlias(order.name);
    if(strictAlias&&!normalizeInsuranceCode(order.code))return {error:'기준가코드 미등록: 동치명 보조 검색 결과는 기준가코드 확인 후 선택합니다.'};
    const code=normalizeInsuranceCode(order.code),coded=code?items.filter(item=>item.codes.includes(code)):[];
    const codedPack=coded.filter(item=>orderPackMatches(item.pack,order,code,item.name));
    const equivalent=item=>chungoneEquivalentName(item,order,codedPack.length===1&&codedPack[0].row===item.row);
    const saved=savedMatchForOrder(items.map(item=>({...item,pack:preferredPackSpecification(textOf(item.row.querySelector('[class*="unit" i],[class*="spec" i],[class*="pack" i]')),item.name)})),order);if(saved&&(!strictAlias||equivalent(saved)))return {item:saved,method:'저장된 도매상 매칭',outOfStock:saved.stock===0};
    const conforms=item=>baekjeStrengthMatches(item,order)&&(orderPackMatches(item.pack,order,item.code,item.name)||orderPackMatches(item.name,order,item.code,item.rawPack||item.pack));
    const exact=coded.filter(item=>!strictAlias||equivalent(item));
    if(strictAlias&&coded.length&&!exact.length)return {error:'동치 약품명·함량 불일치: 기준가코드 일치 행의 약품명·함량을 확인해주세요.'};
    const exactChoice=chooseExactCodeRows(exact,order,'청원양행',item=>orderPackMatches(item.pack,order,code,item.name)||unitPackCodeMatch({...item,code},order,exact.length));
    if(exactChoice?.item)return {item:exactChoice.item,method:'보험코드·함량·규격',outOfStock:!!exactChoice.outOfStock,selectionReason:exactChoice.selectionReason};
    if(exactChoice?.error)return exactChoice;
    if(code)return {error:'기준가코드 불일치: 요청 코드와 규격이 모두 일치하는 청원양행 행이 없습니다.'};
    const candidates=items.filter(item=>(!code||!item.codes.length)&&conforms(item)),named=bestNameMatch(candidates,order);
    if(named.item)return {...named,outOfStock:named.item.stock===0};
    if(named.error&&candidates.length>1)console.info('[CloverOrder Match]','청원양행','ambiguous-safe-rows',`상품명·함량·규격 후보 ${candidates.length}행`);
    return named;
  }
  function chungoneRowInsuranceCodes(row) {
    const cells=[...row.querySelectorAll('td')],table=row.closest('table'),headers=[...(table?.querySelectorAll('thead th,thead td,tr:first-child th')||[])],indices=[];
    headers.forEach((header,index)=>{if(/보험|기준가\s*코드|EDI/i.test(textOf(header)))indices.push(index);});
    const values=indices.map(index=>cells[index]).filter(Boolean).map(textOf);
    // Known Chungone layouts put the insurance code in column 3; keep it as a candidate
    // even when the table omits its header row or labels it differently.
    if(cells[2])values.push(textOf(cells[2]));
    for(const cell of cells){const tagged=cell.getAttribute('data-code')||cell.getAttribute('data-insurance-code')||(/code|edi/i.test(String(cell.className||''))?textOf(cell):'');if(tagged)values.push(tagged);}
    return [...new Set(values.map(normalizeInsuranceCode).filter(Boolean))];
  }
  function rightSectionSignature() {
    const section=query('#right-section');return section?`${section.innerText||section.textContent}|${valueOf(query('#order_cnt'))}`:'';
  }
  const cartHeaderCells=labels=>labels.map(text=>({innerText:text,textContent:text}));
  function directCartHeaders(table) {
    return [...(table?.querySelectorAll('thead tr:last-child th,thead tr:last-child td,tr:first-child th,[role="columnheader"]')||[])].filter(cell=>cell.closest('table,[role="grid"]')===table);
  }
  function selectedCartOrder(order,selected) {
    return Matcher.withCartSelection(order,selected);
  }
  function cartRowsSnapshot(roots,excludedTables=new Set(),excludeSelector='',options={}) {
    const rowSelector='tr,[role="row"],li,article,[data-order-row],.order-item,.cart-item';
    const elements=[...new Set(roots.flatMap(root=>[...(root.matches(rowSelector)?[root]:[]),...root.querySelectorAll(rowSelector)]))]
      .filter(row=>(!options.rowFilter||options.rowFilter(row))&&visible(row)&&(!excludeSelector||!row.querySelector(excludeSelector))&&!excludedTables.has(row.closest('table'))&&![...row.querySelectorAll('table')].some(table=>excludedTables.has(table)));
    const entries=elements.map(row=>{
      const cells=[...row.querySelectorAll(':scope > th,:scope > td,:scope > [role="gridcell"]')],inputs=[...row.querySelectorAll('input,select')];
      const table=row.closest('table,[role="grid"]'),ownHeaders=directCartHeaders(table),headers=ownHeaders.length?ownHeaders:(options.headersFor?.(table,cells.length,cells)||[]);
      const cellElement=pattern=>{const index=headers.findIndex(header=>pattern.test(textOf(header)));return index>=0?cells[index]:null;};
      const cellFor=pattern=>textOf(cellElement(pattern));
      const rowText=String(row.innerText||row.textContent||'').replace(/\s+/g,' ').trim();
      const chkItemInput=inputs.find(input=>input.name==='chkItem[]'||input.id==='chkItem');
      const chkParts=chkItemInput?String(valueOf(chkItemInput)).split('|').map(part=>part.trim()):[];
      const chkName=chkParts.length>=5?chkParts[3]:'';
      const chkCode=chkParts.length>=5?chkParts[4]:'';
      const codeInput=inputs.find(input=>/code|edi|기준가/i.test((input.name||'')+' '+(input.id||'')));
      const code=normalizeInsuranceCode(row.getAttribute('data-insurance-code')||cellFor(/보험|기준가|EDI/i)||row.getAttribute('data-code')||valueOf(codeInput)||chkCode||textOf(row.querySelector('[class*="edi" i],[class*="insu" i],.td-code'))||'');
      const quantityInput=inputs.find(input=>input.type!=='hidden'&&visible(input)&&/qty|quantity|수량|order.*cnt/i.test((input.name||'')+' '+(input.id||'')+' '+(input.className||'')))
        ;
      const fallbackInputs=inputs.filter(input=>!['hidden','checkbox','radio','button','submit'].includes(input.type)&&!/code|edi|price|amount/i.test((input.name||'')+' '+(input.id||''))&&/^\d+$/.test(String(valueOf(input)).trim()));
      const quantityCell=cellElement(/수량|주문량|qty/i)||row.querySelector('.td-qty');
      const rawQuantity=valueOf(quantityCell?.querySelector('input:not([type="hidden"]),select'))||valueOf(quantityInput)||textOf(quantityCell)||row.getAttribute('data-quantity')||(fallbackInputs.length===1?valueOf(fallbackInputs[0]):'')||(rowText.match(/(?:수량\s*[:：]?\s*|[×x]\s*)(\d+)/i)||[])[1]||'';
      const quantityMatch=String(rawQuantity).match(/^\s*(\d[\d,]*)\s*(?:개|EA|BOX|박스)?\s*$/i);
      const quantity=quantityMatch?Number(quantityMatch[1].replace(/,/g,'')):0;
      const nameNode=row.querySelector('[data-product-name],.td-prd_cart,.td-prd_name,.product-name,.item-name,.cart-item-name,[class*=prd_name]');
      const cellName=cellFor(/품명|품목|약품|제품명|상품명/i)||nameNode?.getAttribute('data-product-name')||textOf(nameNode)||row.getAttribute('data-product-name')||rowText;
      const rawPack=row.getAttribute('data-pack')||cellFor(/규격|포장|단위/i)||textOf(row.querySelector('[class*="unit" i],[class*="spec" i],[class*="pack" i]'));
      let pack=preferredPackSpecification(rawPack,cellName);
      if(options.splitPenPack&&/\d+\s*pens?(?![a-z])/i.test(rawPack)){
        const tail=String(rawPack).normalize('NFKC').match(/(?:\d+(?:\.\d+)?\s*(?:ml\s*[*×]|(?:iu|ui)\s*\/))?\s*\d+\s*pens?\s*$/i)?.[0];
        if(tail)pack=tail.trim();
      }
      let name=chkName||cellName;
      if(!chkName&&options.splitCombinedPack&&pack&&cellElement(/상품명|품목|품명/i)===cellElement(/규격/i)&&cellElement(/상품명|품목|품명/i)){
        name=String(name).split(/\r?\n/)[0].trim();
        const literal=String(pack).replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/^(\d+(?:\.\d+)?)/,'$1\\s*');
        name=name.replace(new RegExp('(?:\\s*[/·|:]\\s*)?(?:\\s*[([]\\s*)?'+literal+'(?:\\s*[)\\]])?\\s*$','i'),'').trim();
      }
      return {element:row,value:{name,code,pack,rawPack,quantity,text:rowText}};
    }).filter(entry=>entry.value.name&&entry.value.quantity>0);
    const rows=entries.filter(entry=>!entries.some(other=>other!==entry&&entry.element.contains(other.element))).map(entry=>entry.value);
    return {rows,signature:JSON.stringify(rows)};
  }
  function bindCartCatalogIdentity(snapshot,order,adapter) {
    if(!order?.code||!order?.pack)return snapshot;
    const matched=adapter==='baikje'?matchBaekjeRows(baekjeRows(),order):adapter==='geopharm'?matchGeopharmRows(geoListRows(geoFrameDocument(query('#item_list_iframe'))),order):matchChungoneRows(chungoneRows(),order);
    const saved=adapter==='chungone'&&order.cartCatalogSelection;
    const selected=saved&&normalizeInsuranceCode(saved.code)===normalizeInsuranceCode(order.code)&&Matcher.comparison.pack(saved.pack)===Matcher.comparison.pack(order.pack)?saved:matched?.item,verified=selectedCartOrder(order,selected);
    if(verified===order)return snapshot;
    // A code-less cart row may inherit the code only from an exact name+pack
    // match to the currently loaded, independently code-verified catalogue row.
    const rows=snapshot.rows.map(row=>{
      const chungoneSelectedName=adapter==='chungone'&&Matcher.comparison.name(row.name,row.pack)===Matcher.comparison.name(selected.name,selected.pack)&&Matcher.comparison.pack(row.pack)===Matcher.comparison.pack(selected.pack)&&Number(row.quantity)>0;
      return !row.code&&(chungoneSelectedName||Matcher.cartSnapshotHasQuantity({rows:[row]},{...verified,quantity:1,selectionVerified:true}))?{...row,code:normalizeInsuranceCode(selected.code),identitySource:'catalog-code-pack'}:row;
    });
    return {...snapshot,rows,signature:JSON.stringify(rows)};
  }
  function chungoneCartRoots() {
    const roots=[...document.querySelectorAll('input[name^="qty_modify"]')].map(input=>{
      let row=input.closest('tr');
      while(row&&row.querySelectorAll(':scope > td').length!==5)row=row.parentElement?.closest('tr');
      return row;
    }).filter(Boolean);
    for(const table of document.querySelectorAll('table')){
      const headers=directCartHeaders(table).map(textOf).join(' ');
      if(/상품명|품명/.test(headers)&&/수량/.test(headers)&&/단\s*가/.test(headers)&&/삭제/.test(headers)&&!/기준가|보험|EDI/i.test(headers))roots.push(table);
    }
    return [...new Set(roots)];
  }
  function chungoneOrderSnapshot(order) {
    const snapshot=cartRowsSnapshot(chungoneCartRoots(),new Set(),'#order_cnt',{
      splitCombinedPack:true,
      // ASP renders the order heading separately on some accounts. qty_modify is
      // the existing-cart control, never the #order_cnt product-entry control.
      headersFor:(_table,count,cells)=>count===5&&cells[2]?.querySelector('input[name^="qty_modify"]')?cartHeaderCells(['삭제','상품명/규격','수량','단 가','금 액']):[],
      rowFilter:row=>{
        const count=row.querySelectorAll(':scope > td').length,headers=directCartHeaders(row.closest('table'));
        return count===5&&!!row.querySelector('input[name^="qty_modify"]')||count>=4&&count===headers.length&&headers.some(cell=>/삭제/.test(textOf(cell)));
      }
    });
    return bindCartCatalogIdentity(snapshot,order,'chungone');
  }
  function chungoneOrderSnapshotHasAdded(before,after,order) {
    return Matcher.confirmsCartSnapshotAdd(before,after,order);
  }
  async function waitForChungoneOrderCount(previousSignature,wasUpdated,timeoutMs=10000) {
    const started=Date.now(),deadline=started+timeoutMs;
    while(Date.now()<deadline){
      const section=query('#right-section'),quantity=query('#order_cnt');
      const refreshed=wasUpdated()||rightSectionSignature()!==previousSignature;
      if(section&&visible(section)&&quantity&&visible(quantity)&&!quantity.disabled&&refreshed)return quantity;
      await sleep(120);
    }
    throw new Error('청원양행 오른쪽 주문 영역과 #order_cnt를 불러오지 못했습니다.');
  }
  async function runChungoneQueue(message) {
    const quotes=[];
    // 청원양행은 지정된 대기 주문만 처리하며 최저가 비교의 대체 거래처로 쓰지 않는다.
    if(message.quoteOnly)return quotes;
    for(const order of message.orders||[]){
      try{
        if(await report(message,order,'searching','청원양행 상품 검색 중')===false)continue;
        const codeTerm=String(order.code||'').replace(/\D/g,''),searched=await searchOrderRows(order,(term)=>searchChungone(term,order,!!codeTerm&&term===codeTerm),matchChungoneRows,{terms:chungoneSearchTerms(order),exactTerms:true}),result=searched.result,matched=searched.matched;
        searchDiagnostics.set(order.id,{supplier:'청원양행',term:searched.term||'미실행',count:Number(result?.rows?.length||0)});
        const rows=result?.rows||[];
        if(!rows?.length){await report(message,order,'manual_review',searchFailureText('청원양행',searched,result?.stale?'검색결과 갱신 실패(이전 행 제외)':'검색0건'),[]);continue;}
        if(!matched.item){await report(message,order,'manual_review',searchFailureText('청원양행',searched,`${matchingFailureReason(matched)} · ${matched.error||'일치 행 없음'}`),reviewCandidates('chungone',rows));continue;}
        // 청원양행 재고 표시값은 기본적으로 0이므로 수량·재고 검사를 통과 조건으로 삼지 않는다.
        const before=rightSectionSignature(),section=query('#right-section');
        if(!section)throw new Error('청원양행 오른쪽 주문 영역 #right-section을 찾지 못했습니다.');
        let rightUpdated=false;const observer=new MutationObserver(()=>{rightUpdated=true;});
        observer.observe(section,{subtree:true,childList:true,characterData:true,attributes:true});
        let quantity;
        try{assertRunActive(message);matched.item.row.click();quantity=await waitForChungoneOrderCount(before,()=>rightUpdated);}
        finally{observer.disconnect();}
        setField(quantity,order.quantity);
        const selectedOrder=selectedCartOrder(order,matched.item);
        Object.assign(order,{aliases:selectedOrder.aliases});
        const beforeAdd=chungoneOrderSnapshot(order);
        const checkpointReply=await chrome.runtime.sendMessage({type:'CHUNGONE_CART_CHECKPOINT',jobId:message.jobId,groupId:message.groupId,itemId:order.id,selection:{name:matched.item.name,code:matched.item.code,pack:matched.item.pack},order:{id:String(order.id||''),name:String(order.name||''),aliases:Array.isArray(order.aliases)?order.aliases:[],code:String(order.code||''),pack:String(order.pack||''),selectionVerified:true,quantity:Number(order.quantity)||0},snapshot:beforeAdd});
        if(checkpointReply?.ok!==true)throw new Error('청원양행 반영 확인 정보를 저장하지 못해 중복 담기 방지를 위해 중지했습니다.');
        if(beforeAdd.rows.some(row=>Number(row.quantity)>0&&Matcher.comparison.pack(row.pack)===Matcher.comparison.pack(order.pack)&&Matcher.comparison.rowIdentity(row,{...order,selectionVerified:true}))){
          await report(message,order,'manual_review','이미 청원 장바구니에 있음 · 수량 확인/변경 필요');
          continue;
        }
        assertRunActive(message);
        for(const type of ['keydown','keypress','keyup'])quantity.dispatchEvent(new KeyboardEvent(type,{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true,cancelable:true}));
        const afterAdd=await waitForChungoneCartAdded({...order,selectionVerified:true},beforeAdd);
        if(!afterAdd)throw new Error('청원양행 장바구니 반영을 확인하지 못했습니다. 주문은 대기 상태로 유지합니다.');
        await report(message,order,'carted',`청원양행 장바구니에 ${order.quantity}개 반영된 것을 확인했습니다. 주문확정은 실행하지 않았습니다.`,[],undefined,{before:beforeAdd,after:afterAdd,selectionVerified:true});
      }catch(error){await report(message,order,'manual_review',`${error.message||'청원양행 처리 중 오류'} · 수동 확인 필요`);}
    }
    return quotes;
  }
  async function waitForChungoneCartAdded(order,beforeSnapshot,timeoutMs=30000) {
    const deadline=Date.now()+timeoutMs;
    while(Date.now()<deadline){
      const after=chungoneOrderSnapshot(order);
      if(chungoneOrderSnapshotHasAdded(beforeSnapshot,after,order))return after;
      // A success alert can precede the order-list update. Keep reading evidence; never press Enter again.
      await new Promise(resolve=>setTimeout(resolve,150));
    }
    return false;
  }
  function validGeopharmName(name) { const value=String(name||'').trim();return Array.from(value).length>=2&&normalize(value)!=='제약'; }
  function geoFrameDocument(frame) { try{const current=frame?.id?query(`#${frame.id}`)||frame:frame;return current?.contentDocument||null;}catch{return null;} }
  function geoDocumentLoaded(doc) { return !!(doc?.documentElement&&doc.readyState!=='loading'); }
  function geoLoadingHidden(doc) {
    if(!doc)return true;
    const loading=doc.querySelector('.wrap-loading');if(!loading)return true;
    if(loading.classList.contains('display-none'))return true;
    const style=loading.ownerDocument.defaultView.getComputedStyle(loading);
    return style.display==='none'||style.visibility==='hidden'||loading.getClientRects().length===0;
  }
  function geoListRows(doc) { return [...(doc?.querySelectorAll('tr[onclick*="item_detail_view"]')||[])]; }
  function geoListSignature(doc) {
    const rows=geoListRows(doc).map(row=>(row.innerText||row.textContent||'').trim()).join('\n');
    return `${rows}|${rows?'':'no-data:'+(/no\s*data\.?/i.test(doc?.body?.innerText||'')?'yes':'')}`;
  }
  let geoSearchSequence=0;
  async function waitForGeoList(frame,beforeDoc,beforeSignature,didMutate=()=>false,timeoutMs=30000,{probe=null,order=null,beforeRows=[]}={}) {
    const deadline=Date.now()+timeoutMs;let lastSignature=null,stable=0,lastDocument=null;
    while(Date.now()<deadline){
      assertRunActive();
      const doc=geoFrameDocument(frame),signature=geoListSignature(doc),loadingHidden=geoLoadingHidden(document)&&geoLoadingHidden(doc);
      const response=probe?await chrome.runtime.sendMessage({type:'READ_GEO_SEARCH_STATE',token:probe.token}):null;
      const correlated=!probe||response?.ok===true&&response.token===probe.token&&response.completed===true&&response.status>=200&&response.status<300&&response.active===0&&!response.foreignAfter;
      const refreshed=doc!==beforeDoc||signature!==beforeSignature||geoListRows(doc).some(row=>!beforeRows.includes(row));
      stable=correlated&&loadingHidden&&doc===lastDocument&&signature===lastSignature?stable+1:0;
      const rows=geoListRows(doc),hasResults=rows.length>0||/no\s*data\.?|검색.*결과.*없/i.test(doc?.body?.innerText||'');
      if(order)order.geoSearchEvidence={...order.geoSearchEvidence,response:{requestId:response?.requestId||0,completed:response?.completed===true,status:response?.status||0,active:response?.active??null,foreignAfter:response?.foreignAfter===true},documentChanged:doc!==beforeDoc,rowsChanged:signature!==beforeSignature};
      if(geoDocumentLoaded(doc)&&loadingHidden&&hasResults&&correlated&&refreshed&&stable>=3)return {doc,rows};
      lastSignature=signature;lastDocument=doc;await sleep(150);
    }
    throw new Error('지오팜 검색 응답 미확인 · 현재 검색어의 새 응답을 확인하지 못해 이전 행을 제외했습니다. 조회 시간초과');
  }
  function geoDetailSignature(doc) {
    const form=doc?.querySelector('#item_form');
    return form?`${form.innerText||form.textContent}|${form.querySelector('#item_order_count')?.value||''}|${!!form.querySelector('#btn_add_cart')}`:'';
  }
  function geoElementVisible(el) {
    if(!el)return false;
    const style=el.ownerDocument.defaultView.getComputedStyle(el);
    return style.display!=='none'&&style.visibility!=='hidden'&&el.getClientRects().length>0;
  }
  function geoDetailControls(doc) {
    return {form:doc?.querySelector('#item_form'),quantity:doc?.querySelector('#item_form #item_order_count'),add:doc?.querySelector('#btn_add_cart')};
  }
  async function waitForGeoDetail(frame,beforeDoc,beforeSignature,timeoutMs=30000) {
    const deadline=Date.now()+timeoutMs;let lastSignature=null,stable=0,lastDocument=null;
    while(Date.now()<deadline){
      const doc=geoFrameDocument(frame),controls=geoDetailControls(doc),signature=geoDetailSignature(doc);
      stable=signature===lastSignature&&doc===lastDocument?stable+1:0;
      const refreshed=doc!==beforeDoc||signature!==beforeSignature;
      const ready=geoDocumentLoaded(doc)&&geoLoadingHidden(document)&&geoLoadingHidden(doc)&&refreshed&&stable>=3
        &&controls.form&&geoElementVisible(controls.quantity)&&geoElementVisible(controls.add);
      if(ready)return {doc,...controls};
      lastSignature=signature;lastDocument=doc;await sleep(150);
    }
    throw new Error('지오팜 상품 상세 iframe 또는 수량/주문담기 컨트롤을 불러오지 못했습니다.');
  }
  function geoCartRoots(){
    const excluded=[geoFrameDocument(query('#item_list_iframe')),geoFrameDocument(query('#order_item_view_iframe'))];
    const docs=baekjeDocuments().filter(doc=>!excluded.includes(doc));
    const roots=docs.flatMap(doc=>[...doc.querySelectorAll('[id*="cart" i],[class*="cart" i],[id*="basket" i],table')]).filter(root=>{
      if(/cart|basket/i.test(`${root.id||''} ${root.className||''}`))return true;
      const headers=[...root.querySelectorAll('th')].map(textOf).join(' ');
      return /상품명|품명|약품/.test(headers)&&/수량/.test(headers)&&/삭제/.test(headers);
    });
    return roots;
  }
  function geoCartSnapshot(order={}){return bindCartCatalogIdentity(cartRowsSnapshot(geoCartRoots(),new Set(),'',{splitCombinedPack:true}),order,'geopharm');}
  async function waitForGeoCartCompletion(order,before,timeoutMs=30000){
    const deadline=Date.now()+timeoutMs;
    while(Date.now()<deadline){const after=geoCartSnapshot(order);if(Matcher.comparison.confirms(before,after,{...order,selectionVerified:true}))return after;await new Promise(resolve=>setTimeout(resolve,150));}
    return false;
  }
  function matchGeopharmRows(rows,order) {
    const allItems=rows.map(row=>{const cells=[...row.querySelectorAll('td')];const link=cells[2]?.querySelector('a');const name=String(link?.getAttribute('title')||textOf(link)||textOf(cells[2])).trim(),pack=preferredPackSpecification(textOf(cells[3]),name);return {row,company:textOf(cells[1]),name,pack,...(order.commonComparison?{rawPack:textOf(cells[3])}:{}),code:normalizeInsuranceCode(textOf(cells[4])),stock:parseSupplierStock(textOf(cells[5]))};})
      .filter(item=>geoElementVisible(item.row));
    if(order.commonComparison)return matchGeoComparisonRows(allItems,rows,order);
    const saved=savedMatchForOrder(allItems,order);if(saved)return {item:saved,method:'저장된 도매상 매칭',outOfStock:saved.stock===0};
    const code=normalizeInsuranceCode(order.code),safeItems=allItems.filter(item=>Matcher.insuranceCompatible(code,item.code));
    const codeRows=code?safeItems.filter(item=>item.code===code):[];
    const exactChoice=chooseExactCodeRows(codeRows,order,'지오팜',item=>orderPackMatches(item.pack,order,item.code,item.name)||unitPackCodeMatch(item,order,codeRows.length));
    if(exactChoice?.item)return {item:exactChoice.item,method:'EDI(보험코드)·규격',outOfStock:!!exactChoice.outOfStock};
    if(exactChoice?.error)return exactChoice;
    if(code)return {error:'보험코드 불일치: 요청 보험코드와 요청 규격이 모두 일치하는 지오팜 행이 없습니다.'};
    const items=safeItems.filter(item=>baekjeStrengthMatches(item,order)&&(orderPackMatches(item.pack,order,item.code,item.name)||orderPackMatches(item.name,order,item.code,item.rawPack||item.pack)));
    const available=items.filter(item=>item.stock!==0),named=bestNameMatch(available.length?available:items,order);
    if(named.item)return {...named,method:'상품명·함량·규격',outOfStock:named.item.stock===0};
    if(items.length>1)console.info('[CloverOrder Match]','지오팜','ambiguous-safe-rows',`재고 0 제외 후 상품명·함량·규격 후보 ${(available.length?available:items).length}행`);
    if(!items.length)return {error:'규격이 일치하는 지오팜 상품을 찾지 못했습니다.'};
    return named;
  }
  function geoProductCode(row,edi=''){
    const action=String(row?.getAttribute?.('onclick')||''),input=row?.querySelector?.('input.item_code,input[name="item_code"],input[type="radio"]');
    const taggedInput=input?.name==='item_code'||/(?:^|\s)item_code(?:\s|$)/.test(String(input?.className||''));
    const candidates=[{value:row?.getAttribute?.('data-product-code')||row?.getAttribute?.('data-item-code'),explicit:true},{value:action.match(/item_detail_view\s*\(\s*['"]([^'"]+)['"]/i)?.[1],explicit:true},{value:taggedInput?input?.value:'',explicit:false}];
    for(const candidate of candidates){
      const value=String(candidate.value||'').trim();if(!value||value==='on'||/^\d{1,4}$/.test(value))continue;
      // Radio values can be EDI/barcodes. They are not Geo's internal SKU.
      if(edi&&normalizeInsuranceCode(value)===normalizeInsuranceCode(edi)||/^\d{12,14}$/.test(value)||!candidate.explicit&&/^\d{9}$/.test(value))continue;
      return value;
    }
    return '';
  }
  function matchGeoComparisonRows(items,rows,order){
    if(order.catalogPolicy===1){
      const result=Matcher.comparison.select(items,order,{rawCount:rows.length,pricePending:true}),check={...result.check,supplier:'지오팜',orderId:order.id,term:searchDiagnostics.get(order.id)?.term||'',candidateRowCount:result.item?1:0};
      check.attempts=[...(comparisonAudits.get(order.id)?.attempts||[]),{term:check.term,rawRowCount:rows.length,candidates:check.candidates}].slice(-12);
      if(result.item){result.item.sourceProductCode=geoProductCode(result.item.row,result.item.code||order.code);check.status='failed';check.kind='detail_pending';}
      comparisonAudits.set(order.id,check);return {...result,comparisonCheck:check};
    }
    const exact=Matcher.comparison.validCode(order.code)&&items.some(item=>normalizeInsuranceCode(item.code)===normalizeInsuranceCode(order.code));
    if(exact)order.comparisonCodeEmpty=false;
    else if(!(Number(order.insurancePrice)>0))order.comparisonCodeEmpty=true;
    const parsed=items.map(item=>({...item,sourceProductCode:geoProductCode(item.row,item.code||order.code),price:null,orderable:!/품절|주문\s*불가|판매\s*중지|공급\s*중단/.test(textOf(item.row))}));
    const inspected=parsed.map(item=>({item,info:Matcher.comparison.geoInfo(item,order,{provisional:true})}));
    const possible=inspected.filter(({item,info})=>info.matches&&(!exact||normalizeInsuranceCode(item.code)===normalizeInsuranceCode(order.code))),available=possible.filter(({item})=>item.stock!==0&&item.orderable);
    const check={supplier:'지오팜',orderId:order.id,status:'ok',kind:'no_match',term:searchDiagnostics.get(order.id)?.term||'',rawRowCount:rows.length,parsedRowCount:items.length,candidateRowCount:possible.length,
      candidates:inspected.map(({item,info})=>({...Matcher.comparison.summary(item),sourceProductCode:item.sourceProductCode,container:info.container,excludedReason:info.reason||(!item.orderable||item.stock===0?'재고0/주문불가':''),clicked:false,detailUpdated:false})).slice(0,40)};
    check.attempts=[...(comparisonAudits.get(order.id)?.attempts||[]),{term:check.term,rawRowCount:check.rawRowCount,candidates:check.candidates}].slice(-12);
    let error='품명·제형·포장규격 일치 행 없음',item=null;
    if(rows.length&&!items.length){check.status='failed';check.kind='read_failed';error='읽기 실패: 지오팜 상품 행을 파싱하지 못했습니다.';}
    else if(available.length>1){check.status='failed';check.kind='ambiguous';error='후보 확인 필요: 지오팜 동일 규격 후보가 여러 개입니다.';}
    else if(available.length===1){item=available[0].item;check.status='failed';check.kind='detail_pending';error='지오팜 상세 검증 대기';}
    else if(possible.length){check.kind='out_of_stock';error='재고0품절: 동일 규격 후보 재고 없음';}
    else if(inspected.some(({info})=>info.base===info.wanted.base)){check.kind='pack_unavailable';error='해당 규격 없음';}
    check.reason=error;comparisonAudits.set(order.id,check);
    return {item,error:item?undefined:error,method:'지오팜 공통 비교 · 상세 확인 필요',comparisonCheck:check};
  }
  function geoComparisonDetailSnapshot(doc){
    const form=doc?.querySelector?.('#item_form'),scope=form||doc;
    const fields={},nodes={};
    const labels={name:/^(?:제품명|상품명|품명)$/,productCode:/^(?:제품코드|상품코드)$/,pack:/^(?:규격구분|포장규격|규격)$/,price:/^단가$/,stock:/^(?:재고수량|현재고|재고)$/};
    for(const row of scope?.querySelectorAll?.('tr')||[]){
      const cells=[...row.querySelectorAll(':scope > th,:scope > td')];
      for(let index=0;index<cells.length-1;index++){
        const key=Object.keys(labels).find(key=>labels[key].test(textOf(cells[index]).replace(/\s/g,'')));
        if(!key)continue;
        const cell=cells[index+1],input=cell.querySelector?.('input,select,textarea');
        nodes[key]=input||cell;
        fields[key]=String(input?.tagName==='SELECT'?input.selectedOptions?.[0]?.textContent||valueOf(input):input?valueOf(input):textOf(cell)).trim();
      }
    }
    const read=(key,selectors)=>fields[key]||selectors.map(selector=>textOf(scope?.querySelector?.(selector))).find(Boolean)||'';
    const numeric=value=>{const raw=String(value||'').normalize('NFKC').replace(/[,\s₩￦원]/g,'');return /^\d+(?:\.\d+)?$/.test(raw)?Number(raw):null;};
    const rawPack=read('pack',['#item_unit','[name="item_unit"]','[name="item_spec"]']);
    return {name:read('name',['#item_name','[name="item_name"]','[data-product-name]']),productCode:read('productCode',['#item_code','[name="item_code"]']),rawPack,pack:Matcher.comparison.geoDetailPack(rawPack),price:numeric(fields.price),stock:parseSupplierStock(fields.stock),form,priceNode:nodes.price,stockNode:nodes.stock};
  }
  function geoComparisonSelection(item,snapshot,order){
    return {...item,name:order.name,pack:order.pack,rawPack:order.pack,price:snapshot.price,stock:snapshot.stock,
      geo:{sourceName:item.name,sourcePack:item.rawPack||item.pack,company:item.company,sourceProductCode:item.sourceProductCode||'',productCode:snapshot.productCode,detailName:snapshot.name,detailPack:snapshot.pack,rawDetailPack:snapshot.rawPack,detailVerified:true}};
  }
  function recordGeoDetail(order,item,detail){
    const audit=comparisonAudits.get(order.id);if(!audit)return;
    audit.detail={...audit.detail,...detail};
    audit.candidates=(audit.candidates||[]).map(candidate=>candidate.name===item.name&&candidate.pack===item.pack?{...candidate,...detail}:candidate);
  }
  async function waitForGeoComparisonDetail(frame,item,order,before,{didMutate=()=>false,didPriceMutate=()=>false,didStockMutate=()=>false,timeoutMs=30000}={}){
    const deadline=Date.now()+timeoutMs;let stable=0,last='',lastSnapshot=null,lastIdentity=false,lastRefreshed=false,lastPriceFresh=false,lastStockFresh=false;
    const signature=snapshot=>JSON.stringify([snapshot.name,snapshot.productCode,snapshot.pack,snapshot.price,snapshot.stock]);
    while(Date.now()<deadline){
      const doc=geoFrameDocument(frame),snapshot=geoComparisonDetailSnapshot(doc),selection=geoComparisonSelection(item,snapshot,order),key=signature(snapshot),controls=geoDetailControls(doc);
      const identity=Matcher.comparison.geoIdentity(selection,order),refreshed=doc!==before.doc||key!==before.signature||didMutate();
      const replaced=doc!==before.doc||snapshot.form!==before.form;
      const priceFresh=replaced||snapshot.priceNode!==before.priceNode||snapshot.price!==before.price||didPriceMutate(),stockFresh=replaced||snapshot.stockNode!==before.stockNode||snapshot.stock!==before.stock||didStockMutate();
      const ready=geoDocumentLoaded(doc)&&geoLoadingHidden(document)&&geoLoadingHidden(doc)&&identity&&refreshed&&priceFresh&&stockFresh&&Number.isFinite(snapshot.price)&&snapshot.price>0&&Number.isFinite(snapshot.stock);
      stable=ready&&key===last?stable+1:0;last=key;lastSnapshot=snapshot;lastIdentity=identity;lastRefreshed=refreshed;lastPriceFresh=priceFresh;lastStockFresh=stockFresh;
      recordGeoDetail(order,item,{clicked:true,detailUpdated:refreshed,identityMatched:identity,priceFresh,stockFresh,detailName:snapshot.name,detailProductCode:snapshot.productCode,productCodeCompared:!!item.sourceProductCode,detailPack:snapshot.rawPack||snapshot.pack,normalizedDetailPack:snapshot.pack,price:snapshot.price,stock:snapshot.stock});
      if(ready&&stable>=3)return {doc,...controls,snapshot,selection};
      await sleep(150);
    }
    const reason=!lastIdentity||!lastRefreshed?'상세 패널 미갱신 또는 선택 품목·규격·제품코드 불일치':!lastPriceFresh||!lastStockFresh?'선택 품목의 단가·재고 갱신 미확인':!Number.isFinite(lastSnapshot?.price)||lastSnapshot.price<=0?'단가 미확인':'재고수량 미확인';
    const audit=comparisonAudits.get(order.id);if(audit)Object.assign(audit,{status:'failed',kind:'detail_unverified',reason:'지오팜 조회 실패: '+reason});
    recordGeoDetail(order,item,{excludedReason:reason});
    throw new Error('지오팜 조회 실패: '+reason+' · 비교 보류');
  }
  async function readGeoComparisonDetail(item,order,timeoutMs=30000){
    const frame=query('#order_item_view_iframe');if(!frame)throw new Error('지오팜 조회 실패: 상품상세 창 없음 · 비교 보류');
    const doc=geoFrameDocument(frame),snapshot=geoComparisonDetailSnapshot(doc),before={doc,form:snapshot.form,priceNode:snapshot.priceNode,stockNode:snapshot.stockNode,price:snapshot.price,stock:snapshot.stock,signature:JSON.stringify([snapshot.name,snapshot.productCode,snapshot.pack,snapshot.price,snapshot.stock])};
    const observer=observeMutations(snapshot.form||doc?.body),priceObserver=observeMutations(snapshot.priceNode),stockObserver=observeMutations(snapshot.stockNode),target=item.row.querySelector('input[type="radio"]')||item.row.querySelector('input.item_code:not([type="hidden"])')||item.row.querySelector('a')||item.row;
    try{recordGeoDetail(order,item,{clicked:true,detailUpdated:false});target.click();return await waitForGeoComparisonDetail(frame,item,order,before,{didMutate:()=>observer.changed,didPriceMutate:()=>priceObserver.changed,didStockMutate:()=>stockObserver.changed,timeoutMs});}
    finally{observer.disconnect();priceObserver.disconnect();stockObserver.disconnect();}
  }
  function saveGeoComparisonQuote(message,order,item,detail,quotes){
    if(message.comparisonExpired)return;
    const selected={...detail.selection,orderable:item.orderable!==false&&detail.add?.disabled!==true},result=Matcher.comparison.select([selected],order,{rawCount:1}),audit=comparisonAudits.get(order.id);
    const check={...audit,status:result.check.status,kind:result.check.kind,reason:result.error||''};
    if(result.item){const selection={...Matcher.comparison.summary(selected),codeLookupEmpty:order.comparisonCodeEmpty===true};check.selection=selection;quotes.push({supplier:'지오팜',price:selection.price,stockAvailable:selection.stock,selection});}
    saveComparisonCheck(message,order,check);return result;
  }
  async function runGeopharmQueue(message) {
    const quotes=[];
    for(const order of message.orders||[]){
      try{
        if(await report(message,order,'searching','지오팜 상품 검색 중')===false)continue;
        const codeTerm=normalizeInsuranceCode(order.code),searched=await searchOrderRows(order,async term=>{
          await waitForVendorSearchReady('geopharm');
          const listFrame=query('#item_list_iframe'),nameField=query('#item_name'),pharmacyField=query('#pharm_name'),form=query('form[name="f2"]'),submit=query('input.btn_order_small2',form||document);
          if(!nameField||!pharmacyField||!form||!submit||submit.disabled)throw new Error('지오팜 검색 입력칸 또는 검색 버튼을 찾지 못했습니다.');
          setField(pharmacyField,'');
          if(!validGeopharmName(term)&&term!==codeTerm)return null;
          const safeTerm=sanitizeSupplierSearchTerm(term);if(!validGeopharmName(safeTerm)&&safeTerm!==codeTerm)return null;
          // Let the previous request finish before changing this search's input/snapshot.
          let probe=await chrome.runtime.sendMessage({type:'READ_GEO_SEARCH_STATE',beginSearch:true,searchTerm:safeTerm});
          const idleDeadline=Date.now()+10000;
          while(probe?.ok&&probe.active>0&&Date.now()<idleDeadline){assertRunActive(message);await sleep(150);probe=await chrome.runtime.sendMessage({type:'READ_GEO_SEARCH_STATE',token:probe.token});}
          if(probe?.active>0)throw new Error('지오팜 이전 검색 요청 미완료 · 재검색 차단 · 시간초과');
          probe=await chrome.runtime.sendMessage({type:'READ_GEO_SEARCH_STATE',beginSearch:true,searchTerm:safeTerm});
          if(!probe?.ok||!probe.token)throw new Error('지오팜 검색 응답 추적을 준비하지 못했습니다. 새로고침 필요');
          setField(nameField,safeTerm);
          const beforeDoc=geoFrameDocument(listFrame),beforeSignature=geoListSignature(beforeDoc);
          order.geoSearchEvidence={sequence:++geoSearchSequence,term:safeTerm,inputTerm:String(valueOf(nameField)),token:probe.token,beforeSignature};
          const beforeRows=geoListRows(beforeDoc),observer=observeMutations(beforeDoc?.body,{attributes:false});submit.click();let result;try{result=await waitForGeoList(listFrame,beforeDoc,beforeSignature,()=>observer.changed,30000,{probe,order,beforeRows});}finally{observer.disconnect();}
          return result;
        },matchGeopharmRows,{valid:term=>validGeopharmName(term)||term===codeTerm,...(order.commonComparison?{exactTerms:true,terms:[...(Matcher.comparison.validCode(order.code)?[codeTerm]:[]),Matcher.searchStages(order).noDose[0]||Matcher.sanitize(order.name)]}:{})});
        let result=searched.result;const searchTerm=searched.term,matched=searched.matched;
        searchDiagnostics.set(order.id,{supplier:'지오팜',term:searchTerm||'미실행',count:Number(result?.rows?.length||0)});
        if(!result?.rows.length){await report(message,order,'manual_review',searchFailureText('지오팜',searched,`검색0건${normalizeInsuranceCode(order.code)?'':' · 앱 보험코드 없음'}`),[]);continue;}
        if(!matched.item){await report(message,order,'manual_review',searchFailureText('지오팜',searched,`${matchingFailureReason(matched)} · ${matched.error||'일치 행 없음'}`),reviewCandidates('geopharm',result.rows));continue;}
        if(matched.outOfStock){await report(message,order,'failed',searchFailureText('지오팜',searched,'재고0품절 · 보험코드·규격 일치 행의 재고가 0'));continue;}
        const stockShortage=!order.commonComparison&&!message.quoteOnly&&insufficientStockReason('지오팜',matched.item,order);if(stockShortage){await report(message,order,'failed',searchFailureText('지오팜',searched,`재고부족 · ${stockShortage}`),[],matched.item.stock);continue;}
        const detailFrame=query('#order_item_view_iframe');
        if(!detailFrame)throw new Error('#order_item_view_iframe 상품상세 창을 찾지 못했습니다.');
        if(order.commonComparison){
          const detail=await readGeoComparisonDetail(matched.item,order);
          if(message.quoteOnly){saveGeoComparisonQuote(message,order,matched.item,detail,quotes);continue;}
          const verified=Matcher.comparison.select([detail.selection],order,{rawCount:1});
          if(!verified.item)throw new Error('지오팜 재검증 실패: '+verified.error);
          if(!detail.quantity||!detail.add||detail.add.disabled)throw new Error('지오팜 장바구니 입력 컨트롤 확인 필요');
          setField(detail.quantity,order.quantity);const cartBefore=geoCartSnapshot(order);await saveCartBaseline(message,order,'geopharm',cartBefore);assertBasketOnlyControl(detail.add,message);detail.add.click();
          const cartAfter=await waitForGeoCartCompletion(order,cartBefore);if(!cartAfter)throw new Error('지오팜 장바구니 반영 확인 실패: 요청 수량 증가 미확인');
          await report(message,order,'carted','지오팜 검증한 상세 품목·규격의 장바구니 수량 증가 확인',[],undefined,{before:cartBefore,after:cartAfter,selectionVerified:true});continue;
        }
        const beforeDetail=geoFrameDocument(detailFrame),beforeDetailSignature=geoDetailSignature(beforeDetail);
        const clickTarget=matched.item.row.querySelector('input.item_code')||matched.item.row;
        const openDetail=async()=>{clickTarget.click();return await waitForGeoDetail(detailFrame,beforeDetail,beforeDetailSignature);};
        let detail;
        try{detail=await openDetail();}
        catch(error){if(!Matcher.transientSearchFailure(error))throw error;activeDialogCapture=null;await sleep(1500);rearmDialogCapture(order);detail=await openDetail();}
        if(message.quoteOnly){if(quoteEligible(matched.item,order)){const price=extractUnitPrice(detail.form);quotes.push({supplier:'지오팜',price:Number.isFinite(price)&&price>0?price:null,stockAvailable:matched.item.stock});}continue;}
        if(detail.add.disabled)throw new Error('#btn_add_cart가 비활성화되어 있어 주문담기를 진행할 수 없습니다.');
        const selectedOrder=selectedCartOrder(order,matched.item);Object.assign(order,{aliases:selectedOrder.aliases});
        setField(detail.quantity,order.quantity);const cartBefore=geoCartSnapshot(order);await saveCartBaseline(message,order,'geopharm',cartBefore,matched.item);assertBasketOnlyControl(detail.add,message);detail.add.click();
        const cartAfter=await waitForGeoCartCompletion(order,cartBefore);if(!cartAfter)throw new Error('지오팜 장바구니 반영 확인 실패: 같은 상품·규격의 요청 수량 증가를 확인하지 못했습니다. 중복 방지를 위해 대기 상태를 유지합니다.');
        await report(message,order,'carted',`지오팜 장바구니 요청 수량 증가 확인 (${matched.method}). 최종 주문하기는 누르지 않았습니다.`,[],undefined,{before:cartBefore,after:cartAfter,selectionVerified:true});
      }catch(error){await report(message,order,'failed',error.message||'지오팜 처리 실패');}
    }
    return quotes;
  }

  function visible(el) {
    if (!el||el.nodeType!==1) return false;
    if(el.closest?.('[hidden],[aria-hidden="true"],[inert]'))return false;
    if(el.checkVisibility&&!el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))return false;
    const style = el.ownerDocument?.defaultView?.getComputedStyle(el)||getComputedStyle(el);
    if(style.display==='none'||style.visibility==='hidden'||style.visibility==='collapse'||style.opacity==='0'||!el.getClientRects().length)return false;
    try{const frame=el.ownerDocument?.defaultView?.frameElement;if(frame&&!visible(frame))return false;}catch{return false;}
    return true;
  }
  function textOf(el) { return String(el?.value || el?.innerText || el?.textContent || '').trim(); }
  function upharmLoginRequired() {
    const path = location.pathname.toLocaleLowerCase('en');
    const pageText = normalize(document.body?.innerText || '');
    if (/login|signin|memberlogin/.test(path)) return true;
    if (/로그인이필요|로그인후이용|로그인후사용|세션이만료|다시로그인/.test(pageText)) return true;
    const password = [...document.querySelectorAll('input[type="password"]')].some(visible);
    return password && /로그인|아이디|비밀번호/.test(document.body?.innerText || '');
  }
  function vendorLoginCheck(adapter) {
    const path=`${location.pathname} ${location.search}`.toLocaleLowerCase('en'),documents=baekjeDocuments(),rawText=documents.map(doc=>String(doc.body?.innerText||'')).join(' ');
    const password=documents.some(doc=>[...doc.querySelectorAll('input[type="password"]')].some(visible));
    const loginUrl=/(?:login|logon|signin|sign-in|memberlogin|auth)/i.test(path);
    const credentialForm=password&&/(?:로그인|아이디|비밀번호|password|user.?id|sign.?in)/i.test(rawText);
    const supplierSpecific=adapter==='upharm-wos'?upharmLoginRequired():adapter==='baikje'?baekjeLoginRequired():false;
    // Baekje's authenticated Vue route can retain login-related copy in the page shell.
    // /dist/comOrd is the protected order screen; treat it as signed in unless a visible password field remains.
    const baekjeAuthenticatedOrderRoute=adapter==='baikje'&&/^\/dist\/comord(?:\/|$)/i.test(location.pathname)&&!password;
    const hasControls=documents.some(doc=>!!doc.body?.querySelector('iframe,input,button,a,table,form,[role="main"],[role="grid"]'));
    const empty=!document.body||(!rawText.trim()&&!hasControls);
    return {loginRequired:!baekjeAuthenticatedOrderRoute&&(loginUrl||credentialForm||supplierSpecific),empty,ready:document.readyState==='complete',url:location.href};
  }
  const loginAssistState={started:false,submitted:false,noticeShown:false,tjpEntryClicked:false};
  const LOCAL_LOGIN_CREDENTIALS_KEY='cloverorder.extension.localCredentials.v1';
  function loginAssistVendorKey() {
    const host=location.hostname.toLocaleLowerCase('en');
    if(host==='www.upharmmall.co.kr'||host.endsWith('.upharmmall.co.kr'))return 'upharm';
    if(host==='tjp.co.kr'||host.endsWith('.tjp.co.kr'))return 'tjp';
    if(host==='ibjp.co.kr'||host.endsWith('.ibjp.co.kr'))return 'baikje';
    if(host==='p.chungone.co.kr')return 'chungone';
    if(host==='orderpharm.geo-pharm.com')return 'geopharm';
    return '';
  }
  function logAutoLogin(status,detail) {
    console.info('[CloverOrder AutoLogin]',location.hostname,String(status),String(detail));
  }
  function loginAttemptKey(kind='submit') {
    const vendor=loginAssistVendorKey(),scope=vendor==='baikje'?'baikje-v2':vendor;
    return `cloverorder.autologin.${kind}.${scope}.${location.pathname}`;
  }
  function hasLoginAttempt(kind='submit') {
    try{return sessionStorage.getItem(loginAttemptKey(kind))==='1';}catch{return false;}
  }
  function markLoginAttempt(kind='submit') {
    try{sessionStorage.setItem(loginAttemptKey(kind),'1');}catch{}
  }
  function fillLoginInput(input,value) {
    const view=input.ownerDocument.defaultView,prototype=view?.HTMLInputElement?.prototype,setter=prototype&&Object.getOwnPropertyDescriptor(prototype,'value')?.set;
    if(setter)setter.call(input,String(value));else input.value=String(value);
    const EventCtor=view?.Event||Event;
    input.dispatchEvent(new EventCtor('input',{bubbles:true}));
    input.dispatchEvent(new EventCtor('change',{bubbles:true}));
  }
  function loginInputHasValue(input) {
    if(String(input?.value||'').trim())return true;
    try{return input.matches(':-webkit-autofill')||input.matches(':-moz-autofill')||input.matches(':autofill');}catch{return false;}
  }
  function loginAssistUrl() { return /(?:login|logon|signin|sign-in|memberlogin|auth|otp|verify)/i.test(`${location.pathname} ${location.search}`); }
  function baekjeLoginButton(root=document) {
    const matches=[...root.querySelectorAll('button')].filter(el=>visible(el)&&!el.disabled&&normalize(textOf(el))===normalize('로그인'));
    return matches.length===1?matches[0]:null;
  }
  function commonLoginContainer(first,second) {
    for(let ancestor=first?.parentElement;ancestor;ancestor=ancestor.parentElement){if(ancestor.contains(second))return ancestor;}
    return document;
  }
  function visiblyPresented(el) {
    if(!el)return false;
    const style=el.ownerDocument.defaultView.getComputedStyle(el),rect=el.getBoundingClientRect();
    return el.offsetParent!==null&&style.visibility!=='hidden'&&style.display!=='none'&&rect.width>0&&rect.height>0;
  }
  function visibleCaptchaControls() {
    const selectors='iframe[src*="recaptcha" i],iframe[src*="hcaptcha" i],iframe[title*="captcha" i],input[name*="captcha" i],input[id*="captcha" i],input[class*="captcha" i],input[type="checkbox"][aria-label*="captcha" i],[role="checkbox"][aria-label*="captcha" i]';
    return [...document.querySelectorAll(selectors)].filter(visiblyPresented);
  }
  function visibleTwoFactorControls() {
    const selectors='input[autocomplete*="one-time-code" i],input[name*="otp" i],input[id*="otp" i],input[name*="verification" i],input[id*="verification" i],iframe[src*="otp" i],iframe[title*="verification" i],[id*="two-factor" i],[class*="two-factor" i],[id*="authenticator" i],[class*="authenticator" i]';
    return [...document.querySelectorAll(selectors)].filter(visiblyPresented);
  }
  function loginAssistForm() {
    const loginUrl=loginAssistUrl(),challengeControls=visibleTwoFactorControls();
    const loginCopy=/(?:로그인|아이디|비밀번호|sign.?in|user.?id|password)/i.test(document.body?.innerText||'');
    if((visibleCaptchaControls().length&&(loginUrl||loginCopy))||challengeControls.length)return {form:challengeControls[0]?.form||challengeControls[0]?.closest('form')||document.querySelector('form')||document.body,identity:null,password:null};
    const passwords=[...document.querySelectorAll('input[type="password"]')].filter(el=>visible(el)&&!el.disabled);
    for(const password of passwords){
      const form=password.form||password.closest('form');
      if(!form){
        if(loginAssistVendorKey()==='baikje'&&loginAssistUrl()){
          const button=baekjeLoginButton();
          if(!button)continue;
          const container=commonLoginContainer(password,button);
          const identity=[...container.querySelectorAll('input[type="text"][placeholder*="아이디"]')].find(el=>visible(el)&&!el.disabled);
          if(identity)return {form:container,identity,password,loginButton:button};
        }
        continue;
      }
      const pageText=normalize(`${document.body?.innerText||''} ${form.innerText||''}`);
      const urlLooksLikeLogin=/(?:login|logon|signin|sign-in|memberlogin|auth)/i.test(`${location.pathname} ${location.search}`);
      if(!urlLooksLikeLogin&&!/(?:로그인|아이디|비밀번호|sign.?in|user.?id|password)/i.test(pageText))continue;
      const identity=[...form.querySelectorAll('input')].find(el=>{
        if(!visible(el)||el.disabled||el===password||['password','hidden','submit','button','checkbox','radio','search'].includes(String(el.type||'').toLowerCase()))return false;
        const hint=`${el.name||''} ${el.id||''} ${el.placeholder||''} ${el.autocomplete||''}`;
        return /(?:user|login|member|customer|account|email|아이디|아이디|username)/i.test(hint)||['text','email'].includes(String(el.type||'text').toLowerCase());
      });
      return {form,identity,password};
    }
    return null;
  }
  function baekjeSpaLoginRoute() {
    return loginAssistVendorKey()==='baikje'&&/^\/dist\/(?:comord|login)\/?$/i.test(location.pathname);
  }
  function baekjeVisibleLogout() {
    return [...document.querySelectorAll('button,a,input[type="button"],input[type="submit"],[onclick]')]
      .some(el=>visible(el)&&/로그아웃|log\s*out/i.test(`${el.innerText||el.textContent||''} ${el.value||''} ${el.getAttribute('aria-label')||''} ${el.title||''}`));
  }
  function waitForBaekjeLoginForm(timeoutMs=15000) {
    return new Promise(resolve=>{
      let finished=false,observer=null;
      const interval=setInterval(check,250);
      const timeout=setTimeout(()=>finish({timeout:true}),timeoutMs);
      function finish(result){
        if(finished)return;
        finished=true;clearInterval(interval);clearTimeout(timeout);observer?.disconnect();resolve(result);
      }
      function check(){
        const form=loginAssistForm();
        if(form){finish({form});return;}
        if(baekjeVisibleLogout()){finish({alreadyLoggedIn:true});}
      }
      const Observer=document.defaultView?.MutationObserver;
      if(Observer&&document.documentElement){
        observer=new Observer(check);
        observer.observe(document.documentElement,{childList:true,subtree:true,attributes:true});
      }
      check();
    });
  }
  function loginAssistChallenge(form) {
    const matched=visibleCaptchaControls().length>0;
    const secondFactor=visibleTwoFactorControls().length>0;
    return matched||secondFactor;
  }
  function isFinalOrderControl(el) {
    const label=String([el?.innerText,el?.textContent,el?.value,el?.getAttribute?.('alt'),el?.getAttribute?.('aria-label'),el?.title,el?.getAttribute?.('name'),el?.id,el?.className].filter(Boolean).join(' ')).replace(/\s+/g,'');
    return /주문(?:하기|전송|등록)|최종주문|발주확정|결제하기/i.test(label);
  }
  function loginSubmitButton(form) {
    const controls=[...form.querySelectorAll('button,input[type="submit"],input[type="image"],input[type="button"],a,[onclick],[role="button"]')].filter(el=>visible(el)&&!el.disabled&&!isFinalOrderControl(el));
    const labeled=controls.filter(el=>{
      const labels=[el.innerText,el.textContent,el.value,el.getAttribute('alt'),el.getAttribute('aria-label'),el.title,el.className,...[...el.querySelectorAll('img,[class*="sign" i],[class*="login" i]')].flatMap(child=>[child.alt,child.title,child.getAttribute('aria-label'),child.className])].filter(Boolean).map(value=>String(value).replace(/\s+/g,'').toLowerCase());
      const handler=String(el.getAttribute('onclick')||'');
      return labels.some(label=>/(?:로그인|login|sign.?in)/i.test(label)||/(?:btn|button)[-_]?login|fa-sign-in|sign.?in/i.test(label))||/(?:login|sign.?in)/i.test(handler);
    });
    if(labeled.length===1)return labeled[0];
    if(labeled.length>1)return null;
    const submitters=controls.filter(el=>el.matches('input[type="submit"],input[type="image"],button[type="submit"]'));
    if(submitters.length===1)return submitters[0];
    if(submitters.length>1)return null;
    const defaultButtons=controls.filter(el=>el.tagName==='BUTTON'&&!el.type);
    if(defaultButtons.length===1)return defaultButtons[0];
    const externalLinks=[...document.querySelectorAll('a[onclick],[role="button"][onclick],[onclick]')].filter(el=>!form.contains(el)&&visible(el)&&!el.disabled&&!isFinalOrderControl(el)&&/(?:로그인|login|sign.?in)/i.test(`${el.innerText||''} ${el.getAttribute('aria-label')||''} ${el.title||''} ${el.getAttribute('onclick')||''}`));
    return externalLinks.length===1?externalLinks[0]:null;
  }
  function geopharmLoginSubmitButton(form) {
    const scoped=loginSubmitButton(form);if(scoped)return scoped;
    const candidates=[...document.querySelectorAll('button,input[type="submit"],input[type="image"],a,a[onclick],[role="button"],[onclick]')].filter(el=>visible(el)&&!el.disabled&&!isFinalOrderControl(el));
    const loginButtons=candidates.filter(el=>{
      const labels=[el.innerText,el.textContent,el.value,el.getAttribute('alt'),el.getAttribute('aria-label'),el.title,...[...el.querySelectorAll('img,i,svg,[class]')].flatMap(child=>[child.getAttribute('aria-label'),child.getAttribute('title'),child.getAttribute('alt'),child.getAttribute('class')])].filter(Boolean).map(value=>String(value).replace(/\s+/g,'').toLowerCase());
      const handler=String(el.getAttribute('onclick')||'');
      return labels.some(label=>/^(?:로그인|login|sign.?in)$/i.test(label)||/(?:btn|button)[-_]?login|fa-sign-in|fa-lock/i.test(label))||/(?:login|sign.?in)/i.test(handler);
    });
    const inside=loginButtons.filter(el=>form.contains(el));
    if(inside.length===1)return inside[0];
    if(inside.length>1)return null;
    return loginButtons.length===1?loginButtons[0]:null;
  }
  function tjpRootEntry() {
    if(loginAssistVendorKey()!=='tjp'||location.pathname!=='/')return {screen:false,button:null};
    const page=normalize(document.body?.innerText||'');
    if(!['태전약품','티제이팜','광주태전','들어가기'].every(name=>page.includes(normalize(name))))return {screen:false,button:null};
    const buttons=[...document.querySelectorAll('button,a,[role="button"],input[type="button"],input[type="submit"]')].filter(el=>visible(el)&&!el.disabled&&normalize(textOf(el)).includes(normalize('들어가기')));
    const matches=[];
    for(const button of buttons){
      let card=button.parentElement;
      for(let depth=0;card&&card!==document.body&&depth<7;depth++,card=card.parentElement){
        const text=normalize(card.innerText||card.textContent||'');
        if(text.includes(normalize('티제이팜'))&&!text.includes(normalize('태전약품'))&&!text.includes(normalize('광주태전'))){matches.push(button);break;}
      }
    }
    return {screen:true,button:matches.length===1?matches[0]:null};
  }
  async function runVendorLoginAssist() {
    if(loginAssistState.started){logAutoLogin('skipped',loginAssistState.submitted||hasLoginAttempt()?'page-already-processed':'login-assist-already-running');return;}
    if(loginAssistState.submitted||hasLoginAttempt()){logAutoLogin('skipped','page-already-processed');return;}
    loginAssistState.started=true;
    try{
    let loginSeen=false,entrySeen=false,baekjeWaited=false,lastReason='login-form-not-found';
    const checkLogin=async()=>{
      const tjpEntry=tjpRootEntry();
      if(tjpEntry.screen){
        entrySeen=true;
        if(tjpEntry.button&&!loginAssistState.tjpEntryClicked&&!hasLoginAttempt('tjp-entry')){loginAssistState.tjpEntryClicked=true;markLoginAttempt('tjp-entry');tjpEntry.button.click();return {status:'portal-clicked-tjp',detail:'tjp-card-enter'};}
        if(loginAssistState.tjpEntryClicked)return {status:'retry',detail:'tjp-card-transition-pending'};
        if(hasLoginAttempt('tjp-entry'))return {status:'skipped',detail:'tjp-entry-already-attempted'};
        return {status:'retry',detail:'tjp-entry-button-not-found'};
      }
      let detected=loginAssistForm();
      if(!detected&&baekjeSpaLoginRoute()){
        if(baekjeWaited)return {status:'retry',detail:'login-form-not-found'};
        baekjeWaited=true;
        const delayed=await waitForBaekjeLoginForm(15000);
        if(delayed.form)detected=delayed.form;
        else if(delayed.alreadyLoggedIn)return {status:'already-logged-in',detail:'baekje-authenticated-view'};
        else return {status:'retry',detail:'login-form-not-found'};
      }
      if(!detected)return {status:'retry',detail:loginAssistUrl()?'login-form-not-ready':loginAssistVendorKey()==='tjp'&&loginAssistState.tjpEntryClicked&&location.pathname==='/'?'tjp-login-transition-pending':'no-password-field'};
      loginSeen=true;
      const {form,identity,password}=detected;
      if(loginAssistChallenge(form))return {status:'skipped',detail:visibleCaptchaControls().length?'visible-captcha':'visible-two-factor'};
      if(!identity||!password)return {status:'retry',detail:'login-inputs-not-ready'};
      let saved=null,storageReadFailed=false;
      try{const data=await chrome.storage.local.get(LOCAL_LOGIN_CREDENTIALS_KEY);saved=data[LOCAL_LOGIN_CREDENTIALS_KEY]?.[loginAssistVendorKey()]||null;}catch{storageReadFailed=true;}
      const hasStoredPair=typeof saved?.id==='string'&&!!saved.id.trim()&&typeof saved?.password==='string'&&!!saved.password;
      if(hasStoredPair){fillLoginInput(identity,saved.id);fillLoginInput(password,saved.password);}
      if(!loginInputHasValue(identity)||!loginInputHasValue(password))return {status:'retry',detail:storageReadFailed?'local-storage-unavailable':hasStoredPair?'stored-credentials-not-applied':'no-creds'};
      if(loginAssistChallenge(form))return {status:'skipped',detail:visibleCaptchaControls().length?'visible-captcha':'visible-two-factor'};
      if(loginAssistState.submitted||hasLoginAttempt())return {status:'skipped',detail:'submit-already-attempted'};
      const button=detected.loginButton||(loginAssistVendorKey()==='geopharm'?geopharmLoginSubmitButton(form):loginAssistVendorKey()==='baikje'?(baekjeLoginButton(form)||loginSubmitButton(form)):loginSubmitButton(form));
      if(button){loginAssistState.submitted=true;markLoginAttempt();button.click();return {status:'login-clicked',detail:hasStoredPair?'stored-credentials':'browser-autofill'};}
      if([...form.querySelectorAll('button,input[type="submit"],input[type="image"]')].some(isFinalOrderControl))return {status:'skipped',detail:'final-order-control-protected'};
      loginAssistState.submitted=true;
      markLoginAttempt();
      if(typeof form.requestSubmit==='function'){
        try{form.requestSubmit();return {status:'form-submitted',detail:`button-not-found; ${hasStoredPair?'stored-credentials':'browser-autofill'}; requestSubmit`};}catch{}
      }
      if(typeof form.submit==='function'){
        try{form.submit();return {status:'form-submitted',detail:`button-not-found; ${hasStoredPair?'stored-credentials':'browser-autofill'}; form.submit`};}catch{}
      }
      const view=password.ownerDocument.defaultView,KeyboardCtor=view?.KeyboardEvent||KeyboardEvent;
      password.dispatchEvent(new KeyboardCtor('keydown',{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true,cancelable:true}));
      password.dispatchEvent(new KeyboardCtor('keyup',{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true,cancelable:true}));
      return {status:'form-submitted',detail:`button-not-found; ${hasStoredPair?'stored-credentials':'browser-autofill'}; Enter`};
    };
    for(const [attempt,delay] of [0,500,1000,1500].entries()){
      if(delay)await sleep(delay);
      const result=await checkLogin();
      if(result.status==='already-logged-in'){
        logAutoLogin('already-logged-in',result.detail);return;
      }
      lastReason=result.detail||lastReason;
      if(result.status==='portal-clicked-tjp'){
        entrySeen=true;logAutoLogin(result.status,result.detail);continue;
      }
      if(result.status==='login-clicked'||result.status==='form-submitted'){
        loginSeen=true;loginAssistState.submitted=true;logAutoLogin(result.status,result.detail);return;
      }
      if(result.status==='skipped'){
        loginSeen=true;logAutoLogin(result.status,result.detail);
        try{chrome.runtime.sendMessage({type:'VENDOR_LOGIN_ASSIST_REQUIRED'}).catch(()=>{});}catch{}
        return;
      }
      if(result.status==='retry'&&result.detail==='login-form-not-found'){
        logAutoLogin('skipped','login-form-not-found');return;
      }
      if(result.status==='retry'){
        if(!['login-form-not-ready','login-form-not-found','tjp-login-transition-pending','tjp-card-transition-pending','tjp-entry-button-not-found','no-password-field'].includes(result.detail))loginSeen=true;
        logAutoLogin('retry',`check-${attempt+1}; ${result.detail}`);
      }
    }
    if(loginSeen){
      const status=/no-creds|stored-credentials-not-applied|local-storage-unavailable/.test(lastReason)?'no-creds':/button-not-found|submit-control/.test(lastReason)?'button-not-found':'skipped';
      logAutoLogin(status,lastReason);
      try{chrome.runtime.sendMessage({type:'VENDOR_LOGIN_ASSIST_REQUIRED'}).catch(()=>{});}catch{}
    }else if(entrySeen)logAutoLogin('skipped',lastReason);
    else if(lastReason==='login-form-not-found')logAutoLogin('skipped','login-form-not-found');
    else if(loginAssistUrl()){
      const hasPassword=[...document.querySelectorAll('input[type="password"]')].some(el=>visible(el));
      logAutoLogin(hasPassword?'skipped':'already-logged-in',hasPassword?'login-form-not-found':'password-field-absent');
    }else logAutoLogin('already-logged-in','no-password-field');
    }finally{loginAssistState.started=false;}
  }
  function showVendorLoginNotice(vendor) {
    if(loginAssistState.noticeShown)return;
    loginAssistState.noticeShown=true;
    const notice=document.createElement('div');
    notice.textContent=`${String(vendor||'거래처')} 로그인이 필요합니다.`;
    Object.assign(notice.style,{position:'fixed',zIndex:'2147483647',top:'12px',left:'50%',transform:'translateX(-50%)',padding:'12px 18px',borderRadius:'9px',background:'#173b2d',color:'#fff',font:'600 14px/1.4 system-ui,sans-serif',boxShadow:'0 3px 14px rgba(0,0,0,.25)'});
    (document.body||document.documentElement).appendChild(notice);
    setTimeout(()=>notice.remove(),8000);
  }
  async function ensureUpharmShindeokActive() {
    if (upharmLoginRequired()) return { ok: false, loginRequired: true, error: '[신덕] 로그인이 필요합니다.' };
    const simpleOrderPage=location.pathname.toLocaleLowerCase('en').includes('/wosn/shop/cust/simpleorder');
    if (query('#list1 tbody')||hasUpharmProductSearch()) return { ok: true };
    if(simpleOrderPage){
      const deadline=Date.now()+15000;
      while(Date.now()<deadline){
        if(upharmLoginRequired())return {ok:false,loginRequired:true,error:'[신덕] 로그인이 필요합니다.'};
        if(query('#list1 tbody')||hasUpharmProductSearch())return {ok:true};
        await sleep(200);
      }
      return {ok:false,error:'유팜몰 간편주문 화면은 열렸지만 상품명/보험코드 검색창이 나타나지 않았습니다.'};
    }
    const selected = [...document.querySelectorAll('#noton .menuinner.active')].some(el => el.dataset.corpid === 'SD');
    if (selected) {
      const deadline = Date.now() + 15000;
      while (Date.now() < deadline) {
        if (upharmLoginRequired()) return { ok: false, loginRequired: true, error: '[신덕] 로그인이 필요합니다.' };
        if (query('#list1 tbody')) return { ok: true };
        await sleep(200);
      }
    }
    return { ok: false, error: '신덕약품 주문 표(#list1 tbody)가 나타나지 않았습니다. W.O.S 신덕약품 화면을 확인한 뒤 다시 실행하세요.' };
  }
  function upharmShindeokMenuItem() {
    return [...document.querySelectorAll('.submenu li[onclick], li[onclick]')].find(el => {
      const handler = String(el.getAttribute('onclick') || '');
      const label = normalize(textOf(el));
      return /RedirectWos\s*\(\s*["']SD["']\s*\)/i.test(handler) || label === normalize('신덕약품');
    }) || null;
  }
  function clickUpharmShindeokMenu(item) {
    if (!item) return false;
    item.addEventListener('click', event => event.stopPropagation(), { capture: true, once: true });
    item.click();
    return true;
  }
  function checkUpharmOrderTable() {
    return { loginRequired: upharmLoginRequired(), tableReady: !!query('#list1 tbody'), searchReady:hasUpharmProductSearch(), simpleOrderPage:location.pathname.toLocaleLowerCase('en').includes('/wosn/shop/cust/simpleorder'), url: location.href };
  }
  function hasUpharmProductSearch() {
    if(query('#itemName'))return true;
    const productInput=textInputs().some(input=>/상품명|보험코드|약품명|product|medicine|medname|itemname|insurance|edi/i.test(`${input.placeholder||''} ${input.name||''} ${input.id||''} ${input.getAttribute('aria-label')||''}`));
    if(productInput)return true;
    const labels=[...document.querySelectorAll('label,th,td,span,strong,b,div')].filter(el=>visible(el)&&/상품명|보험코드|약품명/i.test(String(el.textContent||'')));
    return labels.some(label=>{let parent=label;for(let depth=0;parent&&depth<5;depth++,parent=parent.parentElement)if(textInputs(parent).some(input=>!input.closest('table tbody')))return true;return false;});
  }
  function openUpharmSimpleOrder() {
    if (upharmLoginRequired()) return { ok: false, loginRequired: true, error: '[신덕] 로그인이 필요합니다.' };
    const simpleOrderPage=location.pathname.toLocaleLowerCase('en').includes('/wosn/shop/cust/simpleorder');
    if (simpleOrderPage||query('#list1 tbody')||hasUpharmProductSearch()) return { ok: true, tableReady: !!query('#list1 tbody'), searchReady:hasUpharmProductSearch(), simpleOrderPage };
    if(!/^\/wosn\/shop\/home\/?$/i.test(location.pathname))return {ok:false,error:`신덕약품 메뉴 진입을 건너뛰었습니다. 현재 W.O.S 홈이 아닙니다 (${location.pathname||'/'}).`};
    const shindeok = upharmShindeokMenuItem();
    if (shindeok) {
      return { ok: true, clicked: clickUpharmShindeokMenu(shindeok), tableReady: !!query('#list1 tbody') };
    }
    return { ok: true, needsMainWorld: true, tableReady: false };
  }
  function searchControls(root = document) {
    return [...root.querySelectorAll('button,a,input[type="button"],input[type="submit"],[role="button"]')]
      .filter(visible)
      .filter(el => normalize(textOf(el) || el.getAttribute('aria-label') || el.title) === normalize('검색'));
  }
  function textInputs(root = document) {
    return [...root.querySelectorAll('input:not([type]),input[type="text"],input[type="search"]')]
      .filter(el => visible(el) && !el.disabled && !el.readOnly);
  }
  function findUpharmSearchArea() {
    const exactInput = query('#itemName');
    const exactButton = query('#btnSearch');
    if (exactInput || exactButton) {
      return visible(exactInput) && !exactInput.disabled && visible(exactButton) && !exactButton.disabled
        ? { input: exactInput, button: exactButton }
        : null;
    }
    const buttons = searchControls();
    const labels = [...document.querySelectorAll('label,th,td,span,strong,b,div')]
      .filter(el => visible(el) && /^(?:상품명|보험코드|약품명)$/.test(String(el.textContent||'').trim()));
    for (const label of labels) {
      let ancestor = label;
      for (let depth = 0; ancestor && depth < 8; depth++, ancestor = ancestor.parentElement) {
        const button = buttons.find(candidate => ancestor.contains(candidate));
        if (!button) continue;
        const inputs = textInputs(ancestor).filter(input => !input.closest('table tbody'));
        const input=inputs.find(el=>/상품명|보험|약품명|item|product|medicine|insurance|edi/i.test(`${el.id} ${el.name} ${el.placeholder}`))||inputs.find(el=>!/제조|제약|회사|company|maker|manufact/i.test(`${el.id} ${el.name} ${el.placeholder}`));
        if (input) return { input, button };
      }
    }
    for (const button of buttons) {
      let ancestor = button;
      for (let depth = 0; ancestor && depth < 7; depth++, ancestor = ancestor.parentElement) {
        const inputs = textInputs(ancestor).filter(input => !input.closest('table tbody'));
        const input=inputs.find(el=>/상품명|보험|약품명|item|product|medicine|insurance|edi/i.test(`${el.id} ${el.name} ${el.placeholder}`))||inputs.find(el=>!/제조|제약|회사|company|maker|manufact/i.test(`${el.id} ${el.name} ${el.placeholder}`));
        if (input) return { input, button };
      }
    }
    return null;
  }
  function upharmSearchAreaError() {
    const input = query('#itemName'), button = query('#btnSearch');
    if (!input) return '검색창 없음: 검색 입력칸 #itemName을 찾지 못했습니다. 간편주문 화면을 확인하세요.';
    if (!button) return '검색 버튼 없음: 검색 버튼 #btnSearch를 찾지 못했습니다. 간편주문 화면을 확인하세요.';
    return '검색창 없음: 검색 입력칸 또는 검색 버튼이 숨겨져 있거나 비활성 상태입니다. 화면을 확인하세요.';
  }
  function findUpharmTable(order) {
    const tables=[query('#list1'),...document.querySelectorAll('table')].filter((table,index,all)=>table&&all.indexOf(table)===index);
    const infos=tables.filter(table=>visible(table)&&!table.closest('#cartList,[id*=cart i],[class*=cart-list i],[id*=basket i]')).map(table=>{
      const tbody=table.querySelector('tbody');if(!tbody)return null;
      const allRows=[...tbody.querySelectorAll('tr')];
      const rows=allRows.filter(row=>{
        if(!visible(row)||row.hidden||row.matches('.jqgfirstrow,[hidden],[aria-hidden="true"]'))return false;
        const cells=[...row.querySelectorAll(':scope > td')];
        if(cells.length<9)return false;
        const label=normalize(row.innerText||row.textContent);
        if(label.includes(normalize('검색된 상품이 없습니다'))||label.includes(normalize('상품을 조회하십시오')))return false;
        return !!textOf(cells[2]);
      });
      const signature=rows.map(row=>`${row.innerText||row.textContent}|${[...row.querySelectorAll('input')].map(input=>input.value).join(',')}`).join('\n');
      return {table,tbody,allRows,rows,signature};
    }).filter(Boolean);
    if(!infos.length)return null;
    const matched=order?infos.find(info=>info.rows.some(row=>upharmRowMatchesOrder(row,order))):null;
    const primary=infos.find(info=>info.table.id==='list1');
    return primary||matched||infos.find(info=>info.rows.length)||infos[0];
  }
  function tableSignature(info) { return info?.signature ?? null; }
  function upharmRowMatchesOrder(row,order) {
    const cells=[...row.querySelectorAll(':scope > td')];if(cells.length<3)return false;
    const code=normalizeInsuranceCode(textOf(cells[0])),wantedCode=normalizeInsuranceCode(order.code);
    if(wantedCode)return code===wantedCode;
    const name=nameKey(textOf(cells[2])),wantedNames=orderNameTerms(order);
    return wantedNames.some(wanted=>wanted===name||wanted.includes(name)||name.includes(wanted));
  }
  class UpharmSearchChanged extends Error {constructor(message){super(`신덕 검색 응답 순서 오류 · ${message}`);}}
  async function readUpharmProbe(request,beginSearch=false){
    if(!beginSearch&&upharmProbeCache?.searchToken===request.searchToken&&Date.now()-upharmProbeAt<250)return upharmProbeCache;
    let timer;try{
      upharmProbeCache=await new Promise(resolve=>{
        timer=setTimeout(()=>resolve({ok:false}),800);
        Promise.resolve(chrome.runtime.sendMessage({type:'READ_UPHARM_SEARCH_STATE',searchToken:request.searchToken,searchTerm:request.searchTerm,beginSearch})).then(resolve,()=>resolve({ok:false}));
      });
    }finally{clearTimeout(timer);}
    upharmProbeAt=Date.now();return upharmProbeCache;
  }
  function assertUpharmSearchCurrent(request,row=null){
    const current=findUpharmSearchArea();
    if(!current||normalize(valueOf(current.input))!==normalize(request.searchTerm))throw new UpharmSearchChanged('신덕 검색창이 현재 요청과 달라 자동 담기를 중지했습니다.');
    const primary=query('#list1');
    if(row&&(!row.isConnected||primary&&!primary.contains(row)||row.closest('#cartList')))throw new UpharmSearchChanged('신덕 이전 검색 행을 차단했습니다. 현재 요청의 검색 결과를 확인하세요.');
  }
  async function waitForUpharmTable(previousSignature, sameQuery, order, timeoutMs=30000,didMutate=()=>false,request=null) {
    const started=Date.now(),deadline=started+timeoutMs;let lastSignature='',stablePasses=0,sawLoading=false;
    while(Date.now()<deadline){
      if(request)assertUpharmSearchCurrent(request);
      const probe=request?await readUpharmProbe(request):null;
      if(request?.strict&&(probe?.ok!==true||probe.searchToken!==request.searchToken||probe.inputValue!==null&&probe.inputValue!==undefined&&normalize(probe.inputValue)!==normalize(request.searchTerm)))throw new UpharmSearchChanged('신덕 검색 요청 토큰 또는 검색창 응답이 일치하지 않습니다.');
      if(probe?.foreignAfter)throw new UpharmSearchChanged('신덕 이전 검색 응답이 뒤늦게 도착해 자동 담기를 중지했습니다.');
      if(probe?.observed&&probe.completed&&!(probe.status>=200&&probe.status<300))throw new UpharmSearchChanged('신덕 현재 검색 응답 오류로 자동 담기를 중지했습니다.');
      const info=findUpharmTable(order),signature=tableSignature(info);
      const loading=vendorPageLoading(document)||(probe?.observed?!probe.completed:Number(probe?.active)>0);if(loading)sawLoading=true;
      const currentResponse=probe?.observed&&probe.completed;
      const identityReady=!request||currentResponse||!info?.rows.length||info.rows.some(row=>upharmRowMatchesOrder(row,order));
      const refreshed=!loading&&identityReady&&signature!==null&&(currentResponse||signature!==previousSignature||sameQuery&&Date.now()-started>=900||didMutate()||sawLoading);
      stablePasses=refreshed&&signature===lastSignature?stablePasses+1:0;
      if(refreshed&&stablePasses>=2)return {...info,refreshed:true,searchToken:request?.searchToken};
      lastSignature=signature;await sleep(300);
    }
    const finalInfo=findUpharmTable(order);return finalInfo?{...finalInfo,refreshed:false}:null;
  }
  function packEquivalent(actual, requested) {
    const clean = value => String(value || '').normalize('NFKC').toLocaleLowerCase('ko').replace(/[\s\-_,/()[\]]/g, '');
    const primaryPack = value => String(value || '').split(/[\/／]/, 1)[0].trim();
    const packagingPack = value => extractPackSpecifications(value).at(-1)||primaryPack(value);
    const parse = value => {
      const text = clean(value);
      const match = text.match(/^(\d+(?:\.\d+)?)(.*)$/);
      if (!match) return null;
      const suffix = match[2];
      const aliases = {
        '': '', t: 'tablet', 정: 'tablet', 정제: 'tablet', tab: 'tablet', tabs: 'tablet', tablet: 'tablet', tablets: 'tablet',
        tb: 'tablet', t병: 'tablet', 정병: 'tablet', 정제병: 'tablet',
        c: 'capsule', 캡: 'capsule', 캡슐: 'capsule', 캡슐제: 'capsule', cap: 'capsule', caps: 'capsule', capsule: 'capsule', capsules: 'capsule',
        cb: 'capsule', c병: 'capsule', 캡슐병: 'capsule', 캡슐제병: 'capsule', b: 'bottle', 병: 'bottle', btl: 'bottle', btls: 'bottle', bottle: 'bottle', bottles: 'bottle',
        pen: 'pen', pens: 'pen', s: 'syringe', v: 'vial', vial: 'vial', vials: 'vial', a: 'ampoule', amp: 'ampoule', amps: 'ampoule', ampoule: 'ampoule', ampoules: 'ampoule',
        dose:'dose',doses:'dose',회:'dose',mcg:'mcg',mg:'mg',kg:'kg',g:'g',l:'l',ml: 'ml', 관: 'vial', 포: 'pouch', 매: 'sheet', ea: 'each', 개: 'each'
      };
      if (!Object.prototype.hasOwnProperty.call(aliases, suffix)) return null;
      return { count: Number(match[1]), unit: aliases[suffix] };
    };
    const left = parse(packagingPack(actual)), right = parse(packagingPack(requested));
    if (!left || !right || left.count !== right.count) return false;
    return !left.unit || !right.unit || left.unit === right.unit;
  }
  function matchingUpharmRows(info, order) {
    if(order.commonComparison){
      const items=info.rows.map(row=>{const cells=[...row.querySelectorAll(':scope > td')];return {row,code:normalizeInsuranceCode(textOf(cells[0])),company:textOf(cells[1]),name:textOf(cells[2]),pack:textOf(cells[4]),stock:parseSupplierStock(textOf(cells[6]))};});
      const chosen=comparisonMatch(items,order,'신덕',{rawRows:info.rows});
      return {matched:chosen.item?[chosen.item.row]:[],selected:chosen.item?.row||null,manualUnknown:false,zeroStock:[],actualPack:'',comparisonItem:chosen.item,comparisonCheck:chosen.comparisonCheck};
    }
    const codeIndex = 0, nameIndex = 2, packIndex = 4, stockIndex = 6, quantityIndex = 7;
    const validRows=info.rows.filter(row=>row.querySelectorAll(':scope > td').length>=9);
    const expectedCode=normalizeInsuranceCode(order.code),hasCode=/^\d{6,}$/.test(expectedCode),codeRows=hasCode?validRows.filter(row=>normalizeInsuranceCode(textOf(row.querySelectorAll(':scope > td')[codeIndex]))===expectedCode):[];
    const nameTerms=orderNameTerms(order);
    const nameRows=validRows.filter(row=>{const cells=[...row.querySelectorAll(':scope > td')],rowCode=normalizeInsuranceCode(textOf(cells[codeIndex])),rowName=nameKey(textOf(cells[nameIndex]));return (!hasCode||rowCode===expectedCode)&&nameTerms.some(term=>term===rowName||term.includes(rowName)||rowName.includes(term));});
    const nameCandidates=hasCode?(codeRows.length?codeRows:nameRows):nameRows;
    const stockOf=row=>parseSupplierStock(textOf(row.querySelector(':scope > td:nth-child(7)')));
    const manualMapping=order.manualMapping;
    const savedRows=manualMapping?.vendorName&&manualMapping?.vendorPack?validRows.filter(row=>{const cells=[...row.querySelectorAll(':scope > td')],name=textOf(cells[nameIndex]),pack=preferredPackSpecification(textOf(cells[packIndex]),name),code=normalizeInsuranceCode(textOf(cells[codeIndex])),item={name,pack,code},codeExact=hasCode&&code===expectedCode;return (!hasCode||code===expectedCode)&&normalize(name)===normalize(manualMapping.vendorName)&&normalize(pack)===normalize(manualMapping.vendorPack)&&(codeExact||baekjeStrengthMatches(item,order))&&orderPackMatches(pack,order,code,name);}):[];
    const matchesRequestedPack=row=>{
      const cells = [...row.querySelectorAll(':scope > td')];
      const name=textOf(cells[nameIndex]),pack=preferredPackSpecification(textOf(cells[packIndex]),name),item={code:normalizeInsuranceCode(textOf(cells[codeIndex])),name,pack,stock:stockOf(row)},codeExact=hasCode&&item.code===expectedCode;
      if(hasCode&&!codeExact)return false;
      if(codeExact)return orderPackMatches(pack,order,item.code,name)||unitPackCodeMatch(item,order,codeRows.length);
      return baekjeStrengthMatches(item,order)&&(orderPackMatches(pack,order,item.code,name)||orderPackMatches(name,order,item.code,pack));
    };
    const codePackMatches=codeRows.filter(matchesRequestedPack);
    const packMatches=savedRows.length?savedRows:codePackMatches.length?codePackMatches:nameCandidates.filter(matchesRequestedPack);
    const matched=packMatches;
    const zeroStock=matched.filter(row=>stockOf(row)===0);
    const stocked = matched.filter(row => {
      const cells=[...row.querySelectorAll(':scope > td')],quantity=cells[7]?.querySelector('input:not([type=\"hidden\"])'),cart=upharmRowCartButton(row);
      return stockOf(row)!==0&&!row.matches('.disabled,.disable,[disabled],[aria-disabled=\"true\"]')
        && !/disabled|sold.?out|unavailable/i.test(String(row.className || ''))
        && !!quantity&&!quantity.disabled&&!!cart&&!cart.disabled;
    });
    const inStock=stocked;
    const selection=uniqueAfterStockFilter(stocked.map(row=>({row,stock:stockOf(row),name:textOf(row.querySelectorAll(':scope > td')[nameIndex]),pack:textOf(row.querySelectorAll(':scope > td')[packIndex]),code:textOf(row.querySelectorAll(':scope > td')[codeIndex])})),'신덕',hasCode?'동일 보험코드·함량·규격':'상품명·함량·규격');
    const actualPack=nameCandidates.length===1&&!packMatches.length?textOf(nameCandidates[0].querySelectorAll(':scope > td')[packIndex]):'';
    const manualUnknown=savedRows.length===1&&stockOf(savedRows[0])===null;
    return { matched, inStock, zeroStock, stocked, selected:selection?.item?.row||null, manualUnknown, actualPack, nameIndex, packIndex, codeIndex, stockIndex, quantityIndex };
  }
  function assertUpharmRequestedPack(row,order) {
    if(order.commonComparison&&order.catalogPolicy===1){
      const cells=[...row.querySelectorAll(':scope > td')],item={row,code:textOf(cells[0]),company:textOf(cells[1]),name:textOf(cells[2]),pack:textOf(cells[4]),price:comparisonPrice(row),stock:parseSupplierStock(textOf(cells[6])),catalog:order.comparisonSelection?.catalog};
      const verified=Matcher.comparison.select([item],order);if(!verified.item)throw new Error(verified.error);return item.pack;
    }
    const cells=[...row.querySelectorAll(':scope > td')],name=textOf(cells[2]),actualPack=preferredPackSpecification(textOf(cells[4]),name),item={name,pack:actualPack,code:normalizeInsuranceCode(textOf(cells[0]))};
    if(normalizeInsuranceCode(order?.code)&&item.code!==normalizeInsuranceCode(order.code))throw new Error('보험코드 불일치: 선택한 신덕 행을 담지 않았습니다.');
    const requested=String(order?.pack||'').trim(),packMatches=!!requested&&(orderPackMatches(actualPack,order,item.code,name)||unitPackCodeMatch(item,order,1));
    if(!packMatches)throw new Error(`규격 불일치: 요청 ${requested} / 신덕 선택 행 ${actualPack||'규격 없음'} · 잘못된 규격을 담지 않았습니다.`);
    return actualPack;
  }
  function upharmRowCartButton(row) {
    const button = row.querySelector(':scope > td:nth-child(9) button');
    if (!button) return null;
    const cartImage = [...button.querySelectorAll('img')].some(image => /cart\.png/i.test(image.getAttribute('src') || ''));
    return cartImage ? button : null;
  }
  function countCartItems() {
    const value = textOf(query('#totalItemCnt'));
    const number = value.replace(/,/g, '').match(/\d+/);
    return number ? Number(number[0]) : null;
  }
  function cartSignature() {
    const cart = query('#cartList');
    if (!cart) return null;
    const values = [...cart.querySelectorAll('input,select')].map(el => el.value).join('|');
    return `${cart.innerText || cart.textContent}|${values}|${cart.children.length}`;
  }
  function upharmCartRoots(){
    const root=query('#cartList');if(!root)return [];
    const roots=[root];
    for(const frame of root.querySelectorAll('iframe'))try{const doc=frame.contentDocument;if(doc?.body)roots.push(doc.querySelector('#cartList')||doc.body);}catch{}
    return roots;
  }
  function upharmDetachedCartHeaders(table,columnCount,roots,cells){
    if(!table||!roots.some(root=>root===table||root.contains(table)))return [];
    const columns=columnCount===4?[0,1,2,3]:cells.map((cell,index)=>visible(cell)?index:-1).filter(index=>index>=0);
    if(columns.length!==4)return [];
    const tables=[...table.ownerDocument.querySelectorAll('table')],index=tables.indexOf(table);
    // WOS renders its cart heading in the immediately preceding, separate table.
    // Never borrow headings from product search/history or skip a mismatching table.
    const preceding=tables.slice(0,index).reverse().find(candidate=>!candidate.contains(table)&&!table.contains(candidate));
    if(!preceding)return [];
    const headers=[...preceding.querySelectorAll('thead tr:last-child th,thead tr:last-child td,tr:first-child th')].filter(cell=>cell.closest('table')===preceding);
    if(headers.length!==4||!/상품명\s*\/\s*규격/.test(textOf(headers[1]))||!/수량/.test(textOf(headers[2]))||!/판매\s*금액/.test(textOf(headers[3])))return [];
    const aligned=Array(columnCount).fill(null);
    columns.forEach((index,position)=>{aligned[index]=headers[position];});
    return aligned;
  }
  function upharmCartSnapshot(){
    const roots=upharmCartRoots();
    return cartRowsSnapshot(roots,new Set(),'',{splitCombinedPack:true,splitPenPack:true,headersFor:(table,count,cells)=>upharmDetachedCartHeaders(table,count,roots,cells)});
  }
  function observeCartBeforeAdd() {
    const cart = query('#cartList'), count = query('#totalItemCnt');
    let changed = false;
    const observer = new MutationObserver(() => { changed = true; });
    for (const target of [cart, count].filter(Boolean)) observer.observe(target, { subtree: true, childList: true, characterData: true, attributes: true });
    return {observer,snapshot:upharmCartSnapshot(),get changed(){return changed;},count:countCartItems(),signature:cartSignature()};
  }
  async function waitForCartUpdate(before, order, timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs;
    try {
      while (Date.now() < deadline) {
        const after=upharmCartSnapshot();
        if(Matcher.comparison.confirms(before.snapshot,after,{...order,selectionVerified:true}))return after;
        // A normal success alert can arrive before the cart DOM refresh.
        await new Promise(resolve=>setTimeout(resolve,150));
      }
      return false;
    } finally { before.observer.disconnect(); }
  }
  async function upharmReportAll(message, orders, status, text) {
    for (const order of orders) await report(message, order, status, text);
  }
  // Read-only diagnostic: JSON.stringify freezes values and escapes newlines into one console line.
  // Keep raw rows before the parser's visibility/quantity filters so discarded entries remain visible.
  function logUpharmCartRead(snapshot,matchedRows,order){
    try{
      const roots=upharmCartRoots().map(root=>({
        id:root.id||'',rawText:root.innerText??'',rawTextContent:root.textContent??'',
        inputs:[...root.querySelectorAll('input,select')].filter(input=>input.type!=='password'&&!/password|passwd|token|secret|auth|cookie|api.?key/i.test((input.name||'')+' '+(input.id||''))).map(input=>({name:input.name||'',id:input.id||'',type:input.type||'',value:String(valueOf(input)),visible:visible(input),disabled:!!input.disabled})),
        tables:[...root.querySelectorAll('table')].map(table=>({id:table.id||'',headers:[...table.querySelectorAll('thead th,thead td,tr:first-child th')].map(cell=>cell.innerText??cell.textContent??'')})),
        rows:[...root.querySelectorAll('tr,[role="row"],li,article,[data-order-row],.order-item,.cart-item')].map(row=>({
          rawText:row.innerText??'',rawTextContent:row.textContent??'',visible:visible(row),
          cells:[...row.querySelectorAll(':scope > th,:scope > td,:scope > [role="gridcell"]')].map(cell=>cell.innerText??cell.textContent??''),
          inputs:[...row.querySelectorAll('input,select')].filter(input=>input.type!=='password'&&!/password|passwd|token|secret|auth|cookie|api.?key/i.test((input.name||'')+' '+(input.id||''))).map(input=>({name:input.name||'',id:input.id||'',type:input.type||'',value:String(valueOf(input)),visible:visible(input),disabled:!!input.disabled})),
        })),
      }));
      const read={version:listenerVersion,requested:{id:order.id||'',name:order.name||'',code:order.code||'',pack:order.pack||'',quantity:Number(order.quantity)||0},rootFound:roots.length>0,displayedCount:query('#totalItemCnt')?.innerText??'',rawText:roots.map(root=>root.rawText).join('\n'),inputs:roots.flatMap(root=>root.inputs),rawRowCount:roots.reduce((count,root)=>count+root.rows.length,0),parsedRowCount:snapshot.rows.length,identityMatchedRowCount:matchedRows.length,roots,parsedRows:snapshot.rows,identityMatchedRows:matchedRows};
      console.log('[CloverOrder #cartList] '+JSON.stringify(read));
      return read;
    }catch(error){console.warn('[CloverOrder #cartList] diagnostic log failed: '+String(error?.message||error));}
  }
  function logVendorCartRead(adapter,snapshot,order) {
    const roots=adapter==='tjp-darami'?tjpCartRoots():adapter==='baikje'?baekjeCartRoots():adapter==='geopharm'?geoCartRoots():chungoneCartRoots();
    const safeInputs=root=>[...root.querySelectorAll('input,select')].filter(input=>!['password','checkbox','radio','button','submit'].includes(input.type)&&!/password|token|secret|auth|cookie/i.test((input.name||'')+' '+(input.id||''))).slice(0,40).map(input=>({name:String(input.name||''),id:String(input.id||''),type:input.type||'',value:String(valueOf(input)).slice(0,160)}));
    const read={version:listenerVersion,adapter,rootFound:roots.length>0,parsedRowCount:snapshot.rows.length,requested:{name:order.name||'',code:order.code||'',pack:order.pack||'',quantity:order.quantity},roots:roots.slice(0,30).map(root=>({tag:root.tagName,id:root.id||'',rawText:String(root.innerText||root.textContent||'').slice(0,4000),inputs:safeInputs(root)})),parsedRows:snapshot.rows};
    console.log('[CloverOrder cart] '+JSON.stringify(read));
    return read;
  }
  function collectCartDiagnostic(adapter,order){
    if(!['chungone','baikje','upharm-wos','geopharm','tjp-darami'].includes(adapter))return {ok:false,reason:'지원하지 않는 거래처'};
    const code=normalizeInsuranceCode(order.code),names=orderNameTerms(order),matches=text=>!!code&&normalizeInsuranceCode(text).includes(code)||names.some(name=>name.length>=3&&normalize(text).includes(name));
    const docs=['baikje','geopharm'].includes(adapter)?baekjeDocuments():adapter==='upharm-wos'?[...new Set([document,...upharmCartRoots().map(root=>root.ownerDocument)])]:[document],snapshot=adapter==='tjp-darami'?tjpCartSnapshot(order):adapter==='baikje'?baekjeCartState(order):adapter==='upharm-wos'?upharmCartSnapshot():adapter==='geopharm'?geoCartSnapshot(order):chungoneOrderSnapshot(order);
    const rows=snapshot.rows.filter(row=>Matcher.comparison.rowIdentity(row,{...order,selectionVerified:true}));
    const cartRead=adapter==='upharm-wos'?logUpharmCartRead(snapshot,rows,order):logVendorCartRead(adapter,snapshot,order);
    const documents=docs.slice(0,8).map(doc=>{
      let path='';try{const url=new URL(doc.URL);path=url.origin+url.pathname;}catch{}
      const headers=[...doc.querySelectorAll('table')].slice(0,10).map(table=>({id:String(table.id||'').slice(0,80),headers:[...table.querySelectorAll('thead th,tr:first-child th')].slice(0,14).map(cell=>textOf(cell).slice(0,60))}));
      const candidates=[...doc.querySelectorAll('tr,[role="row"],li,article,.cart-item,.order-item')].filter(row=>visible(row)&&matches(row.innerText||row.textContent||'')).filter(row=>!row.querySelector('tr,[role="row"]')).slice(0,8);
      const matchedRows=candidates.map(row=>({tag:row.tagName,id:String(row.id||'').slice(0,80),className:String(row.className||'').slice(0,120),entry:!!row.querySelector('#order_cnt'),cells:[...row.querySelectorAll(':scope > th,:scope > td,:scope > [role="gridcell"]')].slice(0,14).map(cell=>({className:String(cell.className||'').slice(0,80),text:textOf(cell).slice(0,160)})),quantityInputs:[...row.querySelectorAll('input,select')].filter(input=>input.type!=='password'&&!/password|token|secret|auth|cookie/i.test((input.name||'')+' '+(input.id||''))&&/qty|quantity|cnt|count|수량/i.test((input.name||'')+' '+(input.id||'')+' '+(input.className||''))&&/^\d+$/.test(String(valueOf(input)))).slice(0,4).map(input=>({name:String(input.name||'').slice(0,80),id:String(input.id||'').slice(0,80),value:Number(valueOf(input))}))}));
      return {path,headers,matchedRows};
    });
    return {ok:true,snapshot:{rows},documents,documentCount:docs.length,...(cartRead?{cartRead}:{})};
  }
  class UpharmQueueCancelled extends Error {}
  async function requireUpharmProgress(message,order,phase,request=null){
    if(message.quoteOnly)return;
    let reply;try{reply=await chrome.runtime.sendMessage({type:'UPHARM_QUEUE_PROGRESS',jobId:message.jobId,groupId:message.groupId,itemId:order.id,executionId:message.executionId,phase,...(request||{})});}catch(error){throw new UpharmQueueCancelled('신덕 진행 상태 연결 끊김: '+(error?.message||''));}
    if(reply?.ok!==true)throw new UpharmQueueCancelled('신덕 진행 상태 저장을 확인하지 못해 자동 담기를 중지했습니다.');
  }
  async function runUpharmQueue(message) {
    const quotes=[];
    const orders = message.orders || [];
    if (upharmLoginRequired()) {
      await upharmReportAll(message, orders, 'login_required', '[신덕] 로그인이 필요합니다.');
      return;
    }
    if (!location.pathname.toLocaleLowerCase('en').includes('/wosn/shop/cust/simpleorder')&&!hasUpharmProductSearch()&&!query('#list1 tbody')) {
      await upharmReportAll(message, orders, 'manual_review', '유팜몰 간편주문 화면이 아닙니다. 수동 확인 필요');
      return;
    }
    const vendor = await ensureUpharmShindeokActive();
    if (!vendor.ok) {
      await upharmReportAll(message, orders, vendor.loginRequired ? 'login_required' : 'manual_review', vendor.error);
      return;
    }
    const area = findUpharmSearchArea();
    if (!area) {
      await upharmReportAll(message, orders, 'manual_review', upharmSearchAreaError());
      return;
    }
    let previousQuery = '';
    for (let index = 0; index < orders.length; index++) {
      const order = orders[index];
      let cartAttempted=false,activeSearch=null,cartBefore=null;
      try {
        if (upharmLoginRequired()) {
          await upharmReportAll(message, orders.slice(index), 'login_required', '[신덕] 로그인이 필요합니다.');
          break;
        }
        await requireUpharmProgress(message,order,'claim');
        if(await report(message, order, 'searching', `신덕 검색 준비 중 · 요청 규격 ${order.pack||'미지정'}`)===false)continue;
        let info=null,searchTerm='';const triedTerms=[];
        for(const term of upharmSearchTerms(order)){
          const area=findUpharmSearchArea();if(!area)throw new UpharmSearchChanged('신덕 새 검색 입력칸을 찾지 못했습니다.');
          activeSearch={searchToken:`${message.executionId||'quote'}:${order.id}:${++upharmSearchSequence}`,searchSequence:upharmSearchSequence,searchTerm:term,strict:message.upharmSearchProtocol===1};
          Object.assign(order,{searchToken:activeSearch.searchToken,searchSequence:activeSearch.searchSequence,searchTerm:term});
          await requireUpharmProgress(message,order,'search',activeSearch);
          searchTerm=term;triedTerms.push(term);searchDiagnostics.set(order.id,{supplier:'신덕',term,count:0});
          const sameQuery=normalize(valueOf(area.input))===normalize(term)&&previousQuery===normalize(term);
          const before=tableSignature(findUpharmTable(order));
          await readUpharmProbe(activeSearch,true);
          setField(area.input,'');setField(area.input,term);
          const observer=observeMutations(findUpharmTable(order)?.tbody||document.body);let nextInfo;
          try{
            assertUpharmSearchCurrent(activeSearch);
            if(await report(message,order,'searching',`유팜몰 상품 검색 중 · 요청 규격 ${order.pack} · 실제 검색어 ${term}`)===false)throw new UpharmQueueCancelled();
            assertUpharmSearchCurrent(activeSearch);findUpharmSearchArea().button.click();upharmProbeCache=null;
            nextInfo=await waitForUpharmTable(before,sameQuery,order,30000,()=>observer.changed,activeSearch);
          }finally{observer.disconnect();}
          previousQuery=normalize(term);
          if(nextInfo&&!nextInfo.refreshed)throw new UpharmSearchChanged('신덕 현재 검색 응답 확인 시간이 초과되었습니다.');
          if(!nextInfo){info=nextInfo;continue;}
          info=nextInfo;
          if(order.commonComparison&&!info.rows.length){comparisonEmptyCheck(order,'upharm-wos',info);if(Matcher.comparison.validCode(order.code)&&normalizeInsuranceCode(term)===normalizeInsuranceCode(order.code))order.comparisonCodeEmpty=true;}
          searchDiagnostics.set(order.id,{supplier:'신덕',term,count:Number(nextInfo.rows?.length||0)});
          const currentMatch=matchingUpharmRows(nextInfo,order);
          if(currentMatch.matched.length||order.commonComparison&&(currentMatch.comparisonCheck?.status==='failed'||['pack_unavailable','container_options'].includes(currentMatch.comparisonCheck?.kind)))break;
        }
        searchDiagnostics.set(order.id,{supplier:'신덕',term:searchTerm||'미실행',count:Number(info?.rows?.length||0)});
        if (!info) {
          await report(message, order, 'manual_review', '테이블 없음: #list1 tbody 또는 상품 결과 table tbody를 찾지 못했습니다.');
          continue;
        }
        const candidates = matchingUpharmRows(info, order);
        if(triedTerms.length>1)searchTerm=`${triedTerms.join(' → ')} (최종 ${searchTerm})`;
        if(!candidates.matched.length){
          const reason=info.rows.length
            ? `일치 행 없음: ${/^\d{6,}$/.test(normalizeInsuranceCode(order.code))?`보험코드 ${order.code} 또는 `:''}약품명 ${order.name}에 해당하는 상품 행을 찾지 못했습니다.`
            : `일치 행 없음: 검색 결과가 없습니다. 약품명 ${searchTerm}을 확인하세요.`;
          await report(message,order,info.rows.length?'manual_review':'failed',searchFailureText('신덕',{term:searchTerm,result:info},info.rows.length?`보험코드불일치 또는 규격불일치 · ${reason}`:`검색0건 · ${reason}`),info.rows.length?reviewCandidates('upharm-wos',info.rows):[]);
          continue;
        }
        if (!candidates.selected&&!candidates.manualUnknown) {
          const productRows = info.rows;
          const key = /^\d{6,}$/.test(normalizeInsuranceCode(order.code)) ? '보험코드·규격' : '상품명·규격';
          if(candidates.matched.length&&candidates.zeroStock.length===candidates.matched.length){await report(message,order,'failed',searchFailureText('신덕',{term:searchTerm,result:info},'재고0품절 · 보험코드·규격 일치 행의 재고가 0'));continue;}
          const note = candidates.actualPack
            ? packMismatchMessage(candidates.actualPack,order)
            : candidates.matched.length > 0
              ? `${key} 일치 행은 있으나 주문 입력칸 또는 담기 버튼을 사용할 수 없습니다.`
              : productRows.length === 0
                ? `재검색 후에도 결과가 0건입니다. 약품명 ${searchTerm} 및 유팜몰 검색 상태를 확인하세요.`
                : `검색 결과 ${productRows.length}건에서 ${key} 일치 품목을 찾지 못했습니다. 수동 확인 필요`;
          await report(message, order, productRows.length===0?'failed':'manual_review', searchFailureText('신덕',{term:searchTerm,result:info},`${productRows.length?'담기입력불가 · ':'검색0건 · '}${note}`),reviewCandidates('upharm-wos',info.rows));
          continue;
        }
        const row = candidates.manualUnknown?candidates.matched[0]:candidates.selected;
        let selectedPack;
        if(order.commonComparison)selectedPack=message.quoteOnly?comparisonPack(textOf(row.querySelectorAll(':scope > td')[4]),textOf(row.querySelectorAll(':scope > td')[2])):assertUpharmRequestedPack(row,comparisonCartOrder(order));
        else selectedPack=assertUpharmRequestedPack(row,order);
        if(!message.quoteOnly){const cells=[...row.querySelectorAll(':scope > td')],stock=parseSupplierStock(textOf(cells[6])),stockShortage=insufficientStockReason('신덕',{stock},order);if(stockShortage){await report(message,order,'failed',searchFailureText('신덕',{term:searchTerm,result:info},`재고부족 · ${stockShortage}`),[],stock);continue;}}
        if(message.quoteOnly){const cells=[...row.querySelectorAll(':scope > td')],stockText=textOf(row.querySelector(':scope > td:nth-child(7)')).replace(/,/g,'').trim(),item={code:textOf(cells[0]),name:textOf(cells[2]),pack:textOf(cells[4]),stock:/^-?\d+(?:\.\d+)?$/.test(stockText)?Number(stockText):null};if(order.commonComparison)captureComparisonQuote(message,order,{...candidates.comparisonItem,...comparisonItem({...item,row}),...(candidates.comparisonItem?.catalog?{catalog:candidates.comparisonItem.catalog}:{})},quotes);else if(quoteEligible(item,order)){quotes.push(stockQuote('신덕',{...item,row}));}continue;}
        const quantityInput = [...row.querySelectorAll(':scope > td:nth-child(8) input:not([type="hidden"])')].find(visible);
        const cart = upharmRowCartButton(row);
        if (!cart) {
          await report(message, order, 'manual_review', '담기 버튼 없음: 일치 상품 행에서 장바구니 버튼을 찾지 못했습니다.');
          continue;
        }
        if (!quantityInput || quantityInput.disabled) {
          await report(message, order, 'manual_review', '수량 입력칸 없음: 일치 상품 행에서 활성 수량 입력칸을 찾지 못했습니다.');
          continue;
        }
        setField(quantityInput, order.quantity);
        assertUpharmSearchCurrent(activeSearch,row);
        await requireUpharmProgress(message,order,'cart',activeSearch);
        assertUpharmRequestedPack(row,order);assertBasketOnlyControl(cart,message);
        cartBefore=observeCartBeforeAdd();await saveCartBaseline(message,order,'upharm-wos',cartBefore.snapshot);
        assertUpharmSearchCurrent(activeSearch,row);
        try{assertUpharmRequestedPack(row,order);}catch(error){cartBefore.observer.disconnect();throw new UpharmSearchChanged(`담기 직전 검색 행이 바뀌었습니다: ${error.message}`);}
        const liveCart=upharmRowCartButton(row),liveQuantity=[...row.querySelectorAll(':scope > td:nth-child(8) input:not([type="hidden"])')].find(visible);
        if(!liveCart||liveCart.disabled||!liveQuantity||liveQuantity.disabled){cartBefore.observer.disconnect();throw new UpharmSearchChanged('담기 직전 수량 입력칸 또는 버튼이 바뀌었습니다.');}
        setField(liveQuantity,order.quantity);assertUpharmSearchCurrent(activeSearch,row);assertUpharmRequestedPack(row,order);assertBasketOnlyControl(liveCart,message);
        if(!liveCart.isConnected){cartBefore.observer.disconnect();throw new UpharmSearchChanged('담기 버튼이 이전 검색 행에 남아 있습니다.');}
        cartAttempted=true;liveCart.click();
        const added = await waitForCartUpdate(cartBefore,order);
        if (!added) {
          await report(message, order, 'manual_review', '행별 장바구니 버튼을 눌렀지만 #cartList에서 같은 상품·규격의 요청 수량 증가를 확인하지 못했습니다. 장바구니를 확인하세요.');
          return {upharmStoppedFrom:index+1,quotes};
        }
        await report(message, order, 'carted', `장바구니 반영 확인 · 요청 규격 ${order.pack} / 신덕 행 ${selectedPack||'확인 불가'}. 주문하기는 누르지 않았습니다.`,[],undefined,{before:cartBefore.snapshot,after:added,selectionVerified:true});
      } catch (error) {
        cartBefore?.observer.disconnect();
        if(error instanceof UpharmQueueCancelled)return {upharmStoppedFrom:index,quotes};
        const detail=cartAttempted?`신덕 장바구니 담기 후 수량 확인 필요 · ${error.message||'응답 미확인'}`:`${error.message||'유팜몰 처리 중 오류'} · 수동 확인 필요`;
        await report(message,order,'manual_review',detail);
        if(cartAttempted||error instanceof UpharmSearchChanged)return {upharmStoppedFrom:index+1,quotes};
        previousQuery=normalize(order.name);
      }
    }
    return quotes;
  }

  const wholesaleListener=(message, _sender, sendResponse) => {
    let responded=false;
    const reply=value=>{if(responded)return;responded=true;try{sendResponse(value);}catch{}};
    if(message?.type==='PING'){reply({ok:true,version:listenerVersion,upharmClaimProtocol:1,upharmSearchProtocol:1,queueControlProtocol:1,pendingQueueCount:runtime.pending});return;}
    if(message?.type==='RUN_VENDOR_LOGIN_ASSIST'){
      void runVendorLoginAssist().catch(error=>logAutoLogin('skipped',`unexpected-error:${error?.name||'Error'}`));reply({ok:true});return;
    }
    if(message?.type==='SHOW_VENDOR_LOGIN_NOTICE'){try{showVendorLoginNotice(message.vendor);reply({ok:true});}catch(error){reply({ok:false,error:error?.message||'안내 표시 실패'});}return;}
    if(message?.type==='CHECK_VENDOR_LOGIN'){
      if(message.adapter==='baikje'){
        void waitForBaekjePage(18000).then(result=>reply({loginRequired:!!result.loginRequired,empty:!!result.empty,ready:!!result.ready,url:String(result.url||location.href)}),error=>reply({loginRequired:false,empty:true,ready:document.readyState==='complete',error:error?.message||'백제약품 화면 확인 실패'}));return true;
      }
      try{reply(vendorLoginCheck(message.adapter||''));}catch(error){reply({loginRequired:false,empty:true,ready:false,error:error?.message||'거래처 화면 확인 실패'});}return;
    }
    if(message?.type==='GET_CART_DIAGNOSTIC'){try{reply(collectCartDiagnostic(message.adapter,message.order||{}));}catch(error){reply({ok:false,reason:error?.message||'목록 읽기 실패'});}return;}
    if(message?.type==='GET_CHUNGONE_ORDER_SNAPSHOT'){
      try{reply({ok:true,snapshot:chungoneOrderSnapshot()});}catch(error){reply({ok:false,error:error?.message||'청원양행 주문내역 확인 실패'});}return;
    }
    if(message?.type==='OPEN_UPHARM_SIMPLE_ORDER'){
      if(upharmLoginRequired()){reply({ok:false,loginRequired:true,error:'[신덕] 로그인이 필요합니다.'});return;}
      try{reply(openUpharmSimpleOrder());}catch(error){reply({ok:false,error:error?.message||'유팜몰 신덕약품 메뉴 확인 실패'});}return;
    }
    if(message?.type==='CHECK_UPHARM_ORDER_TABLE'){
      try{reply(checkUpharmOrderTable());}catch(error){reply({loginRequired:false,tableReady:false,error:error?.message||'주문 화면 확인 실패'});}return;
    }
    if(message?.type==='STOP_VENDOR_QUEUE'){
      if(typeof message.jobId!=='string'){reply({ok:false});return;}
      cancelledJobs.add(message.jobId);
      if(activeRun?.jobId===message.jobId)activeRun.cancelResolve?.();
      if(activeTjpConfirmScope&&activeRun?.jobId===message.jobId)tjpConfirmControl(activeTjpConfirmScope,'restore');
      reply({ok:true,stopped:true});return;
    }
    if(message?.type!=='RUN_VENDOR_QUEUE')return;
    if(cancelledJobs.has(message.jobId)||activeRun&&cancelledJobs.has(activeRun.jobId)){
      reply({ok:false,error:'이전 작업 중지 정리 중 · 이 거래처 탭 F5 새로고침 필요'});return;
    }
    let replied=false;const respond=message.quoteOnly&&message.orders?.some(order=>order.commonComparison)?value=>{if(replied)return;replied=true;try{reply(value);}catch{console.info('[CloverOrder comparison] 조회 응답 채널 종료');}}:reply;
    const key=JSON.stringify([message.jobId,message.groupId,message.adapter,!!message.quoteOnly,!!message.tjpOverlayRecoveryAttempt,!!message.comparisonReconnect,message.executionId||'',(message.orders||[]).map(order=>[order.id,order.code,order.pack,order.quantity])]);
    let task=runtime.requests.get(key);
    if(!task){
      runtime.pending++;
      task=runtime.queue.catch(()=>{}).then(async()=>{
      assertRunActive(message);
      message.cancelSignal=new Promise(resolve=>{message.cancelResolve=resolve;});activeRun=message;
      const loginCheck=vendorLoginCheck(message.adapter||'');
      if(loginCheck.loginRequired){
        const vendor=String(message.supplier||'거래처').trim();
        await Promise.all((message.orders||[]).map(order=>report(message,order,'login_required',`[${vendor}] 로그인이 필요합니다.`)));
        return {ok:true,quotes:[],diagnostics:message.quoteDiagnostics||[],comparisonChecks:message.comparisonChecks||[]};
      }
      const runner=message.adapter==='upharm-wos'?runUpharmQueue:message.adapter==='tjp-darami'?runTjpQueue:message.adapter==='baikje'?runBaekjeQueue:message.adapter==='chungone'?runChungoneQueue:message.adapter==='geopharm'?runGeopharmQueue:runQueue;
      if(message.orders?.some(order=>order.commonComparison))for(const order of message.orders){order.comparisonAdapter=message.adapter;if(order.commonComparison&&!Matcher.comparison.validCode(order.code))order.comparisonCodeEmpty=true;}
      let timer;
      const result=await (message.quoteOnly&&message.orders?.some(order=>order.commonComparison)?Promise.race([
        runner(message),new Promise(resolve=>{timer=setTimeout(()=>{
          message.comparisonExpired=true;
          for(const order of message.orders){const audit=comparisonAudits.get(order.id)||{};saveComparisonCheck(message,order,{...audit,status:'failed',kind:'query_timeout',reason:message.adapter==='baikje'?'백제약품 로딩 미완료/행 텍스트 없음 · 조회 상한 시간초과':'거래처 조회 상한 시간초과'});}
          resolve([]);
        },message.adapter==='baikje'?55000:85000);})
      ]).finally(()=>clearTimeout(timer)):runner(message));
      if(message.tjpComparisonResetRequired)return {ok:true,tjpComparisonResetRequired:true,quotes:[],diagnostics:message.quoteDiagnostics||[],comparisonChecks:message.comparisonChecks||[]};
      if(Number.isInteger(result?.upharmStoppedFrom))return {ok:true,upharmStoppedFrom:result.upharmStoppedFrom,quotes:result.quotes||[],diagnostics:Array.isArray(message.quoteDiagnostics)?message.quoteDiagnostics:[]};
      if(Number.isInteger(result?.tjpOverlayRecoveryFrom))return {ok:false,error:'TJP_OVERLAY_TIMEOUT_RETRY',tjpOverlayRecoveryFrom:result.tjpOverlayRecoveryFrom};
      if(Number.isInteger(result?.tjpOverlayFailedFrom))return {ok:true,tjpOverlayFailedFrom:result.tjpOverlayFailedFrom,quotes:[],diagnostics:Array.isArray(message.quoteDiagnostics)?message.quoteDiagnostics:[]};
      return {ok:true,quotes:Array.isArray(result)?result:[],diagnostics:Array.isArray(message.quoteDiagnostics)?message.quoteDiagnostics:[],comparisonChecks:message.comparisonChecks||[]};
      });
      task=task.finally(()=>{if(activeRun===message)activeRun=null;});
      runtime.requests.set(key,task);
      runtime.queue=task.catch(()=>{}).finally(()=>{runtime.pending--;});
      // Prune only this settled request. An active/queued request must remain deduplicated.
      const prune=()=>{if(runtime.requests.size>100)runtime.requests.delete(key);};
      void task.then(prune,prune);
    }
    if(message.adapter==='upharm-wos'&&!message.quoteOnly){
      reply({ok:true,accepted:true});
      void task.then(async result=>{
        if(Number.isInteger(result?.upharmStoppedFrom))await chrome.runtime.sendMessage({type:'UPHARM_QUEUE_STOPPED',jobId:message.jobId,groupId:message.groupId,executionId:message.executionId});
      }).catch(async error=>{
        const detail=`신덕 처리 중 오류: ${error?.message||'알 수 없는 오류'} · 상태를 확인하세요.`;
        try{await upharmReportAll(message,message.orders||[],'manual_review',detail);}catch{}
      });return;
    }
    void task.then(respond,error=>{
      console.error('거래처 주문 처리 실패',error);
      respond({ok:false,error:error?.message||'거래처 자동 처리 실패',quotes:[],diagnostics:Array.isArray(message.quoteDiagnostics)?message.quoteDiagnostics:[],comparisonChecks:message.comparisonChecks||[]});
    });
    return true;
  };
  chrome.runtime.onMessage.addListener(wholesaleListener);
  runtime.listener=wholesaleListener;
  globalThis.__cloverOrderWholesaleListener=runtime;
})();
