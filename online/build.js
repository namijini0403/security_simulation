import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.join(root, 'online/dist');
await fs.mkdir(path.join(out, 'modules'), { recursive: true });
for (const name of ['index.html', 'styles.css', 'app.js', 'engine.js', 'worker.js', 'code.js']) {
  let source = await fs.readFile(path.join(root, 'online', name), 'utf8');
  source = source.replaceAll('../src/shared/data.js', './modules/data.js').replaceAll('../src/console/', './modules/');
  await fs.writeFile(path.join(out, name), source);
}
for (const [from, to] of [
  ['src/shared/data.js', 'data.js'],
  ['src/console/content.js', 'content.js'],
  ['src/console/part2.js', 'part2.js'],
]) await fs.copyFile(path.join(root, from), path.join(out, 'modules', to));
console.log(`Static site ready: ${out}`);
