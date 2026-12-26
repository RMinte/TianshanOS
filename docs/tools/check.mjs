#!/usr/bin/env node
// Read-only checks for the public Markdown tree and self-contained guide editions.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { marked } from 'marked';
import Slugger from 'github-slugger';
import assert from 'node:assert/strict';
const { values: opt } = parseArgs({
  options: {
    root: { type: 'string' },
    version: { type: 'string' },
    'links-only': { type: 'boolean' },
  },
});
const repo = path.resolve(opt.root || fileURLToPath(new URL('../..', import.meta.url)));
const read = (f) => fs.readFileSync(f, 'utf8');
const version = opt.version || read(path.join(repo, 'version.txt')).trim();
assert.match(version, /^\d+\.\d+\.\d+$/);
const reports = new Map(),
  errors = [];
function parse(f) {
  if (reports.has(f)) return reports.get(f);
  const src = read(f),
    slug = new Slugger(),
    ids = [],
    links = [],
    rows = [],
    pictures = [],
    code = [];
  const html = marked.parse(src, {
    gfm: true,
    walkTokens(t) {
      if (t.type === 'heading') ids.push(slug.slug(t.text.replace(/[*`]/g, '')));
      if (t.type === 'image' || t.type === 'link') links.push(t.href);
      if (t.type === 'image') pictures.push(t.href);
      if (t.type === 'table') rows.push([t.header.length, t.rows.length]);
      if (t.type === 'codespan') code.push(t.text.replace('<密钥ID>', '<key-id>'));
    },
  });
  const data = { src, ids, links, rows, pictures, html, code };
  reports.set(f, data);
  return data;
}
function listFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const file = path.join(dir, e.name);
    if (e.name === 'node_modules' || e.isSymbolicLink()) return [];
    if (e.isDirectory()) return listFiles(file);
    return /\.mdx?$/i.test(e.name) ? [file] : [];
  });
}
let count = 0;
for (const file of ['README.md', 'README_EN.md', 'tests/guide-screenshots/README.md']
  .map((f) => path.join(repo, f))
  .concat(listFiles(path.join(repo, 'docs')), listFiles(path.join(repo, 'help')))) {
  const report = parse(file);
  for (const raw of report.links) {
    const href = raw.replace(
      /^https:\/\/github\.com\/RMinte\/TianshanOS\/(?:blob|tree)\/main\//,
      '/',
    );
    if (/^[a-z]+:|^\/\//i.test(href)) continue;
    count++;
    const [filepart, id] = href.split('#').map(decodeURIComponent);
    const target = filepart
      ? path.resolve(
          filepart.startsWith('/') ? repo : path.dirname(file),
          filepart.replace(/^\/+/, '').split('?')[0],
        )
      : file;
    const bad = !target.startsWith(repo + path.sep) || !fs.existsSync(target);
    if (bad || (id && /\.mdx?$/i.test(target) && !parse(target).ids.includes(id)))
      errors.push(path.relative(repo, file) + ' -> ' + raw);
  }
}
console.log(reports.size + ' documents, ' + count + ' internal references');
if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
}
if (!opt['links-only']) {
  const dir = path.join(repo, 'docs/guides', version);
  const editions = {},
    subjects = new Set();
  for (const lang of ['zh-CN', 'en-US']) {
    const zh = lang === 'zh-CN';
    const imgdir = path.join(dir, 'images', lang);
    const meta = JSON.parse(read(path.join(imgdir, 'source.json')));
    assert.equal(meta.lang, lang);
    assert.equal(meta.version, version);
    assert.equal(meta.synthetic, true);
    assert.match(meta.ref, /^[\da-f]{40}$/);
    assert.match(meta.idf, /^\d+\.\d+\.\d+$/);
    const used = new Set();
    for (const role of ['admin', 'root']) {
      const r = parse(path.join(dir, lang, role + '.md')),
        admin = role === 'admin';
      const sections = Array.from(r.src.matchAll(/^## (\d+)\. /gm), (m) => Number(m[1]));
      assert.deepEqual(
        sections,
        Array.from({ length: admin ? 10 : 18 }, (_, i) => i + 1),
      );
      const row = r.src.split('\n')[2];
      assert(row.split(' · ')[0].endsWith(' ' + version), 'Wrong version for ' + lang + '/' + role);
      assert(row.includes('RM-01') && row.includes('`' + role + '`'));
      assert(r.src.includes('ESP-IDF ' + meta.idf));
      assert(
        !r.html.includes('**') &&
          !r.html.includes('`') &&
          !/TODO|FIXME|\/Users\/|localhost|�/.test(r.src),
      );
      if (!zh) assert(!/\p{Script=Han}/u.test(r.src));
      assert.equal(r.pictures.length, admin ? 7 : 9);
      for (const ref of r.pictures) {
        const name = path.basename(ref);
        assert.equal(ref, '../images/' + lang + '/' + name);
        const b = fs.readFileSync(path.join(imgdir, name));
        assert.equal(b.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
        assert(b.readUInt32BE(16) >= 450 && b.readUInt32BE(20) >= 400);
        if (/^0[246]-/.test(name)) assert(name.endsWith('-' + role + '.png'));
        used.add(name);
        subjects.add(name);
      }
      const anchors = r.links
        .filter((l) => l.startsWith('#'))
        .map((l) => r.ids.indexOf(decodeURIComponent(l.slice(1))));
      const facts = {
        anchors,
        chapters: r.ids.length,
        tables: r.rows,
        images: r.pictures.map((h) => path.basename(h)),
        examples: r.code.slice().sort(),
        tasks: (r.src.match(/^- \[ \] /gm) || []).length,
      };
      assert.equal(facts.tasks, admin ? 0 : 6);
      if (zh) editions[role] = facts;
      else assert.deepEqual(facts, editions[role], role + ' editions differ');
      console.log(
        lang,
        role,
        sections.length + ' chapters',
        r.pictures.length + ' images',
        anchors.length + ' internal links',
      );
    }
    assert.deepEqual([...used].sort(), [...meta.files].sort());
    assert.deepEqual(
      [...used].sort(),
      fs
        .readdirSync(imgdir)
        .filter((x) => x.endsWith('.png'))
        .sort(),
    );
    if (zh) editions.source = [meta.ref, meta.idf];
    else assert.deepEqual([meta.ref, meta.idf], editions.source);
  }
  console.log('Paired screenshot files per language:', subjects.size);
}
