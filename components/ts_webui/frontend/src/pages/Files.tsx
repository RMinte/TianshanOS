import {Control} from '../Control'
import {FileList,FlashFiles} from './FileDirectory'
import {Breadcrumb} from './FileDialogs'
import {StorageControls,Folders,FileActions,FileContext} from './FileTools'
import type {SyntheticEvent} from 'react'
export function FilesPage({actions}: {
  actions: Record<'batchDownload'|'batchDelete'|'clearSelection', (event: SyntheticEvent)=>void>
}) {
  return (
<div className="page page-files">
            <section className="card flush files-card" id="files-drop-zone" aria-label={t('files.sdcard')}>
                <aside className="files-nav" aria-label={t('files.commonDirs')}>
                    <div className="files-nav-head">
                        <div className="files-sd-title">
                            <span className="files-sd-dot" id="files-sd-dot" aria-hidden="true"></span>
                            <span className="t-section">{t('files.sdcard')}</span>
                        </div>
                        <div id="storage-controls"><StorageControls/></div>
                    </div>
                    <div className="files-nav-body" id="files-nav-body"><Folders/></div>
                </aside>
                <div className="files-main">
                    <div className="files-head">
                        <Breadcrumb/>
                        <div className="files-head-acts" id="files-head-acts"><FileActions/></div>
                    </div>
                    <FileContext/>
                    <FileList/>
                </div>
                <div className="files-drop-mask hidden" id="files-drop-mask">
                    <svg className="i" style={{"width": "28px", "height": "28px", "color": "var(--accent-text)"}} aria-hidden="true"><use href="#ri-upload-line"/></svg>
                    <div className="t-value" id="files-drop-mask-text" style={{"fontWeight": "600"}}></div>
                </div>
            </section>


            <div className="m-float batch-toolbar hidden" id="batch-toolbar">
                <span className="t-value" id="selected-count">{t('files.selectedBrief', { n: 0 })}</span>
                <span className="vdiv"></span>
                <Control type="button" className="btn sm" onClick={actions.batchDownload}><svg className="i"><use href="#ri-download-line"/></svg>{t('files.batchDownload')}</Control>
                <Control type="button" className="btn sm dg" id="batch-delete-btn" onClick={actions.batchDelete}><svg className="i"><use href="#ri-delete-bin-line"/></svg>{t('files.batchDelete')}</Control>
                <Control type="button" className="btn sm quiet" onClick={actions.clearSelection}>{t('files.clearSelection')}</Control>
            </div>

            <FlashFiles/>
        </div>
  )
}
