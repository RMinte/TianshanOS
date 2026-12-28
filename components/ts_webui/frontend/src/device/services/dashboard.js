import { visibleInterval } from "../shared/visibleInterval.js"
import { orderedQuickRules } from './quickOrder.js'
import {
    capturePageValidity, configurationRead, configurationVersion, recordConfigurationList, runtimeText
} from "../config/store.js"
import {
    SERVICE_CHANGE_TOPIC, refreshInterval, setRefreshIntervalState, subscriptionManager, ws
} from "../session/connection.js"
import {
    stopClock, stopLpmuStatePolling, updateTimeInfo
} from "../system/dashboard.js"
import { logWidgetTimers, stopLogReading } from "../widgets/dashboard.js"
import { renderQuickActionNotice } from "../commands/catalog.js"
import { currentNohupInfo, releaseExecDisplay, serviceStartInFlight } from "../commands/execution.js"
import { maintenanceLocked, setMaintenanceLockedState } from "../security/account.js"
import { confirmAction, reportFailure, showToast } from "../shared/feedback.js"
import { updateAutomationLock } from "../automation/rules.js"

// ==================== 快捷操作（手动触发规则） ====================

/**
 * 刷新快捷操作面板
 */
function automaticStartMessage(start) {
    if(!start || start.state==='manual')return '';
    if(start.state==='starting')return t('automaticStart.starting');
    if(start.state==='waiting'){
        const key=['service_process_unconfirmed','service_outcome_unknown'].includes(start.reason)?'checking':'waiting';
        return t('automaticStart.'+key,{seconds:Math.ceil((start.retry_after_ms||0)/1000)});
    }
    if(start.reason==='automatic_start_timeout')return t('automaticStart.timeout');
    const why=t('failure.reasons.'+start.reason+'.why');
    return t('automaticStart.failed',{reason:why&&!why.startsWith('failure.reasons.')?why:t('automaticStart.unknownReason')});
}
function renderAutomaticStarts(items) {
    const states=new Map(items.map(item=>[item.id,item]));
    if (!document.getElementById('quick-actions-grid')?.quickOrder?.deferStarts(items)) {
        Tianshan.quickStarts(new Map(items.map(item=>[item.id,automaticStartMessage(item)])));
    }
    document.querySelectorAll('#rules-list [data-rule-start-status]').forEach(note=>{
        note.textContent=automaticStartMessage(states.get(note.dataset.ruleStartStatus));
        note.hidden=!note.textContent;
    });
}
let automaticStartPoll=null;
function startAutomaticStartRefresh() {
    if(automaticStartPoll)return;
    const current=capturePageValidity();let reading=false;
    const refresh=async()=>{
        if(!current()||document.hidden||reading)return;
        reading=true;
        try {
            const response=await api.call('automation.status', null, 'GET');
            if(current()&&response.code===0)renderAutomaticStarts(response.data?.automatic_starts||[]);
        } catch (_) { /* Existing page connection state reports transport failures. */ }
        finally {reading=false;}
    };
    automaticStartPoll=visibleInterval(refresh,10000);
    router.navigation?.onDispose(()=>{automaticStartPoll();automaticStartPoll=null;});
    return refresh();
}

async function refreshQuickActions(initial = false) {
    const valid = configurationRead('quick-rules');
    const container = document.getElementById('quick-actions-grid');
    if (!container || container.quickOrder?.deferRefresh()) return;

    try {
        const result = await api.call('automation.rules.list', null, 'GET');
        if (!valid() || container.quickOrder?.deferRefresh()) return;
        if (result.code === 0 && result.data && result.data.rules) {
            if (result.data.loaded !== true) {
                renderQuickActionNotice(container, result.data.load_error ? 'unavailable' : 'loading', result.data.load_error);
                return;
            }
            const allRules = result.data.rules;
            recordConfigurationList('quick-rules', result.data, allRules);
            const manualRules = orderedQuickRules(allRules, container.quickOrder?.order ?? []);
            if (manualRules.length > 0) {
                const items=manualRules.map(rule=>{
                    const enabled=rule.enabled!==false;
                    const cleanName = (rule.name || rule.id).replace(/^[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{FE00}-\u{FE0F}\u{1F1E0}-\u{1F1FF}\u200D]+\s*/gu, '').trim();
                    const block=!enabled?'rule_disabled':!rule.allow_manual_trigger?'manual_not_allowed':
                        rule.reference_unresolved?'reference_unresolved':rule.runtime_active===false?'rule_not_active':'';
                    return {id:rule.id,icon:rule.icon,enabled,commands:rule.ssh_commands||[],name:cleanName,block,
                        status:runtimeText(!enabled?'disabled':rule.manual_trigger?'manual':'automatic')+
                            (rule.reference_unresolved?' · '+runtimeText('referenceUnresolved'):''),
                        start:automaticStartMessage(rule.automatic_start)};
                });
                Tianshan.quickState({items,locked:maintenanceLocked,notice:undefined});
                renderServiceLamps();
                const states = refreshServiceStates();
                startServiceStatusRefresh();
                if (initial) {
                    await states;
                    if (valid()) return startAutomaticStartRefresh();
                } else {
                    startAutomaticStartRefresh();
                }
            } else {
                renderQuickActionNotice(container, 'empty');
            }
        } else {
            Tianshan.quickState({items:[],notice:describeFailure({ op: 'home.quicklist', result, endpoint: 'automation.rules.list', write: false })});
        }
    } catch (e) {
        if (!valid() || container.quickOrder?.deferRefresh()) return;
        console.error('Quick actions error:', e);
        Tianshan.quickState({items:[],notice:describeFailure({ op: 'home.quicklist', error: e, endpoint: 'automation.rules.list', write: false })});
    }
}

/**
 * 更新快捷操作卡片中的服务状态
 */

// Explicit controls poll only the local operation record. No automatic resubmission.

const serviceRunText = (key, params) => t('serviceRuns.' + key, params);
let serviceRuns = new Map(), serviceStatusRead = null, serviceStatusRefreshInterval = null;
const serviceStateVersions = new Map(), serviceVerifyInFlight = new Set(), serviceStopInFlight = new Set();
function advanceServiceState(runId) {
    const version = (serviceStateVersions.get(runId) || 0) + 1;
    serviceStateVersions.set(runId, version); return version;
}
function serviceLampState(run) {
    if(!run)return {key:'idle',tone:''};
    if(['queued','executing'].includes(run.operation_phase))return {key:run.operation_kind==='stop'?'stopping':run.operation_kind==='verify'?'verifying':'starting',tone:'warn'};
    if(run.state==='stopped'&&run.operation_kind==='start'&&['failed','expired'].includes(run.operation_phase))return {key:'startFailed',tone:'bad'};
    const tone=run.state==='ready'?'ok':['failed','timeout'].includes(run.state)?'bad':
        ['starting','checking','stopping'].includes(run.state)?'warn':run.state==='running'?'active':'';
    return {key:run.state||'unknown',tone};
}
function serviceLamp(commands,ruleId){
    const ids=[...new Set(commands)];
    const runs=ids.map(id=>[...serviceRuns.values()].find(run=>run.current===true && run.command_id===id &&
        (!maintenanceLocked || !ruleId || run.rule_id===ruleId)));
    const states=runs.map(serviceLampState);
    const mixed=new Set(states.map(state=>state.key)).size>1;
    const state=mixed?{key:'partial',tone:states.some(state=>state.tone==='bad')?'bad':'warn'}:states[0];
    return {...state,label:t('serviceStatus.'+state.key),
        title:runs.map((run,i)=>(run?.name||ids[i])+': '+t('serviceStatus.'+states[i].key)).join('；')};
}
function renderServiceLamps() {
    Tianshan.quickLamps(maintenanceLocked,serviceLamp);
    if (!serviceStartInFlight.size && currentNohupInfo?.runId)
        document.querySelectorAll('#nohup-actions button').forEach(button=>button.disabled=maintenanceLocked);
    Tianshan.commandLamps(maintenanceLocked,serviceLamp);
}
function serviceStateLabel(data) {
    if (['queued','executing'].includes(data.operation_phase)) return runtimeText(data.operation_phase === 'queued' ? 'controlQueued' :
        data.operation_kind === 'stop' ? 'stopping' : data.operation_kind === 'verify' ? 'checking' : 'starting');
    if (!data.state || data.state === 'unknown') return serviceRunText(['failed','expired','unconfirmed'].includes(data.operation_phase)?'unconfirmed':'unverified');
    return serviceRunText('lastResult', {state: runtimeText(data.state)});
}
function renderServiceOperation(runId, data) {
    const output = document.getElementById('exec-result');
    if (!output || output.dataset.serviceRun !== runId || !output.dataset.operationId) return;
    if (Number(output.dataset.operationId) !== data.operation_id) return;
    const phase = data.operation_phase;
    if (!phase || phase === output.dataset.operationPhase) return;
    output.dataset.operationPhase = phase;
    output.textContent += '\n' + runtimeText('launch_' + phase);
}
let historyFilter=null;
function renderServiceRuns() {
    if (!document.getElementById('service-runs-body')) return;
    const rows=[...serviceRuns.values()].filter(run=>!historyFilter||historyFilter(run)).map(run=>({
        id:run.run_id,command:run.command_id,rule:run.rule_id,name:run.name||run.command_id,
        host:`${run.username}@${run.host}:${run.port??''}`,
        status:serviceStateLabel(run),tone:serviceLampState(run).tone,
        time:run.confirmed_ms?serviceRunText('checkedAt',{seconds:Math.floor(run.confirmed_ms/1000)}):serviceRunText('unverifiedHint'),
        error:run.operation_reason?describeFailure({token:run.operation_reason,params:{user:run.username},write:false}):undefined,
        busy:serviceVerifyInFlight.has(run.run_id)||serviceStopInFlight.has(run.run_id)||['queued','executing'].includes(run.operation_phase),
        stopped:run.state==='stopped',canStop:!!run.can_stop
    }));
    Tianshan.serviceHistory({rows,locked:maintenanceLocked,failure:undefined});
}
// Only target selection waits for one in-flight follow-up. Rendering never waits for the chain.
async function readServiceTargets() {
    const loaded = await refreshServiceStates();
    return serviceStatusRead?.current() ? serviceStatusRead.promise : loaded;
}
async function showQuickActionLogs(ruleId, commandIds) {
    const current=capturePageValidity();
    const loaded=await readServiceTargets();
    if(!current())return;
    if(!loaded){showToast(serviceRunText('recordsUnavailable'),'warning');return;}
    const matches=run=>run.rule_id===ruleId||commandIds.includes(run.command_id);
    const runs=[...serviceRuns.values()].filter(matches);
    if(runs.length===1)return showServiceRunLog(runs[0].run_id);
    return showServiceRuns(matches);
}
async function stopQuickAction(ruleId, commandIds) {
    const current=capturePageValidity();
    const loaded=await readServiceTargets();
    if(!current())return;
    if(!loaded){showToast(serviceRunText('recordsUnavailable'),'warning');return;}
    const matches=run=>run.state!=='stopped' && (maintenanceLocked
        ? run.rule_id===ruleId && run.can_stop
        : run.rule_id===ruleId || commandIds.includes(run.command_id));
    const runs=[...serviceRuns.values()].filter(matches);
    if(!runs.length){showToast(serviceRunText('nothingToStop'),'info');return;}
    if(runs.length===1)return quickActionStopProcess(runs[0].run_id,runs[0].can_stop);
    await showServiceRuns(matches);
    if(current())showToast(serviceRunText('chooseRunToStop'),'info');
}
function closeServiceHistory() {
    historyFilter = null;
    Tianshan.serviceHistory(null);
}
async function showServiceRuns(filter = null) {
    closeServiceHistory();
    historyFilter=filter;
    Tianshan.serviceHistory({open:true,locked:maintenanceLocked});
    const modal=document.getElementById('service-runs-modal');
    router.navigation?.onDispose(closeServiceHistory);
    if (filter) renderServiceRuns(); // Quick actions have already read the matching records.
    else await refreshServiceStates();
    if (modal.isConnected) startServiceStatusRefresh();
}
// Generation tickets restart on boot. Only compare across snapshots taken on
// the same open socket, never across a disconnect or a device restart.
let serviceSnapshotSocket = null, serviceSnapshotAt = 0;
const phaseRank = {queued:1, executing:2, succeeded:3, failed:3, expired:3, unconfirmed:3};
function olderServiceRun(run) {
    const previous = serviceRuns.get(run.run_id);
    if (!previous || !serviceSnapshotSocket || serviceSnapshotSocket !== ws?.ws ||
        serviceSnapshotSocket.readyState !== WebSocket.OPEN) return false;

    const generation = (run.generation ?? 0) - (previous.generation ?? 0);
    if (generation) return generation < 0;
    const operation = (run.operation_id ?? 0) - (previous.operation_id ?? 0);
    if (operation) return operation < 0;
    const phase = (phaseRank[run.operation_phase] ?? 0) - (phaseRank[previous.operation_phase] ?? 0);
    if (phase) return phase < 0;
    return (run.confirmed_ms ?? 0) < (previous.confirmed_ms ?? 0);
}

function watchDashboardServices(manager, navigation) {
    const topic = SERVICE_CHANGE_TOPIC;
    const invalidate = () => {
        if (document.hidden || !api.isLoggedIn() || !document.querySelector('#quick-actions-grid [data-service-commands]')) return;
        if (serviceStatusRead?.current()) serviceStatusRead.dirty = true;
        else void refreshServiceStates();
    };
    manager.subscribe(topic, invalidate);
    document.addEventListener('visibilitychange', invalidate);
    window.addEventListener('pageshow', invalidate);
    navigation?.onDispose(() => {
        manager.unsubscribe(topic, invalidate);
        document.removeEventListener('visibilitychange', invalidate);
        window.removeEventListener('pageshow', invalidate);
    });
}

function startServiceStatusRefresh() {
    if (serviceStatusRefreshInterval) return;
    serviceStatusRefreshInterval = visibleInterval(() => {
        const details = document.querySelector('#service-runs-modal, #service-run-log-modal, #exec-result[data-service-run]');
        if (!details && !document.querySelector('[data-service-commands]')) return stopServiceStatusRefresh();
        // Only an acknowledged, stable dashboard can skip the 3 s check.
        if (!details && document.querySelector('#quick-actions-grid [data-service-commands]') &&
            ws?.ws?.readyState === WebSocket.OPEN && subscriptionManager?.serviceAckSocket === ws.ws &&
            Date.now() - serviceSnapshotAt < 15000 && ![...serviceRuns.values()].some(run =>
                ['queued','executing'].includes(run.operation_phase) || ['starting','checking','stopping'].includes(run.state))) return;
        refreshServiceStates();
    },3000);
}
function stopServiceStatusRefresh() {
    serviceStatusRefreshInterval?.();
    serviceStatusRefreshInterval = null;
}
function refreshServiceStates(followup = 0) {
    if (document.hidden) return Promise.resolve();
    if (serviceStatusRead?.current()) return serviceStatusRead.promise;
    const read = {current: capturePageValidity(), socket: ws?.ws}, versions = new Map(serviceStateVersions);
    serviceStatusRead = read;
    read.promise = (async () => {
        try {
            const result = requireApiSuccess(await api.call('automation.services.list',{}, 'GET'),'automation.services.list');
            if (!read.current() || serviceStatusRead !== read) return true;
            if (typeof result.data.maintenance_locked==='boolean') setMaintenanceLockedState(result.data.maintenance_locked);
            if (document.querySelector('.page-commands')) {
                updateAutomationLock();
            }
            const records = new Map();
            for (const run of result.data.items || []) {
                if (olderServiceRun(run) || versions.get(run.run_id) !== serviceStateVersions.get(run.run_id)) {
                    const existing = serviceRuns.get(run.run_id); if (existing) records.set(run.run_id,existing);
                } else {records.set(run.run_id,run);renderServiceOperation(run.run_id,run);}
            }
            // Only a complete, current list can retire versions. Preserve any
            // operation started after the request or still awaiting its result.
            if (Array.isArray(result.data.items) && !read.dirty && read.socket === ws?.ws) {
                for (const [id, version] of versions) {
                    if (!records.has(id) && !serviceVerifyInFlight.has(id) && !serviceStopInFlight.has(id)
                        && serviceStateVersions.get(id) === version) serviceStateVersions.delete(id);
                }
            }
            serviceSnapshotSocket = read.socket;
            serviceSnapshotAt = read.dirty ? 0 : Date.now();
            serviceRuns = records;renderServiceRuns();renderServiceLamps();return true;
        } catch (error) {
            if (!read.current() || serviceStatusRead !== read || read.dirty) return;
            const body = document.getElementById('service-runs-body');
            if (body) Tianshan.serviceHistory({failure:describeFailure({op:'service.runs',error,endpoint:'automation.services.list',write:false})});
        } finally {
            if (serviceStatusRead === read) {
                serviceStatusRead = null;
                if (read.dirty && read.current() && followup < 3) void refreshServiceStates(followup + 1);
            }
        }
    })();return read.promise;
}
async function waitServiceOperation(runId, operationId, isCurrent) {
    const deadline = Date.now()+60000;
    while (isCurrent() && Date.now()<deadline) {
        const result = requireApiSuccess(await api.call('automation.services.status',{run_id:runId}, 'GET'),'automation.services.status');
        if (!isCurrent()) return null;
        const data = result.data;
        if (data.run_id !== runId || data.operation_id !== operationId) throw pageFailure('service_operation_changed');
        if (!olderServiceRun(data)) {
            if (serviceRuns.has(runId)) serviceRuns.set(runId,{...serviceRuns.get(runId),...data});
            renderServiceOperation(runId,data);renderServiceRuns();
        }
        if (data.operation_phase === 'succeeded') return data;
        if (['expired','failed','unconfirmed'].includes(data.operation_phase))
            throw new ApiOperationError({code:4,error:data.operation_reason || 'service_outcome_unknown'},'automation.services.status',{uncertain:data.operation_phase==='unconfirmed'});
        await new Promise(resolve=>setTimeout(resolve,1000));
    }
    if (isCurrent()) throw pageFailure('service_outcome_unknown');
    return null;
}
async function requestServiceControl(runId, stop, isCurrent) {
    const endpoint = stop ? 'automation.services.stop' : 'automation.services.status';
    const result = requireApiSuccess(await api.call(endpoint,{run_id:runId,...(!stop?{verify:true}:{})},'POST'),endpoint);
    if (result.data?.run_id !== runId || !Number.isInteger(result.data.operation_id) || result.data.operation_id<=0)
        throw new ApiOperationError({},endpoint,{kind:'format',uncertain:true});
    return waitServiceOperation(runId,result.data.operation_id,isCurrent);
}
async function verifyServiceState(runId) {
    if (serviceVerifyInFlight.has(runId) || serviceStopInFlight.has(runId)) return;
    serviceVerifyInFlight.add(runId);const revision = advanceServiceState(runId), pageCurrent = capturePageValidity();
    const current = () => pageCurrent() && revision === serviceStateVersions.get(runId);
    renderServiceRuns();
    try {
        const result = await requestServiceControl(runId,false,current);
        if (result && current()) {showToast(runtimeText(result.state || 'unknown'),'info');return result;}
    } catch (error) {if (current()) reportFailure({op:'service.verify',params:{user:serviceRuns.get(runId)?.username || ''},error,write:true},{type:'warning'});}
    finally {advanceServiceState(runId);serviceVerifyInFlight.delete(runId);if (pageCurrent()) {renderServiceRuns();await refreshServiceStates();}}
}
async function quickActionStopProcess(runId, automatic) {
    if (serviceVerifyInFlight.has(runId) || serviceStopInFlight.has(runId)) return;
    const pageCurrent = capturePageValidity();
    const modal = document.getElementById('service-runs-modal');
    modal?.classList.add('hidden');
    const accepted = await confirmAction(runtimeText(automatic?'confirmStopAutomatic':'confirmStop'),{home:'alert',primary:t('common.stop'),tone:'neutral'});
    modal?.classList.remove('hidden');
    if (!accepted || !pageCurrent() || (modal && !modal.isConnected)) return;
    serviceStopInFlight.add(runId);const revision = advanceServiceState(runId);
    const current = () => pageCurrent() && revision === serviceStateVersions.get(runId);
    renderServiceRuns();
    try {
        const result = await requestServiceControl(runId,true,current);
        if (result && current()) showToast(runtimeText(result.state==='stopped'?'stopped':'outcomeUnknown'),result.state==='stopped'?'success':'warning');
    } catch (error) {if (current()) reportFailure({op:'service.stopprocess',params:{user:serviceRuns.get(runId)?.username || ''},error,write:true},{type:'warning'});}
    finally {advanceServiceState(runId);serviceStopInFlight.delete(runId);if (pageCurrent()) {renderServiceRuns();await refreshServiceStates();}}
}
let closeRunLog=null;
function closeCurrentRunLog() { closeRunLog?.(); }
async function showServiceRunLog(runId, follow = false) {
    const run = serviceRuns.get(runId);
    if (!run) {showToast(serviceRunText('recordMissing'),'warning');return;}
    closeRunLog?.();
    const previous=document.activeElement;
    let timer=null, scrollToEndRequested=false, pending=null;
    const sameRun = () => {
        const latest = serviceRuns.get(runId);
        return latest && ['generation','command_id','host','port','username','keyid','log_file']
            .every(key => latest[key] === run[key]);
    };
    const current = () => closeRunLog===close;
    const stop = () => {
        pending?.abort();timer?.();timer=null;
        if(current())Tianshan.serviceLog({following:false});
    };
    const offline = () => {stop();Tianshan.serviceLog({failure:{message:serviceRunText('recordsUnavailable')}});};
    const close = () => {
        if(!current())return;
        closeRunLog=null;
        window.removeEventListener('offline',offline);
        stop();Tianshan.serviceLog(null);
        if(previous?.isConnected)previous.focus();
    };
    const load = async (scrollToEnd = false) => {
        if (!current() || document.hidden) return;
        scrollToEndRequested ||= scrollToEnd;
        if (pending) return;
        if (!sameRun()) {Tianshan.dismissHomeDialog(logOutput.closest('[role=dialog]'));return;}
        pending=new AbortController();
        try {
            const file="'"+run.log_file.replace(/'/g,"'\\''")+"'";
            const result = requireApiSuccess(await api.call('ssh.exec',{host:run.host,port:run.port,user:run.username,keyid:run.keyid,
                command:`if [ ! -e ${file} ]; then exit 44; fi; tail -100 -- ${file}`,timeout_ms:5000}, 'POST', {background:true,signal:pending.signal}),'ssh.exec');
            if (!current() || pending.signal.aborted) return;
            if (!sameRun()) {Tianshan.dismissHomeDialog(logOutput.closest('[role=dialog]'));return;}
            if(result.data?.exit_code===44){
                stop();Tianshan.serviceLog({text:serviceRunText('logMissing'),failure:undefined});return;
            }
            if (result.data?.exit_code !== 0) throw pageFailure('service_log_unavailable');
            const wasAtEnd = logOutput.scrollHeight - logOutput.clientHeight - logOutput.scrollTop <= 4;
            const previousTop = logOutput.scrollTop;
            Tianshan.serviceLog({text:result.data.stdout||serviceRunText('logEmpty'),failure:undefined});
            logOutput.scrollTop = scrollToEndRequested || wasAtEnd ? logOutput.scrollHeight : previousTop;
            scrollToEndRequested = false;
        } catch (error) {
            if (current() && !pending.signal.aborted) {
                stop();Tianshan.serviceLog({failure:describeFailure({op:'home.quicklog',params:{user:run.username},error,endpoint:'ssh.exec',write:false})});
            }
        } finally {pending=null;}
    };
    const toggle = () => {
        if(timer)return stop();
        Tianshan.serviceLog({following:true});timer=visibleInterval(load,2000);load(true);
    };
    closeRunLog=close;
    Tianshan.serviceLog({title:run.name||run.command_id,target:`${run.username}@${run.host}:${run.port??''}`,
        close,refresh:()=>load(true),toggle,text:'',following:false});
    const logOutput=document.querySelector('#service-run-log-modal [data-run-log]');
    window.addEventListener('offline',offline);
    router.navigation?.onDispose(closeCurrentRunLog);
    if(follow)toggle();else await load(true);
}

// 触发快捷操作后的冷却时间（毫秒），避免连续触发导致后端只执行最后一个
let _quickActionTriggerCooldownUntil = 0;
let _quickActionLastTriggeredId = '';

/** 供 router 在页面切换时取消快捷操作定时器，并销毁拖拽排序（防止 ghost 残留） */
window.stopSystemPageTimers = function() {
    Tianshan.quickState(null);
    Tianshan.widgetPanel(null);
    releaseExecDisplay();
    clearInterval(refreshInterval);
    setRefreshIntervalState(null);
    stopClock?.();
    stopLpmuStatePolling();
    for (const id of Object.keys(logWidgetTimers)) stopLogReading(id);
    stopServiceStatusRefresh();
    if (typeof window._destroyWidgetSort === 'function') {
        window._destroyWidgetSort();
        window._destroyWidgetSort = null;
    }
    if (typeof window._destroyQuickSort === 'function') {
        window._destroyQuickSort();
        window._destroyQuickSort = null;
    }
};

/**
 * 触发快捷操作
 * @param {string} ruleId - 规则 ID
 */
// Local definition availability; backend admission checks independent runs.
function quickActionBlockReason(card) {
    return card.dataset.allowed === 'true' ? '' : card.dataset.block || 'rule_details_unavailable';
}
async function triggerQuickAction(ruleId) {
    const card = document.getElementById(`quick-action-${ruleId}`);
    if (!card) {
        console.error('triggerQuickAction: card not found for ruleId=', ruleId);
        showToast((typeof t === 'function' ? t('toast.cardNotFound') : '无法找到操作卡片'), 'error');
        return;
    }

    if (card.classList.contains('triggering')) {
        showToast(typeof t === 'function' ? t('toast.processing') : 'Operation in progress...', 'warning');
        return;
    }

    const now = Date.now();
    if (now < _quickActionTriggerCooldownUntil && ruleId !== _quickActionLastTriggeredId) {
        showToast(t('failure.ops.quick.wait'), 'warning');
        return;
    }

    const name = card.querySelector('.quick-action-name')?.textContent.trim() || ruleId;
    try {
        card.classList.add('triggering');
        card.style.pointerEvents = 'none';
        const blocked = quickActionBlockReason(card);
        if (blocked) {
            reportFailure({ op: 'quick.start', phase: 'blocked', params: { name }, token: blocked }, { type: 'warning' });
            return;
        }

        const service = !!card.querySelector('[data-service-commands]');
        const result = await api.call('automation.rules.trigger',
            {id:ruleId,active_version:configurationVersion('quick-rules')}, 'POST', {background:service});

        if (!card.isConnected || document.getElementById(card.id) !== card) return;
        if (result.code === 0) {
            showToast(service ? t('toast.startAccepted') : t('toast.operationExecuted'), 'success');
            _quickActionLastTriggeredId = ruleId;
            _quickActionTriggerCooldownUntil = Date.now() + 5000;  // 5 秒内勿触发其他规则，避免后端串行导致第二个未执行
            card.classList.add('is-running');
            setTimeout(() => refreshQuickActions(), 2500);
        } else {
            reportFailure({ op: 'quick.start', params: { name }, result, endpoint: 'automation.rules.trigger' });
        }

    } catch (e) {
        console.error('triggerQuickAction error:', e);
        reportFailure({ op: 'quick.start', params: { name }, error: e, endpoint: 'automation.rules.trigger', write: true });
    } finally {
        card.classList.remove('triggering');
        card.style.pointerEvents = '';
    }
}

// 浏览器时间同步
async function syncTimeFromBrowser(silent = false) {
    const btns = [...document.querySelectorAll('.time-sync-btn')];
    btns.forEach(b => { b.disabled = true; b.classList.add('is-busy'); });
    try {
        const now = Date.now();
        if (!silent) showToast(t('toast.timeSyncSyncing'), 'info');
        const result = await api.timeSync(now);
        if (result.data?.synced) {
            if (!silent) showToast(t('toast.timeSynced', { datetime: result.data.datetime }), 'success');

            // 重新获取时间信息并更新显示
            try {
                const timeInfo = await api.timeInfo();
                if (timeInfo.data) {
                    updateTimeInfo(timeInfo.data);
                }
            } catch (e) {
                console.error('Failed to refresh time info:', e);
            }
        } else {
            if (!silent) reportFailure({ op: 'system.timesync', result, endpoint: 'time.sync', write: true });
        }
    } catch (e) {
        if (!silent) reportFailure({ op: 'system.timesync', error: e, write: true });
    } finally {
        btns.forEach(b => { b.disabled = false; b.classList.remove('is-busy'); });
    }
}

function setServiceStatusReadState(next){ serviceStatusRead=next; return next; }

export {
    _quickActionLastTriggeredId, _quickActionTriggerCooldownUntil, advanceServiceState,
    automaticStartMessage, automaticStartPoll, closeRunLog, historyFilter, olderServiceRun, phaseRank,
    quickActionBlockReason, quickActionStopProcess, readServiceTargets, refreshQuickActions,
    refreshServiceStates, renderAutomaticStarts, renderServiceLamps, renderServiceOperation,
    renderServiceRuns, requestServiceControl, serviceLamp, serviceLampState, serviceRunText,
    serviceRuns, serviceSnapshotAt, serviceSnapshotSocket, serviceStateLabel, serviceStateVersions,
    serviceStatusRead, serviceStatusRefreshInterval, serviceStopInFlight, serviceVerifyInFlight,
    setServiceStatusReadState, showQuickActionLogs, showServiceRunLog, showServiceRuns,
    startAutomaticStartRefresh, startServiceStatusRefresh, stopQuickAction, stopServiceStatusRefresh,
    syncTimeFromBrowser, triggerQuickAction, verifyServiceState, waitServiceOperation,
    watchDashboardServices
}
