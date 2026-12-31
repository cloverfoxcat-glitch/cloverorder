// Shared browser scope: helpers. Built together as one classic script.

function todayLocal() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (t) => parts.find((x) => x.type === t)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function displayTodayDate() {
  const dateParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    }).formatToParts(new Date()),
    get = (type) => Number(dateParts.find((part) => part.type === type)?.value);
  const weekday = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    weekday: 'short',
  }).format(new Date());
  return `${get('year')}.${get('month')}.${get('day')} ${weekday}`;
}

function isTodayOrderDate(date) {
  return typeof date === 'string' && date === todayLocal();
}

function insuranceCodeDigits(value) {
  return String(value || '')
    .normalize('NFKC')
    .replace(/\D/g, '')
    .replace(/^0+(?=\d)/, '');
}

function productCodeKey(value) {
  const key = canonical(String(value || '').normalize('NFKC'));
  return /^\d+$/.test(key) ? insuranceCodeDigits(key) : key;
}

function normalizeOrderPack(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .trim();
}

function getDeviceId() {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

function applyDeviceMode() {
  state.deviceMode = 'desktop';
  document.body.dataset.deviceMode = 'desktop';
  updateBottomBar();
}

function isEditableField(element) {
  return (
    element instanceof HTMLElement &&
    element.matches(
      'input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="range"]),textarea,select,[contenteditable="true"]',
    )
  );
}

function isEditingRenderedList(kind) {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !active.matches('input,textarea,select')) return false;
  if (
    active instanceof HTMLInputElement &&
    ['hidden', 'button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'range'].includes(
      active.type,
    )
  )
    return false;
  return kind === 'master'
    ? !!active.closest('#master-rows')
    : !!active.closest('#vendor-cart-groups');
}

function scheduleUiFlush(delay = 500) {
  clearTimeout(state.uiFlushTimer);
  state.uiFlushTimer = setTimeout(() => {
    if (state.composing || Date.now() < state.compositionQuietUntil) {
      scheduleUiFlush(500);
      return;
    }
    if (isEditingRenderedList('master') || isEditingRenderedList('orders')) {
      state.uiFlushTimer = null;
      return;
    }
    const pending = state.deferredRemoteEvents.splice(0);
    for (const event of pending) {
      if (event.kind === 'master') applyMasterEventNow(event.payload);
      else if (event.kind === 'orders') applyOrderEventNow(event.payload);
      else if (event.kind === 'masterRows') replaceMasterRows(event.rows, event.localChangesAfter);
      else if (event.kind === 'orderRows') {
        if (event.generation === state.orderSnapshotGeneration) {
          replaceOrderRows(event.rows, event.localChangesAfter);
          state.syncSnapshotReady = true;
        } else {
          state.syncSnapshotReady = false;
          requestSyncResync();
        }
      }
    }
    if (pending.some((event) => event.kind === 'masterRows')) flushPendingMasterSync();
    if (state.pendingMasterRender) {
      state.pendingMasterRender = false;
      renderMaster(true);
    }
    if (state.pendingOrderRender) {
      state.pendingOrderRender = false;
      renderOrders(true);
    }
    updateBottomBar();
    syncStatus();
  }, delay);
}

function list(value) {
  return Array.isArray(value)
    ? value
        .map(String)
        .map((x) => x.trim())
        .filter(Boolean)
    : String(value || '')
        .split(/[;,|]/)
        .map((x) => x.trim())
        .filter(Boolean);
}

function escapeHtml(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}

function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), 2800);
}

function canonical(value) {
  return String(value || '')
    .toLocaleLowerCase('ko')
    .replace(/[\s\-_,./()\[\]]/g, '');
}

function updateCounts() {
  $('master-count').textContent = state.master.length;
  const empty = $('master-empty');
  if (empty) empty.classList.toggle('hidden', state.master.length > 0);
}

function completedOrderBadge(order) {
  const completedAt = Date.parse(order?.updatedAt || '');
  if (!Number.isFinite(completedAt)) return '장바구니 담기 완료';
  const cutoff = new Date(completedAt);
  cutoff.setHours(14, 0, 0, 0);
  const period = new Date(completedAt) < cutoff ? '오후 2시 이전 완료' : '오후 2시 이후 완료',
    time = new Date(completedAt).toLocaleTimeString('ko-KR', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  return `${period} · ${time}`;
}

function download(name, content, type = 'text/plain;charset=utf-8') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function csvCell(value) {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

function csvRows(rows) {
  return '\ufeff' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
}

function parseCsv(text) {
  const rows = [];
  let row = [],
    cell = '',
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (c !== '\r') cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function headerIndex(headers, names) {
  return headers.findIndex((h) => names.includes(canonical(h)));
}

function parseType(value) {
  const v = canonical(value);
  if (v.includes('최저가') || v === 'lowestprice') return 'lowest_price';
  if (v.includes('자동') || v === 'auto') return 'auto';
  if (v.includes('수동') || v === 'manual') return 'manual';
  return 'unclassified';
}

function isPersistedTextEditor(target) {
  return (
    target instanceof HTMLElement &&
    target.matches(
      '.master-packs,.master-supplier,[data-field="customPack"],[data-field="customSupplier"]',
    )
  );
}

function scheduleFieldCommit(target) {
  if (!isPersistedTextEditor(target) || state.composing) return;
  clearTimeout(state.fieldCommitTimers.get(target));
  state.fieldCommitTimers.set(
    target,
    setTimeout(() => {
      state.fieldCommitTimers.delete(target);
      if (target.isConnected && !state.composing)
        target.dispatchEvent(new Event('change', { bubbles: true }));
    }, 500),
  );
}

function bindCompositionGuards() {
  document.addEventListener('input', (event) => scheduleFieldCommit(event.target));
  document.addEventListener('change', (event) => {
    const timer = state.fieldCommitTimers.get(event.target);
    if (timer) {
      clearTimeout(timer);
      state.fieldCommitTimers.delete(event.target);
    }
  });
  document.addEventListener('compositionstart', (event) => {
    if (!isEditableField(event.target)) return;
    state.composing = true;
    state.composingTarget = event.target;
    clearTimeout(state.uiFlushTimer);
  });
  document.addEventListener('compositionend', (event) => {
    if (!isEditableField(event.target)) return;
    state.composing = false;
    state.composingTarget = null;
    state.compositionQuietUntil = Date.now() + 500;
    if (event.target.id === 'master-search') {
      state.masterPage = 0;
      state.pendingMasterRender = false;
      renderMaster(true);
    }
    scheduleFieldCommit(event.target);
    scheduleUiFlush(500);
  });
  document.addEventListener('focusout', (event) => {
    if (event.target === state.composingTarget) {
      state.composing = false;
      state.composingTarget = null;
    }
    if (isEditableField(event.target)) scheduleUiFlush(500);
  });
}

function handleMasterSearchInput(event) {
  if (event.isComposing || state.composing) {
    state.pendingMasterRender = true;
    return;
  }
  state.masterPage = 0;
  state.pendingMasterRender = false;
  renderMaster(true);
}
