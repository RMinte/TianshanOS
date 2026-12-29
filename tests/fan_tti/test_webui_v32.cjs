'use strict';
const assert = require('node:assert/strict');
const replay = require('../prompts/fan-replay.cjs');

(async () => {
  for (const lang of ['zh-CN', 'en-US']) {
    const h=await replay(lang);

    const isZh = lang === 'zh-CN';
    assert.equal(h.run("t('fanPage.tempSourceLabel')"), isZh ? '温控源' : 'Temp Source');
    assert(h.run("t('fanPage.ttiBarUnlicensed')").includes(isZh ? 'TTI 智能温控' : 'TTI Smart Cooling'));
    const smartHelp = h.run("t('fanPage.smartHelpBody')");
    const ttiHelp = h.run("t('fanPage.ttiHelpBody')");
    assert(smartHelp.includes(isZh ? '实时学习整机散热响应' : 'learns how the system responds to cooling'));
    for (const term of ['vLLM', 'SGLang', isZh ? '整机热容模型' : 'thermal mass']) assert(ttiHelp.includes(term));
    const sampleHorizon = [
      [5, 46.2, 40],
      [20, 48.0, 55],
      [90, 50.5, 70],
      [180, 47.0, 45],
    ];

    // ---- A5: Selected mode, TTI target arrow (strict tti_target_duty), legacy fallback ----
    h.ctx.fixture = {
      temperature: 45.0,
      temp_valid: true,
      fans: [{
        id: 0, mode: 'auto', enabled: true, duty: 30, duty_valid: true, fault: false,
        target_duty: 15, predicted_temperature: 46.0,
        tti_capable: true, tti_enabled: true, tti_state: 'active',
        tti_target_duty: 70, tti_horizon: sampleHorizon, horizon_age_s: 2,
      }],
    };
    h.run('updateFanInfo(fixture)');
    let html = h.el('fans-grid').innerHTML;
    assert(html.includes('data-ui-mode="tti"'), 'A5: tti selected');
    assert(html.includes('fan-speed-num">30</span>'), 'A5: big numeral 30');
    assert(html.includes('→ 70%'), 'A5: TTI arrow uses tti_target_duty 70%');
    assert(!html.includes('→ 15%'), 'A5: TTI arrow never uses Smart target_duty');
    assert(!html.includes('Tianshan Thermal Intelligence'), 'A5: full name belongs to mode details');
    assert(html.includes('tti-dot active'), 'A5: green dot active');
    assert(html.includes(isZh ? 'TTI 协同中，已同步推理引擎数据' : 'TTI active · Synced with the inference engine'), 'A5: finalized green status copy');
    assert(html.includes('data-chart-kind="tti"'), 'A5: fresh TTI dual-layer chart');
    assert(html.includes('fan-tti-step-area'), 'A5: TTI step layer present');

    // A5b: Missing/null tti_target_duty MUST hide arrow even if target_duty/active_target_pp exist
    h.ctx.fixture = {
      temperature: 45.0,
      temp_valid: true,
      fans: [{
        id: 0, mode: 'auto', enabled: true, duty: 30, duty_valid: true, fault: false,
        target_duty: 55, active_target_pp: 80,
        tti_capable: true, tti_enabled: true, tti_state: 'active',
        tti_target_duty: null, tti_horizon: sampleHorizon, horizon_age_s: 2,
      }],
    };
    h.run('updateFanInfo(fixture)');
    html = h.el('fans-grid').innerHTML;
    assert(!html.includes('fan-target-cue'), 'A5b: null tti_target_duty hides arrow');
    assert(html.includes('tti-dot active'), 'A5b: green dot remains active');

    // A5c: Smart mode uses target_duty
    h.ctx.fixture = {
      temperature: 45.0,
      temp_valid: true,
      fans: [{
        id: 0, mode: 'auto', enabled: true, duty: 30, duty_valid: true, fault: false,
        target_duty: 55, predicted_temperature: 46.5,
        tti_capable: true, tti_enabled: false, tti_state: 'disabled',
      }],
    };
    h.run('updateFanInfo(fixture)');
    html = h.el('fans-grid').innerHTML;
    assert(html.includes('data-ui-mode="smart"'), 'A5c: smart selected');
    assert(html.includes('→ 55%'), 'A5c: smart arrow uses target_duty');
    assert(html.includes('data-chart-kind="smart"'), 'A5c: smart +45s chart');

    // A5d: Unknown tti_state MUST NOT light green dot
    h.ctx.fixture = {
      temperature: 45.0,
      temp_valid: true,
      fans: [{
        id: 0, mode: 'auto', enabled: true, duty: 30, duty_valid: true, fault: false,
        tti_capable: true, tti_enabled: true, tti_state: 'unexpected_future_enum',
      }],
    };
    h.run('updateFanInfo(fixture)');
    html = h.el('fans-grid').innerHTML;
    assert(!html.includes('tti-dot active'), 'A5d: unknown enum never lights green dot');

    // A5e: Legacy firmware (!tti_capable) does NOT send tti_enabled on fan.mode
    h.run(`
      window.__sentModes = [];
      api.call = async (ep, params) => { window.__sentModes.push({ ep, params }); return { code: 0, data: { fans: [] } }; };
    `);
    h.ctx.fixture = {
      temperature: 45.0, temp_valid: true,
      fans: [{ id: 0, mode: 'manual', enabled: true, duty: 40, duty_valid: true, requested_duty: 40 }],
    };
    h.run('updateFanInfo(fixture)');
    await h.run('setFanUiMode(0, "smart")');
    const legacyCall = h.run('window.__sentModes.find(c => c.ep === "fan.mode")');
    assert(legacyCall && legacyCall.params.mode === 'auto', 'A5e: legacy switched to auto');
    assert(!('tti_enabled' in legacyCall.params), 'A5e: legacy never sends tti_enabled');

    // A5f: Refreshing/clicking manual while in off mode NEVER rewrites off -> manual
    h.run('window.__sentModes = []; fanModeChanges.clear();');
    h.ctx.fixture = {
      temperature: 45.0, temp_valid: true,
      fans: [{ id: 0, mode: 'off', enabled: true, duty: 0, duty_valid: true, requested_duty: 0, tti_capable: true }],
    };
    h.run('updateFanInfo(fixture)');
    await h.run('setFanUiMode(0, "manual")');
    assert.equal(h.run('window.__sentModes.length'), 0, 'A5f: clicking manual in off does not rewrite to manual');

    // A5g: Unlicensed TTI selection goes to the existing license panel without changing modes.
    let destination,licenseReads=0,licensePrompts=0;
    h.ctx.licenseRequest=async action=>{
      assert.equal(action,'status');licenseReads++;
      return {identity:{status:'registered'}};
    };
    h.ctx.Tianshan.confirm=async (_id,options)=>{
      assert.equal(options.primary,h.ctx.t('fanPage.ttiUnlicensedGo'));
      assert.equal(options.trapFocus,true);licensePrompts++;
      return true;
    };
    h.ctx.router = { navigate(path) { destination = path; } };
    h.ctx.fixture.fans[0].tti_licensed = false;
    h.run('updateFanInfo(fixture)');
    await h.run('setFanUiMode(0, "tti")');
    assert.equal(destination, '/security?focus=license');
    assert.equal(licenseReads,1);assert.equal(licensePrompts,1);
    assert.equal(h.run('window.__sentModes.length'), 0);

    // ---- A6: Manual 0% + 95C guard, power_forced_off, write failure '--' ----
    h.ctx.fixture = {
      temperature: 96.0, temp_valid: true,
      fans: [{
        id: 0, mode: 'manual', enabled: true, duty: 100, duty_valid: true, fault: false,
        requested_duty: 0, guard_active: true, tti_capable: true, tti_enabled: false,
      }],
    };
    h.run('updateFanInfo(fixture)');
    html = h.el('fans-grid').innerHTML;
    assert(html.includes('fan-speed-num">100</span>'), 'A6: big numeral shows 100% during 95C guard');
    assert(html.includes(isZh ? '保护介入' : 'Protection active'), 'A6: guard alert displayed');
    assert(html.includes('id="fan-slider-0"') && /<input(?=[^>]*type="range")(?=[^>]*value="0")[^>]*>/.test(html), 'A6: slider keeps requested_duty 0%');
    assert(/<input(?=[^>]*type="number")(?=[^>]*class="[^"]*\bfan-duty-num\b[^"]*")(?=[^>]*min="0")(?=[^>]*max="100")(?=[^>]*step="1")(?=[^>]*value="0")[^>]*>/.test(html), 'A6: number input keeps requested_duty 0%');

    // A6b: power_forced_off shows clear alert and NEVER claims Smart escort
    h.ctx.fixture = {
      temperature: 42.0, temp_valid: true,
      fans: [{
        id: 0, mode: 'auto', enabled: true, duty: 0, duty_valid: true, fault: false,
        power_forced_off: true, tti_capable: true, tti_enabled: true, tti_state: 'standby',
      }],
    };
    h.run('updateFanInfo(fixture)');
    html = h.el('fans-grid').innerHTML;
    assert(html.includes(isZh ? '电源保护停扇' : 'Stopped by power protection'), 'A6b: power_forced_off alert');
    assert(!html.includes(isZh ? '已由智能模式护航' : 'Smart mode active'), 'A6b: no false Smart escort claim under power_forced_off');

    // A6c: Unknown output (duty_valid:false) renders '--', hides arrow; confirmed duty + fault keeps confirmed duty + fault alert & hides arrow
    h.ctx.fixture = {
      temperature: 45.0, temp_valid: true,
      fans: [{
        id: 0, mode: 'auto', enabled: true, duty: null, duty_valid: false, fault: true,
        tti_capable: true, tti_enabled: true, tti_state: 'active', tti_target_duty: 70,
      }],
    };
    h.run('updateFanInfo(fixture)');
    html = h.el('fans-grid').innerHTML;
    assert(html.includes('fan-speed-num">--</span>'), 'A6c: duty_valid=false renders --');
    assert(!html.includes('fan-target-cue'), 'A6c: unknown output hides target arrow');

    h.ctx.fixture = {
      temperature: 45.0, temp_valid: true,
      fans: [{
        id: 0, mode: 'auto', enabled: true, duty: 37, duty_valid: true, fault: true,
        tti_capable: true, tti_enabled: true, tti_state: 'active', tti_target_duty: 70,
      }],
    };
    h.run('updateFanInfo(fixture)');
    html = h.el('fans-grid').innerHTML;
    assert(html.includes('fan-speed-num">37</span>'), 'A6c2: fault with duty_valid=true keeps last confirmed 37%');
    assert(!html.includes('fan-target-cue'), 'A6c2: fault hides target arrow');

    // ---- A7: Horizon 15s timeout (missing age & >=15s) keeps green dot + arrow; standby clears both; multi-fan isolation ----
    // A7a: Missing horizon_age_s treated as stale
    h.ctx.fixture = {
      temperature: 45.0, temp_valid: true,
      fans: [{
        id: 0, mode: 'auto', enabled: true, duty: 30, duty_valid: true, fault: false,
        tti_capable: true, tti_enabled: true, tti_state: 'active',
        tti_target_duty: 70, tti_horizon: sampleHorizon,
      }],
    };
    h.run('updateFanInfo(fixture)');
    html = h.el('fans-grid').innerHTML;
    assert(html.includes('data-chart-kind="measured"'), 'A7a: missing horizon_age_s hides TTI trajectory');
    assert(!html.includes('fan-tti-step-area'), 'A7a: no step layer when age missing');
    assert(html.includes('tti-dot active') && html.includes('→ 70%'), 'A7a: green dot & arrow preserved');

    // A7b: horizon_age_s === 15 hides trajectory ONLY (never reverts to Smart +45s), keeps green dot + arrow
    h.ctx.fixture = {
      temperature: 45.0, temp_valid: true,
      fans: [{
        id: 0, mode: 'auto', enabled: true, duty: 30, duty_valid: true, fault: false,
        predicted_temperature: 48.0,
        tti_capable: true, tti_enabled: true, tti_state: 'active',
        tti_target_duty: 70, tti_horizon: sampleHorizon, horizon_age_s: 15,
      }],
    };
    h.run('updateFanInfo(fixture)');
    html = h.el('fans-grid').innerHTML;
    assert(html.includes('data-chart-kind="measured"'), 'A7b: age 15s hides TTI curve and does not draw Smart +45s');
    assert(html.includes('tti-dot active') && html.includes('→ 70%'), 'A7b: green dot & arrow preserved at 15s');

    // A7c: Transition active -> standby clears green dot, arrow, and trajectory; restores Smart +45s
    h.ctx.fixture = {
      temperature: 45.0, temp_valid: true,
      fans: [{
        id: 0, mode: 'auto', enabled: true, duty: 30, duty_valid: true, fault: false,
        predicted_temperature: 47.0,
        tti_capable: true, tti_enabled: true, tti_state: 'standby',
        tti_target_duty: null, tti_horizon: null, horizon_age_s: null,
      }],
    };
    h.run('updateFanInfo(fixture)');
    html = h.el('fans-grid').innerHTML;
    assert(!html.includes('tti-dot active'), 'A7c: standby clears green dot');
    assert(!html.includes('fan-target-cue'), 'A7c: standby clears target arrow');
    assert(html.includes('data-chart-kind="smart"'), 'A7c: standby falls back to Smart +45s');
    assert.equal(h.run('fanHorizonClock.has(0)'), false, 'A7c: horizon clock cleared on exit');

    // A7d: Multi-fan per-fanId isolation
    h.ctx.fixture = {
      temperature: 46.0, temp_valid: true,
      fans: [
        { id: 0, mode: 'auto', enabled: true, duty: 30, duty_valid: true, tti_capable: true, tti_enabled: true, tti_state: 'active', tti_target_duty: 70, tti_horizon: sampleHorizon, horizon_age_s: 1 },
        { id: 1, mode: 'manual', enabled: true, duty: 40, duty_valid: true, requested_duty: 40, tti_capable: true, tti_enabled: false },
      ],
    };
    h.el('fan-slider-1');
    h.run('updateFanInfo(fixture); updateFanSliderUI(1,65); updateFanInfo(fixture);');
    assert.equal(h.run('fanPresentation(fixture.fans[1],"46").sliderDuty'), 65, 'A7d: fan 1 draft preserved');
    assert.equal(h.run('fanHorizonClock.has(0)'), true, 'A7d: fan 0 horizon clock isolated');
    assert.equal(h.run('fanHorizonClock.has(1)'), false, 'A7d: fan 1 has no horizon clock');

    // A8: Ensure fan panel settings reveal label, saved toast, and rendered card never hit i18n unavailable fallback
    const fallbackNeedle = lang === 'zh-CN' ? '说明暂时无法显示' : 'This information is unavailable';
    assert.equal(h.run(`t('fanPage.settings')`), lang === 'zh-CN' ? '设置' : 'Settings', 'A8: fanPage.settings translated');
    assert.equal(h.run(`t('common.saved')`), lang === 'zh-CN' ? '已保存' : 'Saved', 'A8: common.saved translated');
    assert(!h.run(`t('failure.ops.fanpage.savesettings.failed')`).includes(fallbackNeedle), 'A8: savesettings failed translated');
    assert(!h.run(`t('failure.ops.fanpage.savesettings.unknown')`).includes(fallbackNeedle), 'A8: savesettings unknown translated');
    assert(!html.includes(fallbackNeedle), 'A8: rendered fan card must not contain missing-translation fallback');

    // A9a (B3): Identical steady-state TTI network frames refresh rxPerfMs and never expire at t=15s;
    // local redraws (localRedraw=true) without fresh network frames still expire at t=15s.
    h.run(`
      let mockNow = 1000;
      globalThis.performance = { now: () => mockNow };
      globalThis.__setMockNow = (v) => { mockNow = v; };
    `);
    const steadyFrame = {
      temperature: 45.0, temp_valid: true,
      fans: [{
        id: 0, mode: 'auto', enabled: true, duty: 30, duty_valid: true, fault: false,
        tti_capable: true, tti_enabled: true, tti_state: 'active',
        tti_target_duty: 40, tti_horizon: sampleHorizon, horizon_age_s: 0,
      }],
    };
    for (let sec = 0; sec <= 20; sec++) {
      h.ctx.fixture = JSON.parse(JSON.stringify(steadyFrame));
      h.run(`__setMockNow(${1000 + sec * 1000}); updateFanInfo(fixture, true);`);
    }
    html = h.el('fans-grid').innerHTML;
    assert(html.includes('data-chart-kind="tti"'), 'A9a: identical steady-state frames stay live past 15s');
    // Local redraw 16s later with no new network frame MUST expire the old horizon
    h.run(`__setMockNow(${1000 + 36000}); updateFanInfo(fanLatestTempData, false, null, true);`);
    html = h.el('fans-grid').innerHTML;
    assert(html.includes('data-chart-kind="measured"'), 'A9a: stale local redraw without network frame expires at 15s');

    // A9b (U2a): skipped old poll + late curve config for another fan NEVER resurrects stale 37%
    h.ctx.fixture = {
      temperature: 45.0, temp_valid: true,
      fans: [
        { id: 0, mode: 'manual', enabled: true, duty: 37, requested_duty: 37, duty_valid: true, tti_capable: true, tti_enabled: false },
        { id: 2, mode: 'curve', enabled: true, duty: 33, duty_valid: true },
      ],
    };
    h.run('updateFanInfo(fixture); markFanOutputsUnknown(0);');
    assert.equal(h.run('getKnownFanSnapshot(0)'), null, 'A9b: single-fan unknown clears fan 0 known snapshot');
    // Old in-flight fan.status arrives with skipFans = Set{0} carrying stale 37%
    h.ctx.oldPoll = {
      temperature: 45.0, temp_valid: true,
      fans: [
        { id: 0, mode: 'manual', enabled: true, duty: 37, requested_duty: 37, duty_valid: true, tti_capable: true, tti_enabled: false },
        { id: 2, mode: 'curve', enabled: true, duty: 33, duty_valid: true },
      ],
    };
    h.run('updateFanInfo(oldPoll, false, new Set([0]));');
    // Late fan 2 curve config triggers local redraw from fanLatestTempData
    h.run('updateFanInfo(fanLatestTempData, false, null, true);');
    html = h.el('fans-grid').innerHTML;
    assert(!html.includes('fan-speed-num">37</span>'), 'A9b/U2a: skipped old poll + late curve redraw must never resurrect 37%');
    assert.equal(h.run('fanLatestTempData.fans[0].duty_valid'), false, 'A9b/U2a: accepted state keeps fan 0 unknown');

    // A9c (U2b): global markFanOutputsUnknown() clears TTI forecast/step SVG while keeping measured history
    h.ctx.ttiFrame = {
      temperature: 46.0, temp_valid: true,
      fans: [{
        id: 0, mode: 'auto', enabled: true, duty: 40, duty_valid: true,
        tti_capable: true, tti_enabled: true, tti_state: 'active',
        tti_target_duty: 70, tti_horizon: sampleHorizon, horizon_age_s: 1,
      }],
    };
    h.run('__setMockNow(2000); updateFanInfo(ttiFrame);');
    assert(h.el('fans-grid').innerHTML.includes('data-chart-kind="tti"'), 'A9c: precondition TTI chart active');
    h.run('markFanOutputsUnknown();');
    assert.equal(h.run('fanLatestTempData'), null, 'A9c/U2b: global unknown clears fanLatestTempData');

    // A9d (U1): locked cross-fan draft notice translated in both locales
    const lockedNotice = h.run(`t('modalSettings.fanDraftLocked', { id: 0 })`);
    assert(!lockedNotice.includes(fallbackNeedle), 'A9d/U1: fanDraftLocked translated');
    assert(lang === 'zh-CN' ? lockedNotice.includes('暂不可保存') : lockedNotice.includes('Wait for the settings to load before saving.'),
      'A9d/U1: fanDraftLocked states saving is disabled');

    console.log(`PASS WebUI v3.2 A5/A6/A7/A8/A9 (${lang})`);
  }
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
