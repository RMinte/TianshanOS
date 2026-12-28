import { capturePageValidity } from "../config/store.js"
import { animateSheetHeight } from "../shared/controls.js"
import { refreshSystemPage } from "../system/dashboard.js"
import {
    CELSIUS_SUFFIX, FAN_PRIMARY_ID, activeFanWritePromise, applyTestTemp, availableTempVars,
    clearTestTemp, cloneConfirmedTempBindings, fanConfirmedBindings, fanLatestTempData, fanLoadedCurves,
    fanManualSubModes, fanTempSourceState, formatTempSourceDisplay, getFanChartColors, isPrimaryFanId,
    normalizeTempBindings, parseStrictFiniteNumber, refreshFans, reloadFanCurveSummary,
    reportFanModeFailure, runFanWriteGate, setAvailableTempVarsState, setFanConfirmedBindingsState,
    setFanTempSourceState, syncTempSourceReadout, validateRawTempBindings, withFanModeChange,
    writeFanMode
} from "./telemetry.js"
import { confirmAction, failureText, reportFailure, showToast } from "../shared/feedback.js"

// 存储当前编辑的风扇曲线配置
let fanCurveConfig = {
    fanId: FAN_PRIMARY_ID,
    hysteresis: 3.0,
    minInterval: 2000,
    minDuty: 20,
    maxDuty: 100,
    curve: [
        { temp: 30, duty: 30 },
        { temp: 50, duty: 60 },
        { temp: 70, duty: 100 }
    ]
};

/**
 * 显示风扇曲线管理模态框
 */
let fanCurveModalOwner = null;
let fanCurveHasDeviceSnapshot = false;
const exportingFanIds = new Set(); // Fan 0 SD backup lock shared across modal reopens.

function fanCurveModalCurrent(owner) {
    return owner && fanCurveModalOwner === owner && owner.phase !== 'closed' &&
        owner.modal.isConnected && owner.pageCurrent();
}

function fanCurveReadCurrent(owner, group, request) {
    return fanCurveModalCurrent(owner) && owner[group] === request;
}

function canExportFanConfig(owner) {
    return owner.kind === 'settings' && owner.curveLoaded && !activeFanWritePromise && !exportingFanIds.has(owner.fanId);
}

function updateFanCurveControls(owner) {
    if (!fanCurveModalCurrent(owner)) return;
    const writing = owner.phase === 'writing' || owner.phase === 'waiting' || !!activeFanWritePromise;
    Tianshan.fanEditor({writing,loadingLimits:owner.curveLoading,loadingBindings:owner.bindingLoading,
        exportable:canExportFanConfig(owner)});
}

function openFanPanel(kind){
    const limits={min_duty:fanCurveConfig.minDuty,max_duty:fanCurveConfig.maxDuty,
        hysteresis:fanCurveConfig.hysteresis,min_interval:fanCurveConfig.minInterval};
    const test=fanLatestTempData?.temp_manual===true&&typeof fanLatestTempData.temperature==='number'?fanLatestTempData.temperature:'';
    const actions={close:closeFanCurveModal,apply:kind==='curve'?applyFanCurve:applyFanSettings,
        addPoint:addCurvePoint,removePoint:removeCurvePoint,changePoint:updateCurvePoint,
        help:showTempSourceHelpModal,addBinding:addTempVarBinding,removeBinding:removeTempVarBinding,
        name:updateTempVarName,weight:updateTempVarWeight,changeLimit:onFanLimitInput,test:applyTestTemp,clear:clearTestTemp,
        importFile:importFanCurveConfig,exportFile:exportFanCurveConfig,cancelImport:cancelFanImport,applyImport:applyFanImport};
    Tianshan.fanEditor({form:{kind,limits,test,reading:formatTempSourceDisplay(fanTempSourceState),actions},
        points:fanCurveConfig.curve.map(p=>({...p}))});
    return document.getElementById('fan-'+kind+'-modal');
}

function fanCurveDraftNotice() {
    if (!fanCurveHasDeviceSnapshot) return t('modalSettings.defaults');
    return t('modalSettings.fanDraft', { id: FAN_PRIMARY_ID });
}

function acceptFanLimits(cfg) {
    const fields = {min_duty: 'minDuty', max_duty: 'maxDuty', hysteresis: 'hysteresis', min_interval: 'minInterval'};
    for (const [key, field] of Object.entries(fields)) {
        if (typeof cfg[key] === 'number') fanCurveConfig[field] = cfg[key];
    }
}

function acceptFanConfig(fanId, cfg) {
    if (cfg.curve && cfg.curve.length >= 2) {
        fanCurveConfig.curve = cfg.curve.map(point => ({...point}));
        fanLoadedCurves.set(fanId, {curve: cfg.curve});
    }
    acceptFanLimits(cfg);
    fanCurveHasDeviceSnapshot = true;
}

function getFanLimitBaseline(owner, field) {
    return owner.serverLimits?.[field] ?? owner.initialLimits?.[field];
}

function onFanLimitInput(field, inputEl) {
    const owner = fanCurveModalOwner;
    if (!fanCurveModalCurrent(owner) || owner.kind !== 'settings' || owner.curveLoading) return;
    const raw = inputEl?.value;
    const val = parseStrictFiniteNumber(raw);
    const base = getFanLimitBaseline(owner, field);
    if (Number.isFinite(val) && typeof base === 'number' && Math.abs(val - base) < 1e-9) {
        owner.dirtyLimitFields.delete(field);
    } else {
        owner.dirtyLimitFields.add(field);
    }
}

async function waitForFanWriteThenLoad(owner, loadFn) {
    const status = owner.modal.querySelector('#fan-curve-load-status');
    while (activeFanWritePromise) {
        owner.phase = 'waiting';
        if (status) status.textContent = t('modalSettings.loading');
        updateFanCurveControls(owner);
        await activeFanWritePromise.catch(() => {});
        if (!fanCurveModalCurrent(owner)) return;
    }
    if (!fanCurveModalCurrent(owner)) return;
    owner.phase = 'loading';
    loadFn();
}

async function loadFanCurveConfig(owner, fanId = FAN_PRIMARY_ID) {
    if (!isPrimaryFanId(fanId)) return;
    if (!fanCurveModalCurrent(owner)) return;
    const request = owner.curveRequest = Symbol('curve');
    clearTimeout(owner.curveLoadingTimer);
    owner.curveLoadingTimer = null;
    owner.fileRequest = null;
    owner.fanId = FAN_PRIMARY_ID;
    owner.curveLoading = true;
    owner.curveLoaded = false;
    owner.phase = 'loading';
    fanCurveConfig.fanId = FAN_PRIMARY_ID;
    const status = owner.modal.querySelector('#fan-curve-load-status');
    owner.curveLoadingTimer = setTimeout(() => {
        if (fanCurveReadCurrent(owner, 'curveRequest', request) && owner.curveLoading && status) {
            status.textContent = t('modalSettings.loading');
        }
    }, 150);
    updateFanCurveControls(owner);
    try {
        const result = await api.call('fan.config', { id: FAN_PRIMARY_ID }, 'GET');
        if (!fanCurveReadCurrent(owner, 'curveRequest', request)) return;
        clearTimeout(owner.curveLoadingTimer);
        owner.curveLoadingTimer = null;
        if (result.code !== 0 || !result.data) {
            if (status) status.textContent = fanCurveDraftNotice();
            return;
        }
        const cfg = result.data;
        acceptFanConfig(FAN_PRIMARY_ID, cfg);
        owner.serverLimits = {
            min_duty: fanCurveConfig.minDuty,
            max_duty: fanCurveConfig.maxDuty,
            hysteresis: fanCurveConfig.hysteresis,
            min_interval: fanCurveConfig.minInterval
        };
        owner.initialLimits = { ...owner.serverLimits };
        if (owner.dirtyLimitFields) owner.dirtyLimitFields.clear();
        owner.retryLimitFields?.clear();
        const hEl = owner.modal.querySelector('#fan-settings-hysteresis');
        if (hEl) hEl.value = fanCurveConfig.hysteresis;
        const iEl = owner.modal.querySelector('#fan-settings-interval');
        if (iEl) iEl.value = fanCurveConfig.minInterval;
        const minEl = owner.modal.querySelector('#fan-settings-min-duty');
        if (minEl) minEl.value = fanCurveConfig.minDuty;
        const maxEl = owner.modal.querySelector('#fan-settings-max-duty');
        if (maxEl) maxEl.value = fanCurveConfig.maxDuty;
        owner.curveLoaded = true;
        if (owner.modal.querySelector('#fan-curve-points')) refreshCurveEditor();
        if (status) status.textContent = '';
    } catch (error) {
        if (!fanCurveReadCurrent(owner, 'curveRequest', request)) return;
        clearTimeout(owner.curveLoadingTimer);
        owner.curveLoadingTimer = null;
        console.warn('加载风扇配置失败:', error);
        if (status) status.textContent = fanCurveDraftNotice();
    } finally {
        if (fanCurveReadCurrent(owner, 'curveRequest', request)) {
            clearTimeout(owner.curveLoadingTimer);
            owner.curveLoadingTimer = null;
            owner.curveLoading = false;
            owner.phase = 'ready';
            updateFanCurveControls(owner);
        }
    }
}

/**
 * 显示温控源与多传感器加权说明弹窗
 */
let tempSourceHelpReturnFocus = null;
function showTempSourceHelpModal() {
    closeTempSourceHelpModal(false);

    tempSourceHelpReturnFocus = {
        parentOwner: fanCurveModalOwner,
        triggerEl: typeof document !== 'undefined' ? document.activeElement : null
    };

    Tianshan.fanHelp({view:{topic:'temp',close:closeTempSourceHelpModal}});
}

function closeTempSourceHelpModal(restoreFocus = true) {
    if(document.getElementById('fan-temp-help-modal'))Tianshan.fanHelp(null);
    const saved = tempSourceHelpReturnFocus;
    tempSourceHelpReturnFocus = null;
    if (restoreFocus && saved && saved.parentOwner &&
        fanCurveModalOwner === saved.parentOwner &&
        fanCurveModalCurrent(saved.parentOwner) &&
        saved.triggerEl && saved.triggerEl.isConnected &&
        typeof saved.triggerEl.focus === 'function') {
        saved.triggerEl.focus({ preventScroll: true });
    }
}

/**
 * 显示风扇设置模态框（单风扇收敛：仅支持 Fan 0；温控源 + 调速参数 + 折叠温度调试 + 底部统一保存与导入/导出）
 */
async function showFanSettingsModal(fanId = FAN_PRIMARY_ID) {
    if (fanId !== undefined && !isPrimaryFanId(fanId)) {
        console.warn('Ignored non-primary fan settings modal request:', fanId);
        return;
    }
    closeFanCurveModal();

    const modal=openFanPanel('settings');

    const initialDraft = cloneConfirmedTempBindings();
    const owner = fanCurveModalOwner = {
        modal, kind: 'settings', fanId: FAN_PRIMARY_ID,
        phase: activeFanWritePromise ? 'waiting' : 'loading',
        pageCurrent: capturePageValidity(),
        curveLoading: true, curveLoaded: false,
        serverLimits: null,
        initialLimits: {
            min_duty: fanCurveConfig.minDuty,
            max_duty: fanCurveConfig.maxDuty,
            hysteresis: fanCurveConfig.hysteresis,
            min_interval: fanCurveConfig.minInterval
        },
        dirtyLimitFields: new Set(),
        retryLimitFields: new Set(),
        bindingLoading: true, bindingLoaded: false,
        serverBindingsSig: null,
        draftBindings: initialDraft,
        editBindingsSig: JSON.stringify(normalizeTempBindings(initialDraft)),
        failedBinding: null, pendingSelect: false,
        curveLoadingTimer: null, bindingLoadingTimer: null,
        curveRequest: null, bindingRequest: null, bindingReadoutRequest: null, fileRequest: null
    };
    if (typeof router !== 'undefined') router.navigation?.onDispose(() => closeFanCurveModal(owner));
    renderTempVarBindings(owner);
    updateFanCurveControls(owner);

    void waitForFanWriteThenLoad(owner, () => {
        loadTempSourceStatus(owner);
        loadFanCurveConfig(owner, FAN_PRIMARY_ID);
    });
}

// 表单只和上次展示或提交成功的值比较。后台回读只能确认运行态，不能替用户增删变量。
function planFanBindings(owner) {
    if (owner.bindingLoading) return {};
    const draft = validateRawTempBindings(owner.draftBindings);
    if (!draft.ok) return { error: draft.message };
    const changed = draft.sig !== owner.editBindingsSig;
    const failed = owner.failedBinding;
    const matchesRuntime = owner.serverBindingsSig === draft.sig;
    if (!draft.variables.length) {
        // 运行态已空或未知时，不能用第二次空解绑证明上次写入已持久化。
        if (failed?.variables.length === 0 && (matchesRuntime || owner.serverBindingsSig === null)) {
            return { verifyUnbind: true };
        }
        if (changed) return { variables: [], sig: draft.sig };
        // 初始表单为空，撤销一次失败的新建不代表用户要删除设备上的绑定。
        if (failed && !matchesRuntime) return { error: t('fanPage.checkBindings') };
        return {};
    }
    // 保留失败目标要重试持久化。撤销到原值时，若回读也确认原值则无需重写。
    if (changed || (failed && (failed.sig === draft.sig || !matchesRuntime))) {
        return { variables: draft.variables, sig: draft.sig, select: true };
    }
    return { select: owner.pendingSelect };
}

function requireFanWrite(result, endpoint) {
    requireApiSuccess(result, endpoint);
    if (result.data?.applied === false) throw pageFailure('result_unknown');
    if (result.data?.persisted === false) {
        throw pageFailure(endpoint === 'fan.limits' ? 'fan_config_save_failed' : 'result_unknown');
    }
}

async function applyFanSettings() {
    const owner = fanCurveModalOwner;
    if (!fanCurveModalCurrent(owner) || owner.kind !== 'settings' || owner.phase !== 'ready' || owner.curveLoading || activeFanWritePromise) return;

    const limitsFields = new Set([...owner.dirtyLimitFields, ...owner.retryLimitFields]);
    const binding = planFanBindings(owner);
    if (binding.error) {
        showToast(binding.error, 'warning');
        return;
    }

    const hasWrites = limitsFields.size > 0 || !!binding.variables || !!binding.select;
    // 无改动和写入成功共用收尾逻辑，调速成功不能代替解绑确认。
    function finishSave() {
        if (binding.verifyUnbind) {
            showToast(t('fanPage.unbindPersistenceUncertain'), 'warning', 8000);
            // 仅在运行态未知时重新查询，绝不重放空解绑。
            if (owner.serverBindingsSig === null) void loadTempSourceStatus(owner, { readoutOnly: true });
            return;
        }
        if (!hasWrites && !owner.curveLoaded && !owner.bindingLoaded) {
            showToast(fanCurveDraftNotice(), 'warning');
            return;
        }
        if (hasWrites) showToast(t('common.saved'), 'success');
        if (fanCurveModalCurrent(owner)) finishFanPanel(owner);
    }
    if (!hasWrites) return finishSave();

    // 1. 原始表单前置校验（零网络请求）
    let limitsPayload = null;
    if (limitsFields.size > 0) {
        const rawMin = parseStrictFiniteNumber(owner.modal.querySelector('#fan-settings-min-duty')?.value);
        const rawMax = parseStrictFiniteNumber(owner.modal.querySelector('#fan-settings-max-duty')?.value);
        const rawHyst = parseStrictFiniteNumber(owner.modal.querySelector('#fan-settings-hysteresis')?.value);
        const rawInt = parseStrictFiniteNumber(owner.modal.querySelector('#fan-settings-interval')?.value);

        const effMin = limitsFields.has('min_duty') ? rawMin : getFanLimitBaseline(owner, 'min_duty');
        const effMax = limitsFields.has('max_duty') ? rawMax : getFanLimitBaseline(owner, 'max_duty');
        if (limitsFields.has('min_duty') && (!Number.isInteger(rawMin) || rawMin < 0 || rawMin > 100)) {
            showToast(typeof t === 'function' ? t('fanPage.dutyOrderError') : '最小占空比无效', 'error');
            return;
        }
        if (limitsFields.has('max_duty') && (!Number.isInteger(rawMax) || rawMax < 0 || rawMax > 100)) {
            showToast(typeof t === 'function' ? t('fanPage.dutyOrderError') : '最大占空比无效', 'error');
            return;
        }
        if ((limitsFields.has('min_duty') || limitsFields.has('max_duty')) &&
            Number.isFinite(effMin) && Number.isFinite(effMax) && effMin > effMax) {
            showToast(typeof t === 'function' ? t('fanPage.dutyOrderError') : '最小占空比不能大于最大占空比', 'error');
            return;
        }
        if (limitsFields.has('hysteresis') && (!Number.isFinite(rawHyst) || rawHyst < 0 || rawHyst > 20)) {
            showToast(typeof t === 'function' ? t('fanPage.hysteresisRangeError') : '温度迟滞必须在 0-20 °C 范围内', 'error');
            return;
        }
        if (limitsFields.has('min_interval') && (!Number.isInteger(rawInt) || rawInt < 100 || rawInt > 60000)) {
            showToast(typeof t === 'function' ? t('fanPage.intervalRangeError') : '最小间隔必须在 100-60000ms 范围内', 'error');
            return;
        }

        limitsPayload = { id: FAN_PRIMARY_ID };
        if (limitsFields.has('min_duty')) limitsPayload.min_duty = rawMin;
        if (limitsFields.has('max_duty')) limitsPayload.max_duty = rawMax;
        if (limitsFields.has('hysteresis')) limitsPayload.hysteresis = rawHyst;
        if (limitsFields.has('min_interval')) limitsPayload.min_interval = rawInt;
    }

    // 校验产生的新对象就是本次提交的快照，不再从表单或全局缓存读取请求参数。
    const snapshot = { limitsFields: [...limitsFields], limitsPayload, binding };

    owner.fileRequest = null;
    owner.phase = 'writing';

    updateFanCurveControls(owner);

    await runFanWriteGate(async () => {
        updateFanCurveControls(owner);
        let limitsDone = false;
        let bindDone = false;
        let failedOp = 'fanpage.savesettings';
        try {
            // Step 1: 写入改动过的调速字段（不覆盖未修改参数，不切出当前模式）
            if (snapshot.limitsPayload) {
                const result = await api.call('fan.limits', snapshot.limitsPayload, 'POST');
                const confirmed = { ...snapshot.limitsPayload, ...result.data };
                if (result.data?.applied === true) acceptFanLimits(confirmed);
                requireFanWrite(result, 'fan.limits');
                if (result.data?.applied === undefined) acceptFanLimits(confirmed);
                if (fanCurveModalCurrent(owner)) {
                    owner.serverLimits ??= {};
                    for (const f of snapshot.limitsFields) {
                        owner.serverLimits[f] = confirmed[f];
                        owner.dirtyLimitFields.delete(f);
                        owner.retryLimitFields.delete(f);
                    }
                }
                limitsDone = true;
            }

            // Step 2: 写入温控源绑定。旧回读不再有权发布前一次写入的状态。
            if (snapshot.binding.variables) {
                const { variables, sig } = snapshot.binding;
                failedOp = variables.length ? 'fanpage.bind' : 'fanpage.unbind';
                owner.bindingReadoutRequest = null;
                requireFanWrite(await api.call('temp.bind', { variables }, 'POST'), 'temp.bind');
                setFanConfirmedBindingsState(variables.map(v => ({ ...v })));
                if (fanCurveModalCurrent(owner)) {
                    owner.serverBindingsSig = sig;
                    owner.editBindingsSig = sig;
                    owner.bindingLoaded = true;
                    owner.failedBinding = null;
                    owner.pendingSelect = variables.length > 0;
                    owner.modal.querySelector('#temp-source-hint').style.display = 'none';
                }
                bindDone = true;
            }

            // Step 3: 切换首选温控源到 variable（仅绑定非空时）
            if (snapshot.binding.select) {
                failedOp = 'fanpage.bind';
                requireFanWrite(await api.call('temp.select', { source: 'variable' }, 'POST'), 'temp.select');
                if (fanCurveModalCurrent(owner)) owner.pendingSelect = false;
            }

            updateFanCurveControls(owner);
            finishSave();
            await refreshFans();
        } catch (e) {
            updateFanCurveControls(owner);
            console.error('保存风扇设置失败:', e);
            // 参数或权限拒绝发生在设备写入前。其余失败可能已修改运行态。
            const rejected = e?.code === 1 || e?.code === 3;
            if (!rejected && fanCurveModalCurrent(owner)) {
                if (failedOp === 'fanpage.savesettings') {
                    for (const f of snapshot.limitsFields) owner.retryLimitFields.add(f);
                } else if (!bindDone && snapshot.binding.variables) {
                    owner.serverBindingsSig = null;
                    owner.failedBinding = snapshot.binding;
                }
            }
            if (failedOp === 'fanpage.unbind' && !rejected) {
                const warning = t('fanPage.unbindPersistenceUncertain');
                if (fanCurveModalCurrent(owner)) {
                    const hint = owner.modal.querySelector('#temp-source-hint');
                    hint.textContent = warning;
                    hint.style.display = 'inline';
                }
                showToast(failureText({ op: failedOp, error: e, write: true }) + ' ' + warning, 'warning', 8000);
            } else if (limitsDone || bindDone) {
                const detail = failureText({ op: failedOp, error: e, write: true });
                const prefix = t('fanPage.partialSave');
                showToast(prefix + detail, 'warning');
            } else {
                reportFailure({ op: failedOp, error: e, write: true });
            }
            // 刷新运行态，保留表单和未完成步骤。
            void refreshFans();
            if (fanCurveModalCurrent(owner) && !owner.bindingLoading) {
                void loadTempSourceStatus(owner, { readoutOnly: true });
            }
        } finally {
            updateFanCurveControls(owner);
            if (fanCurveModalCurrent(owner)) {
                owner.phase = 'ready';
                updateFanCurveControls(owner);
            }
        }
    });
}

async function showFanCurveModal(fanId = FAN_PRIMARY_ID) {
    if (fanId !== undefined && !isPrimaryFanId(fanId)) {
        console.warn('Ignored non-primary fan curve modal request:', fanId);
        return;
    }
    closeFanCurveModal();

    const modal=openFanPanel('curve');


    const owner = fanCurveModalOwner = {
        modal, kind: 'curve', fanId: FAN_PRIMARY_ID,
        phase: activeFanWritePromise ? 'waiting' : 'loading',
        pageCurrent: capturePageValidity(),
        curveLoading: true, curveLoaded: false, bindingLoading: false,
        curveLoadingTimer: null, bindingLoadingTimer: null,
        curveRequest: null, bindingRequest: null, fileRequest: null
    };
    if (typeof router !== 'undefined') router.navigation?.onDispose(() => closeFanCurveModal(owner));
    updateFanCurveControls(owner);

    void waitForFanWriteThenLoad(owner, () => {
        loadFanCurveConfig(owner, FAN_PRIMARY_ID);
        const drawRequest = owner.curveRequest;
        setTimeout(() => { if (fanCurveReadCurrent(owner, 'curveRequest', drawRequest)) drawCurvePreview(); }, 50);
    });
}

function finishFanPanel(owner) {
    owner.phase = 'closed';
    Tianshan.dismissHomeDialog(owner.modal);
}

/**
 * 关闭风扇曲线模态框
 */
function closeFanCurveModal(owner = fanCurveModalOwner) {
    if (!owner) return;
    clearTimeout(owner.curveLoadingTimer);
    clearTimeout(owner.bindingLoadingTimer);
    owner.phase = 'closed';
    if(fanCurveModalOwner!==owner)return;
    Tianshan.fanEditor(null);
    closeTempSourceHelpModal(false);
    if (fanCurveModalOwner === owner) fanCurveModalOwner=null;
}

function getActiveTempBindings(owner = fanCurveModalOwner) {
    if (owner && owner.kind === 'settings' && Array.isArray(owner.draftBindings)) {
        return owner.draftBindings;
    }
    return [];
}

/**
 * 渲染加权温度变量绑定列表
 */
function renderTempVarBindings(owner = fanCurveModalOwner) {
    const root = owner?.modal || document;
    const container = root.querySelector('#temp-var-bindings-container');
    if (!container) return;
    Tianshan.fanEditor({bindings:getActiveTempBindings(owner).map(b=>({...b})),variables:availableTempVars||[]});
    updateWeightedTempFormula(owner);
}

function addTempVarBinding() {
    const owner = fanCurveModalOwner;
    if (!fanCurveModalCurrent(owner) || owner.kind !== 'settings' || owner.bindingLoading || owner.phase === 'writing' || activeFanWritePromise) return;
    if (owner.draftBindings.length >= 8) {
        showToast(t('fanPage.maxBoundVars', { max: 8 }), 'warning');
        return;
    }
    const defaultWeight = owner.draftBindings.length === 0 ? 1.0 : 0.5;
    owner.draftBindings.push({ name: '', weight: defaultWeight, weightRaw: String(defaultWeight) });
    renderTempVarBindings(owner);
}

/**
 * 删除指定索引的温度变量绑定行
 */
function removeTempVarBinding(index) {
    const owner = fanCurveModalOwner;
    if (!fanCurveModalCurrent(owner) || owner.kind !== 'settings' || owner.bindingLoading || owner.phase === 'writing' || activeFanWritePromise) return;
    if (index >= 0 && index < owner.draftBindings.length) {
        owner.draftBindings.splice(index, 1);
        renderTempVarBindings(owner);
    }
}

/**
 * 更新指定行的变量名
 */
function updateTempVarName(index, name) {
    const owner = fanCurveModalOwner;
    if (!fanCurveModalCurrent(owner) || owner.kind !== 'settings' || owner.bindingLoading || owner.phase === 'writing' || activeFanWritePromise) return;
    if (index >= 0 && index < owner.draftBindings.length) {
        owner.draftBindings[index].name = name;
        updateWeightedTempFormula(owner);
    }
}

/**
 * 更新指定行的权重（保留原始字符串以便校验非法输入，绝不静默归零）
 */
function updateTempVarWeight(index, weight) {
    const owner = fanCurveModalOwner;
    if (!fanCurveModalCurrent(owner) || owner.kind !== 'settings' || owner.bindingLoading || owner.phase === 'writing' || activeFanWritePromise) return;
    if (index >= 0 && index < owner.draftBindings.length) {
        owner.draftBindings[index].weightRaw = String(weight ?? '');
        const parsed = parseStrictFiniteNumber(weight);
        if (Number.isFinite(parsed)) {
            owner.draftBindings[index].weight = Math.max(0, Math.min(1, parsed));
        }
        updateWeightedTempFormula(owner);
    }
}

/**
 * 更新加权温度公式与权重告警展示
 */
function updateWeightedTempFormula(owner = fanCurveModalOwner) {
    const root = owner?.modal || document;
    const warnEl = root.querySelector('#temp-var-weight-warn');
    if (!warnEl) return;
    const list = getActiveTempBindings(owner);

    if (list.length > 0) {
        const parsedWeights = list.map(b => parseStrictFiniteNumber(b.weightRaw !== undefined ? b.weightRaw : b.weight));
        const hasInvalid = parsedWeights.some(w => !Number.isFinite(w) || w < 0 || w > 1);
        if (hasInvalid) {
            warnEl.textContent = t('fanPage.invalidWeightError');
            warnEl.style.display = 'inline';
            return;
        }
        const normalized = normalizeTempBindings(list.map((b, i) => ({ name: b.name, weight: parsedWeights[i] })));
        const sum = normalized.reduce((s, b) => s + b.weight, 0);
        const hasPositive = normalized.some(b => b.weight > 0.001);
        if (!hasPositive || sum <= 0.001 || (list.length > 1 && Math.abs(sum - 1.0) > 0.01)) {
            warnEl.textContent = t('fanPage.weightSumWarning', { sum: sum.toFixed(2) });
            warnEl.style.display = 'inline';
            return;
        }
    }
    warnEl.textContent = '';
    warnEl.style.display = 'none';
}

/**
 * 渲染曲线点列表
 */
function addCurvePoint() {
    if (fanCurveConfig.curve.length >= 10) {
        showToast(typeof t === 'function' ? t('fanPage.maxCurvePoints') : '最多支持 10 个曲线点', 'warning');
        return;
    }

    // 在最后一个点后添加
    const lastPoint = fanCurveConfig.curve[fanCurveConfig.curve.length - 1];
    const newTemp = Math.min(lastPoint.temp + 10, 100);
    const newDuty = Math.min(lastPoint.duty + 10, 100);

    fanCurveConfig.curve.push({ temp: newTemp, duty: newDuty });
    refreshCurveEditor();
}

/**
 * 删除曲线点
 */
function removeCurvePoint(index) {
    if (fanCurveConfig.curve.length <= 2) {
        showToast(typeof t === 'function' ? t('fanPage.minCurvePoints') : '至少需要 2 个曲线点', 'warning');
        return;
    }
    fanCurveConfig.curve.splice(index, 1);
    refreshCurveEditor();
}

/**
 * 更新曲线点
 */
function updateCurvePoint(index, field, value) {
    fanCurveConfig.curve[index][field] = parseFloat(value);
    drawCurvePreview();
}

/**
 * 刷新曲线编辑器
 */
function refreshCurveEditor() {
    // 按温度排序
    fanCurveConfig.curve.sort((a, b) => a.temp - b.temp);

    const container = document.getElementById('fan-curve-points');
    if (container) {
        Tianshan.fanEditor({points:fanCurveConfig.curve.map(p=>({...p}))});
    }
    drawCurvePreview();
}

/**
 * 绘制曲线预览
 */
function drawCurvePreview() {
    const canvas = document.getElementById('fan-curve-canvas');
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const W = canvas.clientWidth, H = canvas.clientHeight;
    if (!W || !H) return;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const pad = { top: 28, right: 20, bottom: 28, left: 46 };
    const pw = W - pad.left - pad.right, ph = H - pad.top - pad.bottom;
    const px = temp => pad.left + Math.max(0, Math.min(100, temp)) / 100 * pw;
    const py = duty => pad.top + ph - Math.max(0, Math.min(100, duty)) / 100 * ph;
    const font = getComputedStyle(document.body).fontFamily || 'system-ui';

    // 网格（20 为一格）+ 坐标轴刻度数字：横轴温度 °C，纵轴转速 %
    const cc = getFanChartColors();
    const isDark = cc.isDark;
    const accent = cc.accent;
    ctx.lineWidth = 1;
    ctx.font = '11px ' + font;
    ctx.fillStyle = cc.label;
    for (let v = 0; v <= 100; v += 20) {
        const x = Math.round(px(v)) + 0.5, y = Math.round(py(v)) + 0.5;
        ctx.strokeStyle = v === 0 ? cc.axisLine : cc.grid;
        ctx.beginPath(); ctx.moveTo(x, pad.top); ctx.lineTo(x, pad.top + ph); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(pad.left + pw, y); ctx.stroke();
        ctx.textAlign = 'center';
        ctx.fillText(v + CELSIUS_SUFFIX, px(v), H - 8);
        ctx.textAlign = 'right';
        ctx.fillText(v + '%', pad.left - 8, py(v) + 4);
    }
    if (fanCurveConfig.curve.length < 2) return;

    // 折线：低于最低点 / 高于最高点时保持水平；下方淡色填充
    const points = [...fanCurveConfig.curve].sort((a, b) => a.temp - b.temp);
    const right = pad.left + pw, base = pad.top + ph;
    ctx.beginPath();
    ctx.moveTo(pad.left, py(points[0].duty));
    points.forEach(pt => ctx.lineTo(px(pt.temp), py(pt.duty)));
    ctx.lineTo(right, py(points[points.length - 1].duty));
    ctx.lineTo(right, base);
    ctx.lineTo(pad.left, base);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, pad.top, 0, base);
    const accentAlpha = (a) => {
        const s = String(accent || '').trim();
        const hex = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
        if (hex) {
            const h = hex[1].length === 3 ? hex[1].split('').map(c => c + c).join('') : hex[1];
            return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`;
        }
        const rgb = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
        if (rgb) return `rgba(${rgb[1]},${rgb[2]},${rgb[3]},${a})`;
        return isDark ? `rgba(77,163,255,${a})` : `rgba(0,122,255,${a})`;
    };
    grad.addColorStop(0, accentAlpha(isDark ? 0.24 : 0.18));
    grad.addColorStop(1, accentAlpha(0));
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(pad.left, py(points[0].duty));
    points.forEach(pt => ctx.lineTo(px(pt.temp), py(pt.duty)));
    ctx.lineTo(right, py(points[points.length - 1].duty));
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // 节点：底色实心 + 蓝圈 + 「温度°/转速%」标注
    const boxes = [];
    const hit = (r) => boxes.some(q => r.x < q.x + q.w && r.x + r.w > q.x && r.y < q.y + q.h && r.y + r.h > q.y);
    points.forEach(pt => {
        const x = px(pt.temp), y = py(pt.duty);
        ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = cc.dotStroke; ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = accent; ctx.stroke();
        const label = `${pt.temp}°/${pt.duty}%`;
        ctx.font = '600 10.5px ' + font;
        const tw = ctx.measureText(label).width, th = 12;
        const tries = [[x + 6 - tw, y - 20, 'right', x + 6], [x - tw / 2, y - 20, 'center', x], [x - 6, y - 20, 'left', x - 6], [x + 6 - tw, y + 8, 'right', x + 6], [x - tw / 2, y + 8, 'center', x]];
        let pick = tries.find(([lx, ly]) => lx >= pad.left - 2 && lx + tw <= right + 6 && ly >= 2 && ly + th <= H - 18 && !hit({ x: lx, y: ly, w: tw, h: th })) || tries[1];
        boxes.push({ x: pick[0], y: pick[1], w: tw, h: th });
        ctx.fillStyle = cc.labelStrong; ctx.textAlign = pick[2];
        ctx.fillText(label, pick[3], pick[1] + 10);
    });
}

/**
 * 加载温度源状态
 */
async function loadTempSourceStatus(owner = fanCurveModalOwner, { readoutOnly = false } = {}) {
    if (!fanCurveModalCurrent(owner)) return;
    if (readoutOnly && owner.bindingLoading) return;
    const reqKey = readoutOnly ? 'bindingReadoutRequest' : 'bindingRequest';
    const request = owner[reqKey] = Symbol(readoutOnly ? 'bindingReadout' : 'binding');
    const hintEl = owner.modal.querySelector('#temp-source-hint');
    if (!readoutOnly) {
        owner.bindingReadoutRequest = null;
        clearTimeout(owner.bindingLoadingTimer);
        owner.bindingLoadingTimer = null;
        owner.bindingLoading = true;
        owner.bindingLoadingTimer = setTimeout(() => {
            if (fanCurveReadCurrent(owner, 'bindingRequest', request) && owner.bindingLoading && hintEl) {
                hintEl.textContent = t('modalSettings.loading');
                hintEl.style.display = 'inline';
            }
        }, 150);
        updateFanCurveControls(owner);
    }
    const [tempSettled, varsSettled, bindSettled] = await Promise.allSettled([
        api.call('temp.status', null, 'GET'),
        api.call('automation.variables.list', { include_value: true, include_meta: false }, 'GET'),
        api.call('temp.bind', null, 'POST')
    ]);
    if (!fanCurveReadCurrent(owner, reqKey, request)) return;
    if (!readoutOnly) {
        clearTimeout(owner.bindingLoadingTimer);
        owner.bindingLoadingTimer = null;
    }

    const nextState = {};
    let readFailed = false;
    if (tempSettled.status === 'fulfilled') {
        const result = tempSettled.value;
        if (result.code !== 0 || !result.data) readFailed = true;
        if (result.code === 0 && result.data) {
            const data = result.data;
            if (typeof data.temperature_c === 'number') {
                nextState.tempC = data.temperature_c;
                nextState.tempWarn = !data.valid;
            }
            const tempEl = owner.modal.querySelector('#fan-curve-temp-current');
            if (tempEl) {
                const temp = data.temperature_c?.toFixed(1) || '--';
                tempEl.textContent = `${temp}${CELSIUS_SUFFIX}`;
                tempEl.style.color = data.valid ? '' : 'var(--warn)';
            }
        }
    } else {
        readFailed = true;
        console.error('获取温度源状态失败:', tempSettled.reason);
        nextState.tempKind = 'error';
        const tempEl = owner.modal.querySelector('#fan-curve-temp-current');
        if (tempEl) {
            tempEl.textContent = '??' + CELSIUS_SUFFIX;
            tempEl.style.color = 'var(--bad)';
        }
    }

    if (varsSettled.status === 'fulfilled') {
        const varsResult = varsSettled.value;
        if (varsResult.code !== 0 || !varsResult.data?.variables) readFailed = true;
        if (varsResult.code === 0 && varsResult.data?.variables) {
            const tempVars = varsResult.data.variables.filter(v => {
                const name = (v.name || '').toLowerCase();
                return v.type === 'float' || v.type === 'double' ||
                    v.type === 'number' || v.type === 'int' ||
                    name.includes('temp') || name.includes('cpu') ||
                    name.includes('gpu') || name.includes('tj');
            });
            setAvailableTempVarsState(tempVars.length > 0 ? tempVars : varsResult.data.variables.filter(v =>
                v.type === 'float' || v.type === 'double' ||
                v.type === 'number' || v.type === 'int' ||
                typeof v.value === 'number'
            ));
        }
    } else {
        readFailed = true;
        console.warn('加载变量列表失败:', varsSettled.reason?.message || varsSettled.reason);
    }

    if (bindSettled.status === 'fulfilled') {
        const bindResult = bindSettled.value;
        if (bindResult.code !== 0 || !bindResult.data) readFailed = true;

        if (bindResult.code === 0 && bindResult.data) {
            const data = bindResult.data;
            const boundVars = data.bound_variables || [];
            let serverList = [];

            if (boundVars.length > 0) {
                serverList = boundVars.map(bv => ({
                    name: bv.name,
                    weight: bv.weight ?? 1.0
                }));
                boundVars.forEach(bv => {
                    if (!bv.name) return;
                    let existing = availableTempVars.find(v => v.name === bv.name);
                    if (!existing) {
                        existing = { name: bv.name, type: typeof bv.value === 'number' ? 'float' : 'unknown' };
                        availableTempVars.push(existing);
                    }
                    if (typeof bv.value === 'number') {
                        existing.value = bv.value;
                    }
                    existing.valid = bv.valid;
                    existing.stale = bv.stale;
                    existing.last_update_ms = bv.last_update_ms;
                    existing.age_ms = bv.age_ms;
                });
            } else if (data.bound_variable) {
                serverList = [{ name: data.bound_variable, weight: 1.0 }];
            }

            const positiveBoundVars = boundVars.filter(bv => (bv.weight ?? 1.0) > 0.001);
            const positiveCount = typeof data.bound_total_count === 'number'
                ? data.bound_total_count : positiveBoundVars.length;
            const validCount = typeof data.bound_valid_count === 'number'
                ? data.bound_valid_count
                : positiveBoundVars.filter(bv => bv.valid === true).length;
            const staleCount = positiveBoundVars.filter(bv => bv.stale === true).length;
            const freshCount = Math.max(0, positiveCount - staleCount);
            const partialStale = data.partial_stale === true ||
                (positiveCount > 0 && validCount < positiveCount);
            const hasWeightedTemp = typeof data.weighted_temp_c === 'number';

            nextState.bindCount = serverList.length;
            nextState.positiveCount = positiveCount;
            nextState.validCount = validCount;
            if (serverList.length > 0) {
                if (positiveCount > 0 && validCount === 0 && staleCount === positiveCount) {
                    nextState.statusKind = 'stale';
                } else if (positiveCount > 0 && partialStale && validCount > 0) {
                    nextState.statusKind = 'partial_stale';
                } else if (positiveCount > 0 && !hasWeightedTemp) {
                    nextState.statusKind = 'invalid';
                } else if (positiveCount === 0) {
                    nextState.statusKind = 'invalid';
                } else {
                    nextState.statusKind = 'ok';
                }
            } else {
                nextState.statusKind = 'unbound';
            }

            if (hasWeightedTemp) {
                nextState.tempC = data.weighted_temp_c;
                nextState.tempWarn = false;
                delete nextState.tempKind;
            } else if (positiveCount > 0) {
                delete nextState.tempC;
                nextState.tempWarn = false;
                if (validCount === 0 && staleCount === positiveCount) {
                    nextState.tempKind = 'stale';
                } else if (partialStale && validCount > 0) {
                    nextState.tempKind = 'partial_stale';
                } else {
                    nextState.tempKind = freshCount === 0 ? 'stale' : 'invalid';
                }
            } else if (typeof data.temperature_c === 'number') {
                nextState.tempC = data.temperature_c;
                nextState.tempWarn = false;
                delete nextState.tempKind;
            }

            const display = formatTempSourceDisplay(nextState);
            syncTempSourceReadout(display, owner.modal);
            setFanTempSourceState(nextState);
            setFanConfirmedBindingsState(normalizeTempBindings(serverList));
            owner.serverBindingsSig = JSON.stringify(fanConfirmedBindings);
            owner.bindingLoaded = true;
            if (!readoutOnly) {
                owner.draftBindings = cloneConfirmedTempBindings();
                owner.editBindingsSig = owner.serverBindingsSig;
                owner.failedBinding = null;
                owner.pendingSelect = false;
            } else if (owner.failedBinding?.variables.length === 0 && hintEl) {
                hintEl.textContent = t(serverList.length ? 'fanPage.unbindRetry' : 'fanPage.unbindPersistenceUncertain');
                hintEl.style.display = 'inline';
            }
        }
    } else {
        readFailed = true;
        console.warn('加载绑定状态失败:', bindSettled.reason?.message || bindSettled.reason);
    }

    if (!fanCurveReadCurrent(owner, reqKey, request)) return;
    if (readoutOnly) return;

    owner.bindingLoading = false;
    if (hintEl) {
        if (readFailed) {
            hintEl.textContent = t('modalSettings.bindingDraft');
            hintEl.style.display = 'inline';
        } else {
            hintEl.textContent = '';
            hintEl.style.display = 'none';
        }
    }
    animateSheetHeight(owner.modal.querySelector('.sheet'), () => renderTempVarBindings(owner));
    updateFanCurveControls(owner);
}

/**
 * 应用风扇曲线（仅支持 Fan 0，纳入全局风扇写入序列化门禁）
 */
async function applyFanCurve(requestedFanId = undefined) {
    if (requestedFanId !== undefined && !isPrimaryFanId(requestedFanId)) {
        console.warn('Ignored non-primary fan curve apply request:', requestedFanId);
        return;
    }
    const owner = fanCurveModalOwner;
    if (!fanCurveModalCurrent(owner) || owner.phase !== 'ready' || owner.curveLoading || activeFanWritePromise) return;
    const fanId = FAN_PRIMARY_ID;

    if (fanCurveConfig.curve.length < 2) {
        showToast(typeof t === 'function' ? t('fanPage.minCurvePoints') : '至少需要 2 个曲线点', 'error');
        return;
    }

    const sortedCurve = fanCurveConfig.curve.map(point => ({ temp: point.temp, duty: point.duty })).sort((a, b) => a.temp - b.temp);

    owner.phase = 'writing';

    updateFanCurveControls(owner);
    await runFanWriteGate(async () => {
        updateFanCurveControls(owner);
        try {
            const curveResult = await api.call('fan.curve', {
                id: fanId,
                curve: sortedCurve
            }, 'POST');

            const applied = curveResult.data?.applied;
            if (applied === false) {
                reloadFanCurveSummary(fanId);
            } else if (curveResult.code === 0 || applied) {
                for (const point of sortedCurve) point.temp = Math.trunc(point.temp * 10) / 10;
                fanLoadedCurves.set(fanId, {curve: sortedCurve});
            }
            requireApiSuccess(curveResult, 'fan.curve');
            fanManualSubModes.set(fanId, 'curve');

            await writeFanMode(fanId, 'curve');

            updateFanCurveControls(owner);
            showToast(typeof t === 'function' ? t('fanPage.curveApplied', { id: fanId }) : `风扇 ${fanId} 曲线已应用并保存`, 'success');
            if (fanCurveModalCurrent(owner)) finishFanPanel(owner);

        } catch (e) {
            updateFanCurveControls(owner);
            console.error('应用曲线失败:', e);
            if (e.operation === 'fan.mode') reportFanModeFailure(e, 'fanpage.applycurve');
            else reportFailure({ op: 'fanpage.applycurve', error: e, write: true });
        } finally {
            updateFanCurveControls(owner);
            if (fanCurveModalCurrent(owner)) {
                owner.phase = 'ready';
                updateFanCurveControls(owner);
            }
        }
    });
}

// v1 uses signed tenths of a degree, truncated toward zero by fan.curve.
function fanConfigProblem(cfg) {
    if (!Array.isArray(cfg?.curve) || cfg.curve.length < 2 || cfg.curve.length > 10)
        return 'fanPage.invalidCurvePoints';
    if (!cfg.curve.every(p => Number.isFinite(p?.temp) && p.temp >= -3276.8 && p.temp <= 3276.7 &&
            Number.isInteger(p.duty) && p.duty >= 0 && p.duty <= 100))
        return 'fanPage.curvePointFormatError';
    if (!Number.isInteger(cfg.min_duty) || !Number.isInteger(cfg.max_duty) ||
        cfg.min_duty < 0 || cfg.max_duty > 100 || cfg.min_duty > cfg.max_duty)
        return 'fanPage.invalidConfigLimits';
    if (!Number.isFinite(cfg.hysteresis) || cfg.hysteresis < 0 || cfg.hysteresis > 20)
        return 'fanPage.hysteresisRangeError';
    if (!Number.isInteger(cfg.min_interval) || cfg.min_interval < 100 || cfg.min_interval > 60000)
        return 'fanPage.invalidConfigInterval';
    return null;
}

function fanConfigValues(cfg) {
    const curve = cfg.curve.map(({temp, duty}) => ({temp: Math.trunc(temp * 10) / 10, duty}));
    curve.sort((a, b) => a.temp - b.temp);
    return {
        curve, min_duty: cfg.min_duty, max_duty: cfg.max_duty,
        hysteresis: Math.trunc(cfg.hysteresis * 10) / 10, min_interval: cfg.min_interval
    };
}

async function readFanConfigForFile(id) {
    const {data} = requireApiSuccess(await api.call('fan.config', {id}, 'GET'), 'fan.config');
    if (fanConfigProblem(data)) throw pageFailure('invalid_response');
    return data;
}

async function exportFanCurveConfig(requestedFanId = FAN_PRIMARY_ID) {
    if (!isPrimaryFanId(requestedFanId)) return;
    const owner = fanCurveModalOwner;
    if (!fanCurveModalCurrent(owner) || owner.phase !== 'ready' || !canExportFanConfig(owner)) return;
    const fanId = owner.fanId;
    exportingFanIds.add(fanId);
    updateFanCurveControls(owner);
    try {
        await writeFanConfigBackup(fanId);
    } finally {
        exportingFanIds.delete(fanId);
        updateFanCurveControls(fanCurveModalOwner);
    }
}

async function writeFanConfigBackup(fanId) {
    if (!isPrimaryFanId(fanId)) throw pageFailure('invalid_request');
    let device;
    try {
        device = await readFanConfigForFile(fanId);
    } catch (error) {
        reportFailure({ op: 'fanDownload.export', params: { name: t('fanPage.fanN', {id: fanId}), kind: 'JSON' },
            error, endpoint: 'fan.config', write: false });
        return;
    }
    const config = {
        version: 1, type: 'fan_curve_config', fan_id: fanId,
        ...fanConfigValues(device), exported_at: new Date().toISOString()
    };
    const json = JSON.stringify(config, null, 2);
    const blob = new Blob([json], { type: 'application/json' });

    // 1. 保存到本地（触发浏览器下载）
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fan_curve_config_${fanId}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    // 2. 同时保存到 SD 卡 /sdcard/config
    const sdcardPath = `/sdcard/config/fan_curve_config_${fanId}.json`;
    try {
        await api.fileUpload(sdcardPath, blob);
        showToast(t('fanPage.curveExported', { id: fanId, path: sdcardPath }), 'success');
    } catch (e) {
        reportFailure({ op: 'fanpage.curveexportsdfailed', params: { id: fanId }, error: e, write: false }, { type: 'warning' });
    }
}

function previewFanImport(owner, file, current) {
    const values = fanConfigValues(file);
    const node = p => p ? `${p.temp}${CELSIUS_SUFFIX} → ${p.duty}%` : '—';
    const compare = (name,before,after)=>[name,before,after];
    const settings = [
        ['minSpeed', 'min_duty', '%'], ['maxSpeed', 'max_duty', '%'],
        ['tempDiff', 'hysteresis', CELSIUS_SUFFIX], ['minIntervalShort', 'min_interval', ' ms']
    ].map(([label, key, suffix]) => compare(t('fanPage.' + label), current[key] + suffix, values[key] + suffix));
    const points = Array.from({length: Math.max(current.curve.length, values.curve.length)}, (_, i) =>
        compare(t('fanPage.nodeN', {n: i + 1}), node(current.curve[i]), node(values.curve[i])));
    const origin = Number.isInteger(file.fan_id) ? t('fanPage.importSource', {id:file.fan_id}) : '';
    owner.importPreview=values;
    owner.phase='preview';
    Tianshan.fanEditor({preview:{title:t('fanPage.importTitle',{id:owner.fanId}),origin,rows:[...settings,...points]}});
    owner.modal.querySelector('.fan-import-preview .sf button').focus();
}

function cancelFanImport() {
    const owner = fanCurveModalOwner;
    if (!fanCurveModalCurrent(owner) || owner.phase !== 'preview') return;
    owner.importPreview = null;
    owner.phase = 'ready';
    Tianshan.fanEditor({preview:undefined});
    owner.modal.querySelector('#fan-import-btn').focus();
}

function importFanCurveConfig() {
    const owner = fanCurveModalOwner;
    if (!fanCurveModalCurrent(owner) || owner.kind !== 'settings' || owner.phase !== 'ready' || activeFanWritePromise) return;
    const id = FAN_PRIMARY_ID;
    const request = owner.fileRequest = Symbol('file');
    const current = () => fanCurveReadCurrent(owner, 'fileRequest', request) && owner.phase === 'ready' && !activeFanWritePromise;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async () => {
        const file = input.files[0];
        if (!file || !current()) return;
        let cfg;
        try {
            cfg = JSON.parse(await file.text());
        } catch {
            if (current()) showToast(t('fanPage.invalidConfigFormat'), 'error');
            return;
        }
        if (!current()) return;
        const problem = cfg?.type === 'fan_curve_config' && cfg.version === 1
            ? fanConfigProblem(cfg) : 'fanPage.invalidConfigFormat';
        if (problem) {
            showToast(t(problem), 'error');
            return;
        }
        let device;
        try {
            device = await readFanConfigForFile(id);
        } catch {
            if (current()) showToast(t('fanPage.importReadFailed'), 'error');
            return;
        }
        if (current()) previewFanImport(owner, cfg, device);
    };
    input.click();
}

async function applyFanImport() {
    const owner = fanCurveModalOwner;
    if (!fanCurveModalCurrent(owner) || owner.phase !== 'preview' || activeFanWritePromise) return;
    const id = FAN_PRIMARY_ID;
    const values = owner.importPreview;
    const apply = owner.modal.querySelector('#fan-import-apply');
    const cancel = owner.modal.querySelector('.fan-import-preview .sf button');
    owner.phase = 'writing';
    cancel.disabled = true;
    updateFanCurveControls(owner);
    await runFanWriteGate(async () => {
        try {
            const result = await withFanModeChange(id, async () => {
                const reply = await api.call('fan.import_config', {id, ...values}, 'POST');
                if (reply.data?.applied !== true) requireApiSuccess(reply, 'fan.import_config');
                if (fanCurveModalCurrent(owner)) acceptFanConfig(id, values);
                return reply;
            });
            if (!fanCurveModalCurrent(owner)) return;
            if (result.data.persisted) showToast(t('fanPage.configImported', {id}), 'success');
            else showToast(t('fanPage.importNotSaved'), 'warning');
            finishFanPanel(owner);
        } catch (error) {
            if (!fanCurveModalCurrent(owner)) return;
            const unknown = error.uncertain || error.rawMessage === 'result_unknown';
            if (error.data?.applied === false || unknown) {
                reloadFanCurveSummary(id);
                showToast(t(unknown ? 'fanPage.importUnconfirmed' : 'fanPage.importOutputFailed'), 'warning');
                finishFanPanel(owner);
            } else if (error.httpStatus === 404 || error.code === 2) {
                showToast(t('fanPage.importUnsupported'), 'error');
            } else {
                reportFailure({op:'fanpage.importcurve', error, endpoint:'fan.import_config', write:true});
            }
        } finally {

            if (fanCurveModalCurrent(owner)) {
                owner.phase = 'preview';
                cancel.disabled = false;
            }
        }
    });
}

async function serviceAction(name, action) {
    try {
        if (action === 'restart') requireApiSuccess(await api.serviceRestart(name), 'service.restart');
        else if (action === 'start') requireApiSuccess(await api.serviceStart(name), 'service.start');
        else if (action === 'stop') requireApiSuccess(await api.serviceStop(name), 'service.stop');
        showToast(typeof t === 'function' ? t({start:'promptRepair.serviceStarted', stop:'promptRepair.serviceStopped', restart:'promptRepair.serviceRestarted'}[action], {name}) : `服务 ${name} ${action} 成功`, 'success');
        await refreshSystemPage();
    } catch (e) {
        reportFailure({ op: 'service.' + action, params: { name }, error: e, endpoint: 'service.' + action, write: true });
    }
}

async function confirmReboot() {
    return submitAfterSlide(t('system.rebootConfirm'), {
        home:'standard',
        primary:t('system.reboot'), tone:'danger', slide:t('ui.slideRestart')
    },async()=>{
        showToast(t('system.rebootSending'), 'info');
        try {
            requireApiSuccess(await api.reboot(500), 'system.reboot');
            showToast(t('system.rebootingPleaseWait'), 'success');
            return true;
        } catch (err) {
            reportFailure({op:'device.reboot', error:err, endpoint:'system.reboot', write:true});
            return false;
        }
    });
}

// A slide owns its request until the device answers. Other confirmation
// providers may return the decision without invoking the submit callback.
async function submitAfterSlide(message,options,send) {
    let submitted=false;
    const current=capturePageValidity();
    const submit=async()=>{
        if(!current()||options.signal?.aborted)return false;
        submitted=true;
        return send();
    };
    const accepted=await confirmAction(message,{...options,submit});
    if(!accepted)return false;
    return submitted || submit();
}

export {
    acceptFanConfig, acceptFanLimits, addCurvePoint, addTempVarBinding, applyFanCurve, applyFanImport,
    applyFanSettings, canExportFanConfig, cancelFanImport, closeFanCurveModal, closeTempSourceHelpModal,
    confirmReboot, drawCurvePreview, exportFanCurveConfig, exportingFanIds, fanConfigProblem,
    fanConfigValues, fanCurveConfig, fanCurveDraftNotice, fanCurveHasDeviceSnapshot,
    fanCurveModalCurrent, fanCurveModalOwner, fanCurveReadCurrent, getActiveTempBindings,
    getFanLimitBaseline, importFanCurveConfig, loadFanCurveConfig, loadTempSourceStatus,
    onFanLimitInput, openFanPanel, planFanBindings, previewFanImport, readFanConfigForFile,
    refreshCurveEditor, removeCurvePoint, removeTempVarBinding, renderTempVarBindings, requireFanWrite,
    serviceAction, showFanCurveModal, showFanSettingsModal, showTempSourceHelpModal, submitAfterSlide,
    tempSourceHelpReturnFocus, updateCurvePoint, updateFanCurveControls, updateTempVarName,
    updateTempVarWeight, updateWeightedTempFormula, waitForFanWriteThenLoad, writeFanConfigBackup
}
