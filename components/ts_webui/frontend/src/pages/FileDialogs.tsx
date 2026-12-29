import {SheetLayer} from '../SheetLayer'
import {TextField} from '../TextField'
import {Fragment,useState,useRef} from 'react'
import {GlassButton} from '@/components/liquid-glass'
import {model} from '../model'
import type * as Upload from '../device/files/uploads'
import type * as Preview from '../device/files/preview'
type Hooks=Pick<typeof Upload,'restoreUploadDestination'|'closeUploadDialog'|'removeUploadFile'|'handleFileSelect'|'submitUploadDialog'|'closeRenameDialog'|'closeNewFolderDialog'|'createNewFolder'|'doRename'>
type Item={id:number,name:string,status:string}
type UploadState={items:Item[],dest:string,restore:boolean,waiting:boolean,busy:boolean,disabled:boolean,suggestion?:{reason:string,label:string,use:()=>void}}
type Look={name:string,path:string,size:string,close:()=>void,download:()=>void,url?:string,onError?:()=>void,text?:string,message?:string,large?:boolean}
const dialogs=model<{actions?:Hooks}>({})
const queue=model<UploadState>({items:[],dest:'',restore:false,waiting:false,busy:false,disabled:true})
const look=model<Partial<Look>>({})
const crumbs=model<{path:string,parts:{path:string,label:string}[],visit?:typeof Preview.navigateToPath}>({path:'',parts:[]})
export const setCrumbs=crumbs.update
export const uploadState=queue.update
export const filePreview=look.update
export function fileDialogs(actions:Hooks|null){
 dialogs.update(null);queue.update(null);look.update(null)
 if(actions)dialogs.update({actions})
}
const icon=(key:string)=><svg className="i" aria-hidden="true"><use href={'#ri-'+key+'-line'}/></svg>
export function Breadcrumb(){
 const {path,parts,visit}=crumbs.useValue()
 return <div className="files-head-left" id="breadcrumb">
  {parts.map((p,i)=><Fragment key={p.path}>
   {i>0&&<span className="files-crumb-sep">/</span>}
   <button type="button" className={i===parts.length-1?'files-title-btn current':'files-parent-link'} data-path={p.path} onClick={()=>visit?.(p.path)}>{p.label}</button>
  </Fragment>)}
  <span className="files-path-note" title={path}>{path}</span>
 </div>
}
function UploadDialog({a}:{a:Hooks}){
 const {items,dest,restore,waiting,busy,disabled,suggestion}=queue.useValue()
 const [drag,setDrag]=useState(false)
 const input=useRef<HTMLInputElement>(null)
 return <SheetLayer cancel=".sf button:not(.primary)" files id="upload-modal" aria-label={t('files.uploadTitle')} persistent data-files-body-modal="1">
  <div className="sheet m-float" style={{width:520}}>
   <div className="sh"><span className="st">{t('files.uploadTitle')}</span></div>
   <div className="sb">
    <div className="upload-dest-bar"><span>{t('files.targetDir')}</span>
     <span className="upload-dest-right"><span className="mono" id="upload-dest-path">{dest}</span>
      <GlassButton size="sm" className={restore?'':'hidden'} id="upload-dest-restore" onClick={()=>a.restoreUploadDestination()}>{t('files.restoreFolder')}</GlassButton></span></div>
    <div className={'dz'+(drag?' drag-over':'')} id="upload-area" role="button" tabIndex={0} aria-disabled={busy}
     onClick={()=>{if(!busy)input.current?.click()}} onKeyDown={e=>{if(!busy&&['Enter',' '].includes(e.key)){e.preventDefault();input.current?.click()}}}
     onDragOver={e=>{e.preventDefault();e.stopPropagation();setDrag(!busy)}} onDragLeave={e=>{e.stopPropagation();setDrag(false)}}
     onDrop={e=>{e.preventDefault();e.stopPropagation();setDrag(false);if(!busy)a.handleFileSelect({target:{files:e.dataTransfer.files}})}}>
     <div>{icon('upload')}<div className="t-label mt-1.5">{t('files.pickOrDrop')}</div></div>
     <input ref={input} type="file" id="file-input" multiple style={{display:'none'}} onClick={e=>e.stopPropagation()} onChange={e=>a.handleFileSelect(e)}/>
    </div>
    <div id="upload-inflight-note" className={'upload-inflight-note'+(waiting?'':' hidden')} role="status">{t('filePage.uploadWaitingInflight')}</div>
    <div id="upload-route-hint" className={'upload-route-hint'+(suggestion?'':' hidden')}>{suggestion&&<>
     <span>{suggestion.reason}</span><GlassButton size="sm" onClick={suggestion.use}>{t('files.useFolder',{name:suggestion.label})}</GlassButton></>}</div>
    <div className="grp mt-3" id="upload-list">
     {items.map((item,index)=><div className="upload-item row" key={item.id} data-item-id={item.id}>
      <span>{item.name}</span><span className="upload-item-state">{item.status}</span>
      <GlassButton size="sm" className="!px-2" aria-label={t('common.delete')} disabled={busy} onClick={()=>a.removeUploadFile(index)}>{icon('close')}</GlassButton>
     </div>)}
    </div>
   </div>
   <div className="sf">
    <GlassButton size="lg" onClick={()=>a.closeUploadDialog()}>{t('common.cancel')}</GlassButton>
    <GlassButton size="lg" className="primary" material="tinted" id="upload-btn" disabled={disabled} onClick={()=>a.submitUploadDialog()}>{t('common.upload')}</GlassButton>
   </div>
  </div>
 </SheetLayer>
}
function NameDialog({a,rename}:{a:Hooks,rename:boolean}){
 const prefix=rename?'rename':'newfolder'
 const title=t(rename?'files.renameTitle':'files.newFolderTitle')
 const name=t(rename?'files.newName':'common.name')
 return <SheetLayer cancel=".sf button:not(.primary)" files id={prefix+'-modal'} persistent data-files-body-modal="1" aria-label={title}>
  <div className="sheet m-float" style={{width:460}}>
   <div className="sh"><span className="st">{title}</span></div>
   <div className="sb"><div className="grp"><div className="row"><div className="rl">{name}</div><div className="rc">
    <TextField className="field" style={{width:220,maxWidth:'100%'}} aria-label={name} id={rename?'rename-input':'new-folder-name'} placeholder={t(rename?'files.newNamePlaceholder':'files.folderNamePlaceholder')}/>
   </div></div></div></div>
   <div className="sf">
    <GlassButton size="lg" onClick={()=>rename?a.closeRenameDialog():a.closeNewFolderDialog()}>{t('common.cancel')}</GlassButton>
    <GlassButton size="lg" className="primary" material="tinted" id={prefix+'-confirm-btn'} onClick={()=>rename?a.doRename():a.createNewFolder()}>{t(rename?'common.confirm':'files.create')}</GlassButton>
   </div>
  </div>
 </SheetLayer>
}
function QuickLook(){
 const v=look.useValue()
 return <SheetLayer cancel=".xbtn" files id="file-preview-modal" persistent aria-label={v.name} data-files-body-modal="1">
  {v.path&&<div className="sheet m-float" style={{width:620}}>
   <div className="sh"><span className="st">{v.name}</span><GlassButton size="sm" className="xbtn !px-2" aria-label={t('common.close')} onClick={v.close}>{icon('close')}</GlassButton></div>
   <div className="sb">
    <div className="ql-meta"><span className="mono" id="ql-meta-path">{v.path}</span><span id="ql-meta-size">{v.size}</span></div>
    <div id="ql-content">
     {v.large?<div className="files-empty py-7 px-3"><div className="files-empty-desc">{t('filePage.previewTooLarge')}</div></div>:
      v.message?<p className="t-note">{v.message}</p>:v.url?<div className="ql-img-wrap"><img src={v.url} alt={v.name} onError={v.onError}/></div>:
      v.text!==undefined?<pre className="ql-code">{v.text}</pre>:<div className="loading"><span className="spin"/><span>{t('common.loading')}</span></div>}
    </div>
   </div>
   <div className="sf"><GlassButton size="lg" onClick={v.close}>{t('common.close')}</GlassButton>
    <GlassButton size="lg" className="primary" material="tinted" id="ql-download-btn" onClick={v.download}>{icon('download')}{t('common.download')}</GlassButton></div>
  </div>}
 </SheetLayer>
}
export function FileDialogs(){
 const {actions}=dialogs.useValue()
 return actions?<><UploadDialog a={actions}/><NameDialog a={actions} rename={false}/><NameDialog a={actions} rename/><QuickLook/></>:null
}
