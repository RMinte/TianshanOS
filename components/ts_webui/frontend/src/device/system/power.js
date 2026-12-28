import { capturePageValidity, configurationRead, deleteConfiguration } from "../config/store.js"
import {
    applyProtectionWriteResult, fetchProtectionStatus, powerProtectionState,
    renderProtectionSwitchState, runPowerWriteGate, toggleProtection
} from "./dashboard.js"
import { confirmAction, failureText, reportFailure, showToast } from "../shared/feedback.js"
import { ruleNames } from "../automation/rules.js"
import { showAddRuleModal } from "../automation/editor.js"

/**
 * 显示数据源的变量列表
 */
// =========================================================================
//                         关机设置模态框
// =========================================================================

/**
 * 显示关机设置模态框
 */
let shutdownSettingsOwner = null;
const shutdownSettingsDefaults = { low_threshold: 12.6, recovery_threshold: 18.0,
    shutdown_delay: 60, recovery_hold: 5, fan_stop_delay: 60 };

function shutdownSettingsCurrent(owner) {
    return owner && shutdownSettingsOwner === owner && owner.phase !== 'closed' &&
        owner.modal.isConnected && !owner.modal.classList.contains('hidden') && owner.pageCurrent();
}

function updateShutdownSettingsControls(owner) {
    if (!shutdownSettingsCurrent(owner)) return;
    const busy = owner.phase !== 'ready' || powerProtectionState.writing || !!powerProtectionState.activeWritePromise;
    Tianshan.shutdownPanel({busy});
    renderProtectionSwitchState(owner);
}

function fillShutdownSettings(owner, config) {
    const roundVolt = v => Number.isFinite(Number(v)) ? Number(Number(v).toFixed(2)) : v;
    owner.modal.querySelector('#ss-low-voltage').value = roundVolt(config.low_threshold);
    owner.modal.querySelector('#ss-recovery-voltage').value = roundVolt(config.recovery_threshold);
    owner.modal.querySelector('#ss-shutdown-delay').value = config.shutdown_delay;
    owner.modal.querySelector('#ss-recovery-hold').value = config.recovery_hold;
    owner.modal.querySelector('#ss-fan-stop-delay').value = config.fan_stop_delay;
}

async function showShutdownSettingsModal() {
    closeShutdownSettingsModal();
    Tianshan.shutdownPanel({actions:{toggle:toggleProtection,reset:resetShutdownSettings,cancel:closeShutdownSettingsModal,save:saveShutdownSettings}});
    const modal=document.getElementById('shutdown-settings-modal');
    const owner = shutdownSettingsOwner = {
        modal,
        phase: (powerProtectionState.activeWritePromise || powerProtectionState.writing) ? 'waiting' : 'loading',
        pageCurrent: capturePageValidity(),
        loadingTimer: null
    };
    router.navigation?.onDispose(closeShutdownSettingsModal);
    const request = owner.readRequest = Symbol('settings');
    const current = () => shutdownSettingsCurrent(owner) && owner.readRequest === request;
    const status = modal.querySelector('#shutdown-settings-load-status');
    fillShutdownSettings(owner, shutdownSettingsDefaults);
    owner.loadingTimer = setTimeout(() => {
        if (current() && (owner.phase === 'loading' || owner.phase === 'waiting')) status.textContent = t('modalSettings.loading');
    }, 150);
    updateShutdownSettingsControls(owner);

    // 若上一笔电源写入（保护开关/阈值保存/恢复默认）仍在途中，等其完全落定后再同时重读最新状态与阈值配置
    while (powerProtectionState.activeWritePromise) {
        owner.phase = 'waiting';
        updateShutdownSettingsControls(owner);
        await powerProtectionState.activeWritePromise.catch(() => {});
        if (!current()) return;
    }

    owner.phase = 'loading';
    // 重开弹窗必重新确认保护开关状态，绝不盲信旧缓存直接开放点击
    powerProtectionState.status = 'unknown';
    updateShutdownSettingsControls(owner);

    const protReadPromise = fetchProtectionStatus({ modalOwner: owner });
    try {
        const result = await api.powerProtectionConfig();
        if (!current()) return;
        clearTimeout(owner.loadingTimer);
        owner.loadingTimer = null;
        if (result.code !== 0 || !result.data) {
            status.textContent = t('modalSettings.defaults');
            return;
        }
        const config = result.data;
        fillShutdownSettings(owner, {
            low_threshold: config.low_voltage_threshold ?? shutdownSettingsDefaults.low_threshold,
            recovery_threshold: config.recovery_voltage_threshold ?? shutdownSettingsDefaults.recovery_threshold,
            shutdown_delay: config.shutdown_delay_sec ?? shutdownSettingsDefaults.shutdown_delay,
            recovery_hold: config.recovery_hold_sec ?? shutdownSettingsDefaults.recovery_hold,
            fan_stop_delay: config.fan_stop_delay_sec ?? shutdownSettingsDefaults.fan_stop_delay
        });
        status.textContent = '';
    } catch (error) {
        if (!current()) return;
        clearTimeout(owner.loadingTimer);
        owner.loadingTimer = null;
        console.error('Failed to load shutdown settings:', error);
        status.textContent = t('modalSettings.defaults');
    } finally {
        if (current()) {
            clearTimeout(owner.loadingTimer);
            owner.loadingTimer = null;
            owner.phase = 'ready';
            updateShutdownSettingsControls(owner);
        }
        void protReadPromise;
    }
}

/**
 * 关闭关机设置模态框
 */
function closeShutdownSettingsModal(owner = shutdownSettingsOwner) {
    if (!owner) return;
    clearTimeout(owner.loadingTimer);
    owner.phase = 'closed';
    owner.resetPrompt?.abort();
    if (shutdownSettingsOwner === owner) {
        Tianshan.shutdownPanel(null);
        shutdownSettingsOwner = null;
    }
}

/**
 * 保存关机设置（与保护开关、恢复默认共享统一电源写门禁）
 */
async function saveShutdownSettings() {
    const owner = shutdownSettingsOwner;
    if (!shutdownSettingsCurrent(owner) || owner.phase !== 'ready' || powerProtectionState.writing || powerProtectionState.activeWritePromise) return;
    const errorDiv = document.getElementById('shutdown-settings-error');

    const config = {
        low_threshold: parseFloat(document.getElementById('ss-low-voltage').value),
        recovery_threshold: parseFloat(document.getElementById('ss-recovery-voltage').value),
        shutdown_delay: parseInt(document.getElementById('ss-shutdown-delay').value),
        recovery_hold: parseInt(document.getElementById('ss-recovery-hold').value),
        fan_stop_delay: parseInt(document.getElementById('ss-fan-stop-delay').value),
        persist: true  // 标记需要持久化
    };

    // 验证
    if (config.low_threshold >= config.recovery_threshold) {
        errorDiv.textContent = typeof t === 'function' ? t('ui.lowVoltageError') : '低电压阈值必须小于恢复电压阈值';
        errorDiv.classList.remove('hidden');
        return;
    }

    if (config.shutdown_delay < 10 || config.shutdown_delay > 600) {
        errorDiv.textContent = typeof t === 'function' ? t('ui.shutdownDelayError') : '关机倒计时必须在 10-600 秒之间';
        errorDiv.classList.remove('hidden');
        return;
    }

    owner.phase = 'writing';

    errorDiv.classList.add('hidden');
    let needsProtReconcile = false;
    await runPowerWriteGate(async () => {
        try {
            const result = await api.powerProtectionSet(config);
            if (result.code === 0) {
                needsProtReconcile = applyProtectionWriteResult(result);

                showToast(typeof t === 'function' ? t('toast.shutdownSettingsSaved') : '关机设置已保存', 'success');
                if (shutdownSettingsCurrent(owner)) {
                    owner.phase = 'closed';
    owner.resetPrompt?.abort();
                    Tianshan.dismissHomeDialog(owner.modal);
                }
            } else if (shutdownSettingsCurrent(owner)) {
                needsProtReconcile = powerProtectionState.status === 'unknown';

                errorDiv.textContent = failureText({ op: 'system.saveshutdown', result, write: false });
                errorDiv.classList.remove('hidden');
            } else {

                reportFailure({ op: 'system.saveshutdown', result, write: true });
            }
        } catch (e) {
            needsProtReconcile = powerProtectionState.status === 'unknown';

            if (!shutdownSettingsCurrent(owner)) {
                reportFailure({ op: 'system.saveshutdown', error: e, write: true });
                return;
            }
            errorDiv.textContent = failureText({ op: 'system.saveshutdown', error: e, endpoint: 'system.shutdown.set', write: true });
            errorDiv.classList.remove('hidden');
        } finally {
            if (shutdownSettingsCurrent(owner)) {
                owner.phase = 'ready';
                updateShutdownSettingsControls(owner);
            }
        }
    });
    if (needsProtReconcile || (shutdownSettingsCurrent(owner) && powerProtectionState.status === 'unknown')) {
        void fetchProtectionStatus({ modalOwner: owner });
    }
}

/**
 * 恢复默认关机设置（与保护开关、保存阈值共享统一电源写门禁）
 */
async function resetShutdownSettings() {
    const owner = shutdownSettingsOwner;
    if (!shutdownSettingsCurrent(owner) || owner.phase !== 'ready' || powerProtectionState.writing || powerProtectionState.activeWritePromise) return;
    owner.phase = 'writing';
    updateShutdownSettingsControls(owner);
    let needsProtReconcile = false;
    try {
        owner.resetPrompt = new AbortController();
        if (!await confirmAction(typeof t === 'function' ? t('ui.confirmRestoreDefaults') : '确认恢复默认设置？', { signal:owner.resetPrompt.signal, home:'alert',primary: t('system.restoreDefaults'), tone: 'neutral' })) return;
        if (!shutdownSettingsCurrent(owner)) return;
        await runPowerWriteGate(async () => {
            const config = { ...shutdownSettingsDefaults, persist: true };
            const result = await api.powerProtectionSet(config);
            if (result.code === 0) {
                needsProtReconcile = applyProtectionWriteResult(result);
                if (shutdownSettingsCurrent(owner)) fillShutdownSettings(owner, config);
                showToast(typeof t === 'function' ? t('toast.defaultsRestored') : '已恢复默认设置', 'success');
            } else {
                needsProtReconcile = powerProtectionState.status === 'unknown';
                reportFailure({ op: 'system.resetshutdown', result, write: true });
            }
        });
    } catch (e) {
        needsProtReconcile = powerProtectionState.status === 'unknown';
        reportFailure({ op: 'system.resetshutdown', error: e, write: true });
    } finally {
        if (shutdownSettingsCurrent(owner)) {
            owner.phase = 'ready';
            updateShutdownSettingsControls(owner);
        }
    }
    if (needsProtReconcile || (shutdownSettingsCurrent(owner) && powerProtectionState.status === 'unknown')) {
        void fetchProtectionStatus({ modalOwner: owner });
    }
}

/**
 * 删除规则
 */
async function deleteRule(id) {
    return deleteConfiguration('rules', id, ruleNames.get(id) || id);
}

/**
 * 编辑规则
 */
async function editRule(id) {
    const current = configurationRead('editRule');
    const params = { name: ruleNames.get(id) || id };
    try {
        // 获取规则详情
        const result = await api.call('automation.rules.get', { id }, 'GET');
        if (!current()) return;
        if (result.code !== 0 || !result.data) {
            reportFailure({ op: 'rule.load', params, result, endpoint: 'automation.rules.get' });
            return;
        }

        // 打开编辑模态框
        showAddRuleModal(result.data);
    } catch (error) {
        reportFailure({ op: 'rule.load', params, error, endpoint: 'automation.rules.get' });
    }
}

export {
    closeShutdownSettingsModal, deleteRule, editRule, fillShutdownSettings, resetShutdownSettings,
    saveShutdownSettings, showShutdownSettingsModal, shutdownSettingsCurrent, shutdownSettingsDefaults,
    shutdownSettingsOwner, updateShutdownSettingsControls
}
