import './files.css'
import {clientActions} from '../actions'
import {useSyncExternalStore} from 'react'
import {flushSync} from 'react-dom'
import {GlassButton,GlassButtonGroup,GlassButtonGroupItem} from '@/components/liquid-glass'
import {GlassDropdownMenu,GlassDropdownMenuTrigger,GlassDropdownMenuItem,GlassDropdownMenuContent,GlassDropdownMenuSeparator} from '@/components/liquid-glass/glass-dropdown-menu'

type Folder={label:string,path:string,icon:string,locked?:boolean,active:boolean}
type Mode='grid'|'list'
type Storage={mounted:boolean|null,busy:boolean,legacy:boolean,format?:boolean,canFormat?:boolean,locked?:boolean,meta?:string}
type Tools={
 storage?:Storage,folders?:Folder[],rootActive?:boolean,writable?:boolean,images?:boolean,ready?:boolean,mode?:Mode,
 context?:{managed:boolean,root:boolean,description:string}
}
declare const sdInitUI:{triggerUnmountedInspect():Promise<void>,openFillDialog():Promise<void>,openFormatDialog():Promise<void>}
let state:Tools={}
const listeners=new Set<()=>void>()
function subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
export function fileTools(patch:Tools|null){
 state=patch?{...state,...patch}:{}
 flushSync(()=>listeners.forEach(fn=>fn()))
}
const useTools=()=>useSyncExternalStore(subscribe,()=>state)
function icon(name:string){return <svg className="i" aria-hidden="true"><use href={'#ri-'+name+'-line'}/></svg>}
export function StorageControls(){
 const {storage:s}=useTools()
 if(!s)return null
 const [action,label,glyph,perform]=s.mounted===true?['unmount','filePage.unmountSdCard','eject',clientActions.unmountSdCard] as const:
   s.mounted===false?['mount','filePage.mountSdCard','sd-card',clientActions.mountSdCard] as const:['retry','files.retry','refresh',clientActions.refreshFilesPage] as const
 if(s.legacy)return <GlassButton size="sm" className="w-8 !px-0" data-storage={action} title={t(label)} aria-label={t(label)}
   disabled={s.busy} onClick={()=>perform()}>{icon(glyph)}</GlassButton>
 return <GlassDropdownMenu>
   <GlassButtonGroup size="sm" aria-label={t('sdCard.manageSd')}>
     <GlassButtonGroupItem data-storage={action} title={t(label)} aria-label={t(label)} disabled={s.busy} onClick={()=>perform()}>{icon(glyph)}</GlassButtonGroupItem>
     <GlassDropdownMenuTrigger asChild>
      <GlassButtonGroupItem id="sd-manage-btn" title={t('sdCard.manageSd')} aria-label={t('sdCard.manageSd')} disabled={s.busy}>{icon('more')}</GlassButtonGroupItem>
     </GlassDropdownMenuTrigger>
   </GlassButtonGroup>
   <GlassDropdownMenuContent id="sd-manage-menu" align="start">
     {s.meta&&<div className="sd-menu-meta">{s.meta}</div>}
     {s.mounted?<GlassDropdownMenuItem data-sd-action="fill" onSelect={()=>{void sdInitUI.openFillDialog()}}>
        {icon('folder-add')}{t('sdCard.menuFill')}
      </GlassDropdownMenuItem>:<GlassDropdownMenuItem data-sd-action="inspect" onSelect={()=>{void sdInitUI.triggerUnmountedInspect()}}>
        {icon('refresh')}{t('sdCard.menuInspect')}
      </GlassDropdownMenuItem>}
     {s.format&&<><GlassDropdownMenuSeparator/><GlassDropdownMenuItem destructive data-sd-action="format"
        disabled={!s.canFormat} title={s.locked?t('sdCard.menuLockedHint'):undefined} onSelect={()=>{void sdInitUI.openFormatDialog()}}>
        {icon('eraser')}{t('sdCard.menuFormat')}
     </GlassDropdownMenuItem></>}
   </GlassDropdownMenuContent>
 </GlassDropdownMenu>
}
function Directory({folder}:{folder:Folder}){
 return <button type="button" data-path={folder.path} className={'files-nav-item'+(folder.active?' on':'')} onClick={()=>clientActions.navigateToPath(folder.path)}>
   <svg className="i" aria-hidden="true"><use href={'#'+folder.icon}/></svg>
   <span className="files-nav-item-text">{folder.label}</span>
   {folder.locked&&<svg className="i files-nav-lock" aria-hidden="true"><use href="#ri-lock-line"/></svg>}
 </button>
}
export function Folders(){
 const {folders,rootActive}=useTools()
 return <>
  <div className="files-nav-sec spaces">
    <div className="files-nav-title">{t('files.commonDirs')}</div>
    {folders?.map(folder=><Directory key={folder.path} folder={folder}/>)}
  </div>
  <div className="files-nav-divider"/>
  <div className="files-nav-sec">
    <div className="files-nav-title">{t('files.allFiles')}</div>
    <Directory folder={{active:!!rootActive,path:'/sdcard',icon:'ri-hard-drive-line',label:t('files.sdRoot')}}/>
  </div>
 </>
}
export function FileActions(){
 const {mode,images,writable,ready}=useTools()
 return <>
  {images&&<GlassButtonGroup className="files-view-group" size="sm" aria-label={t('files.galleryView')}>
   {(['grid','list'] as const).map(value=>{
    const label=t(value==='grid'?'files.galleryView':'files.listView')
    return <GlassButtonGroupItem key={value} disabled={!ready} aria-pressed={mode===value} aria-label={label} reveal={label}
      onClick={()=>clientActions.setFilesViewMode(value)}>{icon(value==='grid'?'apps':'file-list')}</GlassButtonGroupItem>
   })}
  </GlassButtonGroup>}
  <GlassButton size="sm" id="files-refresh" aria-label={t('common.refresh')} className="w-8 !px-0" onClick={()=>clientActions.refreshFilesPage()}>{icon('refresh')}</GlassButton>
  {writable&&<span role="group" className="files-write-group" aria-label={t('files.sdcard')}>
    <GlassButton size="sm" onClick={()=>clientActions.showUploadDialog()}>{icon('upload')}{t('files.uploadFiles')}</GlassButton>
    <GlassButton size="sm" onClick={()=>clientActions.showNewFolderDialog()}>{icon('folder-add')}{t('files.newFolder')}</GlassButton>
  </span>}
 </>
}
export function FileContext(){
 const {context}=useTools()
 return <div id="files-context-strip" className={'files-ctx'+(context?.managed?' managed':'')} hidden={!context}>
  {context&&<>
    <div className="files-ctx-main">{icon(context.managed?'lock':'information')}<span>{context.description}</span></div>
    {context.managed&&(context.root?<GlassButton size="sm" iconPosition="start" onClick={()=>{location.hash='/automation'}} icon={icon('arrow-right')}>{t('quickActionNotice.goAutomation')}</GlassButton>
      :<span className="t-note">{t('filePage.managedDirAdminHint')}</span>)}
  </>}
 </div>
}
