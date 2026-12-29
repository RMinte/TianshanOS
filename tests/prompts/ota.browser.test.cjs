const {primary}=require('./glass-pixels.cjs')
const {test} = require('node:test');
const assert = require('node:assert/strict');
const kit = require('./pagekit.cjs');

kit.install();
const deferred = () => {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return {promise, resolve};
};

async function otaPage(language, mode, run) {
    const target = {label: 'ota_1', address: 0x360000, size: 0x340000, version: '0.6.2+target', project: 'TianShanOS', is_bootable: true};
    const state = {app: 'idle', www: 'idle', wwwStart: 0, firmwareWritten: false, wwwWritten: false, wwwBusy: false,
        running: {...target, label: 'ota_0', address: 0x20000, version: '0.6.1+old'}};
    const respond = call => {
        switch (call.endpoint) {
            case 'ota/server/get': return {code: 0, data: {url: 'https://ota.fixture.invalid'}};
            case 'ota/version': return {code: 0, data: {version: state.running.version, project: 'TianShanOS', compile_date: 'Oct 1 2026', compile_time: '00:00:00'}};
            case 'ota/partitions':
                if (mode === 'sd-busy-once' && state.wwwWritten && !state.busySeen) {
                    state.busySeen = true;
                    return {code:0, data:{direct_upload:true, sd_busy:true, recovery_pending:null}};
                }
                return {code: 0, data: {running: state.running, next: target, boot: state.firmwareWritten ? target : state.running, direct_upload:!mode.startsWith('manual-'),www_capacity:32,sd_mounted:true,recovery_pending:false}};
            case 'ota/test_connection': return {code: 0, data: {dns_ok: true, tcp_ok: true, http_ok: true}};
            case 'ota/progress': return {code: 0, data: {state: state.app, percent: 100}};
            case 'ota/www/start':
            case 'ota/www/start_sdcard':
                if (state.wwwStart) return {code: state.wwwStart, message: 'WWW start refused'};
                state.wwwBusy = true;
                state.www = 'writing';
                return {code: 0, data: {status: 'started'}};
            case 'ota/www/progress': return {code: 0, data: {state: state.www, running: state.wwwBusy, percent: 20}};
            case 'ota/upgrade_url':
            case 'ota/upgrade_file': state.app = 'writing'; return {code: 0, data: {status: 'started'}};
            case 'storage/info': return {code: 0, data: {type: 'file'}};
            case 'ota/abort':
                if (state.abortRefused) return {code: 7, message: 'SD OTA cannot be cancelled'};
                state.app = 'idle'; return {code: 0};
            case 'ota/firmware':
                state.firmwareWritten = true;
                state.app = 'pending_reboot';
                return {status: 'success'};
            case 'ota/www':
                if (mode === 'upload-drop') return kit.DROP;
                if (mode === 'retry-web' && !state.failedWeb) {
                    state.failedWeb = true;
                    return {status:'failed', stage:'webui_write', error:'ESP_FAIL'};
                }
                if (state.wwwBusy) return {status: 'error', error: 'OTA already in progress'};
                state.wwwWritten = true;
                return {status: 'success'};
            case 'system/reboot':
                if (mode !== 'old-firmware') state.running = {...target};
                if (mode === 'wrong-build') state.running.version = '0.6.2+other';
                return {code: 0, data: {status: 'rebooting'}};
        }
    };
    await kit.withPage(language, respond, async d => {
        const gate = deferred(), reached = deferred();
        await d.page.route('https://ota.fixture.invalid/**', async route => {
            const url = route.request().url();
            if (url.endsWith('/version')) {
                const hash = require('node:crypto').createHash('sha256').update(Buffer.alloc(32)).digest('hex');
                await route.fulfill({json: {sha256:hash,www_size:32,www_sha256:hash,version: target.version, compile_date: 'Oct 13 2026', compile_time: '00:00:00', size: 32}});
                return;
            }
            if (mode === 'download-paused' && url.endsWith('/www.bin')) {
                reached.resolve();
                await gate.promise;
            }
            await route.fulfill({body: Buffer.alloc(32), contentType: 'application/octet-stream', headers: {'Content-Length': '32'}});
        });
        await d.page.evaluate(() => {
            api.token = 'fixture'; api.username = 'root'; api.level = 2;
            closeLoginModal();
            router.navigate('/ota');
        });
        await d.page.waitForSelector('#ota-server-input');
        await d.page.locator('#ota-server-input').fill('https://ota.fixture.invalid');
        if (mode === 'retry-web') {
            await d.page.route('**/api/v1/ota/www*',async route=>{
                reached.resolve();
                await gate.promise;
                await route.continue();
            },{times:1});
        }
        if (!mode.startsWith('manual-')) {
            await d.page.locator('#ota-check-btn').click();
            await d.page.locator('#ota-server-start').click();
        }
        try { await run({...d, state, gate, reached}); }
        finally { gate.resolve(); }
    });
}

async function leaveDuringWebStart({page,state,reached,gate}, reply) {
    await manualInput(page,'URL',true);
    await page.evaluate(()=>otaFromUrl());
    await page.route('**/api/v1/ota/www/start',async route=>{
        reached.resolve();
        await gate.promise;
        await reply(route);
    });
    state.app='pending_reboot';
    await page.evaluate(()=>{window.otaTestStart=refreshOtaProgress();});
    await reached.promise;
    await leaveOtaPage(page);
}

test('a late WWW start cannot restart page polling, but reboot verification survives navigation',async()=>{
    await otaPage('en-US','manual-www-navigation',async fixture=>{
        const {page,gate,state,calls}=fixture;
        await leaveDuringWebStart(fixture,route=>route.fulfill({json:{code:0,data:{status:'started'}}}));
        gate.resolve();
        await page.evaluate(()=>window.otaTestStart);
        assert.equal(await page.evaluate(()=>otaProgressInterval),null);
        assert.equal(calls.filter(c=>c.endpoint==='ota/www/progress').length,0);
        state.www='completed';
        const old=state.running;
        await returnToOtaPage(page);
        await page.waitForFunction(()=>rebootCheckInterval!==null);
        const booted=state.running;
        state.running=old;
        await leaveOtaPage(page);
        await returnToOtaPage(page);
        await page.locator('#reboot-countdown').waitFor();
        state.running=booted;
        await page.waitForFunction(()=>otaUpgrade.phase==='done');
        assert.equal(calls.filter(c=>c.endpoint==='system/reboot').length,1);
    });
});

test('a lost WebUI start reply after re-entry replaces downloading with an actionable unknown result',async()=>{
    await otaPage('en-US','manual-www-navigation',async fixture=>{
        const {page,gate,state,calls}=fixture;
        await leaveDuringWebStart(fixture,route=>route.abort('connectionreset'));
        state.www='downloading';
        await returnToOtaPage(page);
        await page.locator('#ota-abort-btn').waitFor();
        gate.resolve();
        await page.evaluate(()=>window.otaTestStart);
        assert.equal(await page.locator('#ota-state-text').innerText(),await page.evaluate(()=>t('failure.ops.ota.upgradewww.unknown')));
        assert(await page.locator('#ota-abort-btn').isHidden());
        assert(await page.locator('#ota-www-retry').isHidden());
        const read=page.waitForResponse(r=>r.url().endsWith('/ota/partitions'));
        await page.locator('#ota-read-status').click();
        await read;
        assert(!calls.some(c=>c.endpoint==='system/reboot'));
    });
});

test('a WebUI refusal while away survives repeat visits until an explicit retry',async()=>{
    await otaPage('en-US','manual-www-navigation',async fixture=>{
        const {page,gate,calls}=fixture;
        await leaveDuringWebStart(fixture,route=>route.fulfill({json:{code:7,message:'WWW start refused'}}));
        gate.resolve();
        await page.evaluate(()=>window.otaTestStart);
        await page.unroute('**/api/v1/ota/www/start');
        await returnToOtaPage(page);
        await page.locator('#ota-www-retry').waitFor();
        await leaveOtaPage(page);
        await returnToOtaPage(page);
        const retry=page.waitForResponse(r=>r.url().endsWith('/ota/www/start'));
        await page.locator('#ota-www-retry').click();
        await retry;
        assert.equal(calls.filter(c=>c.endpoint==='ota/upgrade_url').length,1);
        assert.equal(calls.filter(c=>c.endpoint==='ota/www/start').length,1);
    });
});

test('logout during reboot verification releases the task and its timers',async()=>{
    await otaPage('en-US','old-firmware',async({page})=>{
        await page.locator('#reboot-countdown').waitFor();
        await page.evaluate(()=>logout());
        assert(await page.evaluate(()=>!otaUpgrade && rebootCheckInterval===null && otaProgressInterval===null));
    });
});

async function manualOpen(page) {
    const value = await page.locator('#ota-manual [aria-expanded]').getAttribute('aria-expanded');
    assert.match(value,/^(true|false)$/);
    return value === 'true';
}

async function manualInput(page, source, includeWww) {
    await page.waitForFunction(() => document.getElementById('ota-current-version')?.textContent.includes('0.6.'));
    if(!await manualOpen(page))await page.locator('#ota-manual [aria-expanded]').click();
    const prefix = source === 'URL' ? 'ota-url' : 'ota-file';
    await page.locator(`#${prefix}-input`).fill(source === 'URL'
        ? 'https://ota.fixture.invalid/firmware.bin' : '/sdcard/update/TianShanOS.bin');
    await page.locator(`#${prefix}-include-www`).getByRole('checkbox').setChecked(includeWww);
}

async function leaveOtaPage(page) {
    await page.evaluate(() => {
        router.register('/ota-test-away', async () => {
            Tianshan.clearPage();
            document.getElementById('page-content').innerHTML = '<div id="ota-test-away">Another page</div>';
        });
        router.navigate('/ota-test-away');
    });
    await page.locator('#ota-test-away').waitFor();
}

async function returnToOtaPage(page) {
    await page.evaluate(() => { router.navigate('/ota'); });
    await page.waitForFunction(() => document.getElementById('ota-current-version')?.textContent.includes('0.6.'));
}

async function expectIndependentProgress(page, abortVisible) {
    assert.equal(await page.locator('#ota-progress-section').isVisible(), true);
    assert.equal(await page.locator('#ota-abort-btn').isVisible(), abortVisible);
    assert.deepEqual(await page.locator('#ota-progress-section').evaluate(section => ({
        card: section.classList.contains('card'),
        parent: section.parentElement.className,
        followsPageHeading: section.previousElementSibling?.querySelector('h1')?.textContent === t('ota.firmwareUpgrade'),
        folded: !!section.closest('details,.ota-section,[data-glass-accordion-panel]'),
        title: section.querySelector('h2').textContent === t('ota.upgradeProgress')
    })), {card: true, parent: 'ota-col', followsPageHeading: true, folded: false, title: true});
    for (const width of [1440, 390]) {
        await page.setViewportSize({width, height: 1000});
        const card = await page.locator('#ota-progress-section').boundingBox();
        const bar = await page.locator('#ota-progress-section .bar').boundingBox();
        const fill = await page.locator('#ota-progress-bar').boundingBox();
        const percent = await page.locator('#ota-progress-percent').boundingBox();
        assert(card.x >= 0 && card.x + card.width <= width);
        assert(bar.width > 0 && bar.x >= card.x && bar.x + bar.width <= card.x + card.width);
        assert(fill.width >= 0 && fill.width <= bar.width);
        assert(percent.x >= card.x && percent.x + percent.width <= card.x + card.width);
    }
}

for (const language of ['zh-CN', 'en-US']) {
    test(`${language}: idle and check-update states keep the independent progress card hidden`, async () => {
        await otaPage(language, 'manual-idle', async ({page, calls}) => {
            assert.equal(await page.locator('.ota-col > .card, .ota-col > .ota-folds .ota-section').count(), 4);
            assert.equal(await page.locator('#ota-progress-section').isVisible(), false);
            await page.locator('#ota-check-btn').click();
            await page.locator('#ota-server-start').waitFor();
            assert.equal(await page.locator('#ota-progress-section').isVisible(), false);
            assert.equal(await manualOpen(page), false);
            assert.equal(calls.filter(call => /ota\/(firmware|upgrade_url|upgrade_file)/.test(call.endpoint)).length, 0);
        });
    });

    for (const source of ['URL', 'SD card']) for (const includeWww of [true, false]) {
        test(`${language}: ${source} ${includeWww ? 'both images' : 'firmware-only'} progress stays visible with manual controls folded`, async () => {
            await otaPage(language, 'manual-progress-card', async ({page, calls, state}) => {
                await manualInput(page, source, includeWww);
                const start = source === 'URL' ? '#ota-url-start' : '#ota-file-start';
                await page.locator(start).click();
                await page.waitForFunction(() => otaUpgrade?.phase === 'app');
                await page.locator('#ota-manual [aria-expanded]').click();
                await page.evaluate(() => refreshOtaProgress());
                assert.equal(await manualOpen(page), false);
                await expectIndependentProgress(page, true);
                state.app = 'pending_reboot';
                await page.evaluate(() => refreshOtaProgress());
                // A concurrent automatic poll may already own the request.
                if (includeWww) {
                    await page.waitForFunction(() => otaUpgrade?.phase === 'www' && !otaProgressRequest);
                    await expectIndependentProgress(page, true);
                    state.www = 'completed';
                    state.wwwBusy = false;
                    await page.evaluate(() => refreshOtaProgress());
                }
                await page.waitForFunction(() => otaUpgrade?.phase === 'reboot' && !otaProgressRequest);
                await expectIndependentProgress(page, false);
                const wwwStarts = calls.filter(call => call.endpoint === 'ota/www/start' || call.endpoint === 'ota/www/start_sdcard');
                assert.equal(wwwStarts.length, includeWww ? 1 : 0);
                assert.equal(calls.filter(call => call.endpoint === 'system/reboot').length, 1);
                assert.equal(await manualOpen(page), false);
            });
        });
    }

    test(`${language}: repeated SD WWW retries preserve the source until the successful write`, async () => {
        await otaPage(language, 'manual-retry', async ({page, calls, state}) => {
            await manualInput(page, 'SD card', true);
            await page.evaluate(() => otaFromFile());
            state.app = 'pending_reboot';
            state.wwwStart = 7;
            await page.evaluate(() => refreshOtaProgress());
            const secondReply = page.waitForResponse(response => response.url().endsWith('/api/v1/ota/www/start_sdcard'));
            await page.locator('#ota-www-retry').click();
            await secondReply;
            await page.waitForFunction(() => otaUpgrade.phase === 'done');
            state.wwwStart = 0;
            const thirdReply = page.waitForResponse(response => /\/api\/v1\/ota\/www\/start(?:_sdcard)?$/.test(response.url()));
            await page.locator('#ota-www-retry').click();
            await thirdReply;
            await page.waitForFunction(() => otaUpgrade.phase === 'www');
            const starts = calls.filter(call => call.endpoint === 'ota/www/start_sdcard');
            assert.equal(starts.length, 3);
            assert(starts.every(call => call.params.file === '/sdcard/update/www.bin'));
            assert.equal(calls.filter(call => call.endpoint === 'ota/www/start').length, 0);
            assert.equal(calls.filter(call => call.endpoint === 'system/reboot').length, 0);
            state.www = 'completed';
            state.wwwBusy = false;
            await page.waitForFunction(() => document.getElementById('ota-state-text').textContent === t('ui.allUpgradeComplete'));
            assert.equal(calls.filter(call => call.endpoint === 'system/reboot').length, 1);
        });
    });

    test(`${language}: leaving during SD path lookup does not block the next upgrade`, async () => {
        await otaPage(language, 'manual-path-navigation', async ({page, calls, gate, reached}) => {
            await manualInput(page, 'SD card', true);
            await page.route('**/api/v1/storage/info', async route => {
                reached.resolve();
                await gate.promise;
                await route.fulfill({json: {code: 0, data: {type: 'file'}}});
            });
            await page.evaluate(() => { window.otaTestStart = otaFromFile(); });
            await reached.promise;
            await leaveOtaPage(page);
            gate.resolve();
            await page.evaluate(() => window.otaTestStart);
            assert.equal(calls.filter(call => call.endpoint === 'ota/upgrade_file').length, 0);
            assert.equal(await page.evaluate(() => otaUpgrade), null);
            await returnToOtaPage(page);
            await manualInput(page, 'URL', false);
            await page.evaluate(() => otaFromUrl());
            assert.equal(calls.filter(call => call.endpoint === 'ota/upgrade_url').length, 1);
            assert.equal(await page.evaluate(() => otaUpgrade.phase), 'app');
        });
    });

    for (const source of ['URL', 'SD card']) for (const includeWww of [true, false]) {
        test(`${language}: ${source} acknowledgement after navigation resumes ${includeWww ? 'both images' : 'firmware-only'}`, async () => {
            await otaPage(language, 'manual-ack-navigation', async ({page, calls, state, gate, reached}) => {
                await manualInput(page, source, includeWww);
                const startEndpoint = source === 'URL' ? 'ota/upgrade_url' : 'ota/upgrade_file';
                await page.route(`**/api/v1/${startEndpoint}`, async route => {
                    calls.push({endpoint: startEndpoint, params: route.request().postDataJSON()});
                    state.app = 'writing';
                    reached.resolve();
                    await gate.promise;
                    await route.fulfill({json: {code: 0, data: {status: 'started'}}});
                });
                await page.evaluate(source => {
                    window.otaTestStart = source === 'URL' ? otaFromUrl() : otaFromFile();
                }, source);
                await reached.promise;
                await leaveOtaPage(page);
                gate.resolve();
                await page.evaluate(() => window.otaTestStart);
                assert.equal(await page.evaluate(() => otaUpgrade.phase), 'app');
                assert.equal(calls.filter(call => call.endpoint === 'system/reboot').length, 0);
                state.app = 'pending_reboot';
                const wwwEndpoint = source === 'URL' ? 'ota/www/start' : 'ota/www/start_sdcard';
                const wwwReply = includeWww ? page.waitForResponse(response => response.url().endsWith(`/api/v1/${wwwEndpoint}`)) : null;
                await returnToOtaPage(page);
                if (includeWww) {
                    await wwwReply;
                    await page.waitForFunction(() => otaUpgrade.phase === 'www');
                    const starts = calls.filter(call => call.endpoint === wwwEndpoint);
                    assert.equal(starts.length, 1);
                    assert.equal(starts[0].params[source === 'URL' ? 'url' : 'file'], source === 'URL'
                        ? 'https://ota.fixture.invalid/www.bin' : '/sdcard/update/www.bin');
                    assert.equal(calls.filter(call => call.endpoint === 'system/reboot').length, 0);
                    state.www = 'completed';
                    state.wwwBusy = false;
                } else assert.equal(calls.filter(call => call.endpoint === 'ota/www/start' || call.endpoint === 'ota/www/start_sdcard').length, 0);
                await page.waitForFunction(() => document.getElementById('ota-state-text').textContent === t('ui.allUpgradeComplete'));
                assert.equal(calls.filter(call => call.endpoint === startEndpoint).length, 1);
                assert.equal(calls.filter(call => call.endpoint === 'system/reboot').length, 1);
            });
        });
    }

    test(`${language}: acknowledged manual abort hides progress and permits a new upgrade`, async () => {
        await otaPage(language, 'manual-abort', async ({page, calls}) => {
            if(!await manualOpen(page))await page.locator('#ota-manual [aria-expanded]').click();
            await page.locator('#ota-url-input').fill('https://ota.fixture.invalid/firmware.bin');
            await page.locator('#ota-url-include-www').getByRole('checkbox').uncheck();
            await page.locator('#ota-url-start').click();
            await page.locator('#ota-abort-btn').click();
            await kit.confirmSheet(page);
            await page.locator('#ota-progress-section').waitFor({state: 'hidden'});
            assert.equal(calls.filter(call => call.endpoint === 'ota/abort').length, 1);
            assert.equal(calls.filter(call => call.endpoint === 'system/reboot').length, 0);
            await page.locator('#ota-url-start').click();
            await page.waitForFunction(() => document.getElementById('ota-abort-btn').style.display !== 'none');
            assert.equal(calls.filter(call => call.endpoint === 'ota/upgrade_url').length, 2);
        });
    });

    for (const includeWww of [true, false]) {
        test(`${language}: delayed abort refresh leaves the next SD ${includeWww ? 'both-image' : 'firmware-only'} polling active`, async () => {
            await otaPage(language, 'manual-delayed-abort', async ({page, calls, state, gate, reached}) => {
                await manualInput(page, 'URL', false);
                await page.locator('#ota-url-start').click();
                // Hold the real metadata request made after acknowledging abort.
                await page.route('**/api/v1/ota/server/get', async route => {
                    reached.resolve();
                    await gate.promise;
                    await route.fulfill({json: {code: 0, data: {url: 'https://ota.fixture.invalid'}}});
                });
                await page.evaluate(() => {
                    const originalAbort = abortOta;
                    abortOta = () => (window.otaTestAbort = originalAbort());
                });
                await page.locator('#ota-abort-btn').click();
                await kit.confirmSheet(page);
                await reached.promise;
                assert.equal(await page.evaluate(() => otaUpgrade), null);
                await manualInput(page, 'SD card', includeWww);
                await page.locator('#ota-file-start').click();
                await page.waitForFunction(() => otaUpgrade?.phase === 'app' && otaProgressInterval !== null);
                const nextTimer = await page.evaluate(() => otaProgressInterval);
                gate.resolve();
                await page.evaluate(() => window.otaTestAbort);
                assert.equal(await page.evaluate(() => otaProgressInterval), nextTimer);
                const wwwReply = includeWww ? page.waitForResponse(response => response.url().endsWith('/api/v1/ota/www/start_sdcard')) : null;
                state.app = 'pending_reboot';
                if (includeWww) {
                    await wwwReply;
                    await page.waitForFunction(() => otaUpgrade.phase === 'www');
                    assert.equal(calls.filter(call => call.endpoint === 'ota/www/start_sdcard').length, 1);
                    assert.equal(calls.filter(call => call.endpoint === 'system/reboot').length, 0);
                    state.www = 'completed';
                    state.wwwBusy = false;
                }
                await page.waitForFunction(() => document.getElementById('ota-state-text').textContent === t('ui.allUpgradeComplete'));
                assert.equal(calls.filter(call => call.endpoint === 'system/reboot').length, 1);
                assert.equal(calls.filter(call => call.endpoint === 'ota/www/start_sdcard').length, includeWww ? 1 : 0);
            });
        });
    }

    test(`${language}: real OTA page keeps one owner while WWW download is slow`, async () => {
        await otaPage(language, 'download-paused', async ({page, calls, reached, gate, state}) => {
            await reached.promise;
            assert.equal(state.firmwareWritten, false, 'both images must finish downloading before the first upload');
            assert.equal(await manualOpen(page), false);
            await expectIndependentProgress(page, false);
            await page.waitForTimeout(1500);
            assert.equal(calls.filter(call => call.endpoint === 'ota/www/start').length, 0);
            assert.equal(calls.filter(call => call.endpoint === 'system/reboot').length, 0);
            gate.resolve();
            await page.waitForFunction(() => document.getElementById('ota-state-text').textContent === t('ui.allUpgradeComplete'));
            assert.equal(state.firmwareWritten, true);
            assert.equal(state.wwwWritten, true);
            assert.equal(calls.filter(call => call.endpoint === 'system/reboot').length, 1);
            const request = calls.find(call => call.endpoint === 'system/reboot');
            assert.equal(request.params.delay, 1000);
        });
    });

    test(`${language}: temporary SD contention only rechecks the boot target`, async () => {
        await otaPage(language, 'sd-busy-once', async ({page,calls,state}) => {
            await page.waitForFunction(() => document.getElementById('ota-state-text').textContent === t('ui.allUpgradeComplete'));
            assert.equal(state.busySeen, true);
            for (const endpoint of ['ota/firmware','ota/www','system/reboot'])
                assert.equal(calls.filter(c => c.endpoint === endpoint).length, 1);
        });
    });

    test(`${language}: retry targets only the failed WebUI and verifies the boot choice`,async()=>{
        await otaPage(language,'retry-web',async({page,calls,state,gate,reached})=>{
            await reached.promise;
            await leaveOtaPage(page);
            await returnToOtaPage(page);
            gate.resolve();
            const retry = page.locator('#ota-retry-web');
            await retry.waitFor();
            await retry.scrollIntoViewIfNeeded();
            await page.waitForTimeout(470);
            await primary(page,retry);
            const writes = endpoint => calls.filter(c=>c.endpoint===endpoint).length;
            assert.equal(writes('system/reboot'),0);
            state.firmwareWritten=false;
            const targetCheck=deferred(),requested=deferred();
            await page.route('**/api/v1/ota/partitions',async route=>{
                requested.resolve();
                await targetCheck.promise;
                await route.continue();
            },{times:1});
            await retry.click();
            await requested.promise;
            try {assert(await retry.isDisabled());} finally {targetCheck.resolve();}
            await page.waitForFunction(()=>otaUpgrade.phase==='done');
            assert.equal(writes('ota/www'),1);
            assert(await retry.isEnabled());
            state.firmwareWritten=true;
            const sent=deferred(),release=deferred();
            await page.route('**/api/v1/ota/www*',async route=>{
                sent.resolve(new URL(route.request().url()).searchParams.has('pair'));
                await release.promise;
                await route.continue();
            },{times:1});
            await retry.click();
            try {
                assert(await sent.promise);
                assert.equal(await page.evaluate(()=>otaUpgrade.rows[2]),'pending');
            } finally { release.resolve(); }
            await page.waitForFunction(()=>document.getElementById('ota-state-text').textContent===t('ui.allUpgradeComplete'));
            assert.equal(writes('ota/firmware'),1);
            assert.equal(writes('ota/www'),2);
            assert.equal(writes('system/reboot'),1);
        });
    });

    test(`${language}: a lost WWW upload answer shows partial, unconfirmed success without reboot`, async () => {
        await otaPage(language, 'upload-drop', async ({page, calls, state}) => {
            await page.waitForFunction(() => document.getElementById('ota-state-text').textContent === t('otaFlow.stateUnknownTitle'));
            assert.equal(state.firmwareWritten, true);
            assert.equal(state.wwwWritten, false);
            assert(await page.isHidden('#ota-retry-web'));
            assert.equal(calls.filter(call => call.endpoint === 'system/reboot').length, 0);
            assert(await page.locator('#ota-read-status').isVisible());
        });
    });

    test(`${language}: a different build in the target partition is never announced as successful`, async () => {
        await otaPage(language, 'wrong-build', async ({page}) => {
            await page.waitForFunction(() => document.getElementById('ota-state-text').textContent === t('promptRepair.otaRebootMismatch'));
            assert.match(await page.locator('#ota-message').textContent(), /0\.6\.2\+other/);
            assert(await page.locator('#ota-read-status').isVisible());
        });
    });

    test(`${language}: readable old firmware times out with an actionable unconfirmed result`, async () => {
        await otaPage(language, 'old-firmware', async ({page}) => {
            await page.waitForSelector('#reboot-countdown');
            await page.evaluate(() => { rebootStartTime -= 121000; });
            await page.waitForFunction(() => document.getElementById('ota-state-text').textContent === t('promptRepair.otaRebootUnconfirmed'));
            assert.match(await page.locator('#ota-message').textContent(), /0\.6\.2\+target/);
            await page.locator('#ota-message [data-action="reload"]', {strict: true}).waitFor();
            assert(await page.locator('#ota-read-status').isVisible());
        });
    });
}


for (const language of ['zh-CN', 'en-US']) {
    for (const source of ['URL', 'SD card']) {
        test(`${language}: real ${source} controls retain B through companion retries and select C for the next attempt`, async () => {
            await otaPage(language, 'manual-source-snapshot', async ({page, calls, state}) => {
                await manualInput(page, source, true);
                const url = source === 'URL';
                const selector = url ? '#ota-url-input' : '#ota-file-input';
                const action = url ? '#ota-url-start' : '#ota-file-start';
                const appEndpoint = url ? 'ota/upgrade_url' : 'ota/upgrade_file';
                const wwwEndpoint = url ? 'ota/www/start' : 'ota/www/start_sdcard';
                const field = url ? 'url' : 'file';
                const selected = url ? 'https://ota.fixture.invalid/B/firmware.bin' : '/sdcard/B/TianShanOS.bin';
                const next = url ? 'https://ota.fixture.invalid/C/firmware.bin' : '/sdcard/C/TianShanOS.bin';
                await page.locator(selector).fill(selected);
                // The UI enters 'app' before the start request reaches the fixture.
                const appStarted = page.waitForResponse(response =>
                    new URL(response.url()).pathname === `/api/v1/${appEndpoint}`);
                await page.locator(action).click();
                await appStarted;
                await page.waitForFunction(() => otaUpgrade?.phase === 'app');
                assert.equal(calls.find(call => call.endpoint === appEndpoint).params[field], selected);
                await page.locator(selector).fill(next);
                await page.locator('#ota-server-input').fill('https://ota.fixture.invalid/C');
                state.wwwStart = 7; state.app = 'pending_reboot';
                await page.evaluate(() => refreshOtaProgress());
                await page.locator('#ota-www-retry').click();
                await page.waitForFunction(() => otaUpgrade?.phase === 'done');
                state.wwwStart = 0;
                await page.locator('#ota-www-retry').click();
                await page.waitForFunction(() => otaUpgrade?.phase === 'www');
                const starts = calls.filter(call => call.endpoint === wwwEndpoint);
                assert.equal(starts.length, 3);
                for (const call of starts) {
                    assert.equal(call.params[field], url ? 'https://ota.fixture.invalid/B/www.bin' : '/sdcard/B/www.bin');
                }
                assert.equal(calls.filter(call => call.endpoint === 'system/reboot').length, 0);
                state.www = 'completed'; state.wwwBusy = false;
                await page.evaluate(() => refreshOtaProgress());
                await page.waitForFunction(() => otaUpgrade?.phase === 'done');
                // Keep C's first progress request in flight: a second refresh
                // coalesces rather than promising the companion has started.
                const progressStarted = page.waitForRequest('**/api/v1/ota/progress');
                const companionCompleted = page.waitForResponse(response =>
                    new URL(response.url()).pathname === `/api/v1/${wwwEndpoint}`);
                const progressRelease = deferred();
                await page.route('**/api/v1/ota/progress', async route => {
                    await progressRelease.promise;
                    await route.fallback();
                }, {times: 1});
                try {
                    const nextAppStarted = page.waitForResponse(response =>
                        new URL(response.url()).pathname === `/api/v1/${appEndpoint}`);
                    await page.locator(action).click();
                    await nextAppStarted;
                    await page.waitForFunction(() => otaUpgrade?.phase === 'app');
                    const apps = calls.filter(call => call.endpoint === appEndpoint);
                    assert.equal(apps.length, 2); assert.equal(apps[1].params[field], next);
                    await progressStarted;
                    state.app = 'pending_reboot';
                    await page.evaluate(() => refreshOtaProgress());
                } finally { progressRelease.resolve(); }
                await companionCompleted;
                await page.waitForFunction(() => otaUpgrade?.phase === 'www');
                const completedStarts = calls.filter(call => call.endpoint === wwwEndpoint);
                assert.equal(completedStarts.length, 4);
                const last = completedStarts.at(-1);
                assert.equal(last.params[field], url ? 'https://ota.fixture.invalid/C/www.bin' : '/sdcard/C/www.bin');
            });
        });
    }
    test(`${language}: refusing SD abort through the real confirmation keeps progress and normal completion`, async () => {
        await otaPage(language, 'manual-sd-refuse', async ({page, calls, state}) => {
            await manualInput(page, 'SD card', true);
            state.abortRefused = true;
            await page.locator('#ota-file-start').click();
            await page.waitForFunction(() => otaUpgrade?.phase === 'app');
            await page.locator('#ota-abort-btn').click();
            const refusal = page.waitForResponse(response=>response.url().endsWith('/api/v1/ota/abort')&&response.request().method()==='POST');
            await kit.confirmSheet(page);
            await refusal;
            await page.waitForFunction(() => otaUpgrade?.phase === 'app');
            assert.equal(calls.filter(call => call.endpoint === 'ota/abort').length, 1);
            assert.equal(await page.locator('#ota-progress-section').isVisible(), true);
            assert.equal(await page.evaluate(() => otaProgressInterval !== null), true);
            await kit.toastIs(page, 'error');
            assert.notEqual(await kit.toastText(page), await page.evaluate(() => t('toast.upgradeAborted')));
            state.app = 'pending_reboot';
            await page.evaluate(() => refreshOtaProgress());
            assert.equal(calls.filter(call => call.endpoint === 'ota/www/start_sdcard').length, 1);
            state.www = 'completed'; state.wwwBusy = false;
            await page.evaluate(() => refreshOtaProgress());
            assert.equal(calls.filter(call => call.endpoint === 'system/reboot').length, 1);
            await page.waitForFunction(() => otaUpgrade?.phase === 'done');
        });
    });
}

for (const language of ['zh-CN', 'en-US']) {
    test(`${language}: expired reboot session confirms minimal running identity without another login`, async () => {
        await otaPage(language, 'manual-reboot-session', async ({page, state}) => {
            state.running.version = '0.6.2+target';
            let rebooted = false, protected401 = false, probes = 0;
            await page.route('**/api/v1/system/reboot', async route => {
                rebooted = true; state.running = {...state.running, label: 'ota_1'};
                await route.fulfill({json: {code: 0, data: {status: 'rebooting'}}});
            });
            await page.route('**/api/v1/ota/progress', async route => {
                if (!rebooted) return route.fallback();
                protected401 = true;
                await route.fulfill({status: 401, json: {error: 'Unauthorized'}});
            });
            await page.route('**/api/v1/ota/partitions', async route => {
                if (!rebooted) return route.fallback();
                probes++;
                if (probes === 1) return route.abort('connectionrefused');
                // Same version in the old slot must not be accepted.
                const running = {label: probes === 2 ? 'ota_0' : state.running.label, version: state.running.version, project: 'TianShanOS'};
                await route.fulfill({json: {code: 0, data: {running}}});
            });
            await manualInput(page, 'SD card', false);
            await page.evaluate(() => otaFromFile()); state.app = 'pending_reboot';
            await page.evaluate(() => refreshOtaProgress());
            await page.evaluate(async () => {try {await api.call('ota.progress', null, 'GET');} catch(error) {window.expiredStatus=error.httpStatus;}});
            assert(protected401); assert.equal(await page.evaluate(() => window.expiredStatus),401);
            await page.waitForFunction(() => otaUpgrade?.phase === 'done');
            assert(probes >= 3);
            assert.equal(await page.locator('#login-modal').isVisible(), false);
            assert.equal(await page.locator('#ota-state-text').textContent(), await page.evaluate(() => t('ui.allUpgradeComplete')));
        });
    });
    test(`${language}: minimal partition response is not sent to full card rendering`, async () => {
        const running = {label:'ota_0', version:'0.6.1+old', project:'TianShanOS'};
        await kit.withPage(language, call => {
            if (call.endpoint === 'ota/partitions') return {code:0, data:{running}};
        }, async ({page, calls}) => {
            await page.evaluate(() => loadOtaPage());
            assert.equal(calls.filter(c => c.endpoint === 'ota/partitions').length, 1);
            assert.ok(calls.some(c => c.endpoint === 'ota/progress'), 'page load continued past partition rendering');
            assert.equal(await page.locator('#ota-partitions .partition-card').count(), 0);
        });
    });
}
