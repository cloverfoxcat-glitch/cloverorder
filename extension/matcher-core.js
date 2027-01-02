(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.CloverOrderMatcher = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Shared by the web bundle and extension. Only derived search/comparison text
  // changes; catalogue/order display names are never assigned here.
  const medicineNames = (() => {
    const pairs = [['TRIPLE','트리플'],['COMBI','콤비'],['FORTE','포르테'],['PLUS','플러스'],['DUO','듀오'],['MAX','맥스'],['MINI','미니'],['PRO','프로'],['HR','에이치알'],['ER','이알'],['SR','에스알'],['XR','엑스알'],['CR','씨알'],['DR','디알'],['OD','오디'],['DS','디에스'],['M','엠'],['F','에프'],['H','에이치'],['S','에스'],['D','디'],['C','씨'],['G','지'],['L','엘'],['V','브이']];
    const latin = new Map(pairs), korean = new Map(pairs.map(([a,b])=>[b,a]));
    const form = /^(?:서방정|서방캡슐|장용정|장용캡슐|구강붕해정|필름코팅정|연질캡슐|캡슐제|캡슐|정제|정|과립|산제|산|시럽|액제|액|주사제|주사|주|연고|크림|겔|젤|패치|흡입제)(?=$|[\s\d()[\]{}.,/+\-])/i;
    const text = value => String(value??'').normalize('NFKC').trim();
    function boundary(source, offset, token) {
      const before=source.slice(0,offset),after=source.slice(offset+token.length);
      // G/L/C following a number are measurement/package units, never name suffixes.
      if(token.length===1&&/\d$/.test(before))return false;
      if(/[a-z]$/i.test(before)&&/^[a-z]/i.test(token))return false;
      return !after||/^[\s\d()[\]{}.,/+\-]/.test(after)||form.test(after);
    }
    function canonicalHangul(value) {
      const source=text(value);
      return source.replace(/에이취알|에이취/g,(token,offset)=>boundary(source,offset,token)?(token==='에이취알'?'에이치알':'에이치'):token);
    }
    function toKorean(value) {
      let source=canonicalHangul(value);
      source=source.replace(/\+/g,(token,offset)=>{
        const left=source.slice(0,offset).trimEnd(),right=source.slice(offset+1).trimStart();
        return /\d\s*(?:mg|mcg|ug|g|ml|l|t|c|%|iu)?$/i.test(left)&&/^\d/.test(right)?token:'플러스';
      });
      return source.replace(/[a-z]+/gi,(token,offset)=>{
        const replacement=latin.get(token.toUpperCase());
        return replacement&&boundary(source,offset,token)?replacement:token;
      });
    }
    const key = value => toKorean(value).toLocaleLowerCase('ko').replace(/[\s()[\]{}_-]/g,'');
    function toLatin(value) {
      const source=canonicalHangul(value),pattern=new RegExp([...korean.keys()].sort((a,b)=>b.length-a.length).join('|'),'g');
      return source.replace(pattern,(token,offset)=>boundary(source,offset,token)?korean.get(token):token);
    }
    function variants(value) {
      const original=text(value);if(!original)return [];
      const canonical=key(original);
      return [...new Set([original,toKorean(original),toLatin(original)])].filter(value=>key(value)===canonical);
    }
    const hasAlias = value => variants(value).length>1||text(value)!==toKorean(value);
    function fallbackQueries(value) {
      const original=text(value),base=original.split(/\d/)[0].replace(/[()[\]{}]/g,' ').replace(/\s+/g,' ').trim();
      if(!hasAlias(base))return [];
      const translated=toKorean(base)!==base?toKorean(base):toLatin(base),stem=toLatin(base).match(/^[가-힣]{2,}/)?.[0]||'';
      return [...new Set([base,translated,stem].filter(term=>term.length>=2))];
    }
    function release(value) {
      const source=toKorean(value),tokens=[];
      for(const match of source.matchAll(/이알|에스알|엑스알|씨알|디알|서방|장용/g)){
        if(['서방','장용'].includes(match[0])?/^(?:정|캡슐)/.test(source.slice(match.index+match[0].length)):boundary(source,match.index,match[0]))tokens.push(match[0]);
      }
      return [...new Set(tokens)].sort().join('|');
    }
    function suffix(value) {
      const base=toLatin(value).split(/\d/)[0].trim(),match=base.match(/([a-z]+)(?=(?:서방정|서방캡슐|장용정|장용캡슐|구강붕해정|필름코팅정|연질캡슐|캡슐제|캡슐|정제|정)?\s*$)/i);
      return match&&latin.has(match[1].toUpperCase())?match[1].toUpperCase():'';
    }
    function searchAliases(name,aliases=[]) {
      const wanted=suffix(name);
      return [...new Set(aliases.map(value=>String(value||'').trim()).filter(Boolean))].filter(value=>{const actual=suffix(value);return (!wanted&&!actual)||wanted===actual;});
    }
    return {key,toKorean,toLatin,variants,hasAlias,fallbackQueries,release,searchAliases};
  })();

  const FALLBACK_ORDER = Object.freeze(['신덕', '지오팜', '티제이팜', '백제약품']);
  const normalizeCode = value => String(value || '').normalize('NFKC').replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  const normalizeText = value => medicineNames.toKorean(value).toLocaleLowerCase('ko').replace(/[\s\p{P}\p{S}]/gu, '');
  function sanitize(value) {
    return String(value || '').normalize('NFKC')
      .replace(/\([^)]*(?:\)|$)|\[[^\]]*(?:\]|$)|\{[^}]*(?:\}|$)/g, ' ')
      .replace(/[()[\]{}]/g, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/연질\s*c\s*$/i, '').replace(/\s+/g, ' ').trim();
  }
  function searchStages(order) {
    const originals = [order?.name, ...medicineNames.searchAliases(order?.name,order?.aliases || [])].map(v => String(v || '').normalize('NFKC').trim()).filter(Boolean);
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
  // A compound pen package may omit volume only with an exact insurance code.
  // Return null outside this narrowly scoped rule; false must never fall back.
  function penPackageSpec(value) {
    const match=String(value||'').normalize('NFKC').match(/^\s*(\d+(?:\.\d+)?)\s*ml\s*[*×]\s*(\d+)\s*pens?\s*$/i);
    return match&&Number(match[1])>0&&Number(match[2])>0?{volume:Number(match[1]),pens:Number(match[2])}:null;
  }
  function penPackageMatch(row,order) {
    const wanted=penPackageSpec(order?.pack);if(!wanted)return null;
    const code=normalizeCode(order?.code);
    if(!/^\d{9}$/.test(code)||/^0+$/.test(code)||normalizeCode(row?.code)!==code)return false;
    const text=[row?.name,row?.pack,row?.rawPack].filter(Boolean).join(' ').normalize('NFKC');
    const pens=[...text.matchAll(/(\d+(?:\.\d+)?)\s*pens?(?![a-z])/gi)].map(m=>Number(m[1]));
    const volumes=[...text.matchAll(/(\d+(?:\.\d+)?)\s*ml(?![a-z])/gi)].map(m=>Number(m[1]));
    return pens.length>0&&pens.every(n=>n===wanted.pens)&&volumes.every(n=>n===wanted.volume);
  }
  function cartPackageMatches(row,order) {
    const pen=penPackageMatch(row,order);
    return pen===null?cartPackKey(row?.pack)===cartPackKey(order?.pack):pen;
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
      const exactPack = exactCode.filter(row => wantedPack && (penPackageMatch(row,order) ?? (packKey(row.pack) === wantedPack)));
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
      if(medicineNames.release(order?.name)!==medicineNames.release(row.name))return false;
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
  const cartNameKey=value=>medicineNames.toKorean(value).toLocaleLowerCase('ko').replace(/\s+/g,'');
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
    return actual.length>=3&&[order?.name,...medicineNames.searchAliases(order?.name,order?.aliases||[])].some(name=>medicineNames.key(strip(name,order?.pack))===medicineNames.key(actual));
  }
  function withCartSelection(order,selection){
    const code=normalizeCode(order?.code),pack=cartPackKey(order?.pack);
    if(!code||!pack||normalizeCode(selection?.code)!==code||!cartPackageMatches(selection,order)||!String(selection?.name||'').trim())return order;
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
    const rows=(snapshot?.rows||[]).filter(row=>cartRowIdentity(row,order)&&cartPackageMatches(row,order)&&(normalizeCode(order?.code)&&normalizeCode(row.code)===normalizeCode(order.code)||cartNameMatches(row,order)));
    return rows.reduce((total,row)=>total+Math.max(0,Number(row.quantity)||0),0)>=quantity;
  }
  function confirmsCartSnapshotAdd(before,after,order){
    const snapshotPack=cartPackKey;
    const code=normalizeCode(order?.code),pack=snapshotPack(order?.pack),quantity=Number(order?.quantity);
    if(!pack||!Number.isInteger(quantity)||quantity<1)return false;
    const identity=row=>cartRowIdentity(row,order);
    const oldRows=(before?.rows||[]).filter(identity),newRows=(after?.rows||[]).filter(identity);
    const allowUnknown=order.selectionVerified===true&&!!code&&oldRows.length<=1&&newRows.length===1&&[...oldRows,...newRows].every(row=>normalizeCode(row.code)===code)&&![...oldRows,...newRows].some(row=>row.pack&&!cartPackageMatches(row,order));
    const matches=row=>cartPackageMatches(row,order)||(!penPackageSpec(order.pack)&&!row.pack&&allowUnknown);
    const sum=rows=>rows.filter(row=>matches(row,rows)).reduce((total,row)=>total+Math.max(0,Number(row.quantity)||0),0);
    return sum(newRows)-sum(oldRows)>=quantity;
  }
  // Isolated rules for the four-supplier comparison route. Regular matching above
  // never calls this namespace.
  const comparison = (() => {
    const validCode = value => { const code=String(value??'').normalize('NFKC').replace(/[\s-]/g,''); return /^\d{9}$/.test(code)&&!/^0+$/.test(code); };
    const singleKitVolume=value=>{
      const raw=String(value||'').normalize('NFKC').toLowerCase().replace(/\s+/g,''),match=raw.match(/^(\d+(?:\.\d+)?)ml(?:\/1kit)?$/);
      return match&&Number(match[1])>0?`${Number(match[1])}ml`:'';
    };
    const topicalName=value=>/네일라카|라카|외용|연고|크림|겔|젤|로션|점안|점이|스프레이|도포|소독|가글|lacquer|topical|lotion|ointment|cream|gel/i.test(String(value||''));
    const packageVolumeConflict=(value,unit)=>{
      const volume=singleKitVolume(pack(unit).split('|')[0]);if(!volume)return false;
      const text=String(value||'').normalize('NFKC');
      if(/\d+(?:\.\d+)?\s*ml\s*\/\s*(?!1\s*kit\b)\d+\s*kit\b/i.test(text))return true;
      return [...text.matchAll(/\d+(?:\.\d+)?\s*ml(?:\s*\/\s*1\s*kit\b)?/gi)].some(match=>{
        const before=text.slice(0,match.index).trimEnd(),after=text.slice(match.index+match[0].length);
        return !/[\/\d.]$/.test(before)&&!/^\s*\//.test(after)&&(singleKitVolume(match[0])!==volume||/[×*+]$/.test(before)||/^\s*[)\]]*\s*[×*+]/.test(after));
      });
    };
    const stripPackageVolume=(value,unit)=>{
      const volume=singleKitVolume(pack(unit).split('|')[0]);if(!volume)return String(value||'');
      return String(value||'').normalize('NFKC').replace(/\d+(?:\.\d+)?\s*ml(?:\s*\/\s*1\s*kit\b)?/gi,(token,offset,text)=>{
        const before=text.slice(0,offset).trimEnd(),after=text.slice(offset+token.length);
        if(singleKitVolume(token)!==volume||/[\/\d.×*+]$/.test(before)||/^\s*(?:\/|[)\]]*\s*[×*+])/.test(after))return token;
        return '';
      });
    };
    const pack = value => {
      const raw=String(value||'').normalize('NFKC').toLowerCase().replace(/\s+/g,'').replace(/\/b$/,'bottle').replace(/\/p$/,'ptp');
      if(!raw)return '';
      if(/[×*]/.test(raw))return raw;
      const container=raw.match(/^(\d+(?:\.\d+)?)(?:bottles?|btls?|병)$/);
      if(container)return `${Number(container[1])}bottle`;
      const ptp=/ptp|blister|블리스터/.test(raw),bottle=/bottles?|btls?|병/.test(raw);
      if(ptp&&bottle)return raw;
      const form=ptp?'ptp':bottle?'bottle':'';
      const base=raw.replace(/ptp|blisters?|블리스터|bottles?|btls?|병/g,'').replace(/[()[\]{}]/g,'').replace(/^[|/,:_-]+|[|/,:_-]+$/g,'');
      const volume=singleKitVolume(base);if(volume)return volume+(form?'|'+form:'');
      const match=base.match(/^(?:(\d+(?:\.\d+)?(?:ug|mcg|µg|μg|mg|g|ml|%)?)\/)?(\d+(?:\.\d+)?)(tablets?|tabs?|t|tb|정제|정|capsules?|caps?|c|cb|캡슐제|캡슐|캡|doses?|회|ml|g|mg|ea|개|v|s|a|p|포|매)$/i);
      if(!match)return raw;
      const unit=match[3],alias=/^(?:tablets?|tabs?|t|tb|정제|정)$/.test(unit)?'t':/^(?:capsules?|caps?|c|cb|캡슐제|캡슐|캡)$/.test(unit)?'c':/^(?:doses?|회)$/.test(unit)?'dose':unit==='개'?'ea':unit;
      return `${Number(match[2])}${alias}${form?'|'+form:''}`;
    };
    const packageSpec=(raw,productName)=>{
      if(/^(?:1\s*)?(?:ea|개|통|병|tube|튜브)$/i.test(String(raw||'').trim())){
        const token=String(productName||'').match(/\d+(?:\.\d+)?\s*(?:tablets?|tabs?|t|정제|정|capsules?|caps?|c|캡슐|doses?|회|mg|g|ml|ea|개|병|v|s|a|p|포|매)\s*[)\]]?\s*$/i)?.[0];
        if(token)return token.replace(/[)\]]/g,'').trim()+(/병/.test(String(raw))?' 병':'');
      }
      return raw;
    };
    const strength=value=>[...String(value||'').normalize('NFKC').toLowerCase().replace(/[µμ]g/g,'ug').matchAll(/\d+(?:\.\d+)?\s*(?:ug|mcg|mg|kg|g|ml|l|iu|%|meq)(?![a-z])/g)].map(m=>m[0].replace(/\s+/g,'').replace(/^\d+(?:\.\d+)?/,n=>String(Number(n)))).sort().join('|');
    const name=(value,unit)=>{
      let text=String(value||'').normalize('NFKC').toLowerCase().replace(/[µμ]g/g,'ug').replace(/(?:\*향|\/퇴장)\s*$/,'');
      text=text.replace(/[([]([^()\[\]]+)[)\]]/g,(token,inside)=>pack(inside)===pack(unit)||pack(inside)===pack(unit).split('|')[0]?'':token);
      text=text.replace(/\s*[([]?\s*\d+(?:\.\d+)?\s*(?:tablets?|tabs?|t|tb|정제병|정병|정제|정|capsules?|caps?|c|cb|캡슐제병|캡슐병|캡슐제|캡슐|캡|doses?|회|ml|mg|g|ea|개|병|v|s|a|p|포|매)\s*[)\]]?\s*$/i,token=>pack(token.replace(/[()[\]]/g,''))===pack(unit)||pack(token.replace(/[()[\]]/g,''))===pack(unit).split('|')[0]?'':token);
      return medicineNames.toKorean(text).replace(/(?:\*향|\/퇴장)\s*$/,'').replace(/mcg/g,'ug').replace(/(\d+(?:\.\d+)?)\s*(ug|mg|g|ml|iu|%)/g,(_,number,unit)=>`${Number(number)}${unit}`).replace(/[^\p{L}\p{N}.%/]/gu,'').replace(/정제$/,'정');
    };
    const sameName=(item,order)=>{
      const requestedStrength=strength(name(order.name,order.pack));
      if(requestedStrength!==strength(name(item.name,item.pack)))return false;
      const actual=name(item.name,item.pack);
      return actual.length>=2&&[order.name,...(order.aliases||[])].some(value=>name(value,order.pack)===actual);
    };
    // Geo's list appends manufacturer/package labels and can omit strength.
    // Keep this adapter evidence separate from every other supplier's matching.
    const geoInfo=(item,order,{provisional=false}={})=>{
      const packageVolumeName=topicalName(order.name)||topicalName(item.name);
      const clean=(value,unit,company)=>{
        let text=String(value||'').normalize('NFKC').trim().replace(/^\*+/,'');
        const full=String(company||'').normalize('NFKC').split(/[([]/,1)[0].trim(),stem=full.replace(/(?:제약|약품)(?:주식회사|㈜)?$/,'');
        for(const label of [...new Set([full,stem])].filter(label=>label.length>=2)){
          if(text.endsWith(' '+label))text=text.slice(0,-label.length).trim();
        }
        const companySuffix=text.match(/\s+([^()[\]\s]+)\s*$/);
        if(companySuffix&&company&&manufacturerCompatible(companySuffix[1],company))text=text.slice(0,companySuffix.index).trim();
        text=text.replace(/(?:\s+(?:비급여|급여)|[([](?:비급여|급여|생산중단|품절)[)\]])\s*$/g,'').trim();
        const container=[...text.matchAll(/[([]\s*(병|b|ptp|p)\s*[)\]]/gi)].map(m=>/^(병|b)$/i.test(m[1])?'bottle':'ptp');
        const unitText=String(unit||'').normalize('NFKC');
        if(/병|bottles?|btls?|\/b\b/i.test(unitText))container.push('bottle');
        if(/ptp|blister|\/p\b/i.test(unitText))container.push('ptp');
        text=text.replace(/[([]\s*(병|b|ptp|p)\s*[)\]]/gi,'').trim();
        const unitKey=pack(unitText.replace(/\/[bp]\b/gi,'')).split('|')[0];
        const volumeConflict=packageVolumeName&&packageVolumeConflict(text,unitText);
        if(packageVolumeName)text=stripPackageVolume(text,unitText).trim();
        const suffix=text.match(/\d+(?:\.\d+)?\s*(?:tablets?|tabs?|t|정|capsules?|caps?|c|캡슐|ml|g|회|doses?)\s*$/i)?.[0];
        if(suffix&&pack(suffix)===unitKey&&!/\/\s*$/.test(text.slice(0,-suffix.length)))text=text.slice(0,-suffix.length).trim();
        const dose=strength(text),base=name(text.replace(/\d+(?:\.\d+)?\s*(?:ug|mcg|µg|μg|mg|kg|g|ml|l|iu|%|meq)(?![a-z])/gi,''),'');
        return {base,strength:dose,pack:unitKey,volumeConflict,container:[...new Set(container)].sort().join('|')};
      };
      const actual=clean(item.name,item.rawPack||item.pack,item.company),wanted=clean(order.name,order.pack,''),
        exactCode=validCode(order.code)&&normalizeCode(item.code)===normalizeCode(order.code),
        nameAllowed=!validCode(order.code)||order.comparisonCodeEmpty===true||!(Number(order.insurancePrice)>0),
        strengthMissing=!!wanted.strength&&!actual.strength&&!exactCode;
      let reason='';
      if(actual.volumeConflict||wanted.volumeConflict)reason='포장 용량 또는 KIT 수량 불일치';
      else if(!wanted.pack||actual.pack!==wanted.pack)reason='해당 규격 없음';
      else if(actual.container.includes('|')||wanted.container&&actual.container!==wanted.container)reason='요청 용기 불일치 또는 용기 미확인';
      else if(!exactCode&&(!nameAllowed||!actual.base||actual.base!==wanted.base))reason='품명·제형·복합제 불일치';
      else if(wanted.strength&&actual.strength&&wanted.strength!==actual.strength)reason='함량 불일치';
      else if(strengthMissing&&!provisional)reason='후보 확인 필요: 함량 미확인';
      return {...actual,wanted,exactCode,strengthMissing,matches:!reason,reason};
    };
    const geoDetailPack=value=>String(value||'').normalize('NFKC').replace(/\s*\/\s*(?:일반|전문)\s*-\s*(?:비보험|보험|비급여|급여)(?:\s+(?:오[·ㆍ]?남용(?:의약품)?|향정|마약|주의))*\s*$/,'').trim();
    const geoIdentity=(item,order)=>{
      const evidence=item.geo;if(!evidence?.detailVerified||pack(item.pack)!==pack(order.pack)||name(item.name,item.pack)!==name(order.name,order.pack))return false;
      const source=geoInfo({name:evidence.sourceName,pack:evidence.sourcePack,company:evidence.company,code:item.code},order,{provisional:true}),
        detail=geoInfo({name:evidence.detailName,pack:geoDetailPack(evidence.detailPack),company:evidence.company,code:item.code},order,{provisional:true});
      if(!source.matches||!detail.matches||source.base!==detail.base||source.pack!==detail.pack)return false;
      if(source.container&&detail.container&&source.container!==detail.container)return false;
      if(source.strength&&detail.strength&&source.strength!==detail.strength)return false;
      if(source.strengthMissing&&detail.strengthMissing&&!(item.catalog?.strengthOmitted&&item.catalog.observedStrengths?.every(dose=>!dose||dose===source.wanted.strength)))return false;
      if(evidence.sourceProductCode&&evidence.sourceProductCode!==evidence.productCode)return false;
      return true;
    };
    const containerOf=order=>{
      const explicit=geoInfo({name:order.name,pack:order.pack},order,{provisional:true}).wanted.container;
      return explicit||order.comparisonContainer||(order.preferredContainer==='any'?'':order.preferredContainer)||'';
    };
    const catalogOrder=order=>({...order,pack:containerOf(order)&&!geoInfo({name:order.name,pack:order.pack},order,{provisional:true}).wanted.container?`${order.pack} ${containerOf(order)}`:order.pack});
    const manufacturerKey=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/주식회사|유한회사|\(주\)|\(유\)|㈜/g,'').split(/[([]/,1)[0].replace(/약품|제약|코리아|[\s\p{P}\p{S}]/gu,'');
    const manufacturerCompatible=(left,right)=>{const a=manufacturerKey(left),b=manufacturerKey(right);return a===b||Math.min(a.length,b.length)>=2&&(a.startsWith(b)||b.startsWith(a));};
    const catalogIdentity=(item,order)=>{
      const meta=item.catalog;if(!meta)return false;
      const source=geoInfo({name:meta.sourceName,pack:meta.sourcePack,company:meta.company,code:item.code},catalogOrder(order),{provisional:true});
      if(!source.matches||source.container!==meta.container)return false;
      if(order.manufacturer&&meta.company&&!manufacturerCompatible(order.manufacturer,meta.company))return false;
      if(source.strengthMissing&&(!meta.strengthOmitted||!Array.isArray(meta.observedStrengths)||meta.observedStrengths.some(dose=>dose&&dose!==source.wanted.strength)))return false;
      if(item.geo)return geoIdentity(item,order);
      return name(item.name,item.pack)===name(meta.sourceName,meta.sourcePack)&&pack(item.pack)===pack(meta.sourcePack);
    };
    function catalogSelect(items,order,options){
      const requested=catalogOrder(order),infos=items.map(item=>({item,info:geoInfo({...item,name:item.catalog?.sourceName||item.name,rawPack:item.catalog?.sourcePack||item.rawPack||item.pack,company:item.company||item.catalog?.company},requested,{provisional:true})})),
        sameBase=infos.filter(({info})=>info.base&&info.base===info.wanted.base),observed=[...new Set(sameBase.map(({info})=>info.strength).filter(Boolean))].sort(),
        exact=validCode(order.code)&&items.some(item=>normalizeCode(item.code)===normalizeCode(order.code));
      let strengthAmbiguous=false;
      const prepared=infos.filter(({info,item})=>info.matches&&(!exact||normalizeCode(item.code)===normalizeCode(order.code))).map(({item,info})=>{
        const doses=item.catalog?.observedStrengths||observed;
        if(info.strengthMissing&&doses.some(dose=>dose&&dose!==info.wanted.strength)){strengthAmbiguous=true;return null;}
        if(order.manufacturer&&item.company&&!manufacturerCompatible(order.manufacturer,item.company))return null;
        return {...item,catalog:{sourceName:item.catalog?.sourceName||item.name,sourcePack:item.catalog?.sourcePack||item.rawPack||item.pack,company:item.company||item.catalog?.company||'',container:info.container,strengthOmitted:info.strengthMissing,observedStrengths:doses,rule:info.strengthMissing?'strength_omitted_single_match':'exact_catalog_match'}};
      }).filter(Boolean);
      const candidates=infos.map(({item,info})=>({...summary(item),container:info.container,excludedReason:info.reason||(order.manufacturer&&item.company&&!manufacturerCompatible(order.manufacturer,item.company)?'제조사 불일치':''),...(prepared.find(row=>row.catalog?.sourceName===item.name&&row.catalog?.sourcePack===(item.rawPack||item.pack))?.catalog?.strengthOmitted?{matchRule:'strength_omitted_single_match'}:{})}));
      const desired=containerOf(order),otherContainerInStock=!!desired&&infos.some(({item,info})=>info.container&&info.container!==desired&&info.pack===info.wanted.pack&&(info.base===info.wanted.base||info.exactCode)&&(!info.wanted.strength||!info.strength||info.wanted.strength===info.strength)&&(!info.strengthMissing||observed.every(dose=>dose===info.wanted.strength))&&(!order.manufacturer||!item.company||manufacturerCompatible(order.manufacturer,item.company))&&Number(item.stock)>0&&item.orderable!==false);
      const base={status:'ok',kind:items.length?'pack_unavailable':'empty',rawRowCount:options.rawCount??items.length,parsedRowCount:items.length,candidates,otherContainerInStock};
      if(strengthAmbiguous)return {error:'후보 확인 필요: 함량 생략 행과 다른 함량 후보가 함께 있습니다.',check:{...base,status:'failed',kind:'strength_ambiguous'}};
      if(!prepared.length){if((options.rawCount??items.length)>0&&!items.some(item=>item.name&&item.pack))return {error:'읽기 실패: 상품 행 텍스트·규격 없음',check:{...base,status:'failed',kind:'read_failed'}};return {error:items.length?'해당 규격 또는 안전한 품명 후보 없음':'검색0건',check:base};}
      const groups=new Map();for(const item of prepared){const key=item.catalog.container;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(item);}
      const results=[...groups.values()].map(group=>select(group,{...order,catalogPolicy:0,...(options.pricePending?{comparisonSelection:null}:{})},options)),failed=results.find(result=>result.check.status==='failed'),eligible=results.filter(result=>result.item);
      if(failed)return {...failed,check:{...failed.check,candidates,otherContainerInStock}};
      if(eligible.length>1)return {error:'기본 용기 지정 필요: 병(B) / PTP(P) 후보를 분리 확인하세요.',check:{...base,kind:'container_options',containerOptions:eligible.map(result=>({...summary(result.item),codeLookupEmpty:order.comparisonCodeEmpty===true}))}};
      const result=eligible[0]||results[0];return {...result,check:{...result.check,candidates,otherContainerInStock,containerOptions:eligible.map(result=>summary(result.item))}};
    }
    const identity=(item,order)=>{
      if(item.catalog)return catalogIdentity(item,order);
      if(item.geo)return geoIdentity(item,order);
      const pen=penPackageMatch(item,order);
      if(pen!==null)return pen;
      if(!pack(order.pack)||pack(item.pack)!==pack(order.pack))return false;
      return validCode(order.code)&&normalizeCode(item.code)===normalizeCode(order.code) ||
        ((!validCode(order.code)||order.comparisonCodeEmpty===true)&&sameName(item,order));
    };
    const summary=item=>({company:String(item.company||'').slice(0,100),name:String(item.name||'').slice(0,120),code:String(item.code||'').slice(0,20),pack:String(item.pack||'').slice(0,60),price:Number.isFinite(item.price)?item.price:null,stock:Number.isFinite(item.stock)?item.stock:null,orderable:item.orderable!==false,...(item.geo?{geo:item.geo}:{}),...(item.catalog?{catalog:item.catalog}:{})});
    function select(items,order,{rawCount=items.length,pricePending=false}={}) {
      if(order.catalogPolicy===1)return catalogSelect(items,order,{rawCount,pricePending});
      const parsed=items.map(item=>({...item,pack:packageSpec(item.pack,item.name)})).filter(item=>String(item.name||'').trim()&&String(item.pack||'').trim());
      const check={status:'ok',kind:'no_match',rawRowCount:rawCount,parsedRowCount:parsed.length,candidates:items.slice(0,40).map(summary)};
      if(rawCount>0&&!parsed.length)return {error:'읽기 실패: 화면 행은 있으나 상품명·규격을 읽지 못했습니다.',check:{...check,status:'failed',kind:'read_failed'}};
      if(!rawCount)return {error:'검색0건',check:{...check,kind:'empty'}};
      const hasExactCode=validCode(order.code)&&parsed.some(item=>normalizeCode(item.code)===normalizeCode(order.code));
      let matching=parsed.filter(item=>identity(item,order)&&(!hasExactCode||normalizeCode(item.code)===normalizeCode(order.code)));
      // A valid requested code is always preferred over a name fallback.
      const exact=matching.filter(item=>validCode(order.code)&&normalizeCode(item.code)===normalizeCode(order.code));
      if(exact.length)matching=exact;
      if(!matching.length){
        const sameDrug=parsed.some(item=>hasExactCode?normalizeCode(item.code)===normalizeCode(order.code):(!validCode(order.code)||order.comparisonCodeEmpty===true)&&sameName(item,order));
        return sameDrug?{error:'해당 규격 없음',check:{...check,kind:'pack_unavailable',reason:'해당 규격 없음'}}:{error:'품명·함량·제형·요청 포장규격 일치 행 없음',check};
      }
      const possible=matching.filter(item=>item.orderable!==false&&item.stock!==0);
      if(possible.some(item=>!Number.isFinite(item.stock)))return {error:'읽기 실패: 일치 행의 재고를 확인하지 못했습니다.',check:{...check,status:'failed',kind:'stock_unreadable'}};
      const stocked=possible.filter(item=>item.stock>=Number(order.quantity||1));
      if(!stocked.length)return {error:'재고0품절 또는 요청 수량 재고 부족',check:{...check,kind:'out_of_stock'}};
      if(!pricePending&&stocked.some(item=>item.price===null||item.price===undefined))return {error:'단가 읽기 실패: 일치 재고 행의 단가가 비어 있거나 파싱되지 않았습니다.',check:{...check,status:'failed',kind:'price_unreadable'}};
      const eligible=pricePending?stocked:stocked.filter(item=>Number.isFinite(item.price)&&item.price>0);
      if(!eligible.length)return {error:'유효 단가 없음',check:{...check,kind:'invalid_price'}};
      if(eligible.length!==1)return {error:'후보 확인 필요: 동일 품명·함량·제형·포장 후보가 여러 개입니다.',check:{...check,status:'failed',kind:'ambiguous'}};
      const item=eligible[0],selection={...summary(item),codeLookupEmpty:order.comparisonCodeEmpty===true};
      if(order.comparisonSelection){
        const expected=order.comparisonSelection;
        if(expected.catalog&&(!item.catalog||expected.catalog.container!==item.catalog.container||!manufacturerCompatible(expected.catalog.company,item.catalog.company)))return {error:'선정 후 용기·제조사 변경: 재비교 필요',check:{...check,status:'failed',kind:'quote_changed'}};
        if(expected.geo&&(!item.geo||expected.geo.productCode!==item.geo.productCode||expected.geo.sourceProductCode!==item.geo.sourceProductCode))return {error:'지오팜 선정 후 제품코드 변경: 재비교 필요',check:{...check,status:'failed',kind:'quote_changed'}};
        if(normalizeCode(expected.code)!==normalizeCode(item.code)||name(expected.name,expected.pack)!==name(item.name,item.pack)||pack(expected.pack)!==pack(item.pack)||(!pricePending&&expected.price!==item.price))return {error:'최저가 선정 후 상품·규격·단가 변경: 재비교 필요',check:{...check,status:'failed',kind:'quote_changed'}};
      }
      return {item,method:'공통 비교 전용 정확 매칭',check:{...check,kind:'offer',selection}};
    }
    function cartOrder(order){
      const selected=order.commonComparison&&order.comparisonComplete===true&&order.comparisonSelection;
      return selected?{...order,name:name(selected.geo||selected.catalog?order.name:selected.name,selected.geo||selected.catalog?order.pack:selected.pack),aliases:[],code:selected.code||'',pack:pack(order.pack),selectionVerified:true}:order;
    }
    const cartRawPackage=row=>{
      const raw=String(row.rawPack||''),forms=[/\/b\b|\(\s*b\s*\)|병|bottles?|btls?/i.test(raw)?'bottle':'',/\/p\b|\(\s*p\s*\)|ptp|blister/i.test(raw)?'ptp':''].filter(Boolean).join(' ');
      return `${row.pack||''} ${forms}`.trim();
    };
    function cartRow(row,order){
      if(!order.commonComparison||penPackageSpec(order.pack))return row;
      const selected=order.comparisonSelection;
      if(selected?.catalog){
        const actual=geoInfo({...row,rawPack:cartRawPackage(row),company:selected.catalog.company},catalogOrder(order),{provisional:true}),source=geoInfo({name:selected.catalog.sourceName,pack:selected.catalog.sourcePack,company:selected.catalog.company,code:selected.code},catalogOrder(order),{provisional:true});
        const same=catalogIdentity(selected,order)&&actual.matches&&actual.base===source.base&&actual.pack===source.pack&&actual.container===source.container&&(!actual.strength||!source.strength||actual.strength===source.strength);
        return {...row,name:same?name(order.name,order.pack):row.name,pack:same?pack(order.pack):'unverified-catalog-package'};
      }
      if(selected?.geo){
        const actual=geoInfo({...row,rawPack:cartRawPackage(row),company:selected.geo.company},order,{provisional:true}),source=geoInfo({name:selected.geo.sourceName,pack:selected.geo.sourcePack,company:selected.geo.company,code:selected.code},order,{provisional:true});
        const same=geoIdentity(selected,order)&&actual.matches&&actual.base===source.base&&actual.pack===source.pack&&actual.container===source.container&&(!actual.strength||!source.strength||actual.strength===source.strength);
        return {...row,name:same?name(order.name,order.pack):row.name,pack:same?pack(order.pack):'unverified-geo-package'};
      }
      const raw=String(row.rawPack||''),forms=[/ptp|blister|블리스터/i.test(raw)?'ptp':'',/bottles?|btls?|병/i.test(raw)?'bottle':''].filter(Boolean).join(' ');
      // Cart name/spec columns may be combined. Keep the parsed quantity, but
      // carry explicit container evidence into the comparison-only proof.
      const actualPack=/[×*]/.test(raw)?raw:`${packageSpec(row.pack,row.name)} ${forms}`.trim();
      return {...row,name:name(row.name,actualPack),pack:pack(actualPack)};
    }
    function rowIdentity(row,order){if(!order.commonComparison)return cartRowIdentity(row,order);return cartRowIdentity(cartRow(row,order),cartOrder(order));}
    function confirms(before,after,order){
      if(!order.commonComparison)return confirmsCartSnapshotAdd(before,after,order);
      if(order.comparisonComplete!==true||!order.comparisonSelection)return false;
      const transform=snapshot=>({...snapshot,rows:(snapshot?.rows||[]).map(row=>cartRow(row,order))});
      return confirmsCartSnapshotAdd(transform(before),transform(after),cartOrder(order));
    }
    return {validCode,pack,packageSpec,name,strength,sameName,identity,summary,select,cartOrder,rowIdentity,confirms,geoInfo,geoIdentity,geoDetailPack,catalogIdentity,catalogSelect,containerOf};
  })();
  return { medicineNames, penPackageSpec, penPackageMatch, comparison, FALLBACK_ORDER, normalizeCode, sanitize, searchStages, searchTerms, insuranceCompatible, selectCandidates, matchRows, failureKind, canTryNextSupplier, transientSearchFailure, withCartSelection, cartRowIdentity, cartSnapshotHasQuantity, confirmsCartSnapshotAdd };
});
