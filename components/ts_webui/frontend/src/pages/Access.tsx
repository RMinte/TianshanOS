import {DialogActions,DialogClose} from '../DialogFrame'
import {clientActions} from '../actions'
import {useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react'
import {flushSync} from 'react-dom'
import {GlassButton} from '@/components/liquid-glass'
import {GlassDialog,GlassDialogContent,GlassDialogTitle} from '@/components/liquid-glass/glass-dialog'
import {Password} from './NetworkDialogs'

export type Info={runId:number,running:boolean,success:boolean,failed:boolean,summary:string,phase:string,stage:string,
 failureStage?:string,technicalError?:string,outputTail?:string}
export type LogPage={run_id:number,output:string,next_offset:number,done:boolean}
type Access={info?:Info,uncertain?:string,dialog?:'password'|Info,open?:boolean}
let state:Access={}
const listeners=new Set<()=>void>()
function subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
export function accessState(patch:Access|null){
 state=patch?{...state,...patch}:{}
 flushSync(()=>listeners.forEach(fn=>fn()))
}
function Result({info,widen}:{info:Info,widen:(open:boolean)=>void}){
 const scroll=useRef<HTMLDivElement>(null)
 const [output,setOutput]=useState('')
 const cursor=useRef({finished:false,loading:false,text:'',offset:0})
 const technical=[
  info.failureStage?t('networkPage.lpmuAccessFailureStage',{stage:clientActions.getNetworkLpmuAccessStageLabel(info.failureStage)}):'',
  info.technicalError?t('networkPage.lpmuAccessTechnicalDetail',{error:info.technicalError}):''
 ].filter(Boolean).join('\n')
 useLayoutEffect(()=>{if(scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight},[output])
 async function toggle(details:HTMLDetailsElement){
  const c=cursor.current
  const active=()=>state.open&&state.dialog===info&&details.isConnected
  if(!active())return
  widen(details.open)
  if(!details.open||c.loading)return
  if(c.finished){
   if(scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight
   return
  }
  c.loading=true
  setOutput(t('common.loading'))
  try{
   do{
    const data=await clientActions.readAccessLog(info.runId,c.offset)
    if(!active())return
    if(!data||data.run_id!==info.runId||typeof data.output!=='string'||typeof data.done!=='boolean'||
      !Number.isSafeInteger(data.next_offset)||data.next_offset<c.offset||(!data.done&&data.next_offset===c.offset))
      throw new Error(t('networkPage.lpmuAccessLogInvalidPage'))
    c.text+=data.output
    c.offset=data.next_offset
    c.finished=data.done
   }while(!c.finished&&details.open)
   setOutput(c.text||t('networkPage.lpmuAccessLogEmpty'))
  }catch(error){
   c.finished=true
   if(active())setOutput(clientActions.failureText({op:'network.lpmulog',error,endpoint:'lpmu.access.log',write:false})+
     (info.outputTail?'\n\n'+t('networkPage.lpmuAccessLastOutput',{output:info.outputTail}):''))
  }finally{c.loading=false}
 }
 return <div className="sb overflow-auto min-h-0">
  <div className={'state '+(info.success?'ok':'bad')}>{t(info.success?'networkPage.lpmuAccessSuccess':'networkPage.lpmuAccessFailed')}</div>
  <div className="t-body mt-2 mb-4 whitespace-pre-line wrap-anywhere">{info.summary}</div>
  {info.success&&<div className="grp">
   <div className="row"><div className="rl">{t('networkPage.lpmuAccessInternet')}</div><div className="rc"><span className="state ok">{t('networkPage.lpmuAccessInternetConfirmed')}</span></div></div>
   <div className="row"><div className="rl">{t('networkPage.lpmuAccessConfiguration')}</div><div className="rc">{t('networkPage.lpmuAccessConfigurationDone')}</div></div>
  </div>}
  <details className="grp lpmu-log" onToggle={e=>toggle(e.currentTarget)}>
   <summary className="row lpmu-log-toggle"><span className="rl">{t('networkPage.lpmuAccessLog')}</span><svg className="i"><use href="#ri-arrow-down-line"/></svg></summary>
   <div className="term logv lpmu-log-output" ref={scroll} role="region" aria-label={t('networkPage.lpmuAccessLog')}>
    <pre>{output&&technical?technical+'\n\n':''}{output}</pre>
   </div>
  </details>
 </div>
}
function Dialog({dialog,open}:{dialog:'password'|Info,open:boolean}){
 const [wide,widen]=useState(false)
 const password=dialog==='password'
 function close(){
  if(state.dialog!==dialog)return
  if(password)clientActions.closeNetworkLpmuPasswordModal()
  else accessState({open:false})
 }
 return <GlassDialog open={open} onOpenChange={next=>{if(!next)close()}}
  onOpenChangeComplete={next=>{if(!next&&state.dialog===dialog&&!state.open)accessState({dialog:undefined})}}>
  <GlassDialogContent id={password?'network-lpmu-password-modal':'network-lpmu-result-modal'} className="access-panel"
   style={{width:'min('+(wide?720:480)+'px, calc(100% - 2rem))'}} initialFocus={password?'#network-lpmu-sudo-password':'[data-done]'}
   onKeyDown={event=>{
    if(password&&event.key==='Enter'&&event.target instanceof HTMLInputElement){event.preventDefault();void clientActions.submitNetworkLpmuAccess()}
   }}>
   <div className="access-sheet -mx-2 flex min-h-0 flex-col gap-4 px-2">
   <GlassDialogTitle>{t('networkPage.lpmuAccessTitle')}</GlassDialogTitle>
   {password?<><div className="t-note">{t('networkPage.lpmuAccessPasswordHint')}</div>
    <label htmlFor="network-lpmu-sudo-password" className="t-label">{t('networkPage.lpmuAccessSudoPassword')}</label>
    <Password id="network-lpmu-sudo-password" label={t('networkPage.lpmuAccessSudoPassword')} placeholder={t('networkPage.lpmuAccessSudoPassword')}/>
   </>:<Result info={dialog} widen={widen}/>}
   <DialogActions className="access-footer">
    {password?<><DialogClose>{t('common.cancel')}</DialogClose>
     <GlassButton material="tinted" className="primary" onClick={()=>clientActions.submitNetworkLpmuAccess()}><svg className="i"><use href="#ri-globe-up-line"/></svg>{t('networkPage.lpmuAccessBtn')}</GlassButton></>:
     <DialogClose variant="solid" data-done="">{t('networkPage.lpmuAccessResultDone')}</DialogClose>}
   </DialogActions>
   </div>
  </GlassDialogContent>
 </GlassDialog>
}
export function Access(){
 const {info,uncertain,dialog,open}=useSyncExternalStore(subscribe,()=>state)
 const status=uncertain?t('networkPage.lpmuAccessStatusUnknown'):info?
  (info.running?t('networkPage.lpmuAccessRunning')+': ':'')+clientActions.getNetworkLpmuAccessStageLabel(info.running?info.phase:info.stage):t('common.loading')
 return <div className="card net-lpmu" id="lpmu-access-section">
  <div className="net-lpmu-status">
   <div className="t-section">{t('networkPage.lpmuAccessTitle')}</div>
   <div id="network-lpmu-access-current" className="mt-1"><span className={'state'+(info?.failed?' bad':info?.success?' ok':'')}>{status}</span></div>
   <div id="network-lpmu-access-summary" className="t-note">{uncertain|| (info?.summary?
    <span style={{color:info.failed?'var(--ink)':undefined}}>{t(info.failed?'networkPage.lpmuAccessError':'networkPage.lpmuAccessOutput')}: {info.summary}</span>:null)}</div>
  </div>
  <div className="acts net-lpmu-actions">
   <GlassButton size="sm" material="tinted" className="bg-(--fill-2)" id="network-lpmu-result-btn" disabled={!!dialog&&!open} hidden={!(info?.success||info?.failed)}
     onClick={()=>info&&clientActions.showNetworkLpmuAccessResult(info)}><svg className="i" aria-hidden="true"><use href="#ri-eye-line"/></svg>{t('networkPage.lpmuAccessViewResult')}</GlassButton>
   <GlassButton size="sm" material="tinted" className="primary" id="network-lpmu-access-btn" disabled={info?info.running:!uncertain} onClick={()=>clientActions.startNetworkLpmuAccess()}>
    <svg className="i" aria-hidden="true"><use href={uncertain?'#ri-restart-line':'#ri-globe-up-line'}/></svg>
    {t(uncertain?'networkPage.lpmuAccessRefreshStatus':info?.running?'networkPage.lpmuAccessRunning':'networkPage.lpmuAccessBtn')}
   </GlassButton>
  </div>

 </div>
}

export function AccessDialog(){
 const {dialog,open}=useSyncExternalStore(subscribe,()=>state)
 return dialog?<Dialog key={dialog==='password'?dialog:dialog.runId} dialog={dialog} open={!!open}/>:null
}
