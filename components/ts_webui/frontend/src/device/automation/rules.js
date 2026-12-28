import {
    automationConfigStatus, capturePageValidity, configurationRead, configurationResult,
    configurationVersion, recordConfigurationList, refreshConfigurationStatus,
    refreshConfigurationViews, renderAutomationConfig, ruleWriteWithRevision,
    setAutomationConfigStatusState, showUserVariables
} from "../config/store.js"
import { subscriptionManager } from "../session/connection.js"
import { isEnglish } from "../shared/controls.js"
import {
    automaticStartMessage, startAutomaticStartRefresh, stopServiceStatusRefresh
} from "../services/dashboard.js"
import { fieldError } from "../network/settings.js"
import { releaseExecDisplay } from "../commands/execution.js"
import { maintenanceLocked } from "../security/account.js"
import { copyTextToClipboard, reportFailure, showToast } from "../shared/feedback.js"
import { refreshActions } from "./templates.js"
import { showAddSourceModal, sourceTypeLabel } from "./sources.js"
import { showAddRuleModal, stepLabel } from "./editor.js"

// 旧路由 #/logs 会自动重定向到 #/terminal 并打开日志模态框
// =========================================================================

// =========================================================================
//                         自动化引擎页面
// =========================================================================

const shortcutText = (key, params) => t('shortcuts.' + key, params);

function newAutomationId(prefix) {
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    return prefix + '_' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

async function copyTechnicalId(button) {
    try {
        await copyTextToClipboard(button.previousElementSibling.textContent);
        showToast(shortcutText('copied'), 'success');
    } catch { showToast(shortcutText('copyFailed'), 'error'); }
}
function validBytes(input, max, value = input.value) {
    if (!value.includes('\0') && new TextEncoder().encode(value).length <= max) return true;
    fieldError(input, shortcutText('tooLong', {max}));
    return false;
}

function switchAutomationView(view) {
    const commands = view === 'commands';
    if (commands === !!document.querySelector('.page-commands')) return;
    history.replaceState(null, '', '#/automation' + (commands ? '?view=commands' : ''));
    router.navigate();
}

function updateAutomationLock() {
    const page = document.querySelector('.page-automation, .page-commands');
    if (!page) return;
    Tianshan.automationState(maintenanceLocked,!!window._cmdHostsList?.length);
    Tianshan.rulesState({locked:maintenanceLocked});
    Tianshan.sourceState({locked:maintenanceLocked});
    Tianshan.commandList({locked:maintenanceLocked});
    document.querySelectorAll('[data-auto-write]').forEach(b => {
        b.disabled = maintenanceLocked || (b.classList.contains('command-empty-action') && !window._cmdHostsList?.length);
    });
    for (const id of ['add-rule-modal','command-modal','source-edit-modal','add-source-modal','configuration-delete-modal','action-modal']) {
        const modal = document.getElementById(id);
        if (!modal || modal.classList.contains('hidden')) continue;
        modal.querySelectorAll('.sf .primary').forEach(b => {
            if (maintenanceLocked) b.disabled = true;
        });
        const context = modal._configuration;
        if (context?.locked && !maintenanceLocked) {
            context.locked = false;
            if (!context.stale && context.version && !context.busy) {
                context.notify();
                modal.querySelectorAll('.sf .primary').forEach(b => b.disabled = false);
            }
        }
        if (maintenanceLocked && context) {
            context.locked = true;
            context.notify(shortcutText('locked'));
        }
    }
    Tianshan.configuredVariables({locked:maintenanceLocked});
    if(document.getElementById('configuration-delete-modal'))Tianshan.deletion({locked:maintenanceLocked});
    const config = document.getElementById('automation-config-modal');
    if (config && automationConfigStatus && config.dataset.busy !== 'true') renderAutomationConfig(config, automationConfigStatus);
}

function renderRuleTile(rule, paused) {
    const enabled = rule.enabled !== false;
    const blocked = paused || rule.runtime_active === false || !enabled || !rule.allow_manual_trigger || rule.reference_unresolved;
    const conditions = rule.conditions?.items ?? rule.conditions ?? [];
    const first = conditions[0];
    const symbols = {eq:'==',ne:'!=',lt:'<',le:'<=',gt:'>',ge:'>=',contains:t('automation.operatorContains')};
    const summary = rule.manual_trigger ? (rule.show_on_dashboard ? stepLabel('quick') : t('common.manual')) : first ?
        `${first.variable} ${symbols[first.operator] || '=='} ${first.value}${conditions.length > 1 ? ' …' : ''}` : shortcutText('noConditions');
    const status = !enabled ? shortcutText('off') : rule.show_on_dashboard ? shortcutText('dashboard') : shortcutText('background');
    return {id:rule.id,icon:rule.icon,name:rule.name||rule.id,enabled,blocked:!!blocked,status,
        summary:summary+' · '+shortcutText('steps',{count:rule.actions_count ?? rule.actions?.length ?? 0}),
        start:automaticStartMessage(rule.automatic_start)};
}

async function duplicateRule(id) {
    if (maintenanceLocked) return;
    const current = configurationRead('editRule');
    try {
        const version = configurationVersion('rules');
        const result = requireApiSuccess(await api.call('automation.rules.get', {id}, 'GET'), 'automation.rules.get');
        if (!current() || maintenanceLocked) return;
        if (result.data.active_version !== version) throw pageFailure('configuration_changed');
        // A fresh editor owns the ID, including retries after an interrupted save.
        showAddRuleModal(result.data, true);
    } catch (error) { if (current()) reportFailure({error,write:false}); }
}

function showExternalSources() {
    Tianshan.sourceState({open:true});
    document.querySelector('#sources-modal .xbtn').focus();
    return refreshSources();
}

function closeExternalSources() {
    Tianshan.sourceState({open:false});
    document.getElementById('auto-sources')?.focus();
}

async function setAutomationEnabled(version, enabled) {
    if (maintenanceLocked) return;
    const current = capturePageValidity();
    const endpoint = 'automation.config.enable';
    const controls = document.getElementById('automation-status');
    if(!controls||controls.disabled)return;
    controls.disabled = true;
    try {
        const result = await api.call(endpoint, {active_version:version, enabled}, 'POST');
        if (!current()) return;
        await configurationResult(result);
        requireApiSuccess(result, endpoint);
    } catch (error) {
        if (current()) reportFailure({error, endpoint, write:true});
    } finally {
        if (current()) {
            await refreshConfigurationStatus().catch(error => reportFailure({error,write:false}));
            if (current()) await refreshAutomationStatus();
        }
        controls.disabled = false;
    }
}

async function loadAutomationPage() {
    const pageCurrent = capturePageValidity();
    stopServiceStatusRefresh();
    releaseExecDisplay();
    const content = document.getElementById('page-content');
    Tianshan.automationState(true,false,false);
    Tianshan.rulesState(null);
    Tianshan.sourceState(null);
    Tianshan.renderAutomation({
        data: {title: shortcutText('sources')},
        actions: {close:closeExternalSources, variables:showUserVariables, add:showAddSourceModal}
    });
    const refresh = async () => {
        const status = await refreshConfigurationStatus().catch(error=>reportFailure({error,endpoint:'automation.config.status',write:false}));
        if (!pageCurrent()) return;
        if (!status?.active_version) setAutomationConfigStatusState(null);
        updateAutomationLock();
        await Promise.allSettled([refreshAutomationStatus(), refreshRules(), refreshSources(), refreshActions()]);
    };
    if (typeof subscriptionManager!=='undefined' && subscriptionManager && router.navigation) {
        const manager=subscriptionManager;
        manager.subscribe('security.lock',refresh);
        router.navigation.onDispose(()=>manager.unsubscribe('security.lock',refresh));
    }
    await refresh();
}


// The engine and configuration arrive independently. Keep the engine snapshot on this page.
function renderAutomationStatus() {
    const container = document.getElementById('automation-status');
    const engine = container?._engine;
    if (!engine) return;
    const cfg = automationConfigStatus;
    const enabled = !!cfg?.enabled && !cfg.paused;
    // The engine stays running when the configuration disables rule triggers.
    const [stateClass, stateKey] =
        !cfg?.loaded || cfg.uncertain ? ['', 'common.unknown'] :
        !enabled ? ['', 'shortcuts.disabled'] :
        engine.state === 'running' ? ['ok', 'shortcuts.running'] :
        engine.state === 'paused' ? ['warn', 'automationPage.statePaused'] :
        ['', 'automationPage.stateStopped'];
    Tianshan.rulesState({engine:{state:stateClass,text:t(stateKey),version:cfg?.active_version||'',
        enabled,disabled:!cfg?.loaded||!!cfg.uncertain},engineFailure:undefined});
}

/**
 * 刷新自动化引擎状态
 */
async function refreshAutomationStatus() {
    const pageCurrent = capturePageValidity();
    const container = document.getElementById('automation-status');
    if (!container) return;

    try {
        const result = await api.call('automation.status', null, 'GET');
        if (!pageCurrent()) return;
        if (result.code !== 0 || !result.data) throw new ApiOperationError(result, 'automation.status');
        container._engine = result.data;
        renderAutomationStatus();
    } catch (error) {
        if (!pageCurrent()) return;
        delete container._engine;
        Tianshan.rulesState({engine:undefined,engineFailure:describeFailure({op:'engine.status',error,endpoint:'automation.status'})});
    }
}

/**
 * 格式化运行时长（秒）
 */
function formatUptimeSec(seconds) {
    if (seconds < 60) return t('automationPage.uptimeSecsBrief', { n: seconds });
    if (seconds < 3600) return t('automationPage.uptimeMinSecBrief', { m: Math.floor(seconds / 60), s: seconds % 60 });
    return t('automationPage.uptimeHrMinBrief', { h: Math.floor(seconds / 3600), m: Math.floor((seconds % 3600) / 60) });
}

/**
 * 自动化引擎控制
 */
async function automationControl(action) {
    const op = `engine.${action}`;   // start | stop | pause | reload
    const endpoint = `automation.${action}`;
    try {
        const result = await api.call(endpoint);
        if (result.code === 0) showToast(t(`failure.ops.${op}.done`), 'success');
        else reportFailure({ op, result, endpoint });
    } catch (error) {
        reportFailure({ op, error, endpoint, write: true });
    }
    await refreshAutomationStatus();   // whatever happened, show the engine's real state
}

/**
 * 刷新规则列表
 */
async function refreshRules() {
    const pageCurrent = configurationRead('rules');
    const container = document.getElementById('rules-list');
    if (!container) return;

    try {
        const result = await api.call('automation.rules.list', null, 'GET');
        if (!pageCurrent()) return;
        if (result.code === 0 && result.data && result.data.rules) {
            const rules = result.data.rules;
            recordConfigurationList('rules', result.data, rules);
            ruleNames.clear();
            for (const r of rules) ruleNames.set(r.id, r.name || r.id);
            Tianshan.rulesState({rows:rules.map(r=>renderRuleTile(r,result.data.paused)),failure:undefined});
            if(rules.length)startAutomaticStartRefresh();
        } else {
            Tianshan.rulesState({rows:undefined,failure:describeFailure({op:'rule.list',result,endpoint:'automation.rules.list'})});
        }
    } catch (error) {
        if (!pageCurrent()) return;
        Tianshan.rulesState({rows:undefined,failure:describeFailure({op:'rule.list',error,endpoint:'automation.rules.list'})});
    }
}

/**
 * 切换规则启用状态
 */
const ruleNames = new Map();   // rule id -> display name (filled by refreshRules) so messages can name the rule
const actionNames = new Map();   // action template id -> display name (filled by refreshActions)
const sourceNames = new Map();   // data source id -> display name (filled by refreshSources)

async function toggleRule(id, enable) {
    const op = enable ? 'rule.enable' : 'rule.disable';
    const endpoint = enable ? 'automation.rules.enable' : 'automation.rules.disable';
    const params = { name: ruleNames.get(id) || id };
    const current = capturePageValidity();
    try {
        const result = await ruleWriteWithRevision(endpoint, id);
        if (!current()) return;
        await configurationResult(result);
        if (result.code === 0) {
            showToast(t(`failure.ops.${op}.done`, params), 'success');

            return;
        }
        const failure = reportFailure({ op, params, result, endpoint: result.endpoint || endpoint });
        // The list the user acted on is stale: show the real state.
        if (['configuration_changed', 'not_found', 'save_outcome_unknown'].includes(failure.token)) await refreshConfigurationViews();
    } catch (error) {
        if (!current()) return;
        reportFailure({ op, params, error, endpoint, write: true });
    }
}

/**
 * 手动触发规则
 */
async function triggerRule(id) {
    const params = { name: ruleNames.get(id) || id };
    const endpoint = 'automation.rules.trigger';
    try {
        const result = await api.call(endpoint, {id,active_version:configurationVersion('rules')});
        if (result.code === 0) showToast(t('failure.ops.rule.trigger.done', params), 'success');
        else reportFailure({ op: 'rule.trigger', params, result, endpoint });
    } catch (error) {
        reportFailure({ op: 'rule.trigger', params, error, endpoint, write: true });
    }
}

/**
 * 刷新数据源列表
 */
async function refreshSources() {
    const pageCurrent = configurationRead('sources');
    const container = document.getElementById('sources-list');
    if (!container) return;

    try {
        const result = await api.call('automation.sources.list', null, 'GET');
        if (!pageCurrent()) return;
        if (result.code === 0 && result.data && result.data.sources) {
            const sources = result.data.sources;
            recordConfigurationList('sources', result.data, sources);
            sourceNames.clear();
            for (const s of sources) sourceNames.set(s.id, s.label || s.id);
            Tianshan.sourceState({locked:maintenanceLocked,failure:undefined,rows:sources.map(s=>({
                id:s.id,name:s.label||s.id,type:isEnglish()?sourceTypeLabel(s.type):s.type||'unknown',enabled:!!s.enabled,
                interval:s.poll_interval_ms?(s.poll_interval_ms/1000)+' '+t('time.seconds'):'-'
            }))});
        } else {
            Tianshan.sourceState({failure:describeFailure({op:'source.list',result,endpoint:'automation.sources.list'})});
        }
    } catch (error) {
        if (!pageCurrent()) return;
        Tianshan.sourceState({failure:describeFailure({op:'source.list',error,endpoint:'automation.sources.list'})});
    }
}

/**
 * 格式化时间为相对时间
 */
function formatTimeAgo(timestamp) {
    const now = Date.now();
    const ts = typeof timestamp === 'number' ? timestamp * 1000 : new Date(timestamp).getTime();
    const diff = now - ts;

    if (diff >= 0 && diff < 86400000) {
        return formatAgeMs(diff);
    }
    return new Date(ts).toLocaleString();
}

function formatAgeMs(ageMs) {
    const age = Math.max(0, ageMs);
    if (age < 1000) return t('common.justNow');
    if (age < 60000) return Math.floor(age / 1000) + t('common.secondsAgo');
    if (age < 3600000) return Math.floor(age / 60000) + t('common.minutesAgo');
    if (age < 86400000) return Math.floor(age / 3600000) + t('common.hoursAgo');
    const days = Math.floor(age / 86400000);
    return days + t(days === 1 ? 'common.dayAgo' : 'common.daysAgo');
}

function formatVariableUpdateTime(variable) {
    if (!variable) return '-';
    if (typeof variable.age_ms === 'number') {
        return formatAgeMs(variable.age_ms);
    }
    if (variable.updated_at) {
        return formatTimeAgo(variable.updated_at);
    }
    return '-';
}

export {
    actionNames, automationControl, closeExternalSources, copyTechnicalId, duplicateRule, formatAgeMs,
    formatTimeAgo, formatUptimeSec, formatVariableUpdateTime, loadAutomationPage, newAutomationId,
    refreshAutomationStatus, refreshRules, refreshSources, renderAutomationStatus, renderRuleTile,
    ruleNames, setAutomationEnabled, shortcutText, showExternalSources, sourceNames,
    switchAutomationView, toggleRule, triggerRule, updateAutomationLock, validBytes
}
