import { refreshQuickActions } from "../services/dashboard.js"
import { automationHostName, loadHostSelector, loadSshCommands } from "../commands/catalog.js"
import { maintenanceLocked, refreshSshHostsList, setMaintenanceLockedState } from "../security/account.js"
import { confirmSheet, editorReadFailure, reportFailure, showToast } from "../shared/feedback.js"
import {
    refreshAutomationStatus, refreshRules, refreshSources, renderAutomationStatus, shortcutText,
    updateAutomationLock
} from "../automation/rules.js"
import { refreshActions } from "../automation/templates.js"
import { closeModal } from "../session/automation.js"

function runtimeText(key) {
    const translated = t('runtimeRepair.' + key);
    return translated && translated !== 'runtimeRepair.' + key ? translated : key;
}
async function ruleWriteWithRevision(method, id) {
    const view = configurationList('rules');
    const rule = view?.items.find(item => item.id === id);
    if (!rule) throw pageFailure('configuration_version_required');
    const params = {id, active_version: view.version};
    // Unlike update, enable/disable rejects any expected revision on an unversioned row.
    if (typeof rule.revision === 'number') params.expected_revision = rule.revision;
    return api.call(method, params);
}
// =========================================================================
//                         全局状态
// =========================================================================

// Capture once at entry; do not ask which page is current after an await.
function capturePageValidity() {
    const navigation = typeof router !== 'undefined' ? router.navigation : null;
    const content = document.getElementById('page-content');
    return () => (typeof router === 'undefined' || router.navigation === navigation) &&
        (!navigation || navigation.isCurrent()) && document.getElementById('page-content') === content;
}

// Configuration versions belong to the displayed list or editor, never a later read.
const automationLists = new Map();
const automationReads = new Map();
let automationUiGeneration = 0;
let automationConfigStatus = null;
const configText = (key, params) => t('automationConfig.' + key, params);
const configEndpoints = {rules: 'automation.rules.delete', actions: 'automation.actions.delete',
    commands: 'ssh.commands.remove', hosts: 'ssh.hosts.remove', sources: 'automation.sources.delete', variables: 'automation.variables.delete'};
function configurationRead(kind) {
    const pageCurrent = capturePageValidity(), generation = automationUiGeneration;
    const token = Symbol(kind); automationReads.set(kind, token);
    return () => pageCurrent() && generation === automationUiGeneration && automationReads.get(kind) === token;
}
function recordConfigurationList(kind, data, items) {
    automationLists.set(kind, {version: data.active_version, items, current: capturePageValidity()});
}
function configurationList(kind) {
    const view = automationLists.get(kind);
    return view?.current() ? view : null;
}
function configurationVersion(kind) {
    const version = configurationList(kind)?.version;
    if (!version) throw pageFailure('configuration_version_required');
    return version;
}
async function configurationResult(result, {refreshViews=true} = {}) {
    const data = result?.data;
    if (!data?.active_version) return;
    const previous = automationConfigStatus;
    const changed = previous
        ? previous.active_version !== data.active_version || (data.source && previous.source !== data.source)
        : [...automationLists.values()].some(view => view.current() && view.version !== data.active_version);
    const invalidate = data.saved || changed;
    if (invalidate) { ++automationUiGeneration; automationLists.clear(); }
    if (typeof data.maintenance_locked==='boolean' && data.maintenance_locked !== maintenanceLocked) {
        setMaintenanceLockedState(data.maintenance_locked);
        updateAutomationLock();
    }
    if (data.source) automationConfigStatus = data;
    renderConfigurationSummary();
    renderAutomationStatus();
    if (invalidate && refreshViews) await refreshConfigurationViews();
}

// The engine, rules and sources write one configuration. Only its snapshot
// can advance the version of the next operation. Open drafts keep their own.
async function commitAutomationToggle(endpoint, send, op, params) {
    const current = capturePageValidity(), generation = automationUiGeneration;
    let writeData, failure;
    try {
        writeData = requireApiSuccess(await send(),endpoint).data;
    } catch (error) {
        if (!current()) return;
        failure = reportFailure({op,params,error,endpoint:error.operation || endpoint,write:true});
        writeData = error.data;
    }
    if (!current()) return;
    if (op && !failure) showToast(t(`failure.ops.${op}.done`,params),'success');

    // A delayed rejection cannot supersede an already accepted snapshot.
    // A saved write (including saved_automation_paused) can still need a read.
    const late = generation !== automationUiGeneration;
    const saved = !failure || writeData?.saved;
    if (late && !saved && !failure.uncertain) return;
    if (late && writeData?.active_version && writeData.active_version===automationConfigStatus?.active_version) return;
    const statusData = late ? null : writeData;
    if (statusData?.source && statusData.active_version && !statusData.uncertain) {
        await configurationResult({data:statusData});
    } else if (saved || failure.uncertain || ['configuration_changed','not_found'].includes(failure.token)) {
        try { await refreshConfigurationStatus(); }
        catch (error) { if (current() && !failure) reportFailure({error,write:false}); }
    }
}
function renderConfigurationSummary() {
    const summary = document.getElementById('automation-config-summary');
    if (!summary || !automationConfigStatus) return;
    const d = automationConfigStatus;
    const warnings = [];
    if (!d.loaded) warnings.push(configText('notLoaded'));
    else if (d.source === 'internal') warnings.push(configText('usingInternal'));
    if (maintenanceLocked || d.uncertain) warnings.push(configText('readOnly'));
    if (d.awaiting_sd_choice) warnings.push(configText('cardChoice'));
    if (d.sd_available === false) warnings.push(configText('resourcesUnavailable'));
    Tianshan.rulesState({warnings});
}
async function refreshConfigurationStatus({refreshViews=true} = {}) {
    const current = configurationRead('config-status');
    const endpoint = 'automation.config.status';
    let result;
    try { result = await api.call(endpoint, {}, 'GET'); }
    catch (error) {
        if (current()) throw error;
        return null;
    }
    if (!current()) return null;
    await configurationResult(result,{refreshViews});
    requireApiSuccess(result, endpoint);
    return result.data;
}
function bindConfigurationEditor(modal, kind, version) {
    const pageCurrent = capturePageValidity();
    const context = {version: version || configurationList(kind)?.version, source: automationConfigStatus?.source};
    modal._configuration = context; modal.dataset.configurationClosed = 'false';
    modal.onkeydown=event=>{
        if(event.defaultPrevented || event.target.closest('[role=listbox]') ||
           modal.querySelector(':is([data-device-field],.choice-field) [aria-expanded=true]') || document.querySelector('[data-glass-popup][data-open]'))return;
        if(event.key==='Enter'&&event.target.closest('button.primary.bad'))event.preventDefault();
    };
    modal.setAttribute('role','dialog'); modal.setAttribute('aria-modal','true');
    modal.querySelector('.sf button:not(.primary)')?.focus();
    if (typeof router !== 'undefined') router.navigation?.onDispose(() => {
        if (modal._configuration === context) {
            modal.dataset.configurationClosed = 'true';
            if (modal.id === 'add-rule-modal') {if(modal.isConnected)Tianshan.ruleEditor.clear();}
            else if (modal.id==='action-modal'){if(modal.isConnected)Tianshan.actionFields(null);}
            else if (['source-edit-modal','add-source-modal'].includes(modal.id)) {if(modal.isConnected)Tianshan.sourceEditor(null);}
            else if (['host-edit-modal','revoke-host-modal'].includes(modal.id)){if(modal.isConnected)Tianshan.hostPanel(null);}
            else if (!['command-modal','deploy-key-modal'].includes(modal.id)) modal.remove();
        }
    });
    context.current = () => modal.isConnected && !modal.classList.contains('hidden') &&
        modal.dataset.configurationClosed !== 'true' && modal._configuration === context && pageCurrent();
    context.notify=(text,details,failure)=>{
        if(!context.current())return;
        editorReadFailure(modal,'automation.config.status',failure);
        Tianshan.editorNotice(modal.id,text,details);
    };
    context.notify();
    const buttons = [...modal.querySelectorAll('.sf .primary')];
    buttons.forEach(button => button.disabled = !context.version);
    context.ready = (async () => {
        if (!context.version) {
            const result = requireApiSuccess(await api.call('automation.config.status', {}, 'GET'), 'automation.config.status');
            if (!context.current()) return;
            context.version = result.data.active_version; context.source = result.data.source;
        }
        if (context.current() && !context.busy && !context.stale && !context.locked) buttons.forEach(button => button.disabled = false);
    })().catch(error => {
        if (context.current()) {const failure=describeFailure({error,endpoint:'automation.config.status',write:false});context.notify(failure.message,failure.details,failure);}
    });
    return context;
}
async function configurationEditorParams(modalId, params) {
    const context = document.getElementById(modalId)?._configuration;
    if (!context) throw pageFailure('configuration_version_required');
    await context.ready;
    if (!context.current()) throw pageFailure('configuration_changed');
    if (!context.version) throw pageFailure('configuration_version_required');
    return {...params, active_version: context.version};
}
async function configurationEditorSave(modalId, endpoint, params) {
    const modal = document.getElementById(modalId), context = modal?._configuration;
    if (maintenanceLocked && ['add-rule-modal','command-modal','source-edit-modal','add-source-modal','action-modal'].includes(modalId)) throw pageFailure('no_permission');
    if (!context) throw pageFailure('configuration_version_required');
    if (context.busy || context.stale || context.locked) return null;
    context.busy = true;
    const buttons = [...modal.querySelectorAll('button')].map(button => [button, button.disabled]);
    buttons.forEach(([button]) => button.disabled = true);
    try {
        const versioned = await configurationEditorParams(modalId, params);
        if (context.locked || context.stale) return null;
        const result = await api.call(endpoint, versioned);
        if (!context.current()) return null;
        await configurationResult(result);
        if (apiErrorReason(result) === 'configuration_changed') {
            context.stale = true;
            context.notify(configText('editorChanged'));
        }
        if (apiErrorReason(result) === 'save_outcome_unknown') await checkUnconfirmedSave(context, modal);
        return context.current() ? result : null;
    } catch (error) {
        if (error.uncertain && context.current()) await checkUnconfirmedSave(context, modal);
        if (context.current()) throw error;
        return null;
    } finally {
        context.busy = false;
        if (context.current()) buttons.forEach(([button, disabled]) => {
            button.disabled = disabled || (button.matches('.sf .primary') && (context.stale || context.locked));
        });
    }
}

// Read back without replaying a write or advancing the draft's original version.
async function checkUnconfirmedSave(context, modal) {
    if (!['add-rule-modal','command-modal','add-source-modal','source-edit-modal'].includes(modal.id)) return;
    context.stale = true;
    context.notify(t('failure.reasons.save_outcome_unknown.hint'));
    try {
        const status = await refreshConfigurationStatus();
        if (!context.current() || !status?.loaded || status.uncertain) return;
        if (status.active_version === context.version) {
            context.stale = false;
            context.notify();
        }
    } catch { /* Keep the draft read-only if the device is still unavailable. */ }
}

function configurationEditorRead(modalId) {
    const modal = document.getElementById(modalId), context = modal?._configuration;
    return async data => {
        if (!context) return false;
        await context.ready;
        if (!context.current()) return false;
        if (data?.active_version !== context.version) {
            context.stale = true;
            context.notify(configText('editorChanged'));
            modal.querySelectorAll('.sf .primary').forEach(button => button.disabled = true);
            return false;
        }
        return true;
    };
}
async function refreshConfigurationViews() {
    const calls = [];
    if (document.getElementById('rules-list')) calls.push(refreshRules(), refreshActions(), refreshSources(), refreshAutomationStatus());
    if (document.getElementById('commands-list')) {
        const current = capturePageValidity();
        calls.push((async () => {
            await loadSshCommands();
            if (current()) await loadHostSelector();
        })());
    }
    if (document.getElementById('ssh-hosts-table-body')) calls.push(refreshSshHostsList());
    if (document.getElementById('user-variables-body')) calls.push(refreshUserVariables());
    if (document.getElementById('quick-actions-grid')) calls.push(refreshQuickActions());
    await Promise.allSettled(calls);
}
async function showAutomationConfig() {
    Tianshan.backupState(null);
    Tianshan.backupState({open:true,locked:maintenanceLocked,close:()=>closeModal('automation-config-modal'),run:automationConfigOperation});
    const modal=document.getElementById('automation-config-modal');
    router.navigation?.onDispose(()=>{if(modal.isConnected)Tianshan.backupState(null)});
    modal.querySelector('.sf button').focus();
    try{
        const status=await refreshConfigurationStatus();
        if(modal.isConnected&&modal.dataset.configurationClosed!=='true'&&status)renderAutomationConfig(modal,status);
    } catch (error) {
        if (!modal.isConnected || modal.dataset.configurationClosed === 'true') return;
        const endpoint = 'automation.config.status';
        const failure = describeFailure({error, endpoint, write:false});
        editorReadFailure(modal, endpoint, failure);
        Tianshan.backupState({error:failure});
    }
}
const readOnlyConfigOperations = new Set(['check', 'dependencies']);
function renderAutomationConfig(modal,status) {
    if(!modal.isConnected)return;
    editorReadFailure(modal,'automation.config.status',null);
    Tianshan.backupState({status,locked:maintenanceLocked,error:!status.loaded&&status.load_error?
        describeFailure({token:status.load_error,write:false}):undefined});
}
function configurationChanges(diff){
    const sections=[];
    for(const key of ['added','changed','removed']){
        const rows=diff?.[key]||[];
        if(rows.length)sections.push({title:configText(key,{count:rows.length}),
            items:rows.map(item=>configText('kind_'+item.collection)+' · '+(item.name||item.id))});
    }
    if(diff?.settings_changed)sections.push({title:configText('settingsChanged')});
    if(diff?.complete===false)sections.push({title:configText('diffIncomplete')});
    return sections.length?sections:[{title:configText('noDifference')}];
}
async function automationConfigOperation(operation, modal = document.getElementById('automation-config-modal')) {
    if (!modal || modal.dataset.busy === 'true' || (maintenanceLocked && !readOnlyConfigOperations.has(operation))) return;
    const pageCurrent=capturePageValidity(),status=automationConfigStatus;
    const current=()=>pageCurrent()&&modal.isConnected&&modal.dataset.configurationClosed!=='true';
    Tianshan.backupState({busy:true,result:undefined});
    try {
        let result;
        if (operation === 'dependencies') {
            const report = await checkAutomationDependencies(status.active_version, current);
            if (current()) Tianshan.backupState({result:report});
            return;
        }
        if (operation === 'check') result = await api.call('automation.config.refresh', {}, 'POST');
        else if (operation === 'backup') result = await api.call('automation.config.backup', {active_version: status.active_version}, 'POST');
        else if (operation === 'enable' || operation === 'disable') result = await api.call('automation.config.enable', {enabled: operation === 'enable', active_version: status.active_version}, 'POST');
        else {
            const preview = requireApiSuccess(await api.call('automation.config.preview', {operation}, 'POST'), 'automation.config.preview').data;
            if (!current() || !modal.isConnected) return;
            modal.classList.add('hidden');
            const accepted = await confirmSheet({title: configText(operation), primary: configText(operation),
                tone: operation === 'use_sd' ? 'neutral' : 'danger', width: 560,
                content:{kind:'changes',intro:configText('confirm_'+operation),sections:configurationChanges(preview.diff),
                    outcome:configText(preview.will_remain_paused?'willStayPaused':'willRun')}});
            modal.classList.remove('hidden');
            if (!accepted || !current() || !modal.isConnected || maintenanceLocked) return;
            result = await api.call('automation.config.apply', {operation, active_version: preview.active_version, target_version: preview.target_version}, 'POST');
        }
        if (!current() || !modal.isConnected) return;
        await configurationResult(result);
        if (!current()) return;
        if (result.code !== 0) {Tianshan.backupState({result:describeFailure({result,write:!readOnlyConfigOperations.has(operation)})});return;}
        renderAutomationConfig(modal, result.data);
        if (operation !== 'check') showToast(configText(operation === 'backup' ? 'backupSaved' : 'operationDone'), 'success');

    } catch(error){
        if(current())Tianshan.backupState({result:describeFailure({error,write:!readOnlyConfigOperations.has(operation)})});
    } finally {
        if(current()){
            if(automationConfigStatus)renderAutomationConfig(modal,automationConfigStatus);
            Tianshan.backupState({busy:false});
            modal.querySelector('.sf button').focus();
        }
    }
}
// Read one list at a time to bound device memory. A mixed snapshot cannot prove a reference is missing.
async function checkAutomationDependencies(version, current) {
    const lists = {};
    for (const endpoint of ['ssh.hosts', 'ssh.commands', 'automation.actions', 'automation.sources', 'automation.rules']) {
        if (!current()) return '';
        const kind = endpoint.split('.')[1];
        const name = endpoint + '.list';
        const data = requireApiSuccess(await api.call(name, {}, 'GET'), name).data;
        if (!version || data?.active_version !== version) return configText('dependencyChanged');
        const items = data[kind === 'actions' ? 'templates' : kind];
        if (!Array.isArray(items) || data.invalid_items || items.some(item => !item?.id || item.invalid) ||
            (data.total ?? data.count ?? items.length) !== items.length) return configText('dependencyIncomplete');
        lists[kind] = new Map(items.map(item => [item.id, item]));
    }
    const problems = new Set();
    function inspect(owner, kind, id) {
        const target = lists[kind].get(id);
        if (!target || target.enabled === false) {
            const label = owner.name || owner.label || owner.id;
            const reason = target ? shortcutText('off') : runtimeText('referenceUnresolved');
            problems.add(label + ' → ' + configText('kind_' + kind) + ' · ' + reason);
        }
        return target;
    }
    function inspectStep(owner, step) {
        const a = step.template_id ? inspect(owner, 'actions', step.template_id) : step;
        if (a?.type === 'ssh_cmd_ref') inspect(owner, 'commands', a.cmd_id || a.ssh_ref?.cmd_id);
        if (a?.type === 'ssh' || a?.type === 'ssh_cmd') inspect(owner, 'hosts', a.host_ref || a.ssh?.host_ref);
    }
    for (const rule of lists.rules.values()) for (const step of rule.actions || []) inspectStep(rule, step);
    for (const template of lists.actions.values()) inspectStep(template, template);
    for (const command of lists.commands.values()) inspect(command, 'hosts', command.host_id);
    for (const source of lists.sources.values()) if (source.ssh_host_id) inspect(source, 'hosts', source.ssh_host_id);
    if (!problems.size) return configText('dependenciesOk');
    return [...problems];
}

const configurationDeletesInFlight = new Set();
async function deleteConfiguration(kind, id, name = id, view = configurationList(kind)) {
    if (maintenanceLocked && ['commands','rules','sources','actions','variables'].includes(kind)) return;
    const key = kind + ':' + id;
    if (configurationDeletesInFlight.has(key)||document.getElementById('configuration-delete-modal')) return;
    const version = view?.version;
    if (!version) {reportFailure({token: 'configuration_version_required', write: false});return;}
    configurationDeletesInFlight.add(key);
    if (kind === 'variables') document.getElementById('user-variables-modal')?.classList.add('hidden');
    const pageCurrent = capturePageValidity();
    const op = {rules: 'rule.delete', actions: 'action.delete', commands: 'command.delete', sources: 'source.delete', hosts: 'host.remove', variables: 'variable.delete'}[kind];
    let force=false,impact=null,ready=false,busy=false,stale=false,pauseRequired=false,previewError,errorMessage,modal;
    const current=()=>pageCurrent()&&modal.isConnected;
    function cleanup(){
        if(!modal.isConnected)return;
        Tianshan.deletion(null);
        configurationDeletesInFlight.delete(key);
        if(kind==='variables'&&pageCurrent())document.getElementById('user-variables-modal')?.classList.remove('hidden');
    }
    const render=()=>Tianshan.deletion({force,impact,ready,busy,stale,locked:maintenanceLocked,
        pauseRequired:!!(pauseRequired||impact?.requires_pause),previewError,error:errorMessage});
    const showRecheck=details=>{
        stale=true;
        errorMessage=describeFailure(details);
    };
    async function recheck(){
            if (busy) return;
            busy = true; render();
            try {
                automationLists.delete(kind);
                await refreshConfigurationViews();
                if (!current()) return;
                const refreshed = configurationList(kind);
                if (!refreshed) throw pageFailure('configuration_version_required');
                const target = refreshed.items.find(item => item.id === id);
                cleanup();
                await deleteConfiguration(kind, id, target?.name || target?.label || name, refreshed);
            } catch (error) {
                if (current()) showRecheck({error, write: false});
            } finally {busy = false; if (current()) render();}
    }
    async function submit({pause,replacement}){
        if(!current()||maintenanceLocked||busy||stale||(!force&&!ready))return;
        if(force&&(pauseRequired||impact?.requires_pause)&&!pause)return;
        const params = {[kind === 'variables' ? 'name' : 'id']: id, active_version: version, ...(force ? {force: true, pause_automation: pause} :
            replacement ? {replacement_id: replacement} : {mode: 'cascade'})};
        busy = true;render();
        try {
            const result = await api.call(configEndpoints[kind], params);
            if (!current()) return;
            await configurationResult(result);
            if (!current()) return;
            if (result.code === 0) {
                const details = result.data?.impact;
                const message = result.data?.paused && params.pause_automation ? configText('deletedPaused', {name}) : configurationDeleteSummary(name, details);
                cleanup();showToast(message, 'success');
            } else {
                if (apiErrorReason(result) === 'pause_required') {force = true;pauseRequired = true;impact = result.data?.impact || impact;}
                if (apiErrorReason(result) === 'configuration_changed') showRecheck({op, params: {name}, result, write: true});
                else errorMessage=describeFailure({op, params: {name}, result, write: true});
                render();
            }
        } catch (error) {if(current())errorMessage=describeFailure({op, params: {name}, error, write: true});}
        finally {busy = false;if (current()) render();}
    }
    const choices=['actions','commands','hosts'].includes(kind)?(view.items||[]).filter(r=>r?.id&&r.id!==id&&r.enabled!==false):[];
    Tianshan.deletion({title:configText('deleteTitle',{name}),choices,cancel:()=>{if(!busy)cleanup()},submit,recheck,
        select:next=>{if(!busy){force=next;render()}},force,ready,busy,stale,pauseRequired,locked:maintenanceLocked});
    modal=document.getElementById('configuration-delete-modal');
    router.navigation?.onDispose(cleanup);
    modal.querySelector('[data-delete-cancel]').focus();
    try {
        const result = await api.call(configEndpoints[kind], {[kind === 'variables' ? 'name' : 'id']: id, active_version: version, preview: true});
        if (!current()) return;
        if (result.code === 0) {
            impact=result.data?.impact;
            ready = true;
        }
        else {
            previewError=describeFailure({result, write: false});
            if (apiErrorReason(result) === 'configuration_changed') showRecheck({result, write: false});
        }
        render();
    } catch (error) {if (current()) {previewError=describeFailure({error, write: false});render();}}
}


function configurationDeleteSummary(name, impact) {
    const parts = [configText('deletedTarget', {name})];
    for (const kind of ['rules', 'actions', 'commands', 'sources']) {
        for (const effect of ['delete', 'disable', 'update']) {
            const count = (impact?.[kind] || []).filter(row => row.effect === effect).length;
            if (count) parts.push(configText('effect_' + effect, {kind: configText('kind_' + kind), count}));
        }
    }
    return parts.join(' ');
}
function fillCommandHost(hostId,cmd={}) {
    const hosts=(window._cmdHostsList||[]).map(item=>({value:item.id,label:automationHostName(item.id,item.host)+' · '+item.host}));
    Tianshan.configureCommand({
        hosts,host:hosts.some(item=>item.value===hostId)?hostId:'',
        enabled:cmd.enabled!==false,nohup:!!cmd.nohup,
        serviceMode:!!cmd.serviceMode,stopOnMatch:!!cmd.stopOnMatch
    });
}
async function showUserVariables() {
    Tianshan.configuredVariables(null);
    Tianshan.configuredVariables({open:true,locked:maintenanceLocked,remove:deleteUserVariable});
    const modal=document.getElementById('user-variables-modal');
    router.navigation?.onDispose(()=>{if(modal.isConnected)Tianshan.configuredVariables(null)});
    modal.querySelector('.xbtn').focus();
    await refreshUserVariables();
}
async function refreshUserVariables() {
    const body = document.getElementById('user-variables-body'), current = configurationRead('variables');
    if (!body) return;
    try {
        const result = requireApiSuccess(await api.call('automation.variables.list', {configured_only: true}, 'GET'), 'automation.variables.list');
        if (!current() || !body.isConnected) return;
        const variables = (result.data.variables || []).map(variable => ({...variable, id: variable.name}));
        recordConfigurationList('variables', result.data, variables);
        Tianshan.configuredVariables({items:variables,failure:undefined,locked:maintenanceLocked});
    }catch(error){if(current()&&body.isConnected)Tianshan.configuredVariables({failure:describeFailure({error,write:false})});}
}
function deleteUserVariable(name) {
    return deleteConfiguration('variables', name, name);
}

function setAutomationUiGenerationState(next){ automationUiGeneration=next; return next; }

function setAutomationConfigStatusState(next){ automationConfigStatus=next; return next; }

export {
    automationConfigOperation, automationConfigStatus, automationLists, automationReads,
    automationUiGeneration, bindConfigurationEditor, capturePageValidity, checkAutomationDependencies,
    checkUnconfirmedSave, configEndpoints, configText, configurationChanges, configurationDeleteSummary,
    configurationDeletesInFlight, configurationEditorParams, configurationEditorRead,
    configurationEditorSave, configurationList, configurationRead,
    commitAutomationToggle, configurationResult, configurationVersion, deleteConfiguration, deleteUserVariable, fillCommandHost,
    readOnlyConfigOperations, recordConfigurationList, refreshConfigurationStatus,
    refreshConfigurationViews, refreshUserVariables, renderAutomationConfig, renderConfigurationSummary,
    ruleWriteWithRevision, runtimeText, setAutomationConfigStatusState, setAutomationUiGenerationState,
    showAutomationConfig, showUserVariables
}
