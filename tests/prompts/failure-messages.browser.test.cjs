// Failure messages ("<what failed>: <why>. <what to do next>") in the real page, in both languages.
//   - the failure toast: stays 8 s, pauses under the pointer, folds the technical details, can be dismissed
//   - describeFailure: the exact sentences, fallbacks, and that no machine code / placeholder / "unavailable" text leaks
//   - rules: enable / disable (real list, real switch) against the bytes the firmware sends
//   - quick actions: why a card cannot start, and what the device says when it refuses
// The device bytes are the contract fixtures written by tests/runtime/test_failure_wire.py.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const kit = require('./pagekit.cjs');
const {open, withPage, toastText, toastIs, expectToast} = kit;

const fixture = name => fs.readFileSync(path.resolve(__dirname, '../fixtures/failure-wire', name), 'utf8');
kit.install();
test('Replacing a notice focused on Copy lets the replacement and queue expire', async()=>{
    await withPage('en-US', undefined, async({page})=>{
        await page.evaluate(()=>{
            showToast('Queued', 'success', 2000);
            showFailureToast('First', 'Details', {id:'same'});
        });
        await page.locator('#toast .toast-more').press('Enter');
        await page.keyboard.press('Tab');
        await page.keyboard.press('Tab');
        assert(await page.locator('#toast .self-end:focus').count());
        await page.evaluate(()=>showFailureToast('Second', 'New details', {id:'same', duration:700}));
        assert.deepEqual(await page.evaluate(()=>toastItems.map(item=>[item.text, item.held])),
            [['Second', false], ['Queued', false]]);
        await page.locator('.device-notice.show').first().waitFor({state:'detached', timeout:5000});
        await page.evaluate(()=>showToast('Saved', 'success'));
        assert.equal(await toastText(page), 'Saved');
    });
});
test('Updating a rear toast keeps its place and keyboard dismissal hands off reading time',async()=>{
    await withPage('en-US',undefined,async({page})=>{
        await page.evaluate(()=>{
            showToast('Behind','error',5000,null,{id:'rear'});
            showToast('Ahead','error',5000,null,{id:'front'});
            showToast('Updated','error',5000,null,{id:'rear'});
        });
        await page.locator('[data-front] #toast').waitFor();
        assert.equal(await toastText(page),'Ahead');
        assert.deepEqual(await page.evaluate(()=>toastItems.map(item=>item.text)),['Ahead','Updated']);
        await page.locator('[data-glass-toast]:has(#toast) > button[aria-label]').press('Tab');
        await page.locator('.notice-stack button[aria-label="Clear"]').focus();
        assert(await page.evaluate(()=>toastItems.every(item=>item.held)));
        await page.locator('[data-glass-toast]:has(#toast) > button[aria-label]').press('Enter');
        await page.locator('[data-glass-toast]:focus-within #toast').waitFor();
        assert.equal(await toastText(page),'Updated');
        assert(await page.evaluate(()=>toastItems[0].held));
        await page.keyboard.press('Tab');
        await page.keyboard.press('Tab');
        await page.locator('[data-glass-toast]:has(#toast)').dispatchEvent('pointerover',{pointerType:'touch'});
        assert(await page.evaluate(()=>!toastHovered && Number.isFinite(toastDeadline)));
    });
});
test('Tab out of the notification resumes its timer', async()=>{
    await withPage('en-US', undefined, async({page})=>{
        await page.evaluate(()=>showFailureToast('Read me', '', {duration:1500}));
        await page.waitForFunction(()=>toastItems[0]?.armedAt!==undefined);
        await page.locator('#toast .toast-msg').press('Tab');
        assert(await page.locator('[data-glass-toast] button:focus').count());
        assert(await page.evaluate(()=>toastDeadline===Infinity));
        await page.keyboard.press('Tab');
        assert.equal(await page.locator('[data-glass-toast]:focus-within').count(), 0);
        assert(await page.evaluate(()=>Number.isFinite(toastDeadline)));
        await page.locator('#toast.show').waitFor({state:'hidden', timeout:5000});
    });
});
test('Replacing an expanded notice releases the other messages', async()=>{
    await withPage('en-US', undefined, async({page})=>{
        await page.evaluate(()=>{
            Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{}}});
            showFailureToast('First', 'Details', {id:'same'});
        });
        const copy=page.locator('#toast .self-end');
        await page.locator('#toast .toast-more').click();
        await copy.click();
        await page.waitForFunction(()=>document.querySelector('#toast .self-end')?.textContent===t('toast.copiedDetails'));
        await page.evaluate(()=>{navigator.clipboard.writeText=()=>new Promise((_,reject)=>window.failOldCopy=reject)});
        await copy.click();
        await page.evaluate(()=>showFailureToast('Second', 'New details', {id:'same'}));
        await page.locator('#toast .toast-more').click();
        await page.evaluate(()=>window.failOldCopy(new Error('old copy')));
        assert.equal(await page.locator('#toast pre:focus').count(),0);
        assert.equal(await copy.innerText(),await page.evaluate(()=>t('common.copy')));
        await page.evaluate(()=>{
            showFailureToast('Updated', '', {id:'same'});
            showToast('Next', 'error');
        });
        assert.equal(await toastText(page), 'Next');
        assert.equal(await page.locator('[data-glass-toast][inert]:has(.device-notice.show)').count(), 0);
        assert.equal(await page.locator('.device-notice.show button').count(), 0);
    });
});

const shownConfiguration={active_version:"00000000000000000000000000000001",loaded:true,configured:true,enabled:true,source:"sd",sd_available:true};

for (const language of ['zh-CN', 'en-US']) {
    const zh = language === 'zh-CN';

    // ------------------------------------------------------------------------------------------ the toast itself
    test(`${language}: failure toast shows the sentence, folds the details, and can be closed`, async () => {
        await withPage(language, undefined, async ({page}) => {
            await page.evaluate(() => showFailureToast('Sentence one. Sentence two.', 'Reason code: busy\nAPI: x.y'));
            const toast = page.locator('#toast');
            assert.equal(await toastText(page), 'Sentence one. Sentence two.');
            assert.equal(await toast.evaluate(e => e.classList.contains('show') && e.classList.contains('toast-error') && e.classList.contains('rich')), true);
            assert.equal(await toast.getAttribute('role'), 'alert');
            const more = toast.locator('.toast-more'), detail = toast.locator('.toast-detail');
            assert.equal(await detail.isHidden(), true);
            assert.equal(await more.textContent(), await page.evaluate(() => t('failure.details.show')));
            assert.equal(await more.getAttribute('aria-expanded'), 'false');
            await more.click();
            assert.equal(await detail.isVisible(), true);
            assert.equal(await detail.textContent(), 'Reason code: busy\nAPI: x.y');
            assert.equal(await more.textContent(), await page.evaluate(() => t('failure.details.hide')));
            assert.equal(await more.getAttribute('aria-expanded'), 'true');
            await more.click();
            assert.equal(await detail.isHidden(), true);
            const box = await toast.boundingBox();
            await page.locator('[data-glass-toast]:has(#toast) > button[aria-label]').click();
            assert.equal(await page.locator('#toast.show').count(),0);
            // Hit-test the old position, including the region that outlives the notice.
            assert(await page.evaluate(({x,y,width,height}) => {
                const hit = document.elementFromPoint(x + width/2, y + height/2);
                return hit && !hit.closest('[data-glass-toast], [data-slot="toast-region"]');
            }, box), 'The dismissed toast still intercepts clicks');
        });
    });

    test(`${language}: failure toast stays 8 seconds, waits while the pointer is on it or the details are open, and is not erased by a routine success`, async () => {
        await withPage(language, undefined, async ({page}) => {
            await page.evaluate(() => showFailureToast('Failure.', 'details'));
            const left = await page.evaluate(() => toastDeadline - Date.now());
            assert(left > 7000 && left <= 8000, `deadline ${left}`);
            // a routine success arriving meanwhile does not wipe the failure the user is reading
            await page.evaluate(() => showToast('All good', 'success'));
            assert.equal(await toastText(page), 'Failure.');
            // pointer pause (short duration to keep the test quick)
            await page.evaluate(() => showFailureToast('Pause me.', 'details', {duration: 700}));
            const box = await page.locator('#toast').boundingBox();
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            await page.waitForTimeout(1300);
            assert.equal(await page.locator('#toast').evaluate(e => e.classList.contains('show')), true);
            await page.mouse.move(5, 5);
            await page.waitForFunction(() => !document.querySelector('#toast.show'), null, {timeout: 6000});
            // open details also keep it up
            await page.evaluate(() => showFailureToast('Read me.', 'details', {duration: 2000}));
            await page.locator('#toast .toast-more').click();
            await page.mouse.move(5, 5);
            await page.waitForTimeout(2500);
            assert.equal(await page.locator('#toast').evaluate(e => e.classList.contains('show')), true);
            await page.locator('#toast .toast-more').click();   // collapse: the pointer is on the toast again, so it still waits...
            await page.waitForTimeout(900);
            assert.equal(await page.locator('#toast').evaluate(e => e.classList.contains('show')), true);
            await page.mouse.move(5, 5);                           // ...until the pointer leaves
            await page.waitForFunction(() => !document.querySelector('#toast.show'), null, {timeout: 6000});
            // a normal toast afterwards is a normal toast again
            await page.evaluate(() => showToast('Plain', 'success'));
            assert.equal(await page.locator('#toast').textContent(), 'Plain');
            assert.equal(await page.locator('#toast').evaluate(e => e.classList.contains('rich') || !!e.querySelector('button')), false);
        });
    });

    // ------------------------------------------------------------------------------------------ the sentences
    const name = zh ? '夜间关灯' : 'Night off';
    const ssh = {host: '192.0.2.8', port: 22, user: 'test'};
    const cases = [
        // [op, phase, params, device result, token override, expected]
        ['rule.disable', 'failed', {name}, {code: 1, rawMessage: 'storage_write_failed'}, null,
            zh ? '禁用规则“夜间关灯”失败：配置没有成功写入当前存储位置。请检查存储是否可用，再重新读取已保存的内容。' : 'Failed to disable rule “Night off”: the configuration could not be written to its current storage location. Check storage and reload the saved configuration.'],
        ['rule.enable', 'failed', {name}, {code: 1, rawMessage: 'configuration_changed'}, null,
            zh ? '启用规则“夜间关灯”失败：当前配置或保存位置已经改变。请刷新并核对最新内容，再提交修改。' : 'Failed to enable rule “Night off”: the current configuration or storage location has changed. Refresh and check the current contents before submitting your changes.'],
        ['rule.save', 'failed', {name}, {code: 1, rawMessage: 'too_many_rules'}, null,
            zh ? '保存规则“夜间关灯”失败：规则数量已达 64 条上限。请先删除不用的规则，再新增。' : 'Failed to save rule “Night off”: the limit of 64 rules has been reached. Remove unused rules before adding another.'],
        ['rule.save', 'failed', {name}, {code: 1, rawMessage: 'save_outcome_unknown'}, null,
            zh ? '暂时无法确认是否已保存规则“夜间关灯”。请重新读取已保存的配置，核对内容；确认前不要重复提交。' : 'Could not confirm whether rule “Night off” was saved. Reload the saved configuration and check it before submitting again.'],
        ['quick.start', 'blocked', {name}, null, 'rule_disabled',
            zh ? '无法启动“夜间关灯”：这条规则已禁用。请先到“自动化”页启用它。' : 'Could not start “Night off”: the rule is disabled. Enable it on the Automation page first.'],
        ['quick.start', 'blocked', {name}, null, 'manual_not_allowed',
            zh ? '无法启动“夜间关灯”：这条规则没有开启“允许手动执行”。请在规则设置里打开“允许手动执行”。' : 'Could not start “Night off”: the rule does not allow manual execution. Turn on “Allow manual runs” in the rule settings.'],
        ['quick.start', 'failed', {name}, {code: 4, rawMessage: 'engine_not_accepting'}, null,
            zh ? '启动“夜间关灯”失败：自动化引擎暂时没有接收执行请求（可能正在重载配置，或已停止）。请稍等几秒再试。一直不行，请到“系统”页的服务列表里重启“automation”服务。'
               : 'Failed to start “Night off”: the automation engine is reloading or unavailable. Wait a few seconds and try again. If the problem continues, check the automation service under System → Services.'],
        ['quick.start', 'failed', {name}, {code: 2, rawMessage: 'Rule not found'}, null,
            zh ? '启动“夜间关灯”失败：设备上找不到这条规则。它可能已被删除，请刷新页面。' : 'Failed to start “Night off”: the rule was not found on the device. Refresh the page. The rule may have been deleted.'],
        ['ssh.connect', 'failed', ssh, {code: 10, rawMessage: 'ssh_auth_failed'}, null,
            zh ? '连接 192.0.2.8 失败：主机拒绝了用户“test”的登录。请检查用户名，以及密码或密钥是否正确。' : 'Failed to connect to 192.0.2.8: the host rejected the sign-in attempt for user “test”. Check the username and the password or SSH key.'],
        ['ssh.connect', 'failed', ssh, {code: 10, rawMessage: 'ssh_port_refused'}, null,
            zh ? '连接 192.0.2.8 失败：对方拒绝了连接（端口 22）。请确认目标主机上的 SSH 服务已启动、端口号正确。' : 'Failed to connect to 192.0.2.8: the connection was refused (port 22). Make sure SSH is running on the host and the port number is correct.'],
        // a reason the page does not know is described honestly, by the class of the error - never as a code or an English device text
        ['rule.disable', 'failed', {name}, {code: 7, rawMessage: 'some_future_reason'}, null,
            zh ? '禁用规则“夜间关灯”失败：设备没有返回具体原因。可在“终端”页打开“系统日志”查看详细记录。' : 'Failed to disable rule “Night off”: the device did not return a specific reason. Open Terminal → System logs for details.'],
        ['rule.disable', 'failed', {name}, {code: 4, rawMessage: 'Some English text'}, null,
            zh ? '禁用规则“夜间关灯”失败：设备正在处理另一项操作。等它完成后再试。' : 'Failed to disable rule “Night off”: the device is busy with another operation. Wait for it to finish, then try again.'],
        // new page, firmware that predates the reason tokens: what the old firmware sent is still described honestly
        ['ssh.connect', 'failed', ssh, {code: 10, rawMessage: 'SSH connection failed (code=259)'}, null,
            zh ? '连接 192.0.2.8 失败：无法连接到目标。请检查网络连接和目标的地址。' : 'Failed to connect to 192.0.2.8: the target could not be reached. Check the network connection and the target address.'],
        ['quick.start', 'failed', {name}, {code: 7, rawMessage: 'Failed to trigger rule'}, null,
            zh ? '启动“夜间关灯”失败：设备没有返回具体原因。可在“终端”页打开“系统日志”查看详细记录。' : 'Failed to start “Night off”: the device did not return a specific reason. Open Terminal → System logs for details.'],
        ['rule.disable', 'failed', {name}, {code: 1, rawMessage: 'configuration_invalid'}, null,
            zh ? '禁用规则“夜间关灯”失败：配置中有无法识别或不完整的内容。请检查有问题的项目，修正后再保存。' : 'Failed to disable rule “Night off”: the configuration contains unrecognized or incomplete items. Check the affected items and correct them before saving.'],
        // an operation the page has no text for still gets a sentence
        ['nothing.like.this', 'failed', {}, {code: 6, rawMessage: ''}, null,
            zh ? '操作失败：设备可用内存不足。请稍后再试；仍然失败请重启设备。' : 'Failed to complete the operation: the device is low on memory. Try again later. If this continues, check memory usage before restarting.'],
    ];
    test(`${language}: describeFailure gives the exact sentence for each case and never leaks codes or placeholders`, async () => {
        await withPage(language, undefined, async ({page}) => {
            for (const [op, phase, params, result, token, expected] of cases) {
                const out = await page.evaluate(([op, phase, params, result, token]) => describeFailure({op, phase, params, result, token, endpoint: 'x.y'}), [op, phase, params, result, token]);
                assert.equal(out.message, expected, `${op}/${phase}/${token || result?.rawMessage}`);
                assert(!/[a-z]+_[a-z_]+/.test(out.message), 'machine code in: ' + out.message);
                assert(!/[{}]|undefined|null|\[object/.test(out.message), 'placeholder leak in: ' + out.message);
                assert(!out.message.includes(await page.evaluate(() => i18n.unavailable())), 'unavailable text');
            }
        });
    });

    test(`${language}: describeFailure keeps the device text in the folded details, and survives a missing catalogue`, async () => {
        await withPage(language, undefined, async ({page}) => {
            const out = await page.evaluate(() => describeFailure({op: 'rule.disable', params: {name: 'x'}, result: {code: 7, rawMessage: 'Failed to get layer', data: {stage: 'auth', detail: 'raw detail'}}, endpoint: 'automation.rules.disable'}));
            assert(out.details.includes('no_detail') && out.details.includes('Failed to get layer') && out.details.includes('automation.rules.disable') && out.details.includes('auth'), out.details);
            assert(!out.message.includes('Failed to get layer'));
            // a transport failure of a write is "unconfirmed", of a read it is "cannot reach"
            const write = await page.evaluate(() => describeFailure({op: 'rule.save', params: {name: 'x'}, error: Object.assign(new Error('x'), {kind: 'network', uncertain: true, rawMessage: ''})}));
            assert.equal(write.uncertain, true);
            const read = await page.evaluate(() => describeFailure({op: 'rule.save', params: {name: 'x'}, error: Object.assign(new Error('x'), {kind: 'network', uncertain: false, rawMessage: ''})}));
            assert.equal(read.token, 'network_lost');
            // placeholders the caller cannot fill never produce the "unavailable" sentence
            const own = await page.evaluate(() => describeFailure({op: 'quick.start', phase: 'blocked', params: {name: 'x'}, token: 'rule_disabled'}));
            assert.equal(own.details, '');   // the page worked it out itself: nothing was sent, nothing to look into
            const missing = await page.evaluate(() => describeFailure({op: 'ssh.connect', params: {host: 'h'}, result: {code: 10, rawMessage: 'ssh_auth_failed'}}));
            assert.equal(missing.token, 'target_unreachable');   // the class of the error (10 = cannot reach the target) is still said honestly
            assert(!missing.message.includes('unavailable') && !/[{}]/.test(missing.message));
            // no language catalogue at all: the old composed sentence, never an empty toast
            const old = await page.evaluate(() => { const complete = i18n.complete; i18n.complete = () => false; try { return describeFailure({op: 'rule.disable', params: {name: 'x'}, result: {code: 4, rawMessage: 'busy now'}}); } finally { i18n.complete = complete; } });
            assert(old.message.length > 5);
        });
    });

    // ------------------------------------------------------------------------------------------ rules: enable / disable
    const rule = {id: 'night-off', name, enabled: true, manual_trigger: false, conditions_count: 1, actions_count: 1, trigger_count: 0, revision: 7};
    const rulesDevice = (write, state = {}) => call => {
        const status = state.enabled===false ? {...shownConfiguration,active_version:'2'.padStart(32,'0')} : shownConfiguration;
        if (call.endpoint === 'automation/config/status') return {code:0,data:status};
        if (call.endpoint === 'automation/rules/list') return {code: 0, data: {...status, rules: [{...rule, enabled: state.enabled ?? true}]}};
        if (call.endpoint === 'automation/rules/get') return {code: 0, data: {revision: 7}};
        if (call.endpoint === 'automation/rules/disable' || call.endpoint === 'automation/rules/enable') return write(call);
    };
    const rulesPage = async page => {
        await page.evaluate(async () => { Tianshan.renderAutomation({data:{title:'Sources'},actions:{}}); updateAutomationLock(); await refreshRules(); });
        return page.locator('#rules-list [role=switch]');
    };

    test(`${language}: rules: a real save failure names the rule and its storage problem`, async () => {
        await withPage(language, rulesDevice(() => fixture('wire-config-storage-failed.json')), async ({page, calls}) => {
            await (await rulesPage(page)).click();
            await expectToast(page, 'error', zh ? '禁用规则“夜间关灯”失败：配置没有成功写入当前存储位置。请检查存储是否可用，再重新读取已保存的内容。' : 'Failed to disable rule “Night off”: the configuration could not be written to its current storage location. Check storage and reload the saved configuration.');
            // the machine word lives only in the folded details
            assert(!(await toastText(page)).includes('storage_write_failed'));
            await page.locator('#toast .toast-more').click();
            const detail = await page.locator('#toast .toast-detail').textContent();
            assert(detail.includes('storage_write_failed') && detail.includes('automation.rules.disable'), detail);
            const write = calls.filter(c => c.endpoint === 'automation/rules/disable');
            assert.equal(write.length, 1);
            assert.equal(write[0].params.active_version,shownConfiguration.active_version);
        });
    });

    test(`${language}: rules: a conflicting edit refreshes the list the user acted on`, async () => {
        await withPage(language, rulesDevice(() => fixture('wire-config-changed.json')), async ({page, calls}) => {
            await (await rulesPage(page)).click();
            await expectToast(page, 'error', zh ? '禁用规则“夜间关灯”失败：当前配置或保存位置已经改变。请刷新并核对最新内容，再提交修改。' : 'Failed to disable rule “Night off”: the current configuration or storage location has changed. Refresh and check the current contents before submitting your changes.');
            await page.waitForFunction(() => true);
            assert.equal(calls.filter(c => c.endpoint === 'automation/rules/list').length, 2);
        });
    });

    test(`${language}: rules: success says what happened to which rule, not "ok"`, async () => {
        await withPage(language, rulesDevice(() => fixture('wire-config-ok.json')), async ({page}) => {
            await (await rulesPage(page)).click();
            await expectToast(page, 'success', zh ? '已禁用规则“夜间关灯”' : 'Rule “Night off” disabled');
            assert.equal(await page.locator('#toast').evaluate(e => !!e.querySelector('button')), false);   // a plain toast
        });

    });

    test(`${language}: rules: an unconfirmed result is a warning that says not to repeat it`, async () => {
        await withPage(language, rulesDevice(() => fixture('wire-config-save-unknown.json')), async ({page}) => {
            await (await rulesPage(page)).click();
            await expectToast(page, 'warning', zh ? '暂时无法确认是否已禁用规则“夜间关灯”。请重新读取已保存的配置，核对内容；确认前不要重复提交。' : 'Could not confirm whether rule “Night off” was disabled. Reload the saved configuration and check it before submitting again.');
        });
        // The device applied the write, but the browser lost the reply.
        const state = {enabled:true};
        let writes = 0;
        await withPage(language, rulesDevice(() => { throw new Error('unused'); }, state), async ({page, calls}) => {
            const toggle = await rulesPage(page);
            await page.route('**/api/v1/automation/rules/disable', route => {
                ++writes;
                state.enabled = false;
                return route.abort();
            });
            await toggle.click();
            await expectToast(page, 'warning', zh ? '暂时无法确认是否已禁用规则“夜间关灯”。请先核对当前状态，不要重复提交。' : 'Could not confirm whether rule “Night off” was disabled. Check the current status before trying again.');
            await page.locator('#rules-list [role=switch]:enabled[aria-checked=false]').waitFor();
            assert.equal(writes, 1);
            assert.equal(calls.filter(c => c.endpoint === 'automation/rules/list').length, 2);
        });
    });

    // ------------------------------------------------------------------------------------------ quick actions
    const quickRule = {id: 'night-off', name, enabled: true, manual_trigger: true, allow_manual_trigger: true, show_on_dashboard: true, actions_count: 0};
    const quickDevice = (extra = {}, trigger = null) => call => {
        if (call.endpoint === 'ssh/hosts/list') return {code: 0, data: {hosts: []}};
        if (call.endpoint === 'ssh/commands/list') return {code: 0, data: {commands: []}};
        if (call.endpoint === 'automation/rules/list') return {code: 0, data: {...shownConfiguration, rules: [{...quickRule, ...extra}]}};
        if (call.endpoint === 'automation/rules/trigger' && trigger) return trigger;
    };
    const quickPage = async page => {
        await page.evaluate(async () => {
            Tianshan.renderSystem({data:{root:true,usbMuxDisplayName:'USB'},actions:{}});
            await refreshQuickActions();
            stopServiceStatusRefresh();
            if (typeof quickActionsTimeoutId !== 'undefined' && quickActionsTimeoutId) { clearTimeout(quickActionsTimeoutId); quickActionsTimeoutId = null; }
        });
        return page.locator('#quick-action-night-off');
    };

    test(`${language}: quick actions: every reason a card cannot start is its own sentence`, async () => {
        for (const [extra, token] of [[{enabled: false}, 'rule_disabled'], [{allow_manual_trigger: false}, 'manual_not_allowed'], [{reference_unresolved: true}, 'reference_unresolved'], [{runtime_active: false}, 'rule_not_active']]) {
            await withPage(language, quickDevice(extra), async ({page, calls}) => {
                const card = await quickPage(page);
                await card.waitFor();
                assert.equal(await card.getAttribute('data-allowed'), 'false');
                assert.equal(await card.getAttribute('data-block'), token);
                const play = card.locator('[data-quick-action="start"]');
                assert(await play.isDisabled());
                await card.locator('.quick-action-name').click();
                const expected = await page.evaluate(token => describeFailure({op: 'quick.start', phase: 'blocked', params: {name: document.querySelector('.quick-action-name').textContent}, token}).message, token);
                assert.equal(await play.getAttribute('aria-description'), expected);
                assert.equal(await play.getAttribute('title'), expected);
                assert(expected.startsWith(zh ? '无法启动“夜间关灯”：' : 'Could not start “Night off”: '), expected);
                assert.equal(calls.filter(c => c.endpoint === 'automation/rules/trigger').length, 0);   // nothing was sent
            });
        }
    });

    test(`${language}: quick actions: remote cached state does not lock a locally available card`, async () => {
        await withPage(language, quickDevice(), async ({page}) => {
            const reasons = await page.evaluate(() => {
                const out = {};
                for (const state of ['stopped', 'running', 'ready', 'starting', 'checking', 'stopping', 'unknown', 'failed', 'timeout', 'something-new'])
                    out[state] = quickActionBlockReason({dataset: {allowed: 'true', service: 'svc', state}});
                out.noService = quickActionBlockReason({dataset: {allowed: 'true', service: '', state: 'running'}});
                out.blocked = quickActionBlockReason({dataset: {allowed: 'false', block: 'rule_disabled', service: 'svc', state: 'running'}});
                out.blockedNoReason = quickActionBlockReason({dataset: {allowed: 'false', service: '', state: 'stopped'}});
                return out;
            });
            assert.deepEqual(reasons,{stopped:'',running:'',ready:'',starting:'',checking:'',stopping:'',unknown:'',failed:'',timeout:'',
                'something-new':'',noService:'',blocked:'rule_disabled',blockedNoReason:'rule_details_unavailable'});
        });
    });

    for (const [file, expectedZh, expectedEn] of [
        ['wire-trigger-engine-not-accepting.json', '启动“夜间关灯”失败：自动化引擎暂时没有接收执行请求（可能正在重载配置，或已停止）。请稍等几秒再试。一直不行，请到“系统”页的服务列表里重启“automation”服务。',
            'Failed to start “Night off”: the automation engine is reloading or unavailable. Wait a few seconds and try again. If the problem continues, check the automation service under System → Services.'],
        ['wire-trigger-rule-disabled.json', '启动“夜间关灯”失败：这条规则已禁用。请先到“自动化”页启用它。', 'Failed to start “Night off”: the rule is disabled. Enable it on the Automation page first.'],
        ['wire-trigger-manual-not-allowed.json', '启动“夜间关灯”失败：这条规则没有开启“允许手动执行”。请在规则设置里打开“允许手动执行”。',
            'Failed to start “Night off”: the rule does not allow manual execution. Turn on “Allow manual runs” in the rule settings.'],
        ['wire-trigger-execution-busy.json', '启动“夜间关灯”失败：它正在执行中。等执行完成后再试。', 'Failed to start “Night off”: this task is already running. Wait for it to finish, then try again.'],
        ['wire-trigger-service-not-admissible.json', '启动“夜间关灯”失败：后台服务暂时不能启动。请在运行记录列表中核验已有服务，或停止不再需要的服务。',
            'Failed to start “Night off”: the background service cannot be started yet. Open “Service runs” to check or stop existing services before starting another one.'],
        ['wire-trigger-service-running.json', '启动“夜间关灯”失败：这个任务仍在原主机运行。请查看日志；如需重新启动，先在运行记录中停止它。', 'Failed to start “Night off”: this task is still running on the original host. Open “Service runs” to check the log or stop the task before starting it again.'],
        ['wire-trigger-not-found.json', '启动“夜间关灯”失败：设备上找不到这条规则。它可能已被删除，请刷新页面。', 'Failed to start “Night off”: the rule was not found on the device. Refresh the page. The rule may have been deleted.'],
        ['wire-trigger-generic.json', '启动“夜间关灯”失败：设备没有返回具体原因。可在“终端”页打开“系统日志”查看详细记录。',
            'Failed to start “Night off”: the device did not return a specific reason. Open Terminal → System logs for details.'],
    ]) {
        test(`${language}: quick actions: when the device refuses (${file.replace('wire-trigger-', '').replace('.json', '')}) the sentence says why`, async () => {
            await withPage(language, quickDevice({}, fixture(file)), async ({page, calls}) => {
                const card = await quickPage(page);
                await card.waitFor();
                await card.locator('[data-quick-action="start"]').click();
                await expectToast(page, 'error', zh ? expectedZh : expectedEn);
                assert.equal(calls.filter(c => c.endpoint === 'automation/rules/trigger').length, 1);
                // the card is usable again and shows no stuck spinner
                await page.waitForFunction(() => !document.getElementById('quick-action-night-off').classList.contains('triggering'));
            });
        });
    }

    test(`${language}: quick actions: an accepted trigger keeps its plain success toast`, async () => {
        await withPage(language, quickDevice({}, fixture('wire-trigger-ok.json')), async ({page}) => {
            const card = await quickPage(page);
            await card.waitFor();
            await card.locator('[data-quick-action="start"]').click();
            await expectToast(page, 'success', await page.evaluate(() => t('toast.operationExecuted')));
        });
    });

    test(`${language}: quick actions: a second card too soon is told to wait, in a complete sentence`, async () => {
        await withPage(language, quickDevice({}, fixture('wire-trigger-ok.json')), async ({page}) => {
            await quickPage(page);
            await page.evaluate(() => { _quickActionLastTriggeredId = 'other'; _quickActionTriggerCooldownUntil = Date.now() + 5000; });
            await page.locator('#quick-action-night-off [data-quick-action="start"]').click();
            await expectToast(page, 'warning', zh ? '刚刚触发过其他快捷操作，请等几秒再试。' : 'Another quick action was just triggered. Wait a few seconds, then try again.');
        });
    });
}
