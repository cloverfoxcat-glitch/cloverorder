import { cp, mkdir, rm, readFile, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(fileURLToPath(import.meta.url));
const out = join(root, 'dist');
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
for (const file of ['index.html', 'app.js', 'ambient-fx.js', 'ambient-characters.png', 'style.css', 'manifest.webmanifest', 'sw.js']) await cp(join(root, file), join(out, file));
await cp(join(root, 'icons'), join(out, 'icons'), { recursive: true });
await cp(join(root, 'assets'), join(out, 'assets'), { recursive: true });
const html = await readFile(join(out, 'index.html'), 'utf8');
for (const asset of ['app.js', 'ambient-fx.js', 'style.css', 'manifest.webmanifest', 'sw.js', 'icons/icon-192.png']) {
  if (!html.includes(`./${asset}`)) throw new Error(`index.html does not reference ${asset}`);
}
for (const asset of ['app.js', 'ambient-fx.js', 'ambient-characters.png', 'style.css', 'manifest.webmanifest', 'sw.js', 'icons/icon-192.png', 'icons/icon-512.png', 'assets/clover_animals_50.png', 'assets/clover_animals_50_sprites.json']) await access(join(out, asset));
const manifest = await readFile(join(out, 'manifest.webmanifest'), 'utf8');
if (!manifest.includes('./icons/icon-512.png')) throw new Error('manifest.webmanifest does not reference icons/icon-512.png');
console.log(`Static site built and checked: ${out}`);
