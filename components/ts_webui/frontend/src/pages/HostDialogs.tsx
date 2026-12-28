import {SheetLayer} from '../SheetLayer'
import {EditorNotice} from '../FormFeedback'
import {PasswordField} from '../PasswordField'
import {useState,type ReactNode} from 'react'
import {createPortal} from 'react-dom'
import {GlassButton} from '@/components/liquid-glass'
import {GlassInput} from '@/components/liquid-glass/glass-input'
import {model} from '../model'

type Failure={message:string,details?:string}
type Output={message:string,details?:string,tone?:'error'|'success'|'warning',extra?:Failure}
type Box='deploy-result'|'revoke-result'|'revoke-host-result'
const outputs=model<Partial<Record<Box,Output>>>({})
export function keyOutput(id:Box,output?:Output){outputs.update({[id]:output})}
export function KeyOutput({id}:{id:Box}){
 const output=outputs.useValue()[id]
 return <div id={id} className={'result-box mt-3 '+(output?output.tone||'':'hidden')} role="status">
  {output&&<Message key={output.message} value={output}/>}
 </div>
}
function Message({value:v}:{value:Output}){
 const [open,toggle]=useState(false)
 return <>
  <span className="note-msg">{v.message}</span>
  {v.extra&&<p title={v.extra.details}>{v.extra.message}</p>}
  {v.details&&<> <button type="button" className="note-more" aria-expanded={open} onClick={()=>toggle(!open)}>{t(open?'failure.details.hide':'failure.details.show')}</button>
   <span className="note-detail" hidden={!open}>{v.details}</span></>}
 </>
}
type Panel=
 | {kind:'host-edit',host:{id:string,host:string,port:number,username:string,keyid?:string,auth_type:string},save:()=>void}
 | {kind:'revoke-host',target:string,label:string,revoke:()=>void,remove?:()=>void}
 | {kind:'fingerprint-info',target:string,type:string,fingerprint:string,copy:()=>void}
 | {kind:'pubkey',name:string,type:string,comment?:string,value:string,copy:()=>void,download:()=>void}
type Active=Panel&{close:()=>void}
const panels=model<{view?:Active}>({})
export const hostPanel=panels.update
export function offerHostRemoval(remove:()=>void){
 const {view}=panels.read()
 if(view?.kind==='revoke-host')hostPanel({view:{...view,remove}})
}
function Row({label,children}:{label:string,children:ReactNode}){
 return <div className="row"><div className="rl">{label}</div><div className="rc">{children}</div></div>
}
const icon=(name:string)=><svg className="i" aria-hidden="true"><use href={'#ri-'+name+'-line'}/></svg>
export function HostDialogs(){
 const {view:v}=panels.useValue()
 if(!v)return null
 const id=v.kind+'-modal'
 const prompt=v.kind==='host-edit'||v.kind==='revoke-host'
 const dismiss=<GlassButton data-dismiss-host="" size="lg" onClick={()=>v.close()} material={prompt?'clear':'tinted'} className={prompt?'':'primary'}>{t(prompt?'common.cancel':'common.close')}</GlassButton>
 let title:string,content:ReactNode,buttons:ReactNode
 if(v.kind==='host-edit'){
  const h=v.host
  title=t('automationConfig.editHost')
  const field=(key:'host'|'username'|'keyid',label:string)=><Row label={label}>
   <GlassInput id={'host-edit-'+key} defaultValue={h[key]||''} size="sm" className="w-55 max-w-full" clearLabel={t('common.clear')} aria-label={label}/>
  </Row>
  content=<><div className="grp">
   <Row label={t('securityPage.hostId')}><span className="mono">{h.id}</span></Row>
   {field('host',t('automationConfig.hostAddress'))}
   <Row label={t('automationConfig.hostPort')}><input type="number" className="field num w-55" defaultValue={h.port} id="host-edit-port" aria-label={t('automationConfig.hostPort')}/></Row>
   {field('username',t('automationConfig.hostUser'))}{h.auth_type==='key'&&field('keyid',t('automationConfig.hostKey'))}
  </div><p className="t-note mt-5">{t('automationConfig.hostEditHint')}</p></>
  buttons=<>{dismiss}<GlassButton size="lg" className="primary" material="tinted" onClick={v.save}>{t('common.save')}</GlassButton></>
 }else if(v.kind==='revoke-host'){
  title=t('securityPage.revokeKeyFromHost')
  content=<><div className="t-note mb-2">{t('securityPage.revokeKeyFromHostDesc',{host:v.target,keyid:v.label})}</div>
   <div className="grp"><Row label={t('securityPage.serverPassword')}>
    <div className="w-52 max-w-full"><PasswordField id="revoke-host-password" size="sm" label={t('securityPage.serverPassword')}
     autoComplete="off" placeholder={t('securityPage.serverPasswordPlaceholder')}/></div>
   </Row></div>
   <KeyOutput id="revoke-host-result"/></>
  buttons=<>{dismiss}<GlassButton size="lg" id="revoke-host-btn" className="primary bad" material="tinted" title={t('securityPage.revokeHostHint')}
   onClick={v.remove||v.revoke}>{t(v.remove?'automationConfig.deleteLocalHost':'automationConfig.revokeRemoteKey')}</GlassButton></>
 }else if(v.kind==='fingerprint-info'){
  title=t('ui.fingerprintTitle')
  content=<><div className="grp"><Row label={t('common.host')}><span className="mono">{v.target}</span></Row>
   <Row label={t('common.type')}><span className="mono">{v.type}</span></Row></div>
   <div className="gt">{t('ui.fingerprintLabel')}</div><div className="grp py-3 px-4"><div className="mono select-text break-all" id="fingerprint-info-value">{v.fingerprint}</div></div></>
  buttons=<><GlassButton size="lg" onClick={v.copy}>{icon('file-copy')}{t('ui.copyBtn')}</GlassButton>{dismiss}</>
 }else{
  title=t('securityPage.pubkeyExport')+' - '+v.name
  content=<><div className="t-note mb-2.5">{t('securityPage.keyTypeLabel')}: {v.type}{v.comment?' | '+t('securityPage.commentLabel')+': '+v.comment:''}</div>
   <textarea id="pubkey-content" className="field mono" readOnly value={v.value} style={{height:150}} title={t('securityPage.pubkeyHint')}/></>
  buttons=<><GlassButton size="lg" onClick={v.copy}>{icon('file-copy')}{t('common.copyToClipboard')}</GlassButton>
   <GlassButton size="lg" onClick={v.download}>{icon('download')}{t('files.downloadFile')}</GlassButton>{dismiss}</>
 }
 return createPortal(<SheetLayer cancel="[data-dismiss-host]" key={id} id={id} className="modal show" aria-label={title}
  onClick={e=>{if(e.target===e.currentTarget&&v.kind==='fingerprint-info')v.close()}}>
  <div className="sheet m-float" style={{width:v.kind==='fingerprint-info'?520:560}}>
   <div className="sh"><span className="st">{title}</span></div>
   <div className="sb"><EditorNotice id={id}/> {content}</div><div className="sf flex-wrap">{buttons}</div>
  </div>
 </SheetLayer>,document.body)
}
