import { setFieldText } from "../../fieldText"
import {
    FILES_DEFAULT_PATH, FILES_QUICK_DIRS, currentFilePath, directoryGeneration,
    filesDropState, filesModalStack, filesPageCleanup, filesPendingConfirms, filesPreviewGeneration,
    filesPreviewObjectUrl, filesPreviewPauseRelease, filesSessionToken, filesThumbGeneration,
    filesThumbInflight, filesThumbObserver, filesThumbPauseCount, filesThumbQueueEpoch, filesThumbUrls,
    getFilesModalFocusables, isManagedAutomationPath, normalizeFilePath, sdInitUI, sdMountState,
    setCurrentFilePathState, setDirectoryGenerationState, setFilesBatchDeleteTokenState,
    setFilesLanguageReloadState, setFilesMkdirSessionState, setFilesPageCleanupState,
    setFilesPreviewGenerationState, setFilesPreviewObjectUrlState, setFilesPreviewPauseReleaseState,
    setFilesRenameSessionState, setFilesSessionTokenState, setFilesThumbGenerationState,
    setFilesThumbObserverState, setFilesThumbPauseCountState, setFilesThumbQueueEpochState,
    setFilesThumbQueueState, setFilesUploadBusyTokenState, setFilesUploadSessionState,
    setFilesViewModeState, setRefreshCandidateSelectionState, spiffsState, syncFilesModalInert
} from "./session.js"
import {
    drainThumbQueue, renderFilesSidebar, updateFilesContextStrip, updateFilesHeaderActions
} from "./images.js"
import { renderSpiffsFoldSection, selectedFiles, setSdView, updateSelectionUI } from "./directory.js"
import {
    closeFileQuickLook, setStorageStatusGenerationState, storageStatusGeneration, updateBreadcrumb
} from "./preview.js"
import {
    closeNewFolderDialog, closeRenameDialog, closeUploadDialog, setUploadGenerationState,
    restoreUploadDestination,handleFileSelect,submitUploadDialog,createNewFolder,doRename,removeUploadFile,
    uploadGeneration
} from "./uploads.js"
import { confirmAction } from "../shared/feedback.js"

function openFilesModalLayer(modal, { initialFocus = null } = {}) {
    if (!modal) return;
    const returnFocus = document.activeElement && document.activeElement !== document.body && !modal.contains(document.activeElement)
        ? document.activeElement
        : null;
    const existingIdx = filesModalStack.findIndex(entry => entry.modal === modal);
    if (existingIdx >= 0) {
        const [existing] = filesModalStack.splice(existingIdx, 1);
        filesModalStack.push(existing);
    } else {
        filesModalStack.push({ modal, returnFocus });
    }
    syncFilesModalInert();
    let target = null;
    if (typeof initialFocus === 'string') {
        target = modal.querySelector?.(initialFocus) || null;
    } else if (initialFocus && typeof initialFocus.focus === 'function') {
        target = initialFocus;
    }
    if (!target || target.disabled || target.closest?.('.hidden, [hidden]')) {
        target = getFilesModalFocusables(modal)[0] || null;
    }
    if (target && typeof target.focus === 'function') {
        target.focus();
    } else if (typeof modal.focus === 'function') {
        if (!modal.hasAttribute?.('tabindex')) modal.setAttribute?.('tabindex', '-1');
        modal.focus();
    }
}

function closeFilesModalLayer(modal, { restoreFocus = true } = {}) {
    if (!modal) return;
    const idx = filesModalStack.findIndex(entry => entry.modal === modal);
    let returnFocus = null;
    if (idx >= 0) {
        returnFocus = filesModalStack[idx].returnFocus;
        filesModalStack.splice(idx, 1);
    }
    modal.inert = false;
    syncFilesModalInert();
    if (restoreFocus && returnFocus && returnFocus.isConnected && !returnFocus.closest?.('[inert], .hidden, [hidden]')) {
        try { returnFocus.focus(); } catch (_) {}
    }
}

function releaseAllFilesModalLayers() {
    while (filesModalStack.length > 0) {
        const entry = filesModalStack.pop();
        if (entry?.modal) entry.modal.inert = false;
    }
    syncFilesModalInert();
}

function removeFilesBodyModals() {
    releaseAllFilesModalLayers();
    Tianshan.fileDialogs(null);
}

function mountFilesBodyModals(){
    releaseAllFilesModalLayers();
    Tianshan.fileDialogs({closeNewFolderDialog,closeRenameDialog,closeUploadDialog,
        restoreUploadDestination,handleFileSelect,submitUploadDialog,createNewFolder,doRename,removeUploadFile});
}

function isImageFileName(name) {
    return /\.(png|jpe?g|gif|bmp|webp|svg)$/i.test(name || '');
}

function isTextPreviewFileName(name) {
    return /\.(json|txt|log|conf|ini|csv|md|pub|pem)$/i.test(name || '');
}

function findQuickDir(path) {
    const p = normalizeFilePath(path);
    return FILES_QUICK_DIRS.find(d => d.path === p) || null;
}

function matchQuickDirPrefix(path) {
    const p = normalizeFilePath(path);
    return FILES_QUICK_DIRS.find(d => p === d.path || p.startsWith(d.path + '/')) || null;
}

function abortAllFilesConfirms() {
    filesPendingConfirms.forEach(ac => {
        try { ac.abort(); } catch (_) {}
    });
    filesPendingConfirms.clear();
}

async function confirmFilesAction(message, opts = {}) {
    if (typeof AbortController !== 'function') {
        return confirmAction(message, { ...opts, trapFocus: true });
    }
    const ac = new AbortController();
    filesPendingConfirms.add(ac);
    try {
        return await confirmAction(message, { ...opts, signal: ac.signal, trapFocus: true });
    } finally {
        filesPendingConfirms.delete(ac);
    }
}

function classifyFileEntry(fullPath, entry) {
    if (entry.type === 'dir') {
        if (isManagedAutomationPath(fullPath)) {
            return { icon: 'ri-lock-line', cls: 'managed', badge: t('files.badgeManaged'), badgeCls: 'managed' };
        }
        return { icon: 'ri-folder-line', cls: 'dir', badge: '' };
    }
    const lower = (entry.name || '').toLowerCase();
    if (isImageFileName(lower)) return { icon: 'ri-image-line', cls: 'img', badge: '' };
    if (lower.endsWith('.fnt')) return { icon: 'ri-text', cls: '', badge: t('files.badgeFont') };
    if (lower.startsWith('fan_curve_config_') && lower.endsWith('.json')) {
        return { icon: 'ri-tornado-line', cls: '', badge: t('files.badgeFanCurve') };
    }
    if (lower === 'led_color_correction.json') {
        return { icon: 'ri-color-filter-line', cls: '', badge: t('files.badgeColorProfile') };
    }
    if (['net.json', 'dhcp.json', 'wifi.json', 'nat.json', 'led.json', 'fan.json', 'device.json', 'system.json'].includes(lower)) {
        return { icon: 'ri-settings-line', cls: '', badge: t('files.badgeSystemConfig') };
    }
    if (lower === 'state.json' && isManagedAutomationPath(fullPath)) {
        return { icon: 'ri-lock-line', cls: 'managed', badge: t('files.badgeAutoState'), badgeCls: 'managed' };
    }
    if (lower.endsWith('.bin')) return { icon: 'ri-cpu-line', cls: '', badge: t('files.badgeFirmware') };
    if (lower.endsWith('.log')) return { icon: 'ri-file-list-line', cls: '', badge: '' };
    if (lower.endsWith('.pem') || lower.endsWith('.pub') || lower === 'id_rsa') {
        return { icon: 'ri-key-line', cls: '', badge: t('files.badgeKey') };
    }
    return { icon: 'ri-file-text-line', cls: '', badge: '' };
}

function classifyStorageListError(error, path, sdMountedState) {
    const code = error && typeof error.code === 'number' ? error.code : null;
    const httpStatus = error && typeof error.httpStatus === 'number' ? error.httpStatus : null;
    const raw = String((error && (error.rawMessage || error.message)) || '');
    if (path.startsWith('/sdcard') && (sdMountedState === false || /not mounted/i.test(raw))) {
        return 'unmounted';
    }
    if (code === 3 || httpStatus === 403 || /administrator permission|permission denied/i.test(raw)) {
        return 'forbidden';
    }
    if (code === 2 || /directory not found/i.test(raw)) {
        return 'missing';
    }
    return 'error';
}

function pauseThumbQueue() {
    const epoch = filesThumbQueueEpoch;
    setFilesThumbPauseCountState(filesThumbPauseCount+1);
    let released = false;
    return () => {
        if (released || epoch !== filesThumbQueueEpoch) return;
        released = true;
        setFilesThumbPauseCountState(Math.max(0, filesThumbPauseCount - 1));
        if (filesThumbPauseCount === 0) drainThumbQueue();
    };
}

function revokeAllFileThumbUrls() {
    setFilesThumbGenerationState(filesThumbGeneration+1);
    setFilesThumbQueueEpochState(filesThumbQueueEpoch+1);
    setFilesThumbPauseCountState(0);
    setFilesThumbQueueState([]);
    filesThumbInflight.clear();
    if (filesThumbObserver) {
        filesThumbObserver.disconnect();
        setFilesThumbObserverState(null);
    }
    filesThumbUrls.forEach(url => {
        try { URL.revokeObjectURL(url); } catch (_) {}
    });
    filesThumbUrls.clear();
}

function revokePreviewObjectUrl() {
    if (filesPreviewObjectUrl) {
        try { URL.revokeObjectURL(filesPreviewObjectUrl); } catch (_) {}
        setFilesPreviewObjectUrlState(null);
    }
}

function releasePreviewPause() {
    if (filesPreviewPauseRelease) {
        const fn = filesPreviewPauseRelease;
        setFilesPreviewPauseReleaseState(null);
        fn();
    }
}

function invalidateDropSession() {
    filesDropState.active = false;
    filesDropState.invalidated = true;
    filesDropState.path = null;
    filesDropState.gen = 0;
    filesDropState.mountEpoch = 0;
    document.getElementById('files-drop-mask')?.classList.add('hidden');
}

function resetDropState() {
    filesDropState.depth = 0;
    filesDropState.active = false;
    filesDropState.invalidated = false;
    filesDropState.path = null;
    filesDropState.gen = 0;
    filesDropState.mountEpoch = 0;
    document.getElementById('files-drop-mask')?.classList.add('hidden');
}

function hideDropMask() {
    invalidateDropSession();
}

function resetFilesSessionState(clearViewDom = true) {
    setFilesSessionTokenState(filesSessionToken+1);
    setDirectoryGenerationState(directoryGeneration+1);
    setStorageStatusGenerationState(storageStatusGeneration+1);
    setUploadGenerationState(uploadGeneration+1);
    setFilesPreviewGenerationState(filesPreviewGeneration+1);
    setFilesBatchDeleteTokenState(0);
    setFilesUploadBusyTokenState(0);
    setFilesUploadSessionState(null);
    setFilesMkdirSessionState(null);
    setFilesRenameSessionState(null);
    if (clearViewDom) setFilesLanguageReloadState(null);
    sdInitUI.dispose();
    sdMountState.statusGen++;
    sdMountState.busy = false;
    sdMountState.mounted = null;
    sdMountState.epoch++;

    abortAllFilesConfirms();
    releaseAllFilesModalLayers();
    releasePreviewPause();
    revokeAllFileThumbUrls();
    revokePreviewObjectUrl();
    resetDropState();

    selectedFiles.clear();
    setRefreshCandidateSelectionState(null);
    setCurrentFilePathState(FILES_DEFAULT_PATH);
    setFilesViewModeState('grid');
    setSdView('idle');

    spiffsState.generation++;
    spiffsState.path = '/spiffs';
    spiffsState.open = false;
    spiffsState.loaded = false;
    spiffsState.loading = false;

    if (clearViewDom) {
        closeFileQuickLook({ restoreFocus: false });
        closeUploadDialog({ restoreFocus: false });
        closeNewFolderDialog({ restoreFocus: false });
        closeRenameDialog({ restoreFocus: false });
        const fileInput = document.getElementById('file-input');
        if (fileInput) fileInput.value = '';
        Tianshan.uploadState(null);
        const nfInput = document.getElementById('new-folder-name');
        if (nfInput) setFieldText(nfInput, '');
        const rnInput = document.getElementById('rename-input');
        if (rnInput) setFieldText(rnInput, '');
        Tianshan.filePreview(null);
        Tianshan.setDirectory(null);
        Tianshan.setFlash(null);
        Tianshan.operationSummary(null);
        renderFilesSidebar();
        updateBreadcrumb(currentFilePath);
        updateFilesHeaderActions();
        updateFilesContextStrip();
        renderSpiffsFoldSection();
        updateSelectionUI();
    }
}

function disposeFilesPageResources(ownerCleanup) {
    if (ownerCleanup && filesPageCleanup && filesPageCleanup !== ownerCleanup) {
        return;
    }
    resetFilesSessionState(false);
    removeFilesBodyModals();
    if (filesPageCleanup) {
        const cleanup = filesPageCleanup;
        setFilesPageCleanupState(null);
        cleanup();
    }
}

export {
    abortAllFilesConfirms, classifyFileEntry, classifyStorageListError, closeFilesModalLayer,
    confirmFilesAction, disposeFilesPageResources, findQuickDir, hideDropMask, invalidateDropSession,
    isImageFileName, isTextPreviewFileName, matchQuickDirPrefix, mountFilesBodyModals,
    openFilesModalLayer, pauseThumbQueue, releaseAllFilesModalLayers, releasePreviewPause,
    removeFilesBodyModals, resetDropState, resetFilesSessionState, revokeAllFileThumbUrls,
    revokePreviewObjectUrl
}
