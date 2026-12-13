const STORAGE_KEY='cloverorder.extension.state.v1';
const $=id=>document.getElementById(id);
function patternFor(value){const url=new URL(value);if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw new Error('각 도매처 URL은 사용자 정보가 없는 http 또는 https 주소여야 합니다.');return `${url.protocol}//${url.host}/*`;}
async function load(){const data=await chrome.storage.local.get(STORAGE_KEY);$('vendors').value=JSON.stringify(data[STORAGE_KEY]?.vendors||[],null,2);}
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
