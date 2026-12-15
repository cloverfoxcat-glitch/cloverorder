const MASTER_KEY = 'cloverorder.master.v1';
const MASTER_ROOM_PREFIX = 'cloverorder.master.room.v1:';
const MASTER_ROOM_CURRENT_KEY = 'cloverorder.master.room.current.v1';
const API_KEY = 'cloverorder.openai.key';
const SYNC_CONFIG_KEY = 'cloverorder.supabase.config.v1';
const ORDER_CACHE_PREFIX = 'cloverorder.orders.cache.v1:';
const ORDER_RANGE_KEY = 'cloverorder.orders.range.v1';
const DEVICE_KEY = 'cloverorder.device.id.v1';
const DEFAULT_SUPABASE_URL = 'https://ktxnfcltlxzpsxkyrvdn.supabase.co';
const $ = id => document.getElementById(id);
const ORDER_TYPES = { unclassified: '미분류', auto: '자동(3초ERP)', manual: '수동(거래처 담기)' };
function loadSyncConfig() { try { return { url: DEFAULT_SUPABASE_URL, anonKey: '', roomKey: 'clover', ...JSON.parse(localStorage.getItem(SYNC_CONFIG_KEY) || '{}') }; } catch { return { url: DEFAULT_SUPABASE_URL, anonKey: '', roomKey: 'clover' }; } }
function todayLocal() { const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const get=t=>parts.find(x=>x.type===t)?.value;return `${get('year')}-${get('month')}-${get('day')}`; }
function daysAgoLocal(days) { const [year,month,day]=todayLocal().split('-').map(Number);const date=new Date(Date.UTC(year,month-1,day));date.setUTCDate(date.getUTCDate()-days);return date.toISOString().slice(0,10); }
function isRecentOrderDate(date) { return typeof date==='string'&&date>=daysAgoLocal(2)&&date<=todayLocal(); }
function loadCachedOrders(roomKey) { try { const rows=JSON.parse(localStorage.getItem(`${ORDER_CACHE_PREFIX}${roomKey}`)||'[]');return Array.isArray(rows)?rows.filter(o=>isRecentOrderDate(o.workDate)):[]; } catch { return []; } }
function getDeviceId() { let id=localStorage.getItem(DEVICE_KEY);if(!id){id=crypto.randomUUID();localStorage.setItem(DEVICE_KEY,id);}return id; }
const state = { master: loadMaster(), masterVisibleLimit: 50, orders: loadCachedOrders(loadSyncConfig().roomKey), orderRange: localStorage.getItem(ORDER_RANGE_KEY)==='today'?'today':'recent', syncConfig: loadSyncConfig(), syncClient: null, syncChannel: null, syncReady: false, syncPendingMasters: new Set(), syncPendingOrders: new Set(), syncPendingDeletes: new Set(), syncMasterTimer: null, syncOrderTimer: null, localEchoes: { masters: new Map(), orders: new Map() }, composing: false, composingTarget: null, compositionQuietUntil: 0, deferredRemoteEvents: [], pendingMasterRender: false, pendingOrderRender: false, uiFlushTimer: null, fieldCommitTimers: new Map(), isAnalyzing: false, image: null, imageUrl: '', pages: [], cropHeight: 100, cameraStream: null, barcodeReader: null, barcodeControls: null, barcodeDetector: null, barcodeStarting: false, barcodeScanTimer: null, barcodeLastScanAt: 0, barcodeCanvas: null, barcodeInvertedCanvas: null, barcodeFrameCount: 0, barcodeEngine: '', barcodeZoomRange: null, barcodeTorchOn: false, barcodeStatusHoldUntil: 0, pendingBarcodeCode: '', lastBarcodeCode: '', barcodeResetTimer: null, erpNames: [], extensionConnected: false, extensionLastSeen: 0, extensionNonce: crypto.randomUUID() };

function isEditableField(element) { return element instanceof HTMLElement&&element.matches('input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="range"]),textarea,select,[contenteditable="true"]'); }
function isEditingRenderedList(kind) { const active=document.activeElement;if(!(active instanceof HTMLElement)||!active.matches('input,textarea'))return false;if(active instanceof HTMLInputElement&&['hidden','button','submit','reset','checkbox','radio','file','range'].includes(active.type))return false;return kind==='master'?!!active.closest('#master-rows'):!!active.closest('.order-cards'); }
function scheduleUiFlush(delay=500) {
  clearTimeout(state.uiFlushTimer);
  state.uiFlushTimer=setTimeout(()=>{
    if(state.composing||Date.now()<state.compositionQuietUntil){scheduleUiFlush(500);return;}
    if(isEditingRenderedList('master')||isEditingRenderedList('orders')){state.uiFlushTimer=null;return;}
    const pending=state.deferredRemoteEvents.splice(0);
    const shouldSyncSnapshot=pending.some(event=>event.kind==='masterRows'||event.kind==='orderRows');
    for(const event of pending){
      if(event.kind==='master')applyMasterEventNow(event.payload);
      else if(event.kind==='orders')applyOrderEventNow(event.payload);
      else if(event.kind==='masterRows')mergeMasterRows(event.rows);
      else if(event.kind==='orderRows')mergeOrderRows(event.rows);
    }
    if(state.pendingMasterRender){state.pendingMasterRender=false;renderMaster(true);}
    if(state.pendingOrderRender){state.pendingOrderRender=false;renderOrders(true);}
    updateBottomBar();
    if(shouldSyncSnapshot&&state.syncClient){
      Promise.all([syncMasterRows(state.master.map(p=>p.id)),syncOrderRows(state.orders.map(o=>o.id))]).catch(error=>{syncStatus('오프라인');console.warn('Supabase 초기 동기화 실패',error.message);});
    }
  },delay);
}
function rememberLocalEcho(kind,id,updatedAt) {
  if(!id||!updatedAt)return;
  const map=state.localEchoes[kind];let versions=map.get(id);if(!versions){versions=new Map();map.set(id,versions);}const expiresAt=Date.now()+15000;versions.set(updatedAt,expiresAt);
  setTimeout(()=>{if(versions.get(updatedAt)!==expiresAt)return;versions.delete(updatedAt);if(!versions.size)map.delete(id);},15000);
}
function consumeLocalEcho(kind,row) {
  const versions=state.localEchoes[kind].get(row?.id);if(!versions||!row?.updated_at)return false;
  const incoming=Date.parse(row.updated_at);const match=[...versions].find(([version,expiresAt])=>expiresAt>Date.now()&&Date.parse(version)===incoming);return !!match;
}

function list(value) { return Array.isArray(value) ? value.map(String).map(x => x.trim()).filter(Boolean) : String(value || '').split(/[;,|]/).map(x => x.trim()).filter(Boolean); }
function normalizeProduct(p = {}) {
  const type = ['auto', 'manual', 'unclassified'].includes(p.orderType) ? p.orderType : 'unclassified';
  return { id: p.id || crypto.randomUUID(), code: String(p.code || p.insuranceCode || '').trim(), name: String(p.name || p.drugName || '').trim(), aliases: list(p.aliases || p.abbreviations), packs: list(p.packs || p.allowedPacks || p.specifications), supplier: String(p.supplier || p.wholesaler || '').trim(), orderType: type, updatedAt: String(p.updatedAt || '1970-01-01T00:00:00.000Z') };
}
function parseMasterCache(raw) { try { const value=JSON.parse(raw||'[]');return Array.isArray(value)?value.filter(p=>p&&p.name).map(normalizeProduct):[]; } catch { return []; } }
function loadMasterForRoom(roomKey) {
  const scopedKey=`${MASTER_ROOM_PREFIX}${roomKey}`;const scoped=localStorage.getItem(scopedKey);if(scoped!==null)return parseMasterCache(scoped);
  const currentRoom=localStorage.getItem(MASTER_ROOM_CURRENT_KEY);const legacy=localStorage.getItem(MASTER_KEY);
  if(!currentRoom||currentRoom===roomKey){if(legacy!==null)localStorage.setItem(scopedKey,legacy);localStorage.setItem(MASTER_ROOM_CURRENT_KEY,roomKey);return parseMasterCache(legacy);}
  return [];
}
function loadMaster() { return loadMasterForRoom(loadSyncConfig().roomKey); }
function storeMasterCache() { const value=JSON.stringify(state.master);localStorage.setItem(MASTER_KEY,value);localStorage.setItem(`${MASTER_ROOM_PREFIX}${state.syncConfig.roomKey}`,value);localStorage.setItem(MASTER_ROOM_CURRENT_KEY,state.syncConfig.roomKey); }
function saveMaster(changedIds = state.master.map(p => p.id)) { const now=new Date().toISOString();for(const p of state.master)if(changedIds.includes(p.id))p.updatedAt=now;storeMasterCache();renderMaster();updateCounts();queueMasterSync(changedIds); }
function syncStatus(label, connected=false) {
  state.syncReady=connected;
  if($('sync-status')){$('sync-status').textContent=label;$('sync-status').classList.toggle('is-online',connected);}
  if($('local-badge-text'))$('local-badge-text').textContent=connected?'실시간 동기화 중':'이 기기에 저장';
  if($('local-badge'))$('local-badge').classList.toggle('is-synced',connected);
}
function cacheOrders() {
  for(const order of state.orders){order.workDate=order.workDate||todayLocal();order.sourceDevice=order.sourceDevice||getDeviceId();}
  localStorage.setItem(`${ORDER_CACHE_PREFIX}${state.syncConfig.roomKey}`,JSON.stringify(state.orders));
}
function orderToRow(order) {
  return {id:order.id,room_key:state.syncConfig.roomKey,work_date:order.workDate||todayLocal(),drug_name:order.name,unit:order.pack||'',qty:Number(order.quantity)||1,order_mode:order.orderType||'unclassified',wholesaler:order.supplier||'',approved:order.status==='확정',status:order.status||'검토 필요',source_device:order.sourceDevice||getDeviceId(),updated_at:order.updatedAt||new Date().toISOString()};
}
function masterToRow(product) {
  return {id:product.id,room_key:state.syncConfig.roomKey,drug_name:product.name,order_mode:product.orderType||'unclassified',allowed_units:product.packs||[],wholesaler:product.supplier||'',insurance_code:product.code||'',updated_at:product.updatedAt||new Date().toISOString()};
}
function remoteMaster(row) {
  const current=state.master.find(p=>p.id===row.id);
  const remote=normalizeProduct({id:row.id,code:row.insurance_code,name:row.drug_name,aliases:current?.aliases||[],packs:row.allowed_units||[],orderType:row.order_mode,supplier:row.wholesaler,updatedAt:row.updated_at});
  return current&&Date.parse(current.updatedAt||0)>Date.parse(remote.updatedAt||0)?current:{...remote,aliases:current?.aliases||[]};
}
function remoteOrder(row) {
  const current=state.orders.find(o=>o.id===row.id);
  const product=current?.productId?state.master.find(p=>p.id===current.productId):findProduct({name:row.drug_name});
  const approved=row.approved===true||row.approved==='true';
  const type=['auto','manual','unclassified'].includes(row.order_mode)?row.order_mode:'unclassified';
  return {id:row.id,productId:product?.id||'',code:current?.code||product?.code||'',name:row.drug_name,pack:row.unit||'',quantity:Number(row.qty)||1,supplier:row.wholesaler||'',customSupplier:'',customSupplierActive:false,customPack:row.unit||'',customPackActive:false,orderType:type,status:approved?'확정':(row.status||'검토 필요'),compareStatus:current?.compareStatus||'',workDate:row.work_date,sourceDevice:row.source_device||'',updatedAt:row.updated_at};
}
function mergeMasterRows(rows) {
  const byId=new Map(state.master.map(p=>[p.id,p]));
  for(const row of rows){if(!row?.id||!row.drug_name)continue;byId.set(row.id,remoteMaster(row));}
  state.master=[...byId.values()];storeMasterCache();renderMaster();updateCounts();refreshOrders();
}
function mergeOrderRows(rows) {
  const byId=new Map(state.orders.map(o=>[o.id,o]));
  for(const row of rows){if(!row?.id||!row.drug_name||!isRecentOrderDate(row.work_date))continue;const remote=remoteOrder(row);const local=byId.get(row.id);byId.set(row.id,local&&Date.parse(local.updatedAt||0)>Date.parse(remote.updatedAt||0)?local:remote);}
  state.orders=[...byId.values()].filter(o=>isRecentOrderDate(o.workDate));cacheOrders();refreshOrders();
}
let syncClientSignature='';
async function ensureSyncClient(config) {
  const signature=`${config.url}|${config.anonKey}`;
  if(state.syncClient&&syncClientSignature===signature)return state.syncClient;
  if(state.syncClient&&state.syncChannel){await state.syncClient.removeChannel(state.syncChannel);state.syncChannel=null;state.syncChannelRoom='';}
  const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2');
  state.syncClient=createClient(config.url,config.anonKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},realtime:{params:{eventsPerSecond:10}}});
  syncClientSignature=signature;return state.syncClient;
}
async function syncMasterRows(ids) {
  if(!state.syncClient||!ids.length)return;
  const rows=ids.map(id=>state.master.find(p=>p.id===id)).filter(Boolean).map(masterToRow);
  if(!rows.length)return;
  rows.forEach(row=>rememberLocalEcho('masters',row.id,row.updated_at));
  const {error}=await state.syncClient.from('pharmacy_master').upsert(rows,{onConflict:'id'});
  if(error)throw error;
}
async function syncOrderRows(ids) {
  if(!state.syncClient||!ids.length)return;
  const rows=ids.map(id=>state.orders.find(o=>o.id===id)).filter(Boolean).map(orderToRow);
  if(!rows.length)return;
  rows.forEach(row=>rememberLocalEcho('orders',row.id,row.updated_at));
  const {error}=await state.syncClient.from('pharmacy_orders').upsert(rows,{onConflict:'id'});
  if(error)throw error;
}
function queueMasterSync(ids) {
  if(!state.syncClient||!ids?.length)return;
  ids.forEach(id=>state.syncPendingMasters.add(id));clearTimeout(state.syncMasterTimer);
  const flush=async()=>{if(state.composing||Date.now()<state.compositionQuietUntil){state.syncMasterTimer=setTimeout(flush,500);return;}const pending=[...state.syncPendingMasters];state.syncPendingMasters.clear();try{await syncMasterRows(pending);}catch(error){syncStatus('오프라인');console.warn('Supabase 마스터 동기화 실패',error.message);}};
  state.syncMasterTimer=setTimeout(flush,500);
}
function saveOrders(ids=[],deletedIds=[]) {
  const now=new Date().toISOString();
  for(const id of ids){const order=state.orders.find(o=>o.id===id);if(order){order.updatedAt=now;order.workDate=order.workDate||todayLocal();order.sourceDevice=order.sourceDevice||getDeviceId();}}
  cacheOrders();
  if(!state.syncClient)return;
  ids.forEach(id=>state.syncPendingOrders.add(id));deletedIds.forEach(id=>state.syncPendingDeletes.add(id));clearTimeout(state.syncOrderTimer);
  const flush=async()=>{
    if(state.composing||Date.now()<state.compositionQuietUntil){state.syncOrderTimer=setTimeout(flush,500);return;}
    const upserts=[...state.syncPendingOrders],deletes=[...state.syncPendingDeletes];state.syncPendingOrders.clear();state.syncPendingDeletes.clear();
    try{await syncOrderRows(upserts);if(deletes.length){const {error}=await state.syncClient.from('pharmacy_orders').delete().in('id',deletes).eq('room_key',state.syncConfig.roomKey);if(error)throw error;}}
    catch(error){syncStatus('오프라인');console.warn('Supabase 주문 동기화 실패',error.message);}
  };
  state.syncOrderTimer=setTimeout(flush,500);
}
function addQuickOrder(event) {
  event.preventDefault();
  const name=$('quick-order-name').value.trim();
  const code=$('quick-order-code').value.trim();
  const pack=$('quick-order-pack').value.trim();
  const quantity=Number($('quick-order-quantity').value);
  const supplier=$('quick-order-supplier').value.trim();
  const orderType=$('quick-order-type').value;
  if(!name||!pack||!Number.isInteger(quantity)||quantity<1||quantity>999){toast('약품명, 규격과 1~999 사이의 정수 수량을 확인해주세요.');return;}
  const product=findProduct({code,name});
  const knownSupplier=state.master.some(item=>item.supplier===supplier);
  const order={id:crypto.randomUUID(),productId:product?.id||'',code:code||product?.code||'',name,pack,quantity,supplier,customSupplier:supplier,customSupplierActive:!!supplier&&!knownSupplier,customPack:pack,customPackActive:!product?.packs.includes(pack),orderType,status:'검토 필요',compareStatus:'',workDate:todayLocal(),sourceDevice:getDeviceId(),updatedAt:new Date().toISOString()};
  state.orders.push(order);
  saveOrders([order.id]);
  refreshOrders();
  $('quick-order-dialog').close();
  $('quick-order-form').reset();
  $('quick-order-quantity').value='1';
  $('quick-order-type').value='unclassified';
  toast('주문 목록에 품목을 추가했습니다.');
}
function applyMasterEvent(payload) {
  if(payload.eventType!=='DELETE'&&consumeLocalEcho('masters',payload.new))return;
  if(state.composing||Date.now()<state.compositionQuietUntil){state.deferredRemoteEvents.push({kind:'master',payload});scheduleUiFlush(500);return;}
  applyMasterEventNow(payload);
}
function applyOrderEvent(payload) {
  if(payload.eventType!=='DELETE'&&consumeLocalEcho('orders',payload.new))return;
  if(state.composing||Date.now()<state.compositionQuietUntil){state.deferredRemoteEvents.push({kind:'orders',payload});scheduleUiFlush(500);return;}
  applyOrderEventNow(payload);
}
function applyMasterEventNow(payload) {
  if(payload.eventType==='DELETE'){state.master=state.master.filter(p=>p.id!==payload.old?.id);storeMasterCache();renderMaster();updateCounts();return;}
  if(payload.new?.room_key===state.syncConfig.roomKey)mergeMasterRows([payload.new]);
}
function applyOrderEventNow(payload) {
  if(payload.eventType==='DELETE'){state.orders=state.orders.filter(o=>o.id!==payload.old?.id);cacheOrders();refreshOrders();return;}
  if(payload.new?.room_key===state.syncConfig.roomKey&&isRecentOrderDate(payload.new?.work_date))mergeOrderRows([payload.new]);
}
async function performSyncNow() {
  while(state.composing||Date.now()<state.compositionQuietUntil)await new Promise(resolve=>setTimeout(resolve,100));
  const config=state.syncConfig;
  if(!config.url||!config.anonKey||!config.roomKey){if(state.syncClient&&state.syncChannel)await state.syncClient.removeChannel(state.syncChannel);state.syncChannel=null;state.syncChannelRoom='';state.syncClient=null;syncClientSignature='';syncStatus('오프라인 · URL, 키, 동기화 코드를 입력하세요.');return false;}
  if(!/^[a-zA-Z0-9_-]{1,64}$/.test(config.roomKey)){syncStatus('오프라인 · 동기화 코드는 영문·숫자·-_만 사용할 수 있습니다.');return false;}
  if(!state.syncReady)syncStatus('연결 중…');
  try{
    const client=await ensureSyncClient(config);
    if(state.syncChannel&&state.syncChannelRoom!==config.roomKey){await client.removeChannel(state.syncChannel);state.syncChannel=null;state.syncChannelRoom='';}
    const [masters,orders]=await Promise.all([
      client.from('pharmacy_master').select('*').eq('room_key',config.roomKey),
      client.from('pharmacy_orders').select('*').eq('room_key',config.roomKey).gte('work_date',daysAgoLocal(2)).lte('work_date',todayLocal())
    ]);
    if(masters.error)throw masters.error;if(orders.error)throw orders.error;
    if(state.composing||Date.now()<state.compositionQuietUntil){
      state.deferredRemoteEvents.push({kind:'masterRows',rows:masters.data||[]},{kind:'orderRows',rows:orders.data||[]});
      scheduleUiFlush(500);
    }else{
      mergeMasterRows(masters.data||[]);mergeOrderRows(orders.data||[]);
      await syncMasterRows(state.master.map(p=>p.id));await syncOrderRows(state.orders.map(o=>o.id));
    }
    cacheOrders();
    if(!state.syncChannel){
      state.syncChannel=client.channel(`pharmacy-room-${config.roomKey}`)
        .on('postgres_changes',{event:'*',schema:'public',table:'pharmacy_master',filter:`room_key=eq.${config.roomKey}`},applyMasterEvent)
        .on('postgres_changes',{event:'*',schema:'public',table:'pharmacy_orders',filter:`room_key=eq.${config.roomKey}`},applyOrderEvent)
        .subscribe(status=>{
          if(status==='SUBSCRIBED'){syncStatus('연결됨',true);}
          else if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status)){state.syncChannel=null;state.syncChannelRoom='';syncStatus('오프라인');}
        });
      state.syncChannelRoom=config.roomKey;
    }
    if(!state.syncChannel)syncStatus('연결됨',true);
    if(state.syncReady)$('sync-status').textContent='연결됨 · 지금 동기화 완료';
    else $('sync-status').textContent='데이터 동기화 완료 · 실시간 연결 중';
    return true;
  }catch(error){syncStatus(`오프라인 · ${error.message||'연결 실패'}`);console.warn('Supabase 연결 실패',error);return false;}
}
async function syncNow() {
  if(state.syncInFlight)return state.syncInFlight;
  state.syncInFlight=performSyncNow();
  try{return await state.syncInFlight;}finally{state.syncInFlight=null;}
}
function saveSyncConfig() {
  const config={url:$('supabase-url').value.trim().replace(/\/$/,''),anonKey:$('supabase-key').value.trim(),roomKey:$('supabase-room').value.trim()||'clover'};
  const changed=config.url!==state.syncConfig.url||config.anonKey!==state.syncConfig.anonKey||config.roomKey!==state.syncConfig.roomKey;
  localStorage.setItem(SYNC_CONFIG_KEY,JSON.stringify(config));
  const roomChanged=config.roomKey!==state.syncConfig.roomKey;state.syncConfig=config;
  if(changed){state.syncReady=false;syncStatus('연결 중…');}
  if(roomChanged){state.master=loadMasterForRoom(config.roomKey);state.orders=loadCachedOrders(config.roomKey);renderMaster();refreshOrders();updateCounts();}
  return syncNow();
}
function initializeSync() {
  $('supabase-url').value=state.syncConfig.url;$('supabase-key').value=state.syncConfig.anonKey;$('supabase-room').value=state.syncConfig.roomKey;
  if(state.syncConfig.anonKey)syncNow();else syncStatus('오프라인 · Supabase 키를 입력하세요.');
}
function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function toast(message) { const el = $('toast'); el.textContent = message; el.classList.add('show'); clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove('show'), 2800); }
function canonical(value) { return String(value || '').toLocaleLowerCase('ko').replace(/[\s\-_,./()\[\]]/g, ''); }
function findProduct(item) {
  const code = String(item.code || '').trim(); const name = canonical(item.name);
  return state.master.find(p => (code && p.code === code) || (name && (canonical(p.name) === name || p.aliases.some(a => canonical(a) === name)))) || null;
}
function typeLabel(type) { return ORDER_TYPES[type] || ORDER_TYPES.unclassified; }
function updateCounts() { $('master-count').textContent = state.master.length; }
function visibleOrders() { return state.orders.filter(order=>state.orderRange==='today'?order.workDate===todayLocal():isRecentOrderDate(order.workDate)); }
function displayOrderDate(order) { return order.workDate&&order.workDate!==todayLocal()?`<span class="order-date-badge">${escapeHtml(order.workDate.slice(5).replace('-','/'))}</span>`:''; }

function renderMaster(force=false) {
  if(!force&&(state.composing||isEditingRenderedList('master'))){state.pendingMasterRender=true;scheduleUiFlush();return;}
  const query = $('master-search').value.toLocaleLowerCase('ko').trim();
  const entries = state.master.filter(p => [p.code,p.name,...p.aliases,...p.packs,p.supplier,typeLabel(p.orderType)].join(' ').toLocaleLowerCase('ko').includes(query));
  const visibleEntries=entries.slice(0,state.masterVisibleLimit);
  $('master-rows').innerHTML = visibleEntries.map(p => `<article class="master-item" data-id="${escapeHtml(p.id)}"><div class="master-item-title"><div><strong>${escapeHtml(p.name)}</strong><small>${escapeHtml(p.code || '보험코드 미등록')}</small></div><div><button class="text-button edit-product" data-id="${escapeHtml(p.id)}">상세 수정</button></div></div><div class="master-item-meta"><label>주문 구분<select class="master-type touch-select" data-field="orderType" data-id="${escapeHtml(p.id)}"><option value="unclassified" ${p.orderType==='unclassified'?'selected':''}>미분류</option><option value="auto" ${p.orderType==='auto'?'selected':''}>자동(3초ERP)</option><option value="manual" ${p.orderType==='manual'?'selected':''}>수동(거래처 담기)</option></select></label><label>허용 규격<input class="master-packs" data-field="packs" data-id="${escapeHtml(p.id)}" value="${escapeHtml(p.packs.join(', '))}" placeholder="쉼표로 구분" /></label><label>주거래 도매처<input class="master-supplier" data-field="supplier" data-id="${escapeHtml(p.id)}" value="${escapeHtml(p.supplier)}" placeholder="도매처" /></label></div></article>`).join('');
  const remaining=entries.length-visibleEntries.length;
  $('master-more').textContent=remaining?`더 보기 (남은 ${remaining}개)`:'';
  $('master-more').classList.toggle('hidden',remaining<=0);
  $('master-total').textContent=query?`${entries.length}개 검색 결과 · ${visibleEntries.length}개 표시`:`${state.master.length}개 품목 · ${visibleEntries.length}개 표시`;
  $('master-empty').classList.toggle('hidden', entries.length > 0);
  document.querySelectorAll('.edit-product').forEach(button => button.onclick = () => openProduct(button.dataset.id));
  document.querySelectorAll('.master-type').forEach(el => el.onchange = () => { const p=state.master.find(x=>x.id===el.dataset.id); if(p){p.orderType=el.value;saveMaster([p.id]);refreshOrders();} });
  document.querySelectorAll('.master-packs').forEach(el => el.onchange = () => { const p=state.master.find(x=>x.id===el.dataset.id); if(p){p.packs=list(el.value);saveMaster([p.id]);refreshOrders();} });
  document.querySelectorAll('.master-supplier').forEach(el => el.onchange = () => { const p=state.master.find(x=>x.id===el.dataset.id); if(p){p.supplier=el.value.trim();saveMaster([p.id]);refreshOrders();} });
  $('master-empty').textContent = entries.length ? '' : state.master.length ? '검색 결과가 없습니다.' : '등록된 품목이 없습니다. 약국 CSV를 가져오거나 품목을 추가하세요.';
}

function renderOrders(force=false) {
  if(!force&&(state.composing||isEditingRenderedList('orders'))){state.pendingOrderRender=true;scheduleUiFlush();return;}
  const visible=visibleOrders();
  const groups = { unclassified: [], auto: [], manual: [] };
  visible.forEach(o => groups[o.orderType || 'unclassified'].push(o));
  $('result-count').textContent = `${visible.length}개`;
  $('unclassified-count').textContent = groups.unclassified.length;
  $('auto-count').textContent = groups.auto.length;
  $('manual-count').textContent = groups.manual.length;
  $('desk-unclassified-count').textContent = groups.unclassified.length;
  $('desk-auto-count').textContent = groups.auto.length;
  $('desk-manual-count').textContent = groups.manual.length;
  renderOrderGroup('unclassified-orders', groups.unclassified, 'unclassified');
  renderOrderGroup('auto-orders', groups.auto, 'auto');
  renderOrderGroup('manual-orders', groups.manual, 'manual');
}

function updateBottomBar() {
  const visible=visibleOrders();
  const approvedManual=visible.filter(order=>order.orderType==='manual'&&order.status==='확정').length;
  const showAnalyze = visible.length === 0 || Boolean(state.readyToAnalyze);
  const analyzeButton=$('analyze-button'),actions=$('bottom-order-actions');
  analyzeButton.classList.toggle('hidden', !showAnalyze);
  actions.classList.toggle('hidden', showAnalyze);
  const setDisabled=(element,disabled)=>{if(element.disabled!==disabled)element.disabled=disabled;};
  setDisabled(analyzeButton,state.isAnalyzing||!(state.pages.length&&localStorage.getItem(API_KEY)));
  setDisabled($('export-csv'),approvedManual===0);
  setDisabled($('copy-approved'),approvedManual===0);
  setDisabled($('send-manual'),approvedManual===0||!state.extensionConnected);
  const extensionStatus=state.extensionConnected?'확장프로그램 연결됨':'확장프로그램 연결 확인 중…';
  if($('extension-status').textContent!==extensionStatus)$('extension-status').textContent=extensionStatus;
}
function refreshOrders(force = false) { renderOrders(force);updateBottomBar(); }

function renderOrderGroup(targetId, orders, groupType) {
  const target=$(targetId);
  if(!orders.length){target.innerHTML=`<div class="group-empty">${groupType==='unclassified'?'새 미분류 품목이 없습니다.':'아직 항목이 없습니다.'}</div>`;return;}
  target.innerHTML=orders.map(o=>{
    const product=state.master.find(p=>p.id===o.productId);
    const allowedPacks=product?.packs||[];
    const packOptions=allowedPacks.map(pack=>`<option value="${escapeHtml(pack)}" ${pack===o.pack?'selected':''}>${escapeHtml(pack)}</option>`).join('');
    const currentPackOption=o.pack&&!allowedPacks.includes(o.pack)?`<option value="${escapeHtml(o.pack)}" selected>직접 확인: ${escapeHtml(o.pack)}</option>`:'';
    const customPackActive=!!o.customPackActive||!allowedPacks.length||!!(o.pack&&!allowedPacks.includes(o.pack));
    const suppliers=[...new Set([o.supplier,...state.master.map(p=>p.supplier)].filter(Boolean))].map(s=>`<option value="${escapeHtml(s)}" ${s===o.supplier?'selected':''}>${escapeHtml(s)}</option>`).join('');
    const badge=o.compareStatus?`<span class="compare-badge ${o.compareStatus==='주문 확인됨'?'matched':'missing'}">${o.compareStatus}</span>`:'';
    const routing=groupType==='unclassified'
      ? `<div class="classify-actions"><button class="button secondary" data-action="classify-auto" data-order="${escapeHtml(o.id)}">자동(3초ERP)</button><button class="button primary" data-action="classify-manual" data-order="${escapeHtml(o.id)}">수동(거래처 담기)</button></div>`
      : `<label class="field-label order-type-field">주문 구분<select data-field="orderType" data-order="${escapeHtml(o.id)}"><option value="auto" ${o.orderType==='auto'?'selected':''}>자동(3초ERP)</option><option value="manual" ${o.orderType==='manual'?'selected':''}>수동(거래처 담기)</option><option value="unclassified">미분류로 되돌리기</option></select></label>`;
    return `<article class="order-card ${o.status==='확정'?'is-confirmed':''}" data-order="${escapeHtml(o.id)}"><div class="order-card-head"><div><span class="medicine-name">${escapeHtml(o.name)}</span><small><span>${escapeHtml(o.code||'보험코드 미등록')}</span>${badge}${displayOrderDate(o)}</small></div><button class="delete-row" data-action="delete" data-order="${escapeHtml(o.id)}" aria-label="주문 항목 삭제">×</button></div>${routing}<div class="order-fields"><label class="field-label">규격<select class="touch-select" data-field="pack" data-order="${escapeHtml(o.id)}"><option value="">규격 선택</option>${packOptions}${currentPackOption}<option value="__custom__" ${customPackActive?'selected':''}>규격 직접 입력…</option></select><input class="custom-pack ${customPackActive?'':'hidden'}" data-field="customPack" data-order="${escapeHtml(o.id)}" value="${escapeHtml(o.customPack||o.pack||'')}" placeholder="예: 100정 병" /></label><div class="field-label">수량<div class="quantity-stepper"><button type="button" data-action="decrease" data-order="${escapeHtml(o.id)}" aria-label="수량 줄이기">−</button><output>${escapeHtml(o.quantity)}</output><button type="button" data-action="increase" data-order="${escapeHtml(o.id)}" aria-label="수량 늘리기">＋</button></div></div><label class="field-label">도매처<select class="touch-select" data-field="supplier" data-order="${escapeHtml(o.id)}"><option value="">도매처 선택</option>${suppliers}<option value="__custom__">직접 입력…</option></select><input class="custom-supplier ${o.customSupplierActive?'':'hidden'}" data-field="customSupplier" data-order="${escapeHtml(o.id)}" value="${escapeHtml(o.customSupplier||'')}" placeholder="도매처 입력" /></label></div><div class="order-card-foot"><span class="${o.status==='확정'?'confirm-label':'review-label'}">${o.status==='확정'?'승인됨':'검토 필요'}</span><button type="button" class="approval-toggle ${o.status==='확정'?'on':''}" role="switch" aria-checked="${o.status==='확정'}" data-action="toggle-status" data-order="${escapeHtml(o.id)}"><span></span><b>${o.status==='확정'?'승인됨':'승인'}</b></button></div></article>`;
  }).join('');
  target.querySelectorAll('[data-field]').forEach(el=>el.onchange=()=>updateOrderField(el.dataset.order,el.dataset.field,el.value));
  target.querySelectorAll('[data-action]').forEach(el=>el.onclick=()=>handleOrderAction(el.dataset.action,el.dataset.order));
}

function updateOrderField(id,field,value) {
  const o=state.orders.find(x=>x.id===id); if(!o)return;
  if(field==='orderType'){
    o.orderType=value; const p=state.master.find(x=>x.id===o.productId); if(p){p.orderType=value;saveMaster([p.id]);}
    o.status='검토 필요';saveOrders([id]);refreshOrders();return;
  }
  if(field==='pack'){
    if(value==='__custom__'){o.customPackActive=true;o.customPack=o.pack||'';refreshOrders(true);document.querySelector(`[data-field="customPack"][data-order="${CSS.escape(id)}"]`)?.focus();return;}
    o.pack=value;o.customPack=value;o.customPackActive=false;
  }
  if(field==='supplier'){
    if(value==='__custom__'){o.customSupplierActive=true;o.supplier='';refreshOrders(true);document.querySelector(`[data-field="customSupplier"][data-order="${CSS.escape(id)}"]`)?.focus();return;}
    o.supplier=value;o.customSupplier='';o.customSupplierActive=false;
  }
  if(field==='customSupplier'){o.customSupplier=value;o.supplier=value;o.customSupplierActive=false;}
  if(field==='customPack'){o.customPack=value;o.pack=value.trim();o.customPackActive=true;}
  o.status='검토 필요';saveOrders([id]);refreshOrders();
}

function handleOrderAction(action,id) {
  const o=state.orders.find(x=>x.id===id);if(!o)return;
  if(action==='delete'){state.orders=state.orders.filter(x=>x.id!==id);saveOrders([], [id]);refreshOrders();return;}
  if(action==='increase')o.quantity=Number(o.quantity||0)+1;
  if(action==='decrease')o.quantity=Math.max(1,Number(o.quantity||1)-1);
  if(action==='increase'||action==='decrease'){o.status='검토 필요';saveOrders([id]);refreshOrders();return;}
  if(action==='toggle-status'){
    if(o.status==='확정'){o.status='검토 필요';saveOrders([id]);}
    else {
      const quantity=Number(o.quantity);const pack=String(o.pack||'').trim();
      if(!pack||!Number.isInteger(quantity)||quantity<1){toast('규격과 1개 이상의 수량을 확인한 뒤 승인하세요.');return;}
      let p=state.master.find(x=>x.id===o.productId)||findProduct(o);
      if(!p){p=normalizeProduct({code:o.code,name:o.name,orderType:o.orderType||'unclassified'});state.master.push(p);o.productId=p.id;}
      p.orderType=o.orderType||'unclassified';p.packs=[...new Set([...p.packs,pack])];if(o.supplier)p.supplier=o.supplier;
      o.productId=p.id;o.pack=pack;o.customPack=pack;o.customPackActive=false;o.quantity=quantity;o.status='확정';saveMaster([p.id]);saveOrders([id]);
    }
    refreshOrders();return;
  }
  if(action==='classify-auto'||action==='classify-manual'){
    const type=action==='classify-auto'?'auto':'manual';let p=state.master.find(x=>x.id===o.productId)||findProduct(o);
    if(!p){p=normalizeProduct({code:o.code,name:o.name,aliases:[],packs:o.pack?[o.pack]:[],supplier:o.supplier,orderType:type});state.master.push(p);o.productId=p.id;}
    p.orderType=type;p.packs=[...new Set([...p.packs,...(o.pack?[o.pack]:[])])];if(!p.supplier&&o.supplier)p.supplier=o.supplier;
    o.productId=p.id;o.orderType=type;o.status='검토 필요';saveMaster([p.id]);saveOrders([id]);refreshOrders();toast(`${typeLabel(type)}으로 분류해 마스터에 저장했습니다.`);
  }
}

function openProduct(id='') {
  const p=state.master.find(x=>x.id===id);$('product-form').reset();$('product-id').value=p?.id||'';$('product-dialog-title').textContent=p?'약품 마스터 수정':'약품 추가';
  if(p){$('product-code').value=p.code;$('product-name').value=p.name;$('product-aliases').value=p.aliases.join(', ');$('product-packs').value=p.packs.join(', ');$('product-type').value=p.orderType;$('product-supplier').value=p.supplier;}
  $('product-dialog').showModal();
}

function download(name,content,type='text/plain;charset=utf-8') { const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([content],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000); }
function csvCell(value) { return `"${String(value??'').replace(/"/g,'""')}"`; }
function csvRows(rows) { return '\ufeff'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n'); }
function approvedManual() { return visibleOrders().filter(o=>o.orderType==='manual'&&o.status==='확정'); }
function manualCsv() { return csvRows([['보험코드','약품명','규격','수량','도매처'],...approvedManual().map(o=>[o.code,o.name,o.pack,o.quantity,o.supplier])]); }
function exportOrders() { const orders=approvedManual();if(!orders.length)return toast('내보낼 승인 수동주문이 없습니다.');download(`수동주문-${new Date().toISOString().slice(0,10)}.csv`,manualCsv(),'text/csv;charset=utf-8'); }
async function copyApproved() { if(!approvedManual().length)return toast('복사할 승인 수동주문이 없습니다.');try{await navigator.clipboard.writeText(manualCsv());toast(`${approvedManual().length}개 승인 항목을 복사했습니다.`);}catch{toast('클립보드 복사에 실패했습니다. CSV로 내보내주세요.');} }
function exportMaster() { download('전체약품-마스터.json',JSON.stringify({version:2,products:state.master},null,2),'application/json'); }
function exportMasterCsv() { download('전체약품-마스터.csv',csvRows([['보험코드','약품명','약어','허용 규격','주문 구분','주거래 도매처'],...state.master.map(p=>[p.code,p.name,p.aliases.join('|'),p.packs.join('|'),typeLabel(p.orderType),p.supplier])]),'text/csv;charset=utf-8'); }

function parseCsv(text) {
  const rows=[];let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'&&text[i+1]==='"'){cell+='"';i++;}else if(c==='"')quoted=false;else cell+=c;}else if(c==='"')quoted=true;else if(c===','){row.push(cell);cell='';}else if(c==='\n'){row.push(cell);rows.push(row);row=[];cell='';}else if(c!=='\r')cell+=c;}
  if(cell||row.length){row.push(cell);rows.push(row);}return rows;
}
function headerIndex(headers,names) { return headers.findIndex(h=>names.includes(canonical(h))); }
function importMaster(file) {
  const reader=new FileReader();reader.onload=()=>{try{
    let incoming=[];const text=String(reader.result).replace(/^\ufeff/,'');
    if(file.name.toLowerCase().endsWith('.json')){const data=JSON.parse(text);incoming=Array.isArray(data)?data:(data.products||data.master);if(!Array.isArray(incoming))throw Error('JSON 안에 products 배열이 없습니다.');}
    else {const rows=parseCsv(text);const headers=rows.shift().map(canonical);const idx={code:headerIndex(headers,['보험코드','약품코드','코드','code','drugcode']),name:headerIndex(headers,['약품명','제품명','약품','품목명','name','drugname']),aliases:headerIndex(headers,['약어','별칭','aliases']),packs:headerIndex(headers,['허용규격','규격','포장단위','팩단위','packs']),type:headerIndex(headers,['주문구분','구분','ordertype']),supplier:headerIndex(headers,['주거래도매처','도매처','거래처','supplier'])};
      if(idx.name<0)throw Error('약품명/제품명/품목명 열을 찾지 못했습니다.');
      const backup=idx.type>=0;
      incoming=rows.filter(r=>r.some(x=>x.trim())).map(r=>({code:idx.code>=0?r[idx.code]:'',name:r[idx.name]||'',aliases:idx.aliases>=0?r[idx.aliases]:'',packs:idx.packs>=0?r[idx.packs]:'',orderType:backup?parseType(r[idx.type]):'unclassified',supplier:idx.supplier>=0?r[idx.supplier]:''}));
    }
    const products=incoming.map(p=>normalizeProduct(p)).filter(p=>p.name);if(!products.length)throw Error('가져올 약품이 없습니다.');
    const merged=state.master.map(product=>({...product}));const changedIds=new Set();const importedAt=new Date().toISOString();
    for(const product of products){
      const codeKey=canonical(product.code);const nameKey=canonical(product.name);
      let existing=(codeKey&&merged.find(item=>canonical(item.code)===codeKey))||merged.find(item=>canonical(item.name)===nameKey)||merged.find(item=>item.id===product.id);
      if(existing){Object.assign(existing,{...product,id:existing.id,updatedAt:importedAt});changedIds.add(existing.id);}
      else{product.updatedAt=importedAt;merged.push(product);changedIds.add(product.id);}
    }
    state.master=merged;saveMaster([...changedIds]);toast(`${products.length}개 약품을 가져와 기존 보험코드·약품명 항목은 갱신했습니다.`);
  }catch(e){toast(`가져오기 실패: ${e.message}`);}};reader.readAsText(file);
}
async function clearMaster() {
  if(!window.confirm(`현재 동기화 코드(${state.syncConfig.roomKey})의 전체 약품 마스터를 비울까요?`))return;
  if(state.syncInFlight)await state.syncInFlight.catch(()=>{});
  clearTimeout(state.syncMasterTimer);state.syncPendingMasters.clear();
  try{
    if(state.syncConfig.anonKey){
      const client=await ensureSyncClient(state.syncConfig);
      const {error}=await client.from('pharmacy_master').delete().eq('room_key',state.syncConfig.roomKey);
      if(error)throw error;
    }
    state.master=[];
    for(const key of Object.keys(localStorage))if(key===MASTER_KEY||key.startsWith(MASTER_ROOM_PREFIX))localStorage.removeItem(key);
    localStorage.removeItem(MASTER_ROOM_CURRENT_KEY);
    renderMaster(true);updateCounts();
    toast(state.syncConfig.anonKey?'이 기기와 현재 동기화 코드의 마스터를 비웠습니다.':'이 기기의 마스터를 비웠습니다. Supabase 비우기는 설정에서 키를 입력한 뒤 다시 실행하세요.');
  }catch(error){toast(`마스터 비우기 실패: ${error.message||'Supabase 연결을 확인해주세요.'}`);}
}
function parseType(value) { const v=canonical(value);if(v.includes('자동')||v==='auto')return'auto';if(v.includes('수동')||v==='manual')return'manual';return'unclassified'; }

function updatePhotoQueue() {
  const queue=$('page-queue');
  const thumbnails=state.pages.map((page,index)=>`<div class="page-thumb"><img src="${page.url}" alt="주문장 ${index+1}페이지"><span>${index+1}</span></div>`).join('');
  queue.innerHTML=thumbnails;$('camera-queue').innerHTML=thumbnails;
  if(state.pages.length){const latest=state.pages.at(-1);state.image=latest.blob;state.imageUrl=latest.url;$('photo-preview').src=latest.url;$('photo-name').textContent=`주문장 ${state.pages.length}장 대기 중`;$('photo-actions').classList.add('hidden');$('crop-area').classList.remove('hidden');}
  $('camera-analyze').disabled=!state.pages.length;
  $('camera-status').textContent=`촬영한 페이지 ${state.pages.length}장 · 앞면·뒷면을 차례로 찍으세요.`;
}
function setImage(blob,name='주문장 사진') {
  if(!blob||!blob.type?.startsWith('image/'))return toast('이미지 파일을 선택해주세요.');
  const page={blob,name,url:URL.createObjectURL(blob)};state.pages.push(page);state.readyToAnalyze=true;updatePhotoQueue();refreshOrders();
}
function stopCamera() { if(state.cameraStream){state.cameraStream.getTracks().forEach(track=>track.stop());state.cameraStream=null;}$('camera-video').srcObject=null; }
function canFallbackCamera(error) { return ['OverconstrainedError','ConstraintNotSatisfiedError','NotFoundError','TypeError'].includes(error?.name); }
async function connectCamera() {
  stopCamera();
  let stream;
  try {
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{exact:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false});
  } catch(error) {
    if(!canFallbackCamera(error))throw error;
    try {
      stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
    } catch(fallbackError) {
      if(!canFallbackCamera(fallbackError))throw fallbackError;
      stream=await navigator.mediaDevices.getUserMedia({video:true,audio:false});
    }
  }
  state.cameraStream=stream;$('camera-video').srcObject=stream;await $('camera-video').play();
}
async function startCamera() {
  if(!navigator.mediaDevices?.getUserMedia){$('camera-status').textContent='이 브라우저는 카메라 촬영을 지원하지 않습니다. 이미지 파일 업로드를 사용하세요.';$('camera-dialog').showModal();return;}
  try{$('camera-dialog').showModal();$('camera-status').textContent='후면 카메라 연결 중…';await connectCamera();$('camera-status').textContent='주문장을 화면에 맞춘 뒤 촬영하세요.';}
  catch(e){$('camera-status').textContent=`카메라를 열지 못했습니다: ${e.message}. 브라우저 권한을 확인하거나 이미지 파일을 선택하세요.`;stopCamera();}
}
function scanCodeVariants(value) {
  const raw=String(value||'').trim();const code=/^\d{13,14}$/.test(raw)?raw:'';const variants=new Set(code?[code]:[]);
  if(/^0\d{13}$/.test(code))variants.add(code.slice(1));
  if(/^\d{13}$/.test(code))variants.add(`0${code}`);
  return variants;
}
function extractScannedCode(raw) {
  const text=String(raw||'').trim().replace(/^\]d2/i,'');
  const gs1=text.match(/\(01\)\s*(\d{14})|(?:^|\x1d)01(\d{14})|\/01\/(\d{14})(?:\/|$)/);
  if(gs1)return gs1[1]||gs1[2]||gs1[3];
  return text.match(/(?:^|\D)(\d{14})(?=\D|$)/)?.[1]
    ||text.match(/(?:^|\D)(\d{13})(?=\D|$)/)?.[1]
    ||text;
}
function findProductByScanCode(code) {
  const variants=scanCodeVariants(code);
  return state.master.find(product=>variants.has(String(product.code||'').replace(/\D/g,'')))||null;
}
function addScannedProduct(product,scanCode) {
  const variants=scanCodeVariants(product.code||scanCode);
  let order=state.orders.find(item=>item.workDate===todayLocal()&&(item.productId===product.id||[...scanCodeVariants(item.code)].some(code=>variants.has(code))));
  if(order){order.quantity=Math.max(1,Number(order.quantity)||1)+1;order.status='검토 필요';order.updatedAt=new Date().toISOString();}
  else {
    const pack=product.packs.length===1?product.packs[0]:'';
    order={id:crypto.randomUUID(),productId:product.id,code:product.code||scanCode,name:product.name,pack,quantity:1,supplier:product.supplier||'',customSupplier:'',customSupplierActive:false,customPack:pack,customPackActive:false,orderType:product.orderType||'unclassified',status:'검토 필요',compareStatus:'',workDate:todayLocal(),sourceDevice:getDeviceId(),updatedAt:new Date().toISOString()};
    state.orders.push(order);
  }
  saveOrders([order.id]);refreshOrders();
  setBarcodeStatus(`${product.name} · ${order.quantity}개 주문에 반영됨`,2200);
  toast(`${product.name} 주문 수량 ${order.quantity}개`);
}
function stopBarcodeScanner() {
  clearTimeout(state.barcodeScanTimer);state.barcodeScanTimer=null;state.barcodeStarting=false;
  try{state.barcodeControls?.stop();}catch{}
  state.barcodeControls=null;
  const video=$('barcode-video');const stream=video.srcObject;
  if(stream?.getTracks)stream.getTracks().forEach(track=>track.stop());
  video.pause();video.srcObject=null;
  state.barcodeDetector=null;state.barcodeEngine='';state.barcodeZoomRange=null;state.barcodeTorchOn=false;$('barcode-torch').hidden=true;$('barcode-torch').setAttribute('aria-pressed','false');$('barcode-torch').textContent='🔦 플래시 켜기';$('barcode-zoom-controls').hidden=true;$('barcode-snapshot').disabled=true;
  document.querySelectorAll('[data-barcode-zoom]').forEach(button=>{button.disabled=false;button.setAttribute('aria-pressed','false');});
}
function setBarcodeStatus(message,holdMs=0) {
  $('barcode-status').textContent=message;
  state.barcodeStatusHoldUntil=Math.max(state.barcodeStatusHoldUntil,Date.now()+holdMs);
}
function barcodeScanningStatus() {
  const video=$('barcode-video'),track=video.srcObject?.getVideoTracks?.()[0],settings=track?.getSettings?.()||{};
  const width=video.videoWidth||settings.width,height=video.videoHeight||settings.height;
  return `${state.barcodeEngine} · ${width&&height?`${width}×${height}`:'해상도 확인 중'} · 스캔 중`;
}
function updateBarcodeScanningStatus() {
  if(Date.now()>=state.barcodeStatusHoldUntil)$('barcode-status').textContent=barcodeScanningStatus();
}
async function openBarcodeCameraStream() {
  const attempts=[
    {video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false},
    {video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},audio:false},
    {video:true,audio:false}
  ];
  let lastError;
  for(const constraints of attempts){try{return await navigator.mediaDevices.getUserMedia(constraints);}catch(error){lastError=error;}}
  throw lastError||Error('카메라에 연결할 수 없습니다.');
}
async function configureBarcodeCamera(stream) {
  const track=stream.getVideoTracks()[0],capabilities=track?.getCapabilities?.()||{};
  if(Array.isArray(capabilities.focusMode)&&capabilities.focusMode.includes('continuous')){
    try{await track.applyConstraints({advanced:[{focusMode:'continuous'}]});}catch{}
  }
  const torch=$('barcode-torch');
  if(capabilities.torch){torch.hidden=false;torch.disabled=false;}else{torch.hidden=true;torch.disabled=true;}
  const zoom=capabilities.zoom;
  if(zoom&&Number.isFinite(zoom.max)){
    state.barcodeZoomRange={min:Number.isFinite(zoom.min)?zoom.min:1,max:zoom.max};$('barcode-zoom-controls').hidden=false;
    document.querySelectorAll('[data-barcode-zoom]').forEach(button=>{const value=Number(button.dataset.barcodeZoom);button.disabled=value<state.barcodeZoomRange.min||value>state.barcodeZoomRange.max;});
    const defaultZoom=Math.max(state.barcodeZoomRange.min,Math.min(2,state.barcodeZoomRange.max));
    await applyBarcodeZoom(defaultZoom);
  }else $('barcode-zoom-controls').hidden=true;
}
async function applyBarcodeZoom(value) {
  const track=$('barcode-video').srcObject?.getVideoTracks?.()[0];if(!track||!state.barcodeZoomRange)return;
  const zoom=Math.max(state.barcodeZoomRange.min,Math.min(value,state.barcodeZoomRange.max));
  try{
    await track.applyConstraints({advanced:[{zoom}]});
    document.querySelectorAll('[data-barcode-zoom]').forEach(button=>button.setAttribute('aria-pressed',String(Number(button.dataset.barcodeZoom)===zoom)));
  }catch(error){setBarcodeStatus(`카메라 확대를 변경할 수 없습니다: ${error.message||'카메라 설정을 확인하세요.'}`,1800);}
}
async function toggleBarcodeTorch() {
  const track=$('barcode-video').srcObject?.getVideoTracks?.()[0];if(!track)return;
  const next=!state.barcodeTorchOn;
  try{
    await track.applyConstraints({advanced:[{torch:next}]});state.barcodeTorchOn=next;
    const button=$('barcode-torch');button.setAttribute('aria-pressed',String(next));button.textContent=next?'🔦 플래시 끄기':'🔦 플래시 켜기';
  }catch(error){$('barcode-status').textContent=`플래시를 변경할 수 없습니다: ${error.message||'카메라 설정을 확인하세요.'}`;}
}
async function createNativeBarcodeDetector() {
  if(typeof window.BarcodeDetector!=='function')return null;
  try{
    const supported=await window.BarcodeDetector.getSupportedFormats();
    const preferred=['data_matrix','qr_code','ean_13','ean_8','code_128'];
    const formats=preferred.filter(format=>supported.includes(format));
    if(!['data_matrix','qr_code','ean_13'].every(format=>formats.includes(format)))return null;
    return new window.BarcodeDetector({formats});
  }catch{return null;}
}
function getBarcodeScanCanvas() {
  const video=$('barcode-video');if(!video.videoWidth||!video.videoHeight)return null;
  const side=Math.min(video.videoWidth,video.videoHeight)*.72;
  $('barcode-aim-guide').style.width=`${Math.min(video.clientWidth,video.clientHeight)*.72}px`;
  if(!state.barcodeCanvas)state.barcodeCanvas=document.createElement('canvas');
  const canvas=state.barcodeCanvas,size=Math.max(720,Math.min(1080,Math.round(side)));
  if(canvas.width!==size||canvas.height!==size){canvas.width=size;canvas.height=size;}
  const context=canvas.getContext('2d',{willReadFrequently:true});if(!context)return null;
  context.drawImage(video,(video.videoWidth-side)/2,(video.videoHeight-side)/2,side,side,0,0,size,size);
  return canvas;
}
function makeInvertedBarcodeCanvas(canvas) {
  if(!state.barcodeInvertedCanvas)state.barcodeInvertedCanvas=document.createElement('canvas');
  const inverted=state.barcodeInvertedCanvas;
  if(inverted.width!==canvas.width||inverted.height!==canvas.height){inverted.width=canvas.width;inverted.height=canvas.height;}
  const context=inverted.getContext('2d',{willReadFrequently:true});if(!context)return null;
  const pixels=canvas.getContext('2d',{willReadFrequently:true}).getImageData(0,0,canvas.width,canvas.height);
  for(let i=0;i<pixels.data.length;i+=4){pixels.data[i]=255-pixels.data[i];pixels.data[i+1]=255-pixels.data[i+1];pixels.data[i+2]=255-pixels.data[i+2];}
  context.putImageData(pixels,0,0);return inverted;
}
async function detectBarcodeFromCanvas(canvas) {
  if(!state.barcodeDetector)return null;
  try{return (await state.barcodeDetector.detect(canvas))?.[0]?.rawValue||null;}catch{return null;}
}
function decodeBarcodeWithZxing(canvas) {
  if(!state.barcodeReader||!canvas)return null;
  try{return state.barcodeReader.decodeFromCanvas(canvas)?.getText()||null;}catch{return null;}
}
function scheduleNativeBarcodeScan() {
  clearTimeout(state.barcodeScanTimer);
  state.barcodeScanTimer=setTimeout(async()=>{
    const video=$('barcode-video');if(!$('barcode-dialog').open||!video.srcObject||state.pendingBarcodeCode)return;
    state.barcodeLastScanAt=Date.now();const canvas=getBarcodeScanCanvas();let recognized=null;state.barcodeFrameCount++;
    if(canvas){recognized=await detectBarcodeFromCanvas(canvas);if(!recognized&&state.barcodeReader&&(!state.barcodeDetector||state.barcodeFrameCount%3===0))recognized=decodeBarcodeWithZxing(canvas);}
    if(recognized)acceptBarcodeText(recognized);
    if(video.srcObject&&$('barcode-dialog').open&&!state.pendingBarcodeCode){updateBarcodeScanningStatus();scheduleNativeBarcodeScan();}
  },Math.max(0,150-(Date.now()-state.barcodeLastScanAt)));
}
async function loadZxingBarcodeReader() {
  const [{BrowserMultiFormatReader},{BarcodeFormat,DecodeHintType}]=await Promise.all([
    import('https://esm.sh/@zxing/browser@0.1.5?bundle'),import('https://esm.sh/@zxing/library@0.21.3?bundle')
  ]);
  if(!state.barcodeReader){
    const hints=new Map();hints.set(DecodeHintType.TRY_HARDER,true);hints.set(DecodeHintType.POSSIBLE_FORMATS,[BarcodeFormat.DATA_MATRIX,BarcodeFormat.QR_CODE,BarcodeFormat.EAN_13,BarcodeFormat.EAN_8,BarcodeFormat.CODE_128]);
    state.barcodeReader=new BrowserMultiFormatReader(hints,{delayBetweenScanAttempts:100,delayBetweenScanSuccess:100});
  }
}
async function readCurrentBarcodeFrame() {
  const button=$('barcode-snapshot'),liveCanvas=getBarcodeScanCanvas();if(!liveCanvas)return setBarcodeStatus('카메라 화면을 준비하고 있습니다.');
  const canvas=document.createElement('canvas');canvas.width=liveCanvas.width;canvas.height=liveCanvas.height;canvas.getContext('2d').drawImage(liveCanvas,0,0);
  button.disabled=true;setBarcodeStatus('현재 화면 판독 중…');
  try{
    let recognized=await detectBarcodeFromCanvas(canvas);
    if(!recognized)recognized=decodeBarcodeWithZxing(canvas);
    if(!recognized)recognized=decodeBarcodeWithZxing(makeInvertedBarcodeCanvas(canvas));
    if(recognized)acceptBarcodeText(recognized);
    else setBarcodeStatus('중앙 영역에서 코드를 찾지 못했습니다. 화면을 맞추고 다시 시도해 주세요.',2000);
  }finally{button.disabled=!$('barcode-video').srcObject;}
}
function acceptBarcodeText(raw) {
  const code=extractScannedCode(raw);
  if(!code){$('barcode-status').textContent='코드를 읽지 못했습니다. 바코드를 화면에 맞춰 주세요.';return;}
  if(code===state.lastBarcodeCode){clearTimeout(state.barcodeResetTimer);state.barcodeResetTimer=setTimeout(()=>{state.lastBarcodeCode='';},1100);return;}
  if(navigator.vibrate)navigator.vibrate(80);
  state.lastBarcodeCode=code;clearTimeout(state.barcodeResetTimer);state.barcodeResetTimer=setTimeout(()=>{state.lastBarcodeCode='';},1100);
  const product=findProductByScanCode(code);
  if(product){addScannedProduct(product,code);return;}
  state.pendingBarcodeCode=code;stopBarcodeScanner();$('barcode-new-code').value=code;$('barcode-new-name').value='';$('barcode-new-pack').value='';$('barcode-new-mode').value='';$('barcode-new-form').classList.remove('hidden');setBarcodeStatus(`마스터에 없는 코드: ${code} · 정보를 등록해 주세요.`,2200);$('barcode-new-name').focus();
}
async function startBarcodeScanner() {
  if(state.barcodeStarting||state.barcodeControls||!$('barcode-dialog').open)return;
  if(!navigator.mediaDevices?.getUserMedia){$('barcode-status').textContent='이 브라우저에서 카메라를 사용할 수 없습니다.';return;}
  state.barcodeStarting=true;
  try{
    state.barcodeStatusHoldUntil=0;setBarcodeStatus('스캐너 준비 중…');
    const stream=await openBarcodeCameraStream();
    if(!$('barcode-dialog').open||state.pendingBarcodeCode){stream.getTracks().forEach(track=>track.stop());return;}
    const video=$('barcode-video');video.srcObject=stream;await configureBarcodeCamera(stream);await video.play();
    if(!video.videoWidth)await Promise.race([new Promise(resolve=>video.addEventListener('loadedmetadata',resolve,{once:true})),new Promise(resolve=>setTimeout(resolve,2000))]);
    if(!$('barcode-dialog').open||!video.srcObject)return;
    state.barcodeDetector=await createNativeBarcodeDetector();
    try{await loadZxingBarcodeReader();}catch(error){if(!state.barcodeDetector)throw error;}
    if(!$('barcode-dialog').open||!video.srcObject)return;
    state.barcodeFrameCount=0;state.barcodeEngine=state.barcodeDetector?(state.barcodeReader?'내장 + ZXing':'내장 스캐너'):'ZXing';
    $('barcode-snapshot').disabled=false;updateBarcodeScanningStatus();scheduleNativeBarcodeScan();
  }catch(error){stopBarcodeScanner();setBarcodeStatus(`스캐너를 시작할 수 없습니다: ${error.message||'카메라 권한을 확인하세요.'}`);}
  finally{state.barcodeStarting=false;}
}
function openBarcodeScanner() {
  $('barcode-new-form').classList.add('hidden');$('barcode-dialog').showModal();startBarcodeScanner();
}
function resumeBarcodeScanner() {
  state.pendingBarcodeCode='';$('barcode-new-form').reset();$('barcode-new-form').classList.add('hidden');startBarcodeScanner();
}
function saveUnknownBarcodeProduct(event) {
  event.preventDefault();
  const code=state.pendingBarcodeCode,name=$('barcode-new-name').value.trim(),pack=$('barcode-new-pack').value.trim(),orderType=$('barcode-new-mode').value;
  if(!code||!name||!pack||!['unclassified','auto','manual'].includes(orderType))return;
  let product=findProductByScanCode(code);
  if(!product){product=normalizeProduct({code,name,packs:[pack],orderType});state.master.push(product);saveMaster([product.id]);}
  addScannedProduct(product,code);state.pendingBarcodeCode='';state.lastBarcodeCode=code;clearTimeout(state.barcodeResetTimer);state.barcodeResetTimer=setTimeout(()=>{state.lastBarcodeCode='';},1100);$('barcode-new-form').reset();$('barcode-new-form').classList.add('hidden');startBarcodeScanner();
}
function captureCamera() { const video=$('camera-video');if(!video.videoWidth)return toast('카메라 화면이 준비될 때까지 기다려주세요.');const canvas=document.createElement('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight;canvas.getContext('2d').drawImage(video,0,0);canvas.toBlob(blob=>{if(blob)setImage(blob,`웹캠-${new Date().toISOString().slice(0,16).replace(/[:T]/g,'-')}-${state.pages.length+1}.jpg`);},'image/jpeg',.92); }
function croppedBlob(page) { return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>{const h=Math.max(1,Math.round(img.naturalHeight*state.cropHeight/100));const scale=Math.min(1,1800/img.naturalWidth);const canvas=document.createElement('canvas');canvas.width=Math.round(img.naturalWidth*scale);canvas.height=Math.round(h*scale);canvas.getContext('2d').drawImage(img,0,0,img.naturalWidth,h,0,0,canvas.width,canvas.height);canvas.toBlob(b=>b?resolve(b):reject(Error('이미지 처리에 실패했습니다.')),'image/jpeg',.9);};img.onerror=()=>reject(Error('이미지를 열 수 없습니다.'));img.src=page.url;}); }
function blobDataUrl(blob) { return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result));r.onerror=reject;r.readAsDataURL(blob);}); }
async function openAiVision(blob,prompt) {
  const key=localStorage.getItem(API_KEY);if(!key)throw Error('설정에서 OpenAI API 키를 입력해주세요.');const blobs=Array.isArray(blob)?blob:[blob];const images=await Promise.all(blobs.map(blobDataUrl));
  const content=[{type:'text',text:`이미지 ${images.length}장에 보이는 주문 품목과 보험코드를 모두 추출하세요. 페이지 간 중복 행도 빠뜨리지 마세요.`},...images.map(url=>({type:'image_url',image_url:{url,detail:'high'}}))];
  const response=await fetch('https://api.openai.com/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${key}`},body:JSON.stringify({model:'gpt-4o-mini',temperature:0,response_format:{type:'json_object'},messages:[{role:'system',content:prompt},{role:'user',content}]})});
  if(!response.ok){const body=await response.json().catch(()=>({}));throw Error(body.error?.message||`OpenAI 요청 실패 (${response.status})`);}const result=await response.json();return JSON.parse(result.choices?.[0]?.message?.content||'{}');
}
async function analyze() {
  const key=localStorage.getItem(API_KEY);if(!key)return toast('설정에서 API 키를 입력해주세요.');if(!state.pages.length)return toast('주문장 사진을 촬영하거나 선택해주세요.');
  state.isAnalyzing=true;updateBottomBar();$('analyze-status').textContent='주문장 판독 중…';
  try{const images=await Promise.all(state.pages.map(croppedBlob));const data=await openAiVision(images,`약국 주문장 판독기입니다. 전달된 모든 페이지를 하나의 주문장으로 보고 각 페이지의 모든 품목을 빠짐없이 추출하세요. 카탈로그 안의 품목과 비교하세요. 모르는 품목은 절대 임의 매칭하지 말고 주문명 그대로 반환하며 needs_review=true로 지정하세요. JSON만 반환: {"items":[{"code":"보험코드 또는 빈 문자열","name":"약품명","pack":"규격 또는 빈 문자열","quantity":1,"confidence":0.0,"needs_review":true}]}. 카탈로그: ${JSON.stringify(state.master.map(p=>({code:p.code,name:p.name,aliases:p.aliases,packs:p.packs,orderType:p.orderType,supplier:p.supplier})))}`);
    state.orders=(Array.isArray(data.items)?data.items:[]).map(item=>{const p=findProduct(item);const pack=String(item.pack||'').trim();const qty=Number(item.quantity);return{id:crypto.randomUUID(),productId:p?.id||'',code:p?.code||String(item.code||'').trim(),name:p?.name||String(item.name||'').trim(),pack,quantity:Number.isInteger(qty)&&qty>0?qty:1,supplier:p?.supplier||'',customSupplier:'',customSupplierActive:false,customPack:pack,customPackActive:false,orderType:p?.orderType||'unclassified',status:'검토 필요',compareStatus:'',workDate:todayLocal(),sourceDevice:getDeviceId(),updatedAt:new Date().toISOString()};});
    saveOrders(state.orders.map(o=>o.id));
    state.readyToAnalyze=false;refreshOrders();$('analyze-status').textContent=`${state.orders.length}개 항목 판독 완료 · 미분류 ${state.orders.filter(o=>o.orderType==='unclassified').length}개`;if(!state.orders.length)toast('주문 항목을 찾지 못했습니다. 사진을 확인해주세요.');
  }catch(e){state.readyToAnalyze=true;refreshOrders();$('analyze-status').textContent='판독 실패';toast(e.message);}finally{state.isAnalyzing=false;updateBottomBar();}
}

function namesFromCsv(text) { const rows=parseCsv(text);if(rows.length<2)return[];const headers=rows[0].map(canonical);const nameIdx=headerIndex(headers,['약품명','제품명','품목명','약품','name','drugname']);const codeIdx=headerIndex(headers,['보험코드','약품코드','코드','code','drugcode']);return rows.slice(1).map(r=>({name:nameIdx>=0?r[nameIdx]||'':r.join(' '),code:codeIdx>=0?r[codeIdx]||'':''})).filter(x=>x.name||x.code); }
function compareOrders(names) {
  state.erpNames=names;const auto=state.orders.filter(o=>o.orderType==='auto');
  auto.forEach(o=>{const n=canonical(o.name),c=canonical(o.code);const found=names.some(x=>(c&&canonical(x.code).includes(c))||(n&&canonical(x.name).includes(n))||(canonical(x.name)&&n&&n.includes(canonical(x.name))));o.compareStatus=found?'주문 확인됨':'누락 의심';});
  refreshOrders();const missing=auto.filter(o=>o.compareStatus==='누락 의심').length;$('compare-status').textContent=`자동 품목 ${auto.length}개 중 주문 확인 ${auto.length-missing}개 · 누락 의심 ${missing}개`;
}

function isPersistedTextEditor(target) { return target instanceof HTMLElement&&target.matches('.master-packs,.master-supplier,[data-field="customPack"],[data-field="customSupplier"]'); }
function scheduleFieldCommit(target) {
  if(!isPersistedTextEditor(target)||state.composing)return;
  clearTimeout(state.fieldCommitTimers.get(target));
  state.fieldCommitTimers.set(target,setTimeout(()=>{
    state.fieldCommitTimers.delete(target);
    if(target.isConnected&&!state.composing)target.dispatchEvent(new Event('change',{bubbles:true}));
  },500));
}
function bindCompositionGuards() {
  document.addEventListener('input',event=>scheduleFieldCommit(event.target));
  document.addEventListener('change',event=>{const timer=state.fieldCommitTimers.get(event.target);if(timer){clearTimeout(timer);state.fieldCommitTimers.delete(event.target);}});
  document.addEventListener('compositionstart',event=>{if(!isEditableField(event.target))return;state.composing=true;state.composingTarget=event.target;clearTimeout(state.uiFlushTimer);});
  document.addEventListener('compositionend',event=>{if(!isEditableField(event.target))return;state.composing=false;state.composingTarget=null;state.compositionQuietUntil=Date.now()+500;if(event.target.id==='master-search'){state.masterVisibleLimit=50;state.pendingMasterRender=false;renderMaster(true);}scheduleFieldCommit(event.target);scheduleUiFlush(500);});
  document.addEventListener('focusout',event=>{if(event.target===state.composingTarget){state.composing=false;state.composingTarget=null;}if(isEditableField(event.target))scheduleUiFlush(500);});
}
function handleMasterSearchInput(event) {
  if(event.isComposing||state.composing){state.pendingMasterRender=true;return;}
  state.masterVisibleLimit=50;
  state.pendingMasterRender=false;
  renderMaster(true);
}

function extensionMessage(event) {
  if(event.source!==window||event.origin!==window.location.origin)return;
  const data=event.data;if(!data||data.source!=='cloverorder-extension')return;
  if(data.type==='CLOVERORDER_EXTENSION_PONG'&&data.nonce===state.extensionNonce){
    const wasConnected=state.extensionConnected;state.extensionConnected=true;state.extensionLastSeen=Date.now();if(!wasConnected)updateBottomBar();return;
  }
  if(data.type==='CLOVERORDER_QUEUE_RECEIVED'){
    $('extension-status').textContent=data.ok?`확장프로그램 대기열 전달 완료 · ${data.count||0}개`:`확장프로그램 전달 실패 · ${data.error||'확장프로그램 상태 확인'}`;
    if(data.ok)toast(`${data.count||0}개 승인 항목을 도매처별 대기열로 전달했습니다.`);else toast(data.error||'확장프로그램에 전달하지 못했습니다.');
  }
}
function pingExtension(){window.postMessage({source:'cloverorder-web',type:'CLOVERORDER_EXTENSION_PING',version:1,nonce:state.extensionNonce},window.location.origin);}

function bind() {
  bindCompositionGuards();
  $('today').textContent=new Intl.DateTimeFormat('ko-KR',{year:'numeric',month:'long',day:'numeric',weekday:'short'}).format(new Date());
  $('order-range').value=state.orderRange;$('order-range').onchange=e=>{state.orderRange=e.target.value==='today'?'today':'recent';localStorage.setItem(ORDER_RANGE_KEY,state.orderRange);refreshOrders();};
  window.addEventListener('message',extensionMessage);pingExtension();setInterval(()=>{if(state.extensionConnected&&Date.now()-state.extensionLastSeen>25000){state.extensionConnected=false;updateBottomBar();}pingExtension();},10000);
  setTimeout(()=>{if(!state.extensionConnected)$('extension-status').textContent='확장프로그램 미연결 · 설치 안내 확인';},3500);
  document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>{document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('active',x===b));document.querySelectorAll('.view').forEach(x=>x.classList.toggle('active',x.id===`${b.dataset.view}-view`));});
  $('settings-open').onclick=()=>{$('api-key').value=localStorage.getItem(API_KEY)||'';$('supabase-url').value=state.syncConfig.url;$('supabase-key').value=state.syncConfig.anonKey;$('supabase-room').value=state.syncConfig.roomKey;$('settings-dialog').showModal();};
  document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>$(b.dataset.close).close());
  $('add-order-open').onclick=()=>{$('quick-order-form').reset();$('quick-order-quantity').value='1';$('quick-order-type').value='unclassified';$('quick-order-dialog').showModal();$('quick-order-name').focus();};
  $('quick-order-form').onsubmit=addQuickOrder;
  $('settings-form').onsubmit=e=>{e.preventDefault();const v=$('api-key').value.trim();if(v)localStorage.setItem(API_KEY,v);else localStorage.removeItem(API_KEY);saveSyncConfig();$('settings-dialog').close();updateBottomBar();toast(v?'설정을 이 브라우저에 저장했습니다.':'설정을 저장했습니다.');};
  $('sync-now').onclick=()=>saveSyncConfig();
  $('delete-key').onclick=()=>{localStorage.removeItem(API_KEY);$('api-key').value='';updateBottomBar();toast('저장된 API 키를 삭제했습니다.');};
  $('toggle-key').onclick=()=>{$('api-key').type=$('api-key').type==='password'?'text':'password';$('toggle-key').textContent=$('api-key').type==='password'?'표시':'숨기기';};
  $('add-product').onclick=()=>openProduct();
  $('master-more').onclick=()=>{state.masterVisibleLimit+=50;renderMaster(true);};
  $('clear-master').onclick=clearMaster;
  $('product-form').onsubmit=e=>{e.preventDefault();const id=$('product-id').value||crypto.randomUUID();const product=normalizeProduct({id,code:$('product-code').value,name:$('product-name').value,aliases:$('product-aliases').value,packs:$('product-packs').value,orderType:$('product-type').value,supplier:$('product-supplier').value,updatedAt:new Date().toISOString()});const i=state.master.findIndex(x=>x.id===id);if(i<0)state.master.push(product);else state.master[i]=product;saveMaster([id]);$('product-dialog').close();toast('전체 약품 마스터에 저장했습니다.');};
  $('master-search').oninput=handleMasterSearchInput;$('export-master').onclick=exportMaster;$('export-master-csv').onclick=exportMasterCsv;
  $('import-master').onclick=()=>{$('import-file').value='';$('import-file').click();};$('import-file').onchange=e=>e.target.files[0]&&importMaster(e.target.files[0]);
  $('camera-button').onclick=startCamera;$('camera-capture').onclick=captureCamera;$('camera-analyze').onclick=()=>{if(!state.pages.length)return toast('먼저 주문장 페이지를 촬영해주세요.');$('camera-dialog').close();stopCamera();analyze();};$('camera-close').onclick=()=>{$('camera-dialog').close();stopCamera();};$('camera-dialog').addEventListener('close',stopCamera);
  $('barcode-open').onclick=openBarcodeScanner;$('barcode-close').onclick=()=>{$('barcode-dialog').close();};$('barcode-torch').onclick=toggleBarcodeTorch;$('barcode-snapshot').onclick=readCurrentBarcodeFrame;document.querySelectorAll('[data-barcode-zoom]').forEach(button=>button.onclick=()=>applyBarcodeZoom(Number(button.dataset.barcodeZoom)));$('barcode-resume').onclick=resumeBarcodeScanner;$('barcode-new-form').onsubmit=saveUnknownBarcodeProduct;$('barcode-dialog').addEventListener('close',()=>{stopBarcodeScanner();state.pendingBarcodeCode='';$('barcode-new-form').classList.add('hidden');});
  $('album-button').onclick=()=>$('album-input').click();$('album-input').onchange=e=>{[...e.target.files].forEach(file=>setImage(file,file.name));e.target.value='';};
  $('dropzone').ondragover=e=>{e.preventDefault();$('dropzone').classList.add('dragover');};$('dropzone').ondragleave=()=>$('dropzone').classList.remove('dragover');$('dropzone').ondrop=e=>{e.preventDefault();$('dropzone').classList.remove('dragover');[...e.dataTransfer.files].forEach(file=>setImage(file,file.name));};
  $('clear-photo').onclick=()=>{state.pages.forEach(page=>URL.revokeObjectURL(page.url));state.pages=[];state.image=null;state.readyToAnalyze=false;state.imageUrl='';$('album-input').value='';$('crop-area').classList.add('hidden');$('photo-actions').classList.remove('hidden');updatePhotoQueue();refreshOrders();};
  $('crop-height').oninput=e=>{state.cropHeight=Number(e.target.value);$('photo-preview').style.clipPath=`inset(0 0 ${100-state.cropHeight}% 0)`;$('photo-preview').style.height=`${350*state.cropHeight/100}px`;};$('reset-crop').onclick=()=>{$('crop-height').value=100;state.cropHeight=100;$('photo-preview').style.clipPath='';$('photo-preview').style.height='';};
  $('analyze-button').onclick=analyze;$('export-csv').onclick=exportOrders;$('copy-approved').onclick=copyApproved;
  $('send-manual').onclick=()=>{const orders=approvedManual();if(!orders.length)return toast('승인된 수동주문 항목이 없습니다.');if(!state.extensionConnected)return toast('확장프로그램을 설치한 뒤 다시 시도해주세요.');const payload={source:'cloverorder-web',type:'CLOVERORDER_APPROVED_MANUAL_ORDERS',version:1,nonce:state.extensionNonce,orders:orders.map(o=>{const product=state.master.find(p=>p.id===o.productId);return{code:o.code,name:o.name,aliases:product?.aliases||[],pack:o.pack,packs:product?.packs||[],quantity:o.quantity,supplier:o.supplier};})};$('extension-status').textContent='확장프로그램 대기열로 전달 중…';window.postMessage(payload,window.location.origin);};
  $('compare-open').onclick=()=>$('compare-panel').classList.remove('hidden');$('compare-close').onclick=()=>$('compare-panel').classList.add('hidden');
  $('erp-csv-input').onchange=async e=>{const file=e.target.files[0];if(!file)return;try{state.erpNames=namesFromCsv(await file.text());$('compare-run').disabled=!state.erpNames.length;$('compare-status').textContent=`${state.erpNames.length}개 품목 행을 읽었습니다.`;}catch(err){toast(`CSV 읽기 실패: ${err.message}`);}};
  $('erp-image-input').onchange=async e=>{const file=e.target.files[0];if(!file)return;$('compare-run').disabled=true;$('compare-status').textContent='화면 캡처에서 품목을 읽는 중…';try{const result=await openAiVision(file,'3초ERP 주문내역 화면에서 약품명과 코드를 읽으세요. JSON만 반환: {"items":[{"name":"약품명","code":"코드 또는 빈 문자열"}]}');state.erpNames=(result.items||[]).map(x=>({name:String(x.name||''),code:String(x.code||'')})).filter(x=>x.name||x.code);$('compare-run').disabled=!state.erpNames.length;$('compare-status').textContent=`화면 캡처에서 ${state.erpNames.length}개 품목을 읽었습니다.`;}catch(err){$('compare-status').textContent=err.message;toast(err.message);}};
  $('compare-run').onclick=()=>compareOrders(state.erpNames);
  window.addEventListener('focus',()=>{if(state.syncClient)syncNow();});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&state.syncClient)syncNow();});
}

bind();renderMaster();refreshOrders();updateCounts();initializeSync();
