import { cp, mkdir, rm, readFile, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(fileURLToPath(import.meta.url));
const out = join(root, 'dist');
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
for (const file of ['index.html', 'app.js', 'style.css']) await cp(join(root, file), join(out, file));
const html = await readFile(join(out, 'index.html'), 'utf8');
for (const asset of ['app.js', 'style.css']) {
  if (!html.includes(`./${asset}`)) throw new Error(`index.html does not reference ${asset}`);
  await access(join(out, asset));
}
console.log(`Static site built and checked: ${out}`);
