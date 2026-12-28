import { capturePageValidity, configurationVersion, runtimeText } from "../config/store.js"
import { ws } from "../session/connection.js"
import {
    quickActionStopProcess, refreshServiceStates, serviceRunText, serviceRuns,
    setServiceStatusReadState, showServiceRunLog, startServiceStatusRefresh, verifyServiceState,
    waitServiceOperation
} from "../services/dashboard.js"
import { selectedHostId, sshCommands } from "./catalog.js"
import { maintenanceLocked } from "../security/account.js"
import { failureText, reportFailure, showFailureToast, showToast } from "../shared/feedback.js"

/* 当前执行中的会话 ID */
let currentExecSessionId = null;

// A display belongs to one local invocation, then one acknowledged server operation.
let execDisplayOwner = null;
function releaseExecDisplay() {
    if (execDisplayOwner) {
        execDisplayOwner.identityWait?.abort();
        clearTimeout(execDisplayOwner.statusTimer);
        execDisplayOwner.messages=[];
        delete execDisplayOwner.element.dataset.serviceRun;
        delete execDisplayOwner.element.dataset.operationId;
        delete execDisplayOwner.element.dataset.operationPhase;
    }
    execDisplayOwner=null;currentExecSessionId=null;currentNohupInfo={runId:null};
}
function claimExecDisplay(kind, element) {
    releaseExecDisplay();
    const owner = {kind, element, sessionId: null, finished: false, messages: [], bytes: 0, outputOffset: 0, logGap: false, decoders: [new TextDecoder(),new TextDecoder()]};
    execDisplayOwner = owner;
    delete element.dataset.serviceRun;
    delete element.dataset.operationId;
    delete element.dataset.operationPhase;
    const matchPanel = document.getElementById('match-result-panel');
    if (matchPanel) matchPanel.style.display = 'none';
    return owner;
}
function ownsExecDisplay(owner) {
    return owner && execDisplayOwner === owner && document.getElementById('exec-result') === owner.element;
}
function acknowledgeExecSession(owner, sessionId) {
    if (!ownsExecDisplay(owner)) return;
    owner.sessionId = sessionId;
    currentExecSessionId = sessionId;
    const buffered = owner.messages;
    owner.messages = [];
    owner.bytes = 0;
    if (owner.overflow) owner.element.textContent += '\n' + runtimeText('outcomeUnknown') + '\n';
    for (const message of buffered) handleSshExecMessage(message);
}

// One initiation receipt per tab. It carries no command/password and is cleared
// on logout/expiry. Reopening this page queries the same invocation; never runs it.
const SSH_PENDING_RESULT = 'ts_ssh_pending_result';
function rememberExecReceipt(owner, data) {
    if (!/^[a-f0-9]{32}$/.test(data.boot_id || '') || !/^[a-f0-9]{32}$/.test(data.result_key || '')) return;
    owner.receipt = {session_id:data.session_id,boot_id:data.boot_id,result_key:data.result_key};
    try {sessionStorage.setItem(SSH_PENDING_RESULT,JSON.stringify(owner.receipt));} catch (_) {}
}
function pollExecResult(owner) {
    if (!ownsExecDisplay(owner) || owner.finished || !owner.receipt) return;
    clearTimeout(owner.statusTimer);
    owner.statusTimer=setTimeout(async()=>{
        if (!ownsExecDisplay(owner) || owner.finished) return;
        if (document.hidden) {pollExecResult(owner);return;}
        owner.statusAttempts=(owner.statusAttempts || 0)+1;
        try {
            const result=await api.call('ssh.exec_status',owner.receipt,'POST');
            if (!ownsExecDisplay(owner) || owner.finished) return;
            if (result.code===0 && result.data?.session_id===owner.sessionId) {
                if (result.data.type!=='ssh_exec_running') {handleSshExecMessage(result.data);return;}
            } else if (result.code===2 || result.code===11 || result.httpStatus===401) {
                owner.element.textContent+='\n'+t('promptRepair.sshResultUnavailable')+'\n';
                return;
            }
        } catch (_) { /* A failed observation does not finish or repeat the command. */ }
        if (owner.statusAttempts<150) pollExecResult(owner);
        else owner.element.textContent+='\n'+t('promptRepair.sshQueryPaused')+'\n';
    },2000);
}
function setCancelExecBtn(visible, cancelling = false) {
    Tianshan.commandDisplay({cancelVisible:visible,cancelling});
}
function restoreExecResult() {
    let receipt;try {receipt=JSON.parse(sessionStorage.getItem(SSH_PENDING_RESULT));} catch (_) {return;}
    const element=document.getElementById('exec-result');
    if (!element || !Number.isInteger(receipt?.session_id) || !api.token) return;
    const owner=claimExecDisplay('ssh',element);rememberExecReceipt(owner,receipt);
    if (!owner.receipt) return;
    document.getElementById('exec-result-section').style.display='';
    setCancelExecBtn(true);
    owner.sessionId=receipt.session_id;currentExecSessionId=receipt.session_id;
    element.textContent=t('promptRepair.sshRecovering')+'\n';pollExecResult(owner);
}
function finishExecObservation(owner,msg) {
    clearTimeout(owner.statusTimer);
    for (const decoder of owner.decoders) owner.element.textContent+=decoder.decode();
    if (Number.isFinite(msg.output_bytes) && msg.output_bytes!==owner.outputOffset) owner.logGap=true;
    if (owner.logGap || owner.overflow || msg.output_incomplete) owner.element.textContent+='\n'+t('promptRepair.sshLogGap')+'\n';
    if (msg.collection_truncated) owner.element.textContent+='\n'+t('promptRepair.sshCollectionTruncated')+'\n';
    if (msg.execution_status==='success') owner.element.textContent+=t('promptRepair.sshExecutionConfirmed')+'\n';
    else if (msg.execution_status==='unknown') owner.element.textContent+=t('promptRepair.sshExecutionUnknown')+'\n';
    owner.finished=true;
}

/* nohup 相关状态（用于快捷按钮） */
let currentNohupInfo = {runId: null};
async function nohupViewLog(follow = false) {
    const {runId} = currentNohupInfo;
    if (!runId) return;
    if (!serviceRuns.has(runId)) {
        const owner = execDisplayOwner;
        const request = owner.logRequest = Symbol('log');
        const loaded = await refreshServiceStates();
        if (!ownsExecDisplay(owner) || owner.logRequest !== request) return;
        if (!loaded) {
            showToast(serviceRunText('recordsUnavailable'),'warning');
            return;
        }
    }
    return showServiceRunLog(runId, follow);
}
function nohupTailLog() {return nohupViewLog(true);}
function nohupCheckProcess() {if (currentNohupInfo.runId) return verifyServiceState(currentNohupInfo.runId);}
function nohupStopProcess() {if (currentNohupInfo.runId) return quickActionStopProcess(currentNohupInfo.runId,false);}

const serviceStartInFlight = new Set();
async function executeManagedService(cmd, resultPre, host) {
    const version = configurationVersion('commands'), key = version+':'+cmd.id;
    if (serviceStartInFlight.has(key)) return;
    serviceStartInFlight.add(key);
    const owner = claimExecDisplay('service',resultPre);owner.user=host.username;
    const controls=[...document.querySelectorAll('#nohup-actions button')];controls.forEach(button=>button.disabled=true);
    resultPre.textContent = cmd.name+'\n'+runtimeText('starting')+'\n';
    try {
        const result = requireApiSuccess(await api.call('ssh.services.start',{command_id:cmd.id,active_version:version},'POST'),'ssh.services.start');
        if (!result.data?.run_id || !Number.isInteger(result.data.operation_id) || result.data.operation_id<=0)
            throw new ApiOperationError({},'ssh.services.start',{kind:'format',uncertain:true});
        if (!ownsExecDisplay(owner)) return;
        const runId = result.data.run_id;
        currentNohupInfo = {runId};resultPre.dataset.serviceRun = runId;
        document.getElementById('nohup-view-log').disabled=false;document.getElementById('nohup-tail-log').disabled=false;
        resultPre.dataset.operationId = String(result.data.operation_id);
        resultPre.textContent += runtimeText('launch_accepted');
        // An in-flight list may predate the accepted run.
        setServiceStatusReadState(null);
        await refreshServiceStates();
        startServiceStatusRefresh();
        await waitServiceOperation(runId,result.data.operation_id,()=>ownsExecDisplay(owner));
    } catch (error) {
        if (ownsExecDisplay(owner)) resultPre.textContent += '\n'+failureText({op:'service.start',params:{name:cmd.name,user:owner.user || ''},error,endpoint:'ssh.services.start',write:true});
    } finally {
        serviceStartInFlight.delete(key);
        if(ownsExecDisplay(owner)&&currentNohupInfo.runId)controls.forEach(button=>button.disabled=maintenanceLocked);
    }
}

async function executeCommand(idx) {
    if (maintenanceLocked) return;
    const cmd = sshCommands[selectedHostId]?.[idx];
    if (!cmd || cmd.orphan || cmd.enabled === false) return;
    const host = window._cmdHostsList?.find(h=>h.id===selectedHostId);
    if (!host) {reportFailure({op:'host.lookup',phase:'blocked',token:'list_stale'});return;}
    if (currentExecSessionId && !cmd.nohup) {
        reportFailure({op:'ssh.run',phase:'blocked',token:'ssh_exec_busy',params:{name:cmd.name}},{type:'warning'});return;
    }
    const section = document.getElementById('exec-result-section'), output = document.getElementById('exec-result');
    section.style.display='';setCancelExecBtn(!cmd.nohup);
    document.getElementById('nohup-actions').style.display=cmd.nohup?'flex':'none';
    if (cmd.nohup) {
        try {await executeManagedService(cmd,output,host);}
        catch (error) {reportFailure({op:'service.start',params:{name:cmd.name,user:host.username},error,write:true});}
        return;
    }
    const owner = claimExecDisplay('ssh',output);
    owner.target={host:`${host.username}@${host.host}:${host.port}`,name:cmd.name,user:host.username,port:host.port};
    let text=cmd.name+'\n'+owner.target.host+'\n'+cmd.command+'\n';
    if (cmd.expectPattern || cmd.failPattern || cmd.extractPattern) {
        text+=t('promptRepair.matchSettings');
        if (cmd.expectPattern) text+=t('promptRepair.expectedPattern',{pattern:cmd.expectPattern});
        if (cmd.failPattern) text+=t('promptRepair.failurePattern',{pattern:cmd.failPattern});
        if (cmd.extractPattern) text+=t('promptRepair.extractPattern',{pattern:cmd.extractPattern});
        if (cmd.stopOnMatch) text+=t('promptRepair.stopOnMatch');
        if (cmd.varName) text+=t('promptRepair.storedVariable',{name:cmd.varName});
    }
    output.textContent=text+'\n';section.scrollIntoView({behavior:'smooth'});
    const params={host:host.host,port:host.port,user:host.username,keyid:host.keyid,command:cmd.command};
    if (cmd.runtimeInstance) {params.command_id=cmd.id;params.command_instance=cmd.runtimeInstance;}
    if (cmd.expectPattern) params.expect_pattern=cmd.expectPattern;
    if (cmd.failPattern) params.fail_pattern=cmd.failPattern;
    if (cmd.extractPattern) params.extract_pattern=cmd.extractPattern;
    if (cmd.varName) params.var_name=cmd.varName;
    if (cmd.timeout) params.timeout=cmd.timeout*1000;
    if (cmd.stopOnMatch) params.stop_on_match=true;
    const submittedToken = api.token, pageCurrent = capturePageValidity();
    owner.identityWait = new AbortController();
    owner.preparingIdentity = true;
    const identityChanged = () => { owner.identityChanged = true; owner.identityWait.abort(); };
    window.addEventListener('authChanged', identityChanged, {once: true});
    try {
        const outputReady = await ws?.prepareOutputIdentity(owner.identityWait.signal);
        owner.preparingIdentity = false;
        window.removeEventListener('authChanged', identityChanged);
        if (owner.identityChanged || !ownsExecDisplay(owner) || !pageCurrent() || owner.cancelled || api.token !== submittedToken) {
            if (ownsExecDisplay(owner)) { owner.finished = true; setCancelExecBtn(false); }
            return;
        }
        const result=requireApiSuccess(await api.call('ssh.exec_stream',params, 'POST'),'ssh.exec_stream');
        if (!Number.isInteger(result.data?.session_id)) throw new ApiOperationError({},'ssh.exec_stream',{kind:'format',uncertain:true});
        if (!ownsExecDisplay(owner)) return;
        output.textContent+=t('promptRepair.sessionWaiting',{id:result.data.session_id});
        rememberExecReceipt(owner,result.data);
        acknowledgeExecSession(owner,result.data.session_id);
        if (!outputReady) {
            const message = runtimeText('output_not_connected');
            output.textContent += '\n' + message;
            showToast(message, 'warning');
        }
        pollExecResult(owner);
    } catch (error) {
        if (!ownsExecDisplay(owner)) return;
        owner.finished=true;owner.messages=[];setCancelExecBtn(false);currentExecSessionId=null;
        const failure=describeFailure({op:'ssh.run',params:owner.target,error,endpoint:'ssh.exec_stream',write:true});
        output.textContent+='\n'+failure.message;showFailureToast(failure.message,failure.details,{type:failure.uncertain?'warning':'error'});
    } finally {
        owner.preparingIdentity = false;
        window.removeEventListener('authChanged', identityChanged);
    }
}

async function cancelExecution() {
    if (execDisplayOwner?.preparingIdentity) {
        execDisplayOwner.cancelled = true;
        execDisplayOwner.finished = true;
        execDisplayOwner.identityWait.abort();
        setCancelExecBtn(false);
        return;
    }
    if (!currentExecSessionId) {
        showToast((typeof t === 'function' ? t('toast.noRunningCommand') : '没有正在执行的命令'), 'info');
        return;
    }

    const owner = execDisplayOwner;
    const sessionId = currentExecSessionId;
    setCancelExecBtn(true, true);

    try {
        requireApiSuccess(await api.call('ssh.cancel', { session_id: sessionId }, 'POST'), 'ssh.cancel');
        if (!ownsExecDisplay(owner)) return;
        showToast((typeof t === 'function' ? t('toast.cancelSent') : '取消请求已发送'), 'info');
    } catch (e) {
        if (!ownsExecDisplay(owner)) return;
        reportFailure({ op: 'ssh.cancel', error: e, endpoint: 'ssh.cancel', write: true });
        setCancelExecBtn(true, false);
    }
}

/* 处理 SSH Exec WebSocket 消息 */
function sshTerminalResult(msg) {
    if (msg.status === 'failed' && msg.error === 'maintenance_locked') return {key:'sshMaintenanceLocked',type:'error'};
    if (msg.conditions_complete === false) return {key:'sshConditionsUnknown',type:'warning'};
    if (msg.execution_status === 'unknown') return {key:'sshExecutionUnknown',type:'warning'};
    const known = ['success', 'match_success', 'failed', 'match_failed', 'timeout', 'cancelled'];
    if (!known.includes(msg.status)) return {key: 'sshUnknown', type: 'warning'};
    const positive = msg.status === 'success' || msg.status === 'match_success';
    if ((positive && (msg.fail_matched === true || msg.success === false)) ||
        (!positive && msg.success === true) ||
        (msg.status === 'match_success' && msg.expect_matched === false) ||
        (msg.status === 'success' && msg.exit_code !== 0) ||
        (msg.status === 'match_failed' && msg.expect_matched === true && !msg.fail_matched)) {
        return {key: 'sshUnknown', type: 'warning'};
    }
    if (msg.status === 'timeout') return {key: 'sshTimeout', type: 'warning'};
    if (msg.status === 'cancelled') return {key: 'sshCancelled', type: 'info'};
    if (msg.status === 'match_failed') return {key: msg.fail_matched ? 'sshFailureOutput' : 'sshExpectedMissing', type: 'error'};
    if (msg.status === 'failed') return {key: 'sshFailed', type: 'error'};
    return {key: 'sshSuccess', type: 'success'};
}

function handleSshExecMessage(msg) {
    const resultPre = document.getElementById('exec-result');
    const matchPanel = document.getElementById('match-result-panel');

    const owner = execDisplayOwner;
    if (!ownsExecDisplay(owner) || owner.kind !== 'ssh' || owner.finished) return;
    if (owner.sessionId === null) {
        const bytes = JSON.stringify(msg).length;
        if (owner.messages.length < 64 && owner.bytes + bytes <= 65536) {
            owner.messages.push(msg);
            owner.bytes += bytes;
        } else owner.overflow = true;
        return;
    }
    if (msg.session_id !== owner.sessionId) return;
    if (['ssh_exec_done', 'ssh_exec_error', 'ssh_exec_cancelled'].includes(msg.type)) finishExecObservation(owner,msg);

    switch (msg.type) {
        case 'ssh_exec_start':
            // 从 WebSocket 消息中获取 session_id
            // 总是更新 session_id，因为这是新执行的开始
            if (msg.session_id) {
                currentExecSessionId = msg.session_id;
                console.log('[SSH] Session ID from ssh_exec_start:', currentExecSessionId);
            }
            resultPre.textContent += t('promptRepair.sshBegin');
            // 隐藏匹配结果面板（新执行开始）
            if (matchPanel) matchPanel.style.display = 'none';
            break;

        case 'ssh_exec_output':
            // 接受消息如果：session_id 匹配，或者我们还没有 session_id（等待 API 返回）
            if (msg.session_id === owner.sessionId) {
                // 如果还没有 session_id，从消息中获取
                if (currentExecSessionId === null) {
                    currentExecSessionId = msg.session_id;
                    console.log('[SSH] Session ID from ssh_exec_output:', currentExecSessionId);
                }
                if (typeof msg.data_b64==='string') {
                    try {
                        const raw=Uint8Array.from(atob(msg.data_b64),c=>c.charCodeAt(0));
                        if (msg.output_offset!==owner.outputOffset || msg.output_length!==raw.length) {
                            owner.logGap=true;owner.decoders=[new TextDecoder(),new TextDecoder()];
                        }
                        owner.outputOffset=msg.output_offset+raw.length;
                        resultPre.textContent+=owner.decoders[msg.is_stderr?1:0].decode(raw,{stream:true});
                    } catch (_) {owner.logGap=true;}
                } else resultPre.textContent+=msg.data || '';
                // 自动滚动到底部
                resultPre.scrollTop = resultPre.scrollHeight;
            }
            break;

        case 'ssh_exec_match':
            /* 实时匹配结果 */
            if (msg.session_id === owner.sessionId) {
                const isFinal = msg.is_final === true;  /* 是否为终止匹配（expect/fail 匹配）*/
                const isExtractOnly = !msg.expect_matched && !msg.fail_matched && msg.extracted;

                if (isFinal) {
                    /* 终止匹配（expect/fail 模式匹配成功）*/
                    resultPre.textContent += '\n' + t(msg.fail_matched ? 'promptRepair.sshFailureOutput' : 'promptRepair.sshExpectedFound') + '\n';
                    if (msg.expect_matched) {
                        resultPre.textContent += t('sshPage.expectMatch') + ': ' + t('common.yes') + '\n';
                    }
                    if (msg.fail_matched) {
                        resultPre.textContent += t('sshPage.failureMatched') + ': ' + t('common.yes') + '\n';
                    }
                    if (msg.extracted) {
                        resultPre.textContent += t('promptRepair.extractedLine', {value: msg.extracted});
                    }
                    showToast(t(msg.fail_matched ? 'promptRepair.sshFailureOutput' : 'promptRepair.sshExpectedFound'), msg.fail_matched ? 'error' : 'info');
                } else if (isExtractOnly) {
                    /* 仅提取更新（持续提取场景）*/
                    /* 不在输出区显示，只更新面板 */
                }

                // 更新匹配结果面板
                updateMatchResultPanel(msg, isExtractOnly);
            }
            break;

        case 'ssh_exec_done':
            if (msg.session_id === owner.sessionId) {
                resultPre.textContent += t('promptRepair.sshEnd');
                if (Number.isInteger(msg.exit_code) && msg.exit_code >= 0) {
                    resultPre.textContent += t('promptRepair.exitCode', {code: msg.exit_code});
                }

                // 显示模式匹配结果
                if (msg.status) {
                    resultPre.textContent += t('promptRepair.' + sshTerminalResult(msg).key) + '\n';
                }

                // 显示期望模式匹配结果
                if (msg.conditions_complete !== false && msg.expect_matched !== undefined) {
                    resultPre.textContent += t('sshPage.expectMatch') + ': ' + t(msg.expect_matched ? 'common.yes' : 'common.no') + '\n';
                }

                // 显示失败模式匹配结果
                if (msg.conditions_complete !== false && msg.fail_matched !== undefined) {
                    resultPre.textContent += t('sshPage.failureMatched') + ': ' + t(msg.fail_matched ? 'common.yes' : 'common.no') + '\n';
                }

                // 显示提取的内容
                if (msg.extracted) {
                    resultPre.textContent += t('promptRepair.extractedBlock', {value: msg.extracted});
                }

                // 更新匹配结果面板
                console.log('ssh_exec_done received:', JSON.stringify(msg, null, 2));
                updateMatchResultPanel(msg);

                setCancelExecBtn(false);
                currentExecSessionId = null;

                const outcome = sshTerminalResult(msg);
                showToast(t('promptRepair.' + outcome.key), outcome.type);

            }
            break;

        case 'ssh_exec_error':
            if (msg.session_id === owner.sessionId) {
                // the device reports a reason token (and the connection stage / its own text); the page says it in words
                const failure = describeFailure({ op: 'ssh.run', params: owner.target || {}, result: { code: 10, error: msg.error, data: { stage: msg.stage, detail: msg.detail } }, endpoint: 'ssh.exec_stream', write: false });
                resultPre.textContent += '\n' + failure.message + '\n';
                setCancelExecBtn(false);
                currentExecSessionId = null;
                showFailureToast(failure.message, failure.details, { type: 'error' });
            }
            break;

        case 'ssh_exec_cancelled':
            if (msg.session_id === owner.sessionId) {
                resultPre.textContent += t('promptRepair.sshCancelOutput');
                setCancelExecBtn(false);
                currentExecSessionId = null;
                showToast((typeof t === 'function' ? t('toast.commandCancelled') : '命令已取消'), 'info');
            }
            break;
    }
}

/* 更新匹配结果面板 */
function updateMatchResultPanel(msg, isExtractOnly = false) {
    const panel = document.getElementById('match-result-panel');
    if (!panel) {
        console.warn('match-result-panel not found');
        return;
    }

    console.log('updateMatchResultPanel called with:', msg, 'isExtractOnly:', isExtractOnly);

    // 始终显示面板（只要有匹配就显示）
    panel.style.display = '';

    // 更新状态徽章
    const statusBadge = document.getElementById('match-status-badge');
    if (statusBadge) {
        if (isExtractOnly) {
            // 持续提取模式 - 显示"提取中"
            statusBadge.textContent = typeof t === 'function' ? t('ui.extracting') : '提取中...';
            statusBadge.className = 'match-status extracting';
        } else {
            const outcome = sshTerminalResult(msg);
            statusBadge.textContent = t('promptRepair.' + outcome.key);
            statusBadge.className = 'match-status ' + (outcome.type === 'success' ? 'success' : 'failed');
        }
    }

    // 更新成功匹配结果
    const expectResult = document.getElementById('match-expect-result');
    if (expectResult) {
        if (msg.conditions_complete !== false && msg.expect_matched !== undefined) {
            expectResult.textContent = t(msg.expect_matched ? 'common.yes' : 'common.no');
            expectResult.className = `match-value ${msg.expect_matched ? 'true' : 'false'}`;
        } else {
            expectResult.textContent = typeof t === 'function' ? t('ui.expectPatternConfigured') : '未配置';
            expectResult.className = 'match-value';
        }
    }

    // 更新失败匹配结果
    const failResult = document.getElementById('match-fail-result');
    if (failResult) {
        if (msg.conditions_complete !== false && msg.fail_matched !== undefined) {
            failResult.textContent = msg.fail_matched ? (typeof t === 'function' ? t('sshPage.failMatchedTrue') : 'true (检测到错误)') : (typeof t === 'function' ? t('sshPage.failMatchedFalse') : 'false');
            failResult.className = `match-value ${msg.fail_matched ? 'false' : 'true'}`;
        } else {
            failResult.textContent = typeof t === 'function' ? t('ui.expectPatternConfigured') : '未配置';
            failResult.className = 'match-value';
        }
    }

    // 更新提取内容
    const extractedResult = document.getElementById('match-extracted-result');
    if (extractedResult) {
        if (msg.extracted) {
            extractedResult.textContent = msg.extracted;
            extractedResult.title = msg.extracted;
        } else {
            extractedResult.textContent = typeof t === 'function' ? t('ui.extractedNone') : '无';
        }
    }

    // 更新最终状态
    const finalStatus = document.getElementById('match-final-status');
    if (finalStatus) {
        const outcome = sshTerminalResult(msg);
        finalStatus.textContent = t('promptRepair.' + outcome.key);
        finalStatus.title = t('promptRepair.sshDiagnostics', {status: msg.status || '?', code: msg.exit_code ?? '?'});
    }
}

function clearExecResult() {
    sessionStorage.removeItem(SSH_PENDING_RESULT);
    releaseExecDisplay();
    document.getElementById('exec-result-section').style.display = 'none';
    document.getElementById('exec-result').textContent = '';
    setCancelExecBtn(false);
    // 隐藏 nohup 快捷按钮
    const nohupActions = document.getElementById('nohup-actions');
    if (nohupActions) nohupActions.style.display = 'none';
    // 隐藏匹配结果面板
    const matchPanel = document.getElementById('match-result-panel');
    if (matchPanel) matchPanel.style.display = 'none';
    currentExecSessionId = null;
    // 清除 nohup 信息
    currentNohupInfo = {runId:null};
}

export {
    SSH_PENDING_RESULT, acknowledgeExecSession, cancelExecution, claimExecDisplay, clearExecResult,
    currentExecSessionId, currentNohupInfo, execDisplayOwner, executeCommand, executeManagedService,
    finishExecObservation, handleSshExecMessage, nohupCheckProcess, nohupStopProcess, nohupTailLog,
    nohupViewLog, ownsExecDisplay, pollExecResult, releaseExecDisplay, rememberExecReceipt,
    restoreExecResult, serviceStartInFlight, setCancelExecBtn, sshTerminalResult, updateMatchResultPanel
}
