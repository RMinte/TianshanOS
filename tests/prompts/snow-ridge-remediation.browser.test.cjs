const { test } = require('node:test');
const assert = require('node:assert/strict');
const kit = require('./pagekit.cjs');
kit.install();

test('Group 1: fan settings truth table, field-level limits, no cancelled-draft leak, no empty-row unbind', async () => {
    await kit.withPage('zh-CN', () => ({ code: 0, data: {} }), async ({ page }) => {
        await page.evaluate(async () => {
            window.__t1 = { writes: [], bindQueryFails: false, fanConfigFails: false, bound: [{ name: 'cpu_temp', weight: 1 }] };
            api.fanStatus = async () => ({ code: 0, data: { fans: [{ id: 0, mode: 'auto', duty: 25, duty_valid: true, enabled: true }] } });
            api.call = async (endpoint, params, method) => {
                if (endpoint === 'fan.config') {
                    if (__t1.fanConfigFails) return { code: 9, error: 'read_failed' };
                    return { code: 0, data: { id: 0, min_duty: 20, max_duty: 90, hysteresis: 4, min_interval: 3000, curve: [{ temp: 30, duty: 20 }, { temp: 70, duty: 90 }] } };
                }
                if (endpoint === 'fan.limits') {
                    __t1.writes.push({ endpoint, params: structuredClone(params) });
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
            await showFanSettingsModal(0);
        });
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        // 1) No-op save sends ZERO writes and closes modal
        await page.locator('#fan-settings-save-btn').click();
        await page.waitForFunction(() => document.querySelectorAll('#fan-settings-modal').length === 0);
        assert.equal(await page.evaluate(() => __t1.writes.length), 0);

        // 2) Edit & revert to original -> ZERO writes; cancelled gpu_temp does NOT leak into next failed read
        await page.evaluate(() => showFanSettingsModal(0));
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        await page.locator('#fan-settings-min-duty').fill('35');
        await page.locator('#fan-settings-min-duty').fill('20');
        await page.locator('#temp-var-bindings-container select').selectOption('gpu_temp');
        await page.locator('#fan-settings-modal .btn.lg[onclick="closeFanCurveModal()"]').click();

        await page.evaluate(() => { __t1.bindQueryFails = true; showFanSettingsModal(0); });
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        await page.waitForFunction(() => document.getElementById('temp-source-hint')?.innerText.length > 0);
        // Should still show confirmed cpu_temp, NOT cancelled gpu_temp
        assert.equal(await page.locator('#temp-var-bindings-container select').inputValue(), 'cpu_temp');
        // Clicking Save without editing must NOT write stale/unconfirmed draft
        await page.locator('#fan-settings-save-btn').click();
        await page.waitForFunction(() => document.querySelectorAll('#fan-settings-modal').length === 0);
        assert.equal(await page.evaluate(() => __t1.writes.length), 0);

        // 3) Selecting empty option on existing row must NEVER silently filter to unbind []
        await page.evaluate(() => { __t1.bindQueryFails = false; showFanSettingsModal(0); });
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        await page.locator('#temp-var-bindings-container select').selectOption('');
        await page.locator('#fan-settings-save-btn').click();
        assert.equal(await page.locator('#fan-settings-modal').count(), 1);
        assert.equal(await page.evaluate(() => __t1.writes.length), 0);
        await page.evaluate(() => closeFanCurveModal());

        // 4) fan.config read failure: editing ONLY min_duty sends ONLY min_duty (does not overwrite max_duty/hysteresis/interval)
        await page.evaluate(() => { __t1.fanConfigFails = true; showFanSettingsModal(0); });
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        await page.locator('#fan-settings-min-duty').fill('40');
        await page.locator('#fan-settings-save-btn').click();
        await page.waitForFunction(() => document.querySelectorAll('#fan-settings-modal').length === 0);
        assert.deepEqual(await page.evaluate(() => __t1.writes), [{ endpoint: 'fan.limits', params: { id: 0, min_duty: 40 } }]);

        // 5) fan.config read failure: editing ONLY binding skips fan.limits completely
        await page.evaluate(() => { __t1.writes = []; showFanSettingsModal(0); });
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        await page.locator('#temp-var-bindings-container select').selectOption('gpu_temp');
        await page.locator('#fan-settings-save-btn').click();
        await page.waitForFunction(() => document.querySelectorAll('#fan-settings-modal').length === 0);
        assert.deepEqual(await page.evaluate(() => __t1.writes.map(w => w.endpoint)), ['temp.bind', 'temp.select']);

        // 6) Both reads fail + no edits -> zero writes & modal remains open with warning
        await page.evaluate(() => { __t1.writes = []; __t1.bindQueryFails = true; showFanSettingsModal(0); });
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        await page.locator('#fan-settings-save-btn').click();
        assert.equal(await page.evaluate(() => __t1.writes.length), 0);
        assert.equal(await page.locator('#fan-settings-modal').count(), 1);
    });
});

test('Group 2: step-by-step partial success preserves user draft, retries remaining step, and revokes stale pending flags', async () => {
    await kit.withPage('en-US', () => ({ code: 0, data: {} }), async ({ page }) => {
        await page.evaluate(async () => {
            window.__t2 = { writes: [], failBindOnce: true, failSelectOnce: true, bound: [{ name: 'cpu_temp', weight: 1 }] };
            api.fanStatus = async () => ({ code: 0, data: { fans: [{ id: 0, mode: 'auto', duty: 25, duty_valid: true, enabled: true }] } });
            api.call = async (endpoint, params) => {
                if (endpoint === 'fan.config') return { code: 0, data: { id: 0, min_duty: 20, max_duty: 100, hysteresis: 3, min_interval: 2000, curve: [{ temp: 30, duty: 20 }, { temp: 70, duty: 100 }] } };
                if (endpoint === 'fan.limits') { __t2.writes.push({ endpoint, params: structuredClone(params) }); return { code: 0, data: { applied: true, persisted: true, ...params } }; }
                if (endpoint === 'temp.status') return { code: 0, data: { temperature_c: 45, valid: true } };
                if (endpoint === 'automation.variables.list') return { code: 0, data: { variables: [{ name: 'cpu_temp', type: 'float', value: 45 }, { name: 'gpu_temp', type: 'float', value: 55 }] } };
                if (endpoint === 'temp.bind') {
                    if (params && Object.prototype.hasOwnProperty.call(params, 'variables')) {
                        __t2.writes.push({ endpoint, params: structuredClone(params) });
                        if (__t2.failBindOnce) { __t2.failBindOnce = false; return { code: 9, error: 'bind_failed' }; }
                        __t2.bound = structuredClone(params.variables);
                        return { code: 0, data: { bound_variables: __t2.bound } };
                    }
                    return { code: 0, data: { bound_variables: __t2.bound.map(b => ({ ...b, valid: true, value: 45 })), weighted_temp_c: 45 } };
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
        // Attempt 1: limits succeeds, bind fails -> draft gpu_temp MUST remain in select!
        await page.locator('#fan-settings-save-btn').click();
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        assert.equal(await page.locator('#temp-var-bindings-container select').inputValue(), 'gpu_temp');
        assert.deepEqual(await page.evaluate(() => __t2.writes.map(w => w.endpoint)), ['fan.limits', 'temp.bind']);

        // Attempt 2: retry submits ONLY temp.bind + temp.select (select fails, bind succeeds)
        await page.evaluate(() => { __t2.writes = []; });
        await page.locator('#fan-settings-save-btn').click();
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        assert.deepEqual(await page.evaluate(() => __t2.writes.map(w => w.endpoint)), ['temp.bind', 'temp.select']);

        // Now user deletes all rows to unbind -> MUST revoke pendingSelect and NOT call temp.select!
        await page.evaluate(() => { __t2.writes = []; });
        await page.locator('#temp-var-bindings-container button[onclick^="removeTempVarBinding"]').click();
        await page.locator('#fan-settings-save-btn').click();
        await page.waitForFunction(() => document.querySelectorAll('#fan-settings-modal').length === 0);
        assert.deepEqual(await page.evaluate(() => __t2.writes), [{ endpoint: 'temp.bind', params: { variables: [] } }]);
    });
});

test('Group 3: cross-modal write gate failure wakeup and frozen snapshot isolation', async () => {
    await kit.withPage('zh-CN', () => ({ code: 0, data: {} }), async ({ page }) => {
        await page.evaluate(async () => {
            window.__t3 = { writes: [], limitsDeferred: null, configReads: 0 };
            api.fanStatus = async () => ({ code: 0, data: { fans: [{ id: 0, mode: 'auto', duty: 25, duty_valid: true, enabled: true }] } });
            api.call = async (endpoint, params) => {
                if (endpoint === 'fan.config') {
                    __t3.configReads++;
                    return { code: 0, data: { id: 0, min_duty: 20, max_duty: 100, hysteresis: 3, min_interval: 2000, curve: [{ temp: 30, duty: 20 }, { temp: 70, duty: 100 }] } };
                }
                if (endpoint === 'fan.limits') {
                    __t3.writes.push({ endpoint, params: structuredClone(params) });
                    return new Promise((res, rej) => { __t3.limitsDeferred = { res, rej }; });
                }
                if (endpoint === 'temp.status') return { code: 0, data: { temperature_c: 44, valid: true } };
                if (endpoint === 'automation.variables.list') return { code: 0, data: { variables: [{ name: 'cpu_temp', type: 'float', value: 44 }, { name: 'gpu_temp', type: 'float', value: 52 }] } };
                if (endpoint === 'temp.bind') {
                    if (params?.variables) { __t3.writes.push({ endpoint, params: structuredClone(params) }); return { code: 0, data: { bound_variables: params.variables } }; }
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
        // Start save A, then mutate internal draftBindings (snapshot isolation test!)
        await page.evaluate(() => {
            __t3.savingA = applyFanSettings();
            fanCurveModalOwner.draftBindings[0].name = 'gpu_temp';
        });
        await page.waitForFunction(() => !!__t3.limitsDeferred);
        // Close A, open B, close B, open C -> C must wait until A finishes and then reload fresh config
        await page.evaluate(() => {
            closeFanCurveModal();
            showFanSettingsModal(0);
            closeFanCurveModal();
            showFanSettingsModal(0);
        });
        assert.equal(await page.locator('#fan-settings-save-btn').isDisabled(), true);
        const readsWhileWaiting = await page.evaluate(() => __t3.configReads);
        assert.equal(readsWhileWaiting, 1);
        // Resolve A: must submit frozen cpu_temp snapshot (NOT mutated gpu_temp), then wake C to read fresh config
        await page.evaluate(async () => {
            __t3.limitsDeferred.res({ code: 0, data: { applied: true, persisted: true, min_duty: 33 } });
            await __t3.savingA;
        });
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        assert.equal(await page.evaluate(() => __t3.configReads), 2);
        assert.deepEqual(await page.evaluate(() => __t3.writes), [
            { endpoint: 'fan.limits', params: { id: 0, min_duty: 33 } },
            { endpoint: 'temp.bind', params: { variables: [{ name: 'cpu_temp', weight: 1 }] } },
            { endpoint: 'temp.select', params: { source: 'variable' } }
        ]);
    });
});

test('Group 4: power protection dual-version concurrency, uninitialized state, and write-gate mutex', async () => {
    await kit.withPage('zh-CN', () => ({ code: 0, data: {} }), async ({ page }) => {
        await page.evaluate(async () => {
            await loadSystemPage();
            window.__t4 = { statusReads: [], setWrites: [], running: true, initialized: true };
            api.powerProtectionStatus = () => new Promise(resolve => { __t4.statusReads.push(resolve); });
            api.powerProtectionConfig = async () => ({ code: 0, data: { low_voltage_threshold: 12.6, recovery_voltage_threshold: 18.0, shutdown_delay_sec: 60, recovery_hold_sec: 5, fan_stop_delay_sec: 60 } });
            api.powerProtectionSet = (params) => new Promise(resolve => { __t4.setWrites.push({ params: structuredClone(params), resolve }); });
            // Simulate a stale read that started BEFORE modal open / toggle write
            void fetchProtectionStatus();
            showShutdownSettingsModal();
        });
        // While status read is pending, switch MUST be disabled (prevents inverted toggle!)
        assert.equal(await page.locator('#protection-toggle').isDisabled(), true);
        await page.waitForFunction(() => __t4.statusReads.length >= 1);
        // Resolve initial read as running=true -> switch unlocks as ON
        await page.evaluate(() => { __t4.statusReads.at(-1)({ code: 0, data: { initialized: true, running: true } }); });
        await page.locator('#protection-toggle:enabled').waitFor();
        assert.equal(await page.locator('#protection-toggle').getAttribute('aria-checked'), 'true');

        // Start turning OFF; while writing, save button & switch MUST be disabled; background read skipped
        await page.locator('#protection-toggle').click();
        await page.waitForFunction(() => __t4.setWrites.length === 1);
        assert.equal(await page.evaluate(() => __t4.setWrites[0].params.enable), false);
        assert.equal(await page.locator('#protection-toggle').isDisabled(), true);
        assert.equal(await page.locator('#shutdown-save-btn').isDisabled(), true);
        const beforeBg = await page.evaluate(() => __t4.statusReads.length);
        await page.evaluate(() => fetchProtectionStatus());
        assert.equal(await page.evaluate(() => __t4.statusReads.length), beforeBg);

        // Finish write as OFF, then resolve an older stale status read (running=true) -> MUST be discarded!
        await page.evaluate(() => { __t4.setWrites[0].resolve({ code: 0, data: { initialized: true, running: false } }); });
        await page.locator('#protection-toggle:enabled').waitFor();
        assert.equal(await page.locator('#protection-toggle').getAttribute('aria-checked'), 'false');
        await page.evaluate(() => { __t4.statusReads[0]({ code: 0, data: { initialized: true, running: true } }); });
        assert.equal(await page.locator('#protection-toggle').getAttribute('aria-checked'), 'false');

        // initialized:false -> switch MUST remain disabled
        await page.evaluate(() => { void fetchProtectionStatus(); });
        await page.waitForFunction(n => __t4.statusReads.length > n, beforeBg);
        await page.evaluate(() => { __t4.statusReads.at(-1)({ code: 0, data: { initialized: false, running: false } }); });
        assert.equal(await page.locator('#protection-toggle').isDisabled(), true);
    });
});

test('Group 5: single-fan ingestion normalization, C-layer weight & 100-60000ms interval validation', async () => {
    await kit.withPage('zh-CN', () => ({ code: 0, data: {} }), async ({ page }) => {
        await page.evaluate(async () => {
            window.__t5 = { writes: [], bindMethods: [] };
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
                if (endpoint === 'fan.limits') { __t5.writes.push({ endpoint, params: structuredClone(params) }); return { code: 0, data: { applied: true, persisted: true, ...params } }; }
                return { code: 0, data: {} };
            };
            await loadSystemPage();
            // [1, 0] -> only Fan 0 renders
            updateFanInfo({ fans: [{ id: 1, mode: 'manual', duty: 80, duty_valid: true }, { id: 0, mode: 'manual', duty: 33, duty_valid: true }] });
        });
        assert.equal(await page.locator('#fans-grid .fan-card').count(), 1);
        assert.equal(await page.locator('#fans-grid .fan-card').getAttribute('data-fan-id'), '0');
        // [1] only -> no fan card, non-zero runtime writes rejected
        await page.evaluate(async () => {
            updateFanInfo({ fans: [{ id: 1, mode: 'manual', duty: 80, duty_valid: true }] });
            await setFanSpeed(1, 50);
            await setFanMode(1, 'auto');
            await showFanSettingsModal(1);
        });
        assert.equal(await page.locator('#fans-grid .fan-card').count(), 0);
        assert.equal(await page.locator('#fan-settings-modal').count(), 0);
        assert.equal(await page.evaluate(() => __t5.writes.length), 0);

        // Weight boundary: two 0.001 (sum 0.002, max <= 0.001) MUST be rejected before network!
        await page.evaluate(() => showFanSettingsModal(0));
        await page.locator('#fan-settings-save-btn:enabled').waitFor();
        await page.locator('#fan-settings-modal [onclick="addTempVarBinding()"]').click();
        await page.locator('#fan-settings-modal [onclick="addTempVarBinding()"]').click();
        await page.locator('#temp-var-bindings-container select').nth(0).selectOption('cpu_temp');
        await page.locator('#temp-var-bindings-container select').nth(1).selectOption('gpu_temp');
        await page.locator('#temp-var-bindings-container input[type="number"]').nth(0).fill('0.001');
        await page.locator('#temp-var-bindings-container input[type="number"]').nth(1).fill('0.001');
        await page.locator('#fan-settings-save-btn').click();
        assert.equal(await page.evaluate(() => __t5.writes.length), 0);

        // Clean bindings and test 100ms & 60000ms valid bounds + 99/60001 rejected
        await page.locator('#temp-var-bindings-container button[onclick^="removeTempVarBinding"]').nth(1).click();
        await page.locator('#temp-var-bindings-container button[onclick^="removeTempVarBinding"]').nth(0).click();
        await page.locator('#fan-settings-interval').fill('99');
        await page.locator('#fan-settings-save-btn').click();
        assert.equal(await page.evaluate(() => __t5.writes.length), 0);
        await page.locator('#fan-settings-interval').fill('60000');
        await page.locator('#fan-settings-save-btn').click();
        await page.waitForFunction(() => document.querySelectorAll('#fan-settings-modal').length === 0);
        assert.deepEqual(await page.evaluate(() => __t5.writes), [{ endpoint: 'fan.limits', params: { id: 0, min_interval: 60000 } }]);
        assert.equal(await page.evaluate(() => __t5.bindMethods.every(m => m.method === 'POST')), true);
    });
});

test('Group 6: strict CPU smoother parsing, per-channel cold-start, WS disconnect last-frame preservation, and memory NaN guard', async () => {
    await kit.withPage('zh-CN', () => ({ code: 0, data: {} }), async ({ page }) => {
        const res = await page.evaluate(async () => {
            await loadSystemPage();
            resetCpuSmoother();
            // Valid baseline
            updateCpuInfo({ total_usage: 50, cores: [{ id: 0, usage: 40 }, { id: 1, usage: 60 }] });
            const baseAvg = document.getElementById('cpu-avg').textContent;
            // Garbage inputs: null element, boolean false, whitespace string, array, duplicate ID -> must NOT throw or inject fake 0%
            updateCpuInfo({ total_usage: false, cores: [null, { id: 0, usage: false }, { id: 0, usage: 99 }, { id: 1, usage: '   ' }] });
            const afterGarbage = [
                document.getElementById('cpu-avg').textContent,
                document.querySelector('[data-core-id="0"] .kv > span:last-child')?.textContent,
                document.querySelector('[data-core-id="1"] .kv > span:last-child')?.textContent
            ];
            // Core set change resets total channel immediately (no 50% drag on new 10% single-core)
            updateCpuInfo({ cores: [{ id: 0, usage: 10 }] });
            const afterCoreChange = document.getElementById('cpu-avg').textContent;
            // WS disconnect clears internal smoother while preserving DOM last frame
            resetCpuSmoother();
            const afterDisconnectDom = document.getElementById('cpu-avg').textContent;
            const cacheCleared = cpuSmoothState.total === null && cpuSmoothState.cores.size === 0;
            // Reconnect first frame snaps cleanly to 72
            updateCpuInfo({ total_usage: 72, cores: [{ id: 0, usage: 72 }] });
            const afterReconnect = document.getElementById('cpu-avg').textContent;
            // Memory zero-total guard -> never NaN%
            updateMemoryInfo({ internal: { total: 0, free: 0 }, psram: { total: 0, free: 0 } });
            const memTexts = [document.getElementById('heap-pct').textContent, document.getElementById('heap-text').textContent];
            return { baseAvg, afterGarbage, afterCoreChange, afterDisconnectDom, cacheCleared, afterReconnect, memTexts };
        });
        assert.equal(res.baseAvg, '50');
        assert.deepEqual(res.afterGarbage, ['50', '40%', '60%']);
        assert.equal(res.afterCoreChange, '10');
        assert.equal(res.afterDisconnectDom, '10');
        assert.equal(res.cacheCleared, true);
        assert.equal(res.afterReconnect, '72');
        assert.equal(res.memTexts.some(t => t.includes('NaN')), false);
    });
});

test('Group 7: Toast top-avoidance & inert hiding, LED pure-CSS mutex (home + automation), dark focus ring, touch tip & 768px PD Power', async () => {
    await kit.withPage('en-US', () => ({ code: 0, data: {} }), async ({ page }) => {
        await page.setViewportSize({ width: 768, height: 900 });
        await page.evaluate(async () => {
            await loadSystemPage();
            updatePowerInfo({ power_chip: { valid: true, crc_valid: true, voltage_v: 28.0, current_a: 5.0, power_w: 140.0 }, voltage: { supply_v: 27.36 } });
            updateSystemInfo({ chip: { model: 'ESP32-S3' }, app: { version: '0.7.1-snow-ridge-long-version-abcdef1234', idf_version: 'v5.5.2' }, uptime_ms: 9000000 });
        });
        // 1) 768px EN PD Power must display full '140.0 W' without truncation
        const pwrMetrics = await page.evaluate(() => {
            const el = document.getElementById('power-watts');
            return { text: el.textContent, fits: el.scrollWidth <= el.clientWidth, lbl: el.previousElementSibling?.textContent };
        });
        assert.equal(pwrMetrics.lbl, 'PD Power');
        assert.equal(pwrMetrics.text, '140.0 W');
        assert.equal(pwrMetrics.fits, true);

        // 2) Touch ⓘ toggle open/close & outside click
        await page.locator('#sys-compile').click();
        assert.equal(await page.locator('#sys-compile').evaluate(e => e.classList.contains('is-open')), true);
        await page.locator('#sys-compile').click();
        assert.equal(await page.locator('#sys-compile').evaluate(e => e.classList.contains('is-open')), false);

        // 3) Dark mode .btn.quiet:focus-visible has visible focus ring (triggered by real keyboard navigation)
        await page.evaluate(() => { document.documentElement.setAttribute('data-theme', 'dark'); });
        await page.keyboard.press('Tab');
        const focusShadow = await page.evaluate(() => {
            const btn = document.querySelector('.sys-res-link');
            btn.focus({ focusVisible: true });
            return { matches: btn.matches(':focus-visible'), boxShadow: getComputedStyle(btn).boxShadow };
        });
        assert.equal(focusShadow.matches, true);
        assert.notEqual(focusShadow.boxShadow, 'none');

        // 4) LED pure-CSS mutex in both homepage card & automation fill container
        await page.evaluate(async () => {
            api.ledList = async () => ({ code: 0, data: { devices: [{ name: 'touch', description: 'WS2812×1', brightness: 128, current: { on: true, color: { r: 255, g: 0, b: 0 } } }] } });
            await refreshSystemLeds();
        });
        const hueInput = page.locator('.led-device-card .sl.hue input');
        await hueInput.focus();
        await page.locator('.led-device-card .sl.sat').hover();
        await page.waitForTimeout(300);
        const ledOpacities = await page.evaluate(() => [
            getComputedStyle(document.querySelector('.led-device-card .sl.hue'), '::before').opacity,
            getComputedStyle(document.querySelector('.led-device-card .sl.sat'), '::before').opacity
        ]);
        assert.deepEqual(ledOpacities, ['1', '0']);

        // Automation container (without .led-device-card) also shares .led-hs-group mutex
        await page.evaluate(() => {
            const box = document.createElement('div');
            box.id = 'test-auto-led-box';
            box.className = 'led-hs-group';
            const hs = ledHsControls('auto-test', 'touch', '#3399ff', 180);
            box.innerHTML = `<div class="led-row">${hs.hue}</div><div class="led-row">${hs.sat}</div>`;
            document.body.appendChild(box);
        });
        await page.locator('#test-auto-led-box .sl.hue input').focus();
        await page.locator('#test-auto-led-box .sl.sat').hover();
        await page.waitForTimeout(300);
        const autoLedOpacities = await page.evaluate(() => {
            const res = [
                getComputedStyle(document.querySelector('#test-auto-led-box .sl.hue'), '::before').opacity,
                getComputedStyle(document.querySelector('#test-auto-led-box .sl.sat'), '::before').opacity
            ];
            document.getElementById('test-auto-led-box')?.remove();
            return res;
        });
        assert.deepEqual(autoLedOpacities, ['1', '0']);

        // Reduced-motion firmware version scroll fallback & ResizeObserver incremental cleanup
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const reducedOverflow = await page.evaluate(() => getComputedStyle(document.getElementById('sys-version-wrap')).overflowX);
        assert.equal(reducedOverflow, 'auto');
        await page.emulateMedia({ reducedMotion: 'no-preference' });

        const roMetrics = await page.evaluate(() => {
            updateFanInfo({ fans: [{ id: 0, duty: 40, duty_valid: true, enabled: true, mode: 'auto', rpm: 1800, temp: 44.0, temp_valid: true }], temp: { effective: 44.0, valid: true } });
            const firstPlot = document.querySelector('#fans-grid .fan-plot');
            const firstSize = observedFanPlots.size;
            const container = document.getElementById('fans-grid');
            firstPlot.outerHTML = '<div class="fan-plot"><svg viewBox="0 0 100 50"></svg></div>';
            ensureFanPlotResizeObserver(container);
            const secondPlot = document.querySelector('#fans-grid .fan-plot');
            const afterSwap = {
                firstSize,
                secondSize: observedFanPlots.size,
                hasOld: observedFanPlots.has(firstPlot),
                hasNew: observedFanPlots.has(secondPlot)
            };
            disposeFanPanel();
            return { ...afterSwap, afterDispose: observedFanPlots.size };
        });
        assert.deepEqual(roMetrics, { firstSize: 1, secondSize: 1, hasOld: false, hasNew: true, afterDispose: 0 });

        // 5) Toast top-avoidance when modal open: two toasts do NOT overlap, rich toast respects --toast-top-available, hidden toast is inert
        await page.setViewportSize({ width: 1280, height: 720 });
        await page.evaluate(async () => {
            api.call = async (ep) => ep === 'fan.config'
                ? { code: 0, data: { id: 0, min_duty: 20, max_duty: 100, hysteresis: 3, min_interval: 2000, curve: [{ temp: 30, duty: 20 }, { temp: 70, duty: 100 }] } }
                : { code: 0, data: {} };
            await showFanSettingsModal(0);
            clearAllToasts();
            showFailureToast('First long error message for testing top placement', 'Detail line 1\n'.repeat(25), { id: 'e1' });
            showFailureToast('Second error message', 'Second detail', { id: 'e2' });
            setToastInside(true);
            layoutToastStack();
        });
        await page.waitForTimeout(350);
        const toastGeom = await page.evaluate(() => {
            const stack = document.getElementById('toast-stack');
            const toasts = Array.from(stack.querySelectorAll('.toast'));
            const r0 = toasts[0].getBoundingClientRect();
            const r1 = toasts[1].getBoundingClientRect();
            const sf = document.querySelector('#fan-settings-modal .sf').getBoundingClientRect();
            const exportBtn = document.getElementById('fan-export-btn').getBoundingClientRect();
            const hit = document.elementFromPoint(exportBtn.left + exportBtn.width / 2, exportBtn.top + exportBtn.height / 2);
            return {
                isTop: stack.classList.contains('is-top'),
                separated: Math.abs(r1.top - r0.top) > 20,
                clearsSf: r0.bottom < sf.top && r1.bottom < sf.top,
                exportClickable: !!hit && (hit.id === 'fan-export-btn' || !!hit.closest('#fan-export-btn'))
            };
        });
        assert.deepEqual(toastGeom, { isTop: true, separated: true, clearsSf: true, exportClickable: true });

        // Expand e1 (DOM nth(0), toastItems[1] — older toast behind higher-z-index e2) -> e2 becomes inert & non-blocking so e1's close button is clickable
        await page.locator('#toast-stack .toast').nth(0).locator('.toast-more').click();
        const hiddenInert = await page.evaluate(() => {
            const front = document.querySelectorAll('#toast-stack .toast')[1];
            return { inert: front.inert, pe: front.style.pointerEvents };
        });
        assert.deepEqual(hiddenInert, { inert: true, pe: 'none' });
        await page.locator('#toast-stack .toast').nth(0).locator('.toast-close').click();
        await page.waitForTimeout(300);
        const afterClose = await page.evaluate(() => ({
            domCount: document.querySelectorAll('#toast-stack .toast').length,
            activeCount: toastItems.length
        }));
        assert.deepEqual(afterClose, { domCount: 1, activeCount: 1 });
    });
});
