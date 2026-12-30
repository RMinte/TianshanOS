// What the user reads when a button fails, flow by flow, in the real page and in both languages.
//
// Every scenario drives one real handler of the page against a fake device whose answers are either the exact bytes the
// production firmware sends (tests/fixtures/failure-wire/*, written by tests/runtime/test_failure_wire.py) or a hand-made
// answer for a situation the firmware does not produce (the device never answered, an old firmware text ...).
// What the page shows - the toast or the inline note, its colour, and the folded details - is compared with the "golden"
// sentences in tests/fixtures/failure-texts/<file>.json. Those files are the list of every message of these flows: review
// them like a document. After an intentional wording change:  UPDATE_FIXTURES=1 node --test tests/prompts/flows.browser.test.cjs
const {test, after} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const kit = require('./pagekit.cjs');
const {DROP} = kit;

kit.install();

const UPDATE = process.env.UPDATE_FIXTURES === '1';
const wire = name => fs.readFileSync(path.resolve(__dirname, '../fixtures/failure-wire', name), 'utf8');
const ok = (data = {}) => ({code: 0, data});
const CJK = /[㐀-鿿＀-￯　-〿]/;

// ---------------------------------------------------------------------------------------------------------------------
// What a message must never contain, whatever the flow.
function checkSentence(language, shown, where) {
    assert(shown && shown.trim(), `${where}: nothing was shown`);
    const text = shown.replace(/“[^”]*”/g, '“”');   // what is inside the quotes is the user's own name for something
    assert(!/\{\w+\}|undefined|null|NaN|\[object|说明暂时无法显示|is unavailable\./i.test(text), `${where}: unfilled or unavailable text: ${text}`);
    assert(!/\b[a-z]+_[a-z0-9_]+\b/.test(text), `${where}: a machine code reached the user: ${text}`);
    assert(!/code=|errno|ESP_/.test(text), `${where}: an internal word reached the user: ${text}`);
    if (language === 'zh-CN') {
        assert(CJK.test(text), `${where}: no Chinese: ${text}`);
        const latin = (text.replace(/[“”‘’]/g, '').replace(/\/[\w.\-/]+/g, '').match(/[A-Za-z]{2,}/g) || []).filter(word => !['SSH', 'SD', 'DNS', 'IP', 'WebUI', 'automation', 'json', 'ID', 'LED', 'REST', 'Webhook', 'QR', 'URL', 'WebSocket', 'Socket', 'IO', 'HTTP', 'API', 'OS', 'tscfg',
            'WiFi', 'NAT', 'OTA', 'AGX', 'LPMU', 'DHCP', 'USB', 'CA', 'PKI', 'CSR', 'JSON', 'UTF', 'AP', 'STA', 'www', 'bin'].includes(word));
        assert.deepEqual(latin, [], `${where}: English in the Chinese text: ${text}`);
    } else {
        assert(!CJK.test(text.replace(/[“”’]/g, '')), `${where}: Chinese in the English text: ${text}`);
    }
}

// ---------------------------------------------------------------------------------------------------------------------
async function observeToast(page) {
    await page.waitForFunction(() => document.getElementById('toast')?.classList.contains('show') && /\S/.test(document.getElementById('toast').textContent));
    return page.evaluate(() => {
        const toast = document.getElementById('toast');
        const type = [...toast.classList].find(c => c.startsWith('toast-'))?.slice(6);
        const text = toast.querySelector('.toast-msg')?.textContent ?? toast.textContent;
        const details = toast.querySelector('.toast-detail')?.textContent ?? null;
        return {type, text, details: details && details.replace(/\d{1,2}:\d{2}:\d{2}/, '<time>')};
    });
}
async function observeInline(page, selector) {
    const element = page.locator(selector);
    await element.waitFor();
    return element.evaluate(node => ({type: 'inline', text: (node.querySelector('.note-msg') ?? node).textContent.trim(), details: node.querySelector('.note-detail')?.textContent.replace(/\d{1,2}:\d{2}:\d{2}/, '<time>') ?? null}));
}
// a text pane that keeps appending (command output): the last line is the latest message
async function observeLastLine(page, selector) {
    const element = page.locator(selector);
    await element.waitFor();
    return element.evaluate(node => ({type: 'line', text: node.textContent.split('\n').map(line => line.trim()).filter(Boolean).at(-1) ?? '', details: null}));
}
// A blocked delete explains itself in a dialog: read it, then close it the way a user would (the secondary button comes first).
async function observeSheet(page) {
    const sheet = page.locator('.confirm-sheet');
    await sheet.waitFor();
    const seen = await sheet.evaluate(node => {
        const body = node.querySelector('.t-body').cloneNode(true);
        const items = [...body.querySelectorAll('.grp .row')].map(row => [...row.children].map(cell => cell.textContent.trim()).join(' · '));   // the user's own rule names are listed under the sentence
        body.querySelectorAll('.grp').forEach(list => list.remove());
        return {type: 'sheet', title: node.querySelector('.st')?.textContent.trim() ?? '', text: body.textContent.trim().replace(/\s*\n\s*/g, ' / '), items,
            buttons: [...node.querySelectorAll('button[data-r]')].map(button => button.textContent.trim())};
    });
    await sheet.locator('button[data-r="0"], button[data-r="1"]').first().click();
    return seen;
}
async function observeField(page, id) {
    const message = page.locator(`#${id}`).locator('xpath=ancestor::*[contains(concat(" ",normalize-space(@class)," ")," row ") or contains(concat(" ",normalize-space(@class)," ")," fl ")][1]').locator('.fe-msg');
    await message.waitFor();
    return {type: 'field', text: (await message.textContent()).trim(), focused: await page.evaluate(id => document.activeElement?.id === id, id)};
}

const golden = new Map();   // file -> {scenario -> {language -> observation}}
const produced = new Map();
function goldenFile(file) { return path.resolve(__dirname, '../fixtures/failure-texts', file + '.json'); }
function expectedFor(file) {
    if (!golden.has(file)) golden.set(file, fs.existsSync(goldenFile(file)) ? JSON.parse(fs.readFileSync(goldenFile(file), 'utf8')) : {});
    return golden.get(file);
}
after(() => {
    if (!UPDATE) return;
    for (const [file, scenarios] of produced) {
        fs.mkdirSync(path.dirname(goldenFile(file)), {recursive: true});
        const sorted = Object.fromEntries(Object.entries(scenarios).sort(([a], [b]) => a.localeCompare(b)));
        fs.writeFileSync(goldenFile(file), JSON.stringify(sorted, null, 2) + '\n');
    }
});

// A scenario: id, setup(page, names) -> DOM the handler needs, act(page, names) -> runs the handler, device {endpoint: answer},
// show: 'toast' | {inline: selector} | {field: id}. `names` are the user's own names for the objects, in the language of the run.
const NAMES = {rule: ['夜间关灯', 'Night off'], source: ['温度', 'Temperature']};
const rootMessageFixtures=new Set(["monitor/set_server", "monitor/start", "monitor/stop", "hosts/remove", "hosts/update", "hosts/clear", "network/lpmu_access/start", "network/lpmu_access/status", "network/lpmu_access/log", "automation/config/refresh", "automation/config/backup", "automation/config/enable", "automation/variables/set", "automation/variables/delete", "automation/rules/add", "automation/rules/update", "automation/rules/delete", "automation/sources/add", "automation/sources/update", "automation/sources/delete", "automation/sources/add_mapping", "automation/sources/remove_mapping", "automation/config/preview", "automation/config/apply", "automation/sources/export", "automation/sources/import", "automation/rules/export", "automation/rules/import", "automation/test/ssh", "automation/proxy/websocket_test", "automation/proxy/socketio_test"]);
function scenarioTests(file, scenarios) {
    for (const language of ['zh-CN', 'en-US']) {
        for (const scenario of scenarios) {
            test(`${language}: ${file}: ${scenario.id}`, async () => {
                const respond = call => {
                    if (Object.hasOwn(scenario.device ?? {}, call.endpoint)) {
                        const answer = scenario.device[call.endpoint];
                        return typeof answer === 'function' ? answer(call) : answer;
                    }
                    if (call.endpoint === 'automation/config/status') return ok(shownConfiguration);
                    if (call.endpoint === 'automation/rules/list') return rulesList();
                    if (call.endpoint === 'automation/sources/list') return ok({...shownConfiguration, sources: []});
                };
                const names = {rule: NAMES.rule[language === 'zh-CN' ? 0 : 1], source: NAMES.source[language === 'zh-CN' ? 0 : 1]};
                await kit.withPage(language, respond, async ({page, calls}) => {
                    await page.evaluate(status => {
                        for (const kind of ['rules','sources','commands','hosts']) recordConfigurationList(kind,status,[]);
                    }, shownConfiguration);
                    await page.evaluate(() => {
                        const fetchOnce=window.fetch.bind(window);window.flowFetchCalls=[];
                        window.fetch=(url,options)=>{
                            const endpoint=new URL(url,location.href).pathname.replace('/api/v1/','');
                            let bodyPath;
                            if (typeof options?.body === 'string') { try { bodyPath = JSON.parse(options.body)?.path; } catch (_) {} }
                            flowFetchCalls.push({endpoint,method:options?.method||'GET',path:bodyPath});
                            return fetchOnce(url,options);
                        };
                    });
                    if(Object.keys(scenario.device??{}).some(name=>rootMessageFixtures.has(name)))await page.evaluate(()=>{api.token='fixture-root';api.level='root';api.username='root';});
                    await scenario.setup?.(page, names);
                    const show = scenario.show ?? 'toast';
                    const acting = Promise.resolve(scenario.act(page, names));
                    if (!show.sheet) await acting;   // a dialog keeps the handler waiting until the user answers: read it first
                    const seen = show === 'toast' ? await observeToast(page) : show.sheet ? await observeSheet(page) : show.inline ? await observeInline(page, show.inline) : show.last ? await observeLastLine(page, show.last) : await observeField(page, show.field);
                    if (show.inline === '#source-ssh-host-error') {
                        assert.equal(calls.filter(c=>c.endpoint==='ssh/hosts/list').length,1);
                        assert(await page.locator('#source-ssh-host').isDisabled());
                        assert.equal(await page.locator('#source-ssh-host').inputValue(),'');
                    }
                    if (show.sheet) await acting;
                    for (const endpoint of Object.keys(scenario.device ?? {}).filter(endpoint => /^(automation\/(rules\/trigger|sources\/(add|enable|disable))|ssh\/commands\/add)$/.test(endpoint))) {
                        const submissions=await page.evaluate(endpoint => flowFetchCalls.filter(call=>call.endpoint===endpoint).length,endpoint);
                        assert.equal(submissions,1,scenario.id+': exactly one fetch '+endpoint);
                        // A TCP reset before headers can produce transport retries in Chrome.
                        // Count application submissions separately; settings/managed-run guards are tested natively.
                        const arrivals=calls.filter(call=>call.endpoint===endpoint).length;
                        assert(arrivals>=1,scenario.id+': request reached '+endpoint);
                        if(scenario.device[endpoint]!==DROP)assert.equal(arrivals,1);
                    }
                    checkSentence(language, seen.text, scenario.id);
                    if (seen.title) checkSentence(language, seen.title, scenario.id + ' (title)');
                    // the folded details are for whoever looks into it: they carry the machine words the sentence must not
                    if (seen.details) assert(/(原因代号|Reason code)[:：]/.test(seen.details), `${scenario.id}: details without the reason code`);
                    if (scenario.verify) await scenario.verify({page, calls, seen, language});
                    if (UPDATE) {
                        const entry = produced.get(file) ?? produced.set(file, {}).get(file);
                        (entry[scenario.id] ??= {})[language] = seen;
                    } else {
                        const want = expectedFor(file)[scenario.id]?.[language];
                        assert(want, `${scenario.id} (${language}) has no golden text yet: UPDATE_FIXTURES=1 node --test tests/prompts/flows.browser.test.cjs`);
                        assert.deepEqual(seen, want, `${scenario.id} (${language})`);
                    }
                });
            });
        }
    }
}

// ---------------------------------------------------------------------------------------------------------------------
const page = {
    rules: p => p.evaluate(() => { Tianshan.renderAutomation({data:{title:'Sources'},actions:{}}); updateAutomationLock(); }),
    sureToDelete: p => p.evaluate(() => { confirmAction = async () => true; }),
};
const shownConfiguration = {active_version: '00000000000000000000000000000001', loaded: true, configured: true, enabled: true, source: 'sd', sd_available: true};
const rulesList = (name = 'night-off') => ok({...shownConfiguration, rules: [{id: name, name: 'Night off', enabled: true, manual_trigger: true, conditions_count: 1, actions_count: 1, trigger_count: 0}]});

// ---------------------------------------------------------------------------------------------------------------------
// The pages that were converted in bulk: sign-in, device, files, network, LED, fan, OTA, certificates, config packs.
// One scenario per kind of failure (a sentence from the device's own legacy text, one the page worked out by itself, a lost
// answer to a write, a batch, a dialog result box) so that the golden sentences below can be read like a document.
const dom = html => p => p.evaluate(html => document.body.insertAdjacentHTML('beforeend', html), html);
const sure = p => p.evaluate(() => { confirmAction = async () => true; });
const asRoot = p => p.evaluate(() => {api.token='fixture-root';api.level='root';api.username='root';});
scenarioTests('system', [
    // ---- sign in (the reason stays in the form)
    ...[['wrong-password', '{"code":3,"error":"Invalid username or password"}'], ['locked', '{"code":3,"error":"Account locked due to too many failed attempts"}'], ['no-answer', DROP]].map(([name, answer]) => ({
        id: 'login.' + name, show: {inline: '#login-error'}, device: {'auth/login': answer},
        act: p => p.evaluate(() => { document.getElementById('login-modal').classList.remove('hidden'); document.getElementById('username').value = 'root'; document.getElementById('password').value = 'wrong'; document.getElementById('login-form').requestSubmit(); })})),
    // ---- device
    {id: 'device.reboot.no-answer', setup: sure, device: {'system/reboot': DROP},
     act: async p => { await p.evaluate(() => confirmReboot()); await p.waitForFunction(() => document.getElementById('toast').classList.contains('toast-warning')); }},
    {id: 'service.restart.busy', setup: p => p.evaluate(() => {api.token='fixture-root';api.level='root';api.username='root';}), act: p => p.evaluate(() => serviceAction('automation', 'restart')), device: {'service/restart': '{"code":4,"error":"busy"}'}},
    {id: 'service.stop.no-answer', setup: p => p.evaluate(() => {api.token='fixture-root';api.level='root';api.username='root';}), act: p => p.evaluate(() => serviceAction('automation', 'stop')), device: {'service/stop': DROP}},
    {id: 'fan.setspeed.rejected', setup: p => p.evaluate(() => loadSystemPage()),
     act: p => p.locator('#fan-slider-0 input[type=range]').press('ArrowRight'),
     device: {'fan/status': ok({fans: [{id: 0, mode: 'manual', enabled: true, duty: 59, duty_valid: true}]}),
         'ui/widgets/get': ok({widgets: [], refresh_interval: 0, source: 'nvs'}),
         'fan/set': '{"code":1,"error":"Invalid fan id"}'},
     verify: ({calls}) => assert.deepEqual(calls.filter(call => call.endpoint === 'fan/set').map(call => call.params),
         [{id: 0, duty: 60}])},
    {id: 'led.brightness.device-not-found', act: p => p.evaluate(() => setBrightness('matrix', 50)), device: {'led/brightness': '{"code":2,"error":"Device not found"}'}},
    // ---- files
    {id: 'file.mount.failed', setup: async p => {await asRoot(p);await p.evaluate(() => { refreshFilesPage = async () => {}; });}, act: p => p.evaluate(() => mountSdCard()), device: {'storage/mount': '{"code":7,"error":"Failed to mount SD card"}'}},
    {id: 'file.delete.not-found', setup: async p => {
        await asRoot(p); await sure(p);
        await p.evaluate(async () => {
            currentFilePath = '/sdcard';
            await loadFilesPage();
            refreshFilesPage = async () => {};
        });
     }, act: p => p.evaluate(() => deleteFile('/sdcard/a.txt')),
     device: {
         'storage/status': ok({sd: {mounted: true, path: '/sdcard'}, spiffs: {mounted: true, path: '/spiffs'}}),
         'storage/list': ok({path: '/sdcard', entries: [{name: 'a.txt', type: 'file', size: 1}]}),
         'storage/delete': '{"code":2,"error":"File not found"}'
     }},
    {id: 'file.delete.batch-mixed', show: {inline: '#operation-summary'},
     setup: async p => {
         await asRoot(p); await sure(p);
         await p.evaluate(async () => {
             currentFilePath = '/sdcard';
             await loadFilesPage();
             refreshFilesPage = async () => {};
             selectedFiles.clear();
             selectedFiles.add('/sdcard/a.txt');
             selectedFiles.add('/sdcard/b.txt');
             selectedFiles.add('/sdcard/c.txt');
         });
     },
     act: p => p.evaluate(() => batchDelete()),
     device: {
         'storage/status': ok({sd: {mounted: true, path: '/sdcard'}, spiffs: {mounted: true, path: '/spiffs'}}),
         'storage/list': ok({path: '/sdcard', entries: [{name: 'a.txt', type: 'file', size: 1}, {name: 'b.txt', type: 'file', size: 1}, {name: 'c.txt', type: 'file', size: 1}]}),
         'storage/delete': call => call.params.path === '/sdcard/a.txt' ? ok() : call.params.path === '/sdcard/c.txt' ? '{"code":3,"error":"Permission denied"}' : DROP
     },
     verify: async ({page, calls}) => {
         const fetchPaths = await page.evaluate(() => flowFetchCalls.filter(c => c.endpoint === 'storage/delete').map(c => c.path));
         assert.deepEqual(fetchPaths, ['/sdcard/a.txt', '/sdcard/b.txt', '/sdcard/c.txt']);
         const serverPaths = calls.filter(c => c.endpoint === 'storage/delete').map(c => c.params.path);
         assert(serverPaths.length >= 3, 'server received all three targets');
         assert.equal(serverPaths[0], '/sdcard/a.txt');
         assert.equal(serverPaths[serverPaths.length - 1], '/sdcard/c.txt');
         assert(serverPaths.slice(1, -1).every(p => p === '/sdcard/b.txt'), 'only dropped b.txt may retry at transport layer');
     }},
    {id: 'file.createdir.no-answer', setup: async p => {
        await asRoot(p);
        await p.evaluate(async () => {
            currentFilePath = '/sdcard';
            await loadFilesPage();
            showNewFolderDialog();
            document.getElementById('new-folder-name').value = 'logs';
        });
     },
     act: p => p.evaluate(() => createNewFolder()),
     device: {
         'storage/status': ok({sd: {mounted: true, path: '/sdcard'}, spiffs: {mounted: true, path: '/spiffs'}}),
         'storage/list': ok({path: '/sdcard', entries: []}),
         'storage/mkdir': DROP
     }},
    // ---- network
    {id: 'wifi.scan.wrong-mode', setup: async p => {await asRoot(p); await p.evaluate(()=>loadNetworkPage());}, show: {inline: '#wifi-scan-results'},
     act: p => p.evaluate(() => showWifiScan()), device: {'network/status':ok({wifi_mode:'sta'}), 'network/wifi/scan': '{"code":8,"error":"WiFi scan requires STA or APSTA mode"}'}},
    {id: 'network.nat.no-upstream', setup: async p => {await asRoot(p); await p.evaluate(()=>loadNetworkPage());},
     device: {'nat/status': ok({enabled:false, wifi_connected:true, eth_up:true}), 'nat/enable': '{"code":7,"error":"WiFi STA not connected"}'},
     act: p => p.locator('.nat-switch [role=switch]').click(),
     verify: async ({page,calls}) => {
         const toggle = page.locator('.nat-switch [role=switch]:enabled');
         assert.equal(await toggle.getAttribute('aria-checked'), 'false');
         await toggle.click();
         await toggle.waitFor();
         assert.deepEqual(calls.filter(c=>c.endpoint.startsWith('nat/')).map(c=>c.endpoint),
             ['nat/status','nat/enable','nat/enable']);
     }},
    {id: 'system.hostname.rejected', setup: async p => {await asRoot(p); await dom('<input id="hostname-input" value="bad name">')(p);}, act: p => p.evaluate(() => setHostname()), device: {'network/hostname': '{"code":1,"error":"Invalid hostname"}'}},
    // ---- OTA
    {id: 'ota.path.firmware-missing', setup: dom('<input id="ota-file-input" value="/sdcard/ota/TianShanOS.bin"><input type="checkbox" id="ota-file-include-www">'),
     act: p => p.evaluate(() => {Tianshan.otaPatch({file:false});return otaFromFile()}), device: {'storage/info': '{"code":2,"error":"File not found"}'}},
    {id: 'ota.path.nothing-entered', setup: dom('<input id="ota-file-input" value="/sdcard/ota"><input type="checkbox" id="ota-file-include-www">'),
     act: p => p.evaluate(() => {Tianshan.otaPatch({file:false});return otaFromFile()}), device: {'storage/list': ok({entries: [{name: 'notes.txt', type: 'file'}]})}},
    {id: 'ota.check.server-unreachable', setup: async p => {await asRoot(p); await p.evaluate(()=>{Tianshan.renderOta({actions:{}});document.getElementById('ota-server-input').value='http://127.0.0.1:9'});}, show: {inline: '#ota-update-status'},
     act: p => p.evaluate(() => checkForUpdates()), device: {'ota/test_connection': '{"code":1,"error":"x"}'}},
    {id: 'ota.upload.device-refused', setup: p => p.evaluate(() => {api.token='fixture-root';api.level='root';api.username='root';}), act: p => p.evaluate(async () => { try { await uploadFirmwareToDevice(new ArrayBuffer(3), false); } catch (error) { reportFailure({ op: 'ota.upgrade', error, endpoint: 'ota.proxy', write: true }); } }),
     device: {'ota/firmware': '{"status":"error","message":"Not enough space"}'}},
    {id: 'ota.upload.no-answer', setup: p => p.evaluate(() => {api.token='fixture-root';api.level='root';api.username='root';}), act: p => p.evaluate(async () => { try { await uploadFirmwareToDevice(new ArrayBuffer(3), false); } catch (error) { reportFailure({ op: 'ota.upgrade', error, endpoint: 'ota.proxy', write: true }); } }),
     device: {'ota/firmware': DROP}},
    // ---- certificates and config packs (the result boxes of their dialogs)
]);

const legacyRule = ok({...shownConfiguration, id:'legacy', name:'Legacy', manual_trigger:true, actions:[{template_id:'missing'}]});
scenarioTests('automation', [
    {id: 'engine.status.unreadable', setup: page.rules, act: p => p.evaluate(() => refreshAutomationStatus()), device: {'automation/status': '{"code":7,"message":"Failed to get automation status"}'},
     show: {inline: '#automation-status'}},
    {id: 'rule.trigger.ok', setup: (p, c) => p.evaluate(n => ruleNames.set('night-off', n), c.rule), act: p => p.evaluate(() => triggerRule('night-off')), device: {'automation/rules/trigger': wire('wire-trigger-ok.json')}},
    {id: 'rule.trigger.engine-not-accepting', setup: (p, c) => p.evaluate(n => ruleNames.set('night-off', n), c.rule), act: p => p.evaluate(() => triggerRule('night-off')), device: {'automation/rules/trigger': wire('wire-trigger-engine-not-accepting.json')}},
    {id: 'rule.trigger.paused', setup: (p, c) => p.evaluate(n => ruleNames.set('night-off', n), c.rule), act: p => p.evaluate(() => triggerRule('night-off')), device: {'automation/rules/trigger': wire('wire-trigger-paused.json')}},
    {id: 'rule.trigger.not-allowed', setup: (p, c) => p.evaluate(n => ruleNames.set('night-off', n), c.rule), act: p => p.evaluate(() => triggerRule('night-off')), device: {'automation/rules/trigger': wire('wire-trigger-manual-not-allowed.json')}},
    {id: 'rule.trigger.no-answer', setup: (p, c) => p.evaluate(n => ruleNames.set('night-off', n), c.rule), act: p => p.evaluate(() => triggerRule('night-off')), device: {'automation/rules/trigger': DROP}},
    {id: 'rule.load.not-found', setup: (p, c) => p.evaluate(n => ruleNames.set('night-off', n), c.rule), act: p => p.evaluate(() => editRule('night-off')),
     device: {'automation/rules/get': '{"code":2,"message":"Rule not found"}'}},
    {id: 'rule.load.no-answer', setup: (p, c) => p.evaluate(n => ruleNames.set('night-off', n), c.rule), act: p => p.evaluate(() => editRule('night-off')), device: {'automation/rules/get': DROP}},
    {id: 'rule.list.no-answer', setup: page.rules, act: p => p.evaluate(() => refreshRules()), device: {'automation/rules/list': DROP}, show: {inline: '#rules-list'}},
    {id: 'rule.list.refused', setup: page.rules, act: p => p.evaluate(() => refreshRules()), device: {'automation/rules/list': '{"code":7,"message":"Failed to list rules"}'}, show: {inline: '#rules-list'}},
    {id: 'action.list.no-answer', setup: page.rules, act: p => p.evaluate(() => editRule('legacy')),
     device: {'automation/rules/get': legacyRule, 'automation/actions/list': DROP}},
    {id: 'action.list.refused', setup: page.rules, act: p => p.evaluate(() => editRule('legacy')),
     device: {'automation/rules/get': legacyRule, 'automation/actions/list': {code:7,message:'Failed to list templates',data:shownConfiguration}}},
    {id: 'source.enable.ok', setup: (p, c) => p.evaluate(n => sourceNames.set('temp', n), c.source), act: p => p.evaluate(() => toggleSource('temp', true)),
     device: {'automation/sources/enable': wire('wire-config-ok.json')}},
    {id: 'source.disable.not-found', setup: (p, c) => p.evaluate(n => sourceNames.set('temp', n), c.source), act: p => p.evaluate(() => toggleSource('temp', false)),
     device: {'automation/sources/disable': wire('wire-config-not-found.json')}},
    {id: 'source.enable.generic', setup: (p, c) => p.evaluate(n => sourceNames.set('temp', n), c.source), act: p => p.evaluate(() => toggleSource('temp', true)),
     device: {'automation/sources/enable': wire('wire-config-storage-failed.json')}},
    {id: 'source.enable.no-answer', setup: (p, c) => p.evaluate(n => sourceNames.set('temp', n), c.source), act: p => p.evaluate(() => toggleSource('temp', true)),
     device: {'automation/sources/enable': DROP}},
    {id: 'source.add.ok', setup: (p, c) => p.evaluate(n => { showAddSourceModal(); document.getElementById('source-label').value = n; document.getElementById('source-rest-url').value = 'http://192.0.2.1/api/status'; }, c.source),
     act: p => p.evaluate(() => submitAddSource()), device: {'automation/sources/add': wire('wire-config-ok.json')}},
    {id: 'source.add.capacity', setup: (p, c) => p.evaluate(n => { showAddSourceModal(); document.getElementById('source-label').value = n; document.getElementById('source-rest-url').value = 'http://192.0.2.1/api/status'; }, c.source),
     act: p => p.evaluate(() => submitAddSource()), device: {'automation/sources/add': wire('wire-source-capacity.json')}},
    {id: 'source.add.unavailable', setup: (p, c) => p.evaluate(n => { showAddSourceModal(); document.getElementById('source-label').value = n; document.getElementById('source-rest-url').value = 'http://192.0.2.1/api/status'; }, c.source),
     act: p => p.evaluate(() => submitAddSource()), device: {'automation/sources/add': wire('wire-engine-reload-unavailable.json')}},
    {id: 'source.add.no-answer', setup: (p, c) => p.evaluate(n => { showAddSourceModal(); document.getElementById('source-label').value = n; document.getElementById('source-rest-url').value = 'http://192.0.2.1/api/status'; }, c.source),
     act: p => p.evaluate(() => submitAddSource()), device: {'automation/sources/add': DROP}},
    {id: 'source.list.no-answer', setup: page.rules, act: p => p.evaluate(() => showExternalSources()), device: {'automation/sources/list': DROP}, show: {inline: '#sources-list'}},
    {id: 'variable.list.refused', act: p => p.evaluate(() => showVariableSelectModal('fixture')), device: {'automation/variables/list': '{"code":7,"message":"Failed to list variables"}'}, show: {inline: '#variable-select-loading'}},
    {id: 'variable.list.no-answer', act: p => p.evaluate(() => showVariableSelectModal('fixture')), device: {'automation/variables/list': DROP}, show: {inline: '#variable-select-loading'}},
    {id: 'host.list.refused', setup: p => p.evaluate(() => showAddSourceModal()), act: p => p.evaluate(() => switchSourceType('variable')),
     device: {'ssh/hosts/list': '{"code":7,"message":"Failed to list hosts"}'}, show: {inline: '#source-ssh-host-error'}},
    {id: 'source.test-rest.connect-failed', setup: p => p.evaluate(() => { showAddSourceModal(); document.getElementById('source-rest-url').value = 'http://192.0.2.9/api/status'; }), act: p => p.evaluate(() => testRestConnection()),
     device: {'automation/proxy/fetch': wire('wire-proxy-connect-failed.json')}, show: {inline: '#rest-test-result .test-status'}},
    {id: 'source.test-rest.http-error', setup: p => p.evaluate(() => { showAddSourceModal(); document.getElementById('source-rest-url').value = 'http://192.0.2.9/api/status'; }), act: p => p.evaluate(() => testRestConnection()),
     device: {'automation/proxy/fetch': wire('wire-proxy-http-error.json')}, show: {inline: '#rest-test-result .test-status'}},
    {id: 'source.test-rest.init-failed', setup: p => p.evaluate(() => { showAddSourceModal(); document.getElementById('source-rest-url').value = 'not an address'; }), act: p => p.evaluate(() => testRestConnection()),
     device: {'automation/proxy/fetch': '{"code":7,"message":"proxy_init_failed"}'}, show: {inline: '#rest-test-result .test-status'}},
    {id: 'source.test-rest.no-answer', setup: p => p.evaluate(() => { showAddSourceModal(); document.getElementById('source-rest-url').value = 'http://192.0.2.9/api/status'; }), act: p => p.evaluate(() => testRestConnection()),
     device: {'automation/proxy/fetch': DROP}, show: {inline: '#rest-test-result .test-status'}},
    {id: 'source.test-rest.missing-address', setup: p => p.evaluate(() => { showAddSourceModal(); }), act: p => p.evaluate(() => testRestConnection()), show: {field: 'source-rest-url'}},
    {id: 'source.test-ws.start-failed', setup: p => p.evaluate(() => { showAddSourceModal(); switchSourceType('websocket'); document.getElementById('source-ws-uri').value = 'ws://192.0.2.9:81/feed'; }), act: p => p.evaluate(() => testWsConnection()),
     device: {'automation/proxy/websocket_test': '{"code":10,"message":"ws_start_failed","data":{"detail":"ESP_ERR_INVALID_ARG"}}'}, show: {inline: '#ws-test-result .test-status'}},
    {id: 'source.test-ws.connect-failed', setup: p => p.evaluate(() => { showAddSourceModal(); switchSourceType('websocket'); document.getElementById('source-ws-uri').value = 'ws://192.0.2.9:81/feed'; }), act: p => p.evaluate(() => testWsConnection()),
     device: {'automation/proxy/websocket_test': '{"code":7,"message":"ws_connect_failed","data":{"connected":false,"error":"ws_connect_failed"}}'}, show: {inline: '#ws-test-result .test-status'}},
    {id: 'source.test-ws.timeout', setup: p => p.evaluate(() => { showAddSourceModal(); switchSourceType('websocket'); document.getElementById('source-ws-uri').value = 'ws://192.0.2.9:81/feed'; }), act: p => p.evaluate(() => testWsConnection()),
     device: {'automation/proxy/websocket_test': '{"code":7,"message":"ws_connect_timeout","data":{"connected":false,"error":"ws_connect_timeout"}}'}, show: {inline: '#ws-test-result .test-status'}},
    {id: 'source.test-ws.no-data', setup: p => p.evaluate(() => { showAddSourceModal(); switchSourceType('websocket'); document.getElementById('source-ws-uri').value = 'ws://192.0.2.9:81/feed'; }), act: p => p.evaluate(() => testWsConnection()),
     device: {'automation/proxy/websocket_test': '{"code":7,"message":"ws_no_data","data":{"connected":true,"error":"No data received within timeout"}}'}, show: {inline: '#ws-test-result .test-status'}},
    {id: 'source.test-sio.no-session', setup: p => p.evaluate(() => { showAddSourceModal(); switchSourceType('socketio'); document.getElementById('source-sio-url').value = 'http://192.0.2.9:3000'; }), act: p => p.evaluate(() => testSioConnection()),
     device: {'automation/proxy/socketio_test': '{"code":7,"message":"sio_no_session","data":{"connected":false,"error":"No session ID received"}}'}, show: {inline: '#sio-test-result .test-status'}},
    {id: 'source.test-sio.event-timeout', setup: p => p.evaluate(() => { showAddSourceModal(); switchSourceType('socketio'); document.getElementById('source-sio-url').value = 'http://192.0.2.9:3000'; document.getElementById('source-sio-event').value = 'stats'; }), act: p => p.evaluate(() => testSioConnection()),
     device: {'automation/proxy/socketio_test': '{"code":5,"message":"sio_event_timeout","data":{"connected":true,"sid":"abcdef123456"}}'}, show: {inline: '#sio-test-result .test-status'}},
    {id: 'source.test-sio.connect-timeout', setup: p => p.evaluate(() => { showAddSourceModal(); switchSourceType('socketio'); document.getElementById('source-sio-url').value = 'http://192.0.2.9:3000'; }), act: p => p.evaluate(() => testSioConnection()),
     device: {'automation/proxy/socketio_test': '{"code":7,"message":"ws_connect_timeout","data":{"connected":false,"error":"WebSocket connection failed"}}'}, show: {inline: '#sio-test-result .test-status'}}
]);

// ---------------------------------------------------------------------------------------------------------------------
// SSH: hosts, fingerprints and keys on the Security page
const wireSsh = name => fs.readFileSync(path.resolve(__dirname, '../fixtures/ssh-fingerprint', name), 'utf8');
const sshHost = {id: 'root@192.0.2.8', host: '192.0.2.8', port: 22, username: 'root', keyid: 'lab-key'};
const security = (overrides = {}) => ({
    'auth/status': ok({valid: true, username: 'root', level: 'root'}),
    'key/list': ok({keys: [{id: 'lab-key', type: 'rsa2048', bits: 2048}]}),
    'ssh/hosts/list': ok({hosts: [sshHost]}),
    'hosts/list': ok({hosts: [{host: '192.0.2.8', port: 22, type: 'ssh-ed25519', fingerprint: 'SHA256:abcdefghijklmnopqrstuvwxyz0123456789', added: 1700000000}]}),
    ...overrides
});
const onSecurity = async p => {
    await p.evaluate(() => loadSecurityPage());
    await p.click('#sec-ssh-lock summary');await p.click('#btn-keys-modal:enabled');
};
const onSecurityConfirmed = async p => { await onSecurity(p); await page.sureToDelete(p); };
const fillDeploy = (p, fields = {}) => p.evaluate(f => { showDeployKeyModal('lab-key'); document.getElementById('deploy-host').value = f.host ?? '192.0.2.8'; document.getElementById('deploy-user').value = f.user ?? 'root'; document.getElementById('deploy-password').value = f.password ?? 'secret'; }, fields);
const fillRevoke = (p, fields = {}) => p.evaluate(f => { showRevokeKeyModal('lab-key'); document.getElementById('revoke-host').value = f.host ?? '192.0.2.8'; document.getElementById('revoke-user').value = f.user ?? 'root'; document.getElementById('revoke-password').value = f.password ?? 'secret'; }, fields);

scenarioTests('ssh', [
    {id: 'host.list.no-answer', setup: onSecurity, act: p => p.evaluate(() => refreshSshHostsList()), device: security({'ssh/hosts/list': DROP}), show: {inline: '#ssh-hosts-table-body'}},
    {id: 'host.list.refused', setup: onSecurity, act: p => p.evaluate(() => refreshSshHostsList()), device: security({'ssh/hosts/list': '{"code":7,"message":"Failed to list hosts"}'}), show: {inline: '#ssh-hosts-table-body'}},
    {id: 'known-host.list.refused', setup: onSecurity, act: p => p.evaluate(() => refreshKnownHostsList()), device: security({'hosts/list': '{"code":7,"message":"Failed to list hosts"}'}), show: {inline: '#known-hosts-table-body'}},
    {id: 'known-host.list.no-answer', setup: onSecurity, act: p => p.evaluate(() => refreshKnownHostsList()), device: security({'hosts/list': DROP}), show: {inline: '#known-hosts-table-body'}},
    {id: 'known-host.remove.ok', setup: onSecurityConfirmed, act: p => p.evaluate(() => removeKnownHost(0)), device: security({'hosts/remove': '{"code":0,"message":"Host removed"}'})},
    {id: 'known-host.remove.not-found', setup: onSecurityConfirmed, act: p => p.evaluate(() => removeKnownHost(0)), device: security({'hosts/remove': '{"code":2,"message":"Host not found"}'})},
    {id: 'known-host.remove.no-answer', setup: onSecurityConfirmed, act: p => p.evaluate(() => removeKnownHost(0)), device: security({'hosts/remove': DROP})},
    {id: 'host.revoke.wrong-password', setup: async p => { await onSecurity(p); await p.evaluate(() => { revokeKeyFromHost(0); document.getElementById('revoke-host-password').value = 'wrong'; }); },
     act: p => p.evaluate(() => doRevokeFromHost(0)), device: security({'ssh/revoke': wireSsh('wire-ssh-auth-failed.json')}), show: {inline: '#revoke-host-result'}},
    {id: 'host.revoke.key-changed', setup: async p => { await onSecurity(p); await p.evaluate(() => { revokeKeyFromHost(0); document.getElementById('revoke-host-password').value = 'secret'; }); },
     act: p => p.evaluate(() => doRevokeFromHost(0)), device: security({'ssh/revoke': wireSsh('wire-changed-host.json')}), show: {inline: '#revoke-host-result'}},
    {id: 'host.revoke.no-answer', setup: async p => { await onSecurity(p); await p.evaluate(() => { revokeKeyFromHost(0); document.getElementById('revoke-host-password').value = 'secret'; }); },
     act: p => p.evaluate(() => doRevokeFromHost(0)), device: security({'ssh/revoke': DROP}), show: {inline: '#revoke-host-result'}},
    {id: 'host.revoke.missing-password', setup: async p => { await onSecurity(p); await p.evaluate(() => revokeKeyFromHost(0)); }, act: p => p.evaluate(() => doRevokeFromHost(0)), device: security(), show: {field: 'revoke-host-password'}},
    {id: 'key.delete.ok', setup: onSecurityConfirmed, act: p => p.evaluate(() => deleteKey('lab-key')), device: security({'key/delete': '{"code":0,"message":"Key deleted"}'})},
    {id: 'key.delete.not-found', setup: onSecurityConfirmed, act: p => p.evaluate(() => deleteKey('lab-key')), device: security({'key/delete': '{"code":2,"message":"key_not_found"}'})},
    {id: 'key.delete.no-answer', setup: onSecurityConfirmed, act: p => p.evaluate(() => deleteKey('lab-key')), device: security({'key/delete': DROP})},
    {id: 'key.export-public.not-found', setup: onSecurity, act: p => p.evaluate(() => exportKey('lab-key')), device: security({'key/export': '{"code":2,"message":"key_not_found"}'})},
    {id: 'key.export-public.invalid-answer', setup: onSecurity, act: p => p.evaluate(() => exportKey('lab-key')), device: security({'key/export': '{"code":0,"data":{}}'})},
    {id: 'key.export-public.no-answer', setup: onSecurity, act: p => p.evaluate(() => exportKey('lab-key')), device: security({'key/export': DROP})},
    {id: 'key.deploy.wrong-password', setup: async p => { await onSecurity(p); await fillDeploy(p); }, act: p => p.evaluate(() => deployKey()), device: security({'ssh/copyid': wireSsh('wire-ssh-auth-failed.json')}), show: {inline: '#deploy-result'}},
    {id: 'key.deploy.timeout', setup: async p => { await onSecurity(p); await fillDeploy(p); }, act: p => p.evaluate(() => deployKey()), device: security({'ssh/copyid': wireSsh('wire-ssh-timeout.json')}), show: {inline: '#deploy-result'}},
    {id: 'key.deploy.host-key-changed', setup: async p => { await onSecurity(p); await fillDeploy(p); }, act: p => p.evaluate(() => deployKey()), device: security({'ssh/copyid': wireSsh('wire-changed-host.json')}), show: {inline: '#deploy-result'}},
    {id: 'key.deploy.server-refused', setup: async p => { await onSecurity(p); await fillDeploy(p); }, act: p => p.evaluate(() => deployKey()),
     device: security({'ssh/copyid': '{"code":7,"message":"ssh_deploy_failed","data":{"detail":"sh: 1: cannot create /root/.ssh/authorized_keys: Permission denied"}}'}), show: {inline: '#deploy-result'}},
    {id: 'key.deploy.no-answer', setup: async p => { await onSecurity(p); await fillDeploy(p); }, act: p => p.evaluate(() => deployKey()), device: security({'ssh/copyid': DROP}), show: {inline: '#deploy-result'}},
    {id: 'key.deploy.missing-host', setup: async p => { await onSecurity(p); await fillDeploy(p, {host: ''}); }, act: p => p.evaluate(() => deployKey()), device: security(), show: {field: 'deploy-host'}},
    {id: 'key.deploy.missing-password', setup: async p => { await onSecurity(p); await fillDeploy(p, {password: ''}); }, act: p => p.evaluate(() => deployKey()), device: security(), show: {field: 'deploy-password'}},
    {id: 'key.revoke.wrong-password', setup: async p => { await onSecurity(p); await fillRevoke(p); }, act: p => p.evaluate(() => revokeKey()), device: security({'ssh/revoke': wireSsh('wire-ssh-auth-failed.json')}), show: {inline: '#revoke-result'}},
    {id: 'key.revoke.server-failed', setup: async p => { await onSecurity(p); await fillRevoke(p); }, act: p => p.evaluate(() => revokeKey()),
     device: security({'ssh/revoke': '{"code":7,"message":"ssh_revoke_failed","data":{"detail":"exit status 1"}}'}), show: {inline: '#revoke-result'}},
    {id: 'key.revoke.no-answer', setup: async p => { await onSecurity(p); await fillRevoke(p); }, act: p => p.evaluate(() => revokeKey()), device: security({'ssh/revoke': DROP}), show: {inline: '#revoke-result'}},
    {id: 'key.revoke.missing-user', setup: async p => { await onSecurity(p); await fillRevoke(p, {user: ''}); }, act: p => p.evaluate(() => revokeKey()), device: security(), show: {field: 'revoke-user'}},
    {id: 'clipboard.denied', setup: async p => { await onSecurity(p); await p.evaluate(() => { showFullFingerprint(0); Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {writeText: () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'))}}); }); },
     act: p => p.evaluate(() => copyFingerprintInfo()), device: security()}
]);

// ---------------------------------------------------------------------------------------------------------------------
// SSH commands page: save / delete / run / cancel
const commandsDevice = (overrides = {}) => ({
    'ssh/hosts/list': ok({hosts: [sshHost]}),
    'ssh/commands/list': ok({commands: [{id: 'restart', host_id: sshHost.id, name: 'Restart AGX', command: 'reboot'}]}),
    ...overrides
});
const onCommands = async p => { await p.evaluate(async hostId => { await loadCommandsPage(); await selectHost(hostId); }, sshHost.id); };
const openNewCommand = async (p, fields = {}) => {
    await onCommands(p);
    await p.evaluate(f => { showAddCommandModal(); document.getElementById('cmd-name').value = f.name ?? 'Restart AGX'; document.getElementById('cmd-command').value = f.command ?? 'reboot'; }, fields);
};
const startedCommand = commandsDevice({'ssh/exec_stream': '{"code":0,"data":{"session_id":5}}'});

scenarioTests('ssh-commands', [
    {id: 'command.save.ok', setup: openNewCommand, act: p => p.evaluate(() => saveCommand()), device: commandsDevice({'ssh/commands/add': '{"code":0,"data":{"id":"restart2"}}'})},
    {id: 'command.save.capacity', setup: openNewCommand, act: p => p.evaluate(() => saveCommand()), device: commandsDevice({'ssh/commands/add': '{"code":7,"message":"command_capacity"}'})},
    {id: 'command.save.no-answer', setup: openNewCommand, act: p => p.evaluate(() => saveCommand()), device: commandsDevice({'ssh/commands/add': DROP})},
    {id: 'command.save.missing-name', setup: (p) => openNewCommand(p, {name: ''}), act: p => p.evaluate(() => saveCommand()), device: commandsDevice(), show: {field: 'cmd-name'}},
    {id: 'command.save.missing-command', setup: (p) => openNewCommand(p, {command: ''}), act: p => p.evaluate(() => saveCommand()), device: commandsDevice(), show: {field: 'cmd-command'}},
    {id: 'command.run.busy', setup: onCommands, act: p => p.evaluate(() => executeCommand(0)), device: commandsDevice({'ssh/exec_stream': '{"code":4,"message":"ssh_exec_busy"}'})},
    {id: 'command.run.wrong-password', setup: onCommands, act: p => p.evaluate(() => executeCommand(0)), device: commandsDevice({'ssh/exec_stream': wireSsh('wire-ssh-auth-failed.json')})},
    {id: 'command.run.start-failed', setup: onCommands, act: p => p.evaluate(() => executeCommand(0)), device: commandsDevice({'ssh/exec_stream': '{"code":7,"message":"ssh_start_failed","data":{"detail":"ESP_ERR_NO_MEM"}}'})},
    {id: 'command.run.error-while-running', setup: onCommands, act: async p => { await p.evaluate(() => executeCommand(0)); await p.evaluate(() => handleSshExecMessage({type: 'ssh_exec_error', session_id: 5, error: 'ssh_connect_timeout', stage: 'timeout', detail: 'SSH connection failed (code=263)'})); },
     device: startedCommand},
    {id: 'command.run.output-incomplete', setup: onCommands, act: async p => { await p.evaluate(() => executeCommand(0)); await p.evaluate(() => handleSshExecMessage({type: 'ssh_exec_error', session_id: 5, error: 'ssh_output_incomplete'})); },
     device: startedCommand},
    {id: 'command.run.error-text-from-old-firmware', setup: onCommands, act: async p => { await p.evaluate(() => executeCommand(0)); await p.evaluate(() => handleSshExecMessage({type: 'ssh_exec_error', session_id: 5, error: 'SSH connection failed (code=259)'})); },
     device: startedCommand},
    {id: 'command.cancel.no-session', setup: async p => { await onCommands(p); await p.evaluate(() => { document.getElementById('exec-result-section').style.display = ''; const owner=claimExecDisplay('ssh', document.getElementById('exec-result')); rememberExecReceipt(owner,{session_id:5,boot_id:'a'.repeat(32),result_key:'b'.repeat(32)}); currentExecSessionId = 5; }); }, act: p => p.evaluate(() => cancelExecution()),
     device: commandsDevice({'ssh/cancel': '{"code":2,"message":"ssh_no_session"}'})},
    {id: 'command.cancel.no-answer', setup: async p => { await onCommands(p); await p.evaluate(() => { document.getElementById('exec-result-section').style.display = ''; const owner=claimExecDisplay('ssh', document.getElementById('exec-result')); rememberExecReceipt(owner,{session_id:5,boot_id:'a'.repeat(32),result_key:'b'.repeat(32)}); currentExecSessionId = 5; }); }, act: p => p.evaluate(() => cancelExecution()),
     device: commandsDevice({'ssh/cancel': DROP})},
    {id: 'host.list.commands-page-refused', act: p => p.evaluate(() => { Tianshan.renderCommands({data:{icons:[],english:false},actions:{}}); return loadHostSelector(); }), device: {'ssh/hosts/list': '{"code":7,"message":"Failed to list hosts"}'}, show: {inline: '#host-selector'}},
]);

// ---------------------------------------------------------------------------------------------------------------------
// Behaviour the sentences depend on (not text).
for (const language of ['zh-CN', 'en-US']) {
    test(`${language}: a data source switch uses its displayed version and then displays the saved state`, async () => {
        let enabled=false,revision=1;
        const status=()=>({...shownConfiguration,active_version:revision.toString(16).padStart(32,'0')});
        await kit.withPage(language,call=>{
            if(call.endpoint==='automation/rules/get')return {code:2,message:'not_found'};
            if(call.endpoint==='automation/config/status')return ok(status());
            if(call.endpoint==='automation/rules/list')return ok({...status(),rules:[]});
            if(call.endpoint==='automation/sources/list')return ok({...status(),sources:[{id:'temp',label:'Temperature',type:'rest',enabled}]});
            if(call.endpoint==='automation/sources/enable'||call.endpoint==='automation/sources/disable'){
                assert.equal(call.params.active_version,status().active_version);
                enabled=call.endpoint.endsWith('/enable');++revision;return ok({...status(),saved:true});
            }
        },async({page,calls})=>{
            await page.evaluate(()=>loadAutomationPage());
            await page.waitForFunction(()=>configurationList('sources')?.version);
            await page.click('#auto-sources');
            await page.waitForFunction(()=>document.querySelector('#sources-modal [role=switch]'));
            for(const next of [true,false]){
                const count=calls.length,displayed=status().active_version;
                await page.locator('#sources-list [role="switch"]').click();
                await page.waitForFunction(next=>document.querySelector('#sources-list [role="switch"]:enabled')?.getAttribute('aria-checked')===String(next),next);
                assert.equal(enabled,next);
                assert.deepEqual(calls.slice(count).filter(c=>/automation\/sources\/(enable|disable)$/.test(c.endpoint)).map(c=>[c.endpoint,c.params]),[
                    [`automation/sources/${next?'enable':'disable'}`,{id:'temp',active_version:displayed}]
                ]);
            }
            assert(!calls.some(c=>c.endpoint==='automation/rules/get'));
        });
    });
}

test('Wi-Fi disconnect is single-submit and late reads cannot overwrite the new network',async()=>{
    let connected=true;
    await kit.withPage('en-US',({endpoint})=>{
        if(endpoint==='network/status')return ok({hostname:connected?'old':'new',wifi_mode:'sta',wifi_sta:{connected,rssi:connected?-54:undefined}});
    },async({page,calls})=>{
        await asRoot(page);
        await page.evaluate(()=>loadNetworkPage());
        await page.locator('.net-interface [role=radio]').nth(1).click();
        assert.match(await page.locator('#net-wifi-sta-rssi').innerText(),/-54 dBm/);
        const reading=Promise.withResolvers(),disconnect=Promise.withResolvers();
        await page.route('**/api/v1/network/status*',r=>reading.resolve(r),{times:1});
        const old=page.evaluate(()=>refreshNetworkPage());
        const stale=await reading.promise;
        let submitted=0;
        await page.route('**/api/v1/network/wifi/disconnect',r=>{submitted++;disconnect.resolve(r)});
        await page.locator('#wifi-disconnect-btn').dblclick();
        const pending=await disconnect.promise;
        connected=false;
        await pending.fulfill({json:ok({})});
        await page.locator('#wifi-disconnect-btn').waitFor({state:'hidden'});
        await stale.fulfill({json:ok({hostname:'late',wifi_sta:{connected:true}})});
        await old;
        assert.equal(submitted,1);
        assert.equal(await page.locator('#net-hostname').innerText(),'new');
        assert.equal(await page.locator('#net-wifi-sta-rssi').innerText(),'-');
        assert.equal(calls.filter(c=>c.endpoint==='network/wifi/mode').length,0);
    });
});

for (const denied of [true, false]) {
    test('Wi-Fi mode '+(denied?'rejection keeps the pending read':'disconnect replaces the pending read'), async () => {
        await kit.withPage('en-US', ({endpoint})=>{
            if (endpoint==='network/status') return ok({wifi_mode:'ap',hostname:'new'});
            if (endpoint==='nat/status') return ok({enabled:true});
        }, async ({page,calls})=>{
            await asRoot(page);
            const pending = Promise.withResolvers(), writes = [];
            await page.route('**/api/v1/network/status', r=>pending.resolve(r), {times:1});
            await page.route('**/api/v1/network/wifi/mode', r=>{
                writes.push(r.request().postDataJSON());
                return denied ? r.fulfill({status:403,json:{error:'Unauthorized'}}) : r.abort('connectionreset');
            });
            const loading = page.evaluate(()=>loadNetworkPage());
            const old = await pending.promise;
            await page.locator('.net-interface [role=radio]').last().click();
            await page.locator('.wifi-mode-field button').click();
            await page.getByRole('option',{name:'Hotspot (AP)',exact:true}).click();
            await kit.toastIs(page, denied?'error':'warning');
            await page.locator('.wifi-mode-field button:enabled').waitFor();
            await old.fulfill({json:ok({wifi_mode:'sta',hostname:'old'})});
            await loading;
            assert.deepEqual(writes,[{mode:'ap'}]);
            assert.equal(await page.locator('#net-hostname').innerText(),denied?'old':'new');
            assert.equal(await page.locator('#wifi-sta-section').isVisible(),denied);
            assert.equal(await page.locator('#wifi-ap-section').isVisible(),!denied);
            assert.deepEqual(calls.map(c=>c.endpoint).filter(e=>['network/status','dhcp/status','nat/status'].includes(e)),
                denied?['dhcp/status','nat/status']:['network/status','dhcp/status','nat/status']);
        });
    });
}

for (const [initial,outcome,keep] of [
    ['sta','confirmed',false], ['ap','confirmed',false], ['sta','rejected',true],
    ['ap','lost reply, applied',false], ['ap','lost reply, unchanged',true],
]) {
    test(`Wi-Fi ${initial} to STA+AP with an earlier write: ${outcome}`, async () => {
        let mode=initial;
        await kit.withPage('en-US', ({endpoint,params})=>{
            if(endpoint==='network/status')return ok({wifi_mode:mode});
            if(endpoint==='network/wifi/mode'){
                if(outcome==='rejected')return {code:3};
                if(!keep)mode=params.mode;
                return outcome==='confirmed'?ok({mode}):DROP;
            }
        }, async ({page,calls})=>{
            await asRoot(page);
            await page.evaluate(()=>loadNetworkPage());
            const route=Promise.withResolvers(), station=initial==='sta';
            await page.route('**/api/v1/network/wifi/'+(station?'connect':'ap/config'),r=>route.resolve(r));
            const writing=page.evaluate(sta=>sta?submitWifiConnect('Office',''):applyApConfig('Studio','',6,false),station);
            const pending=await route.promise;
            await page.evaluate(()=>setWifiMode('apsta'));
            await page.evaluate(()=>clearAllToasts());
            assert.equal(calls.filter(c=>c.endpoint==='network/status').length,outcome==='rejected'?1:2);
            await pending.fulfill({json:ok()});
            await writing;
            const feedback=station?'toast.connecting':'toast.hotspotApplied';
            assert.equal(await page.evaluate(key=>document.getElementById('toast')?.textContent===t(key),feedback),keep);
        });
    });
}

test('Wi-Fi waits for the requested mode without cancelling a DHCP list', async () => {
    let mode='apsta';
    await kit.withPage('en-US', ({endpoint})=>{
        if(endpoint==='network/status')return ok({wifi_mode:mode,wifi_sta:{connected:true}});
    }, async ({page,calls})=>{
        await asRoot(page);
        await page.evaluate(()=>loadNetworkPage());
        await page.locator('.net-interface [role=radio]').last().click();
        const change=Promise.withResolvers(), clients=Promise.withResolvers();
        await page.route('**/api/v1/network/wifi/mode',r=>change.resolve(r));
        await page.route('**/api/v1/dhcp/clients*',r=>clients.resolve(r));
        await page.evaluate(()=>{window.switching=setWifiMode('off');});
        const pending=await change.promise;
        const trigger=page.locator('.wifi-mode-field button');
        const buttons=page.locator('#wifi-scan-btn,#wifi-disconnect-btn,#ap-config-btn,#ap-stations-btn');
        assert.deepEqual(await buttons.evaluateAll(list=>list.map(b=>b.disabled)),[true,true,true,true]);
        await page.evaluate(()=>Promise.all([showWifiScan(),disconnectWifi(),showApConfig(),showApStations(),
            submitWifiConnect('Office',''),applyApConfig('Studio','',6,false)]));
        assert.equal(calls.filter(c=>c.endpoint.startsWith('network/wifi/')).length,0);
        assert.equal(await page.locator('.network-dialog').count(),0);
        await page.evaluate(()=>{window.listing=showDhcpClients();});
        const list=await clients.promise;
        for(const observed of ['apsta','ap','off']){
            mode=observed;
            await page.evaluate(()=>refreshNetworkPage());
            assert.equal(await trigger.isEnabled(),mode==='off');
        }
        await list.fulfill({json:ok({clients:[{hostname:'desk',ip:'192.0.2.1'}]})});
        await page.evaluate(()=>listing);
        assert.match(await page.locator('#dhcp-clients-results').innerText(),/desk/);
        const reads=()=>calls.filter(c=>c.endpoint==='network/status').length;
        const count=reads();
        await pending.abort('connectionreset');
        await page.evaluate(()=>switching);
        assert.equal((await trigger.innerText()).trim(),'Off');
        assert.equal(reads(),count);
    });
});

test('Wi-Fi status read retires the old hotspot write even after switching back', async () => {
    let mode='ap';
    await kit.withPage('en-US', ({endpoint})=>{
        if(endpoint==='network/status')return ok({wifi_mode:mode});
        if(endpoint==='network/wifi/mode')return DROP;
    }, async ({page,calls})=>{
        await asRoot(page);
        await page.evaluate(()=>loadNetworkPage());
        const config=Promise.withResolvers(), first=Promise.withResolvers();
        await page.route('**/api/v1/network/wifi/ap/config',r=>config.resolve(r));
        await page.route('**/api/v1/network/status',r=>first.resolve(r),{times:1});
        const writing=page.evaluate(()=>applyApConfig('Studio','',6,false));
        const old=await config.promise;
        const switching=page.evaluate(()=>setWifiMode('apsta'));
        const stale=await first.promise;
        mode='apsta';
        await page.locator('#hostname-input').fill('new-host');
        await page.evaluate(()=>setHostname());
        await stale.fulfill({json:ok({wifi_mode:'ap'})});
        await switching;
        await page.locator('.net-interface [role=radio]').last().click();
        const scan=Promise.withResolvers();
        await page.route('**/api/v1/network/wifi/scan',r=>scan.resolve(r));
        await page.locator('#wifi-scan-btn').click();
        const scanning=await scan.promise;
        await page.locator('#wifi-scan-section').waitFor();
        mode='ap';
        await page.evaluate(()=>refreshNetworkPage());
        await scanning.fulfill({json:ok({networks:[]})});
        await page.locator('#wifi-scan-section').waitFor({state:'detached'});
        assert(await page.locator('.wifi-mode-field button').evaluate(el=>el===document.activeElement));
        await page.evaluate(()=>clearAllToasts());
        const reads=()=>calls.filter(c=>c.endpoint==='network/status').length;
        const count=reads();
        await old.fulfill({json:ok()});
        await writing;
        assert.equal(reads(),count);
        assert.equal(await page.locator('#toast.show').count(),0);
    });
});

test('Wi-Fi unknown mode permits an explicit Off', async () => {
    let mode;
    await kit.withPage('en-US', ({endpoint,params})=>{
        if (endpoint==='network/status') return ok({wifi_mode:mode});
        if (endpoint==='network/wifi/mode') {
            if (!params.mode) return {code:7};
            mode=params.mode;
            return ok({mode});
        }
    }, async ({page,calls})=>{
        await asRoot(page);
        await page.evaluate(()=>loadNetworkPage());
        await page.locator('.net-interface [role=radio]').last().click();
        const trigger=page.locator('.wifi-mode-field button');
        assert.equal((await trigger.innerText()).trim(),'-');
        assert.equal(await page.locator('#wifi-sta-section:visible,#wifi-ap-section:visible').count(),0);
        await trigger.click();
        await page.getByRole('option',{name:'Off',exact:true}).click();
        await kit.toastIs(page,'success');
        assert.equal((await trigger.innerText()).trim(),'Off');
        assert.deepEqual(calls.filter(c=>c.endpoint==='network/wifi/mode').map(c=>c.params),[{}, {mode:'off'}]);
    });
});

test('NAT keeps an acknowledged disable when its status refresh fails', async () => {
    let enabled = true;
    await kit.withPage('en-US', ({endpoint}) => {
        if (endpoint === 'nat/status') return enabled ? ok({enabled, wifi_connected:true, eth_up:true}) : {code:7};
        if (endpoint === 'nat/disable') {enabled = false; return ok({success:true});}
    }, async ({page,calls}) => {
        await asRoot(page);
        await page.evaluate(()=>loadNetworkPage());
        const pending = Promise.withResolvers();
        await page.route('**/api/v1/nat/status*', route=>pending.resolve(route), {times:1});
        const oldRead = page.evaluate(()=>refreshNetworkPage());
        const stale = await pending.promise;
        const start = calls.length;
        await page.locator('.nat-switch [role=switch]').click();
        await kit.toastIs(page, 'success');
        await stale.fulfill({json:ok({enabled:true,wifi_connected:true,eth_up:true})});
        await oldRead;
        assert.equal(await page.locator('.nat-switch [role=switch]:enabled').getAttribute('aria-checked'), 'false');
        assert.equal(await page.locator('#nat-badge').innerText(), await page.evaluate(()=>t('system.stopped')));
        assert.deepEqual(calls.slice(start).map(c=>c.endpoint), ['nat/disable','nat/status']);
    });
});

test('validation focuses an empty rule name without submitting the rule', async () => {
    await kit.withPage('zh-CN', undefined, async ({page, calls}) => {
        await page.evaluate(() => showAddRuleModal());
        await page.locator('#add-rule-modal .sf .primary').click();
        assert.equal(await page.evaluate(() => document.activeElement?.id), 'rule-name');
        assert.equal(await page.locator('#rule-name').getAttribute('aria-invalid'), 'true');
        assert(!calls.some(c => c.endpoint === 'automation/rules/add'));
    });
});
