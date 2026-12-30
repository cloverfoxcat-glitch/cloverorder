(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.CloverOrderMatcher = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const FALLBACK_ORDER = Object.freeze(['신덕', '지오팜', '티제이팜', '백제약품']);
  const normalizeCode = value => String(value || '').normalize('NFKC').replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  const normalizeText = value => String(value || '').normalize('NFKC').toLocaleLowerCase('ko').replace(/[\s\p{P}\p{S}]/gu, '');
  function sanitize(value) {
    return String(value || '').normalize('NFKC')
      .replace(/\([^)]*(?:\)|$)|\[[^\]]*(?:\]|$)|\{[^}]*(?:\}|$)/g, ' ')
      .replace(/[()[\]{}]/g, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/연질\s*c\s*$/i, '').replace(/\s+/g, ' ').trim();
  }
  function searchStages(order) {
    const originals = [order?.name, ...(order?.aliases || [])].map(v => String(v || '').normalize('NFKC').trim()).filter(Boolean);
    const full = originals.map(sanitize).filter(Boolean);
    const noDose = full.map(value => value
      .replace(/\d+(?:[.,]\d+)?\s*\/\s*\d+(?:[.,]\d+)?\s*(?:mcg|μg|µg|ug|㎍|mg|kg|g|ml|㎖|l|iu|%|meq)(?![a-z가-힣])/gi, ' ')
      .replace(/\d+(?:[.,]\d+)?\s*(?:mcg|μg|µg|ug|㎍|mg|kg|g|ml|㎖|l|iu|%|meq)(?![a-z가-힣])/gi, ' ')
      .replace(/\d+(?:[.,]\d+)?\s*\/\s*\d+(?:[.,]\d+)?/g, ' ')
      .replace(/\d+(?:[.,]\d+)?\s*\//g, ' ')
      .replace(/[^가-힣ㄱ-ㅎㅏ-ㅣa-z\s]/gi, ' ').replace(/\s+/g, ' ').trim()).filter(v => Array.from(v).length >= 2);
    const core = noDose.map(value => value.replace(/(?:정제병|정병|정제|연질캡슐|연질c|캡슐제병|캡슐병|캡슐제|캡슐|흡입제|시럽|액제|액|산제|산|주사제|주사|주|연고|크림|패치|정)$/i, '').trim()).filter(v => Array.from(v).length >= 2);
    const prefix = core.flatMap(value => [4, 3].map(n => Array.from(value.replace(/\s/g, '')).slice(0, n).join(''))).filter(Boolean);
    return { full: [...new Set(full)], noDose: [...new Set(noDose)], core: [...new Set(core)], prefix: [...new Set(prefix)] };
  }
  function searchTerms(order, customTerms = []) {
    const stages = searchStages(order), code = normalizeCode(order?.code);
    return [...new Set([...(code ? [code] : []), ...stages.full, ...stages.noDose, ...stages.core, ...stages.prefix, ...(customTerms || [])].map(sanitize).filter(Boolean))];
  }
  function failureKind(detail, status = '') {
    const text = String(detail?.message || detail || '');
    if (/신덕 검색 응답 순서 오류/.test(text)) return 'search_stale';
    if (/담기 전 기준 수량을 저장하지 못해 중복 방지를 위해 담기를 중단했습니다/.test(text)) return 'cart_preflight';
    if (/토큰|token|세션.*만료|session.*expir/i.test(text)) return 'token_error';
    if (status === 'login_required' || /로그인(?:이)?\s*필요|로그인\s*화면|login\s*required/i.test(text)) return 'login_required';
    if (/타임아웃|timeout|시간(?:이)?\s*초과|초\s*안에.*사라지지|로딩이\s*끝나지/i.test(text)) return 'timeout';
    if (/검색 응답 오류|조회중|로딩|불러오지\s*못|iframe.*(?:없|못)|검색\s*(?:입력|버튼|결과\s*테이블).*(?:없|못)|화면.*확인.*못/i.test(text)) return 'loading_error';
    if (/실패사유\s*:\s*재고0품절|재고\s*0|재고\s*없|품절|out\s*of\s*stock|sold\s*out/i.test(text)) return 'out_of_stock';
    if (/재고\s*부족|신청\s*수량이\s*재고\s*수량보다\s*큽니다/i.test(text)) return 'stock_shortage';
    if (/실패사유\s*:\s*보험코드불일치|보험\s*코드.*불일치|기준가\s*코드.*불일치/i.test(text)) return 'code_mismatch';
    if (/실패사유\s*:\s*규격불일치|규격.*불일치|함량.*불일치|포장.*불일치/i.test(text)) return 'pack_mismatch';
    if (/검색0건|검색(?:건수)?\s*[:：]?\s*0\s*건|검색.*결과.*없|no\s*results|no\s*data/i.test(text)) return 'search_empty';
    if (/일치.*(?:없|찾지\s*못)|일치행없음|후보.*여러/i.test(text)) return 'match_not_found';
    if (/장바구니.*(?:확인|반영|응답)|담기.*확인/i.test(text)) return 'cart_unconfirmed';
    return 'unknown';
  }
  function canTryNextSupplier(detail) {
    if (/티제이팜 검색 미확인.*동일 탭 재검색 차단/.test(String(detail?.message || detail || ''))) return true;
    return ['out_of_stock','stock_shortage','search_empty','code_mismatch','pack_mismatch','match_not_found'].includes(failureKind(detail));
  }
  function transientSearchFailure(error) {
    return ['timeout','token_error','loading_error'].includes(failureKind(error));
  }
  function insuranceCompatible(requested, actual) {
    const wanted = normalizeCode(requested), found = normalizeCode(actual);
    return !wanted || wanted === found;
  }
  function packKey(value) {
    return String(value || '').normalize('NFKC').toLocaleLowerCase('en').replace(/[\s×]/g, '*').replace(/[^\p{L}\p{N}*/.]/gu, '');
  }
  function isStocked(item) { return !(item?.stock === 0 || item?.stock === '0'); }
  function selectCandidates(items) {
    const available = (items || []).filter(isStocked);
    if (!available.length) return null;
    const flagged = /반품불가|임박|유효|특가|할인|단기/i;
    const ordinary = available.filter(item => !flagged.test(`${item.vendorNote || ''} ${item.note || ''} ${item.name || ''}`));
    const pool = ordinary.length ? ordinary : available;
    const numeric = pool.filter(item => Number.isFinite(Number(item.stock)) && item.stock !== '' && item.stock !== null && item.stock !== undefined);
    return numeric.length === pool.length ? numeric.reduce((best, item) => Number(item.stock) > Number(best.stock) ? item : best, pool[0]) : pool[0];
  }
  function matchRows(order, rows) {
    const wantedCode = normalizeCode(order?.code), wantedPack = packKey(order?.pack);
    const eligible = (rows || []).filter(row => insuranceCompatible(wantedCode, row.code));
    if (wantedCode) {
      const exactCode = eligible.filter(row => normalizeCode(row.code) === wantedCode);
      const exactPack = exactCode.filter(row => wantedPack && packKey(row.pack) === wantedPack);
      const packMatches = exactPack.filter(isStocked);
      if (packMatches.length) return { item: selectCandidates(packMatches), reason: 'exact-code-pack-stocked' };
      if (exactPack.length && !packMatches.length) return { error: '재고0품절' };
      if (exactCode.length) return { error: '규격불일치' };
      return { error: '보험코드불일치' };
    }
    const wantedNames = [order?.name, ...(order?.aliases || [])].map(normalizeText).filter(Boolean);
    const isSingleUnit = value => /^(?:1\s*)?(?:ea|개|통|병|tube|튜브)$/i.test(String(value || '').normalize('NFKC').replace(/\s+/g, ''));
    const strengthTokens = value => [...String(value || '').normalize('NFKC').toLocaleLowerCase('en').matchAll(/\d+(?:[.,]\d+)?\s*(?:mcg|μg|µg|ug|㎍|mg|kg|g|ml|㎖|l|iu|%|meq)/gi)].map(m => m[0].replace(/\s+/g, '').replace(',', '.'));
    const candidates = eligible.filter(row => {
      const nameMatches = wantedNames.some(name => {
        const actual = normalizeText(row.name);
        return actual.includes(name) || name.includes(actual);
      });
      const exactPack = !wantedPack || packKey(row.pack) === wantedPack;
      const unitWithExactStrength = isSingleUnit(row.pack) && wantedNames.some(name => {
        const base = name.replace(/\d+(?:[.,]\d+)?(?:mcg|μg|µg|ug|㎍|mg|kg|g|ml|㎖|l|iu|%|meq)/gi, '');
        const actual = normalizeText(row.name), wantedStrength = strengthTokens(order?.name).concat(strengthTokens(order?.pack));
        return base.length >= 3 && actual.includes(base) && wantedStrength.length > 0 && wantedStrength.every(token => actual.includes(normalizeText(token)));
      });
      return nameMatches && (exactPack || unitWithExactStrength);
    });
    const picked = selectCandidates(candidates);
    return picked ? { item: picked, reason: 'name-pack-stocked' } : { error: candidates.length ? '재고0품절' : '일치행없음' };
  }
  const cartNameKey=value=>String(value||'').normalize('NFKC').toLocaleLowerCase('ko').replace(/\s+/g,'');
  function cartPackKey(value){
    const key=packKey(String(value||'').replace(/\s+/g,''));
    const dose=key.match(/(?:^|\/)(\d+(?:\.\d+)?)(?:doses?|회)$/i);
    if(dose)return `${Number(dose[1])}dose`;
    const match=key.match(/^(\d+(?:\.\d+)?)(t|tb|tab|tabs|tablet|tablets|정|정제|정병|정제병|c|cb|cap|caps|capsule|capsules|캡|캡슐|캡슐제|캡슐병|캡슐제병|ml|㎖|g|mg)$/i);
    if(!match)return key;
    const unit=/^(?:t|tb|tab|tabs|tablet|tablets|정|정제|정병|정제병)$/i.test(match[2])?'t':/^(?:c|cb|cap|caps|capsule|capsules|캡|캡슐|캡슐제|캡슐병|캡슐제병)$/i.test(match[2])?'c':match[2]==='㎖'?'ml':match[2];
    return `${Number(match[1])}${unit}`;
  }
  function cartNameMatches(row,order){
    const flag=value=>value.replace(/(?:[*＊](?:향정신성|향정|향)|[([](?:전문|일반|급여|비급여|향정|향)[)\]])$/,'');
    const strip=(name,pack)=>{
      let value=flag(cartNameKey(name));const suffix=cartNameKey(pack);
      if(suffix&&value.endsWith(suffix))value=value.slice(0,-suffix.length);
      else {const token=value.match(/(\d+(?:\.\d+)?)(?:tablets?|tabs?|t|tb|capsules?|caps?|c|cb|정제병|정병|정제|정|캡슐제병|캡슐병|캡슐제|캡슐|ml|mg|g)$/i)?.[0];if(token&&cartPackKey(token)===cartPackKey(pack))value=value.slice(0,-token.length);}
      return flag(value);
    };
    const actual=strip(row?.name,row?.pack);
    return actual.length>=3&&[order?.name,...(order?.aliases||[])].some(name=>strip(name,order?.pack)===actual);
  }
  function withCartSelection(order,selection){
    const code=normalizeCode(order?.code),pack=cartPackKey(order?.pack);
    if(!code||!pack||normalizeCode(selection?.code)!==code||cartPackKey(selection?.pack)!==pack||!String(selection?.name||'').trim())return order;
    return {...order,aliases:[...new Set([...(order.aliases||[]),String(selection.name).trim()])]};
  }
  function cartRowIdentity(row,order){
    const code=normalizeCode(order?.code),actual=normalizeCode(row?.code);
    if(actual)return code?actual===code:cartNameMatches(row,order);
    return order?.selectionVerified===true&&cartNameMatches(row,order);
  }
  function cartSnapshotHasQuantity(snapshot,order){
    const quantity=Number(order?.quantity),pack=cartPackKey(order?.pack);
    if(!pack||!Number.isInteger(quantity)||quantity<1)return false;
    const rows=(snapshot?.rows||[]).filter(row=>cartRowIdentity(row,order)&&cartPackKey(row.pack)===pack&&(normalizeCode(order?.code)&&normalizeCode(row.code)===normalizeCode(order.code)||cartNameMatches(row,order)));
    return rows.reduce((total,row)=>total+Math.max(0,Number(row.quantity)||0),0)>=quantity;
  }
  function confirmsCartSnapshotAdd(before,after,order){
    const snapshotPack=cartPackKey;
    const code=normalizeCode(order?.code),pack=snapshotPack(order?.pack),quantity=Number(order?.quantity);
    if(!pack||!Number.isInteger(quantity)||quantity<1)return false;
    const identity=row=>cartRowIdentity(row,order);
    const oldRows=(before?.rows||[]).filter(identity),newRows=(after?.rows||[]).filter(identity);
    const allowUnknown=order.selectionVerified===true&&!!code&&oldRows.length<=1&&newRows.length===1&&[...oldRows,...newRows].every(row=>normalizeCode(row.code)===code)&&![...oldRows,...newRows].some(row=>row.pack&&snapshotPack(row.pack)!==pack);
    const matches=row=>snapshotPack(row.pack)===pack||(!row.pack&&allowUnknown);
    const sum=rows=>rows.filter(row=>matches(row,rows)).reduce((total,row)=>total+Math.max(0,Number(row.quantity)||0),0);
    return sum(newRows)-sum(oldRows)>=quantity;
  }
  return { FALLBACK_ORDER, normalizeCode, sanitize, searchStages, searchTerms, insuranceCompatible, selectCandidates, matchRows, failureKind, canTryNextSupplier, transientSearchFailure, withCartSelection, cartRowIdentity, cartSnapshotHasQuantity, confirmsCartSnapshotAdd };
});
