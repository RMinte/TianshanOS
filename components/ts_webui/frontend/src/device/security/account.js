import { setFieldText } from "../../fieldText"
import { capturePageValidity, configurationRead, recordConfigurationList } from "../config/store.js"
import { refreshInterval, subscriptionManager } from "../session/connection.js"
import {
    activationSession, readLicenseStatus, refreshActivationBanner, showLoginModal, validateStoredSession
} from "../session/auth.js"
import { computerDisplayName } from "../system/dashboard.js"
import { refreshKnownHostsList, showGenerateKeyModal } from "./trust.js"
import {
    confirmAction, confirmSheet, copyTextToClipboard, failureText, reportCopyFailure, reportFailure,
    showToast
} from "../shared/feedback.js"

// =========================================================================
//                         安全页面
// =========================================================================

async function submitRootPasswordSet() {
    const newPwdEl = document.getElementById('root-new-password');
    const confirmPwdEl = document.getElementById('root-confirm-password');
    const errorEl = document.getElementById('root-password-error');
    const newPwd = newPwdEl ? newPwdEl.value : '';
    const confirmPwd = confirmPwdEl ? confirmPwdEl.value : '';

    if (!errorEl) return;

    errorEl.classList.add('hidden');
    errorEl.textContent = '';

    if (newPwd !== confirmPwd) {
        errorEl.textContent = t('securityPage.rootPasswordMismatch');
        errorEl.classList.remove('hidden');
        return;
    }

    if (newPwd.length < 4 || newPwd.length > 64) {
        errorEl.textContent = typeof t === 'function' ? t('securityPage.rootPasswordLength') : 'root 密码长度必须为 4-64 个字符';
        errorEl.classList.remove('hidden');
        return;
    }

    try {
        const result = await api.setRootPassword(newPwd);
        if (result.success || result.code === 0 || result.code === 'OK') {
            clearPassword(newPwdEl);
            clearPassword(confirmPwdEl);
            api.passwordChanged = true;
            showToast(typeof t === 'function' ? t('securityPage.rootPasswordSetSuccess') : 'root 密码已更新', 'success');
        } else {
            errorEl.textContent = failureText({ op: 'account.setroot', result, endpoint: 'auth.root.set_password', write: true });
            errorEl.classList.remove('hidden');
        }
    } catch (error) {
        errorEl.textContent = failureText({ op: 'account.setroot', error, endpoint: 'auth.root.set_password', write: true });
        errorEl.classList.remove('hidden');
    }
}

async function submitAdminPasswordSet() {
    const newPwdEl = document.getElementById('admin-new-password');
    const confirmPwdEl = document.getElementById('admin-confirm-password');
    const errorEl = document.getElementById('admin-password-error');
    const newPwd = newPwdEl ? newPwdEl.value : '';
    const confirmPwd = confirmPwdEl ? confirmPwdEl.value : '';

    if (!errorEl) return;

    errorEl.classList.add('hidden');
    errorEl.textContent = '';

    if (newPwd !== confirmPwd) {
        errorEl.textContent = t('securityPage.adminPasswordMismatch');
        errorEl.classList.remove('hidden');
        return;
    }

    if (newPwd.length < 4 || newPwd.length > 64) {
        errorEl.textContent = typeof t === 'function' ? t('securityPage.adminPasswordLength') : 'admin 密码长度必须为 4-64 个字符';
        errorEl.classList.remove('hidden');
        return;
    }

    try {
        const result = await api.setAdminPassword(newPwd);
        if (result.success || result.code === 0 || result.code === 'OK') {
            clearPassword(newPwdEl);
            clearPassword(confirmPwdEl);
            showToast(typeof t === 'function' ? t('securityPage.adminPasswordSetSuccess') : 'admin 密码已更新', 'success');
        } else {
            errorEl.textContent = failureText({ op: 'account.setadmin', result, endpoint: 'auth.admin.set_password', write: true });
            errorEl.classList.remove('hidden');
        }
    } catch (error) {
        errorEl.textContent = failureText({ op: 'account.setadmin', error, endpoint: 'auth.admin.set_password', write: true });
        errorEl.classList.remove('hidden');
    }
}

async function resetAdminPasswordToDefault() {
    const msg = typeof t === 'function'
        ? t('securityPage.confirmResetAdminPassword')
        : '确定要重置 admin 密码吗？\n\n此操作会将 admin 密码恢复为默认密码 rm01，并清除登录锁定状态。';

    if (!await confirmAction(msg, { primary: t('common.reset'), tone: 'danger' })) return;

    try {
        const result = await api.resetAdminPassword();
        if (result.success || result.code === 0 || result.code === 'OK') {
            showToast(typeof t === 'function' ? t('securityPage.adminPasswordResetSuccess') : 'admin 密码已重置为默认密码 rm01', 'success');
        } else {
            reportFailure({ op: 'account.resetadmin', result, endpoint: 'auth.admin.reset_password', write: true });
        }
    } catch (error) {
        reportFailure({ op: 'account.resetadmin', error, endpoint: 'auth.admin.reset_password', write: true });
    }
}

function clearPassword(input){
    if(!input)return;
    input.type='password';
    input.dispatchEvent(new Event('reset-password-field'));
    setFieldText(input, '', {bubbles:true});
}

const securityHosts = ['jetson', 'n305'];
const hostLabel = host => computerDisplayName(host === 'jetson' ? 'agx' : 'lpmu');
const secText = (id, params) => t('protection.' + id, params);
const secDot = (text, cls = '') => `<span class="dl-dot-label ${cls}">${text}</span>`;
let securityView;
function syncHostSummary() {
    if (securityView && activeSecurity(securityView)) drawSsh(securityView);
}
let securityOp = false;
let maintenanceLocked = false;
const activeSecurity = v => securityView === v && v.page.isConnected && api.token === v.token;
const vaultProducts = {
    jetson: {id:'vault.agx.1', flag:'vault_agx_active', label:'vaultInference'},
    n305: {id:'vault.lpmu.1', flag:'vault_lpmu_active', label:'vaultApplication'}
};
const vaultGranted = host => deviceLicense?.[vaultProducts[host].flag] === true;
const grantedHosts = () => securityHosts.filter(vaultGranted);
const agentReady = s => s?.ready === true && s.tpm_or_hw_available === true;

async function secRequest(path, body) {
    const session=api.token;
    const response = await fetch('/api/v1/' + path, {
        headers: {Authorization: 'Bearer ' + api.token, 'Content-Type': 'application/octet-stream'},
        cache: 'no-store', redirect: 'error', method: body === undefined ? 'GET' : 'POST', body,
        signal: body===undefined || path.startsWith('vault/ack?') ? globalThis.AbortSignal?.timeout?.(12000) : undefined
    });
    if (response.status===401 && session && api.token===session) {
        api.clearAuth();
        showLoginModal();
    }
    const result = await response.json().catch(()=>null);
    if (!response.ok || !result || (result.code !== undefined && result.code !== 0)) {
        throw new ApiOperationError(result || {}, path, {httpStatus:response.status});
    }
    return result.data ?? result;
}

function securityReadProblem(error) {
    if (error?.httpStatus===404 || error?.httpStatus===405) return 'unsupported';
    if (error?.httpStatus===403) return 'restricted';
    return 'unavailable';
}

const lockErrors = {
    lock_save_failed: 'lockNotSaved',
    usb_read_failed: 'lockUsbRead',
    usb_switch_failed: 'lockUsbSwitch'
};

function securityFailure(error, operation, fallback, host) {
    const reason=error?.rawMessage;
    const status=error?.httpStatus;
    const params=host ? {host:hostLabel(host)} : {};
    params.action=secText(operation,params);
    let message=fallback;
    if (status===401) message='expired';
    else if (reason==='license_required') message='hostLicense';
    else if (reason==='unprovisioned') message='unpaired';
    else if (reason==='agent_unreachable') message='unreachable';
    else if (reason==='agent_invalid') message='invalidReply';
    else if (reason==='agent_timeout') message='agentTimeout';
    else if (reason==='receipt_storage') message='receiptStorage';
    else if (reason==='receipt_mismatch') message='receiptMismatch';
    else if (reason==='delivery_pending') message='deliveryPendingAck';
    else if (reason==='ssh_not_configured') message='sshRequired';
    else if (reason==='not_ready') message='checkHost';
    else if (reason==='https_required') message='certGuide';
    else if (reason==='invalid_host') message='invalidHost';
    else if (Object.hasOwn(lockErrors,reason)) message=lockErrors[reason];
    else if (reason==='lock_update_failed') message='lockSave';
    else if (reason==='storage_failed') message='certSave';
    else if (reason==='no_memory') message='limited';
    else if (reason==='certificate_key_type') message='certKeyType';
    else if (reason==='certificate_usage') message='certUsage';
    else if (reason==='certificate_dates') message='certDates';
    else if (reason==='invalid_certificate') message=operation==='uploadAction'?'certInvalid':'certGenerate';
    else if (status===403) {
        if (operation==='unlockAction' && api.isRoot() && reason==='no_permission') message='wrong';
        else message=['turnOn','turnOff','renewAction','uploadAction','lockAction','unlockAction','encryptAction','deliverAction'].includes(operation)?'rootOnly':'denied';
    }
    else if (status===404 || status===405) message='unsupportedAction';
    else if (reason==='busy' || status===409 || status===429) message='busy';
    return secText(message,params);
}

function licenseFeatureLabel(feature) {
    const product=Object.values(vaultProducts).find(p=>p.id===feature.id);
    if (product) return secText(product.label);
    if (feature.id==='tti.1') return secText('ttiOne');
    if (feature.id==='tti.2') return secText('ttiTwo');
    return feature.name && feature.name!==feature.id && !/^(vault|tti)\./i.test(feature.name) ? feature.name : secText('feature');
}

const signedRecovery = s => s?.encrypted === true && s.recovery_confirmed === true;
function canDeliver(v, targets) {
    return api.isRoot() && v.lockKnown && (!maintenanceLocked || v.lockComplete) && targets.length>0 &&
        targets.every(h=>vaultGranted(h) && agentReady(v.hosts[h]) && signedRecovery(v.hosts[h]));
}

function drawVault(v) {
    if (!activeSecurity(v)) return;
    const targets=grantedHosts();
    const records=targets.map(h=>v.hosts[h]);
    const count=records.filter(s=>s?.encrypted).length;
    const checking=records.some(s=>s===undefined);
    const locked=v.lockKnown && maintenanceLocked && v.lockComplete && targets.length>0;
    const delivered=locked && records.every(s=>signedRecovery(s) && s.ssh_restricted===true);
    const partial=locked && targets.length===2 && !delivered && !securityOp && !checking && records.some(s=>s?.ssh_restricted);
    const pending=h=>deviceLicense?.features?.some(f=>f.id===vaultProducts[h].id && f.state==='pending_os_upgrade');
    if (deviceLicense) {
        const notices=targets.map(host=>{
            const state=v.hosts[host];
            if (state?.encrypted && !signedRecovery(state) && !securityOp && !v.uncertain.has(host)) return secText('notSigned',{host:hostLabel(host)});
            if (v.uncertain.has(host) && !signedRecovery(state)) return secText(state?.encrypted?'missingKey':'uncertain',{host:hostLabel(host)});
            if (state===undefined || agentReady(state)) return '';
            return state?.problem || secText(state?.ready?'noHardware':'missing',{host:hostLabel(host)});
        }).filter(Boolean);
        if (partial) {
            const complete=targets.find(h=>v.hosts[h]?.ssh_restricted);
            const other=targets.find(h=>h!==complete);
            notices.unshift(secText('deliveryProgress',{host:hostLabel(complete)})+' '+
                secText(v.hosts[other]?.ssh_restricted===false?'deliveryPending':'partial',{host:hostLabel(other)}));
        }
        const hosts=securityHosts.map(host=>{
            const s=v.hosts[host],enabled=vaultGranted(host),ready=enabled&&agentReady(s);
            const state=!enabled?(pending(host)?'upgrade':'notGranted'):
                s===undefined?'check':!ready?'na':s.encrypted?'encrypted':'plain';
            return {host,name:hostLabel(host),enabled,ready,state,permit:!enabled&&!pending(host),
                kind:!enabled||s===undefined?'':!ready?'warn':s.encrypted?'ok':'',
                ack:!!(s?.encrypted&&!signedRecovery(s)&&s.hardware_id&&api.isRoot()),
                encrypt:ready&&!s.encrypted&&api.isRoot(),uncertain:v.uncertain.has(host)};
        });
        Tianshan.protect({vault:{notices,hosts,busy:securityOp,delivered:!!count&&delivered,
            lock:!!count&&!delivered&&api.isRoot(),canDeliver:canDeliver(v,targets),
            encrypt:host=>vaultOperation(v,host),ack:host=>vaultOperation(v,host,v.hosts[host]?.hardware_id),
            deliver:()=>vaultOperation(v,null),license:showLicenseImportModal}});
    }else Tianshan.protect({vault:{hosts:[],notices:[]}});
}

async function probeVault(v) {
    if (!activeSecurity(v) || v.probing || securityOp || !deviceLicense) return;
    v.probing = true;
    try {
        for (const host of grantedHosts()) {
            if (!activeSecurity(v) || securityOp || !vaultGranted(host)) break;
            let s;
            try {
                s=await secRequest('vault/status?host='+host);
                if (['ready','tpm_or_hw_available','encrypted','ssh_restricted'].some(k=>typeof s[k]!=='boolean')) {
                    throw new Error('status');
                }
            } catch (error) {
                s={problem:securityFailure(error,'readAction','readFailed',host)};
            }
            if (!activeSecurity(v) || !vaultGranted(host)) continue;
            if (JSON.stringify(v.hosts[host]) !== JSON.stringify(s)) {
                v.hosts[host] = s;
                drawVault(v);
            }
        }
    } finally { v.probing = false; }
}

// A confirmed host write can outlive the status row. The next probe owns absent rows.
function updateVaultHost(v,host,change) {
    const row=v.hosts[host];
    if (row) Object.assign(row,change);
}

async function vaultOperation(v, host, backupId) {
    if (!activeSecurity(v) || !api.isRoot() || securityOp || v.switching || v.lockPending) return;
    const targets=grantedHosts();
    if (host ? !targets.includes(host) || (!backupId && v.uncertain.has(host)) : !canDeliver(v,targets)) return;
    const session=activationSession;
    const sameSession=()=>session===activationSession && api.isRoot();
    const {model_no,sn}=deviceLicense.identity;
    const leave=e=>{if(sameSession()){e.preventDefault();e.returnValue='';}};
    securityOp = true;
    let target=host, confirmed='';
    try {
        drawVault(v);drawSsh(v);drawHttps(v);
        while (v.probing) await new Promise(resolve=>setTimeout(resolve,50));
        if (!activeSecurity(v)) return;
        if (backupId) {
            await confirmSheet({title:secText('confirmBackup'),body:secText('backupReview',{host:hostLabel(host)}),
                slide:secText('backupSlide'),refreshOnFailure:true,submit:async()=>{
                    if(!sameSession()||!activeSecurity(v)||!vaultGranted(host))return false;
                    try {
                        const result=await secRequest('vault/ack?host='+host,backupId);
                        if(!sameSession()||!activeSecurity(v))return false;
                        if(result.recovery_confirmed!==true){showToast(secText('receiptRetry'),'error');return false;}
                        v.uncertain.delete(host);
                        updateVaultHost(v,host,{recovery_confirmed:true});
                        return true;
                    } catch(error){
                        if(sameSession()&&activeSecurity(v))showToast(securityFailure(error,'confirmBackupAction','receiptRetry',host),'error');
                        return false;
                    }
                }});
        } else if (host) {
            if (!vaultGranted(host) || !agentReady(v.hosts[host]) || v.hosts[host].encrypted) return;
            window.addEventListener('beforeunload',leave);
            const response = await secRequest('vault/enable?host='+host,'');
            if (!sameSession()) return;
            if (!response.recovery_key || typeof response.recovery_key !== 'string') throw new Error('missing');
            // Deliver before reading or redrawing any page-owned state.
            const signed=await recoveryDialog(host,response,{model_no,sn});
            if (sameSession() && activeSecurity(securityView)) updateVaultHost(securityView,host,{encrypted:true,recovery_confirmed:signed});
        } else {
            if (!canDeliver(v,targets)) return;
            await confirmSheet({title:secText('deliver'),width:500,
                body:secText('deliveryConfirm',{hosts:targets.map(hostLabel).join(' · ')}),
                slide:secText('deliverySlide'),tone:'danger',refreshOnFailure:true,background:true,
                submit:async()=>{
                    if(!sameSession()||!activeSecurity(v)||!canDeliver(v,targets)||targets.length!==grantedHosts().length)return false;
                    try {
                        for(target of targets){
                            if(!activeSecurity(v)||!sameSession()||!vaultGranted(target))return false;
                            if(maintenanceLocked&&v.hosts[target]?.ssh_restricted){confirmed=target;continue;}
                            const result=await secRequest('vault/lockdown?host='+target,'');
                            if(!sameSession())return false;
                            if(result.ssh_restricted!==true)throw new Error('lock');
                            confirmed=target;
                            updateVaultHost(v,target,{ssh_restricted:true});
                        }
                        return true;
                    }catch(error){
                        if(sameSession()&&activeSecurity(v)){
                            const completed=confirmed?secText('deliveryProgress',{host:hostLabel(confirmed)})+' ':'';
                            showToast(completed+securityFailure(error,'deliverAction','partial',target),'error');
                        }
                        return false;
                    }
                }});
        }
    } catch (error) {
        if (!activeSecurity(v)) return;
        if (backupId) return showToast(securityFailure(error,'confirmBackupAction','receiptRetry',host),'error');
        const uncertain=!error?.httpStatus || error.httpStatus>=500 || error.httpStatus===408 || error.httpStatus<400;
        if (host && uncertain && !['busy','unprovisioned','agent_unreachable','receipt_storage','not_ready'].includes(error?.rawMessage)) v.uncertain.add(host);
        const completed=confirmed ? secText('deliveryProgress',{host:hostLabel(confirmed)})+' ' : '';
        showToast(completed+securityFailure(error,host?'encryptAction':'deliverAction',host?'uncertain':'partial',target),'error');
    } finally {
        window.removeEventListener('beforeunload',leave);
        securityOp=false;
        const view=securityView;
        if (sameSession() && activeSecurity(view)) {
            await readLock(view);
            if (activeSecurity(view)) { drawVault(view);drawSsh(view);drawHttps(view);void probeVault(view); }
        }
    }
}

function recoveryDialog(host, response, identity) {
    let key=response.recovery_key;
    delete response.recovery_key;
    const label=hostLabel(host);
    const txt=id=>secText(id,{host:label});
    const name=secText('cardFile',{host:label.replaceAll(' ','-')});
    return new Promise(resolve=>{
        const dismiss=()=>finish(false);
        const finish=signed=>{
            if(!key)return;
            key='';
            window.removeEventListener('authChanged',dismiss);
            Tianshan.recovery();
            resolve(signed);
        };
        window.addEventListener('authChanged',dismiss);
        const copy=async()=>{
            if(!key)return;
            try {await copyTextToClipboard(key);if(key)showToast(txt('copied'),'success');}
            catch {if(key)showToast(txt('copyError'),'error');}
        };
        const download=()=>{
            if(!key)return;
            const text=[txt('cardTitle'),txt('cardHost')+' · '+label,
                identity.model_no && t('securityPage.dlFieldModel')+' · '+identity.model_no,
                identity.sn && t('securityPage.dlFieldSn')+' · '+identity.sn,
                txt('cardDate')+' · '+new Date().toISOString().slice(0,10),txt('cardKey'),key].filter(Boolean).join('\n');
            const a=document.createElement('a');a.download=name;
            a.href=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
            a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
        };
        const confirm=async()=>{
            try {
                const result=await secRequest('vault/ack?host='+host,'');
                if (result.recovery_confirmed!==true) return txt('receiptRetry');
            } catch (error) {
                return txt(error?.rawMessage==='receipt_mismatch'?'receiptMismatch':'receiptRetry');
            }
        };
        Tianshan.recovery({text:txt,read:()=>key,copy,download,confirm,finish});
    });
}

async function httpsGuide(v, resume) {
    const yes = await confirmSheet({width:480,title:secText('guide'),
        content:{kind:'certificate',note:secText('certGuide'),source:secText('source'),label:secText('self')},
        primary:secText('proceed'), secondary:secText('later')});
    if (yes && activeSecurity(v)) await changeTransport(v,'self',resume);
}

async function changeTransport(v, body, resume='') {
    if (!activeSecurity(v) || !api.isRoot() || v.switching || securityOp) return;
    v.switching=true;
    if (body instanceof Blob) {v.crt=v.key=null;drawHttps(v);}
    try {
        const {target_scheme,target_port}=await secRequest('security/https',body);
        if (!target_scheme || !target_port) return showToast(secText('switchManual'),'info');
        const url=new URL(location.href);
        url.protocol=target_scheme+':';
        url.port=String(target_port);
        const sameOrigin=url.origin===location.origin;
        if (!sameOrigin) {
            url.hash='/security?'+new URLSearchParams({reauth:'1',...(resume ? {resume} : {})});
            api.clearAuth();
        }
        setTimeout(()=>{
            if (!sameOrigin) return location.replace(url.href);
            history.replaceState(null,'','#/security');
            location.reload();
        },1200);
    } catch (error) {
        v.switching=false;
        const action=body==='off'?'turnOff':body==='self'?'turnOn':body==='renew'?'renewAction':'uploadAction';
        if (activeSecurity(v)) showToast(securityFailure(error,action,'tlsUnknown'),'error');
    }
}

function drawHttps(v) {
    if (!activeSecurity(v)) return;
    const enabled=location.protocol==='https:', custom=v.source==='custom';
    const apply=()=>{
        if(!enabled)return httpsGuide(v,'custom');
        const issue=!v.crt?.size?'certEmpty':!v.key?.size?'keyEmpty':
            v.crt.size>=8192?'certSize':v.key.size>=4096?'keySize':null;
        if(issue)return showToast(secText(issue),'error');
        return changeTransport(v,new Blob([v.crt,new Uint8Array([0]),v.key]));
    };
    Tianshan.protect({https:{enabled,custom,issue:v.tlsProblem,tls:v.tls,crt:v.crt?.name,key:v.key?.name,
        disabled:!api.isRoot()||securityOp||!!v.tls?.busy,
        retry:()=>readHttps(v),guide:()=>httpsGuide(v,'custom'),renew:()=>changeTransport(v,'renew'),
        source:id=>{v.source=id;v.crt=v.key=null;drawHttps(v);},
        choose:(id,file)=>{v[id]=file;drawHttps(v);},
        change:()=>enabled?changeTransport(v,'off'):custom?httpsGuide(v,'custom'):changeTransport(v,'self'),apply}});
}

function applyLock(v,state) {
    const complete=state.locked && state.complete===true;
    const issue=state.locked && !complete ? lockErrors[state.reason] || 'lockRetry' : null;
    const changed=!v.lockKnown || maintenanceLocked!==state.locked || v.lockComplete!==complete || v.lockIssue!==issue;
    v.lockComplete=complete;
    maintenanceLocked=state.locked;
    v.lockKnown=true;
    v.lockProblem=null;
    v.lockIssue=issue;
    if(changed){drawSsh(v);drawVault(v);}
}

async function setLock(v, password) {
    if (!api.isRoot() || !v.lockKnown || v.lockPending || securityOp || !activeSecurity(v)) return false;
    v.lockPending=true;
    v.readingLock=null;
    drawSsh(v);
    try {
        const state=await secRequest('security/lock',password===undefined?'lock':'unlock:'+password);
        if (!activeSecurity(v)) return false;
        if (state.locked!==(password===undefined)) throw new Error('state');
        applyLock(v,state);
        return true;
    } catch (error) {
        if (activeSecurity(v)) {
            showToast(securityFailure(error,password===undefined?'lockAction':'unlockAction','lockUnknown'),'error');
            v.lockPending=false;
            await readLock(v);
        }
        return false;
    } finally {v.lockPending=false;if(activeSecurity(v))drawSsh(v);}
}
function hostRows() {
    const saved=Object.values(window._sshHostsData||{});
    return securityHosts.map((host,i)=>{
        const ip=i===0?'10.10.99.98':'10.10.99.99';
        const configured=saved.some(h=>h.host===ip && h.auth_type!=='password' && (h.keyid || h.auth_type==='key'));
        const status=sshHostsLoadError?'unavailable':!window._sshHostsData?'check':configured?'configured':'notConfigured';
        return {name:hostLabel(host),status,ip};
    });
}

function canManageConnections(v) {
    return activeSecurity(v) && !maintenanceLocked && !v.lockPending && v.lockKnown;
}

function closeConnections(v) {
    Tianshan.setSheetOpen(v.trust.id,false);
    v.page.querySelector('#btn-keys-modal')?.focus();
}

function drawSsh(v) {
    if (!activeSecurity(v)) return;
    const locked=maintenanceLocked, blocked=!canManageConnections(v);
    const retry=v.lockProblem==='unavailable';
    const incomplete=v.lockKnown && v.lockIssue;
    const lockState=v.lockKnown ? incomplete?'lockIncomplete':locked?'locked':'unlocked' : v.lockProblem||'check';
    const detail=v.trust;
    const manage=()=>{
        if(!canManageConnections(v))return;
        Tianshan.setSheetOpen(detail.id,true);
        detail.querySelector('.sb').scrollTop=0;
        detail.querySelector('.sh button').focus();
    };
    Tianshan.protect({remote:{locked,blocked,retry,incomplete,lockState,known:v.lockKnown,hosts:hostRows(),
        root:api.isRoot(),busy:securityOp||!!v.lockPending,manage,refresh:()=>incomplete?setLock(v):readLock(v),
        toggle:()=>locked?Tianshan.protect({unlock:password=>setLock(v,password)}):setLock(v)}});
    if(blocked)Tianshan.setSheetOpen(detail.id,false);
}
async function readLock(v) {
    if (!activeSecurity(v) || v.lockPending || v.readingLock) return;
    const request=v.readingLock=secRequest('security/lock');
    try {
        const state=await request;
        if (!activeSecurity(v) || v.readingLock!==request) return;
        if (typeof state.locked!=='boolean') throw new Error('state');
        applyLock(v,state);
    } catch (error) {
        if (!activeSecurity(v) || v.readingLock!==request) return;
        v.lockKnown=false;
        v.lockProblem=securityReadProblem(error);
        drawSsh(v);
        drawVault(v);
    } finally {if(v.readingLock===request)v.readingLock=null;}
}
async function readHttps(v,resume) {
    if (!activeSecurity(v) || v.readingHttps) return;
    v.readingHttps=true;
    try {
        const status=await secRequest('security/https');
        if (!activeSecurity(v)) return;
        if (typeof status.enabled!=='boolean' || !['self','custom'].includes(status.source)) throw new Error('state');
        v.tls=status;
        v.tlsProblem=null;
        v.source=resume==='custom'?'custom':status.source;
    } catch (error) {
        v.tlsProblem=securityReadProblem(error);
    } finally {
        v.readingHttps=false;
        drawHttps(v);
    }
}
async function startSecurity(v, licenseReady) {
    const resume=new URLSearchParams(location.hash.split('?')[1]||'').get('resume');
    drawSsh(v);drawHttps(v);drawVault(v);
    const httpsReady=readHttps(v,resume);
    await readLock(v);
    if (!activeSecurity(v)) return;
    if (v.lockKnown && typeof subscriptionManager!=='undefined' && subscriptionManager && router.navigation) {
        const manager=subscriptionManager;
        const sync=()=>{if(activeSecurity(v) && !v.lockPending) void readLock(v);};
        manager.subscribe('security.lock',sync);
        router.navigation.onDispose(()=>manager.unsubscribe('security.lock',sync));
    }
    await Promise.all([httpsReady,licenseReady]);
    await probeVault(v);
    if (!activeSecurity(v)) return;
    v.started=true;
    if (resume && location.protocol==='https:') {
        history.replaceState(null,'','#/security');
        if (resume==='custom') document.getElementById('btn-up-crt')?.focus();
    }
    const poll=async()=>{
        if (!activeSecurity(v)) return;
        if (!document.hidden && !securityOp && !v.switching && !v.lockPending) {
            if (v.lockKnown || v.lockProblem==='unavailable') await readLock(v);
            if (v.tls?.busy) await readHttps(v);
            await probeVault(v);
        }
        if (activeSecurity(v)) setTimeout(poll,10000);
    };
    setTimeout(poll,10000);
}

async function loadSecurityPage() {
    const pageCurrent = capturePageValidity();
    clearInterval(refreshInterval);

    // 取消系统页面的订阅

    const content = document.getElementById('page-content');
    Tianshan.trust(null);
    Tianshan.protect(null);
    Tianshan.licenseState(null);
    Tianshan.renderSecurity({
        actions: {
            closeConnections:()=>closeConnections(v),
            showGenerateKeyModal: event => { showGenerateKeyModal() },
            hideLicenseImportModal: event => { if(event.target===event.currentTarget)hideLicenseImportModal() },
            preventDefault: event => { event.preventDefault() },
            handleLicenseFileDrop: event => { handleLicenseFileDrop(event) }
        },
        data: {
            root: api.isRoot(),
            secText4: secText('details'),
            secText9: secText('keyTitle'),
            secText10: secText('keyInfo'),
            secText13: secText('connection'),
            secText14: secText('signIn'),
            secText18: secText('connection'),
            secText19: secText('fingerprint'),
        }
    });
    const v=securityView={trust:document.getElementById('sec-ssh-trust'),page:content.querySelector('.page-security'),token:api.token,hosts:{},source:'self',lockKnown:false,uncertain:new Set()};
    window._knownHostsList=[];window._sshHostsData=null;sshHostsLoadError=null;
    const licenseReady=loadDeviceLicense();
    void startSecurity(v, licenseReady);
    if ((window.location.hash || '').includes('focus=license')) {
        const card = document.getElementById('sec-device-license');
        if (card) {
            card.classList.add('is-focused');
            card.scrollIntoView({ behavior: 'smooth', block: 'start' });
            setTimeout(() => card.classList.remove('is-focused'), 1400);
        }
    }

    await Promise.all([licenseReady,refreshSecurityPage()]);
    if (!pageCurrent()) return;
    drawSsh(v);
}

/* ===== 设备身份与功能授权 ===== */
let deviceLicense = null;
const dlText = (zh, en) => i18n.getLanguage().startsWith('zh') ? zh : en;

class LicenseNotice extends Error {}
async function licenseRequest(action, file) {
    const op = 'license.' + action;
    const [task,fallback]={
        status:['licenseView','licenseRead'],preview:['licenseReview','licensePreview'],import:['licenseSave','licenseImport']
    }[action];
    let data;
    try {
        const reply = file === undefined ? await api.call(op, null, 'GET') : await api.call(op, {file}, 'POST');
        data=requireApiSuccess(reply,op).data;
    } catch (error) {
        throw new LicenseNotice(securityFailure(error,task,fallback));
    }
    if (typeof data?.result==='string' && data.result.startsWith('TS_LIC_OK')) {
        if (action==='preview' && (!data.payload || !data.changes)) throw new LicenseNotice(secText(fallback));
        return data;
    }
    const errors = {
        TS_LIC_ERR_FORMAT:'licenseFormat',
        TS_LIC_ERR_SIGNATURE:'licenseSignature',
        TS_LIC_ERR_DEVICE_MISMATCH:'licenseMismatch',
        TS_LIC_ERR_ALREADY_REGISTERED:'licenseRegistered',
        TS_LIC_ERR_STALE_REVISION:'licenseStale',
        TS_LIC_ERR_STORAGE:action==='import'?'licenseStore':'licenseRead'
    };
    throw new LicenseNotice(secText(errors[data?.result] || fallback));
}

async function loadDeviceLicense() {
    const body = document.getElementById('dl-card-body');
    const pill = document.getElementById('dl-summary-pill');
    const v=securityView;
    const unconfirmed = !activationSession && await validateStoredSession() === 'unavailable';
    if (!api.isLoggedIn() || !api.isAdmin() || (!activationSession && !unconfirmed)) {
        v.page.querySelector('#sec-device-license').hidden = true;
        v.page.querySelector('#sec-vault').hidden = true;
        return;
    }
    if (!activeSecurity(v)) return;
    Tianshan.trust({license:undefined,licenseError:undefined});
    deviceLicense = null;
    drawVault(v);
    try {
        if (unconfirmed) throw new LicenseNotice(secText('sessionRetry'));
        const data = await readLicenseStatus();
        if (!data || body !== document.getElementById('dl-card-body')) return;
        deviceLicense = data;
        Tianshan.trust({license:data,licenseError:undefined});
        if (securityView && activeSecurity(securityView)) {
            drawVault(securityView);
            if (securityView.started) void probeVault(securityView);
        }
    } catch (e) {
        if (body !== document.getElementById('dl-card-body') || !activeSecurity(v)) return;
        deviceLicense=null;
        Tianshan.trust({license:undefined,licenseError:e instanceof LicenseNotice?e.message:secText('licenseRead')});
        drawVault(v);
    }
}

// A selected file and manually pasted text are alternate inputs. Only show the filename and the review.
const licenseFileContents = new WeakMap();
let _dlInputDebounce = null;
let _dlInputSeq = 0;

function buildDeviceInfoClipboardText() {
    const st = deviceLicense;
    const lines = [
        'TianshanOS Device Info',
        `Device Binding: ${st.device_binding}`,
        `TianshanOS: ${st.os_version}`
    ];
    if (st.identity && st.identity.status === 'registered') {
        lines.push('Identity: Registered');
        lines.push(`Model No.: ${st.identity.model_no}`);
        lines.push(`SN: ${st.identity.sn}`);
        lines.push(`Identity Revision: ${st.identity.revision || 1}`);
        if (st.identity.manufactured_on) lines.push(`Manufactured On: ${st.identity.manufactured_on}`);
    } else {
        lines.push('Identity: Unregistered');
    }
    return lines.join('\n');
}

async function copyDeviceBindingOnly() {
    try {
        await copyTextToClipboard(deviceLicense.device_binding);
        showToast(t('securityPage.dlCopiedBinding'), 'success');
    } catch (e) { reportCopyFailure(e); }
}

async function copyDeviceIdentityBlock() {
    try {
        await copyTextToClipboard(buildDeviceInfoClipboardText());
        showToast(t('securityPage.dlCopiedDeviceInfo'), 'success');
    } catch (e) { reportCopyFailure(e); }
}

function showLicenseImportModal() {
    const modal = document.getElementById('license-import-modal');
    if (!modal || document.getElementById('lic-import-content').readOnly) return;
    Tianshan.setSheetOpen(modal.id,true);
    const fileEl = document.getElementById('lic-import-file');
    const contentEl = document.getElementById('lic-import-content');
    const statusEl = document.getElementById('lic-import-file-status');
    const resEl = document.getElementById('lic-import-result');
    const prevEl = document.getElementById('lic-import-preview');
    const confirmBtn = document.getElementById('lic-confirm-btn');
    if (fileEl) fileEl.value = '';
    if (contentEl) { contentEl.value = ''; licenseFileContents.delete(contentEl); }
    if (statusEl) statusEl.textContent = t('common.noFileSelected');
    if (resEl) { resEl.classList.add('hidden'); resEl.textContent = ''; }
    Tianshan.licenseState(null);
    if (confirmBtn) Tianshan.licenseState({ready:false});
}

function hideLicenseImportModal() {
    const input=document.getElementById('lic-import-content');
    if (input?.readOnly) return;
    if (input) { input.value=''; licenseFileContents.delete(input); }
    ++_dlInputSeq;
    clearTimeout(_dlInputDebounce);
    const modal = document.getElementById('license-import-modal');
    if (modal) Tianshan.setSheetOpen(modal.id,false);
}

function onLicenseInputChanged(fromFile = false) {
    ++_dlInputSeq;
    const confirmBtn = document.getElementById('lic-confirm-btn');
    const resEl = document.getElementById('lic-import-result');
    const prevEl = document.getElementById('lic-import-preview');
    if (confirmBtn) Tianshan.licenseState({ready:false});
    clearTimeout(_dlInputDebounce);
    prevEl.classList.add('hidden');
    resEl.classList.add('hidden');
    const input = document.getElementById('lic-import-content');
    if (!fromFile) {
        licenseFileContents.delete(input);
        document.getElementById('lic-import-file').value='';
        document.getElementById('lic-import-file-status').textContent=t('common.noFileSelected');
    }
    const raw = licenseFileContents.get(input) ?? input.value;
    if (new TextEncoder().encode(raw).length > 8192) {
        showLicenseError(secText('licenseSize'));
    } else if (raw.trim()) _dlInputDebounce = setTimeout(previewDeviceLicense, 220);
}

function handleLicenseFileSelect(event) {
    const file = event?.target?.files?.[0];
    if (!file) return;
    readLicenseFileToModal(file);
}

function handleLicenseFileDrop(event) {
    event.preventDefault();
    const file = event?.dataTransfer?.files?.[0];
    if (file) readLicenseFileToModal(file);
}

async function readLicenseFileToModal(file) {
    const content = document.getElementById('lic-import-content');
    if (content.readOnly) return;
    const statusEl = document.getElementById('lic-import-file-status');
    if (statusEl) statusEl.textContent = `${file.name} (${Math.max(1, Math.round(file.size / 1024 * 10) / 10)} KB)`;
    content.value = '';
    licenseFileContents.delete(content);
    onLicenseInputChanged(true);
    const seq = _dlInputSeq;
    if (file.size > 8192) {
        showLicenseError(secText('licenseSize'));
        return;
    }
    try {
        const text = await file.text();
        if (!content.isConnected || seq !== _dlInputSeq) return;
        if (!text.trim()) return showLicenseError(secText('licenseFileEmpty'));
        licenseFileContents.set(content,text);
        onLicenseInputChanged(true);
    } catch (e) {
        if (content.isConnected && seq === _dlInputSeq) showLicenseError(secText('licenseFileRead'));
    }
}

function showLicenseError(message) {
    const result = document.getElementById('lic-import-result');
    if (!result) return;
    result.className = 'result-box error';
    result.textContent = message;
}

async function previewDeviceLicense() {
    const seq = _dlInputSeq;
    const input = document.getElementById('lic-import-content');
    const raw = licenseFileContents.get(input) ?? input.value;
    const resEl = document.getElementById('lic-import-result');
    const prevEl = document.getElementById('lic-import-preview');
    const confirmBtn = document.getElementById('lic-confirm-btn');
    if (!resEl || !prevEl || !confirmBtn) return;
    resEl.classList.add('hidden');
    prevEl.classList.add('hidden');
    Tianshan.licenseState({ready:false});

    try {
        const env = await licenseRequest('preview', raw);
        if (!input.isConnected || seq !== _dlInputSeq) return;
        Tianshan.licenseState({preview:env,ready:true});
        prevEl.classList.remove('hidden');
    } catch (e) {
        if (input.isConnected && seq === _dlInputSeq) showLicenseError(e instanceof LicenseNotice ? e.message : secText('licensePreview'));
    }
}

async function confirmDeviceLicense() {
    const button = document.getElementById('lic-confirm-btn');
    if (button.disabled) return;
    const session = activationSession;
    Tianshan.licenseState({ready:false});
    const input = document.getElementById('lic-import-content');
    const file = document.getElementById('lic-import-file');
    input.readOnly = file.disabled = true;
    try {
        const { result } = await licenseRequest('import', licenseFileContents.get(input) ?? input.value);
        const message = result === 'TS_LIC_OK_ALREADY_OWNED' ? t('securityPage.dlNoChanges')
            : result === 'TS_LIC_OK_PENDING_UPGRADE' ? t('securityPage.dlSavedNeedsUpgrade')
            : t('securityPage.dlImported');
        showToast(message, 'success');
    } catch (e) {
        Tianshan.licenseState({ready:true});
        if (input.isConnected) showLicenseError(e instanceof LicenseNotice ? e.message : secText('licenseImport'));
        return;
    } finally {
        input.readOnly = file.disabled = false;
    }
    if (!session || session !== activationSession) return;
    if (!input.isConnected) return refreshActivationBanner();
    hideLicenseImportModal();
    await loadDeviceLicense();
}

let securityKeysLoadVersion = 0;
async function refreshSecurityPage({keysOnly = false} = {}) {
    const pageCurrent = capturePageValidity();
    const keysVersion = ++securityKeysLoadVersion;
    let keysLoaded = false;
    // 密钥列表
    const tbody = document.getElementById('keys-table-body');
    let rows=[];

    // 1. 加载 SSH 密钥
    try {
        const keys = requireApiSuccess(await api.keyList(), 'key.list');
        if (!Array.isArray(keys.data?.keys)) throw new Error(t('promptRepair.invalidResponse'));
        keysLoaded = true;
        if (!pageCurrent()) return;
        if (tbody && keysVersion === securityKeysLoadVersion) {
            tbody.keyLabels = new Map(keys.data.keys.map(key => [key.id, key.alias || (key.hidden ? t('securityPage.keyHiddenMask') : key.id)]));
        }
        rows=keys.data.keys;
    } catch (e) {
        if (!pageCurrent()) return;
        console.error('加载 SSH 密钥失败:', e);
    }

    // A failed or superseded SSH load must not erase the existing key table.
    const keysCurrent = pageCurrent() && keysVersion === securityKeysLoadVersion;
    if (keysLoaded && keysCurrent && tbody) {
        Tianshan.trust({keys:rows});
    }
    const keyResult = {keysLoaded, keysCurrent};
    if (keysOnly) return keyResult;

    // SSH 已部署主机列表（加载数据并渲染到 DOM）
    await refreshSshHostsList();
    if (!pageCurrent()) return;

    // 已知主机指纹列表
    await refreshKnownHostsList();
    if (!pageCurrent()) return;

    return keyResult;
}

/**
 * 刷新安全页面的已部署主机列表
 */
/**
 * 仅加载 SSH hosts 数据到 window._sshHostsData（不渲染 DOM）
 */
let sshHostsLoadVersion = 0;

async function loadSshHostsData() {
    const version = ++sshHostsLoadVersion;
    const pageCurrent = configurationRead('hosts');
    try {
        const result = requireApiSuccess(await api.call('ssh.hosts.list', {}, 'GET'), 'ssh.hosts.list');
        if (!pageCurrent()) return false;
        if (version !== sshHostsLoadVersion) return null; // Superseded, leave the newer list alone.
        const hosts = result.data?.hosts;
        if (!Array.isArray(hosts)) throw new ApiOperationError({}, 'ssh.hosts.list', {kind: 'format'});
        recordConfigurationList('hosts', result.data, hosts);
        const data = {};
        hosts.forEach(h => { data[h.id] = h; });
        window._sshHostsData = data;
        sshHostsLoadError = null;
        syncHostSummary();
        console.log('loadSshHostsData: loaded', Object.keys(window._sshHostsData).length, 'hosts');
        return true;
    } catch (e) {
        if (!pageCurrent()) return false;
        if (version !== sshHostsLoadVersion) return null;
        console.error('loadSshHostsData error:', e);
        sshHostsLoadError = e;
        syncHostSummary();
        return false;
    }
}

let sshHostsLoadError = null;
async function refreshSshHostsList() {
    const pageCurrent = capturePageValidity();
    // 首先加载 SSH hosts 数据（无需 DOM）
    const loaded = await loadSshHostsData();
    if (!pageCurrent() || loaded === null) return false;

    const tbody = document.getElementById('ssh-hosts-table-body');
    if (!tbody) return loaded;  // DOM 渲染部分可选

    try {
        if (!loaded) throw sshHostsLoadError || new ApiOperationError({}, 'ssh.hosts.list', {kind: 'network'});
        const hosts = Object.values(window._sshHostsData || {});
        window._sshHostsList = hosts;

        Tianshan.trust({hosts,hostError:undefined});
        return true;
    } catch (e) {
        if (!pageCurrent()) return;
        console.error('Refresh SSH hosts error:', e);
        Tianshan.trust({hosts:[],hostError:describeFailure({op:'host.list',error:e,endpoint:'ssh.hosts.list',write:false})});
        return false;
    }
}

function setMaintenanceLockedState(next){ maintenanceLocked=next; return next; }

function setDeviceLicenseState(next){ deviceLicense=next; return next; }

export {
    LicenseNotice, _dlInputDebounce, _dlInputSeq, activeSecurity, agentReady, applyLock,
    buildDeviceInfoClipboardText, canDeliver, canManageConnections, changeTransport, clearPassword,
    closeConnections, confirmDeviceLicense, copyDeviceBindingOnly, copyDeviceIdentityBlock,
    deviceLicense, dlText, drawHttps, drawSsh, drawVault, grantedHosts, handleLicenseFileDrop,
    handleLicenseFileSelect, hideLicenseImportModal, hostLabel, hostRows, httpsGuide,
    licenseFeatureLabel, licenseFileContents, licenseRequest, loadDeviceLicense, loadSecurityPage,
    loadSshHostsData, lockErrors, maintenanceLocked, onLicenseInputChanged, previewDeviceLicense,
    probeVault, readHttps, readLicenseFileToModal, readLock, recoveryDialog, refreshSecurityPage,
    refreshSshHostsList, resetAdminPasswordToDefault, secDot, secRequest, secText, securityFailure,
    securityHosts, securityKeysLoadVersion, securityOp, securityReadProblem, securityView,
    setDeviceLicenseState, setLock, setMaintenanceLockedState, showLicenseError, showLicenseImportModal,
    signedRecovery, sshHostsLoadError, sshHostsLoadVersion, startSecurity, submitAdminPasswordSet,
    submitRootPasswordSet, syncHostSummary, updateVaultHost, vaultGranted, vaultOperation, vaultProducts
}
