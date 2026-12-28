import { closeFilesModalLayer, openFilesModalLayer, revokeAllFileThumbUrls } from "./dialogs.js"
import { applySdMountState, renderFilesSidebar } from "./images.js"
import { mountSdCard, refreshFilesPage, selectedFiles, setSdView } from "./directory.js"
import { navigateToPath } from "./preview.js"
import { updateUploadDestinationUI } from "./uploads.js"
import { maintenanceLocked } from "../security/account.js"
import { showToast } from "../shared/feedback.js"

// =========================================================================
//                         文件管理页面
// =========================================================================

const FILES_DEFAULT_PATH = '/sdcard/images';
let currentFilePath = FILES_DEFAULT_PATH;
let filesViewMode = 'grid';
let filesSessionToken = 0;
let filesSummarySeq = 0;
let filesUploadBusyToken = 0;
let filesBatchDeleteToken = 0;
let sdInflightWriteCount = 0;
let filesPreviewGeneration = 0;
let filesPreviewObjectUrl = null;
let filesPreviewPauseRelease = null;
let filesThumbGeneration = 0;
let filesThumbQueueEpoch = 0;
let filesThumbPauseCount = 0;
let filesThumbActive = 0;
let filesThumbQueue = [];
let filesThumbObserver = null;
let filesPageCleanup = null;
let filesLanguageReloadState = null;
let filesUploadItemSeq = 0;
let filesUploadSession = null;
let filesMkdirSeq = 0;
let filesMkdirSession = null;
let filesRenameSeq = 0;
let filesRenameSession = null;
const filesDropState = {
    depth: 0,
    active: false,
    invalidated: false,
    path: null,
    gen: 0,
    mountEpoch: 0
};
const filesModalStack = [];
let filesModalCapturedAppInert = null;
let filesModalTrapAttached = false;
const FILES_BODY_MODAL_IDS = ['upload-modal', 'newfolder-modal', 'rename-modal', 'file-preview-modal'];
const filesThumbUrls = new Map();
const filesThumbInflight = new Set();
const filesPendingConfirms = new Set();
const FILES_THUMB_MAX_AUTO_BYTES = 131072; // 128 KiB initial traffic budget
const FILES_PREVIEW_TEXT_MAX_BYTES = 8192;  // storage.read backend hard limit
const FILES_UPLOAD_MAX_BYTES = 16 * 1024 * 1024; // 16 MiB backend upload limit

const sdMountState = {
    mounted: null,   // true | false | null (unknown)
    epoch: 0,
    statusGen: 0,
    busy: false
};

let directoryGeneration = 0;
let sdViewState;
setSdView('idle');

let refreshCandidateSelection = null; // { path, sessionToken, mountEpoch, items: Map<path, type> }

const spiffsState = {
    path: '/spiffs',
    generation: 0,
    open: false,
    loaded: false,
    loading: false
};

const sdInitUI = (() => {
    const PHASES = ['prepare', 'format', 'mount', 'fill', 'verify'];

    const uiState = {
        inspect: null,
        inspecting: null,
        inspectUnsupported: false,
        pollTimer: null,
        formatView: 'confirm', // 'confirm' | 'running' | 'result' | 'disconnected'
        fillBusy: false,
        fillResult: null,
        lastError: null
    };

    const st = (key, vars) => t('sdCard.' + key, vars);
    function fmtCapacity(bytes) {
        if (!Number.isFinite(bytes) || bytes < 0) return '—';
        if (bytes >= 1e9) return (bytes / 1e9).toFixed(1) + ' GB';
        if (bytes >= 1e6) return (bytes / 1e6).toFixed(1) + ' MB';
        if (bytes >= 1e3) return (bytes / 1e3).toFixed(1) + ' KB';
        return bytes + ' B';
    }

    function stopPolling() {
        if (uiState.pollTimer) {
            clearTimeout(uiState.pollTimer);
            uiState.pollTimer = null;
        }
    }

    function isEndpointNotFoundError(err) {
        if (!err) return false;
        return err.httpStatus === 404 || (err.code === 2 && /not found/i.test(err.rawMessage || err.message || ''));
    }


    function dispose() {
        stopPolling();
        uiState.inspect = null;
        uiState.fillBusy = false;
        uiState.inspecting = null;
        document.querySelectorAll('.sd-dialog').forEach(closeCardDialog);
    }
    function legacy() {
        uiState.inspectUnsupported = true;
        dispose();
        applySdMountState(sdMountState.mounted, {force:true});
        renderFilesSidebar();
    }
    function reason(code) {
        return i18n.complete('sdCard.reason_' + code, {}) ? st('reason_' + code) : st('reason_io_error');
    }

    function positionPopoverFallback(trigger, menu) {
        if (typeof CSS !== 'undefined' && CSS.supports && CSS.supports('position-area', 'block-end')) return;
        const r = trigger.getBoundingClientRect();
        const mw = menu.offsetWidth || 220;
        const mh = menu.offsetHeight || 130;
        let left = r.right - mw;
        if (left < 12) left = Math.max(12, r.left);
        if (left + mw > window.innerWidth - 12) left = window.innerWidth - mw - 12;
        let top = r.bottom + 6;
        if (top + mh > window.innerHeight - 12) top = Math.max(12, r.top - mh - 6);
        menu.style.left = `${Math.round(left)}px`;
        menu.style.top = `${Math.round(top)}px`;
    }

    function enhanceStorageControls(){
        if(!document.getElementById('storage-controls')||!api.isAdmin()||uiState.inspectUnsupported)return;
        const {mounted,busy}=sdMountState;
        const info=uiState.inspect;
        const locked=maintenanceLocked||!!info?.maintenance_locked;
        const cap=info?.capacity_bytes?fmtCapacity(info.capacity_bytes):null;
        const meta=cap?(mounted?st('menuCardMeta',{fs:info.filesystem||'FAT32',cap}):st('menuCardUnmounted',{cap})):null;
        Tianshan.fileTools({storage:{mounted,busy,locked,meta,legacy:false,
            format:api.isRoot()&&(mounted||info?.media_state==='filesystem_unavailable'),
            canFormat:!locked&&(mounted||info?.actions?.format)}});
    }

    function renderEnhancedUnmounted(listContainer) {
        if (!listContainer) return;
        const info = uiState.inspect;

        const recheck={key:'triggerUnmountedInspect',label:st('recheckBtn'),icon:'ri-refresh-line',run:()=>sdInitUI.triggerUnmountedInspect()};
        if(uiState.inspecting)return Tianshan.setDirectory({card:true,title:st('checkingCard')});
        if(info?.media_state==='filesystem_unavailable'){
            const chips=[st('hwCapacity',{cap:fmtCapacity(info.capacity_bytes)}),st('hwFsUnknown')];
            if(info.card_id)chips.push(st('hwId',{id:info.card_id}));
            return Tianshan.setDirectory({card:true,title:st('blankTitle'),desc:st('blankDesc'),tone:'warn',icon:'ri-sd-card-line',chips,
                permission:!api.isRoot()?st('reason_permission_denied'):undefined,
                warning:api.isRoot()&&info.maintenance_locked?st('formatLockedBanner'):undefined,
                actions:[{id:'sd-unmounted-format-btn',primary:true,icon:'ri-eraser-line',label:st('blankFormatBtn'),disabled:!info.actions?.format,run:()=>sdInitUI.openFormatDialog()},recheck]});
        }
        if(info?.media_state==='no_response')return Tianshan.setDirectory({card:true,tone:'bad',icon:'ri-error-warning-line',title:st('noCardTitle'),desc:st('noCardDesc'),actions:[recheck]});
        Tianshan.setDirectory({card:true,title:t('filePage.sdCardNotMounted'),desc:t('filePage.sdUnmountedDesc'),icon:'ri-hard-drive-line',
            actions:[{primary:true,label:t('filePage.mountSdCard'),icon:'ri-sd-card-line',run:()=>mountSdCard()},{...recheck,label:st('unmountedCheckBtn'),icon:'ri-tools-line'}]});
    }

    // The requesting element owns the reply. Closing it discards the read.
    async function inspectCard(view) {
        const owner = filesSessionToken;
        uiState.inspecting = view;
        try {
            const reply = await api.call('storage.sd.inspect', sdMountState.mounted ? null : {probe:1}, 'GET');
            if (owner !== filesSessionToken || uiState.inspecting !== view) return;
            return requireApiSuccess(reply, 'storage.sd.inspect').data;
        } catch (err) {
            if (owner !== filesSessionToken || uiState.inspecting !== view) return;
            if (isEndpointNotFoundError(err)) legacy();
            else showToast(err.message || t('common.error'), 'error');
        } finally {
            if (uiState.inspecting === view) uiState.inspecting = null;
        }
    }

    function showInspection(info, action, dlg) {
        if (info.operation?.running && info.operation.mode === 'format') {
            const sheet = dlg || cardDialog('sd-format-dialog');
            Tianshan.cardState({id:'sd-format-dialog'});
            uiState.formatView = 'running';
            renderPreparation(sheet);
            beginFormatPolling(sheet);
            return;
        }
        if (dlg && info.actions?.[action]) {
            renderPreparation(dlg);
            (dlg.querySelector('#sd-fill-submit:not(:disabled)') || dlg.querySelector('#sd-fmt-cancel, #sd-fill-cancel'))?.focus();
            return;
        }
        if (dlg) closeCardDialog(dlg);
        const state = info.operation?.running ? 'busy' : info.media_state;
        if (state === 'mountable') return showToast(st('mountable'), 'info');
        if (!['mounted','filesystem_unavailable','no_response','unmounted'].includes(state))
            return showToast(reason(state), 'warning');
        if (action === 'inspect') {
            if (state === 'mounted') return refreshFilesPage();
            return;
        }
        showToast(st(action === 'fill' ? 'reason_not_mounted' :
            info.maintenance_locked ? 'menuLockedHint' : 'cannotFormat'), 'warning');
    }

    async function openCard(action) {
        if (uiState.inspectUnsupported || uiState.inspecting) return;
        uiState.inspect = uiState.fillResult = uiState.lastError = null;
        uiState.fillBusy = false;
        uiState.formatView = 'confirm';
        const dlg = action === 'inspect' ? null : cardDialog('sd-' + action + '-dialog');
        const view = dlg || document.getElementById('file-list');
        const pending = inspectCard(view);
        if (!dlg) renderEnhancedUnmounted(view);
        else renderPreparation(dlg);
        const info = await pending;
        if (!view.isConnected || uiState.inspectUnsupported) return;
        uiState.inspect = info;
        if (!dlg) {
            renderEnhancedUnmounted(view);
            enhanceStorageControls();
        }
        if (info) return showInspection(info, action, dlg);
        if (dlg) closeCardDialog(dlg);
    }

    function closeCardDialog(dlg) {
        if (uiState.inspecting === dlg) uiState.inspecting = null;
        stopPolling();
        closeFilesModalLayer(dlg);
        if(dlg.isConnected)Tianshan.cardState(null);
    }

    function cardDialog(id) {
        const previous=document.querySelector('.sd-dialog');
        if(previous)closeCardDialog(previous);
        Tianshan.cardState({id});
        return document.getElementById(id);
    }

    function renderPreparation(dlg) {
        if(!dlg.isConnected)return;
        const info=uiState.inspect;
        const updating=uiState.formatView==='running'&&dlg.querySelector('#sd-fmt-hide');
        Tianshan.cardState({
            info,view:uiState.formatView,lastError:uiState.lastError,busy:uiState.fillBusy,result:uiState.fillResult,
            phases:PHASES,reason,capacity:fmtCapacity,
            close:()=>{if(!uiState.fillBusy)closeCardDialog(dlg)},
            done:()=>{closeCardDialog(dlg);return refreshFilesPage()},
            fill:()=>runFillOperation(dlg),
            format:()=>startFormatOperation(dlg),
            recheck:()=>checkFormat(dlg),
            root:()=>{closeCardDialog(dlg);navigateToPath('/sdcard')},
            resume:async()=>{
                closeCardDialog(dlg);
                if(info?.operation?.failed_phase==='mount')return mountSdCard();
                const session=filesSessionToken;
                await refreshFilesPage();
                if(session===filesSessionToken)return openCard('fill');
            }
        });
        if(!updating)openFilesModalLayer(dlg,{initialFocus:dlg.querySelector('#sd-fill-done,#sd-fmt-open-root,#sd-fmt-go-fill')||'#sd-fmt-cancel'});
    }

    async function runFillOperation(dlg) {
        if (uiState.fillBusy || !uiState.inspect?.actions?.fill) return;
        uiState.fillBusy = true;
        renderPreparation(dlg);
        try {
            const id = uiState.inspect.card_id;
            const reply = await api.call('storage.sd.prepare', {mode:'fill', card_id:id}, 'POST');
            const op = requireApiSuccess(reply, 'storage.sd.prepare').data.operation;
            if (!dlg.isConnected) return;
            if (!op?.seq || op.running || op.card_id !== id || op.mode !== 'fill')
                throw new Error(st('unknown'));
            uiState.fillResult = op;
        } catch (err) {
            if (isEndpointNotFoundError(err)) { legacy(); return; }
            if (dlg.isConnected) { closeCardDialog(dlg); showToast(err.uncertain ? st('unknown') : err.message, 'error'); }
        } finally {
            if (dlg.isConnected) {
                uiState.fillBusy = false;
                renderPreparation(dlg);
            }
        }
    }

    async function startFormatOperation(dlg) {
        const info = uiState.inspect;
        if (!info?.actions?.format || uiState.formatView !== 'confirm') return;
        const card_id = info.card_id;
        uiState.formatView = 'running';
        info.operation = null;
        renderPreparation(dlg);
        try {
            const reply = await api.call('storage.sd.prepare', { mode:'format', card_id, confirm_erase:true }, 'POST');
            const op = requireApiSuccess(reply,'storage.sd.prepare').data.operation;
            if (!dlg.isConnected || uiState.inspect !== info) return;
            if (!op?.seq || op.card_id !== card_id || op.mode !== 'format') throw new Error(st('unknown'));
            info.operation = op;
            renderPreparation(dlg);
            beginFormatPolling(dlg);
        } catch (err) {
            if (!dlg.isConnected) return;
            if (isEndpointNotFoundError(err)) { legacy(); return; }
            uiState.lastError = err.message;
            uiState.formatView = err.uncertain || !err.httpStatus ? 'disconnected' : 'result';
            renderPreparation(dlg);
        }
    }

    async function checkFormat(dlg) {
        const info = uiState.inspect;
        const seq = info?.operation?.seq;
        try {
            const response = await api.call('storage.sd.inspect', {status:1}, 'GET');
            const op = requireApiSuccess(response,'storage.sd.inspect').data.operation;
            if (!dlg.isConnected || uiState.inspect !== info) return;
            if (!op || (seq ? op.seq !== seq : !op.running) || op.card_id !== (info.operation?.card_id || info.card_id) || op.mode !== 'format') {
                closeCardDialog(dlg);
                await refreshFilesPage();
                showToast(st('unknown'), 'warning');
                return;
            }
            if (op.running && uiState.formatView === 'running' && op.phase === info.operation?.phase) {
                beginFormatPolling(dlg);
                return;
            }
            info.operation = op;
            uiState.formatView = op.running ? 'running' : 'result';
            if (op.running) beginFormatPolling(dlg);
            else {
                sdMountState.epoch++;
                selectedFiles.clear();
                refreshCandidateSelection = null;
                revokeAllFileThumbUrls();
                void refreshFilesPage();
            }
        } catch (err) {
            if (!dlg.isConnected || uiState.inspect !== info) return;
            if (isEndpointNotFoundError(err)) { legacy(); return; }
            uiState.formatView = 'disconnected';
        }
        renderPreparation(dlg);
    }
    function beginFormatPolling(dlg) {
        stopPolling();
        if (dlg.isConnected) uiState.pollTimer = setTimeout(() => checkFormat(dlg), 1000);
    }
    return {enhanceStorageControls, renderEnhancedUnmounted, dispose, legacyMode: () => uiState.inspectUnsupported,
        triggerUnmountedInspect: () => openCard('inspect'), openFillDialog: () => openCard('fill'),
        openFormatDialog: () => openCard('format')};
})();

const FILES_QUICK_DIRS = [
    { path: '/sdcard/images', icon: 'ri-image-line', label: () => t('files.dirImages'), desc: () => t('filePage.dirImagesDesc') },
    { path: '/sdcard/fonts', icon: 'ri-text', label: () => t('files.dirFonts'), desc: () => t('filePage.dirFontsDesc') },
    { path: '/sdcard/config', icon: 'ri-settings-line', label: () => t('files.dirConfig'), desc: () => t('filePage.dirConfigDesc') },
    { path: '/sdcard/logs', icon: 'ri-file-list-line', label: () => t('files.dirLogs'), desc: () => t('filePage.dirLogsDesc') },
    { path: '/sdcard/backups', icon:'ri-backup-line', label:()=>t('sdCard.dirBackups'), desc:()=>t('sdCard.dirBackupsDesc') },
    { path: '/sdcard/recovery', icon: 'ri-box-3-line', label: () => t('sdCard.dirRecoveryNewLabel'), desc: () => t('sdCard.dirRecoveryNewDesc') }
];

function normalizeFilePath(path) {
    if (!path || typeof path !== 'string') return '/sdcard';
    let cleaned = path.replace(/\/+/g, '/');
    if (cleaned.length > 1 && cleaned.endsWith('/')) cleaned = cleaned.slice(0, -1);
    return cleaned || '/sdcard';
}

function isSpiffsPath(path) {
    const p = normalizeFilePath(path);
    return p === '/spiffs' || p.startsWith('/spiffs/');
}

function isManagedAutomationPath(path) {
    const p = normalizeFilePath(path).toLowerCase();
    return p === '/sdcard/config/automation' || p.startsWith('/sdcard/config/automation/');
}

function isProtectedDeleteOrRenamePath(path) {
    const p = normalizeFilePath(path).toLowerCase();
    if (p === '/' || p === '/sdcard' || p === '/spiffs' || p.startsWith('/spiffs/')) return true;
    if (p === '/sdcard/config') return true;
    return isManagedAutomationPath(p);
}

function isPrivateSdPath(path) {
    const p = normalizeFilePath(path).toLowerCase();
    return p === '/sdcard/config' || p.startsWith('/sdcard/config/')
        || p === '/sdcard/pki' || p.startsWith('/sdcard/pki/')
        || p === '/sdcard/ssh' || p.startsWith('/sdcard/ssh/');
}

function getFilesUserKey() {
    return `${api?.username || ''}:${api?.level || ''}`;
}

function captureFilesLanguageReloadState() {
    const hash = (typeof window !== 'undefined' && window.location && window.location.hash) ? window.location.hash.slice(1).split('?')[0] : '';
    if (hash !== '/files' || !document.querySelector('.page-files') || !api?.isLoggedIn?.()) {
        filesLanguageReloadState = null;
        return;
    }
    filesLanguageReloadState = {
        userKey: getFilesUserKey(),
        path: normalizeFilePath(currentFilePath),
        viewMode: filesViewMode === 'grid' ? 'grid' : 'list'
    };
}

function canRenderSdWriteControls(path) {
    const p = normalizeFilePath(path);
    if (!api.isAdmin()) return false;
    if (sdMountState.mounted !== true) return false;
    if (isSpiffsPath(p) || isManagedAutomationPath(p)) return false;
    return p === '/sdcard' || p.startsWith('/sdcard/');
}

function canWriteSdPath(path) {
    return canRenderSdWriteControls(path) && !sdMountState.busy;
}

function canStartSdWriteUi(path) {
    const p = normalizeFilePath(path);
    if (!canWriteSdPath(p)) return false;
    if (sdViewState.path !== p) return false;
    return sdViewState.state === 'ready' || sdViewState.state === 'empty' || sdViewState.state === 'missing';
}

function canWriteSdUi(path) {
    return canStartSdWriteUi(path);
}

function canIssueSdWrite(targetPath, expectedMountEpoch, { protectDeleteOrRename = false } = {}) {
    const p = normalizeFilePath(targetPath);
    if (!canWriteSdPath(p)) return false;
    if (expectedMountEpoch !== null && expectedMountEpoch !== undefined && sdMountState.epoch !== expectedMountEpoch) {
        return false;
    }
    if (protectDeleteOrRename && isProtectedDeleteOrRenamePath(p)) return false;
    return true;
}

function syncStorageControls() {
    const {mounted}=sdMountState;
    const controlsContainer = document.getElementById('storage-controls');
    if (controlsContainer) {
        if (api.isAdmin() && !sdInitUI.legacyMode()) {
            sdInitUI.enhanceStorageControls();
        } else Tianshan.fileTools({storage:api.isAdmin()?{mounted,busy:sdMountState.busy,legacy:true}:undefined});
    }
}

function syncFilesWriteControls() {
    syncStorageControls();
    const listRoot = document.getElementById('file-list');
    if (listRoot && typeof listRoot.querySelectorAll === 'function') {
        const blockRowWrites = sdMountState.busy || sdMountState.mounted !== true || !api.isAdmin();
        Tianshan.blockDirectoryWrites(blockRowWrites);
        // The SDK toolbar exposes aria-disabled for roving focus. A storage
        // lock also requires the native disabled flag on mutation buttons.
        listRoot.querySelectorAll('.btn-rename, .btn-delete, .btn-create-missing, .btn-empty-upload').forEach(btn => {
            btn.disabled = blockRowWrites;
        });
    }
    const batchDel = document.getElementById('batch-delete-btn');
    if (batchDel) {
        batchDel.hidden = !canStartSdWriteUi(currentFilePath);
        batchDel.disabled = !!sdMountState.busy;
    }
    if (filesUploadSession) {
        updateUploadDestinationUI();
    }
}

async function runSdWrite(fn) {
    sdInflightWriteCount++;
    syncFilesWriteControls();
    try {
        return await fn();
    } finally {
        sdInflightWriteCount = Math.max(0, sdInflightWriteCount - 1);
        syncFilesWriteControls();
    }
}

function getFilesModalFocusables(modal) {
    if (!modal || typeof modal.querySelectorAll !== 'function') return [];
    const sel = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    return Array.from(modal.querySelectorAll(sel)).filter(el => {
        if (el.hidden || el.closest?.('.hidden, [hidden], [inert]')) return false;
        if (typeof getComputedStyle === 'function') {
            const st = getComputedStyle(el);
            if (st.display === 'none' || st.visibility === 'hidden') return false;
        }
        return true;
    });
}

function handleFilesModalTabTrap(e) {
    if (e.key !== 'Tab' || e.defaultPrevented || filesModalStack.length === 0) return;
    if (document.querySelector('[data-glass-skip][role=dialog], [data-glass-skip][role=alertdialog], [data-glass-popup][data-open]')) return;
    const top = filesModalStack[filesModalStack.length - 1];
    if (!top || !top.modal || !top.modal.isConnected) return;
    const focusables = getFilesModalFocusables(top.modal);
    if (!focusables.length) {
        e.preventDefault();
        top.modal.focus?.();
        return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (!top.modal.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
    }
    if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
    } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
    }
}

function syncFilesModalInert() {
    const app = document.getElementById('app');
    if (filesModalStack.length === 0) {
        if (filesModalCapturedAppInert !== null && app) {
            app.inert = filesModalCapturedAppInert;
            filesModalCapturedAppInert = null;
        }
        if (filesModalTrapAttached && typeof document.removeEventListener === 'function') {
            document.removeEventListener('keydown', handleFilesModalTabTrap, true);
            filesModalTrapAttached = false;
        }
        return;
    }
    if (filesModalCapturedAppInert === null && app) {
        filesModalCapturedAppInert = !!app.inert;
    }
    if (app) app.inert = true;
    const top = filesModalStack[filesModalStack.length - 1];
    filesModalStack.forEach(entry => {
        if (entry.modal) entry.modal.inert = entry !== top;
    });
    if (!filesModalTrapAttached && typeof document.addEventListener === 'function') {
        document.addEventListener('keydown', handleFilesModalTabTrap, true);
        filesModalTrapAttached = true;
    }
}

function setCurrentFilePathState(next){ currentFilePath=next; return next; }

function setFilesViewModeState(next){ filesViewMode=next; return next; }

function setFilesSessionTokenState(next){ filesSessionToken=next; return next; }

function setFilesSummarySeqState(next){ filesSummarySeq=next; return next; }

function setFilesUploadBusyTokenState(next){ filesUploadBusyToken=next; return next; }

function setFilesBatchDeleteTokenState(next){ filesBatchDeleteToken=next; return next; }

function setFilesPreviewGenerationState(next){ filesPreviewGeneration=next; return next; }

function setFilesPreviewObjectUrlState(next){ filesPreviewObjectUrl=next; return next; }

function setFilesPreviewPauseReleaseState(next){ filesPreviewPauseRelease=next; return next; }

function setFilesThumbGenerationState(next){ filesThumbGeneration=next; return next; }

function setFilesThumbQueueEpochState(next){ filesThumbQueueEpoch=next; return next; }

function setFilesThumbPauseCountState(next){ filesThumbPauseCount=next; return next; }

function setFilesThumbActiveState(next){ filesThumbActive=next; return next; }

function setFilesThumbQueueState(next){ filesThumbQueue=next; return next; }

function setFilesThumbObserverState(next){ filesThumbObserver=next; return next; }

function setFilesPageCleanupState(next){ filesPageCleanup=next; return next; }

function setFilesLanguageReloadState(next){ filesLanguageReloadState=next; return next; }

function setFilesUploadItemSeqState(next){ filesUploadItemSeq=next; return next; }

function setFilesUploadSessionState(next){ filesUploadSession=next; return next; }

function setFilesMkdirSeqState(next){ filesMkdirSeq=next; return next; }

function setFilesMkdirSessionState(next){ filesMkdirSession=next; return next; }

function setFilesRenameSeqState(next){ filesRenameSeq=next; return next; }

function setFilesRenameSessionState(next){ filesRenameSession=next; return next; }

function setDirectoryGenerationState(next){ directoryGeneration=next; return next; }

function setSdViewState(next){ sdViewState=next; return next; }

function setRefreshCandidateSelectionState(next){ refreshCandidateSelection=next; return next; }

export {
    FILES_BODY_MODAL_IDS, FILES_DEFAULT_PATH, FILES_PREVIEW_TEXT_MAX_BYTES, FILES_QUICK_DIRS,
    FILES_THUMB_MAX_AUTO_BYTES, FILES_UPLOAD_MAX_BYTES, canIssueSdWrite, canRenderSdWriteControls,
    canStartSdWriteUi, canWriteSdPath, canWriteSdUi, captureFilesLanguageReloadState, currentFilePath,
    directoryGeneration, filesBatchDeleteToken, filesDropState, filesLanguageReloadState, filesMkdirSeq,
    filesMkdirSession, filesModalCapturedAppInert, filesModalStack, filesModalTrapAttached,
    filesPageCleanup, filesPendingConfirms, filesPreviewGeneration, filesPreviewObjectUrl,
    filesPreviewPauseRelease, filesRenameSeq, filesRenameSession, filesSessionToken, filesSummarySeq,
    filesThumbActive, filesThumbGeneration, filesThumbInflight, filesThumbObserver,
    filesThumbPauseCount, filesThumbQueue, filesThumbQueueEpoch, filesThumbUrls, filesUploadBusyToken,
    filesUploadItemSeq, filesUploadSession, filesViewMode, getFilesModalFocusables, getFilesUserKey,
    handleFilesModalTabTrap, isManagedAutomationPath, isPrivateSdPath, isProtectedDeleteOrRenamePath,
    isSpiffsPath, normalizeFilePath, refreshCandidateSelection, runSdWrite, sdInflightWriteCount,
    sdInitUI, sdMountState, sdViewState, setCurrentFilePathState, setDirectoryGenerationState,
    setFilesBatchDeleteTokenState, setFilesLanguageReloadState, setFilesMkdirSeqState,
    setFilesMkdirSessionState, setFilesPageCleanupState, setFilesPreviewGenerationState,
    setFilesPreviewObjectUrlState, setFilesPreviewPauseReleaseState, setFilesRenameSeqState,
    setFilesRenameSessionState, setFilesSessionTokenState, setFilesSummarySeqState,
    setFilesThumbActiveState, setFilesThumbGenerationState, setFilesThumbObserverState,
    setFilesThumbPauseCountState, setFilesThumbQueueEpochState, setFilesThumbQueueState,
    setFilesUploadBusyTokenState, setFilesUploadItemSeqState, setFilesUploadSessionState,
    setFilesViewModeState, setRefreshCandidateSelectionState, setSdViewState, spiffsState,
    syncFilesModalInert, syncFilesWriteControls, syncStorageControls
}
