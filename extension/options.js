const STORAGE_KEY='cloverorder.extension.state.v1';
const CREDENTIALS_KEY='cloverorder.extension.localCredentials.v1';
const LOGIN_VENDORS=['upharm','geopharm','tjp','baikje','chungone'];
const $=id=>document.getElementById(id);
function patternFor(value){const url=new URL(value);if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw new Error('각 도매처 URL은 사용자 정보가 없는 http 또는 https 주소여야 합니다.');return `${url.protocol}//${url.host}/*`;}
function setCredentialState(row,saved){const isSaved=!!(typeof saved?.id==='string'&&saved.id.trim()&&typeof saved?.password==='string'&&saved.password);const badge=row.querySelector('[data-credential-state]');badge.textContent=isSaved?'저장됨':'미저장';badge.classList.toggle('is-saved',isSaved);}
async function load(){
  const data=await chrome.storage.local.get([STORAGE_KEY,CREDENTIALS_KEY]);
  $('vendors').value=JSON.stringify(data[STORAGE_KEY]?.vendors||[],null,2);
  const credentials=data[CREDENTIALS_KEY]||{};
  for(const vendor of LOGIN_VENDORS){
    const row=document.querySelector(`.credential-row[data-vendor="${vendor}"]`),saved=credentials[vendor];
    row.querySelector('[data-field="id"]').value=typeof saved?.id==='string'?saved.id:'';
    const password=row.querySelector('[data-field="password"]');password.value='';password.placeholder=saved?.password?'저장된 비밀번호 있음 · 비워두면 삭제':'비밀번호 입력';
    setCredentialState(row,saved);
  }
}
$('save-credentials').onclick=async()=>{
  $('credential-status').textContent='';
  try{
    const data=await chrome.storage.local.get(CREDENTIALS_KEY),credentials={...(data[CREDENTIALS_KEY]||{})};let savedCount=0;
    for(const vendor of LOGIN_VENDORS){
      const row=document.querySelector(`.credential-row[data-vendor="${vendor}"]`),id=row.querySelector('[data-field="id"]').value.trim(),password=row.querySelector('[data-field="password"]').value;
      if(id&&password){credentials[vendor]={id,password};savedCount++;}
      else delete credentials[vendor];
    }
    await chrome.storage.local.set({[CREDENTIALS_KEY]:credentials});
    for(const vendor of LOGIN_VENDORS){const row=document.querySelector(`.credential-row[data-vendor="${vendor}"]`),password=row.querySelector('[data-field="password"]');password.value='';password.placeholder=credentials[vendor]?.password?'저장된 비밀번호 있음 · 비워두면 삭제':'비밀번호 입력';setCredentialState(row,credentials[vendor]);}
    $('credential-status').textContent=`로그인 정보 ${savedCount}곳을 이 브라우저에 저장했습니다. 빈 칸이 있는 거래처의 기존 값은 삭제했습니다.`;
  }catch(error){$('credential-status').textContent=error.message||'로그인 정보를 저장하지 못했습니다.';}
};
$('save').onclick=async()=>{
  $('status').textContent='';
  try{
    const vendors=JSON.parse($('vendors').value||'[]');
    if(!Array.isArray(vendors))throw new Error('최상위 값은 JSON 배열이어야 합니다.');
    for(const vendor of vendors){if(!vendor.name?.trim())throw new Error('모든 도매처에 name을 입력하세요.');if(!vendor.url)throw new Error(`${vendor.name}에 url을 입력하세요.`);if(!vendor.selectors||typeof vendor.selectors!=='object')throw new Error(`${vendor.name}에 selectors 객체를 입력하세요.`);}
    const origins=[...new Set(vendors.map(v=>patternFor(v.url)))];
    const granted=!origins.length||await chrome.permissions.request({origins});
    if(!granted)throw new Error('사이트 권한이 허용되지 않았습니다. 권한을 허용한 뒤 다시 저장하세요.');
    const stored=await chrome.storage.local.get(STORAGE_KEY);const state=stored[STORAGE_KEY]||{jobs:[]};state.vendors=vendors;await chrome.storage.local.set({[STORAGE_KEY]:state});
    $('status').textContent='도매처 설정과 사이트 권한을 저장했습니다.';
  }catch(error){$('status').textContent=error.message||'설정을 저장하지 못했습니다.';}
};
load();
