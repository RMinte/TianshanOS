import { setFieldText } from "../../fieldText"
import { capturePageValidity } from "../config/store.js"
import { isEnglish } from "../shared/controls.js"
import { submitAfterSlide } from "../thermal/settings.js"
import { confirmAction, reportFailure, showToast } from "../shared/feedback.js"

// =========================================================================
//                         OTA 页面
// =========================================================================

// Each visit owns its reads. The upgrade and its reboot check survive navigation.
let otaProgressInterval = null;
let otaProgressRequest = null;
let otaUpgrade = null;

function canPollOta() {
    return !otaUpgrade || (otaUpgrade.mode === 'device' && ['app', 'www'].includes(otaUpgrade.phase));
}

function startOtaProgressPolling() {
    if (router.currentPage !== loadOtaPage || !router.navigation?.isCurrent() || !canPollOta()) return false;
    if (otaProgressInterval === null) otaProgressInterval = setInterval(refreshOtaProgress, 1000);
    return true;
}

function stopOtaProgressPolling() {
    clearInterval(otaProgressInterval);
    otaProgressInterval = null;
    otaProgressRequest = null;
}

function disposeOtaPage() {
    stopOtaProgressPolling();
    // A browser download that hasn't reached the device belongs to the departing page.
    if (otaUpgrade?.phase === 'preflight') otaUpgrade = null;
}

async function loadOtaPage() {
    const pageCurrent = capturePageValidity();
    stopOtaProgressPolling();
    router.navigation?.onDispose(disposeOtaPage);
    Tianshan.otaPatch(null, !!otaUpgrade);
    Tianshan.renderOta({
        actions: {
            navigate: event => { router.navigate('/') },
            abortOta: event => { abortOta() },
            readOtaOutcome: event => { readOtaOutcome() },
            resetOtaCheckResult: event => { resetOtaCheckResult() },
            saveOtaServer: event => { saveOtaServer() },
            checkForUpdates,
            otaFromUrl: event => { otaFromUrl() },
            otaFromFile: event => { otaFromFile() }
        }
    });

    // 加载数据
    await loadOtaData();
    if (!pageCurrent()) return;

    // 设置定时刷新进度
    startOtaProgressPolling();
}

async function loadOtaData() {
    const pageCurrent = capturePageValidity();
    try {
        // 1. 加载 OTA 服务器地址
        const serverResult = await api.call('ota.server.get', null, 'GET');
        if (!pageCurrent()) return;
        if (serverResult?.code === 0 && serverResult.data?.url) {
            setFieldText(document.getElementById('ota-server-input'), serverResult.data.url);
        }

        // 2. 加载版本信息
        const versionResult = await api.call('ota.version', null, 'GET');
        if (!pageCurrent()) return;
        if (versionResult?.code === 0 && versionResult.data) {
            const v = versionResult.data;
            document.getElementById('ota-current-version').textContent = v.version || t('common.unknown');
            document.getElementById('ota-version-meta').textContent =
                [v.project || 'TianshanOS', [v.compile_date, v.compile_time].filter(Boolean).join(' '), v.idf_version && (isEnglish() ? 'ESP-IDF ' : 'IDF ') + v.idf_version].filter(Boolean).join(' · ');
            currentFirmwareVersion = v;
            syncSysOtaBadge(v);
        }

        // 3. 加载分区信息
        const partResult = await api.call('ota.partitions', null, 'GET');
        if (!pageCurrent()) return;
        if (partResult?.code === 0 && partResult.data?.next) {
            Tianshan.otaPatch({slots:partResult.data});
        }

        // 4. 检查当前升级状态
        await refreshOtaProgress();
        if (!pageCurrent()) return;

    } catch (error) {
        if (!pageCurrent()) return;
        console.error('Failed to load OTA data:', error);
    }
}

async function refreshOtaInfo() {
    const pageCurrent = capturePageValidity();
    await loadOtaData();
    if (!pageCurrent()) return;
}

function stopOtaTimers() {
    stopOtaProgressPolling();
    clearInterval(rebootCheckInterval);
    rebootCheckInterval = null;
}

window.addEventListener('authChanged', () => {
    stopOtaTimers();
    otaUpgrade = null;
    checkedRelease = null;
    otaCheckSeq++;
    Tianshan.otaPatch(null);
});

function beginOtaUpgrade(mode, phase) {
    if (otaUpgrade && otaUpgrade.phase !== 'done') {
        showToast(t('promptRepair.otaBusy'), 'warning');
        return null;
    }
    stopOtaTimers();
    otaUpgrade = { mode, phase, firmwareWritten: false, target: null };
    return otaUpgrade;
}

function finishOtaUpgrade(upgrade) {
    if (otaUpgrade !== upgrade) return;
    stopOtaTimers();
    upgrade.phase = 'done';
}

function showOtaUpgradeFailure(upgrade, spec, title = '') {
    if (otaUpgrade !== upgrade || upgrade.phase === 'done') return;
    const failure = describeFailure(spec);
    const www = upgrade.firmwareWritten && (spec.op === 'ota.upgradewww' || spec.op === 'ota.startwww');
    const label = failure.uncertain
        ? (www ? t('failure.ops.ota.upgradewww.unknown') : t('failure.ops.ota.upgrade.unknown'))
        : (www ? t('failure.ops.ota.upgradewww.failed') : t('ui.upgradeFailed'));
    const message = spec.op === 'ota.startwww' && spec.result && !failure.uncertain
        ? {kind:'www', text:spec.result.message || t('promptRepair.wwwSibling')}
        : failure.message;
    Tianshan.otaProgress({visible:true,title:title||label,message,readable:true,canAbort:false});
    finishOtaUpgrade(upgrade);
}

function inferUrlWwwSource(serverUrl) {
    if (!serverUrl) return '';
    if (serverUrl.includes('firmware.bin') || serverUrl.includes('TianshanOS.bin')) {
        return serverUrl.replace(/firmware\.bin|TianshanOS\.bin/gi, 'www.bin');
    }
    if (serverUrl.match(/\.bin$/i)) return serverUrl.replace(/[^\/]+\.bin$/i, 'www.bin');
    return serverUrl.endsWith('/') ? serverUrl + 'www.bin' : serverUrl + '/www.bin';
}

function inferSdcardWwwPath(source) {
    if (!source) return '';
    return source.match(/\.bin$/i)
        ? source.replace(/[^\/]+\.bin$/i, 'www.bin')
        : source.replace(/\/?$/, '/www.bin');
}

async function resolveSdcardOtaPaths(input, includeWww) {
    const source = input.trim();
    if (!source) {
        throw pageFailure('ota_path_empty');
    }

    if (source.match(/\.bin$/i)) {
        const name = source.substring(source.lastIndexOf('/') + 1).toLowerCase();
        if (name === 'www.bin') {
            const dir = source.substring(0, source.lastIndexOf('/')) || '/sdcard';
            const resolved = await resolveSdcardOtaPaths(dir, includeWww);
            return {
                firmware: resolved.firmware,
                www: includeWww ? source : ''
            };
        }

        const firmwareInfo = await api.storageInfo(source);
        if (firmwareInfo.code !== 0 || firmwareInfo.data?.type !== 'file') {
            throw pageFailure('ota_firmware_missing', {path: source});
        }

        const wwwPath = inferSdcardWwwPath(source);
        if (includeWww) {
            const wwwInfo = await api.storageInfo(wwwPath);
            if (wwwInfo.code !== 0 || wwwInfo.data?.type !== 'file') {
                throw pageFailure('ota_www_missing', {path: wwwPath});
            }
        }

        return { firmware: source, www: includeWww ? wwwPath : '' };
    }

    const dir = source.replace(/\/+$/, '') || '/sdcard';
    const list = await api.storageList(dir);
    if (list.code !== 0 || !Array.isArray(list.data?.entries)) {
        throw pageFailure('directory_unreadable', {path: dir});
    }

    const files = list.data.entries.filter(entry => entry.type === 'file' && !/-factory\.bin$/i.test(entry.name));
    const firmware = files.find(entry => entry.name === 'TianShanOS.bin') ||
        files.find(entry => entry.name.toLowerCase() === 'tianshanos.bin') ||
        files.find(entry => entry.name.toLowerCase().endsWith('.bin') && entry.name.toLowerCase() !== 'www.bin');

    if (!firmware) {
        throw pageFailure('ota_firmware_dir_missing', {path: dir});
    }

    let wwwPath = '';
    if (includeWww) {
        const www = files.find(entry => entry.name.toLowerCase() === 'www.bin');
        if (!www) {
            throw pageFailure('ota_www_dir_missing', {path: dir});
        }
        wwwPath = `${dir}/${www.name}`;
    }

    return { firmware: `${dir}/${firmware.name}`, www: wwwPath };
}

async function refreshOtaProgress() {
    const pageCurrent = capturePageValidity();
    const upgrade = otaUpgrade;
    if (!canPollOta()) return;
    const step = upgrade?.phase;
    if (otaProgressRequest?.upgrade === upgrade && otaProgressRequest.step === step) return;
    const request = { upgrade, step };
    otaProgressRequest = request;
    const current = () => otaProgressRequest === request && pageCurrent() &&
        otaUpgrade === upgrade && upgrade?.phase === step;
    try {
        // 根据当前步骤获取不同的进度
        let result;
        if (step === 'www') {
            result = await api.call('ota.www.progress', null, 'GET');
        } else {
            result = await api.call('ota.progress', null, 'GET');
        }
        if (!current()) return;

        if (result.code === 0 && result.data) {
            const data = result.data;
            const state = data.state || 'idle';
            const completed = state === 'pending_reboot' || state === 'completed';
            const percent = data.percent || 0;
            const received = data.received_size || data.received || 0;
            const total = data.total_size || data.total || 0;
            const message = data.message || '';

            // 更新状态文本
            const stateMap = {
                'idle': t('status.idle'),
                'checking': t('otaPage.stateChecking'),
                'downloading': step === 'www' ? t('otaPage.downloadingWebUI') : t('otaPage.downloadingFirmware'),
                'verifying': t('otaPage.stateVerifying'),
                'writing': step === 'www' ? t('otaPage.writingWebUI') : t('otaPage.writingFlash'),
                'pending_reboot': t('otaPage.statePendingReboot'),
                'completed': step === 'www' ? t('otaPage.completedWebUI') : t('otaPage.completedFirmware'),
                'error': t('common.error')
            };

            const stepText = step === 'www' ? '[2/2] WebUI ' : (!upgrade || upgrade.wwwSource ? t('promptRepair.firmwareStep') : '');
            const title = stepText + (stateMap[state] || state);
            if (state !== 'idle') {
                Tianshan.otaProgress({title,visible:true,width:percent+'%',percent:total?percent+'%':'',
                    size:total ? formatSize(received)+' / '+formatSize(total) : formatSize(received),
                    message,canAbort:!completed && state!=='error' && data.can_abort!==false});

                if (upgrade && completed && (step !== 'www' || data.running !== true)) {
                    upgrade.firmwareWritten = true;
                    if (step === 'app' && upgrade.wwwSource) return await startWwwOta();
                    await completeOtaUpgrade(upgrade);
                } else if (state === 'error') {
                    const failure = { op: step === 'www' ? 'ota.upgradewww' : 'ota.upgrade', token: 'ota_failed', result: { code: 7, data: { detail: message } }, endpoint: step === 'www' ? 'ota.www.progress' : 'ota.progress', write: true };
                    const reason = step === 'www' && message.startsWith('webui_') && i18n.complete('otaFlow.' + message, {}) ? t('otaFlow.' + message) : null;
                    if (upgrade) {
                        showOtaUpgradeFailure(upgrade, failure);
                        if (reason) Tianshan.otaProgress({message:message==='webui_busy'?reason:t('otaFlow.stageFailed',{stage:reason})});
                    }
                    else reportFailure(failure);
                }
            } else if (!upgrade) {
                Tianshan.otaProgress({visible:false,title});
            }
        }
    } catch (error) {
        if (!current()) return;
        console.error('Failed to get OTA status:', error);
    } finally {
        if (otaProgressRequest === request) otaProgressRequest = null;
    }
}

// Both device steps commit their reply to the attempt and phase that sent it.
// A later visit may already have advanced that same attempt to the next phase.
async function startDeviceStep(upgrade, source) {
    const { phase, fromSdcard } = upgrade;
    const web = phase === 'www';
    const endpoint = web ? (fromSdcard ? 'ota.www.start_sdcard' : 'ota.www.start')
        : (fromSdcard ? 'ota.upgrade_file' : 'ota.upgrade_url');
    const params = fromSdcard ? { file: source } : { url: source };
    if (!web) params.no_reboot = true;

    let result, error;
    try {
        result = await api.call(endpoint, params, 'POST');
    } catch (e) {
        error = e;
    }
    if (otaUpgrade !== upgrade || upgrade.phase !== phase) return;
    if (result?.code !== 0) {
        showOtaUpgradeFailure(upgrade, {op:web ? 'ota.startwww' : 'ota.start', result, error, endpoint, write:true});
        return;
    }

    if (!startOtaProgressPolling()) return;
    if (!web) {
        showToast(t('toast.firmwareUpgradeStarted'), 'success');
        Tianshan.otaProgress({title:t(fromSdcard ? 'otaPage.writing' : 'otaPage.downloading')});
    }
    await refreshOtaProgress();
}

async function startWwwOta() {
    const source = otaUpgrade;
    if (!source?.wwwSource || !['app','done'].includes(source.phase)) return;
    // A user retry starts a fresh attempt with the original WebUI source.
    const retry = source.phase === 'done';
    const upgrade = retry ? beginOtaUpgrade('device', 'www') : source;
    if (retry) {
        upgrade.firmwareWritten = true;
        upgrade.wwwSource = source.wwwSource;
        upgrade.fromSdcard = source.fromSdcard;
    } else {
        upgrade.phase = 'www';
    }
    Tianshan.otaProgress({visible:true,title:t('ui.step2Webui'),width:'0%',percent:'0%',message:upgrade.wwwSource},retry);
    await startDeviceStep(upgrade, upgrade.wwwSource);
}

// 检测设备重启完成
let rebootCheckInterval = null;
let rebootStartTime = null;

// Both a WebUI-only retry and reboot require the original boot target.
async function readOtaTarget(upgrade) {
    const read = async () => requireApiSuccess(await api.call('ota.partitions', null, 'GET'), 'ota.partitions').data;
    let info = await read();
    if (info?.sd_busy && otaUpgrade === upgrade) info = await read();
    if (info?.sd_busy) throw pageFailure('storage_busy');
    const next = info?.direct_upload ? info.boot : info?.next;
    if (!next?.is_bootable || !next.version || !next.label || next.label === info.running?.label ||
        (info.direct_upload && info.recovery_pending !== false) ||
        (upgrade.direct && (!info.direct_upload || next.label !== upgrade.slot || next.version !== upgrade.expected))) {
        throw pageFailure('ota_target_unavailable');
    }
    return {label:next.label, version:next.version, project:next.project};
}

async function completeOtaUpgrade(upgrade) {
    if (otaUpgrade !== upgrade || upgrade.phase === 'reboot' || upgrade.phase === 'done') return;
    stopOtaProgressPolling();
    upgrade.phase = 'reboot';

    try {
        const target = await readOtaTarget(upgrade);
        if (otaUpgrade !== upgrade || upgrade.phase !== 'reboot') return;
        upgrade.target = target;
    } catch (error) {
        showOtaUpgradeFailure(upgrade, { op: 'ota.verify', error, endpoint: 'ota.partitions', write: false }, t('promptRepair.otaWrittenNoReboot'));
        return;
    }

    Tianshan.otaProgress({title:t('promptRepair.otaConfirming'),width:'100%',canAbort:false,message:{kind:'waiting'}});

    try {
        // system.reboot's delay is in milliseconds.
        requireApiSuccess(await api.call('system.reboot', { delay: 1000 }, 'POST'), 'system.reboot');
    } catch (error) {
        if (otaUpgrade !== upgrade || upgrade.phase !== 'reboot') return;
        const failure = { op: 'device.reboot', error, endpoint: 'system.reboot', write: true };
        if (!describeFailure(failure).uncertain) {
            showOtaUpgradeFailure(upgrade, failure, t('promptRepair.otaRebootRefused'));
            return;
        }
        showToast(t('promptRepair.rebootUnknown'), 'warning', 10000);
    }
    if (otaUpgrade === upgrade && upgrade.phase === 'reboot') startRebootDetection(upgrade);
}

function startRebootDetection(upgrade) {
    clearInterval(rebootCheckInterval);
    rebootStartTime = Date.now();
    let checking = false;
    let lastRunning = null;
    const current = () => otaUpgrade === upgrade && upgrade.phase === 'reboot';

    // 每 2 秒检测一次设备是否恢复
    rebootCheckInterval = setInterval(async () => {
        if (!current()) return;
        const elapsed = Math.floor((Date.now() - rebootStartTime) / 1000);
        if (elapsed >= 120) {
            const detail = t('promptRepair.otaTargetDetails', { expected: upgrade.target.version, actual: lastRunning?.version || t('common.unknown') });
            showOtaUpgradeFailure(upgrade, { op: 'ota.verify', token: 'result_unknown', endpoint: 'ota.partitions', write: true }, t('promptRepair.otaRebootUnconfirmed'));
            Tianshan.otaProgress({message:{kind:'timeout',text:detail}});
            return;
        }
        if (checking) return;
        Tianshan.otaProgress({message:{kind:'waiting',text:t('ui.waitedSeconds',{elapsed})}});
        checking = true;
        try {
            const result = requireApiSuccess(await api.call('ota.partitions', null, 'GET'), 'ota.partitions');
            if (!current()) return;
            const running = result.data?.running;
            lastRunning = running || null;
            // The partition change proves a reboot even if the disconnected
            // interval was missed, or the uploaded image has the same version.
            if (running?.label !== upgrade.target.label) return;
            if (running.version !== upgrade.target.version || running.project !== upgrade.target.project) {
                showOtaUpgradeFailure(upgrade, { op: 'ota.verify', token: 'ota_target_mismatch', params: { expected: upgrade.target.version, actual: running.version || t('common.unknown') }, endpoint: 'ota.partitions', write: false }, t('promptRepair.otaRebootMismatch'));
                return;
            }
            Tianshan.otaProgress({message:{kind:'recovered',text:running.version}});
            if (upgrade.rows) {
                upgrade.rows[0] = 'running';
                renderOtaOutcome(upgrade);
            }
            const backupFailed = upgrade.rows?.[2] === 'backupFailed';
            Tianshan.otaProgress({title:t(backupFailed ? 'otaFlow.recoveryFailedTitle' : 'ui.allUpgradeComplete')});
            showToast(backupFailed ? t('otaFlow.backupFailedNote') : t('toast.otaUpgradeSuccess', { version: running.version }),
                backupFailed ? 'warning' : 'success', 3000, { isCurrent: current });
            finishOtaUpgrade(upgrade);
            if (backupFailed) {
                Tianshan.otaProgress({message:{kind:'backup'}});
                return;
            }
            setTimeout(() => {
                if (otaUpgrade === upgrade) window.location.reload();
            }, 3000);
        } catch (error) {
            // An unavailable device during reboot is expected. The elapsed-time
            // deadline also covers readable old firmware and malformed replies.
        } finally {
            checking = false;
        }
    }, 2000);
}

async function otaFromUrl() {
    const url = document.getElementById('ota-url-input').value.trim();
    if (!url) {
        showToast(t('toast.enterFirmwareUrl'), 'error');
        return;
    }

    // 允许 http 和 https
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
        showToast(t('toast.urlMustHttp'), 'error');
        return;
    }

    const www = Tianshan.otaChoice('url') ? inferUrlWwwSource(url) : '';
    await startFirmwareOta(url, www, false);
}

async function otaFromFile() {
    const pageCurrent = capturePageValidity();
    const inputPath = document.getElementById('ota-file-input').value.trim();
    if (!inputPath) {
        showToast(t('toast.enterFilePath'), 'error');
        return;
    }

    const includeWww = Tianshan.otaChoice('file');

    let paths;
    try {
        paths = await resolveSdcardOtaPaths(inputPath, includeWww);
    } catch (error) {
        if (pageCurrent()) reportFailure({ op: 'ota.path', error, write: false });
        return;
    }
    if (!pageCurrent()) return;

    await startFirmwareOta(paths.firmware, paths.www, true);
}

async function startFirmwareOta(source, wwwSource, fromSdcard) {
    const upgrade = beginOtaUpgrade('device', 'app');
    if (!upgrade) return;
    upgrade.wwwSource = wwwSource;
    upgrade.fromSdcard = fromSdcard;
    const title = fromSdcard ? (wwwSource ? '[1/2] ' : '') + t('otaPage.readingFile') : t('otaPage.step1Connecting');
    Tianshan.otaProgress({visible:true,title,size:t('otaPage.preparing'),message:source,canAbort:true},true);
    showToast(t(fromSdcard ? 'toast.startingFileUpgrade' : 'toast.twoStepUpgrade'), 'info');
    await startDeviceStep(upgrade, source);
}

async function validateOta() {
    if (!await confirmAction(t('ui.confirmMarkFirmwareValid'), { primary: t('ota.markValid'), tone: 'neutral' })) {
        return;
    }

    try {
        const result = await api.call('ota.validate', null, 'POST');

        if (result.code === 0) {
            showToast(t('toast.firmwareValidated'), 'success');
            await refreshOtaInfo();
        } else {
            reportFailure({ op: 'ota.validate', result, write: true });
        }
    } catch (error) {
        reportFailure({ op: 'ota.validate', error: error, write: true });
    }
}

async function confirmRollback() {
    return submitAfterSlide(t('ui.confirmRollback'), {primary:t('ui.rollbackReboot'),tone:'danger',slide:t('ui.slideRollback')},rollbackOta);
}

async function rollbackOta() {
    try {
        showToast(t('toast.rollingBack'), 'info');
        const result = await api.call('ota.rollback', null, 'POST');

        if (result.code === 0) {
            showToast(t('toast.rollbackSuccess'), 'success');
            return true;
            // 3秒后页面会因为重启而断开连接
        } else {
            reportFailure({ op: 'ota.rollback', result, write: true });
        }
    } catch (error) {
        reportFailure({ op: 'ota.rollback', error: error, write: true });
    }
    return false;
}

async function abortOta() {
    const upgrade = otaUpgrade;
    const previousPhase = upgrade?.phase;
    if (!canPollOta()) {
        showToast(t('promptRepair.otaBusy'), 'warning');
        return;
    }
    const pageCurrent = capturePageValidity();
    if (!await confirmAction(t('ui.confirmAbortUpgrade'), { primary: t('ui.abortUpgrade'), tone: 'neutral' })) return;
    if (!pageCurrent() || otaUpgrade !== upgrade || upgrade?.phase !== previousPhase) return;

    if (upgrade) upgrade.phase = 'aborting';
    const endpoint = previousPhase === 'www' ? 'ota.www.abort' : 'ota.abort';
    let result, error;
    try {
        result = await api.call(endpoint, null, 'POST');
    } catch (e) {
        error = e;
    }
    if (otaUpgrade !== upgrade || (!upgrade && !pageCurrent())) return;
    if (result?.code !== 0) {
        if (upgrade) upgrade.phase = previousPhase;
        startOtaProgressPolling();
        reportFailure({op:'ota.abort',result,error,endpoint,write:true});
        return;
    }

    stopOtaProgressPolling();
    otaUpgrade = null;
    Tianshan.otaProgress({visible:false},true);
    showToast(t('toast.upgradeAborted'), 'info');
    if (pageCurrent()) await refreshOtaInfo();
}

function formatSize(bytes) {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return (bytes / Math.pow(k, i)).toFixed(2) + ' ' + sizes[i];
}

// ============================================================================
// 语义化版本工具函数
// ============================================================================

/**
 * 解析语义化版本号
 * @param {string} version - 版本字符串 (如 "1.2.3-rc1+build123")
 * @returns {object} - { major, minor, patch, prerelease, build }
 */
function parseVersion(version) {
    const result = { major: 0, minor: 0, patch: 0, prerelease: '', build: '' };
    if (!version) return result;

    // 移除前缀 v/V
    let v = version.trim();
    if (v.startsWith('v') || v.startsWith('V')) {
        v = v.substring(1);
    }

    // 分离构建元数据 (+xxx)
    const buildIdx = v.indexOf('+');
    if (buildIdx !== -1) {
        result.build = v.substring(buildIdx + 1);
        v = v.substring(0, buildIdx);
    }

    // 分离预发布标识 (-xxx)
    const preIdx = v.indexOf('-');
    if (preIdx !== -1) {
        result.prerelease = v.substring(preIdx + 1);
        v = v.substring(0, preIdx);
    }

    // 解析核心版本号
    const parts = v.split('.');
    result.major = parseInt(parts[0]) || 0;
    result.minor = parseInt(parts[1]) || 0;
    result.patch = parseInt(parts[2]) || 0;

    return result;
}

/**
 * 比较两个语义化版本
 * @param {string} v1 - 第一个版本
 * @param {string} v2 - 第二个版本
 * @returns {number} - -1 (v1 < v2), 0 (v1 == v2), 1 (v1 > v2)
 */
function compareSemVer(v1, v2) {
    const a = parseVersion(v1);
    const b = parseVersion(v2);

    // 比较主版本号
    if (a.major !== b.major) return a.major > b.major ? 1 : -1;

    // 比较次版本号
    if (a.minor !== b.minor) return a.minor > b.minor ? 1 : -1;

    // 比较修订号
    if (a.patch !== b.patch) return a.patch > b.patch ? 1 : -1;

    // 比较预发布标识
    // 有预发布 < 无预发布 (1.0.0-rc1 < 1.0.0)
    if (a.prerelease && !b.prerelease) return -1;
    if (!a.prerelease && b.prerelease) return 1;
    if (a.prerelease && b.prerelease) {
        return a.prerelease.localeCompare(b.prerelease);
    }

    return 0;
}

// OTA 服务器相关函数
async function saveOtaServer() {
    const input = document.getElementById('ota-server-input');
    const serverUrl = input.value.trim();

    try {
        const result = await api.call('ota.server.set', {
            url: serverUrl,
            save: true  // 保存到 NVS
        }, 'POST');

        if (result.code === 0) {
            const effectiveUrl = result.data?.url;
            if (typeof effectiveUrl === 'string' &&
                document.getElementById('ota-server-input') === input && input.value.trim() === serverUrl) {
                setFieldText(input, effectiveUrl);
            }
            setOtaUpdateHint(null);
            resetOtaCheckResult();
            if (effectiveUrl ?? serverUrl) {
                showToast(t('toast.otaServerSaved'), 'success');
            } else {
                showToast(t('toast.otaServerCleared'), 'info');
            }
        } else {
            reportFailure({ op: 'ota.saveserver', result, write: true });
        }
    } catch (error) {
        reportFailure({ op: 'ota.saveserver', error: error, write: true });
    }
}

// 当前固件版本缓存 & 会话级新版本徽标状态（离线优先，不自动请求外网）
let currentFirmwareVersion = null;
let otaCheckSeq = 0;
const OTA_HINT_KEY = 'ts_ota_update_hint';
function readOtaUpdateHint() {
    try {
        const raw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(OTA_HINT_KEY) : null;
        return raw ? JSON.parse(raw) : null;
    } catch { return null; }
}
function setOtaUpdateHint(info) {
    try {
        if (typeof sessionStorage !== 'undefined') {
            if (info && info.serverVersion) sessionStorage.setItem(OTA_HINT_KEY, JSON.stringify(info));
            else sessionStorage.removeItem(OTA_HINT_KEY);
        }
    } catch {}
    syncSysOtaBadge();
}
function resetOtaCheckResult() {
    checkedRelease = null;
    otaCheckSeq++;
    Tianshan.otaPatch({release:undefined});
}
function syncSysOtaBadge(currentInfo) {
    let hint = readOtaUpdateHint();
    const curVer = typeof currentInfo === 'string' ? currentInfo : currentInfo?.version;
    const curDate = typeof currentInfo === 'object' && currentInfo ? (currentInfo.compile_date || '') : '';
    const curTime = typeof currentInfo === 'object' && currentInfo ? (currentInfo.compile_time || '') : '';
    if (hint && curVer && typeof compareSemVer === 'function') {
        const cmp = compareSemVer(hint.serverVersion, curVer);
        const sameBuildReached = cmp === 0 && (
            (hint.localVersion && hint.localVersion !== curVer) ||
            (hint.serverCompileDate && curDate === hint.serverCompileDate && (!hint.serverCompileTime || curTime === hint.serverCompileTime)) ||
            (hint.localCompileDate && curDate && (curDate !== hint.localCompileDate || (hint.localCompileTime && curTime && curTime !== hint.localCompileTime)))
        );
        if (cmp < 0 || sameBuildReached) {
            try { if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(OTA_HINT_KEY); } catch {}
            hint = null;
        }
    }
    Tianshan.updateVersion(hint?.serverVersion || '');
}

let checkedRelease = null;
async function checkForUpdates() {
    const pageCurrent = capturePageValidity();
    const serverUrl = document.getElementById('ota-server-input').value.trim();
    if (!serverUrl) {
        showToast(t('toast.enterOtaServer'), 'error');
        return false;
    }

    const seq = ++otaCheckSeq;
    const isStale = () => !pageCurrent() || seq !== otaCheckSeq;
    Tianshan.otaPatch({release:{state:'checking'}});
    try {
        // 获取服务器版本信息（从浏览器获取）
        const versionUrl = serverUrl.replace(/\/$/, '') + '/version';
        console.log('Checking for updates:', versionUrl);

        const response = await fetch(versionUrl, {cache:'no-store'}).catch(() => { throw pageFailure('ota_server_unreachable'); });
        if (isStale()) return false;
        if (!response.ok) {
            throw pageFailure('ota_server_http', {status: response.status});
        }

        const serverInfo = await response.json().catch(() => { throw pageFailure('ota_server_invalid'); });
        if (isStale()) return false;
        console.log('Server version info:', serverInfo);

        // 获取当前版本
        if (!currentFirmwareVersion) {
            const localResult = await api.call('ota.version', null, 'GET');
            if (isStale()) return false;
            if (localResult && localResult.code === 0 && localResult.data) {
                currentFirmwareVersion = localResult.data;
            }
        }

        checkedRelease = {url:serverUrl, info:serverInfo};
        // 比较版本
        const localVersion = currentFirmwareVersion?.version || '0.0.0';
        const serverVersion = serverInfo.version || '0.0.0';
        const serverCompileDate = serverInfo.compile_date || '';
        const serverCompileTime = serverInfo.compile_time || '';
        const serverSize = serverInfo.size || 0;

        // 语义化版本比较
        const versionComparison = compareSemVer(serverVersion, localVersion);
        const hasUpdate = versionComparison > 0 ||
                         (versionComparison === 0 && (
                             serverCompileDate !== currentFirmwareVersion?.compile_date ||
                             serverCompileTime !== currentFirmwareVersion?.compile_time
                         ));

        let kind;
        if (versionComparison > 0) {
            const local = parseVersion(localVersion), remote = parseVersion(serverVersion);
            kind = remote.major > local.major ? 'major' : remote.minor > local.minor ? 'feature' : 'patch';
        }
        if (hasUpdate) {
            setOtaUpdateHint({
                serverVersion,
                serverCompileDate,
                serverCompileTime,
                localVersion,
                localCompileDate: currentFirmwareVersion?.compile_date || '',
                localCompileTime: currentFirmwareVersion?.compile_time || ''
            });
        } else setOtaUpdateHint(null);
        Tianshan.otaPatch({release:{state:hasUpdate?'has-update':versionComparison<0?'downgrade':'no-update',
            localVersion,serverVersion,kind,size:formatSize(serverSize)}});
        return true;

    } catch (error) {
        if (isStale()) return false;
        console.error('Check for updates failed:', error);
        Tianshan.otaPatch({release:{state:'error',failure:describeFailure({op:'ota.check',error,write:false})}});
        return false;
    }
}

async function upgradeFromServer() {
    const serverUrl = document.getElementById('ota-server-input').value.trim();
    if (!serverUrl) {
        showToast(t('toast.otaServerNotSet'), 'error');
        return;
    }
    // 使用浏览器代理模式：浏览器下载固件后转发给 ESP32
    await upgradeViaProxy(serverUrl);
}

/**
 * 浏览器代理升级模式
 * 浏览器从 OTA 服务器下载固件，然后转发给 ESP32
 * 优势：ESP32 无需上网，只需要浏览器能访问 OTA 服务器
 */
function renderOtaOutcome(upgrade) {
    if (upgrade===otaUpgrade && upgrade.rows) Tianshan.otaProgress({rows:[...upgrade.rows]});
}

async function readOtaOutcome() {
    const upgrade = otaUpgrade;
    try {
        const {data} = requireApiSuccess(await api.call('ota.partitions', null, 'GET'), 'ota.partitions');
        if (upgrade !== otaUpgrade || upgrade.phase !== 'done') return;
        const running = data.running?.version || '—';
        const boot = data.boot?.version || '—';
        Tianshan.otaProgress({message:t('otaFlow.status',{running,boot})});
        if (data.next) Tianshan.otaPatch({slots:data});
    } catch (_) { if (upgrade === otaUpgrade) showToast(t('otaFlow.stateUnknownBody'), 'warning'); }
}

async function imageHash(bytes) {
    if (globalThis.crypto?.subtle) {
        const digest = await crypto.subtle.digest('SHA-256', bytes);
        return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('');
    }
    // On plain LAN HTTP Web Crypto may be unavailable. Load the bundled library only then.
    if (!window.sha256) await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = '/vendor/sha/sha256.min.js?v=' + window.TS_ASSET_VERSION;
        script.onload = resolve;
        script.onerror = reject;
        document.head.appendChild(script);
    });
    return window.sha256(bytes);
}

async function upgradeViaProxy(serverUrl) {
    const upgrade = beginOtaUpgrade('proxy', 'preflight');
    if (!upgrade) return;
    Tianshan.otaProgress({visible:true,title:t('ui.preparingUpgrade'),percent:'',
        size:t('ui.initializing'),message:serverUrl},true);
    Tianshan.otaPatch({release:undefined});
    const includeWww = Tianshan.otaChoice('url');
    const base = serverUrl.replace(/\/$/, '');
    const rows = upgrade.rows = ['pending',includeWww ? 'pending' : 'notSelected','notSavedThisTime'];
    const stage = label => {
        Tianshan.otaProgress({title:t(label),percent:'',size:'',message:'',width:'0%'});
        renderOtaOutcome(upgrade);
    };
    function stop(title, body, check = false) {
        if (otaUpgrade !== upgrade) return;
        if (rows[2] === 'pending') rows[2] = 'notSavedThisTime';
        stage('otaFlow.' + title);
        Tianshan.otaProgress({message:body,readable:check});
        finishOtaUpgrade(upgrade);
    }
    const images = [];
    let hashes, backup, web = false;
    try {
        stage('otaFlow.preflight');
        const info = requireApiSuccess(await api.call('ota.partitions', null, 'GET'),'ota.partitions').data;
        if (upgrade !== otaUpgrade) return;
        upgrade.direct = info.direct_upload === true;
        upgrade.slot = info.next?.label;
        if (info.reboot_pending) return stop('blocked', t('otaFlow.pendingReboot'), true);
        if (info.sd_busy) return stop('blocked', t('sdCard.reason_busy'), true);
        if (info.recovery_pending) return stop('blocked', t('otaFlow.rescuePending'));
        if (upgrade.direct && info.sd_mounted && info.recovery_pending !== false)
            return stop('blocked', t('otaFlow.rescueUnknown'), true);
        const mounted = upgrade.direct ? info.sd_mounted :
            requireApiSuccess(await api.call('storage.status', null, 'GET'),'storage.status').data?.sd?.mounted;
        if (typeof mounted !== 'boolean') return stop('blocked', t('otaFlow.sdUnknown'), true);
        if (!mounted) {
            if (!upgrade.direct) return stop('legacySdRequiredTitle',t('otaFlow.legacySdRequiredBody'));
            if (!await confirmAction(t('otaFlow.noCardBody'), {title:t('otaFlow.noCardTitle'),
                primary:t('otaFlow.continueUpgrade'),trapFocus:true})) return stop('cancelled', t('otaFlow.noChange'));
        }
        if (upgrade !== otaUpgrade) return;
        backup = upgrade.direct && mounted && includeWww && (Tianshan.otaChoice('backup'));
        rows[2] = backup ? 'pending' : !upgrade.direct ? 'legacyBackup' : mounted && includeWww ? 'skippedBackupDone' : 'notSavedThisTime';
        const release = checkedRelease?.url === serverUrl ? checkedRelease.info :
            await (await fetch(base + '/version', {cache:'no-store'})).json();
        if (upgrade !== otaUpgrade) return;
        const valid = (size, sha) => Number.isSafeInteger(size) && size > 0 && size <= 3 * 1024 * 1024 && /^[a-f0-9]{64}$/i.test(sha);
        if (!release.version || !valid(release.size, release.sha256) ||
            (includeWww && !valid(release.www_size, release.www_sha256)))
            return stop('blocked', t('otaFlow.badManifest'));
        if (includeWww && upgrade.direct && release.www_size !== info.www_capacity)
            return stop('blocked', t('otaFlow.badWebSize'));
        upgrade.expected = release.version;
        hashes = [release.sha256.toLowerCase(), release.www_sha256?.toLowerCase()];
        for (let i = 0; i < (includeWww ? 2 : 1); i++) {
            web = i === 1;
            const length = web ? release.www_size : release.size;
            rows[i] = 'downloading';
            stage(web ? 'otaPage.downloadingWebUI' : 'promptRepair.firmwareDownloading');
            const bytes = await downloadWithProgress(base + (web ? '/www.bin' : '/firmware'), loaded => {
                const value = Math.min(100, Math.round(loaded * 100 / length)) + '%';
                if (otaUpgrade === upgrade)
                    Tianshan.otaProgress({percent:value,width:value,size:formatSize(loaded)+' / '+formatSize(length)});
            },length);
            if (bytes.byteLength !== length || await imageHash(bytes) !== hashes[i]) {
                rows[i] = 'mismatch';
                return stop('blocked', t('otaFlow.hashMismatch'));
            }
            if (upgrade !== otaUpgrade) return;
            images.push(bytes);
            rows[i] = 'checked';
        }
    } catch (error) {
        rows[web ? 1 : 0] = 'notWritten';
        return stop('blocked', t('otaFlow.fetchFailed'));
    }
    return upload(0);

    async function retryWeb() {
        if (otaUpgrade !== upgrade || upgrade.phase !== 'done') return;
        const currentPage = capturePageValidity();
        upgrade.phase = 'www';
        Tianshan.otaProgress({retrying:true});
        try {
            await readOtaTarget(upgrade);
        } catch {
            finishOtaUpgrade(upgrade);
            if (otaUpgrade === upgrade && currentPage()) showToast(t('otaFlow.retryCheckFailed'), 'warning');
            return;
        } finally {
            if(otaUpgrade===upgrade)Tianshan.otaProgress({retrying:false});
        }
        if (otaUpgrade !== upgrade || !currentPage()) return finishOtaUpgrade(upgrade);
        Tianshan.otaProgress({retry:undefined,readable:false});
        if (backup && rows[2] !== 'backupFailed') rows[2] = 'pending';
        await upload(1);
    }

    async function upload(start) {
        try {
            for (let i = start; i < images.length; i++) {
                if (upgrade !== otaUpgrade) return;
                web = i === 1;
                upgrade.phase = web ? 'www' : 'app';
                rows[i] = 'uploading';
                stage(web ? 'otaPage.uploadingWebUI' : 'otaPage.uploadingFirmware');
                Tianshan.otaProgress({message:t('otaFlow.keepPower')});
                const args = upgrade.direct ? 'sha256=' + hashes[i] + (backup && rows[2] !== 'backupFailed' ? '&pair=' + hashes[0] : '') : '';
                const response = web ? await uploadWwwToDevice(images[i],args) : await uploadFirmwareToDevice(images[i],false,args);
                images[i] = null;
                rows[i] = 'written';
                if (response.data.backup === 'failed' || response.data.status === 'partial') rows[2] = 'backupFailed';
                else if (web && backup && response.data.backup === 'saved') rows[2] = 'saved';
                if (web) upgrade.wwwWritten = true;
                else upgrade.firmwareWritten = true;
                renderOtaOutcome(upgrade);
            }
            await completeOtaUpgrade(upgrade);
        } catch (error) {
            if (otaUpgrade !== upgrade) return;
            const timedOut = error.httpStatus === 408 && error.rawMessage === 'Request body timed out';
            const failed = error.data?.stage;
            const unknown = !timedOut && (error.uncertain || !error.httpStatus || (!failed && error.httpStatus >= 500));
            const blocked = {
                'OTA upload busy':'busy', storage_busy:'busy', webui_busy:'webui_busy',
                maintenance_locked:'locked', recovery_unknown:'rescueUnknown', recovery_pending:'rescuePending',
                ota_pending_reboot:'pendingReboot'
            }[error.rawMessage];
            const beforeWrite = timedOut || blocked || failed === 'webui_prepare' || failed === 'webui_unmount';
            rows[web ? 1 : 0] = unknown ? 'unconfirmed' : beforeWrite ? 'notWritten' : 'failed';
            if (unknown) return stop('stateUnknownTitle', t('otaFlow.stateUnknownBody'), true);
            const interrupted = /^webui_(erase|write|verify|mount|entry)$/.test(failed);
            if (web && upgrade.direct && (interrupted || beforeWrite)) {
                Tianshan.otaProgress({retry:retryWeb});
            }
            if (timedOut) return stop(web ? 'webTimeout' : 'uploadTimeoutTitle', t('otaFlow.uploadTimeoutBody'), true);
            if (blocked) return stop(web ? 'webNotWritten' : 'blocked', t('otaFlow.' + blocked), true);
            if (web) return stop(beforeWrite ? 'webNotWritten' : 'webuiInterruptedTitle', interrupted || beforeWrite
                ? t('otaFlow.webStopped', {version:upgrade.expected, stage:t('otaFlow.' + failed)})
                : t('otaFlow.webuiInterruptedBody'), true);
            stop('failed', failed === 'firmware_verify' ? t('otaFlow.invalidApp') : t('otaFlow.writeFailed'), true);
        }
    }
}

/**
 * 带进度的文件下载
 */
async function downloadWithProgress(url, onProgress, limit = 3 * 1024 * 1024) {
    const response = await fetch(url, {cache:'no-store'}).catch(() => { throw pageFailure('ota_server_unreachable'); });
    if (!response.ok) {
        throw pageFailure('ota_server_http', {status: response.status});
    }

    const contentLength = response.headers.get('content-length');
    const total = contentLength ? parseInt(contentLength, 10) : 0;

    const reader = response.body.getReader();
    const chunks = [];
    let loaded = 0;

    while (true) {
        const { done, value } = await reader.read().catch(() => { throw pageFailure('ota_download_interrupted'); });
        if (done) break;

        if (loaded + value.length > limit) {
            await reader.cancel();
            throw pageFailure('ota_download_interrupted');
        }
        chunks.push(value);
        loaded += value.length;

        if (onProgress) {
            onProgress(loaded, total);
        }
    }

    // 合并所有块
    const result = new Uint8Array(loaded);
    let position = 0;
    for (const chunk of chunks) {
        result.set(chunk, position);
        position += chunk.length;
    }

    return result.buffer;
}

/**
 * 上传固件到设备
 */
async function uploadFirmwareToDevice(firmwareData, autoReboot = false, args = '') {
    return uploadImageToDevice(getApiUrl(`/ota/firmware?auto_reboot=${autoReboot}${args ? '&' + args : ''}`), firmwareData, 'ota.firmware');
}

/**
 * 上传 WebUI 到设备
 */
async function uploadWwwToDevice(wwwData, args = '') {
    return uploadImageToDevice(getApiUrl('/ota/www' + (args ? '?' + args : '')), wwwData, 'ota.www');
}

// Sends an image to the device. Throws an ApiOperationError: with the device's own words when it did not take the image,
// or an unconfirmed one when the connection broke before the answer came.
async function uploadImageToDevice(url, body, operation) {
    try {
        const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream', ...(api.token ? {Authorization: `Bearer ${api.token}`} : {}) },
            body
        });
        const result = await response.json();
        if ((response.ok && result.status === 'success') ||
            (result.status === 'partial' && result.flash_written === true)) return { success: true, data: result };
        throw new ApiOperationError({code:7, message:result?.message || result?.error || '', data:result}, operation, {httpStatus:response.status});
    } catch (error) {
        if (error instanceof ApiOperationError) throw error;
        throw new ApiOperationError({ code: 10 }, operation, { kind: 'network', uncertain: true });
    }
}

// 导出全局函数

export {
    confirmRollback, formatSize, loadOtaPage, setOtaUpdateHint, startWwwOta, syncSysOtaBadge,
    upgradeFromServer, validateOta
}
