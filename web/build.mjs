import { cp, mkdir, rm, readFile, access, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
const { readAppSource } = createRequire(import.meta.url)('./scripts/app-source.cjs');

const root = dirname(fileURLToPath(import.meta.url));
const out = join(root, 'dist');
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
for (const file of ['index.html', 'style.css', 'manifest.webmanifest', 'sw.js']) await cp(join(root, file), join(out, file));
await writeFile(join(out, 'app.js'), readAppSource());
await cp(join(root, 'icons'), join(out, 'icons'), { recursive: true });
const html = await readFile(join(out, 'index.html'), 'utf8');
for (const asset of ['app.js', 'style.css', 'manifest.webmanifest', 'sw.js', 'icons/icon-192.png']) {
  if (!html.includes(`./${asset}`)) throw new Error(`index.html does not reference ${asset}`);
}
for (const asset of ['app.js', 'style.css', 'manifest.webmanifest', 'sw.js', 'icons/icon-192.png', 'icons/icon-512.png']) await access(join(out, asset));
const manifest = await readFile(join(out, 'manifest.webmanifest'), 'utf8');
if (!manifest.includes('./icons/icon-512.png')) throw new Error('manifest.webmanifest does not reference icons/icon-512.png');
console.log(`Static site built and checked: ${out}`);
