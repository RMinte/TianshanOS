#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { marked } from 'marked';
import GithubSlugger from 'github-slugger';
import { chromium } from '../../tests/prompts/node_modules/playwright/index.mjs';
import { branding, mountain } from './cover.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)),
  repo = path.resolve(here, '../..');
const read = (p) => fs.readFileSync(p, 'utf8');
const { values } = parseArgs({
  options: {
    source: { type: 'string' },
    out: { type: 'string' },
    channel: { type: 'string', default: 'chrome' },
    preview: { type: 'boolean' },
  },
});
const source = path.resolve(
  values.source || path.join(repo, 'docs/guides', read(path.join(repo, 'version.txt')).trim()),
);
const version = path.basename(source);
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Expected a version directory');
const out = path.resolve(values.out || path.join(repo, 'output/pdf'));
const brand = branding(read(path.join(repo, 'components/ts_webui/web/index.html')));
const css = read(path.join(here, 'print.css'));
const layout = read(path.join(here, 'layout.js'));
fs.mkdirSync(out, { recursive: true });
const stage = fs.mkdtempSync(path.join(out, '.render-'));
const browser = await chromium.launch({ channel: values.channel || undefined, headless: true });
try {
  for (const lang of ['zh-CN', 'en-US'])
    for (const role of ['admin', 'root']) {
      const filename = `TianshanOS-${role === 'admin' ? 'Admin-User' : 'Root-Operations'}-Guide-${version}-${lang}`;
      const dir = path.join(source, lang),
        md = read(path.join(dir, role + '.md'));
      if (!md.split('\n')[2].split(' · ')[0].endsWith(' ' + version))
        throw Error('Wrong version for ' + filename);
      const ids = [],
        slugger = new GithubSlugger();
      const html = marked.parse(md, {
        gfm: true,
        walkTokens(t) {
          if (t.type === 'heading') ids.push(slugger.slug(t.text));
          if (t.type === 'html') throw Error('Unexpected inline HTML');
          if (t.type === 'image') {
            if (!new RegExp('^\\.\\./images/' + lang + '/[0-9]{2}-[a-z-]+\\.png$').test(t.href))
              throw Error(t.href);
            t.text = path.basename(t.href).slice(0, 2) + ' ' + t.text;
            t.tokens = [{ type: 'text', text: t.text, raw: t.text }];
            t.href =
              'data:image/png;base64,' +
              fs.readFileSync(path.resolve(dir, t.href)).toString('base64');
          }
        },
      });
      const page = await browser.newPage({ locale: lang, viewport: { width: 1050, height: 1300 } });
      await page.route(/^https?:/, (route) => route.abort());
      await page.emulateMedia({ media: 'print' });
      const file = path.join(stage, filename + '.html');
      fs.writeFileSync(
        file,
        `<!doctype html><html lang="${lang}" class="${role}"><meta charset="UTF-8"><title>${md.split('\n')[0].slice(2)} · ${version}</title><style>${css}</style><body><main id="draft">${html}</main></body></html>`,
      );
      await page.goto(pathToFileURL(file).href);
      await page.addScriptTag({ content: layout });
      const stats = await page.evaluate((cfg) => window.paginate(cfg), {
        role,
        zh: lang === 'zh-CN',
        brand,
        version,
        ids,
        landscape: mountain(role === 'root'),
      });
      console.log(filename, stats.length + 2, 'pages');
      if (values.preview) {
        fs.writeFileSync(file, await page.content());
        fs.writeFileSync(file + '.json', JSON.stringify(stats));
      } else fs.unlinkSync(file);
      await page.pdf({
        path: path.join(stage, filename + '.pdf'),
        preferCSSPageSize: true,
        printBackground: true,
        outline: true,
        tagged: true,
      });
      await page.close();
    }
  for (const file of fs.readdirSync(stage))
    fs.renameSync(path.join(stage, file), path.join(out, file));
} finally {
  await browser.close();
  fs.rmSync(stage, { recursive: true, force: true });
}
