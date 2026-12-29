#!/usr/bin/env node
// Reproduce the guide figures from committed WebUI assets using a local simulation.
'use strict';
// From a TianshanOS checkout: node tests/guide-screenshots/capture.cjs --out output/playwright/images
// Default: both languages. Select one with --lang en-US or --lang zh-CN.
// --out is the parent folder. Each language gets its own folder and matching filenames.
// The default revision is the official v0.8.1 commit. Use --ref for a compatible pre-React tree.
// Requires Git, tar, a current Node.js, Playwright and Google Chrome. Run only with a
// trusted local source tree. This script starts the repository's loopback fixture.
// Synthetic data. Separate views capture the controls available to each account.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { parseArgs } = require('node:util');
const assert = require('node:assert/strict');
const { values: opt } = parseArgs({
  options: {
    repo: { type: 'string', default: path.resolve(__dirname, '../..') },
    ref: { type: 'string', default: '139e7e5fd28fdfae1fb4756bd4e168fe09e3a82c' },
    out: { type: 'string', default: 'output/playwright/images' },
    lang: { type: 'string', default: 'both' },
    channel: { type: 'string', default: 'chrome' },
    debug: { type: 'boolean', default: false },
  },
});
const {
  locales,
  timestamp,
  copy,
  ruleExamples,
  sample,
  fixtures,
} = require('./fixtures/device.cjs');
const { chromium } = require('../prompts/node_modules/playwright');
if (opt.lang !== 'both' && !Object.hasOwn(locales, opt.lang))
  throw Error('Expected --lang zh-CN, en-US or both');
const languages = opt.lang === 'both' ? Object.keys(locales) : [opt.lang];
const ref = execFileSync(
  'git',
  ['-C', opt.repo, 'rev-parse', '--verify', '--end-of-options', opt.ref + '^{commit}'],
  { encoding: 'utf8' },
).trim();
const destination = path.resolve(opt.out);
if (Object.hasOwn(locales, path.basename(destination)))
  throw Error('Pass a parent folder to --out and select the language with --lang.');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-guide-'));
async function settle(page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(480);
}
async function render(browser, fixture, version, stage, lang, idf) {
  const labels = locales[lang];
  const rules = ruleExamples(labels);
  const profile = fixtures(version, rules, labels, idf),
    files = [];
  const failures = [];
  async function open(role, route, width, height) {
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: 2,
      locale: lang,
      timezoneId: 'Asia/Shanghai',
      colorScheme: 'light',
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
    });
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => failures.push(e.message));
    await page.clock.setFixedTime(timestamp - (route === '' && role !== 'guest' ? 63000 : 0));
    await page.route('**/*', async (r) => {
      const url = new URL(r.request().url());
      if (url.origin !== fixture.origin) return r.abort();
      if (!url.pathname.startsWith('/api/v1/')) return r.continue();
      const endpoint = url.pathname.slice(8);
      if (endpoint === 'automation/rules/list' && route === 'automation')
        return r.fulfill({ json: { code: 0, data: { ...copy, rules: rules.slice(1) } } });
      if (Object.hasOwn(profile, endpoint))
        return r.fulfill({ json: { code: 0, data: profile[endpoint] } });
      const res = await r.fetch({ maxRedirects: 0 });
      if (!res.ok()) failures.push(endpoint + ' ' + res.status());
      await r.fulfill({ response: res });
    });
    await page.goto(fixture.origin + '/?role=' + role + '&lang=' + lang + '#/' + route, {
      waitUntil: 'load',
    });
    await page.waitForFunction((expected) => window.i18n?.getLanguage() === expected, lang);
    await settle(page);
    return page;
  }
  async function shot(p, name, clip) {
    await settle(p);
    const body = await p.locator('body').innerText();
    // Verify language before every capture. Hidden bilingual accessibility hints
    // are not part of the image, but visible form values and placeholders are.
    const visible = await p.evaluate(() => {
      const elements = Array.from(document.querySelectorAll('input,textarea')).filter(
        (e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden',
      );
      return [document.body.innerText, ...elements.map((e) => e.value || e.placeholder || '')].join(
        '\n',
      );
    });
    assert.equal(
      await p.evaluate(() => window.i18n.getLanguage()),
      lang,
      name + ' changed language',
    );
    if (lang === 'en-US') {
      const mixed = visible.split('\n').filter((line) => /\p{Script=Han}/u.test(line));
      assert.deepEqual(mixed, [], 'Chinese text in ' + name + ': ' + mixed.join(' / '));
    }
    if (opt.debug) {
      fs.mkdirSync(path.join(destination, '_review', lang), { recursive: true });
      console.log(lang, name, body.replace(/\s+/g, ' ').slice(0, 680));
      await p.screenshot({
        path: path.join(destination, '_review', lang, 'review-' + name + '.png'),
        scale: 'css',
        fullPage: true,
      });
    }
    assert(
      !/fixture|操作失败|未能加载|正在连接设备|Operation failed|Could not load|Connecting to the device|\bNaN\b/i.test(
        body,
      ),
      'Unresolved UI state in ' + name,
    );
    const filename = name + '.png';
    const buf = await p.screenshot({
      path: path.join(stage, filename),
      clip,
      animations: 'disabled',
      caret: 'hide',
    });
    console.log(lang, filename, buf.readUInt32BE(16), buf.readUInt32BE(20));
    files.push(filename);
  }
  async function region(p, selector, gap = 14) {
    const b = await p.locator(selector).boundingBox();
    assert(b && b.width > 100 && b.height > 50, selector);
    const x = Math.max(0, Math.floor(b.x - gap)),
      y = Math.max(0, Math.floor(b.y - gap));
    return {
      x,
      y,
      width: Math.min(p.viewportSize().width - x, Math.ceil(b.x + b.width + gap) - x),
      height: Math.min(p.viewportSize().height - y, Math.ceil(b.y + b.height + gap) - y),
    };
  }
  const login = await open('guest', '', 1024, 620);
  await login.locator('#login-form').waitFor();
  assert.equal(await login.locator('#login-form input[type=password]').inputValue(), '');
  assert.equal(await login.locator('#auth-notice-wrap.show').count(), 0, 'Expected a fresh login');
  assert.equal(await login.locator('#username').inputValue(), 'admin');
  assert.equal((await login.locator('#login-submit').innerText()).trim(), labels.login);
  await shot(login, '01-login');
  await login.close();
  profile['fan/status'] = {
    temperature: 45.5,
    temp_valid: true,
    fans: [{ ...sample, temperature: 45.5, predicted_temperature: 48 }],
  };
  for (const role of ['admin', 'root']) {
    const home = await open(role, '', 1360, 920);
    await home.locator('.fan-card').first().waitFor();
    // Feed one minute of illustrative samples through the production chart's own update path.
    for (let t = 0; t <= 60; t++) {
      await home.clock.setFixedTime(timestamp - (60 - t) * 1000);
      const temp =
        45.5 +
        0.105 * t +
        1.45 * Math.sin((t * Math.PI) / 30) +
        0.36 * Math.sin((t * Math.PI) / 10);
      const reading = {
        ...sample,
        temperature: +temp.toFixed(1),
        predicted_temperature: +(temp + 2.5).toFixed(1),
      };
      await home.evaluate(
        (f) =>
          window.updateFanInfo({ temp_valid: true, temperature: f.temperature, fans: [f] }, true),
        reading,
      );
    }
    await home.locator('.fan-plot[data-chart-kind=tti]').waitFor();
    await settle(home);
    const pageHeight = await home.evaluate(() => document.documentElement.scrollHeight);
    if (pageHeight > 920) await home.setViewportSize({ width: 1360, height: pageHeight });
    assert((await home.locator('#sys-version').innerText()).includes(version));
    const fanText = await home.locator('.fan-panel').innerText();
    assert(fanText.includes(labels.fan) && fanText.includes(labels.active), fanText);
    assert(await home.getByRole('link', { name: labels.system, exact: true }).isVisible());
    const panel = await home.locator('#page-content').innerText();
    for (const label of [labels.lights, labels.night, labels.off, ...labels.widgets])
      assert(panel.includes(label), 'Missing sample: ' + label);
    assert.equal(
      await home.getByRole('link', { name: labels.automation, exact: true }).count(),
      role === 'root' ? 1 : 0,
    );
    await shot(home, '02-dashboard-' + role);
    if (role === 'admin') await shot(home, '03-fan-tti', await region(home, '.fan-panel'));
    await home.close();
    profile['storage/sd/inspect'].actions.format = role === 'root';
    const sd = await open(role, 'files', 1120, 720);
    await sd.locator('.files-nav-item').filter({ hasText: labels.sdRoot }).click();
    await sd.locator('#sd-manage-btn').click();
    await sd.locator('[data-sd-action=fill]').waitFor();
    await sd.mouse.move(6, 6);
    const btn = await sd.locator('#sd-manage-btn').boundingBox();
    const menu = await sd.locator('#sd-manage-menu').boundingBox();
    const nav = await sd.locator('.files-nav').boundingBox();
    const end = await sd
      .locator('.files-nav-item')
      .filter({ hasText: labels.offline })
      .boundingBox();
    const x = Math.floor(nav.x),
      y = Math.floor(nav.y);
    assert(menu && btn && end && menu.x >= x && menu.x + menu.width <= nav.x + nav.width + 2);
    assert.equal(await sd.locator('[data-sd-action=format]').count(), role === 'root' ? 1 : 0);
    assert((await sd.locator('#sd-manage-menu').innerText()).includes(labels.fill));
    await shot(sd, '04-sd-card-' + role, {
      x,
      y,
      width: Math.floor(nav.width),
      height: Math.ceil(end.y + end.height + 7 - y),
    });
    await sd.close();
    const sec = await open(role, 'security', 1130, 1030);
    const zh = lang === 'zh-CN';
    const identity = sec.locator('#sec-device-license');
    await identity.getByText('RM01-DEMO', { exact: false }).first().waitFor();
    await sec.locator('#sec-ssh-lock summary').waitFor();
    assert.equal(await sec.locator('#sec-account').count(), role === 'root' ? 1 : 0);
    assert((await identity.innerText()).includes(zh ? '导入授权文件' : 'Import license'));
    await settle(sec);
    const h = await sec.evaluate(() => document.documentElement.scrollHeight);
    if (h > 1030) await sec.setViewportSize({ width: 1130, height: h });
    await shot(sec, '06-security-' + role, await region(sec, '.page-security'));
    if (role === 'admin') await shot(sec, '07-license', await region(sec, '#sec-device-license'));
    if (role === 'root') {
      assert.equal(await sec.locator('#sec-vault .sec-vault-tile').count(), 2);
      assert((await sec.locator('#sec-vault').innerText()).includes(zh ? '已加密' : 'Encrypted'));

      await sec.locator('#sec-ssh-lock summary').click();
      await sec.locator('#btn-keys-modal').click();
      const hosts = sec.locator('#ssh-hosts-table-body');
      await hosts.getByRole('button', { name: zh ? '测试' : 'Test', exact: true }).waitFor();
      assert((await hosts.innerText()).includes('192.0.2.20'));
      await sec.mouse.move(2, 2);
      await settle(sec);
      await shot(sec, '08-connections', await region(sec, '#sec-ssh-trust .sheet', 0));
    }
    await sec.close();
    if (role === 'root') {
      profile['security/lock'].locked = true;
      profile['vault/status'].ssh_restricted = true;
      const handover = await open(role, 'security', 1130, 1120);
      await handover
        .locator('#sec-vault')
        .getByText(zh ? '已交付锁定' : 'Locked for delivery', { exact: true })
        .first()
        .waitFor();
      await shot(handover, '09-storage', await region(handover, '#sec-vault'));
      await handover.close();
      profile['security/lock'].locked = false;
      profile['vault/status'].ssh_restricted = false;
    }
  }

  const rulesPage = await open('root', 'automation', 1210, 860);
  await rulesPage.getByRole('button', { name: labels.newRule, exact: true }).click();
  await rulesPage.locator('#rule-name').fill(labels.lights);
  await rulesPage.locator('select[data-step=ctrl_type]').first().selectOption('0', { force: true });
  await rulesPage.locator('input[data-step="color"]').first().fill('#007aff');
  await rulesPage.locator('#add-rule-modal .sc-rule details').first().locator('summary').click();
  await rulesPage.locator('#rule-icon-toggle').click();
  await rulesPage.locator('#rule-icon-emoji-picker [data-icon="ri-lightbulb-line"]').click();
  if (await rulesPage.locator('#rule-icon-panel').isVisible())
    await rulesPage.locator('#rule-icon-toggle').click();
  await rulesPage.locator('#add-rule-modal .st').first().click();
  await rulesPage.mouse.move(2, 2);
  await settle(rulesPage);
  const sheet = rulesPage.locator('#add-rule-modal .sheet');
  assert.equal(await sheet.locator('#rule-name').inputValue(), labels.lights);
  for (const id of ['rule-enabled', 'rule-show-dashboard', 'rule-manual-only', 'rule-allow-manual'])
    assert(await rulesPage.locator('#' + id).isChecked(), id);
  assert.equal(await rulesPage.locator('[data-step=color]').first().inputValue(), '#007aff');
  assert(await rulesPage.getByRole('button', { name: labels.saveRule, exact: true }).isVisible());
  assert((await sheet.innerText()).includes(labels.manual));
  assert.equal(
    (
      await sheet.locator('select[data-step=ctrl_type] option:checked').first().textContent()
    ).trim(),
    labels.mode,
  );
  await shot(rulesPage, '05-rule-editor', await region(rulesPage, '#add-rule-modal .sheet', 0));
  await rulesPage.close();
  assert.deepEqual(failures, [], 'Unexpected mock errors: ' + failures.join(', '));
  return files;
}
async function main() {
  let fixture, browser;
  try {
    const tree = execFileSync(
      'git',
      [
        '-C',
        opt.repo,
        'archive',
        ref,
        'components/ts_webui/web',
        'version.txt',
        '.github/workflows/build.yml',
        // Export the fixture from the same historical commit as the guide pages.
        'tests/macos27',
        'tests/macos27-r2/lib.cjs',
      ],
      { maxBuffer: 32 * 1024 * 1024 },
    );
    execFileSync('tar', ['-xf', '-', '-C', temp], { input: tree });
    const version = fs.readFileSync(path.join(temp, 'version.txt'), 'utf8').trim();
    const workflow = fs.readFileSync(path.join(temp, '.github/workflows/build.yml'), 'utf8');
    const idf = workflow.match(/^  IDF_VERSION:\s*['"]?v?([0-9]+\.[0-9]+\.[0-9]+)['"]?\s*$/m)?.[1];
    assert(idf, 'Missing IDF_VERSION in the selected build workflow');
    console.log('TianshanOS', version, ref, 'ESP-IDF', idf);
    const { startFixture } = require(path.join(temp, 'tests/macos27-r2/lib.cjs'));
    fixture = await startFixture(path.join(temp, 'components/ts_webui/web'));
    browser = await chromium.launch({ channel: opt.channel || undefined, headless: true });
    const batches = [];
    for (const lang of languages) {
      const stage = path.join(temp, lang);
      fs.mkdirSync(stage);
      const files = await render(browser, fixture, version, stage, lang, idf);
      assert.equal(files.length, 12);
      if (batches.length) assert.deepEqual(files, batches[0].files);
      batches.push({ lang, stage, files });
    }
    // Only publish after both requested runs validate.
    for (const { lang, stage, files } of batches) {
      const dir = path.join(destination, lang);
      fs.mkdirSync(dir, { recursive: true });
      for (const f of files) fs.copyFileSync(path.join(stage, f), path.join(dir, f));
      const metadata = { version, ref, idf, lang, synthetic: true, files };
      fs.writeFileSync(path.join(dir, 'source.json'), JSON.stringify(metadata, null, 2) + '\n');
    }
  } finally {
    await browser?.close();
    await fixture?.stop();
    fs.rmSync(temp, { force: true, recursive: true });
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
