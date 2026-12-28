const $ = id => document.getElementById(id);
const labels = { waiting: '대기', searching: '검색중', carted: '담기완료', failed: '실패', login_required: '로그인 필요', manual_review: '수동 확인 필요' };
const failureLabels={search_empty:'검색 0건',code_mismatch:'코드 불일치',pack_mismatch:'규격 불일치',match_not_found:'일치 행 없음',token_error:'토큰 오류',timeout:'시간초과',loading_error:'로딩 오류',out_of_stock:'재고 0',stock_shortage:'재고 부족',cart_unconfirmed:'담기 확인 필요'};
function itemStatusLabel(item){return ['failed','manual_review','login_required'].includes(item.status)?failureLabels[item.failureKind]||labels[item.status]:labels[item.status]||item.status;}
function safe(value) { const el=document.createElement('span');el.textContent=String(value??'');return el.innerHTML; }
function render(state={vendors:[],jobs:[]}) {
  const jobs=state.jobs||[];const total=jobs[0]?.groups?.flatMap(g=>g.orders||[]).length||0;
  $('queue-summary').textContent=total?`최근 작업 ${total}개 항목`:'진행 중인 작업이 없습니다.';
  $('jobs').innerHTML=jobs.length?jobs.map(job=>`<section class="job"><div class="job-head">주문 전달<small>${new Date(job.createdAt).toLocaleString('ko-KR')}</small></div>${job.groups.map(group=>`<div class="vendor">${safe(group.supplier)} · ${safe(labels[group.status]||'대기')}</div>${group.message?`<div class="vendor">${safe(group.message)}</div>`:''}${group.orders.map(item=>`<article class="item"><div><strong>${safe(item.name)}</strong><small>${safe(item.pack)} · ${safe(item.quantity)}개</small>${item.message?`<small>${safe(item.message)}</small>`:''}</div><span class="badge ${safe(item.status)}">${safe(itemStatusLabel(item))}</span></article>`).join('')}`).join('')}</section>`).join(''):'<div class="empty"><strong>아직 받은 주문이 없습니다.</strong><small>웹 앱에서 승인한 수동주문을 전달하세요.</small></div>';
}
async function refresh() { try { render(await chrome.runtime.sendMessage({type:'GET_STATE'})); } catch { $('queue-summary').textContent='확장프로그램 상태를 읽지 못했습니다.'; } }
$('settings').onclick=()=>chrome.runtime.openOptionsPage();
$('refresh').onclick=refresh;
chrome.storage.onChanged.addListener(refresh);
refresh();
