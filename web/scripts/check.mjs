import { createRequire } from 'node:module';
import { Script } from 'node:vm';
import { readFileSync, readdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { APP_SOURCE_FILES, readAppSource } = require('./app-source.cjs');
const root = new URL('../', import.meta.url);
for (const file of readdirSync(new URL('src/', root)).filter(file => file.endsWith('.js'))) {
  if (!APP_SOURCE_FILES.includes(`src/${file}`)) throw new Error(`Source missing from bundle: ${file}`);
}
for (const file of APP_SOURCE_FILES) {
  new Script(readFileSync(new URL(file, root), 'utf8'), { filename: file });
}
new Script(readAppSource(), { filename: 'app.js (assembled)' });
console.log(`Checked ${APP_SOURCE_FILES.length} source files and the assembled browser script.`);
