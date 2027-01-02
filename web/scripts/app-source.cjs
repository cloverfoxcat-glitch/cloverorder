const { readFileSync } = require('node:fs');
const { join, resolve } = require('node:path');

// Keep one browser scope and one script request. In particular, function declarations
// remain hoisted before state loads from localStorage, as in the original app.
const APP_SOURCE_FILES = Object.freeze([
  '../extension/matcher-core.js',
  'src/state.js',
  'src/helpers.js',
  'src/catalog.js',
  'src/packaging.js',
  'src/prices.js',
  'src/supplier-settings.js',
  'src/settlements.js',
  'src/storage.js',
  'src/sync.js',
  'src/order-entry.js',
  'src/orders.js',
  'src/orders-view.js',
  'src/catalog-view.js',
  'src/barcode.js',
  'src/extension.js',
  'src/history.js',
  'app.js',
]);
const root = resolve(__dirname, '..');

function readAppSource() {
  return APP_SOURCE_FILES.map(file => `// ---- ${file} ----\n${readFileSync(join(root, file), 'utf8')}`).join('\n\n');
}

module.exports = { APP_SOURCE_FILES, readAppSource };
