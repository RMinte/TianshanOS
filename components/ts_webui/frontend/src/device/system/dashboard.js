import { bindQuickOrder } from '../services/quickOrder.js'
import { capturePageValidity } from "../config/store.js"
import { refreshInterval, subscriptionManager } from "../session/connection.js"
import { isEnglish, syncPowerButton } from "../shared/controls.js"
import {
    disposeFanPanel, refreshFans, stopFanPlotResizeObserver, updateFanInfo, updateServiceList
} from "../thermal/telemetry.js"
import { confirmReboot, showFanSettingsModal, submitAfterSlide } from "../thermal/settings.js"
import { refreshSystemLeds } from "../led/dashboard.js"
import { dataWidgets, initDataWidgets, renderDataWidgets, saveDataWidgets } from "../widgets/dashboard.js"
import { showWidgetManager } from "../widgets/editor.js"
import {
    refreshQuickActions, refreshServiceStates, showServiceRuns, stopServiceStatusRefresh,
    syncTimeFromBrowser, watchDashboardServices
} from "../services/dashboard.js"
import { showTimezoneModal } from "./timezone.js"
import { allLedsOff, openLedModal } from "../led/editor.js"
import { maintenanceLocked, setMaintenanceLockedState } from "../security/account.js"
import { formatUptime, reportFailure, showToast } from "../shared/feedback.js"
import { syncSysOtaBadge } from "../ota/upgrade.js"
import { showMemoryDetailModal } from "./memory.js"
import {
    showShutdownSettingsModal, shutdownSettingsCurrent, shutdownSettingsOwner,
    updateShutdownSettingsControls
} from "./power.js"

async function loadSystemPage() {
    const pageCurrent = capturePageValidity();
    clearInterval(refreshInterval);

    // 停止 uptime 计算
    if (window.systemUptimeInterval) {
        clearInterval(window.systemUptimeInterval);
        window.systemUptimeInterval = null;
    }

    // 停止服务状态刷新（切换页面时会重新启动）
    stopServiceStatusRefresh();
    stopFanPlotResizeObserver();
    resetCpuSmoother();
    if (typeof router !== 'undefined') router.navigation?.onDispose(() => {
        stopFanPlotResizeObserver();
        resetCpuSmoother();
    });

    const content = document.getElementById('page-content');
    Tianshan.renderFans('loading');
    Tianshan.widgets(null);
    Tianshan.resources.cpu(null);
    Tianshan.resources.power(null);
    Tianshan.resources.services(null);
    Tianshan.lightState(null);
    Tianshan.renderSystem({
        actions: {
            runs:()=>showServiceRuns(), widgets:()=>showWidgetManager(),
            showMemoryDetailModal: event => { showMemoryDetailModal() },
            toggleUsbMux: event => { toggleUsbMux() },
            showShutdownSettingsModal: event => { showShutdownSettingsModal() },
            confirmReboot: event => { confirmReboot() },
            showTimezoneModal: event => { showTimezoneModal() },
            navigate: event => { router.navigate('/ota') },
            navigate7: event => { router.navigate('/network') },
            navigate8: event => { router.navigate('/network') },
            toggleAgxPower: event => { toggleAgxPower() },
            toggleLpmuPower: event => { toggleLpmuPower() },
            refreshFans: event => { refreshFans(true) },
            showFanSettingsModal: event => { showFanSettingsModal() },
            refreshSystemLeds: event => { refreshSystemLeds() },
            openLedModal: event => { openLedModal('matrix', 'colorcorrection') },
            allLedsOff: event => { allLedsOff() }
        },
        data: {
            usbMuxDisplayName9: usbMuxDisplayName('esp32'),
            root: api.isRoot()
        }
    });


    syncSysOtaBadge();
    if (typeof router !== 'undefined') router.navigation?.onDispose(disposeFanPanel);

    const quickGrid = document.getElementById('quick-actions-grid');
    window._destroyQuickSort?.();
    if (api.isAdmin()) {
        quickGrid.quickOrder = bindQuickOrder(quickGrid, pageCurrent);
        window._destroyQuickSort = quickGrid.quickOrder.destroy;
    }

    // 订阅 WebSocket 实时更新 - 使用聚合订阅（system.dashboard）
    if (subscriptionManager) {
        const dashboardCallback = (msg) => {
            if (!pageCurrent()) return;
            console.log('[System Page] Received dashboard:', msg);
            if (!msg.data) return;

            const data = msg.data;

            // 分发到各个更新函数（单模块异常隔离，避免阻断同帧其余遥测刷新）
            const safeUpdate = (label, fn) => {
                try { fn(); } catch (err) { console.error(`[System Page] ${label} update failed:`, err); }
            };
            if (quickGrid.quickOrder) safeUpdate('order', () => quickGrid.quickOrder.observe(data.quick_order_rev));
            if (data.info) safeUpdate('info', () => updateSystemInfo(data.info));
            if (data.memory) safeUpdate('memory', () => updateMemoryInfo(data.memory));
            if (data.cpu) safeUpdate('cpu', () => updateCpuInfo(data.cpu));
            if (data.network) safeUpdate('network', () => updateNetworkInfo(data.network));
            if (data.power) safeUpdate('power', () => updatePowerInfo(data.power));
            safeUpdate('fan', () => updateFanInfo(data.fan, true));
            if (data.services) safeUpdate('services', () => updateServiceList(data.services));
        };
        const manager = subscriptionManager;
        manager.subscribe('system.dashboard', dashboardCallback, {interval: 1000});
        if (typeof router !== 'undefined') router.navigation?.onDispose(() => manager.unsubscribe('system.dashboard', dashboardCallback));
    }

    if (subscriptionManager && api.isLoggedIn()) {
        const manager = subscriptionManager;
        const onLock = () => {
            if (document.getElementById('usb-mux-btn')) void refreshUsbMuxStatus();
            if (document.getElementById('quick-actions-grid')) void refreshServiceStates();
        };
        manager.subscribe('security.lock',onLock);
        watchDashboardServices(manager, router.navigation);
        router.navigation?.onDispose(()=>manager.unsubscribe('security.lock',onLock));
    }

    // 启动浏览器本地时间更新定时器
    startLocalTimeUpdate();

    // 初始化设备面板长按拖拽排序
    const widgetGrid = document.getElementById('data-widgets-grid');
    if (widgetGrid && typeof initLongPressDragSort === 'function') {
        const { destroy: destroyWidgetSort } = initLongPressDragSort(widgetGrid, {
            itemSelector: '.dw-card',
            holdMs: 1500,
            onReorder(oldIdx, newIdx) {
                const [moved] = dataWidgets.splice(oldIdx, 1);
                dataWidgets.splice(newIdx, 0, moved);
                saveDataWidgets();
                renderDataWidgets();
            }
        });
        window._destroyWidgetSort = destroyWidgetSort;
    }
    // 首屏先读风扇和供电。两路各自完成后取下一项，卡片不等其他系统信息。
    const reads = [
        refreshFans, refreshPowerReadings,
        async () => {
            // 快捷按钮沿用本次读取的运维锁状态。
            await refreshUsbMuxStatus();
            if (pageCurrent()) await quickGrid.quickOrder?.start();
            if (pageCurrent()) await refreshQuickActions(true);
        },
        initDataWidgets, refreshAgxPowerState, fetchProtectionStatus,
        refreshSystemOverview, refreshServicesAndLeds,
        // Probe last on the first available worker, even if order loading is still pending.
        async () => {
            await refreshLpmuState();
            if (pageCurrent()) startDeviceStateMonitor();
        }
    ];
    async function loadNext() {
        while (pageCurrent() && reads.length) {
            const read = reads.shift();
            await read();
        }
    }
    await Promise.all([loadNext(), loadNext()]);
}

async function refreshSystemOverview() {
    const pageCurrent = capturePageValidity();
    // 系统信息
    try {
        const info = await api.getSystemInfo();
        if (!pageCurrent()) return;
        if (info.data) {
            updateSystemInfo(info.data);
        }
    } catch (e) {
        if (!pageCurrent()) return; console.log('System info error:', e); }

    // 时间信息
    try {
        const time = await api.timeInfo();
        if (!pageCurrent()) return;
        if (time.data) {
            updateTimeInfo(time.data);
        }
    } catch (e) {
        if (!pageCurrent()) return; console.log('Time info error:', e); }

    // 内存
    try {
        const mem = await api.getMemoryInfo();
        if (!pageCurrent()) return;
        if (mem.data) {
            updateMemoryInfo(mem.data);
        }
    } catch (e) {
        if (!pageCurrent()) return; console.log('Memory info error:', e); }

    // 网络
    try {
        const netStatus = await api.networkStatus();
        if (!pageCurrent()) return;
        if (netStatus.data) {
            updateNetworkInfo(netStatus.data);
        }
    } catch (e) {
        if (!pageCurrent()) return;
        setNetLinkState('eth-status', t('system.ethernet'), null);
        setNetLinkState('wifi-status', t('system.wifi'), null);
    }
}

async function refreshPowerReadings() {
    const pageCurrent = capturePageValidity();
    try {
        const powerStatus = await api.powerStatus();
        if (!pageCurrent()) return;
        if (powerStatus.data) {
            updatePowerInfo(powerStatus.data);
        }
        return true;
    } catch (e) {
        if (!pageCurrent()) return;
        document.getElementById('voltage').textContent = '-';
        document.getElementById('current').textContent = '-';
        document.getElementById('power-watts').textContent = '-';
    }
}

async function refreshServicesAndLeds() {
    const pageCurrent = capturePageValidity();
    // 服务列表
    try {
        const services = await api.serviceList();
        if (!pageCurrent()) return;
        updateServiceList(services.data);
    } catch (e) {
        if (!pageCurrent()) return;
        console.log('Services error:', e);
    }

    // LED 设备
    await refreshSystemLeds();
}

// 时区、服务操作后的手动刷新保持原来的顺序，不重新加载卡片。
async function refreshSystemPageOnce() {
    const pageCurrent = capturePageValidity();
    await refreshSystemOverview();
    if (!pageCurrent()) return;
    if (await refreshPowerReadings()) await fetchProtectionStatus();
    if (!pageCurrent()) return;
    await refreshFans();
    if (!pageCurrent()) return;
    await refreshServicesAndLeds();
    if (!pageCurrent()) return;

    // USB Mux 状态
    await refreshUsbMuxStatus();
    if (!pageCurrent()) return;

    // AGX 电源状态
    await refreshAgxPowerState();
    if (!pageCurrent()) return;

    // LPMU 状态检测
    await refreshLpmuState();
    if (!pageCurrent()) return;
}
const refreshSystemPage = refreshSystemPageOnce;

// =========================================================================
// USB Mux 状态和切换 (支持 ESP32 / AGX / LPMU 三设备循环)
// =========================================================================
let usbMuxTarget = 'esp32';
let usbMuxConfigured = false;

const USB_MUX_TARGETS = ['esp32', 'agx', 'lpmu'];
// Resolve at render time so language changes also update dynamic names.
function computerDisplayName(device) {
    return device === 'agx' || device === 'lpmu' ? t('computerNames.' + device) : t('common.unknown');
}

function usbMuxDisplayName(target) {
    if (target === 'esp32') return 'ESP';
    if (target === 'disconnected') return t('system.usbDisconnected');
    return computerDisplayName(target);
}

async function refreshUsbMuxStatus() {
    const pageCurrent = capturePageValidity();
    try {
        const result = await api.call('device.usb.status', null, 'GET');
        if (!pageCurrent()) return;
        if (result.code === 0 && result.data) {
            if (typeof result.data.maintenance_locked==='boolean') setMaintenanceLockedState(result.data.maintenance_locked);
            usbMuxConfigured = result.data.configured !== false;
            usbMuxTarget = result.data.target || 'esp32';
            updateUsbMuxButton();
        }
    } catch (e) {
        if (!pageCurrent()) return;
        console.warn('USB Mux status unavailable:', e.message);
        usbMuxConfigured = false;
        updateUsbMuxButton();
    }
}

function updateUsbMuxButton() {
    const targetEl = document.getElementById('usb-mux-target');
    const btn = document.getElementById('usb-mux-btn');
    document.getElementById('usb-mux-esp-blocked')?.classList.toggle('hidden', !maintenanceLocked || !usbMuxConfigured);

    if (!usbMuxConfigured) {
        if (targetEl) targetEl.textContent = t('common.notConfigured');
        if (btn) btn.disabled = true;
        return;
    }

    if (targetEl) targetEl.textContent = usbMuxDisplayName(usbMuxTarget);
    if (btn) btn.disabled = false;
}

/**
 * 电压保护四态权威状态机（unknown / uninitialized / on / off）+ 电源写操作统一互斥门禁
 */
const powerProtectionState = {
    status: 'unknown',
    writing: false,
    writeEpoch: 0,
    readSeq: 0,
    activeWritePromise: null
};

function renderProtectionSwitchState(owner = shutdownSettingsOwner) {
    if(!owner||!shutdownSettingsCurrent(owner))return;
    const {status,writing}=powerProtectionState;
    Tianshan.shutdownPanel({on:status==='on',unavailable:status==='uninitialized',reading:writing||status==='unknown',
        disabled:!['on','off'].includes(status)||writing||owner.phase==='waiting'||owner.phase==='writing'});
}

function applyProtectionWriteResult(result) {
    if (result?.data?.initialized === false) {
        powerProtectionState.status = 'uninitialized';
        renderProtectionSwitchState();
        return false;
    }
    if (typeof result?.data?.running === 'boolean') {
        powerProtectionState.status = result.data.running ? 'on' : 'off';
        renderProtectionSwitchState();
        return false;
    }
    return true;
}

async function runPowerWriteGate(fn) {
    if (powerProtectionState.activeWritePromise || powerProtectionState.writing) {
        return { gated: true, result: undefined };
    }
    let releaseGate;
    const gate = new Promise(resolve => { releaseGate = resolve; });
    powerProtectionState.activeWritePromise = gate;
    powerProtectionState.writing = true;
    powerProtectionState.writeEpoch += 1;
    if (shutdownSettingsOwner && shutdownSettingsCurrent(shutdownSettingsOwner)) {
        updateShutdownSettingsControls(shutdownSettingsOwner);
    } else {
        renderProtectionSwitchState();
    }
    try {
        return { gated: false, result: await fn() };
    } finally {
        powerProtectionState.writeEpoch += 1;
        powerProtectionState.writing = false;
        if (powerProtectionState.activeWritePromise === gate) {
            powerProtectionState.activeWritePromise = null;
        }
        releaseGate();
        if (shutdownSettingsOwner && shutdownSettingsCurrent(shutdownSettingsOwner)) {
            updateShutdownSettingsControls(shutdownSettingsOwner);
        } else {
            renderProtectionSwitchState();
        }
    }
}

async function fetchProtectionStatus({ modalOwner = null } = {}) {
    if (powerProtectionState.writing) return false;
    const startEpoch = powerProtectionState.writeEpoch;
    const seq = ++powerProtectionState.readSeq;
    try {
        const res = await api.powerProtectionStatus();
        if (powerProtectionState.writing || powerProtectionState.writeEpoch !== startEpoch || powerProtectionState.readSeq !== seq) {
            return false;
        }
        if (modalOwner && !shutdownSettingsCurrent(modalOwner)) {
            // 弹窗已关闭但本次读取结果仍是最新的设备状态，允许更新状态机（不碰旧 DOM）
        }
        if (res && res.code === 0 && res.data) {
            if (res.data.initialized === false) {
                powerProtectionState.status = 'uninitialized';
            } else if (typeof res.data.running === 'boolean') {
                powerProtectionState.status = res.data.running ? 'on' : 'off';
            } else {
                powerProtectionState.status = 'unknown';
            }
        } else {
            powerProtectionState.status = 'unknown';
        }
    } catch (e) {
        if (powerProtectionState.writing || powerProtectionState.writeEpoch !== startEpoch || powerProtectionState.readSeq !== seq) {
            return false;
        }
        powerProtectionState.status = 'unknown';
    }
    renderProtectionSwitchState(shutdownSettingsOwner);
    return true;
}

/**
 * 切换电压保护状态（严格按用户点击瞬间可见态下发，绝不先 GET 再反向取反）
 */
async function toggleProtection() {
    const owner = shutdownSettingsOwner;
    if (powerProtectionState.writing || powerProtectionState.activeWritePromise) return;
    if (powerProtectionState.status !== 'on' && powerProtectionState.status !== 'off') return;
    if (owner && shutdownSettingsCurrent(owner) && (owner.phase === 'waiting' || owner.phase === 'writing')) return;

    const targetEnable = powerProtectionState.status !== 'on';
    let needsReconcile = false;

    await runPowerWriteGate(async () => {
        try {
            const result = await api.powerProtectionSet({ enable: targetEnable });
            if (result && result.code === 0 && result.data?.persisted !== false) {
                if (result.data?.initialized === false) {
                    powerProtectionState.status = 'uninitialized';
                } else if (typeof result.data?.running === 'boolean') {
                    const isRunning = result.data.running;
                    powerProtectionState.status = isRunning ? 'on' : 'off';
                    showToast(isRunning ? t('system.protectionEnabled') : t('system.protectionDisabled'), isRunning ? 'success' : 'warning');
                } else {
                    // 响应缺少明确 running 布尔值时不盲信目标值，进入 unknown 并补拉硬件状态确认
                    powerProtectionState.status = 'unknown';
                    needsReconcile = true;
                }
            } else {
                // 失败或持久化未确认时不盲回滚旧状态，切为 unknown 并触发回读对齐真实硬件状态
                powerProtectionState.status = 'unknown';
                needsReconcile = true;
                reportFailure({ op: 'system.protection', result, write: true });
            }
        } catch (e) {
            powerProtectionState.status = 'unknown';
            needsReconcile = true;
            reportFailure({ op: 'system.protection', error: e, write: true });
        }
    });

    if (needsReconcile) {
        void fetchProtectionStatus();
    }
}

async function toggleUsbMux() {
    if (!usbMuxConfigured) {
        showToast(t('system.usbMuxNotConfigured'), 'warning');
        return;
    }

    // 循环切换: esp32 → agx → lpmu → esp32
    const targets=maintenanceLocked?USB_MUX_TARGETS.filter(t=>t!=='esp32'):USB_MUX_TARGETS;
    const newTarget = targets[(targets.indexOf(usbMuxTarget)+1)%targets.length];

    try {
        showToast(t('system.usbSwitchTo', { name: usbMuxDisplayName(newTarget) }), 'info');
        const result = await api.call('device.usb.set', { target: newTarget }, 'POST');

        if (result.code === 0) {
            usbMuxTarget = newTarget;
            updateUsbMuxButton();
            showToast(t('system.usbSwitchedTo', { name: usbMuxDisplayName(newTarget) }), 'success');
        } else {
            await refreshUsbMuxStatus();
            reportFailure({ op: 'system.usbmux', result, write: true });
        }
    } catch (e) {
        await refreshUsbMuxStatus();
        reportFailure({ op: 'system.usbmux', error: e, write: true });
    }
}

// AGX 电源控制（持续电平：LOW=上电，HIGH=断电）
let agxPowerState = false; // false=断电(HIGH), true=上电(LOW)

async function refreshAgxPowerState() {
    const pageCurrent = capturePageValidity();
    try {
        const result = await api.call('device.status', { device: 'agx' }, 'GET');
        if (!pageCurrent()) return;
        if (result.code === 0 && result.data) {
            agxPowerState = result.data.state === 'on' || result.data.state === 'booting';
            updateAgxPowerButton();
        }
    } catch (e) {
        if (!pageCurrent()) return;
        console.warn('AGX status unavailable:', e.message);
    }
}

function updateAgxPowerButton() {
    const status = t(agxPowerState ? 'system.powerRunning' : 'system.powerOff');
    const title = t(agxPowerState ? 'system.agxPowerOffTitle' : 'system.agxPowerOnTitle');
    syncPowerButton('agx', 'system.agxPowerName', agxPowerState ? 'ok' : '', status, title);
}

async function toggleAgxPower() {
    const turningOff = !!agxPowerState;
    const action = turningOff ? 'off' : 'on';
    if (turningOff) return submitAfterSlide(t('system.agxPowerOffConfirm'), {
        home:'inference',
        title: t('system.agxPowerName'),
        primary: t('system.agxPowerOff'),
        tone: 'danger',
        slide: t('ui.slidePowerOff')
    },()=>sendAgxPower(action));
    return sendAgxPower(action);
}
async function sendAgxPower(action){
    const turningOff=action==='off';
    if (turningOff && !agxPowerState) return;
    const toastInfo = turningOff ? t('system.agxPoweringOff') : t('system.agxPoweringOn');
    const toastSuccess = turningOff ? t('system.agxPowerOffSuccess') : t('system.agxPowerOnSuccess');

    try {
        showToast(toastInfo, 'info');
        const result = await api.call('device.power', { device: 'agx', action: action }, 'POST');

        if (result.code === 0) {
            agxPowerState = (action === 'on');
            updateAgxPowerButton();
            showToast(toastSuccess, 'success');
            return true;
        } else {
            reportFailure({ op: 'system.agxpower', result, write: true });
        }
    } catch (e) {
        reportFailure({ op: 'system.agxpower', error: e, write: true });
    }
    return false;
}

// LPMU 电源控制（脉冲触发，像按物理按钮）
// LPMU 状态: 'unknown' | 'online' | 'offline' | 'detecting'
let lpmuState = 'unknown';
let deviceStateInterval = null;
let lpmuPollingInterval = null;
let lpmuPollingStartTime = 0;
let lpmuPollingMode = 'startup'; // 'startup' | 'shutdown'

async function toggleLpmuPower() {
    return submitAfterSlide(t('system.lpmuTriggerConfirm'), {
        home:'application',
        title: t('system.lpmuPowerName'),
        primary: t('common.trigger'),
        tone: 'danger',
        slide: t('ui.slidePowerPress')
    },sendLpmuPulse);
}
async function sendLpmuPulse(){
    const current=capturePageValidity();
    try {
        showToast(t('system.lpmuTriggering'), 'info');
        // 记录触发前的状态（用于决定检测逻辑）
        const wasOnline = (lpmuState === 'online');

        // 使用 toggle 动作直接发送脉冲，不检查当前状态
        const result = await api.call('device.power', { device: 'lpmu', action: 'toggle' }, 'POST');

        if (result.code === 0) {
            showToast(t('system.lpmuTriggerSuccess'), 'success');
            // 启动状态检测（传入之前的状态）
            if(current())startLpmuStatePolling(wasOnline);
            return true;
        } else {
            reportFailure({ op: 'system.lpmupower', result, write: true });
        }
    } catch (e) {
        reportFailure({ op: 'system.lpmupower', error: e, write: true });
    }
    return false;
}

// 启动 LPMU 状态轮询（触发电源后调用）
let lpmuPollGeneration = 0;
function startLpmuStatePolling(wasOnline = false) {
    stopLpmuStatePolling();
    const generation = lpmuPollGeneration;
    lpmuState = 'detecting';
    lpmuPollingMode = wasOnline ? 'shutdown' : 'startup';
    updateLpmuPowerButton();
    lpmuPollingStartTime = Date.now();
    const minWaitSec = wasOnline ? 40 : 0;
    const maxWaitSec = wasOnline ? 60 : 80;
    let pending = false;
    lpmuPollingInterval = setInterval(async () => {
        if (pending) return;
        pending = true;
        let reachable = null;
        try {
            const result = requireApiSuccess(await api.call('device.ping', {host: '10.10.99.99', timeout: 1000}, 'POST'), 'device.ping');
            if (typeof result.data?.reachable === 'boolean') reachable = result.data.reachable;
        } catch (error) { console.warn('LPMU reachability check failed', error); }
        finally { pending = false; }
        if (generation !== lpmuPollGeneration) return;
        const elapsed = (Date.now() - lpmuPollingStartTime) / 1000;
        const reachedTarget = elapsed >= minWaitSec && reachable === !wasOnline;
        if (reachedTarget || elapsed >= maxWaitSec) {
            lpmuState = reachable === null ? 'unknown' : reachable ? 'online' : 'offline';
            stopLpmuStatePolling();
            updateLpmuPowerButton();
            const key = reachable === null ? 'lpmuProbeFailed' : reachable ? 'lpmuReachable' : 'lpmuUnreachable';
            showToast(t('promptRepair.' + key), 'info', 7000);
        } else updateLpmuPowerButton(Math.max(0, Math.ceil(maxWaitSec - elapsed)));
    }, 5000);
}

function stopLpmuStatePolling() {
    lpmuPollGeneration++;
    if (lpmuPollingInterval) clearInterval(lpmuPollingInterval);
    lpmuPollingInterval = null;
}

function startDeviceStateMonitor() {
    if (deviceStateInterval) {
        clearInterval(deviceStateInterval);
    }

    deviceStateInterval = setInterval(() => {
        if (!lpmuPollingInterval) {
            refreshLpmuState();
        }
    }, 10000);
}

function stopDeviceStateMonitor() {
    if (deviceStateInterval) {
        clearInterval(deviceStateInterval);
        deviceStateInterval = null;
    }
}

async function refreshLpmuState() {
    const pageCurrent = capturePageValidity();
    if (lpmuPollingInterval) return;

    try {
        const result = await api.call('device.ping', { host: '10.10.99.99', timeout: 1000 }, 'POST');
        if (!pageCurrent()) return;
        if (result.code === 0 && typeof result.data?.reachable === 'boolean') {
            lpmuState = result.data.reachable ? 'online' : 'offline';
        } else {
            lpmuState = 'unknown';
        }
    } catch (e) {
        if (!pageCurrent()) return;
        lpmuState = 'unknown';
    }
    updateLpmuPowerButton();
}

function updateLpmuPowerButton(remainingSec = 0) {
    let cls = 'warn', status = t('system.lpmuUnknown'), title = t('system.lpmuUnknownTitle');
    if (lpmuState === 'online') { cls = 'ok'; status = t('system.lpmuOnline'); title = t('system.lpmuOnlineTitle'); }
    else if (lpmuState === 'offline') { cls = 'bad'; status = t('system.lpmuOffline'); title = t('system.lpmuOfflineTitle'); }
    else if (lpmuState === 'detecting') { status = t('system.statusFetching') + (remainingSec > 0 ? ' (' + remainingSec + (isEnglish() ? ' s)' : 's)') : ''); title = t('system.lpmuDetectingTitle'); }
    syncPowerButton('lpmu', 'system.lpmuPowerName', cls, status, title);
}

// 格式化启动日期时间（由当前时间减去 uptime_ms 推算具体年月日与时间）
function formatBootTimestamp(uptimeMs) {
    const ms = Number(uptimeMs);
    if (!Number.isFinite(ms) || ms < 0) return '';
    const d = new Date(Date.now() - ms);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    const y = d.getFullYear(), mo = d.getMonth() + 1, day = d.getDate();
    const tm = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    const lang = (window.i18n && typeof window.i18n.getLanguage === 'function' ? window.i18n.getLanguage() : localStorage.getItem('ts_language')) || 'zh-CN';
    if (lang.startsWith('zh')) {
        return `${y}年${mo}月${day}日 ${tm}`;
    }
    return `${y}-${pad(mo)}-${pad(day)} ${tm}`;
}

// 更新系统信息
function syncMarquee(wrap) {
    if (!wrap?.isConnected) return;
    const overflow = Math.ceil(wrap.scrollWidth - wrap.clientWidth);
    if (overflow > 1) {
        wrap.classList.add('is-overflow');
        wrap.style.setProperty('--ver-shift', `-${overflow + 4}px`);
        wrap.style.setProperty('--ver-dur', `${Math.max(2.8, Math.min(8, overflow / 30 + 1.6)).toFixed(2)}s`);
    } else {
        wrap.classList.remove('is-overflow');
        wrap.style.removeProperty('--ver-shift');
        wrap.style.removeProperty('--ver-dur');
    }
}

function updateSystemInfo(data) {
    if (!data) return;
    document.getElementById('sys-chip').textContent = data.chip?.model || '-';
    const verEl = document.getElementById('sys-version');
    const verWrap = document.getElementById('sys-version-wrap');
    const verText = data.app?.version || '-';
    verEl.textContent = verText;
    if (verWrap) {
        verWrap.title = verText;
        verWrap.setAttribute('aria-label', verText);
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => syncMarquee(verWrap));
        else syncMarquee(verWrap);
    }
    syncSysOtaBadge(data.app);
    document.getElementById('sys-idf').textContent = data.app?.idf_version || '-';

    // 直接显示服务器提供的运行时间（悬停 ⓘ 查看具体启动年月日与时间）
    const uptimeElem = document.getElementById('sys-uptime');
    if (uptimeElem && data.uptime_ms !== undefined) {
        const upText = formatUptime(data.uptime_ms);
        uptimeElem.textContent = upText;
        uptimeElem.title = upText;
        const bootStr = formatBootTimestamp(data.uptime_ms);
        Tianshan.bootTime({label:bootStr ? `${t('system.bootTimePrefix')}${bootStr}` : ''});
    } else {
        Tianshan.bootTime(null);
    }
}

// 更新时间信息
// 启动本地时间更新定时器
let localTimeInterval = null;
function startLocalTimeUpdate() {
    // 清除旧定时器（如果存在）
    if (localTimeInterval) {
        clearInterval(localTimeInterval);
    }

    // 立即更新一次
    updateLocalTime();

    // 每秒更新
    localTimeInterval = setInterval(updateLocalTime, 1000);
}

function updateLocalTime() {
    const now = new Date();
    const datetimeElem = document.getElementById('sys-datetime');
    if (datetimeElem) {
        datetimeElem.textContent = now.toLocaleTimeString(i18n.getLanguage(), { hour12: false });
        datetimeElem.title = now.toLocaleString(i18n.getLanguage(), { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
    }
}

// 自动同步标志（避免重复触发）
let autoSyncTriggered = false;

function updateTimeInfo(data) {
    // 系统时间现在使用浏览器本地时间（通过 startLocalTimeUpdate 定时器更新）
    // 此函数保留以备后续扩展（例如显示 NTP 同步状态等）
    if (!data) return;

    // 检查 ESP32 时间是否早于 2025 年，自动同步浏览器时间（只触发一次）
    const deviceYear = data.year || (data.datetime ? parseInt(data.datetime.substring(0, 4)) : 0);
    if (deviceYear > 0 && deviceYear < 2025 && !autoSyncTriggered && !data.synced) {
        console.log(`检测到 ESP32 时间早于 2025 年 (${deviceYear})，自动从浏览器同步...`);
        autoSyncTriggered = true;  // 标记已触发，避免重复
        setTimeout(() => syncTimeFromBrowser(true), 500);  // 延迟执行避免阻塞页面加载
    }

    const statusText = data.synced ? (typeof t === 'function' ? t('system.timeSynced') : '已同步') : (typeof t === 'function' ? t('system.timeNotSynced') : '未同步');
    const statusElem = document.getElementById('sys-time-status');
    if (statusElem) {
        statusElem.textContent = statusText;
    }
    const sourceMap = typeof t === 'function' ? { ntp: t('system.timeSourceNtp'), http: t('system.timeSourceHttp'), manual: t('system.timeSourceManual'), none: t('system.timeSourceNone') } : { ntp: 'NTP', http: '浏览器', manual: '手动', none: '未同步' };
    const sourceElem = document.getElementById('sys-time-source');
    if (sourceElem) {
        sourceElem.textContent = sourceMap[data.source] || data.source;
        const srcWrap = document.getElementById('sys-time-src');
        if (srcWrap) srcWrap.hidden = !data.source || data.source === 'none';
    }
    const timezoneElem = document.getElementById('sys-timezone');
    if (timezoneElem) {
        timezoneElem.textContent = data.timezone || '-';
    }
}

// 更新内存信息
function memPair(used, total) {
    const safeTotal = Number.isFinite(Number(total)) && Number(total) > 0 ? Number(total) : 0;
    const safeUsed = Number.isFinite(Number(used)) ? Math.max(0, Number(used)) : 0;
    const mb = safeTotal >= 1048576, u = mb ? 1048576 : 1024, d = mb ? 1 : 0;
    return `${(safeUsed / u).toFixed(d)} / ${(safeTotal / u).toFixed(d)} ${mb ? 'MB' : 'KB'}`;
}
function updateMemoryInfo(data) {
    if (!data) return;
    const put = (name, total, free) => {
        const tNum = Number(total);
        const fNum = Number(free);
        const validTotal = Number.isFinite(tNum) && tNum > 0;
        const used = validTotal ? Math.max(0, tNum - (Number.isFinite(fNum) ? fNum : 0)) : 0;
        const pct = validTotal ? Math.max(0, Math.min(100, Math.round((used / tNum) * 100))) : 0;
        const barEl = document.getElementById(name + '-progress');
        if (barEl) {
            const lvl = pct >= 95 ? 'bad' : pct >= 85 ? 'warn' : '';
            if (barEl.className !== lvl) barEl.className = lvl;
            barEl.style.width = pct + '%';
        }
        const pctEl = document.getElementById(name + '-pct');
        if (pctEl) pctEl.textContent = validTotal ? (pct + '%') : '-';
        const txtEl = document.getElementById(name + '-text');
        if (txtEl) txtEl.textContent = validTotal ? memPair(used, tNum) : '-';
    };
    const internalTotal = Number(data.internal?.total);
    const internalFree = data.internal?.free ?? data.free_heap ?? 0;
    put('heap', Number.isFinite(internalTotal) && internalTotal > 0 ? internalTotal : 0, internalFree);
    if (Number(data.psram?.total) > 0) put('psram', data.psram.total, data.psram.free || 0);
    else {
        const psramTxt = document.getElementById('psram-text');
        if (psramTxt) psramTxt.textContent = typeof t === 'function' ? t('ui.psramUnavailable') : '不可用';
    }
}

// CPU 平滑滤波器（10s 线性时间加权滑窗 + 温和 EMA + 0.7% 死区 + 阈值迟滞 + 通道独立断流冷启动）
const CPU_SMOOTH_WINDOW_MS = 10000;
const CPU_SMOOTH_GAP_MS = 12000;
const CPU_SMOOTH_ALPHA = 0.35;
const CPU_SMOOTH_DEADBAND = 0.7;
const cpuSmoothState = { lastTs: 0, coreSig: '', total: null, cores: new Map() };

function resetCpuSmoother() {
    cpuSmoothState.lastTs = 0;
    cpuSmoothState.coreSig = '';
    cpuSmoothState.total = null;
    cpuSmoothState.cores.clear();
}

function parseCpuUsage(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null;
    if (typeof v === 'string' && v.trim() !== '') {
        const n = Number(v);
        return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : null;
    }
    return null;
}

function stepCpuChannel(ch, val, now) {
    if (val === null) return ch;
    if (!ch || (ch.lastValidTs && (now - ch.lastValidTs) > CPU_SMOOTH_GAP_MS)) {
        const rounded = Math.round(val);
        return {
            lastValidTs: now,
            samples: [{ ts: now, val }],
            ema: val,
            shown: rounded,
            level: rounded > 80 ? 'bad' : (rounded > 50 ? 'warn' : '')
        };
    }
    ch.lastValidTs = now;
    ch.samples.push({ ts: now, val });
    const cutoff = now - CPU_SMOOTH_WINDOW_MS;
    while (ch.samples.length > 1 && (ch.samples[0].ts < cutoff || ch.samples.length > 24)) {
        ch.samples.shift();
    }
    let wSum = 0, wTotal = 0;
    for (const s of ch.samples) {
        const age = Math.max(0, Math.min(CPU_SMOOTH_WINDOW_MS, now - s.ts));
        const w = 0.5 + 0.5 * (1 - age / CPU_SMOOTH_WINDOW_MS);
        wSum += s.val * w;
        wTotal += w;
    }
    const winAvg = wTotal > 0 ? (wSum / wTotal) : val;
    ch.ema = ch.ema + CPU_SMOOTH_ALPHA * (winAvg - ch.ema);
    if (Math.abs(ch.ema - ch.shown) >= CPU_SMOOTH_DEADBAND) {
        ch.shown = Math.max(0, Math.min(100, Math.round(ch.ema)));
    }
    if (ch.level === 'bad') {
        if (ch.shown <= 76) ch.level = ch.shown > 50 ? 'warn' : '';
    } else if (ch.level === 'warn') {
        if (ch.shown > 80) ch.level = 'bad';
        else if (ch.shown <= 46) ch.level = '';
    } else {
        if (ch.shown > 80) ch.level = 'bad';
        else if (ch.shown > 50) ch.level = 'warn';
    }
    return ch;
}

// 更新 CPU 信息（严格解析有效数值 + 原地平滑更新，保留进度条过渡动画）
function updateCpuInfo(data) {
    if (!data || !Array.isArray(data.cores)) {
        console.log('CPU data missing cores:', data);
        return;
    }

    const container = document.getElementById('cpu-cores');
    if (!container) return;

    const now = Date.now();
    if (cpuSmoothState.lastTs && (now - cpuSmoothState.lastTs) > CPU_SMOOTH_GAP_MS) {
        resetCpuSmoother();
    }
    cpuSmoothState.lastTs = now;

    // 过滤非对象条目并按核心 ID 去重
    const seenIds = new Set();
    const cleanCores = [];
    for (let i = 0; i < data.cores.length; i++) {
        const core = data.cores[i];
        if (!core || typeof core !== 'object') continue;
        const id = String(core.id ?? i);
        if (seenIds.has(id)) continue;
        seenIds.add(id);
        cleanCores.push({ id, usage: parseCpuUsage(core.usage) });
    }

    if (cleanCores.length === 0) {
        cpuSmoothState.cores.clear();
        if (cpuSmoothState.coreSig !== '__empty__') {
            cpuSmoothState.total = null;
        }
        cpuSmoothState.coreSig = '__empty__';
        const parsedTotal = parseCpuUsage(data.total_usage);
        if (parsedTotal !== null) {
            cpuSmoothState.total = stepCpuChannel(cpuSmoothState.total, parsedTotal, now);
            if (cpuSmoothState.total) Tianshan.resources.cpu({average:cpuSmoothState.total.shown});
        }
        return;
    }

    const coreIds = cleanCores.map(c => c.id);
    const sig = coreIds.join(',');
    const sigChanged = cpuSmoothState.coreSig !== '' && cpuSmoothState.coreSig !== sig;
    cpuSmoothState.coreSig = sig;
    if (sigChanged) {
        cpuSmoothState.total = null;
    }

    const keepIds = new Set(coreIds);
    for (const key of cpuSmoothState.cores.keys()) {
        if (!keepIds.has(key)) cpuSmoothState.cores.delete(key);
    }

    const smoothedCores = cleanCores.map(({ id, usage }) => {
        const prev = cpuSmoothState.cores.get(id) || null;
        const ch = usage !== null ? stepCpuChannel(prev, usage, now) : prev;
        if (ch) cpuSmoothState.cores.set(id, ch);
        return { id, ch };
    });

    const explicitTotal = parseCpuUsage(data.total_usage);
    let rawTotal = explicitTotal;
    if (rawTotal === null) {
        const validCoreVals = cleanCores.map(c => c.usage).filter(v => v !== null);
        if (validCoreVals.length > 0) {
            rawTotal = validCoreVals.reduce((sum, v) => sum + v, 0) / validCoreVals.length;
        }
    }
    if (rawTotal !== null) {
        cpuSmoothState.total = stepCpuChannel(cpuSmoothState.total, rawTotal, now);
    }
    Tianshan.resources.cpu({cores:smoothedCores,average:cpuSmoothState.total?.shown});
}

// 更新单个网络链路状态灯（悬停展开连接状态，点击跳网络页）
function setNetLinkState(id, name, ok) {
    const el = document.getElementById(id);
    if (!el) return;
    const isOk = ok === true;
    const statusText = ok === null ? '-' : (isOk ? t('status.connected') : t('status.disconnected'));
    el.className = isOk ? 'net-link-lamp ok' : 'net-link-lamp';
    el.setAttribute('aria-label', `${name}: ${statusText}`);
    const st = el.querySelector('.net-link-st>span');
    if (st) st.textContent = statusText;
    else el.textContent = statusText;
}

// 更新网络信息
function updateNetworkInfo(data) {
    if (!data) return;
    const eth = data.ethernet || {};
    const wifi = data.wifi || {};
    setNetLinkState('eth-status', t('system.ethernet'), eth.status === 'connected');
    setNetLinkState('wifi-status', t('system.wifi'), !!wifi.connected);
    const ipEl = document.getElementById('ip-addr');
    if (ipEl) ipEl.textContent = eth.ip || wifi.ip || '-';
}

// 更新电源信息
function updatePowerInfo(data) {
    if (!data) return;

    // 输入电压：来自电源芯片 (GPIO47 UART)
    const chip = data.power_chip;
    const chipValid = chip?.valid === true && chip?.crc_valid === true;
    const inputVoltage = chipValid ? chip.voltage_v : undefined;
    // 内部电压：来自 ADC 监控 (GPIO18 ADC)
    const internalVoltage = data.voltage?.supply_v;

    const current = chip ? (chipValid ? chip.current_a : undefined) : data.current?.value_a;
    const power = chip ? (chipValid ? chip.power_w : undefined) : data.power?.value_w;

    // 显示输入电压（主电压）
    const voltEl = document.getElementById('voltage');
    if (voltEl) {
        const voltTxt = typeof inputVoltage === 'number' ? inputVoltage.toFixed(1) + ' V' : '-';
        voltEl.textContent = voltTxt;
        voltEl.title = voltTxt;
    }

    // 显示内部电压（如果可用）- ADC 需要 -1V 校准
    const internalVoltageElem = document.getElementById('internal-voltage');
    if (internalVoltageElem) {
        const calibratedVoltage = typeof internalVoltage === 'number' ? internalVoltage - 1.0 : null;
        const intTxt = calibratedVoltage !== null ? calibratedVoltage.toFixed(2) + ' V' : '-';
        internalVoltageElem.textContent = intTxt;
        internalVoltageElem.title = intTxt;
    }

    const curEl = document.getElementById('current');
    if (curEl) {
        const curTxt = typeof current === 'number' ? current.toFixed(2) + ' A' : '-';
        curEl.textContent = curTxt;
        curEl.title = curTxt;
    }
    const pwrEl = document.getElementById('power-watts');
    if (pwrEl) {
        const pwrTxt = typeof power === 'number' ? power.toFixed(1) + ' W' : '-';
        pwrEl.textContent = pwrTxt;
        pwrEl.title = pwrTxt;
    }
}

function setLocalTimeIntervalState(next){ localTimeInterval=next; return next; }

export {
    CPU_SMOOTH_ALPHA, CPU_SMOOTH_DEADBAND, CPU_SMOOTH_GAP_MS, CPU_SMOOTH_WINDOW_MS, USB_MUX_TARGETS,
    agxPowerState, applyProtectionWriteResult, autoSyncTriggered, computerDisplayName, cpuSmoothState,
    deviceStateInterval, fetchProtectionStatus, formatBootTimestamp, loadSystemPage, localTimeInterval,
    lpmuPollGeneration, lpmuPollingInterval, lpmuPollingMode, lpmuPollingStartTime, lpmuState, memPair,
    parseCpuUsage, powerProtectionState, refreshAgxPowerState, refreshLpmuState, refreshPowerReadings,
    refreshServicesAndLeds, refreshSystemOverview, refreshSystemPage, refreshSystemPageOnce,
    refreshUsbMuxStatus, renderProtectionSwitchState, resetCpuSmoother, runPowerWriteGate, sendAgxPower,
    sendLpmuPulse, setLocalTimeIntervalState, setNetLinkState, startDeviceStateMonitor,
    startLocalTimeUpdate, startLpmuStatePolling, stepCpuChannel, stopDeviceStateMonitor,
    stopLpmuStatePolling, syncMarquee, toggleAgxPower, toggleLpmuPower, toggleProtection, toggleUsbMux,
    updateAgxPowerButton, updateCpuInfo, updateLocalTime, updateLpmuPowerButton, updateMemoryInfo,
    updateNetworkInfo, updatePowerInfo, updateSystemInfo, updateTimeInfo, updateUsbMuxButton,
    usbMuxConfigured, usbMuxDisplayName, usbMuxTarget
}
