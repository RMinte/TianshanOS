const { test } = require('node:test');
const assert = require('node:assert/strict');
const kit = require('./pagekit.cjs');
kit.install();

test('Group 1: fan settings truth table, field-level limits, P1-01 empty-draft add/remove, P1-03 PWM failure revert', async () => {
    await kit.withPage('zh-CN', () => ({ code: 0, data: {} }), async ({ page }) => {
        await page.evaluate(async () => {
            window.__t1 = {
                writes: [],
                bindQueryFails: false,
                fanConfigFails: false,
                pwmFailOnce: false,
                serverLimits: { min_duty: 20, max_duty: 90, hysteresis: 4, min_interval: 3000 },
                bound: [{ name: 'cpu_temp', weight: 1 }]
            };
            api.fanStatus = async () => ({ code: 0, data: { fans: [{ id: 0, mode: 'auto', duty: 25, duty_valid: true, enabled: true }] } });
            api.call = async (endpoint, params, method) => {
                if (endpoint === 'fan.config') {
                    if (__t1.fanConfigFails) return { code: 9, error: 'read_failed' };
                    return { code: 0, data: { id: 0, ...__t1.serverLimits, curve: [{ temp: 30, duty: 20 }, { temp: 70, duty: 90 }] } };
                }
                if (endpoint === 'fan.limits') {
                    __t1.writes.push({ endpoint, params: structuredClone(params) });
                    if (__t1.pwmFailOnce) {
                        __t1.pwmFailOnce = false;
                        // Simulate real C ts_fan.c:1856 installing runtime config before PWM failure!
                        if (typeof params.min_duty === 'number') __t1.serverLimits.min_duty = params.min_duty;
                        return { code: 7, error: 'pwm_apply_failed', data: { applied: false, persisted: false } };
                    }
                    Object.assign(__t1.serverLimits, params);
                    return { code: 0, data: { applied: true, persisted: true, ...params } };
                }
                if (endpoint === 'temp.status') return { code: 0, data: { temperature_c: 44, valid: true } };
                if (endpoint === 'automation.variables.list') return { code: 0, data: { variables: [{ name: 'cpu_temp', type: 'float', value: 44 }, { name: 'gpu_temp', type: 'float', value: 52 }] } };
                if (endpoint === 'temp.bind') {
                    if (params && Object.prototype.hasOwnProperty.call(params, 'variables')) {
                        __t1.writes.push({ endpoint, method, params: structuredClone(params) });
                        __t1.bound = structuredClone(params.variables);
                        return { code: 0, data: { bound_variables: __t1.bound } };
                    }
                    if (__t1.bindQueryFails) return { code: 9, error: 'bind_read_failed' };
                    return { code: 0, data: { bound_variables: __t1.bound.map(b => ({ ...b, valid: true, value: 44 })), weighted_temp_c: 44 } };
                }
                if (endpoint === 'temp.select') {
                    __t1.writes.push({ endpoint, params: structuredClone(params) });
                    return { code: 0, data: {} };
                }
                return { code: 0, data: {} };
            };
            // P1-01 FIRST (cold start: no confirmed cache yet, temp.bind query fails!)
            __t1.bindQueryFails = true;
            await showFanSettingsModal(0);
        });
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        await page.waitForFunction(() => document.getElementById('temp-source-hint')?.innerText.length > 0);
        // P1-01: Cold empty draft + add empty row + delete empty row + edit min_duty=33 -> MUST NOT send temp.bind([])!
        await page.locator('#fan-settings-modal [onclick="addTempVarBinding()"]').click();
        await page.locator('#temp-var-bindings-container button[onclick^="removeTempVarBinding"]').click();
        await page.locator('#fan-settings-min-duty').fill('33');
        await page.locator('#fan-settings-save-btn').click();
        await page.waitForFunction(() => document.querySelectorAll('#fan-settings-modal').length === 0);
        assert.deepEqual(await page.evaluate(() => __t1.writes), [{ endpoint: 'fan.limits', params: { id: 0, min_duty: 33 } }]);
        assert.deepEqual(await page.evaluate(() => __t1.bound), [{ name: 'cpu_temp', weight: 1 }]);

        // 1) Normal load: no-op save AND edit-then-revert save both send ZERO writes
        await page.evaluate(() => { __t1.writes = []; __t1.bindQueryFails = false; __t1.serverLimits.min_duty = 20; showFanSettingsModal(0); });
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        await page.locator('#fan-settings-min-duty').fill('35');
        await page.locator('#fan-settings-min-duty').fill('20');
        await page.locator('#fan-settings-save-btn').click();
        await page.waitForFunction(() => document.querySelectorAll('#fan-settings-modal').length === 0);
        assert.equal(await page.evaluate(() => __t1.writes.length), 0);

        // 2) Cancelled gpu_temp draft does NOT leak into next failed read
        await page.evaluate(() => showFanSettingsModal(0));
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        await page.locator('#temp-var-bindings-container select').selectOption('gpu_temp');
        await page.locator('#fan-settings-modal .btn.lg[onclick="closeFanCurveModal()"]').click();

        await page.evaluate(() => { __t1.bindQueryFails = true; showFanSettingsModal(0); });
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        await page.waitForFunction(() => document.getElementById('temp-source-hint')?.innerText.length > 0);
        assert.equal(await page.locator('#temp-var-bindings-container select').inputValue(), 'cpu_temp');
        // Edit to gpu_temp then revert to cpu_temp on unconfirmed cached draft -> ZERO writes
        await page.locator('#temp-var-bindings-container select').selectOption('gpu_temp');
        await page.locator('#temp-var-bindings-container select').selectOption('cpu_temp');
        await page.locator('#fan-settings-save-btn').click();
        await page.waitForFunction(() => document.querySelectorAll('#fan-settings-modal').length === 0);
        assert.equal(await page.evaluate(() => __t1.writes.length), 0);

        // 3) P1-03: PWM failure (applied:false, runtime changed 20->30) -> revert input back to 20 -> MUST write 20!
        await page.evaluate(() => { __t1.writes = []; __t1.bindQueryFails = false; __t1.pwmFailOnce = true; showFanSettingsModal(0); });
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        await page.locator('#fan-settings-min-duty').fill('30');
        await page.locator('#fan-settings-save-btn').click();
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        await page.waitForTimeout(80);
        // User reverts back to 20 and clicks Save -> MUST restore device runtime from 30 back to 20!
        await page.locator('#fan-settings-min-duty').fill('20');
        await page.locator('#fan-settings-save-btn').click();
        await page.waitForFunction(() => document.querySelectorAll('#fan-settings-modal').length === 0);
        assert.deepEqual(await page.evaluate(() => ({ runtime: __t1.serverLimits.min_duty, writes: __t1.writes })), {
            runtime: 20,
            writes: [
                { endpoint: 'fan.limits', params: { id: 0, min_duty: 30 } },
                { endpoint: 'fan.limits', params: { id: 0, min_duty: 20 } }
            ]
        });

        // 4) Selecting empty option on existing row must NEVER silently filter to unbind []
        await page.evaluate(() => { __t1.writes = []; showFanSettingsModal(0); });
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        await page.locator('#temp-var-bindings-container select').selectOption('');
        await page.locator('#fan-settings-save-btn').click();
        assert.equal(await page.locator('#fan-settings-modal').count(), 1);
        assert.equal(await page.evaluate(() => __t1.writes.length), 0);
        await page.evaluate(() => closeFanCurveModal());

        // 5) fan.config read failure: editing ONLY min_duty sends ONLY min_duty; editing ONLY binding skips fan.limits
        await page.evaluate(() => { __t1.fanConfigFails = true; showFanSettingsModal(0); });
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        await page.locator('#fan-settings-min-duty').fill('40');
        await page.locator('#fan-settings-save-btn').click();
        await page.waitForFunction(() => document.querySelectorAll('#fan-settings-modal').length === 0);
        assert.deepEqual(await page.evaluate(() => __t1.writes), [{ endpoint: 'fan.limits', params: { id: 0, min_duty: 40 } }]);

        await page.evaluate(() => { __t1.writes = []; showFanSettingsModal(0); });
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        await page.locator('#temp-var-bindings-container select').selectOption('gpu_temp');
        await page.locator('#fan-settings-save-btn').click();
        await page.waitForFunction(() => document.querySelectorAll('#fan-settings-modal').length === 0);
        assert.deepEqual(await page.evaluate(() => __t1.writes.map(w => w.endpoint)), ['temp.bind', 'temp.select']);
    });
});

test('Group 2: partial success retry, standalone temp.select retry, P1-02 unbind NVS failure, and P2-03 error attribution', async () => {
    await kit.withPage('zh-CN', () => ({ code: 0, data: {} }), async ({ page }) => {
        await page.evaluate(async () => {
            window.__t2 = {
                writes: [], failLimitsOnce: false, failBindOnce: true, failSelectOnce: true,
                unbindNvsFailOnce: false, runtimeBound: [{ name: 'cpu_temp', weight: 1 }], nvsBound: [{ name: 'cpu_temp', weight: 1 }]
            };
            api.fanStatus = async () => ({ code: 0, data: { fans: [{ id: 0, mode: 'auto', duty: 25, duty_valid: true, enabled: true }] } });
            api.call = async (endpoint, params) => {
                if (endpoint === 'fan.config') return { code: 0, data: { id: 0, min_duty: 20, max_duty: 100, hysteresis: 3, min_interval: 2000, curve: [{ temp: 30, duty: 20 }, { temp: 70, duty: 100 }] } };
                if (endpoint === 'fan.limits') {
                    __t2.writes.push({ endpoint, params: structuredClone(params) });
                    if (__t2.failLimitsOnce) { __t2.failLimitsOnce = false; return { code: 7, error: 'limits_failed', data: { applied: true, persisted: false } }; }
                    return { code: 0, data: { applied: true, persisted: true, ...params } };
                }
                if (endpoint === 'temp.status') return { code: 0, data: { temperature_c: 45, valid: true } };
                if (endpoint === 'automation.variables.list') return { code: 0, data: { variables: [{ name: 'cpu_temp', type: 'float', value: 45 }, { name: 'gpu_temp', type: 'float', value: 55 }] } };
                if (endpoint === 'temp.bind') {
                    if (params && Object.prototype.hasOwnProperty.call(params, 'variables')) {
                        __t2.writes.push({ endpoint, params: structuredClone(params) });
                        if (params.variables.length === 0) {
                            const wasBound = __t2.runtimeBound.length > 0;
                            __t2.runtimeBound = [];
                            if (!wasBound) return { code: 0, data: { bound_variables: [] } }; // real C ts_temp_unbind_variable quirk!
                            if (__t2.unbindNvsFailOnce) { __t2.unbindNvsFailOnce = false; return { code: 7, error: 'nvs_save_failed' }; }
                            __t2.nvsBound = [];
                            return { code: 0, data: { bound_variables: [] } };
                        }
                        if (__t2.failBindOnce) { __t2.failBindOnce = false; return { code: 9, error: 'bind_failed' }; }
                        __t2.runtimeBound = structuredClone(params.variables);
                        __t2.nvsBound = structuredClone(params.variables);
                        return { code: 0, data: { bound_variables: __t2.runtimeBound } };
                    }
                    return { code: 0, data: { bound_variables: __t2.runtimeBound.map(b => ({ ...b, valid: true, value: 45 })), weighted_temp_c: 45 } };
                }
                if (endpoint === 'temp.select') {
                    __t2.writes.push({ endpoint, params: structuredClone(params) });
                    if (__t2.failSelectOnce) { __t2.failSelectOnce = false; return { code: 9, error: 'select_failed' }; }
                    return { code: 0, data: {} };
                }
                return { code: 0, data: {} };
            };
            await showFanSettingsModal(0);
        });
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        await page.locator('#fan-settings-min-duty').fill('28');
        await page.locator('#temp-var-bindings-container select').selectOption('gpu_temp');

        // Attempt 1: limits succeeds, bind fails -> draft gpu_temp preserved
        await page.locator('#fan-settings-save-btn').click();
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        assert.equal(await page.locator('#temp-var-bindings-container select').inputValue(), 'gpu_temp');
        assert.deepEqual(await page.evaluate(() => __t2.writes.map(w => w.endpoint)), ['fan.limits', 'temp.bind']);

        // Attempt 2: bind succeeds, select fails
        await page.evaluate(() => { __t2.writes = []; });
        await page.locator('#fan-settings-save-btn').click();
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        assert.deepEqual(await page.evaluate(() => __t2.writes.map(w => w.endpoint)), ['temp.bind', 'temp.select']);

        // Attempt 3: standalone temp.select retry (no redundant temp.bind!)
        await page.evaluate(() => { __t2.writes = []; });
        await page.locator('#fan-settings-save-btn').click();
        await page.waitForFunction(() => document.querySelectorAll('#fan-settings-modal').length === 0);
        assert.deepEqual(await page.evaluate(() => __t2.writes), [{ endpoint: 'temp.select', params: { source: 'variable' } }]);

        // P2-03: simultaneous limits + unbind where Step 1 fan.limits fails -> MUST report savesettings failure, NOT unbind failure!
        await page.evaluate(() => { __t2.writes = []; __t2.failLimitsOnce = true; clearAllToasts(); showFanSettingsModal(0); });
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        await page.locator('#fan-settings-min-duty').fill('32');
        await page.locator('#temp-var-bindings-container button[onclick^="removeTempVarBinding"]').click();
        await page.locator('#fan-settings-save-btn').click();
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        const p203Toast = await page.evaluate(() => document.getElementById('toast')?.textContent || '');
        assert.equal(p203Toast.includes('解除温度变量绑定'), false, `Unexpected unbind toast on limits failure: ${p203Toast}`);
        assert.deepEqual(await page.evaluate(() => __t2.writes.map(w => w.endpoint)), ['fan.limits']);
        await page.evaluate(() => closeFanCurveModal());

        // P1-02: Unbind NVS failure -> explicit persistence warning, 2nd Save MUST NOT replay [] or close with fake Saved!
        await page.evaluate(() => {
            __t2.writes = [];
            __t2.unbindNvsFailOnce = true;
            __t2.runtimeBound = [{ name: 'cpu_temp', weight: 1 }];
            __t2.nvsBound = [{ name: 'cpu_temp', weight: 1 }];
            clearAllToasts();
            showFanSettingsModal(0);
        });
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        await page.locator('#temp-var-bindings-container button[onclick^="removeTempVarBinding"]').click();
        await page.locator('#fan-settings-save-btn').click();
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        const unbindWarn1 = await page.evaluate(() => document.getElementById('toast')?.textContent || '');
        assert.match(unbindWarn1, /闪存持久化未确认|重启/);
        assert.equal(await page.locator('#fan-settings-modal').count(), 1);
        // Second click on Save MUST NOT blindly replay variables:[] or close modal with success!
        await page.evaluate(() => { __t2.writes = []; clearAllToasts(); });
        await page.locator('#fan-settings-save-btn').click();
        await page.waitForTimeout(80);
        assert.equal(await page.evaluate(() => __t2.writes.length), 0);
        assert.equal(await page.locator('#fan-settings-modal').count(), 1);
        const unbindWarn2 = await page.evaluate(() => ({
            cls: document.getElementById('toast')?.className || '',
            txt: document.getElementById('toast')?.textContent || ''
        }));
        assert.match(unbindWarn2.cls, /toast-warning/);
        assert.match(unbindWarn2.txt, /闪存持久化未确认|重启/);
    });
});

test('Group 3: cross-modal write gate rejection wakeup, frozen snapshot isolation, and P2-01 readoutOnly isolation', async () => {
    await kit.withPage('zh-CN', () => ({ code: 0, data: {} }), async ({ page }) => {
        await page.evaluate(async () => {
            window.__t3 = { writes: [], limitsDeferred: null, initBindDeferred: null, configReads: 0, bindReads: 0, failLimits: false };
            api.fanStatus = async () => ({ code: 0, data: { fans: [{ id: 0, mode: 'auto', duty: 25, duty_valid: true, enabled: true }] } });
            api.call = async (endpoint, params) => {
                if (endpoint === 'fan.config') {
                    __t3.configReads++;
                    return { code: 0, data: { id: 0, min_duty: 20, max_duty: 100, hysteresis: 3, min_interval: 2000, curve: [{ temp: 30, duty: 20 }, { temp: 70, duty: 100 }] } };
                }
                if (endpoint === 'fan.limits') {
                    __t3.writes.push({ endpoint, params: structuredClone(params) });
                    if (__t3.failLimits) return { code: 7, error: 'limits_err' };
                    return new Promise((res, rej) => { __t3.limitsDeferred = { res, rej }; });
                }
                if (endpoint === 'temp.status') return { code: 0, data: { temperature_c: 44, valid: true } };
                if (endpoint === 'automation.variables.list') return { code: 0, data: { variables: [{ name: 'cpu_temp', type: 'float', value: 44 }, { name: 'gpu_temp', type: 'float', value: 52 }] } };
                if (endpoint === 'temp.bind') {
                    if (params?.variables) { __t3.writes.push({ endpoint, params: structuredClone(params) }); return { code: 0, data: { bound_variables: params.variables } }; }
                    __t3.bindReads++;
                    if (__t3.initBindDeferred === 'arm') {
                        return new Promise(res => { __t3.initBindDeferred = res; });
                    }
                    return { code: 0, data: { bound_variables: [] } };
                }
                if (endpoint === 'temp.select') { __t3.writes.push({ endpoint, params: structuredClone(params) }); return { code: 0, data: {} }; }
                return { code: 0, data: {} };
            };
            await showFanSettingsModal(0);
        });
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        await page.locator('#fan-settings-min-duty').fill('33');
        await page.locator('#fan-settings-modal [onclick="addTempVarBinding()"]').click();
        await page.locator('#temp-var-bindings-container select').selectOption('cpu_temp');
        // Start save A, mutate draftBindings (snapshot isolation), close A and open C
        await page.evaluate(() => {
            __t3.savingA = applyFanSettings();
            fanCurveModalOwner.draftBindings[0].name = 'gpu_temp';
        });
        await page.waitForFunction(() => !!__t3.limitsDeferred);
        await page.evaluate(() => { closeFanCurveModal(); showFanSettingsModal(0); });
        assert.equal(await page.locator('#fan-settings-save-btn').isDisabled(), true);
        assert.equal(await page.evaluate(() => __t3.configReads), 1);

        // REJECT save A -> waiting modal C MUST still wake up and load fresh config!
        await page.evaluate(async () => {
            __t3.limitsDeferred.rej(new Error('network_fail'));
            await __t3.savingA;
        });
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        assert.equal(await page.evaluate(() => __t3.configReads), 2);
        await page.evaluate(() => closeFanCurveModal());

        // P2-01: fan.config ready while initial temp.bind still pending -> user saves limits (fails) -> readoutOnly MUST NOT kill initial bind load!
        await page.evaluate(() => {
            __t3.failLimits = true;
            __t3.bindReads = 0;
            __t3.initBindDeferred = 'arm';
            showFanSettingsModal(0);
        });
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        await page.waitForFunction(() => typeof __t3.initBindDeferred === 'function');
        await page.locator('#fan-settings-min-duty').fill('31');
        await page.locator('#fan-settings-save-btn').click();
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        // Now resolve original initial temp.bind -> bindingLoading MUST clear and add button MUST unlock!
        await page.evaluate(() => { __t3.initBindDeferred({ code: 0, data: { bound_variables: [{ name: 'cpu_temp', weight: 1, valid: true, value: 44 }], weighted_temp_c: 44 } }); });
        await page.locator('#fan-settings-modal [onclick="addTempVarBinding()"]:enabled').waitFor();
        assert.deepEqual(await page.evaluate(() => ({ loading: fanCurveModalOwner.bindingLoading, bindReads: __t3.bindReads })), { loading: false, bindReads: 1 });
    });
});

test('Group 4: power protection dual-version concurrency, P2-02 reset-default unlock & missing running reconcile, Nit-02 uninit notice', async () => {
    await kit.withPage('zh-CN', () => ({ code: 0, data: {} }), async ({ page }) => {
        await page.evaluate(async () => {
            await loadSystemPage();
            confirmAction = async () => true;
            window.__t4 = { statusReads: [], setWrites: [] };
            api.powerProtectionStatus = () => new Promise(resolve => { __t4.statusReads.push(resolve); });
            api.powerProtectionConfig = async () => ({ code: 0, data: { low_voltage_threshold: 12.6, recovery_voltage_threshold: 18.0, shutdown_delay_sec: 60, recovery_hold_sec: 5, fan_stop_delay_sec: 60 } });
            api.powerProtectionSet = (params) => new Promise(resolve => { __t4.setWrites.push({ params: structuredClone(params), resolve }); });
            void fetchProtectionStatus();
            showShutdownSettingsModal();
        });
        // P2-02: While initial status read is still pending, user clicks Reset Defaults returning running:true -> switch MUST unlock as ON!
        assert.equal(await page.locator('#protection-toggle').isDisabled(), true);
        await page.waitForFunction(() => __t4.statusReads.length >= 2);
        await page.locator('#shutdown-settings-modal button[onclick="resetShutdownSettings()"]').click();
        await page.waitForFunction(() => __t4.setWrites.length === 1);
        await page.evaluate(() => { __t4.setWrites[0].resolve({ code: 0, data: { initialized: true, running: true } }); });
        await page.locator('#protection-toggle:enabled').waitFor();
        assert.equal(await page.locator('#protection-toggle').getAttribute('aria-checked'), 'true');
        // Late stale read returning running:false MUST be discarded!
        await page.evaluate(() => { __t4.statusReads[0]({ code: 0, data: { initialized: true, running: false } }); __t4.statusReads[1]({ code: 0, data: { initialized: true, running: false } }); });
        assert.equal(await page.locator('#protection-toggle').getAttribute('aria-checked'), 'true');

        // Toggle OFF with response omitting boolean `running` -> MUST NOT blindly trust targetEnable; triggers reconcile GET!
        const readsBeforeToggle = await page.evaluate(() => __t4.statusReads.length);
        await page.locator('#protection-toggle').click();
        await page.waitForFunction(() => __t4.setWrites.length === 2);
        assert.equal(await page.evaluate(() => __t4.setWrites[1].params.enable), false);
        assert.equal(await page.locator('#shutdown-save-btn').isDisabled(), true);
        await page.evaluate(() => { __t4.setWrites[1].resolve({ code: 0, data: {} }); });
        await page.waitForFunction(n => __t4.statusReads.length > n, readsBeforeToggle);
        assert.equal(await page.locator('#protection-toggle').isDisabled(), true);
        await page.evaluate(() => { __t4.statusReads.at(-1)({ code: 0, data: { initialized: true, running: false } }); });
        await page.locator('#protection-toggle:enabled').waitFor();
        assert.equal(await page.locator('#protection-toggle').getAttribute('aria-checked'), 'false');

        // Nit-02: initialized:false -> switch disabled AND unavailable note displayed
        const readsBeforeUninit = await page.evaluate(() => __t4.statusReads.length);
        await page.evaluate(() => { void fetchProtectionStatus(); });
        await page.waitForFunction(n => __t4.statusReads.length > n, readsBeforeUninit);
        await page.evaluate(() => { __t4.statusReads.at(-1)({ code: 0, data: { initialized: false, running: false } }); });
        assert.equal(await page.locator('#protection-toggle').isDisabled(), true);
        const uninitNote = await page.evaluate(() => document.getElementById('protection-toggle').closest('.row').querySelector('.rl small').textContent);
        assert.match(uninitNote, /未初始化|不可用/);
    });
});

test('Group 5: Fan 0 full-boundary guard (P2-06), C-layer weight & Nit-01 (no NaN), all 4 interval bounds (99/100/60000/60001)', async () => {
    await kit.withPage('zh-CN', () => ({ code: 0, data: {} }), async ({ page }) => {
        await page.evaluate(async () => {
            window.__t5 = { writes: [], bindMethods: [], modeRejected: false };
            api.fanSet = async (id, duty) => { __t5.writes.push({ op: 'fan.set', id, duty }); return { code: 0 }; };
            api.fanStatus = async () => ({ code: 0, data: { fans: [{ id: 0, mode: 'auto', duty: 20, duty_valid: true, enabled: true }] } });
            api.call = async (endpoint, params, method) => {
                if (endpoint === 'fan.config') return { code: 0, data: { id: 0, min_duty: 20, max_duty: 100, hysteresis: 3, min_interval: 2000, curve: [{ temp: 30, duty: 20 }, { temp: 70, duty: 100 }] } };
                if (endpoint === 'temp.status') return { code: 0, data: { temperature_c: 44, valid: true } };
                if (endpoint === 'automation.variables.list') return { code: 0, data: { variables: [{ name: 'cpu_temp', type: 'float', value: 44 }, { name: 'gpu_temp', type: 'float', value: 52 }] } };
                if (endpoint === 'temp.bind') {
                    __t5.bindMethods.push({ method, hasVars: !!(params && Object.prototype.hasOwnProperty.call(params, 'variables')) });
                    if (params?.variables) { __t5.writes.push({ endpoint, params: structuredClone(params) }); return { code: 0, data: { bound_variables: params.variables } }; }
                    return { code: 0, data: { bound_variables: [] } };
                }
                if (endpoint === 'fan.limits' || endpoint === 'fan.mode' || endpoint === 'fan.curve') {
                    __t5.writes.push({ endpoint, params: structuredClone(params) });
                    return { code: 0, data: { applied: true, persisted: true, ...params } };
                }
                return { code: 0, data: {} };
            };
            await loadSystemPage();
            updateFanInfo({ fans: [{ id: 1, mode: 'manual', duty: 80, duty_valid: true }, { id: 0, mode: 'manual', duty: 33, duty_valid: true }] });
        });
        assert.equal(await page.locator('#fans-grid .fan-card').count(), 1);
        assert.equal(await page.locator('#fans-grid .fan-card').getAttribute('data-fan-id'), '0');
        // P2-06: internal writeFanMode(1) and applyFanCurve(2) also reject non-primary IDs with zero writes
        await page.evaluate(async () => {
            updateFanInfo({ fans: [{ id: 1, mode: 'manual', duty: 80, duty_valid: true }] });
            await setFanSpeed(1, 50);
            await setFanMode(1, 'auto');
            await showFanSettingsModal(1);
            await applyFanCurve(2);
            try { await writeFanMode(1, 'manual'); } catch { __t5.modeRejected = true; }
        });
        assert.equal(await page.evaluate(() => __t5.modeRejected), true);
        assert.equal(await page.locator('#fans-grid .fan-card').count(), 0);
        assert.equal(await page.evaluate(() => __t5.writes.length), 0);

        // Weight boundary + Nit-01 invalid weight must NOT show NaN
        await page.evaluate(() => { clearAllToasts(); showFanSettingsModal(0); });
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        await page.locator('#fan-settings-modal [onclick="addTempVarBinding()"]').click();
        await page.locator('#temp-var-bindings-container select').nth(0).selectOption('cpu_temp');
        await page.evaluate(() => updateTempVarWeight(0, 'abc'));
        const invalidWeightWarn = await page.evaluate(() => document.getElementById('temp-var-weight-warn')?.textContent || '');
        assert.equal(invalidWeightWarn.includes('NaN'), false);
        assert.ok(invalidWeightWarn.length > 0);
        await page.locator('#fan-settings-save-btn').click();
        const invalidWeightToast = await page.evaluate(() => document.getElementById('toast')?.textContent || '');
        assert.equal(invalidWeightToast.includes('NaN'), false);
        assert.equal(await page.evaluate(() => __t5.writes.length), 0);

        await page.locator('#fan-settings-modal [onclick="addTempVarBinding()"]').click();
        await page.locator('#temp-var-bindings-container select').nth(1).selectOption('gpu_temp');
        await page.locator('#temp-var-bindings-container input[type="number"]').nth(0).fill('0.001');
        await page.locator('#temp-var-bindings-container input[type="number"]').nth(1).fill('0.001');
        await page.locator('#fan-settings-save-btn').click();
        assert.equal(await page.evaluate(() => __t5.writes.length), 0);

        // Clean bindings and verify all 4 interval boundaries: 99 rejected, 60001 rejected, 100 accepted, 60000 accepted
        await page.locator('#temp-var-bindings-container button[onclick^="removeTempVarBinding"]').nth(1).click();
        await page.locator('#temp-var-bindings-container button[onclick^="removeTempVarBinding"]').nth(0).click();
        for (const bad of ['99', '60001']) {
            await page.locator('#fan-settings-interval').fill(bad);
            await page.locator('#fan-settings-save-btn').click();
            assert.equal(await page.evaluate(() => __t5.writes.length), 0);
        }
        await page.locator('#fan-settings-interval').fill('100');
        await page.locator('#fan-settings-save-btn').click();
        await page.waitForFunction(() => document.querySelectorAll('#fan-settings-modal').length === 0);

        await page.evaluate(() => showFanSettingsModal(0));
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        await page.locator('#fan-settings-interval').fill('60000');
        await page.locator('#fan-settings-save-btn').click();
        await page.waitForFunction(() => document.querySelectorAll('#fan-settings-modal').length === 0);
        assert.deepEqual(await page.evaluate(() => __t5.writes), [
            { endpoint: 'fan.limits', params: { id: 0, min_interval: 100 } },
            { endpoint: 'fan.limits', params: { id: 0, min_interval: 60000 } }
        ]);
        assert.equal(await page.evaluate(() => __t5.bindMethods.every(m => m.method === 'POST')), true);
    });
});

test('Group 6: CPU smoother strict parsing, P2-04 empty-cores transition, real WS disconnect callback, and memory NaN guard', async () => {
    await kit.withPage('zh-CN', () => ({ code: 0, data: {} }), async ({ page }) => {
        const res = await page.evaluate(async () => {
            await loadSystemPage();
            resetCpuSmoother();
            updateCpuInfo({ total_usage: 50, cores: [{ id: 0, usage: 40 }, { id: 1, usage: 60 }] });
            const baseAvg = document.getElementById('cpu-avg').textContent;
            // Garbage inputs: null element, boolean false, whitespace string, duplicate ID
            updateCpuInfo({ total_usage: false, cores: [null, { id: 0, usage: false }, { id: 0, usage: 99 }, { id: 1, usage: '   ' }] });
            const afterGarbage = [
                document.getElementById('cpu-avg').textContent,
                document.querySelector('[data-core-id="0"] .kv > span:last-child')?.textContent,
                document.querySelector('[data-core-id="1"] .kv > span:last-child')?.textContent
            ];
            // P2-04: 100% dual-core -> cores:[] -> Core 2 at 0% MUST NOT drag average to 82-83%!
            updateCpuInfo({ cores: [{ id: 0, usage: 100 }, { id: 1, usage: 100 }] });
            updateCpuInfo({ cores: [{ id: 0, usage: 100 }, { id: 1, usage: 100 }] });
            updateCpuInfo({ cores: [] });
            const afterEmptyDom = document.getElementById('cpu-avg').textContent;
            updateCpuInfo({ cores: [{ id: 2, usage: 0 }] });
            const afterNewCore = document.getElementById('cpu-avg').textContent;
            // Real WS disconnect callback (wired in setupWebSocket) clears internal cache while keeping DOM last frame
            updateCpuInfo({ total_usage: 65, cores: [{ id: 2, usage: 65 }] });
            const domBeforeWsClose = document.getElementById('cpu-avg').textContent;
            if (ws && typeof ws.onDisconnect === 'function') ws.onDisconnect();
            else resetCpuSmoother();
            const afterDisconnectDom = document.getElementById('cpu-avg').textContent;
            const cacheCleared = cpuSmoothState.total === null && cpuSmoothState.cores.size === 0;
            updateCpuInfo({ total_usage: 12, cores: [{ id: 2, usage: 12 }] });
            const afterReconnect = document.getElementById('cpu-avg').textContent;
            updateMemoryInfo({ internal: { total: 0, free: 0 }, psram: { total: 0, free: 0 } });
            const memTexts = [document.getElementById('heap-pct').textContent, document.getElementById('heap-text').textContent];
            return { baseAvg, afterGarbage, afterEmptyDom, afterNewCore, domBeforeWsClose, afterDisconnectDom, cacheCleared, afterReconnect, memTexts };
        });
        assert.equal(res.baseAvg, '50');
        assert.deepEqual(res.afterGarbage, ['50', '40%', '60%']);
        assert.equal(res.afterNewCore, '0');
        assert.equal(res.afterDisconnectDom, res.domBeforeWsClose);
        assert.equal(res.cacheCleared, true);
        assert.equal(res.afterReconnect, '12');
        assert.equal(res.memTexts.some(t => t.includes('NaN')), false);
    });
});

test('Group 7: Toast P2-05 multi-toast strict non-overlap (667x375 & 390x640), real automation LED mutex, dark focus, touch tip, 768px PD Power', async () => {
    await kit.withPage('en-US', () => ({ code: 0, data: {} }), async ({ page }) => {
        await page.setViewportSize({ width: 768, height: 900 });
        await page.evaluate(async () => {
            await loadSystemPage();
            updatePowerInfo({ power_chip: { valid: true, crc_valid: true, voltage_v: 28.0, current_a: 5.0, power_w: 140.0 }, voltage: { supply_v: 27.36 } });
            updateSystemInfo({ chip: { model: 'ESP32-S3' }, app: { version: '0.7.1-snow-ridge-long-version-abcdef1234', idf_version: 'v5.5.2' }, uptime_ms: 9000000 });
        });
        // 1) 768px EN PD Power full '140.0 W'
        const pwrMetrics = await page.evaluate(() => {
            const el = document.getElementById('power-watts');
            return { text: el.textContent, fits: el.scrollWidth <= el.clientWidth, lbl: el.previousElementSibling?.textContent };
        });
        assert.deepEqual(pwrMetrics, { text: '140.0 W', fits: true, lbl: 'PD Power' });

        // 2) Touch ⓘ click toggle -> check real popover opacity
        await page.locator('#sys-compile').click();
        await page.waitForTimeout(220);
        assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#sys-compile .sys-info-pop')).opacity), '1');
        await page.locator('#sys-compile').click();
        await page.waitForTimeout(220);
        assert.equal(await page.evaluate(() => document.getElementById('sys-compile').classList.contains('is-open')), false);

        // 3) Dark mode .btn.quiet:focus-visible
        await page.evaluate(() => { document.documentElement.setAttribute('data-theme', 'dark'); });
        await page.keyboard.press('Tab');
        const focusShadow = await page.evaluate(() => {
            const btn = document.querySelector('.sys-res-link');
            btn.focus({ focusVisible: true });
            return { matches: btn.matches(':focus-visible'), boxShadow: getComputedStyle(btn).boxShadow };
        });
        assert.equal(focusShadow.matches, true);
        assert.notEqual(focusShadow.boxShadow, 'none');

        // 4) LED pure-CSS mutex on homepage card AND real automation action modal (#action-led-params.led-hs-group)
        await page.evaluate(async () => {
            api.ledList = async () => ({ code: 0, data: { devices: [{ name: 'touch', description: 'WS2812×1', brightness: 128, current: { on: true, color: { r: 255, g: 0, b: 0 } } }] } });
            await refreshSystemLeds();
        });
        await page.locator('.led-device-card .sl.hue input').focus();
        await page.locator('.led-device-card .sl.sat').hover();
        await page.waitForTimeout(300);
        assert.deepEqual(await page.evaluate(() => [
            getComputedStyle(document.querySelector('.led-device-card .sl.hue'), '::before').opacity,
            getComputedStyle(document.querySelector('.led-device-card .sl.sat'), '::before').opacity
        ]), ['1', '0']);

        await page.evaluate(async () => {
            showAddActionModal();
            const ledRadio = document.querySelector('input[name="action-type"][value="led"]');
            ledRadio.checked = true;
            updateActionTypeFields();
            await loadLedDevicesForAction();
            updateActionLedTypeFields();
        });
        await page.locator('#action-led-params .sl.hue input').focus();
        await page.locator('#action-led-params .sl.sat').hover();
        await page.waitForTimeout(300);
        assert.deepEqual(await page.evaluate(() => [
            getComputedStyle(document.querySelector('#action-led-params .sl.hue'), '::before').opacity,
            getComputedStyle(document.querySelector('#action-led-params .sl.sat'), '::before').opacity
        ]), ['1', '0']);
        await page.evaluate(() => document.getElementById('action-modal')?.remove());

        // 5) Reduced-motion firmware version scroll + ResizeObserver incremental cleanup
        await page.emulateMedia({ reducedMotion: 'reduce' });
        assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('sys-version-wrap')).overflowX), 'auto');
        await page.emulateMedia({ reducedMotion: 'no-preference' });

        const roMetrics = await page.evaluate(() => {
            updateFanInfo({ fans: [{ id: 0, duty: 40, duty_valid: true, enabled: true, mode: 'auto', rpm: 1800, temp: 44.0, temp_valid: true }], temp: { effective: 44.0, valid: true } });
            const firstPlot = document.querySelector('#fans-grid .fan-plot');
            const firstSize = observedFanPlots.size;
            const container = document.getElementById('fans-grid');
            firstPlot.outerHTML = '<div class="fan-plot"><svg viewBox="0 0 100 50"></svg></div>';
            ensureFanPlotResizeObserver(container);
            const secondPlot = document.querySelector('#fans-grid .fan-plot');
            const afterSwap = { firstSize, secondSize: observedFanPlots.size, hasOld: observedFanPlots.has(firstPlot), hasNew: observedFanPlots.has(secondPlot) };
            disposeFanPanel();
            return { ...afterSwap, afterDispose: observedFanPlots.size };
        });
        assert.deepEqual(roMetrics, { firstSize: 1, secondSize: 1, hasOld: false, hasNew: true, afterDispose: 0 });

        // 6) P2-05: Strict non-overlap (prev.bottom <= next.top) + footer button hit-test in 1280x720, 667x375, and 390x640 with 3 long toasts!
        await page.evaluate(async () => {
            api.call = async (ep) => ep === 'fan.config'
                ? { code: 0, data: { id: 0, min_duty: 20, max_duty: 100, hysteresis: 3, min_interval: 2000, curve: [{ temp: 30, duty: 20 }, { temp: 70, duty: 100 }] } }
                : { code: 0, data: {} };
            await showFanSettingsModal(0);
            clearAllToasts();
            const longText = 'Failed to save fan settings because the device rejected the configuration payload on line '.repeat(2);
            showFailureToast(longText + '1', 'Detail line\n'.repeat(20), { id: 'e1' });
            showFailureToast(longText + '2', 'Detail line\n'.repeat(20), { id: 'e2' });
            showFailureToast(longText + '3', 'Detail line\n'.repeat(20), { id: 'e3' });
            setToastInside(true);
        });

        for (const vp of [{ width: 1280, height: 720 }, { width: 667, height: 375 }, { width: 390, height: 640 }]) {
            await page.setViewportSize(vp);
            await page.evaluate(() => layoutToastStack());
            await page.waitForTimeout(350);
            const check = await page.evaluate(() => {
                const sf = document.querySelector('#fan-settings-modal .sf').getBoundingClientRect();
                const exportBtn = document.getElementById('fan-export-btn').getBoundingClientRect();
                const saveBtn = document.getElementById('fan-settings-save-btn').getBoundingClientRect();
                const visible = Array.from(document.querySelectorAll('#toast-stack .toast'))
                    .filter(el => !el.inert && parseFloat(getComputedStyle(el).opacity) > 0.1)
                    .map(el => el.getBoundingClientRect())
                    .sort((a, b) => a.top - b.top);
                let noOverlap = true;
                for (let i = 1; i < visible.length; i++) {
                    if (visible[i - 1].bottom > visible[i].top + 0.5) noOverlap = false;
                }
                const allAboveSf = visible.every(r => r.bottom <= sf.top + 0.5);
                const hitExport = document.elementFromPoint(exportBtn.left + exportBtn.width / 2, exportBtn.top + exportBtn.height / 2);
                const hitSave = document.elementFromPoint(saveBtn.left + saveBtn.width / 2, saveBtn.top + saveBtn.height / 2);
                return {
                    atLeastOneVisible: visible.length >= 1,
                    noOverlap,
                    allAboveSf,
                    exportClickable: !!hitExport && (hitExport.id === 'fan-export-btn' || !!hitExport.closest('#fan-export-btn')),
                    saveClickable: !!hitSave && (hitSave.id === 'fan-settings-save-btn' || !!hitSave.closest('#fan-settings-save-btn'))
                };
            });
            assert.deepEqual(check, { atLeastOneVisible: true, noOverlap: true, allAboveSf: true, exportClickable: true, saveClickable: true }, `Failed at ${vp.width}x${vp.height}`);
        }

        // Expand oldest toast in 1280x720 -> higher-z-index front toasts become inert so close button works cleanly
        await page.setViewportSize({ width: 1280, height: 720 });
        await page.evaluate(() => layoutToastStack());
        await page.waitForTimeout(300);
        await page.locator('#toast-stack .toast').nth(0).locator('.toast-more').click();
        const hiddenInert = await page.evaluate(() => {
            const front = document.querySelectorAll('#toast-stack .toast')[2];
            return { inert: front.inert, pe: front.style.pointerEvents };
        });
        assert.deepEqual(hiddenInert, { inert: true, pe: 'none' });
        await page.locator('#toast-stack .toast').nth(0).locator('.toast-close').click();
        await page.waitForTimeout(300);
        assert.deepEqual(await page.evaluate(() => ({
            domCount: document.querySelectorAll('#toast-stack .toast').length,
            activeCount: toastItems.length
        })), { domCount: 2, activeCount: 2 });
    });
});
