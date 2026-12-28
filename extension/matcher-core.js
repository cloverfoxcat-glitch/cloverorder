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
    const stages = searchStages(order), code = String(order?.code || '').trim();
    return [...new Set([...(code ? [code] : []), ...stages.full, ...stages.noDose, ...stages.core, ...stages.prefix, ...(customTerms || [])].map(sanitize).filter(Boolean))];
  }
  function insuranceCompatible(requested, actual) {
    const wanted = normalizeCode(requested), found = normalizeCode(actual);
    return !wanted || !found || wanted === found;
  }
  function packKey(value) {
    return String(value || '').normalize('NFKC').toLocaleLowerCase('en').replace(/[\s×]/g, '*').replace(/[^\p{L}\p{N}*/.]/gu, '');
  }
  function isStocked(item) { return !(item?.stock === 0 || item?.stock === '0'); }
  function isAselionPackCandidate(order, actualPack) {
    const code=normalizeCode(order?.code),isAselion=code?code==='693902650':normalizeText(order?.name).startsWith(normalizeText('아셀리온캡슐'));
    const requestedPack=normalizeText(order?.pack),pack=normalizeText(actualPack);
    return isAselion&&requestedPack==='100c'&&/^(?:30|300)(?:c|캡슐(?:제)?)$/.test(pack);
  }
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
    const wantedCode = normalizeCode(order?.code), wantedPack = packKey(order?.pack || (order?.packs || [])[0]);
    const eligible = (rows || []).filter(row => insuranceCompatible(wantedCode, row.code));
    if (wantedCode) {
      const exactCode = eligible.filter(row => normalizeCode(row.code) === wantedCode);
      const stocked = exactCode.filter(isStocked);
      if (stocked.length === 1) return { item: stocked[0], reason: 'exact-code-single-stocked' };
      const packMatches = stocked.filter(row => wantedPack && packKey(row.pack) === wantedPack);
      if (packMatches.length) return { item: selectCandidates(packMatches), reason: 'exact-code-pack-stocked' };
      if (exactCode.length && !stocked.length) return { error: '재고0품절' };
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
  return { FALLBACK_ORDER, normalizeCode, sanitize, searchStages, searchTerms, insuranceCompatible, selectCandidates, isAselionPackCandidate, matchRows };
});
