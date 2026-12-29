import {HomeDialog,HomeTitle,HomeFooter,HomeClose,HomeAction} from '../HomeDialog'
import {RevealAction} from '../Control'
import {clientActions} from '../actions'
import {memo,useRef,useLayoutEffect} from 'react'
import {createPortal} from 'react-dom'
import {GlassButton} from '@/components/liquid-glass'
import {model} from '../model'
import {RuleIcon} from './Rules'

type Failure={message:string,details?:string}
type Lamp={key:string,tone:string,title:string,label:string}
type Action={id:string,icon?:string,enabled:boolean,commands:string[],block:string,name:string,status:string,start:string}
type Notice={title?:string,message:string,details?:string,hint?:string,root?:boolean}
type Quick={items:Action[],locked:boolean,lamps:Map<string,Lamp>,notice?:Notice}
const quick=model<Quick>({items:[],locked:true,lamps:new Map()})
export const quickState=quick.update
// Commit the device's order through React so each button and its glass stay
// attached to the same rule across telemetry updates and remote reorders.
export function applyQuickOrder(ids:string[]){
 const current=quick.read().items
 const byId=new Map(current.map(item=>[item.id,item]))
 const items=ids.map(id=>byId.get(id)).filter((item):item is Action=>!!item)
 if(items.length===current.length&&items.some((item,i)=>item!==current[i]))quick.update({items})
}
export function reorderQuick(from:number,to:number){
 const items=quick.read().items.slice()
 items.splice(to,0,...items.splice(from,1))
 quick.update({items})
 return items.map(item=>item.id)
}
export function quickLamps(locked:boolean,read:(commands:string[],id:string)=>Lamp){
 const current=quick.read()
 const lamps=new Map<string,Lamp>()
 let changed=locked!==current.locked
 for(const {id,commands} of current.items){
  if(!commands.length)continue
  const old=current.lamps.get(id),next=read(commands,id)
  const same=old&&old.key===next.key&&old.label===next.label&&old.title===next.title&&old.tone===next.tone
  lamps.set(id,same?old:next)
  if(!same)changed=true
 }
 if(changed||lamps.size!==current.lamps.size)quick.update({locked,lamps})
}
export function quickStarts(values:Map<string,string>){
 const {items}=quick.read()
 const next=items.map(a=>{
  const start=values.get(a.id)||''
  return start===a.start?a:{...a,start}
 })
 if(next.some((a,i)=>a!==items[i]))quick.update({items:next})
}
const icon=(name:string)=><svg className="i" aria-hidden="true"><use href={'#ri-'+name+'-line'}/></svg>
const Card=memo(function Card({item:a,locked,lamp}:{item:Action,locked:boolean,lamp?:Lamp}){
 const name=useRef<HTMLDivElement>(null)
 const sync=()=>clientActions.syncMarquee(name.current)
 useLayoutEffect(()=>{const frame=requestAnimationFrame(sync);return ()=>cancelAnimationFrame(frame)},[a.name])
 const blocked=a.block?clientActions.failureText({op:'quick.start',phase:'blocked',params:{name:a.name},token:a.block}):undefined
 const controls=[
  ['start','common.start','play',!!a.block,()=>clientActions.triggerQuickAction(a.id)],
  ['stop','common.stop','stop',locked&&!!a.block,()=>clientActions.stopQuickAction(a.id,a.commands)],
  ['log','sshPage.viewLog','file-list',locked,()=>clientActions.showQuickActionLogs(a.id,a.commands)]
 ] as const
 return <div className="w-tile quick-action-card" id={'quick-action-'+a.id} data-rule-id={a.id}
  data-allowed={!a.block} data-block={a.block} aria-disabled={a.block==='rule_not_active'}
  onTransitionEnd={event=>{
   // The panel colour finishes changing after the glass has sampled its backdrop.
   if(event.target!==event.currentTarget||event.propertyName!=='background-color')return
   event.currentTarget.querySelectorAll('[data-quick-action]').forEach(button=>button.dispatchEvent(new Event('glass-measure')))
  }}
  onMouseEnter={sync} onFocus={sync}>
  <div className="quick-action-head"><RuleIcon path={a.icon} on={a.enabled}/>
   <div className="quick-action-name" ref={name} title={a.name} tabIndex={-1}><span className="qa-name-txt">{a.name}</span></div>
   {!!a.commands.length&&<span className={'state service-lamp '+(lamp?.tone||'')} data-service-commands={JSON.stringify(a.commands)}
    data-state={lamp?.key} title={lamp?.title} aria-live="polite">{lamp?.label||t('serviceStatus.unknown')}</span>}
  </div>
  <div className="quick-action-foot"><small>{a.status}</small></div>
  <p className="t-note" data-rule-start-status={a.id} aria-live="polite" style={{margin:'12px 0',lineHeight:1.5}} hidden={!a.start}>{a.start}</p>
  <div className="acts quick-action-controls" role="group" aria-label={a.name}>
   {controls.slice(0,a.commands.length?3:1).map(([op,key,glyph,disabled,run])=>
    <RevealAction key={op} data-quick-action={op} label={t(key)} disabled={disabled} onClick={run}
      title={op==='start'?blocked:undefined} aria-description={op==='start'?blocked:undefined}>
     {icon(glyph)}
    </RevealAction>)}
  </div>
 </div>
})
export function QuickActions(){
 const {items,locked,lamps,notice:n}=quick.useValue()
 return <div id="quick-actions-grid" className="qa-grid">
  {n?<div className="empty">{n.title&&<p className="t-body">{n.title}</p>}
   <p className="t-note"><span title={n.details}>{n.message}</span></p>
   {n.hint&&<p className="t-note">{n.hint}</p>}
   {n.root&&<GlassButton size="sm" onClick={()=>location.hash='/automation'}>{icon('arrow-right')}{t('quickActionNotice.goAutomation')}</GlassButton>}
  </div>:items.length?items.map(item=><Card key={item.id} item={item} locked={locked} lamp={lamps.get(item.id)}/>):<div className="t-note">{t('common.loading')}</div>}
 </div>
}

type Run={id:string,command:string,rule?:string,name:string,host:string,status:string,tone:string,time:string,error?:Failure,
 busy:boolean,canStop:boolean,stopped:boolean}
type History={open:boolean,locked:boolean,rows?:Run[],failure?:Failure}
const history=model<History>({open:false,locked:true})
export const serviceHistory=history.update
function RecordRow({run:r,locked}:{run:Run,locked:boolean}){
 return <div className="grp run-card" data-run={r.id}>
  <div className="run-head"><div className="run-id"><div className="run-title">{r.name}</div><div className="run-host">{r.host}</div></div>
   <div className="run-acts" role="group" aria-label={r.name}>
    <GlassButton data-run-action="verify" disabled={locked||r.busy} onClick={()=>clientActions.verifyServiceState(r.id)}>{icon('refresh')}{clientActions.runtimeText('verifyState')}</GlassButton>
    <GlassButton data-run-action="log" disabled={locked} onClick={()=>clientActions.showServiceRunLog(r.id)}>{icon('file-list')}{t('sshPage.viewLog')}</GlassButton>
    <GlassButton size="md" className="dg" data-run-action="stop" disabled={locked&&!r.canStop||r.busy||r.stopped} onClick={()=>clientActions.quickActionStopProcess(r.id,r.canStop)}>{icon('stop')}{t('common.stop')}</GlassButton>
   </div>
  </div>
  <div className="run-meta"><span className={'state '+r.tone} data-run-status="" title={r.time}>{r.status}</span><span className="t-note" data-run-time="">{r.time}</span></div>
  <div className="t-note run-error" data-run-error="">{r.error&&<span title={r.error.details}>{r.error.message}</span>}</div>
  <details className="run-details"><summary>{icon('arrow-down')}{clientActions.serviceRunText('details')}</summary><div className="run-meta-code">{r.id} · {r.command}{r.rule&&' · '+r.rule}</div></details>
 </div>
}
export function ServiceHistory(){
 const {open,rows,locked,failure}=history.useValue()
 const close=()=>history.update(null)
 if(!open)return null
 return createPortal(<HomeDialog id="service-runs-modal" size="data" title={clientActions.serviceRunText('title')} initialFocus="[data-service-close]" onDismiss={close}>
  <div className="sheet">
   <div className="sh"><HomeTitle>{clientActions.serviceRunText('title')}</HomeTitle></div>
   <div className="sb" id="service-runs-body" aria-live="polite">
    {failure?<span title={failure.details}>{failure.message}</span>:rows?<>
     <p className="t-note runs-intro">{clientActions.serviceRunText(locked?'lockedHistory':'explanation')}</p>
     <p className="t-note" data-runs-empty="" hidden={!!rows.length}>{clientActions.serviceRunText('empty')}</p>
     <div className="runs-list" data-runs-rows="">{rows.map(run=><RecordRow key={run.id} run={run} locked={locked}/>)}</div>
    </>:t('common.loading')}
   </div>
   <HomeFooter className="sf"><HomeClose data-service-close="">{t('common.close')}</HomeClose>
    <HomeAction data-service-refresh="" variant="solid" className="primary" onClick={()=>clientActions.refreshServiceStates()}>{icon('restart')}{t('common.refresh')}</HomeAction></HomeFooter>
  </div>
 </HomeDialog>,document.body)
}

type LogView={title:string,target:string,text:string,failure?:Failure,following:boolean,close:()=>void,refresh:()=>void,toggle:()=>void}
const log=model<{view?:LogView}>({})
export function serviceLog(view:Partial<LogView>|null){
 if(!view)return log.update(null)
 log.update({view:{...log.read().view,...view} as LogView})
}
export function ServiceLog(){
 const {view:v}=log.useValue()
 if(!v)return null
 return createPortal(<HomeDialog id="service-run-log-modal" size="data" title={v.title} initialFocus="[data-log-close]" onDismiss={v.close}>
  <div className="sheet">
   <div className="sh"><HomeTitle>{v.title}</HomeTitle></div>
   <div className="sb">
    <p className="t-note runs-intro">{v.target} · {clientActions.serviceRunText('logHint')}</p>
    <GlassButton size="md" data-log-follow="" className="mb-3" aria-pressed={v.following} onClick={v.toggle}>{icon('follow')}<span data-follow-label="">{clientActions.serviceRunText(v.following?'stopFollow':'follow')}</span></GlassButton>
    <pre className="term" data-run-log="" style={{maxHeight:320,overflow:'auto',whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{v.text}</pre>
    <div data-run-log-error="" className="t-note" role="status" style={{marginTop:8}}>{v.failure&&<span title={v.failure.details}>{v.failure.message}</span>}</div>
   </div>
   <HomeFooter className="sf">
    <HomeClose data-log-close="">{t('common.close')}</HomeClose>
    <HomeAction data-log-refresh="" variant="solid" className="primary" onClick={v.refresh}>{icon('restart')}{t('common.refresh')}</HomeAction>
   </HomeFooter>
  </div>
 </HomeDialog>,document.body)
}
