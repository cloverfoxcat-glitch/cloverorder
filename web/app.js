const MASTER_KEY = 'cloverorder.master.v1';
const MASTER_ROOM_PREFIX = 'cloverorder.master.room.v1:';
const MASTER_ROOM_CURRENT_KEY = 'cloverorder.master.room.current.v1';
const API_KEY = 'cloverorder.openai.key';
const SYNC_CONFIG_KEY = 'cloverorder.supabase.config.v1';
const ORDER_CACHE_PREFIX = 'cloverorder.orders.cache.v1:';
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
const UNIT_PRICES_KEY = 'cloverorder.unit-prices.v1';
const SUPPLIER_MATCH_MAPPINGS_KEY = 'cloverorder.supplier-match-mappings.v1';
const CART_HISTORY_KEY = 'cloverorder.cart-history.v1';
const CART_HISTORY_RETENTION_MS = 3 * 24 * 60 * 60 * 1000;
const CART_HISTORY_MAX_ROWS = 1000;
const SUPPLIER_PRIORITY_VERSION = '3';
const SUPPLIER_SETTINGS_MIGRATED_KEY = 'cloverorder.supplier-settings.master-migrated.v2';
const SUPPLIER_SETTINGS_PRODUCT_ID = '00000000-0000-4000-8000-00000000c10e';
const SUPPLIER_SETTINGS_MARKER = 'cloverorder.supplier-settings.v1';
const DEFAULT_SUPPLIER_PRIORITY = ['신덕','지오팜','티제이팜','백제약품','청원양행'];
const LEGACY_DEFAULT_SUPPLIER_PRIORITY = ['신덕','티제이팜','백제약품','청원양행','지오팜'];
const EXCLUSIVE_SUPPLIER = '청원양행';
const PENDING_IMAGE_METADATA_MARKER = 'cloverorder.pending-image.v1';
const DEFAULT_SUPABASE_URL = 'https://ktxnfcltlxzpsxkyrvdn.supabase.co';
const $ = id => document.getElementById(id);
const ORDER_TYPES = { unclassified: '미분류', auto: '자동(3초ERP)', manual: '수동(거래처 담기)', lowest_price: '일반약(최저가 비교)' };
const ORDER_SUPPLIERS = ['신덕','티제이팜','백제약품','청원양행','지오팜'];
function loadSyncConfig() { try { return { url: DEFAULT_SUPABASE_URL, anonKey: '', roomKey: 'clover', ...JSON.parse(localStorage.getItem(SYNC_CONFIG_KEY) || '{}') }; } catch { return { url: DEFAULT_SUPABASE_URL, anonKey: '', roomKey: 'clover' }; } }
function todayLocal() { const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const get=t=>parts.find(x=>x.type===t)?.value;return `${get('year')}-${get('month')}-${get('day')}`; }
function loadCartHistory() { try { const stored=JSON.parse(localStorage.getItem(CART_HISTORY_KEY)||'[]'),rows=Array.isArray(stored)?stored.filter(row=>row&&Number.isFinite(Number(row.timestamp))&&Date.now()-Number(row.timestamp)<CART_HISTORY_RETENTION_MS).slice(0,CART_HISTORY_MAX_ROWS):[];if(rows.length!==(Array.isArray(stored)?stored.length:0))localStorage.setItem(CART_HISTORY_KEY,JSON.stringify(rows));return rows; } catch { return []; } }
function displayTodayDate() { const dateParts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'numeric',day:'numeric'}).formatToParts(new Date()),get=type=>Number(dateParts.find(part=>part.type===type)?.value);const weekday=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',weekday:'short'}).format(new Date());return `${get('year')}.${get('month')}.${get('day')} ${weekday}`; }
function isTodayOrderDate(date) { return typeof date==='string'&&date===todayLocal(); }
function loadCachedOrders(roomKey) { try { const rows=JSON.parse(localStorage.getItem(`${ORDER_CACHE_PREFIX}${roomKey}`)||'[]');return Array.isArray(rows)?rows.filter(o=>isTodayOrderDate(o.workDate)).map(order=>({...order,lastAddedAt:Number(order.lastAddedAt)||Date.parse(order.createdAt||order.updatedAt||'')||Date.now()})):[]; } catch { return []; } }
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
const state = { master: loadMaster(), masterPage: 0, deviceMode: 'desktop', orders: loadCachedOrders(initialSyncConfig.roomKey).filter(order=>!initialOrderTombstones.has(order.id)), monthOrders: [], monthOrdersKey: '', cartHistory: loadCartHistory(), orderTombstones: initialOrderTombstones, orderSnapshotGeneration: 0, syncConfig: initialSyncConfig, syncClient: null, syncChannel: null, syncReady: false, masterSnapshotReady: false, metadataSyncAvailable: null, syncPendingMasters: new Set(), syncPendingOrders: new Set(), syncPendingDeletes: loadPendingOrderDeletes(initialSyncConfig.roomKey), syncMasterTimer: null, syncMasterQueue: Promise.resolve(), syncOrderTimer: null, syncOrderQueue: Promise.resolve(), syncOrderWaiters: [], reviewPage: 0, reviewSlideDirection: 1, localEchoes: { masters: new Map(), orders: new Map() }, composing: false, composingTarget: null, compositionQuietUntil: 0, deferredRemoteEvents: [], pendingMasterRender: false, pendingOrderRender: false, uiFlushTimer: null, fieldCommitTimers: new Map(), isAnalyzing: false, image: null, imageUrl: '', pages: [], cropHeight: 100, cameraStream: null, barcodeReader: null, barcodeAudioContext: null, barcodeControls: null, barcodeDetector: null, barcodeDetectorFormats: [], barcodeStarting: false, barcodeScanTimer: null, barcodeLastScanAt: 0, barcodeCanvas: null, barcodeFullCanvas: null, barcodeInvertedCanvas: null, barcodeFrameCount: 0, barcodeEngine: '', barcodeZoomRange: null, barcodeTorchOn: false, barcodeStatusHoldUntil: 0, pendingBarcodeCode: '', selectedBarcodeProductId: '', lastBarcodeCode: '', barcodeResetTimer: null, desktopBarcodeBuffer: '', desktopBarcodeLastKeyAt: 0, lastDesktopBarcodeCode: '', lastDesktopBarcodeAt: 0, serialPort: null, serialReader: null, serialBuffer: '', serialFrameTimer: null, serialDisconnectHandler: null, serialReconnectPaused: false, serialIsConnecting: false, serialReconnectInFlight: false, serialRetryTimer: null, serialAutoStartedAt: 0, scannedOrderHighlightId: '', barcodePacks: loadBarcodePacks(), barcodePackVerified: loadBarcodePackVerified(), productManufacturers: loadProductManufacturers(), unitPrices: loadUnitPrices(), supplierMatchMappings: loadSupplierMatchMappings(), supplierRules: loadSupplierRules(), supplierPriority: loadSupplierPriority(), supplierPriorityQueue: Promise.resolve(), duplicatePending: null, duplicateQueue: [], extensionConnected: false, extensionLastSeen: 0, extensionNonce: crypto.randomUUID() };
const reviewOrderDrafts=new Map();
let cartHistorySaveTimer=0;
let masterCacheSaveTimer=0,orderCacheSaveTimer=0,orderRenderFrame=0,masterIndexSource=null,masterIndex={byId:new Map(),byCode:new Map(),byName:new Map()};
function buildMasterIndex(){if(masterIndexSource===state.master)return masterIndex;const byId=new Map(),byCode=new Map(),byName=new Map();for(const product of state.master){byId.set(product.id,product);const code=canonical(product.code);if(code&&!byCode.has(code))byCode.set(code,product);for(const name of [product.name,...(product.aliases||[])])for(const key of medicineNameKeys(name)){const rows=byName.get(key)||[];rows.push(product);byName.set(key,rows);}}masterIndex={byId,byCode,byName};masterIndexSource=state.master;return masterIndex;}
function scheduleCartHistorySave() { clearTimeout(cartHistorySaveTimer);cartHistorySaveTimer=setTimeout(()=>{try{localStorage.setItem(CART_HISTORY_KEY,JSON.stringify(state.cartHistory));}catch{}},250); }
function cartHistoryStatus(detail,status,retrying=false,split=false) {
  if(split&&status==='carted')return '분할 담기';
  const message=String(detail||'');
  if(status==='login_required'||/로그인\s*필요|로그인\s*후/i.test(message))return '로그인 필요';
  if(/규격\s*(?:불일치|다름)|포장\s*단위\s*(?:불일치|다름)|pack\s*mismatch/i.test(message))return '규격 불일치';
  if(/검색.*(?:0\s*건|없(?:습니다|음))|결과.*0\s*건|no\s+results|no\s+data/i.test(message))return '검색 0건';
  if(retrying&&supplierFallbackReason(message))return '재고 부족 전환';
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
let editingUnitPriceOrderId='';
let cartProgressState=null;
let extensionConnectionCheck=null;
const SUPPLIER_ORDER_URLS={신덕:'https://www.upharmmall.co.kr/WosN/Shop/Cust/SimpleOrder',지오팜:'https://orderpharm.geo-pharm.com/pharmorder/order.php',티제이팜:'https://www.tjp.co.kr/Order/',백제약품:'https://ibjp.co.kr/dist/comOrd',청원양행:'https://p.chungone.co.kr/order/order_list.asp'};

function applyDeviceMode() {
  state.deviceMode='desktop';document.body.dataset.deviceMode='desktop';
  updateBottomBar();
}
function isEditableField(element) { return element instanceof HTMLElement&&element.matches('input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="range"]),textarea,select,[contenteditable="true"]'); }
function isEditingRenderedList(kind) { const active=document.activeElement;if(!(active instanceof HTMLElement)||!active.matches('input,textarea,select'))return false;if(active instanceof HTMLInputElement&&['hidden','button','submit','reset','checkbox','radio','file','range'].includes(active.type))return false;return kind==='master'?!!active.closest('#master-rows'):!!(active.closest('#review-orders')||active.closest('#vendor-cart-groups')); }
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
      else if(event.kind==='metadata')applyMasterMetadataEvent(event.payload);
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
function loadSupplierRules() { try { const value=JSON.parse(localStorage.getItem(SUPPLIER_RULES_KEY)||'[]');return Array.isArray(value)?value.filter(rule=>rule?.keyword&&ORDER_SUPPLIERS.includes(rule.supplier)).map(rule=>({...rule,fixed:false})):[]; } catch { return []; } }
function normalizeSupplierPriority(value) {
  const entries=Array.isArray(value)?value.map(item=>typeof item==='string'?item:item?.supplier):[];
  let priority=[...new Set(entries.filter(supplier=>ORDER_SUPPLIERS.includes(supplier)))];
  if(priority.length===LEGACY_DEFAULT_SUPPLIER_PRIORITY.length&&priority.every((supplier,index)=>supplier===LEGACY_DEFAULT_SUPPLIER_PRIORITY[index]))priority=[...DEFAULT_SUPPLIER_PRIORITY];
  for(const supplier of DEFAULT_SUPPLIER_PRIORITY)if(!priority.includes(supplier))priority.push(supplier);
  return priority;
}
function hasLegacyDefaultSupplierPriority(value) {
  const entries=Array.isArray(value)?value.map(item=>typeof item==='string'?item:item?.supplier):[];
  return entries.length===LEGACY_DEFAULT_SUPPLIER_PRIORITY.length&&entries.every((supplier,index)=>supplier===LEGACY_DEFAULT_SUPPLIER_PRIORITY[index]);
}
function defaultSupplierPriority() { return [...DEFAULT_SUPPLIER_PRIORITY]; }
function loadSupplierPriority() {
  if(localStorage.getItem(SUPPLIER_PRIORITY_VERSION_KEY)!==SUPPLIER_PRIORITY_VERSION){const defaults=defaultSupplierPriority();localStorage.setItem(SUPPLIER_PRIORITY_KEY,JSON.stringify(defaults));localStorage.setItem(SUPPLIER_PRIORITY_VERSION_KEY,SUPPLIER_PRIORITY_VERSION);return defaults;}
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
  state.unitPrices=normalizeUnitPrices(state.unitPrices);localStorage.setItem(UNIT_PRICES_KEY,JSON.stringify(state.unitPrices));
  state.supplierMatchMappings=normalizeSupplierMatchMappings(state.supplierMatchMappings);localStorage.setItem(SUPPLIER_MATCH_MAPPINGS_KEY,JSON.stringify(state.supplierMatchMappings));
  localStorage.setItem(SUPPLIER_PRIORITY_VERSION_KEY,SUPPLIER_PRIORITY_VERSION);
  localStorage.setItem(SUPPLIER_PRIORITY_UPDATED_KEY,updatedAt);
}
function normalizeSupplierRules(rules) {
  const normalized=[],seen=new Set();
  for(const rule of Array.isArray(rules)?rules:[]){const keyword=String(rule?.keyword||'').trim(),supplier=normalizeOrderSupplier(rule?.supplier);if(!keyword||!ORDER_SUPPLIERS.includes(supplier))continue;const key=canonical(keyword);if(seen.has(key))continue;seen.add(key);normalized.push({keyword,supplier,fixed:false});}
  return normalized;
}
function normalizeBarcodeKey(value) { let digits=String(value||'').replace(/\D/g,'');if(/^0\d{13}$/.test(digits))digits=digits.slice(1);return digits; }
function normalizeBarcodePackMap(value) { const result={};for(const [raw,pack] of Object.entries(value&&typeof value==='object'?value:{})){const code=normalizeBarcodeKey(raw),unit=String(pack||'').trim();if(code&&unit)result[code]=unit;}return result; }
function loadBarcodePacks() { try{return normalizeBarcodePackMap(JSON.parse(localStorage.getItem(BARCODE_PACKS_KEY)||'{}'));}catch{return{};} }
function normalizeBarcodePackVerified(value,mappings=state.barcodePacks) { const result={},map=normalizeBarcodePackMap(mappings);for(const [raw,pack] of Object.entries(value&&typeof value==='object'?value:{})){const code=normalizeBarcodeKey(raw),unit=String(pack||'').trim();if(code&&unit&&map[code]===unit)result[code]=unit;}return result; }
function loadBarcodePackVerified() { try{return normalizeBarcodePackVerified(JSON.parse(localStorage.getItem(BARCODE_PACK_VERIFIED_KEY)||'{}'),loadBarcodePacks());}catch{return{};} }
function normalizeProductManufacturers(value) { const result={};for(const [key,manufacturer] of Object.entries(value&&typeof value==='object'?value:{})){const cleanKey=String(key||'').trim(),name=String(manufacturer||'').trim();if(cleanKey&&name)result[cleanKey]=name;}return result; }
function loadProductManufacturers() { try{return normalizeProductManufacturers(JSON.parse(localStorage.getItem(PRODUCT_MANUFACTURERS_KEY)||'{}'));}catch{return{};} }
function supplierMatchKey(supplier,code,pack) { const vendor=normalizeOrderSupplier(supplier),insurance=String(code||'').normalize('NFKC').replace(/\D/g,'').replace(/^0+(?=\d)/,''),unit=String(pack||'').normalize('NFKC').toLocaleUpperCase('ko').replace(/[\s\p{P}\p{S}]/gu,'');return vendor&&insurance&&unit?`${vendor}|${insurance}|${unit}`:''; }
function normalizeSupplierMatchMappings(value) { const result={};for(const entry of Object.values(value&&typeof value==='object'&&!Array.isArray(value)?value:{})){const supplier=normalizeOrderSupplier(entry?.supplier),code=String(entry?.code||'').trim(),pack=String(entry?.pack||'').trim(),vendorName=String(entry?.vendorName||'').trim(),vendorPack=String(entry?.vendorPack||'').trim(),vendorCode=String(entry?.vendorCode||'').trim(),key=supplierMatchKey(supplier,code,pack);if(key&&vendorName&&vendorPack)result[key]={supplier,code,pack,vendorCode,vendorName,vendorPack};}return result; }
function loadSupplierMatchMappings() { try{return normalizeSupplierMatchMappings(JSON.parse(localStorage.getItem(SUPPLIER_MATCH_MAPPINGS_KEY)||'{}'));}catch{return{};} }
function normalizeUnitPriceKey(code,pack) {
  let insuranceCode=String(code||'').normalize('NFKC').replace(/\s+/g,'');
  if(/^\d+$/.test(insuranceCode))insuranceCode=insuranceCode.replace(/^0+(?=\d)/,'');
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
function unitPricePackPrefix(pack) {
  const normalized=String(pack||'').normalize('NFKC').replace(/[㎖]/g,'ML').replace(/[㎕]/g,'UL').replace(/[㎎]/g,'MG').replace(/[㎍]/g,'MCG').replace(/[㎏]/g,'KG').toUpperCase().replace(/\s+/g,'');
  const match=normalized.match(/^(\d+(?:\.\d+)?)(MCG|MG|KG|ML|UL|L|IU|UNIT|PEN|PENS|TAB|CAP|VIAL|AMP|BT|EA|G|T|C|P)/);
  return match?`${match[1]}${match[2]}`:'';
}
function unitPriceFor(code,pack,supplier='') {
  const exactKey=normalizeUnitPriceKey(code,pack);if(exactKey&&state.unitPrices[exactKey])return state.unitPrices[exactKey];
  const prefix=unitPricePackPrefix(pack);if(!prefix)return null;
  const codeKey=normalizeUnitPriceKey(code,'x').split('|')[0];if(!codeKey)return null;
  const candidates=Object.entries(state.unitPrices).filter(([key])=>{const [storedCode,...storedPackParts]=key.split('|');return normalizeUnitPriceKey(storedCode,'x').split('|')[0]===codeKey&&unitPricePackPrefix(storedPackParts.join('|'))===prefix;});
  const preferredSupplier=normalizeOrderSupplier(supplier);
  candidates.sort((a,b)=>{const sourceRank=entry=>entry.source===preferredSupplier?0:entry.source==='수동'?1:2;return sourceRank(a[1])-sourceRank(b[1])||b[1].date.localeCompare(a[1].date);});
  return candidates[0]?.[1]||null;
}
function orderPrice(order) {
  const supplier=normalizeOrderSupplier(order.supplier);
  return unitPriceFor(order.code,order.pack,supplier);
}
function formatWon(value) { return `${Number(value||0).toLocaleString('ko-KR')}원`; }
function formatCompactWon(value) { const amount=Number(value)||0;return amount>=10000?`${(amount/10000).toLocaleString('ko-KR',{maximumFractionDigits:1})}만`:formatWon(amount); }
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
  return {id:SUPPLIER_SETTINGS_PRODUCT_ID,room_key:state.syncConfig.roomKey,drug_name:JSON.stringify({type:SUPPLIER_SETTINGS_MARKER,supplierPriority:enabledSupplierPriority(),supplierRules:normalizeSupplierRules(state.supplierRules),barcodePacks:normalizeBarcodePackMap(state.barcodePacks),barcodePackVerified:normalizeBarcodePackVerified(state.barcodePackVerified,state.barcodePacks),productManufacturers:normalizeProductManufacturers(state.productManufacturers),unitPrices:normalizeUnitPrices(state.unitPrices),supplierMatchMappings:normalizeSupplierMatchMappings(state.supplierMatchMappings)}),order_mode:'manual',allowed_units:[],wholesaler:'',insurance_code:'__CLOVER_SETTINGS__',updated_at:updatedAt};
}
function saveSupplierMatchMapping(mapping) { const key=supplierMatchKey(mapping?.supplier,mapping?.code,mapping?.pack);if(!key)return false;state.supplierMatchMappings=normalizeSupplierMatchMappings({...state.supplierMatchMappings,[key]:mapping});const updatedAt=new Date().toISOString();persistSupplierSettingsLocally(updatedAt);return true; }
function saveSupplierRules() { state.supplierRules=normalizeSupplierRules(state.supplierRules);const updatedAt=new Date().toISOString();persistSupplierSettingsLocally(updatedAt);renderSupplierRules();syncSupplierSettingsToSupabase(); }
function saveBarcodePackMapping(code,pack) { const key=normalizeBarcodeKey(code),unit=String(pack||'').trim();if(!key||!unit)return false;const changed=state.barcodePacks[key]!==unit||state.barcodePackVerified[key]!==unit;if(!changed)return false;state.barcodePacks={...state.barcodePacks,[key]:unit};state.barcodePackVerified={...state.barcodePackVerified,[key]:unit};const updatedAt=new Date().toISOString();persistSupplierSettingsLocally(updatedAt);void syncSupplierSettingsToSupabase();return true; }
function saveSupplierPriority() {
  state.supplierPriority=normalizeSupplierPriority(state.supplierPriority);
  const updatedAt=new Date().toISOString();persistSupplierSettingsLocally(updatedAt);renderSupplierPriority();renderVendorCartGroups(readyCartOrders());syncSupplierSettingsToSupabase();
}
function enabledSupplierPriority() { return normalizeSupplierPriority(state.supplierPriority); }
function setSupplierPrioritySyncStatus(message) { const target=$('supplier-priority-sync-status');if(target)target.textContent=message; }
function isSupplierSettingsRow(row) { return row?.id===SUPPLIER_SETTINGS_PRODUCT_ID||row?.insurance_code==='__CLOVER_SETTINGS__'; }
function decodeSupplierSettingsRow(row) { try{const payload=JSON.parse(row?.drug_name||'{}');return payload?.type===SUPPLIER_SETTINGS_MARKER?payload:null;}catch{return null;} }
function applySupplierSettingsPayload(payload,updatedAt) {
  if(!payload||typeof payload!=='object')return false;
  state.supplierPriority=normalizeSupplierPriority(payload.supplierPriority);
  state.supplierRules=normalizeSupplierRules(payload.supplierRules);
  if(Object.hasOwn(payload,'supplierMatchMappings'))state.supplierMatchMappings=normalizeSupplierMatchMappings(payload.supplierMatchMappings);

  state.barcodePacks=normalizeBarcodePackMap(payload.barcodePacks);
  state.barcodePackVerified=normalizeBarcodePackVerified(payload.barcodePackVerified,state.barcodePacks);
  state.productManufacturers=Object.prototype.hasOwnProperty.call(payload,'productManufacturers')?normalizeProductManufacturers(payload.productManufacturers):normalizeProductManufacturers(state.productManufacturers);
  if(Object.prototype.hasOwnProperty.call(payload,'unitPrices'))state.unitPrices=mergeUnitPrices(state.unitPrices,payload.unitPrices);
  persistSupplierSettingsLocally(updatedAt||new Date().toISOString());
  for(const product of state.master)restoreProductManufacturer(product,true);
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
  if(!state.syncClient){setSupplierPrioritySyncStatus(state.syncConfig.anonKey?'Supabase 연결 중 · 저장 후 동기화됩니다.':'이 기기에 저장됨 · Supabase 연결 필요');return;}
  setSupplierPrioritySyncStatus('Supabase에 거래처 설정 저장 중…');
  state.supplierPriorityQueue=state.supplierPriorityQueue.then(async()=>{
    const {error}=await state.syncClient.from('pharmacy_master').upsert(supplierSettingsRow(),{onConflict:'id'});
    if(error)throw error;
    localStorage.setItem(SUPPLIER_SETTINGS_MIGRATED_KEY,'1');setSupplierPrioritySyncStatus('거래처 설정이 Supabase와 동기화됨');
    return true;
  }).catch(error=>{setSupplierPrioritySyncStatus('Supabase 저장 실패 · pharmacy_master 권한을 확인하세요.');console.warn('Supabase 거래처 설정 저장 실패',error.message);return false;});
  return state.supplierPriorityQueue;
}
async function reconcileSupplierSettingsRow(row) {
  const migrated=localStorage.getItem(SUPPLIER_SETTINGS_MIGRATED_KEY)==='1';
  if(!migrated||!row)collectProductManufacturers(state.master,{sync:false});
  const localTime=Date.parse(localStorage.getItem(SUPPLIER_PRIORITY_UPDATED_KEY)||'')||0;
  const hasLocalSettings=state.supplierRules.length>0||Object.keys(state.barcodePacks).length>0||Object.keys(state.productManufacturers).length>0||Object.keys(state.supplierMatchMappings).length>0||localTime>0;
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
    const updatedAt=new Date(Math.max(Date.now(),remoteTime,localTime+1)).toISOString();persistSupplierSettingsLocally(updatedAt);
    for(const product of state.master)restoreProductManufacturer(product,true);
    applySupplierRulesToMaster({notify:false});
    storeMasterCache();renderMaster();updateCounts();
    renderSupplierPriority();renderSupplierRules();renderVendorCartGroups(readyCartOrders());await syncSupplierSettingsToSupabase();return;
  }
  const remoteTime=Date.parse(row.updated_at||'')||0;
  if(!migrated||remoteTime>localTime){applySupplierSettingsPayload(remote,row.updated_at);if(migrateRemotePriority){const updatedAt=new Date(Math.max(Date.now(),remoteTime+1)).toISOString();persistSupplierSettingsLocally(updatedAt);await syncSupplierSettingsToSupabase();}else setSupplierPrioritySyncStatus('거래처 설정이 Supabase와 동기화됨');return;}
  const mergedUnitPrices=mergeUnitPrices(remote.unitPrices,state.unitPrices);
  const pricesChanged=JSON.stringify(mergedUnitPrices)!==JSON.stringify(state.unitPrices);
  if(pricesChanged){state.unitPrices=mergedUnitPrices;const updatedAt=new Date(Math.max(Date.now(),remoteTime,localTime+1)).toISOString();persistSupplierSettingsLocally(updatedAt);renderVendorCartGroups(readyCartOrders());await syncSupplierSettingsToSupabase();return;}
  const mergedMatchMappings={...normalizeSupplierMatchMappings(remote.supplierMatchMappings),...normalizeSupplierMatchMappings(state.supplierMatchMappings)};
  if(JSON.stringify(mergedMatchMappings)!==JSON.stringify(state.supplierMatchMappings)){state.supplierMatchMappings=mergedMatchMappings;const updatedAt=new Date(Math.max(Date.now(),remoteTime,localTime+1)).toISOString();persistSupplierSettingsLocally(updatedAt);await syncSupplierSettingsToSupabase();return;}
  if(localTime>remoteTime)await syncSupplierSettingsToSupabase();
  else setSupplierPrioritySyncStatus('거래처 설정이 Supabase와 동기화됨');
}
function normalizeProduct(p = {}) {
  const type = ['auto', 'manual', 'unclassified', 'lowest_price'].includes(p.orderType) ? p.orderType : 'unclassified';
  const supplier=String(p.supplier||p.wholesaler||'').trim();return { id: p.id || crypto.randomUUID(), code: String(p.code || p.insuranceCode || '').trim(), name: String(p.name || p.drugName || '').trim(), manufacturer:String(p.manufacturer||p.company||'').trim(), aliases: list(p.aliases || p.abbreviations), barcodes: list(p.barcodes || p.barcode), packs: list(p.packs || p.allowedPacks || p.specifications), supplier, supplierSource:p.supplierSource||(supplier?'legacy':''), supplierRuleKeyword:String(p.supplierRuleKeyword||''), fixedSupplier:!!p.fixedSupplier, orderType: type, lowestPriceCompare:!!p.lowestPriceCompare||type==='lowest_price', updatedAt: String(p.updatedAt || '1970-01-01T00:00:00.000Z') };
}
function masterIdentity(product) { const code=canonical(product.code),name=String(product.name||'').normalize('NFKC').toLocaleLowerCase('ko').replace(/[\s\p{P}\p{S}]/gu,'');return code?`code:${code}`:`name:${name}`; }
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
      winner.fixedSupplier=winner.fixedSupplier||other.fixedSupplier;
    }
    result.push(winner);
  }
  return result;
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
function updateMetadataSyncHint() { const target=$('master-metadata-sync-status');if(!target)return;target.textContent=state.metadataSyncAvailable===false?'Barcode 및 거래처 설정은 pharmacy_master와 동기화됩니다.':'Barcode·제약사·거래처 설정은 pharmacy_master와 동기화됩니다.'; }
function markMetadataTableUnavailable(error) { const missing=error?.code==='PGRST205'||Number(error?.status)===404||/could not find the table ['"]?public\.pharmacy_master_metadata|pharmacy_master_metadata.+(?:schema cache|404|not found)/i.test(String(error?.message||error||''));if(missing){state.metadataSyncAvailable=false;updateMetadataSyncHint();}return missing; }
function cacheOrders() {
  state.orders=state.orders.filter(order=>!currentOrderTombstones().has(order.id));
  for(const order of state.orders){order.workDate=order.workDate||todayLocal();order.sourceDevice=order.sourceDevice||getDeviceId();}
  clearTimeout(orderCacheSaveTimer);orderCacheSaveTimer=setTimeout(()=>localStorage.setItem(`${ORDER_CACHE_PREFIX}${state.syncConfig.roomKey}`,JSON.stringify(state.orders)),500);
}
function currentOrderTombstones() {
  for(const id of loadOrderTombstones(state.syncConfig.roomKey))state.orderTombstones.add(id);
  return state.orderTombstones;
}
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
  state.orders=state.orders.filter(order=>!state.orderTombstones.has(order.id));cacheOrders();refreshOrders();
}
function persistPendingOrderDeletes(removedIds=[]) {
  const key=`${ORDER_DELETE_PENDING_PREFIX}${state.syncConfig.roomKey}`,merged=loadPendingOrderDeletes(state.syncConfig.roomKey);
  for(const id of state.syncPendingDeletes)merged.add(id);
  for(const id of removedIds){merged.delete(id);state.syncPendingDeletes.delete(id);}
  state.syncPendingDeletes=new Set(merged);localStorage.setItem(key,JSON.stringify([...merged]));
}
function orderToRow(order) {
  const baseStatus=order.cartedAt?`장바구니 담기 완료 · ${order.cartedAt} · ${order.cartedSupplier||order.supplier||''}`:order.extensionMessage&&!order.cartedAt?`${order.status||'검토 필요'} · ${order.extensionMessage}`:order.status||'검토 필요';
  const barcodeSuffix=order.scannedBarcode?` · [SCAN:${String(order.scannedBarcode).replace(/\D/g,'')}]`:'';
  const manualSupplierSuffix=order.supplierManuallySelected?' · [SUPPLIER:MANUAL]':'';
  const arrivalSuffix=order.arrivalBatchId&&Number.isInteger(Number(order.arrivalBatchIndex))?` · [ENTRY:${order.arrivalBatchId}:${Number(order.arrivalBatchIndex)}]`:'';
  const lastAddedAt=Number(order.lastAddedAt)||Date.parse(order.lastAddedAt||order.createdAt||order.updatedAt||'')||Date.now(),addedSuffix=` · [ADDED:${lastAddedAt}]`;
  const attemptedSuppliers=normalizeAttemptedSuppliers(order.attemptedSuppliers),attemptedSupplierSuffix=attemptedSuppliers.length?` · [TRIED:${attemptedSuppliers.join('|')}]`:'';
  return {id:order.id,room_key:state.syncConfig.roomKey,work_date:order.workDate||todayLocal(),drug_name:order.name,unit:order.pack||'',qty:Number(order.quantity)||1,order_mode:order.lowestPriceCompare?'lowest_price':(order.orderType||'unclassified'),wholesaler:order.supplier||'',approved:order.status==='확정',status:`${baseStatus}${barcodeSuffix}${manualSupplierSuffix}${arrivalSuffix}${addedSuffix}${attemptedSupplierSuffix}`,source_device:order.sourceDevice||getDeviceId(),updated_at:order.updatedAt||new Date().toISOString()};
}
function masterToRow(product) {
  return {id:product.id,room_key:state.syncConfig.roomKey,drug_name:product.name,order_mode:product.lowestPriceCompare?'lowest_price':(product.orderType||'unclassified'),allowed_units:product.packs||[],wholesaler:product.supplier||'',insurance_code:product.code||'',updated_at:product.updatedAt||new Date().toISOString()};
}
function remoteMaster(row) {
  const current=buildMasterIndex().byId.get(row.id);
  const product=normalizeProduct({id:row.id,code:row.insurance_code,name:row.drug_name,manufacturer:current?.manufacturer||'',aliases:current?.aliases||[],barcodes:current?.barcodes||[],packs:row.allowed_units||[],orderType:row.order_mode,supplier:row.wholesaler,lowestPriceCompare:row.order_mode==='lowest_price',supplierSource:current?.supplierSource||'',supplierRuleKeyword:current?.supplierRuleKeyword||'',fixedSupplier:current?.fixedSupplier||false,updatedAt:row.updated_at});
  restoreProductManufacturer(product,true);return product;
}
function remoteOrder(row,orderById=new Map(state.orders.map(order=>[order.id,order])),productById=buildMasterIndex().byId) {
  const current=orderById.get(row.id);
  const currentIsNewer=!!current&&(Date.parse(current.updatedAt||0)||0)>(Date.parse(row.updated_at||0)||0);
  const match=resolveProductMatch({name:row.drug_name}),product=current?.productId?productById.get(current.productId):match.product;
  const approved=row.approved===true||row.approved==='true';
  const type=['auto','manual','unclassified','lowest_price'].includes(row.order_mode)?row.order_mode:'unclassified';
  const rawStatus=String(row.status||'검토 필요'),scanMarker=rawStatus.match(/ · \[SCAN:(\d{6,20})\]/),entryMarker=rawStatus.match(/ · \[ENTRY:([A-Za-z0-9-]{1,64}):(\d+)\]/),addedMarker=rawStatus.match(/ · \[ADDED:(\d{10,16})\]/),triedMarker=rawStatus.match(/ · \[TRIED:([^\]]+)\]/),attemptedSuppliers=triedMarker?normalizeAttemptedSuppliers(triedMarker[1].split('|')):normalizeAttemptedSuppliers(current?.attemptedSuppliers),supplierManuallySelected=rawStatus.includes(' · [SUPPLIER:MANUAL]')||!!current?.supplierManuallySelected,storedStatus=rawStatus.replace(/ · \[SCAN:\d{6,20}\]/,'').replace(/ · \[ENTRY:[A-Za-z0-9-]{1,64}:\d+\]/,'').replace(/ · \[ADDED:\d{10,16}\]/,'').replace(/ · \[TRIED:[^\]]+\]/,'').replace(' · [SUPPLIER:MANUAL]',''),carted=storedStatus.match(/^장바구니 담기 완료 · (\d{4}-\d{2}-\d{2}) · (.*)$/),failure=storedStatus.match(/^(확정|검토 필요|거래처 확인 필요|전 도매처 품절) · (.*)$/),status=failure?.[1]||storedStatus;return {id:row.id,productId:product?.id||'',code:current?.code||product?.code||'',name:row.drug_name,pack:row.unit||'',quantity:Number(row.qty)||1,supplier:row.wholesaler||'',customSupplier:'',customSupplierActive:false,supplierManuallySelected,customPack:row.unit||'',customPackActive:false,orderType:type,lowestPriceCompare:row.order_mode==='lowest_price'||!!current?.lowestPriceCompare,status:approved?'확정':status,extensionMessage:failure?.[2]||current?.extensionMessage||'',attemptedSuppliers,matchNeedsReview:current?.matchNeedsReview??match.matchNeedsReview,matchSuggestions:current?.matchSuggestions||match.candidates.map(candidate=>candidate.product.id),cartedAt:carted?.[1]||(currentIsNewer?current?.cartedAt:''),cartedSupplier:carted?.[2]||(currentIsNewer?current?.cartedSupplier:''),compareStatus:current?.compareStatus||'',scannedBarcode:current?.scannedBarcode||scanMarker?.[1]||'',arrivalBatchId:entryMarker?.[1]||(currentIsNewer?current?.arrivalBatchId||'':''),arrivalBatchIndex:entryMarker?Number(entryMarker[2]):(currentIsNewer?current?.arrivalBatchIndex:undefined),lastAddedAt:Number(addedMarker?.[1])||Number(current?.lastAddedAt)||Date.parse(current?.createdAt||current?.updatedAt||row.updated_at||'')||Date.now(),workDate:row.work_date,sourceDevice:row.source_device||'',updatedAt:row.updated_at};
}
function mergeMasterRows(rows) {
  const byId=new Map(state.master.map(p=>[p.id,p]));
  for(const row of rows){if(!row?.id||!row.drug_name||isSupplierSettingsRow(row))continue;byId.set(row.id,remoteMaster(row));}
  const before=[...byId.values()],deduped=deduplicateMasterProducts(before),keepIds=new Set(deduped.map(p=>p.id));
  state.master=deduped;collectProductManufacturers(state.master);applySupplierRulesToMaster({notify:false});storeMasterCache();renderMaster();updateCounts();refreshOrders();
  deleteSupabaseMasterIds(before.filter(product=>!keepIds.has(product.id)).map(product=>product.id));
}
function replaceMasterRows(rows,localChangesAfter=Date.now()) {
  const rawRows=(rows||[]).filter(row=>row?.id&&row.drug_name&&!isSupplierSettingsRow(row)),remoteRows=rawRows.map(remoteMaster);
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
  state.master=deduped;collectProductManufacturers(state.master);applySupplierRulesToMaster({notify:false});storeMasterCache();renderMaster();updateCounts();refreshOrders();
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
  const tombstones=currentOrderTombstones(),byId=new Map(state.orders.filter(order=>!tombstones.has(order.id)).map(o=>[o.id,o])),orderById=new Map(byId),productById=buildMasterIndex().byId,existingIds=new Set(byId.keys()),additions=[],repositioned=[];
  for(const row of rows){if(!row?.id||tombstones.has(row.id)||!row.drug_name||!isTodayOrderDate(row.work_date))continue;const remote=remoteOrder(row,orderById,productById);const local=byId.get(row.id),chosen=local&&Date.parse(local.updatedAt||0)>Date.parse(remote.updatedAt||0)?local:remote;byId.set(row.id,chosen);if(!existingIds.has(row.id)){existingIds.add(row.id);additions.push(chosen);}else if(local&&((Number(chosen.lastAddedAt)||0)>(Number(local.lastAddedAt)||0)||chosen.arrivalBatchId&&chosen.arrivalBatchId!==local.arrivalBatchId))repositioned.push(chosen);}
  const promoted=new Map([...additions,...repositioned].map(order=>[order.id,order])),promotedIds=new Set(promoted.keys()),orderedPromoted=[...promoted.values()].sort(compareIncomingOrderPlacement);state.orders=[...orderedPromoted,...[...byId.values()].filter(order=>!promotedIds.has(order.id))].filter(o=>isTodayOrderDate(o.workDate));applySupplierRulesToOrders();cacheOrders();refreshOrders();
}
function replaceOrderRows(rows,localChangesAfter=Date.now()) {
  const tombstones=currentOrderTombstones(),byId=new Map(),previousById=new Map(state.orders.map(order=>[order.id,order])),productById=buildMasterIndex().byId,existingIds=[...previousById.keys()];
  for(const row of rows||[]){if(!row?.id||tombstones.has(row.id)||!row.drug_name||!isTodayOrderDate(row.work_date))continue;byId.set(row.id,remoteOrder(row,previousById,productById));}
  for(const order of state.orders){if(tombstones.has(order.id)||!isTodayOrderDate(order.workDate)||!state.syncPendingOrders.has(order.id)||Date.parse(order.updatedAt||0)<localChangesAfter)continue;byId.set(order.id,order);}
  const known=existingIds.filter(id=>byId.has(id)),knownSet=new Set(known),newOrders=[...byId.values()].filter(order=>!knownSet.has(order.id)),repositioned=known.map(id=>({order:byId.get(id),previous:previousById.get(id)})).filter(({order,previous})=>order&&previous&&((Number(order.lastAddedAt)||0)>(Number(previous.lastAddedAt)||0)||order.arrivalBatchId&&order.arrivalBatchId!==previous.arrivalBatchId)).map(({order})=>order),promoted=new Map([...newOrders,...repositioned].map(order=>[order.id,order])),promotedIds=new Set(promoted.keys());
  state.orders=[...[...promoted.values()].sort(compareIncomingOrderPlacement),...known.map(id=>byId.get(id)).filter(order=>!promotedIds.has(order.id))];applySupplierRulesToOrders();cacheOrders();cleanupPreviousCompletedOnce();refreshOrders();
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
  if(state.syncClient){const channels=state.syncClient.getChannels?.()||[],oldRoom=state.syncChannelRoom;for(const channel of channels)if(channel===state.syncChannel||oldRoom&&realtimeChannelName(channel)===`pharmacy-room-${oldRoom}`)await state.syncClient.removeChannel(channel);state.syncChannel=null;state.syncChannelRoom='';state.syncChannelHasMetadata=null;}
  const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2');
  state.syncClient=createClient(config.url,config.anonKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},realtime:{params:{eventsPerSecond:10}}});
  if(syncClientSignature!==signature)state.metadataSyncAvailable=null;syncClientSignature=signature;return state.syncClient;
}
function realtimeChannelName(channel) { return String(channel?.topic||'').replace(/^realtime:/,''); }
function channelIsJoinedOrJoining(channel) { return ['joined','joining'].includes(String(channel?.state||'').toLowerCase()); }
async function removeRoomChannels(client,roomKey) {
  if(!client)return;
  const name=`pharmacy-room-${roomKey}`,channels=new Set(client.getChannels?.()||[]);if(state.syncChannel&&state.syncChannelRoom===roomKey)channels.add(state.syncChannel);
  for(const channel of channels)if(channel===state.syncChannel&&state.syncChannelRoom===roomKey||realtimeChannelName(channel)===name)await client.removeChannel(channel);
  if(state.syncChannelRoom===roomKey){state.syncChannel=null;state.syncChannelRoom='';state.syncChannelHasMetadata=null;}
}
async function ensureRealtimeChannel(client,roomKey) {
  const name=`pharmacy-room-${roomKey}`,channels=client.getChannels?.()||[],matching=channels.filter(channel=>realtimeChannelName(channel)===name),wantsMetadata=state.metadataSyncAvailable===true;
  const referenced=state.syncChannel&&state.syncChannelRoom===roomKey?state.syncChannel:null;
  const reusable=(referenced&&channelIsJoinedOrJoining(referenced)&&state.syncChannelHasMetadata===wantsMetadata?referenced:matching.find(channel=>channelIsJoinedOrJoining(channel)&&channel!==referenced));
  if(reusable){for(const channel of matching)if(channel!==reusable)await client.removeChannel(channel);state.syncChannel=reusable;state.syncChannelRoom=roomKey;state.syncChannelHasMetadata=wantsMetadata;return reusable;}
  for(const channel of matching)await client.removeChannel(channel);
  if(referenced&&!matching.includes(referenced))await client.removeChannel(referenced);
  if(state.syncChannel===referenced){state.syncChannel=null;state.syncChannelRoom='';state.syncChannelHasMetadata=null;}
  let channel=client.channel(name)
    .on('postgres_changes',{event:'*',schema:'public',table:'pharmacy_master',filter:`room_key=eq.${roomKey}`},applyMasterEvent)
    .on('postgres_changes',{event:'*',schema:'public',table:'pharmacy_orders',filter:`room_key=eq.${roomKey}`},applyOrderEvent);
  if(wantsMetadata)channel=channel.on('postgres_changes',{event:'*',schema:'public',table:'pharmacy_master_metadata',filter:`room_key=eq.${roomKey}`},applyMasterMetadataEvent);
  state.syncChannel=channel;state.syncChannelRoom=roomKey;state.syncChannelHasMetadata=wantsMetadata;
  channel.subscribe(status=>{
    if(status==='SUBSCRIBED'){syncStatus('연결됨',true);}
    else if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status)){if(state.syncChannel===channel){state.syncChannel=null;state.syncChannelRoom='';state.syncChannelHasMetadata=null;}syncStatus('Offline');}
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
async function syncMasterMetadata(ids) {
  if(!state.syncClient||!ids.length||state.metadataSyncAvailable===false)return;
  const rows=ids.map(id=>state.master.find(p=>p.id===id)).filter(Boolean).map(product=>({product_id:product.id,room_key:state.syncConfig.roomKey,manufacturer:product.manufacturer||'',aliases:product.aliases||[],barcodes:product.barcodes||[],supplier_source:product.supplierSource||'',supplier_rule_keyword:product.supplierRuleKeyword||'',fixed_supplier:!!product.fixedSupplier,updated_at:product.updatedAt||new Date().toISOString()}));
  if(!rows.length)return;
  const {error}=await state.syncClient.from('pharmacy_master_metadata').upsert(rows,{onConflict:'product_id'});
  if(error){markMetadataTableUnavailable(error);throw error;}
}
function isPendingImageMetadata(row) { return row?.supplier_source===PENDING_IMAGE_METADATA_MARKER; }
function pendingImageDataUrlToBlob(dataUrl) {
  const match=String(dataUrl||'').match(/^data:(image\/[\w.+-]+);base64,([\s\S]+)$/);if(!match)throw Error('동기화 Image 형식이 올바르지 않습니다.');
  const binary=atob(match[2]),bytes=new Uint8Array(binary.length);for(let index=0;index<binary.length;index++)bytes[index]=binary.charCodeAt(index);return new Blob([bytes],{type:match[1]});
}
async function applyPendingImageMetadata(row) {
  if(!isPendingImageMetadata(row)||row.room_key!==state.syncConfig.roomKey)return false;
  try{
    const image=JSON.parse(row.manufacturer||'{}'),id=String(row.product_id||'');if(!id||!image.dataUrl)return false;
    const blob=pendingImageDataUrlToBlob(image.dataUrl),existing=state.pages.find(page=>page.syncId===id);
    if(existing){URL.revokeObjectURL(existing.url);existing.blob=blob;existing.url=URL.createObjectURL(blob);existing.name=String(image.name||existing.name||'주문장 Image');existing.updatedAt=row.updated_at||'';}
    else state.pages.push({blob,name:String(image.name||'주문장 Image'),url:URL.createObjectURL(blob),syncId:id,sharedImage:true,updatedAt:row.updated_at||''});
    state.readyToAnalyze=true;updatePhotoQueue();refreshOrders();return true;
  }catch(error){console.warn('PC 대기 Image를 열지 못했습니다.',error);return false;}
}
function removePendingImageById(id) {
  if(!id)return;
  const removed=state.pages.filter(page=>page.syncId===String(id));if(!removed.length)return;
  removed.forEach(page=>URL.revokeObjectURL(page.url));state.pages=state.pages.filter(page=>page.syncId!==String(id));
  state.readyToAnalyze=state.pages.length>0;updatePhotoQueue();refreshOrders();
}
async function compressedPendingImage(page) {
  const image=await new Promise((resolve,reject)=>{const element=new Image();element.onload=()=>resolve(element);element.onerror=()=>reject(Error('대기 중인 Image를 열지 못했습니다.'));element.src=page.url;});
  const scale=Math.min(1,1600/Math.max(image.naturalWidth,image.naturalHeight)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
  const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(Error('Image 압축에 실패했습니다.')),'image/jpeg',.85));return blobDataUrl(blob);
}
async function uploadPendingImages(pages) {
  const client=await ensureSyncClient(state.syncConfig);if(state.metadataSyncAvailable===false)throw Error('PC Image 동기화에는 pharmacy_master_metadata Table이 필요합니다.');
  const staged=pages.map(page=>({page,productId:page.syncId||crypto.randomUUID(),wasSynced:!!page.syncId}));staged.forEach(item=>{item.page.syncId=item.productId;});
  try{
    const rows=await Promise.all(staged.map(async({page,productId})=>{
      const dataUrl=await compressedPendingImage(page);
      return {product_id:productId,room_key:state.syncConfig.roomKey,manufacturer:JSON.stringify({name:page.name||'주문장 Image',dataUrl}),aliases:[],barcodes:[],supplier_source:PENDING_IMAGE_METADATA_MARKER,supplier_rule_keyword:'',fixed_supplier:false,updated_at:new Date().toISOString()};
    }));
    const {error}=await client.from('pharmacy_master_metadata').upsert(rows,{onConflict:'product_id'});if(error){markMetadataTableUnavailable(error);throw error;}
    staged.forEach((item,index)=>{item.page.blob=pendingImageDataUrlToBlob(JSON.parse(rows[index].manufacturer).dataUrl);item.page.updatedAt=rows[index].updated_at;});
  }catch(error){staged.filter(item=>!item.wasSynced).forEach(item=>{delete item.page.syncId;});throw error;}
}
async function deleteSyncedPendingImages(ids) {
  const unique=[...new Set(ids.map(String).filter(Boolean))];if(!unique.length)return;
  if(state.metadataSyncAvailable===false)throw Error('pharmacy_master_metadata Table을 사용할 수 없어 PC 대기 Image 동기화가 꺼져 있습니다.');
  if(!state.syncConfig.anonKey)throw Error('Supabase 연결 후 PC 대기 Image를 삭제할 수 있습니다.');
  const client=await ensureSyncClient(state.syncConfig),{error}=await client.from('pharmacy_master_metadata').delete().in('product_id',unique).eq('room_key',state.syncConfig.roomKey).eq('supplier_source',PENDING_IMAGE_METADATA_MARKER);if(error){markMetadataTableUnavailable(error);throw error;}
  unique.forEach(removePendingImageById);
}
async function clearPendingImageQueue() {
  const syncedIds=state.pages.map(page=>page.syncId).filter(Boolean);
  await deleteSyncedPendingImages(syncedIds);
  state.pages.forEach(page=>URL.revokeObjectURL(page.url));state.pages=[];state.image=null;state.readyToAnalyze=false;state.imageUrl='';$('album-input').value='';updatePhotoQueue();refreshOrders();
}
async function loadMasterMetadata() {
  if(!state.syncClient||state.metadataSyncAvailable===false)return;
  let data;
  try{data=await fetchAllSupabaseRows((from,to)=>state.syncClient.from('pharmacy_master_metadata').select('*').eq('room_key',state.syncConfig.roomKey).order('product_id',{ascending:true}).range(from,to));}
  catch(error){markMetadataTableUnavailable(error);throw error;}state.metadataSyncAvailable=true;
  updateMetadataSyncHint();
  let changed=false;const imageRows=data.filter(isPendingImageMetadata),imageIds=new Set(imageRows.map(row=>String(row.product_id)));
  for(const page of [...state.pages])if(page.syncId&&!imageIds.has(page.syncId))removePendingImageById(page.syncId);
  for(const row of imageRows)await applyPendingImageMetadata(row);
  for(const row of data){if(isPendingImageMetadata(row))continue;const product=state.master.find(item=>item.id===row.product_id);if(!product)continue;product.manufacturer=manufacturerFromSettings(product)||String(row.manufacturer||'');product.aliases=list(row.aliases);product.barcodes=list(row.barcodes);product.supplierSource=String(row.supplier_source||product.supplierSource||'');product.supplierRuleKeyword=String(row.supplier_rule_keyword||'');product.fixedSupplier=!!row.fixed_supplier;ensureSupplierRuleFromProduct(product);changed=true;}
  if(changed){collectProductManufacturers(state.master);storeMasterCache();renderMaster();}
}
function applyMasterMetadataEvent(payload) {
  if(payload.eventType==='DELETE'){removePendingImageById(payload.old?.product_id);return;}
  const row=payload.new;if(!row||row.room_key!==state.syncConfig.roomKey)return;if(isPendingImageMetadata(row)){void applyPendingImageMetadata(row);return;}const product=state.master.find(item=>item.id===row.product_id);if(!product)return;
  if(state.composing||Date.now()<state.compositionQuietUntil){state.deferredRemoteEvents.push({kind:'metadata',payload});scheduleUiFlush(500);return;}
  product.manufacturer=manufacturerFromSettings(product)||String(row.manufacturer||'');product.aliases=list(row.aliases);product.barcodes=list(row.barcodes);product.supplierSource=String(row.supplier_source||'');product.supplierRuleKeyword=String(row.supplier_rule_keyword||'');product.fixedSupplier=!!row.fixed_supplier;ensureSupplierRuleFromProduct(product);collectProductManufacturers([product]);storeMasterCache();renderMaster();renderSupplierRules();refreshOrders();
}
async function syncOrderRows(ids) {
  if(!state.syncClient||!ids.length)return;
  const tombstones=currentOrderTombstones(),rows=ids.filter(id=>!tombstones.has(id)).map(id=>state.orders.find(o=>o.id===id)).filter(Boolean).map(orderToRow);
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
    await syncOrderRows(upserts);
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
  state.syncMasterQueue=state.syncMasterQueue.then(async()=>{await syncMasterRows(pending);await syncMasterMetadata(pending);}).catch(error=>{console.warn('Supabase 약품 동기화 실패',error.message);});
  return state.syncMasterQueue;
}
function saveOrders(ids=[],deletedIds=[]) {
  const now=new Date().toISOString();
  const orderById=new Map(state.orders.map(order=>[order.id,order]));for(const id of ids){const order=orderById.get(id);if(order){order.updatedAt=now;order.workDate=order.workDate||todayLocal();order.sourceDevice=order.sourceDevice||getDeviceId();}}
  if(deletedIds.length)markOrdersDeleted(deletedIds);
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
  const target=$('quick-order-product-results'),supplierSelect=$('quick-order-supplier');$('quick-order-lowest-price-compare').checked=!!product.lowestPriceCompare;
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
  if(packs.length===1){target.innerHTML='';target.hidden=true;if(!$('quick-order-pack').value)$('quick-order-pack').value=packs[0];return;}
  if(packs.length<2){target.innerHTML='';target.hidden=true;return;}
  target.hidden=false;
  target.innerHTML=packs.map(pack=>`<button type="button" class="quick-pack-option" data-quick-pack="${escapeHtml(pack)}">${escapeHtml(pack)}</button>`).join('');
  target.querySelectorAll('[data-quick-pack]').forEach(button=>button.onclick=()=>{$('quick-order-pack').value=button.dataset.quickPack;target.querySelectorAll('.quick-pack-option').forEach(option=>option.classList.toggle('selected',option===button));target.hidden=true;});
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
  $('quick-order-name').dataset.productId='';$('quick-order-product-results').innerHTML='';$('quick-order-product-results').hidden=true;$('quick-order-pack-options').innerHTML='';$('quick-order-quantity').value='1';$('quick-order-supplier').dataset.manuallySelected='false';renderQuickOrderSupplierOptions();
}
function addQuickOrder(event) {
  event.preventDefault();
  const name=$('quick-order-name').value.trim();
  const code=$('quick-order-code').value.trim();
  let pack=$('quick-order-pack').value.trim();
  const quantity=Number($('quick-order-quantity').value);
  const supplierChoice=$('quick-order-supplier').value;
  const supplier=(supplierChoice==='__new__'?$('quick-order-new-supplier').value:supplierChoice).trim();
  const product=state.master.find(item=>item.id===$('quick-order-name').dataset.productId)||resolveProductMatch({code,name}).product;
  const match=product?null:resolveProductMatch({code,name});
  pack=masterAwarePack(pack,product);
  if(!name||!pack||!Number.isInteger(quantity)||quantity<1||quantity>999){toast('약품명, 규격과 1~999 사이의 정수 수량을 확인해주세요.');return;}
  const manualSupplier=$('quick-order-supplier').dataset.manuallySelected==='true';
  const rule=supplierRuleFor(product||name),resolvedSupplier=defaultOrderSupplier(product||name,manualSupplier?supplier:'');
  const knownSupplier=state.master.some(item=>item.supplier===resolvedSupplier)||ORDER_SUPPLIERS.includes(resolvedSupplier);
  const selectedCompare=!!product?.lowestPriceCompare||$('quick-order-lowest-price-compare')?.checked;
  const order={id:crypto.randomUUID(),productId:product?.id||'',code:code||product?.code||'',name:product?.name||name,pack,quantity,supplier:resolvedSupplier||(selectedCompare?enabledSupplierPriority()[0]:''),customSupplier:resolvedSupplier,customSupplierActive:!!resolvedSupplier&&!knownSupplier,supplierManuallySelected:manualSupplier,customPack:pack,customPackActive:!product?.packs.includes(pack),orderType:product?.orderType||'unclassified',lowestPriceCompare:selectedCompare,fixedSupplier:!!(rule?.fixed&&resolvedSupplier===rule.supplier),attemptedSuppliers:[],matchNeedsReview:!!match?.matchNeedsReview,matchSuggestions:(match?.candidates||[]).map(candidate=>candidate.product.id),status:'검토 필요',compareStatus:'',lastAddedAt:Date.now(),workDate:todayLocal(),sourceDevice:getDeviceId(),updatedAt:new Date().toISOString()};
  if(orderCanEnterCart(order)){order.status='확정';const saved=rememberCartOrderInMaster(order);saveMaster([saved.id]);}
  queueIncomingOrders([order]);refreshOrders();$('quick-order-dialog').close();resetQuickOrderDialog();toast('주문 목록에 품목을 추가했습니다.');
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
  if(payload.new?.room_key===state.syncConfig.roomKey&&isTodayOrderDate(payload.new?.work_date)&&!currentOrderTombstones().has(payload.new?.id))mergeOrderRows([payload.new]);
}
async function performSyncNow() {
  while(state.composing||Date.now()<state.compositionQuietUntil)await new Promise(resolve=>setTimeout(resolve,100));
  const config=state.syncConfig;
  if(!config.url||!config.anonKey||!config.roomKey){if(state.syncClient&&state.syncChannelRoom)await removeRoomChannels(state.syncClient,state.syncChannelRoom);state.syncChannel=null;state.syncChannelRoom='';state.syncChannelHasMetadata=null;state.syncClient=null;syncClientSignature='';syncStatus('Offline · URL, Key, 동기화 Code를 입력하세요.');return false;}
  if(!/^[a-zA-Z0-9_-]{1,64}$/.test(config.roomKey)){syncStatus('Offline · 동기화 Code는 영문·숫자·-_만 사용할 수 있습니다.');return false;}
  state.masterSnapshotReady=false;
  if(!state.syncReady)syncStatus('연결 중…');
  try{
    const client=await ensureSyncClient(config);
    await flushPendingOrderSync();
    if(state.syncChannelRoom&&state.syncChannelRoom!==config.roomKey)await removeRoomChannels(client,state.syncChannelRoom);
    const localChangesAfter=Date.now(),orderGeneration=state.orderSnapshotGeneration,today=todayLocal(),monthStart=`${today.slice(0,7)}-01`,monthKey=`${config.roomKey}:${today.slice(0,7)}`;
    const monthOrdersRequest=state.monthOrdersKey===monthKey?Promise.resolve(null):today===monthStart?Promise.resolve([]):fetchAllSupabaseRows((from,to)=>client.from('pharmacy_orders').select('*').eq('room_key',config.roomKey).gte('work_date',monthStart).lt('work_date',today).order('work_date',{ascending:true}).range(from,to));
    const [masters,orders,monthOrders]=await Promise.all([
      fetchAllSupabaseRows((from,to)=>client.from('pharmacy_master').select('*').eq('room_key',config.roomKey).order('id',{ascending:true}).range(from,to)),
      client.from('pharmacy_orders').select('*').eq('room_key',config.roomKey).eq('work_date',today),
      monthOrdersRequest
    ]);
    if(orders.error)throw orders.error;
    await reconcileSupplierSettingsRow(masters.find(isSupplierSettingsRow)||null);
    if(state.composing||Date.now()<state.compositionQuietUntil){
      state.deferredRemoteEvents.push({kind:'masterRows',rows:masters,localChangesAfter},{kind:'orderRows',rows:orders.data||[],localChangesAfter,generation:orderGeneration});
      scheduleUiFlush(500);
    }else{
      replaceMasterRows(masters,localChangesAfter);if(orderGeneration===state.orderSnapshotGeneration)replaceOrderRows(orders.data||[],localChangesAfter);
      if(monthOrders!==null){const orderById=new Map(state.orders.map(order=>[order.id,order])),productById=buildMasterIndex().byId;state.monthOrders=(monthOrders||[]).map(row=>remoteOrder(row,orderById,productById));state.monthOrdersKey=monthKey;}
      refreshOrders();
      const metadataWasAvailable=state.metadataSyncAvailable;
      try{await loadMasterMetadata();}catch(error){updateMetadataSyncHint();console.warn('Supabase 약어/Barcode Metadata를 읽을 수 없습니다. pharmacy_master_metadata Table 설정을 확인하세요.',error.message);}
      if(metadataWasAvailable!==state.metadataSyncAvailable&&state.syncChannel){await client.removeChannel(state.syncChannel);state.syncChannel=null;state.syncChannelRoom='';state.syncChannelHasMetadata=null;}
      clearTimeout(state.syncMasterTimer);await flushPendingMasterSync();
      try{await syncMasterMetadata(state.master.map(p=>p.id));}catch(error){console.warn('Supabase 약어/Barcode Metadata를 쓸 수 없습니다. pharmacy_master_metadata Table 설정을 확인하세요.',error.message);}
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
  if(roomChanged){state.master=loadMasterForRoom(config.roomKey);state.orders=loadCachedOrders(config.roomKey).filter(order=>!state.orderTombstones.has(order.id));renderMaster();refreshOrders();updateCounts();}
  return syncNow();
}
function initializeSync() {
  $('supabase-url').value=state.syncConfig.url;$('supabase-key').value=state.syncConfig.anonKey;$('supabase-room').value=state.syncConfig.roomKey;
  if(state.syncConfig.anonKey)syncNow().then(ok=>{if(!ok){cleanupPreviousCompletedOnce();refreshOrders();}});else{cleanupPreviousCompletedOnce();refreshOrders();syncStatus('Offline · Supabase Key를 입력하세요.');}
}
function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function toast(message) { const el = $('toast'); el.textContent = message; el.classList.add('show'); clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove('show'), 2800); }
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
  const code=canonical(item.code),names=medicineNameKeys(item.name),hasCode=!!code;
  const productNames=product=>[product.name,...(product.aliases||[])];
  const index=buildMasterIndex(),byCode=code?index.byCode.get(code):null;
  if(byCode){if(!names.length||medicineNamesStartCompatible(item.name,productNames(byCode)))return{product:byCode,candidates:[],matchNeedsReview:false,source:'code'};return{product:null,candidates:[],matchNeedsReview:true,source:'code-name-mismatch'};}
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
function masterAwarePack(value,product) {
  const pack=String(value||'').trim(),packs=product?.packs||[];
  const uncertain=!pack||/^(?:1|미확인|미등록|미정|unknown|n\/?a)$/i.test(canonical(pack));
  return packs.length===1&&uncertain?packs[0]:pack;
}
function typeLabel(type) { return ORDER_TYPES[type] || ORDER_TYPES.unclassified; }
function updateCounts() { $('master-count').textContent = state.master.length; }
function visibleOrders() { return state.orders.filter(order=>isTodayOrderDate(order.workDate)); }
function completedBeforeTwoPm(order,now=Date.now()) { if(!order?.cartedAt)return false;const cutoff=new Date(now);cutoff.setHours(14,0,0,0);if(now<cutoff.getTime())return false;const completedAt=Date.parse(order.updatedAt||'');return Number.isFinite(completedAt)&&completedAt<cutoff.getTime(); }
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
  if(productOrName&&typeof productOrName==='object')restoreProductManufacturer(productOrName,true);
  const text=canonical(typeof productOrName==='string'?productOrName:[productOrName?.name,productOrName?.manufacturer,productOrName?.code].filter(Boolean).join(' '));
  return findCompiledSupplierRule(text);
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
function ensureSupplierRuleFromProduct(product) { if(product?.supplierSource!=='rule'||!product.supplierRuleKeyword||!product.supplier)return;const exists=state.supplierRules.some(rule=>canonical(rule.keyword)===canonical(product.supplierRuleKeyword));if(!exists){state.supplierRules.push({keyword:product.supplierRuleKeyword,supplier:normalizeOrderSupplier(product.supplier),fixed:!!product.fixedSupplier});saveSupplierRules();} }
function assignedSupplier(productOrName,explicit='') {
  if(explicit)return normalizeOrderSupplier(explicit);
  const rule=supplierRuleFor(productOrName);
  return normalizeOrderSupplier(rule?.supplier||productOrName?.supplier||'신덕');
}
function defaultOrderSupplier(productOrName,explicit='') {
  if(explicit)return normalizeOrderSupplier(explicit);
  const rule=supplierRuleFor(productOrName);
  return normalizeOrderSupplier(rule?.supplier||'신덕');
}
function isSupplierFixed(productOrName) { const rule=supplierRuleFor(productOrName);return !!(rule?.fixed&&(!productOrName?.supplier||normalizeOrderSupplier(productOrName.supplier)===rule.supplier)); }
function orderCanEnterCart(order) { return !!(!order.matchNeedsReview&&String(order.pack||'').trim()&&(order.lowestPriceCompare||ORDER_SUPPLIERS.includes(normalizeOrderSupplier(order.supplier)))&&Number.isInteger(Number(order.quantity))&&Number(order.quantity)>0); }
function orderNeedsLowestPriceCompare(order) { const digits=String(order.code||'').normalize('NFKC').replace(/\D/g,'').replace(/^0+(?=\d)/,'');return !!(order.lowestPriceCompare||!/^\d{6,}$/.test(digits)||!orderPrice(order)); }
function applySupplierRulesToOrders(orders=state.orders,matchedRules=null) {
  const changed=[],productsById=new Map(state.master.map(item=>[item.id,item])),fallbackRules=compiledSupplierRules();for(const order of orders||[]){if(order.supplierManuallySelected)continue;const product=productsById.get(order.productId)||findProduct(order),rule=product&&(matchedRules?matchedRules.get(product.id)||null:supplierRuleForCompiled(product,fallbackRules));if(!rule||normalizeOrderSupplier(order.supplier)===rule.supplier)continue;order.supplier=rule.supplier;order.fixedSupplier=!!rule.fixed;order.status=orderCanEnterCart(order)?'확정':'검토 필요';order.updatedAt=new Date().toISOString();changed.push(order.id);}
  if(changed.length)saveOrders(changed);return changed;
}
function supplierRuleForCompiled(product,rules,restore=true){if(restore)restoreProductManufacturer(product,true);const text=canonical([product?.name,product?.manufacturer,product?.code].filter(Boolean).join(' '));return findCompiledSupplierRule(text,rules);}
function readyCartOrders(orders=visibleOrders()) { return orders.filter(orderCanEnterCart); }
function reviewOrders(orders=visibleOrders()) { return orders.filter(order=>!orderCanEnterCart(order)); }
function ordersForSupplier(supplier,orders=readyCartOrders()) { return orders.filter(order=>normalizeOrderSupplier(order.supplier)===supplier); }
function displayOrderDate(order) { return order.workDate&&order.workDate!==todayLocal()?`<span class="order-date-badge">${escapeHtml(order.workDate.slice(5).replace('-','/'))}</span>`:''; }
function extensionFailureMarkup(order) {
  if(order.extensionMessage&&!order.cartedAt){
    const detail=String(order.extensionMessage),supplier=ORDER_SUPPLIERS.find(name=>detail.includes(name))||normalizeOrderSupplier(order.supplier),shortage=detail.match(/재고\s*부족\s*(\d+)\s*<\s*(\d+)/);
    const reason=shortage?`${supplier} 재고 부족 ${shortage[1]}<${shortage[2]}`:/검색.{0,30}0\s*건|0\s*건.{0,30}검색/i.test(detail)?`${supplier} 검색 0건`:/규격\s*불일치/.test(detail)?`${supplier} 규격 불일치`:detail.slice(0,400);
    return `<em class="retry-error" title="${escapeHtml(detail)}">${escapeHtml(reason)}</em>`;
  }
  if(order.status==='전 도매처 품절')return '<em class="retry-error">전 도매처 품절</em>';
  if(order.status==='거래처 확인 필요')return '<em class="retry-error">거래처 확인 필요</em>';
  return '';
}

function renderMaster(force=false) {
  const active=document.querySelector('.tab.active')?.dataset.view==='master'||$('master-list-dialog')?.open;if(!force&&!active){state.pendingMasterRender=true;return;}
  if(!force&&(state.composing||isEditingRenderedList('master'))){state.pendingMasterRender=true;scheduleUiFlush();return;}
  const query = $('master-search').value.toLocaleLowerCase('ko').trim();
  const entries = state.master.filter(p => [p.code,p.name,p.manufacturer,...p.barcodes,...p.packs,p.supplier,typeLabel(p.orderType),p.lowestPriceCompare?'최저가 비교':''].join(' ').toLocaleLowerCase('ko').includes(query)).sort((a,b)=>a.name.localeCompare(b.name,'ko',{sensitivity:'base'}));
  const pageSize=10,pageCount=Math.ceil(entries.length/pageSize);state.masterPage=Math.min(state.masterPage,Math.max(0,pageCount-1));
  const start=state.masterPage*pageSize,visibleEntries=entries.slice(start,start+pageSize);
  $('master-rows').innerHTML = visibleEntries.map(p => `<article class="master-item" data-id="${escapeHtml(p.id)}"><div class="master-item-title"><div><strong>${escapeHtml(p.name)}</strong><small>${escapeHtml(p.code || '보험 Code 미등록')}</small></div><div><button class="text-button edit-product" data-id="${escapeHtml(p.id)}">상세 수정</button></div></div><div class="master-item-meta"><div><span>기본 규격</span><p>${escapeHtml(p.packs.join(', ')||'미등록')}</p></div><div><span>주거래도매처</span><p>${escapeHtml(normalizeOrderSupplier(p.supplier)||'미등록')}</p></div><div><span>구분</span><p>${p.lowestPriceCompare?'일반약(최저가 비교)':escapeHtml(typeLabel(p.orderType))}</p></div></div></article>`).join('');
  $('master-dialog-count').textContent=entries.length;$('master-page-indicator').textContent=entries.length?`${start+1}–${Math.min(start+pageSize,entries.length)} / ${entries.length}`:'0개';
  document.querySelectorAll('#master-prev,[data-master-prev]').forEach(button=>button.disabled=state.masterPage<=0);
  document.querySelectorAll('#master-next,[data-master-next]').forEach(button=>button.disabled=state.masterPage>=pageCount-1);
  $('master-open').disabled=!entries.length;
  $('master-total').textContent=query?`${entries.length}개 검색 결과`:`${state.master.length}개 품목`;
  $('master-empty').classList.toggle('hidden', entries.length > 0);
  document.querySelectorAll('.edit-product').forEach(button => button.onclick = () => openProduct(button.dataset.id));
  $('master-empty').textContent = entries.length ? '' : state.master.length ? '검색 결과가 없습니다.' : '등록된 품목이 없습니다. 약품 CSV를 가져오거나 품목을 추가하세요.';
}

function renderSupplierRules() {
  const target=$('supplier-rules-list');if(!target)return;
  target.innerHTML=state.supplierRules.length?state.supplierRules.map((rule,index)=>`<div class="supplier-rule-row"><strong>${escapeHtml(rule.keyword)}</strong><span>→ ${escapeHtml(rule.supplier)}</span><button type="button" class="text-button" data-rule-edit="${index}">수정</button><button type="button" class="text-button danger-text" data-rule-delete="${index}">삭제</button></div>`).join(''):'<p class="list-empty">등록된 거래처 규칙이 없습니다.</p>';
  target.querySelectorAll('[data-rule-edit]').forEach(button=>button.onclick=()=>{const rule=state.supplierRules[Number(button.dataset.ruleEdit)];$('supplier-rule-keyword').value=rule.keyword;$('supplier-rule-vendor').value=rule.supplier;$('supplier-rule-save').dataset.editIndex=button.dataset.ruleEdit;$('supplier-rule-save').textContent='규칙 수정';$('supplier-rule-keyword').focus();});
  target.querySelectorAll('[data-rule-delete]').forEach(button=>button.onclick=()=>removeSupplierRules([Number(button.dataset.ruleDelete)]));
}
function renderSupplierRuleKeywordOptions(query='') {
  const target=$('supplier-rule-keyword-options');if(!target)return;
  const normalized=canonical(query),values=[...new Set(state.master.flatMap(product=>[product.name,product.manufacturer]).map(value=>String(value||'').trim()).filter(value=>value&&(!normalized||canonical(value).includes(normalized))))].slice(0,100);
  target.innerHTML=values.map(value=>`<option value="${escapeHtml(value)}"></option>`).join('');
}
function removeSupplierRules(indexes) {
  const removed=indexes.map(index=>state.supplierRules[index]).filter(Boolean);if(!removed.length)return;
  state.supplierRules=state.supplierRules.filter((_,index)=>!indexes.includes(index));
  const keywords=new Set(removed.map(rule=>canonical(rule.keyword))),changed=[];
  for(const product of state.master){if(product.supplierSource==='rule'&&keywords.has(canonical(product.supplierRuleKeyword))){product.supplier='';product.supplierSource='';product.supplierRuleKeyword='';product.fixedSupplier=false;changed.push(product.id);}}
  saveSupplierRules();if(changed.length)saveMaster(changed);
}
function clearSupplierRules() {
  if(!state.supplierRules.length)return toast('삭제할 거래처 규칙이 없습니다.');
  if(!confirm(`등록된 거래처 규칙 ${state.supplierRules.length}개를 모두 삭제할까요?`))return;
  removeSupplierRules(state.supplierRules.map((_,index)=>index));toast('거래처 규칙을 모두 삭제했습니다.');
}
function renderSupplierPriority() {
  const target=$('supplier-priority-list');if(!target)return;
  state.supplierPriority=normalizeSupplierPriority(state.supplierPriority);
  target.innerHTML=state.supplierPriority.map((supplier,index)=>`<div class="priority-row"><strong>${escapeHtml(supplier)}</strong><label class="priority-select-label"><span class="sr-only">${escapeHtml(supplier)} 순위</span><select class="priority-select" data-priority-supplier="${escapeHtml(supplier)}" aria-label="${escapeHtml(supplier)} 순위">${state.supplierPriority.map((_,rank)=>`<option value="${rank+1}" ${index===rank?'selected':''}>${rank+1}순위</option>`).join('')}</select></label></div>`).join('');
  target.querySelectorAll('[data-priority-supplier]').forEach(select=>select.onchange=()=>{const currentIndex=state.supplierPriority.indexOf(select.dataset.prioritySupplier),nextIndex=Number(select.value)-1;if(currentIndex<0||nextIndex<0||nextIndex>=state.supplierPriority.length||currentIndex===nextIndex)return;const [supplier]=state.supplierPriority.splice(currentIndex,1);state.supplierPriority.splice(nextIndex,0,supplier);saveSupplierPriority();});
}
function updateBarcodePackSelector(product,reset=true) {
  const field=$('barcode-pack-field'),select=$('barcode-pack-select');if(!field||!select)return;
  const packs=product?.packs||[];field.hidden=!packs.length;select.required=!!packs.length;
  const selected=reset?'':select.value;select.innerHTML='<option value="">규격 선택</option>'+packs.map(pack=>`<option value="${escapeHtml(pack)}">${escapeHtml(pack)}</option>`).join('');
  if(packs.includes(selected))select.value=selected;
  $('barcode-link-save').disabled=!product||(!!packs.length&&!select.value);
}
function renderBarcodeProductResults(query,selectedId='') {
  const target=$('barcode-product-results');if(!target)return;
  const text=canonical(query);if(!text){target.innerHTML='';return;}
  const matches=state.master.filter(product=>[product.name,product.code,...product.barcodes].some(value=>canonical(value).includes(text))).slice(0,20);
  target.innerHTML=matches.map(product=>`<button type="button" class="alias-product-option ${selectedId===product.id?'selected':''}" data-barcode-product="${escapeHtml(product.id)}"><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(product.code||'보험 Code 미등록')} · ${escapeHtml(assignedSupplier(product)||'도매처 미등록')} · ${escapeHtml(product.packs.join(', ')||'규격 미등록')}</small></button>`).join('')||'<p class="list-empty">검색 결과가 없습니다.</p>';
  target.querySelectorAll('[data-barcode-product]').forEach(button=>button.onclick=()=>{state.selectedBarcodeProductId=button.dataset.barcodeProduct;renderBarcodeProductResults($('barcode-product-search').value,state.selectedBarcodeProductId);updateBarcodePackSelector(state.master.find(item=>item.id===state.selectedBarcodeProductId),true);});
}
function saveSupplierRule() {
  const keyword=$('supplier-rule-keyword').value.trim(),supplier=$('supplier-rule-vendor').value;if(!keyword||!ORDER_SUPPLIERS.includes(supplier))return toast('keyword와 지정 도매처를 선택해주세요.');
  const index=Number($('supplier-rule-save').dataset.editIndex);const duplicate=state.supplierRules.findIndex((item,i)=>i!==index&&canonical(item.keyword)===canonical(keyword));if(duplicate>=0)return toast('같은 keyword 규칙이 이미 등록되어 있습니다.');const rule={keyword,supplier,fixed:false};let oldKeyword='';if(Number.isInteger(index)&&index>=0&&index<state.supplierRules.length){oldKeyword=state.supplierRules[index].keyword;state.supplierRules[index]=rule;}else state.supplierRules.push(rule);
  const changed=[];if(oldKeyword&&canonical(oldKeyword)!==canonical(keyword)){for(const product of state.master){if(product.supplierSource==='rule'&&canonical(product.supplierRuleKeyword)===canonical(oldKeyword)){product.supplier='';product.supplierSource='';product.supplierRuleKeyword='';product.fixedSupplier=false;changed.push(product.id);}}}
  delete $('supplier-rule-save').dataset.editIndex;$('supplier-rule-save').textContent='규칙 등록';$('supplier-rule-keyword').value='';$('supplier-rule-vendor').value='';saveSupplierRules();applySupplierRulesToMaster({notify:false});toast('거래처 규칙을 저장하고 일치 품목에 적용했습니다.');
}
function applySupplierRulesToMaster({notify=true}={}) {
  const changed=[],matchedRules=new Map(),rules=compiledSupplierRules(),manufacturerMap=state.productManufacturers||{};let needsManufacturerCollect=false;for(const product of state.master){restoreProductManufacturer(product,true);const manufacturer=String(product.manufacturer||'').trim();if(manufacturer&&productManufacturerKeys(product).some(key=>manufacturerMap[key]!==manufacturer))needsManufacturerCollect=true;const rule=supplierRuleForCompiled(product,rules,false);if(rule)matchedRules.set(product.id,rule);if(rule&&(product.supplier!==rule.supplier||product.supplierSource!=='rule'||product.fixedSupplier!==!!rule.fixed)){product.supplier=rule.supplier;product.supplierSource='rule';product.supplierRuleKeyword=rule.keyword;product.fixedSupplier=!!rule.fixed;changed.push(product.id);}}
  if(changed.length){saveMaster(changed,{deduplicate:false,collectManufacturers:needsManufacturerCollect});if(notify)toast(`${changed.length}개 품목에 거래처 규칙을 적용했습니다.`);}else if(notify)toast('적용할 약품이 없습니다.');
  applySupplierRulesToOrders(state.orders,matchedRules);
  return changed;
}

function renderOrders(force=false) {
  if(!force&&(state.composing||isEditingRenderedList('orders'))){state.pendingOrderRender=true;scheduleUiFlush();return;}
  const visible=visibleOrders();
  const review=reviewOrders(visible);const ready=readyCartOrders(visible);
  $('review-count').textContent=review.length;
  const reviewTabCount=$('review-tab-count');reviewTabCount.textContent=review.length;reviewTabCount.hidden=review.length===0;
  $('cart-order-count').textContent=ready.length;
  renderReviewOrders(review);
  renderVendorCartGroups(ready);
}

function updateBottomBar() {
  const visible=visibleOrders();
  const cartOrders=readyCartOrders(),ready=cartOrders.filter(order=>!order.cartedAt).length;
  const isMobile=state.deviceMode==='mobile';
  const showAnalyze = isMobile ? (visible.length === 0 || Boolean(state.readyToAnalyze)) : state.pages.length>0&&Boolean(state.readyToAnalyze);
  const analyzeButton=$('analyze-button'),cardAnalyzeButton=$('analyze-card-button');
  analyzeButton.classList.toggle('hidden', !isMobile||!showAnalyze);
  cardAnalyzeButton.classList.toggle('hidden', isMobile||!showAnalyze);
  const setDisabled=(element,disabled)=>{if(element.disabled!==disabled)element.disabled=disabled;};
  const hasApiKey=!!localStorage.getItem(API_KEY),analyzeStatus=$('analyze-status'),missingKeyMessage='설정에서 OpenAI API Key를 입력해주세요.';
  const analyzeDisabled=state.isAnalyzing||!(state.pages.length&&hasApiKey);
  setDisabled(analyzeButton,analyzeDisabled);setDisabled(cardAnalyzeButton,analyzeDisabled);
  if(state.pages.length&&!hasApiKey&&!state.isAnalyzing&&!analyzeStatus.textContent)analyzeStatus.textContent=missingKeyMessage;
  else if(hasApiKey&&analyzeStatus.textContent===missingKeyMessage)analyzeStatus.textContent='';
  const clearPrevious=$('clear-all-cart-orders'),hasPreviousCompleted=cartOrders.some(order=>completedBeforeTwoPm(order));setDisabled(clearPrevious,!hasPreviousCompleted);clearPrevious.title=hasPreviousCompleted?'오후 2시 이전에 장바구니 담기를 완료한 항목을 삭제합니다.':'오후 2시 이전 완료 항목이 없습니다.';
  const sendButton=$('send-cart-orders'),sendDisabled=ready===0;setDisabled(sendButton,sendDisabled);sendButton.title=ready===0?'담기 가능한 대기 품목이 없습니다.':state.extensionConnected?'전체 거래처 장바구니 담기를 시작합니다.':'클릭하면 확장프로그램 연결을 확인합니다.';sendButton.setAttribute('aria-label',sendButton.title);
  document.querySelectorAll('[data-send-vendor]').forEach(button=>{const hasPending=ordersForSupplier(button.dataset.sendVendor).some(order=>!order.cartedAt);button.disabled=!hasPending;button.title=hasPending?(state.extensionConnected?`${button.dataset.sendVendor} 대기 품목을 담습니다.`:'클릭하면 확장프로그램 연결을 확인합니다.'):'담기 대기 품목이 없습니다.';});
}
function refreshOrders(force = false) { updateBottomBar();if(force){cancelAnimationFrame(orderRenderFrame);orderRenderFrame=0;renderOrders(true);return;}if(orderRenderFrame)return;orderRenderFrame=requestAnimationFrame(()=>{orderRenderFrame=0;renderOrders();}); }

function renderReviewOrders(orders) {
  const target=$('review-orders');
  const pageSize=10,pageCount=Math.ceil(orders.length/pageSize);state.reviewPage=Math.min(state.reviewPage,Math.max(0,pageCount-1));
  const pageStart=state.reviewPage*pageSize,pageOrders=orders.slice(pageStart,pageStart+pageSize);
  $('review-dialog-count').textContent=orders.length;
  $('review-page-indicator').textContent=orders.length?`${pageStart+1}–${Math.min(pageStart+pageSize,orders.length)} / ${orders.length}`:'0개';
  $('review-open').disabled=!orders.length;
  document.querySelectorAll('#review-prev,[data-review-prev]').forEach(button=>button.disabled=state.reviewPage<=0);
  document.querySelectorAll('#review-next,[data-review-next]').forEach(button=>button.disabled=state.reviewPage>=pageCount-1);
  if(!orders.length){target.innerHTML='<div class="list-empty">확인이 필요한 주문이 없습니다.</div>';return;}
  target.classList.remove('slide-left','slide-right');void target.offsetWidth;target.classList.add(state.reviewSlideDirection<0?'slide-right':'slide-left');
  target.innerHTML=pageOrders.map(order=>{
    const draft=reviewOrderDrafts.get(order.id)||{},product=draft.productId?state.master.find(item=>item.id===draft.productId):state.master.find(item=>item.id===order.productId)||findProduct(order),packs=product?.packs||[];
    const currentPack=String(draft.pack??order.pack??''),selectedPack=currentPack==='__custom__'?'__custom__':currentPack,supplier=normalizeOrderSupplier(draft.supplier??order.supplier),quantity=draft.quantity??order.quantity;
    const supplierOptions=ORDER_SUPPLIERS.map(name=>`<option value="${name}" ${name===supplier?'selected':''}>${name}</option>`).join('');
    const packOptions=packs.map(pack=>`<option value="${escapeHtml(pack)}" ${pack===selectedPack?'selected':''}>${escapeHtml(pack)}</option>`).join('');
    const customPack=Object.hasOwn(draft,'customPackActive')?draft.customPackActive:!!order.customPackActive||!packs.length||!!(currentPack&&!packs.includes(currentPack));
    const currentPackOption=currentPack&&currentPack!=='__custom__'&&!packs.includes(currentPack)?`<option value="${escapeHtml(currentPack)}" selected>주문장 규격 · ${escapeHtml(currentPack)}</option>`:'';
    const packControl=packs.length?`<select class="review-control" data-field="pack" data-order="${escapeHtml(order.id)}"><option value="">규격 선택</option>${packOptions}${currentPackOption}<option value="__custom__" ${selectedPack==='__custom__'?'selected':''}>직접 입력…</option></select>${customPack?`<input class="review-control custom-pack" data-field="customPack" data-order="${escapeHtml(order.id)}" value="${escapeHtml(draft.customPack??order.customPack??currentPack)}" placeholder="규격 입력" />`:''}`:`<input class="review-control custom-pack" data-field="customPack" data-order="${escapeHtml(order.id)}" value="${escapeHtml(draft.customPack??order.customPack??currentPack)}" placeholder="규격 입력" />`;
    const linkedProduct=draft.productId?product:state.master.find(item=>item.id===order.productId);const displayName=linkedProduct?.name||order.name,displayCode=linkedProduct?.code||order.code;const link=`<input class="master-link-search" data-master-search="${escapeHtml(order.id)}" value="${escapeHtml(linkedProduct?.name||'')}" placeholder="기준 약품으로 연결" aria-label="${linkedProduct?`연결된 약품 ${linkedProduct.name} · 검색하여 변경`:'기준 약품으로 연결'}" autocomplete="off"/><div class="master-link-results" id="order-master-results-${escapeHtml(order.id)}"></div>`;const failure=extensionFailureMarkup(order);
    const scannedBarcode=String(order.scannedBarcode||'').replace(/\D/g,'');
    const scanBadge=scannedBarcode?`<small class="review-scan-badge" title="SCAN:${escapeHtml(scannedBarcode)}">[SCAN:${escapeHtml(scannedBarcode)}]</small>`:'';
    return `<article class="review-order-row${reviewOrderDrafts.has(order.id)?' is-dirty':''}" data-order="${escapeHtml(order.id)}"><div class="review-product"><div class="review-product-title"><strong title="${escapeHtml(displayName)}">${escapeHtml(displayName)}</strong><span class="review-product-code" title="${escapeHtml(displayCode||'보험 Code 미등록')}">${escapeHtml(displayCode||'보험 Code 미등록')}</span>${scanBadge}</div><small class="review-product-status">${displayOrderDate(order)}${failure}</small>${link}</div><div class="review-supplier"><select class="review-control" aria-label="도매처" data-field="supplier" data-order="${escapeHtml(order.id)}"><option value="">도매처 선택</option>${supplierOptions}</select></div><div class="review-pack">${packControl}</div><input class="review-control review-quantity" type="number" min="1" max="999" step="1" aria-label="수량" data-field="quantity" data-order="${escapeHtml(order.id)}" value="${escapeHtml(quantity??1)}"/><button type="button" class="button primary review-save-button" data-action="save" data-order="${escapeHtml(order.id)}" ${reviewOrderDrafts.has(order.id)?'':'disabled'}>저장</button><button class="delete-row" data-action="delete" data-order="${escapeHtml(order.id)}" aria-label="주문 항목 삭제">×</button></article>`;
  }).join('');
  target.querySelectorAll('[data-field]').forEach(el=>{el.onchange=()=>handleReviewFieldChange(el);if(el.matches('input'))el.oninput=()=>markReviewOrderDirty(el.dataset.order,el.dataset.field==='customPack'?{customPack:el.value,customPackActive:true}:{quantity:el.value});});
  target.querySelectorAll('[data-action]').forEach(el=>el.onclick=()=>el.dataset.action==='save'?saveReviewOrderDraft(el.dataset.order):handleOrderAction(el.dataset.action,el.dataset.order));
  target.querySelectorAll('[data-master-search]').forEach(input=>input.oninput=()=>renderOrderMasterResults(input.dataset.masterSearch,input.value));
}
function markReviewOrderDirty(orderId,changes={}) {
  reviewOrderDrafts.set(orderId,{...(reviewOrderDrafts.get(orderId)||{}),...changes});
  const row=$(`review-orders`).querySelector(`[data-order="${CSS.escape(orderId)}"]`);row?.classList.add('is-dirty');const button=row?.querySelector('[data-action="save"]');if(button)button.disabled=false;
}
function handleReviewFieldChange(control) {
  const order=state.orders.find(item=>item.id===control.dataset.order);if(!order)return;
  if(control.dataset.field==='pack'){
    if(control.value==='__custom__'){
      const draft=reviewOrderDrafts.get(order.id)||{};markReviewOrderDirty(order.id,{pack:'__custom__',customPackActive:true,customPack:draft.customPack??order.customPack??order.pack??''});
    }else markReviewOrderDirty(order.id,{pack:control.value,customPack:control.value,customPackActive:false});
    renderReviewOrders(reviewOrders(visibleOrders()));if(control.value==='__custom__')$(`review-orders`).querySelector(`[data-field="customPack"][data-order="${CSS.escape(order.id)}"]`)?.focus();return;
  }
  if(control.dataset.field==='supplier')markReviewOrderDirty(order.id,{supplier:control.value,supplierManuallySelected:true});
  else if(control.dataset.field==='customPack')markReviewOrderDirty(order.id,{customPack:control.value,customPackActive:true});
  else if(control.dataset.field==='quantity')markReviewOrderDirty(order.id,{quantity:control.value});
}
function saveReviewOrderDraft(orderId) {
  const order=state.orders.find(item=>item.id===orderId),draft=reviewOrderDrafts.get(orderId),row=$(`review-orders`).querySelector(`[data-order="${CSS.escape(orderId)}"]`);if(!order||!draft||!row)return;
  const quantity=Number(row.querySelector('[data-field="quantity"]')?.value??order.quantity);if(!Number.isInteger(quantity)||quantity<1||quantity>999){toast('수량은 1~999 사이의 정수로 입력해주세요.');row.querySelector('[data-field="quantity"]')?.focus();return;}
  const previousSupplier=order.supplier,previousPack=order.pack,previousQuantity=Number(order.quantity),linkedProduct=draft.productId?state.master.find(item=>item.id===draft.productId):null;
  if(linkedProduct){order.productId=linkedProduct.id;order.code=linkedProduct.code||order.code;order.name=linkedProduct.name;order.lowestPriceCompare=!!linkedProduct.lowestPriceCompare;order.matchNeedsReview=false;order.matchSuggestions=[];order.attemptedSuppliers=[];order.retryExhausted=false;if(!order.supplierManuallySelected&&linkedProduct.packs.length===1)order.pack=linkedProduct.packs[0];}
  const supplierControl=row.querySelector('[data-field="supplier"]');if(supplierControl){order.supplier=normalizeOrderSupplier(supplierControl.value);if(draft.supplierManuallySelected)order.supplierManuallySelected=true;order.customSupplier='';order.customSupplierActive=false;}
  if(linkedProduct)order.fixedSupplier=!order.supplierManuallySelected&&isSupplierFixed(linkedProduct)&&order.supplier===supplierRuleFor(linkedProduct)?.supplier;
  const customPackControl=row.querySelector('[data-field="customPack"]'),packControl=row.querySelector('[data-field="pack"]');
  if(customPackControl){order.pack=customPackControl.value.trim();order.customPack=order.pack;order.customPackActive=true;}
  else if(packControl){if(packControl.value==='__custom__'){toast('규격을 입력해주세요.');return;}order.pack=packControl.value;order.customPack=order.pack;order.customPackActive=false;}
  order.quantity=quantity;
  if(order.supplier!==previousSupplier||order.pack!==previousPack||quantity!==previousQuantity||linkedProduct){if(order.cartedAt){order.cartedAt='';order.cartedSupplier='';}order.attemptedSuppliers=[];delete order.retryQuantity;delete order.pendingDuplicateMerge;order.retryExhausted=false;}
  if(order.pack)learnOrderPack(order);
  if(orderCanEnterCart(order)){order.status='확정';const product=rememberCartOrderInMaster(order);saveMaster([product.id]);}else order.status='검토 필요';
  reviewOrderDrafts.delete(orderId);saveOrders([orderId]);refreshOrders(true);toast(`${order.name} 변경 사항을 저장했습니다.`);
}
function renderOrderMasterResults(orderId,query) {
  const target=$(`order-master-results-${orderId}`);if(!target)return;const term=canonical(query);if(!term){target.innerHTML='';return;}
  const matches=state.master.filter(product=>[product.name,product.code,...product.barcodes].some(value=>canonical(value).includes(term))).slice(0,20);
  target.innerHTML=matches.map(product=>`<button type="button" data-link-order-product="${escapeHtml(orderId)}" data-product-id="${escapeHtml(product.id)}"><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(product.code||'Code 미등록')} · ${escapeHtml(assignedSupplier(product)||'도매처 미등록')}</small></button>`).join('')||'<small>검색 결과가 없습니다.</small>';
  target.querySelectorAll('[data-link-order-product]').forEach(button=>button.onclick=()=>linkOrderToProduct(orderId,button.dataset.productId));
}
function linkOrderToProduct(orderId,productId) {
  const order=state.orders.find(item=>item.id===orderId),product=state.master.find(item=>item.id===productId);if(!order||!product)return;
  const draft=reviewOrderDrafts.get(orderId)||{},changes={productId:product.id};if(!order.supplierManuallySelected&&!draft.supplierManuallySelected)changes.supplier=defaultOrderSupplier(product);if(product.packs.length===1&&!Object.hasOwn(draft,'pack')){changes.pack=product.packs[0];changes.customPack=product.packs[0];changes.customPackActive=false;}
  markReviewOrderDirty(orderId,changes);renderReviewOrders(reviewOrders(visibleOrders()));toast(`${product.name} 연결 선택됨 · 저장을 눌러 반영해주세요.`);
}
function focusCartSearchOrder(orderId) {
  const order=state.orders.find(item=>item.id===orderId&&isTodayOrderDate(item.workDate));if(!order||!orderCanEnterCart(order))return;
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
  const target=$('vendor-cart-groups');target.addEventListener('input',event=>{if(event.target.id==='cart-search-input')cartSearchQuery=event.target.value;});
  target.addEventListener('keydown',event=>{if(event.target.id!=='cart-search-input'||event.key!=='Enter')return;event.preventDefault();cartSearchQuery=event.target.value;searchCartOrder(cartSearchQuery);});
}

function renderVendorCartGroups(orders) {
  const target=$('vendor-cart-groups');
  if(!target)return;
  const groups=enabledSupplierPriority().map(supplier=>({supplier,orders:ordersForSupplier(supplier,orders)}));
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
  }).join(''):`${cartListMode==='pending'&&pendingOrders.length===0&&completedOrders.length>0?`<div class="vendor-empty vendor-completed-empty"><a class="button secondary" href="${SUPPLIER_ORDER_URLS[supplier]}" target="_blank" rel="noopener">${escapeHtml(supplier)} 장바구니 열기 →</a></div>`:`<div class="vendor-empty">${cartListMode==='completed'?'완료된 품목이 없습니다.':'대기 중인 품목이 없습니다.'}</div>`}`;
  const money=value=>`₩${Number(value||0).toLocaleString('ko-KR')}`;
  const monthlyOrders=[...(state.monthOrders||[]),...state.orders].filter(order=>String(order.workDate||'').startsWith(todayLocal().slice(0,7)));
  const monthlyOverall=summarizeOrderPrices(monthlyOrders),monthlyTotalNode=$('monthly-order-total');if(monthlyTotalNode)monthlyTotalNode.innerHTML=`<span>월누적</span><strong>₩${Number(monthlyOverall.total||0).toLocaleString('ko-KR')}</strong>${monthlyOverall.unknown?`<small>단가 미확인 ${monthlyOverall.unknown}건</small>`:''}`;
  const supplierList=groups.map(item=>{const monthEstimate=summarizeOrderPrices(monthlyOrders.filter(order=>normalizeOrderSupplier(order.supplier)===item.supplier)),pendingOrders=item.orders.filter(order=>!order.cartedAt),completedOrders=item.orders.filter(order=>!!order.cartedAt),pendingEstimate=summarizeOrderPrices(pendingOrders),completedEstimate=summarizeOrderPrices(completedOrders),pending=pendingOrders.length,completed=completedOrders.length,total=item.orders.length,tabState=total===0?'is-empty':pending===0?'is-complete':'has-pending';return `<button type="button" class="vendor-supplier-option ${tabState} ${item.supplier===supplier?'active':''}" data-select-vendor="${item.supplier}" aria-pressed="${item.supplier===supplier}"><span class="supplier-tab-label"><span class="supplier-identity"><strong class="supplier-name">${item.supplier}</strong><span class="supplier-month-total ${monthEstimate.total>0?'':'is-zero'}">${money(monthEstimate.total)}</span></span><span class="supplier-progress" aria-label="대기수량 ${pending}, 완료수량 ${completed}"><span class="supplier-metric pending"><small>대기(${pending})</small></span><span class="supplier-metric complete"><small>완료(${completed})</small></span></span><span class="supplier-estimates" aria-label="대기 금액 ${money(pendingEstimate.total)}, 완료 금액 ${money(completedEstimate.total)}"><span class="supplier-estimate pending ${pendingEstimate.total>0?'':'is-zero'}"><strong>${money(pendingEstimate.total)}</strong></span><span class="supplier-estimate complete ${completedEstimate.total>0?'':'is-zero'}"><strong>${money(completedEstimate.total)}</strong></span></span></span></button>`;}).join('');
  const sortControls=cartListMode==='completed'?'<span class="cart-sort-fixed">가나다순</span>':`<span class="cart-sort-options" role="group" aria-label="주문 정렬"><button type="button" class="cart-sort-option ${cartOrderSort==='entry'?'active':''}" data-cart-sort="entry" aria-pressed="${cartOrderSort==='entry'}">입력순</button><button type="button" class="cart-sort-option ${cartOrderSort==='name'?'active':''}" data-cart-sort="name" aria-pressed="${cartOrderSort==='name'}">가나다순</button></span>`;
  const sendButton=cartListMode==='pending'?`<button type="button" class="button secondary vendor-send" data-send-vendor="${supplier}" ${!group.length?'disabled':''}>장바구니 담기</button>`:'';
  target.innerHTML=`<nav class="vendor-cart-supplier-list" aria-label="거래처 선택">${supplierList}</nav><div class="vendor-cart-detail"><section class="vendor-cart-group"><header><div class="vendor-cart-title"><div class="vendor-cart-summary-line"><strong>${supplier}</strong><span class="amount ${selectedEstimate.total>0?'':'is-zero'}">일 ${money(selectedEstimate.total)}</span><span class="cart-numeric">(${allGroup.length})</span></div><button type="button" class="vendor-cart-summary-line cart-view-toggle ${cartListMode==='pending'?'active':''}" data-cart-view="pending" aria-pressed="${cartListMode==='pending'}"><span>대기 (${pendingOrders.length})</span><span class="amount ${pendingEstimate.total>0?'':'is-zero'}">${money(pendingEstimate.total)}</span></button><button type="button" class="vendor-cart-summary-line cart-view-toggle ${cartListMode==='completed'?'active':''}" data-cart-view="completed" aria-pressed="${cartListMode==='completed'}"><span>완료 (${completedOrders.length})</span><span class="amount ${completedEstimate.total>0?'':'is-zero'}">${money(completedEstimate.total)}</span></button></div><div class="vendor-header-actions"><input class="cart-search-inline" id="cart-search-input" type="search" autocomplete="off" aria-label="장바구니 약품 검색 후 Enter" placeholder="약품 검색 · Enter" value="${escapeHtml(cartSearchQuery)}" />${sortControls}<button type="button" class="button danger-quiet bulk-delete" data-delete-vendor="${supplier}">삭제</button>${sendButton}</div></header><div class="vendor-cart-list">${rows}</div>${group.length>pageSize?`<div class="vendor-cart-pagination"><button type="button" class="button secondary" data-cart-page="prev" ${selectedCartPage===0?'disabled':''}>← 이전 25개</button><span>${selectedCartPage*pageSize+1}–${Math.min((selectedCartPage+1)*pageSize,group.length)} / ${group.length}</span><button type="button" class="button secondary" data-cart-page="next" ${selectedCartPage>=pageCount-1?'disabled':''}>다음 25개 →</button></div>`:''}</section></div>`;
  target.querySelectorAll('[data-select-vendor]').forEach(button=>button.onclick=()=>{selectedCartSupplier=button.dataset.selectVendor;cartListMode='pending';selectedCartPage=0;renderVendorCartGroups(orders);});
  target.querySelectorAll('[data-cart-view]').forEach(button=>button.onclick=()=>{cartListMode=button.dataset.cartView;selectedCartPage=0;renderVendorCartGroups(orders);});
  target.querySelectorAll('[data-cart-sort]').forEach(button=>button.onclick=()=>{cartOrderSort=button.dataset.cartSort;localStorage.setItem('cloverorder.cart-order-sort.v1',cartOrderSort);selectedCartPage=0;renderVendorCartGroups(orders);});
  target.querySelectorAll('[data-cart-page]').forEach(button=>button.onclick=()=>{selectedCartPage+=button.dataset.cartPage==='next'?1:-1;renderVendorCartGroups(orders);});
  target.querySelectorAll('[data-quantity-step]').forEach(button=>button.onclick=()=>{const order=state.orders.find(item=>String(item.id)===String(button.dataset.order));if(!order)return;const next=Math.max(1,Math.min(999,(Number(order.quantity)||1)+Number(button.dataset.quantityStep)));updateOrderField(order.id,'quantity',String(next));});
  target.querySelectorAll('[data-edit-unit-price]').forEach(button=>button.onclick=()=>{editingUnitPriceOrderId=button.dataset.editUnitPrice;renderVendorCartGroups(orders);requestAnimationFrame(()=>{const input=$(`unit-price-${editingUnitPriceOrderId}`);input?.focus();input?.select();});});
  target.querySelectorAll('[data-send-vendor]').forEach(button=>button.onclick=()=>sendCartOrders(ordersForSupplier(button.dataset.sendVendor).filter(order=>!order.cartedAt),button.dataset.sendVendor));
  target.querySelectorAll('[data-delete-vendor]').forEach(button=>button.onclick=()=>clearVendorOrders(button.dataset.deleteVendor));
  target.querySelectorAll('[data-action]').forEach(button=>button.onclick=()=>handleOrderAction(button.dataset.action,button.dataset.order));
  target.querySelectorAll('.cart-edit-supplier [data-field="supplier"]').forEach(select=>select.onchange=()=>{selectedCartSupplier=normalizeOrderSupplier(select.value);selectedCartPage=0;updateOrderField(select.dataset.order,'supplier',select.value);});
  target.querySelectorAll('.review-supplier [data-field="supplier"]').forEach(select=>select.onchange=()=>updateOrderField(select.dataset.order,'supplier',select.value));
  target.querySelectorAll('[data-field="quantity"]').forEach(input=>input.onchange=()=>updateOrderField(input.dataset.order,'quantity',input.value));
  target.querySelectorAll('[data-unit-price-order]').forEach(input=>{const commit=()=>{if(input.dataset.committed==='true')return;input.dataset.committed='true';editingUnitPriceOrderId='';saveOrderUnitPrice(input.dataset.unitPriceOrder,input.value);renderVendorCartGroups(readyCartOrders());};input.onblur=commit;input.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();input.blur();}else if(event.key==='Escape'){event.preventDefault();editingUnitPriceOrderId='';renderVendorCartGroups(readyCartOrders());}};});
}

function updateOrderField(id,field,value) {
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
    o.supplier=normalizeOrderSupplier(value);o.customSupplier='';o.customSupplierActive=false;o.supplierManuallySelected=true;
  }
  if(field==='customSupplier'){o.customSupplier=value;o.supplier=value;o.customSupplierActive=false;o.supplierManuallySelected=true;}
  if(field==='customPack'){o.customPack=value;o.pack=value.trim();o.customPackActive=true;}
  if((field==='pack'||field==='customPack')&&o.pack)learnOrderPack(o);
  if(field==='supplier'||field==='pack'||field==='customPack'||field==='quantity'){if(o.cartedAt){o.cartedAt='';o.attemptedSuppliers=[];delete o.retryQuantity;delete o.pendingDuplicateMerge;}if(field==='supplier'){o.retryExhausted=false;o.fixedSupplier=false;const product=state.master.find(item=>item.id===o.productId);const rule=supplierRuleFor(product);if(rule?.fixed&&rule.supplier===normalizeOrderSupplier(value))o.fixedSupplier=true;}}
  if(orderCanEnterCart(o)){o.status='확정';const product=rememberCartOrderInMaster(o);saveMaster([product.id]);}
  else o.status='검토 필요';
  saveOrders([id]);refreshOrders();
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
  if(!product){const rule=supplierRuleFor(order.name);product=normalizeProduct({code:order.code,name:order.name,orderType:order.orderType||'unclassified',supplier:rule?.supplier||'',supplierSource:rule?'rule':''});product.fixedSupplier=!!rule?.fixed;product.supplierRuleKeyword=rule?.keyword||'';state.master.push(product);order.productId=product.id;}
  if(order.pack&&!product.packs.some(pack=>canonical(pack)===canonical(order.pack)))product.packs=[...product.packs,order.pack];
  const rule=supplierRuleFor(product);if(rule){product.supplier=rule.supplier;product.supplierSource='rule';product.fixedSupplier=!!rule.fixed;product.supplierRuleKeyword=rule.keyword;if(!order.supplierManuallySelected){order.supplier=rule.supplier;order.fixedSupplier=!!rule.fixed;}}
  return product;
}

function handleOrderAction(action,id) {
  const o=state.orders.find(x=>x.id===id);if(!o)return;
  if(action==='delete'){reviewOrderDrafts.delete(id);state.orders=state.orders.filter(x=>x.id!==id);saveOrders([], [id]);refreshOrders();return;}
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
function deleteOrdersByIds(orders,label,{confirmDeletion=true,refresh=true,notify=true}={}) {
  const ids=[...new Set(orders.map(order=>order.id))];if(!ids.length)return toast('삭제할 주문 항목이 없습니다.');
  if(confirmDeletion&&!confirm(`${label} ${ids.length}개 주문 항목을 모두 삭제할까요?`))return;
  const removed=new Set(ids);ids.forEach(id=>reviewOrderDrafts.delete(id));state.orders=state.orders.filter(order=>!removed.has(order.id));const syncResult=saveOrders([],ids);if(refresh)refreshOrders();if(notify)toast(`${ids.length}개 주문 항목을 삭제했습니다.`);
  syncResult?.then(ok=>{if(!ok)toast('이 기기에서는 삭제했지만 Supabase 삭제에 실패했습니다. 동기화 설정과 권한을 확인해주세요.');});
}
function clearReviewOrders() { deleteOrdersByIds(reviewOrders(visibleOrders()),'확인 필요 항목'); }
function clearVendorOrders(supplier) { deleteOrdersByIds(ordersForSupplier(supplier,readyCartOrders(visibleOrders())),`${supplier} 장바구니 항목`); }
function clearCompletedVendorOrders() { deleteOrdersByIds(readyCartOrders(visibleOrders()).filter(order=>completedBeforeTwoPm(order)),'오후 2시 이전 완료'); }
function cleanupPreviousCompletedOnce() {
  const key=`cloverorder.previous-completed-cleanup.v1:${state.syncConfig.roomKey}`;
  if(localStorage.getItem(key)==='1')return 0;
  const now=Date.now(),cutoff=new Date(now);cutoff.setHours(14,0,0,0);
  if(now<cutoff.getTime())return 0;
  const previous=readyCartOrders(visibleOrders()).filter(order=>{if(!order.cartedAt)return false;const completedAt=Date.parse(order.updatedAt||'');return Number.isFinite(completedAt)&&completedAt<cutoff.getTime();});
  localStorage.setItem(key,'1');
  if(previous.length){deleteOrdersByIds(previous,'오후 2시 이전 완료',{confirmDeletion:false,refresh:false,notify:false});toast(`오후 2시 이전 완료 항목 ${previous.length}개를 이번에 정리했습니다.`);}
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

function openProduct(id='') {
  const p=state.master.find(x=>x.id===id);$('product-form').reset();renderProductSupplierOptions();$('product-lowest-price-compare').checked=!!p?.lowestPriceCompare;$('product-id').value=p?.id||'';$('product-dialog-title').textContent=p?'약품 정보 수정':'약품 추가';
  if(p){$('product-code').value=p.code;$('product-name').value=p.name;$('product-manufacturer').value=p.manufacturer||'';$('product-barcodes').value=p.barcodes.join(', ');$('product-packs').value=p.packs.join(', ');$('product-type').value=p.orderType;$('product-lowest-price-compare').checked=p.lowestPriceCompare;$('product-supplier').value=p.supplier;}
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
    const deadline=Date.now()+timeoutMs;
    const check=()=>{
      pingExtension();
      if(state.extensionConnected&&Date.now()-state.extensionLastSeen<25000){resolve(true);return;}
      if(Date.now()>=deadline){resolve(false);return;}
      setTimeout(check,500);
    };
    check();
  }).finally(()=>{extensionConnectionCheck=null;});
  return extensionConnectionCheck;
}
async function sendCartOrders(orders,supplier='',{preserveStockOffers=false}={}) {
  const ready=orders.filter(order=>orderCanEnterCart(order)&&!order.cartedAt);
  if(!ready.length)return toast(supplier?`${supplier}에 담을 주문이 없습니다.`:'장바구니 대기 주문이 없습니다.');
  if(!await ensureExtensionConnection())return toast('확장프로그램이 응답하지 않습니다. 설치·사용 설정을 확인한 뒤 다시 눌러주세요.');
  if(!preserveStockOffers){let changed=false;for(const order of ready)if(order.stockOffers){delete order.stockOffers;changed=true;}if(changed)saveOrders(ready.map(order=>order.id));}
  const payload={source:'cloverorder-web',type:'CLOVERORDER_APPROVED_MANUAL_ORDERS',version:1,nonce:state.extensionNonce,orders:ready.map(order=>{const product=state.master.find(item=>item.id===order.productId),supplier=normalizeOrderSupplier(order.supplier),lowestPriceCompare=orderNeedsLowestPriceCompare(order);if(lowestPriceCompare&&!order.lowestPriceCompare){order.lowestPriceCompare=true;order.orderType='lowest_price';order.updatedAt=new Date().toISOString();}return{id:order.id,code:order.code,name:order.name,aliases:product?.aliases||[],pack:order.pack,packs:product?.packs||[],quantity:Number(order.retryQuantity)||order.quantity,lowestPriceCompare,supplier,fixedSupplier:!!order.fixedSupplier,manualSupplierSelection:!!order.supplierManuallySelected,attemptedSuppliers:order.attemptedSuppliers||[],supplierPriority:enabledSupplierPriority(),manualMapping:state.supplierMatchMappings[supplierMatchKey(supplier,order.code,order.pack)]||null};})};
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
      if(state.metadataSyncAvailable){const metadataResult=await client.from('pharmacy_master_metadata').delete().eq('room_key',state.syncConfig.roomKey).neq('supplier_source',SUPPLIER_SETTINGS_MARKER);if(metadataResult.error){markMetadataTableUnavailable(metadataResult.error);throw metadataResult.error;}}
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

function updatePhotoQueue() {
  const queue=$('page-queue');
  const thumbnails=state.pages.map((page,index)=>`<div class="page-thumb"><img src="${page.url}" alt="주문장 ${index+1}Page"><span>${index+1}</span></div>`).join('');
  queue.innerHTML=thumbnails;$('camera-queue').innerHTML=thumbnails;
  if(state.pages.length){const latest=state.pages.at(-1);state.image=latest.blob;state.imageUrl=latest.url;$('photo-preview').src=latest.url;$('photo-name').textContent=`주문장 ${state.pages.length}장 대기 중`;$('photo-actions').classList.toggle('hidden',state.deviceMode!=='mobile');$('crop-area').classList.remove('hidden');}
  else{state.image=null;state.imageUrl='';$('photo-preview').removeAttribute('src');$('photo-name').textContent='주문장 사진';$('crop-area').classList.add('hidden');$('photo-actions').classList.remove('hidden');}
  $('camera-analyze').disabled=!state.pages.length;
  $('camera-status').textContent=`촬영한 Page ${state.pages.length}장 · 앞면·뒷면을 차례로 찍으세요.`;
}
function setImage(blob,name='주문장 사진') {
  if(!blob||!blob.type?.startsWith('image/'))return toast('Image File을 선택해주세요.');
  const page={blob,name,url:URL.createObjectURL(blob)};state.pages.push(page);state.readyToAnalyze=true;updatePhotoQueue();refreshOrders();
}
function addImageFiles(fileList) {
  const files=[...fileList].filter(file=>file?.type?.startsWith('image/'));
  if(!files.length)return false;
  files.forEach(file=>setImage(file,file.name||'주문장 Image'));
  return true;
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
  if(!navigator.mediaDevices?.getUserMedia){$('camera-status').textContent='이 Browser는 Camera 촬영을 지원하지 않습니다. Image File Upload를 사용하세요.';$('camera-dialog').showModal();return;}
  try{$('camera-dialog').showModal();$('camera-status').textContent='후면 Camera 연결 중…';await connectCamera();$('camera-status').textContent='주문장을 화면에 맞춘 뒤 촬영하세요.';}
  catch(e){$('camera-status').textContent=`Camera를 열지 못했습니다: ${e.message}. Browser 권한을 확인하거나 Image File을 선택하세요.`;stopCamera();}
}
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
  return '';
}
function addScannedProduct(product,scanCode) {
  rememberScannedBarcode(product,scanCode);const pack=packForScannedBarcode(product,scanCode);const supplier=defaultOrderSupplier(product);const rule=supplierRuleFor(product);
  const order={id:crypto.randomUUID(),productId:product.id,code:product.code||scanCode,name:product.name,pack,quantity:1,supplier,customSupplier:'',customSupplierActive:false,supplierManuallySelected:false,customPack:pack,customPackActive:false,orderType:product.orderType||'unclassified',lowestPriceCompare:!!product.lowestPriceCompare,fixedSupplier:!!(rule?.fixed&&supplier===rule.supplier),attemptedSuppliers:[],scannedBarcode:extractScannedCode(scanCode),barcodeScan:true,status:'검토 필요',compareStatus:'',lastAddedAt:Date.now(),workDate:todayLocal(),sourceDevice:getDeviceId(),updatedAt:new Date().toISOString()};
  if(orderCanEnterCart(order)){order.status='확정';const saved=rememberCartOrderInMaster(order);saveMaster([saved.id]);}
  queueIncomingOrders([order]);setBarcodeStatus(`✅ 인식됨 · ${product.name} · 주문 목록에 반영됨`,2600);return order;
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
  refreshOrders();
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
function openBarcodeProductLink(code,product=null) {
  const barcode=extractScannedCode(code);state.pendingBarcodeCode=barcode;state.selectedBarcodeProductId=product?.id||'';

  const form=$('barcode-new-form'),searchLabel=$('barcode-product-search').closest('label'),dialog=$('barcode-dialog');
  updateBarcodePackSelector(product);dialog.classList.add('barcode-link-mode');dialog.querySelector('.dialog-head h2').textContent=product?'Barcode 규격 연결':'미등록 Barcode 연결';
  form.querySelector('h3').textContent=product?'Barcode 규격 확인':'미등록 Barcode 연결';
  form.querySelector('p').textContent=product?'규격을 선택해 이 GTIN과 연결하세요. 저장 후에는 GTIN이 정확히 일치할 때만 해당 규격을 적용합니다.':'기준 약품과 규격을 선택하면 이 GTIN에 연결됩니다.';
  searchLabel.hidden=!!product;$('barcode-resume').textContent='취소';$('barcode-new-code').value=barcode;$('barcode-product-search').value=product?.name||'';$('barcode-new-form').classList.remove('hidden');
  $('barcode-link-save').textContent=product?'GTIN 규격 저장 + 주문 추가':'GTIN 연결 + 주문 추가';
  $('barcode-link-save').disabled=!product||(!!product.packs.length&&!$('barcode-pack-select').value);
  setBarcodeStatus(product?`✅ Barcode 인식됨 · ${barcode} · ${product.name} 규격을 선택하세요.`:`✅ Barcode 인식됨 · ${barcode} · 기준 약품을 연결하세요.`,3500);
  renderBarcodeProductResults('');if(!dialog.open)dialog.showModal();
  if(product&&product.packs.length)$('barcode-pack-select').focus();else if(!product)$('barcode-product-search').focus();
}
function openDesktopUnknownBarcodeLink(code) {
  openBarcodeProductLink(code);
}
function processDesktopBarcodeScan(raw) {
  const code=extractScannedCode(raw);if(!code||code.length<6){setDesktopBarcodeStatus('Barcode를 확인할 수 없습니다. 6자 이상 Code를 읽어 주세요.');return false;}
  const now=Date.now();if(state.lastDesktopBarcodeCode===code&&now-state.lastDesktopBarcodeAt<300)return true;
  state.lastDesktopBarcodeCode=code;state.lastDesktopBarcodeAt=now;barcodeSuccessFeedback();
  const product=findProductByScanCode(code);
  if(product?.packs.length&&!packForScannedBarcode(product,code))openBarcodeProductLink(code,product);
  else if(product)addDesktopScannedProduct(product,code);else{setDesktopBarcodeStatus(`✅ 인식됨 · 미등록 Code ${code}`);openDesktopUnknownBarcodeLink(code);}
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
function orderMatchesProduct(left,right) { const leftPack=canonical(left.pack),rightPack=canonical(right.pack);if(!leftPack||!rightPack||leftPack!==rightPack)return false;if(left.productId&&right.productId&&left.productId===right.productId)return true;const a=canonical(left.code||left.name),b=canonical(right.code||right.name);return !!(a&&b&&a===b)||canonical(left.name)===canonical(right.name); }
function queueIncomingOrders(orders) { const batchId=crypto.randomUUID(),batchAddedAt=Date.now();state.duplicateQueue.push(...orders.map((order,index)=>({...order,lastAddedAt:Number(order.lastAddedAt)||batchAddedAt,arrivalBatchId:batchId,arrivalBatchIndex:index})));processIncomingOrderQueue(); }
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
  const order=state.duplicateQueue.shift();
  const samePack=state.orders.find(item=>isTodayOrderDate(item.workDate)&&orderMatchesProduct(item,order));
  if(order.barcodeScan&&samePack){const increment=Number(order.quantity)||1;if(Number(samePack.quantity||0)+increment>999){toast('합산 수량은 999개를 넘을 수 없습니다. 주문 품목을 확인해주세요.');processIncomingOrderQueue();return;}const wasCarted=!!samePack.cartedAt||!!samePack.pendingDuplicateMerge;samePack.quantity=Number(samePack.quantity||0)+increment;if(wasCarted){samePack.retryQuantity=Number(samePack.retryQuantity||0)+increment;samePack.pendingDuplicateMerge=true;samePack.cartedAt='';samePack.cartedSupplier='';samePack.attemptedSuppliers=[];samePack.retryExhausted=false;samePack.status='확정';}moveOrderToIncomingPosition(samePack,order);saveOrders([samePack.id]);refreshOrders();processIncomingOrderQueue();return;}
  const existing=state.orders.find(item=>isTodayOrderDate(item.workDate)&&(item.cartedAt||item.pendingDuplicateMerge)&&orderMatchesProduct(item,order));
  if(existing){state.duplicatePending={existingId:existing.id,order};if($('barcode-dialog').open)stopBarcodeScanner();$('duplicate-order-message').textContent=`${order.name}은(는) 오늘 이미 ${existing.quantity}개 장바구니에 담겼습니다. 추가 주문 수량을 합산할까요?`;$('duplicate-order-dialog').showModal();return;}
  if(samePack)order.duplicateWarning=true;
  insertIncomingOrderAtTop(order);saveOrders([order.id]);refreshOrders();processIncomingOrderQueue();
}
function resolveIncomingDuplicate(merge) {
  const pending=state.duplicatePending;if(!pending)return;const existing=state.orders.find(item=>item.id===pending.existingId);
  if(merge&&existing){const added=Number(pending.order.quantity||1);if(Number(existing.quantity||0)+added>999)return toast('합산 수량은 999개를 넘을 수 없습니다. 그대로 담기를 선택하거나 수량을 확인해주세요.');existing.quantity=Number(existing.quantity||0)+added;existing.retryQuantity=Number(existing.retryQuantity||0)+added;existing.pendingDuplicateMerge=true;existing.status='확정';existing.cartedAt='';existing.cartedSupplier='';existing.attemptedSuppliers=[];existing.retryExhausted=false;moveOrderToIncomingPosition(existing,pending.order);saveOrders([existing.id]);}
  else if(existing){pending.order.duplicateWarning=true;pending.order.duplicateOf=existing.id;insertIncomingOrderAtTop(pending.order);saveOrders([pending.order.id]);}
  state.duplicatePending=null;$('duplicate-order-dialog').close();refreshOrders();processIncomingOrderQueue();if(!state.duplicatePending&&$('barcode-dialog').open)startBarcodeScanner();
}
function stopBarcodeScanner() {
  clearTimeout(state.barcodeScanTimer);state.barcodeScanTimer=null;state.barcodeStarting=false;
  try{state.barcodeControls?.stop();}catch{}
  state.barcodeControls=null;
  const video=$('barcode-video');const stream=video.srcObject;
  if(stream?.getTracks)stream.getTracks().forEach(track=>track.stop());
  video.pause();video.srcObject=null;
  state.barcodeDetector=null;state.barcodeDetectorFormats=[];state.barcodeEngine='';state.barcodeZoomRange=null;state.barcodeTorchOn=false;$('barcode-torch').hidden=true;$('barcode-torch').setAttribute('aria-pressed','false');$('barcode-torch').textContent='🔦 Flash 켜기';$('barcode-zoom-controls').hidden=true;$('barcode-snapshot').disabled=true;
  document.querySelectorAll('[data-barcode-zoom]').forEach(button=>{button.disabled=false;button.setAttribute('aria-pressed','false');});
}
function setBarcodeStatus(message,holdMs=0) {
  $('barcode-status').textContent=message;
  $('barcode-status').classList.toggle('is-success',String(message).startsWith('✅'));
  state.barcodeStatusHoldUntil=Math.max(state.barcodeStatusHoldUntil,Date.now()+holdMs);
}
function barcodeScanningStatus() {
  const video=$('barcode-video'),track=video.srcObject?.getVideoTracks?.()[0],settings=track?.getSettings?.()||{};
  const width=video.videoWidth||settings.width,height=video.videoHeight||settings.height;
  return `${state.barcodeEngine} · ${width&&height?`${width}×${height}`:'해상도 확인 중'} · Scanning`;
}
function updateBarcodeScanningStatus() {
  if(Date.now()>=state.barcodeStatusHoldUntil){$('barcode-status').classList.remove('is-success');$('barcode-status').textContent=barcodeScanningStatus();}
}
async function openBarcodeCameraStream() {
  const attempts=[
    {video:{facingMode:'environment',width:{ideal:1920},height:{ideal:1080}},audio:false},
    {video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},audio:false},
    {video:true,audio:false}
  ];
  let lastError;
  for(const constraints of attempts){try{return await navigator.mediaDevices.getUserMedia(constraints);}catch(error){lastError=error;}}
  throw lastError||Error('Camera에 연결할 수 없습니다.');
}
async function configureBarcodeCamera(stream) {
  const track=stream.getVideoTracks()[0],capabilities=track?.getCapabilities?.()||{};
  if(Array.isArray(capabilities.focusMode)&&capabilities.focusMode.includes('continuous')){
    try{await track.applyConstraints({advanced:[{focusMode:'continuous'}]});}catch{}
  }
  if(Array.isArray(capabilities.exposureMode)&&capabilities.exposureMode.includes('continuous')){
    try{await track.applyConstraints({advanced:[{exposureMode:'continuous'}]});}catch{}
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
  }catch(error){setBarcodeStatus(`Camera 확대를 변경할 수 없습니다: ${error.message||'Camera 설정을 확인하세요.'}`,1800);}
}
async function toggleBarcodeTorch() {
  const track=$('barcode-video').srcObject?.getVideoTracks?.()[0];if(!track)return;
  const next=!state.barcodeTorchOn;
  try{
    await track.applyConstraints({advanced:[{torch:next}]});state.barcodeTorchOn=next;
    const button=$('barcode-torch');button.setAttribute('aria-pressed',String(next));button.textContent=next?'🔦 Flash 끄기':'🔦 Flash 켜기';
  }catch(error){$('barcode-status').textContent=`Flash를 변경할 수 없습니다: ${error.message||'Camera 설정을 확인하세요.'}`;}
}
async function createNativeBarcodeDetector() {
  if(typeof window.BarcodeDetector!=='function')return null;
  try{
    const supported=await window.BarcodeDetector.getSupportedFormats();
    const preferred=['qr_code','data_matrix','ean_13','code_128'];
    const formats=preferred.filter(format=>supported.includes(format));
    if(!formats.length)return null;
    state.barcodeDetectorFormats=formats;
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
function getBarcodeFullFrameCanvas() {
  const video=$('barcode-video');if(!video.videoWidth||!video.videoHeight)return null;
  if(!state.barcodeFullCanvas)state.barcodeFullCanvas=document.createElement('canvas');
  const canvas=state.barcodeFullCanvas,scale=Math.min(1,1280/video.videoWidth),width=Math.round(video.videoWidth*scale),height=Math.round(video.videoHeight*scale);
  if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
  const context=canvas.getContext('2d',{willReadFrequently:true});if(!context)return null;
  context.drawImage(video,0,0,width,height);return canvas;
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
    if(canvas){recognized=await detectBarcodeFromCanvas(canvas);if(!recognized&&state.barcodeReader&&(!state.barcodeDetector||state.barcodeFrameCount%2===0))recognized=decodeBarcodeWithZxing(canvas);}
    if(!recognized&&state.barcodeFrameCount%2===0){const fullCanvas=getBarcodeFullFrameCanvas();if(fullCanvas){recognized=await detectBarcodeFromCanvas(fullCanvas);if(!recognized&&state.barcodeReader)recognized=decodeBarcodeWithZxing(fullCanvas);}}
    if(!recognized&&canvas&&state.barcodeFrameCount%4===0&&state.barcodeReader)recognized=decodeBarcodeWithZxing(makeInvertedBarcodeCanvas(canvas));
    if(recognized)acceptBarcodeText(recognized);
    if(video.srcObject&&$('barcode-dialog').open&&!state.pendingBarcodeCode){updateBarcodeScanningStatus();scheduleNativeBarcodeScan();}
  },Math.max(0,150-(Date.now()-state.barcodeLastScanAt)));
}
async function loadZxingBarcodeReader() {
  const [{BrowserMultiFormatReader},{BarcodeFormat,DecodeHintType}]=await Promise.all([
    import('https://esm.sh/@zxing/browser@0.1.5?bundle'),import('https://esm.sh/@zxing/library@0.21.3?bundle')
  ]);
  if(!state.barcodeReader){
    const hints=new Map();hints.set(DecodeHintType.TRY_HARDER,true);hints.set(DecodeHintType.POSSIBLE_FORMATS,[BarcodeFormat.QR_CODE,BarcodeFormat.DATA_MATRIX,BarcodeFormat.EAN_13,BarcodeFormat.CODE_128,BarcodeFormat.EAN_8]);
    state.barcodeReader=new BrowserMultiFormatReader(hints,{delayBetweenScanAttempts:100,delayBetweenScanSuccess:100});
  }
}
async function readCurrentBarcodeFrame() {
  const button=$('barcode-snapshot'),liveCanvas=getBarcodeScanCanvas();if(!liveCanvas)return setBarcodeStatus('Camera 화면을 준비하고 있습니다.');
  const canvas=document.createElement('canvas');canvas.width=liveCanvas.width;canvas.height=liveCanvas.height;canvas.getContext('2d').drawImage(liveCanvas,0,0);
  button.disabled=true;setBarcodeStatus('현재 화면 판독 중…');
  try{
    let recognized=await detectBarcodeFromCanvas(canvas);
    if(!recognized)recognized=decodeBarcodeWithZxing(canvas);
    if(!recognized)recognized=decodeBarcodeWithZxing(makeInvertedBarcodeCanvas(canvas));
    if(recognized)acceptBarcodeText(recognized);
    else setBarcodeStatus('중앙 영역에서 Code를 찾지 못했습니다. 화면을 맞추고 다시 시도해 주세요.',2000);
  }finally{button.disabled=!$('barcode-video').srcObject;}
}
function acceptBarcodeText(raw) {
  const code=extractScannedCode(raw);
  if(!code){setBarcodeStatus('Code를 읽지 못했습니다. Barcode를 화면에 맞춰 주세요.',1800);return;}
  if(code===state.lastBarcodeCode){clearTimeout(state.barcodeResetTimer);state.barcodeResetTimer=setTimeout(()=>{state.lastBarcodeCode='';},1100);return;}
  barcodeSuccessFeedback();
  state.lastBarcodeCode=code;clearTimeout(state.barcodeResetTimer);state.barcodeResetTimer=setTimeout(()=>{state.lastBarcodeCode='';},1100);
  const product=findProductByScanCode(code);
  if(product?.packs.length&&!packForScannedBarcode(product,code)){openBarcodeProductLink(code,product);return;}
  if(product){addScannedProduct(product,code);return;}
  openBarcodeProductLink(code);
}
function unlockBarcodeAudio() {
  const AudioContextClass=window.AudioContext||window.webkitAudioContext;if(!AudioContextClass)return;
  try{if(!state.barcodeAudioContext)state.barcodeAudioContext=new AudioContextClass();if(state.barcodeAudioContext.state==='suspended')state.barcodeAudioContext.resume().catch(()=>{});}catch{}
}
function barcodeSuccessFeedback() {
  try{navigator.vibrate?.([90,45,120]);}catch{}
  try{
    unlockBarcodeAudio();const context=state.barcodeAudioContext;if(!context||context.state!=='running')return;
    const start=context.currentTime;
    for(const [offset,frequency] of [[0,740],[.13,990]]){const oscillator=context.createOscillator(),gain=context.createGain();oscillator.type='sine';oscillator.frequency.value=frequency;gain.gain.setValueAtTime(.0001,start+offset);gain.gain.exponentialRampToValueAtTime(.16,start+offset+.015);gain.gain.exponentialRampToValueAtTime(.0001,start+offset+.14);oscillator.connect(gain);gain.connect(context.destination);oscillator.start(start+offset);oscillator.stop(start+offset+.15);}
  }catch{}
}
async function startBarcodeScanner() {
  if(state.barcodeStarting||state.barcodeControls||state.duplicatePending||!$('barcode-dialog').open)return;
  if(!navigator.mediaDevices?.getUserMedia){$('barcode-status').textContent='이 Browser에서 Camera를 사용할 수 없습니다.';return;}
  state.barcodeStarting=true;
  try{
    state.barcodeStatusHoldUntil=0;setBarcodeStatus('Scanner 준비 중…');
    const stream=await openBarcodeCameraStream();
    if(!$('barcode-dialog').open||state.pendingBarcodeCode){stream.getTracks().forEach(track=>track.stop());return;}
    const video=$('barcode-video');video.srcObject=stream;await configureBarcodeCamera(stream);await video.play();
    if(!video.videoWidth)await Promise.race([new Promise(resolve=>video.addEventListener('loadedmetadata',resolve,{once:true})),new Promise(resolve=>setTimeout(resolve,2000))]);
    if(!$('barcode-dialog').open||!video.srcObject)return;
    state.barcodeDetector=await createNativeBarcodeDetector();
    try{await loadZxingBarcodeReader();}catch(error){
      const required=['qr_code','data_matrix','ean_13','code_128'];
      if(!state.barcodeDetector||!required.every(format=>state.barcodeDetectorFormats.includes(format)))throw Error(`전체 Barcode 포맷을 사용할 수 없습니다. ZXing을 불러오지 못했습니다: ${error.message||'Network error'}`);
    }
    if(!$('barcode-dialog').open||!video.srcObject)return;
    state.barcodeFrameCount=0;state.barcodeEngine=state.barcodeDetector?(state.barcodeReader?'내장 + ZXing':'내장 Scanner'):'ZXing';
    $('barcode-snapshot').disabled=false;updateBarcodeScanningStatus();scheduleNativeBarcodeScan();
  }catch(error){stopBarcodeScanner();setBarcodeStatus(`Scanner를 시작할 수 없습니다: ${error.message||'Camera 권한을 확인하세요.'}`);}
  finally{state.barcodeStarting=false;}
}
function openBarcodeScanner() {
  state.selectedBarcodeProductId='';updateBarcodePackSelector(null);unlockBarcodeAudio();$('barcode-product-search').closest('label').hidden=false;$('barcode-new-form').querySelector('h3').textContent='미등록 Barcode';$('barcode-new-form').querySelector('p').textContent='약품을 선택한 뒤 GTIN과 규격을 연결하면 다음부터 자동 적용됩니다.';$('barcode-link-save').textContent='GTIN 연결 + 주문 추가';$('barcode-dialog').classList.remove('barcode-link-mode');$('barcode-dialog').querySelector('.dialog-head h2').textContent='Barcode/QR Scan';$('barcode-hint').hidden=false;$('barcode-camera-preview').hidden=false;$('barcode-camera-controls').hidden=false;$('barcode-resume').textContent='취소 · 계속 Scan';$('barcode-new-form').classList.add('hidden');$('barcode-dialog').showModal();startBarcodeScanner();
}
function resumeBarcodeScanner() {
  state.pendingBarcodeCode='';state.selectedBarcodeProductId='';$('barcode-new-form').reset();$('barcode-pack-field').hidden=true;$('barcode-new-form').classList.add('hidden');startBarcodeScanner();
}
function saveUnknownBarcodeProduct(event) {
  event.preventDefault();
  const code=state.pendingBarcodeCode,product=state.master.find(item=>item.id===state.selectedBarcodeProductId);if(!code||!product)return;
  const pack=product.packs.length?String($('barcode-pack-select').value||'').trim():'';
  if(product.packs.length&&!pack){toast('이 Barcode에 해당하는 규격을 선택해주세요.');return;}
  rememberScannedBarcode(product,code);
  if(pack)saveBarcodePackMapping(code,pack);
  saveMaster([product.id]);addDesktopScannedProduct(product,code);state.pendingBarcodeCode='';state.selectedBarcodeProductId='';state.lastBarcodeCode=code;clearTimeout(state.barcodeResetTimer);state.barcodeResetTimer=setTimeout(()=>{state.lastBarcodeCode='';},1100);$('barcode-new-form').reset();$('barcode-pack-field').hidden=true;$('barcode-new-form').classList.add('hidden');$('barcode-dialog').close();
}

function captureCamera() { const video=$('camera-video');if(!video.videoWidth)return toast('Camera 화면이 준비될 때까지 기다려주세요.');const canvas=document.createElement('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight;canvas.getContext('2d').drawImage(video,0,0);canvas.toBlob(blob=>{if(blob)setImage(blob,`Webcam-${new Date().toISOString().slice(0,16).replace(/[:T]/g,'-')}-${state.pages.length+1}.jpg`);},'image/jpeg',.92); }
function croppedBlob(page) { return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>{const h=Math.max(1,Math.round(img.naturalHeight*state.cropHeight/100));const scale=Math.min(1,1600/Math.max(img.naturalWidth,h));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(h*scale));canvas.getContext('2d').drawImage(img,0,0,img.naturalWidth,h,0,0,canvas.width,canvas.height);canvas.toBlob(b=>b?resolve(b):reject(Error('JPEG 이미지 압축에 실패했습니다.')),'image/jpeg',.85);};img.onerror=()=>reject(Error('선택한 주문장 Image를 열 수 없습니다.'));img.src=page.url;}); }
function blobDataUrl(blob) { return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result));r.onerror=reject;r.readAsDataURL(blob);}); }
async function openAiVision(blob,prompt) {
  const key=localStorage.getItem(API_KEY);if(!key)throw Error('설정에서 OpenAI API Key를 입력해주세요.');const blobs=Array.isArray(blob)?blob:[blob];const images=await Promise.all(blobs.map(blobDataUrl));
  const content=[{type:'text',text:`Image ${images.length}장에 보이는 주문 품목과 보험 Code를 모두 추출하세요. Page 간 중복 행도 빠뜨리지 마세요.`},...images.map(url=>({type:'image_url',image_url:{url,detail:'high'}}))];
  const controller=new AbortController(),timeoutId=setTimeout(()=>controller.abort(),90000);
  try{
    let response;
    try{response=await fetch('https://api.openai.com/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${key}`},body:JSON.stringify({model:'gpt-4o-mini',temperature:0,response_format:{type:'json_object'},messages:[{role:'system',content:prompt},{role:'user',content}] }),signal:controller.signal});}
    catch(error){if(controller.signal.aborted||error.name==='AbortError')throw Error('주문장 판독 요청 시간이 초과되었습니다. (90초)');throw Error(`OpenAI API 연결 실패: ${error.message||'네트워크 오류'}`);}
    let result;
    if(!response.ok){const body=await response.json().catch(()=>({}));throw Error(body.error?.message||`OpenAI API 응답 오류 (${response.status})`);}
    try{result=await response.json();}catch(error){throw Error(`OpenAI API 응답을 읽지 못했습니다: ${error.message||'잘못된 응답'}`);}
    const answer=result.choices?.[0]?.message?.content;if(typeof answer!=='string'||!answer.trim())throw Error('OpenAI API 응답에 판독 결과가 없습니다.');
    try{return JSON.parse(answer);}catch{throw Error('OpenAI API 응답 JSON 형식이 올바르지 않습니다.');}
  }catch(error){if(controller.signal.aborted||error?.name==='AbortError')throw Error('주문장 판독 요청 시간이 초과되었습니다. (90초)');throw error;}
  finally{clearTimeout(timeoutId);}
}
async function analyze() {
  const key=localStorage.getItem(API_KEY);if(!key){const message='설정에서 OpenAI API Key를 입력해주세요.';$('analyze-status').textContent=message;return toast(message);}if(!state.pages.length)return toast('주문장 사진을 촬영하거나 선택해주세요.');
  state.isAnalyzing=true;updateBottomBar();$('analyze-status').textContent='주문장 판독 중…';
  try{const images=await Promise.all(state.pages.map(croppedBlob));const data=await openAiVision(images,`약국 주문장 판독기입니다. 전달된 모든 Page를 하나의 주문장으로 보고 각 Page의 모든 품목을 빠짐없이 추출하세요. 보험 Code와 약품명을 기준으로 주문 품목을 확인하세요. 주문장에 보이는 약품명은 원문 그대로 name에 남기세요. 규격은 주문장 표기를 그대로 반환하고 보이지 않으면 빈 문자열로 반환하세요. 보이지 않는 규격은 추측하지 마세요. Catalog의 허용규격이 하나일 때만 App이 보완합니다. JSON만 반환: {"items":[{"code":"보험 Code 또는 빈 문자열","name":"주문장 표기","pack":"주문장 규격 또는 빈 문자열","quantity":1,"confidence":0.0,"needs_review":true}]}. Catalog: ${JSON.stringify(state.master.map(p=>({code:p.code,name:p.name,packs:p.packs,orderType:p.orderType,supplier:p.supplier,barcodes:p.barcodes})))}`);
    const incoming=(Array.isArray(data.items)?data.items:[]).map(item=>{const match=resolveProductMatch(item),p=match.product;const slipPack=String(item.pack||'').trim();const pack=masterAwarePack(slipPack,p);const rule=supplierRuleFor(p||String(item.name||''));const supplier=defaultOrderSupplier(p||String(item.name||''));const qty=Number(item.quantity);const quantity=Number.isInteger(qty)&&qty>0?qty:1;const ready=orderCanEnterCart({pack,supplier,quantity,matchNeedsReview:match.matchNeedsReview});const customPackActive=!!(pack&&(!p||!p.packs.includes(pack)))||(!p?.packs.length&&!pack);return{id:crypto.randomUUID(),productId:p?.id||'',code:p?.code||String(item.code||'').trim(),name:p?.name||String(item.name||'').trim(),pack,quantity,supplier,customSupplier:'',customSupplierActive:false,supplierManuallySelected:false,customPack:pack,customPackActive,orderType:p?.orderType||'unclassified',lowestPriceCompare:!!p?.lowestPriceCompare,fixedSupplier:!!(rule?.fixed&&supplier===rule.supplier),attemptedSuppliers:[],matchNeedsReview:match.matchNeedsReview,matchSuggestions:match.candidates.map(candidate=>candidate.product.id),status:ready?'확정':'검토 필요',compareStatus:'',workDate:todayLocal(),sourceDevice:getDeviceId(),updatedAt:new Date().toISOString()};});
    const syncedMasterIds=new Set();for(const order of incoming.filter(orderCanEnterCart))syncedMasterIds.add(rememberCartOrderInMaster(order).id);if(syncedMasterIds.size)saveMaster([...syncedMasterIds]);
    queueIncomingOrders(incoming);
    const syncedImageIds=state.pages.map(page=>page.syncId).filter(Boolean);let imageCleanupError='';
    try{await deleteSyncedPendingImages(syncedImageIds);}catch(error){imageCleanupError=error.message||'동기화 Image 정리에 실패했습니다.';console.warn('판독한 PC 대기 Image를 지우지 못했습니다.',error);}
    state.pages.forEach(page=>URL.revokeObjectURL(page.url));state.pages=[];state.image=null;state.readyToAnalyze=false;state.imageUrl='';$('album-input').value='';updatePhotoQueue();
    refreshOrders();$('analyze-status').textContent=`${incoming.length}개 항목 판독 완료 · 장바구니 대기 ${readyCartOrders().length}개 · 확인 필요 ${reviewOrders().length}개${imageCleanupError?` · PC Image 정리 실패: ${imageCleanupError}`:''}`;if(!incoming.length)toast('주문 항목을 찾지 못했습니다. 사진을 확인해주세요.');if(imageCleanupError)toast(`판독 완료 · ${imageCleanupError}`);
  }catch(e){state.readyToAnalyze=true;refreshOrders();const reason=e?.message||'알 수 없는 오류';$('analyze-status').textContent=`판독 실패: ${reason}`;toast(`주문장 판독 실패: ${reason}`);}finally{state.isAnalyzing=false;updateBottomBar();}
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
  return /(?:재고\s*(?:(?:가\s*)?0|(?:가\s*)?없(?:습니다|어요|음)|부족)|품절|주문\s*(?:불가|불가능)|주문할\s*수\s*없|담을\s*수\s*없|판매\s*(?:불가|중지)|out\s+of\s+stock|sold\s+out)/i.test(message)
    || /신청\s*수량이\s*재고\s*수량보다\s*큽니다/i.test(message)
    || /(?:검색(?:된)?\s*결과(?:가)?\s*(?:0\s*건|없(?:습니다|음)?)|결과\s*가\s*0\s*건|해당\s*상품이\s*없(?:습니다|음)?|no\s+results|no\s+data)/i.test(message);
}
function startAutomaticSplitOrder(order,priority) {
  const tried=new Set(normalizeAttemptedSuppliers(order.attemptedSuppliers||[]));
  if(order.fixedSupplier||priority.some(supplier=>!tried.has(supplier)))return false;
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
function renderSupplierMatchReviews() {
  const dialog=$('supplier-match-dialog'),list=$('supplier-match-review-list');if(!dialog||!list)return;
  $('supplier-match-count').textContent=String(pendingSupplierMatchReviews.length);
  list.innerHTML=pendingSupplierMatchReviews.map((item,index)=>{
    const order=item.order||{},supplier=normalizeOrderSupplier(item.supplier),candidates=Array.isArray(item.candidates)?item.candidates:[];
    return `<article class="supplier-match-review" data-review-order="${escapeHtml(order.id)}"><div class="supplier-match-order"><strong>${escapeHtml(order.name)}</strong><span>보험코드 ${escapeHtml(order.code||'미등록')}</span><span>주문규격 ${escapeHtml(order.pack)}</span><span>수량 ${escapeHtml(order.quantity)}</span><span>${escapeHtml(supplier)}</span></div><p class="supplier-match-reason">${escapeHtml(item.reason||'검색 결과에서 상품을 확정하지 못했습니다.')}</p><div class="supplier-match-candidates">${candidates.map((candidate,candidateIndex)=>`<label class="supplier-match-candidate"><input type="radio" name="match-candidate-${index}" data-candidate-index="${candidateIndex}" ${candidateIndex===0?'checked':''} /><strong>${escapeHtml(candidate.vendorName)}</strong><span class="candidate-meta">규격 ${escapeHtml(candidate.vendorPack||'확인 불가')}</span><span class="candidate-meta">보험코드 ${escapeHtml(candidate.insuranceCode||'미등록')}</span><span class="candidate-meta">${candidate.stock===null?'재고 확인 불가':Number(candidate.stock)>0?`재고 ${Number(candidate.stock).toLocaleString('ko-KR')}`:'재고 없음'}</span><span class="candidate-meta">${candidate.price===null?'단가 미확인':`${Number(candidate.price).toLocaleString('ko-KR')}원`}</span></label>`).join('')||'<p class="small">표시할 검색 후보가 없습니다. 다음 거래처로 넘길 수 있습니다.</p>'}</div><div class="supplier-match-actions"><button type="button" class="button secondary" data-match-next="${escapeHtml(order.id)}">없음 / 다음 거래처로 넘기기</button><button type="button" class="button primary" data-match-save="${escapeHtml(order.id)}" ${candidates.length?'':'disabled'}>매칭 저장 후 담기</button></div></article>`;
  }).join('');
  if(pendingSupplierMatchReviews.length&&!dialog.open)dialog.showModal();
  if(!pendingSupplierMatchReviews.length&&dialog.open)dialog.close();
  list.querySelectorAll('[data-match-save]').forEach(button=>button.onclick=()=>resolveSupplierMatch(button.dataset.matchSave,'save',list));
  list.querySelectorAll('[data-match-next]').forEach(button=>button.onclick=()=>resolveSupplierMatch(button.dataset.matchNext,'next',list));
}
async function resolveSupplierMatch(orderId,action,list) {
  const reviewIndex=pendingSupplierMatchReviews.findIndex(item=>String(item.order?.id)===String(orderId));if(reviewIndex<0)return;
  const review=pendingSupplierMatchReviews[reviewIndex],order=state.orders.find(item=>String(item.id)===String(orderId));
  if(!order){pendingSupplierMatchReviews.splice(reviewIndex,1);renderSupplierMatchReviews();return;}
  if(!state.extensionConnected){toast('확장프로그램이 연결된 뒤 다시 선택해주세요.');return;}
  const supplier=normalizeOrderSupplier(review.supplier),priority=enabledSupplierPriority();
  let nextSupplier='';
  if(action==='save'){
    const card=[...list.querySelectorAll('.supplier-match-review')].find(element=>element.dataset.reviewOrder===String(orderId));
    const selected=card?.querySelector('input[type="radio"]:checked'),candidate=review.candidates?.[Number(selected?.dataset.candidateIndex)];
    if(!candidate){toast('도매상 후보를 선택해주세요.');return;}
    if(!state.syncClient){toast('Supabase 연결이 필요합니다. 연결한 뒤 매칭을 저장해주세요.');return;}
    const mapping={supplier,code:order.code,pack:order.pack,vendorCode:candidate.vendorCode||'',vendorName:candidate.vendorName,vendorPack:candidate.vendorPack};
    if(!saveSupplierMatchMapping(mapping)){toast('매칭 정보를 저장하지 못했습니다.');return;}
    if(!await syncSupplierSettingsToSupabase()){toast('Supabase에 저장하지 못했습니다. 연결 상태를 확인하고 다시 시도해주세요.');return;}
  }else{
    const attempted=new Set(normalizeAttemptedSuppliers([...(order.attemptedSuppliers||[]),supplier]));nextSupplier=priority.find(name=>!attempted.has(name))||'';
    if(!nextSupplier){toast(`${order.name} · 다음 거래처가 없습니다.`);return;}
  }
  pendingSupplierMatchReviews.splice(reviewIndex,1);
  order.supplier=action==='save'?supplier:nextSupplier;order.status='확정';order.retryExhausted=false;
  order.attemptedSuppliers=normalizeAttemptedSuppliers([...(order.attemptedSuppliers||[]),supplier]);
  saveOrders([order.id]);refreshOrders();renderSupplierMatchReviews();
  sendCartOrders([order],order.supplier);
}
function extensionMessage(event) {
  if(event.source!==window||event.origin!==window.location.origin)return;
  const data=event.data;if(!data||data.source!=='cloverorder-extension')return;
  if(data.type==='CLOVERORDER_EXTENSION_PONG'&&data.nonce===state.extensionNonce){
    const wasConnected=state.extensionConnected;state.extensionConnected=true;state.extensionLastSeen=Date.now();if(!wasConnected)updateBottomBar();return;
  }
  if(data.type==='CLOVERORDER_QUEUE_RECEIVED'){
    updateBottomBar();
    if(data.ok)toast(`${data.count||0}개 승인 항목을 도매처별 대기열로 전달했습니다.`);else{for(const id of data.orderIds||[])clearCartRequest(id);renderCartProgress();toast(data.error||'Extension에 전달하지 못했습니다.');}
    return;
  }
  if(data.type==='CLOVERORDER_MATCH_REVIEW_READY'){
    const incoming=Array.isArray(data.items)?data.items:[];
    for(const item of incoming){if(!item?.order?.id||!Array.isArray(item.candidates)||!item.candidates.length)continue;const index=pendingSupplierMatchReviews.findIndex(current=>String(current.order?.id)===String(item.order.id));if(index>=0)pendingSupplierMatchReviews[index]=item;else pendingSupplierMatchReviews.push(item);}
    renderSupplierMatchReviews();return;
  }
  if(data.type==='CLOVERORDER_ITEM_STATUS'){
    const order=state.orders.find(item=>item.id===data.orderId);if(!order)return;
    const request=pendingCartRequest(order.id);if(!request)return;
    const current=normalizeOrderSupplier(data.supplier||request.supplier||order.supplier);
    if(!request.lowestPriceCompare&&request.supplier&&current!==request.supplier)return;
    order.extensionMessage=String(data.message||'');
    renderCartProgress(order,current,order.extensionMessage);
    if(Number.isFinite(data.stockAvailable)&&data.stockAvailable>=0){order.stockOffers={...(order.stockOffers||{}),[current]:Math.floor(data.stockAvailable)};}
    if(data.status==='carted'){appendCartHistory(order,current,cartHistoryStatus(order.extensionMessage,'carted',false,!!order.historySplitBatch),order.extensionMessage||'장바구니 담기 완료',order.quantity);clearCartRequest(order.id);if(data.priceComparison)order.priceComparison=data.priceComparison;order.supplier=current;order.status='장바구니 담기 완료';order.cartedAt=todayLocal();order.cartedSupplier=current;order.pendingDuplicateMerge=false;delete order.retryQuantity;delete order.stockOffers;order.attemptedSuppliers=normalizeAttemptedSuppliers([...(order.attemptedSuppliers||[]),current]);saveOrders([order.id]);refreshOrders();renderCartProgress();toast(`${order.name} · ${current} 장바구니 담기 완료`);return;}
    if(['failed','manual_review','login_required'].includes(data.status)){
      order.attemptedSuppliers=normalizeAttemptedSuppliers([...(order.attemptedSuppliers||[]),current]);
      const priority=enabledSupplierPriority(),tried=new Set(order.attemptedSuppliers),next=priority.find(name=>!tried.has(name));
      const retryable=data.status==='failed'&&data.retryable===true&&supplierFallbackReason(order.extensionMessage);
      const failureStatus=cartHistoryStatus(order.extensionMessage,data.status,!!(retryable&&!order.fixedSupplier&&next),!!order.historySplitBatch);
      appendCartHistory(order,current,failureStatus,`${order.extensionMessage||'도매상 장바구니 처리 실패'}${retryable&&!order.fixedSupplier&&next?` → ${next}로 전환`:''}`,order.quantity);
      if(retryable&&!order.fixedSupplier&&next){order.supplier=next;order.status='확정';order.retryExhausted=false;saveOrders([order.id]);refreshOrders();toast(`${order.name} · ${current} 실패, ${next}로 다시 시도합니다.`);sendCartOrders([order],next,{preserveStockOffers:true});return;}
      clearCartRequest(order.id);
      renderCartProgress();
      if(retryable&&!order.fixedSupplier&&startAutomaticSplitOrder(order,priority))return;
      if(retryable&&!order.fixedSupplier){order.supplier='';order.status='전 도매처 품절';order.retryExhausted=true;}
      else order.status='거래처 확인 필요';
      saveOrders([order.id]);refreshOrders();toast(retryable?(order.fixedSupplier?`${order.name} · 고정 거래처에서 처리되지 않았습니다.`:`${order.name} · 전 도매처 품절`):`${order.name} · ${order.extensionMessage||'거래처 확인 필요'}`);
    }
  }
}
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
  updateMetadataSyncHint();
  // Supplier settings DOM is built on demand when its tab is opened.
  $('today').textContent=displayTodayDate();
  window.addEventListener('message',extensionMessage);pingExtension();setInterval(()=>{if(state.extensionConnected&&Date.now()-state.extensionLastSeen>25000){state.extensionConnected=false;updateBottomBar();}pingExtension();},10000);
  $('supplier-match-close').onclick=()=>$('supplier-match-dialog').close();
  document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>{document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('active',x===b));document.querySelectorAll('.view').forEach(x=>x.classList.toggle('active',x.id===`${b.dataset.view}-view`));if(b.dataset.view==='master'){state.pendingMasterRender=false;renderMaster(true);}if(b.dataset.view==='history')renderCartHistory();if(b.dataset.view==='suppliers'){renderSupplierRules();renderSupplierPriority();}});
  bindCartHistory();
  bindCartOrderSearch();
  applyDeviceMode();
  $('settings-open').onclick=()=>{$('api-key').value=localStorage.getItem(API_KEY)||'';$('supabase-url').value=state.syncConfig.url;$('supabase-key').value=state.syncConfig.anonKey;$('supabase-room').value=state.syncConfig.roomKey;$('settings-dialog').showModal();};
  document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>$(b.dataset.close).close());
  const openQuickOrder=()=>{resetQuickOrderDialog();$('quick-order-dialog').showModal();$('quick-order-name').focus();};$('add-order-open').onclick=openQuickOrder;$('desktop-add-order-open').onclick=openQuickOrder;
  $('quick-order-form').onsubmit=addQuickOrder;
  $('quick-order-name').oninput=()=>{const input=$('quick-order-name');input.dataset.productId='';$('quick-order-code').value='';$('quick-order-pack').value='';renderQuickOrderProductResults(input.value);};
  $('quick-order-name').onkeydown=event=>{if(event.key!=='Enter')return;const target=$('quick-order-product-results'),option=target.querySelector('[data-quick-product]');if(target.hidden||!option)return;event.preventDefault();const product=exactQuickOrderProduct($('quick-order-name').value)||state.master.find(item=>item.id===option.dataset.quickProduct);if(product){applyQuickOrderProduct(product);$('quick-order-pack').focus();}};
  $('quick-order-name').onblur=()=>setTimeout(()=>{const input=$('quick-order-name'),target=$('quick-order-product-results');if(target.contains(document.activeElement))return;const product=exactQuickOrderProduct(input.value);if(product)applyQuickOrderProduct(product);else target.hidden=true;},120);
  $('quick-order-code').oninput=renderQuickOrderPackOptions;
  $('quick-order-pack').onfocus=()=>renderQuickOrderPackOptions();$('quick-order-pack').onblur=()=>setTimeout(()=>{if(!$('quick-order-pack-options').contains(document.activeElement))$('quick-order-pack-options').hidden=true;},120);
  $('quick-order-supplier').onchange=()=>{const select=$('quick-order-supplier'),custom=select.value==='__new__';select.dataset.manuallySelected='true';$('quick-order-new-supplier').hidden=!custom;$('quick-order-new-supplier').required=custom;if(custom)$('quick-order-new-supplier').focus();};
  $('settings-form').onsubmit=e=>{e.preventDefault();const v=$('api-key').value.trim();if(v)localStorage.setItem(API_KEY,v);else localStorage.removeItem(API_KEY);saveSyncConfig();$('settings-dialog').close();updateBottomBar();toast(v?'설정을 이 Browser에 저장했습니다.':'설정을 저장했습니다.');};
  $('sync-now').onclick=()=>saveSyncConfig();
  $('delete-key').onclick=()=>{localStorage.removeItem(API_KEY);$('api-key').value='';updateBottomBar();toast('저장된 API Key를 삭제했습니다.');};
  $('toggle-key').onclick=()=>{$('api-key').type=$('api-key').type==='password'?'text':'password';$('toggle-key').textContent=$('api-key').type==='password'?'표시':'숨기기';};
  $('add-product').onclick=()=>openProduct();
  const openMasterList=(settings=false)=>{state.masterPage=0;$('master-search').value='';$('master-dialog-title').firstChild.textContent=settings?'약품 설정 변경 ':'전체 약품 목록 ';$('master-settings-hint').hidden=!settings;renderMaster(true);$('master-list-dialog').showModal();};$('master-open').onclick=()=>openMasterList(false);$('master-settings-open').onclick=()=>openMasterList(true);
  const changeMasterPage=direction=>{const query=$('master-search').value.toLocaleLowerCase('ko').trim(),entries=state.master.filter(p=>[p.code,p.name,p.manufacturer,...p.barcodes,...p.packs,p.supplier,typeLabel(p.orderType),p.lowestPriceCompare?'최저가 비교':''].join(' ').toLocaleLowerCase('ko').includes(query)),lastPage=Math.max(0,Math.ceil(entries.length/10)-1),next=Math.max(0,Math.min(lastPage,state.masterPage+direction));if(next===state.masterPage)return;state.masterPage=next;renderMaster(true);const list=$('master-rows');list.classList.remove('slide-left','slide-right');void list.offsetWidth;list.classList.add(direction>0?'slide-left':'slide-right');};
  $('master-prev').onclick=()=>changeMasterPage(-1);$('master-next').onclick=()=>changeMasterPage(1);document.querySelectorAll('[data-master-prev]').forEach(button=>button.onclick=()=>changeMasterPage(-1));document.querySelectorAll('[data-master-next]').forEach(button=>button.onclick=()=>changeMasterPage(1));
  $('clear-master').onclick=clearMaster;
  $('clear-review-orders').onclick=clearReviewOrders;
  $('review-open').onclick=()=>{state.reviewPage=0;renderReviewOrders(reviewOrders(visibleOrders()));$('review-orders-dialog').showModal();};
  const changeReviewPage=direction=>{const orders=reviewOrders(visibleOrders()),lastPage=Math.max(0,Math.ceil(orders.length/10)-1),next=Math.max(0,Math.min(lastPage,state.reviewPage+direction));if(next===state.reviewPage)return;state.reviewSlideDirection=direction;state.reviewPage=next;renderReviewOrders(orders);};
  $('review-prev').onclick=()=>changeReviewPage(-1);$('review-next').onclick=()=>changeReviewPage(1);
  document.querySelectorAll('[data-review-prev]').forEach(button=>button.onclick=()=>changeReviewPage(-1));document.querySelectorAll('[data-review-next]').forEach(button=>button.onclick=()=>changeReviewPage(1));
  $('clear-supplier-rules').onclick=clearSupplierRules;
  $('product-name').oninput=()=>renderProductNameOptions($('product-name').value);$('product-name').onfocus=()=>renderProductNameOptions($('product-name').value);$('product-name').onblur=()=>setTimeout(()=>{$('product-name-options').hidden=true;},140);
  $('product-form').onsubmit=e=>{e.preventDefault();const id=$('product-id').value||crypto.randomUUID(),previous=state.master.find(x=>x.id===id),supplier=$('product-supplier').value.trim();const product=normalizeProduct({id,code:$('product-code').value,name:$('product-name').value,manufacturer:$('product-manufacturer').value,barcodes:$('product-barcodes').value,packs:$('product-packs').value,orderType:$('product-lowest-price-compare').checked?'lowest_price':$('product-type').value,lowestPriceCompare:$('product-lowest-price-compare').checked,supplier,supplierSource:previous&&previous.supplier===supplier?previous.supplierSource:(supplier?'manual':''),updatedAt:new Date().toISOString()});const i=state.master.findIndex(x=>x.id===id);if(i<0)state.master.push(product);else{product.fixedSupplier=!!state.master[i].fixedSupplier;state.master[i]=product;}const rule=supplierRuleFor(product);if(!product.supplier&&rule){product.supplier=rule.supplier;product.supplierSource='rule';product.fixedSupplier=!!rule.fixed;product.supplierRuleKeyword=rule.keyword;}else if(product.supplier&&product.supplierSource!=='rule')product.fixedSupplier=false;saveMaster([id]);$('product-dialog').close();toast('전체 약품 목록에 저장했습니다.');};
  $('master-search').oninput=handleMasterSearchInput;$('export-master-csv').onclick=exportMasterCsv;
  $('supplier-rule-save').onclick=saveSupplierRule;$('supplier-rules-apply').onclick=applySupplierRulesToMaster;
      $('supplier-rule-keyword').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();saveSupplierRule();}};$('supplier-rule-keyword').onfocus=()=>renderSupplierRuleKeywordOptions($('supplier-rule-keyword').value);$('supplier-rule-keyword').oninput=()=>renderSupplierRuleKeywordOptions($('supplier-rule-keyword').value);
  $('duplicate-merge').onclick=()=>resolveIncomingDuplicate(true);$('duplicate-keep').onclick=()=>resolveIncomingDuplicate(false);
  $('import-master').onclick=()=>{$('import-file').value='';$('import-file').click();};$('import-file').onchange=e=>e.target.files[0]&&importMaster(e.target.files[0]);
  $('camera-button').onclick=()=>{};
  $('camera-input').onchange=e=>{addImageFiles(e.target.files);e.target.value='';};
  $('camera-capture').onclick=captureCamera;$('camera-analyze').onclick=()=>{if(!state.pages.length)return toast('먼저 주문장 Page를 촬영해주세요.');$('camera-dialog').close();stopCamera();analyze();};$('camera-close').onclick=()=>{$('camera-dialog').close();stopCamera();};$('camera-dialog').addEventListener('close',stopCamera);
  $('barcode-open').onclick=()=>{};$('barcode-close').onclick=()=>{$('barcode-dialog').close();};$('barcode-torch').onclick=toggleBarcodeTorch;$('barcode-snapshot').onclick=readCurrentBarcodeFrame;document.querySelectorAll('[data-barcode-zoom]').forEach(button=>button.onclick=()=>applyBarcodeZoom(Number(button.dataset.barcodeZoom)));$('barcode-resume').onclick=()=>{if(state.deviceMode==='desktop')$('barcode-dialog').close();else resumeBarcodeScanner();};$('barcode-product-search').oninput=()=>{state.selectedBarcodeProductId='';updateBarcodePackSelector(null);$('barcode-link-save').disabled=true;renderBarcodeProductResults($('barcode-product-search').value);};$('barcode-pack-select').onchange=()=>updateBarcodePackSelector(state.master.find(item=>item.id===state.selectedBarcodeProductId),false);$('barcode-new-form').onsubmit=saveUnknownBarcodeProduct;$('barcode-dialog').addEventListener('close',()=>{stopBarcodeScanner();state.pendingBarcodeCode='';state.selectedBarcodeProductId='';$('barcode-pack-field').hidden=true;$('barcode-product-search').closest('label').hidden=false;$('barcode-new-form').querySelector('h3').textContent='미등록 Barcode';$('barcode-new-form').querySelector('p').textContent='약품을 선택한 뒤 GTIN과 규격을 연결하면 다음부터 자동 적용됩니다.';$('barcode-link-save').textContent='GTIN 연결 + 주문 추가';$('barcode-new-form').classList.add('hidden');$('barcode-dialog').classList.remove('barcode-link-mode');$('barcode-dialog').querySelector('.dialog-head h2').textContent='Barcode/QR Scan';$('barcode-hint').hidden=false;$('barcode-camera-preview').hidden=false;$('barcode-camera-controls').hidden=false;$('barcode-resume').textContent='취소 · 계속 Scan';});
  $('album-button').onclick=()=>$('album-input').click();$('album-input').onchange=e=>{addImageFiles(e.target.files);e.target.value='';};
  $('clear-photo').onclick=async()=>{try{await clearPendingImageQueue();}catch(error){toast(`대기 Image 삭제 실패: ${error.message||'Supabase 연결을 확인하세요.'}`);}};
  $('crop-height').oninput=e=>{state.cropHeight=Number(e.target.value);$('photo-preview').style.clipPath=`inset(0 0 ${100-state.cropHeight}% 0)`;$('photo-preview').style.height=`${350*state.cropHeight/100}px`;};$('reset-crop').onclick=()=>{$('crop-height').value=100;state.cropHeight=100;$('photo-preview').style.clipPath='';$('photo-preview').style.height='';};
  $('analyze-button').onclick=analyze;$('analyze-card-button').onclick=analyze;
  $('cart-estimate-total').onclick=event=>{if(event.target.closest('[data-open-missing-unit-prices]'))openMissingUnitPricesDialog();};$('missing-unit-prices-save').onclick=saveMissingUnitPricesDialog;
  $('send-cart-orders').onclick=()=>sendCartOrders(readyCartOrders());
  $('clear-all-cart-orders').onclick=clearCompletedVendorOrders;
  window.addEventListener('focus',()=>{if(state.syncClient)syncNow();});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&state.syncClient)syncNow();});
}

async function initializeApp(){
  const started=performance.now(),phases={};let mark=performance.now();
  try{bindSerialBarcode();}catch(error){console.error('[CloverOrder Serial] startup failed',error);}
  phases.serialKickoff=Math.round(performance.now()-mark);
  mark=performance.now();try{bind();}catch(error){console.error('[CloverOrder Init] bind failed',error);}
  try{refreshOrders(true);updateCounts();}catch(error){console.error('[CloverOrder Init] first render failed',error);const target=$('vendor-cart-groups');if(target)target.innerHTML='<p class="small center">주문 화면을 불러오지 못했습니다. 새로고침 후에도 계속되면 개발자 도구 로그를 확인하세요.</p>';}
  phases.visibleOrders=Math.round(performance.now()-mark);
  await new Promise(resolve=>setTimeout(resolve,0));
  mark=performance.now();try{applySupplierRulesToMaster({notify:false});}catch(error){console.error('[CloverOrder Init] supplier rules failed',error);}phases.initialRules=Math.round(performance.now()-mark);
  mark=performance.now();try{void initializeSync();}catch(error){console.error('[CloverOrder Init] sync startup failed',error);}phases.syncKickoff=Math.round(performance.now()-mark);
  console.info('[CloverOrder Perf]',JSON.stringify({startupMs:Math.round(performance.now()-started),...phases}));
}
window.addEventListener('pagehide',()=>{if(masterCacheSaveTimer){clearTimeout(masterCacheSaveTimer);const value=JSON.stringify(state.master);localStorage.setItem(MASTER_KEY,value);localStorage.setItem(`${MASTER_ROOM_PREFIX}${state.syncConfig.roomKey}`,value);localStorage.setItem(MASTER_ROOM_CURRENT_KEY,state.syncConfig.roomKey);}if(orderCacheSaveTimer){clearTimeout(orderCacheSaveTimer);localStorage.setItem(`${ORDER_CACHE_PREFIX}${state.syncConfig.roomKey}`,JSON.stringify(state.orders));}});
void initializeApp();
