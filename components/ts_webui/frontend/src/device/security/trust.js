import { setFieldText } from "../../fieldText"
import {
    automationLists, automationUiGeneration, bindConfigurationEditor, capturePageValidity, configText,
    configurationEditorParams, configurationEditorSave, configurationList, deleteConfiguration,
    runtimeText, setAutomationUiGenerationState
} from "../config/store.js"
import { utf8ByteLength } from "../thermal/telemetry.js"
import { serviceRunText } from "../services/dashboard.js"
import { fieldError } from "../network/settings.js"
import { automationHostName } from "../commands/catalog.js"
import {
    clearPassword, loadSshHostsData, maintenanceLocked, refreshSecurityPage, refreshSshHostsList,
    sshHostsLoadError, syncHostSummary
} from "./account.js"
import {
    confirmAction, confirmSheet, copyTextToClipboard, failureText, reportCopyFailure, reportFailure,
    showKeyFailure, showToast
} from "../shared/feedback.js"
import { validBytes } from "../automation/rules.js"
import { readSourceMappings } from "../automation/sources.js"
import { closeModal } from "../session/automation.js"

/**
 * 刷新已知主机指纹列表
 */
async function refreshKnownHostsList() {
    const pageCurrent = capturePageValidity();
    const tbody = document.getElementById('known-hosts-table-body');
    if (!tbody) return;

    try {
        const result = await api.call('hosts.list', {}, 'GET');
        if (!pageCurrent()) return;
        if(result.code!==0){
            Tianshan.trust({known:[],knownError:describeFailure({op:'knownHost.list',result,endpoint:'hosts.list',write:false})});
            return;
        }
        const known=result.data?.hosts||[];
        window._knownHostsList=known;
        syncHostSummary();
        Tianshan.trust({known,knownError:undefined});
    } catch (e) {
        if (!pageCurrent()) return;
        console.error('Refresh known hosts error:', e);
        Tianshan.trust({known:[],knownError:describeFailure({op:'knownHost.list',error:e,endpoint:'hosts.list',write:false})});
    }
}

/**
 * 显示完整指纹
 */
function openHostPanel(view){
    Tianshan.hostPanel(null);
    Tianshan.hostPanel({view});
    const modal=document.getElementById(view.kind+'-modal');
    router.navigation?.onDispose(()=>{if(modal.isConnected)Tianshan.hostPanel(null)});
    return modal;
}
function showFullFingerprint(index) {
    const host = window._knownHostsList?.[index];
    if (!host) return;

    openHostPanel({kind:'fingerprint-info',target:host.host+':'+host.port,type:host.type,
        fingerprint:host.fingerprint,copy:copyFingerprintInfo,close:()=>Tianshan.hostPanel(null)});
}

async function copyFingerprintInfo() {
    const text = document.getElementById('fingerprint-info-value')?.textContent || '';
    try {
        await copyTextToClipboard(text);
        showToast(t('toast.copied'), 'success');
    } catch (e) {
        reportCopyFailure(e);
    }
}

/**
 * 删除已知主机指纹
 */
async function removeKnownHost(index) {
    const host = window._knownHostsList?.[index];
    if (!host) return;

    if (!await confirmAction(typeof t === 'function' ? t('ui.confirmDeleteFingerprint', { host: host.host, port: host.port }) : `确定要删除主机 ${host.host}:${host.port} 的指纹记录吗？\n\n删除后下次连接将重新验证服务器指纹。`, { primary: t('common.delete'), tone: 'danger' })) return;

    const params = { host: `${host.host}:${host.port}` };
    try {
        const result = await api.call('hosts.remove', { host: host.host, port: host.port }, 'POST');
        if (result.code === 0) {
            showToast(t('failure.ops.knownHost.remove.done', params), 'success');
            await refreshKnownHostsList();
        } else {
            reportFailure({ op: 'knownHost.remove', params, result, endpoint: 'hosts.remove' });
        }
    } catch (e) {
        reportFailure({ op: 'knownHost.remove', params, error: e, endpoint: 'hosts.remove', write: true });
    }
}

/**
 * 通过索引测试 SSH 连接（避免 ID 中的特殊字符问题）
 */
async function testSshHostByIndex(index) {
    const host = window._sshHostsList?.[index];
    if (!host) {
        reportFailure({ op: 'host.lookup', phase: 'blocked', token: 'list_stale' });
        return;
    }

    showToast(typeof t === 'function' ? t('toast.testingConnection', { host: host.id }) : `正在测试连接 ${host.id}...`, 'info');

    const messageParams = { host: host.host, port: host.port, user: host.username };
    try {
        const params = {
            host: host.host,
            port: host.port,
            user: host.username,  // API 需要 'user' 而不是 'username'
            keyid: host.keyid || 'default',
            command: 'echo "TianshanOS SSH Test OK"',
            trust_new: false
        };
        let execResult = await api.call('ssh.exec', params, 'POST');
        if ([1001, 1002].includes(execResult.code)) {
            const changed = execResult.code === 1001;
            const fingerprint = execResult.data?.fingerprint || execResult.data?.current_fingerprint;
            // A changed key can mean a man-in-the-middle attack: say so, show both fingerprints, default to Cancel.
            const sheetOptions = changed ? {
                title: t('securityPage.mismatchTitle'),
                content:{kind:'fingerprint',warning:t('securityPage.hostKeyChangedWarning'),
                    causes:['mitmAttack','serverReinstalled','ipReassigned'].map(key=>t('securityPage.'+key)),
                    fingerprint:`${host.host}:${host.port}\n\n${t('securityPage.storedFingerprint')}\n${execResult.data?.stored_fingerprint||'-'}\n\n${t('securityPage.currentFingerprint')}\n${fingerprint}`},
                primary: t('securityPage.updateHostKey'), tone: 'danger'
            } : {
                title: t('ui.fingerprintTitle'),
                content:{kind:'fingerprint',warning:runtimeText('confirmFingerprint'),fingerprint:`${host.host}:${host.port}\n${fingerprint}`},
                primary: t('ui.trustConnect')
            };
            if (!fingerprint) {   // firmware older than this page: nothing to show for confirmation
                reportFailure({ op: 'ssh.connect', params: messageParams, result: execResult, token: 'ssh_fingerprint_unavailable', endpoint: 'ssh.exec' });
                return;
            }
            if (!await confirmSheet(sheetOptions)) {
                showToast(t('failure.ops.ssh.connect.cancelled', messageParams), 'warning');
                return;
            }
            params.confirmed_fingerprint = fingerprint;
            params.trust_new = execResult.code === 1002;
            params.accept_changed = execResult.code === 1001;
            execResult = await api.call('ssh.exec', params, 'POST');
            if ([1001, 1002].includes(execResult.code)) {   // a different key now: never trust it silently
                reportFailure({ op: 'ssh.connect', params: messageParams, result: execResult, token: 'ssh_fingerprint_mismatch', endpoint: 'ssh.exec' });
                return;
            }
        }

        if (execResult.code === 0) {
            showToast(typeof t === 'function' ? t('toast.connectionSuccess', { host: host.id }) : `连接 ${host.id} 成功！`, 'success');
        } else {
            reportFailure({ op: 'ssh.connect', params: messageParams, result: execResult, endpoint: 'ssh.exec' });
        }
    } catch (e) {
        console.error('Test SSH connection error:', e);
        reportFailure({ op: 'ssh.connect', params: messageParams, error: e, endpoint: 'ssh.exec' });
    }
}

/**
 * 通过索引移除主机记录
 */
async function removeHostByIndex(index) {
    const host = window._sshHostsList?.[index];
    if (host) return deleteConfiguration('hosts', host.id, host.id);
}

/**
 * 从已部署主机撤销公钥（弹出密码输入框）
 */
function revokeKeyFromHost(index) {
    const host = window._sshHostsList?.[index];
    if (!host) {
        reportFailure({ op: 'host.lookup', phase: 'blocked', token: 'list_stale' });
        return;
    }

    Tianshan.keyOutput('revoke-host-result');
    const modal=openHostPanel({kind:'revoke-host',target:host.username+'@'+host.host+':'+host.port,
        label:keyDisplayLabel(host.keyid||'default'),revoke:doRevokeFromHost,close:hideRevokeHostModal});
    modal._host = {...host}; modal._hostView = configurationList('hosts');
    bindConfigurationEditor(modal, 'hosts', modal._hostView?.version);
    document.getElementById('revoke-host-password').focus();
}

function hideRevokeHostModal() {
    clearPassword(document.getElementById('revoke-host-password'));
    Tianshan.hostPanel(null);
}

async function doRevokeFromHost() {
    const modal = document.getElementById('revoke-host-modal'), context = modal?._configuration;
    const host = modal?._host;
    if (!host || !context?.current() || context.busy) return;
    const password = modal.querySelector('#revoke-host-password').value;
    if (!password) {fieldError('revoke-host-password', t('securityPage.enterPassword'));return;}
    const params = {host: `${host.username}@${host.host}:${host.port}`, key: keyDisplayLabel(host.keyid || 'default'), name: host.id, user: host.username, port: host.port};
    const box = modal.querySelector('#revoke-host-result'), button = modal.querySelector('#revoke-host-btn');
    const openDelete = () => {
        if (!context.current()) return;
        const view = modal._hostView;
        hideRevokeHostModal();
        deleteConfiguration('hosts', host.id, host.id, view);
    };
    context.busy = true;button.disabled = true;
    Tianshan.keyOutput(box.id,{message:t('securityPage.revokingKey')});
    try {
        const result = requireApiSuccess(await api.sshRevoke(host.host, host.username, password, host.keyid || 'default', host.port), 'ssh.revoke');
        if (!context.current()) return;
        clearPassword(modal.querySelector('#revoke-host-password'));
        if (result.data?.revoked === true) {
            showToast(configText('remoteKeyRevoked'), 'success');openDelete();
        } else if (result.data?.found === false) {
            Tianshan.keyOutput(box.id,{message:t('securityPage.keyNotFoundOnServer')});
            Tianshan.offerHostRemoval(openDelete);
        } else showKeyFailure(box, {op: 'key.revoke', params, result, endpoint: 'ssh.revoke'});
    } catch (error) {
        if (context.current()) showKeyFailure(box, {op: 'key.revoke', params, error, endpoint: 'ssh.revoke', write: true});
    } finally {context.busy = false;if (context.current()) button.disabled = false;}
}

function editSshHost(id) {
    const view = configurationList('hosts'), host = view?.items.find(item => item.id === id);
    if (!host) {reportFailure({token: 'configuration_version_required', write: false});return;}
    const modal=openHostPanel({kind:'host-edit',host,save:saveSshHostEdit,close:()=>closeModal('host-edit-modal')});
    modal._host=host;
    bindConfigurationEditor(modal,'hosts',view.version);
}
async function saveSshHostEdit() {
    const modal = document.getElementById('host-edit-modal'), host = modal?._host;
    if (!host) return;
    const params = {id: host.id, host: modal.querySelector('#host-edit-host').value.trim(),
        username: modal.querySelector('#host-edit-username').value.trim(), port: Number(modal.querySelector('#host-edit-port').value)};
    for (const key of ['host', 'username']) if (!params[key]) {fieldError('host-edit-' + key, configText('requiredField'));return;}
    if (!Number.isInteger(params.port) || params.port < 1 || params.port > 65535) {fieldError('host-edit-port', configText('portRange'));return;}
    if (host.auth_type === 'key') {
        params.keyid = modal.querySelector('#host-edit-keyid').value.trim();
        if (!params.keyid) {fieldError('host-edit-keyid', configText('requiredField'));return;}
    }
    try {
        const result = await configurationEditorSave(modal.id, 'ssh.hosts.update', params);
        if (!result) return;
        requireApiSuccess(result, 'ssh.hosts.update');closeModal(modal.id);showToast(configText('changesSaved'), 'success');
    } catch (error) {if (modal._configuration.current()) reportFailure({error, endpoint: 'ssh.hosts.update', write: true});}
}
const REST_AUTH_BYTES = 47;
const restAuthHint = () => configText('sourceAuthLimit', {max: REST_AUTH_BYTES});
function validRestAuth(input, value) {
    if (/[\x00-\x1f\x7f]/.test(value)) {
        fieldError(input, configText('sourceAuthControl'));
        return false;
    }
    return validBytes(input, REST_AUTH_BYTES, value);
}
function editSource(id) {
    if (maintenanceLocked) return;
    const view = configurationList('sources'), source = view?.items.find(item => item.id === id);
    if (!source) {reportFailure({token: 'configuration_version_required', write: false});return;}
    const fields = [{key:'label', label:t('automation.sourceLabel')}];
    if (source.type === 'rest' || source.type === 'variable') fields.push({key:'poll_interval_ms', label:configText('collectionInterval'), type:'number', scale:1000});
    if (source.type === 'rest') fields.push({key:'rest_url',label:t('automation.requestUrlReq')},{key:'rest_auth',label:configText('sourceAuth'),note:restAuthHint()});
    if (source.type === 'websocket') fields.push({key:'ws_uri',label:t('automation.wsAddressReq')},{key:'reconnect_ms',label:configText('reconnectInterval'),type:'number',scale:1000});
    if (source.type === 'socketio') fields.push({key:'sio_url',label:t('automation.sioServerReq')},{key:'sio_event',label:t('automation.eventNameLabel')},{key:'reconnect_ms',label:configText('reconnectInterval'),type:'number',scale:1000});
    if (source.type === 'variable' && !source.ssh_host_id) fields.push({key:'var_prefix',label:configText('watchPrefix')},{key:'var_name',label:configText('watchVariable')});
    Tianshan.sourceEditor({id,edit:{type:source.type,method:source.rest_method==='POST'?'POST':'GET',
        fields:fields.map(f=>({...f,value:String(f.scale?(source[f.key]??0)/f.scale:source[f.key]??'')})),
        enabled:!!source.enabled,auto:source.auto_discover!==false,mappings:source.mappings||[],
        host:source.ssh_host_id?automationHostName(source.ssh_host_id):undefined,prefix:source.var_prefix}});
    const modal=document.getElementById('source-edit-modal');
    modal._source = source;modal._fields = fields;bindConfigurationEditor(modal, 'sources', view.version);
}
async function saveSourceEdit() {
    const modal = document.getElementById('source-edit-modal'), source = modal?._source;
    if (!source) return;
    const params = {id: source.id};
    // source_defaults runs after merging. Preserve zero/false when the saved row omitted them.
    const enabled = modal.querySelector('#source-edit-enabled [role=switch]').getAttribute('aria-checked')==='true';
    if (enabled !== source.enabled) params.enabled = enabled;
    const interval = ['websocket','socketio'].includes(source.type) ? 'reconnect_ms' : 'poll_interval_ms';
    if (!Object.hasOwn(source, interval)) params[interval] = 0;
    for (const field of modal._fields) {
        const input = modal.querySelector('#source-edit-' + field.key);
        if (input.value === input.defaultValue) continue;
        const value = field.type === 'number' ? Math.round(input.valueAsNumber * field.scale) : input.value.trim();
        if (field.type === 'number' && (!input.value || !input.validity.valid || !Number.isInteger(value) || value < 0)) {fieldError(input.id, configText('intervalInvalid'));return;}
        if (field.key === 'rest_auth') {
            if (!validRestAuth(input, value)) return;
        } else if (field.type !== 'number' && !validBytes(input,field.key === 'label' ? 47 : ['sio_event','var_name','var_prefix'].includes(field.key) ? 63 : 95)) return;
        if (field.type === 'number' && value > (field.key === 'reconnect_ms' ? 65535 : 4294967295)) {fieldError(input,configText('intervalInvalid'));return;}
        if (['rest_url','ws_uri','sio_url','sio_event'].includes(field.key) && !value) {fieldError(input.id, configText('requiredField'));return;}
        params[field.key] = value;
    }
    if (source.type === 'rest') {
        const method = modal.querySelector('#source-edit-method').value;
        if (method !== (source.rest_method === 'POST' ? 'POST' : 'GET')) params.rest_method = method;
    }
    if (modal.querySelector('.sc-mappings')?.dataset.dirty) {
        params.mappings = readSourceMappings(modal);
        if (!params.mappings) return;
    }
    if (source.type !== 'variable') {
        const discover = modal.querySelector('#source-edit-auto [role=switch]').getAttribute('aria-checked')==='true';
        if (discover !== (source.auto_discover !== false)) params.auto_discover = discover;
    }
    try {
        const result = await configurationEditorSave(modal.id, 'automation.sources.update', params);
        if (!result) return;
        requireApiSuccess(result, 'automation.sources.update');closeModal(modal.id);showToast(configText('changesSaved'), 'success');
    } catch (error) {if (modal._configuration.current()) reportFailure({error, endpoint: 'automation.sources.update', write: true});}
}

async function deleteKey(id) {
    const current = capturePageValidity();
    let details = null;
    try {details = requireApiSuccess(await api.call('key.delete', {id, preview: true}, 'POST'), 'key.delete').data;} catch (_) { /* The final user decision remains available when the impact cannot be read. */ }
    if (!current()) return;
    const lines = [t('ui.confirmDeleteKey', {id:keyDisplayLabel(id)}), configText('keyDeleteImpact')];
    if (!details?.complete) lines.push(configText('keyImpactUnknown'));
    if (details?.hosts?.length) lines.push(configText('kind_hosts') + ': ' + details.hosts.join('、'));
    if (details?.runs?.length) lines.push(serviceRunText('title') + ': ' + details.runs.map(run => (run.name || run.id) + ' · ' + run.host).join('、'));
    if (!await confirmAction(lines.join('\n\n'), {primary: t('common.delete'), tone: 'danger'}) || !current()) return;
    try {
        requireApiSuccess(await api.keyDelete(id), 'key.delete');
        showToast(t('failure.ops.key.delete.done', {name:keyDisplayLabel(id)}), 'success');await refreshSecurityPage();
    } catch (error) {if (current()) reportFailure({op: 'key.delete', params:{name:keyDisplayLabel(id)}, error, endpoint:'key.delete', write:true});}
}

async function exportKey(id) {
    try {
        const result = await api.keyExport(id);
        if (result.data?.public_key) {
            // 显示公钥弹窗
            showPubkeyModal(keyDisplayLabel(id), result.data.public_key, result.data.type, result.data.comment);
        } else {
            reportFailure({ op: 'key.exportPublic', params: { name: keyDisplayLabel(id) }, result, token: result.code === 0 ? 'invalid_response' : undefined, endpoint: 'key.export', write: false });
        }
    } catch (e) {
        reportFailure({ op: 'key.exportPublic', params: { name: keyDisplayLabel(id) }, error: e, endpoint: 'key.export', write: false });
    }
}

function showPubkeyModal(id,pubkey,type,comment){
    openHostPanel({kind:'pubkey',name:id,value:pubkey,type,comment,copy:copyPubkey,download:()=>downloadPubkey(id),close:closePubkeyModal});
}
function closePubkeyModal(){Tianshan.hostPanel(null);}

async function copyPubkey() {
    const textarea = document.getElementById('pubkey-content');
    if (textarea) {
        try {
            await copyTextToClipboard(textarea.value);
            showToast((typeof t === 'function' ? t('toast.copied') : '已复制到剪贴板'), 'success');
        } catch (e) {
            reportCopyFailure(e);
        }
    }
}

function downloadPubkey(id) {
    const textarea = document.getElementById('pubkey-content');
    if (textarea) {
        // 使用 Data URL 避免 HTTP 安全警告
        const dataUrl = 'data:text/plain;charset=utf-8,' + encodeURIComponent(textarea.value);
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = `${id}.pub`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        showToast(typeof t === 'function' ? t('toast.downloadedPublicKey', { id }) : `已下载 ${id}.pub`, 'success');
    }
}

// ====== 部署密钥功能 ======


function keyDisplayLabel(keyId) {
    return document.getElementById('keys-table-body')?.keyLabels?.get(keyId) || keyId;
}

function showDeployKeyModal(keyId) {
    document.getElementById('deploy-key-id').textContent = keyDisplayLabel(keyId);
    setFieldText(document.getElementById('deploy-host'), '');
    setFieldText(document.getElementById('deploy-user'), 'root');
    document.getElementById('deploy-port').value = '22';
    clearPassword(document.getElementById('deploy-password'));
    Tianshan.keyOutput('deploy-result');
    document.getElementById('deploy-btn').disabled = false;
    Tianshan.setSheetOpen('deploy-key-modal',true);
    bindConfigurationEditor(document.getElementById('deploy-key-modal'), 'hosts').keyId=keyId;
}

function hideDeployKeyModal() {
    Tianshan.setSheetOpen('deploy-key-modal',false);
    clearPassword(document.getElementById('deploy-password'));
}

async function deployKey() {
    const modal=document.getElementById('deploy-key-modal'), context=modal?._configuration;
    if(!context?.current()||context.busy||context.remoteDeployed)return;
    const keyId=context.keyId;
    const host=modal.querySelector('#deploy-host').value.trim(),user=modal.querySelector('#deploy-user').value.trim();
    const port=parseInt(modal.querySelector('#deploy-port').value)||22,password=modal.querySelector('#deploy-password').value;
    if(!host||!user||!password){
        if(!host)fieldError('deploy-host',t('toast.fillServerHost'));
        else if(!user)fieldError('deploy-user',t('toast.fillServerUser'));
        else fieldError('deploy-password',t('toast.fillServerPassword'));
        return;
    }
    const box=modal.querySelector('#deploy-result'),button=modal.querySelector('#deploy-btn');
    context.busy=true;button.disabled=true;
    Tianshan.keyOutput(box.id,{message:t('sshPage.deployingKey')});
    try {
        const options=await configurationEditorParams(modal.id,{});
        const result=await api.sshCopyid(host,user,password,keyId,port,true,options);
        if(!context.current())return;
        const data=result.data;
        if(data?.deployed!==true){requireApiSuccess(result,'ssh.copyid');throw pageFailure('result_unknown');}
        context.remoteDeployed=true;clearPassword(modal.querySelector('#deploy-password'));
        const registered=data.registered===true,target=`${user}@${host}:${port}`;
        let summary;
        if(registered)summary=t(data.verified===true?'promptRepair.keyVerified':'promptRepair.keyUnverified',{id:keyDisplayLabel(keyId),target});
        else if(data.registered===false)summary=configText('hostNotSaved');
        else summary=t('promptRepair.keyRegistrationUnconfirmed',{id:keyDisplayLabel(keyId),target});
        const extra=data.registered===false?describeFailure({token:data.registration_error,write:true}):undefined;
        Tianshan.keyOutput(box.id,{message:summary,extra});
        let tone=registered&&data.verified===true?'success':'warning';
        // Acknowledged remote deployment is never replayed to refresh local rows.
        if(registered){setAutomationUiGenerationState(automationUiGeneration+1);automationLists.clear();}
        const refreshed=await refreshSshHostsList();
        if(!context.current())return;
        if(!refreshed)tone='warning';
        Tianshan.keyOutput(box.id,{message:summary+(refreshed?'':'\n'+t('promptRepair.deployedHostsRefreshFailed')),extra,tone});
        showToast(registered?summary:box.innerText,tone,6000);
    } catch(error){
        if(context.current())showKeyFailure(box,{op:'key.deploy',params:{host:`${user}@${host}:${port}`,key:keyDisplayLabel(keyId),user,port},error,endpoint:'ssh.copyid',write:true});
    } finally {
        context.busy=false;if(context.current())button.disabled=context.remoteDeployed||!context.version;
    }
}

// ====== 撤销密钥功能 ======

let currentRevokeKeyId = null, revokeSequence=0;

function showRevokeKeyModal(keyId) {
    ++revokeSequence;currentRevokeKeyId = keyId;
    document.getElementById('revoke-key-id').textContent = keyDisplayLabel(keyId);
    setFieldText(document.getElementById('revoke-host'), '');
    setFieldText(document.getElementById('revoke-user'), 'root');
    document.getElementById('revoke-port').value = '22';
    clearPassword(document.getElementById('revoke-password'));
    Tianshan.keyOutput('revoke-result');
    document.getElementById('revoke-btn').disabled = false;
    Tianshan.setSheetOpen('revoke-key-modal',true);
}

function hideRevokeKeyModal() {
    clearPassword(document.getElementById('revoke-password'));
    Tianshan.setSheetOpen('revoke-key-modal',false);
    ++revokeSequence;currentRevokeKeyId = null;
}

async function revokeKey() {
    if (!currentRevokeKeyId) return;

    const host = document.getElementById('revoke-host').value.trim();
    const user = document.getElementById('revoke-user').value.trim();
    const port = parseInt(document.getElementById('revoke-port').value) || 22;
    const password = document.getElementById('revoke-password').value;

    if (!host || !user || !password) {
        if (!host) fieldError('revoke-host', t('toast.fillServerHost'));
        else if (!user) fieldError('revoke-user', t('toast.fillServerUser'));
        else fieldError('revoke-password', t('toast.fillServerPassword'));
        return;
    }

    const resultBox = document.getElementById('revoke-result');
    const revokeBtn = document.getElementById('revoke-btn');

    if(revokeBtn.disabled)return;
    const sequence=++revokeSequence;
    const current=()=>sequence===revokeSequence&&resultBox.isConnected;
    Tianshan.keyOutput(resultBox.id,{message:t('securityPage.revokingKey')});
    revokeBtn.disabled = true;

    try {
        // 调用 ssh.revoke API（与 CLI 逻辑一致）
        const revokeKeyId = currentRevokeKeyId;
        const result = requireApiSuccess(await api.sshRevoke(host, user, password, revokeKeyId, port), 'ssh.revoke');

        if(!current())return;
        if (result.data?.revoked === true) {
            Tianshan.keyOutput(resultBox.id,{message:t('sshPage.revokeSuccess',{target:user+'@'+host,count:result.data.removed_count||1}),tone:'success'});
            showToast((typeof t === 'function' ? t('toast.keyRevoked') : '密钥撤销成功'), 'success');
        } else if (result.data?.found === false) {
            Tianshan.keyOutput(resultBox.id,{message:t('sshPage.keyNotFound',{target:user+'@'+host}),tone:'warning'});
            showToast((typeof t === 'function' ? t('toast.publicKeyNotFound') : '公钥未找到'), 'warning');
        } else {
            if(current())showKeyFailure(resultBox, { op: 'key.revoke', params: { host: `${user}@${host}:${port}`, key: keyDisplayLabel(revokeKeyId), user, port }, token: 'invalid_response', endpoint: 'ssh.revoke' });
        }
    } catch (e) {
        if(current())showKeyFailure(resultBox, { op: 'key.revoke', params: { host: `${user}@${host}:${port}`, key: keyDisplayLabel(currentRevokeKeyId), user, port }, error: e, endpoint: 'ssh.revoke', write: true });
    } finally {
        if(current())revokeBtn.disabled=false;
    }
}

// 辅助函数


let keyGenerationOperation = null;
let keyGenerationUnconfirmed = false;
let keyGenerationModalVersion = 0;
let keyGenerationOperationSequence = 0;

function setKeyGenerationStatus(message) {
    const status = document.getElementById('keygen-status');
    if (status) status.textContent = message;
}

function suggestKeyId() {
    // A public identifier only. The keystore still checks uniqueness.
    setFieldText(document.getElementById('keygen-id'), 'k' + Math.random().toString(36).slice(2, 10));
}

function showGenerateKeyModal() {
    ++keyGenerationModalVersion;
    Tianshan.setSheetOpen('keygen-modal',true);
    suggestKeyId();
    Tianshan.configureChoice(document.getElementById('keygen-type'),{value:'rsa2048'});
    setFieldText(document.getElementById('keygen-comment'), '');
    setFieldText(document.getElementById('keygen-alias'), '');
    Tianshan.setChecked(document.getElementById('keygen-exportable'),false);
    Tianshan.setChecked(document.getElementById('keygen-hidden'),false);
    document.getElementById('keygen-ec-warn').classList.add('hidden');
    const button = document.getElementById('keygen-submit');
    if (button) {
        button.disabled = !!keyGenerationOperation;
        button.dataset.keyGeneration = keyGenerationOperation ? String(keyGenerationOperation.sequence) : '';
    }
    Tianshan.keyOperation({running:!!keyGenerationOperation});
    setKeyGenerationStatus(keyGenerationOperation ? t('keyGeneration.running', {id: keyGenerationOperation.id}) : '');
}

function hideGenerateKeyModal() {
    ++keyGenerationModalVersion;
    Tianshan.setSheetOpen('keygen-modal',false);
}

async function generateKey() {
    if (keyGenerationOperation) return;
    const id = document.getElementById('keygen-id').value.trim();
    const type = document.getElementById('keygen-type').value;
    const comment = document.getElementById('keygen-comment').value.trim();
    const alias = document.getElementById('keygen-alias').value.trim();
    const exportable = document.getElementById('keygen-exportable').checked;
    const hidden = document.getElementById('keygen-hidden').checked;
    const invalid = (field, message) => {
        setKeyGenerationStatus(t(message));
        document.getElementById('keygen-' + field)?.focus();
    };
    if (utf8ByteLength(alias) > 72) return invalid('alias', 'securityPage.keyNameTooLong');
    if (!id || utf8ByteLength(id) > 10 || id.includes(',')) return invalid('id', 'keyGeneration.invalidId');
    if (/[\r\n]/.test(comment)) return invalid('comment', 'securityPage.keyCommentInvalid');
    if (utf8ByteLength(comment) > 72) return invalid('comment', 'securityPage.keyCommentTooLong');
    if (keyGenerationUnconfirmed) {
        const version = keyGenerationModalVersion;
        if (!await confirmAction(t('keyGeneration.checkAgain'), {primary:t('keyGeneration.newKey')}) ||
            version !== keyGenerationModalVersion || keyGenerationOperation) return;
        keyGenerationUnconfirmed = false;
    }
    const pageCurrent = capturePageValidity();
    const modal = document.getElementById('keygen-modal');
    const version = keyGenerationModalVersion;
    const name = alias || (hidden ? t('securityPage.keyHiddenMask') : id);
    const operation = {id:name, sequence: ++keyGenerationOperationSequence};
    keyGenerationOperation = operation;
    const ownsModal = () => pageCurrent() && version === keyGenerationModalVersion && document.getElementById('keygen-modal') === modal;
    const button = document.getElementById('keygen-submit');
    if (button) {
        button.disabled = true;
        button.dataset.keyGeneration = String(operation.sequence);
    }
    Tianshan.keyOperation({running:!!keyGenerationOperation});
    setKeyGenerationStatus(t('keyGeneration.running', {id:name}));
    let requestId;
    const trace = (stage, fields) => api.recordKeyGeneration(stage, fields, requestId);
    try {
        const pending = api.keyGenerate(id, type, comment, exportable, alias, hidden);
        requestId = api.keyGenerationTrace?.requestId;
        const result = await pending;
        trace('api_return', {code: typeof result?.code === 'number' ? result.code : null});
        if (typeof result?.code === 'number' && result.code !== 0 && (!result.httpStatus || result.httpStatus < 400)) {
            const detail = result.data;
            const reason = typeof result.rawMessage === 'string' ? result.rawMessage : apiErrorReason(result);
            if (reason === 'key_response_failed' || (!reason && !detail?.failed_stage)) throw new ApiOperationError(result, 'keyGenerate', {kind: 'format', uncertain: true});
            if (ownsModal()) {
                if (reason === 'key_invalid_alias') return invalid('alias', 'securityPage.keyNameTooLong');
                if (reason === 'key_invalid_comment') return invalid('comment', 'securityPage.keyCommentInvalid');
                if (reason === 'key_id_occupied') return invalid('id', 'securityPage.keyIdConflict');
            }
            trace('business_failed', {stage: detail?.failed_stage, cleanupComplete: detail?.cleanup_complete});
            const spec = { op: 'key.generate', params: { id:name }, endpoint: 'key.generate', write: true, result: {...result, data: {...detail,
                stage: detail?.failed_stage ? detail.failed_stage + (detail.esp_error ? ' · ' + detail.esp_error : '') : undefined,
                detail: detail?.cleanup_complete === false ? t('keyGeneration.cleanupFailed', {error: detail.cleanup_error || ''}) : undefined}} };
            const lines = [failureText(spec),
                detail?.failed_stage ? t('keyGeneration.stage', {stage: detail.failed_stage, error: detail.esp_error || ''}) : '',
                detail?.cleanup_complete === false ? t('keyGeneration.cleanupFailed', {error: detail.cleanup_error || ''}) : ''].filter(Boolean);
            if (ownsModal()) { setKeyGenerationStatus(lines.join('\n')); reportFailure(spec); }
            return;
        }
        if (result?.code !== 0 || (result.httpStatus && result.httpStatus >= 400) || result.data?.generated !== true || result.data?.id !== id) {
            throw new ApiOperationError(result, 'keyGenerate', {kind: 'format', uncertain: true});
        }
        trace('saved_confirmed');
        if (!pageCurrent()) return;
        let notificationVersion = null;
        if (ownsModal()) {
            hideGenerateKeyModal();
            notificationVersion = keyGenerationModalVersion;
            trace('modal_closed', {hidden: modal.classList.contains('hidden')});
            showToast(t('toast.keyGenerated', {name}), 'success', 3000, {isCurrent: pageCurrent});
            trace('toast_shown', {visible: document.getElementById('toast')?.classList.contains('show') === true});
        }
        trace('list_start');
        try {
            const refreshed = await refreshSecurityPage({keysOnly: true});
            trace('list_done', {loaded: refreshed?.keysLoaded === true, current: refreshed?.keysCurrent === true});
            if (pageCurrent() && notificationVersion === keyGenerationModalVersion && document.getElementById('keygen-modal') === modal && refreshed?.keysCurrent && !refreshed?.keysLoaded) showToast(t('keyGeneration.refreshFailed'), 'error');
        } catch (e) {
            trace('list_error', {kind: e.name});
            if (pageCurrent() && notificationVersion === keyGenerationModalVersion && document.getElementById('keygen-modal') === modal) showToast(t('keyGeneration.refreshFailed'), 'error');
        }
    } catch (e) {
        trace('result_unknown', {kind: e.kind || e.name});
        if (!pageCurrent()) return;
        keyGenerationUnconfirmed = true;
        if (ownsModal()) setKeyGenerationStatus(t('keyGeneration.unknown'));
        // One read-only check is evidence of a current record, never a retry or proof of this POST.
        try {
            const info = await api.keyInfo(id);
            const found = info?.code === 0 && info.data?.id === id;
            if (found && pageCurrent()) keyGenerationUnconfirmed = false;
            trace('record_checked', {found});
            if (ownsModal()) setKeyGenerationStatus(t(found ? 'keyGeneration.recordFound' : 'keyGeneration.unknown'));
        } catch (_) { trace('record_check_failed'); }
        if (pageCurrent()) {
            try { await refreshSecurityPage({keysOnly: true}); } catch (_) { trace('list_error'); }
        }
    } finally {
        if (keyGenerationOperation === operation) {
            keyGenerationOperation = null;
            // A rebuilt modal may subscribe its controls to this same pending operation.
            // Only those controls are released; result messages still belong to the original modal.
            const currentButton = document.getElementById('keygen-submit');
            if (currentButton?.dataset.keyGeneration === String(operation.sequence)) {
                currentButton.disabled = false;
                currentButton.dataset.keyGeneration = '';
                Tianshan.keyOperation({running:!!keyGenerationOperation});
                const currentModal = document.getElementById('keygen-modal');
                if (currentModal && !currentModal.classList.contains('hidden') &&
                    (version !== keyGenerationModalVersion || currentModal !== modal)) setKeyGenerationStatus('');
            }
        }
        trace('ui_done');
    }
}

function formatTimestamp(ts) {
    if (!ts) return '-';
    const date = new Date(ts * 1000);
    return date.toLocaleString('zh-CN');
}

function setKeyGenerationUnconfirmedState(next){ keyGenerationUnconfirmed=next; return next; }

export {
    REST_AUTH_BYTES, closePubkeyModal, copyFingerprintInfo, copyPubkey, currentRevokeKeyId, deleteKey,
    deployKey, doRevokeFromHost, downloadPubkey, editSource, editSshHost, exportKey, formatTimestamp,
    generateKey, hideDeployKeyModal, hideGenerateKeyModal, hideRevokeHostModal, hideRevokeKeyModal,
    keyDisplayLabel, keyGenerationModalVersion, keyGenerationOperation, keyGenerationOperationSequence,
    keyGenerationUnconfirmed, openHostPanel, refreshKnownHostsList, removeHostByIndex, removeKnownHost,
    restAuthHint, revokeKey, revokeKeyFromHost, revokeSequence, saveSourceEdit, saveSshHostEdit,
    setKeyGenerationStatus, setKeyGenerationUnconfirmedState, showDeployKeyModal, showFullFingerprint,
    showGenerateKeyModal, showPubkeyModal, showRevokeKeyModal, suggestKeyId, testSshHostByIndex,
    validRestAuth
}
