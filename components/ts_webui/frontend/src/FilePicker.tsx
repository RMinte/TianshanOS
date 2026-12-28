import {SheetLayer} from './SheetLayer'
import {Control} from './Control'
import {HomeDialog,HomeTitle,HomeFooter,HomeClose,dismissHomeDialog} from './HomeDialog'
import {clientActions} from './actions'
import {Fragment,useSyncExternalStore} from 'react'
import {createPortal,flushSync} from 'react-dom'
import {GlassButton} from '@/components/liquid-glass'

export type FileEntry={name:string,type:string,size:number}
type Picker={path:string,opener:HTMLElement|null,select:(path:string)=>void,entries?:FileEntry[],error?:string,missing?:boolean}
let owner:Picker|null=null
const subscribers=new Set<()=>void>()
function subscribe(fn:()=>void){subscribers.add(fn);return ()=>{subscribers.delete(fn)}}
function publish(next:Picker|null){
 owner=next
 flushSync(()=>subscribers.forEach(fn=>fn()))
}
export async function browse(path:string){
 if(!owner)return
 const token={path,select:owner.select,opener:owner.opener}
 publish(token)
 const result=await clientActions.readImages(path)
 if(token===owner)publish({...token,...result})
}
export function pickImage(opener:HTMLElement|null,select:Picker['select'],path:string){
 owner={opener,select,path}
 return browse(path)
}
export function closePicker(){
 if(!owner)return
 const opener=owner.opener
 publish(null)
 if(opener?.isConnected)opener.focus({preventScroll:true})
}
export function pickerActive(){return owner!==null}
const icon=(name:string)=><svg className="i" aria-hidden="true"><use href={'#ri-'+name+'-line'}/></svg>
export function FilePicker(){
 const model=useSyncExternalStore(subscribe,()=>owner)
 if(!model)return null
 const parts=model.path.split('/').filter(Boolean)
 const home=!!model.opener?.closest('#led-modal')
 const title=t('files.pickImageTitle')
 const sheet=<div className={home?'sheet':'sheet m-float'} style={home?undefined:{width:560}}>
   <div className="sh">{home?<HomeTitle>{title}</HomeTitle>:<span className="st">{title}</span>}</div>
   <div className="sb">
    <div className="acts flex-wrap items-center mb-3">
     <GlassButton size={home?"md":"sm"} aria-label={t('files.rootDir')} title={t('files.rootDir')} onClick={()=>browse('/sdcard')}>{icon('home')}</GlassButton>
     <span id="file-picker-current-path" className="contents">{parts.map((part,i)=>{
      const path='/'+parts.slice(0,i+1).join('/')
      return <Fragment key={path}><span className="t-note">/</span>
        {i===parts.length-1?<span className="t-body font-semibold">{part}</span>:<button type="button" data-path={path} onClick={()=>browse(path)}>{part}</button>}
      </Fragment>
     })}</span>
    </div>
    <div className="card flush" id="file-picker-list">
     {model.error?<span className="state bad">{model.error}</span>:model.missing?
       <div className="between"><span>{t('filePage.dirNotExist')}</span><GlassButton size={home?"md":"sm"} iconPosition="start" icon={icon('folder-add')} onClick={()=>clientActions.createAndOpenDir(model.path)}>{t('filePage.createDir')}</GlassButton></div>:
       !model.entries?.length?<div className="tr table-message">{t(model.entries?'filePage.noImages':'common.loading')}</div>:
       model.entries.map(file=>{
         const path=model.path.replace(/\/$/,'')+'/'+file.name
         const folder=file.type==='directory'||file.type==='dir'
         return <button type="button" className="tr w-full text-left" style={{gridTemplateColumns:'24px minmax(0,1fr) 90px'}} key={path}
           data-path={path} data-directory={folder} onClick={()=>{
             if(folder)return void browse(path)
             if(home){
              dismissHomeDialog(document.getElementById('file-picker-modal')!,()=>model.select(path))
             }else{
              closePicker()
              model.select(path)
             }
           }}>{icon(folder?'folder':'file-text')}<span className="wrap-anywhere">{file.name}</span><span>{folder?'-':clientActions.formatFileSize(file.size)}</span></button>
       })}
    </div>
   </div>
   {home?<HomeFooter className="sf"><HomeClose>{t('common.cancel')}</HomeClose></HomeFooter>:
    <div className="sf"><Control type="button" className="btn lg" onClick={closePicker}>{t('common.cancel')}</Control></div>}
  </div>
 return createPortal(home?
  <HomeDialog id="file-picker-modal" title={title} initialFocus=".sf button" onDismiss={closePicker}>{sheet}</HomeDialog>:
  <SheetLayer cancel=".sf button" id="file-picker-modal" aria-label={title} onClick={e=>{if(e.target===e.currentTarget)closePicker()}}>{sheet}</SheetLayer>,document.body)
}
