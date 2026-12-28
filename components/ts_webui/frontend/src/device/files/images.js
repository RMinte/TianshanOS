import {
    FILES_QUICK_DIRS, canWriteSdUi, currentFilePath, directoryGeneration, filesSessionToken,
    filesThumbActive, filesThumbGeneration, filesThumbInflight, filesThumbObserver,
    filesThumbPauseCount, filesThumbQueue, filesThumbUrls, filesViewMode, isManagedAutomationPath,
    normalizeFilePath, sdMountState, sdViewState, setDirectoryGenerationState, setFilesThumbActiveState,
    setFilesThumbObserverState, setRefreshCandidateSelectionState, syncFilesWriteControls,
    syncStorageControls
} from "./session.js"
import { findQuickDir, hideDropMask, matchQuickDirPrefix, revokeAllFileThumbUrls } from "./dialogs.js"
import { renderSdUnmountedNotice, selectedFiles, setSdView, updateSelectionUI } from "./directory.js"

function renderThumbErrorOverlay(tileEl) {
    if(tileEl?.isConnected)Tianshan.thumbError(tileEl.dataset.path);
}

function enqueueThumbLoad(path, imgEl, tileEl, priority = false) {
    if (!path || !imgEl) return;
    if (filesThumbUrls.has(path)) {
        const cached = filesThumbUrls.get(path);
        imgEl.src = cached;
        tileEl?.classList.add('loaded');
        return;
    }
    if (filesThumbInflight.has(path)) return;
    if (filesThumbQueue.some(item => item.path === path)) return;
    const item = { path, imgEl, tileEl, generation: filesThumbGeneration, sessionToken: filesSessionToken };
    if (priority) filesThumbQueue.unshift(item);
    else filesThumbQueue.push(item);
    drainThumbQueue();
}

async function drainThumbQueue() {
    if (filesThumbPauseCount > 0 || filesThumbActive >= 1 || !filesThumbQueue.length) return;
    const item = filesThumbQueue.shift();
    if (!item || item.generation !== filesThumbGeneration || item.sessionToken !== filesSessionToken) {
        drainThumbQueue();
        return;
    }
    if (!item.imgEl.isConnected) {
        drainThumbQueue();
        return;
    }
    setFilesThumbActiveState(filesThumbActive+1);
    filesThumbInflight.add(item.path);
    let url = null;
    try {
        const blob = await api.fileDownload(item.path);
        if (item.generation !== filesThumbGeneration || item.sessionToken !== filesSessionToken || !item.imgEl.isConnected) {
            return;
        }
        url = URL.createObjectURL(blob);
        const ownedUrl = url;
        filesThumbUrls.set(item.path, ownedUrl);
        item.imgEl.onload = () => {
            if (item.generation !== filesThumbGeneration || item.sessionToken !== filesSessionToken || !item.imgEl.isConnected || filesThumbUrls.get(item.path) !== ownedUrl) {
                return;
            }
            item.tileEl?.classList.add('loaded');
        };
        item.imgEl.onerror = () => {
            if (filesThumbUrls.get(item.path) === ownedUrl) {
                try { URL.revokeObjectURL(ownedUrl); } catch (_) {}
                filesThumbUrls.delete(item.path);
            }
            if (item.generation !== filesThumbGeneration || item.sessionToken !== filesSessionToken || !item.tileEl?.isConnected) {
                return;
            }
            item.tileEl.classList.remove('loaded');
            renderThumbErrorOverlay(item.tileEl);
        };
        item.imgEl.src = ownedUrl;
        url = null;
    } catch (_) {
        if (item.generation === filesThumbGeneration && item.sessionToken === filesSessionToken && item.tileEl?.isConnected) {
            item.tileEl.classList.remove('loaded');
            renderThumbErrorOverlay(item.tileEl);
        }
    } finally {
        if (url) { try { URL.revokeObjectURL(url); } catch (_) {} }
        filesThumbInflight.delete(item.path);
        setFilesThumbActiveState(filesThumbActive-1);
        drainThumbQueue();
    }
}

function setupGalleryThumbObserver(listContainer) {
    if (!listContainer) return;
    const tiles = listContainer.querySelectorAll('.img-tile[data-auto-thumb="1"]');
    if (!tiles.length) return;
    const obsGen = filesThumbGeneration;
    const obsSession = filesSessionToken;
    if (typeof IntersectionObserver === 'function') {
        const observer = new IntersectionObserver((entries) => {
            if (observer !== filesThumbObserver || obsGen !== filesThumbGeneration || obsSession !== filesSessionToken) {
                observer.disconnect();
                return;
            }
            entries.forEach(entry => {
                if (!entry.isIntersecting) return;
                const tile = entry.target;
                observer.unobserve(tile);
                if (!tile.isConnected) return;
                const img = tile.querySelector('img.img-thumb');
                if (img && tile.dataset.path) enqueueThumbLoad(tile.dataset.path, img, tile, false);
            });
        }, { rootMargin: '120px' });
        setFilesThumbObserverState(observer);
        tiles.forEach(tile => observer.observe(tile));
    } else {
        tiles.forEach(tile => {
            const img = tile.querySelector('img.img-thumb');
            if (img && tile.dataset.path) enqueueThumbLoad(tile.dataset.path, img, tile, false);
        });
    }
}

function loadOrRetryThumb(btn, path) {
    const tile = btn?.closest('.img-tile');
    const img = tile?.querySelector('img.img-thumb');
    if (!tile || !img || !path) return;
    const oldUrl = filesThumbUrls.get(path);
    if (oldUrl) {
        try { URL.revokeObjectURL(oldUrl); } catch (_) {}
        filesThumbUrls.delete(path);
    }
    tile.classList.remove('loaded');
    img.removeAttribute('src');
    enqueueThumbLoad(path, img, tile, true);
}

function applySdMountState(mounted, { gen = null, force = false, updateListIfUnmounted = true } = {}) {
    if (mounted !== true && mounted !== false && mounted !== null) return false;
    if (!force && typeof gen === 'number' && gen < sdMountState.statusGen) return false;
    if (typeof gen === 'number') sdMountState.statusGen = gen;

    const prev = sdMountState.mounted;
    if (prev !== mounted) {
        sdMountState.epoch++;
        sdMountState.mounted = mounted;
    }

    const sdDot = document.getElementById('files-sd-dot');
    if (sdDot) {
        sdDot.classList.toggle('ok', mounted === true);
        sdDot.title = mounted === true
            ? t('filePage.mounted')
            : (mounted === false ? t('filePage.notMounted') : t('filePage.sdStatusUnknown'));
    }

    syncStorageControls();

    if (mounted === false && updateListIfUnmounted) {
        setDirectoryGenerationState(directoryGeneration+1);
        setSdView('unmounted');
        selectedFiles.clear();
        setRefreshCandidateSelectionState(null);
        revokeAllFileThumbUrls();
        hideDropMask();
        const listContainer = document.getElementById('file-list');
        if (listContainer) renderSdUnmountedNotice(listContainer);
    }

    updateFilesHeaderActions();
    updateSelectionUI();
    syncFilesWriteControls();
    return true;
}

function renderFilesSidebar() {
    const nav = document.getElementById('files-nav-body');
    if (!nav) return;
    const activeQuick = matchQuickDirPrefix(currentFilePath);
    const isSdRootActive = !activeQuick && (currentFilePath === '/sdcard' || currentFilePath.startsWith('/sdcard/'));
    const isAdmin = api.isAdmin();

    Tianshan.fileTools({rootActive:isSdRootActive,folders:FILES_QUICK_DIRS.map(d=>({
        path:d.path,icon:d.icon,label:d.label(),locked:d.path==='/sdcard/config'&&!isAdmin,active:activeQuick?.path===d.path
    }))});
}

function updateFilesHeaderActions() {
    const acts = document.getElementById('files-head-acts');
    if (!acts) return;
    const writable = canWriteSdUi(currentFilePath);
    const isImagesDir = normalizeFilePath(currentFilePath) === '/sdcard/images' && sdMountState.mounted === true;
    const viewReady = sdViewState.state === 'ready' && sdViewState.path === currentFilePath && sdViewState.generation === directoryGeneration;
    Tianshan.fileTools({writable,images:isImagesDir,mode:filesViewMode,ready:viewReady});
}

function updateFilesContextStrip() {
    if(!document.getElementById('files-context-strip'))return;
    const path=normalizeFilePath(currentFilePath);
    const managed=isManagedAutomationPath(path);
    const quick=findQuickDir(path);
    Tianshan.fileTools({context:managed||quick?{managed,root:api.isRoot(),description:managed?t('filePage.managedDirDesc'):quick.desc()}:undefined});
}

export {
    applySdMountState, drainThumbQueue, enqueueThumbLoad, loadOrRetryThumb, renderFilesSidebar,
    renderThumbErrorOverlay, setupGalleryThumbObserver, updateFilesContextStrip,
    updateFilesHeaderActions
}
