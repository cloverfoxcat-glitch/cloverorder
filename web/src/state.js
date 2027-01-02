// Shared browser scope: state. Built together as one classic script.

const MASTER_KEY = 'cloverorder.master.v1';

const MASTER_ROOM_PREFIX = 'cloverorder.master.room.v1:';

const MASTER_ROOM_CURRENT_KEY = 'cloverorder.master.room.current.v1';

const SYNC_CONFIG_KEY = 'cloverorder.supabase.config.v1';

const ORDER_CACHE_PREFIX = 'cloverorder.orders.cache.v1:';

const ORDER_OUTBOX_PREFIX = 'cloverorder.orders.outbox.v1:';

const ORDER_TOMBSTONE_PREFIX = 'cloverorder.orders.deleted.v1:';

const ORDER_DELETE_PENDING_PREFIX = 'cloverorder.orders.delete-pending.v1:';

const CART_REQUESTS_KEY = 'cloverorder.cart-requests.v1';

const CART_REQUEST_TTL_MS = 10 * 60 * 1000;

const DEVICE_KEY = 'cloverorder.device.id.v1';

const SERIAL_PORT_INFO_KEY = 'cloverorder.serial-port-info.v1';

const SERIAL_BAUD_RATE_KEY = 'cloverorder.serial-baud-rate.v1';

const SUPPLIER_RULES_KEY = 'cloverorder.supplier-rules.v1';

const SUPPLIER_PRIORITY_KEY = 'cloverorder.supplier-priority.v1';

const SUPPLIER_PRIORITY_VERSION_KEY = 'cloverorder.supplier-priority.version.v1';

const SUPPLIER_PRIORITY_UPDATED_KEY = 'cloverorder.supplier-priority.updated.v1';

const BARCODE_PACKS_KEY = 'cloverorder.barcode-packs.v1';

const BARCODE_PACK_VERIFIED_KEY = 'cloverorder.barcode-pack-verified.v1';

const PRODUCT_MANUFACTURERS_KEY = 'cloverorder.product-manufacturers.v1';

const PACK_PRODUCT_SETTINGS_KEY = 'cloverorder.pack-product-settings.v1';

const UNIT_PRICES_KEY = 'cloverorder.unit-prices.v1';

const SUPPLIER_MATCH_MAPPINGS_KEY = 'cloverorder.supplier-match-mappings.v1';

const MANUAL_WHOLESALERS_KEY = 'cloverorder.manual-wholesalers.v1';

const CART_HISTORY_KEY = 'cloverorder.cart-history.v1';

const CART_HISTORY_RETENTION_MS = 3 * 24 * 60 * 60 * 1000;

const CART_HISTORY_MAX_ROWS = 1000;

const SUPPLIER_PRIORITY_VERSION = '4';

const SUPPLIER_SETTINGS_MIGRATED_KEY = 'cloverorder.supplier-settings.master-migrated.v2';

const SUPPLIER_SETTINGS_PRODUCT_ID = '00000000-0000-4000-8000-00000000c10e';

const SUPPLIER_SETTINGS_MARKER = 'cloverorder.supplier-settings.v1';

const FALLBACK_SUPPLIERS = ['신덕', '지오팜', '티제이팜', '백제약품'];

const DEFAULT_SUPPLIER_PRIORITY = [...FALLBACK_SUPPLIERS];

const EXCLUSIVE_SUPPLIER = '청원양행';

const DEFAULT_SUPABASE_URL = 'https://ktxnfcltlxzpsxkyrvdn.supabase.co';

const $ = (id) => document.getElementById(id);

const ORDER_TYPES = {
  unclassified: '미분류',
  auto: '자동(3초ERP)',
  manual: '수동(거래처 담기)',
  lowest_price: '거래처 4곳 최저가 비교',
};

const ORDER_SUPPLIERS = ['신덕', '티제이팜', '백제약품', '청원양행', '지오팜'];

const initialSyncConfig = loadSyncConfig();

const initialOrderTombstones = loadOrderTombstones(initialSyncConfig.roomKey);

const initialPendingOrderUpserts = loadPendingOrderUpserts(initialSyncConfig.roomKey);

const state = {
  master: loadMaster(),
  masterPage: 0,
  masterSettingsMode: false,
  packProductSettings: loadPackProductSettings(),
  deviceMode: 'desktop',
  orders: loadLocalOrders(initialSyncConfig.roomKey, initialOrderTombstones),
  monthOrders: [],
  monthOrdersKey: '',
  cartHistory: loadCartHistory(),
  orderTombstones: initialOrderTombstones,
  orderSnapshotGeneration: 0,
  syncConfig: initialSyncConfig,
  syncClient: null,
  syncChannel: null,
  syncReady: false,
  syncRealtimeStatus: 'CLOSED',
  syncDataError: '',
  syncSnapshotReady: false,
  syncLastSnapshotAt: '',
  syncChannelStartedAt: 0,
  syncServerResetting: false,
  syncSoftDelete: {},
  syncResyncRequested: false,
  syncResyncTimer: null,
  masterSnapshotReady: false,
  syncPendingMasters: new Set(),
  syncPendingOrders: new Set(initialPendingOrderUpserts.map((row) => row.order.id)),
  syncPendingDeletes: loadPendingOrderDeletes(initialSyncConfig.roomKey),
  syncMasterTimer: null,
  syncMasterQueue: Promise.resolve(),
  syncOrderTimer: null,
  syncOrderQueue: Promise.resolve(),
  syncOrderWaiters: [],
  localEchoes: { masters: new Map(), orders: new Map() },
  composing: false,
  composingTarget: null,
  compositionQuietUntil: 0,
  deferredRemoteEvents: [],
  pendingMasterRender: false,
  pendingOrderRender: false,
  uiFlushTimer: null,
  fieldCommitTimers: new Map(),
  desktopBarcodeBuffer: '',
  desktopBarcodeLastKeyAt: 0,
  lastDesktopBarcodeCode: '',
  lastDesktopBarcodeAt: 0,
  serialPort: null,
  serialReader: null,
  serialBuffer: '',
  serialFrameTimer: null,
  serialDisconnectHandler: null,
  serialReconnectPaused: false,
  serialIsConnecting: false,
  serialReconnectInFlight: false,
  serialRetryTimer: null,
  serialAutoStartedAt: 0,
  scannedOrderHighlightId: '',
  scannedOrderHighlightTimer: 0,
  scannedOrderHighlightFrame: 0,
  barcodePacks: loadBarcodePacks(),
  gtinPackaging: loadGtinPackaging(initialSyncConfig.roomKey),
  barcodePackVerified: loadBarcodePackVerified(),
  productManufacturers: loadProductManufacturers(),
  unitPrices: loadUnitPrices(),
  supplierMatchMappings: loadSupplierMatchMappings(),
  manualWholesalers: loadManualWholesalers(),
  supplierRules: loadSupplierRules(),
  supplierPriority: loadSupplierPriority(),
  supplierFinance: loadSupplierFinance(initialSyncConfig.roomKey),
  supplierPriorityQueue: Promise.resolve(),
  duplicatePending: null,
  duplicateQueue: loadIncomingOrderQueue(initialSyncConfig.roomKey),
  orderOutboxWriteFailed: false,
  extensionConnected: false,
  extensionVersion: '',
  extensionBridgeVersion: '',
  extensionDiagnosticProtocol: 0,
  extensionEvidenceProtocol: 0,
  extensionCommonComparisonProtocol: 0,
  extensionLastSeen: 0,
  cartRecheckInFlight: false,
  cartRecheckLastAt: 0,
  cartRecheckCursor: 0,
  extensionNonce: crypto.randomUUID(),
};

let cartHistorySaveTimer = 0;

let masterCacheSaveTimer = 0,
  orderCacheSaveTimer = 0,
  orderRenderFrame = 0,
  masterIndexSource = null,
  masterIndex = { byId: new Map(), byCode: new Map(), byName: new Map() };

let selectedCartSupplier = '';

let selectedCartPage = 0;

let cartListMode = 'pending';

let cartOrderSort =
  localStorage.getItem('cloverorder.cart-order-sort.v1') === 'name' ? 'name' : 'entry';

let cartSearchQuery = '';

let pendingSupplierMatchReviews = [];

let orderErrorDialogId = '';

let editingUnitPriceOrderId = '';

let pendingDesktopBarcodeCode = '';

let cartProgressState = null;

let extensionConnectionCheck = null;

const ASELION_CANONICAL_NAME = canonical('아셀리온캡슐 100mg'),
  ASELION_INSURANCE_CODE = '693902650';

let syncClientSignature = '';

let supplierRuleSource = null,
  compiledSupplierRuleIndex = {
    rules: [],
    nodes: [{ next: new Map(), fail: 0, bestIndex: Number.POSITIVE_INFINITY }],
  };

let activeSupplierMatchReviewId = '';

const pendingCartDiagnostics = new Map();
