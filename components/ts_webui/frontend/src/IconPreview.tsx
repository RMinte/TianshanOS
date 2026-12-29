import {GlassTabs} from './ThemeControls'
import {useLayoutEffect,useRef,useState} from 'react'
import {clientActions} from './actions'
import {model} from './model'

const previews=model<Record<string,string>>({})
export function previewIcon(id:string,path:string){previews.update({[id]:path||''})}
export function IconPreview({id}:{id:string}){
 const path=previews.useValue()[id]
 return <Preview key={path} path={path}/>
}
function Preview({path}:{path:string}){
 const image=useRef<HTMLImageElement>(null)
 const [failed,fail]=useState(false)
 useLayoutEffect(()=>{
  if(!image.current)return
  let active=true
  void clientActions.loadFileIcon(image.current,path,()=>{if(active)fail(true)})
  return ()=>{active=false}
 },[path])
 return !failed&&path?.startsWith('/sdcard/')?<img ref={image} alt="icon"/>:
  <span className="preview-placeholder">{t(failed?'sshPage.iconPreviewFailed':'sshPage.iconPreviewNone')}</span>
}

const tabs=model({rule:'emoji',command:'emoji'})
export const iconTab=tabs.update
export function IconTabs({kind}:{kind:'rule'|'command'}){
 const selected=tabs.useValue()[kind]
 const set=kind==='rule'?clientActions.switchRuleIconType:clientActions.switchCmdIconType
 return <div className="icon-type-tabs" data-icon-tabs={kind}>
  <GlassTabs size="sm" aria-label={t('automation.iconLabel')} value={selected} onValueChange={set}
   options={[{value:'emoji',label:t('automation.iconTab')},{value:'image',label:t('automation.imageTab')}]}/>
 </div>
}
