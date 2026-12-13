const MASTER_KEY = 'cloverorder.master.v1';
const API_KEY = 'cloverorder.openai.key';
const $ = (id) => document.getElementById(id);
const state = { master: readMaster(), orders: [], image: null, imageUrl: '', cropHeight: 100 };
function readMaster() { try { const v = JSON.parse(localStorage.getItem(MASTER_KEY) || '[]'); return Array.isArray(v) ? v.filter(p => p && p.name && p.code).map(normalizeProduct) : []; } catch { return []; } }
function normalizeProduct(p) { return { id: p.id || crypto.randomUUID(), code: String(p.code || p.insuranceCode || '').trim(), name: String(p.name || p.drugName || '').trim(), aliases: list(p.aliases || p.abbreviations), packs: list(p.packs || p.allowedPacks || p.specifications), supplier: String(p.supplier || p.wholesaler || '').trim() }; }
function list(v) { return Array.isArray(v) ? v.map(String).map(s => s.trim()).filter(Boolean) : String(v || '').split(/[;,|]/).map(s => s.trim()).filter(Boolean); }
function persistMaster() { localStorage.setItem(MASTER_KEY, JSON.stringify(state.master)); renderMaster(); updateCount(); }
function escapeHtml(v) { return String(v ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c])); }
function toast(msg) { const el = $('toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove('show'), 2600); }
function updateCount() { $('master-count').textContent = state.master.length; $('summary-count').textContent = state.master.length; $('master-total').textContent = `${state.master.length}개 품목`; }
function renderMaster() {
  const q = $('master-search').value.toLowerCase().trim();
  const entries = state.master.filter(p => [p.code,p.name,...p.aliases,...p.packs,p.supplier].join(' ').toLowerCase().includes(q));
  $('master-rows').innerHTML = entries.map(p => `<tr><td>${escapeHtml(p.code)}</td><td><strong>${escapeHtml(p.name)}</strong></td><td>${escapeHtml(p.aliases.join(', ') || '—')}</td><td>${p.packs.map(x=>`<span class="spec-tag">${escapeHtml(x)}</span>`).join(' ')}</td><td>${escapeHtml(p.supplier || '—')}</td><td><button class="text-button edit-product" data-id="${escapeHtml(p.id)}">수정</button> <button class="delete-row remove-product" data-id="${escapeHtml(p.id)}" aria-label="품목 삭제">×</button></td></tr>`).join('');
  $('master-empty').classList.toggle('hidden', entries.length > 0);
  document.querySelectorAll('.edit-product').forEach(b => b.onclick = () => openProduct(b.dataset.id));
  document.querySelectorAll('.remove-product').forEach(b => b.onclick = () => { if (confirm('이 품목을 삭제할까요?')) { state.master=state.master.filter(p=>p.id!==b.dataset.id); persistMaster(); toast('품목을 삭제했습니다.'); } });
}
function renderOrders() {
  const body = $('order-rows'); $('result-count').textContent = `${state.orders.length}개 항목`;
  $('export-csv').disabled = !state.orders.length; $('approve-all').disabled = !state.orders.length;
  if (!state.orders.length) { body.innerHTML='<tr class="empty-row"><td colspan="6"><span>▤</span><strong>아직 판독된 주문이 없습니다</strong><small>사진을 올리고 주문 항목을 읽어보세요.</small></td></tr>'; return; }
  body.innerHTML = state.orders.map((o,i) => {
    const product = state.master.find(p=>p.id===o.productId);
    const names = state.master.map(p=>`<option value="${escapeHtml(p.id)}" ${p.id===o.productId?'selected':''}>${escapeHtml(p.name)}</option>`).join('');
    const packs = (product?.packs || [o.pack]).filter(Boolean).map(p=>`<option ${p===o.pack?'selected':''}>${escapeHtml(p)}</option>`).join('');
    return `<tr data-index="${i}"><td><select data-field="productId"><option value="">품목 선택</option>${names}</select></td><td><select data-field="pack"><option value="">규격 선택</option>${packs}</select></td><td><input data-field="quantity" type="number" min="1" step="1" value="${escapeHtml(o.quantity)}" aria-label="수량" /></td><td><input data-field="supplier" value="${escapeHtml(o.supplier)}" aria-label="도매처" /></td><td><button class="status-pill ${o.status==='확정'?'confirmed':''}" data-action="toggle-status">${o.status}</button></td><td><button class="delete-row" data-action="delete" aria-label="항목 삭제">×</button></td></tr>`;
  }).join('');
  body.querySelectorAll('tr[data-index]').forEach(row => {
    const i=Number(row.dataset.index);
    row.querySelectorAll('[data-field]').forEach(el=>el.addEventListener('change',()=>{
      const field=el.dataset.field; state.orders[i][field]=el.value;
      if(field==='productId'){const p=state.master.find(x=>x.id===el.value);state.orders[i].productName=p?.name||'';state.orders[i].pack=p?.packs[0]||'';state.orders[i].supplier=p?.supplier||state.orders[i].supplier;renderOrders();return;}
      if(field==='pack'){const p=state.master.find(x=>x.id===state.orders[i].productId);state.orders[i].status=p?.packs.includes(el.value)?'검토 필요':'검토 필요';}
      if(field==='quantity' && Number(el.value)<1){el.value='1';state.orders[i].quantity='1';}
      if(field==='supplier'||field==='quantity') state.orders[i].status='검토 필요';
      renderOrders();
    }));
    row.querySelector('[data-action="toggle-status"]').onclick=()=>{const o=state.orders[i];const p=state.master.find(x=>x.id===o.productId);if(o.status==='확정'){o.status='검토 필요';}else if(!p||!p.packs.includes(o.pack)||!Number.isInteger(Number(o.quantity))||Number(o.quantity)<1){toast('마스터 품목, 허용 규격, 수량을 확인해주세요.');return;}else{o.status='확정';}renderOrders();};
    row.querySelector('[data-action="delete"]').onclick=()=>{state.orders.splice(i,1);renderOrders();};
  });
}
function openProduct(id='') { const p=state.master.find(x=>x.id===id); $('product-form').reset(); $('product-id').value=p?.id||''; $('product-dialog-title').textContent=p?'품목 수정':'품목 추가'; if(p){$('product-code').value=p.code;$('product-name').value=p.name;$('product-aliases').value=p.aliases.join(', ');$('product-packs').value=p.packs.join(', ');$('product-supplier').value=p.supplier;} $('product-dialog').showModal(); }
function download(name,content,type='text/plain;charset=utf-8') { const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([content],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000); }
function csvCell(v) { return `"${String(v??'').replace(/"/g,'""')}"`; }
function exportOrders() { const rows=[['약품명','규격','수량','도매처','상태'],...state.orders.map(o=>[o.productName,o.pack,o.quantity,o.supplier,o.status])];download(`주문목록-${new Date().toISOString().slice(0,10)}.csv`,'\ufeff'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n'),'text/csv;charset=utf-8'); }
function exportMasterCsv() { const rows=[['보험코드','약품명','약어','허용 규격','주거래 도매처'],...state.master.map(p=>[p.code,p.name,p.aliases.join('|'),p.packs.join('|'),p.supplier])];download('예외약품-마스터.csv','\ufeff'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n'),'text/csv;charset=utf-8'); }
function parseCsv(text) { const rows=[];let row=[],cell='',quoted=false;for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'&&text[i+1]==='"'){cell+='"';i++;}else if(c==='"')quoted=false;else cell+=c;}else if(c==='"')quoted=true;else if(c===','){row.push(cell);cell='';}else if(c==='\n'){row.push(cell);rows.push(row);row=[];cell='';}else if(c!=='\r')cell+=c;}if(cell||row.length){row.push(cell);rows.push(row);}return rows; }
function importMaster(file) { const reader=new FileReader();reader.onload=()=>{try{let incoming;if(file.name.toLowerCase().endsWith('.csv')){const rows=parseCsv(String(reader.result).replace(/^\ufeff/,''));const headers=rows.shift().map(x=>x.trim());const idx=(...names)=>headers.findIndex(h=>names.includes(h));incoming=rows.filter(r=>r.some(Boolean)).map(r=>({code:r[idx('보험코드','code')],name:r[idx('약품명','name')],aliases:r[idx('약어','aliases')],packs:r[idx('허용 규격','허용규격','packs')],supplier:r[idx('주거래 도매처','도매처','supplier')]}));}else{const data=JSON.parse(reader.result);incoming=Array.isArray(data)?data:(data.products||data.master);if(!Array.isArray(incoming))throw Error('품목 배열을 찾을 수 없습니다.');}const valid=incoming.map(normalizeProduct).filter(p=>p.code&&p.name&&p.packs.length);if(!valid.length)throw Error('유효한 품목이 없습니다. CSV 열 이름 또는 JSON 형식을 확인해주세요.');const map=new Map(state.master.map(p=>[p.code,p]));valid.forEach(p=>map.set(p.code,p));state.master=[...map.values()];persistMaster();toast(`${valid.length}개 품목을 가져왔습니다.`);}catch(e){toast(`가져오기 실패: ${e.message}`);} };reader.readAsText(file); }
function setImage(file) { if(!file||!file.type.startsWith('image/'))return toast('이미지 파일을 선택해주세요.');if(state.imageUrl)URL.revokeObjectURL(state.imageUrl);state.image=file;state.imageUrl=URL.createObjectURL(file);$('photo-preview').src=state.imageUrl;$('photo-name').textContent=file.name;$('dropzone').classList.add('hidden');$('crop-area').classList.remove('hidden');$('analyze-button').disabled=!(localStorage.getItem(API_KEY)&&state.master.length); }
function croppedImage() { return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>{const h=Math.max(1,Math.round(img.naturalHeight*state.cropHeight/100));const canvas=document.createElement('canvas');const scale=Math.min(1,1800/img.naturalWidth);canvas.width=Math.round(img.naturalWidth*scale);canvas.height=Math.round(h*scale);canvas.getContext('2d').drawImage(img,0,0,img.naturalWidth,h,0,0,canvas.width,canvas.height);canvas.toBlob(b=>b?resolve(b):reject(Error('이미지 처리에 실패했습니다.')),'image/jpeg',.88);};img.onerror=()=>reject(Error('이미지를 열 수 없습니다.'));img.src=state.imageUrl;}); }
async function analyze() {
  const key=localStorage.getItem(API_KEY);if(!key)return toast('설정에서 API 키를 입력해주세요.');if(!state.master.length)return toast('먼저 예외 품목 마스터를 등록해주세요.');
  $('analyze-button').disabled=true;$('analyze-status').textContent='사진을 안전하게 잘라 판독 중입니다…';
  try { const blob=await croppedImage();const data=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result).split(',')[1]);r.onerror=rej;r.readAsDataURL(blob);});
    const catalog=state.master.map(p=>({code:p.code,name:p.name,aliases:p.aliases,allowed_packs:p.packs,supplier:p.supplier}));
    const response=await fetch('https://api.openai.com/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${key}`},body:JSON.stringify({model:'gpt-4o-mini',temperature:0,response_format:{type:'json_object'},messages:[{role:'system',content:'당신은 약국 주문장 이미지에서 주문 행을 읽는 도구입니다. 제공된 예외 품목 목록 안에서만 품목을 식별하세요. 각 주문 행을 추출하되 모호하거나 목록에서 찾지 못한 행도 누락하지 말고 needs_review=true로 기록하세요. 규격은 allowed_packs 중 정확히 하나와 일치할 때만 확정 후보로 지정합니다. 수량은 정수로 읽습니다. JSON 객체 {"items":[{"code":"보험코드 또는 빈 문자열","name":"약품명 또는 읽힌 글자","pack":"규격 또는 빈 문자열","quantity":1,"confidence":0.0,"needs_review":true}]}만 반환하세요.'},{role:'user',content:[{type:'text',text:`이 사진의 주문 항목을 읽으세요. 마스터 카탈로그: ${JSON.stringify(catalog)}`},{type:'image_url',image_url:{url:`data:image/jpeg;base64,${data}`,detail:'high'}}]}]})});
    if(!response.ok){const body=await response.json().catch(()=>({}));throw Error(body.error?.message||`OpenAI 요청 실패 (${response.status})`);}const result=await response.json();const parsed=JSON.parse(result.choices?.[0]?.message?.content||'{}');
    const extracted=Array.isArray(parsed.items)?parsed.items:[];state.orders=extracted.map(item=>{const p=state.master.find(x=>(item.code&&x.code===String(item.code))||x.name.toLowerCase()===String(item.name||'').toLowerCase()||x.aliases.some(a=>a.toLowerCase()===String(item.name||'').toLowerCase()));const pack=String(item.pack||'').trim();const qty=Number(item.quantity);const confidence=Number(item.confidence);const certain=!!p&&p.packs.includes(pack)&&Number.isInteger(qty)&&qty>0&&!item.needs_review&&confidence>=.9;return{productId:p?.id||'',productName:p?.name||String(item.name||''),pack,quantity:Number.isInteger(qty)&&qty>0?qty:1,supplier:p?.supplier||'',status:certain?'확정':'검토 필요'};});renderOrders();$('analyze-status').textContent=`${state.orders.length}개 항목을 찾았습니다. 규격과 수량을 확인해주세요.`;if(!state.orders.length)toast('주문 항목을 찾지 못했습니다. 사진을 확인해주세요.');
  } catch(e){$('analyze-status').textContent='판독에 실패했습니다. API 키와 네트워크를 확인해주세요.';toast(e.message);}finally{$('analyze-button').disabled=!(state.image&&localStorage.getItem(API_KEY)&&state.master.length);}
}
function bind() {
  $('today').textContent=new Intl.DateTimeFormat('ko-KR',{year:'numeric',month:'long',day:'numeric',weekday:'short'}).format(new Date());
  document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>{document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('active',x===b));document.querySelectorAll('.view').forEach(x=>x.classList.toggle('active',x.id===`${b.dataset.view}-view`));});
  document.querySelectorAll('[data-goto]').forEach(b=>b.onclick=()=>document.querySelector('[data-view="master"]').click());
  $('settings-open').onclick=()=>{$('api-key').value=localStorage.getItem(API_KEY)||'';$('settings-dialog').showModal();};
  document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>$(b.dataset.close).close());
  $('settings-form').onsubmit=e=>{e.preventDefault();const v=$('api-key').value.trim();if(v)localStorage.setItem(API_KEY,v);else localStorage.removeItem(API_KEY);$('settings-dialog').close();$('analyze-button').disabled=!(state.image&&v&&state.master.length);$('analyze-status').textContent=v?'판독 준비가 완료되었습니다. 사진을 선택해주세요.':'설정에서 OpenAI API 키를 입력하면 판독할 수 있습니다.';toast(v?'API 키를 이 브라우저에 저장했습니다.':'API 키를 삭제했습니다.');};
  $('delete-key').onclick=()=>{localStorage.removeItem(API_KEY);$('api-key').value='';$('analyze-button').disabled=true;$('analyze-status').textContent='설정에서 OpenAI API 키를 입력하면 판독할 수 있습니다.';toast('저장된 API 키를 삭제했습니다.');};
  $('toggle-key').onclick=()=>{$('api-key').type=$('api-key').type==='password'?'text':'password';$('toggle-key').textContent=$('api-key').type==='password'?'표시':'숨기기';};
  $('add-product').onclick=()=>openProduct();$('product-form').onsubmit=e=>{e.preventDefault();const id=$('product-id').value||crypto.randomUUID();const p={id,code:$('product-code').value.trim(),name:$('product-name').value.trim(),aliases:list($('product-aliases').value),packs:list($('product-packs').value),supplier:$('product-supplier').value.trim()};if(!p.packs.length)return toast('허용 규격을 하나 이상 입력해주세요.');const i=state.master.findIndex(x=>x.id===id);if(i<0)state.master.push(p);else state.master[i]=p;persistMaster();$('product-dialog').close();toast('품목 정보를 저장했습니다.');};
  $('master-search').oninput=renderMaster;$('export-master').onclick=()=>download('예외약품-마스터.json',JSON.stringify({version:1,products:state.master.map(({id,...p})=>p)},null,2),'application/json');
  $('import-master').onclick=()=>{$('import-file').value='';$('import-file').click();};$('import-file').onchange=e=>e.target.files[0]&&importMaster(e.target.files[0]);
  $('photo-input').onchange=e=>setImage(e.target.files[0]);$('dropzone').ondragover=e=>{e.preventDefault();};$('dropzone').ondrop=e=>{e.preventDefault();setImage(e.dataTransfer.files[0]);};
  $('clear-photo').onclick=()=>{state.image=null;if(state.imageUrl)URL.revokeObjectURL(state.imageUrl);state.imageUrl='';$('photo-input').value='';$('crop-area').classList.add('hidden');$('dropzone').classList.remove('hidden');$('analyze-button').disabled=true;};
  $('crop-height').oninput=e=>{state.cropHeight=Number(e.target.value);$('photo-preview').style.clipPath=`inset(0 0 ${100-state.cropHeight}% 0)`;$('photo-preview').style.height=`${350*state.cropHeight/100}px`;};$('reset-crop').onclick=()=>{$('crop-height').value=100;state.cropHeight=100;$('photo-preview').style.clipPath='';$('photo-preview').style.height='';};
  $('analyze-button').onclick=analyze;$('export-csv').onclick=exportOrders;$('approve-all').onclick=()=>{let blocked=0;state.orders.forEach(o=>{const p=state.master.find(x=>x.id===o.productId);if(p&&p.packs.includes(o.pack)&&Number.isInteger(Number(o.quantity))&&Number(o.quantity)>0)o.status='확정';else blocked++;});renderOrders();toast(blocked?`${blocked}개 항목은 마스터 규격 확인이 필요합니다.`:'검토 가능한 항목을 확정했습니다.');};
}
bind();renderMaster();renderOrders();updateCount();
