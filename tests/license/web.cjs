// Local fixture routes license operations into the same C code as the firmware.
const L = require('../macos27-r2/lib.cjs');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const readline = require('node:readline');
const out = L.mkdirp(process.env.TS_LICENSE_RESULTS || 'output/playwright');
(async () => {
    const browser = await L.launch();
    const fx = await L.startFixture(process.env.WEB_ROOT || process.env.TS_TEST_WEB_ROOT || 'components/ts_webui/frontend/dist');
    const host = spawn(process.env.LICENSE_HOST_OUT, ['--serve'], {stdio: ['pipe','pipe','inherit']});
    const lines = readline.createInterface({input:host.stdout})[Symbol.asyncIterator]();
    try {
        const ctx = await browser.newContext({viewport:{width:1440,height:1000}, reducedMotion:'reduce'});
        const page = await ctx.newPage();
        page.setDefaultTimeout(6000);
        page.on('pageerror', e => console.error(e.message));
        await page.route('**/api/v1/license/*', async route => {
            const req = route.request(), action = req.url().split('/').pop();
            assert.equal(req.method(), action === 'status' ? 'GET' : 'POST');
            const query = action === 'status' ? {} : {...req.postDataJSON(), commit: action === 'import'};
            host.stdin.write(JSON.stringify(query)+'\n');
            const data = JSON.parse((await lines.next()).value);
            console.log(action, data.result);
            await route.fulfill({json:{code:0,data}});
        });
        await page.goto(L.pageUrl(fx.origin,'/security?focus=license'));
        const card = page.locator('#sec-device-license');
        const open = card.locator('#btn-import-tslic');
        await open.waitFor();
        assert.match(await card.innerText(),/TSD1-1ADK/);
        assert.equal(await card.locator('#dl-summary-pill').innerText(),'未激活');
        assert.equal(await card.locator('.dl-identity .kv').count(),4);
        await page.locator('#act-banner-wrap').waitFor();
        await card.screenshot({path:out+'/unregistered.png'});
        await open.click();
        const input = page.locator('#lic-import-content');
        const confirm = page.locator('#lic-confirm-btn');
        const file = n => 'tests/license/vectors/'+n+'.tslic';
        await input.fill(fs.readFileSync(file(1),'utf8').replace('eyJ','xyJ'));
        await page.locator('#lic-import-result:not(.hidden)').waitFor();
        assert(await confirm.isDisabled());
        await page.locator('#lic-import-file').setInputFiles(file(1));
        await page.locator('#lic-confirm-btn:enabled').waitFor();
        assert.equal(await input.inputValue(), '');
        assert.match(await page.locator('#lic-import-file-status').innerText(),/1\.tslic/);
        await page.locator('#license-import-modal .sheet').screenshot({path:out+'/preview.png'});
        await confirm.click();
        await card.getByText('RM01-000018').waitFor();
        await page.locator('#act-banner-wrap').waitFor({state:'hidden'});
        assert.equal(await card.locator('#dl-summary-pill').innerText(),'已激活');
        const activationDate=card.locator('.dl-identity .kv').filter({hasText:'激活日期'});
        assert.match(await activationDate.innerText(),/2026-12-18/);
        assert.equal(await card.getByText(/签发于 2026-12-18/).count(),2);
        await page.screenshot({path:out+'/security.png'});
        assert.equal(await page.evaluate(() => buildDeviceInfoClipboardText()),
            'TianshanOS Device Info\nDevice Binding: TSD1-1ADK-VX6G-NQX3-SZ3B\nTianshanOS: 0.7.2+host\nIdentity: Registered\nModel No.: RM-01\nSN: RM01-000018\nIdentity Revision: 1');
        for (const n of [2,3,3]) {
            await open.click();
            await input.fill(fs.readFileSync(file(n),'utf8'));
            await confirm.click();
            await page.locator('#license-import-modal.hidden').waitFor({state:'attached'});
            await open.waitFor();
        }
        assert.match(await card.innerText(),/RM01-000088/);
        assert.match(await activationDate.innerText(),/2026-12-18/);
        assert.match(await card.innerText(),/高级诊断导出/);
        assert.doesNotMatch(await card.innerText(),/diag\.pro|tti\.[12]|vault\.1/);
        async function checkRelaxLabel(label) {
            await open.click();
            await input.fill(fs.readFileSync(file('relax'), 'utf8'));
            await page.locator('#lic-confirm-btn:enabled').waitFor();
            await page.locator('#lic-import-preview').getByText(label, {exact:true}).waitFor();
            await page.keyboard.press('Escape');
            await input.waitFor({state:'hidden'});
        }
        await checkRelaxLabel('最低系统版本降至 v0.7.2');
        await page.setViewportSize({width:390,height:844});
        await page.goto(L.pageUrl(fx.origin,'/security?focus=license',{lang:'en-US'}));
        await card.getByText('RM01-000088').waitFor();
        await page.screenshot({path:out+'/mobile.png'});
        await open.evaluate(el => el.scrollIntoView({block:'center'}));
        await page.screenshot({path:out+'/mobile-actions.png'});
        assert(await card.evaluate(el => el.scrollWidth <= el.clientWidth));
        await open.click();
        await input.waitFor();
        await page.keyboard.press('Escape');
        await open.focus();
        await page.keyboard.press('Enter');
        await input.waitFor();
        await page.keyboard.press('Escape');
        await input.waitFor({state:'hidden'});
        await checkRelaxLabel('Minimum OS version lowered to v0.7.2');
        // Resolve two independent reads out of order, then supersede one with a paste.
        await open.click();
        await page.evaluate(async () => {
            let finish;
            const slow = readLicenseFileToModal({name:'old', size:3, text:() => new Promise(r => finish = r)});
            await readLicenseFileToModal(new File(['new'], 'new'));
            finish('old');
            await slow;
        });
        assert.equal(await input.inputValue(), '');
        assert.match(await page.locator('#lic-import-file-status').innerText(),/^new /);
        assert.equal(await input.evaluate(el=>licenseFileContents.get(el)), 'new');
        await page.evaluate(() => {
            window.pendingRead = readLicenseFileToModal({name:'old', size:3,
                text:() => new Promise(resolve => window.finishRead = resolve)});
        });
        const pasted = fs.readFileSync(file(3), 'utf8');
        await input.fill(pasted);
        await page.evaluate(() => { window.finishRead('old'); return window.pendingRead; });
        assert.equal(await input.inputValue(), pasted);
        assert.equal(await input.evaluate(el=>licenseFileContents.has(el)), false);
        await page.locator('#lic-confirm-btn:enabled').waitFor();
        let release;
        const delay = new Promise(resolve => release = resolve);
        await page.route('**/api/v1/license/import', async route => {
            await delay;
            await route.fulfill({json:{code:0,data:{result:'TS_LIC_ERR_STORAGE'}}});
        }, {times:1});
        await confirm.click();
        assert(!await input.isEditable() && await confirm.isDisabled());
        assert(await page.locator('#lic-import-file').isDisabled());
        const modal = page.locator('#license-import-modal');
        await page.keyboard.press('Escape');
        assert(await modal.isVisible());
        await modal.locator('.sf button:not(.primary)').click();
        assert(await modal.isVisible());
        await modal.locator('.xbtn').click();
        assert(await modal.isVisible());
        await modal.dispatchEvent('click');
        assert(await modal.isVisible());
        await page.evaluate(() => {
            const dataTransfer = new DataTransfer();
            dataTransfer.items.add(new File(['other'], 'other.tslic'));
            document.getElementById('license-import-modal').dispatchEvent(new DragEvent('drop', {dataTransfer}));
        });
        assert.equal(await input.inputValue(), pasted);
        release();
        await page.locator('#lic-import-result:not(.hidden)').filter({hasText:/could not save the license/i}).waitFor();
        assert(await input.isEditable() && await confirm.isEnabled());
        assert(await page.locator('#lic-import-file').isEnabled());
        await confirm.click();
        await input.waitFor({state:'hidden'});
        console.log('PASS license WebUI, stale reads, paste, import lock, drop, dismiss guard, unlock, retry and relaxed OS labels');
    } finally {
        host.kill();
        await browser.close();
        await fx.stop();
    }
})().catch(e => {console.error(e);process.exitCode=1;});
