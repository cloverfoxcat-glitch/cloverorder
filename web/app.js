const MASTER_KEY = 'cloverorder.master.v1';
const MASTER_ROOM_PREFIX = 'cloverorder.master.room.v1:';
const MASTER_ROOM_CURRENT_KEY = 'cloverorder.master.room.current.v1';
const SYNC_CONFIG_KEY = 'cloverorder.supabase.config.v1';
const ORDER_CACHE_PREFIX = 'cloverorder.orders.cache.v1:';
const ORDER_OUTBOX_PREFIX = 'cloverorder.orders.outbox.v1:';
const ORDER_TOMBSTONE_PREFIX = 'cloverorder.orders.deleted.v1:';
const ORDER_DELETE_PENDING_PREFIX = 'cloverorder.orders.delete-pending.v1:';
const CART_REQUESTS_KEY = 'cloverorder.cart-requests.v1';
const CART_REQUEST_TTL_MS = 10 * 60 * 1000;
const DEVICE_KEY = 'cloverorder.device.id.v1';
const SERIAL_PORT_INFO_KEY = 'cloverorder.serial-port-info.v1';
const SERIAL_BAUD_RATE_KEY = 'cloverorder.serial-baud-rate.v1';
const SUPPLIER_RULES_KEY = 'cloverorder.supplier-rules.v1';
const SUPPLIER_PRIORITY_KEY = 'cloverorder.supplier-priority.v1';
const SUPPLIER_PRIORITY_VERSION_KEY = 'cloverorder.supplier-priority.version.v1';
const SUPPLIER_PRIORITY_UPDATED_KEY = 'cloverorder.supplier-priority.updated.v1';
const BARCODE_PACKS_KEY = 'cloverorder.barcode-packs.v1';
const BARCODE_PACK_VERIFIED_KEY = 'cloverorder.barcode-pack-verified.v1';
const PRODUCT_MANUFACTURERS_KEY = 'cloverorder.product-manufacturers.v1';
const PACK_PRODUCT_SETTINGS_KEY = 'cloverorder.pack-product-settings.v1';
const UNIT_PRICES_KEY = 'cloverorder.unit-prices.v1';
const SUPPLIER_MATCH_MAPPINGS_KEY = 'cloverorder.supplier-match-mappings.v1';
const MANUAL_WHOLESALERS_KEY = 'cloverorder.manual-wholesalers.v1';
const CART_HISTORY_KEY = 'cloverorder.cart-history.v1';
const CART_HISTORY_RETENTION_MS = 3 * 24 * 60 * 60 * 1000;
const CART_HISTORY_MAX_ROWS = 1000;
const SUPPLIER_PRIORITY_VERSION = '4';
const SUPPLIER_SETTINGS_MIGRATED_KEY = 'cloverorder.supplier-settings.master-migrated.v2';
const SUPPLIER_SETTINGS_PRODUCT_ID = '00000000-0000-4000-8000-00000000c10e';
const SUPPLIER_SETTINGS_MARKER = 'cloverorder.supplier-settings.v1';
const FALLBACK_SUPPLIERS = ['신덕','지오팜','티제이팜','백제약품'];
const DEFAULT_SUPPLIER_PRIORITY = [...FALLBACK_SUPPLIERS];
const EXCLUSIVE_SUPPLIER = '청원양행';
const DEFAULT_SUPABASE_URL = 'https://ktxnfcltlxzpsxkyrvdn.supabase.co';
const $ = id => document.getElementById(id);
const ORDER_TYPES = { unclassified: '미분류', auto: '자동(3초ERP)', manual: '수동(거래처 담기)', lowest_price: '일반약(최저가 비교)' };
const ORDER_SUPPLIERS = ['신덕','티제이팜','백제약품','청원양행','지오팜'];
function loadSyncConfig() { try { return { url: DEFAULT_SUPABASE_URL, anonKey: '', roomKey: 'clover', ...JSON.parse(localStorage.getItem(SYNC_CONFIG_KEY) || '{}') }; } catch { return { url: DEFAULT_SUPABASE_URL, anonKey: '', roomKey: 'clover' }; } }
function todayLocal() { const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const get=t=>parts.find(x=>x.type===t)?.value;return `${get('year')}-${get('month')}-${get('day')}`; }
function loadCartHistory() { try { const stored=JSON.parse(localStorage.getItem(CART_HISTORY_KEY)||'[]'),rows=Array.isArray(stored)?stored.filter(row=>row&&Number.isFinite(Number(row.timestamp))&&Date.now()-Number(row.timestamp)<CART_HISTORY_RETENTION_MS).slice(0,CART_HISTORY_MAX_ROWS):[];if(rows.length!==(Array.isArray(stored)?stored.length:0))localStorage.setItem(CART_HISTORY_KEY,JSON.stringify(rows));return rows; } catch { return []; } }
function displayTodayDate() { const dateParts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'numeric',day:'numeric'}).formatToParts(new Date()),get=type=>Number(dateParts.find(part=>part.type===type)?.value);const weekday=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',weekday:'short'}).format(new Date());return `${get('year')}.${get('month')}.${get('day')} ${weekday}`; }
function isTodayOrderDate(date) { return typeof date==='string'&&date===todayLocal(); }
function isPendingOrder(order) { return !order?.cartedAt&&!/^장바구니 담기 완료(?:\s|$)/.test(String(order?.status||'')); }
function shouldShowOrderOnTodayScreen(order) { const date=String(order?.workDate||''),today=todayLocal();return date===today||(/^\d{4}-\d{2}-\d{2}$/.test(date)&&date<today&&isPendingOrder(order)); }
function insuranceCodeDigits(value) { return String(value||'').normalize('NFKC').replace(/\D/g,'').replace(/^0+(?=\d)/,''); }
function productCodeKey(value) { const key=canonical(String(value||'').normalize('NFKC'));return /^\d+$/.test(key)?insuranceCodeDigits(key):key; }
function normalizeOrderPack(value) { return String(value??'').normalize('NFKC').trim(); }
function normalizeStoredOrder(order) { if(!order)return order;const normalized={...order,pack:normalizeOrderPack(order.pack)};if(!/^\d{6,}$/.test(insuranceCodeDigits(order.code)))return normalized;return {...normalized,lowestPriceCompare:false,orderType:order.orderType==='lowest_price'?'manual':order.orderType}; }
function loadCachedOrders(roomKey) { try { const rows=JSON.parse(localStorage.getItem(`${ORDER_CACHE_PREFIX}${roomKey}`)||'[]');return Array.isArray(rows)?rows.filter(shouldShowOrderOnTodayScreen).map(order=>({...normalizeStoredOrder(order),lastAddedAt:Number(order.lastAddedAt)||Date.parse(order.createdAt||order.updatedAt||'')||Date.now()})):[]; } catch { return []; } }
function loadOrderOutboxState(roomKey) { try { const stored=JSON.parse(localStorage.getItem(`${ORDER_OUTBOX_PREFIX}${roomKey}`)||'null');if(Array.isArray(stored))return{pending:stored.map(row=>row?.order?row:{id:row?.id,revision:'legacy',order:row}),incoming:[]};return{pending:Array.isArray(stored?.pending)?stored.pending:[],incoming:Array.isArray(stored?.incoming)?stored.incoming:[]}; } catch { return{pending:[],incoming:[]}; } }
function loadPendingOrderUpserts(roomKey) { return loadOrderOutboxState(roomKey).pending.filter(row=>row.order?.id); }
function loadLocalOrders(roomKey,tombstones) { const cached=loadCachedOrders(roomKey),pending=loadPendingOrderUpserts(roomKey),pendingIds=new Set(pending.map(row=>row.order.id)),byId=new Map(cached.filter(order=>!tombstones.has(order.id)).map(order=>[order.id,order]));for(const row of pending)if(!tombstones.has(row.order.id)&&shouldShowOrderOnTodayScreen(row.order))byId.set(row.order.id,normalizeStoredOrder(row.order));const pendingRows=pending.map(row=>byId.get(row.order.id)).filter(Boolean).sort(compareIncomingOrderPlacement);return [...pendingRows,...[...byId.values()].filter(order=>!pendingIds.has(order.id))]; }
function loadIncomingOrderQueue(roomKey) { return loadOrderOutboxState(roomKey).incoming.filter(order=>order?.id).map(normalizeStoredOrder); }
function loadOrderTombstones(roomKey) { try { const ids=JSON.parse(localStorage.getItem(`${ORDER_TOMBSTONE_PREFIX}${roomKey}`)||'[]');return new Set(Array.isArray(ids)?ids.map(String):[]); } catch { return new Set(); } }
function loadPendingOrderDeletes(roomKey) { try { const ids=JSON.parse(localStorage.getItem(`${ORDER_DELETE_PENDING_PREFIX}${roomKey}`)||'[]');return new Set(Array.isArray(ids)?ids.map(String):[]); } catch { return new Set(); } }
function loadPendingCartRequests() { try { const requests=JSON.parse(localStorage.getItem(CART_REQUESTS_KEY)||'{}');return requests&&typeof requests==='object'&&!Array.isArray(requests)?requests:{}; } catch { return {}; } }
function savePendingCartRequests(requests) { localStorage.setItem(CART_REQUESTS_KEY,JSON.stringify(requests)); }
function markCartRequests(orders) { const now=Date.now(),requests=loadPendingCartRequests();for(const order of orders)requests[order.id]={expiresAt:now+CART_REQUEST_TTL_MS,supplier:normalizeOrderSupplier(order.supplier),lowestPriceCompare:orderNeedsLowestPriceCompare(order)};for(const [id,request] of Object.entries(requests))if(!Number.isFinite(Number(request?.expiresAt))||Number(request.expiresAt)<=now)delete requests[id];savePendingCartRequests(requests); }
function pendingCartRequest(orderId) { const requests=loadPendingCartRequests(),request=requests[orderId];if(!request)return null;if(!Number.isFinite(Number(request.expiresAt))||Number(request.expiresAt)<=Date.now()){delete requests[orderId];savePendingCartRequests(requests);return null;}return request; }
function clearCartRequest(orderId) { const requests=loadPendingCartRequests();if(!Object.hasOwn(requests,orderId))return;delete requests[orderId];savePendingCartRequests(requests); }
function getDeviceId() { let id=localStorage.getItem(DEVICE_KEY);if(!id){id=crypto.randomUUID();localStorage.setItem(DEVICE_KEY,id);}return id; }
const initialSyncConfig=loadSyncConfig();
const initialOrderTombstones=loadOrderTombstones(initialSyncConfig.roomKey);
const initialPendingOrderUpserts=loadPendingOrderUpserts(initialSyncConfig.roomKey);
const state = { master: loadMaster(), masterPage: 0, masterSettingsMode:false, packProductSettings:loadPackProductSettings(), deviceMode: 'desktop', orders: loadLocalOrders(initialSyncConfig.roomKey,initialOrderTombstones), monthOrders: [], monthOrdersKey: '', cartHistory: loadCartHistory(), orderTombstones: initialOrderTombstones, orderSnapshotGeneration: 0, syncConfig: initialSyncConfig, syncClient: null, syncChannel: null, syncReady: false, masterSnapshotReady: false, syncPendingMasters: new Set(), syncPendingOrders: new Set(initialPendingOrderUpserts.map(row=>row.order.id)), syncPendingDeletes: loadPendingOrderDeletes(initialSyncConfig.roomKey), syncMasterTimer: null, syncMasterQueue: Promise.resolve(), syncOrderTimer: null, syncOrderQueue: Promise.resolve(), syncOrderWaiters: [], localEchoes: { masters: new Map(), orders: new Map() }, composing: false, composingTarget: null, compositionQuietUntil: 0, deferredRemoteEvents: [], pendingMasterRender: false, pendingOrderRender: false, uiFlushTimer: null, fieldCommitTimers: new Map(), desktopBarcodeBuffer: '', desktopBarcodeLastKeyAt: 0, lastDesktopBarcodeCode: '', lastDesktopBarcodeAt: 0, serialPort: null, serialReader: null, serialBuffer: '', serialFrameTimer: null, serialDisconnectHandler: null, serialReconnectPaused: false, serialIsConnecting: false, serialReconnectInFlight: false, serialRetryTimer: null, serialAutoStartedAt: 0, scannedOrderHighlightId: '', barcodePacks: loadBarcodePacks(), barcodePackVerified: loadBarcodePackVerified(), productManufacturers: loadProductManufacturers(), unitPrices: loadUnitPrices(), supplierMatchMappings: loadSupplierMatchMappings(), manualWholesalers: loadManualWholesalers(), supplierRules: loadSupplierRules(), supplierPriority: loadSupplierPriority(), supplierPriorityQueue: Promise.resolve(), duplicatePending: null, duplicateQueue: loadIncomingOrderQueue(initialSyncConfig.roomKey), orderOutboxWriteFailed: false, extensionConnected: false, extensionVersion: '', extensionLastSeen: 0, extensionNonce: crypto.randomUUID() };
let cartHistorySaveTimer=0;
let masterCacheSaveTimer=0,orderCacheSaveTimer=0,orderRenderFrame=0,masterIndexSource=null,masterIndex={byId:new Map(),byCode:new Map(),byName:new Map()};
function buildMasterIndex(){if(masterIndexSource===state.master)return masterIndex;const byId=new Map(),byCode=new Map(),byName=new Map();for(const product of state.master){byId.set(product.id,product);const code=productCodeKey(product.code);if(code&&!byCode.has(code))byCode.set(code,product);for(const name of [product.name,...(product.aliases||[])])for(const key of medicineNameKeys(name)){const rows=byName.get(key)||[];rows.push(product);byName.set(key,rows);}}masterIndex={byId,byCode,byName};masterIndexSource=state.master;return masterIndex;}
function scheduleCartHistorySave() { clearTimeout(cartHistorySaveTimer);cartHistorySaveTimer=setTimeout(()=>{try{localStorage.setItem(CART_HISTORY_KEY,JSON.stringify(state.cartHistory));}catch{}},250); }
function cartHistoryStatus(detail,status,retrying=false,split=false) {
  if(split&&status==='carted')return '분할 담기';
  const message=String(detail||'');
  if(/토큰|token|세션.*만료/i.test(message))return '토큰 오류';
  if(/타임아웃|timeout|시간(?:이)?\s*초과/i.test(message))return '시간초과';
  if(/로딩|조회중|iframe.*(?:없|못)/i.test(message))return '로딩 오류';
  if(status==='login_required'||/로그인\s*필요|로그인\s*후/i.test(message))return '로그인 필요';
  if(/규격\s*(?:불일치|다름)|포장\s*단위\s*(?:불일치|다름)|pack\s*mismatch/i.test(message))return '규격 불일치';
  if(/검색.*(?:0\s*건|없(?:습니다|음))|결과.*0\s*건|no\s+results|no\s+data/i.test(message))return '검색 0건';
  if(retrying&&supplierFallbackReason(message))return '다음 거래처 전환';
  if(status==='carted')return '담기 완료';
  return '오류';
}
function appendCartHistory(order,supplier,status,detail,quantity=order?.quantity) {
  const supplierText=String(supplier||'').slice(0,160),timestamp=Date.now(),entry={id:crypto.randomUUID(),timestamp,date:todayLocal(),medicineName:String(order?.name||'미확인 품목').slice(0,180),code:String(order?.code||'').slice(0,80),pack:String(order?.pack||'').slice(0,80),quantity:String(quantity??''),supplier:supplierText,suppliers:DEFAULT_SUPPLIER_PRIORITY.filter(name=>supplierText===name||supplierText.includes(`${name} `)),status:String(status||'오류'),detail:String(detail||'').slice(0,1200)};
  state.cartHistory=[entry,...state.cartHistory.filter(row=>timestamp-Number(row.timestamp)<CART_HISTORY_RETENTION_MS)].slice(0,CART_HISTORY_MAX_ROWS);scheduleCartHistorySave();
  if(document.querySelector('.tab.active')?.dataset.view==='history')renderCartHistory();
}
let selectedCartSupplier='';
let selectedCartPage=0;
let cartListMode='pending';
let cartOrderSort=localStorage.getItem('cloverorder.cart-order-sort.v1')==='name'?'name':'entry';
let cartSearchQuery='';
let pendingSupplierMatchReviews=[];
let orderErrorDialogId='';
let editingUnitPriceOrderId='';
let pendingDesktopBarcodeCode='';
let cartProgressState=null;
let extensionConnectionCheck=null;

function applyDeviceMode() {
  state.deviceMode='desktop';document.body.dataset.deviceMode='desktop';
  updateBottomBar();
}
function isEditableField(element) { return element instanceof HTMLElement&&element.matches('input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="range"]),textarea,select,[contenteditable="true"]'); }
function isEditingRenderedList(kind) { const active=document.activeElement;if(!(active instanceof HTMLElement)||!active.matches('input,textarea,select'))return false;if(active instanceof HTMLInputElement&&['hidden','button','submit','reset','checkbox','radio','file','range'].includes(active.type))return false;return kind==='master'?!!active.closest('#master-rows'):!!active.closest('#vendor-cart-groups'); }
function scheduleUiFlush(delay=500) {
  clearTimeout(state.uiFlushTimer);
  state.uiFlushTimer=setTimeout(()=>{
    if(state.composing||Date.now()<state.compositionQuietUntil){scheduleUiFlush(500);return;}
    if(isEditingRenderedList('master')||isEditingRenderedList('orders')){state.uiFlushTimer=null;return;}
    const pending=state.deferredRemoteEvents.splice(0);
    for(const event of pending){
      if(event.kind==='master')applyMasterEventNow(event.payload);
      else if(event.kind==='orders')applyOrderEventNow(event.payload);
      else if(event.kind==='masterRows')replaceMasterRows(event.rows,event.localChangesAfter);
      else if(event.kind==='orderRows'&&event.generation===state.orderSnapshotGeneration)replaceOrderRows(event.rows,event.localChangesAfter);
    }
    if(pending.some(event=>event.kind==='masterRows'))flushPendingMasterSync();
    if(state.pendingMasterRender){state.pendingMasterRender=false;renderMaster(true);}
    if(state.pendingOrderRender){state.pendingOrderRender=false;renderOrders(true);}
    updateBottomBar();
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
function loadSupplierRules() { try { return normalizeSupplierRules(JSON.parse(localStorage.getItem(SUPPLIER_RULES_KEY)||'[]')); } catch { return []; } }
function normalizeSupplierPriority(value) {
  const entries=Array.isArray(value)?value.map(item=>typeof item==='string'?item:item?.supplier):[];
  const priority=[...new Set(entries.filter(supplier=>FALLBACK_SUPPLIERS.includes(supplier)))];
  for(const supplier of DEFAULT_SUPPLIER_PRIORITY)if(!priority.includes(supplier))priority.push(supplier);
  return priority;
}
function hasLegacyDefaultSupplierPriority(value) {
  const entries=Array.isArray(value)?value.map(item=>typeof item==='string'?item:item?.supplier):[];
  return entries.some(supplier=>!FALLBACK_SUPPLIERS.includes(supplier));
}
function defaultSupplierPriority() { return [...DEFAULT_SUPPLIER_PRIORITY]; }
function loadSupplierPriority() {
  if(localStorage.getItem(SUPPLIER_PRIORITY_VERSION_KEY)!==SUPPLIER_PRIORITY_VERSION){let migrated=defaultSupplierPriority();try{const old=JSON.parse(localStorage.getItem(SUPPLIER_PRIORITY_KEY)||'null');if(Array.isArray(old)){const kept=old.map(item=>typeof item==='string'?item:item?.supplier).filter(supplier=>FALLBACK_SUPPLIERS.includes(supplier));if(kept.length)migrated=normalizeSupplierPriority(kept);}}catch{}localStorage.setItem(SUPPLIER_PRIORITY_KEY,JSON.stringify(migrated));localStorage.setItem(SUPPLIER_PRIORITY_VERSION_KEY,SUPPLIER_PRIORITY_VERSION);return migrated;}
  try{
    const value=JSON.parse(localStorage.getItem(SUPPLIER_PRIORITY_KEY)||'null');if(!Array.isArray(value))return defaultSupplierPriority();
    return normalizeSupplierPriority(value);
  }catch{return defaultSupplierPriority();}
}
function persistSupplierSettingsLocally(updatedAt=new Date().toISOString()) {
  state.supplierRules=normalizeSupplierRules(state.supplierRules);
  state.supplierPriority=normalizeSupplierPriority(state.supplierPriority);
  localStorage.setItem(SUPPLIER_RULES_KEY,JSON.stringify(state.supplierRules));
  localStorage.setItem(SUPPLIER_PRIORITY_KEY,JSON.stringify(state.supplierPriority));
  state.barcodePacks=normalizeBarcodePackMap(state.barcodePacks);localStorage.setItem(BARCODE_PACKS_KEY,JSON.stringify(state.barcodePacks));
  state.barcodePackVerified=normalizeBarcodePackVerified(state.barcodePackVerified,state.barcodePacks);localStorage.setItem(BARCODE_PACK_VERIFIED_KEY,JSON.stringify(state.barcodePackVerified));
  state.productManufacturers=normalizeProductManufacturers(state.productManufacturers);localStorage.setItem(PRODUCT_MANUFACTURERS_KEY,JSON.stringify(state.productManufacturers));
  state.packProductSettings=normalizePackProductSettings(state.packProductSettings);localStorage.setItem(PACK_PRODUCT_SETTINGS_KEY,JSON.stringify(state.packProductSettings));
  state.unitPrices=normalizeUnitPrices(state.unitPrices);localStorage.setItem(UNIT_PRICES_KEY,JSON.stringify(state.unitPrices));
  state.supplierMatchMappings=normalizeSupplierMatchMappings(state.supplierMatchMappings);localStorage.setItem(SUPPLIER_MATCH_MAPPINGS_KEY,JSON.stringify(state.supplierMatchMappings));
  state.manualWholesalers=normalizeManualWholesalers(state.manualWholesalers);localStorage.setItem(MANUAL_WHOLESALERS_KEY,JSON.stringify(state.manualWholesalers));
  localStorage.setItem(SUPPLIER_PRIORITY_VERSION_KEY,SUPPLIER_PRIORITY_VERSION);
  localStorage.setItem(SUPPLIER_PRIORITY_UPDATED_KEY,updatedAt);
}
function normalizeSupplierRules(rules) {
  const normalized=[],seen=new Set();
  for(const rule of Array.isArray(rules)?rules:[]){const keyword=String(rule?.keyword||'').trim(),supplier=normalizeOrderSupplier(rule?.supplier);if(!keyword||!ORDER_SUPPLIERS.includes(supplier))continue;const key=canonical(keyword);if(seen.has(key))continue;seen.add(key);normalized.push({keyword,supplier,fixed:true});}
  return normalized;
}
function normalizeBarcodeKey(value) { let digits=String(value||'').replace(/\D/g,'');if(/^0\d{13}$/.test(digits))digits=digits.slice(1);return digits; }
function normalizeBarcodePackMap(value) { const result={};for(const [raw,pack] of Object.entries(value&&typeof value==='object'?value:{})){const code=normalizeBarcodeKey(raw),unit=String(pack||'').trim();if(code&&unit)result[code]=unit;}return result; }
function loadBarcodePacks() { try{return normalizeBarcodePackMap(JSON.parse(localStorage.getItem(BARCODE_PACKS_KEY)||'{}'));}catch{return{};} }
function normalizeBarcodePackVerified(value,mappings=state.barcodePacks) { const result={},map=normalizeBarcodePackMap(mappings);for(const [raw,pack] of Object.entries(value&&typeof value==='object'?value:{})){const code=normalizeBarcodeKey(raw),unit=String(pack||'').trim();if(code&&unit&&map[code]===unit)result[code]=unit;}return result; }
function loadBarcodePackVerified() { try{return normalizeBarcodePackVerified(JSON.parse(localStorage.getItem(BARCODE_PACK_VERIFIED_KEY)||'{}'),loadBarcodePacks());}catch{return{};} }
function normalizeProductManufacturers(value) { const result={};for(const [key,manufacturer] of Object.entries(value&&typeof value==='object'?value:{})){const cleanKey=String(key||'').trim(),name=String(manufacturer||'').trim();if(cleanKey&&name)result[cleanKey]=name;}return result; }
function loadProductManufacturers() { try{return normalizeProductManufacturers(JSON.parse(localStorage.getItem(PRODUCT_MANUFACTURERS_KEY)||'{}'));}catch{return{};} }
function normalizePackProductSettings(value){const result={};for(const [id,settings] of Object.entries(value&&typeof value==='object'&&!Array.isArray(value)?value:{})){const cleanId=String(id||'').trim(),normalized=normalizePackSettings(settings);if(cleanId&&Object.keys(normalized).length)result[cleanId]=normalized;}return result;}
function loadPackProductSettings(){try{return normalizePackProductSettings(JSON.parse(localStorage.getItem(PACK_PRODUCT_SETTINGS_KEY)||'{}'));}catch{return{};}}
function supplierMatchKey(supplier,code,pack) { const vendor=normalizeOrderSupplier(supplier),insurance=String(code||'').normalize('NFKC').replace(/\D/g,'').replace(/^0+(?=\d)/,''),unit=String(pack||'').normalize('NFKC').toLocaleUpperCase('ko').replace(/[\s\p{P}\p{S}]/gu,'');return vendor&&insurance&&unit?`${vendor}|${insurance}|${unit}`:''; }
function orderManualMapping(order,supplier,code,pack) { const mapping=order?.manualMapping;if(!mapping||normalizeOrderSupplier(mapping.supplier)!==normalizeOrderSupplier(supplier)||insuranceCodeDigits(mapping.code)!==insuranceCodeDigits(code)||canonical(mapping.pack)!==canonical(pack))return null;return mapping; }
function normalizeSupplierMatchMappings(value) { const result={};for(const entry of Object.values(value&&typeof value==='object'&&!Array.isArray(value)?value:{})){const supplier=normalizeOrderSupplier(entry?.supplier),code=String(entry?.code||'').trim(),pack=String(entry?.pack||'').trim(),vendorName=String(entry?.vendorName||'').trim(),vendorPack=String(entry?.vendorPack||'').trim(),vendorCode=String(entry?.vendorCode||'').trim(),vendorRowSignature=String(entry?.vendorRowSignature||'').slice(0,600),key=supplierMatchKey(supplier,code,pack);if(key&&vendorName&&vendorPack)result[key]={supplier,code,pack,vendorCode,vendorName,vendorPack,vendorRowSignature};}return result; }
function loadSupplierMatchMappings() { try{return normalizeSupplierMatchMappings(JSON.parse(localStorage.getItem(SUPPLIER_MATCH_MAPPINGS_KEY)||'{}'));}catch{return{};} }
function normalizeManualWholesalers(value){const result={};for(const [raw,supplierValue] of Object.entries(value&&typeof value==='object'?value:{})){const key=String(raw||'').trim(),supplier=normalizeOrderSupplier(supplierValue);if(key&&ORDER_SUPPLIERS.includes(supplier))result[key]=supplier;}return result;}
function loadManualWholesalers(){try{return normalizeManualWholesalers(JSON.parse(localStorage.getItem(MANUAL_WHOLESALERS_KEY)||'{}'));}catch{return{};}}
function packSettingKey(pack){return String(pack||'').normalize('NFKC').toLocaleUpperCase('ko').replace(/[\s\p{P}\p{S}]/gu,'');}
function normalizePackSettings(value){const result={};for(const [raw,entry] of Object.entries(value&&typeof value==='object'&&!Array.isArray(value)?value:{})){const key=packSettingKey(raw);if(!key||!entry||typeof entry!=='object')continue;const supplier=normalizeOrderSupplier(entry.supplier||''),barcodes=list(entry.barcodes||[]);result[key]={supplier:ORDER_SUPPLIERS.includes(supplier)?supplier:'',supplierSource:String(entry.supplierSource||'').trim(),supplierOverride:!!entry.supplierOverride,manualWholesaler:!!entry.manualWholesaler&&ORDER_SUPPLIERS.includes(supplier),fixedSupplier:!!entry.fixedSupplier&&ORDER_SUPPLIERS.includes(supplier),orderType:['auto','manual','unclassified','lowest_price'].includes(entry.orderType)?entry.orderType:'',lowestPriceCompare:!!entry.lowestPriceCompare,barcodes};}return result;}
function packSettingsFor(product,pack){return product?.packSettings?.[packSettingKey(pack)]||null;}
function manualWholesalerKeys(product,pack=''){const scoped=packSettingKey(pack);return [...(scoped?[`pack:${String(product?.id||'').trim()}:${scoped}`,`pack-code:${insuranceCodeDigits(product?.code||'')}:${scoped}`]:[]),`id:${String(product?.id||'').trim()}`,`code:${insuranceCodeDigits(product?.code||'')}`].filter(key=>!key.endsWith(':'));}
function configuredManualWholesaler(product,pack=''){if(!product)return'';const scoped=packSettingsFor(product,pack),scopedSupplier=normalizeOrderSupplier(scoped?.supplier||'');if(scoped?.supplierOverride)return scoped.manualWholesaler&&ORDER_SUPPLIERS.includes(scopedSupplier)?scopedSupplier:'';if(scoped&&scopedSupplier&&ORDER_SUPPLIERS.includes(scopedSupplier)&&scoped.manualWholesaler)return scopedSupplier;if(pack)for(const key of manualWholesalerKeys(product,pack).slice(0,2)){const stored=state.manualWholesalers?.[key];if(stored)return stored;}const supplier=normalizeOrderSupplier(product.supplier||'');if(supplier&&ORDER_SUPPLIERS.includes(supplier)&&!product.supplierRuleKeyword&&product.supplierSource!=='rule'&&(product.manualWholesaler||product.supplierSource==='manual'||product.fixedSupplier))return supplier;for(const key of manualWholesalerKeys(product)){const stored=state.manualWholesalers?.[key];if(stored)return stored;}return'';}
function restoreManualWholesaler(product){const supplier=configuredManualWholesaler(product);if(!supplier)return false;product.supplier=supplier;product.supplierSource='manual';product.supplierRuleKeyword='';product.manualWholesaler=true;product.fixedSupplier=true;return true;}
function saveManualWholesalerConfiguration(product,supplier,pack=''){const keys=manualWholesalerKeys(product,pack),normalized=normalizeOrderSupplier(supplier);state.manualWholesalers=normalizeManualWholesalers(state.manualWholesalers);for(const key of keys){if(normalized&&ORDER_SUPPLIERS.includes(normalized))state.manualWholesalers[key]=normalized;else delete state.manualWholesalers[key];}if(pack){const key=packSettingKey(pack),entry=product.packSettings?.[key]||{};product.packSettings={...(product.packSettings||{}),[key]:{...entry,supplier:ORDER_SUPPLIERS.includes(normalized)?normalized:'',supplierSource:normalized?'manual':'',supplierOverride:true,manualWholesaler:!!(normalized&&ORDER_SUPPLIERS.includes(normalized)),fixedSupplier:!!(normalized&&ORDER_SUPPLIERS.includes(normalized))}};}else{product.manualWholesaler=!!(normalized&&ORDER_SUPPLIERS.includes(normalized));product.supplierSource=product.manualWholesaler?'manual':(product.supplier?'default':'');product.supplierRuleKeyword='';product.fixedSupplier=product.manualWholesaler;}persistSupplierSettingsLocally(new Date().toISOString());void syncSupplierSettingsToSupabase();}
function normalizeUnitPriceKey(code,pack) {
  const insuranceCode=productCodeKey(code);
  const unit=String(pack||'').normalize('NFKC').trim().toUpperCase().replace(/\s+/g,'');
  return insuranceCode&&unit?`${insuranceCode}|${unit}`:'';
}
function normalizeUnitPrices(value) {
  let entries=value;
  if(typeof entries==='string'){try{entries=JSON.parse(entries);}catch{return{};}}
  const result={};
  for(const [raw,entry] of Object.entries(entries&&typeof entries==='object'&&!Array.isArray(entries)?entries:{})){
    const [code,...packParts]=String(raw||'').split('|'),key=normalizeUnitPriceKey(code,packParts.join('|'));
    const price=Number(entry?.price),date=String(entry?.date||'').trim(),rawSource=String(entry?.source||'').trim();
    const source=rawSource==='수동'?'수동':normalizeOrderSupplier(rawSource);
    if(!key||!Number.isFinite(price)||price<0||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date)||!(source==='수동'||ORDER_SUPPLIERS.includes(source)))continue;
    const previous=result[key];
    if(previous&&(previous.date>date||(previous.date===date&&previous.source==='수동'&&source!=='수동')))continue;
    result[key]={price,date,source};
  }
  return result;
}
function mergeUnitPrices(existing,incoming) {
  const merged=normalizeUnitPrices(existing);
  for(const [key,entry] of Object.entries(normalizeUnitPrices(incoming))){
    const previous=merged[key];
    if(!previous||entry.date>previous.date||(entry.date===previous.date&&entry.source==='수동')||entry.date===previous.date&&previous.source!=='수동')merged[key]=entry;
  }
  return merged;
}
function loadUnitPrices() { try{return normalizeUnitPrices(JSON.parse(localStorage.getItem(UNIT_PRICES_KEY)||'{}'));}catch{return{};} }
// 보험코드가 같아도 선택한 전체 규격의 약가만 사용한다.
function unitPriceFor(code,pack) {
  const key=normalizeUnitPriceKey(code,pack);
  return key&&state.unitPrices[key]||null;
}
function orderPrice(order) { return unitPriceFor(order.code,order.pack); }
function formatWon(value) { return `${Number(value||0).toLocaleString('ko-KR')}원`; }
function summarizeOrderPrices(orders) {
  let total=0,unknown=0;
  for(const order of orders){const price=orderPrice(order);if(price)total+=price.price*(Number(order.quantity)||0);else unknown++;}
  return {total,unknown};
}
function persistUnitPrices() {
  state.unitPrices=normalizeUnitPrices(state.unitPrices);
  localStorage.setItem(UNIT_PRICES_KEY,JSON.stringify(state.unitPrices));
  persistSupplierSettingsLocally(new Date().toISOString());
  void syncSupplierSettingsToSupabase();
}
function saveOrderUnitPrice(orderId,value) {
  const order=state.orders.find(item=>item.id===orderId);if(!order)return;
  const priceText=String(value??'').trim(),key=normalizeUnitPriceKey(order.code,order.pack);
  if(!key){toast('단가를 저장하려면 보험코드와 규격이 필요합니다.');refreshOrders(true);return;}
  if(!priceText){toast('단가를 입력해주세요.');return;}
  const price=Number(priceText);if(!Number.isFinite(price)||price<0){toast('0 이상의 단가를 입력해주세요.');return;}
  state.unitPrices={...state.unitPrices,[key]:{price,date:todayLocal(),source:'수동'}};
  persistUnitPrices();renderVendorCartGroups(readyCartOrders());toast(`${order.name} · 단가 저장`);
}
function openMissingUnitPricesDialog() {
  const orders=readyCartOrders(visibleOrders()).filter(order=>!orderPrice(order)),dialog=$('missing-unit-prices-dialog');
  if(!orders.length)return toast('단가 미확인 품목이 없습니다.');
  $('missing-unit-prices-count').textContent=orders.length;
  $('missing-unit-prices-list').innerHTML=orders.map(order=>{const key=normalizeUnitPriceKey(order.code,order.pack);return `<label class="missing-unit-price-row"><span class="missing-unit-price-product"><strong>${escapeHtml(order.name)}</strong><small>${escapeHtml(order.pack||'규격 없음')} · ${escapeHtml(order.supplier||'도매처 없음')} · 수량 ${Number(order.quantity)||1}${order.code?` · Code ${escapeHtml(order.code)}`:' · 보험 Code 없음'}</small>${key?'':'<small class="missing-unit-price-warning">보험 Code와 규격이 있어야 보험 약가를 저장할 수 있습니다.</small>'}</span><span class="missing-unit-price-entry"><span>₩</span><input class="missing-unit-price-value" data-price-code="${escapeHtml(order.code)}" data-price-pack="${escapeHtml(order.pack)}" type="number" min="0" step="1" inputmode="numeric" aria-label="${escapeHtml(order.name)} 보험 약가" placeholder="보험 약가" ${key?'':'disabled'} /></span></label>`;}).join('');
  dialog.showModal();requestAnimationFrame(()=>$('missing-unit-prices-list').querySelector('.missing-unit-price-value:not(:disabled)')?.focus());
}
function saveMissingUnitPricesDialog() {
  const inputs=[...$('missing-unit-prices-list').querySelectorAll('.missing-unit-price-value')],updates={};
  for(const input of inputs){const raw=input.value.trim();if(!raw)continue;const key=normalizeUnitPriceKey(input.dataset.priceCode,input.dataset.pricePack),price=Number(raw);if(!key){toast('보험 Code와 규격이 없는 품목은 단가를 저장할 수 없습니다.');return;}if(!Number.isFinite(price)||price<0){toast('단가는 0 이상의 숫자로 입력해주세요.');input.focus();return;}updates[key]={price,date:todayLocal(),source:'수동'};}
  const count=Object.keys(updates).length;if(!count)return toast('저장할 단가를 입력해주세요.');
  state.unitPrices={...state.unitPrices,...updates};persistUnitPrices();$('missing-unit-prices-dialog').close();refreshOrders();toast(`${count}개 품목 단가를 저장했습니다.`);
}
function productManufacturerKeys(product) { return [`id:${String(product?.id||'').trim()}`,`code:${canonical(product?.code||'')}`].filter(key=>!key.endsWith(':')); }
function manufacturerFromSettings(product) { const map=state.productManufacturers||{};for(const key of productManufacturerKeys(product)){if(map[key])return map[key];}return ''; }
function restoreProductManufacturer(product,overwrite=false) { if(!product)return '';const stored=manufacturerFromSettings(product);if(stored&&(overwrite||!String(product.manufacturer||'').trim()))product.manufacturer=stored;return String(product.manufacturer||'').trim(); }
function collectProductManufacturers(products=state.master,{sync=true}={}) { const next=normalizeProductManufacturers(state.productManufacturers);for(const product of products||[]){const manufacturer=String(product?.manufacturer||'').trim();if(!manufacturer)continue;for(const key of productManufacturerKeys(product))next[key]=manufacturer;}if(JSON.stringify(next)===JSON.stringify(state.productManufacturers))return false;state.productManufacturers=next;persistSupplierSettingsLocally(new Date().toISOString());if(sync)void syncSupplierSettingsToSupabase();return true; }
function supplierSettingsRow() {
  const updatedAt=localStorage.getItem(SUPPLIER_PRIORITY_UPDATED_KEY)||new Date().toISOString();
  return {id:SUPPLIER_SETTINGS_PRODUCT_ID,room_key:state.syncConfig.roomKey,drug_name:JSON.stringify({type:SUPPLIER_SETTINGS_MARKER,supplierPriority:enabledSupplierPriority(),supplierRules:normalizeSupplierRules(state.supplierRules),barcodePacks:normalizeBarcodePackMap(state.barcodePacks),barcodePackVerified:normalizeBarcodePackVerified(state.barcodePackVerified,state.barcodePacks),productManufacturers:normalizeProductManufacturers(state.productManufacturers),packProductSettings:normalizePackProductSettings({...state.packProductSettings,...Object.fromEntries(state.master.filter(product=>Object.keys(product.packSettings||{}).length).map(product=>[product.id,product.packSettings]))}),unitPrices:normalizeUnitPrices(state.unitPrices),supplierMatchMappings:normalizeSupplierMatchMappings(state.supplierMatchMappings),manualWholesalers:normalizeManualWholesalers(state.manualWholesalers)}),order_mode:'manual',allowed_units:[],wholesaler:'',insurance_code:'__CLOVER_SETTINGS__',updated_at:updatedAt};
}
function saveSupplierMatchMapping(mapping) { const key=supplierMatchKey(mapping?.supplier,mapping?.code,mapping?.pack);if(!key)return false;state.supplierMatchMappings=normalizeSupplierMatchMappings({...state.supplierMatchMappings,[key]:mapping});const updatedAt=new Date().toISOString();persistSupplierSettingsLocally(updatedAt);return true; }
function saveSupplierRules() { state.supplierRules=normalizeSupplierRules(state.supplierRules);const updatedAt=new Date().toISOString();persistSupplierSettingsLocally(updatedAt);renderSupplierRules();syncSupplierSettingsToSupabase(); }
function saveBarcodePackMapping(code,pack) { const key=normalizeBarcodeKey(code),unit=String(pack||'').trim();if(!key||!unit)return false;const changed=state.barcodePacks[key]!==unit||state.barcodePackVerified[key]!==unit;if(!changed)return false;state.barcodePacks={...state.barcodePacks,[key]:unit};state.barcodePackVerified={...state.barcodePackVerified,[key]:unit};const updatedAt=new Date().toISOString();persistSupplierSettingsLocally(updatedAt);void syncSupplierSettingsToSupabase();return true; }
function saveSupplierPriority() {
  state.supplierPriority=normalizeSupplierPriority(state.supplierPriority);
  const updatedAt=new Date().toISOString();persistSupplierSettingsLocally(updatedAt);renderSupplierPriority();renderVendorCartGroups(readyCartOrders());syncSupplierSettingsToSupabase();
}
function enabledSupplierPriority() { return normalizeSupplierPriority(state.supplierPriority); }
function isSupplierSettingsRow(row) { return row?.id===SUPPLIER_SETTINGS_PRODUCT_ID||row?.insurance_code==='__CLOVER_SETTINGS__'; }
function decodeSupplierSettingsRow(row) { try{const payload=JSON.parse(row?.drug_name||'{}');return payload?.type===SUPPLIER_SETTINGS_MARKER?payload:null;}catch{return null;} }
function applySupplierSettingsPayload(payload,updatedAt) {
  if(!payload||typeof payload!=='object')return false;
  state.supplierPriority=normalizeSupplierPriority(payload.supplierPriority);
  state.supplierRules=normalizeSupplierRules(payload.supplierRules);
  if(Object.hasOwn(payload,'supplierMatchMappings'))state.supplierMatchMappings=normalizeSupplierMatchMappings(payload.supplierMatchMappings);
  if(Object.hasOwn(payload,'manualWholesalers'))state.manualWholesalers=normalizeManualWholesalers(payload.manualWholesalers);
  if(Object.hasOwn(payload,'packProductSettings')){state.packProductSettings=normalizePackProductSettings(payload.packProductSettings);for(const product of state.master){const settings=state.packProductSettings[product.id];if(settings)product.packSettings={...(product.packSettings||{}),...settings};}}

  state.barcodePacks=normalizeBarcodePackMap(payload.barcodePacks);
  state.barcodePackVerified=normalizeBarcodePackVerified(payload.barcodePackVerified,state.barcodePacks);
  state.productManufacturers=Object.prototype.hasOwnProperty.call(payload,'productManufacturers')?normalizeProductManufacturers(payload.productManufacturers):normalizeProductManufacturers(state.productManufacturers);
  if(Object.prototype.hasOwnProperty.call(payload,'unitPrices'))state.unitPrices=mergeUnitPrices(state.unitPrices,payload.unitPrices);
  persistSupplierSettingsLocally(updatedAt||new Date().toISOString());
  for(const product of state.master){restoreProductManufacturer(product,true);restoreManualWholesaler(product);}
  applySupplierRulesToMaster({notify:false});
  applySupplierRulesToOrders();
  storeMasterCache();renderMaster();updateCounts();
  localStorage.setItem(SUPPLIER_SETTINGS_MIGRATED_KEY,'1');
  renderSupplierPriority();renderSupplierRules();renderVendorCartGroups(readyCartOrders());
  return true;
}
function mergeSupplierRules(localRules,remoteRules) {
  const merged=normalizeSupplierRules(remoteRules),byKeyword=new Map(merged.map((rule,index)=>[canonical(rule.keyword),index]));
  for(const rule of normalizeSupplierRules(localRules)){const key=canonical(rule.keyword);if(byKeyword.has(key))merged[byKeyword.get(key)]=rule;else{byKeyword.set(key,merged.length);merged.push(rule);}}
  return merged;
}
async function syncSupplierSettingsToSupabase() {
  if(!state.syncClient)return;
  state.supplierPriorityQueue=state.supplierPriorityQueue.then(async()=>{
    const {error}=await state.syncClient.from('pharmacy_master').upsert(supplierSettingsRow(),{onConflict:'id'});
    if(error)throw error;
    localStorage.setItem(SUPPLIER_SETTINGS_MIGRATED_KEY,'1');
    return true;
  }).catch(error=>{console.warn('Supabase 거래처 설정 저장 실패',error.message);return false;});
  return state.supplierPriorityQueue;
}
async function reconcileSupplierSettingsRow(row) {
  const migrated=localStorage.getItem(SUPPLIER_SETTINGS_MIGRATED_KEY)==='1';
  if(!migrated||!row)collectProductManufacturers(state.master,{sync:false});
  const localTime=Date.parse(localStorage.getItem(SUPPLIER_PRIORITY_UPDATED_KEY)||'')||0;
  const hasLocalSettings=state.supplierRules.length>0||Object.keys(state.barcodePacks).length>0||Object.keys(state.productManufacturers).length>0||Object.keys(state.supplierMatchMappings).length>0||Object.keys(state.manualWholesalers).length>0||localTime>0;
  if(!row){
    applySupplierRulesToMaster({notify:false});
    await syncSupplierSettingsToSupabase();
    return;
  }
  const remote=decodeSupplierSettingsRow(row)||{};
  const migrateRemotePriority=hasLegacyDefaultSupplierPriority(remote.supplierPriority);
  if(!migrated&&hasLocalSettings){
    const remoteTime=Date.parse(row.updated_at||'')||0,localWins=localTime>=remoteTime;
    state.supplierPriority=localWins?normalizeSupplierPriority(state.supplierPriority):normalizeSupplierPriority(remote.supplierPriority);
    state.supplierRules=mergeSupplierRules(state.supplierRules,remote.supplierRules);

    state.barcodePacks={...normalizeBarcodePackMap(remote.barcodePacks),...normalizeBarcodePackMap(state.barcodePacks)};
    state.barcodePackVerified=normalizeBarcodePackVerified({...normalizeBarcodePackVerified(remote.barcodePackVerified,state.barcodePacks),...normalizeBarcodePackVerified(state.barcodePackVerified,state.barcodePacks)},state.barcodePacks);
    state.productManufacturers={...normalizeProductManufacturers(remote.productManufacturers),...normalizeProductManufacturers(state.productManufacturers)};
    state.unitPrices=mergeUnitPrices(remote.unitPrices,state.unitPrices);
    state.supplierMatchMappings={...normalizeSupplierMatchMappings(remote.supplierMatchMappings),...normalizeSupplierMatchMappings(state.supplierMatchMappings)};
    state.manualWholesalers={...normalizeManualWholesalers(remote.manualWholesalers),...normalizeManualWholesalers(state.manualWholesalers)};
    const updatedAt=new Date(Math.max(Date.now(),remoteTime,localTime+1)).toISOString();persistSupplierSettingsLocally(updatedAt);
    for(const product of state.master){restoreProductManufacturer(product,true);restoreManualWholesaler(product);}
    applySupplierRulesToMaster({notify:false});
    storeMasterCache();renderMaster();updateCounts();
    renderSupplierPriority();renderSupplierRules();renderVendorCartGroups(readyCartOrders());await syncSupplierSettingsToSupabase();return;
  }
  const remoteTime=Date.parse(row.updated_at||'')||0;
  if(!migrated||remoteTime>localTime){applySupplierSettingsPayload(remote,row.updated_at);if(migrateRemotePriority){const updatedAt=new Date(Math.max(Date.now(),remoteTime+1)).toISOString();persistSupplierSettingsLocally(updatedAt);await syncSupplierSettingsToSupabase();}return;}
  const mergedUnitPrices=mergeUnitPrices(remote.unitPrices,state.unitPrices);
  const pricesChanged=JSON.stringify(mergedUnitPrices)!==JSON.stringify(state.unitPrices);
  if(pricesChanged){state.unitPrices=mergedUnitPrices;const updatedAt=new Date(Math.max(Date.now(),remoteTime,localTime+1)).toISOString();persistSupplierSettingsLocally(updatedAt);renderVendorCartGroups(readyCartOrders());await syncSupplierSettingsToSupabase();return;}
  const mergedMatchMappings={...normalizeSupplierMatchMappings(remote.supplierMatchMappings),...normalizeSupplierMatchMappings(state.supplierMatchMappings)};
  if(JSON.stringify(mergedMatchMappings)!==JSON.stringify(state.supplierMatchMappings)){state.supplierMatchMappings=mergedMatchMappings;const updatedAt=new Date(Math.max(Date.now(),remoteTime,localTime+1)).toISOString();persistSupplierSettingsLocally(updatedAt);await syncSupplierSettingsToSupabase();return;}
  const mergedManualWholesalers={...normalizeManualWholesalers(remote.manualWholesalers),...normalizeManualWholesalers(state.manualWholesalers)};
  if(JSON.stringify(mergedManualWholesalers)!==JSON.stringify(state.manualWholesalers)){state.manualWholesalers=mergedManualWholesalers;for(const product of state.master)restoreManualWholesaler(product);const updatedAt=new Date(Math.max(Date.now(),remoteTime,localTime+1)).toISOString();persistSupplierSettingsLocally(updatedAt);storeMasterCache();renderMaster();await syncSupplierSettingsToSupabase();return;}
  if(localTime>remoteTime)await syncSupplierSettingsToSupabase();
}
function normalizeProduct(p = {}) {
  const code=String(p.code||p.insuranceCode||'').trim(),hasInsuranceCode=/^\d{6,}$/.test(insuranceCodeDigits(code)),rawType=['auto','manual','unclassified','lowest_price'].includes(p.orderType)?p.orderType:'unclassified',lowestPriceCompare=!hasInsuranceCode&&(!!p.lowestPriceCompare||rawType==='lowest_price'),type=hasInsuranceCode&&rawType==='lowest_price'?'manual':rawType;
  const rawSupplier=String(p.supplier||p.wholesaler||'').trim(),source=String(p.supplierSource||'').trim(),supplierRuleKeyword=String(p.supplierRuleKeyword||'').trim(),ruleAssigned=!!supplierRuleKeyword&&(source==='rule'||source==='manual'),manualWholesaler=!!rawSupplier&&!ruleAssigned&&!!(p.manualWholesaler||source==='manual'||p.fixedSupplier),supplier=manualWholesaler||ruleAssigned?rawSupplier:(rawSupplier?'신덕':'');
  return { id: p.id || crypto.randomUUID(), code, name: String(p.name || p.drugName || '').trim(), manufacturer:String(p.manufacturer||p.company||'').trim(), aliases: list(p.aliases || p.abbreviations), barcodes: list(p.barcodes || p.barcode), packs: list(p.packs || p.allowedPacks || p.specifications), packSettings:normalizePackSettings(p.packSettings), supplier, supplierSource:manualWholesaler?'manual':ruleAssigned?'rule':(supplier?'default':''),supplierRuleKeyword:ruleAssigned?supplierRuleKeyword:'',manualWholesaler,fixedSupplier:manualWholesaler||ruleAssigned,orderType: type, lowestPriceCompare, updatedAt: String(p.updatedAt || '1970-01-01T00:00:00.000Z') };
}
function masterIdentity(product) { const code=productCodeKey(product.code),name=String(product.name||'').normalize('NFKC').toLocaleLowerCase('ko').replace(/[\s\p{P}\p{S}]/gu,'');return code?`code:${code}`:`name:${name}`; }
function deduplicateMasterProducts(products) {
  const byId=new Map();
  for(const value of products||[]){const product=normalizeProduct(value);if(!product.name)continue;const previous=byId.get(product.id);if(!previous||Date.parse(product.updatedAt||0)>Date.parse(previous.updatedAt||0))byId.set(product.id,product);}
  const groups=new Map();
  for(const product of byId.values()){const key=masterIdentity(product);if(key==='name:')continue;const group=groups.get(key)||[];group.push(product);groups.set(key,group);}
  const result=[];
  for(const group of groups.values()){
    group.sort((a,b)=>Date.parse(b.updatedAt||0)-Date.parse(a.updatedAt||0));
    const winner={...group[0]};
    for(const other of group.slice(1)){
      for(const field of ['code','manufacturer','supplier','supplierSource','supplierRuleKeyword'])if(!winner[field]&&other[field])winner[field]=other[field];
      for(const field of ['aliases','barcodes','packs'])winner[field]=[...new Set([...(winner[field]||[]),...(other[field]||[])])];
      winner.packSettings={...(other.packSettings||{}),...(winner.packSettings||{})};
      if(other.manualWholesaler&&!winner.manualWholesaler){winner.supplier=other.supplier;winner.supplierSource='manual';winner.supplierRuleKeyword='';winner.manualWholesaler=true;winner.fixedSupplier=true;}
      else if(!winner.manualWholesaler&&winner.supplier&&other.supplier&&!other.manualWholesaler)winner.supplier='신덕';
    }
    result.push(winner);
  }
  return result;
}
const ASELION_CANONICAL_NAME=canonical('아셀리온캡슐 100mg'),ASELION_INSURANCE_CODE='693902650';
function isAselionMasterProduct(product){const code=productCodeKey(product?.code);return code?code===ASELION_INSURANCE_CODE:canonical(product?.name)===ASELION_CANONICAL_NAME;}
function repairAselionCatalog(){
  const matches=state.master.filter(isAselionMasterProduct),ordered=[...matches].sort((a,b)=>(insuranceCodeDigits(b.code)===ASELION_INSURANCE_CODE?1:0)-(insuranceCodeDigits(a.code)===ASELION_INSURANCE_CODE?1:0)||(Date.parse(b.updatedAt||0)||0)-(Date.parse(a.updatedAt||0)||0));
  let product=ordered[0],changedMaster=false;
  if(!product){product=normalizeProduct({id:crypto.randomUUID(),name:'아셀리온캡슐 100mg',supplier:'신덕',supplierSource:'default'});state.master.push(product);matches.push(product);changedMaster=true;}
  const manualSupplier=ordered.map(configuredManualWholesaler).find(Boolean)||configuredManualWholesaler(product)||state.manualWholesalers?.[`code:${ASELION_INSURANCE_CODE}`]||'',aliases=[...new Set(matches.flatMap(item=>item.aliases||[]))],barcodes=[...new Set(matches.flatMap(item=>item.barcodes||[]))],packs=[...new Set(['100C','30C','300C',...matches.flatMap(item=>item.packs||[])])];
  const corrected=normalizeProduct({...product,name:'아셀리온캡슐 100mg',code:ASELION_INSURANCE_CODE,manufacturer:'셀트리온제약',aliases,barcodes,packs,orderType:'manual',lowestPriceCompare:false,supplier:manualSupplier||'신덕',supplierSource:manualSupplier?'manual':'default',manualWholesaler:!!manualSupplier,fixedSupplier:!!manualSupplier,updatedAt:product.updatedAt});
  if(JSON.stringify(corrected)!==JSON.stringify(product)){Object.assign(product,corrected);changedMaster=true;}
  const duplicateIds=matches.filter(item=>item.id!==product.id).map(item=>item.id);
  if(duplicateIds.length){state.master=state.master.filter(item=>!duplicateIds.includes(item.id));changedMaster=true;deleteSupabaseMasterIds(duplicateIds);}
  if(manualSupplier&&!manualWholesalerKeys(product).every(key=>state.manualWholesalers?.[key]===manualSupplier))saveManualWholesalerConfiguration(product,manualSupplier);
  const expectedPrices={};
  for(const pack of packs){const match=String(pack).normalize('NFKC').trim().toUpperCase().replace(/\s+/g,'').match(/^(\d+)C$/);if(match)expectedPrices[normalizeUnitPriceKey(ASELION_INSURANCE_CODE,pack)]=Number(match[1])*179;}
  let changedPrices=false;state.unitPrices={...state.unitPrices};
  for(const [key,price] of Object.entries(expectedPrices)){const current=state.unitPrices[key];if(!current){state.unitPrices[key]={price,date:todayLocal(),source:'수동'};changedPrices=true;}}
  if(changedMaster)saveMaster([product.id]);
  if(changedPrices)persistUnitPrices();
  const matchingOrders=state.orders.filter(order=>isAselionMasterProduct(order)||!String(order.code||'').trim()&&matches.some(item=>item.id===order.productId)),changedOrderIds=[];
  // 주문 규격은 마스터 보정으로 변경하지 않는다. 미지정 규격도 추정하지 않는다.
  for(const order of matchingOrders){let changed=false;if(order.productId!==product.id){order.productId=product.id;changed=true;}if(insuranceCodeDigits(order.code)!==ASELION_INSURANCE_CODE){order.code=ASELION_INSURANCE_CODE;changed=true;}
    if(manualSupplier){if(normalizeOrderSupplier(order.supplier)!==manualSupplier){order.supplier=manualSupplier;changed=true;}order.supplierManuallySelected=true;order.fixedSupplier=true;}else if(!order.cartedAt&&!order.supplierManuallySelected&&!order.fixedSupplier){if(order.supplier!=='신덕'||(order.attemptedSuppliers||[]).length){order.supplier='신덕';order.attemptedSuppliers=[];changed=true;}order.retryExhausted=false;if(order.extensionMessage||order.matchNeedsReview){order.extensionMessage='';order.matchNeedsReview=false;order.matchSuggestions=[];changed=true;}if(order.status!=='확정'&&order.status!=='검토 필요'){order.status=orderCanEnterCart(order)?'확정':'검토 필요';changed=true;}}
    if(changed)changedOrderIds.push(order.id);
  }
  if(changedOrderIds.length)saveOrders(changedOrderIds);
  return changedMaster||changedPrices||changedOrderIds.length>0;
}
function parseMasterCache(raw) { try { const value=JSON.parse(raw||'[]');return Array.isArray(value)?deduplicateMasterProducts(value.filter(p=>p&&p.name&&p.id!==SUPPLIER_SETTINGS_PRODUCT_ID&&p.code!=='__CLOVER_SETTINGS__')):[]; } catch { return []; } }
function loadMasterForRoom(roomKey) {
  const scopedKey=`${MASTER_ROOM_PREFIX}${roomKey}`;const scoped=localStorage.getItem(scopedKey);if(scoped!==null)return parseMasterCache(scoped);
  const currentRoom=localStorage.getItem(MASTER_ROOM_CURRENT_KEY);const legacy=localStorage.getItem(MASTER_KEY);
  if(!currentRoom||currentRoom===roomKey){if(legacy!==null)localStorage.setItem(scopedKey,legacy);localStorage.setItem(MASTER_ROOM_CURRENT_KEY,roomKey);return parseMasterCache(legacy);}
  return [];
}
function loadMaster() { return loadMasterForRoom(loadSyncConfig().roomKey); }
function storeMasterCache({deduplicate=true}={}) { const products=state.master.filter(product=>product.id!==SUPPLIER_SETTINGS_PRODUCT_ID&&product.code!=='__CLOVER_SETTINGS__');state.master=deduplicate?deduplicateMasterProducts(products):products;masterIndexSource=null;clearTimeout(masterCacheSaveTimer);masterCacheSaveTimer=setTimeout(()=>{const value=JSON.stringify(state.master);localStorage.setItem(MASTER_KEY,value);localStorage.setItem(`${MASTER_ROOM_PREFIX}${state.syncConfig.roomKey}`,value);localStorage.setItem(MASTER_ROOM_CURRENT_KEY,state.syncConfig.roomKey);},500); }
function saveMaster(changedIds = state.master.map(p => p.id),{deduplicate=true,collectManufacturers=true}={}) { const now=new Date().toISOString(),changedSet=new Set(changedIds),beforeIds=new Set(state.master.map(p=>p.id));for(const p of state.master)if(changedSet.has(p.id))p.updatedAt=now;if(deduplicate)state.master=deduplicateMasterProducts(state.master);const keepIds=new Set(state.master.map(p=>p.id)),removedIds=[...beforeIds].filter(id=>!keepIds.has(id));if(collectManufacturers)collectProductManufacturers(state.master);storeMasterCache({deduplicate:false});renderMaster();updateCounts();queueMasterSync([...changedSet].filter(id=>keepIds.has(id)));deleteSupabaseMasterIds(removedIds); }
function syncStatus(label, connected=false) {
  state.syncReady=connected;
  if($('sync-status')){$('sync-status').textContent=label;$('sync-status').classList.toggle('is-online',connected);}
  if($('local-badge-text'))$('local-badge-text').textContent=connected?'실시간 동기화 중':'이 기기에 저장';
  if($('local-badge'))$('local-badge').classList.toggle('is-synced',connected);
}
function cacheOrders() {
  state.orders=state.orders.filter(order=>!currentOrderTombstones().has(order.id));
  for(const order of state.orders){order.workDate=order.workDate||todayLocal();order.sourceDevice=order.sourceDevice||getDeviceId();}
  clearTimeout(orderCacheSaveTimer);orderCacheSaveTimer=setTimeout(()=>localStorage.setItem(`${ORDER_CACHE_PREFIX}${state.syncConfig.roomKey}`,JSON.stringify(state.orders)),500);
}
function currentOrderTombstones() {
  for(const id of loadOrderTombstones(state.syncConfig.roomKey))state.orderTombstones.add(id);
  return state.orderTombstones;
}
function persistPendingOrderUpserts(ids=[],deletedIds=[],completedIncomingIds=[]) {
  const key=`${ORDER_OUTBOX_PREFIX}${state.syncConfig.roomKey}`,outbox=loadOrderOutboxState(state.syncConfig.roomKey),byId=new Map(loadPendingOrderUpserts(state.syncConfig.roomKey).map(row=>[row.order.id,row])),orderById=new Map(state.orders.map(order=>[order.id,order])),completed=new Set(completedIncomingIds);
  for(const id of deletedIds)byId.delete(id);
  for(const id of ids){const order=orderById.get(id);if(order&&!currentOrderTombstones().has(id))byId.set(id,{id,revision:crypto.randomUUID(),order:{...order}});}
  localStorage.setItem(key,JSON.stringify({pending:[...byId.values()],incoming:outbox.incoming.filter(order=>!completed.has(order.id))}));
}
function acknowledgePendingOrderUpserts(revisions) {
  const key=`${ORDER_OUTBOX_PREFIX}${state.syncConfig.roomKey}`,outbox=loadOrderOutboxState(state.syncConfig.roomKey),records=loadPendingOrderUpserts(state.syncConfig.roomKey),removed=new Set();
  const remaining=records.filter(row=>{if(revisions.get(row.order.id)!==row.revision)return true;removed.add(row.order.id);return false;});
  if(removed.size)localStorage.setItem(key,JSON.stringify({pending:remaining,incoming:outbox.incoming}));
  return removed;
}
function persistIncomingOrderQueue() { const key=`${ORDER_OUTBOX_PREFIX}${state.syncConfig.roomKey}`,outbox=loadOrderOutboxState(state.syncConfig.roomKey);localStorage.setItem(key,JSON.stringify({pending:outbox.pending,incoming:state.duplicateQueue})); }
function markOrdersDeleted(ids) {
  const tombstones=currentOrderTombstones();let changed=false;
  for(const id of ids)if(id&&!tombstones.has(id)){tombstones.add(id);changed=true;}
  if(changed){state.orderSnapshotGeneration++;localStorage.setItem(`${ORDER_TOMBSTONE_PREFIX}${state.syncConfig.roomKey}`,JSON.stringify([...tombstones]));}
  state.orders=state.orders.filter(order=>!tombstones.has(order.id));
  return tombstones;
}
function receiveOrderTombstones(ids) {
  let changed=false;for(const id of ids||[])if(id&&!state.orderTombstones.has(id)){state.orderTombstones.add(id);changed=true;}
  if(changed)state.orderSnapshotGeneration++;
  state.orders=state.orders.filter(order=>!state.orderTombstones.has(order.id));try{persistPendingOrderUpserts([],ids||[]);}catch(error){console.warn('[CloverOrder Orders] outbox tombstone cleanup failed',error);}for(const id of ids||[])state.syncPendingOrders.delete(id);cacheOrders();refreshOrders();
}
function persistPendingOrderDeletes(removedIds=[]) {
  const key=`${ORDER_DELETE_PENDING_PREFIX}${state.syncConfig.roomKey}`,merged=loadPendingOrderDeletes(state.syncConfig.roomKey);
  for(const id of state.syncPendingDeletes)merged.add(id);
  for(const id of removedIds){merged.delete(id);state.syncPendingDeletes.delete(id);}
  state.syncPendingDeletes=new Set(merged);localStorage.setItem(key,JSON.stringify([...merged]));
}
function orderToRow(order) {
  const product=state.master.find(item=>item.id===order.productId),orderCode=String(order.code||product?.code||'').trim(),lowestPriceCompare=orderNeedsLowestPriceCompare({...order,code:orderCode});
  const baseStatus=order.cartedAt?`장바구니 담기 완료 · ${order.cartedAt} · ${order.cartedSupplier||order.supplier||''}`:order.extensionMessage&&!order.cartedAt?`${order.status||'검토 필요'} · ${order.extensionMessage}`:order.status||'검토 필요';
  const barcodeSuffix=order.scannedBarcode?` · [SCAN:${String(order.scannedBarcode).replace(/\D/g,'')}]`:'';
  const codeDigits=insuranceCodeDigits(orderCode),insuranceSuffix=/^\d{6,}$/.test(codeDigits)?` · [INS:${codeDigits}]`:'';
  const manualSupplierSuffix=order.supplierManuallySelected?' · [SUPPLIER:MANUAL]':'',ruleSuffix=order.supplierRuleKeyword&&!order.supplierManuallySelected?` · [RULE:${encodeURIComponent(order.supplierRuleKeyword)}]`:'';
  const arrivalSuffix=order.arrivalBatchId&&Number.isInteger(Number(order.arrivalBatchIndex))?` · [ENTRY:${order.arrivalBatchId}:${Number(order.arrivalBatchIndex)}]`:'';
  const lastAddedAt=Number(order.lastAddedAt)||Date.parse(order.lastAddedAt||order.createdAt||order.updatedAt||'')||Date.now(),addedSuffix=` · [ADDED:${lastAddedAt}]`;
  const attemptedSuppliers=normalizeAttemptedSuppliers(order.attemptedSuppliers),attemptedSupplierSuffix=attemptedSuppliers.length?` · [TRIED:${attemptedSuppliers.join('|')}]`:'';
  return {id:order.id,room_key:state.syncConfig.roomKey,work_date:order.workDate||todayLocal(),drug_name:order.name,unit:normalizeOrderPack(order.pack),qty:Number(order.quantity)||1,order_mode:lowestPriceCompare?'lowest_price':(order.orderType||'unclassified'),wholesaler:order.supplier||'',approved:order.status==='확정',status:`${baseStatus}${barcodeSuffix}${insuranceSuffix}${manualSupplierSuffix}${ruleSuffix}${arrivalSuffix}${addedSuffix}${attemptedSupplierSuffix}`,source_device:order.sourceDevice||getDeviceId(),updated_at:order.updatedAt||new Date().toISOString()};
}
function masterToRow(product) {
  return {id:product.id,room_key:state.syncConfig.roomKey,drug_name:product.name,order_mode:product.lowestPriceCompare?'lowest_price':(product.orderType||'unclassified'),allowed_units:product.packs||[],wholesaler:product.supplier||'',insurance_code:product.code||'',updated_at:product.updatedAt||new Date().toISOString()};
}
function remoteMaster(row) {
  const current=buildMasterIndex().byId.get(row.id);
  const product=normalizeProduct({id:row.id,code:row.insurance_code,name:row.drug_name,manufacturer:current?.manufacturer||'',aliases:current?.aliases||[],barcodes:current?.barcodes||[],packs:row.allowed_units||[],packSettings:current?.packSettings||state.packProductSettings?.[row.id]||{},orderType:row.order_mode,supplier:row.wholesaler,lowestPriceCompare:row.order_mode==='lowest_price',supplierSource:current?.supplierSource||'',supplierRuleKeyword:current?.supplierRuleKeyword||'',fixedSupplier:current?.fixedSupplier||false,updatedAt:row.updated_at});
  const manualSupplier=configuredManualWholesaler(product);if(manualSupplier){product.supplier=manualSupplier;product.supplierSource='manual';product.supplierRuleKeyword='';product.manualWholesaler=true;product.fixedSupplier=true;}
  restoreProductManufacturer(product,true);return product;
}
function remoteOrder(row,orderById=new Map(state.orders.map(order=>[order.id,order])),productById=buildMasterIndex().byId) {
  const pack=normalizeOrderPack(row.unit),current=orderById.get(row.id),currentIsNewer=!!current&&(Date.parse(current.updatedAt||0)||0)>(Date.parse(row.updated_at||0)||0);
  const rawStatus=String(row.status||'검토 필요'),insuranceMarker=rawStatus.match(/ · \[INS:(\d{6,20})\]/),codeFromMarker=insuranceMarker?.[1]||current?.code||'';
  const codedMatch=codeFromMarker?resolveProductMatch({code:codeFromMarker,name:row.drug_name}):null,match=codedMatch?.product?codedMatch:resolveProductMatch({name:row.drug_name}),currentProduct=current?.productId?productById.get(current.productId):null,product=codedMatch?.product||currentProduct||match.product;
  const approved=row.approved===true||row.approved==='true',rawType=['auto','manual','unclassified','lowest_price'].includes(row.order_mode)?row.order_mode:'unclassified';
  const code=codeFromMarker||product?.code||'',hasInsuranceCode=/^\d{6,}$/.test(insuranceCodeDigits(code)),type=hasInsuranceCode&&rawType==='lowest_price'?'manual':rawType,lowestPriceCompare=!hasInsuranceCode&&(rawType==='lowest_price'||!!current?.lowestPriceCompare);
  const scanMarker=rawStatus.match(/ · \[SCAN:(\d{6,20})\]/),entryMarker=rawStatus.match(/ · \[ENTRY:([A-Za-z0-9-]{1,64}):(\d+)\]/),addedMarker=rawStatus.match(/ · \[ADDED:(\d{10,16})\]/),triedMarker=rawStatus.match(/ · \[TRIED:([^\]]+)\]/),attemptedSuppliers=triedMarker?normalizeAttemptedSuppliers(triedMarker[1].split('|')):normalizeAttemptedSuppliers(current?.attemptedSuppliers);
  const ruleMarker=rawStatus.match(/ · \[RULE:([^\]]+)\]/);let supplierRuleKeyword='';
  if(!rawStatus.includes(' · [SUPPLIER:MANUAL]')){try{supplierRuleKeyword=ruleMarker?decodeURIComponent(ruleMarker[1]):current?.supplierRuleKeyword||'';}catch{supplierRuleKeyword='';}}
  const supplierManuallySelected=rawStatus.includes(' · [SUPPLIER:MANUAL]')||!ruleMarker&&!!current?.supplierManuallySelected,storedStatus=rawStatus.replace(/ · \[SCAN:\d{6,20}\]/,'').replace(/ · \[INS:\d{6,20}\]/,'').replace(/ · \[ENTRY:[A-Za-z0-9-]{1,64}:\d+\]/,'').replace(/ · \[ADDED:\d{10,16}\]/,'').replace(/ · \[TRIED:[^\]]+\]/,'').replace(' · [SUPPLIER:MANUAL]','').replace(/ · \[RULE:[^\]]+\]/,'');
  const carted=storedStatus.match(/^장바구니 담기 완료 · (\d{4}-\d{2}-\d{2}) · (.*)$/),failure=storedStatus.match(/^(확정|검토 필요|거래처 확인 필요|전 도매처 품절) · (.*)$/),status=failure?.[1]||storedStatus;
  return {id:row.id,productId:product?.id||'',code,name:row.drug_name,pack,quantity:Number(row.qty)||1,supplier:row.wholesaler||'',customSupplier:'',customSupplierActive:false,supplierManuallySelected,supplierRuleKeyword,fixedSupplier:!!supplierRuleKeyword||supplierManuallySelected&&!!current?.fixedSupplier,customPack:pack,customPackActive:false,orderType:type,lowestPriceCompare,status:approved?'확정':status,extensionMessage:failure?.[2]||current?.extensionMessage||'',attemptedSuppliers,matchNeedsReview:codedMatch?.product?false:current?.matchNeedsReview??match.matchNeedsReview,matchSuggestions:current?.matchSuggestions||match.candidates.map(candidate=>candidate.product.id),cartedAt:carted?.[1]||(currentIsNewer?current?.cartedAt:''),cartedSupplier:carted?.[2]||(currentIsNewer?current?.cartedSupplier:''),compareStatus:current?.compareStatus||'',supplierFailures:current?.supplierFailures||{},scannedBarcode:current?.scannedBarcode||scanMarker?.[1]||'',arrivalBatchId:entryMarker?.[1]||(currentIsNewer?current?.arrivalBatchId||'':''),arrivalBatchIndex:entryMarker?Number(entryMarker[2]):(currentIsNewer?current?.arrivalBatchIndex:undefined),lastAddedAt:Number(addedMarker?.[1])||Number(current?.lastAddedAt)||Date.parse(current?.createdAt||current?.updatedAt||row.updated_at||'')||Date.now(),workDate:row.work_date,sourceDevice:row.source_device||'',updatedAt:row.updated_at};
}
function mergeMasterRows(rows) {
  const byId=new Map(state.master.map(p=>[p.id,p])),supplierRepairs=[];
  for(const row of rows){if(!row?.id||!row.drug_name||isSupplierSettingsRow(row))continue;const product=remoteMaster(row);if(row.wholesaler&&!product.manualWholesaler&&normalizeOrderSupplier(row.wholesaler)!==product.supplier)supplierRepairs.push(product.id);byId.set(row.id,product);}
  const before=[...byId.values()],deduped=deduplicateMasterProducts(before),keepIds=new Set(deduped.map(p=>p.id));
  state.master=deduped;collectProductManufacturers(state.master);applySupplierRulesToMaster({notify:false});storeMasterCache();renderMaster();updateCounts();refreshOrders();repairAselionCatalog();if(supplierRepairs.length)queueMasterSync(supplierRepairs.filter(id=>keepIds.has(id)));
  deleteSupabaseMasterIds(before.filter(product=>!keepIds.has(product.id)).map(product=>product.id));
}
function replaceMasterRows(rows,localChangesAfter=Date.now()) {
  const rawRows=(rows||[]).filter(row=>row?.id&&row.drug_name&&!isSupplierSettingsRow(row)),supplierRepairs=[],remoteRows=rawRows.map(row=>{const product=remoteMaster(row);if(row.wholesaler&&!product.manualWholesaler&&normalizeOrderSupplier(row.wholesaler)!==product.supplier)supplierRepairs.push(product.id);return product;});
  const byId=new Map(remoteRows.map(product=>[product.id,product]));
  const retainedPending=new Set();
  for(const product of state.master){
    if(!state.syncPendingMasters.has(product.id))continue;
    if(Date.parse(product.updatedAt||0)>=localChangesAfter){byId.set(product.id,product);retainedPending.add(product.id);}
  }
  state.syncPendingMasters=retainedPending;
  const before=[...byId.values()],deduped=deduplicateMasterProducts(before),keepIds=new Set(deduped.map(product=>product.id));
  const remoteDuplicateIds=rawRows.filter(row=>!keepIds.has(row.id)).map(row=>row.id);
  state.masterSnapshotReady=true;
  state.master=deduped;collectProductManufacturers(state.master);applySupplierRulesToMaster({notify:false});storeMasterCache();renderMaster();updateCounts();refreshOrders();repairAselionCatalog();if(supplierRepairs.length)queueMasterSync(supplierRepairs.filter(id=>keepIds.has(id)));
  deleteSupabaseMasterIds(remoteDuplicateIds);
}
function deleteSupabaseMasterIds(ids) {
  if(!state.syncClient||!ids?.length)return;
  state.syncClient.from('pharmacy_master').delete().in('id',[...new Set(ids)]).eq('room_key',state.syncConfig.roomKey).then(({error})=>{if(error)console.warn('Supabase 중복 약품 정리 실패',error.message);});
}
function compareIncomingOrderPlacement(a,b) {
  const addedA=Number(a.lastAddedAt)||Date.parse(a.createdAt||a.updatedAt||'')||0,addedB=Number(b.lastAddedAt)||Date.parse(b.createdAt||b.updatedAt||'')||0;
  if(addedA!==addedB)return addedB-addedA;
  if(a.arrivalBatchId&&a.arrivalBatchId===b.arrivalBatchId)return Number(a.arrivalBatchIndex||0)-Number(b.arrivalBatchIndex||0);
  return (Date.parse(b.updatedAt||0)||0)-(Date.parse(a.updatedAt||0)||0);
}
function mergeOrderRows(rows) {
  const tombstones=currentOrderTombstones(),byId=new Map(state.orders.filter(order=>!tombstones.has(order.id)).map(o=>[o.id,o])),orderById=new Map(byId),productById=buildMasterIndex().byId,existingIds=new Set(byId.keys()),additions=[],repositioned=[],staleCompleted=[];
  for(const row of rows){if(!row?.id||tombstones.has(row.id)||!row.drug_name)continue;const remote=remoteOrder(row,orderById,productById),local=byId.get(row.id),chosen=local&&Date.parse(local.updatedAt||0)>Date.parse(remote.updatedAt||0)?local:remote;if(!shouldShowOrderOnTodayScreen(chosen)){if(isPreviousCompletedOrder(chosen))staleCompleted.push(chosen);byId.delete(row.id);continue;}byId.set(row.id,chosen);if(!existingIds.has(row.id)){existingIds.add(row.id);additions.push(chosen);}else if(local&&((Number(chosen.lastAddedAt)||0)>(Number(local.lastAddedAt)||0)||chosen.arrivalBatchId&&chosen.arrivalBatchId!==local.arrivalBatchId))repositioned.push(chosen);}
  const promoted=new Map([...additions,...repositioned].map(order=>[order.id,order])),promotedIds=new Set(promoted.keys()),orderedPromoted=[...promoted.values()].sort(compareIncomingOrderPlacement);state.orders=[...orderedPromoted,...[...byId.values()].filter(order=>!promotedIds.has(order.id))].filter(shouldShowOrderOnTodayScreen);applySupplierRulesToOrders();cacheOrders();cleanupPreviousCompletedOrders(staleCompleted);refreshOrders();
}
function replaceOrderRows(rows,localChangesAfter=Date.now()) {
  const tombstones=currentOrderTombstones(),byId=new Map(),previousById=new Map(state.orders.map(order=>[order.id,order])),productById=buildMasterIndex().byId,existingIds=[...previousById.keys()],staleCompleted=[];
  for(const row of rows||[]){if(!row?.id||tombstones.has(row.id)||!row.drug_name)continue;const order=remoteOrder(row,previousById,productById);if(shouldShowOrderOnTodayScreen(order))byId.set(row.id,order);else if(isPreviousCompletedOrder(order))staleCompleted.push(order);}
  const snapshotStartedAt=Number(localChangesAfter)||0;
  for(const order of state.orders){if(tombstones.has(order.id)||!shouldShowOrderOnTodayScreen(order))continue;const changedDuringSnapshot=(Date.parse(order.updatedAt||'')||0)>=snapshotStartedAt;if(!state.syncPendingOrders.has(order.id)&&!changedDuringSnapshot)continue;byId.set(order.id,order);}
  const known=existingIds.filter(id=>byId.has(id)),knownSet=new Set(known),newOrders=[...byId.values()].filter(order=>!knownSet.has(order.id)),repositioned=known.map(id=>({order:byId.get(id),previous:previousById.get(id)})).filter(({order,previous})=>order&&previous&&((Number(order.lastAddedAt)||0)>(Number(previous.lastAddedAt)||0)||order.arrivalBatchId&&order.arrivalBatchId!==previous.arrivalBatchId)).map(({order})=>order),promoted=new Map([...newOrders,...repositioned].map(order=>[order.id,order])),promotedIds=new Set(promoted.keys());
  state.orders=[...[...promoted.values()].sort(compareIncomingOrderPlacement),...known.map(id=>byId.get(id)).filter(order=>!promotedIds.has(order.id))].filter(shouldShowOrderOnTodayScreen);applySupplierRulesToOrders();cacheOrders();cleanupPreviousCompletedOrders(staleCompleted);refreshOrders();
}
let syncClientSignature='';
async function fetchAllSupabaseRows(buildQuery,pageSize=1000) {
  const rows=[];
  for(let offset=0;;offset+=pageSize){
    const {data,error}=await buildQuery(offset,offset+pageSize-1);
    if(error)throw error;
    const page=data||[];rows.push(...page);
    if(page.length<pageSize)return rows;
  }
}
async function ensureSyncClient(config) {
  const signature=`${config.url}|${config.anonKey}`;
  if(state.syncClient&&syncClientSignature===signature)return state.syncClient;
  if(state.syncClient){const channels=state.syncClient.getChannels?.()||[],oldRoom=state.syncChannelRoom;for(const channel of channels)if(channel===state.syncChannel||oldRoom&&realtimeChannelName(channel)===`pharmacy-room-${oldRoom}`)await state.syncClient.removeChannel(channel);state.syncChannel=null;state.syncChannelRoom='';}
  const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2');
  state.syncClient=createClient(config.url,config.anonKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},realtime:{params:{eventsPerSecond:10}}});
  syncClientSignature=signature;return state.syncClient;
}
function realtimeChannelName(channel) { return String(channel?.topic||'').replace(/^realtime:/,''); }
function channelIsJoinedOrJoining(channel) { return ['joined','joining'].includes(String(channel?.state||'').toLowerCase()); }
async function removeRoomChannels(client,roomKey) {
  if(!client)return;
  const name=`pharmacy-room-${roomKey}`,channels=new Set(client.getChannels?.()||[]);if(state.syncChannel&&state.syncChannelRoom===roomKey)channels.add(state.syncChannel);
  for(const channel of channels)if(channel===state.syncChannel&&state.syncChannelRoom===roomKey||realtimeChannelName(channel)===name)await client.removeChannel(channel);
  if(state.syncChannelRoom===roomKey){state.syncChannel=null;state.syncChannelRoom='';}
}
async function ensureRealtimeChannel(client,roomKey) {
  const name=`pharmacy-room-${roomKey}`,channels=client.getChannels?.()||[],matching=channels.filter(channel=>realtimeChannelName(channel)===name);
  const referenced=state.syncChannel&&state.syncChannelRoom===roomKey?state.syncChannel:null;
  const reusable=referenced&&channelIsJoinedOrJoining(referenced)?referenced:matching.find(channel=>channelIsJoinedOrJoining(channel));
  if(reusable){for(const channel of matching)if(channel!==reusable)await client.removeChannel(channel);state.syncChannel=reusable;state.syncChannelRoom=roomKey;return reusable;}
  for(const channel of matching)await client.removeChannel(channel);
  if(referenced&&!matching.includes(referenced))await client.removeChannel(referenced);
  if(state.syncChannel===referenced){state.syncChannel=null;state.syncChannelRoom='';}
  let channel=client.channel(name)
    .on('postgres_changes',{event:'*',schema:'public',table:'pharmacy_master',filter:`room_key=eq.${roomKey}`},applyMasterEvent)
    .on('postgres_changes',{event:'*',schema:'public',table:'pharmacy_orders',filter:`room_key=eq.${roomKey}`},applyOrderEvent);
  state.syncChannel=channel;state.syncChannelRoom=roomKey;
  channel.subscribe(status=>{
    if(status==='SUBSCRIBED'){syncStatus('연결됨',true);}
    else if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status)){if(state.syncChannel===channel){state.syncChannel=null;state.syncChannelRoom='';}syncStatus('Offline');}
  });
  return channel;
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
  const tombstones=currentOrderTombstones(),ordersById=new Map(state.orders.map(order=>[order.id,order]));for(const row of loadPendingOrderUpserts(state.syncConfig.roomKey))if(!ordersById.has(row.order.id))ordersById.set(row.order.id,row.order);const rows=ids.filter(id=>!tombstones.has(id)).map(id=>ordersById.get(id)).filter(Boolean).map(orderToRow);
  if(!rows.length)return;
  rows.forEach(row=>rememberLocalEcho('orders',row.id,row.updated_at));
  const {error}=await state.syncClient.from('pharmacy_orders').upsert(rows,{onConflict:'id'});
  if(error)throw error;
}
function flushPendingOrderSync() {
  clearTimeout(state.syncOrderTimer);state.syncOrderTimer=null;
  if(!state.syncClient){const waiters=state.syncOrderWaiters.splice(0);waiters.forEach(resolve=>resolve(false));return Promise.resolve(false);}
  const upserts=[...state.syncPendingOrders],deletes=[...state.syncPendingDeletes],waiters=state.syncOrderWaiters.splice(0);
  state.syncPendingOrders.clear();state.syncPendingDeletes.clear();
  if(!upserts.length&&!deletes.length)return state.syncOrderQueue;
  const operation=state.syncOrderQueue.catch(()=>{}).then(async()=>{
    const outboxById=new Map(loadPendingOrderUpserts(state.syncConfig.roomKey).map(row=>[row.order.id,row])),sentRevisions=new Map(upserts.map(id=>[id,outboxById.get(id)?.revision]).filter(([,revision])=>revision));
    await syncOrderRows(upserts);
    for(const id of acknowledgePendingOrderUpserts(sentRevisions))state.syncPendingOrders.delete(id);
    if(deletes.length){const {error}=await state.syncClient.from('pharmacy_orders').delete().in('id',deletes).eq('room_key',state.syncConfig.roomKey);if(error)throw error;}
    persistPendingOrderDeletes(deletes);
    return true;
  });
  state.syncOrderQueue=operation;
  operation.then(()=>waiters.forEach(resolve=>resolve(true)),error=>{
    for(const id of upserts)if(!currentOrderTombstones().has(id))state.syncPendingOrders.add(id);
    for(const id of deletes)state.syncPendingDeletes.add(id);persistPendingOrderDeletes();
    syncStatus('Offline');console.warn('Supabase 주문 동기화 실패',error.message);waiters.forEach(resolve=>resolve(false));
  });
  return operation;
}
function queueMasterSync(ids) {
  if(!state.syncClient||!ids?.length)return;
  ids.forEach(id=>state.syncPendingMasters.add(id));clearTimeout(state.syncMasterTimer);
  if(!state.masterSnapshotReady)return;
  const flush=()=>{if(state.composing||Date.now()<state.compositionQuietUntil){state.syncMasterTimer=setTimeout(flush,500);return;}flushPendingMasterSync();};
  state.syncMasterTimer=setTimeout(flush,500);
}
function flushPendingMasterSync() {
  if(!state.syncClient||!state.masterSnapshotReady)return state.syncMasterQueue;
  const pending=[...state.syncPendingMasters].filter(id=>state.master.some(product=>product.id===id));state.syncPendingMasters.clear();
  if(!pending.length)return state.syncMasterQueue;
  state.syncMasterQueue=state.syncMasterQueue.then(()=>syncMasterRows(pending)).catch(error=>{console.warn('Supabase 약품 동기화 실패',error.message);});
  return state.syncMasterQueue;
}
function saveOrders(ids=[],deletedIds=[],completedIncomingIds=[]) {
  const now=new Date().toISOString();
  const orderById=new Map(state.orders.map(order=>[order.id,order]));for(const id of ids){const order=orderById.get(id);if(order){Object.assign(order,normalizeStoredOrder(order));order.updatedAt=now;order.workDate=order.workDate||todayLocal();order.sourceDevice=order.sourceDevice||getDeviceId();}}
  if(deletedIds.length)markOrdersDeleted(deletedIds);
  state.orderOutboxWriteFailed=false;try{persistPendingOrderUpserts(ids,deletedIds,completedIncomingIds);}catch(error){state.orderOutboxWriteFailed=true;console.error('[CloverOrder Orders] local outbox write failed',error);toast('⚠ 주문 로컬 저장에 실패했습니다. 저장 공간을 확인해주세요.');}
  cacheOrders();
  ids.forEach(id=>{if(currentOrderTombstones().has(id))return;state.syncPendingDeletes.delete(id);state.syncPendingOrders.add(id);});
  deletedIds.forEach(id=>{state.syncPendingOrders.delete(id);state.syncPendingDeletes.add(id);});if(deletedIds.length)persistPendingOrderDeletes();
  const result=new Promise(resolve=>state.syncOrderWaiters.push(resolve));clearTimeout(state.syncOrderTimer);
  if(!state.syncClient){const waiters=state.syncOrderWaiters.splice(0);waiters.forEach(resolve=>resolve(false));return Promise.resolve(false);}
  if(deletedIds.length)flushPendingOrderSync();
  else state.syncOrderTimer=setTimeout(()=>{
    if(state.composing||Date.now()<state.compositionQuietUntil){state.syncOrderTimer=setTimeout(()=>flushPendingOrderSync(),500);return;}
    flushPendingOrderSync();
  },500);
  return result;
}
function renderQuickOrderProductResults(query) {
  const target=$('quick-order-product-results'),needle=canonical(query);
  if(!needle){target.innerHTML='';target.hidden=true;renderQuickOrderPackOptions();return;}
  const matches=state.master.filter(product=>canonical([product.name,product.code,].join(' ')).includes(needle)).slice(0,8);
  target.innerHTML=matches.map(product=>`<button type="button" class="quick-order-option" data-quick-product="${escapeHtml(product.id)}"><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(product.code||'보험 Code 미등록')} · ${escapeHtml(product.packs.join(', ')||'규격 미등록')}</small></button>`).join('');
  target.hidden=!matches.length;
  target.querySelectorAll('[data-quick-product]').forEach(button=>button.onclick=()=>{const product=state.master.find(item=>item.id===button.dataset.quickProduct);if(!product)return;applyQuickOrderProduct(product);$('quick-order-pack').focus();});
  renderQuickOrderPackOptions();
}
function exactQuickOrderProduct(query) {
  return findProduct({name:query});
}
function applyQuickOrderProduct(product,preserveName=false) {
  const target=$('quick-order-product-results'),supplierSelect=$('quick-order-supplier');
  if($('quick-order-name').dataset.productId===product.id){if(!preserveName)$('quick-order-name').value=product.name;if(target)target.hidden=true;renderQuickOrderPackOptions();return;}
  $('quick-order-lowest-price-compare').checked=!!product.lowestPriceCompare;
  if(!preserveName)$('quick-order-name').value=product.name;$('quick-order-name').dataset.productId=product.id;$('quick-order-code').value=product.code||'';$('quick-order-pack').value='';
  const supplier=defaultOrderSupplier(product);supplierSelect.value=supplier&&[...supplierSelect.options].some(option=>option.value===supplier)?supplier:'';supplierSelect.dataset.manuallySelected='false';
  const useCustomSupplier=supplierSelect.value==='__new__';$('quick-order-new-supplier').hidden=!useCustomSupplier;$('quick-order-new-supplier').required=useCustomSupplier;
  if(target)target.hidden=true;
  renderQuickOrderPackOptions();
}
function renderQuickOrderPackOptions() {
  const target=$('quick-order-pack-options');if(!target)return;
  const product=state.master.find(item=>item.id===$('quick-order-name').dataset.productId);
  const packs=product?.packs||[];
  if(!packs.length){target.innerHTML='';target.hidden=true;return;}
  if(packs.length===1&&!$('quick-order-pack').value)$('quick-order-pack').value=packs[0];
  target.hidden=false;
  target.innerHTML=packs.map(pack=>{const selected=packSettingKey(pack)===packSettingKey($('quick-order-pack').value);return `<button type="button" class="quick-pack-option${selected?' selected':''}" data-quick-pack="${escapeHtml(pack)}" aria-pressed="${selected}">${escapeHtml(pack)}</button>`;}).join('');
  target.querySelectorAll('[data-quick-pack]').forEach(button=>button.onclick=()=>{const pack=button.dataset.quickPack,config=packSettingsFor(product,pack),supplier=defaultOrderSupplier(product,'',pack);$('quick-order-pack').value=pack;$('quick-order-lowest-price-compare').checked=config?!!config.lowestPriceCompare:!!product?.lowestPriceCompare;const select=$('quick-order-supplier');select.value=supplier&&[...select.options].some(option=>option.value===supplier)?supplier:'';select.dataset.manuallySelected='false';target.querySelectorAll('.quick-pack-option').forEach(option=>{const selected=option===button;option.classList.toggle('selected',selected);option.setAttribute('aria-pressed',String(selected));});});
}
function renderQuickOrderSupplierOptions() {
  const select=$('quick-order-supplier'),selected=select.value;
  const suppliers=[...new Set([...ORDER_SUPPLIERS,...state.master.map(product=>normalizeOrderSupplier(product.supplier)).filter(Boolean)])];
  select.innerHTML='<option value="">도매처 선택</option>'+suppliers.map(supplier=>`<option value="${escapeHtml(supplier)}">${escapeHtml(supplier)}</option>`).join('')+'<option value="__new__">새 도매처 직접 입력</option>';
  select.value=suppliers.includes(selected)?selected:'';
  $('quick-order-new-supplier').hidden=select.value!=='__new__';$('quick-order-new-supplier').required=select.value==='__new__';
}
function resetQuickOrderDialog() {
  $('quick-order-form').reset();$('quick-order-dialog').querySelector('h2').textContent='주문 품목 직접 추가';$('quick-order-form').querySelector('[type="submit"]').textContent='주문에 추가';
  $('quick-order-name').dataset.productId='';$('quick-order-product-results').innerHTML='';$('quick-order-product-results').hidden=true;$('quick-order-pack-options').innerHTML='';$('quick-order-pack-options').hidden=true;$('quick-order-quantity').value='1';$('quick-order-supplier').dataset.manuallySelected='false';renderQuickOrderSupplierOptions();
}
function addQuickOrder(event) {
  event.preventDefault();
  const name=$('quick-order-name').value.trim();
  const code=$('quick-order-code').value.trim();
  const pack=normalizeOrderPack($('quick-order-pack').value);
  const quantity=Number($('quick-order-quantity').value);
  const supplierChoice=$('quick-order-supplier').value;
  const supplier=(supplierChoice==='__new__'?$('quick-order-new-supplier').value:supplierChoice).trim();
  const product=state.master.find(item=>item.id===$('quick-order-name').dataset.productId)||resolveProductMatch({code,name}).product;
  const match=product?null:resolveProductMatch({code,name});
  if(!name||!pack||!Number.isInteger(quantity)||quantity<1||quantity>999){toast('약품명, 규격과 1~999 사이의 정수 수량을 확인해주세요.');return;}
  const manualSupplier=$('quick-order-supplier').dataset.manuallySelected==='true',packSettings=packSettingsFor(product,pack),configuredSupplier=configuredManualWholesaler(product,pack);
  const resolvedSupplier=defaultOrderSupplier(product||name,manualSupplier?supplier:'',pack);
  const knownSupplier=state.master.some(item=>item.supplier===resolvedSupplier)||ORDER_SUPPLIERS.includes(resolvedSupplier);
  const selectedCompare=packSettings?!!packSettings.lowestPriceCompare:(!!product?.lowestPriceCompare||$('quick-order-lowest-price-compare')?.checked);
  const scanCode=pendingDesktopBarcodeCode;
  if(scanCode&&product){rememberScannedBarcode(product,scanCode);saveBarcodePackMapping(scanCode,pack);}
  const order={id:crypto.randomUUID(),productId:product?.id||'',code:code||product?.code||scanCode||'',name:product?.name||name,pack,quantity,supplier:resolvedSupplier||(selectedCompare?enabledSupplierPriority()[0]:''),customSupplier:resolvedSupplier,customSupplierActive:!!resolvedSupplier&&!knownSupplier,supplierManuallySelected:manualSupplier||!!configuredSupplier,customPack:pack,customPackActive:!product?.packs.includes(pack),orderType:packSettings?.orderType||product?.orderType||'unclassified',lowestPriceCompare:resolvedSupplier===EXCLUSIVE_SUPPLIER?false:selectedCompare,fixedSupplier:!!configuredSupplier,attemptedSuppliers:[],matchNeedsReview:!!match?.matchNeedsReview,matchSuggestions:(match?.candidates||[]).map(candidate=>candidate.product.id),status:'검토 필요',compareStatus:'',barcodeScan:!!scanCode,scannedBarcode:scanCode||'',lastAddedAt:Date.now(),workDate:todayLocal(),sourceDevice:getDeviceId(),updatedAt:new Date().toISOString()};
  applySupplierRulesToOrders([order],null,{persist:false});
  if(orderCanEnterCart(order)){order.status='확정';const saved=rememberCartOrderInMaster(order);saveMaster([saved.id]);}
  queueIncomingOrders([order]);pendingDesktopBarcodeCode='';refreshOrders();$('quick-order-dialog').close();resetQuickOrderDialog();toast('주문 목록에 품목을 추가했습니다.');
}
function applyMasterEvent(payload) {
  if(payload.eventType!=='DELETE'&&consumeLocalEcho('masters',payload.new))return;
  if(state.composing||Date.now()<state.compositionQuietUntil){state.deferredRemoteEvents.push({kind:'master',payload});scheduleUiFlush(500);return;}
  applyMasterEventNow(payload);
}
function applyOrderEvent(payload) {
  if(payload.eventType!=='DELETE'&&consumeLocalEcho('orders',payload.new))return;
  if(payload.eventType==='DELETE'&&payload.old?.id)markOrdersDeleted([payload.old.id]);
  else if(payload.new?.room_key===state.syncConfig.roomKey)state.orderSnapshotGeneration++;
  if(state.composing||Date.now()<state.compositionQuietUntil){state.deferredRemoteEvents.push({kind:'orders',payload});scheduleUiFlush(500);return;}
  applyOrderEventNow(payload);
}
function applyMasterEventNow(payload) {
  if(payload.eventType==='DELETE'){if(payload.old?.id===SUPPLIER_SETTINGS_PRODUCT_ID)return;state.master=state.master.filter(p=>p.id!==payload.old?.id);storeMasterCache();renderMaster();updateCounts();return;}
  if(payload.new?.room_key===state.syncConfig.roomKey){if(isSupplierSettingsRow(payload.new)){void reconcileSupplierSettingsRow(payload.new);return;}mergeMasterRows([payload.new]);}
}
function applyOrderEventNow(payload) {
  if(payload.eventType==='DELETE'){markOrdersDeleted([payload.old?.id]);cacheOrders();refreshOrders();return;}
  if(payload.new?.room_key===state.syncConfig.roomKey&&!currentOrderTombstones().has(payload.new?.id))mergeOrderRows([payload.new]);
}
async function performSyncNow() {
  while(state.composing||Date.now()<state.compositionQuietUntil)await new Promise(resolve=>setTimeout(resolve,100));
  const config=state.syncConfig;
  if(!config.url||!config.anonKey||!config.roomKey){if(state.syncClient&&state.syncChannelRoom)await removeRoomChannels(state.syncClient,state.syncChannelRoom);state.syncChannel=null;state.syncChannelRoom='';state.syncClient=null;syncClientSignature='';syncStatus('Offline · URL, Key, 동기화 Code를 입력하세요.');return false;}
  if(!/^[a-zA-Z0-9_-]{1,64}$/.test(config.roomKey)){syncStatus('Offline · 동기화 Code는 영문·숫자·-_만 사용할 수 있습니다.');return false;}
  state.masterSnapshotReady=false;
  if(!state.syncReady)syncStatus('연결 중…');
  try{
    const client=await ensureSyncClient(config);
    await flushPendingOrderSync();
    if(state.syncChannelRoom&&state.syncChannelRoom!==config.roomKey)await removeRoomChannels(client,state.syncChannelRoom);
    const localChangesAfter=Date.now(),orderGeneration=state.orderSnapshotGeneration,today=todayLocal(),monthStart=`${today.slice(0,7)}-01`,monthKey=`${config.roomKey}:${today.slice(0,7)}`;
    const monthOrdersRequest=state.monthOrdersKey===monthKey?Promise.resolve(null):today===monthStart?Promise.resolve([]):fetchAllSupabaseRows((from,to)=>client.from('pharmacy_orders').select('*').eq('room_key',config.roomKey).gte('work_date',monthStart).lt('work_date',today).order('work_date',{ascending:true}).range(from,to));
    const previousPendingRequest=fetchAllSupabaseRows((from,to)=>client.from('pharmacy_orders').select('*').eq('room_key',config.roomKey).lt('work_date',today).or('status.is.null,status.not.like.장바구니 담기 완료%').order('work_date',{ascending:false}).range(from,to));
    const [masters,orders,previousPending,monthOrders]=await Promise.all([
      fetchAllSupabaseRows((from,to)=>client.from('pharmacy_master').select('*').eq('room_key',config.roomKey).order('id',{ascending:true}).range(from,to)),
      client.from('pharmacy_orders').select('*').eq('room_key',config.roomKey).eq('work_date',today),
      previousPendingRequest,
      monthOrdersRequest
    ]);
    if(orders.error)throw orders.error;
    if(previousPending.error)throw previousPending.error;
    const screenOrderRows=[...(orders.data||[]),...(previousPending||[])];
    await reconcileSupplierSettingsRow(masters.find(isSupplierSettingsRow)||null);
    if(state.composing||Date.now()<state.compositionQuietUntil){
      state.deferredRemoteEvents.push({kind:'masterRows',rows:masters,localChangesAfter},{kind:'orderRows',rows:screenOrderRows,localChangesAfter,generation:orderGeneration});
      scheduleUiFlush(500);
    }else{
      replaceMasterRows(masters,localChangesAfter);if(orderGeneration===state.orderSnapshotGeneration)replaceOrderRows(screenOrderRows,localChangesAfter);
      if(monthOrders!==null){const orderById=new Map(state.orders.map(order=>[order.id,order])),productById=buildMasterIndex().byId;state.monthOrders=(monthOrders||[]).map(row=>remoteOrder(row,orderById,productById));state.monthOrdersKey=monthKey;}
      refreshOrders();
      clearTimeout(state.syncMasterTimer);await flushPendingMasterSync();
    }
    cacheOrders();
    const realtimeChannel=await ensureRealtimeChannel(client,config.roomKey);if(String(realtimeChannel?.state||'').toLowerCase()==='joined')syncStatus('연결됨',true);
    if(state.syncReady)$('sync-status').textContent='연결됨 · 지금 동기화 완료';
    else $('sync-status').textContent='Data 동기화 완료 · 실시간 연결 중';
    return true;
  }catch(error){syncStatus(`Offline · ${error.message||'연결 실패'}`);console.warn('Supabase 연결 실패',error);return false;}
}
async function syncNow() {
  if(state.syncInFlight)return state.syncInFlight;
  const run=Promise.resolve().then(()=>performSyncNow());state.syncInFlight=run;
  try{return await run;}finally{if(state.syncInFlight===run)state.syncInFlight=null;}
}
function saveSyncConfig() {
  const config={url:$('supabase-url').value.trim().replace(/\/$/,''),anonKey:$('supabase-key').value.trim(),roomKey:$('supabase-room').value.trim()||'clover'};
  const changed=config.url!==state.syncConfig.url||config.anonKey!==state.syncConfig.anonKey||config.roomKey!==state.syncConfig.roomKey;
  localStorage.setItem(SYNC_CONFIG_KEY,JSON.stringify(config));
  const roomChanged=config.roomKey!==state.syncConfig.roomKey;state.syncConfig=config;if(roomChanged){state.masterSnapshotReady=false;state.orderSnapshotGeneration++;state.orderTombstones=loadOrderTombstones(config.roomKey);state.syncPendingDeletes=loadPendingOrderDeletes(config.roomKey);}
  if(changed){state.syncReady=false;syncStatus('연결 중…');}
  if(roomChanged){state.master=loadMasterForRoom(config.roomKey);state.orders=loadLocalOrders(config.roomKey,state.orderTombstones);state.syncPendingOrders=new Set(loadPendingOrderUpserts(config.roomKey).map(row=>row.order.id));state.duplicateQueue=loadIncomingOrderQueue(config.roomKey);renderMaster();refreshOrders();updateCounts();processIncomingOrderQueue();}
  return syncNow();
}
function initializeSync() {
  $('supabase-url').value=state.syncConfig.url;$('supabase-key').value=state.syncConfig.anonKey;$('supabase-room').value=state.syncConfig.roomKey;
  if(state.syncConfig.anonKey)syncNow().then(ok=>{if(!ok){cleanupPreviousCompletedOrders();refreshOrders();}});else{cleanupPreviousCompletedOrders();refreshOrders();syncStatus('Offline · Supabase Key를 입력하세요.');}
}
function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function toast(message) { const el = $('toast'); el.textContent = message; el.classList.add('show'); clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove('show'), 2800); }
function showVendorTabRefreshNotice(message='확장 업데이트 후 거래처 탭을 F5로 새로고침해 주세요.') {
  const el=$('toast');if(!el)return;el.classList.add('is-top-notice');toast(message);clearTimeout(showVendorTabRefreshNotice.timer);showVendorTabRefreshNotice.timer=setTimeout(()=>el.classList.remove('is-top-notice'),3000);
}
function canonical(value) { return String(value || '').toLocaleLowerCase('ko').replace(/[\s\-_,./()\[\]]/g, ''); }
function medicineNameVariants(value) { const original=String(value||'').trim();if(!original)return[];const variants=new Set([original]),add=(pattern,replacement)=>{for(const name of [...variants]){const next=name.replace(pattern,replacement);if(next!==name)variants.add(next);}};add(/([가-힣])엠(?=[가-힣\d\s]|$)/g,'$1M');add(/([가-힣])M(?=[가-힣\d\s]|$)/gi,'$1엠');add(/에스알/gi,'SR');add(/sr/gi,'에스알');add(/연질캡슐(?=$|\s|\d)/i,'연질C');add(/연질c(?=$|\s|\d)/i,'연질캡슐');return[...variants]; }
function medicineNameKeys(values) { return [...new Set((Array.isArray(values)?values:[values]).flatMap(medicineNameVariants).map(canonical).filter(Boolean))]; }
function medicineNamesStartCompatible(leftValues,rightValues) {
  const left=medicineNameKeys(leftValues),right=medicineNameKeys(rightValues);
  return left.some(a=>right.some(b=>{const shared=[...a].reduce((count,char,index)=>count===index&&char===b[index]?count+1:count,0),shorter=Math.min([...a].length,[...b].length);return (a===b||a.startsWith(b)||b.startsWith(a))&&shorter>=3||shared>=Math.min(4,shorter)&&shorter>=3;}));
}
function findProduct(item) {
  return resolveProductMatch(item).product;
}
function resolveProductMatch(item) {
  const code=productCodeKey(item.code),names=medicineNameKeys(item.name),hasCode=!!code;
  const productNames=product=>[product.name,...(product.aliases||[])];
  const index=buildMasterIndex(),byCode=code?index.byCode.get(code):null;
  if(byCode)return{product:byCode,candidates:[],matchNeedsReview:false,source:'code'};
  if(!names.length)return{product:null,candidates:[],matchNeedsReview:false,source:'none'};
  const exactById=new Map();for(const name of names)for(const product of index.byName.get(name)||[])exactById.set(product.id,product);const exact=[...exactById.values()];
  if(exact.length===1){if(hasCode)return{product:null,candidates:[{product:exact[0],score:100,reason:'보험코드와 약품명 불일치'}],matchNeedsReview:true,source:'code-name-mismatch'};return{product:exact[0],candidates:[],matchNeedsReview:false,source:'exact'};}
  if(exact.length>1)return{product:null,candidates:exact.slice(0,5).map(product=>({product,score:100,reason:'정확한 이름 중복'})),matchNeedsReview:true,source:'ambiguous'};
  if(names.every(name=>name.length<2))return{product:null,candidates:[],matchNeedsReview:false,source:'none'};
  const included=state.master.filter(product=>medicineNamesStartCompatible(item.name,productNames(product))&&medicineNameKeys(productNames(product)).some(term=>names.some(name=>term.includes(name))));
  if(included.length===1&&hasCode)return{product:null,candidates:[{product:included[0],score:80,reason:'보험코드와 약품명 불일치'}],matchNeedsReview:true,source:'code-name-mismatch'};
  if(included.length===1)return{product:included[0],candidates:[],matchNeedsReview:false,source:'included'};
  if(included.length>1)return{product:null,candidates:included.slice(0,5).map(product=>({product,score:80,reason:'약품명 부분 일치'})),matchNeedsReview:true,source:'ambiguous'};
  return{product:null,candidates:[],matchNeedsReview:false,source:'none'};
}
function typeLabel(type) { return ORDER_TYPES[type] || ORDER_TYPES.unclassified; }
function updateCounts() { $('master-count').textContent=state.master.length;const empty=$('master-empty');if(empty)empty.classList.toggle('hidden',state.master.length>0); }
function visibleOrders() { return state.orders.filter(shouldShowOrderOnTodayScreen); }
function completedOrderBadge(order) { const completedAt=Date.parse(order?.updatedAt||'');if(!Number.isFinite(completedAt))return '장바구니 담기 완료';const cutoff=new Date(completedAt);cutoff.setHours(14,0,0,0);const period=new Date(completedAt)<cutoff?'오후 2시 이전 완료':'오후 2시 이후 완료',time=new Date(completedAt).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit',hour12:false});return `${period} · ${time}`; }
function normalizeOrderSupplier(value) {
  const raw=String(value||'').trim();const key=canonical(raw);
  if(key.includes('신덕')||key.includes('유팜몰')||key.includes('upharm'))return'신덕';
  if(key.includes('티제이')||key.includes('tjp')||key.includes('다람이'))return'티제이팜';
  if(key.includes('백제')||key.includes('ibjp'))return'백제약품';
  if(key.includes('청원')||key.includes('chungone'))return'청원양행';
  if(key.includes('지오팜')||key.includes('geopharm'))return'지오팜';
  return raw;
}
function normalizeAttemptedSuppliers(value) { return [...new Set((Array.isArray(value)?value:[]).map(normalizeOrderSupplier).filter(supplier=>ORDER_SUPPLIERS.includes(supplier)))]; }
function supplierRuleFor(productOrName) {
  const product=typeof productOrName==='string'?findProduct({name:productOrName})||{name:productOrName}:productOrName;
  return supplierRuleForCompiled(product,compiledSupplierRules());
}
let supplierRuleSource=null,compiledSupplierRuleIndex={rules:[],nodes:[{next:new Map(),fail:0,bestIndex:Number.POSITIVE_INFINITY}]};
function compiledSupplierRules(){
  if(supplierRuleSource===state.supplierRules)return compiledSupplierRuleIndex;
  const rules=(state.supplierRules||[]).map(value=>({key:canonical(value.keyword),value})).filter(rule=>rule.key),nodes=[{next:new Map(),fail:0,bestIndex:Number.POSITIVE_INFINITY}];
  rules.forEach((rule,index)=>{let node=0;for(const char of rule.key){let next=nodes[node].next.get(char);if(next===undefined){next=nodes.length;nodes[node].next.set(char,next);nodes.push({next:new Map(),fail:0,bestIndex:Number.POSITIVE_INFINITY});}node=next;}nodes[node].bestIndex=Math.min(nodes[node].bestIndex,index);});
  const queue=[];for(const child of nodes[0].next.values())queue.push(child);
  for(let head=0;head<queue.length;head++){const parent=queue[head];for(const [char,child] of nodes[parent].next){let fallback=nodes[parent].fail;while(fallback&&!nodes[fallback].next.has(char))fallback=nodes[fallback].fail;nodes[child].fail=nodes[fallback].next.get(char)??0;nodes[child].bestIndex=Math.min(nodes[child].bestIndex,nodes[nodes[child].fail].bestIndex);queue.push(child);}}
  compiledSupplierRuleIndex={rules,nodes};supplierRuleSource=state.supplierRules;return compiledSupplierRuleIndex;
}
function findCompiledSupplierRule(text,index=compiledSupplierRules()){if(index.rules.length<=8){for(const rule of index.rules)if(text.includes(rule.key))return rule.value;return null;}let node=0,best=Number.POSITIVE_INFINITY;for(const char of text){while(node&&!index.nodes[node].next.has(char))node=index.nodes[node].fail;node=index.nodes[node].next.get(char)??0;best=Math.min(best,index.nodes[node].bestIndex);}return Number.isFinite(best)?index.rules[best].value:null;}
function defaultOrderSupplier(productOrName,explicit='',pack='') {
  if(explicit)return normalizeOrderSupplier(explicit);
  return configuredManualWholesaler(productOrName,pack)||supplierRuleFor(productOrName)?.supplier||'신덕';
}
function orderCanEnterCart(order) { return !!(!order.matchNeedsReview&&String(order.pack||'').trim()&&(order.lowestPriceCompare||ORDER_SUPPLIERS.includes(normalizeOrderSupplier(order.supplier)))&&Number.isInteger(Number(order.quantity))&&Number(order.quantity)>0); }
function orderNeedsLowestPriceCompare(order) { if(normalizeOrderSupplier(order?.supplier)===EXCLUSIVE_SUPPLIER)return false;if(order?.supplierManuallySelected)return !!order.lowestPriceCompare;const product=state.master.find(item=>item.id===order?.productId),digits=insuranceCodeDigits(order?.code||product?.code);if(/^\d{6,}$/.test(digits))return false;return !!(order?.lowestPriceCompare||!orderPrice(order)); }
function applySupplierRulesToOrders(orders=state.orders,matchedRules=null,{persist=true}={}) {
  const changed=[],productsById=buildMasterIndex().byId,rules=compiledSupplierRules();
  for(const order of orders||[]){
    if(!isPendingOrder(order)||isGloballyOutOfStock(order)||pendingCartRequest(order.id))continue;
    if(order.supplierManuallySelected&&!order.supplierRuleKeyword)continue;
    const product=(String(order.code||'').trim()?findProduct(order):productsById.get(order.productId))||findProduct(order);
    const manualSupplier=configuredManualWholesaler(product,order.pack),rule=product&&matchedRules?.has(product.id)?matchedRules.get(product.id):supplierRuleForCompiled(product||order,rules);
    const supplier=manualSupplier||rule?.supplier||(order.supplierRuleKeyword?'신덕':'');
    if(!supplier)continue;
    const keyword=manualSupplier?'':rule?.keyword||'',fixed=!!(manualSupplier||rule),manual=!!manualSupplier;
    const supplierChanged=normalizeOrderSupplier(order.supplier)!==supplier;
    if(!supplierChanged&&order.supplierRuleKeyword===keyword&&!!order.fixedSupplier===fixed&&!!order.supplierManuallySelected===manual)continue;
    order.supplier=supplier;order.fixedSupplier=fixed;order.supplierManuallySelected=manual;order.supplierRuleKeyword=keyword;
    if(supplier===EXCLUSIVE_SUPPLIER){order.lowestPriceCompare=false;if(order.orderType==='lowest_price')order.orderType='manual';}
    if(supplierChanged){order.attemptedSuppliers=[];order.retryExhausted=false;order.extensionMessage='';order.matchCandidates=[];delete order.stockOffers;delete order.supplierFailures;order.status=orderCanEnterCart(order)?'확정':'검토 필요';}
    order.updatedAt=new Date().toISOString();changed.push(order.id);
  }
  if(persist&&changed.length)saveOrders(changed);return changed;
}
function supplierRuleForCompiled(product,rules,restore=true){
  if(!product)return null;if(restore)restoreProductManufacturer(product,true);
  const names=[product.name,...(product.aliases||[])].flatMap(medicineNameVariants),manufacturer=product.manufacturer||'';
  const text=canonical([product.code,manufacturer,...names,...names.map(name=>`${manufacturer} ${name}`),...names.map(name=>`${name} ${manufacturer}`)].filter(Boolean).join('|'));
  return findCompiledSupplierRule(text,rules);
}
function isGloballyOutOfStock(order) { return String(order?.status||'').trim()==='전 도매처 품절'; }
function readyCartOrders(orders=visibleOrders()) { return orders.filter(order=>!isGloballyOutOfStock(order)&&orderCanEnterCart(order)); }
function ordersForSupplier(supplier,orders=readyCartOrders()) { return orders.filter(order=>normalizeOrderSupplier(order.supplier)===supplier); }
function displayOrderDate(order) { const overdue=order.workDate&&order.workDate<todayLocal()&&!order.cartedAt&&!isGloballyOutOfStock(order);return order.workDate&&order.workDate!==todayLocal()?`<span class="order-date-badge${overdue?' is-overdue':''}">${escapeHtml(order.workDate.slice(5).replace('-','/'))}</span>`:''; }
function extensionFailureMarkup(order) {
  if(order.extensionMessage&&!order.cartedAt){
    const detail=String(order.extensionMessage),reason=shortOrderFailureSummary(detail);
    return `<span class="retry-error-wrap"><button type="button" class="retry-error-text" data-open-order-error="${escapeHtml(order.id)}" title="${escapeHtml(detail)}" aria-label="${escapeHtml(reason)} · 상세 오류 보기">${escapeHtml(reason)}</button><button type="button" class="retry-error-open" data-open-order-error="${escapeHtml(order.id)}" title="${escapeHtml(detail)}">해결</button></span>`;
  }
  if(order.status==='전 도매처 품절')return '<em class="retry-error">전 도매처 품절</em>';
  if(order.status==='거래처 확인 필요')return '<em class="retry-error">거래처 확인 필요</em>';
  return '';
}
function shortOrderFailureSummary(detail) {
  const text=String(detail||''),supplier=text.match(/^\[([^\]]+)\]/)?.[1]||text.match(/(신덕|지오팜|티제이팜|백제약품|청원양행)/)?.[1]||'거래처';
  let reason='담기 확인 필요';
  if(/#overlay_1|오버레이|로딩.*(?:지연|타임아웃)|타임아웃/i.test(text))reason='로딩 지연';
  else if(/검색0건|검색\s*0\s*건|검색건수\s*[:：]\s*0|검색.*결과.*없|결과가 없습니다/i.test(text))reason='검색 0건';
  else if(/품절|재고\s*0|재고 부족/i.test(text))reason='재고 없음';
  else if(/보험\s*코드|기준가코드|EDI/i.test(text))reason='보험코드 매칭 실패';
  else if(/규격|함량|포장/i.test(text))reason='규격 불일치';
  else if(/Receiving end|Could not establish connection|탭.*연결|응답.*끊/i.test(text))reason='거래처 연결 끊김';
  return `${supplier} ${reason}`;
}

function masterSearchEntries(query){const matches=query?state.master.filter(p=>[p.code,p.name,p.manufacturer,...p.barcodes,...p.packs,p.supplier,typeLabel(p.orderType),p.lowestPriceCompare?'최저가 비교':''].join(' ').toLocaleLowerCase('ko').includes(query)).sort((a,b)=>a.name.localeCompare(b.name,'ko',{sensitivity:'base'})):[];if(!state.masterSettingsMode)return matches;return matches.flatMap(product=>{const packs=[...new Set(product.packs.flatMap(value=>String(value).split(/[,，]/).map(pack=>pack.trim()).filter(Boolean)))];return (packs.length?packs:['']).map(pack=>({product,pack}));});}
function renderMaster(force=false) {
  const active=!!$('master-list-dialog')?.open;if(!force&&!active){state.pendingMasterRender=true;return;}
  if(!force&&(state.composing||isEditingRenderedList('master'))){state.pendingMasterRender=true;scheduleUiFlush();return;}
  const query=$('master-search').value.toLocaleLowerCase('ko').trim();
  const entries=masterSearchEntries(query);
  const pageSize=6,pageCount=Math.ceil(entries.length/pageSize);state.masterPage=Math.min(state.masterPage,Math.max(0,pageCount-1));
  const start=state.masterPage*pageSize,visibleEntries=entries.slice(start,start+pageSize);
  $('master-rows').innerHTML=visibleEntries.map(entry=>{const p=state.masterSettingsMode?entry.product:entry,pack=state.masterSettingsMode?entry.pack:'',config=pack?packSettingsFor(p,pack):null,price=pack?state.unitPrices[normalizeUnitPriceKey(p.code,pack)]?.price:null,supplier=normalizeOrderSupplier(config?.supplier||p.supplier);return `<article class="master-item" data-id="${escapeHtml(p.id)}"${pack?` data-pack="${escapeHtml(pack)}"`:''}><div class="master-item-title"><div><strong>${escapeHtml(p.name)}${pack?` (${escapeHtml(pack)})`:''}</strong><small>${escapeHtml(p.code||'보험 Code 미등록')}</small></div><div><button class="text-button edit-product" data-id="${escapeHtml(p.id)}" data-pack="${escapeHtml(pack)}">상세 수정</button></div></div><div class="master-item-meta"><div><span>기본 규격</span><p>${escapeHtml(pack||p.packs.join(', ')||'미등록')}</p></div>${supplier?`<div><span>주거래도매처</span><p>${escapeHtml(supplier)}</p></div>`:''}${price!==null?`<div><span>보험 약가</span><p>${escapeHtml(Number(price).toLocaleString('ko-KR'))}원</p></div>`:''}${config?.lowestPriceCompare?'<div><span>비교 설정</span><p>최저가 비교</p></div>':''}</div></article>`;}).join('')||`<p class="master-search-empty">${query?(state.master.length?'검색 결과가 없습니다.':'등록된 약품이 없습니다.'):'검색어를 입력하면 관련 약품이 표시됩니다.'}</p>`;
  $('master-dialog-count').textContent=entries.length;$('master-page-indicator').textContent=entries.length?`${start+1}–${Math.min(start+pageSize,entries.length)} / ${entries.length}`:query?'검색 결과 0개':'검색어 입력';
  document.querySelectorAll('#master-prev,[data-master-prev]').forEach(button=>button.disabled=state.masterPage<=0);
  document.querySelectorAll('#master-next,[data-master-next]').forEach(button=>button.disabled=state.masterPage>=pageCount-1);
  $('master-open').disabled=!state.master.length;
  $('master-total').textContent=query?`${entries.length}개 검색 결과`:'검색어를 입력하세요.';
  $('master-empty').classList.toggle('hidden',state.master.length>0);
  $('master-empty').textContent=state.master.length?'':'등록된 약품이 없습니다. 약품 CSV를 가져오거나 품목을 추가하세요.';
  document.querySelectorAll('.edit-product').forEach(button=>button.onclick=()=>openProduct(button.dataset.id,button.dataset.pack||''));
}

function renderSupplierRules() {
  const query=$('supplier-rule-keyword')?.value||'';
  renderSupplierRuleKeywordOptions(query);
  const target=$('supplier-rules-list');if(!target)return;
  const rules=state.supplierRules.map((rule,index)=>({rule,index}));
  target.innerHTML=rules.map(({rule,index})=>`<div class="supplier-rule-row"><strong>${escapeHtml(rule.keyword)}</strong><span>→ ${escapeHtml(rule.supplier)}</span><button type="button" class="text-button" data-rule-edit="${index}">수정</button><button type="button" class="text-button danger-text" data-rule-delete="${index}">삭제</button></div>`).join('')||'<p class="list-empty">등록된 거래처 규칙이 없습니다.</p>';
  target.querySelectorAll('[data-rule-edit]').forEach(button=>button.onclick=()=>{const rule=state.supplierRules[Number(button.dataset.ruleEdit)];$('supplier-rule-keyword').value=rule.keyword;$('supplier-rule-vendor').value=rule.supplier;$('supplier-rule-save').dataset.editIndex=button.dataset.ruleEdit;$('supplier-rule-save').textContent='규칙 수정';renderSupplierRules();$('supplier-rule-keyword').focus();});
  target.querySelectorAll('[data-rule-delete]').forEach(button=>button.onclick=()=>removeSupplierRules([Number(button.dataset.ruleDelete)]));
}
function renderSupplierRuleKeywordOptions(query='') {
  const target=$('supplier-rule-keyword-options');if(!target)return;
  const normalized=canonical(String(query||'').normalize('NFKC')),values=[...normalized].length>=2?[...new Set(state.master.flatMap(product=>[product.name,product.manufacturer]).map(value=>String(value||'').trim()).filter(value=>value&&canonical(value.normalize('NFKC')).includes(normalized)))].slice(0,100):[];
  target.innerHTML=values.map(value=>`<option value="${escapeHtml(value)}"></option>`).join('');
}
function removeSupplierRules(indexes) {
  const removed=indexes.map(index=>state.supplierRules[index]).filter(Boolean);if(!removed.length)return;
  state.supplierRules=state.supplierRules.filter((_,index)=>!indexes.includes(index));
  saveSupplierRules();applySupplierRulesToMaster({notify:false});
}
function renderSupplierPriority() {
  const target=$('supplier-priority-list');if(!target)return;
  state.supplierPriority=normalizeSupplierPriority(state.supplierPriority);
  target.innerHTML=state.supplierPriority.map((supplier,index)=>`<div class="priority-row"><strong>${escapeHtml(supplier)}</strong><label class="priority-select-label"><span class="sr-only">${escapeHtml(supplier)} 순위</span><select class="priority-select" data-priority-supplier="${escapeHtml(supplier)}" aria-label="${escapeHtml(supplier)} 순위">${state.supplierPriority.map((_,rank)=>`<option value="${rank+1}" ${index===rank?'selected':''}>${rank+1}순위</option>`).join('')}</select></label></div>`).join('');
  target.querySelectorAll('[data-priority-supplier]').forEach(select=>select.onchange=()=>{const currentIndex=state.supplierPriority.indexOf(select.dataset.prioritySupplier),nextIndex=Number(select.value)-1;if(currentIndex<0||nextIndex<0||nextIndex>=state.supplierPriority.length||currentIndex===nextIndex)return;const [supplier]=state.supplierPriority.splice(currentIndex,1);state.supplierPriority.splice(nextIndex,0,supplier);saveSupplierPriority();});
}
function saveSupplierRule() {
  const keyword=$('supplier-rule-keyword').value.trim(),supplier=$('supplier-rule-vendor').value;if(!keyword||!ORDER_SUPPLIERS.includes(supplier))return toast('keyword와 지정 도매처를 선택해주세요.');
  const index=Number($('supplier-rule-save').dataset.editIndex);const duplicate=state.supplierRules.findIndex((item,i)=>i!==index&&canonical(item.keyword)===canonical(keyword));if(duplicate>=0)return toast('같은 keyword 규칙이 이미 등록되어 있습니다.');const rule={keyword,supplier,fixed:true};if(Number.isInteger(index)&&index>=0&&index<state.supplierRules.length)state.supplierRules[index]=rule;else state.supplierRules.push(rule);
  delete $('supplier-rule-save').dataset.editIndex;$('supplier-rule-save').textContent='규칙 등록';$('supplier-rule-keyword').value='';$('supplier-rule-vendor').value='';saveSupplierRules();applySupplierRulesToMaster({notify:false});toast('거래처 규칙을 저장하고 일치 품목에 적용했습니다.');
}
function applySupplierRulesToMaster({notify=true}={}) {
  const changed=[],matchedRules=new Map(),rules=compiledSupplierRules(),manufacturerMap=state.productManufacturers||{};let needsManufacturerCollect=false;
  for(const product of state.master){
    restoreProductManufacturer(product,true);restoreManualWholesaler(product);
    const manufacturer=String(product.manufacturer||'').trim();if(manufacturer&&productManufacturerKeys(product).some(key=>manufacturerMap[key]!==manufacturer))needsManufacturerCollect=true;
    const rule=supplierRuleForCompiled(product,rules,false);if(rule)matchedRules.set(product.id,rule);
    if(configuredManualWholesaler(product))continue;
    if(rule){
      if(product.supplier===rule.supplier&&product.supplierSource==='rule'&&product.supplierRuleKeyword===rule.keyword&&product.fixedSupplier&&!product.manualWholesaler)continue;
      product.supplier=rule.supplier;product.supplierSource='rule';product.supplierRuleKeyword=rule.keyword;product.manualWholesaler=false;product.fixedSupplier=true;changed.push(product.id);
    }else if(product.supplierSource==='rule'||product.supplierRuleKeyword){
      product.supplier='신덕';product.supplierSource='default';product.supplierRuleKeyword='';product.manualWholesaler=false;product.fixedSupplier=false;changed.push(product.id);
    }
  }
  if(changed.length){saveMaster(changed,{deduplicate:false,collectManufacturers:needsManufacturerCollect});if(notify)toast(`${changed.length}개 품목에 거래처 규칙을 적용했습니다.`);}else if(notify)toast('적용할 약품이 없습니다.');
  applySupplierRulesToOrders(state.orders,matchedRules);
  return changed;
}

function renderOrders(force=false) {
  if(!force&&(state.composing||isEditingRenderedList('orders'))){state.pendingOrderRender=true;scheduleUiFlush();return;}
  let editor=null;
  if(force&&isEditingRenderedList('orders')){
    const active=document.activeElement,orderCard=active.closest('[data-order]');
    const field=active.dataset.field?'[data-field]':active.dataset.unitPriceOrder?'[data-unit-price-order]':'';
    if(orderCard&&field){editor={orderId:orderCard.dataset.order,field:active.dataset.field||active.dataset.unitPriceOrder,value:active.value,tagName:active.tagName,selectionStart:active.selectionStart,selectionEnd:active.selectionEnd};}
  }
  renderVendorCartGroups(readyCartOrders(visibleOrders()));
  if(editor){const selector=editor.tagName==='INPUT'&&editor.field&&document.querySelector(`#vendor-cart-groups [data-unit-price-order="${CSS.escape(editor.field)}"]`)?`[data-unit-price-order="${CSS.escape(editor.field)}"]`:`[data-field="${CSS.escape(editor.field)}"][data-order="${CSS.escape(editor.orderId)}"]`,replacement=$(`#vendor-cart-groups ${selector}`);if(replacement){replacement.value=editor.value;replacement.focus({preventScroll:true});if(Number.isInteger(editor.selectionStart)&&Number.isInteger(editor.selectionEnd))try{replacement.setSelectionRange(editor.selectionStart,editor.selectionEnd);}catch{}}}
}
function updateBottomBar() {
  const visible=visibleOrders(),cartOrders=readyCartOrders(visible),ready=cartOrders.filter(order=>!order.cartedAt).length;
  const cartOrderCount=$('cart-order-count');if(cartOrderCount)cartOrderCount.textContent=String(cartOrders.length);
  const outOfStockCount=state.orders.filter(isGloballyOutOfStock).length, outOfStockButton=$('all-out-of-stock-open'),outOfStockBadge=$('all-out-of-stock-count');
  if(outOfStockButton){outOfStockButton.classList.toggle('has-items',outOfStockCount>0);outOfStockButton.setAttribute('aria-label',`전체 품절 ${outOfStockCount}건`);outOfStockButton.title=outOfStockCount?`전체 품절 품목 ${outOfStockCount}건을 확인합니다.`:'전체 품절 품목이 없습니다.';}
  if(outOfStockBadge)outOfStockBadge.textContent=String(outOfStockCount);
  if($('all-out-of-stock-dialog')?.open)renderGlobalOutOfStockDialog({preserveSelection:true});
  const sendButton=$('send-cart-orders');
  if(sendButton){sendButton.disabled=ready===0;sendButton.title=ready===0?'담기 가능한 대기 품목이 없습니다.':state.extensionConnected?'전체 거래처 장바구니 담기를 시작합니다.':'클릭하면 확장프로그램 연결을 확인합니다.';sendButton.setAttribute('aria-label',sendButton.title);}
  document.querySelectorAll('[data-send-vendor]').forEach(button=>{const hasPending=ordersForSupplier(button.dataset.sendVendor).some(order=>!order.cartedAt);button.disabled=!hasPending;button.title=hasPending?(state.extensionConnected?`${button.dataset.sendVendor} 대기 품목을 담습니다.`:'클릭하면 확장프로그램 연결을 확인합니다.'):'담기 대기 품목이 없습니다.';});
}
function refreshOrders(force=false) { updateBottomBar();if(force){cancelAnimationFrame(orderRenderFrame);orderRenderFrame=0;renderOrders(true);return;}if(orderRenderFrame)return;orderRenderFrame=requestAnimationFrame(()=>{orderRenderFrame=0;renderOrders();});}

function focusCartSearchOrder(orderId) {
  const order=state.orders.find(item=>item.id===orderId&&shouldShowOrderOnTodayScreen(item));if(!order||!orderCanEnterCart(order))return;
  const supplier=normalizeOrderSupplier(order.supplier);if(!ORDER_SUPPLIERS.includes(supplier))return;
  selectedCartSupplier=supplier;cartListMode=order.cartedAt?'completed':'pending';const group=ordersForSupplier(supplier,readyCartOrders()).filter(item=>cartListMode==='completed'?!!item.cartedAt:!item.cartedAt);
  if(cartListMode==='completed')group.sort((a,b)=>a.name.localeCompare(b.name,'ko',{sensitivity:'base'})||String(a.code||'').localeCompare(String(b.code||''),'ko')||String(a.pack||'').localeCompare(String(b.pack||''),'ko'));
  else if(cartOrderSort==='name')group.sort((a,b)=>a.name.localeCompare(b.name,'ko',{sensitivity:'base'})||String(a.code||'').localeCompare(String(b.code||''),'ko')||String(a.pack||'').localeCompare(String(b.pack||''),'ko'));
  const index=group.findIndex(item=>item.id===order.id);selectedCartPage=index<0?0:Math.floor(index/25);state.scannedOrderHighlightId=order.id;clearTimeout(state.scannedOrderHighlightTimer);refreshOrders(true);
  requestAnimationFrame(()=>{const card=document.querySelector(`#vendor-cart-groups [data-order="${CSS.escape(order.id)}"]`);if(!card){state.scannedOrderHighlightId='';return;}card.scrollIntoView({behavior:'smooth',block:'center',inline:'nearest'});card.classList.remove('barcode-scan-highlight');void card.offsetWidth;card.classList.add('barcode-scan-highlight');state.scannedOrderHighlightTimer=setTimeout(()=>{state.scannedOrderHighlightId='';card.classList.remove('barcode-scan-highlight');},3000);});
}
function searchCartOrder(query) {
  const term=canonical(query);if(!term)return toast('검색어를 입력한 뒤 Enter를 눌러주세요.');
  const matches=readyCartOrders().filter(order=>[order.name,order.code,order.pack,normalizeOrderSupplier(order.supplier)].some(value=>canonical(value).includes(term))).sort((a,b)=>{
    const rank=order=>[order.name,order.code,order.pack].some(value=>canonical(value)===term)?0:[order.name,order.code,order.pack].some(value=>canonical(value).startsWith(term))?1:2;
    return rank(a)-rank(b)||a.name.localeCompare(b.name,'ko',{sensitivity:'base'})||normalizeOrderSupplier(a.supplier).localeCompare(normalizeOrderSupplier(b.supplier),'ko');
  });
  if(!matches.length)return toast('일치하는 장바구니 약품이 없습니다.');
  focusCartSearchOrder(matches[0].id);if(matches.length>1)toast(`${matches[0].name}으로 이동했습니다. ${matches.length}건이 검색되어 검색어를 더 입력하면 좁힐 수 있습니다.`);
}
function bindCartOrderSearch() {
  const input=$('cart-search-input');input.addEventListener('input',()=>{cartSearchQuery=input.value;});
  input.addEventListener('keydown',event=>{if(event.key!=='Enter')return;event.preventDefault();cartSearchQuery=input.value;searchCartOrder(cartSearchQuery);});
}

function renderVendorCartGroups(orders) {
  const target=$('vendor-cart-groups');
  if(!target)return;
  const groups=[...enabledSupplierPriority(),EXCLUSIVE_SUPPLIER].map(supplier=>({supplier,orders:ordersForSupplier(supplier,orders)}));
  const overall=summarizeOrderPrices(orders),overallSummary=$('cart-estimate-total');
  if(overallSummary)overallSummary.innerHTML=`<strong class="cart-total-amount ${overall.total>0?'':'is-zero'}">₩${Number(overall.total||0).toLocaleString('ko-KR')}</strong>${overall.unknown?` <button type="button" class="missing-unit-price-trigger" data-open-missing-unit-prices aria-label="단가 미확인 ${overall.unknown}건 입력">· 단가 미확인 ${overall.unknown}건</button>`:''}`;
  if(!ORDER_SUPPLIERS.includes(selectedCartSupplier))selectedCartSupplier=groups.find(group=>group.orders.length)?.supplier||ORDER_SUPPLIERS[0];
  const selected=groups.find(group=>group.supplier===selectedCartSupplier)||groups[0],supplier=selected.supplier,allGroup=[...selected.orders];
  const pendingOrders=allGroup.filter(order=>!order.cartedAt),completedOrders=allGroup.filter(order=>!!order.cartedAt),pendingEstimate=summarizeOrderPrices(pendingOrders),completedEstimate=summarizeOrderPrices(completedOrders);
  const group=allGroup.filter(order=>cartListMode==='completed'?!!order.cartedAt:!order.cartedAt);
  const selectedEstimate=summarizeOrderPrices(allGroup),effectiveSort=cartListMode==='completed'?'name':cartOrderSort;
  if(effectiveSort==='name')group.sort((a,b)=>a.name.localeCompare(b.name,'ko',{sensitivity:'base'})||String(a.code||'').localeCompare(String(b.code||''),'ko')||String(a.pack||'').localeCompare(String(b.pack||''),'ko'));
  else group.sort(compareIncomingOrderPlacement);
  const pageSize=25,pageCount=Math.max(1,Math.ceil(group.length/pageSize));
  selectedCartPage=Math.min(selectedCartPage,pageCount-1);
  const visibleOrders=group.slice(selectedCartPage*pageSize,(selectedCartPage+1)*pageSize);
  const rows=group.length?visibleOrders.map(order=>{
    const storedPrice=unitPriceFor(order.code,order.pack,order.supplier),price=orderPrice(order),quantity=Number(order.quantity)||0;
    const unitPriceKey=normalizeUnitPriceKey(order.code,order.pack),priceEditor=editingUnitPriceOrderId===order.id?`<div class="cart-order-price-editor is-editing"><span class="cart-price-currency" aria-hidden="true">₩</span><input id="unit-price-${escapeHtml(order.id)}" class="cart-unit-price-input" data-unit-price-order="${escapeHtml(order.id)}" type="number" min="0" step="1" inputmode="numeric" aria-label="${escapeHtml(order.name)} 보험 약가 입력" value="${storedPrice?escapeHtml(storedPrice.price):''}" placeholder="보험 약가" ${unitPriceKey?'':'disabled'} /></div>`:`<div class="cart-order-price-editor"><button type="button" class="cart-unit-price-display ${price&&Number(price.price)===0?'is-zero':''}" data-edit-unit-price="${escapeHtml(order.id)}" aria-label="${escapeHtml(order.name)} 보험 약가 편집" ${unitPriceKey?'':'disabled'}>${price?`보험 약가 ₩${Number(price.price).toLocaleString('ko-KR')} × ${quantity} = ₩${(Number(price.price)*quantity).toLocaleString('ko-KR')}`:'보험 약가 입력'}</button></div>`;
    const fullTitle=`${order.name} · ${order.pack}`;
    return `<article class="cart-order-row${state.scannedOrderHighlightId===order.id?' barcode-scan-highlight':''}${order.extensionMessage&&!order.cartedAt?' has-extension-error':''}" data-order="${escapeHtml(order.id)}"><div class="cart-order-name"><div class="cart-order-heading"><strong title="${escapeHtml(fullTitle)}">${escapeHtml(order.name)}${order.duplicateWarning?'<em class="duplicate-badge">오늘 이미 담김</em>':''}${order.cartedAt?`<em class="carted-badge">${escapeHtml(completedOrderBadge(order))}</em>`:''}</strong><span class="cart-order-pack" title="${escapeHtml(fullTitle)}">${escapeHtml(order.pack)}</span></div><small>${order.lowestPriceCompare?'<em class="compare-badge">최저가 자동 비교</em>':''}${order.priceComparison?`<em class="price-compare-summary">최저가 ${escapeHtml(order.priceComparison.winner)} ${Number(order.priceComparison.price).toLocaleString('ko-KR')}원 · ${escapeHtml(order.priceComparison.summary||'')}</em>`:''}${displayOrderDate(order)}${extensionFailureMarkup(order)}</small>${priceEditor}</div><div class="cart-edit-supplier"><select class="review-control" data-field="supplier" data-order="${escapeHtml(order.id)}" aria-label="도매처 변경">${ORDER_SUPPLIERS.map(name=>`<option value="${name}" ${name===normalizeOrderSupplier(order.supplier)?'selected':''}>${name}</option>`).join('')}</select></div><div class="cart-quantity-stepper"><button type="button" data-quantity-step="-1" data-order="${escapeHtml(order.id)}" aria-label="${escapeHtml(order.name)} 수량 감소" ${quantity<=1?'disabled':''}>−</button><input class="cart-order-quantity" type="number" min="1" max="999" step="1" data-field="quantity" data-order="${escapeHtml(order.id)}" aria-label="${escapeHtml(order.name)} 수량" value="${escapeHtml(order.quantity)}" /><button type="button" data-quantity-step="1" data-order="${escapeHtml(order.id)}" aria-label="${escapeHtml(order.name)} 수량 증가" ${quantity>=999?'disabled':''}>＋</button></div><button class="delete-row" data-action="delete" data-order="${escapeHtml(order.id)}" aria-label="주문 항목 삭제">×</button></article>`;
  }).join(''):`<div class="vendor-empty">${cartListMode==='completed'?'완료된 품목이 없습니다.':'대기 중인 품목이 없습니다.'}</div>`;
  const money=value=>`₩${Number(value||0).toLocaleString('ko-KR')}`;
  const monthlyById=new Map();for(const order of [...(state.monthOrders||[]),...state.orders])if(String(order.workDate||'').startsWith(todayLocal().slice(0,7)))monthlyById.set(order.id,order);const monthlyOrders=[...monthlyById.values()].filter(order=>!isGloballyOutOfStock(order));
  const monthlyOverall=summarizeOrderPrices(monthlyOrders),monthlyTotalNode=$('monthly-order-total');if(monthlyTotalNode)monthlyTotalNode.innerHTML=`<span>월누적</span><strong>₩${Number(monthlyOverall.total||0).toLocaleString('ko-KR')}</strong>`;
  const supplierList=groups.map(item=>{const monthEstimate=summarizeOrderPrices(monthlyOrders.filter(order=>normalizeOrderSupplier(order.supplier)===item.supplier)),pendingOrders=item.orders.filter(order=>!order.cartedAt),completedOrders=item.orders.filter(order=>!!order.cartedAt),pendingEstimate=summarizeOrderPrices(pendingOrders),completedEstimate=summarizeOrderPrices(completedOrders),pending=pendingOrders.length,completed=completedOrders.length,total=item.orders.length,tabState=total===0?'is-empty':pending===0?'is-complete':'has-pending';return `<button type="button" class="vendor-supplier-option ${tabState} ${item.supplier===supplier?'active':''}" data-select-vendor="${item.supplier}" aria-pressed="${item.supplier===supplier}"><span class="supplier-tab-label"><span class="supplier-identity"><strong class="supplier-name">${item.supplier}</strong><span class="supplier-month-total ${monthEstimate.total>0?'':'is-zero'}">${money(monthEstimate.total)}</span></span><span class="supplier-progress" aria-label="대기수량 ${pending}, 완료수량 ${completed}"><span class="supplier-metric pending"><small>대기(${pending})</small></span><span class="supplier-metric complete"><small>완료(${completed})</small></span></span><span class="supplier-estimates" aria-label="대기 금액 ${money(pendingEstimate.total)}, 완료 금액 ${money(completedEstimate.total)}"><span class="supplier-estimate pending ${pendingEstimate.total>0?'':'is-zero'}"><strong>${money(pendingEstimate.total)}</strong></span><span class="supplier-estimate complete ${completedEstimate.total>0?'':'is-zero'}"><strong>${money(completedEstimate.total)}</strong></span></span></span></button>`;}).join('');
  const sortControls=cartListMode==='completed'?'<span class="cart-sort-fixed">가나다순</span>':`<span class="cart-sort-options" role="group" aria-label="주문 정렬"><button type="button" class="cart-sort-option ${cartOrderSort==='entry'?'active':''}" data-cart-sort="entry" aria-pressed="${cartOrderSort==='entry'}">입력순</button><button type="button" class="cart-sort-option ${cartOrderSort==='name'?'active':''}" data-cart-sort="name" aria-pressed="${cartOrderSort==='name'}">가나다순</button></span>`;
  const sendButton=cartListMode==='pending'?`<button type="button" class="button secondary vendor-send" data-send-vendor="${supplier}" ${!group.length?'disabled':''}>장바구니 담기</button>`:'';
  const pendingDeleteButton=`<button type="button" class="button danger-quiet bulk-delete" data-delete-vendor-pending="${supplier}" ${pendingOrders.length?'':'disabled'} title="현재 거래처의 대기 목록만 삭제합니다.">대기 삭제${pendingOrders.length?` (${pendingOrders.length})`:''}</button>`,completedDeleteButton=`<button type="button" class="button danger-quiet bulk-delete" data-delete-vendor-completed="${supplier}" ${completedOrders.length?'':'disabled'} title="현재 거래처의 완료 목록만 삭제합니다.">완료 삭제${completedOrders.length?` (${completedOrders.length})`:''}</button>`;
  target.innerHTML=`<nav class="vendor-cart-supplier-list" aria-label="거래처 선택">${supplierList}</nav><div class="vendor-cart-detail"><section class="vendor-cart-group"><header><div class="vendor-cart-title"><div class="vendor-cart-summary-line supplier-summary" data-supplier="${escapeHtml(supplier)}"><strong>${supplier}</strong><span class="amount ${selectedEstimate.total>0?'':'is-zero'}">일 ${money(selectedEstimate.total)}</span><span class="cart-numeric">(${allGroup.length})</span></div><div class="vendor-cart-status-group" role="group" aria-label="대기 및 완료 주문"><button type="button" class="vendor-cart-summary-line cart-view-toggle ${cartListMode==='pending'?'active':''}" data-cart-view="pending" aria-pressed="${cartListMode==='pending'}"><span>대기 (${pendingOrders.length})</span><span class="amount ${pendingEstimate.total>0?'':'is-zero'}">${money(pendingEstimate.total)}</span></button><button type="button" class="vendor-cart-summary-line cart-view-toggle ${cartListMode==='completed'?'active':''}" data-cart-view="completed" aria-pressed="${cartListMode==='completed'}"><span>완료 (${completedOrders.length})</span><span class="amount ${completedEstimate.total>0?'':'is-zero'}">${money(completedEstimate.total)}</span></button></div></div><div class="vendor-header-actions">${sortControls}${pendingDeleteButton}${completedDeleteButton}${sendButton}</div></header><div class="vendor-cart-list">${rows}</div>${group.length>pageSize?`<div class="vendor-cart-pagination"><button type="button" class="button secondary" data-cart-page="prev" ${selectedCartPage===0?'disabled':''}>← 이전 25개</button><span>${selectedCartPage*pageSize+1}–${Math.min((selectedCartPage+1)*pageSize,group.length)} / ${group.length}</span><button type="button" class="button secondary" data-cart-page="next" ${selectedCartPage>=pageCount-1?'disabled':''}>다음 25개 →</button></div>`:''}</section></div>`;
  target.querySelectorAll('[data-select-vendor]').forEach(button=>button.onclick=()=>{selectedCartSupplier=button.dataset.selectVendor;cartListMode='pending';selectedCartPage=0;renderVendorCartGroups(orders);});
  target.querySelectorAll('[data-cart-view]').forEach(button=>button.onclick=()=>{cartListMode=button.dataset.cartView;selectedCartPage=0;renderVendorCartGroups(orders);});
  target.querySelectorAll('[data-cart-sort]').forEach(button=>button.onclick=()=>{cartOrderSort=button.dataset.cartSort;localStorage.setItem('cloverorder.cart-order-sort.v1',cartOrderSort);selectedCartPage=0;renderVendorCartGroups(orders);});
  target.querySelectorAll('[data-cart-page]').forEach(button=>button.onclick=()=>{selectedCartPage+=button.dataset.cartPage==='next'?1:-1;renderVendorCartGroups(orders);});
  target.querySelectorAll('[data-quantity-step]').forEach(button=>button.onclick=()=>{const order=state.orders.find(item=>String(item.id)===String(button.dataset.order));if(!order)return;const next=Math.max(1,Math.min(999,(Number(order.quantity)||1)+Number(button.dataset.quantityStep)));updateOrderField(order.id,'quantity',String(next));});
  target.querySelectorAll('[data-edit-unit-price]').forEach(button=>button.onclick=()=>{editingUnitPriceOrderId=button.dataset.editUnitPrice;renderVendorCartGroups(orders);requestAnimationFrame(()=>{const input=$(`unit-price-${editingUnitPriceOrderId}`);input?.focus();input?.select();});});
  target.querySelectorAll('[data-send-vendor]').forEach(button=>button.onclick=()=>sendCartOrders(ordersForSupplier(button.dataset.sendVendor).filter(order=>!order.cartedAt),button.dataset.sendVendor));
  target.querySelectorAll('[data-delete-vendor-pending]').forEach(button=>button.onclick=()=>clearVendorOrders(button.dataset.deleteVendorPending,'pending'));
  target.querySelectorAll('[data-delete-vendor-completed]').forEach(button=>button.onclick=()=>clearVendorOrders(button.dataset.deleteVendorCompleted,'completed'));
  target.querySelectorAll('[data-action]').forEach(button=>button.onclick=()=>handleOrderAction(button.dataset.action,button.dataset.order));
  target.querySelectorAll('[data-open-order-error]').forEach(button=>button.onclick=event=>{event.preventDefault();openOrderErrorDialog(button.dataset.openOrderError);});
  target.querySelectorAll('.cart-edit-supplier [data-field="supplier"]').forEach(select=>{const commit=()=>{const value=select.value;if(select.dataset.committedSupplier===value)return;select.dataset.committedSupplier=value;updateOrderField(select.dataset.order,'supplier',value,true);};select.oninput=commit;select.onchange=commit;});
  target.querySelectorAll('.review-supplier [data-field="supplier"]').forEach(select=>select.onchange=()=>updateOrderField(select.dataset.order,'supplier',select.value));
  target.querySelectorAll('[data-field="quantity"]').forEach(input=>input.onchange=()=>updateOrderField(input.dataset.order,'quantity',input.value));
  target.querySelectorAll('[data-unit-price-order]').forEach(input=>{const commit=()=>{if(input.dataset.committed==='true')return;input.dataset.committed='true';editingUnitPriceOrderId='';saveOrderUnitPrice(input.dataset.unitPriceOrder,input.value);renderVendorCartGroups(readyCartOrders());};input.onblur=commit;input.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();input.blur();}else if(event.key==='Escape'){event.preventDefault();editingUnitPriceOrderId='';renderVendorCartGroups(readyCartOrders());}};});
}

function updateOrderField(id,field,value,renderImmediately=false) {
  const o=state.orders.find(x=>x.id===id); if(!o)return;
  if(field==='quantity'){
    const quantity=Number(value);
    if(!Number.isInteger(quantity)||quantity<1||quantity>999){toast('수량은 1~999 사이의 정수로 입력해주세요.');refreshOrders(true);return;}
    o.quantity=quantity;
  }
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
    o.supplier=normalizeOrderSupplier(value);o.supplierRuleKeyword='';o.customSupplier='';o.customSupplierActive=false;o.supplierManuallySelected=true;if(o.supplier===EXCLUSIVE_SUPPLIER){o.lowestPriceCompare=false;if(o.orderType==='lowest_price')o.orderType='unclassified';}
  }
  if(field==='customSupplier'){o.customSupplier=value;o.supplier=value;o.supplierRuleKeyword='';o.customSupplierActive=false;o.supplierManuallySelected=true;}
  if(field==='customPack'){o.customPack=value;o.pack=value.trim();o.customPackActive=true;}
  if((field==='pack'||field==='customPack')&&o.pack)learnOrderPack(o);
  if(field==='supplier'||field==='pack'||field==='customPack'||field==='quantity'){if(o.cartedAt){o.cartedAt='';o.attemptedSuppliers=[];delete o.retryQuantity;delete o.pendingDuplicateMerge;}if(field==='supplier'){o.retryExhausted=false;o.fixedSupplier=false;const product=state.master.find(item=>item.id===o.productId);const rule=supplierRuleFor(product);if(rule?.fixed&&rule.supplier===normalizeOrderSupplier(value))o.fixedSupplier=true;}}
  if(orderCanEnterCart(o)){o.status='확정';const product=rememberCartOrderInMaster(o);saveMaster([product.id]);}
  else o.status='검토 필요';
  saveOrders([id]);refreshOrders(renderImmediately);
  if(field==='quantity'||field==='supplier'){
    const card=document.querySelector(`#vendor-cart-groups [data-order="${CSS.escape(id)}"]`);
    if(card){card.classList.remove('order-edit-pulse');void card.offsetWidth;card.classList.add('order-edit-pulse');setTimeout(()=>card.classList.remove('order-edit-pulse'),850);}
  }
}

function learnOrderPack(order) {
  const pack=String(order?.pack||'').trim();if(!pack)return null;
  const product=state.master.find(item=>item.id===order.productId)||findProduct(order);if(!product)return null;
  if(!product.packs.some(unit=>canonical(unit)===canonical(pack))){product.packs=[...product.packs,pack];saveMaster([product.id]);}
  if(order.scannedBarcode)saveBarcodePackMapping(order.scannedBarcode,pack);
  return product;
}

function rememberCartOrderInMaster(order) {
  let product=state.master.find(item=>item.id===order.productId)||findProduct(order);
  if(!product){product=normalizeProduct({code:order.code,name:order.name,orderType:order.orderType||'unclassified',supplier:'신덕'});state.master.push(product);order.productId=product.id;}
  if(order.pack&&!product.packs.some(pack=>canonical(pack)===canonical(order.pack)))product.packs=[...product.packs,order.pack];
  restoreManualWholesaler(product);
  return product;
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
      const supplier=String(o.supplier||defaultOrderSupplier(state.master.find(item=>item.id===o.productId)||o)).trim();
      if(!pack||!supplier||!Number.isInteger(quantity)||quantity<1){toast('규격, 도매처와 1개 이상의 수량을 확인한 뒤 장바구니를 확정하세요.');return;}
      o.pack=pack;o.customPack=pack;o.customPackActive=false;o.quantity=quantity;o.supplier=normalizeOrderSupplier(supplier);o.status='확정';const p=rememberCartOrderInMaster(o);saveMaster([p.id]);saveOrders([id]);
    }
    refreshOrders();return;
  }
}
function errorResolutionKind(order) {
  const message=String(order?.extensionMessage||'');
  if(/장바구니 반영 완료 신호|완료 신호를 확인하지 못|담기 확인 실패|반영 확인 실패/i.test(message))return 'cart-confirmation';
  if(/후보(?:가|\s*)\s*\d+개|후보.*여러|수동 확인 필요|동일 .* 후보 \d+행/i.test(message)||(order?.matchCandidates||[]).length>1)return 'candidates';
  return 'search';
}
function openOrderErrorDialog(id) {
  const order=state.orders.find(item=>String(item.id)===String(id));if(!order||!order.extensionMessage)return;
  let review=pendingSupplierMatchReviews.find(item=>String(item.order?.id)===String(id));
  if(!review&&Array.isArray(order.matchCandidates)&&order.matchCandidates.length){
    review={order:{id:order.id,name:order.name,code:order.code,pack:order.pack,quantity:order.quantity,productId:order.productId||''},supplier:order.supplier,reason:order.extensionMessage,candidates:order.matchCandidates};pendingSupplierMatchReviews.push(review);
  }
  if(review){renderSupplierMatchReviews(String(id));return;}
  orderErrorDialogId=String(id);renderOrderErrorDialog();const dialog=$('order-error-dialog');if(dialog&&!dialog.open)dialog.showModal();
}
function closeOrderErrorDialog() { const dialog=$('order-error-dialog');if(dialog?.open)dialog.close();orderErrorDialogId=''; }
function renderOrderErrorDialog() {
  const order=state.orders.find(item=>String(item.id)===orderErrorDialogId),content=$('order-error-content');if(!order||!content){closeOrderErrorDialog();return;}
  const supplier=normalizeOrderSupplier(order.supplier),kind=errorResolutionKind(order),candidates=Array.isArray(order.matchCandidates)?order.matchCandidates:[],requestedCode=supplierReviewCode(order.code),safeCandidates=candidates.filter(candidate=>{const code=supplierCandidateCode(candidate);return !requestedCode||!code||code===requestedCode;}),blockedCandidates=candidates.filter(candidate=>requestedCode&&supplierCandidateCode(candidate)&&supplierCandidateCode(candidate)!==requestedCode);
  const candidateRows=safeCandidates.map(candidate=>{const index=candidates.indexOf(candidate),stock=candidate.stock===null||candidate.stock===undefined?'확인 불가':Number(candidate.stock)>0?Number(candidate.stock).toLocaleString('ko-KR'):'0',rowId=candidate.vendorRowSignature||candidate.vendorCode||'행 ID 미제공';return `<button type="button" class="order-error-candidate" data-error-candidate="${index}"><strong>${escapeHtml(candidate.vendorName||'상품명 미확인')}</strong><span>제약사 ${escapeHtml(candidate.vendorManufacturer||'확인 불가')} · 규격 ${escapeHtml(candidate.vendorPack||'확인 불가')}</span><span>보험코드 ${escapeHtml(supplierCandidateCode(candidate)||'미등록')} · 단가 ${candidate.price===null||candidate.price===undefined?'미확인':`₩${Number(candidate.price).toLocaleString('ko-KR')}`} · 재고 ${escapeHtml(stock)}</span><small title="${escapeHtml(rowId)}">행 ${escapeHtml(String(rowId).slice(0,120))}</small><em>이 후보로 담기</em></button>`;}).join('');
  const modeContent=kind==='candidates'?`<section class="order-error-section"><h3>일치 후보 선택</h3><p class="small">보험코드가 다른 후보는 제외했습니다. 후보를 선택하면 해당 거래처에서 다시 담기를 시도합니다.</p>${candidateRows||'<p class="small">선택 가능한 일치 후보가 없습니다. 직접 검색어나 약품 설정을 확인하세요.</p>'}${blockedCandidates.length?`<p class="order-error-blocked">보험코드 불일치 후보 ${blockedCandidates.length}개는 선택할 수 없습니다.</p>`:''}</section>`:kind==='cart-confirmation'?`<section class="order-error-section"><p>거래처 장바구니에 실제로 들어갔는지 확인한 뒤 완료 처리하거나 다시 담기를 선택하세요.</p><div class="order-error-actions"><button type="button" class="button primary" data-error-mark-complete>이미 담김 (완료 처리)</button><button type="button" class="button secondary" data-error-retry>다시 담기</button></div></section>`:`<section class="order-error-section"><label class="order-error-search-label">직접 검색어로 재시도<input type="search" id="order-error-search-term" maxlength="100" placeholder="예: 아셀리온" value="${escapeHtml(order.manualSearchTerm||'')}" /></label><button type="button" class="button primary" data-error-search>직접 검색어로 재시도</button><div class="order-error-actions"><button type="button" class="button secondary" data-error-edit>약품 설정 열기</button><button type="button" class="button secondary" data-error-copy>약품명 복사</button></div></section>`;
  content.innerHTML=`<section class="order-error-summary"><div><strong>${escapeHtml(order.name)}</strong><span>규격 ${escapeHtml(order.pack||'미등록')} · 수량 ${escapeHtml(order.quantity)}개</span></div><dl><dt>보험코드</dt><dd>${escapeHtml(order.code||'미등록')}</dd><dt>현재 거래처</dt><dd>${escapeHtml(supplier||'미지정')}</dd></dl><p>${escapeHtml(order.extensionMessage)}</p></section>${modeContent}<section class="order-error-section order-error-common"><h3>공통 작업</h3><label class="order-error-supplier-label">다른 거래처 선택<select id="order-error-supplier">${ORDER_SUPPLIERS.map(name=>`<option value="${escapeHtml(name)}" ${name===supplier?'selected':''}>${escapeHtml(name)}</option>`).join('')}</select></label><div class="order-error-actions"><button type="button" class="button secondary" data-error-switch-retry>다른 거래처로 변경 후 재시도</button><button type="button" class="button secondary" data-error-out>전체 품절로 이동</button><button type="button" class="button secondary" data-error-clear>오류 문구 지우기</button><button type="button" class="button danger-quiet" data-error-delete>품목 삭제</button></div></section>`;
  content.querySelectorAll('[data-error-candidate]').forEach(button=>button.onclick=()=>resolveOrderErrorCandidate(order.id,Number(button.dataset.errorCandidate)));
  content.querySelector('[data-error-search]')?.addEventListener('click',()=>{const term=String($('order-error-search-term')?.value||'').trim();if(!term)return toast('거래처에서 검색할 단어를 입력해주세요.');retryOrderFromError(order.id,{manualSearchTerm:term});});
  content.querySelector('[data-error-retry]')?.addEventListener('click',()=>retryOrderFromError(order.id));
  content.querySelector('[data-error-mark-complete]')?.addEventListener('click',()=>markErrorOrderCompleted(order.id));
  content.querySelector('[data-error-switch-retry]')?.addEventListener('click',()=>retryOrderFromError(order.id,{supplier:$('order-error-supplier')?.value}));
  content.querySelector('[data-error-out]')?.addEventListener('click',()=>moveErrorOrderToOutOfStock(order.id));
  content.querySelector('[data-error-clear]')?.addEventListener('click',()=>clearOrderError(order.id));
  content.querySelector('[data-error-delete]')?.addEventListener('click',()=>{closeOrderErrorDialog();handleOrderAction('delete',order.id);});
  content.querySelector('[data-error-copy]')?.addEventListener('click',()=>copyOrderName(order.name));
  content.querySelector('[data-error-edit]')?.addEventListener('click',()=>openOrderProductSettings(order));
}
async function copyOrderName(name) {
  const value=String(name||'');try{await navigator.clipboard.writeText(value);}catch{const input=document.createElement('textarea');input.value=value;input.style.position='fixed';input.style.opacity='0';document.body.append(input);input.select();document.execCommand('copy');input.remove();}toast('약품명을 복사했습니다.');
}
async function retryOrderFromError(id,{supplier=null,manualSearchTerm=null,candidate=null}={}) {
  const order=state.orders.find(item=>String(item.id)===String(id));if(!order)return;
  if(!await ensureExtensionConnection())return toast('확장프로그램이 연결된 뒤 다시 시도해주세요.');
  const targetSupplier=normalizeOrderSupplier(supplier||order.supplier);if(!ORDER_SUPPLIERS.includes(targetSupplier)){toast('재시도할 거래처를 선택해주세요.');return;}
  if(candidate){const expected=supplierReviewCode(order.code),actual=supplierCandidateCode(candidate);if(expected&&actual&&expected!==actual){toast('보험코드가 다른 후보는 선택할 수 없습니다.');return;}const mapping={supplier:targetSupplier,code:order.code||'',pack:order.pack||'',vendorCode:candidate.vendorCode||'',vendorName:candidate.vendorName||'',vendorPack:candidate.vendorPack||'',vendorRowSignature:candidate.vendorRowSignature||''};order.manualMapping=mapping;if(supplierMatchKey(targetSupplier,order.code,order.pack))saveSupplierMatchMapping(mapping);}
  if(manualSearchTerm!==null)order.manualSearchTerm=String(manualSearchTerm).trim();
  if(targetSupplier!==normalizeOrderSupplier(order.supplier))order.fixedSupplier=false;
  order.supplier=targetSupplier;order.supplierRuleKeyword='';order.supplierManuallySelected=true;order.lowestPriceCompare=false;if(order.orderType==='lowest_price')order.orderType='manual';order.status='확정';order.retryExhausted=false;order.extensionMessage='';order.attemptedSuppliers=[];clearCartRequest(order.id);order.updatedAt=new Date().toISOString();
  saveOrders([order.id]);refreshOrders();closeOrderErrorDialog();sendCartOrders([order],targetSupplier,{preserveStockOffers:true});
}
function resolveOrderErrorCandidate(id,index) {
  const order=state.orders.find(item=>String(item.id)===String(id)),candidate=order?.matchCandidates?.[index];if(!candidate)return toast('선택할 후보를 찾지 못했습니다. 다시 검색해주세요.');retryOrderFromError(id,{candidate});
}
function markErrorOrderCompleted(id) {
  const order=state.orders.find(item=>String(item.id)===String(id));if(!order)return;
  if(!window.confirm('도매몰 장바구니에서 이 품목이 실제로 담긴 것을 확인했나요? 확인 후에만 완료로 이동합니다.'))return;
  const supplier=normalizeOrderSupplier(order.supplier);appendCartHistory(order,supplier,'담기 완료','사용자가 실제 거래처 장바구니를 확인 후 완료 처리했습니다.',order.quantity);clearCartRequest(order.id);order.status='장바구니 담기 완료';order.cartedAt=todayLocal();order.cartedSupplier=supplier;order.extensionMessage='';order.pendingDuplicateMerge=false;order.retryExhausted=false;order.updatedAt=new Date().toISOString();saveOrders([order.id]);closeOrderErrorDialog();refreshOrders();toast(`${order.name} · 실제 장바구니 확인 후 완료 처리했습니다.`);
}
function moveErrorOrderToOutOfStock(id) {
  const order=state.orders.find(item=>String(item.id)===String(id));if(!order)return;
  if(!window.confirm('이 품목을 대기 목록에서 빼고 전체 품절 목록으로 이동할까요?'))return;
  clearCartRequest(order.id);order.status='전 도매처 품절';order.supplier='';order.retryExhausted=true;order.updatedAt=new Date().toISOString();saveOrders([order.id]);closeOrderErrorDialog();refreshOrders();toast(`${order.name}을 전체 품절 목록으로 이동했습니다.`);
}
function clearOrderError(id) {
  const order=state.orders.find(item=>String(item.id)===String(id));if(!order)return;
  order.extensionMessage='';order.status=orderCanEnterCart(order)?'확정':'검토 필요';order.retryExhausted=false;order.updatedAt=new Date().toISOString();saveOrders([order.id]);closeOrderErrorDialog();refreshOrders();toast('오류 문구를 지웠습니다.');
}
function openOrderProductSettings(order) {
  closeOrderErrorDialog();const product=state.master.find(item=>item.id===order.productId);openProduct(product?.id||'');if(!product){$('product-name').value=order.name||'';$('product-code').value=order.code||'';$('product-packs').value=order.pack||'';$('product-supplier').value=normalizeOrderSupplier(order.supplier);}
}
function deleteOrdersByIds(orders,label,{confirmDeletion=true,refresh=true,notify=true}={}) {
  const ids=[...new Set(orders.map(order=>order.id))];if(!ids.length)return toast('삭제할 주문 항목이 없습니다.');
  if(confirmDeletion&&!confirm(`${label} ${ids.length}개 주문 항목을 모두 삭제할까요?`))return;
  const removed=new Set(ids);state.orders=state.orders.filter(order=>!removed.has(order.id));const syncResult=saveOrders([],ids);if(refresh)refreshOrders();if(notify)toast(`${ids.length}개 주문 항목을 삭제했습니다.`);
  syncResult?.then(ok=>{if(!ok)toast('이 기기에서는 삭제했지만 Supabase 삭제에 실패했습니다. 동기화 설정과 권한을 확인해주세요.');});
}
function outOfStockHistory(order) {
  const sameText=value=>canonical(value)===canonical(order.name);
  return (state.cartHistory||[]).filter(row=>sameText(row.medicineName)&&(!order.code||!row.code||canonical(row.code)===canonical(order.code))&&(!order.pack||!row.pack||canonical(row.pack)===canonical(order.pack))&&row.status!=='담기 완료'&&row.status!=='분할 담기').sort((a,b)=>Number(b.timestamp)-Number(a.timestamp));
}
function outOfStockSummary(order) {
  const history=outOfStockHistory(order),latest=history[0],bySupplier=new Map();
  for(const row of history){const supplier=normalizeOrderSupplier(row.supplier);if(ORDER_SUPPLIERS.includes(supplier)&&!bySupplier.has(supplier))bySupplier.set(supplier,String(row.detail||row.status||'실패').replace(/\s+/g,' ').slice(0,100));}
  const reasons=enabledSupplierPriority().filter(supplier=>bySupplier.has(supplier)).map(supplier=>`${supplier}: ${bySupplier.get(supplier)}`);
  const timestamp=Number(latest?.timestamp)||Date.parse(order.updatedAt||'')||0;
  const time=timestamp?new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(timestamp)):'기록 없음';
  return {time,reason:reasons.join(' · ')||String(order.extensionMessage||order.status||'전 도매처 재고 없음').replace(/\s+/g,' ').slice(0,180)};
}
function globallyOutOfStockOrders() { return state.orders.filter(isGloballyOutOfStock).sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||''))); }
function renderGlobalOutOfStockDialog({preserveSelection=false}={}) {
  const orders=globallyOutOfStockOrders(),target=$('all-out-of-stock-list'),count=$('all-out-of-stock-dialog-count');
  if(!target)return;
  const previousSelection=preserveSelection?new Map([...target.querySelectorAll('[data-global-stock-select]')].map(input=>[input.dataset.globalStockSelect,input.checked])):null;
  if(count)count.textContent=String(orders.length);
  target.innerHTML=orders.length?orders.map(order=>{const summary=outOfStockSummary(order),checked=previousSelection?.has(String(order.id))?previousSelection.get(String(order.id)):true;return `<article class="all-out-of-stock-row" data-out-of-stock-row="${escapeHtml(order.id)}"><label class="all-out-of-stock-select"><input type="checkbox" data-global-stock-select="${escapeHtml(order.id)}" ${checked?'checked':''} aria-label="${escapeHtml(order.name)} 선택"></label><div class="all-out-of-stock-product"><strong>${escapeHtml(order.name)}</strong><small>${escapeHtml(order.pack||'규격 미등록')} · ${escapeHtml(order.quantity)}개${order.code?` · 보험코드 ${escapeHtml(order.code)}`:''}</small><small>최종 확인 ${escapeHtml(summary.time)} · ${escapeHtml(summary.reason)}</small></div><div class="all-out-of-stock-row-actions"><button type="button" data-global-stock-retry="${escapeHtml(order.id)}">다시 시도</button><button type="button" class="danger" data-global-stock-delete="${escapeHtml(order.id)}">삭제</button></div></article>`;}).join(''):'<div class="all-out-of-stock-empty">전체 도매처에서 품절로 확정된 품목이 없습니다.</div>';
  target.querySelectorAll('[data-global-stock-retry]').forEach(button=>button.onclick=()=>retryGloballyOutOfStock([button.dataset.globalStockRetry]));
  target.querySelectorAll('[data-global-stock-delete]').forEach(button=>button.onclick=()=>{const order=state.orders.find(item=>String(item.id)===button.dataset.globalStockDelete&&isGloballyOutOfStock(item));if(order)deleteOrdersByIds([order],'전체 품절 품목');renderGlobalOutOfStockDialog();});
}
function retryGloballyOutOfStock(ids) {
  const wanted=new Set((ids||[]).map(String)),orders=state.orders.filter(order=>wanted.has(String(order.id))&&isGloballyOutOfStock(order));
  if(!orders.length)return toast('재시도할 전체 품절 품목이 없습니다.');
  const firstSupplier=enabledSupplierPriority()[0]||DEFAULT_SUPPLIER_PRIORITY[0],changed=[];
  for(const order of orders){order.supplier=firstSupplier;order.supplierManuallySelected=false;order.fixedSupplier=false;order.status='확정';order.extensionMessage='';order.attemptedSuppliers=[];order.retryExhausted=false;order.cartedAt='';order.cartedSupplier='';order.pendingDuplicateMerge=false;delete order.stockOffers;delete order.retryQuantity;order.updatedAt=new Date().toISOString();changed.push(order.id);}
  saveOrders(changed);refreshOrders(true);renderGlobalOutOfStockDialog();toast(`${orders.length}개 품목을 ${firstSupplier} 대기 목록으로 돌렸습니다.`);
}
async function copyGlobalOutOfStockSelection() {
  const ids=[...document.querySelectorAll('#all-out-of-stock-list [data-global-stock-select]:checked')].map(input=>input.dataset.globalStockSelect),orders=globallyOutOfStockOrders().filter(order=>ids.includes(String(order.id)));
  if(!orders.length)return toast('복사할 품목을 선택해주세요.');
  const date=todayLocal().slice(5).replace('-','/'),lines=orders.map(order=>`- ${order.name} (${order.pack}${order.code?` / ${order.code}`:''}) · ${order.quantity}개`),text=`[클로버팜약국 품절 확인 요청 - ${date}]\n${lines.join('\n')}\n\n재고 확인 및 출고 가능 여부 부탁드립니다.`;
  try{await navigator.clipboard.writeText(text);}catch{const textarea=document.createElement('textarea');textarea.value=text;textarea.style.position='fixed';textarea.style.opacity='0';document.body.append(textarea);textarea.select();document.execCommand('copy');textarea.remove();}
  toast('카톡용 문구 복사됨 · PC 카톡에 Ctrl+V 하세요');
}
function clearVendorOrders(supplier,mode) {
  const completed=mode==='completed',orders=ordersForSupplier(supplier,readyCartOrders(visibleOrders())).filter(order=>completed?!!order.cartedAt:!order.cartedAt);
  deleteOrdersByIds(orders,`${supplier} ${completed?'완료':'대기'} 항목`);
}
function isPreviousCompletedOrder(order,today=todayLocal()) { const completedDate=String(order?.cartedAt||'').slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(completedDate)&&completedDate<today; }
function cleanupPreviousCompletedOrders(candidates=[]) {
  const previousById=new Map([...state.orders,...candidates].filter(order=>isPreviousCompletedOrder(order)).map(order=>[order.id,order])),previous=[...previousById.values()];
  if(!previous.length)return 0;
  deleteOrdersByIds(previous,'전날 완료 주문',{confirmDeletion:false,notify:false});
  toast(`날짜가 바뀌어 전날 완료 주문 ${previous.length}건을 자동 삭제했습니다.`);
  return previous.length;
}

function renderProductNameOptions(query) {
  const target=$('product-name-options');if(!target)return;
  const text=canonical(query);if(!text){target.hidden=true;target.innerHTML='';return;}
  const matches=state.master.filter(product=>canonical(product.name).includes(text)).sort((a,b)=>a.name.localeCompare(b.name,'ko',{sensitivity:'base'})).slice(0,10);
  target.innerHTML=matches.map(product=>`<button type="button" class="product-name-option" role="option" data-product-suggestion="${escapeHtml(product.id)}"><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(product.code||'보험 Code 미등록')} · ${escapeHtml(product.manufacturer||'제약사 미등록')} · ${escapeHtml(product.packs.join(', ')||'규격 미등록')}</small></button>`).join('');
  target.hidden=!matches.length;
  target.querySelectorAll('[data-product-suggestion]').forEach(button=>{button.onmousedown=event=>event.preventDefault();button.onclick=()=>{const product=state.master.find(item=>item.id===button.dataset.productSuggestion);if(!product)return;$('product-id').value=product.id;$('product-code').value=product.code;$('product-name').value=product.name;$('product-manufacturer').value=product.manufacturer||'';$('product-barcodes').value=product.barcodes.join(', ');$('product-packs').value=product.packs.join(', ');$('product-type').value=product.orderType;$('product-supplier').value=product.supplier;$('product-dialog-title').textContent='약품 정보 수정';target.hidden=true;};});
}

function renderProductSupplierOptions() {
  const target=$('product-supplier-options');if(!target)return;
  const suppliers=[...new Set([...ORDER_SUPPLIERS,...state.master.map(product=>normalizeOrderSupplier(product.supplier)).filter(Boolean)])].sort((a,b)=>a.localeCompare(b,'ko'));
  target.innerHTML=suppliers.map(supplier=>`<option value="${escapeHtml(supplier)}"></option>`).join('');
}

function openProduct(id='',pack='') {
  const p=state.master.find(x=>x.id===id),scopedPack=String(pack||'').trim(),config=scopedPack?packSettingsFor(p,scopedPack):null;$('product-form').reset();renderProductSupplierOptions();$('product-id').value=p?.id||'';$('product-pack-scope').value=scopedPack;$('product-dialog-title').textContent=p?`약품 정보 수정${scopedPack?` · ${scopedPack}`:''}`:'약품 추가';
  for(const field of ['product-code','product-name','product-manufacturer','product-packs'])$(field).disabled=!!scopedPack;
  $('product-unit-price').disabled=!scopedPack;
  if(p){$('product-code').value=p.code;$('product-name').value=p.name;$('product-manufacturer').value=p.manufacturer||'';$('product-barcodes').value=(config?.barcodes||p.barcodes).join(', ');$('product-packs').value=scopedPack||p.packs.join(', ');$('product-type').value=config?.orderType||p.orderType;$('product-lowest-price-compare').checked=config?.lowestPriceCompare??p.lowestPriceCompare;$('product-supplier').value=config?.supplier??p.supplier;$('product-unit-price').value=scopedPack?(state.unitPrices[normalizeUnitPriceKey(p.code,scopedPack)]?.price??''):'';}
  $('product-supplier').dataset.originalSupplier=$('product-supplier').value;$('product-supplier').dataset.packSupplierEdited='false';
  if(!scopedPack)$('product-unit-price').value='';
  $('product-name-options').hidden=true;$('product-name-options').innerHTML='';
  $('product-dialog').showModal();
}

function download(name,content,type='text/plain;charset=utf-8') { const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([content],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000); }
function csvCell(value) { return `"${String(value??'').replace(/"/g,'""')}"`; }
function csvRows(rows) { return '\ufeff'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n'); }
function renderCartProgress(activeOrder=null,supplier='',detail='') {
  const panel=$('cart-progress'),label=$('cart-progress-label'),bar=$('cart-progress-bar');if(!panel||!label||!bar)return;
  if(!cartProgressState){panel.hidden=true;return;}
  const pending=cartProgressState.orderIds.map(id=>({order:state.orders.find(item=>String(item.id)===String(id)),request:pendingCartRequest(id)})).filter(item=>item.request&&item.order);
  if(!pending.length){cartProgressState=null;panel.hidden=true;return;}
  const current=(activeOrder&&pending.find(item=>String(item.order.id)===String(activeOrder.id))?.order)||pending[0].order,total=cartProgressState.orderIds.length,done=total-pending.length,number=Math.min(total,done+1),currentSupplier=normalizeOrderSupplier(supplier||current.supplier);
  label.textContent=`${currentSupplier} · ${number}/${total} · ${current.name}${detail?` · ${detail}`:''}`;bar.style.width=`${Math.max(4,Math.round(done/total*100))}%`;panel.hidden=false;
}
function beginCartProgress(orders) { cartProgressState={orderIds:orders.map(order=>String(order.id)),startedAt:Date.now()};renderCartProgress(orders[0],orders[0]?.supplier); }
function ensureExtensionConnection(timeoutMs=10000) {
  if(state.extensionConnected&&Date.now()-state.extensionLastSeen<25000)return Promise.resolve(true);
  if(extensionConnectionCheck)return extensionConnectionCheck;
  extensionConnectionCheck=new Promise(resolve=>{
    const deadline=Date.now()+timeoutMs;let nextPingAt=0;
    const check=()=>{
      if(state.extensionConnected&&Date.now()-state.extensionLastSeen<25000){resolve(true);return;}
      if(Date.now()>=deadline){resolve(false);return;}
      if(Date.now()>=nextPingAt){pingExtension();nextPingAt=Date.now()+1500;}
      setTimeout(check,250);
    };
    check();
  }).finally(()=>{extensionConnectionCheck=null;});
  return extensionConnectionCheck;
}
async function sendCartOrders(orders,supplier='',{preserveStockOffers=false}={}) {
  applySupplierRulesToOrders(orders);
  const ready=orders.filter(order=>orderCanEnterCart(order)&&!order.cartedAt);
  if(!ready.length)return toast(supplier?`${supplier}에 담을 주문이 없습니다.`:'장바구니 대기 주문이 없습니다.');
  if(!await ensureExtensionConnection()){console.info('[CloverOrder Extension] ping-timeout',location.hostname);return toast('확장프로그램이 응답하지 않습니다. 설치·사용 설정을 확인한 뒤 다시 눌러주세요.');}
  if(!preserveStockOffers){let changed=false;for(const order of ready){if(order.stockOffers){delete order.stockOffers;changed=true;}if(order.supplierFailures){delete order.supplierFailures;changed=true;}}if(changed)saveOrders(ready.map(order=>order.id));}
  const payload={source:'cloverorder-web',type:'CLOVERORDER_APPROVED_MANUAL_ORDERS',version:1,nonce:state.extensionNonce,orders:ready.map(order=>{const product=String(order.code||'').trim()?resolveProductMatch({code:order.code,name:order.name}).product:state.master.find(item=>item.id===order.productId)||resolveProductMatch({name:order.name}).product,code=String(order.code||product?.code||'').trim(),pack=normalizeOrderPack(order.pack),supplier=normalizeOrderSupplier(order.supplier),hasInsuranceCode=/^\d{6,}$/.test(insuranceCodeDigits(code));if(code&&insuranceCodeDigits(order.code)!==insuranceCodeDigits(code))order.code=code;if(hasInsuranceCode){order.lowestPriceCompare=false;if(order.orderType==='lowest_price')order.orderType=product?.orderType&&product.orderType!=='lowest_price'?product.orderType:'manual';}if(supplier===EXCLUSIVE_SUPPLIER&&order.lowestPriceCompare){order.lowestPriceCompare=false;if(order.orderType==='lowest_price')order.orderType='unclassified';}const lowestPriceCompare=order.supplierManuallySelected?!!order.lowestPriceCompare:orderNeedsLowestPriceCompare({...order,code});if(lowestPriceCompare&&!order.lowestPriceCompare){order.lowestPriceCompare=true;order.orderType='lowest_price';order.updatedAt=new Date().toISOString();}const mapping=state.supplierMatchMappings[supplierMatchKey(supplier,code,pack)]||orderManualMapping(order,supplier,code,pack);return{id:order.id,productId:product?.id||order.productId||'',code,name:order.name,aliases:product?.aliases||[],pack,packs:product?.packs||[],quantity:Number(order.retryQuantity)||order.quantity,lowestPriceCompare,supplier,fixedSupplier:!!order.fixedSupplier,manualSupplierSelection:!!order.supplierManuallySelected,manualSearchTerm:order.manualSearchTerm||'',attemptedSuppliers:order.attemptedSuppliers||[],supplierPriority:FALLBACK_SUPPLIERS,manualMapping:mapping};})};
  saveOrders(ready.map(order=>order.id));
  markCartRequests(ready);
  beginCartProgress(ready);
  updateBottomBar();
  window.postMessage(payload,window.location.origin);
}
function exportMasterCsv() { download('전체약품-목록.csv',csvRows([['보험 Code','약품명','허용 규격','주문 구분','주거래 도매처','제약사','Barcode'],...state.master.map(p=>[p.code,p.name,p.packs.join('|'),typeLabel(p.orderType),p.supplier,p.manufacturer,p.barcodes.join('|')])]),'text/csv;charset=utf-8'); }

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
    else {const rows=parseCsv(text);const headers=rows.shift().map(canonical);const idx={code:headerIndex(headers,['보험 Code','보험코드','약품 Code','약품코드','Code','코드','code','drugcode']),name:headerIndex(headers,['약품명','제품명','약품','품목명','name','drugname']),packs:headerIndex(headers,['허용규격','규격','포장단위','팩단위','packs']),type:headerIndex(headers,['주문구분','구분','ordertype']),supplier:headerIndex(headers,['주거래도매처','도매처','거래처','supplier']),manufacturer:headerIndex(headers,['제약사','제조사','manufacturer']),barcodes:headerIndex(headers,['Barcode','바코드','Barcodeqr','barcode','barcodes'])};
      if(idx.name<0)throw Error('약품명/제품명/품목명 열을 찾지 못했습니다.');
      const backup=idx.type>=0;
      incoming=rows.filter(r=>r.some(x=>x.trim())).map(r=>({code:idx.code>=0?r[idx.code]:'',name:r[idx.name]||'',packs:idx.packs>=0?r[idx.packs]:'',orderType:backup?parseType(r[idx.type]):'unclassified',supplier:idx.supplier>=0?r[idx.supplier]:'',manufacturer:idx.manufacturer>=0?r[idx.manufacturer]:'',barcodes:idx.barcodes>=0?r[idx.barcodes]:''}));
    }
    const products=incoming.map(p=>normalizeProduct(p)).filter(p=>p.name);if(!products.length)throw Error('가져올 약품이 없습니다.');
    const merged=state.master.map(product=>({...product}));const changedIds=new Set();const importedAt=new Date().toISOString();
    for(const product of products){
      const codeKey=canonical(product.code);const nameKey=canonical(product.name);
      let existing=(codeKey&&merged.find(item=>canonical(item.code)===codeKey))||merged.find(item=>canonical(item.name)===nameKey)||merged.find(item=>item.id===product.id);
      if(existing){Object.assign(existing,{...product,id:existing.id,updatedAt:importedAt});changedIds.add(existing.id);}
      else{product.updatedAt=importedAt;merged.push(product);changedIds.add(product.id);}
    }
    state.master=merged;saveMaster([...changedIds]);toast(`${products.length}개 약품을 가져와 기존 보험 Code·약품명 항목은 갱신했습니다.`);
  }catch(e){toast(`가져오기 실패: ${e.message}`);}};reader.readAsText(file);
}
async function clearMaster() {
  if(!window.confirm(`현재 동기화 Code(${state.syncConfig.roomKey})의 약품 목록을 비울까요?`))return;
  if(state.syncInFlight)await state.syncInFlight.catch(()=>{});
  clearTimeout(state.syncMasterTimer);state.syncPendingMasters.clear();
  await state.syncMasterQueue.catch(()=>{});
  try{
    if(state.syncConfig.anonKey){
      const client=await ensureSyncClient(state.syncConfig);
      const {error}=await client.from('pharmacy_master').delete().eq('room_key',state.syncConfig.roomKey).neq('id',SUPPLIER_SETTINGS_PRODUCT_ID);
      if(error)throw error;
      const {data:remaining,error:verifyError}=await client.from('pharmacy_master').select('id').eq('room_key',state.syncConfig.roomKey).neq('id',SUPPLIER_SETTINGS_PRODUCT_ID);
      if(verifyError)throw verifyError;
      if(remaining?.length)throw Error('Supabase에 약품 목록이 남아 있습니다. Table 권한을 확인해주세요.');
    }
    state.master=[];state.syncPendingMasters.clear();state.masterSnapshotReady=!!state.syncConfig.anonKey;
    localStorage.removeItem(`${MASTER_ROOM_PREFIX}${state.syncConfig.roomKey}`);
    const currentRoom=localStorage.getItem(MASTER_ROOM_CURRENT_KEY);
    if(!currentRoom||currentRoom===state.syncConfig.roomKey){localStorage.removeItem(MASTER_KEY);localStorage.removeItem(MASTER_ROOM_CURRENT_KEY);}
    renderMaster(true);updateCounts();
    toast(state.syncConfig.anonKey?'이 기기와 현재 동기화 Code의 약품 목록을 비웠습니다.':'이 기기의 약품 목록을 비웠습니다. Supabase 비우기는 설정에서 Key를 입력한 뒤 다시 실행하세요.');
  }catch(error){toast(`약품 목록 비우기 실패: ${error.message||'Supabase 연결을 확인해주세요.'}`);}
}
function parseType(value) { const v=canonical(value);if(v.includes('최저가')||v==='lowestprice')return'lowest_price';if(v.includes('자동')||v==='auto')return'auto';if(v.includes('수동')||v==='manual')return'manual';return'unclassified'; }

function scanCodeVariants(value) {
  const raw=String(value||'').trim(),digits=raw.replace(/\D/g,'');const code=/^\d{13,14}$/.test(digits)?digits:digits;const variants=new Set(code?[code]:[]);
  if(/^0\d{13}$/.test(code))variants.add(code.slice(1));
  if(/^\d{13}$/.test(code))variants.add(`0${code}`);
  return variants;
}
function extractScannedCode(raw) {
  const text=String(raw||'').trim().replace(/^\]d2/i,'');
  const gs1=text.match(/\(01\)\s*(\d{14})|(?:^|[\x1d\s])01\s*(\d{14})|\/01\/(\d{14})(?:\/|$)/);
  if(gs1)return gs1[1]||gs1[2]||gs1[3];
  return text.match(/(?:^|\D)(\d{14})(?=\D|$)/)?.[1]
    ||text.match(/(?:^|\D)(\d{13})(?=\D|$)/)?.[1]
    ||text;
}
function findProductByScanCode(code) {
  const variants=scanCodeVariants(code);
  const exact=state.master.filter(product=>variants.has(String(product.code||'').replace(/\D/g,''))||product.barcodes.some(barcode=>[...scanCodeVariants(barcode)].some(value=>variants.has(value))));
  if(exact.length===1)return exact[0];
  if(exact.length>1)return null;
  const digits=extractScannedCode(code).replace(/\D/g,'');
  const insurancePrefix=/^880\d{10}$/.test(digits)?digits.slice(3,11):/^0880\d{10}$/.test(digits)?digits.slice(4,12):'';
  if(!insurancePrefix)return null;
  const candidates=state.master.filter(product=>String(product.code||'').replace(/\D/g,'').slice(0,8)===insurancePrefix);
  return candidates.length===1?candidates[0]:null;
}
function rememberScannedBarcode(product,scanCode) {
  const barcode=extractScannedCode(scanCode),variants=scanCodeVariants(barcode);
  if(!barcode||product.barcodes.some(value=>[...scanCodeVariants(value)].some(variant=>variants.has(variant))))return;
  product.barcodes=[...product.barcodes,barcode];saveMaster([product.id]);
}
function packForScannedBarcode(product,scanCode) {
  const key=normalizeBarcodeKey(scanCode),mappings=normalizeBarcodePackMap(state.barcodePacks),verified=normalizeBarcodePackVerified(state.barcodePackVerified,mappings);
  if(key&&verified[key]&&mappings[key]===verified[key])return verified[key];
  return product.packs.length===1?product.packs[0]:'';
}
function addScannedProduct(product,scanCode) {
  rememberScannedBarcode(product,scanCode);const pack=packForScannedBarcode(product,scanCode),packSettings=packSettingsFor(product,pack),manualSupplier=configuredManualWholesaler(product,pack),supplier=defaultOrderSupplier(product,'',pack);
  const order={id:crypto.randomUUID(),productId:product.id,code:product.code||scanCode,name:product.name,pack,quantity:1,supplier,customSupplier:'',customSupplierActive:false,supplierManuallySelected:!!manualSupplier,customPack:pack,customPackActive:false,orderType:packSettings?.orderType||product.orderType||'unclassified',lowestPriceCompare:!!(packSettings?.lowestPriceCompare??product.lowestPriceCompare),fixedSupplier:!!manualSupplier,attemptedSuppliers:[],scannedBarcode:extractScannedCode(scanCode),barcodeScan:true,status:'검토 필요',compareStatus:'',lastAddedAt:Date.now(),workDate:todayLocal(),sourceDevice:getDeviceId(),updatedAt:new Date().toISOString()};
  applySupplierRulesToOrders([order],null,{persist:false});
  if(orderCanEnterCart(order)){order.status='확정';const saved=rememberCartOrderInMaster(order);saveMaster([saved.id]);}
  queueIncomingOrders([order]);setDesktopBarcodeStatus(`✅ 인식됨 · ${product.name} · 주문 목록에 반영됨`);return order;
}
function setDesktopBarcodeStatus(message) {
  toast(message);
}
function setSerialStatus(message,stateName='disconnected') {
  const button=$('serial-connect-button');if(!button)return;
  const connected=stateName==='connected';button.textContent=connected?'COM port 연결O':'COM port 연결X';button.title=message;button.setAttribute('aria-label',`${button.textContent}: ${message}`);button.dataset.state=stateName;button.classList.toggle('primary',connected);button.classList.toggle('secondary',!connected);
}
function serialLog(status,detail='') { console.info('[CloverOrder Serial]',status,detail); }
function consumeSerialBarcodeText(text) {
  for(const character of text){
    if(character==='\r'||character==='\n'){
      clearTimeout(state.serialFrameTimer);state.serialFrameTimer=null;
      const frame=state.serialBuffer.trim();state.serialBuffer='';if(frame)processDesktopBarcodeScan(frame);
      continue;
    }
    if(character==='\0')continue;
    state.serialBuffer=(state.serialBuffer+character).slice(-256);
    clearTimeout(state.serialFrameTimer);
    state.serialFrameTimer=setTimeout(()=>{const frame=state.serialBuffer.trim();state.serialBuffer='';state.serialFrameTimer=null;if(frame)processDesktopBarcodeScan(frame);},100);
  }
}
async function readSerialBarcode(port) {
  let reader=null;const decoder=new TextDecoder();
  try{
    reader=port.readable.getReader();state.serialReader=reader;
    while(state.serialPort===port){const {value,done}=await reader.read();if(done)break;if(value)consumeSerialBarcodeText(decoder.decode(value,{stream:true}));}
    const remaining=decoder.decode();if(remaining)consumeSerialBarcodeText(remaining);
    if(state.serialPort===port){state.serialPort=null;setSerialStatus('USB CDC 스캐너 읽기 스트림이 종료되었습니다.','error');serialLog('stream-ended','readable stream closed');}
  }catch(error){if(state.serialPort===port){state.serialPort=null;setSerialStatus(`COM 연결이 끊겼습니다: ${error.message||'포트 읽기 오류'}`,'error');serialLog('stream-error',error.message||String(error));}}
  finally{try{reader?.releaseLock();}catch{}if(state.serialReader===reader)state.serialReader=null;if(state.serialPort!==port){try{await port.close();}catch{}}if(!state.serialPort&&!state.serialReconnectPaused)scheduleSerialReconnect();}
}
async function disconnectSerialBarcode() {
  const port=state.serialPort;if(!port)return;state.serialReconnectPaused=true;clearTimeout(state.serialRetryTimer);state.serialRetryTimer=null;state.serialPort=null;clearTimeout(state.serialFrameTimer);state.serialFrameTimer=null;state.serialBuffer='';try{await state.serialReader?.cancel();}catch{}try{await port.close();}catch{}setSerialStatus('USB CDC 스캐너 연결 해제됨 · 이 세션 자동 연결 중지');serialLog('manually-disconnected');
}
function rememberedSerialPortInfo() { try { return JSON.parse(localStorage.getItem(SERIAL_PORT_INFO_KEY)||'null'); } catch { return null; } }
function serialPortMatchesInfo(port,info) {
  const actual=port.getInfo?.()||{};if(!info)return false;
  const hasVendor=info.usbVendorId!=null,hasProduct=info.usbProductId!=null;
  return (hasVendor||hasProduct)&&(!hasVendor||actual.usbVendorId===info.usbVendorId)&&(!hasProduct||actual.usbProductId===info.usbProductId);
}
async function openSerialBarcodePort(port,{automatic=false}={}) {
  if(state.serialPort===port){if(port.readable){setSerialStatus('USB CDC 스캐너 연결됨','connected');if(!state.serialReader&&!port.readable.locked)void readSerialBarcode(port);return true;}state.serialPort=null;}if(state.serialPort||state.serialIsConnecting)return false;
  state.serialIsConnecting=true;
  const savedBaudRate=Number(localStorage.getItem(SERIAL_BAUD_RATE_KEY)),baudRate=[9600,115200,57600,38400,19200].includes(savedBaudRate)?savedBaudRate:9600;
  try{
    if(port.readable){state.serialPort=port;clearTimeout(state.serialRetryTimer);state.serialRetryTimer=null;setSerialStatus(`USB CDC 스캐너 연결됨${automatic?' · 자동 연결':''}`,'connected');serialLog('already-readable',port.readable.locked?'existing reader owns stream':'starting reader');if(!port.readable.locked)void readSerialBarcode(port);return true;}
    serialLog('open-attempt',`automatic=${automatic} baudRate=${baudRate}`);await port.open({baudRate,dataBits:8,stopBits:1,parity:'none',flowControl:'none'});state.serialPort=port;
    clearTimeout(state.serialRetryTimer);state.serialRetryTimer=null;
    const info=port.getInfo?.()||{};localStorage.setItem(SERIAL_PORT_INFO_KEY,JSON.stringify({usbVendorId:info.usbVendorId??null,usbProductId:info.usbProductId??null}));localStorage.setItem(SERIAL_BAUD_RATE_KEY,String(baudRate));
    setSerialStatus(`USB CDC 스캐너 연결됨 · ${baudRate} baud${automatic?' · 자동 연결':''}`,'connected');serialLog('connected',`baudRate=${baudRate} automatic=${automatic}`);void readSerialBarcode(port);return true;
  }catch(error){setSerialStatus(`COM 연결 실패: ${error.message||'포트를 확인하세요.'}`,'error');serialLog('open-failed',error.message||String(error));return false;}
  finally{state.serialIsConnecting=false;}
}
function scheduleSerialReconnect() {
  if(state.serialRetryTimer||state.serialPort||state.serialReconnectPaused||!('serial' in navigator))return;
  const wait=Date.now()-Number(state.serialAutoStartedAt||Date.now())<60000?1500:5000;
  state.serialRetryTimer=setTimeout(()=>{state.serialRetryTimer=null;void reconnectRememberedSerialBarcode();},wait);
}
async function reconnectRememberedSerialBarcode(connectingPort=null) {
  if(state.serialPort||state.serialIsConnecting||state.serialReconnectPaused||state.serialReconnectInFlight||!('serial' in navigator))return false;
  clearTimeout(state.serialRetryTimer);state.serialRetryTimer=null;state.serialReconnectInFlight=true;let connected=false;
  try{
    const ports=await navigator.serial.getPorts();
    serialLog('getPorts',`count=${ports.length}`);
    if(state.serialPort||state.serialIsConnecting||state.serialReconnectPaused)return false;
    if(!ports.length){setSerialStatus('허용된 COM 포트가 없습니다. 리더기를 연결하고 COM 포트 연결을 눌러 권한을 허용하세요.','disconnected');serialLog('not-connected','no authorized ports');return false;}
    const remembered=rememberedSerialPortInfo(),matching=ports.filter(port=>serialPortMatchesInfo(port,remembered));
    const port=connectingPort&&ports.includes(connectingPort)&&(!remembered||serialPortMatchesInfo(connectingPort,remembered))?connectingPort:matching[0]||ports[0];
    connected=await openSerialBarcodePort(port,{automatic:true});if(!connected)serialLog('retry-scheduled','port.open returned false');return connected;
  }catch(error){setSerialStatus(`자동 COM 연결 실패: ${error.message||'COM 포트 연결을 눌러 주세요.'}`,'error');serialLog('getPorts-failed',error.message||String(error));return false;}
  finally{state.serialReconnectInFlight=false;if(!connected&&!state.serialPort&&!state.serialReconnectPaused)scheduleSerialReconnect();}
}
async function connectSerialBarcode() {
  if(state.serialPort){await disconnectSerialBarcode();return;}
  if(!('serial' in navigator)){setSerialStatus('이 Browser는 Web Serial을 지원하지 않습니다. 최신 Chrome/Edge를 사용하세요.','error');return;}
  if(!window.isSecureContext){setSerialStatus('HTTPS 보안 연결에서만 COM 포트를 사용할 수 있습니다.','error');return;}
  state.serialReconnectPaused=false;clearTimeout(state.serialRetryTimer);state.serialRetryTimer=null;const button=$('serial-connect-button');button.disabled=true;setSerialStatus('COM 포트 선택 대기 중…','connecting');
  try{
    const port=await navigator.serial.requestPort();await openSerialBarcodePort(port);
  }catch(error){setSerialStatus(error.name==='NotFoundError'?'COM 포트 선택이 취소되었습니다.':`COM 연결 실패: ${error.message||'설정을 확인하세요.'}`,'error');}
  finally{button.disabled=false;}
}
function bindSerialBarcode() {
  $('serial-connect-button').onclick=connectSerialBarcode;
  if(!('serial' in navigator))setSerialStatus('Web Serial 미지원 · Chrome/Edge 최신 버전 필요','unsupported');
  if('serial' in navigator){state.serialAutoStartedAt=Date.now();state.serialDisconnectHandler=event=>{if(state.serialPort===event.target){const port=state.serialPort,reader=state.serialReader;state.serialPort=null;state.serialReader=null;clearTimeout(state.serialFrameTimer);state.serialFrameTimer=null;state.serialBuffer='';setSerialStatus('USB CDC 스캐너가 분리되었습니다.','error');serialLog('disconnected',port?.getInfo?.()||'USB device removed');void (async()=>{try{await reader?.cancel();}catch{}try{await port.close();}catch{}if(!state.serialReconnectPaused)void reconnectRememberedSerialBarcode();})();return;}if(!state.serialReconnectPaused&&!state.serialPort)void reconnectRememberedSerialBarcode(event.target);};navigator.serial.addEventListener('disconnect',state.serialDisconnectHandler);navigator.serial.addEventListener('connect',event=>{serialLog('usb-connect',event.target?.getInfo?.()||'device connected');if(!state.serialReconnectPaused&&!state.serialPort)void reconnectRememberedSerialBarcode(event.target);});serialLog('startup','automatic getPorts connection begins immediately');void reconnectRememberedSerialBarcode();}
  window.addEventListener('pagehide',()=>{if(!state.serialPort)return;const port=state.serialPort;state.serialPort=null;void state.serialReader?.cancel().catch(()=>{});void port.close().catch(()=>{});});
}
function revealScannedOrder(order) {
  if(!order)return;
  cartOrderSort='entry';localStorage.setItem('cloverorder.cart-order-sort.v1',cartOrderSort);cartListMode='pending';selectedCartPage=0;
  state.scannedOrderHighlightId=orderCanEnterCart(order)&&ORDER_SUPPLIERS.includes(normalizeOrderSupplier(order.supplier))?order.id:'';
  const supplier=normalizeOrderSupplier(order.supplier);
  if(orderCanEnterCart(order)&&ORDER_SUPPLIERS.includes(supplier)){
    selectedCartSupplier=supplier;
    const group=ordersForSupplier(supplier,readyCartOrders());
    const index=group.findIndex(item=>item.id===order.id);if(index>=0)selectedCartPage=Math.floor(index/25);
  }
  refreshOrders(true);
  requestAnimationFrame(()=>{
    const card=document.querySelector(`#vendor-cart-groups [data-order="${CSS.escape(order.id)}"]`);if(!card){state.scannedOrderHighlightId='';return;}
    card.scrollIntoView({behavior:'smooth',block:'nearest',inline:'nearest'});card.classList.remove('barcode-scan-highlight');void card.offsetWidth;card.classList.add('barcode-scan-highlight');
    clearTimeout(state.scannedOrderHighlightTimer);state.scannedOrderHighlightTimer=setTimeout(()=>{state.scannedOrderHighlightId='';document.querySelectorAll('#vendor-cart-groups .barcode-scan-highlight').forEach(element=>element.classList.remove('barcode-scan-highlight'));},3000);
  });
}
function addDesktopScannedProduct(product,scanCode) {
  rememberScannedBarcode(product,scanCode);const incoming={productId:product.id,code:product.code||scanCode,name:product.name,pack:packForScannedBarcode(product,scanCode)};
  const existing=state.orders.find(order=>isTodayOrderDate(order.workDate)&&orderMatchesProduct(order,incoming));
  if(existing){
    if(Number(existing.quantity||0)>=999){setDesktopBarcodeStatus(`✅ 인식됨 · ${product.name} 수량이 이미 999개입니다.`);return;}
    addScannedProduct(product,scanCode);setDesktopBarcodeStatus(`✅ 인식됨 · ${product.name} 수량 ${Number(existing.quantity||0)}개`);revealScannedOrder(existing);return;
  }
  const added=addScannedProduct(product,scanCode);setDesktopBarcodeStatus(`✅ 인식됨 · ${product.name} 주문 목록에 추가됨`);revealScannedOrder(added);
}
function openQuickOrderFromBarcode(code,product=null) {
  pendingDesktopBarcodeCode=extractScannedCode(code);resetQuickOrderDialog();
  $('quick-order-code').value=product?.code||pendingDesktopBarcodeCode;
  if(product)applyQuickOrderProduct(product);
  $('quick-order-dialog').querySelector('h2').textContent='바코드 품목 확인';
  $('quick-order-form').querySelector('[type="submit"]').textContent='바코드 품목 추가';
  $('quick-order-dialog').showModal();
  if(!product)$('quick-order-name').focus();else if(product.packs.length>1)$('quick-order-pack').focus();
}
function processDesktopBarcodeScan(raw) {
  const code=extractScannedCode(raw);if(!code||code.length<6){setDesktopBarcodeStatus('Barcode를 확인할 수 없습니다. 6자 이상 Code를 읽어 주세요.');return false;}
  const now=Date.now();if(state.lastDesktopBarcodeCode===code&&now-state.lastDesktopBarcodeAt<300)return true;
  state.lastDesktopBarcodeCode=code;state.lastDesktopBarcodeAt=now;
  const product=findProductByScanCode(code);
  if(product&&packForScannedBarcode(product,code))addDesktopScannedProduct(product,code);else openQuickOrderFromBarcode(code,product);
  return true;
}
function handleDesktopBarcodeKeydown(event) {
  if(!$('orders-view').classList.contains('active')){state.desktopBarcodeBuffer='';return;}
  if(document.querySelector('dialog[open]')){state.desktopBarcodeBuffer='';return;}
  const target=event.target instanceof HTMLElement?event.target:null;
  if(target?.closest('input,textarea,select,[contenteditable="true"]')){state.desktopBarcodeBuffer='';return;}
  if(event.ctrlKey||event.altKey||event.metaKey||event.isComposing){state.desktopBarcodeBuffer='';return;}
  const now=Date.now();
  if(event.key==='Enter'){
    const value=state.desktopBarcodeBuffer;state.desktopBarcodeBuffer='';state.desktopBarcodeLastKeyAt=0;
    if(value.length>=6&&now-state.desktopBarcodeFirstKeyAt<=1800){event.preventDefault();processDesktopBarcodeScan(value);}
    return;
  }
  if(event.key.length!==1)return;
  if(state.desktopBarcodeLastKeyAt&&now-state.desktopBarcodeLastKeyAt>120)state.desktopBarcodeBuffer='';
  if(!state.desktopBarcodeBuffer)state.desktopBarcodeFirstKeyAt=now;
  state.desktopBarcodeBuffer=(state.desktopBarcodeBuffer+event.key).slice(-80);state.desktopBarcodeLastKeyAt=now;
}
function orderMatchesProduct(left,right) { const leftPack=canonical(String(left.pack||'').normalize('NFKC')),rightPack=canonical(String(right.pack||'').normalize('NFKC'));if(!leftPack||!rightPack||leftPack!==rightPack)return false;const leftCode=productCodeKey(left.code),rightCode=productCodeKey(right.code);if(leftCode&&rightCode)return leftCode===rightCode;if(left.productId&&right.productId&&left.productId===right.productId)return true;return canonical(left.name)===canonical(right.name); }
function queueIncomingOrders(orders) { const batchId=crypto.randomUUID(),batchAddedAt=Date.now();state.duplicateQueue.push(...orders.map((order,index)=>({...normalizeStoredOrder(order),lastAddedAt:Number(order.lastAddedAt)||batchAddedAt,arrivalBatchId:batchId,arrivalBatchIndex:index})));try{persistIncomingOrderQueue();}catch(error){console.error('[CloverOrder Orders] incoming queue write failed',error);toast('⚠ 스캔 대기 내용을 로컬에 저장하지 못했습니다. 저장 공간을 확인해주세요.');}processIncomingOrderQueue(); }
function insertIncomingOrderAtTop(order) {
  const previousIndex=Number(order.arrivalBatchIndex)>0?state.orders.findIndex(item=>item.arrivalBatchId===order.arrivalBatchId&&Number(item.arrivalBatchIndex)===Number(order.arrivalBatchIndex)-1):-1;
  state.orders.splice(previousIndex>=0?previousIndex+1:0,0,order);
}
function moveOrderToIncomingPosition(order,incoming) {
  const currentIndex=state.orders.indexOf(order);if(currentIndex>=0)state.orders.splice(currentIndex,1);
  order.lastAddedAt=Number(incoming.lastAddedAt)||Date.now();order.arrivalBatchId=incoming.arrivalBatchId;order.arrivalBatchIndex=incoming.arrivalBatchIndex;insertIncomingOrderAtTop(order);
}
function processIncomingOrderQueue() {
  if(state.duplicatePending||!state.duplicateQueue.length)return;
  const order=state.duplicateQueue[0];
  if(state.orders.some(item=>item.id===order.id)){persistPendingOrderUpserts([],[],[order.id]);state.duplicateQueue.shift();persistIncomingOrderQueue();processIncomingOrderQueue();return;}
  const samePack=state.orders.find(item=>isTodayOrderDate(item.workDate)&&orderMatchesProduct(item,order));
  if(order.barcodeScan&&samePack){const previous={...samePack,attemptedSuppliers:[...(samePack.attemptedSuppliers||[])]},increment=Number(order.quantity)||1;if(Number(samePack.quantity||0)+increment>999){toast('합산 수량은 999개를 넘을 수 없습니다. 주문 품목을 확인해주세요.');state.duplicateQueue.shift();persistIncomingOrderQueue();processIncomingOrderQueue();return;}const wasCarted=!!samePack.cartedAt||!!samePack.pendingDuplicateMerge;samePack.quantity=Number(samePack.quantity||0)+increment;samePack.supplier=order.supplier;samePack.supplierRuleKeyword=order.supplierRuleKeyword||'';samePack.supplierManuallySelected=!!order.supplierManuallySelected;samePack.fixedSupplier=!!order.fixedSupplier;samePack.attemptedSuppliers=[];samePack.retryExhausted=false;if(wasCarted){samePack.retryQuantity=Number(samePack.retryQuantity||0)+increment;samePack.pendingDuplicateMerge=true;samePack.cartedAt='';samePack.cartedSupplier='';samePack.status='확정';}else if(!samePack.supplierManuallySelected){samePack.status='확정';samePack.extensionMessage='';}moveOrderToIncomingPosition(samePack,order);saveOrders([samePack.id],[],[order.id]);if(state.orderOutboxWriteFailed){Object.assign(samePack,previous);cacheOrders();refreshOrders();return;}state.duplicateQueue.shift();persistIncomingOrderQueue();refreshOrders(true);processIncomingOrderQueue();return;}
  const existing=state.orders.find(item=>isTodayOrderDate(item.workDate)&&(item.cartedAt||item.pendingDuplicateMerge)&&orderMatchesProduct(item,order));
  if(existing){state.duplicatePending={existingId:existing.id,order};$('duplicate-order-message').textContent=`${order.name}은(는) 오늘 이미 ${existing.quantity}개 장바구니에 담겼습니다. 추가 주문 수량을 합산할까요?`;$('duplicate-order-dialog').showModal();return;}
  if(samePack)order.duplicateWarning=true;
  insertIncomingOrderAtTop(order);saveOrders([order.id],[],[order.id]);if(state.orderOutboxWriteFailed){state.orders=state.orders.filter(item=>item.id!==order.id);cacheOrders();refreshOrders();return;}state.duplicateQueue.shift();persistIncomingOrderQueue();refreshOrders(!!order.barcodeScan);processIncomingOrderQueue();
}
function resolveIncomingDuplicate(merge) {
  const pending=state.duplicatePending;if(!pending)return;const existing=state.orders.find(item=>item.id===pending.existingId);
  if(merge&&existing){const previous={...existing,attemptedSuppliers:[...(existing.attemptedSuppliers||[])]},added=Number(pending.order.quantity||1);if(Number(existing.quantity||0)+added>999)return toast('합산 수량은 999개를 넘을 수 없습니다. 그대로 담거나 수량을 확인해주세요.');existing.quantity=Number(existing.quantity||0)+added;existing.retryQuantity=Number(existing.retryQuantity||0)+added;existing.pendingDuplicateMerge=true;existing.supplier=pending.order.supplier;existing.supplierRuleKeyword=pending.order.supplierRuleKeyword||'';existing.supplierManuallySelected=!!pending.order.supplierManuallySelected;existing.fixedSupplier=!!pending.order.fixedSupplier;existing.status='확정';existing.cartedAt='';existing.cartedSupplier='';existing.attemptedSuppliers=[];existing.retryExhausted=false;moveOrderToIncomingPosition(existing,pending.order);saveOrders([existing.id],[],[pending.order.id]);if(state.orderOutboxWriteFailed){Object.assign(existing,previous);cacheOrders();refreshOrders();return;}}
  else{if(existing){pending.order.duplicateWarning=true;pending.order.duplicateOf=existing.id;}insertIncomingOrderAtTop(pending.order);saveOrders([pending.order.id],[],[pending.order.id]);if(state.orderOutboxWriteFailed){state.orders=state.orders.filter(item=>item.id!==pending.order.id);cacheOrders();refreshOrders();return;}}
  state.duplicateQueue.shift();persistIncomingOrderQueue();
  state.duplicatePending=null;$('duplicate-order-dialog').close();refreshOrders();processIncomingOrderQueue();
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
  document.addEventListener('compositionend',event=>{if(!isEditableField(event.target))return;state.composing=false;state.composingTarget=null;state.compositionQuietUntil=Date.now()+500;if(event.target.id==='master-search'){state.masterPage=0;state.pendingMasterRender=false;renderMaster(true);}scheduleFieldCommit(event.target);scheduleUiFlush(500);});
  document.addEventListener('focusout',event=>{if(event.target===state.composingTarget){state.composing=false;state.composingTarget=null;}if(isEditableField(event.target))scheduleUiFlush(500);});
}
function handleMasterSearchInput(event) {
  if(event.isComposing||state.composing){state.pendingMasterRender=true;return;}
  state.masterPage=0;
  state.pendingMasterRender=false;
  renderMaster(true);
}

function supplierFallbackReason(detail) {
  const message=String(detail||'');
  if(/토큰|token|세션|타임아웃|timeout|시간(?:이)?\s*초과|로딩|조회중/i.test(message))return false;
  return /(?:재고\s*(?:(?:가\s*)?0|(?:가\s*)?없(?:습니다|어요|음)|부족)|품절|주문\s*(?:불가|불가능)|주문할\s*수\s*없|담을\s*수\s*없|판매\s*(?:불가|중지)|out\s+of\s+stock|sold\s+out)/i.test(message)
    || /신청\s*수량이\s*재고\s*수량보다\s*큽니다/i.test(message)
    || /티제이팜\s*#overlay_1.*(?:타임아웃|재시도\s*실패)/i.test(message)
    || /(?:검색(?:건수)?\s*[:：]?\s*0(?:\s*건)?|검색0건|검색(?:된)?\s*결과(?:가)?\s*(?:0\s*건|없(?:습니다|음)?)|결과\s*가\s*0\s*건|해당\s*상품이\s*없(?:습니다|음)?|no\s+results|no\s+data)/i.test(message)
    || /(?:보험\s*코드|EDI|규격|함량|상품명|약어|포장).{0,100}(?:불일치|일치하지|찾지\s*못|없습니다|없음|없어|없다|후보가\s*여러|단일\s*후보가\s*없)|(?:불일치|일치하지|찾지\s*못|없습니다|없음|없어|없다).{0,100}(?:보험\s*코드|EDI|규격|함량|상품명|약어|포장)|No\s+tab\s+with\s+id|일치\s*행\s*없음|일치행없음|검색건수\s*:\s*0/i.test(message);
}
function allSuppliersStockConfirmed(order,priority=FALLBACK_SUPPLIERS) { return priority.length>0&&priority.every(supplier=>order.supplierFailures?.[supplier]?.stockConfirmed===true); }
function startAutomaticSplitOrder(order,priority) {
  const tried=new Set(normalizeAttemptedSuppliers(order.attemptedSuppliers||[]));
  if(order.fixedSupplier||!allSuppliersStockConfirmed(order,priority)||priority.some(supplier=>!tried.has(supplier)))return false;
  const requested=Number(order.retryQuantity)||Number(order.quantity),offers=order.stockOffers||{};
  if(!Number.isInteger(requested)||requested<1)return false;
  let remaining=requested;const allocations=[];
  for(const supplier of priority){const available=Math.max(0,Math.floor(Number(offers[supplier])||0)),quantity=Math.min(remaining,available);if(quantity>0){allocations.push({supplier,quantity});remaining-=quantity;}if(!remaining)break;}
  if(!allocations.length)return false;
  const allocationSummary=allocations.map(item=>`${item.supplier} ${item.quantity}개`).join(' + ');
  appendCartHistory({...order,quantity:requested},allocationSummary,'분할 담기',`요청 ${requested}개 → ${allocationSummary} 담기${remaining?` · 전체 재고 부족 · 잔여 ${remaining}개`:''}`,requested);
  const template={...order,quantity:requested};
  order.quantity=allocations[0].quantity;order.supplier=allocations[0].supplier;order.historySplitBatch=true;order.status='확정';order.extensionMessage='';order.cartedAt='';order.cartedSupplier='';order.pendingDuplicateMerge=false;order.retryExhausted=false;order.attemptedSuppliers=[];delete order.retryQuantity;delete order.stockOffers;
  const send=[order],created=[];
  for(const allocation of allocations.slice(1)){
    const part={...template,id:crypto.randomUUID(),quantity:allocation.quantity,supplier:allocation.supplier,historySplitBatch:true,status:'확정',extensionMessage:'',cartedAt:'',cartedSupplier:'',attemptedSuppliers:[],retryExhausted:false,updatedAt:new Date().toISOString()};delete part.retryQuantity;delete part.stockOffers;created.push(part);send.push(part);
  }
  if(remaining>0){
    const pending={...template,id:crypto.randomUUID(),quantity:remaining,supplier:priority[0]||'신덕',status:'전 도매처 품절',extensionMessage:`전체 재고 부족 · 잔여 ${remaining}개`,cartedAt:'',cartedSupplier:'',attemptedSuppliers:[],retryExhausted:true,updatedAt:new Date().toISOString()};delete pending.retryQuantity;delete pending.stockOffers;created.push(pending);
  }
  state.orders.push(...created);saveOrders([order.id,...created.map(item=>item.id)]);refreshOrders();
  toast(`${order.name} · 재고에 맞춰 ${allocations.map(item=>`${item.supplier} ${item.quantity}개`).join(' + ')} 분할 담기를 시작합니다${remaining?` · 잔여 ${remaining}개`:''}`);
  sendCartOrders(send,'');return true;
}
function supplierReviewCode(value) { return String(value||'').normalize('NFKC').replace(/\D/g,'').replace(/^0+(?=\d)/,''); }
function supplierCandidateCode(candidate) { return [candidate?.insuranceCode,candidate?.ediCode,candidate?.insCode,candidate?.basisPriceCode,candidate?.['기준가코드'],candidate?.code].map(supplierReviewCode).find(value=>value.length>=6&&value.length<=12)||''; }
let activeSupplierMatchReviewId='';
function renderSupplierMatchReviews(openOrderId='') {
  const dialog=$('supplier-match-dialog'),list=$('supplier-match-review-list');if(!dialog||!list)return;
  if(openOrderId)activeSupplierMatchReviewId=String(openOrderId);
  else if(!dialog.open)activeSupplierMatchReviewId='';
  const visibleReviews=activeSupplierMatchReviewId?pendingSupplierMatchReviews.filter(item=>String(item.order?.id)===activeSupplierMatchReviewId):[];
  $('supplier-match-count').textContent=String(activeSupplierMatchReviewId?visibleReviews.length:pendingSupplierMatchReviews.length);
  list.innerHTML=visibleReviews.map((item,index)=>{
    const order=item.order||{},supplier=normalizeOrderSupplier(item.supplier),allCandidates=Array.isArray(item.candidates)?item.candidates:[],requestedCode=supplierReviewCode(order.code),candidates=allCandidates.filter(candidate=>!requestedCode||supplierCandidateCode(candidate)===requestedCode),mismatches=allCandidates.filter(candidate=>requestedCode&&supplierCandidateCode(candidate)!==requestedCode);
    const renderCandidate=(candidate,candidateIndex,disabled=false)=>`<div class="supplier-match-choice"><label class="supplier-match-candidate ${disabled?'is-code-mismatch':''}"><input type="radio" name="match-candidate-${index}" data-candidate-index="${candidateIndex}" ${disabled?'disabled':''} ${!disabled&&candidateIndex===allCandidates.indexOf(candidates[0])?'checked':''} /><strong>${escapeHtml(candidate.vendorName)}</strong><span class="candidate-meta">제약사 ${escapeHtml(candidate.vendorManufacturer||'확인 불가')}</span><span class="candidate-meta">규격 ${escapeHtml(candidate.vendorPack||'확인 불가')}</span><span class="candidate-meta">보험코드 ${escapeHtml(supplierCandidateCode(candidate)||'미등록')}${disabled?' · 보험코드 불일치(선택 불가)':''}</span><span class="candidate-meta">${candidate.stock===null||candidate.stock===undefined?'재고 확인 불가':Number(candidate.stock)>0?`재고 ${Number(candidate.stock).toLocaleString('ko-KR')}`:'재고 없음'}</span><span class="candidate-meta">${candidate.price===null||candidate.price===undefined?'단가 미확인':`${Number(candidate.price).toLocaleString('ko-KR')}원`}</span>${candidate.vendorNote?`<span class="candidate-meta">비고 ${escapeHtml(candidate.vendorNote)}</span>`:''}</label>${disabled?'':`<button type="button" class="button secondary supplier-match-direct-save" data-match-candidate-save="${escapeHtml(order.id)}" data-candidate-index="${candidateIndex}">이 후보로 담기</button>`}</div>`;
    const emptyText=requestedCode?'보험코드가 정확히 일치하는 후보가 없습니다. 코드를 확인하지 않은 이름 유사 후보는 선택할 수 없습니다.':'표시할 검색 후보가 없습니다. 직접 검색어를 입력하거나 다음 거래처로 넘길 수 있습니다.';
    return `<article class="supplier-match-review" data-review-order="${escapeHtml(order.id)}"><div class="supplier-match-order"><strong>${escapeHtml(order.name)}</strong><span>보험코드 ${escapeHtml(order.code||'미등록')}</span><span>주문규격 ${escapeHtml(order.pack)}</span><span>수량 ${escapeHtml(order.quantity)}</span><span>${escapeHtml(supplier)}</span></div><p class="supplier-match-reason">${escapeHtml(item.reason||'검색 결과에서 상품을 확정하지 못했습니다.')}</p><div class="supplier-match-candidates">${candidates.map(candidate=>renderCandidate(candidate,allCandidates.indexOf(candidate))).join('')||`<p class="small">${emptyText}</p>`}${mismatches.length?`<details class="supplier-match-mismatches"><summary>보험코드 불일치 후보 ${mismatches.length}건 (선택 불가)</summary>${mismatches.map(candidate=>renderCandidate(candidate,allCandidates.indexOf(candidate),true)).join('')}</details>`:''}</div><div class="supplier-match-research"><label>직접 검색어 입력 후 재검색<input type="text" data-match-term="${escapeHtml(order.id)}" placeholder="예: 약품명 일부 또는 거래처 별칭" /></label><button type="button" class="button secondary" data-match-research="${escapeHtml(order.id)}">재검색</button><button type="button" class="button secondary" data-match-add-product="${escapeHtml(order.id)}">약품 설정에 새 매칭/품목 추가</button></div><div class="supplier-match-actions"><button type="button" class="button secondary" data-match-next="${escapeHtml(order.id)}">없음 / 다음 거래처로 넘기기</button><button type="button" class="button primary" data-match-save="${escapeHtml(order.id)}" ${candidates.length?'':'disabled'}>매칭 저장 후 담기</button></div></article>`;
  }).join('');
  if(openOrderId&&visibleReviews.length&&!dialog.open)dialog.showModal();
  if(activeSupplierMatchReviewId&&!visibleReviews.length){activeSupplierMatchReviewId='';if(dialog.open)dialog.close();}
  if(!pendingSupplierMatchReviews.length&&dialog.open)dialog.close();
  list.querySelectorAll('[data-match-save]').forEach(button=>button.onclick=()=>resolveSupplierMatch(button.dataset.matchSave,'save',list));
  list.querySelectorAll('[data-match-candidate-save]').forEach(button=>button.onclick=()=>resolveSupplierMatch(button.dataset.matchCandidateSave,'save',list,Number(button.dataset.candidateIndex)));
  list.querySelectorAll('[data-match-next]').forEach(button=>button.onclick=()=>resolveSupplierMatch(button.dataset.matchNext,'next',list));
  list.querySelectorAll('[data-match-research]').forEach(button=>button.onclick=()=>{
    const id=button.dataset.matchResearch,review=pendingSupplierMatchReviews.find(item=>String(item.order?.id)===String(id)),order=state.orders.find(item=>String(item.id)===String(id)),card=button.closest('.supplier-match-review'),term=String(card?.querySelector('[data-match-term]')?.value||'').trim();
    if(!review||!order)return;if(!term){toast('도매몰에서 다시 검색할 약품명이나 별칭을 입력해주세요.');return;}if(!state.extensionConnected){toast('확장프로그램이 연결된 뒤 다시 검색해주세요.');return;}
    order.manualSearchTerm=term;order.supplier=normalizeOrderSupplier(review.supplier);order.matchNeedsReview=false;order.matchSuggestions=[];order.status='확정';order.retryExhausted=false;pendingSupplierMatchReviews.splice(pendingSupplierMatchReviews.indexOf(review),1);saveOrders([order.id]);refreshOrders();renderSupplierMatchReviews();sendCartOrders([order],order.supplier);
  });
  list.querySelectorAll('[data-match-add-product]').forEach(button=>button.onclick=()=>{
    const review=pendingSupplierMatchReviews.find(item=>String(item.order?.id)===String(button.dataset.matchAddProduct));if(!review)return;const order=review.order||{};
    $('supplier-match-dialog').close();openProduct(order.productId||'');if(!$('product-id').value){$('product-name').value=order.name||'';$('product-code').value=order.code||'';$('product-packs').value=order.pack||'';$('product-supplier').value=normalizeOrderSupplier(review.supplier);}
    $('product-name').focus();
  });
}
async function resolveSupplierMatch(orderId,action,list,candidateIndexOverride=null) {
  const reviewIndex=pendingSupplierMatchReviews.findIndex(item=>String(item.order?.id)===String(orderId));if(reviewIndex<0)return;
  const review=pendingSupplierMatchReviews[reviewIndex],order=state.orders.find(item=>String(item.id)===String(orderId));
  if(!order){pendingSupplierMatchReviews.splice(reviewIndex,1);renderSupplierMatchReviews();return;}
  if(!state.extensionConnected){toast('확장프로그램이 연결된 뒤 다시 선택해주세요.');return;}
  const supplier=normalizeOrderSupplier(review.supplier),priority=enabledSupplierPriority();
  let nextSupplier='';
  if(action==='save'){
    const card=[...list.querySelectorAll('.supplier-match-review')].find(element=>element.dataset.reviewOrder===String(orderId));
    const selected=card?.querySelector('input[type="radio"]:checked'),candidateIndex=Number.isInteger(candidateIndexOverride)?candidateIndexOverride:Number(selected?.dataset.candidateIndex),candidate=review.candidates?.[candidateIndex];
    if(!candidate){toast('도매상 후보를 선택해주세요.');return;}
    if(supplierReviewCode(order.code)&&supplierCandidateCode(candidate)!==supplierReviewCode(order.code)){toast('보험코드가 일치하는 후보만 저장할 수 있습니다.');return;}
    const mapping={supplier,code:order.code,pack:order.pack,vendorCode:candidate.vendorCode||'',vendorName:candidate.vendorName,vendorPack:candidate.vendorPack,vendorRowSignature:candidate.vendorRowSignature||''};
    if(!saveSupplierMatchMapping(mapping)){toast('매칭 정보를 저장하지 못했습니다.');return;}
    if(state.syncClient&&!await syncSupplierSettingsToSupabase())toast('매칭은 이 기기에 저장했습니다. 다른 기기와 동기화는 확인이 필요합니다.');
  }else{
    const attempted=new Set(normalizeAttemptedSuppliers([...(order.attemptedSuppliers||[]),supplier]));nextSupplier=priority.find(name=>!attempted.has(name))||'';
    if(!nextSupplier){toast(`${order.name} · 다음 거래처가 없습니다.`);return;}
  }
  pendingSupplierMatchReviews.splice(reviewIndex,1);
  if(action==='save'){order.matchNeedsReview=false;order.matchSuggestions=[];}
  if(action==='save'&&supplier==='지오팜'&&/규격\s*(?:불일치|다름)/i.test(order.extensionMessage||''))order.extensionMessage='';
  order.supplier=action==='save'?supplier:nextSupplier;order.status='확정';order.retryExhausted=false;
  order.attemptedSuppliers=normalizeAttemptedSuppliers([...(order.attemptedSuppliers||[]),supplier]);
  saveOrders([order.id]);refreshOrders();renderSupplierMatchReviews();
  sendCartOrders([order],order.supplier);
}
function extensionMessage(event) {
  if(event.source!==window||event.origin!==window.location.origin)return;
  const data=event.data;if(!data||data.source!=='cloverorder-extension')return;
  if(data.type==='CLOVERORDER_EXTENSION_PONG'&&data.nonce===state.extensionNonce){
    const wasConnected=state.extensionConnected;state.extensionConnected=true;state.extensionVersion=String(data.extensionVersion||'');state.extensionLastSeen=Date.now();if(!wasConnected)updateBottomBar();updateExtensionVersionStatus();return;
  }
  if(data.type==='CLOVERORDER_QUEUE_RECEIVED'){
    updateBottomBar();
    if(data.ok)toast(`${data.count||0}개 승인 항목을 도매처별 대기열로 전달했습니다.`);else{for(const id of data.orderIds||[])clearCartRequest(id);renderCartProgress();toast(data.error||'Extension에 전달하지 못했습니다.');}
    return;
  }
  if(data.type==='CLOVERORDER_MATCH_REVIEW_READY'){
    const incoming=Array.isArray(data.items)?data.items:[];
    for(const item of incoming){if(!item?.order?.id||!Array.isArray(item.candidates))continue;const index=pendingSupplierMatchReviews.findIndex(current=>String(current.order?.id)===String(item.order.id));if(index>=0)pendingSupplierMatchReviews[index]=item;else pendingSupplierMatchReviews.push(item);}
    return;
  }
  if(data.type==='CLOVERORDER_VENDOR_TAB_DISCONNECTED'){
    const ids=[...new Set((Array.isArray(data.orderIds)?data.orderIds:[]).map(String))],changed=[];
    for(const id of ids){const order=state.orders.find(item=>String(item.id)===id);clearCartRequest(id);if(!order||order.cartedAt)continue;order.extensionMessage='';order.matchCandidates=[];changed.push(id);}
    if(changed.length){saveOrders(changed);refreshOrders();}
    renderCartProgress();showVendorTabRefreshNotice(data.message||'확장 업데이트 후 거래처 탭을 F5로 새로고침해 주세요.');return;
  }
  if(data.type==='CLOVERORDER_ITEM_STATUS'){
    const order=state.orders.find(item=>item.id===data.orderId);if(!order)return;
    const request=pendingCartRequest(order.id);if(!request)return;
    const current=normalizeOrderSupplier(data.supplier||request.supplier||order.supplier);
    if(!request.lowestPriceCompare&&request.supplier&&current!==request.supplier)return;
    order.extensionMessage=String(data.message||'');
    if(Array.isArray(data.candidates))order.matchCandidates=data.candidates;
    order.attemptedSuppliers=normalizeAttemptedSuppliers([...(order.attemptedSuppliers||[]),...(Array.isArray(data.attemptedSuppliers)?data.attemptedSuppliers:[])]);
    renderCartProgress(order,current,order.extensionMessage);
    if(Number.isFinite(data.stockAvailable)&&data.stockAvailable>=0){order.stockOffers={...(order.stockOffers||{}),[current]:Math.floor(data.stockAvailable)};}
    if(data.status==='carted'&&data.cartConfirmed!==true){appendCartHistory(order,current,'담기 확인 실패','도매몰 장바구니 반영 완료 신호를 받지 못했습니다. 대기 주문을 유지했습니다.',order.quantity);clearCartRequest(order.id);order.status='거래처 확인 필요';order.cartedAt='';order.cartedSupplier='';order.extensionMessage='장바구니 반영 완료 신호를 확인하지 못했습니다. 대기 목록에 유지했습니다.';saveOrders([order.id]);refreshOrders();renderCartProgress();toast(`${order.name} · 장바구니 담기 확인이 없어 대기 상태로 유지했습니다.`);return;}
    if(data.status==='carted'){appendCartHistory(order,current,cartHistoryStatus(order.extensionMessage,'carted',false,!!order.historySplitBatch),order.extensionMessage||'장바구니 담기 완료',order.quantity);clearCartRequest(order.id);if(data.priceComparison)order.priceComparison=data.priceComparison;order.supplier=current;order.status='장바구니 담기 완료';order.cartedAt=todayLocal();order.cartedSupplier=current;order.pendingDuplicateMerge=false;delete order.retryQuantity;delete order.stockOffers;order.attemptedSuppliers=normalizeAttemptedSuppliers([...(order.attemptedSuppliers||[]),current]);saveOrders([order.id]);void flushPendingOrderSync();refreshOrders();renderCartProgress();toast(`${order.name} · ${current} 장바구니 담기 완료`);return;}
    if(['failed','manual_review','login_required'].includes(data.status)){
      const kind=String(data.failureKind||'unknown'),stockConfirmed=data.stockConfirmed===true&&['out_of_stock','stock_shortage'].includes(kind);
      order.supplierFailures={...(order.supplierFailures||{}),[current]:{kind,stockConfirmed}};
      order.attemptedSuppliers=normalizeAttemptedSuppliers([...(order.attemptedSuppliers||[]),current]);
      const priority=FALLBACK_SUPPLIERS,tried=new Set(order.attemptedSuppliers),currentIndex=priority.indexOf(current),fallbackSequence=currentIndex>=0?[...priority.slice(currentIndex+1),...priority.slice(0,currentIndex)]:priority,next=fallbackSequence.find(name=>!tried.has(name));
      const retryable=['failed','manual_review'].includes(data.status)&&data.retryable===true&&supplierFallbackReason(order.extensionMessage),canAutoFallback=retryable&&!order.fixedSupplier&&!order.supplierManuallySelected&&current!==EXCLUSIVE_SUPPLIER;
      const failureStatus=cartHistoryStatus(order.extensionMessage,data.status,!!(canAutoFallback&&next),!!order.historySplitBatch);
      appendCartHistory(order,current,failureStatus,`${order.extensionMessage||'도매상 장바구니 처리 실패'}${canAutoFallback&&next?` → ${next}로 전환`:''}`,order.quantity);
      if(canAutoFallback&&next){order.supplier=next;order.status='확정';order.retryExhausted=false;saveOrders([order.id]);refreshOrders();toast(`${order.name} · ${current} 실패, ${next}로 다시 시도합니다.`);sendCartOrders([order],next,{preserveStockOffers:true});return;}
      clearCartRequest(order.id);
      renderCartProgress();
      if(canAutoFallback&&startAutomaticSplitOrder(order,priority))return;
      if(canAutoFallback&&allSuppliersStockConfirmed(order,priority)){order.supplier='';order.status='전 도매처 품절';order.retryExhausted=true;}
      else order.status='거래처 확인 필요';
      saveOrders([order.id]);refreshOrders();toast(order.status==='전 도매처 품절'?`${order.name} · 전 도매처 품절`:`${order.name} · ${order.fixedSupplier?'고정 거래처에서 처리되지 않았습니다.':order.extensionMessage||'거래처 확인 필요'}`);
    }
  }
}
function updateExtensionVersionStatus(){const node=$('extension-version-status');if(node)node.textContent=`확장 버전: ${state.extensionConnected&&state.extensionVersion?`v${state.extensionVersion}`:'미연결'}`;}
function pingExtension(){window.postMessage({source:'cloverorder-web',type:'CLOVERORDER_EXTENSION_PING',version:1,nonce:state.extensionNonce},window.location.origin);}

function renderCartHistory() {
  const fromInput=$('history-date-from'),toInput=$('history-date-to'),supplierInput=$('history-supplier'),statusInput=$('history-status'),searchInput=$('history-search'),rowsNode=$('history-rows'),empty=$('history-empty');
  if(!fromInput||!toInput||!rowsNode)return;
  const today=todayLocal(),minDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()-CART_HISTORY_RETENTION_MS));
  if(!fromInput.value)fromInput.value=today;if(!toInput.value)toInput.value=today;
  fromInput.min=minDate;fromInput.max=toInput.value||today;toInput.min=fromInput.value||minDate;toInput.max=today;
  const before=state.cartHistory.length;state.cartHistory=state.cartHistory.filter(row=>Number.isFinite(Number(row.timestamp))&&Date.now()-Number(row.timestamp)<CART_HISTORY_RETENTION_MS).slice(0,CART_HISTORY_MAX_ROWS);if(before!==state.cartHistory.length)scheduleCartHistorySave();
  const selectedFrom=fromInput.value||minDate,selectedTo=toInput.value||today,selectedSupplier=supplierInput?.value||'all',selectedStatus=statusInput?.value||'all',query=(searchInput?.value||'').normalize('NFKC').toLocaleLowerCase('ko-KR').trim();
  const normalizeSearch=value=>String(value??'').normalize('NFKC').toLocaleLowerCase('ko-KR').replace(/[\s\p{P}\p{S}]/gu,'');
  const searchTerms=query.split(/\s+/).map(normalizeSearch).filter(Boolean);
  const historyDateFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'});
  const filtered=state.cartHistory.filter(row=>{const searchable=normalizeSearch([row.medicineName,row.code,row.pack,row.quantity,row.supplier,...(row.suppliers||[]),row.status,row.detail].join(' '));const matchesSearch=searchTerms.every(term=>searchable.includes(term)),rowDate=row.date||historyDateFormatter.format(new Date(Number(row.timestamp)));return rowDate>=selectedFrom&&rowDate<=selectedTo&&(selectedSupplier==='all'||(row.suppliers||[row.supplier]).includes(selectedSupplier))&&(selectedStatus==='all'||(selectedStatus==='completed'&&row.status==='담기 완료')||(selectedStatus==='split'&&row.status==='분할 담기')||(selectedStatus==='failed'&&!['담기 완료','분할 담기'].includes(row.status)))&&matchesSearch;}).sort((a,b)=>Number(b.timestamp)-Number(a.timestamp));
  const timeFormatter=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const formatTime=timestamp=>{const parts=Object.fromEntries(timeFormatter.formatToParts(new Date(Number(timestamp))).map(part=>[part.type,part.value]));return `${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;};
  rowsNode.innerHTML=filtered.map(row=>`<tr><td class="history-time">${formatTime(row.timestamp)}</td><td><strong>${escapeHtml(row.medicineName)}</strong><small>${escapeHtml(row.code||'보험코드 미등록')} · ${escapeHtml(row.pack||'규격 미등록')} · 요청 ${escapeHtml(row.quantity)}개</small></td><td>${escapeHtml(row.supplier)}</td><td><span class="history-result ${row.status==='담기 완료'?'is-complete':row.status==='분할 담기'?'is-split':'is-failed'}">${escapeHtml(row.status)}</span></td><td class="history-detail">${escapeHtml(row.detail)}</td></tr>`).join('');
  empty.hidden=filtered.length>0;
  return filtered;
}
function bindCartHistory() {
  const controls=[$('history-date-from'),$('history-date-to'),$('history-supplier'),$('history-status')];controls.forEach(control=>control.addEventListener('change',renderCartHistory));
  $('history-search')?.addEventListener('input',renderCartHistory);
  $('history-copy').onclick=async()=>{const rows=renderCartHistory()||[],text=[['시각','약품명','보험코드','규격','요청수량','시도 도매상','결과 상태','상세 사유'].join('\t'),...rows.map(row=>{const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(Number(row.timestamp))).map(part=>[part.type,part.value]));return [`${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`,row.medicineName,row.code,row.pack,row.quantity,row.supplier,row.status,row.detail].join('\t');})].join('\n');try{await navigator.clipboard.writeText(text);}catch{const textarea=document.createElement('textarea');textarea.value=text;textarea.style.position='fixed';textarea.style.opacity='0';document.body.append(textarea);textarea.select();document.execCommand('copy');textarea.remove();}toast(`${rows.length}건 내역을 복사했습니다.`);};
  $('history-clear').onclick=()=>{if(!state.cartHistory.length)return toast('비울 내역이 없습니다.');if(!window.confirm('최근 3일 장바구니 처리 내역을 모두 비울까요?'))return;state.cartHistory=[];scheduleCartHistorySave();renderCartHistory();toast('내역을 비웠습니다.');};
}

function bind() {
  bindCompositionGuards();
  document.addEventListener('keydown',handleDesktopBarcodeKeydown);
  window.addEventListener('storage',event=>{if(event.key!==`${ORDER_TOMBSTONE_PREFIX}${state.syncConfig.roomKey}`||!event.newValue)return;try{const ids=JSON.parse(event.newValue);if(Array.isArray(ids))receiveOrderTombstones(ids.map(String));}catch{}});
  // Supplier settings DOM is built on demand when its tab is opened.
  $('today').textContent=displayTodayDate();
  window.addEventListener('message',extensionMessage);updateExtensionVersionStatus();pingExtension();setInterval(()=>{if(state.extensionConnected&&Date.now()-state.extensionLastSeen>25000){state.extensionConnected=false;state.extensionVersion='';updateBottomBar();updateExtensionVersionStatus();}pingExtension();},10000);
  $('supplier-match-close').onclick=()=>$('supplier-match-dialog').close();
  $('order-error-close').onclick=closeOrderErrorDialog;$('order-error-dialog').addEventListener('close',()=>{orderErrorDialogId='';});
  document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>{document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('active',x===b));document.querySelectorAll('.view').forEach(x=>x.classList.toggle('active',x.id===`${b.dataset.view}-view`));if(b.dataset.view==='history')renderCartHistory();if(b.dataset.view==='suppliers'){renderSupplierRules();renderSupplierPriority();}});
  bindCartHistory();
  bindCartOrderSearch();
  applyDeviceMode();
  $('settings-open').onclick=()=>{$('supabase-url').value=state.syncConfig.url;$('supabase-key').value=state.syncConfig.anonKey;$('supabase-room').value=state.syncConfig.roomKey;$('settings-dialog').showModal();};
  document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>$(b.dataset.close).close());
  $('all-out-of-stock-open').onclick=()=>{renderGlobalOutOfStockDialog();$('all-out-of-stock-dialog').showModal();};
  $('all-out-of-stock-retry-all').onclick=()=>retryGloballyOutOfStock(globallyOutOfStockOrders().map(order=>order.id));
  $('all-out-of-stock-copy').onclick=copyGlobalOutOfStockSelection;
  const openQuickOrder=()=>{pendingDesktopBarcodeCode='';resetQuickOrderDialog();$('quick-order-dialog').showModal();$('quick-order-name').focus();};$('desktop-add-order-open').onclick=openQuickOrder;$('quick-order-dialog').addEventListener('close',()=>{pendingDesktopBarcodeCode='';});
  $('quick-order-form').onsubmit=addQuickOrder;
  $('quick-order-name').oninput=()=>{const input=$('quick-order-name');input.dataset.productId='';$('quick-order-code').value='';$('quick-order-pack').value='';renderQuickOrderProductResults(input.value);};
  $('quick-order-name').onkeydown=event=>{if(event.key!=='Enter')return;const target=$('quick-order-product-results'),option=target.querySelector('[data-quick-product]');if(target.hidden||!option)return;event.preventDefault();const product=exactQuickOrderProduct($('quick-order-name').value)||state.master.find(item=>item.id===option.dataset.quickProduct);if(product){applyQuickOrderProduct(product);$('quick-order-pack').focus();}};
  $('quick-order-name').onblur=()=>setTimeout(()=>{const input=$('quick-order-name'),target=$('quick-order-product-results');if(target.contains(document.activeElement))return;const product=exactQuickOrderProduct(input.value);if(product)applyQuickOrderProduct(product);else target.hidden=true;},120);
  $('quick-order-code').oninput=renderQuickOrderPackOptions;
  $('quick-order-pack').onfocus=renderQuickOrderPackOptions;$('quick-order-pack').oninput=renderQuickOrderPackOptions;
  $('quick-order-supplier').onchange=()=>{const select=$('quick-order-supplier'),custom=select.value==='__new__';select.dataset.manuallySelected='true';$('quick-order-new-supplier').hidden=!custom;$('quick-order-new-supplier').required=custom;if(custom)$('quick-order-new-supplier').focus();};
  $('settings-form').onsubmit=e=>{e.preventDefault();saveSyncConfig();$('settings-dialog').close();toast('동기화 설정을 저장했습니다.');};
  $('sync-now').onclick=()=>saveSyncConfig();
  $('add-product').onclick=()=>openProduct();
  const openMasterList=(settings=false)=>{state.masterSettingsMode=settings;state.masterPage=0;$('master-search').value='';$('master-dialog-title').firstChild.textContent=settings?'약품 설정 변경 ':'전체 약품 목록 ';renderMaster(true);$('master-list-dialog').showModal();};$('master-open').onclick=()=>openMasterList(false);$('master-settings-open').onclick=()=>openMasterList(true);
  const changeMasterPage=direction=>{const query=$('master-search').value.toLocaleLowerCase('ko').trim(),entries=masterSearchEntries(query),lastPage=Math.max(0,Math.ceil(entries.length/6)-1),next=Math.max(0,Math.min(lastPage,state.masterPage+direction));if(next===state.masterPage)return;state.masterPage=next;renderMaster(true);const list=$('master-rows');list.classList.remove('slide-left','slide-right');void list.offsetWidth;list.classList.add(direction>0?'slide-left':'slide-right');};
  $('master-prev').onclick=()=>changeMasterPage(-1);$('master-next').onclick=()=>changeMasterPage(1);document.querySelectorAll('[data-master-prev]').forEach(button=>button.onclick=()=>changeMasterPage(-1));document.querySelectorAll('[data-master-next]').forEach(button=>button.onclick=()=>changeMasterPage(1));
  $('clear-master').onclick=clearMaster;
  $('product-name').oninput=()=>renderProductNameOptions($('product-name').value);$('product-name').onfocus=()=>renderProductNameOptions($('product-name').value);$('product-name').onblur=()=>setTimeout(()=>{$('product-name-options').hidden=true;},140);$('product-supplier').oninput=()=>{$('product-supplier').dataset.packSupplierEdited='true';};
  $('product-form').onsubmit=e=>{e.preventDefault();const id=$('product-id').value||crypto.randomUUID(),previous=state.master.find(x=>x.id===id),scope=$('product-pack-scope').value.trim(),supplier=$('product-supplier').value.trim();if(scope&&previous){const key=packSettingKey(scope),barcodes=list($('product-barcodes').value),existing=previous.packSettings?.[key]||{},normalizedSupplier=normalizeOrderSupplier(supplier),supplierEdited=$('product-supplier').dataset.packSupplierEdited==='true',manualWholesaler=!!supplier&&(!!existing.manualWholesaler||supplierEdited);previous.packSettings={...(previous.packSettings||{}),[key]:{...existing,supplier:normalizedSupplier,supplierSource:manualWholesaler?'manual':'',supplierOverride:!!existing.supplierOverride||supplierEdited,manualWholesaler,fixedSupplier:manualWholesaler,orderType:$('product-lowest-price-compare').checked?'lowest_price':$('product-type').value,lowestPriceCompare:$('product-lowest-price-compare').checked,barcodes}};previous.barcodes=[...new Set([...(previous.barcodes||[]),...barcodes])];state.packProductSettings={...state.packProductSettings,[id]:previous.packSettings};previous.packs=[...new Set([...(previous.packs||[]),scope])];if(manualWholesaler||supplierEdited)saveManualWholesalerConfiguration(previous,manualWholesaler?supplier:'',scope);else{state.manualWholesalers=normalizeManualWholesalers(state.manualWholesalers);for(const manualKey of manualWholesalerKeys(previous,scope))delete state.manualWholesalers[manualKey];persistSupplierSettingsLocally(new Date().toISOString());void syncSupplierSettingsToSupabase();}const price=Number($('product-unit-price').value),priceKey=normalizeUnitPriceKey(previous.code,scope);if(priceKey&&$('product-unit-price').value.trim()&&Number.isFinite(price)&&price>=0){state.unitPrices={...state.unitPrices,[priceKey]:{price,date:todayLocal(),source:'수동'}};persistUnitPrices();void syncSupplierSettingsToSupabase();}for(const barcode of barcodes)saveBarcodePackMapping(barcode,scope);saveMaster([id]);$('product-dialog').close();toast(`${scope} 설정을 저장했습니다.`);return;}const sameSupplier=!!previous&&normalizeOrderSupplier(previous.supplier)===normalizeOrderSupplier(supplier),manualWholesaler=!!supplier&&(sameSupplier?!!configuredManualWholesaler(previous):true);const product=normalizeProduct({id,code:$('product-code').value,name:$('product-name').value,manufacturer:$('product-manufacturer').value,barcodes:$('product-barcodes').value,packs:$('product-packs').value,orderType:$('product-lowest-price-compare').checked?'lowest_price':$('product-type').value,lowestPriceCompare:$('product-lowest-price-compare').checked,supplier,supplierSource:manualWholesaler?'manual':(sameSupplier?previous?.supplierSource:''),manualWholesaler,fixedSupplier:manualWholesaler,packSettings:previous?.packSettings,updatedAt:new Date().toISOString()});const i=state.master.findIndex(x=>x.id===id);if(i<0)state.master.push(product);else state.master[i]=product;saveManualWholesalerConfiguration(product,manualWholesaler?supplier:'');saveMaster([id]);$('product-dialog').close();toast('전체 약품 목록에 저장했습니다.');};
  $('master-search').oninput=handleMasterSearchInput;$('export-master-csv').onclick=exportMasterCsv;
  $('supplier-rule-save').onclick=saveSupplierRule;$('supplier-rules-apply').onclick=applySupplierRulesToMaster;
      $('supplier-rule-keyword').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();saveSupplierRule();}};$('supplier-rule-keyword').onfocus=renderSupplierRules;$('supplier-rule-keyword').oninput=renderSupplierRules;
  $('duplicate-merge').onclick=()=>resolveIncomingDuplicate(true);$('duplicate-keep').onclick=()=>resolveIncomingDuplicate(false);
  $('import-master').onclick=()=>{$('import-file').value='';$('import-file').click();};$('import-file').onchange=e=>e.target.files[0]&&importMaster(e.target.files[0]);
  $('cart-estimate-total').onclick=event=>{if(event.target.closest('[data-open-missing-unit-prices]'))openMissingUnitPricesDialog();};$('missing-unit-prices-save').onclick=saveMissingUnitPricesDialog;
  $('send-cart-orders').onclick=()=>sendCartOrders(readyCartOrders());
  window.addEventListener('focus',()=>{cleanupPreviousCompletedOrders();if(state.syncClient)syncNow();});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){cleanupPreviousCompletedOrders();if(state.syncClient)syncNow();}});
}

async function initializeApp(){
  const started=performance.now(),phases={};let mark=performance.now();
  try{cleanupPreviousCompletedOrders();}catch(error){console.error('[CloverOrder Init] previous completed cleanup failed',error);}
  setInterval(()=>{try{cleanupPreviousCompletedOrders();}catch(error){console.error('[CloverOrder Cleanup] previous completed cleanup failed',error);}},60_000);
  try{bindSerialBarcode();}catch(error){console.error('[CloverOrder Serial] startup failed',error);}
  phases.serialKickoff=Math.round(performance.now()-mark);
  mark=performance.now();try{bind();}catch(error){console.error('[CloverOrder Init] bind failed',error);}
  try{repairAselionCatalog();}catch(error){console.error('[CloverOrder Init] 아셀리온 마스터 보정 실패',error);}
  try{processIncomingOrderQueue();}catch(error){console.error('[CloverOrder Init] pending scan restore failed',error);}
  try{refreshOrders(true);updateCounts();}catch(error){console.error('[CloverOrder Init] first render failed',error);const target=$('vendor-cart-groups');if(target)target.innerHTML='<p class="small center">주문 화면을 불러오지 못했습니다. 새로고침 후에도 계속되면 개발자 도구 로그를 확인하세요.</p>';}
  phases.visibleOrders=Math.round(performance.now()-mark);
  await new Promise(resolve=>setTimeout(resolve,0));
  mark=performance.now();try{applySupplierRulesToMaster({notify:false});}catch(error){console.error('[CloverOrder Init] supplier rules failed',error);}phases.initialRules=Math.round(performance.now()-mark);
  mark=performance.now();try{void initializeSync();}catch(error){console.error('[CloverOrder Init] sync startup failed',error);}phases.syncKickoff=Math.round(performance.now()-mark);
  console.info('[CloverOrder Perf]',JSON.stringify({startupMs:Math.round(performance.now()-started),...phases}));
}
window.addEventListener('pagehide',()=>{if(masterCacheSaveTimer){clearTimeout(masterCacheSaveTimer);const value=JSON.stringify(state.master);localStorage.setItem(MASTER_KEY,value);localStorage.setItem(`${MASTER_ROOM_PREFIX}${state.syncConfig.roomKey}`,value);localStorage.setItem(MASTER_ROOM_CURRENT_KEY,state.syncConfig.roomKey);}if(orderCacheSaveTimer){clearTimeout(orderCacheSaveTimer);localStorage.setItem(`${ORDER_CACHE_PREFIX}${state.syncConfig.roomKey}`,JSON.stringify(state.orders));}});
void initializeApp();
