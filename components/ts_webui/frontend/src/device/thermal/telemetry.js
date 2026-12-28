import { capturePageValidity } from "../config/store.js"
import { isEnglish } from "../shared/controls.js"
import { fanCurveModalCurrent, fanCurveModalOwner, submitAfterSlide, updateFanCurveControls } from "./settings.js"
import { licenseRequest } from "../security/account.js"
import { confirmAction, reportFailure, showToast } from "../shared/feedback.js"

// 更新风扇信息（单风扇收敛：RM-01 运行时统一控制主风扇 Fan 0）
const FAN_PRIMARY_ID = 0;
let activeFanWritePromise = null;
function isPrimaryFanId(id) {
    return id === FAN_PRIMARY_ID;
}
function extractPrimaryFan(fans) {
    if (!Array.isArray(fans)) return [];
    const primary = fans.find(f => f && typeof f === 'object' && f.id === FAN_PRIMARY_ID);
    return primary ? [primary] : [];
}
async function runFanWriteGate(fn) {
    if (activeFanWritePromise) return { gated: true, result: undefined };
    let releaseGate;
    const gate = new Promise(resolve => { releaseGate = resolve; });
    activeFanWritePromise = gate;
    try {
        return { gated: false, result: await fn() };
    } finally {
        if (activeFanWritePromise === gate) activeFanWritePromise = null;
        releaseGate();
        if (fanCurveModalOwner && fanCurveModalCurrent(fanCurveModalOwner)) {
            updateFanCurveControls(fanCurveModalOwner);
        }
    }
}
const fanSpeedDrafts = new Map();
function fanOutputKnown(fan) {
    return fan.duty_valid !== false && Number.isFinite(fan.duty) && fan.duty >= 0 && fan.duty <= 100;
}

const CELSIUS_SUFFIX = ' °C';
const FAN_TEMPERATURE_UNKNOWN = '--' + CELSIUS_SUFFIX;
const fanModeChanges = new Map();
const fanSpeedWrites = new Map();
const fanManualSubModes = new Map();
const fanLoadedCurves = new Map();
const fanStopConfirmations = new Map();
const fanHorizonClock = new Map();
const TTI_HORIZON_MAX_AGE_S = 15;
let fanHorizonTimer;
const fanAcceptedFans = new Map();
let fanAcceptedOrder = [];
let fanAcceptedMeta = null;
let fanLatestTempData = null;
let fanStatusRead = null;

function endFanEdit(id) {
    fanSpeedDrafts.delete(id);
    fanStopConfirmations.get(id)?.abort();
}

function clearFanSnapshots() {
    clearTimeout(fanHorizonTimer);
    fanHorizonClock.clear();
    fanAcceptedFans.clear();
    fanAcceptedOrder = [];
    fanAcceptedMeta = fanLatestTempData = null;
    for (const stop of fanStopConfirmations.values()) stop.abort();
    fanSpeedDrafts.clear();
}

function disposeFanPanel() {
    clearFanSnapshots();
    fanStatusRead = null;
    fanLoadedCurves.clear();
    fanLastChartArgs.clear();
    stopFanPlotResizeObserver();
}

function getKnownFanSnapshot(id) {
    const snap = fanAcceptedFans.get(id);
    return snap && fanOutputKnown(snap) ? snap : null;
}

function makeUnknownFanState(prev, id) {
    return {
        ...(prev || {}),
        id,
        duty_valid: false,
        duty: null,
        running: null,
        predicted_temperature: null,
        tti_target_duty: null,
        tti_horizon: null,
        horizon_age_s: null,
        tti_state: prev?.tti_capable === true ? 'unknown' : (prev?.tti_state || 'unknown'),
    };
}

function rebuildFanLatestTempData() {
    if (!fanAcceptedMeta || !fanAcceptedOrder.length) return null;
    return {
        ...fanAcceptedMeta,
        fans: fanAcceptedOrder.map(id => fanAcceptedFans.get(id)).filter(Boolean),
    };
}

function fanModeBusy(id) {
    const phase = fanModeChanges.get(id);
    return phase === 'writing' || phase === 'confirming';
}

function setFanModeButtonsBusy(card, busy) {
    const id=Number(card.dataset.fanId);
    const model=Tianshan.fanState(id);
    if(model)Tianshan.patchFan(id,{modeBusy:busy,disabled:busy||!model.known||model.offline});
}

function fanCardTemperature(data) {
    return data.temp_valid === true && Number.isFinite(data.temperature)
        ? `${data.temperature.toFixed(1)}${CELSIUS_SUFFIX}` : FAN_TEMPERATURE_UNKNOWN;
}

// 浏览器本地时间戳温度滑动窗口（过去 60s + 未来 45s 预测，零 ESP32 CPU/RAM/带宽增量）
const fanThermalHistory = new Map();
const FAN_THERMAL_HIST_MS = 60000;
const FAN_THERMAL_PRED_MS = 45000;
const FAN_THERMAL_KEEP_MS = FAN_THERMAL_HIST_MS + FAN_THERMAL_PRED_MS + 10000;

const FAN_THERMAL_GAP_MS = 10000;

function resolveFanThermalReading(fan, data) {
    if (!fan || fan.temp_stale === true || fan.temp_valid === false) {
        return { valid: false, eff: null, pred: null };
    }
    if (data && data.temp_valid === false && fan.temp_valid !== true && !(fan.mode === 'auto' && fan.temp_stale === false)) {
        return { valid: false, eff: null, pred: null };
    }
    const rawEff = typeof fan.temperature === 'number' && Number.isFinite(fan.temperature)
        ? fan.temperature
        : (typeof fan.temp === 'number' && Number.isFinite(fan.temp)
            ? fan.temp
            : (data?.temp_valid !== false && typeof data?.temperature === 'number' && Number.isFinite(data.temperature)
                ? data.temperature : null));
    if (rawEff === null) return { valid: false, eff: null, pred: null };
    const rawPred = typeof fan.predicted_temperature === 'number' && Number.isFinite(fan.predicted_temperature)
        ? fan.predicted_temperature
        : null;
    const pred = rawPred !== null ? Math.max(15, Math.min(105, rawPred)) : null;
    return { valid: true, eff: rawEff, pred };
}

function recordFanThermalSample(fan, data) {
    const now = Date.now();
    const cutoff = now - FAN_THERMAL_KEEP_MS;
    const reading = resolveFanThermalReading(fan, data);
    let hist = fanThermalHistory.get(fan.id);

    if (!reading.valid) {
        if (!hist) return null;
        while (hist.samples.length && hist.samples[0].ts < cutoff) hist.samples.shift();
        const last = hist.samples[hist.samples.length - 1];
        if (last && last.eff !== null) {
            hist.samples.push({ ts: now, eff: null, pred: null, predSmooth: null });
        }
        return hist.samples.some(s => s.eff !== null) ? hist : null;
    }

    const { eff, pred } = reading;
    if (!hist) {
        hist = { samples: [{ ts: now, eff, pred, predSmooth: pred }] };
        fanThermalHistory.set(fan.id, hist);
        return hist;
    }
    const last = hist.samples[hist.samples.length - 1];
    // 仅对绘图用预测曲线做轻量 EMA 平滑（α=0.28），过滤 1s 微分毛刺，不改变任何数值读数与固件控制
    if (!last || last.eff === null || now - last.ts >= 750) {
        const prevSmooth = last && last.eff !== null && (now - last.ts <= FAN_THERMAL_GAP_MS) && last.predSmooth !== null ? last.predSmooth : pred;
        const predSmooth = pred !== null ? (prevSmooth !== null ? prevSmooth + 0.28 * (pred - prevSmooth) : pred) : null;
        hist.samples.push({ ts: now, eff, pred, predSmooth });
    } else {
        const baseSample = hist.samples.length >= 2 ? hist.samples[hist.samples.length - 2] : null;
        const prevSmooth = baseSample && baseSample.eff !== null && (now - baseSample.ts <= FAN_THERMAL_GAP_MS) && baseSample.predSmooth !== null ? baseSample.predSmooth : pred;
        const predSmooth = pred !== null ? (prevSmooth !== null ? prevSmooth + 0.28 * (pred - prevSmooth) : pred) : null;
        last.eff = eff;
        last.pred = pred;
        last.predSmooth = predSmooth;
    }
    while (hist.samples.length > 2 && hist.samples[0].ts < cutoff) hist.samples.shift();
    return hist;
}

// Fritsch-Carlson 单调三次样条：平滑无过冲，告别锯齿折线
const fanLastChartArgs = new Map();
let fanPlotResizeObserver = null;
let fanPlotResizeRaf = 0;
let fanPlotSyncRaf = 0;
const observedFanPlots = new Set();

function measureFanPlotBox(fanId, container = null) {
    if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') return null;
    const root = container || document;
    const plot = root.querySelector(`.fan-card[data-fan-id="${fanId}"] .fan-plot`);
    if (!plot) return null;
    const cs = getComputedStyle(plot);
    const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const w = Math.round(plot.clientWidth - padX);
    const h = Math.round(plot.clientHeight - padY);
    if (w < 120 || h < 80) return null;
    return { w: Math.max(200, Math.min(1400, w)), h: Math.max(120, Math.min(420, h)) };
}

function syncFanPlotSvgSizes(container = null, force = false) {
    if (typeof document === 'undefined') return;
    const root = container || document.getElementById('fans-grid');
    if (!root) return;
    root.querySelectorAll('.fan-card[data-fan-id]').forEach(card => {
        const fanId = Number(card.dataset.fanId);
        const args = fanLastChartArgs.get(fanId);
        const plot = card.querySelector('.fan-plot');
        const oldSvg = plot?.firstElementChild;
        if (!args || !plot || !oldSvg) return;
        const box = measureFanPlotBox(fanId, root);
        if (!box) return;
        const curW = Number(oldSvg.dataset.vbW || 0);
        const curH = Number(oldSvg.dataset.vbH || 0);
        if (!force && Math.abs(curW - box.w) < 2 && Math.abs(curH - box.h) < 2) return;
        Tianshan.patchFan(fanId,{plot:fanChart(args.fan,args.hist,args.showPred,args.ttiHorizonOpts,args.isManualTemp,box)});
    });
}

function getFanChartColors(){return Tianshan.fanChartColors();}
if (typeof window !== 'undefined') {
    window.redrawFanPlots = () => syncFanPlotSvgSizes(null, true);
    window.addEventListener('themeChanged', () => {
        syncFanPlotSvgSizes(null, true);
    });
}

function scheduleFanPlotSvgSync(container) {
    if (typeof requestAnimationFrame !== 'function') return;
    if (fanPlotSyncRaf && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(fanPlotSyncRaf);
    }
    fanPlotSyncRaf = requestAnimationFrame(() => {
        fanPlotSyncRaf = 0;
        if (!container || !container.isConnected) return;
        syncFanPlotSvgSizes(container);
    });
}

function stopFanPlotResizeObserver() {
    if (fanPlotResizeRaf && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(fanPlotResizeRaf);
    }
    if (fanPlotSyncRaf && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(fanPlotSyncRaf);
    }
    fanPlotResizeRaf = 0;
    fanPlotSyncRaf = 0;
    if (fanPlotResizeObserver) {
        fanPlotResizeObserver.disconnect();
        fanPlotResizeObserver = null;
    }
    observedFanPlots.clear();
}

function ensureFanPlotResizeObserver(container) {
    if (!container || typeof ResizeObserver === 'undefined') return;
    const currentPlots = new Set(container.querySelectorAll('.fan-card .fan-plot'));
    if (!currentPlots.size) {
        stopFanPlotResizeObserver();
        return;
    }
    if (!fanPlotResizeObserver) {
        fanPlotResizeObserver = new ResizeObserver(() => {
            const liveGrid = document.getElementById('fans-grid');
            if (!liveGrid || !liveGrid.isConnected) {
                stopFanPlotResizeObserver();
                return;
            }
            if (fanPlotResizeRaf) return;
            fanPlotResizeRaf = requestAnimationFrame(() => {
                fanPlotResizeRaf = 0;
                const g = document.getElementById('fans-grid');
                if (!g || !g.isConnected) {
                    stopFanPlotResizeObserver();
                    return;
                }
                syncFanPlotSvgSizes(g);
            });
        });
    }
    for (const el of Array.from(observedFanPlots)) {
        if (!currentPlots.has(el) || !el.isConnected) {
            fanPlotResizeObserver.unobserve(el);
            observedFanPlots.delete(el);
        }
    }
    for (const plot of currentPlots) {
        if (!observedFanPlots.has(plot)) {
            fanPlotResizeObserver.observe(plot);
            observedFanPlots.add(plot);
        }
    }
}

function fanChart(fan,hist,showPred,ttiHorizonOpts=null,isManualTemp=false,boxSize=null){
    if(!hist?.samples?.length)return null;
    fanLastChartArgs.set(fan.id,{fan,hist,showPred,ttiHorizonOpts,isManualTemp});
    return Tianshan.thermalChart({fan,hist,showPred,ttiHorizonOpts,isManualTemp,boxSize,english:isEnglish(),
        span:FAN_THERMAL_HIST_MS,forecast:FAN_THERMAL_PRED_MS,gap:FAN_THERMAL_GAP_MS,maxAge:TTI_HORIZON_MAX_AGE_S,unit:CELSIUS_SUFFIX});
}

function resolveFanUiMode(fan) {
    const rawMode = fan?.mode || 'auto';
    if (fan?.tti_capable === true) {
        if (rawMode === 'auto') return fan.tti_enabled === true ? 'tti' : 'smart';
        return 'manual';
    }
    return rawMode === 'auto' ? 'smart' : 'manual';
}

function calcMiniCurveDuty(curve, temp) {
    if (!Array.isArray(curve) || !curve.length || !Number.isFinite(temp)) return null;
    if (temp <= curve[0].temp) return curve[0].duty;
    if (temp >= curve[curve.length - 1].temp) return curve[curve.length - 1].duty;
    for (let i = 0; i < curve.length - 1; i++) {
        if (temp >= curve[i].temp && temp <= curve[i + 1].temp) {
            const r = (temp - curve[i].temp) / Math.max(0.1, curve[i + 1].temp - curve[i].temp);
            return Math.round(curve[i].duty + r * (curve[i + 1].duty - curve[i].duty));
        }
    }
    return curve[curve.length - 1].duty;
}

function getTtiCardView(fan, alertStateText = '') {
    const sc = fan?.tti_state;
    if (sc === 'unlicensed') {
        return { state: 'unlicensed', dotCls: 'standby', live: false, bar: t('fanPage.ttiBarUnlicensed'), showLicenseCta: true };
    }
    if (sc === 'active') {
        return { state: 'active', dotCls: 'active', live: true, bar: t('fanPage.ttiBarActive'), showLicenseCta: false };
    }
    // 任意告警态（含 power_forced_off / guard_active / temp_stale / fault / !known）绝不同时宣称“已自动由智能模式护航”
    if (alertStateText) {
        return { state: 'alert', dotCls: 'standby', live: false, bar: alertStateText, showLicenseCta: false };
    }
    if (sc === 'standby') {
        return { state: 'standby', dotCls: 'standby', live: false, bar: t('fanPage.ttiBarStandby'), showLicenseCta: false };
    }
    if (sc === 'not_ready' || fan?.tti_capable !== true) {
        return { state: 'not_ready', dotCls: 'standby', live: false, bar: t('fanPage.ttiBarNotReady'), showLicenseCta: false };
    }
    // 未知枚举或未确认状态绝不默认当 active
    return { state: 'unknown', dotCls: 'standby', live: false, bar: t('fan.outputUnknown'), showLicenseCta: false };
}

function computeEffectiveHorizonAgeS(fan) {
    if (!fan || !Array.isArray(fan.tti_horizon) || fan.tti_horizon.length < 2) {
        if (fan && typeof fan.id === 'number') fanHorizonClock.delete(fan.id);
        return Infinity;
    }
    if (typeof fan.horizon_age_s !== 'number' || !Number.isFinite(fan.horizon_age_s) || fan.horizon_age_s < 0) {
        fanHorizonClock.delete(fan.id);
        return Infinity;
    }
    const nowPerf = (typeof performance !== 'undefined' && typeof performance.now === 'function')
        ? performance.now() : Date.now();
    let entry = fanHorizonClock.get(fan.id);
    if (!entry) {
        entry = { baseAgeS: fan.horizon_age_s, rxPerfMs: nowPerf };
        fanHorizonClock.set(fan.id, entry);
        return fan.horizon_age_s;
    }
    return entry.baseAgeS + Math.max(0, (nowPerf - entry.rxPerfMs) / 1000);
}

function resolveTtiHorizon(fan, ttiView, curDuty) {
    if (!ttiView.live) {
        if (fan && typeof fan.id === 'number') fanHorizonClock.delete(fan.id);
        return null;
    }
    if (!Array.isArray(fan?.tti_horizon) || fan.tti_horizon.length < 2) {
        fanHorizonClock.delete(fan.id);
        return null;
    }
    const ageS = computeEffectiveHorizonAgeS(fan);
    return { points: fan.tti_horizon, age_s: ageS, cur_duty: curDuty };
}

// A deadline changes only the chart, including while mode confirmation holds the card.
function scheduleFanHorizonExpiry() {
    clearTimeout(fanHorizonTimer);
    let next = Infinity;
    for (const [id, clock] of fanHorizonClock) {
        if (clock.expired) continue;
        const fan = fanAcceptedFans.get(id);
        const remaining = TTI_HORIZON_MAX_AGE_S - computeEffectiveHorizonAgeS(fan);
        if (remaining > 0) {
            next = Math.min(next, remaining);
            continue;
        }
        clock.expired = true;
        const card = document.querySelector(`#fans-grid .fan-card[data-fan-id="${id}"]`);
        const plot = card?.querySelector('.fan-plot[data-chart-kind="tti"]');
        if (!plot) continue;
        const box = measureFanPlotBox(id);
        Tianshan.patchFan(id,{forecast:false,plot:fanChart(fan,fanThermalHistory.get(id),false,null,fanAcceptedMeta.temp_manual===true,box)});
        const grid=document.getElementById('fans-grid');
        if(grid)ensureFanPlotResizeObserver(grid);
    }
    if (next < Infinity) fanHorizonTimer = setTimeout(scheduleFanHorizonExpiry, Math.ceil(next * 1000));
}

// PWM may fail after the driver installs new runtime nodes.
function reloadFanCurveSummary(fanId) {
    fanLoadedCurves.delete(fanId);
    if (fanLatestTempData) updateFanInfo(fanLatestTempData, false, null, true);
    void ensureFanCurveSummaryLoaded(fanId);
}

async function ensureFanCurveSummaryLoaded(fanId, refresh = false) {
    const previous = fanLoadedCurves.get(fanId);
    if (previous && !refresh) return;
    // Only the read that still owns this entry can publish or remove it.
    const entry = { curve: previous?.curve };
    fanLoadedCurves.set(fanId, entry);
    try {
        const r = await api.call('fan.config', { id: fanId }, 'GET');
        if (fanLoadedCurves.get(fanId) !== entry) return;
        entry.curve = requireApiSuccess(r, 'fan.config').data.curve;
        if (fanLatestTempData) updateFanInfo(fanLatestTempData, false, null, true);
    } catch {
        if (fanLoadedCurves.get(fanId) === entry && !entry.curve) fanLoadedCurves.delete(fanId);
    }
}

function updateFanInfo(data, dashboard = false, skipFans = null, localRedraw = false) {
    const container = document.getElementById('fans-grid');
    if (!container) return;
    if (!Array.isArray(data?.fans)) {
        markFanOutputsUnknown();
        return;
    }
    const primaryIncoming = extractPrimaryFan(data.fans);
    const isLocalRedraw = localRedraw || data === fanLatestTempData;
    const nowPerf = (typeof performance !== 'undefined' && typeof performance.now === 'function')
        ? performance.now() : Date.now();
    const oldCards = new Map(Array.from(container.querySelectorAll('.fan-card'),
        card => [Number(card.dataset.fanId), card]));
    const skippedIds = new Set();

    if (!isLocalRedraw) {
        if (dashboard && fanStatusRead) fanStatusRead.hasDashboard = true;
        const { fans: _ignoredFans, ...meta } = data;
        fanAcceptedMeta = meta;
        fanAcceptedOrder = primaryIncoming.map(f => f.id);
        const presentIds = new Set(fanAcceptedOrder);
        for (const id of Array.from(fanAcceptedFans.keys())) {
            if (!presentIds.has(id)) {
                fanAcceptedFans.delete(id);
                endFanEdit(id);
                fanLoadedCurves.delete(id);
                fanHorizonClock.delete(id);
                fanLastChartArgs.delete(id);
            }
        }
        for (const f of primaryIncoming) {
            const old = oldCards.get(f.id);
            const pending = fanModeChanges.get(f.id);
            const rawMode = f.mode || 'auto';
            const uiMode = resolveFanUiMode(f);
            const changedByDashboard = Boolean(dashboard && old && (old.dataset.mode !== rawMode || old.dataset.uiMode !== uiMode));
            if (pending || changedByDashboard || skipFans?.has(f.id)) {
                skippedIds.add(f.id);
                if (!fanAcceptedFans.has(f.id)) {
                    fanAcceptedFans.set(f.id, makeUnknownFanState(f, f.id));
                }
                continue;
            }
            if (dashboard) fanStatusRead?.skipFans.add(f.id);
            if (f.mode === 'curve' && fanAcceptedFans.get(f.id)?.mode !== 'curve') void ensureFanCurveSummaryLoaded(f.id);
            fanAcceptedFans.set(f.id, f);
            if (f.tti_state === 'active' &&
                Array.isArray(f.tti_horizon) && f.tti_horizon.length >= 2 &&
                typeof f.horizon_age_s === 'number' && Number.isFinite(f.horizon_age_s) && f.horizon_age_s >= 0) {
                fanHorizonClock.set(f.id, { baseAgeS: f.horizon_age_s, rxPerfMs: nowPerf });
            } else {
                fanHorizonClock.delete(f.id);
            }
            recordFanThermalSample(f, data);
        }
        fanLatestTempData = rebuildFanLatestTempData();
        scheduleFanHorizonExpiry();
    }

    const renderData = isLocalRedraw ? data : (fanLatestTempData || { ...data, fans: primaryIncoming });
    const renderFans = extractPrimaryFan(renderData?.fans);
    container.classList.remove('has-multiple-fans');

    const temperature = fanCardTemperature(renderData);
    let needsModeRead = false;
    const incomingById = new Map(primaryIncoming.map(f => [f.id, f]));
    const cards = renderFans.map((fan, index) => {
        const old = oldCards.get(fan.id);
        const model=()=>fanPresentation(fan,temperature,fanThermalHistory.get(fan.id),renderData);
        if(!old)return model();
        const incoming = isLocalRedraw ? fan : (incomingById.get(fan.id) || fan);
        const incomingRawMode = incoming.mode || 'auto';
        const incomingUiMode = resolveFanUiMode(incoming);
        const pending = fanModeChanges.get(fan.id);
        const changedByDashboard = !isLocalRedraw && dashboard && (old.dataset.mode !== incomingRawMode || old.dataset.uiMode !== incomingUiMode);
        if (pending || changedByDashboard || skippedIds.has(fan.id) || skipFans?.has(fan.id)) {
            if (changedByDashboard && !pending) {
                endFanEdit(fan.id);
                fanModeChanges.set(fan.id, 'confirming');
                needsModeRead = true;
            } else if (dashboard && pending === 'unconfirmed') {
                fanModeChanges.set(fan.id, 'confirming');
                needsModeRead = true;
            }
            const previous=Tianshan.fanState(fan.id);
            const busy=fanModeBusy(fan.id);
            return previous ? {...previous,modeBusy:busy,disabled:busy||!previous.known||previous.offline}:model();
        }
        return model();
    });
    Tianshan.renderFans(cards);
    if(cards.length){
        ensureFanPlotResizeObserver(container);
        scheduleFanPlotSvgSync(container);
    }else{
        fanLastChartArgs.clear();
        stopFanPlotResizeObserver();
    }
    if(needsModeRead)void refreshFans();
}

function fanPresentation(fan, temperatureText, thermalHist = null, data = null) {
    const rawMode = fan.mode || 'auto';
    const known = fanOutputKnown(fan);
    const uiMode = resolveFanUiMode(fan);
    const manualSub = rawMode === 'curve' ? 'curve' : 'fixed';
    if (uiMode === 'manual') fanManualSubModes.set(fan.id, manualSub);

    // 大号读数始终严格展示已确认的实际 PWM 输出（duty_valid === false 时为 '--'）
    const displayDuty = known ? fan.duty : '--';
    if (uiMode !== 'manual' || manualSub !== 'fixed' || !known || fan.enabled === false) {
        endFanEdit(fan.id);
    }
    const draft = fanSpeedDrafts.get(fan.id);
    // 手动滑块与输入框严格绑定 requested_duty（保护拉满 100% 时仍保留用户设定的 0% 请求值）
    const requestedDuty = (typeof fan.requested_duty === 'number' && Number.isFinite(fan.requested_duty))
        ? Math.max(0, Math.min(100, Math.round(fan.requested_duty)))
        : (rawMode === 'off' ? 0 : (known ? fan.duty : 0));
    const sliderDuty = draft?.value ?? requestedDuty;
    const isStopped = uiMode === 'manual' && manualSub === 'fixed' && requestedDuty === 0 && (!known || fan.duty === 0);

    const disabled = fan.enabled === false;

    // 告警优先级：输出未知 > 调速故障 > 电源低电压停转 > 95°C 高温保护 > 测温超时 > 禁用
    let alertStateText = '', alertStateCls = '';
    if (!known) { alertStateText = t('fan.outputUnknown'); alertStateCls = ' bad'; }
    else if (fan.fault) { alertStateText = t('fan.adjustmentFailed'); alertStateCls = ' bad'; }
    else if (fan.power_forced_off === true) { alertStateText = t('fanPage.powerForcedOff'); alertStateCls = ' bad'; }
    else if (fan.guard_active === true) { alertStateText = t('fanPage.autoStateGuard'); alertStateCls = ' warn'; }
    else if (fan.temp_stale === true) { alertStateText = t('fanPage.autoStateStale'); alertStateCls = ' bad'; }
    else if (disabled && rawMode !== 'off') { alertStateText = t('common.disabled'); alertStateCls = ''; }

    const ttiView = getTtiCardView(fan, alertStateText);
    const modeBusy = fanModeBusy(fan.id);
    const isManualTemp = data?.temp_manual === true;
    if (uiMode !== 'tti' || !ttiView.live) fanHorizonClock.delete(fan.id);
    const ttiHorizon = (uiMode === 'tti' && ttiView.live) ? resolveTtiHorizon(fan, ttiView, known ? fan.duty : null) : null;
    const ttiHasFreshCurve = ttiHorizon && ttiHorizon.age_s < TTI_HORIZON_MAX_AGE_S;
    // TTI 协同中但轨迹过期：只隐藏过期曲线，绝不回退 Smart +45s 假预测；Smart 或 TTI 非协同态且无告警/未过温源期：画 +45s 橙色预测
    const showSmartPred = (uiMode === 'smart' || (uiMode === 'tti' && !ttiView.live)) && !fan.temp_stale && typeof fan.predicted_temperature === 'number' && Number.isFinite(fan.predicted_temperature);
    const plotBox = measureFanPlotBox(fan.id);
    const plot = thermalHist ? fanChart(fan, thermalHist, showSmartPred, ttiHorizon, isManualTemp, plotBox) : null;
    // 目标箭头：TTI 态严格只读 tti_target_duty（缺省或 null 隐藏，绝不回退 target_duty / 轨迹）；Smart 态读 target_duty
    let activeTargetDuty = null;
    if (known && !fan.fault && !fan.power_forced_off) {
        if (uiMode === 'tti') {
            if (ttiView.live && typeof fan.tti_target_duty === 'number' && Number.isFinite(fan.tti_target_duty)) {
                activeTargetDuty = Math.round(fan.tti_target_duty);
            }
        } else if (uiMode === 'smart') {
            if (typeof fan.target_duty === 'number' && Number.isFinite(fan.target_duty)) {
                activeTargetDuty = Math.round(fan.target_duty);
            }
        }
    }
    const showTargetCue = activeTargetDuty !== null && Math.abs(activeTargetDuty - fan.duty) >= 2;
    const points=fanLoadedCurves.get(fan.id)?.curve;
    const temp=Number.isFinite(fan.temperature)?fan.temperature:data?.temperature;
    return {
        id:fan.id,rawMode,uiMode,manualSub,isStopped,known,displayDuty,alertStateText,alertStateCls,
        modeBusy,disabled:!known||fanModeChanges.has(fan.id)||disabled,offline:disabled,
        sliderDuty,editing:draft?.text!=null,note:draft?.value!=null?t('fan.draftSetting',{speed:draft.value}):'',
        test:isManualTemp&&Number.isFinite(data?.temperature)?data.temperature.toFixed(1)+CELSIUS_SUFFIX:'',
        target:showTargetCue?activeTargetDuty:null,plot,forecast:!!ttiHasFreshCurve,showSmartPred,ttiView,
        mappedDuty:calcMiniCurveDuty(points,Number.isFinite(temp)?temp:NaN),
        nodesText:Array.isArray(points)?points.map(p=>p.temp+'°→'+p.duty+'%').join(' '):''
    };
}

function showFanModeHelpModal(kind = 'smart') {
    Tianshan.fanHelp({view:{topic:kind,close:closeFanAutoHelpModal}});
    router.navigation?.onDispose(closeFanAutoHelpModal);
}
function showFanAutoHelpModal(){showFanModeHelpModal('smart');}
function closeFanAutoHelpModal(){Tianshan.fanHelp(null);}

// Show the requested duty only in the editor. The large readout belongs to telemetry.
function syncFanDutyControls(slider, value, disabled = false, note = '') {
    const id=Number(slider.closest('.fan-card').dataset.fanId);
    Tianshan.patchFan(id,{sliderDuty:value,disabled,editing:false,note});
}

function updateFanSliderUI(fanId, value) {
    const slider = document.getElementById(`fan-slider-${fanId}`);
    if (!slider || slider.inert || fanModeChanges.has(fanId)) return;
    const speed = Number(value);
    fanSpeedDrafts.set(fanId, { value: speed });
    syncFanDutyControls(slider, speed, false, t('fan.draftSetting', { speed }));
}

function restoreFanDuty(id, value) {
    fanSpeedDrafts.delete(id);
    const slider = document.getElementById(`fan-slider-${id}`);
    if (slider && !slider.inert) syncFanDutyControls(slider, value);
}

// A button or slider takes precedence over the change/blur caused by that pointer.
document.addEventListener('pointerdown', event => {
    const number = document.activeElement;
    if (!number?.matches('.fan-duty-num') || !event.target.closest('button, [role="button"], a[href], .fan-slider')) return;
    const id = Number(number.closest('.fan-card').dataset.fanId);
    if (fanSpeedDrafts.get(id)?.text != null) restoreFanDuty(id, getCurrentFanRequestedDuty(id));
}, true);

function commitFanNumber(id, input) {
    const draft = fanSpeedDrafts.get(id);
    if (draft?.text == null) return;
    const speed = input.valueAsNumber;
    if (!input.validity.valid || draft.text === '') {
        if (!input.validity.valid) showToast(t('fan.dutyRange'), 'warning');
        restoreFanDuty(id, getCurrentFanRequestedDuty(id));
        return;
    }
    // A typed stop still needs consent. Keep the requested duty on the
    // slider while the dialog is open. A drag already owns its own preview.
    const prior=getCurrentFanRequestedDuty(id);
    if(speed===0&&prior>0){
        fanSpeedDrafts.set(id,{value:prior,pendingStop:true});
        syncFanDutyControls(document.getElementById(`fan-slider-${id}`),prior);
    }else{
        fanSpeedDrafts.set(id,{value:speed});
        syncFanDutyControls(document.getElementById(`fan-slider-${id}`),speed);
    }
    void setFanSpeed(id,speed);
}

// 更新服务列表
function updateServiceList(data) {
    if (Array.isArray(data?.services)) Tianshan.resources.services({rows:data.services});
}
function showServicesModal(){ Tianshan.resources.services({open:true}); }
function hideServicesModal(){ Tianshan.resources.services({open:false}); }

/**
 * 应用测试温度
 */
async function applyTestTemp() {
    if (activeFanWritePromise) return;
    const input = document.getElementById('fan-test-temp');
    const temp = parseFloat(input?.value);

    if (isNaN(temp) || temp < 0 || temp > 100) {
        showToast((typeof t === 'function' ? t('fan.enterValidTemp') : '请输入有效温度 (0-100 °C)'), 'warning');
        return;
    }

    await runFanWriteGate(async () => {
        try {
            const result = await api.call('temp.manual', { temperature: temp }, 'POST');

            if (result.code === 0) {
                showToast((typeof t === 'function' ? t('fan.testTempSet', { temp }) : `测试温度已设置为 ${temp} °C`), 'success');
                syncFanTestChip(temp);
                await refreshFans();
            } else {
                reportFailure({ op: 'fan.settest', result, write: true });
            }
        } catch (e) {
            console.error('设置测试温度失败:', e);
            reportFailure({ op: 'fan.settest', error: e, write: true });
        }
    });
}

/**
 * 清除测试温度（恢复正常模式）
 */
async function clearTestTemp() {
    if (activeFanWritePromise) return;
    await runFanWriteGate(async () => {
        try {
            const result = await api.call('temp.select', { source: 'variable' }, 'POST');

            if (result.code === 0) {
                showToast((typeof t === 'function' ? t('fan.testTempCleared') : '测试温度已清除，恢复正常模式'), 'success');
                const input = document.getElementById('fan-test-temp');
                if (input) input.value = '';
                syncFanTestChip(null);
                await refreshFans();
            } else {
                reportFailure({ op: 'fan.cleartest', result, write: true });
            }
        } catch (e) {
            console.error('清除测试温度失败:', e);
            reportFailure({ op: 'fan.cleartest', error: e, write: true });
        }
    });
}

function getCurrentFanRequestedDuty(id) {
    const pending = fanSpeedWrites.get(id);
    if (pending) return pending.requested;
    const snap = getKnownFanSnapshot(id);
    if (snap) {
        if (typeof snap.requested_duty === 'number' && Number.isFinite(snap.requested_duty)) {
            return Math.max(0, Math.min(100, Math.round(snap.requested_duty)));
        }
        if (snap.mode === 'off') return 0;
        return snap.duty;
    }
    return 0;
}

async function setFanSpeed(id, speed) {
    if (!isPrimaryFanId(id)) {
        console.warn('Ignored non-primary fan speed write:', id);
        return;
    }
    const slider = document.getElementById(`fan-slider-${id}`);
    if (!slider || slider.inert || fanModeChanges.has(id)) return;
    const requested = Number(speed);
    if (requested === 0 && getCurrentFanRequestedDuty(id) > 0) {
        if (fanStopConfirmations.has(id)) return;
        const stop = new AbortController();
        fanStopConfirmations.set(id, stop);
        try {
            const confirmed = await submitAfterSlide(t('fanPage.stopConfirmBody'), {
                home:'standard',
                title: t('fanPage.stopConfirmTitle'),
                primary: t('fanPage.stopConfirmAction'),
                tone: 'danger',
                slide: t('ui.slideStopFan'),
                signal: stop.signal
            },()=>{
                if(fanSpeedDrafts.get(id)?.pendingStop){
                    fanSpeedDrafts.set(id,{value:requested});
                    syncFanDutyControls(slider,requested);
                }
                return writeFanDuty(id,requested);
            });
            if (stop.signal.aborted) return;
            if (!confirmed) {
                restoreFanDuty(id, getCurrentFanRequestedDuty(id));
                return;
            }
            return;
        } finally {
            fanStopConfirmations.delete(id);
        }
    }

    return writeFanDuty(id,requested);
}

async function writeFanDuty(id,requested) {
    const draft = fanSpeedDrafts.get(id);
    // Send each explicit edit immediately. Only the latest owns the feedback,
    // while a mode change still waits for every outstanding write.
    const write = api.fanSet(id, requested);
    const done = Promise.allSettled([fanSpeedWrites.get(id)?.done, write]);
    const submission = {requested, done};
    fanSpeedWrites.set(id, submission);
    try {
        const result = await write;
        const accepted=result?.code===0 && !(result.httpStatus>=400);
        if (!accepted) {
            console.error('fan.set rejected', result);
            reportFailure({ op: 'fan.setspeed', params: { id }, result, endpoint: 'fan.set', write: true });
        } else if (fanSpeedWrites.get(id) === submission) {
            showToast(t(result.data?.enabled === false ? 'fan.settingDisabled' : 'fan.speedSet', { id, speed: requested }), 'success');
        }
        if (fanSpeedDrafts.get(id) === draft) fanSpeedDrafts.delete(id);
        if (!fanModeChanges.has(id)) await refreshFans();
        return accepted;
    } catch (e) {
        console.error('fan.set result unavailable', e);
        if (fanSpeedDrafts.get(id) === draft) fanSpeedDrafts.delete(id);
        if (e instanceof ApiOperationError && e.code !== undefined && !e.uncertain) {
            reportFailure({ op: 'fan.setspeed', params: { id }, error: e, endpoint: 'fan.set', write: true });
            if (!fanModeChanges.has(id)) await refreshFans();
            return;
        }
        reportFailure({ op: 'fan.setspeed', params: { id }, error: e, endpoint: 'fan.set', write: true }, { type: 'warning' });
        if (fanSpeedWrites.get(id) === submission && !fanModeChanges.has(id)) {
            fanStatusRead?.skipFans.add(id);
            markFanOutputsUnknown(id);
        }
    } finally {
        void done.then(() => {
            if (fanSpeedWrites.get(id) === submission) fanSpeedWrites.delete(id);
        });
    }
}

async function setFanUiMode(id, uiMode) {
    if (!isPrimaryFanId(id)) {
        console.warn('Ignored non-primary fan UI mode write:', id);
        return;
    }
    if (fanModeBusy(id)) return;
    const snap = getKnownFanSnapshot(id);
    const capability = fanAcceptedFans.get(id)?.tti_capable;
    const curUiMode = snap ? resolveFanUiMode(snap) : null;
    if (uiMode === 'manual') {
        if (curUiMode === 'manual') return; // 已在手动（含 off / manual / curve）时不改写后端状态
        const sub = fanManualSubModes.get(id) === 'curve' ? 'curve' : 'manual';
        await setFanMode(id, sub);
        return;
    }
    if (uiMode === 'smart') {
        await setFanMode(id, 'auto', capability === true ? false : undefined);
        return;
    }
    if (uiMode === 'tti') {
        if (capability !== true) {
            showToast(t(capability === false ? 'fanPage.ttiUnsupported' : 'fanPage.ttiCapabilityUnknown'), 'warning');
            return;
        }
        await setFanMode(id, 'auto', true);
    }
}

async function setFanManualSub(id, sub) {
    if (!isPrimaryFanId(id)) {
        console.warn('Ignored non-primary fan manual sub write:', id);
        return;
    }
    if (fanModeBusy(id) || sub !== 'fixed') return;
    fanManualSubModes.set(id, 'fixed');
    await setFanMode(id, 'manual');
}

async function setFanMode(id, mode, ttiEnabled = undefined) {
    if (!isPrimaryFanId(id)) {
        console.warn('Ignored non-primary fan mode write:', id);
        return;
    }
    if (fanModeBusy(id)) return;
    const tti = mode === 'auto' && ttiEnabled === true;
    if (tti && fanAcceptedFans.get(id)?.tti_licensed !== true) {
        await explainTtiLicense(id);
        return;
    }
    try {
        await writeFanMode(id, mode, ttiEnabled);
        if (mode === 'auto' && ttiEnabled === true) {
            showToast(t('fanPage.ttiSelected', { id }), 'success');
        } else {
            const label = t({ off: 'common.disabled', manual: 'common.manual', auto: 'fanPage.modeSmart', curve: 'fan.curve' }[mode]);
            showToast(t('fan.modeSwitch', { id, mode: label }), 'success');
        }
    } catch (e) {
        if (tti && (e.rawMessage || e.message) === 'tti_license_required') await explainTtiLicense(id);
        else reportFanModeFailure(e);
    }
}

async function explainTtiLicense(id) {
    const current = capturePageValidity();
    const trigger = document.activeElement;
    let status;
    try {
        const info = await licenseRequest('status');
        status = info.identity?.status;
    } catch (_) { /* A read error is not proof of a missing license. */ }
    if (!current()) return;
    const known = fanAcceptedFans.get(id)?.tti_licensed === false;
    const message = !known || !['registered','unregistered'].includes(status) ? 'ttiStatusFailed' :
        status === 'registered' ? 'ttiUnlicensed' : 'ttiDeviceInactive';
    const retry = message === 'ttiStatusFailed';
    const proceed = await confirmAction(t('fanPage.' + message + 'Body'), {
        home:'standard', title: t('fanPage.' + message + 'Title'),
        primary: t(retry ? 'fanPage.ttiStatusRecheck' : 'fanPage.ttiUnlicensedGo'),
        trapFocus: true
    });
    if (!current()) return;
    if (!proceed) trigger?.focus({preventScroll:true});
    else if (retry) await refreshFans();
    else router.navigate('/security?focus=license');
}

async function writeFanMode(id, mode, ttiEnabled = undefined) {
    if (!isPrimaryFanId(id)) {
        return Promise.reject(pageFailure('invalid_request'));
    }
    const payload = { id, mode };
    if (typeof ttiEnabled === 'boolean') payload.tti_enabled = ttiEnabled;
    return withFanModeChange(id, async () =>
        requireApiSuccess(await api.call('fan.mode', payload, 'POST'), 'fan.mode'));
}

// Both explicit mode selection and full imports replace the current controller.
async function withFanModeChange(id, write) {
    if (fanModeBusy(id)) throw pageFailure('busy');
    const pageCurrent = capturePageValidity();
    const container = document.getElementById('fans-grid');
    fanModeChanges.set(id, 'writing');
    fanStatusRead?.skipFans.add(id);
    endFanEdit(id);
    const card = container?.querySelector(`.fan-card[data-fan-id="${id}"]`);
    if(card)Tianshan.patchFan(id,{modeBusy:true,disabled:true,note:'',editing:false});
    try {
        await fanSpeedWrites.get(id)?.done;
        return await write();
    } finally {
        if (container && pageCurrent() && document.getElementById('fans-grid') === container) {
            fanModeChanges.set(id, 'confirming');
            await refreshFans();
        } else {
            fanModeChanges.delete(id);
        }
    }
}

function reportFanModeFailure(error, op = 'fan.setmode') {
    if (error.data?.applied === true && error.data.persisted === false) {
        console.warn('fan.mode applied without saving', error);
        showToast(t('fan.modeAppliedNotSaved'), 'warning');
    } else {
        reportFailure({op, error, write: true});
    }
}

function markFanOutputsUnknown(id = null) {
    const container = document.getElementById('fans-grid');
    if (!container) return;
    // An unavailable read invalidates live output, not the device's capabilities.
    if (id === null) {
        clearTimeout(fanHorizonTimer);
        fanAcceptedMeta = null;
    }
    for (const [fanId, fan] of fanAcceptedFans) {
        if (id !== null && id !== fanId) continue;
        endFanEdit(fanId);
        fanHorizonClock.delete(fanId);
        fanAcceptedFans.set(fanId, makeUnknownFanState(fan, fanId));
    }
    fanLatestTempData = rebuildFanLatestTempData();
    const cards = container.querySelectorAll('.fan-card');
    if (id === null && !cards.length) {
        Tianshan.renderFans('unavailable');
        return;
    }
    for (const card of cards) {
        const fanId=Number(card.dataset.fanId);
        if(id!==null&&id!==fanId)continue;
        const fan=fanAcceptedFans.get(fanId);
        if(fan)Tianshan.patchFan(fanId,fanPresentation(fan,null,fanThermalHistory.get(fanId),fanLatestTempData));
    }
}

async function refreshFans(refreshCurves = false) {
    const pageCurrent = capturePageValidity();
    const container = document.getElementById('fans-grid');
    if (!container) return;
    // A write only invalidates the older snapshot for the fan it touched.
    const read = {skipFans: new Set()};
    fanStatusRead = read;
    let data;
    try {
        data = requireApiSuccess(await api.fanStatus(), 'fan.status').data;
    } catch (e) {
        console.error('fan.status unavailable:', e);
    }
    if (fanStatusRead !== read) return;
    fanStatusRead = null;
    for (const [id, phase] of fanModeChanges) {
        if (phase === 'writing' || read.skipFans.has(id)) continue;
        if (Array.isArray(data?.fans)) fanModeChanges.delete(id);
        else fanModeChanges.set(id, 'unconfirmed');
    }
    if (!pageCurrent() || document.getElementById('fans-grid') !== container) return;
    if (refreshCurves) {
        for (const [id, fan] of fanAcceptedFans) {
            if (fan.mode === 'curve') void ensureFanCurveSummaryLoaded(id, true);
        }
    }
    // After a push, retain its membership and common temperature. A read may
    // still own the mode confirmation of another fan in the same response.
    if (read.hasDashboard) {
        const ids = fanAcceptedOrder.filter(id => isPrimaryFanId(id) && !read.skipFans.has(id));
        if (!ids.length) return;
        if (!Array.isArray(data?.fans)) {
            ids.forEach(id => markFanOutputsUnknown(id));
            return;
        }
        const reply = new Map(extractPrimaryFan(data.fans).map(f => [f.id, f]));
        const fans = fanAcceptedOrder.filter(isPrimaryFanId).map(id => read.skipFans.has(id) ? fanAcceptedFans.get(id) : reply.get(id)).filter(Boolean);
        data = {...fanAcceptedMeta, fans};
    }
    updateFanInfo(data, false, read.skipFans);
}

/*===========================================================================*/
/*                          风扇曲线管理                                       */
/*===========================================================================*/

// 已确认的服务端温度变量绑定基准（仅由 temp.bind POST 查询成功或写入确认更新，取消/未保存编辑绝不污染）
let fanConfirmedBindings = null;
let fanTempSourceState = null;
function formatTempSourceDisplay(state) {
    const s = state || {};
    let statusText = t('fanPage.unbound');
    let statusClass = 'state';
    if (s.statusKind === 'stale') {
        statusText = t('fanPage.boundVarsStale', { count: s.bindCount });
        statusClass = 'state warn';
    } else if (s.statusKind === 'partial_stale') {
        statusText = t('fanPage.boundVarsPartialStale', { fresh: s.validCount, count: s.positiveCount });
        statusClass = 'state warn';
    } else if (s.statusKind === 'invalid') {
        statusText = t('fanPage.boundVarsInvalid', { count: s.bindCount });
        statusClass = 'state warn';
    } else if (s.statusKind === 'ok') {
        statusText = t('fanPage.boundVarCount', { count: s.bindCount });
        statusClass = 'state ok';
    }
    let tempText = FAN_TEMPERATURE_UNKNOWN;
    let tempColor = '';
    if (typeof s.tempC === 'number') {
        tempText = `${s.tempC.toFixed(1)}${CELSIUS_SUFFIX}`;
        tempColor = s.tempWarn ? 'var(--warn)' : '';
    } else if (s.tempKind === 'stale') {
        tempText = t('fanPage.boundVarsStaleShort');
        tempColor = 'var(--warn)';
    } else if (s.tempKind === 'partial_stale') {
        tempText = t('fanPage.boundVarsPartialStale', { fresh: s.validCount, count: s.positiveCount });
        tempColor = 'var(--warn)';
    } else if (s.tempKind === 'invalid') {
        tempText = t('fanPage.boundVarsInvalidShort');
        tempColor = 'var(--warn)';
    } else if (s.tempKind === 'error') {
        tempText = '??' + CELSIUS_SUFFIX;
        tempColor = 'var(--bad)';
    }
    return { tempText, tempColor, statusText, statusClass };
}
// 可用变量列表缓存（加载后填充）
let availableTempVars = [];

function utf8ByteLength(str) {
    const s = String(str ?? '');
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s).length;
    return unescape(encodeURIComponent(s)).length;
}

function parseStrictFiniteNumber(raw) {
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
    if (typeof raw === 'string' && raw.trim() !== '') {
        const n = Number(raw);
        return Number.isFinite(n) ? n : NaN;
    }
    return NaN;
}

function normalizeTempBindings(list) {
    return (list || []).map(b => ({
        name: String(b?.name ?? '').trim(),
        weight: Math.round(Math.max(0, Math.min(1, Number(b?.weight))) * 1000) / 1000
    }));
}

function cloneConfirmedTempBindings() {
    if (!Array.isArray(fanConfirmedBindings)) return [];
    return fanConfirmedBindings.map(b => ({
        name: String(b.name || ''),
        weight: Number(b.weight ?? 1.0),
        weightRaw: String(b.weight ?? 1.0)
    }));
}

function validateRawTempBindings(rawList) {
    if (!Array.isArray(rawList)) return { ok: false, message: t('fanPage.incompleteVarBinding') };
    if (rawList.length === 0) {
        return { ok: true, variables: [], sig: '[]' };
    }
    if (rawList.length > 8) {
        return { ok: false, message: t('fanPage.maxBoundVars', { max: 8 }) };
    }
    const parsed = [];
    for (const row of rawList) {
        const name = String(row?.name ?? '').trim();
        if (!name) {
            return { ok: false, message: t('fanPage.incompleteVarBinding') };
        }
        if (utf8ByteLength(name) >= 64) {
            return { ok: false, message: t('fanPage.incompleteVarBinding') };
        }
        const rawW = row?.weightRaw !== undefined ? row.weightRaw : row?.weight;
        const w = parseStrictFiniteNumber(rawW);
        if (!Number.isFinite(w) || w < 0 || w > 1) {
            return { ok: false, message: t('fanPage.invalidWeightError') };
        }
        parsed.push({ name, weight: w });
    }
    const normalized = normalizeTempBindings(parsed);
    const hasPositive = normalized.some(b => b.weight > 0.001);
    const sum = normalized.reduce((acc, b) => acc + b.weight, 0);
    if (!hasPositive || sum <= 0.001) {
        return { ok: false, message: t('fanPage.weightSumWarning', { sum: sum.toFixed(2) }) };
    }
    return { ok: true, variables: normalized, sig: JSON.stringify(normalized) };
}

function syncTempSourceReadout(display, modalRoot = document) {
    const statusEl = modalRoot.querySelector('#variable-bind-status');
    const tempEl = modalRoot.querySelector('#fan-curve-temp-current');
    const hasReading = /\d|\?/.test(display.tempText || '');
    if (statusEl) {
        statusEl.textContent = hasReading ? '' : display.statusText;
        statusEl.className = display.statusClass + (hasReading ? ' is-dot-only' : '');
    }
    if (tempEl) {
        tempEl.textContent = hasReading ? display.tempText : '';
        tempEl.style.color = display.tempColor || '';
        tempEl.style.display = hasReading ? '' : 'none';
    }
}

function syncFanTestChip(tempVal) {
    const chip = document.getElementById('fan-test-active-chip');
    if (!chip) return;
    if (typeof tempVal === 'number' && Number.isFinite(tempVal)) {
        chip.textContent = t('fanPage.tempTestActive', { temp: tempVal.toFixed(1) });
        chip.style.display = '';
        const fold = chip.closest('.fan-debug-fold');
        if (fold) fold.open = true;
    } else {
        chip.textContent = '';
        chip.style.display = 'none';
    }
}

function setFanConfirmedBindingsState(next){ fanConfirmedBindings=next; return next; }

function setFanTempSourceState(next){ fanTempSourceState=next; return next; }

function setAvailableTempVarsState(next){ availableTempVars=next; return next; }

export {
    CELSIUS_SUFFIX, FAN_PRIMARY_ID, FAN_TEMPERATURE_UNKNOWN, FAN_THERMAL_GAP_MS, FAN_THERMAL_HIST_MS,
    FAN_THERMAL_KEEP_MS, FAN_THERMAL_PRED_MS, TTI_HORIZON_MAX_AGE_S, activeFanWritePromise,
    applyTestTemp, availableTempVars, calcMiniCurveDuty, clearFanSnapshots, clearTestTemp,
    cloneConfirmedTempBindings, closeFanAutoHelpModal, commitFanNumber, computeEffectiveHorizonAgeS,
    disposeFanPanel, endFanEdit, ensureFanCurveSummaryLoaded, ensureFanPlotResizeObserver,
    explainTtiLicense, extractPrimaryFan, fanAcceptedFans, fanAcceptedMeta, fanAcceptedOrder,
    fanCardTemperature, fanChart, fanConfirmedBindings, fanHorizonClock, fanHorizonTimer,
    fanLastChartArgs, fanLatestTempData, fanLoadedCurves, fanManualSubModes, fanModeBusy,
    fanModeChanges, fanOutputKnown, fanPlotResizeObserver, fanPlotResizeRaf, fanPlotSyncRaf,
    fanPresentation, fanSpeedDrafts, fanSpeedWrites, fanStatusRead, fanStopConfirmations,
    fanTempSourceState, fanThermalHistory, formatTempSourceDisplay, getCurrentFanRequestedDuty,
    getFanChartColors, getKnownFanSnapshot, getTtiCardView, hideServicesModal, isPrimaryFanId,
    makeUnknownFanState, markFanOutputsUnknown, measureFanPlotBox, normalizeTempBindings,
    observedFanPlots, parseStrictFiniteNumber, rebuildFanLatestTempData, recordFanThermalSample,
    refreshFans, reloadFanCurveSummary, reportFanModeFailure, resolveFanThermalReading,
    resolveFanUiMode, resolveTtiHorizon, restoreFanDuty, runFanWriteGate, scheduleFanHorizonExpiry,
    scheduleFanPlotSvgSync, setAvailableTempVarsState, setFanConfirmedBindingsState, setFanManualSub,
    setFanMode, setFanModeButtonsBusy, setFanSpeed, setFanTempSourceState, setFanUiMode,
    showFanAutoHelpModal, showFanModeHelpModal, showServicesModal, stopFanPlotResizeObserver,
    syncFanDutyControls, syncFanPlotSvgSizes, syncFanTestChip, syncTempSourceReadout, updateFanInfo,
    updateFanSliderUI, updateServiceList, utf8ByteLength, validateRawTempBindings, withFanModeChange,
    writeFanDuty, writeFanMode
}
