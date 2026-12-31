import { setFieldText } from "../../fieldText"
import { capturePageValidity } from "../config/store.js"
import { failureText, reportFailure, showToast } from "../shared/feedback.js"

// =========================================================================
//                         网络页面
// =========================================================================

const NETWORK_LPMU_ACCESS_POLL_MS = 1500;
let networkLpmuAccessPollTimer = null;
let networkLpmuAccessRequesting = null;
let networkLpmuAccessSubmitting = null;
let networkLpmuAccessUncertain = false;
let networkLpmuAccessLastInfo = { stage: 'idle', running: false };
let networkRead = 0;
let natReadRevision = 0;
let natOperation = null;
let wifiAccess = {mode:null};
let wifiWrites = {};

window.addEventListener('authChanged', () => {
    stopNetworkLpmuAccessPolling();
    networkLpmuAccessSubmitting = null;
    networkLpmuAccessUncertain = false;
    networkLpmuAccessLastInfo = { stage: 'idle', running: false };
    ++networkRead;
    ++natReadRevision;
    natOperation = null;
    disposeNetworkPage();
    Tianshan.publishNetwork(null);
});

async function loadNetworkPage() {
    const pageCurrent = capturePageValidity();
    router.navigation?.onDispose(stopNetworkLpmuAccessPolling);

    Tianshan.accessState(null);
    // The local "check" stage has no device run until the start is acknowledged.
    const {running, runId} = networkLpmuAccessLastInfo;
    if (!networkLpmuAccessUncertain && running && (networkLpmuAccessSubmitting || (Number.isInteger(runId) && runId > 0))) {
        Tianshan.accessState({info:networkLpmuAccessLastInfo});
    }
    Tianshan.publishNetwork(null);
    Tianshan.renderNetwork({
        actions: {
            setWifiMode,
            showWifiScan: () => void showWifiScan(),
            disconnectWifi,
            showApConfig,
            showApStations: () => void showApStations(),
            setHostname,
            showDhcpClients: () => void showDhcpClients(),
            setNatEnabled: next => commitNat(current => setNatEnabled(next, current)),
            saveNatConfig: () => void commitNat(saveNatConfig)
        },
    });
    router.navigation?.onDispose(disposeNetworkPage);

    const network = refreshNetworkPage();
    await refreshNetworkLpmuAccessStatus(false);
    if (pageCurrent() && !networkLpmuAccessUncertain && networkLpmuAccessLastInfo.running) {
        startNetworkLpmuAccessPolling();
    }
    await network;
}

function isWifiMode(mode) {
    return ['off', 'sta', 'ap', 'apsta'].includes(mode);
}

// The HTTP layer can reject a request before the device returns a business code.
function wifiRejection({httpStatus, code}) {
    if (httpStatus === 401 || code === 11 || code === 'AUTH') return 'auth_required';
    if (httpStatus === 403 || code === 3 || code === 'NO_PERMISSION') return 'no_permission';
    if (httpStatus >= 400 && httpStatus < 500 && httpStatus !== 408) return 'invalid_request';
}

function renderNetworkStatus(data) {
    const setLink = (summary, detail, active, text) => {
        for (const id of [summary, detail]) {
            const el = document.getElementById(id);
            el.className = active ? 'state ok' : 'state';
            el.textContent = text;
        }
    };
    const connText = (ok) => t(ok ? 'status.connected' : 'status.disconnected');

    // 主机名
    document.getElementById('net-hostname').textContent = data.hostname || '-';

    // 以太网
    const eth = data.ethernet || {};
    const ethConnected = eth.status === 'connected' || eth.link_up;
    setLink('eth-quick-status', 'net-eth-link', ethConnected, connText(ethConnected));
    document.getElementById('eth-quick-ip').textContent = eth.ip || '-';
    document.getElementById('net-eth-ip').textContent = eth.ip || '-';
    document.getElementById('net-eth-netmask').textContent = eth.netmask || '-';
    document.getElementById('net-eth-gw').textContent = eth.gateway || '-';
    document.getElementById('net-eth-dns').textContent = eth.dns1 || '-';
    document.getElementById('net-eth-mac').textContent = eth.mac || '-';

    // WiFi STA
    const wifiSta = data.wifi_sta || {};
    const staConnected = wifiSta.connected || wifiSta.status === 'connected';
    setLink('wifi-quick-status', 'net-wifi-sta-status', staConnected, connText(staConnected));
    document.getElementById('wifi-quick-ip').textContent = wifiSta.ip || '';
    document.getElementById('net-wifi-sta-ssid').textContent = wifiSta.ssid || '-';
    document.getElementById('net-wifi-sta-ip').textContent = wifiSta.ip || '-';

    // WiFi AP
    const wifiAp = data.wifi_ap || {};
    const apActive = wifiAp.status === 'connected' || wifiAp.active;
    const apClients = wifiAp.sta_count || 0;
    const apText = t(apActive ? 'status.running' : 'status.notEnabled');
    setLink('ap-quick-status', 'net-wifi-ap-status', apActive, apText);
    document.getElementById('ap-quick-clients').textContent = apActive ? t('networkPage.devicesCount', { count: apClients }) : '';
    document.getElementById('net-wifi-ap-ssid').textContent = wifiAp.ssid || '-';
    document.getElementById('net-wifi-ap-ip').textContent = wifiAp.ip || '-';
    document.getElementById('net-wifi-ap-sta-count').textContent = apClients;
    return {staConnected, rssi: staConnected && wifiSta.rssi || undefined};
}

async function refreshNetworkPage() {
    const page = capturePageValidity(), read = ++networkRead;
    const pageCurrent = () => page() && read === networkRead;
    let data, canReadMode = true;
    try {
        data = requireApiSuccess(await api.networkStatus(), 'network.status').data;
    } catch (error) {
        // A device-side failure can be specific to network.status. Don't retry a lost connection.
        canReadMode = error.httpStatus === 200 && error.code && !wifiRejection(error) &&
            ![5, 10, 'TIMEOUT', 'CONNECTION'].includes(error.code);
    }
    if (!pageCurrent()) return;
    const wifi = data ? renderNetworkStatus(data) : {};
    if (isWifiMode(data?.wifi_mode)) {
        wifi.mode = data.wifi_mode;
    } else if (canReadMode) {
        try {
            const result = requireApiSuccess(await api.wifiMode(), 'wifiMode');
            if (isWifiMode(result.data?.mode)) wifi.mode = result.data.mode;
        } catch (error) {
            if (pageCurrent()) console.log('WiFi mode error:', error);
        }
        if (!pageCurrent()) return;
    }
    if (wifi.mode || wifiWrites.mode?.checking) acceptWifiMode(wifi.mode ?? null, read, wifi);
    else if (data) Tianshan.publishNetwork(wifi);

    // DHCP 状态
    try {
        const dhcp = await api.dhcpStatus();
        if (!pageCurrent()) return;
        if (dhcp.data) {
            Tianshan.publishNetwork({dhcp:dhcp.data});
        }
    } catch (e) {
        if (!pageCurrent()) return; console.log('DHCP error:', e); }

    // A returning page must read the state after the previous write settles.
    if (natOperation) await natOperation.done;
    if (pageCurrent()) await refreshNatStatus(pageCurrent);
}

async function refreshNatStatus(pageCurrent) {
    const revision = ++natReadRevision;
    try {
        const {data} = requireApiSuccess(await api.natStatus(), 'natStatus');
        if (!pageCurrent() || revision !== natReadRevision || typeof data?.enabled !== 'boolean') return;
        Tianshan.publishNetwork({enabled: data.enabled, wifi: !!data.wifi_connected, ethernet: !!data.eth_up});
    } catch (error) {
        if (pageCurrent()) console.log('NAT error:', error);
    }
}

async function startNetworkLpmuAccess() {
    if (networkLpmuAccessSubmitting) return;
    if (networkLpmuAccessUncertain) {
        const pageCurrent = capturePageValidity();
        await refreshNetworkLpmuAccessStatus();
        if (!pageCurrent()) return;
        if (!networkLpmuAccessUncertain && networkLpmuAccessLastInfo.running) startNetworkLpmuAccessPolling();
        return;
    }
    if (networkLpmuAccessLastInfo?.running || document.getElementById('network-lpmu-password-modal')) return;
    Tianshan.accessState({dialog:'password',open:true});
}

function closeNetworkLpmuPasswordModal() {
    const input = document.getElementById('network-lpmu-sudo-password');
    if (input) input.value = '';
    Tianshan.accessState({open:false});
}

function showNetworkLpmuAccessResult(info) {
    Tianshan.accessState({dialog:info,open:true});
}

async function readAccessLog(runId,offset) {
    return requireApiSuccess(await api.lpmuAccessLog(runId,offset),'network.lpmu_access.log').data;
}

async function submitNetworkLpmuAccess() {
    if (networkLpmuAccessLastInfo?.running || networkLpmuAccessSubmitting || networkLpmuAccessUncertain) return;
    const pageCurrent = capturePageValidity();
    const input = document.getElementById('network-lpmu-sudo-password');
    if (!input) return;
    let password = input.value;
    if (!password || /[\r\n]/.test(password)) {
        fieldError(input, t('networkPage.lpmuAccessPasswordRequired'));
        return;
    }
    closeNetworkLpmuPasswordModal();
    stopNetworkLpmuAccessPolling();
    const submission = {};
    networkLpmuAccessSubmitting = submission;
    renderNetworkLpmuAccessStatus({ stage: 'check', status: 'running', running: true });

    try {
        const request = api.lpmuAccessStart(password);
        password = '';
        const result = requireApiSuccess(await request, 'network.lpmu_access.start');
        if (!pageCurrent() || networkLpmuAccessSubmitting !== submission) return;
        networkLpmuAccessSubmitting = null;

        let data = networkAccessData(result.data);
        if (!data.stage && !data.status && data.running !== false) {
            data = { ...data, stage: 'check', running: true };
        }

        renderNetworkLpmuAccessStatus(data);
        startNetworkLpmuAccessPolling();
        await refreshNetworkLpmuAccessStatus();
    } catch (e) {
        if (!pageCurrent() || networkLpmuAccessSubmitting !== submission) return;
        networkLpmuAccessSubmitting = null;
        stopNetworkLpmuAccessPolling();
        const spec = { op: 'network.lpmuaccess', error: e, endpoint: 'lpmu.access.start', write: true };
        if (typeof e.code === 'number' && e.code !== 0 && !e.uncertain) {
            reportFailure(spec);
            // A rejected start can mean another task is already active. Read
            // its state rather than inventing a failed remote execution.
            await refreshNetworkLpmuAccessStatus(false);
            if (!pageCurrent()) return;
            if (!networkLpmuAccessUncertain && networkLpmuAccessLastInfo.running) startNetworkLpmuAccessPolling();
        } else {
            showNetworkLpmuAccessStatusUnknown(failureText(spec));
        }
    } finally {
        password = '';
        if (networkLpmuAccessSubmitting === submission) networkLpmuAccessSubmitting = null;
    }
}

function startNetworkLpmuAccessPolling() {
    stopNetworkLpmuAccessPolling();
    networkLpmuAccessPollTimer = setInterval(refreshNetworkLpmuAccessStatus, NETWORK_LPMU_ACCESS_POLL_MS);
}

function stopNetworkLpmuAccessPolling() {
    networkLpmuAccessRequesting = null;
    if (networkLpmuAccessPollTimer) {
        clearInterval(networkLpmuAccessPollTimer);
        networkLpmuAccessPollTimer = null;
    }
}

async function refreshNetworkLpmuAccessStatus(notifyResult = true) {
    // Until start settles, a returning page could still read the previous run.
    if (networkLpmuAccessSubmitting || networkLpmuAccessRequesting) return;
    const pageCurrent = capturePageValidity();
    if (!document.getElementById('network-lpmu-access-btn')) {
        stopNetworkLpmuAccessPolling();
        return;
    }

    const wasRunning = !!networkLpmuAccessLastInfo?.running;
    const request = { runId: networkLpmuAccessLastInfo.runId };
    networkLpmuAccessRequesting = request;
    const requestCurrent = () => pageCurrent() && networkLpmuAccessRequesting === request &&
        networkLpmuAccessLastInfo.runId === request.runId;

    try {
        const result = await api.lpmuAccessStatus();
        if (!requestCurrent()) return;
        if (!result || result.code !== 0) {
            throw new ApiOperationError(result || {}, 'lpmu.access.status');
        }

        const info = renderNetworkLpmuAccessStatus(result.data);
        if (!info.running) {
            stopNetworkLpmuAccessPolling();
            if (notifyResult && wasRunning && request.runId === info.runId && (info.success || info.failed)) {
                showNetworkLpmuAccessResult(info);
            }
        }
    } catch (e) {
        if (!requestCurrent()) return;
        stopNetworkLpmuAccessPolling();
        const msg = failureText({ op: 'network.lpmuaccessstatus', error: e, endpoint: 'lpmu.access.status', write: false });
        showNetworkLpmuAccessStatusUnknown(msg);
    } finally {
        if (networkLpmuAccessRequesting === request) networkLpmuAccessRequesting = null;
    }
}

function showNetworkLpmuAccessStatusUnknown(message) {
    networkLpmuAccessUncertain = true;
    Tianshan.accessState({uncertain:message,info:undefined});
}

function renderNetworkLpmuAccessStatus(statusData) {
    const info = normalizeNetworkLpmuAccessStatus(statusData);
    networkLpmuAccessLastInfo = info;
    networkLpmuAccessUncertain = false;
    Tianshan.accessState({info,uncertain:undefined});
    return info;
}

function networkAccessData(value) {
    if (!value) return {};
    return typeof value === 'object' ? value : { summary: value };
}

function normalizeNetworkLpmuAccessStatus(statusData) {
    const data = networkAccessData(statusData);

    const raw = String(data.stage || data.step || data.status || data.state || '').toLowerCase();
    let stage = normalizeNetworkLpmuAccessStage(raw, data);
    let running = data.running === true || data.busy === true;

    if (!running && ['check', 'upload', 'unpack', 'execute'].includes(stage)) {
        running = data.running !== false && data.done !== true;
    }
    const failed = !running && (stage === 'failed' || !!data.error || !!data.last_error);
    const success = !running && stage === 'success' && !failed;
    const finishing = running && (stage === 'success' || stage === 'failed');
    if (finishing) stage = 'execute';

    const errorText = data.error || data.last_error || data.stderr;
    const outputText = data.summary || data.output_tail || data.output || data.stdout || data.message || '';
    const reason = networkAccessReason(data, String(errorText || '').trim());
    const unconfirmed = failed && reason === 'access_unconfirmed';
    const scriptError = reason === 'access_script_failed' ? extractNetworkLpmuAccessScriptError(outputText) : '';
    const summary = success ? t('networkPage.lpmuAccessResultDescription') :
        unconfirmed ? t('networkPage.lpmuAccessUnconfirmed') : failed ?
        scriptError || describeFailure({op: 'network.lpmuresult',
            result: {code: 7, error: String(errorText || ''), data: {reason}}, write: false}).message : '';

    return { stage, phase: finishing ? stage : (raw || stage), running, success, failed, summary,
        failureStage: failed && typeof data.failure_stage === 'string' ? data.failure_stage : '',
        technicalError: failed ? String(errorText || '') : '', outputTail: failed ? String(outputText || '') : '', runId: data.run_id };
}

function extractNetworkLpmuAccessScriptError(value) {
    const lines = String(value || '').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').split(/\r?\n/);
    // Only the latest explicit failure marker can explain this execution.
    // An unfamiliar final error must not revive an earlier known diagnosis.
    for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i].trim();
        const match = line.match(/^✗\s*错误[：:]\s*(.+)$/);
        if (match) return match[1] === '没有找到可用的互联网连接' ? t('networkPage.lpmuAccessNoInternet') : '';
        if (/^sudo:/.test(line)) return /^sudo: \d+ incorrect password attempts?$/.test(line) ?
            t('networkPage.lpmuAccessPasswordIncorrect') : '';
    }
    return '';
}

function normalizeNetworkLpmuAccessStage(raw, data = {}) {
    if (!raw) return data.running ? 'check' : 'idle';
    // Exact values: "uploading" also contains "load", so substring ordering is unsafe.
    const stages = {
        idle: 'idle', queued: 'check', finding_host: 'check', loading_key: 'check',
        connecting: 'check', verifying_host: 'check', checking_remote: 'check',
        uploading: 'upload', extracting: 'unpack', chmod: 'execute', running_script: 'execute',
        success: 'success', failed: 'failed',
        check: 'check', upload: 'upload', unpack: 'unpack', execute: 'execute',
        pending: data.running ? 'check' : 'idle', running: 'execute',
        done: 'success', complete: 'success', error: 'failed'
    };
    return Object.hasOwn(stages, raw) ? stages[raw] : 'unknown';
}

function getNetworkLpmuAccessStageLabel(stage) {
    const keys = {
        idle: 'lpmuAccessIdle', pending: 'lpmuAccessStageQueued', running: 'lpmuAccessStageExecute',
        queued: 'lpmuAccessStageQueued', finding_host: 'lpmuAccessStageHost',
        loading_key: 'lpmuAccessStageKey', connecting: 'lpmuAccessStageConnect', verifying_host: 'lpmuAccessStageVerify',
        checking_remote: 'lpmuAccessStageCheck', uploading: 'lpmuAccessStageUpload', extracting: 'lpmuAccessStageUnpack',
        chmod: 'lpmuAccessStagePermissions', running_script: 'lpmuAccessStageExecute',
        check: 'lpmuAccessStageCheck', upload: 'lpmuAccessStageUpload', unpack: 'lpmuAccessStageUnpack', execute: 'lpmuAccessStageExecute',
        success: 'lpmuAccessSuccess', failed: 'lpmuAccessFailed'
    };
    return t('networkPage.' + (Object.hasOwn(keys, stage) ? keys[stage] : 'lpmuAccessStageUnknown'));
}

// Keep the panels in place while switching. Buttons and writes use the same permissions.
function publishWifi(mode, status) {
    const wifiBusy = !!wifiWrites.mode;
    const hasSta = mode === 'sta' || mode === 'apsta';
    const hasAp = mode === 'ap' || mode === 'apsta';
    wifiAccess = {mode, wifiBusy, hasSta, hasAp, canSta:hasSta && !wifiBusy, canAp:hasAp && !wifiBusy};
    Tianshan.publishNetwork({...status, ...wifiAccess});
    if (Tianshan.closeUnavailableWifi(hasSta, hasAp)) ++dialogRead;
}

// Only a read started after the write and showing the requested change can
// finish it early. A different mode is still authoritative for older work.
function acceptWifiMode(mode, read, status) {
    const pending = wifiWrites.mode;
    const acknowledged = read === undefined;
    const reachedTarget = pending?.before && mode === pending.target;
    if (acknowledged || (pending && read > pending.read && (pending.checking || reachedTarget))) {
        delete wifiWrites.mode;
    }
    // Firmware stops the radio even when the new mode retains a role.
    for (const role of ['sta','ap']) {
        const write = wifiWrites[role];
        if (write && (acknowledged || (mode && write.mode !== mode))) retireWifiWrite(role);
    }
    publishWifi(mode, status);
}

async function setWifiMode(mode) {
    if (wifiWrites.mode || mode === wifiAccess.mode || !isWifiMode(mode)) return;
    const request = {before:wifiAccess.mode, target:mode, read:networkRead};
    wifiWrites.mode = request;
    publishWifi(request.before);
    let confirmed;
    try {
        const {data} = requireApiSuccess(await api.wifiMode(mode), 'wifiMode');
        if (!isWifiMode(data?.mode)) throw pageFailure('result_unknown');
        confirmed = data.mode;
    } catch (error) {
        if (wifiWrites.mode !== request) return;
        const failure = reportFailure({op: 'wifi.mode', error, token: wifiRejection(error), write: true});
        if (failure.uncertain) {
            request.checking = true;
            return refreshNetworkPage();
        }
        delete wifiWrites.mode;
        publishWifi(wifiAccess.mode);
        return;
    }
    if (wifiWrites.mode !== request) return;
    acceptWifiMode(confirmed);
    showToast(confirmed === 'off' ? t('network.wifiOff') : t('toast.wifiModeChanged', { mode: t('network.' + confirmed) }), 'success');
    await refreshNetworkPage();
}

// 设置主机名
async function setHostname() {
    const input = document.getElementById('hostname-input');
    const name = input.value.trim();
    if (!name) {
        showToast(t('toast.enterHostname'), 'error');
        return;
    }
    if(input.disabled)return false;
    input.disabled=true;
    try {
        requireApiSuccess(await api.hostname(name),'hostname');
        if(!input.isConnected)return false;
        showToast(t('toast.hostnameSet'),'success');
        setFieldText(input, '');
        await refreshNetworkPage();
        return true;
    }catch(error){
        if(input.isConnected)reportFailure({op:'system.hostname',error,write:true});
        return false;
    }finally{input.disabled=false;}
}

let dialogRead = 0;
function disposeNetworkPage(){
    wifiAccess = {mode:null};
    clearTimeout(wifiWrites.sta?.timer);
    wifiWrites = {};
    ++dialogRead;
    Tianshan.networkDialog(null, true);
    const input=document.getElementById('network-lpmu-sudo-password');
    if (input) input.value='';
    Tianshan.accessState(null);
}

function hideNetworkDialog(){
    ++dialogRead;
    Tianshan.networkDialog(null);
}
async function networkRows(kind,spec,read,iface) {
    const token=++dialogRead;
    const current=capturePageValidity();
    Tianshan.networkDialog({kind,iface,busy:true});
    try{
        const rows=await read();
        if(current()&&token===dialogRead)Tianshan.networkDialog({kind,iface,busy:false,rows});
    }catch(error){
        if(current()&&token===dialogRead)Tianshan.networkDialog({kind,iface,busy:false,
            failure:describeFailure({...spec,error})});
    }
}
async function showWifiScan() {
    if (!wifiAccess.canSta) return;
    return networkRows('scan',{op:'wifi.scan',write:false,endpoint:'network.wifi.scan'},async()=>{
        const result=requireApiSuccess(await api.wifiScan(),'network.wifi.scan');
        return [...(result.data?.networks||[])].sort((a,b)=>b.rssi-a.rssi);
    });
}

// 必填校验（替代 alert）：字段边框变红，下方一行 12px 红字，焦点移到该字段；提示消失时机：用户修改该字段
function clearFieldErrors() {
    Tianshan.formIssue(null);
}

function readNumericInput(id, integer = false) {
    const el = document.getElementById(id);
    const raw = el?.value?.trim() ?? '';
    const value = Number(raw);
    if (!raw || !Number.isFinite(value) || (integer && !Number.isInteger(value)) ||
        (el.min !== '' && el.min !== undefined && value < Number(el.min)) ||
        (el.max !== '' && el.max !== undefined && value > Number(el.max))) {
        fieldError(id, t('inputRepair.invalidNumber'));
        throw new RangeError('Invalid numeric input: ' + id);
    }
    return value;
}

function fieldError(id, message) {
    clearFieldErrors();
    const el = typeof id === 'string' ? document.getElementById(id) : id;
    if (!el) { showToast(message, 'error'); return; }
    for (let parent = el.parentElement; parent; parent = parent.parentElement) if (parent.tagName === 'DETAILS') parent.open = true;
    const host=el.closest('.row.stack')||el.closest('.row')?.querySelector('.rl')||el.closest('.fl, .sc-field')||el.parentElement;
    Tianshan.formIssue({host,target:el,text:message});
    const focusTarget = el.closest('.choice-field')?.querySelector('button[aria-expanded]') || el;
    if (focusTarget.focus && !el.classList.contains('grp')) focusTarget.focus();
}

// A submitted write can outlive its dialog. A replacement or a mode change
// retires its identity permanently, even if the radio switches back.
function retireWifiWrite(role) {
    clearTimeout(wifiWrites[role]?.timer);
    delete wifiWrites[role];
}

function beginWifiWrite(role) {
    retireWifiWrite(role);
    const request = {mode:wifiAccess.mode};
    wifiWrites[role] = request;
    return request;
}

async function submitWifiConnect(ssid,password){
    if (!wifiAccess.canSta) return;
    const request=beginWifiWrite('sta');
    try{
        requireApiSuccess(await api.wifiConnect(ssid,password),'wifi.connect');
        if(wifiWrites.sta!==request)return;
        showToast(t('toast.connecting'),'info');
        request.timer=setTimeout(refreshNetworkPage,3000);
    }catch(error){
        if(wifiWrites.sta===request)reportFailure({op:'wifi.connect',error,write:true});
    }
}

async function disconnectWifi() {
    if (!wifiAccess.canSta) return;
    const request = beginWifiWrite('sta');
    try {
        requireApiSuccess(await api.wifiDisconnect(), 'wifiDisconnect');
        if (wifiWrites.sta !== request) return;
        showToast(t('toast.wifiDisconnected'), 'success');
        await refreshNetworkPage();
    } catch (e) {
        if (wifiWrites.sta === request) reportFailure({ op: 'wifi.disconnect', error: e, write: true });
    }
}

// AP 接入设备
function showApStations(){
    if (!wifiAccess.canAp) return;
    return networkRows('stations',{op:'wifi.stations',write:false},async()=>{
        const result=requireApiSuccess(await api.wifiApStations(),'wifiApStations');
        return result.data?.stations||[];
    });
}
function showApConfig(){
    if (!wifiAccess.canAp) return;
    ++dialogRead;
    Tianshan.networkDialog({kind:'ap',busy:false});
}
async function applyApConfig(ssid,password,channel,hidden) {
    if (!wifiAccess.canAp) return;
    if (!ssid) {
        showToast(t('toast.ssidRequired'), 'error');
        return;
    }

    const token=dialogRead;
    const request=beginWifiWrite('ap');
    try {
        requireApiSuccess(await api.wifiApConfig(ssid, password, channel, hidden), 'wifiApConfig');
        if(wifiWrites.ap!==request)return;
        showToast(t('toast.hotspotApplied'), 'success');
        if(token===dialogRead)hideNetworkDialog();
        await refreshNetworkPage();
    } catch (e) {
        if(wifiWrites.ap!==request)return;
        reportFailure({ op: 'wifi.applyap', error: e, write: true });
    }
}

// DHCP 客户端
function showDhcpClients(){return loadDhcpClients('ap')}
function loadDhcpClients(iface){
    return networkRows('clients',{op:'network.dhcpclients',write:false},async()=>{
        const result=requireApiSuccess(await api.dhcpClients(iface),'dhcpClients');
        return result.data?.clients||[];
    },iface);
}

// Switching changes the live config. Saving persists that same config.
async function commitNat(write) {
    if (natOperation) return;
    const pageCurrent = capturePageValidity();
    const operation = natOperation = {};
    try {
        operation.done = write(() => natOperation === operation && pageCurrent());
        Tianshan.publishNetwork({natBusy:true});
        await operation.done;
    } finally {
        if (natOperation === operation) {
            natOperation = null;
            if (pageCurrent()) Tianshan.publishNetwork({natBusy:false});
        }
    }
}

async function setNatEnabled(next, pageCurrent) {
    ++natReadRevision;
    try {
        requireApiSuccess(await (next ? api.natEnable() : api.natDisable()), next ? 'natEnable' : 'natDisable');
    } catch (error) {
        if (!pageCurrent()) return;
        const failure = reportFailure({op: 'network.nattoggle', error, write: true});
        if (failure.uncertain) await refreshNatStatus(pageCurrent);
        return;
    }
    if (!pageCurrent()) return;
    // A failed status read must not undo an acknowledged write.
    Tianshan.publishNetwork({enabled: next});
    showToast(t(next ? 'toast.natEnabled' : 'toast.natDisabled'), 'success');
    await refreshNatStatus(pageCurrent);
}

async function saveNatConfig(pageCurrent) {
    try {
        requireApiSuccess(await api.natSave(), 'natSave');
        if (pageCurrent()) showToast(t('toast.natConfigSaved'), 'success');
    } catch (e) {
        if (pageCurrent()) reportFailure({ op: 'network.savenat', error: e, write: true });
    }
}

export {
    applyApConfig, clearFieldErrors, closeNetworkLpmuPasswordModal, fieldError,
    getNetworkLpmuAccessStageLabel, hideNetworkDialog, loadDhcpClients, loadNetworkPage,
    readAccessLog, readNumericInput, showNetworkLpmuAccessResult, showWifiScan,
    startNetworkLpmuAccess, submitNetworkLpmuAccess, submitWifiConnect
}
