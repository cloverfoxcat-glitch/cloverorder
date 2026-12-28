'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const matcher = require('../matcher-core.js');

const tests = [];
function test(name, run) { tests.push({ name, run }); }

function wholesaleMatcher() {
  const context = vm.createContext({
    CloverOrderMatcher: matcher, console,
    document: {}, window: { addEventListener() {} },
    chrome: { runtime: { onMessage: { addListener() {} } } },
  });
  const source = fs.readFileSync(path.join(__dirname, '..', 'wholesale-content.js'), 'utf8');
  vm.runInContext(source.replace(/\}\)\(\);\s*$/, 'globalThis.testMatcher={matchingUpharmRows,assertUpharmRequestedPack,chooseExactCodeRows,orderPackMatches};})();'), context);
  return context.testMatcher;
}

function upharmRow(pack, stock = 5, code = '693902650') {
  const cells = [code, '', '아셀리온캡슐 100mg', '', pack, '', stock, '', ''].map(value => ({innerText:String(value),querySelector:()=>({disabled:false})}));
  const button = {disabled:false,querySelectorAll:()=>[{getAttribute:()=>'/cart.png'}]};
  return {
    innerText:cells.map(cell=>cell.innerText).join(' '), className:'', matches:()=>false,
    querySelectorAll:()=>cells,
    querySelector:selector=>selector.includes('nth-child(7)')?cells[6]:button,
  };
}

test('단일 보험코드 행이어도 요청 포장과 다르면 거부', () => {
  const result = matcher.matchRows(
    { name: '오메틸큐티렛연질캡슐 (2g/80캡슐)', code: '644309320', pack: '2g/80캡슐' },
    [{ name: '오메틸큐티렛', code: '644309320', pack: '2g*56P', stock: 12 }]
  );
  assert.equal(result.item, undefined);
  assert.equal(result.error, '규격불일치');
});

test('후시메드: 상품명에 같은 중량이 있고 단일 포장 표기면 재고행 선택', () => {
  const result = matcher.matchRows({ name: '후시메드연고 10g', pack: '10g' }, [
    { name: '후시메드연고10G', pack: '1EA', stock: 196 },
    { name: '후시메드연고10G', pack: '1EA', stock: 0, note: '품절' }
  ]);
  assert.equal(result.item?.stock, 196);
});

test('심비코트: 괄호/특수문자 제거와 비율 용량 단계 생성', () => {
  const stages = matcher.searchStages({ name: '심비코트라피헬러 160/4.5 (120회)' });
  assert.equal(stages.full[0], '심비코트라피헬러 160 4 5');
  assert.ok(stages.noDose.some(term => term.includes('심비코트라피헬러')));
  assert.ok(matcher.searchTerms({ name: '심비코트라피헬러 160/4.5 (120회)' }).every(term => !/[()]/.test(term)));
});

test('트리돔: 복수 동일 코드/규격 후보에서 정상행, 재고 우선', () => {
  const result = matcher.matchRows({ name: '트리돔캡슐 50mg', code: '642102520', pack: '100C' }, [
    { name: '트리돔캡슐 50mg', code: '642102520', pack: '100C', stock: 4, note: '특가' },
    { name: '트리돔캡슐 50mg', code: '642102520', pack: '100C', stock: 7 },
    { name: '트리돔캡슐 50mg', code: '642102520', pack: '100C', stock: 0 }
  ]);
  assert.equal(result.item?.stock, 7);
});

test('아셀리온: 제형/숫자 단계 폴백어 생성', () => {
  const stages = matcher.searchStages({ name: '아셀리온캡슐 100mg' });
  assert.ok(stages.full.includes('아셀리온캡슐 100mg'));
  assert.ok(stages.noDose.includes('아셀리온캡슐'));
  assert.ok(stages.core.includes('아셀리온'));
  assert.ok(stages.prefix.some(term => term.startsWith('아셀')));
});

test('포장 문자열: 30C가 300C의 일부로 오인되지 않음', () => {
  const wholesale = fs.readFileSync(path.join(__dirname, '..', 'wholesale-content.js'), 'utf8');
  assert.match(wholesale, /function orderPackInProductName\(name,order\)\s*\{\s*const productPacks=extractPackSpecifications\(name\)/);
  assert.match(wholesale, /productPacks\.some\(productPack=>packEquivalent\(productPack,pack\)\)/);
});

test('아셀리온: 보험코드가 같아도 선택한 규격만 허용', () => {
  const rows = ['30C', '300C'].map((pack, index) => ({name:'아셀리온캡슐 100mg', code:'693902650', pack, stock:index+1}));
  for (const pack of ['30C', '300C']) {
    const order={name:'아셀리온캡슐 100mg',code:'０６９３９０２６５０',pack,packs:['100C','30C','300C']};
    assert.equal(matcher.matchRows(order,rows).item?.pack,pack);
    assert.equal(matcher.matchRows(order,rows.filter(row=>row.pack!==pack)).error,'규격불일치');
  }
  assert.equal(matcher.matchRows({code:'693902650',pack:'100C'},rows).error,'규격불일치');
  assert.equal(matcher.matchRows({code:'693902650',pack:'',packs:['300C']},rows).item,undefined);
  assert.equal(matcher.matchRows({code:'693902650',pack:'30C'},[{...rows[0],stock:0},rows[1]]).error,'재고0품절');
});

test('유팜몰은 요청 포장과 선택 행 포장을 마지막에 다시 확인', () => {
  const wholesale = fs.readFileSync(path.join(__dirname, '..', 'wholesale-content.js'), 'utf8');
  assert.match(wholesale, /function assertUpharmRequestedPack\(row,order\)/);
  assert.match(wholesale, /selectedPack=assertUpharmRequestedPack\(row,order\)/);
  assert.match(wholesale, /잘못된 규격을 담지 않았습니다/);
});

test('신덕 실제 행 매칭·최종 가드: 30C/300C 혼동 및 100C 대체 금지', () => {
  const api = wholesaleMatcher(), rows = [upharmRow('30C'), upharmRow('300C')];
  for (const [index,pack] of ['30C','300C'].entries()) {
    const order={code:'693902650',name:'아셀리온캡슐 100mg',pack,packs:['100C','30C','300C']};
    assert.equal(api.matchingUpharmRows({rows},order).selected,rows[index]);
    assert.equal(api.assertUpharmRequestedPack(rows[index],order),pack);
    assert.equal(api.matchingUpharmRows({rows:[rows[1-index]]},order).selected,null);
    assert.throws(()=>api.assertUpharmRequestedPack(rows[1-index],order),/규격 불일치/);
    const wrongMapping={...order,manualMapping:{vendorName:order.name,vendorPack:rows[1-index].querySelectorAll()[4].innerText}};
    assert.equal(api.matchingUpharmRows({rows},wrongMapping).selected,rows[index]);
  }
  const absent={code:'693902650',name:'아셀리온캡슐 100mg',pack:'100C'};
  assert.equal(api.matchingUpharmRows({rows},absent).selected,null);
  rows.forEach(row=>assert.throws(()=>api.assertUpharmRequestedPack(row,absent),/규격 불일치/));
});

test('신덕: 요청 30C가 품절이면 300C 재고로 대체하지 않음', () => {
  const api=wholesaleMatcher(),rows=[upharmRow('30C',0),upharmRow('300C',100)];
  const result=api.matchingUpharmRows({rows},{code:'693902650',name:'아셀리온캡슐 100mg',pack:'30C'});
  assert.equal(result.selected,null);
  assert.equal(result.zeroStock.length,1);
});

test('보험코드 일치로 누락·불명 규격이나 다른 포장 수량을 허용하지 않음', () => {
  const api=wholesaleMatcher(),order={code:'693902650',name:'아셀리온캡슐 100mg',pack:'30C'};
  assert.equal(api.orderPackMatches('30',order,order.code),true);
  for(const actual of ['300','규격 미확인',''])assert.equal(api.orderPackMatches(actual,order,order.code),false);
  assert.equal(api.orderPackMatches('30캡슐',order,order.code),true);
  assert.throws(()=>api.assertUpharmRequestedPack(upharmRow('300C'),{...order,pack:''}),/규격 불일치/);
});

test('공통 보험코드 선택: 단독 재고도 요청 규격 검사를 통과해야 함', () => {
  const api=wholesaleMatcher(),order={code:'693902650',pack:'30C'};
  const right={code:order.code,pack:'30C',stock:0},wrong={code:order.code,pack:'300C',stock:100};
  const select=rows=>api.chooseExactCodeRows(rows,order,'회귀 테스트',row=>api.orderPackMatches(row.pack,order,row.code));
  assert.equal(select([wrong]).item,undefined);
  assert.equal(select([right,wrong]).item,right);
  assert.equal(select([right,wrong]).outOfStock,true);
  assert.equal(select([{...right,stock:5},wrong]).item.pack,'30C');
});

test('보험코드 검색이 거래처 공통 검색어의 첫 단계이고 이름 폴백이 유지됨', () => {
  const wholesale = fs.readFileSync(path.join(__dirname, '..', 'wholesale-content.js'), 'utf8');
  assert.match(wholesale, /\[\.\.\.\(codeTerm\?\[codeTerm\]:\[\]\),\.\.\.basic,\.\.\.withoutDose,\.\.\.core/);
  assert.match(wholesale, /\[\.\.\.\(codeTerm\?\[codeTerm\]:\[\]\),\.\.\.compact,\.\.\.staged\]/);
});

test('전체 품절은 네 거래처 순환 폴백 완료 후에만 확정', () => {
  const root = path.join(__dirname, '..');
  const background = fs.readFileSync(path.join(root, 'background.js'), 'utf8');
  const web = fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'app.js'), 'utf8');
  assert.match(background, /allFallbackSuppliersAttempted=eligibleComplete&&normalizedPriority\.every/);
  assert.match(background, /finalOrder\.retryable=allFallbackSuppliersAttempted/);
  assert.match(web, /fallbackSequence=currentIndex>=0\?\[\.\.\.priority\.slice\(currentIndex\+1\),\.\.\.priority\.slice\(0,currentIndex\)\]/);
  assert.match(web, /order\.status='전 도매처 품절'/);
});

test('보험코드 불일치는 같은 이름/규격이어도 절대 선택하지 않음', () => {
  const result = matcher.matchRows({ name: '동일약품 10mg', code: '111111111', pack: '30T' }, [
    { name: '동일약품 10mg', code: '222222222', pack: '30T', stock: 99 }
  ]);
  assert.equal(result.item, undefined);
  assert.equal(result.error, '보험코드불일치');
  assert.equal(matcher.insuranceCompatible('111111111', '222222222'), false);
});

test('기본 자동 우선순위는 청원양행 없이 네 거래처로 고정', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
  const declaration = source.match(/const AUTOMATIC_FALLBACK_ORDER\s*=\s*\[([^\]]+)\]/);
  assert.ok(declaration, 'background.js fallback constant exists');
  assert.deepEqual([...declaration[1].matchAll(/'([^']+)'/g)].map(match => match[1]), ['신덕', '지오팜', '티제이팜', '백제약품']);
  assert.deepEqual(matcher.FALLBACK_ORDER, ['신덕', '지오팜', '티제이팜', '백제약품']);
});

test('유팜몰 탭은 SimpleOrder/상품검색 화면에서 메뉴 클릭을 건너뛰고 복구 주입 순서를 유지', () => {
  const root = path.join(__dirname, '..');
  const background = fs.readFileSync(path.join(root, 'background.js'), 'utf8');
  const wholesale = fs.readFileSync(path.join(root, 'wholesale-content.js'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  const vendorScripts = manifest.content_scripts.find(item => item.js.includes('wholesale-content.js')).js;
  assert.ok(vendorScripts.indexOf('matcher-core.js') < vendorScripts.indexOf('wholesale-content.js'));
  assert.match(background, /files:\['matcher-core\.js','wholesale-content\.js'\]/);
  assert.match(background, /Receiving end does not exist/i);
  assert.match(wholesale, /function hasUpharmProductSearch\(\)/);
  assert.match(wholesale, /if \(simpleOrderPage\|\|query\('#list1 tbody'\)\|\|hasUpharmProductSearch\(\)\) return/);
});

test('매칭 팝업은 카드 클릭으로만 열고 탭 연결 복구 실패는 묶음 안내로 전달', () => {
  const root = path.join(__dirname, '..');
  const background = fs.readFileSync(path.join(root, 'background.js'), 'utf8');
  const bridge = fs.readFileSync(path.join(root, 'app-bridge.js'), 'utf8');
  const web = fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'app.js'), 'utf8');
  const disconnected = background.match(/async function notifyVendorTabDisconnected\([\s\S]*?\n\}/)?.[0] || '';
  assert.match(background, /재주입 후에도 수신기가 없습니다/);
  assert.match(disconnected, /APP_VENDOR_TAB_DISCONNECTED/);
  assert.doesNotMatch(disconnected, /reportItemToApp/);
  assert.match(bridge, /CLOVERORDER_VENDOR_TAB_DISCONNECTED/);
  assert.match(web, /if\(openOrderId&&visibleReviews\.length&&!dialog\.open\)dialog\.showModal\(\)/);
  assert.match(web, /renderSupplierMatchReviews\(String\(id\)\);return;/);
  assert.doesNotMatch(web, /if\(pendingSupplierMatchReviews\.length&&!dialog\.open\)dialog\.showModal\(\)/);
});

let failed = 0;
for (const { name, run } of tests) {
  try { run(); process.stdout.write(`✓ ${name}\n`); }
  catch (error) { failed++; process.stderr.write(`✗ ${name}\n${error.stack}\n`); }
}
process.stdout.write(`${tests.length - failed}/${tests.length} matcher regression cases passed\n`);
if (failed) process.exitCode = 1;
