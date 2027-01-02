const {chromium}=require('playwright');
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=require('node:path').resolve(__dirname,'..');
const core=fs.readFileSync(root+'/matcher-core.js','utf8'),background=fs.readFileSync(root+'/background.js','utf8');
const content=fs.readFileSync(root+'/wholesale-content.js','utf8').replace(/\}\)\(\);\s*$/,'globalThis.api={searchTjpProducts,matchTjpProduct,runTjpQueueNow,searchOrderRows};})();');
(async()=>{const browser=await chromium.launch({headless:true,channel:'chromium',args:['--no-sandbox']});try{
 for(const scenario of ['unattributed-resultset','non-search-residual','stale-overlay','busy-request','hidden-overlay-busy','empty-completed','unknown-state','no-new-response','wrong-pack','null-response','null-text','null-processing','invalid-json','dt-error','code-two-packs','queue-null','otc-code-empty-name','otc-empty-pending-name','client-ajax-empty','client-wrapped-empty','client-ajax-null','unrelated-ajax-empty','null-rendered-empty','null-draw-empty','null-rendered-late','object-rendered-empty','http-error-empty','null-empty-processing-residue','null-rendered-error-event','otc-null-empty-name','null-empty-inflight','null-draw-pending','loading-loop','processing-loop']){
  const page=await browser.newPage();
  const html=`<!doctype html><meta charset="utf-8"><input name="radio_view" value="1" type="radio" checked><div id="search_div_1"><input id="search_name_1" placeholder="상품명/보험코드 입력"><input id="search_name_2" placeholder="제약사명 입력"><button type="button">검색</button></div><div id="overlay_1">조회중</div><table id="table_id_1"><thead><tr><th>제약사</th><th>상품명</th><th>규격</th><th>특성</th><th>보험코드</th><th>단가</th><th>분당재고</th><th>평택재고</th></tr></thead><tbody><tr><td colspan="8" class="dataTables_empty">검색 결과 없음</td></tr></tbody></table><input id="ItemName" value="직전약품"><input id="ItemUnit" value="100T"><input id="ItemPrice" value="99999"><button id="final">최종 주문</button>`;
  await page.route('**/*',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:html}));
  await page.goto('https://www.tjp.co.kr/Order/');
  await page.evaluate(scenario=>{
    const realNow=Date.now.bind(Date),start=realNow(),later=setTimeout.bind(window);Date.now=()=>start+(realNow()-start)*2;window.setTimeout=(fn,delay,...args)=>later(fn,Math.max(1,delay/2),...args);
    window.startedAt=Date.now();window.clickStates=[];window.searchClicks=0;window.finalClicks=0;window.events=[];window.ajaxHandlers={};
    function jq(){return {on:(name,handler)=>{ajaxHandlers[name]=handler;},off:()=>{}};}
    jq.active=0;window.tableState={nTable:document.querySelector('#table_id_1'),bDrawing:false,bInitialised:true,_bInitComplete:true,jqXHR:{readyState:4}};
    jq.fn={on(){},dataTable:{settings:scenario==='unknown-state'?[]:[tableState]}};window.jQuery=jq;
    if(scenario==='busy-request'||scenario==='hidden-overlay-busy'){
      jq.active=1;tableState.jqXHR.readyState=2;
      if(scenario==='hidden-overlay-busy')document.querySelector('#overlay_1').style.display='none';
      setTimeout(()=>{jq.active=0;tableState.jqXHR.readyState=4;},2000);
    }
    if(scenario==='null-draw-empty')document.querySelector('tbody').innerHTML='<tr><td class="dataTables_empty" colspan="8">No data available in table</td></tr>';
    document.querySelector('#search_div_1 button').onclick=()=>{
      clickStates.push({term:search_name_1.value,active:jq.active});searchClicks++;window.clickedAt=Date.now()-startedAt;window.sentQuery=search_name_1.value;window.sentCompany=search_name_2.value;
      if(scenario==='no-new-response')return;
      if(['loading-loop','processing-loop'].includes(scenario)){
        document.querySelector('tbody').innerHTML='<tr><td colspan="8">Loading...</td></tr>';
        if(scenario==='processing-loop')document.querySelector('#table_id_1').insertAdjacentHTML('beforebegin','<div class="dataTables_processing">Loading...</div>');
        tableState.jqXHR={readyState:2};jq.active=1;return;
      }
      if(scenario==='non-search-residual'&&!window.aux){window.aux={readyState:2,status:0};jq.active++;ajaxHandlers['ajaxSend.cloverOrderSearchProbe']?.({},aux,{url:'/api/heartbeat?token=PRIVATE_TOKEN',data:{ping:1}});}
      if(scenario==='unattributed-resultset'&&!window.phantom){window.phantom=true;jq.active++;}
      jq.active++;tableState.jqXHR={readyState:2};if(scenario!=='unattributed-resultset')ajaxHandlers['ajaxSend.cloverOrderSearchProbe']?.({},tableState.jqXHR,{data:scenario==='client-wrapped-empty'?JSON.stringify({keyword:search_name_1.value}):{keyword:scenario==='unrelated-ajax-empty'?'DIFFERENT_QUERY':search_name_1.value}});
      setTimeout(()=>{
        if(!['empty-completed','null-response','null-text','null-processing','invalid-json','dt-error','queue-null','code-two-packs','otc-code-empty-name','otc-empty-pending-name','client-ajax-empty','client-wrapped-empty','client-ajax-null','unrelated-ajax-empty','null-rendered-empty','null-draw-empty','null-rendered-late','object-rendered-empty','http-error-empty','null-empty-processing-residue','null-rendered-error-event','otc-null-empty-name','null-empty-inflight','null-draw-pending'].includes(scenario))document.querySelector('tbody').innerHTML='<tr><td>제약사</td><td>란투스주 솔로스타</td><td>'+(scenario==='wrong-pack'?'10PEN':'5PEN')+'</td><td></td><td>123456789</td><td>10000</td><td>8</td><td>4</td></tr>';
        let json=scenario==='empty-completed'?[]:[{}];
        if(['null-response','null-processing','queue-null'].includes(scenario))json=null;
        if(scenario==='code-two-packs'){
          if(search_name_1.value!=='693902650')json=null;
          else {
            json=[{code:'693902650',pack:'30C'},{code:'693902650',pack:'300C'}];
            document.querySelector('tbody').innerHTML=['30C','300C'].map(pack=>'<tr><td>셀트리온제약</td><td>아셀리온캡슐 100mg</td><td>'+pack+'</td><td></td><td>693902650</td><td>1000</td><td>10</td><td>0</td></tr>').join('');
          }
        }
        if(['client-ajax-empty','unrelated-ajax-empty'].includes(scenario))json=[];
        if(scenario==='client-wrapped-empty')json={d:'[]'};
        if(scenario==='client-ajax-null')json=null;
        if(['otc-code-empty-name','otc-empty-pending-name','otc-null-empty-name'].includes(scenario)){
          json=scenario==='otc-null-empty-name'?null:[];
          document.querySelector('tbody').innerHTML='<tr><td class="dataTables_empty" colspan="8">No data available in table</td></tr>';
          if(search_name_1.value==='후시메드연고'){
            json=[{code:'643600832',pack:'10g'}];
            document.querySelector('tbody').innerHTML='<tr><td>제약사</td><td>후시메드연고</td><td>10g</td><td></td><td>643600832</td><td>950</td><td>8</td><td>4</td></tr>';
          }
        }
        const freshEmpty=()=>{document.querySelector('tbody').innerHTML='<tr><td class="dataTables_empty" colspan="8">No data available in table</td></tr>';ajaxHandlers['draw.dt.cloverOrderSearchProbe']?.({},tableState);};
        if(['null-rendered-empty','null-draw-empty','null-rendered-late','http-error-empty','null-empty-processing-residue','null-rendered-error-event','null-empty-inflight','null-draw-pending'].includes(scenario))json=null;
        if(scenario==='object-rendered-empty')json={};
        if(['null-rendered-empty','object-rendered-empty','http-error-empty','null-empty-processing-residue','null-rendered-error-event','null-empty-inflight','null-draw-pending'].includes(scenario))freshEmpty();
        if(scenario==='null-draw-empty')ajaxHandlers['draw.dt.cloverOrderSearchProbe']?.({},tableState);
        if(scenario==='null-rendered-late')setTimeout(freshEmpty,1200);
        if(scenario==='null-empty-processing-residue')tableState.bDrawing=true;
        if(scenario==='null-rendered-error-event')ajaxHandlers['error.dt.cloverOrderSearchProbe']?.({},tableState,7,'PRIVATE_ERROR');
        jq.active--;tableState.jqXHR.readyState=4;tableState.jqXHR.status=scenario==='http-error-empty'?500:200;
        if(scenario==='null-text')tableState.jqXHR.responseText='null';
        else if(scenario==='invalid-json')tableState.jqXHR.responseText='PRIVATE_INVALID_BODY';
        else tableState.jqXHR.responseJSON=json;
        if(scenario==='null-processing')tableState.bDrawing=true;
        if(scenario==='dt-error')ajaxHandlers['error.dt.cloverOrderSearchProbe']?.({},tableState,7,'PRIVATE_DATATABLE_ERROR');
        if(scenario==='null-draw-pending'){jq.active=1;window.pendingUntil=Date.now()+2000;const pending={readyState:2,status:0};ajaxHandlers['ajaxSend.cloverOrderSearchProbe']?.({},pending,{data:{keyword:search_name_1.value}});setTimeout(()=>{pending.readyState=4;pending.status=200;pending.responseJSON=null;ajaxHandlers['ajaxComplete.cloverOrderSearchProbe']?.({},pending);jq.active=0;},2000);}
        if(scenario==='null-empty-inflight'){jq.active=1;tableState.jqXHR.readyState=2;}
        if(scenario==='otc-empty-pending-name'&&search_name_1.value!=='후시메드연고'){jq.active++;setTimeout(()=>{jq.active--;},2000);}
        if(scenario==='non-search-residual'){json=search_name_1.value.includes('50mg')?null:{items:[],recordsTotal:0};tableState.jqXHR.responseJSON=json;ajaxHandlers['xhr.dt.cloverOrderSearchProbe']?.({},tableState,json,tableState.jqXHR);freshEmpty();}
        if(scenario==='unattributed-resultset'){json=search_name_1.value.includes('50mg')?null:{StatusCode:200,Message:'PRIVATE_MESSAGE',ResultSet:{Table:[]}};tableState.jqXHR.responseJSON=json;freshEmpty();}
        const completed=tableState.jqXHR;if(['client-ajax-empty','client-wrapped-empty','client-ajax-null','unrelated-ajax-empty'].includes(scenario))delete tableState.jqXHR;if(scenario!=='null-empty-inflight')ajaxHandlers['ajaxComplete.cloverOrderSearchProbe']?.({},completed);
        // Deliberately leave #overlay_1 visible: no DOM hiding is allowed as a recovery.
      },1000);
    };
    document.querySelector('#final').onclick=()=>finalClicks++;
  },scenario);
  const context=vm.createContext({
    console,URL,setTimeout,clearTimeout,importScripts(){},CloverOrderMatcher:require(root+'/matcher-core.js'),
    chrome:{tabs:{onUpdated:{addListener(){}}},runtime:{onStartup:{addListener(){}},onMessage:{addListener(){}}},scripting:{
      executeScript:async({world,func,args=[]})=>{assert.equal(world,'MAIN');return [{result:await page.evaluate('('+func.toString()+')('+JSON.stringify(args[0]||{})+')')}];},
    }},
  });
  vm.runInContext(background+'\nglobalThis.getState=readTjpSearchState;',context);
  await page.exposeFunction('readActualProbe',options=>context.getState({tab:{id:7,url:'https://www.tjp.co.kr/Order/'}},options));
  await page.evaluate(()=>{window.chrome={runtime:{getManifest:()=>({version:'0.1.62'}),onMessage:{addListener(){}},sendMessage:async message=>{if(message.type==='READ_TJP_SEARCH_STATE')return readActualProbe(message);events.push(message);return {ok:true};}}};});
  await page.addScriptTag({content:core});await page.addScriptTag({content});
  const result=await page.evaluate(async scenario=>{
    const order={id:'lantus',name:'란투스주 솔로스타',code:'123456789',pack:'5PEN',quantity:1};
    if(['non-search-residual','unattributed-resultset'].includes(scenario)){const results=[];order.commonComparison=true;for(const term of ['123456789','검증정','검증정 50mg']){const found=await api.searchTjpProducts(term,order);results.push(found.rows.length);}return{results,transitions:order.tjpSearchTransitions,searchClicks,finalClicks,jqueryActive:window.jQuery.active};}

    if(['otc-code-empty-name','otc-empty-pending-name','otc-null-empty-name'].includes(scenario)){
      Object.assign(order,{name:'후시메드연고 10g',code:'643600832',pack:'10g',supplier:'티제이팜',lowestPriceCompare:true});
      const searched=await api.searchOrderRows(order,api.searchTjpProducts,api.matchTjpProduct,{maxSearchRetries:0});
      const quotes=await api.runTjpQueueNow({adapter:'tjp-darami',supplier:'티제이팜',jobId:'j',groupId:'g',orders:[order],quoteOnly:true});
      return {matched:searched.matched.item?.pack,term:searched.term,wrongCode:!!api.matchTjpProduct(searched.result.rows,{...order,code:'643600833'}).item,clickStates,wrongPack:!!api.matchTjpProduct(searched.result.rows,{...order,pack:'5g'}).item,quotes,searchClicks,finalClicks};
    }
    if(scenario==='code-two-packs'){
      order.code='693902650';order.name='아셀리온캡슐 100mg';order.pack='30C';
      let fullNameError='';try{await api.searchTjpProducts(order.name,order);}catch(error){fullNameError=error.message;}
      const searched=await api.searchTjpProducts(order.code,order);
      return {fullNameError,rows:searched.rows.length,packs:['30C','300C','100C'].map(pack=>api.matchTjpProduct(searched.rows,{...order,pack}).item?.pack||null),searchClicks,finalClicks};
    }
    if(scenario==='queue-null'){
      const message={adapter:'tjp-darami',supplier:'티제이팜',jobId:'j',groupId:'g',orders:[{...order,supplier:'티제이팜'}]};
      const first=await api.runTjpQueueNow(message);
      const failed=events.filter(event=>event.type==='ITEM_STATUS').at(-1);
      return {quotes:first.length,searchClicks,finalClicks,status:failed.status,error:failed.message,kind:failed.failureKind,stockConfirmed:failed.stockConfirmed};
    }
    if(['loading-loop','processing-loop'].includes(scenario)){
      const message={adapter:'tjp-darami',supplier:'티제이팜',jobId:'j',groupId:'g',orders:[{...order,supplier:'티제이팜'}],quoteOnly:true};
      const first=await api.runTjpQueueNow(message),second=await api.runTjpQueueNow({...message,quoteDiagnostics:[]});
      return {quotes:first.length+second.length,searchClicks,finalClicks,diagnostic:message.quoteDiagnostics[0],panelPrice:document.querySelector('#ItemPrice').value};
    }
    if(scenario==='unknown-state'){
      const recovery=await api.runTjpQueueNow({adapter:'tjp-darami',supplier:'티제이팜',jobId:'j',groupId:'g',orders:[order],tjpOverlayRecoveryAttempt:true});
      return {failedFrom:recovery.tjpOverlayFailedFrom,error:events.filter(event=>event.type==='ITEM_STATUS').at(-1).message,searchClicks,finalClicks};
    }
    let error='',rows=-1,item=null;
    try{const searched=await api.searchTjpProducts(order.code,order);rows=searched.rows.length;const match=api.matchTjpProduct(searched.rows,order);item=match.item?{code:match.item.code,pack:match.item.pack}:null;}
    catch(failure){error=failure.message;}
    return {error,rows,item,searchClicks,finalClicks,finishedAt:Date.now(),pendingUntil:window.pendingUntil||0,sentQuery:window.sentQuery,sentCompany:window.sentCompany,clickedAt:window.clickedAt,overlayVisible:getComputedStyle(document.querySelector('#overlay_1')).display!=='none'};
  },scenario);
  assert.equal(result.finalClicks,0);
  if(scenario==='null-draw-pending')assert.ok(result.finishedAt>=result.pendingUntil,'new empty draw cannot complete while jqueryActive is 1');
  if(scenario==='unattributed-resultset'){assert.deepEqual(result.results,[0,0,0]);assert.equal(result.searchClicks,3);assert.equal(result.transitions.every(t=>t.after.searchSettled&&t.after.unattributedActive===1&&t.after.pendingRequests.length===0),true);assert.equal(result.transitions[0].after.response.kind,'array');assert.equal(result.transitions[0].after.response.shape.ResultSet.arrays[0].rows,0);assert.equal(result.transitions[2].after.response.kind,'null');assert.equal(result.transitions.every(t=>t.before.responseSequence===t.after.responseSequence),true);assert.equal(JSON.stringify(result).includes('PRIVATE'),false);console.log('PASS unattributed-resultset: fresh xhr/draw completes three searches with unchanged response sequence and unknown active1; ResultSet parsed, no sensitive values');await page.close();continue;}
  if(scenario==='non-search-residual'){assert.deepEqual(result.results,[0,0,0]);assert.equal(result.searchClicks,3);assert.equal(result.jqueryActive,1);assert.equal(result.transitions.every(t=>t.after.searchSettled),true);assert.equal(result.transitions[0].after.response.kind,'object');assert.equal(result.transitions[2].after.response.kind,'null');assert.equal(JSON.stringify(result).includes('PRIVATE'),false);console.log('PASS non-search-residual: current search completion/draw permits three transitions with pending heartbeat, object structure + null captured, no sensitive query');await page.close();continue;}
  if(scenario==='otc-empty-pending-name')assert.equal(result.clickStates.every(state=>state.active===0),true,'never overlap a name search with the previous request');
  if(['otc-code-empty-name','otc-empty-pending-name','otc-null-empty-name'].includes(scenario)){assert.equal(result.matched,'10g');assert.equal(result.term,'후시메드연고');assert.equal(result.quotes[0].price,950);assert.equal(result.searchClicks,4);assert.equal(result.wrongCode,false);assert.equal(result.wrongPack,false);}
  else if(scenario==='code-two-packs'){assert.equal(result.fullNameError,'');assert.equal(result.rows,2);assert.deepEqual(result.packs,['30C','300C',null]);assert.equal(result.searchClicks,2);}
  else if(scenario==='queue-null'){assert.equal(result.quotes,0);assert.ok(result.searchClicks>0&&result.searchClicks<20);assert.equal(result.status,'failed');assert.equal(result.kind,'search_empty');assert.equal(result.stockConfirmed,false);assert.equal(/PRIVATE_/.test(result.error),false);}
  else if(['loading-loop','processing-loop'].includes(scenario)){assert.equal(result.quotes,0);assert.equal(result.searchClicks,1);assert.equal(result.diagnostic.status,'manual_review');assert.equal(result.diagnostic.failureKind,'timeout');assert.match(result.diagnostic.message,/동일 탭 재검색 차단/);assert.equal(result.panelPrice,'99999');}
  else if(scenario==='unknown-state'){assert.equal(result.failedFrom,undefined);assert.equal(result.searchClicks,0);assert.match(result.error,/검색건수: 미확인/);assert.match(result.error,/재검색 차단/);}
  else if(['invalid-json','dt-error','http-error-empty'].includes(scenario)){assert.match(result.error,/검색 응답 오류/);assert.equal(result.rows,-1);assert.equal(result.item,null);}
  else if(['no-new-response','unrelated-ajax-empty','null-empty-inflight'].includes(scenario)){assert.match(result.error,/타임아웃/);assert.equal(result.searchClicks,1);}
  else {
    assert.equal(result.error,'');assert.equal(result.searchClicks,1);assert.equal(result.sentQuery,'123456789');assert.equal(result.sentCompany,'');
    if(['null-response','null-text','null-processing','client-ajax-null','empty-completed','client-ajax-empty','client-wrapped-empty','null-rendered-empty','null-draw-empty','null-rendered-late','object-rendered-empty','null-rendered-error-event','null-empty-processing-residue','null-draw-pending'].includes(scenario)){assert.equal(result.rows,0);assert.equal(result.item,null);}
    else if(scenario==='wrong-pack'){assert.equal(result.rows,1);assert.equal(result.item,null);}
    else {assert.deepEqual(result.item,{code:'123456789',pack:'5PEN'});if(scenario!=='hidden-overlay-busy')assert.equal(result.overlayVisible,true);}
    if(scenario==='busy-request'||scenario==='hidden-overlay-busy')assert.ok(result.clickedAt>=2000,'must not search while a real request is active');
  }
  console.log('PASS '+scenario+': '+JSON.stringify(result));await page.close();
 }
}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
