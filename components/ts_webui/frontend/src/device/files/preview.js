import { capturePageValidity } from "../config/store.js"
import {
    FILES_PREVIEW_TEXT_MAX_BYTES, filesPreviewGeneration, filesPreviewObjectUrl, filesSessionToken,
    normalizeFilePath, sdMountState, setFilesPreviewGenerationState, setFilesPreviewObjectUrlState,
    setFilesPreviewPauseReleaseState
} from "./session.js"
import {
    closeFilesModalLayer, isImageFileName, matchQuickDirPrefix, openFilesModalLayer, pauseThumbQueue,
    releasePreviewPause, revokePreviewObjectUrl
} from "./dialogs.js"
import { applySdMountState } from "./images.js"
import { loadDirectory } from "./directory.js"
import { downloadFile } from "./uploads.js"
import { failureText } from "../shared/feedback.js"

async function openFileQuickLook(path, knownSize) {
    const modal = document.getElementById('file-preview-modal');
    if (!modal) return;
    const generation = setFilesPreviewGenerationState(filesPreviewGeneration+1);
    const sessionToken = filesSessionToken;
    revokePreviewObjectUrl();
    releasePreviewPause();
    setFilesPreviewPauseReleaseState(pauseThumbQueue());

    const name = path.split('/').pop() || path;
    const sizeText = typeof knownSize === 'number' ? formatFileSize(knownSize) : '';
    Tianshan.filePreview(null);
    Tianshan.filePreview({name,path,size:sizeText,close:()=>closeFileQuickLook(),download:()=>downloadFile(path)});
    Tianshan.setSheetOpen(modal.id,true);
    openFilesModalLayer(modal, { initialFocus: '.sf button' });

    const isCurrent = () => generation === filesPreviewGeneration && sessionToken === filesSessionToken && !modal.classList.contains('hidden');
    if (isImageFileName(name)) {
        try {
            const blob = await api.fileDownload(path);
            if (!isCurrent()) return;
            const url = URL.createObjectURL(blob);
            setFilesPreviewObjectUrlState(url);
            Tianshan.filePreview({url,onError:()=>{
                if(filesPreviewObjectUrl===url)revokePreviewObjectUrl();
                if(isCurrent())Tianshan.filePreview({message:t('filePage.previewLoadFailed')});
            }});
        }catch(error){
            if(isCurrent())Tianshan.filePreview({message:failureText({op:'file.preview',error,endpoint:'storage.download',write:false})});
        }
        return;
    }
    if(typeof knownSize==='number'&&knownSize>FILES_PREVIEW_TEXT_MAX_BYTES){
        Tianshan.filePreview({large:true});
        return;
    }
    try{
        const res=requireApiSuccess(await api.call('storage.read',{path},'POST'),'storage.read');
        if(!isCurrent())return;
        const data=res.data||{};
        Tianshan.filePreview({size:typeof data.size==='number'?formatFileSize(data.size):sizeText,
            text:data.type==='json'?JSON.stringify(data.content,null,2)??'':String(data.content??'')});
    }catch(error){
        if(!isCurrent())return;
        const raw=String(error?.rawMessage||error?.message||'');
        Tianshan.filePreview({message:/too large/i.test(raw)?t('filePage.previewTooLarge')
            :failureText({op:'file.preview',error,endpoint:'storage.read',write:false})});
    }
}

function closeFileQuickLook({ restoreFocus = true } = {}) {
    setFilesPreviewGenerationState(filesPreviewGeneration+1);
    revokePreviewObjectUrl();
    releasePreviewPause();
    const modal = document.getElementById('file-preview-modal');
    if (modal) {
        Tianshan.setSheetOpen(modal.id,false);
        closeFilesModalLayer(modal, { restoreFocus });
    }
}

let storageStatusGeneration = 0;
async function loadStorageStatus() {
    const generation = ++storageStatusGeneration;
    const statusGen = ++sdMountState.statusGen;
    const sessionToken = filesSessionToken;
    const pageCurrent = capturePageValidity();
    try {
        const status = requireApiSuccess(await api.storageStatus(), 'storage.status');
        if (!pageCurrent() || generation !== storageStatusGeneration || sessionToken !== filesSessionToken) return;
        const sdVal = status.data?.sd?.mounted;
        if (typeof sdVal === 'boolean') {
            applySdMountState(sdVal, { gen: statusGen, updateListIfUnmounted: true });
        } else {
            applySdMountState(null, { gen: statusGen, updateListIfUnmounted: false });
        }
    } catch (e) {
        if (!pageCurrent() || generation !== storageStatusGeneration || sessionToken !== filesSessionToken) return;
        applySdMountState(null, { gen: statusGen, updateListIfUnmounted: false });
    }
}

function updateBreadcrumb(path) {
    const container = document.getElementById('breadcrumb');
    if (!container) return;
    const norm = normalizeFilePath(path);
    const matched = matchQuickDirPrefix(norm);
    const base=matched?.path||(norm.startsWith('/sdcard/')?'/sdcard':norm);
    const parts=[{path:base,label:matched?.label()||(base==='/sdcard'?t('files.sdRoot'):base)}];
    let current=base;
    for(const label of norm.slice(base.length).split('/').filter(Boolean)){
        current+='/'+label;
        parts.push({path:current,label});
    }
    Tianshan.setCrumbs({path:norm,parts,visit:navigateToPath});
}

function navigateToPath(path) {
    loadDirectory(path);
}

function formatFileSize(bytes) {
    if (bytes === 0) return '0 B';
    if (bytes === undefined) return '-';
    const units = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    return (bytes / Math.pow(1024, i)).toFixed(i > 0 ? 1 : 0) + ' ' + units[i];
}

function setStorageStatusGenerationState(next){ storageStatusGeneration=next; return next; }

export {
    closeFileQuickLook, formatFileSize, loadStorageStatus, navigateToPath, openFileQuickLook,
    setStorageStatusGenerationState, storageStatusGeneration, updateBreadcrumb
}
