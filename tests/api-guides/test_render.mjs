// Check the final HTML a Markdown reader sees, including GFM autolinks.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(new URL('../../docs/tools/package.json', import.meta.url));
const { marked } = await import(require.resolve('marked'));
const read = (file) => readFileSync(join(process.argv[2], file), 'utf8');
const { version, locales, apis } = JSON.parse(read('inventory.json'));
for (const lang of locales) {
  const html = marked.parse(read('TianshanOS-API-' + version + '-' + lang + '.md'));
  const ids = [...html.matchAll(/<a id="([^"]+)"/g)].map((m) => m[1]);
  const targets = new Set(ids);
  assert.equal(targets.size, ids.length);
  let links = 0;
  for (const [, href] of html.matchAll(/<a href="([^"]+)"/g)) {
    if (href.startsWith('https://github.com/RMinte/TianshanOS/')) continue;
    assert(href.startsWith('#') && targets.has(decodeURIComponent(href.slice(1))), href);
    links++;
  }
  const names = [...html.matchAll(/<h3><code>([\w.]+)<\/code><\/h3>/g)].map((m) => m[1]);
  assert.deepEqual(names.sort(), Object.keys(apis).sort());
  console.log(lang, links, 'internal links,', names.length, 'API headings');
}
