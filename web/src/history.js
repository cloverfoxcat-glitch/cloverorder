// Shared browser scope: history. Built together as one classic script.

function loadCartHistory() {
  try {
    const stored = JSON.parse(localStorage.getItem(CART_HISTORY_KEY) || '[]'),
      rows = Array.isArray(stored)
        ? stored
            .filter(
              (row) =>
                row &&
                Number.isFinite(Number(row.timestamp)) &&
                Date.now() - Number(row.timestamp) < CART_HISTORY_RETENTION_MS,
            )
            .slice(0, CART_HISTORY_MAX_ROWS)
        : [];
    if (rows.length !== (Array.isArray(stored) ? stored.length : 0))
      localStorage.setItem(CART_HISTORY_KEY, JSON.stringify(rows));
    return rows;
  } catch {
    return [];
  }
}

function scheduleCartHistorySave() {
  clearTimeout(cartHistorySaveTimer);
  cartHistorySaveTimer = setTimeout(() => {
    try {
      localStorage.setItem(CART_HISTORY_KEY, JSON.stringify(state.cartHistory));
    } catch {}
  }, 250);
}

function cartHistoryStatus(detail, status, retrying = false, split = false) {
  if (split && status === 'carted') return '분할 담기';
  const message = String(detail || '');
  if (/토큰|token|세션.*만료/i.test(message)) return '토큰 오류';
  if (/타임아웃|timeout|시간(?:이)?\s*초과/i.test(message)) return '시간초과';
  if (/로딩|조회중|iframe.*(?:없|못)/i.test(message)) return '로딩 오류';
  if (status === 'login_required' || /로그인\s*필요|로그인\s*후/i.test(message))
    return '로그인 필요';
  if (/규격\s*(?:불일치|다름)|포장\s*단위\s*(?:불일치|다름)|pack\s*mismatch/i.test(message))
    return '규격 불일치';
  if (/검색.*(?:0\s*건|없(?:습니다|음))|결과.*0\s*건|no\s+results|no\s+data/i.test(message))
    return '검색 0건';
  if (retrying && supplierFallbackReason(message)) return '다음 거래처 전환';
  if (status === 'carted') return '담기 완료';
  return '오류';
}

function appendCartHistory(order, supplier, status, detail, quantity = order?.quantity) {
  const supplierText = String(supplier || '').slice(0, 160),
    timestamp = Date.now(),
    entry = {
      id: crypto.randomUUID(),
      timestamp,
      date: todayLocal(),
      medicineName: String(order?.name || '미확인 품목').slice(0, 180),
      code: String(order?.code || '').slice(0, 80),
      pack: String(order?.pack || '').slice(0, 80),
      quantity: String(quantity ?? ''),
      supplier: supplierText,
      suppliers: DEFAULT_SUPPLIER_PRIORITY.filter(
        (name) => supplierText === name || supplierText.includes(`${name} `),
      ),
      status: String(status || '오류'),
      detail: String(detail || '').slice(0, 1200),
    };
  state.cartHistory = [
    entry,
    ...state.cartHistory.filter(
      (row) => timestamp - Number(row.timestamp) < CART_HISTORY_RETENTION_MS,
    ),
  ].slice(0, CART_HISTORY_MAX_ROWS);
  scheduleCartHistorySave();
  if (document.querySelector('.tab.active')?.dataset.view === 'history') renderCartHistory();
}

function renderCartHistory() {
  renderSupplierFinanceSummary();
  const fromInput = $('history-date-from'),
    toInput = $('history-date-to'),
    supplierInput = $('history-supplier'),
    statusInput = $('history-status'),
    searchInput = $('history-search'),
    rowsNode = $('history-rows'),
    empty = $('history-empty');
  if (!fromInput || !toInput || !rowsNode) return;
  const today = todayLocal(),
    minDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(Date.now() - CART_HISTORY_RETENTION_MS));
  if (!fromInput.value) fromInput.value = today;
  if (!toInput.value) toInput.value = today;
  fromInput.min = minDate;
  fromInput.max = toInput.value || today;
  toInput.min = fromInput.value || minDate;
  toInput.max = today;
  const before = state.cartHistory.length;
  state.cartHistory = state.cartHistory
    .filter(
      (row) =>
        Number.isFinite(Number(row.timestamp)) &&
        Date.now() - Number(row.timestamp) < CART_HISTORY_RETENTION_MS,
    )
    .slice(0, CART_HISTORY_MAX_ROWS);
  if (before !== state.cartHistory.length) scheduleCartHistorySave();
  const selectedFrom = fromInput.value || minDate,
    selectedTo = toInput.value || today,
    selectedSupplier = supplierInput?.value || 'all',
    selectedStatus = statusInput?.value || 'all',
    query = (searchInput?.value || '').normalize('NFKC').toLocaleLowerCase('ko-KR').trim();
  const normalizeSearch = (value) =>
    String(value ?? '')
      .normalize('NFKC')
      .toLocaleLowerCase('ko-KR')
      .replace(/[\s\p{P}\p{S}]/gu, '');
  const searchTerms = query.split(/\s+/).map(normalizeSearch).filter(Boolean);
  const historyDateFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const filtered = state.cartHistory
    .filter((row) => {
      const searchable = normalizeSearch(
        [
          row.medicineName,
          row.code,
          row.pack,
          row.quantity,
          row.supplier,
          ...(row.suppliers || []),
          row.status,
          row.detail,
        ].join(' '),
      );
      const matchesSearch = searchTerms.every((term) => searchable.includes(term)),
        rowDate = row.date || historyDateFormatter.format(new Date(Number(row.timestamp)));
      return (
        rowDate >= selectedFrom &&
        rowDate <= selectedTo &&
        (selectedSupplier === 'all' ||
          (row.suppliers || [row.supplier]).includes(selectedSupplier)) &&
        (selectedStatus === 'all' ||
          (selectedStatus === 'completed' && row.status === '담기 완료') ||
          (selectedStatus === 'split' && row.status === '분할 담기') ||
          (selectedStatus === 'failed' && !['담기 완료', '분할 담기'].includes(row.status))) &&
        matchesSearch
      );
    })
    .sort((a, b) => Number(b.timestamp) - Number(a.timestamp));
  const timeFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const formatTime = (timestamp) => {
    const parts = Object.fromEntries(
      timeFormatter
        .formatToParts(new Date(Number(timestamp)))
        .map((part) => [part.type, part.value]),
    );
    return `${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
  };
  rowsNode.innerHTML = filtered
    .map(
      (row) =>
        `<tr><td class="history-time">${formatTime(row.timestamp)}</td><td><strong>${escapeHtml(row.medicineName)}</strong><small>${escapeHtml(row.code || '보험코드 미등록')} · ${escapeHtml(row.pack || '규격 미등록')} · 요청 ${escapeHtml(row.quantity)}개</small></td><td>${escapeHtml(row.supplier)}</td><td><span class="history-result ${row.status === '담기 완료' ? 'is-complete' : row.status === '분할 담기' ? 'is-split' : 'is-failed'}">${escapeHtml(row.status)}</span></td><td class="history-detail">${escapeHtml(row.detail)}</td></tr>`,
    )
    .join('');
  empty.hidden = filtered.length > 0;
  return filtered;
}

function bindCartHistory() {
  const controls = [
    $('history-date-from'),
    $('history-date-to'),
    $('history-supplier'),
    $('history-status'),
  ];
  controls.forEach((control) => control.addEventListener('change', renderCartHistory));
  $('history-search')?.addEventListener('input', renderCartHistory);
  $('history-copy').onclick = async () => {
    const rows = renderCartHistory() || [],
      text = [
        [
          '시각',
          '약품명',
          '보험코드',
          '규격',
          '요청수량',
          '시도 도매상',
          '결과 상태',
          '상세 사유',
        ].join('\t'),
        ...rows.map((row) => {
          const parts = Object.fromEntries(
            new Intl.DateTimeFormat('en-US', {
              timeZone: 'Asia/Seoul',
              month: '2-digit',
              day: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
              hourCycle: 'h23',
            })
              .formatToParts(new Date(Number(row.timestamp)))
              .map((part) => [part.type, part.value]),
          );
          return [
            `${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`,
            row.medicineName,
            row.code,
            row.pack,
            row.quantity,
            row.supplier,
            row.status,
            row.detail,
          ].join('\t');
        }),
      ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.append(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
    }
    toast(`${rows.length}건 내역을 복사했습니다.`);
  };
  $('history-clear').onclick = () => {
    if (!state.cartHistory.length) return toast('비울 내역이 없습니다.');
    if (!window.confirm('최근 3일 장바구니 처리 내역을 모두 비울까요?')) return;
    state.cartHistory = [];
    scheduleCartHistorySave();
    renderCartHistory();
    toast('내역을 비웠습니다.');
  };
}
