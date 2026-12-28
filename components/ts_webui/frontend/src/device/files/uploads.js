import { setFieldText } from "../../fieldText"
import { capturePageValidity } from "../config/store.js"
import {
    FILES_UPLOAD_MAX_BYTES, canIssueSdWrite, canStartSdWriteUi, canWriteSdPath, currentFilePath,
    filesMkdirSeq, filesMkdirSession, filesRenameSeq, filesRenameSession, filesSessionToken,
    filesSummarySeq, filesUploadBusyToken, filesUploadItemSeq, filesUploadSession,
    isManagedAutomationPath, isProtectedDeleteOrRenamePath, isSpiffsPath, normalizeFilePath, runSdWrite,
    sdInflightWriteCount, sdMountState, sdViewState, setFilesMkdirSeqState, setFilesMkdirSessionState,
    setFilesRenameSeqState, setFilesRenameSessionState, setFilesSummarySeqState,
    setFilesUploadBusyTokenState, setFilesUploadItemSeqState, setFilesUploadSessionState,
    syncFilesWriteControls
} from "./session.js"
import { closeFilesModalLayer, confirmFilesAction, openFilesModalLayer, pauseThumbQueue } from "./dialogs.js"
import { refreshFilesPage, showOperationSummary } from "./directory.js"
import { formatFileSize } from "./preview.js"
import { failureText, reportFailure, showToast } from "../shared/feedback.js"

// 上传相关
let uploadGeneration = 0;

function ensureUploadSession() {
    if (!filesUploadSession) {
        setFilesUploadSessionState({
            sessionToken: filesSessionToken,
            mountEpoch: sdMountState.epoch,
            originDir: normalizeFilePath(currentFilePath),
            destDir: normalizeFilePath(currentFilePath),
            customDest: false,
            items: []
        });
    }
    return filesUploadSession;
}

function suggestUploadDestination(files, destPath) {
    if (normalizeFilePath(destPath) !== '/sdcard' || !files.length) return null;
    const names = files.map(f => (f.name || '').toLowerCase());
    if (names.every(n => /\.(png|jpe?g|gif|bmp)$/i.test(n))) {
        return { path: '/sdcard/images', label: t('files.dirImages'), reason: t('filePage.suggestImages') };
    }
    if (names.every(n => n.endsWith('.fnt'))) {
        return { path: '/sdcard/fonts', label: t('files.dirFonts'), reason: t('filePage.suggestFonts') };
    }
    if (names.every(n => (n.startsWith('fan_curve_config_') && n.endsWith('.json')) || n === 'led_color_correction.json')) {
        return { path: '/sdcard/config', label: t('files.dirConfig'), reason: t('filePage.suggestConfig') };
    }
    return null;
}

function restoreUploadDestination() {
    if (filesUploadBusyToken || !filesUploadSession) return;
    filesUploadSession.destDir = filesUploadSession.originDir;
    filesUploadSession.customDest = false;
    renderUploadList();
    updateUploadDestinationUI();
}

function updateUploadDestinationUI() {
    const session = filesUploadSession;
    const pendingFiles = session ? session.items.filter(it => it.status !== 'done').map(it => it.file) : [];
    // If user accepted a suggested folder from /sdcard and then added non-matching pending files, revert cleanly
    if (session && session.customDest && pendingFiles.length > 0) {
        const check = suggestUploadDestination(pendingFiles, session.originDir);
        if (!check || check.path !== session.destDir) {
            session.destDir = session.originDir;
            session.customDest = false;
            showToast(t('filePage.uploadSuggestionReset'), 'info');
        }
    }

    const destPath = session ? session.destDir : currentFilePath;
    const originPath = session ? session.originDir : currentFilePath;
    const isCustom = !!(session && session.customDest);

    const suggested=session&&!filesUploadBusyToken&&!isCustom?suggestUploadDestination(pendingFiles,destPath):null;
    const busy=!!filesUploadBusyToken;
    const suggestion=suggested?{...suggested,use:()=>{
        if(filesUploadBusyToken||!session||session!==filesUploadSession)return;
        session.destDir=suggested.path;
        session.customDest=true;
        renderUploadList();
        updateUploadDestinationUI();
    }}:undefined;
    Tianshan.uploadState({dest:destPath,restore:isCustom&&destPath!==originPath&&!busy,
        waiting:!busy&&sdInflightWriteCount>0,disabled:busy||sdInflightWriteCount>0||!pendingFiles.length,busy,suggestion});
}

function formatUploadItemState(item) {
    if (item.status === 'uploading') return t('files.uploading');
    if (item.status === 'done') {
        return item.targetPath ? `${t('promptRepair.uploaded')} · ${item.targetPath}` : t('promptRepair.uploaded');
    }
    if (item.status === 'failed') return item.error || t('common.error');
    return formatFileSize(item.file.size);
}

function renderUploadList() {
    Tianshan.uploadState({items:(filesUploadSession?.items||[]).map(item=>({
        id:item.id,name:item.file.name,status:formatUploadItemState(item)
    })),busy:!!filesUploadBusyToken});
}

function showUploadDialog() {
    if (isSpiffsPath(currentFilePath)) {
        showToast(t('filePage.spiffsReadOnlyBlocked'), 'warning');
        return;
    }
    if (isManagedAutomationPath(currentFilePath)) {
        showToast(t('filePage.protectedActionBlocked'), 'warning');
        return;
    }
    if (!canStartSdWriteUi(currentFilePath)) {
        showToast(t('promptRepair.sdUnavailable'), 'warning');
        return;
    }
    uploadGeneration++;
    setFilesUploadBusyTokenState(0);
    const origin = normalizeFilePath(currentFilePath);
    setFilesUploadSessionState({
        sessionToken: filesSessionToken,
        mountEpoch: sdMountState.epoch,
        originDir: origin,
        destDir: origin,
        customDest: false,
        items: []
    });
    renderUploadList();
    const fileInput = document.getElementById('file-input');
    if (fileInput) fileInput.value = '';
    updateUploadDestinationUI();
    const modal = document.getElementById('upload-modal');
    if (modal) {
        Tianshan.setSheetOpen(modal.id,true);
        openFilesModalLayer(modal, { initialFocus: '#upload-area' });
    }
}

function closeUploadDialog({ restoreFocus = true } = {}) {
    uploadGeneration++;
    setFilesUploadBusyTokenState(0);
    setFilesUploadSessionState(null);
    const modal = document.getElementById('upload-modal');
    if (modal) {
        Tianshan.setSheetOpen(modal.id,false);
        closeFilesModalLayer(modal, { restoreFocus });
    }
}

function handleFileSelect(event) {
    if (filesUploadBusyToken) return;
    const session = ensureUploadSession();
    const files = Array.from((event && event.target && event.target.files) || []);
    files.forEach(file => {
        session.items.push({
            id: setFilesUploadItemSeqState(filesUploadItemSeq+1),
            file,
            status: 'pending',
            targetPath: null,
            error: ''
        });
    });
    renderUploadList();
    updateUploadDestinationUI();
}

function removeUploadFile(index) {
    if (filesUploadBusyToken || !filesUploadSession) return;
    filesUploadSession.items.splice(index, 1);
    renderUploadList();
    updateUploadDestinationUI();
}

async function submitUploadDialog() {
    return uploadFiles();
}

async function uploadFiles() {
    if (filesUploadBusyToken) return;
    if (sdInflightWriteCount > 0) {
        showToast(t('filePage.uploadWaitingInflight'), 'warning');
        return { success: 0, failures: [] };
    }
    const session = filesUploadSession;
    if (!session || !session.items.length) {
        showToast(t('toast.selectFileToUpload'), 'warning');
        return;
    }
    const destination = normalizeFilePath(session.destDir);
    if (isSpiffsPath(destination)) {
        showToast(t('filePage.spiffsReadOnlyBlocked'), 'warning');
        return { success: 0, failures: [] };
    }
    if (isManagedAutomationPath(destination)) {
        showToast(t('filePage.protectedActionBlocked'), 'warning');
        return { success: 0, failures: [] };
    }
    if (!canIssueSdWrite(destination, session.mountEpoch)) {
        showToast(t('promptRepair.sdUnavailable'), 'warning');
        return { success: 0, failures: [] };
    }
    const pendingItems = session.items.filter(it => it.status !== 'done');
    if (!pendingItems.length) {
        return { success: 0, failures: [] };
    }
    if (pendingItems.some(it => typeof it.file.size === 'number' && it.file.size === 0)) {
        showToast(t('filePage.uploadEmptyFile'), 'warning');
        return { success: 0, failures: [] };
    }
    if (pendingItems.some(it => typeof it.file.size === 'number' && it.file.size > FILES_UPLOAD_MAX_BYTES)) {
        showToast(t('filePage.uploadTooLarge'), 'warning');
        return { success: 0, failures: [] };
    }

    const plan = pendingItems.map(item => ({ item, path: destination + '/' + item.file.name }));
    const lockToken = setFilesSummarySeqState(filesSummarySeq+1);
    setFilesUploadBusyTokenState(lockToken);
    const generation = ++uploadGeneration;
    const sessionToken = session.sessionToken;
    const mountEpoch = session.mountEpoch;
    const pageCurrent = capturePageValidity();
    const list = document.getElementById('upload-list');
    const page = document.getElementById('page-content');
    const failures = [];
    let success = 0;
    const releasePause = pauseThumbQueue();

    renderUploadList();
    updateUploadDestinationUI();

    const isCurrentModal = () => filesUploadSession === session
        && generation === uploadGeneration
        && sessionToken === filesSessionToken
        && pageCurrent();

    const currentList=()=>isCurrentModal()&&list&&list===document.getElementById('upload-list');

    try {
        for (let i = 0; i < plan.length; i++) {
            const { item, path } = plan[i];
            if (!isCurrentModal()) {
                for (let j = i; j < plan.length; j++) {
                    failures.push({ path: plan[j].path, message: t('filePage.batchAbortedAuth') });
                }
                break;
            }
            if (!canIssueSdWrite(destination, mountEpoch)) {
                const msg = t('promptRepair.sdUnavailable');
                for (let j = i; j < plan.length; j++) {
                    plan[j].item.status = 'failed';
                    plan[j].item.error = msg;
                    failures.push({ path: plan[j].path, message: msg });
                }
                if (isCurrentModal()) renderUploadList();
                break;
            }

            item.status = 'uploading';
            item.error = '';
            if(currentList())renderUploadList();
            try {
                await runSdWrite(() => api.fileUpload(path, item.file));
                item.status = 'done';
                item.targetPath = path;
                item.error = '';
                success++;
                if(currentList())renderUploadList(); else if (sessionToken === filesSessionToken && pageCurrent()) {
                    showToast(t('filePage.uploadBackgroundDone', { name: item.file.name }), 'success');
                    if (document.getElementById('page-content') === page && currentFilePath === destination && document.getElementById('file-list')) {
                        refreshFilesPage();
                    }
                }
            } catch (error) {
                const message = failureText({ op: 'file.upload', error, endpoint: 'storage.upload', write: true });
                item.status = 'failed';
                item.error = message;
                failures.push({ path, message });
                if(currentList())renderUploadList(); else if (sessionToken === filesSessionToken && pageCurrent()) {
                    showToast(t('filePage.uploadBackgroundFailed', { name: item.file.name, reason: message }), 'error');
                }
            }
        }
    } finally {
        releasePause();
        if (filesUploadBusyToken === lockToken) {
            setFilesUploadBusyTokenState(0);
        }
        if (isCurrentModal()) {
            renderUploadList();
            updateUploadDestinationUI();
        } else {
            syncFilesWriteControls();
        }
    }

    if (!isCurrentModal()) {
        return { success, failures };
    }
    const summary = showOperationSummary('promptRepair.uploadSummary', success, failures);
    if (success && pageCurrent() && sessionToken === filesSessionToken && document.getElementById('page-content') === page && currentFilePath === destination && document.getElementById('file-list')) {
        const refreshed = await refreshFilesPage();
        if (refreshed?.error && pageCurrent() && sessionToken === filesSessionToken) {
            Tianshan.appendSummary(summary.summarySeq,t('promptRepair.listRefreshFailed'));
        }
    }
    return summary;
}

// 新建文件夹
function showNewFolderDialog() {
    if (isSpiffsPath(currentFilePath)) {
        showToast(t('filePage.spiffsReadOnlyBlocked'), 'warning');
        return;
    }
    if (isManagedAutomationPath(currentFilePath)) {
        showToast(t('filePage.protectedActionBlocked'), 'warning');
        return;
    }
    if (!canStartSdWriteUi(currentFilePath)) {
        showToast(t('promptRepair.sdUnavailable'), 'warning');
        return;
    }
    setFilesMkdirSessionState({
        id: setFilesMkdirSeqState(filesMkdirSeq+1),
        sessionToken: filesSessionToken,
        mountEpoch: sdMountState.epoch,
        parentDir: normalizeFilePath(currentFilePath),
        submitting: false
    });
    const input = document.getElementById('new-folder-name');
    if (input) setFieldText(input, '');
    const confirmBtn = document.getElementById('newfolder-confirm-btn');
    if (confirmBtn) confirmBtn.disabled = false;
    const modal = document.getElementById('newfolder-modal');
    if (modal) {
        Tianshan.setSheetOpen(modal.id,true);
        openFilesModalLayer(modal, { initialFocus: '#new-folder-name' });
    }
}

function closeNewFolderDialog({ restoreFocus = true } = {}) {
    setFilesMkdirSessionState(null);
    const confirmBtn = document.getElementById('newfolder-confirm-btn');
    if (confirmBtn) confirmBtn.disabled = false;
    const modal = document.getElementById('newfolder-modal');
    if (modal) {
        Tianshan.setSheetOpen(modal.id,false);
        closeFilesModalLayer(modal, { restoreFocus });
    }
}

async function createNewFolder() {
    const input = document.getElementById('new-folder-name');
    const name = input ? input.value.trim() : '';
    if (!name) {
        showToast((typeof t === 'function' ? t('toast.enterFolderName') : '请输入文件夹名称'), 'warning');
        return;
    }

    const session = filesMkdirSession;
    if (!session || session.sessionToken !== filesSessionToken) {
        showToast(t('promptRepair.sdUnavailable'), 'warning');
        return;
    }
    if (session.submitting) return;
    const path = normalizeFilePath(session.parentDir + '/' + name);
    if (isSpiffsPath(path) || isManagedAutomationPath(path)) {
        showToast(t('filePage.protectedActionBlocked'), 'warning');
        return;
    }
    if (!canIssueSdWrite(path, session.mountEpoch)) {
        showToast(t('promptRepair.sdUnavailable'), 'warning');
        return;
    }
    const pageCurrent = capturePageValidity();
    const sessionToken = session.sessionToken;
    session.submitting = true;
    const confirmBtn = document.getElementById('newfolder-confirm-btn');
    if (confirmBtn) confirmBtn.disabled = true;
    try {
        requireApiSuccess(await runSdWrite(() => api.storageMkdir(path)), 'storageMkdir');
        if (sessionToken !== filesSessionToken || !pageCurrent()) return;
        showToast((typeof t === 'function' ? t('toast.folderCreated') : '文件夹创建成功'), 'success');
        if (filesMkdirSession && filesMkdirSession.id === session.id) {
            closeNewFolderDialog();
        }
        if (currentFilePath === session.parentDir) {
            refreshFilesPage();
        }
    } catch (e) {
        if (filesMkdirSession && filesMkdirSession.id === session.id) {
            session.submitting = false;
            const btn = document.getElementById('newfolder-confirm-btn');
            if (btn) btn.disabled = false;
        }
        if (sessionToken !== filesSessionToken || !pageCurrent()) return;
        reportFailure({ op: 'file.createdir', error: e, write: true });
    }
}

// 重命名
function showRenameDialog(path, currentName) {
    if (isProtectedDeleteOrRenamePath(path)) {
        showToast(t('filePage.protectedActionBlocked'), 'warning');
        return;
    }
    if (!canWriteSdPath(path) || sdViewState.state !== 'ready') {
        showToast(t('promptRepair.sdUnavailable'), 'warning');
        return;
    }
    const normPath = normalizeFilePath(path);
    const entry = sdViewState.entryMap.get(normPath);
    if (!entry) {
        showToast(t('promptRepair.fileMissing'), 'warning');
        return;
    }
    setFilesRenameSessionState({
        id: setFilesRenameSeqState(filesRenameSeq+1),
        sessionToken: filesSessionToken,
        mountEpoch: sdMountState.epoch,
        dirPath: sdViewState.path,
        originalPath: normPath,
        originalType: entry.type,
        targetLost: false,
        submitting: false
    });
    const input = document.getElementById('rename-input');
    if (input) setFieldText(input, currentName);
    const confirmBtn = document.getElementById('rename-confirm-btn');
    if (confirmBtn) confirmBtn.disabled = false;
    const modal = document.getElementById('rename-modal');
    if (modal) {
        Tianshan.setSheetOpen(modal.id,true);
        openFilesModalLayer(modal, { initialFocus: '#rename-input' });
    }
}

function closeRenameDialog({ restoreFocus = true } = {}) {
    setFilesRenameSessionState(null);
    const confirmBtn = document.getElementById('rename-confirm-btn');
    if (confirmBtn) confirmBtn.disabled = false;
    const modal = document.getElementById('rename-modal');
    if (modal) {
        Tianshan.setSheetOpen(modal.id,false);
        closeFilesModalLayer(modal, { restoreFocus });
    }
}

async function doRename() {
    const input = document.getElementById('rename-input');
    const newName = input ? input.value.trim() : '';
    if (!newName) {
        showToast((typeof t === 'function' ? t('toast.enterNewName') : '请输入新名称'), 'warning');
        return;
    }

    const session = filesRenameSession;
    if (!session || session.sessionToken !== filesSessionToken) {
        showToast(t('promptRepair.sdUnavailable'), 'warning');
        return;
    }
    if (session.submitting) return;
    const originalPath = session.originalPath;
    const pathParts = originalPath.split('/');
    pathParts.pop();
    const newPath = normalizeFilePath(pathParts.join('/') + '/' + newName);
    if (isProtectedDeleteOrRenamePath(originalPath) || isProtectedDeleteOrRenamePath(newPath)) {
        showToast(t('filePage.protectedActionBlocked'), 'warning');
        return;
    }
    if (!canIssueSdWrite(originalPath, session.mountEpoch, { protectDeleteOrRename: true })
        || !canIssueSdWrite(newPath, session.mountEpoch, { protectDeleteOrRename: true })) {
        showToast(t('promptRepair.sdUnavailable'), 'warning');
        return;
    }
    if (session.targetLost) {
        showToast(t('promptRepair.fileMissing'), 'warning');
        return;
    }
    if (sdViewState.state === 'loading') {
        showToast(t('common.loading'), 'info');
        return;
    }

    const pageCurrent = capturePageValidity();
    const sessionToken = session.sessionToken;
    session.submitting = true;
    const confirmBtn = document.getElementById('rename-confirm-btn');
    if (confirmBtn) confirmBtn.disabled = true;
    try {
        requireApiSuccess(await runSdWrite(() => api.storageRename(originalPath, newPath)), 'storageRename');
        if (sessionToken !== filesSessionToken || !pageCurrent()) return;
        showToast((typeof t === 'function' ? t('toast.renameSuccess') : '重命名成功'), 'success');
        if (filesRenameSession && filesRenameSession.id === session.id) {
            closeRenameDialog();
        }
        if (currentFilePath === session.dirPath) {
            refreshFilesPage();
        }
    } catch (e) {
        if (filesRenameSession && filesRenameSession.id === session.id) {
            session.submitting = false;
            const btn = document.getElementById('rename-confirm-btn');
            if (btn) btn.disabled = false;
        }
        if (sessionToken !== filesSessionToken || !pageCurrent()) return;
        reportFailure({ op: 'file.rename', error: e, write: true });
    }
}

// 下载文件
async function downloadFile(path, silent = false) {
    const sessionToken = filesSessionToken;
    let url;
    let anchor;
    try {
        const blob = await api.fileDownload(path);
        if (sessionToken !== filesSessionToken) {
            return { started: false, error: new Error('session_changed') };
        }
        url = URL.createObjectURL(blob);
        anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = path.split('/').pop();
        document.body.appendChild(anchor);
        anchor.click();
        if (!silent) showToast(t('promptRepair.downloadStarted'), 'success');
        return { started: true };
    } catch (error) {
        if (!silent && sessionToken === filesSessionToken) reportFailure({ op: 'file.download', error: error, write: false });
        return { started: false, error };
    } finally {
        if (anchor) anchor.remove();
        if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
}

// 删除文件
async function deleteFile(path) {
    const normPath = normalizeFilePath(path);
    if (isProtectedDeleteOrRenamePath(normPath)) {
        showToast(t('filePage.protectedActionBlocked'), 'warning');
        return;
    }
    if (!canWriteSdPath(normPath) || sdViewState.state !== 'ready') {
        showToast(t('promptRepair.sdUnavailable'), 'warning');
        return;
    }
    const pageCurrent = capturePageValidity();
    const sessionToken = filesSessionToken;
    const mountEpoch = sdMountState.epoch;
    // Deletion confirms this exact listing, just like batch deletion.
    const view = sdViewState;
    const name = normPath.split('/').pop();
    if (!await confirmFilesAction(typeof t === 'function' ? t('common.confirmDeleteItem', { name }) : `确定要删除 "${name}" 吗？`, { primary: t('common.delete'), tone: 'danger' })) {
        return;
    }
    if (sessionToken !== filesSessionToken || !pageCurrent()
        || sdViewState !== view || !view.entryMap.has(normPath)
        || !canIssueSdWrite(normPath, mountEpoch, { protectDeleteOrRename: true })) {
        return;
    }

    try {
        requireApiSuccess(await runSdWrite(() => api.storageDelete(normPath)), 'storageDelete');
        if (sessionToken !== filesSessionToken || !pageCurrent()) return;
        showToast((typeof t === 'function' ? t('toast.deleteSuccess') : '删除成功'), 'success');
        if (currentFilePath === view.path) {
            refreshFilesPage();
        }
    } catch (e) {
        if (sessionToken !== filesSessionToken || !pageCurrent()) return;
        reportFailure({ op: 'file.delete', error: e, write: true });
    }
}

function setUploadGenerationState(next){ uploadGeneration=next; return next; }

export {
    closeNewFolderDialog, closeRenameDialog, closeUploadDialog, createNewFolder, deleteFile, doRename,
    downloadFile, ensureUploadSession, formatUploadItemState, handleFileSelect, removeUploadFile,
    renderUploadList, restoreUploadDestination, setUploadGenerationState,
    showNewFolderDialog, showRenameDialog, showUploadDialog, submitUploadDialog,
    suggestUploadDestination, updateUploadDestinationUI, uploadFiles, uploadGeneration
}
