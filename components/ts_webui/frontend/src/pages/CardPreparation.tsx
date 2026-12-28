import {SheetLayer} from '../SheetLayer'
import {useState} from 'react'
import {GlassButton} from '@/components/liquid-glass'
import {Checkbox} from '../ThemeControls'
import {model} from '../model'

type Item={status:string,path:string}
type Operation={created?:string[],kept?:string[],conflicts?:string[],failed_item?:string,reason?:string,failed_phase?:string,
 completed_phases?:string[],running?:boolean,phase?:string,result?:string}
type Media={card_id?:string,capacity_bytes:number,free_bytes:number,used_bytes:number,filesystem?:string,maintenance_locked?:boolean,
 mounted?:boolean,manifest?:Item[],missing_count?:number,conflict_count?:number,recovery_notice?:string,operation?:Operation,actions?:{format?:boolean,fill?:boolean}}
type Card={id:string,info?:Media,view:'confirm'|'running'|'result'|'disconnected',lastError?:string,
 busy:boolean,result?:Operation,phases:string[],reason:(key?:string)=>string,capacity:(bytes?:number)=>string,
 close:()=>void,done:()=>void,fill:()=>void,format:()=>void,recheck:()=>void,root:()=>void,resume:()=>void}
const card=model<Partial<Card>>({})
export const cardState=card.update
const st=(key:string,vars?:Record<string,string|number>)=>t('sdCard.'+key,vars)
const icon=(key:string)=><svg className="i" aria-hidden="true"><use href={'#ri-'+key+'-line'}/></svg>
function Result({tone,glyph,title,detail}:{tone:string,glyph:string,title:string,detail:string}){
 return <div className={'sd-result-head '+tone}><span className="sd-result-ico">{icon(glyph)}</span><div>
  <div className="sd-result-title">{title}</div><div className="sd-result-desc">{detail}</div>
 </div></div>
}
function Manifest({items}:{items:Item[]}){
 const badges:Record<string,string[]>={missing:['create','badgeCreate'],kept:['keep','badgeKeep'],created:['keep','badgeCreated'],conflict:['conflict','badgeConflict']}
 return <ul className="sd-manifest-list">{items.map(({path,status})=>{
  const [cls,key]=badges[status]||badges.kept
  return <li className="sd-manifest-item" key={path}><span className="sd-manifest-left">{icon('folder')}<span className="sd-manifest-path">{path}</span></span>
   <span className={'sd-badge '+cls}>{st(key)}</span></li>
 })}</ul>
}
function failure(op:Operation,s:Card){
 const reason=s.reason(op.reason)
 return op.failed_item?st('failedItemDetail',{item:op.failed_item,reason}):reason
}
function Fill(s:Card){
 const res=s.result,info=s.info!
 if(res){
  const warn=res.reason||res.conflicts?.length
  const items=(['created','kept','conflicts'] as const).flatMap(status=>(res[status]||[]).map(path=>({path,status:status==='conflicts'?'conflict':status})))
  return <>
   <Result tone={warn?'warn':'ok'} glyph={warn?'alert':'check'} title={st(res.reason?'fillFailed':warn?'fillDoneConflictTitle':'fillDoneTitle')}
    detail={st(res.conflicts?.length?'fillDoneConflictDesc':'fillDoneDesc',{created:res.created?.length||0,kept:res.kept?.length||0,conflicts:res.conflicts?.length||0})}/>
   {res.reason&&<div className="sec-inline-note warn">{failure(res,s)}</div>}
   <Manifest items={items}/>
  </>
 }
 const count=info.missing_count||0,items=info.manifest||[]
 const recovery:Record<string,string>={armed_or_bare:'recoveryWarnArmed',unknown:'recoveryUnknown',incomplete:'incomplete',disarmed_ota_cache:'recoveryInfoCache'}
 const note=recovery[info.recovery_notice||'']
 return <>
  <p className="t-body text-[var(--ink-2)]">{st('fillIntro')}</p>
  <div className="sd-kv-group">
   <div className="sd-kv-row"><span>{st('fillMediaLabel')}</span><span>{info.filesystem||'FAT32'} · <span className="mono">{info.card_id||'—'}</span></span></div>
   <div className="sd-kv-row"><span>{st('fillSpaceLabel')}</span><span>{st('fillSpaceVal',{total:s.capacity(info.capacity_bytes),free:s.capacity(info.free_bytes)})}</span></div>
  </div>
  {!count&&!info.conflict_count&&<div className="sec-inline-note info">{icon('check-circle')}<span>{st('fillAllReady')}</span></div>}
  {note&&<div className={'sec-inline-note '+(note==='recoveryInfoCache'?'info':'warn')}>{note==='recoveryInfoCache'?icon('information'):note==='recoveryWarnArmed'?icon('alert'):null}<span>{st(note)}</span></div>}
  <div className="sd-section-head"><span>{st('fillManifestTitle',{count:items.length})}</span><span>{count?st('fillSummaryNeed',{n:count}):st('fillSummaryReady')}</span></div>
  <Manifest items={items}/>
  {s.busy&&<div className="sec-inline-note info" role="status"><span className="spin"/><span>{st('fillRunning')}</span></div>}
 </>
}
function Steps(s:Card){
 const op=s.info?.operation
 return <ol className="sd-stepper">{s.phases.map(phase=>{
  const current=op?.running&&phase===op.phase
  const state=op?.failed_phase===phase?'failed':op?.completed_phases?.includes(phase)?'done':current&&s.view!=='disconnected'?'active':'pending'
  const detail=state==='failed'?failure(op!,s):state==='pending'&&current?st('disconnectedStepNote'):state==='active'&&phase==='format'?st('phaseDetailFormat'):''
  return <li key={phase} className={'sd-step '+state}>
   <span className="sd-step-ico" aria-hidden="true">{state==='failed'?icon('close'):state==='done'?icon('check'):state==='active'?<span className="spin"/>:null}</span>
   <span className="sd-step-body"><span className="sd-step-title">{st('phase_'+phase)}</span>{detail&&<span className="sd-step-detail">{detail}</span>}</span>
  </li>
 })}</ol>
}
function Format({state:s,ack}:{state:Card,ack:(value:boolean)=>void}){
 const info=s.info!,op=info.operation,cap=s.capacity(info.capacity_bytes),id=info.card_id||'—'
 const mount=op?.failed_phase==='mount'
 if(s.view!=='confirm')return <>
  {s.view==='running'?<p className="t-note">{st('progressHint')}</p>:
   s.view==='disconnected'?<Result tone="warn" glyph="wifi-off" title={st('disconnectedTitle')} detail={st('disconnectedDesc')}/>:
   op?.result==='success'?<Result tone="ok" glyph="check" title={st('resultSuccessTitle')} detail={st('resultSuccessDesc',{cap,n:(op.created?.length||0)+(op.kept?.length||0)})}/>:
   op?.result==='partial'?<Result tone="warn" glyph="alert" title={st(mount?'mountFailed':'resultPartialTitle')} detail={st(mount?'reason_mount_failed':'resultPartialDesc')}/>:
   <Result tone="bad" glyph="close-circle" title={t('common.error')} detail={op?.reason?s.reason(op.reason):s.lastError||st('unknown')}/>}
  <Steps {...s}/>
 </>
 return <>
  <div className="sd-kv-group">
   <div className="sd-kv-row"><span>{st('formatMediaLabel')}</span><span>{cap} · <span className="mono">{id}</span></span></div>
   <div className="sd-kv-row"><span>{st('formatStateLabel')}</span><span>{info.mounted?st('formatStateMounted',{fs:info.filesystem||'FAT32',used:s.capacity(info.used_bytes)}):st('formatStateUnmounted')}</span></div>
   <div className="sd-kv-row"><span>{st('formatTargetLabel')}</span><span>{st('formatTargetVal')}</span></div>
  </div>
  {['Erase','Safe'].map((key,i)=><div className={'sd-impact-box '+(i?'safe':'danger')} key={key}>{icon(i?'shield-check':'alert')}
   <div className="sd-impact-copy"><div className="sd-impact-title">{st('format'+key+'Title')}</div><div>{st('format'+key+'Desc')}</div></div></div>)}
  {info.maintenance_locked?<div className="sec-inline-note warn">{icon('lock')}<span>{st('formatLockedBanner')}</span></div>:
   <div className="sd-ack-label" id="sd-format-ack"><Checkbox checked={false} label={st('formatAck',{cap,id})} onChange={ack}/></div>}
 </>
}
function Controls({s,acked}:{s:Card,acked:boolean}){
 const {info,view}=s,op=info?.operation,fill=s.id==='sd-fill-dialog'
 const button=(id:string,text:string,run:()=>void,primary=false,disabled=false)=><GlassButton size="lg" id={'sd-'+id} className={primary?'primary'+(id==='fmt-submit'?' bad':''):''}
  material={primary?'tinted':'clear'} disabled={disabled} onClick={run}>{text}</GlassButton>
 const cancel=button(fill?'fill-cancel':'fmt-cancel',t('common.cancel'),s.close,false,s.busy)
 const close=button('fmt-cancel',t('common.close'),s.close)
 if(!info)return cancel
 if(fill){
  const n=info.missing_count||0
  return s.result?button('fill-done',t('common.close'),s.done,true):<>{cancel}{button('fill-submit',n?st('fillAction',{n}):st('fillSummaryReady'),s.fill,true,!n||s.busy)}</>
 }
 if(view==='running')return button('fmt-hide',st('hideWindow'),s.close)
 if(view==='disconnected')return <>{close}{button('fmt-recheck',st('checkStatusBtn'),s.recheck,true)}</>
 if(view==='result'){
  if(op?.result==='success')return button('fmt-open-root',st('viewRootBtn'),s.root,true)
  if(op?.result==='partial')return <>{close}{button('fmt-go-fill',st(op.failed_phase==='mount'?'mountAgain':'fillNowBtn'),s.resume,true)}</>
  return button('fmt-cancel',t('common.close'),s.close,true)
 }
 return <>{cancel}{button('fmt-submit',st('formatSubmit'),s.format,true,!acked||!!info.maintenance_locked||!info.actions?.format)}</>
}
function Sheet(s:Card){
 const [acked,ack]=useState(false)
 const fill=s.id==='sd-fill-dialog'
 const title=st(fill?'fillTitle':s.view==='running'?'progressTitle':s.view==='disconnected'?'disconnectedModalTitle':'formatTitle')
 return <SheetLayer cancel={() => {if(!s.busy)s.close()}} files id={s.id} className="modal sd-dialog" aria-label={title}>
  <div className="sheet m-float" style={{width:548}}>
   <div className="sh"><span className="st">{title}</span></div>
   <div className="sb">{!s.info?<div className="loading py-9"><span className="spin"/><span>{st('checkingCard')}</span></div>:fill?<Fill {...s}/>:<Format state={s} ack={ack}/>}</div>
   <div className="sf"><Controls s={s} acked={acked}/></div>
  </div>
 </SheetLayer>
}
export function CardPreparation(){
 const state=card.useValue()
 return state.id?<Sheet {...state as Card}/>:null
}
