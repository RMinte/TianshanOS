import { capturePageValidity } from "../config/store.js"
import { refreshInterval } from "../session/connection.js"
import {
    FILES_THUMB_MAX_AUTO_BYTES, canIssueSdWrite, canRenderSdWriteControls, canStartSdWriteUi,
    canWriteSdUi, currentFilePath, directoryGeneration, filesBatchDeleteToken, filesDropState,
    filesLanguageReloadState, filesRenameSession, filesSessionToken, filesSummarySeq,
    filesUploadBusyToken, filesViewMode, getFilesUserKey, isPrivateSdPath,
    isProtectedDeleteOrRenamePath, isSpiffsPath, normalizeFilePath, refreshCandidateSelection,
    runSdWrite, sdInflightWriteCount, sdInitUI, sdMountState, sdViewState, setCurrentFilePathState,
    setDirectoryGenerationState, setFilesBatchDeleteTokenState, setFilesLanguageReloadState,
    setFilesPageCleanupState, setFilesSummarySeqState, setFilesViewModeState,
    setRefreshCandidateSelectionState, setSdViewState, spiffsState, syncFilesWriteControls
} from "./session.js"
import {
    classifyFileEntry, classifyStorageListError, confirmFilesAction, disposeFilesPageResources,
    findQuickDir, invalidateDropSession, isImageFileName, isTextPreviewFileName, mountFilesBodyModals,
    pauseThumbQueue, resetDropState, resetFilesSessionState, revokeAllFileThumbUrls
} from "./dialogs.js"
import {
    applySdMountState, loadOrRetryThumb, renderFilesSidebar, setupGalleryThumbObserver,
    updateFilesContextStrip, updateFilesHeaderActions
} from "./images.js"
import {
    formatFileSize, loadStorageStatus, navigateToPath, openFileQuickLook, updateBreadcrumb
} from "./preview.js"
import {
    deleteFile, downloadFile, handleFileSelect, showRenameDialog, showUploadDialog
} from "./uploads.js"
import { failureText, reportFailure, showToast } from "../shared/feedback.js"

function renderSpiffsFoldSection() {
    const host = document.getElementById('files-spiffs-host');
    if (!host) return;
    Tianshan.setFlash(null);
    if(!api.isAdmin())return;
    Tianshan.setFlash({path:spiffsState.path,open:spiffsState.open,refresh:()=>loadSpiffsDirectory(spiffsState.path),
        toggle(open){
            spiffsState.open=open;
            Tianshan.setFlash({open});
            if(open&&!spiffsState.loaded&&!spiffsState.loading)loadSpiffsDirectory(spiffsState.path);
        }});
}

async function loadSpiffsDirectory(path = '/spiffs') {
    const targetPath = normalizeFilePath(path);
    if (!isSpiffsPath(targetPath)) return { stale: true };
    const generation = ++spiffsState.generation;
    const sessionToken = filesSessionToken;
    spiffsState.path = targetPath;
    spiffsState.loading = true;
    const container = document.getElementById('spiffs-file-list');
    if (!container) {
        spiffsState.loading = false;
        return { stale: true };
    }

    const isCurrent = () => generation === spiffsState.generation && spiffsState.path === targetPath && sessionToken === filesSessionToken && document.getElementById('spiffs-file-list') === container;
    Tianshan.setFlash({path:targetPath,note:t('common.loading'),rows:undefined});
    try {
        const result = requireApiSuccess(await api.storageList(targetPath), 'storage.list');
        if (!isCurrent()) return { stale: true };
        spiffsState.loaded = true;
        spiffsState.loading = false;
        const entries = (result.data?.entries || []).slice().sort((a, b) => {
            if (a.type === 'dir' && b.type !== 'dir') return -1;
            if (a.type !== 'dir' && b.type === 'dir') return 1;
            return a.name.localeCompare(b.name);
        });
        Tianshan.setFlash({note:entries.length?undefined:t('filePage.emptyFolder'),
            rows:entries.map(entry=>fileRow(targetPath,entry,false,true,true))});
        return { refreshed:true };
    } catch (e) {
        if (!isCurrent()) return { stale: true };
        spiffsState.loading = false;
        const kind = classifyStorageListError(e, targetPath, true);
        const msg = kind === 'forbidden'
            ? t('filePage.adminRequired')
            : failureText({ op: 'file.list', error: e, endpoint: 'storage.list', write: false });
        Tianshan.setFlash({note:msg});
        return { error: e };
    }
}

function setFilesViewMode(mode) {
    if (mode !== 'grid' && mode !== 'list') return;
    if (filesViewMode === mode) return;
    if (sdViewState.state !== 'ready' || sdViewState.path !== currentFilePath || sdViewState.generation !== directoryGeneration) {
        return;
    }
    setFilesViewModeState(mode);
    revokeAllFileThumbUrls();
    updateFilesHeaderActions();
    const listContainer = document.getElementById('file-list');
    if (listContainer && sdViewState.entries.length) {
        renderSdEntries(listContainer, sdViewState.path, sdViewState.entries);
    }
}

function setupPanelDragAndDrop(pageCurrent) {
    const zone = document.getElementById('files-drop-zone');
    const mask = document.getElementById('files-drop-mask');
    const isFileDrag = (e) => {
        const types = e.dataTransfer && e.dataTransfer.types;
        return types && Array.from(types).includes('Files');
    };

    const onDocDragOver = (e) => {
        if (!pageCurrent() || !isFileDrag(e)) return;
        e.preventDefault();
    };
    const onDocDrop = (e) => {
        if (!pageCurrent() || !isFileDrag(e)) return;
        e.preventDefault();
        resetDropState();
        if (e.target && e.target.closest && e.target.closest('#upload-area')) return;
        if (e.target && e.target.closest && e.target.closest('#files-drop-zone')) return;
        showToast(t('filePage.dropNotAllowed'), 'warning');
    };
    const onWindowBlur = () => resetDropState();

    document.addEventListener('dragover', onDocDragOver);
    document.addEventListener('drop', onDocDrop);
    window.addEventListener('blur', onWindowBlur);

    if (zone && mask) {
        zone.ondragenter = (e) => {
            if (!isFileDrag(e)) return;
            e.preventDefault();
            const wasOutside = filesDropState.depth === 0;
            filesDropState.depth++;
            if (!wasOutside) return;
            if (!canStartSdWriteUi(currentFilePath)) {
                invalidateDropSession();
                return;
            }
            filesDropState.active = true;
            filesDropState.invalidated = false;
            filesDropState.path = currentFilePath;
            filesDropState.gen = directoryGeneration;
            filesDropState.mountEpoch = sdMountState.epoch;
            const lbl = document.getElementById('files-drop-mask-text');
            if (lbl) lbl.textContent = t('filePage.dropRelease', { path: currentFilePath });
            mask.classList.remove('hidden');
        };
        zone.ondragover = (e) => {
            if (!isFileDrag(e)) return;
            e.preventDefault();
            if (filesDropState.active && (
                !canStartSdWriteUi(currentFilePath)
                || filesDropState.path !== currentFilePath
                || filesDropState.gen !== directoryGeneration
                || filesDropState.mountEpoch !== sdMountState.epoch
            )) {
                invalidateDropSession();
            }
        };
        zone.ondragleave = (e) => {
            if (!isFileDrag(e)) return;
            filesDropState.depth = Math.max(0, filesDropState.depth - 1);
            if (filesDropState.depth === 0) resetDropState();
        };
        zone.ondrop = (e) => {
            if (!isFileDrag(e)) return;
            e.preventDefault();
            e.stopPropagation();
            const isValid = filesDropState.active
                && !filesDropState.invalidated
                && filesDropState.path === currentFilePath
                && filesDropState.gen === directoryGeneration
                && filesDropState.mountEpoch === sdMountState.epoch
                && canStartSdWriteUi(currentFilePath);
            resetDropState();
            if (!isValid) {
                if (!canStartSdWriteUi(currentFilePath)) {
                    showToast(t('filePage.dropNotAllowed'), 'warning');
                }
                return;
            }
            const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
            if (!files.length) return;
            showUploadDialog();
            handleFileSelect({ target: { files } });
        };
    }

    return () => {
        document.removeEventListener('dragover', onDocDragOver);
        document.removeEventListener('drop', onDocDrop);
        window.removeEventListener('blur', onWindowBlur);
    };
}

async function loadFilesPage() {
    const pageCurrent = capturePageValidity();
    const savedLangState = filesLanguageReloadState;
    setFilesLanguageReloadState(null);
    const preserveFromLang = !!(savedLangState && savedLangState.userKey === getFilesUserKey());
    const startPath = preserveFromLang
        ? (isSpiffsPath(savedLangState.path) ? '/sdcard' : normalizeFilePath(savedLangState.path))
        : (isSpiffsPath(currentFilePath) ? '/sdcard' : normalizeFilePath(currentFilePath));
    const initialViewMode = preserveFromLang
        ? (startPath === '/sdcard/images' && savedLangState.viewMode === 'list' ? 'list' : (startPath === '/sdcard/images' ? 'grid' : 'list'))
        : (startPath === '/sdcard/images' ? 'grid' : 'list');
    clearInterval(refreshInterval);
    disposeFilesPageResources();

    setCurrentFilePathState(startPath);
    setFilesViewModeState(initialViewMode);

    const content = document.getElementById('page-content');
    Tianshan.setDirectory();
    Tianshan.setCrumbs(null);
    Tianshan.setFlash(null);
    Tianshan.fileTools(null);
    Tianshan.renderFiles({
        actions: {
            batchDownload: event => { batchDownload() },
            batchDelete: event => { batchDelete() },
            clearSelection: event => { clearSelection() }
        }
    });
    mountFilesBodyModals();

    const cleanupDocDrag = setupPanelDragAndDrop(pageCurrent);
    const onAuthChange = () => {
        if (!pageCurrent()) return;
        resetFilesSessionState(true);
    };
    window.addEventListener('authChanged', onAuthChange);
    window.addEventListener('authExpired', onAuthChange);

    const instanceCleanup = () => {
        window.removeEventListener('authChanged', onAuthChange);
        window.removeEventListener('authExpired', onAuthChange);
        cleanupDocDrag();
    };
    setFilesPageCleanupState(instanceCleanup);
    if (typeof router !== 'undefined' && router.navigation && typeof router.navigation.onDispose === 'function') {
        router.navigation.onDispose(() => disposeFilesPageResources(instanceCleanup));
    }

    selectedFiles.clear();
    renderFilesSidebar();
    updateFilesHeaderActions();
    updateFilesContextStrip();
    renderSpiffsFoldSection();

    await refreshFilesPage({ preserveViewMode: true });
    if (!pageCurrent()) return;
}

// 批量选择相关（严格仅作用于 SD 卡主列表）
const selectedFiles = new Set();

function updateSelectionUI() {
    const toolbar = document.getElementById('batch-toolbar');
    const countSpan = document.getElementById('selected-count');
    const deleteBtn = document.getElementById('batch-delete-btn');
    const listRoot = document.getElementById('file-list') || document;

    if (toolbar && countSpan) {
        if (selectedFiles.size > 0) {
            toolbar.classList.remove('hidden');
            countSpan.textContent = t('files.selectedBrief', { n: selectedFiles.size });
        } else {
            toolbar.classList.add('hidden');
        }
    }
    if (deleteBtn) {
        deleteBtn.hidden = !canWriteSdUi(currentFilePath);
    }

    if (document.getElementById('select-all-cb')) {
        const total = listRoot.querySelectorAll('.file-checkbox:not(:disabled)').length;
        const count = listRoot.querySelectorAll('.file-checkbox:not(:disabled):checked').length;
        Tianshan.selectAllState({total,count});
    }
}

function toggleFileSelection(path, checkbox) {
    if (sdViewState.state !== 'ready' || !sdViewState.entryMap.has(path) || isSpiffsPath(path) || isProtectedDeleteOrRenamePath(path)) {
        if (checkbox) Tianshan.setChecked(checkbox,false);
        return;
    }
    if (checkbox.checked) {
        selectedFiles.add(path);
    } else {
        selectedFiles.delete(path);
    }
    const tile = checkbox.closest?.('.img-tile');
    if (tile) tile.classList.toggle('selected', !!checkbox.checked);
    updateSelectionUI();
}

function toggleSelectAll(selectAllCb) {
    if (sdViewState.state !== 'ready') {
        if (selectAllCb) selectAllCb.checked = false;
        return;
    }
    const listRoot = document.getElementById('file-list') || document;
    const checkboxes = listRoot.querySelectorAll('.file-checkbox:not(:disabled)');
    checkboxes.forEach(cb => {
        const path = cb.dataset.path;
        if (!sdViewState.entryMap.has(path) || isSpiffsPath(path) || isProtectedDeleteOrRenamePath(path)) return;
        Tianshan.setChecked(cb,selectAllCb.checked);
        if (selectAllCb.checked) {
            selectedFiles.add(path);
        } else {
            selectedFiles.delete(path);
        }
        const tile = cb.closest?.('.img-tile');
        if (tile) tile.classList.toggle('selected', !!cb.checked);
    });
    updateSelectionUI();
}

function clearSelection() {
    selectedFiles.clear();
    setRefreshCandidateSelectionState(null);
    const listRoot = document.getElementById('file-list') || document;
    listRoot.querySelectorAll('.file-checkbox').forEach(cb => {
        Tianshan.setChecked(cb,false);
        cb.closest?.('.img-tile')?.classList.remove('selected');
    });
    updateSelectionUI();
}

function showOperationSummary(key, success, failures) {
    const seq = setFilesSummarySeqState(filesSummarySeq+1);
    const message = t(key, {success, fail: failures.length});
    showToast(message, failures.length ? (success ? 'warning' : 'error') : 'success', 7000);
    Tianshan.operationSummary({seq,text:message+(failures.length?'\n'+failures.map(f=>f.path+': '+f.message).join('\n'):'')});
    return {success, failures, summarySeq: seq};
}

async function batchDelete() {
    if (filesBatchDeleteToken) return;
    if (selectedFiles.size === 0) {
        showToast((typeof t === 'function' ? t('toast.selectFileToDelete') : '请先选择要删除的文件'), 'warning');
        return;
    }
    if (sdViewState.state !== 'ready') {
        showToast(t('filePage.protectedActionBlocked'), 'warning');
        return;
    }

    const isAdmin = api.isAdmin();
    const rawPaths = Array.from(selectedFiles);
    const paths = rawPaths.filter(p => {
        if (isSpiffsPath(p) || isProtectedDeleteOrRenamePath(p)) return false;
        if (isPrivateSdPath(p) && !isAdmin) return false;
        return sdViewState.entryMap.has(p);
    });
    if (paths.length === 0) {
        showToast(t('filePage.protectedActionBlocked'), 'warning');
        return;
    }

    const pageCurrent = capturePageValidity();
    const sessionToken = filesSessionToken;
    const dirPath = sdViewState.path;
    const dirGen = sdViewState.generation;
    const mountEpoch = sdMountState.epoch;
    const lockToken = setFilesSummarySeqState(filesSummarySeq+1);
    setFilesBatchDeleteTokenState(lockToken);
    let releaseThumbPause = null;

    try {
        const count = paths.length;
        if (!await confirmFilesAction(count === 1 ? t('ui.deleteOneItem') : t('ui.confirmDeleteFiles', { count }), { primary: t('common.delete'), tone: 'danger' })) {
            return;
        }
        if (sessionToken !== filesSessionToken || !pageCurrent() || sdMountState.epoch !== mountEpoch || sdViewState.generation !== dirGen || sdViewState.path !== dirPath) {
            return;
        }

        releaseThumbPause = pauseThumbQueue();
        showToast(typeof t === 'function' ? t('toast.deletingItems', { count }) : `正在删除 ${count} 个项目...`, 'info');

        let successCount = 0;
        const failures = [];
        let abortedBySession = false;

        for (let i = 0; i < paths.length; i++) {
            const path = paths[i];
            if (sessionToken !== filesSessionToken || !pageCurrent()) {
                abortedBySession = true;
                for (let j = i; j < paths.length; j++) {
                    failures.push({ path: paths[j], message: t('filePage.batchAbortedAuth') });
                }
                break;
            }
            if (!canIssueSdWrite(path, mountEpoch, { protectDeleteOrRename: true })) {
                for (let j = i; j < paths.length; j++) {
                    failures.push({ path: paths[j], message: t('promptRepair.sdUnavailable') });
                }
                break;
            }
            try {
                requireApiSuccess(await runSdWrite(() => api.storageDelete(path)), 'storageDelete');
                successCount++;
            } catch (e) {
                console.error('Delete failed:', path, e);
                failures.push({ path, message: failureText({ op: 'file.delete', error: e, endpoint: 'storage.delete', write: true }) });
            }
        }

        if (abortedBySession || sessionToken !== filesSessionToken || !pageCurrent()) {
            return { success: successCount, failures };
        }

        const stillSameView = sdViewState.generation === dirGen && sdViewState.path === dirPath && sdMountState.epoch === mountEpoch;
        if (stillSameView) {
            selectedFiles.clear();
            setRefreshCandidateSelectionState(null);
            await refreshFilesPage();
            if (sessionToken !== filesSessionToken || !pageCurrent()) {
                return { success: successCount, failures };
            }
        }
        return showOperationSummary('promptRepair.deleteSummary', successCount, failures);
    } finally {
        if (releaseThumbPause) releaseThumbPause();
        if (filesBatchDeleteToken === lockToken) setFilesBatchDeleteTokenState(0);
    }
}

async function batchDownload() {
    if (selectedFiles.size === 0) {
        showToast((typeof t === 'function' ? t('toast.selectFileToDownload') : '请先选择要下载的文件'), 'warning');
        return;
    }

    const filesToDownload = [];
    for (const path of Array.from(selectedFiles)) {
        if (sdViewState.state === 'ready') {
            const entry = sdViewState.entryMap.get(path);
            if (entry && entry.type !== 'dir') filesToDownload.push(path);
        } else {
            const row = document.querySelector(`.file-row[data-path="${CSS.escape(path)}"]`);
            if (row && row.dataset.type !== 'dir') {
                filesToDownload.push(path);
            } else {
                const tile = document.querySelector(`.img-tile[data-path="${CSS.escape(path)}"]`);
                if (tile) filesToDownload.push(path);
            }
        }
    }

    if (filesToDownload.length === 0) {
        showToast((typeof t === 'function' ? t('toast.noDownloadableFiles') : '选中的项目中没有可下载的文件（文件夹不支持下载）'), 'warning');
        return;
    }

    const pageCurrent = capturePageValidity();
    const sessionToken = filesSessionToken;
    showToast(typeof t === 'function' ? t('toast.downloadingFiles', { count: filesToDownload.length }) : `正在下载 ${filesToDownload.length} 个文件...`, 'info');

    let success = 0;
    const failures = [];
    for (const path of filesToDownload) {
        if (sessionToken !== filesSessionToken || !pageCurrent()) break;
        const result = await downloadFile(path, true);
        if (result.started) success++;
        else failures.push({ path, message: failureText({ op: 'file.download', error: result.error, endpoint: 'storage.download', write: false }) });
    }
    if (sessionToken !== filesSessionToken || !pageCurrent()) {
        return { success, failures };
    }
    return showOperationSummary('promptRepair.downloadSummary', success, failures);
}

// SD 卡挂载/卸载（与批量写互斥；卸载保留 SD 未挂载态，不再强切 SPIFFS）
async function mountSdCard() {
    if (sdMountState.busy) return;
    const pageCurrent = capturePageValidity();
    const sessionToken = filesSessionToken;
    const gen = ++sdMountState.statusGen;
    sdMountState.busy = true;
    applySdMountState(sdMountState.mounted, { force: true, updateListIfUnmounted: false });
    try {
        showToast(typeof t === 'function' ? t('filePage.mountingSd') : '正在挂载 SD 卡...', 'info');
        requireApiSuccess(await api.storageMount(), 'storageMount');
        if (sessionToken !== filesSessionToken || !pageCurrent()) return;
        sdMountState.busy = false;
        applySdMountState(true, { gen, force: true, updateListIfUnmounted: false });
        showToast(typeof t === 'function' ? t('filePage.mountSdSuccess') : 'SD 卡挂载成功', 'success');
        await refreshFilesPage();
    } catch (e) {
        if (sessionToken !== filesSessionToken || !pageCurrent()) return;
        sdMountState.busy = false;
        applySdMountState(sdMountState.mounted, { force: true, updateListIfUnmounted: false });
        reportFailure({ op: 'file.mountsd', error: e, write: true });
    } finally {
        if (sessionToken === filesSessionToken) sdMountState.busy = false;
    }
}

async function unmountSdCard() {
    if (sdMountState.busy) return;
    if (filesBatchDeleteToken || filesUploadBusyToken || sdInflightWriteCount > 0) {
        showToast(t('filePage.unmountBlockedBusy'), 'warning');
        return;
    }
    const pageCurrent = capturePageValidity();
    const sessionToken = filesSessionToken;
    const gen = ++sdMountState.statusGen;
    sdMountState.busy = true;
    const releasePause = pauseThumbQueue();
    syncFilesWriteControls();
    try {
        const status = await api.call('automation.config.status', {}, 'GET').catch(() => null);
        if (sessionToken !== filesSessionToken || !pageCurrent() || !sdMountState.mounted) return;
        const config = status?.code === 0 ? status.data : null;
        if (config?.source === 'sd' && (!api.isRoot() || config.maintenance_locked)) {
            showToast(t('filePage.ejectDenied'), 'warning');
            return;
        }
        const message = config?.source === 'sd' ? 'ejectAutomation' :
            config?.source === 'internal' ? 'confirmUnmountSd' : 'ejectUnknown';
        if (!await confirmFilesAction(t('filePage.' + message), { primary: t('ui.unmount'), tone: 'neutral' })) return;
        if (sessionToken !== filesSessionToken || !pageCurrent() || !sdMountState.mounted) return;
        showToast(t('filePage.unmountingSd'), 'info');
        requireApiSuccess(await api.storageUnmount(), 'storageUnmount');
        if (sessionToken !== filesSessionToken || !pageCurrent()) return;
        sdMountState.busy = false;
        applySdMountState(false, { gen, force: true, updateListIfUnmounted: true });
        showToast(t('filePage.unmountSdSuccess'), 'success');
    } catch (e) {
        if (sessionToken !== filesSessionToken || !pageCurrent()) return;
        sdMountState.busy = false;
        applySdMountState(sdMountState.mounted, { force: true, updateListIfUnmounted: false });
        // A lost reply can leave us seeing only "not mounted" on a transport retry.
        const failure = reportFailure({ op: 'file.unmountsd', error: e, write: true,
            token: e.rawMessage === 'SD card not mounted' ? 'result_unknown' : null });
        if (failure.uncertain || ['sd_eject_failed','sd_automation_unconfirmed'].includes(failure.token))
            void loadStorageStatus();
    } finally {
        releasePause();
        if (sessionToken === filesSessionToken) {
            sdMountState.busy = false;
            syncFilesWriteControls();
        }
    }
}

async function refreshFilesPage(opts = {}) {
    const pageCurrent = capturePageValidity();
    const result = await loadDirectory(currentFilePath, opts);
    if (!pageCurrent()) return;
    if (result?.stale) return result;
    if (!currentFilePath.startsWith('/sdcard')) {
        await loadStorageStatus();
    }
    if (!pageCurrent()) return;
    return result;
}

function fileRow(folder,entry,writable,admin,system=false){
    const {name,type,size}=entry, path=folder+'/'+name;
    const dir=type==='dir',image=!dir&&isImageFileName(name);
    const locked=!admin&&isPrivateSdPath(path);
    const selectable=!system&&!locked&&!isProtectedDeleteOrRenamePath(path);
    const preview=!locked&&!dir&&(image||isTextPreviewFileName(name))?()=>openFileQuickLook(path,size):undefined;
    return {path,name,type,size,meta:classifyFileEntry(path,entry),image,large:typeof size!=='number'||size>FILES_THUMB_MAX_AUTO_BYTES,
        selected:selectedFiles.has(path),selectable,disabled:sdMountState.busy,sizeText:dir?'-':formatFileSize(size),preview,
        open:dir&&!locked?()=>system?loadSpiffsDirectory(path):navigateToPath(path):preview,
        download:!dir&&!locked?()=>downloadFile(path):undefined,
        rename:selectable&&writable?()=>showRenameDialog(path,name):undefined,
        remove:selectable&&writable?()=>deleteFile(path):undefined,
        select:box=>toggleFileSelection(path,box),retry:button=>loadOrRetryThumb(button,path)};
}

function renderSdEntries(listContainer,path,entries){
    const writable=canRenderSdWriteControls(path),admin=api.isAdmin();
    const gallery=filesViewMode==='grid'&&normalizeFilePath(path)==='/sdcard/images';
    Tianshan.setDirectory({rows:entries.map(entry=>fileRow(path,entry,writable,admin)),gallery,all:toggleSelectAll});
    syncFilesWriteControls();
    if(gallery)setupGalleryThumbObserver(listContainer);
    updateSelectionUI();
}

function renderSdUnmountedNotice(listContainer){
    if(api.isAdmin()&&!sdInitUI.legacyMode())return sdInitUI.renderEnhancedUnmounted(listContainer);
    Tianshan.setDirectory({icon:'ri-hard-drive-line',title:t('filePage.sdCardNotMounted'),desc:t('filePage.sdUnmountedDesc'),
        actions:api.isAdmin()?[{primary:true,icon:'ri-sd-card-line',label:t('filePage.mountSdCard'),run:mountSdCard}]:[]});
}

function renderSdEmptyOrMissing(listContainer,path,isMissing){
    const quick=findQuickDir(path),writable=canRenderSdWriteControls(path),disabled=sdMountState.busy;
    const actions=[];
    if(isMissing&&writable&&quick&&!sdInitUI.legacyMode())
        actions.push({className:'btn-fill-shortcut',disabled,label:t('sdCard.missingFillShortcut'),run:()=>sdInitUI.openFillDialog()});
    if(isMissing&&writable)
        actions.push({className:'btn-create-missing',disabled,path,icon:'ri-folder-add-line',label:t('filePage.createDir'),run:()=>createMissingDirectory(path)});
    if(writable)actions.push({className:'btn-empty-upload',disabled,icon:'ri-upload-line',label:t('files.uploadFiles'),run:showUploadDialog});
    Tianshan.setDirectory({icon:quick?.icon||'ri-folder-open-line',title:t(isMissing?'filePage.dirNotExist':'filePage.emptyFolder'),
        desc:isMissing?t('filePage.dirNotCreated'):quick?.desc()||(writable?t('filePage.emptyDropHint'):''),actions});
}

function renderSdErrorNotice(listContainer, error) {
    const failure = describeFailure({ op: 'file.list', error, endpoint: 'storage.list', write: false });
    const msg = failure.message;
    const action = typeof t === 'function' ? t('failure.ops.file.list.failed') : '';
    let title = msg;
    let sep = '';
    let desc = '';
    if (action && msg.startsWith(action) && msg.length > action.length) {
        const rest = msg.slice(action.length);
        const match = rest.match(/^([：:]\s*|[。.]\s*)(.+)$/);
        if (match) {
            title = action;
            sep = match[1];
            desc = match[2];
        }
    }
    Tianshan.setDirectory({title,desc,sep,icon:'ri-error-warning-line',tone:'bad',
        actions:[{className:'btn-retry-dir',icon:'ri-refresh-line',label:t('files.retry'),run:()=>refreshFilesPage({preserveViewMode:true})}]});
}

async function createMissingDirectory(path) {
    const target = normalizeFilePath(path);
    if (!canStartSdWriteUi(target)) {
        showToast(t(isSpiffsPath(target) ? 'filePage.spiffsReadOnlyBlocked' : 'filePage.protectedActionBlocked'), 'warning');
        return;
    }
    const pageCurrent = capturePageValidity();
    const sessionToken = filesSessionToken;
    const mountEpoch = sdMountState.epoch;
    if (!canIssueSdWrite(target, mountEpoch)) {
        showToast(t('promptRepair.sdUnavailable'), 'warning');
        return;
    }
    try {
        requireApiSuccess(await runSdWrite(() => api.storageMkdir(target)), 'storageMkdir');
        if (sessionToken !== filesSessionToken || !pageCurrent()) return;
        showToast(t('toast.folderCreated'), 'success');
        await refreshFilesPage();
    } catch (e) {
        if (sessionToken !== filesSessionToken || !pageCurrent()) return;
        reportFailure({ op: 'file.createdir', error: e, write: true });
    }
}

function setSdView(state, entries = []) {
    const path = currentFilePath;
    const mountEpoch = sdMountState.epoch;
    const entryMap = new Map();
    for (const entry of entries) entryMap.set(path + '/' + entry.name, entry);
    setSdViewState({ path, generation: directoryGeneration, mountEpoch, state, entries, entryMap });

    // Once a draft loses its target, reusing that path cannot revive it.
    const edit = filesRenameSession;
    if (!edit || edit.targetLost) return;
    if (path !== edit.dirPath || mountEpoch !== edit.mountEpoch) {
        edit.targetLost = true;
    } else if (state !== 'loading') {
        const next = entryMap.get(edit.originalPath);
        edit.targetLost = !next || next.type !== edit.originalType;
    }
}

async function loadDirectory(path, { preserveViewMode = false } = {}) {
    const targetPath = normalizeFilePath(path);
    if (isSpiffsPath(targetPath) && document.getElementById('spiffs-file-list')) {
        const fold = document.getElementById('files-spiffs-fold');
        if (fold) fold.open = true;
        spiffsState.open = true;
        return loadSpiffsDirectory(targetPath);
    }

    const generation = setDirectoryGenerationState(directoryGeneration+1);
    const sessionToken = filesSessionToken;
    const prevPath = currentFilePath;
    const sameDirSameMount = prevPath === targetPath && sdViewState.path === targetPath && sdViewState.mountEpoch === sdMountState.epoch;
    if (sameDirSameMount) {
        if (selectedFiles.size > 0 && sdViewState.state === 'ready') {
            const items = new Map();
            selectedFiles.forEach(p => {
                const entry = sdViewState.entryMap.get(p);
                if (entry) items.set(p, entry.type);
            });
            setRefreshCandidateSelectionState(items.size
                ? { path: targetPath, sessionToken, mountEpoch: sdMountState.epoch, items }
                : null);
        } else if (!refreshCandidateSelection || refreshCandidateSelection.path !== targetPath || refreshCandidateSelection.sessionToken !== sessionToken || refreshCandidateSelection.mountEpoch !== sdMountState.epoch) {
            setRefreshCandidateSelectionState(null);
        }
    } else {
        setRefreshCandidateSelectionState(null);
        if (!preserveViewMode) {
            setFilesViewModeState(targetPath === '/sdcard/images' ? 'grid' : 'list');
        }
    }

    // Synchronous atomic reset BEFORE first await (kills F1 stale-row checkbox & view-switch bug)
    setCurrentFilePathState(targetPath);
    selectedFiles.clear();
    invalidateDropSession();
    revokeAllFileThumbUrls();
    setSdView('loading');

    const listContainer = document.getElementById('file-list');
    const current = () => generation === directoryGeneration && currentFilePath === targetPath && sessionToken === filesSessionToken && document.getElementById('file-list') === listContainer;
    if (!listContainer) return { stale: true };

    Tianshan.setDirectory();
    renderFilesSidebar();
    updateBreadcrumb(targetPath);
    updateFilesHeaderActions();
    updateFilesContextStrip();
    updateSelectionUI();

    if (targetPath.startsWith('/sdcard')) {
        const statusGen = ++sdMountState.statusGen;
        try {
            const status = requireApiSuccess(await api.storageStatus(), 'storage.status');
            if (!current()) return { stale: true };
            const sdVal = status.data?.sd?.mounted;
            if (typeof sdVal === 'boolean') {
                applySdMountState(sdVal, { gen: statusGen, updateListIfUnmounted: false });
                if (!sdVal) {
                    setRefreshCandidateSelectionState(null);
                    setSdView('unmounted');
                    renderSdUnmountedNotice(listContainer);
                    updateFilesHeaderActions();
                    updateSelectionUI();
                    return;
                }
            } else {
                applySdMountState(null, { gen: statusGen, updateListIfUnmounted: false });
            }
        } catch (e) {
            if (!current()) return { stale: true };
            applySdMountState(null, { gen: statusGen, updateListIfUnmounted: false });
        }
    }

    const mountEpochAtList = sdMountState.epoch;
    try {
        const result = requireApiSuccess(await api.storageList(targetPath), 'storage.list');
        if (!current() || sdMountState.epoch !== mountEpochAtList) return { stale: true };
        const entries = (result.data?.entries || []).slice();
        entries.sort((a, b) => {
            if (a.type === 'dir' && b.type !== 'dir') return -1;
            if (a.type !== 'dir' && b.type === 'dir') return 1;
            return a.name.localeCompare(b.name);
        });
        setSdView(entries.length ? 'ready' : 'empty', entries);

        // Restore candidate selection only if same dir, same session, same mount, still selectable, and exact same type
        selectedFiles.clear();
        if (entries.length > 0 && refreshCandidateSelection
            && refreshCandidateSelection.path === targetPath
            && refreshCandidateSelection.sessionToken === sessionToken
            && refreshCandidateSelection.mountEpoch === sdMountState.epoch) {
            const isAdmin = api.isAdmin();
            refreshCandidateSelection.items.forEach((prevType, candPath) => {
                const nextEntry = sdViewState.entryMap.get(candPath);
                if (!nextEntry || nextEntry.type !== prevType) return;
                if (isProtectedDeleteOrRenamePath(candPath) || (isPrivateSdPath(candPath) && !isAdmin)) return;
                selectedFiles.add(candPath);
            });
        }
        setRefreshCandidateSelectionState(null);

        updateFilesHeaderActions();
        if (entries.length === 0) {
            renderSdEmptyOrMissing(listContainer, targetPath, false);
            updateSelectionUI();
            return;
        }

        renderSdEntries(listContainer, targetPath, entries);
    } catch (e) {
        if (!current() || sdMountState.epoch !== mountEpochAtList) return { stale: true };
        selectedFiles.clear();
        setRefreshCandidateSelectionState(null);
        const kind = classifyStorageListError(e, targetPath, sdMountState.mounted);
        setSdView(kind);
        if (kind === 'unmounted') {
            applySdMountState(false, { force: true, updateListIfUnmounted: false });
            renderSdUnmountedNotice(listContainer);
        } else if (kind === 'forbidden') {
            Tianshan.setDirectory({icon:'ri-lock-line',title:t('filePage.adminRequired')});
        } else if (kind === 'missing') {
            renderSdEmptyOrMissing(listContainer, targetPath, true);
        } else {
            renderSdErrorNotice(listContainer, e);
        }
        updateFilesHeaderActions();
        updateSelectionUI();
        return { error: e };
    }
    return { refreshed: true };
}

// 事件委托处理文件列表与画廊点击
export {
    batchDelete, batchDownload, clearSelection, createMissingDirectory,
    loadDirectory, loadFilesPage, loadSpiffsDirectory, mountSdCard, refreshFilesPage,
    renderSdEmptyOrMissing, renderSdEntries, renderSdErrorNotice,
    renderSdUnmountedNotice, renderSpiffsFoldSection, selectedFiles, setFilesViewMode, setSdView,
    setupPanelDragAndDrop, showOperationSummary, toggleFileSelection, toggleSelectAll, unmountSdCard,
    updateSelectionUI
}
