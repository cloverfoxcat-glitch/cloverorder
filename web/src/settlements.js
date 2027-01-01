// Supplier settlement metadata is separate from order prices and insurance prices.
function settlementSuppliers() {
  return [...DEFAULT_SUPPLIER_PRIORITY, EXCLUSIVE_SUPPLIER];
}

function settlementNumber(value) {
  if (!['number', 'string'].includes(typeof value)) return 0;
  const number = Number(String(value).normalize('NFKC').replace(/,/g, '').trim());
  return Number.isFinite(number) && number >= 0 && number <= Number.MAX_SAFE_INTEGER ? Math.floor(number) : 0;
}

function settlementMoney(value) {
  return `₩${settlementNumber(value).toLocaleString('ko-KR')}`;
}

function settlementDay(value) {
  if (value === 'end') return 'end';
  const day = Number(value);
  return Number.isInteger(day) && day >= 1 && day <= 31 ? day : null;
}

function settlementDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return '';
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : '';
}

function settlementMonthDay(year, month, day) {
  const end = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, day === 'end' ? end : Math.min(day, end))).toISOString().slice(0, 10);
}

function settlementPeriod(closeDay, today = todayLocal()) {
  const date = settlementDate(today) || todayLocal(),
    [year, month] = date.split('-').map(Number),
    close = settlementDay(closeDay);
  if (close === null) return { periodStart: `${date.slice(0, 7)}-01`, periodEnd: settlementMonthDay(year, month - 1, 'end') };
  let periodEnd = settlementMonthDay(year, month - 1, close), endMonth = month - 1;
  // Closing day is inclusive; the next day starts the next cycle.
  if (date > periodEnd) { endMonth++; periodEnd = settlementMonthDay(year, endMonth, close); }
  const previousEnd = settlementMonthDay(year, endMonth - 1, close),
    start = new Date(`${previousEnd}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() + 1);
  return { periodStart: start.toISOString().slice(0, 10), periodEnd };
}

function settlementPaymentDate(paymentDay, today = todayLocal()) {
  const day = settlementDay(paymentDay);
  if (day === null) return '';
  const date = settlementDate(today) || todayLocal(), [year, month] = date.split('-').map(Number),
    current = settlementMonthDay(year, month - 1, day);
  return date <= current ? current : settlementMonthDay(year, month, day);
}

function normalizeSupplierFinance(value) {
  const result = { settings: {}, ledgers: {} };
  for (const supplier of settlementSuppliers()) {
    for (const kind of ['settings', 'ledgers']) {
      const entry = value?.[kind]?.[supplier];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const version = settlementNumber(entry.version), actor = String(entry.actor || '').slice(0, 160);
      if (kind === 'settings') {
        result.settings[supplier] = { paymentDay: settlementDay(entry.paymentDay), cycleCloseDay: settlementDay(entry.cycleCloseDay), dailyLimit: settlementNumber(entry.dailyLimit), version, actor };
      } else {
        const periodStart = settlementDate(entry.periodStart), periodEnd = settlementDate(entry.periodEnd),
          fetchedAt = Number.isFinite(Date.parse(entry.fetchedAt)) ? new Date(entry.fetchedAt).toISOString() : '',
          numeric = ['number', 'string'].includes(typeof entry.amount) && String(entry.amount).trim() !== '' && Number.isFinite(Number(String(entry.amount).replace(/,/g, ''))) && Number(String(entry.amount).replace(/,/g, '')) >= 0,
          valid = entry.status === 'ok' && numeric && periodStart && periodEnd && periodStart <= periodEnd && fetchedAt && entry.source === 'vendor_ledger';
        result.ledgers[supplier] = { status: valid ? 'ok' : entry.status === 'error' || entry.status === 'ok' ? 'error' : 'unfetched', amount: valid ? settlementNumber(entry.amount) : null,
          periodStart, periodEnd, fetchedAt, source: 'vendor_ledger', inputMethod: entry.inputMethod === 'manual' ? 'manual' : 'extension', version, actor };
      }
    }
  }
  return result;
}

function supplierFinanceKey(roomKey = loadSyncConfig().roomKey) {
  return `cloverorder.supplier-finance.v1:${roomKey}`;
}

function loadSupplierFinance(roomKey = loadSyncConfig().roomKey) {
  try { return normalizeSupplierFinance(JSON.parse(localStorage.getItem(supplierFinanceKey(roomKey)) || '{}')); }
  catch { return normalizeSupplierFinance(null); }
}

function mergeSupplierFinanceValues(...values) {
  const result = { settings: {}, ledgers: {} };
  for (const value of values) {
    const normalized = normalizeSupplierFinance(value);
    for (const kind of ['settings', 'ledgers']) for (const [supplier, incoming] of Object.entries(normalized[kind])) {
      const current = result[kind][supplier];
      if (!current || incoming.version > current.version || incoming.version === current.version &&
          JSON.stringify([incoming.actor, incoming]) > JSON.stringify([current.actor, current])) result[kind][supplier] = incoming;
    }
  }
  return normalizeSupplierFinance(result);
}

function mergeSupplierFinance(incoming) {
  const remote = normalizeSupplierFinance(incoming),
    merged = mergeSupplierFinanceValues(state.supplierFinance, loadSupplierFinance(state.syncConfig.roomKey), remote),
    changed = JSON.stringify(merged) !== JSON.stringify(state.supplierFinance);
  localStorage.setItem(supplierFinanceKey(state.syncConfig.roomKey), JSON.stringify(merged));
  state.supplierFinance = merged;
  return { changed, needsWriteBack: JSON.stringify(merged) !== JSON.stringify(remote) };
}

function settlementSettings(supplier) {
  return normalizeSupplierFinance(state.supplierFinance).settings[supplier] || { paymentDay: null, cycleCloseDay: null, dailyLimit: 0 };
}

function settlementLedger(supplier, today = todayLocal()) {
  const period = settlementPeriod(settlementSettings(supplier).cycleCloseDay, today),
    saved = normalizeSupplierFinance(state.supplierFinance).ledgers[supplier];
  if (saved?.status === 'ok' && saved.periodStart === period.periodStart && saved.periodEnd === period.periodEnd) return saved;
  return { ...period, status: saved?.status === 'error' ? 'error' : 'unfetched', amount: null, fetchedAt: '', source: 'vendor_ledger' };
}

function settlementOrders() {
  const byId = new Map();
  for (const order of [...(state.monthOrders || []), ...state.orders]) {
    if (order && !order.deleted_at && !state.orderTombstones.has(String(order.id))) byId.set(order.id, order);
  }
  return [...byId.values()].filter(order => !isGloballyOutOfStock(order));
}

function settlementAppTotal(orders) {
  let total = 0, unknown = 0;
  for (const order of orders) {
    const price = orderPrice(order), quantity = settlementNumber(order.quantity);
    total = settlementNumber(total + settlementNumber(price?.price) * quantity);
    if (!price) unknown++;
  }
  return { total, unknown };
}

function settlementDaily(supplier, today = todayLocal()) {
  const sum = settlementAppTotal(settlementOrders().filter(order => order.workDate === today && normalizeOrderSupplier(order.supplier) === supplier)),
    limit = settlementSettings(supplier).dailyLimit, exceeded = limit > 0 && sum.total > limit,
    percent = limit > 0 ? Math.min(Number.MAX_SAFE_INTEGER, Math.floor(sum.total / limit * 100)) : 0;
  return { ...sum, limit, exceeded, remaining: Math.max(0, limit - sum.total), over: Math.max(0, sum.total - limit), percent,
    label: !limit ? '한도없음' : exceeded ? '한도초과' : `${percent}%` };
}

function settlementPeriodLabel(period) {
  return `${period.periodStart} ~ ${period.periodEnd}`;
}

function settlementConfirmedAt(ledger) {
  if (!ledger.fetchedAt) return '';
  return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ledger.fetchedAt));
}

function settlementTabFooter(supplier) {
  const ledger = settlementLedger(supplier), daily = settlementDaily(supplier),
    ledgerLabel = ledger.status === 'ok' ? `원장 ${settlementMoney(ledger.amount)}` : '원장 미조회';
  return `<span class="supplier-finance-line"><span title="${escapeHtml(`${ledgerLabel} · ${settlementPeriodLabel(ledger)}`)}">${ledgerLabel}</span><span class="${daily.exceeded ? 'finance-over' : ''}" title="오늘 앱 주문액 ${settlementMoney(daily.total)} · ${daily.limit ? `일 한도 ${settlementMoney(daily.limit)}` : '한도 없음'}${daily.unknown ? ` · 금액 미확인 ${daily.unknown}건` : ''}">${daily.label}</span></span>`;
}

function settlementWorkBadges(supplier) {
  const ledger = settlementLedger(supplier), daily = settlementDaily(supplier),
    limitLabel = !daily.limit ? '일 한도 없음' : daily.exceeded ? `일 한도 초과 ${settlementMoney(daily.over)}` : `일 한도 잔여 ${settlementMoney(daily.remaining)}`,
    ledgerLabel = ledger.status === 'ok' ? `거래내역 ${settlementMoney(ledger.amount)}${ledger.inputMethod === 'manual' ? ' · 수동 확인' : ''}` : '거래내역 미조회';
  return `<div class="supplier-finance-status"><span class="finance-badge ${daily.exceeded ? 'finance-over' : ''}">${limitLabel}${daily.unknown ? ' · 금액 미확인 있음' : ''}</span><span class="finance-badge" title="${escapeHtml(ledger.status === 'error' ? '조회 실패 · 원장 재확인 필요' : settlementConfirmedAt(ledger))}">${ledgerLabel} (${settlementPeriodLabel(ledger)})</span>${daily.limit ? `<progress class="finance-limit-progress ${daily.exceeded ? 'is-over' : ''}" value="${Math.min(100, daily.percent)}" max="100" aria-label="일일 한도 사용률 ${daily.percent}%"></progress>` : ''}</div>`;
}

function renderSupplierFinanceSummary() {
  const target = $('supplier-finance-summary');
  if (!target) return;
  const suppliers = settlementSuppliers(), ledgers = suppliers.map(supplier => settlementLedger(supplier)),
    known = ledgers.filter(ledger => ledger.status === 'ok'),
    ledgerTotal = known.reduce((total, ledger) => settlementNumber(total + ledger.amount), 0),
    daily = suppliers.map(supplier => settlementDaily(supplier)),
    todayTotal = daily.reduce((total, entry) => settlementNumber(total + entry.total), 0),
    unknown = daily.reduce((total, entry) => total + entry.unknown, 0);
  target.innerHTML = `<div class="finance-summary-heading"><div><h2>거래처 정산 · 일일 한도</h2><p class="small">원장 누적액과 앱 주문액은 별도 집계입니다. 원장 미조회·실패·기간 불일치 금액은 합계에서 제외합니다.</p></div><button type="button" class="button secondary" data-open-finance-settings>정산·한도 설정</button></div><div class="finance-summary-cards"><article><span>거래처 거래내역 확인 합계</span><strong>${known.length ? settlementMoney(ledgerTotal) : '미조회'}</strong><small>${known.length} / ${suppliers.length}곳 확인 · 거래처별 누적기간 기준</small></article><article><span>오늘 앱 내 주문 합계</span><strong>${settlementMoney(todayTotal)}</strong><small>${todayLocal()} · 대기 + 완료${unknown ? ` · 금액 미확인 ${unknown}건 제외` : ''}</small></article><article class="${daily.some(entry => entry.exceeded) ? 'finance-over' : ''}"><span>일일 한도 초과 거래처</span><strong>${daily.filter(entry => entry.exceeded).length}곳</strong><small>경고만 표시 · 자동 주문 차단 없음</small></article></div><div class="finance-table-wrap"><table class="finance-summary-table"><thead><tr><th>거래처</th><th>결제일</th><th>누적 주문기간</th><th>거래처 거래내역 누적액</th><th>오늘 앱 주문액</th><th>일 한도 · 상태</th></tr></thead><tbody>${suppliers.map((supplier, index) => {
    const settings = settlementSettings(supplier), ledger = ledgers[index], day = daily[index];
    return `<tr><th>${escapeHtml(supplier)}${supplier === EXCLUSIVE_SUPPLIER ? '<small>4곳 비교 제외 · 정산 포함</small>' : ''}</th><td>${settings.paymentDay === 'end' ? '매월 말일' : settings.paymentDay ? `매월 ${settings.paymentDay}일` : '미설정'}${settings.paymentDay ? `<small>다음 ${settlementPaymentDate(settings.paymentDay)}</small>` : ''}</td><td>${settlementPeriodLabel(ledger)}<small>${settings.cycleCloseDay === null ? '달력월 기준' : `마감 ${settings.cycleCloseDay === 'end' ? '말일' : settings.cycleCloseDay + '일'} · 월말 보정`}</small></td><td>${ledger.status === 'ok' ? `<strong>${settlementMoney(ledger.amount)}</strong><small>${settlementConfirmedAt(ledger)}${ledger.inputMethod === 'manual' ? ' · 수동 확인' : ' · 조회'}</small>` : `미조회${ledger.status === 'error' ? '<small>조회 실패 · 재확인 필요</small>' : ''}`}</td><td>${settlementMoney(day.total)}${day.unknown ? `<small>금액 미확인 ${day.unknown}건 제외</small>` : ''}</td><td class="${day.exceeded ? 'finance-over' : ''}">${day.limit ? `${settlementMoney(day.limit)} · ${day.label}<small>${day.exceeded ? `초과 ${settlementMoney(day.over)}` : `잔여 ${settlementMoney(day.remaining)}`}</small>` : '한도없음'}</td></tr>`;
  }).join('')}</tbody></table></div>`;
  target.querySelector?.('[data-open-finance-settings]')?.addEventListener('click', openSupplierFinanceSettings);
}

function settlementDayOptions(selected, emptyLabel) {
  return `<option value="">${emptyLabel}</option>${Array.from({ length: 31 }, (_, index) => index + 1).map(day => `<option value="${day}" ${day === selected ? 'selected' : ''}>${day}일</option>`).join('')}<option value="end" ${selected === 'end' ? 'selected' : ''}>말일</option>`;
}

function openSupplierFinanceSettings() {
  const target = $('supplier-finance-settings');
  if (!target) return;
  target.innerHTML = settlementSuppliers().map((supplier, index) => {
    const settings = settlementSettings(supplier), ledger = settlementLedger(supplier);
    return `<fieldset class="finance-setting-row" data-finance-supplier="${escapeHtml(supplier)}"><legend>${escapeHtml(supplier)}</legend><div class="finance-setting-fields"><label>매월 결제일<select data-finance-payment>${settlementDayOptions(settings.paymentDay, '미설정')}</select></label><label>누적기간 마감일<select data-finance-close>${settlementDayOptions(settings.cycleCloseDay, '달력월 (기본)')}</select></label><label>하루 한도 (원)<input data-finance-limit type="number" min="0" step="1" inputmode="numeric" value="${settings.dailyLimit || ''}" placeholder="빈칸·0 = 한도없음" /></label></div><small class="finance-setting-period">누적기간 <span data-finance-period>${settlementPeriodLabel(ledger)}</span></small><details><summary>거래처 원장값 수동 확인 · 선택</summary><p class="small">거래처 거래내역에서 확인한 누적액만 입력하세요. 앱 주문액은 자동 입력하지 않습니다.</p><div class="finance-ledger-input"><label for="finance-ledger-${index}">원장 누적액 (원)</label><input id="finance-ledger-${index}" data-finance-ledger type="number" min="0" step="1" inputmode="numeric" value="${ledger.status === 'ok' ? ledger.amount : ''}" placeholder="미조회" /><button type="button" class="button secondary" data-finance-reset>미조회 초기화</button></div><small>확인 상태: ${ledger.status === 'ok' ? `원장 ${settlementMoney(ledger.amount)} · ${settlementConfirmedAt(ledger)}` : '미조회'} · 저장 버튼을 누르면 적용됩니다.</small></details></fieldset>`;
  }).join('');
  target.querySelectorAll('[data-finance-supplier]').forEach(row => {
    row.dataset.originalSettings = JSON.stringify(settlementSettings(row.dataset.financeSupplier));
    const close = row.querySelector('[data-finance-close]'), input = row.querySelector('[data-finance-ledger]');
    Object.assign(input.dataset, settlementPeriod(close.value));
    close.onchange = () => {
      row.querySelector('[data-finance-period]').textContent = settlementPeriodLabel(settlementPeriod(close.value));
      const saved = normalizeSupplierFinance(state.supplierFinance).ledgers[row.dataset.financeSupplier], period = settlementPeriod(close.value);
      Object.assign(input.dataset, period);
      input.value = saved?.status === 'ok' && saved.periodStart === period.periodStart && saved.periodEnd === period.periodEnd ? saved.amount : '';
      delete input.dataset.dirty;
    };
    input.oninput = () => { input.dataset.dirty = 'true'; };
    row.querySelector('[data-finance-reset]').onclick = () => { input.value = ''; input.dataset.dirty = 'true'; };
  });
  $('supplier-finance-dialog').dataset.room = state.syncConfig.roomKey;
  $('supplier-finance-form').onsubmit = saveSupplierFinanceForm;
  $('settings-dialog')?.close();
  $('supplier-finance-dialog').showModal();
}

function saveSupplierFinanceForm(event) {
  event.preventDefault();
  if ($('supplier-finance-dialog').dataset.room !== state.syncConfig.roomKey) { toast('동기화 방이 바뀌었습니다. 정산 설정을 다시 열어주세요.'); return; }
  const finance = mergeSupplierFinanceValues(state.supplierFinance, loadSupplierFinance(state.syncConfig.roomKey));
  let version = Math.max(0, ...Object.values(finance.settings).map(entry => entry.version), ...Object.values(finance.ledgers).map(entry => entry.version));
  let periodConflict = false;
  const revision = () => ({ version: ++version, actor: `${getDeviceId()}:${crypto.randomUUID()}` });
  $('supplier-finance-settings').querySelectorAll('[data-finance-supplier]').forEach(row => {
    const supplier = row.dataset.financeSupplier,
      draft = { paymentDay: settlementDay(row.querySelector('[data-finance-payment]').value), cycleCloseDay: settlementDay(row.querySelector('[data-finance-close]').value), dailyLimit: settlementNumber(row.querySelector('[data-finance-limit]').value) },
      original = JSON.parse(row.dataset.originalSettings),
      current = finance.settings[supplier] || { paymentDay: null, cycleCloseDay: null, dailyLimit: 0 },
      settings = Object.fromEntries(Object.keys(draft).map(key => [key, draft[key] === original[key] ? current[key] : draft[key]]));
    if (Object.keys(settings).some(key => settings[key] !== current[key])) finance.settings[supplier] = { ...settings, ...revision() };
    const input = row.querySelector('[data-finance-ledger]');
    const period = settlementPeriod(settings.cycleCloseDay);
    if (input.dataset.dirty === 'true' && input.value.trim() !== '' &&
        (input.dataset.periodStart !== period.periodStart || input.dataset.periodEnd !== period.periodEnd)) periodConflict = true;
    if (input.dataset.dirty === 'true') finance.ledgers[supplier] = { status: input.value.trim() === '' ? 'unfetched' : 'ok', amount: input.value.trim() === '' ? null : settlementNumber(input.value),
      ...settlementPeriod(settings.cycleCloseDay), fetchedAt: new Date().toISOString(), source: 'vendor_ledger', inputMethod: 'manual', ...revision() };
  });
  if (periodConflict) { toast('누적기간이 변경됐습니다. 설정을 다시 열어 원장값을 확인해주세요.'); return; }
  try {
    localStorage.setItem(supplierFinanceKey(state.syncConfig.roomKey), JSON.stringify(finance));
    localStorage.setItem(SUPPLIER_PRIORITY_UPDATED_KEY, new Date().toISOString());
  } catch { toast('저장 공간 부족으로 정산 설정을 저장하지 못했습니다.'); return; }
  state.supplierFinance = finance;
  renderVendorCartGroups(readyCartOrders());
  renderSupplierFinanceSummary();
  $('supplier-finance-dialog').close();
  toast('정산·한도 설정을 저장했습니다.');
  if (state.syncClient) void syncSupplierSettingsToSupabase().then(ok => { if (!ok) toast('이 기기에 저장했습니다. 동기화 연결 후 다시 확인해주세요.'); });
}
