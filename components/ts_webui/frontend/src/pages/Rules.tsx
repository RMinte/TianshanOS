import {Switch} from '../ThemeControls'
import {clientActions} from '../actions'
import {Fragment,useState,useLayoutEffect,useRef} from 'react'
import {GlassCard,GlassButton} from '@/components/liquid-glass'
import {model} from '../model'

type Failure={message:string,details?:string}
type Rule={id:string,icon?:string,name:string,enabled:boolean,blocked:boolean,summary:string,status:string,start:string}
type Engine={state:string,text:string,version:string,enabled:boolean,disabled:boolean}
type Listing={rows?:Rule[],locked:boolean,warnings?:string[],engine?:Engine,engineFailure?:Failure,failure?:Failure}
const listing=model<Listing>({locked:true})
export const rulesState=listing.update
const icon=(name:string)=><svg className="i" aria-hidden="true"><use href={'#ri-'+name+'-line'}/></svg>
export function RuleIcon({path,on}:{path?:string,on:boolean}){
 const ref=useRef<HTMLImageElement>(null)
 const [bad,fail]=useState('')
 const image=path?.startsWith('/sdcard/')&&path!==bad
 useLayoutEffect(()=>{
  let active=true
  if(ref.current&&image&&path)void clientActions.loadFileIcon(ref.current,path,()=>{if(active)fail(path)})
  return ()=>{active=false}
 },[image,path])
 return <span className={'sc-icon'+(on?'':' sc-off')} aria-hidden="true">
  {image?<img ref={ref} data-rule-image={path} alt=""/>:<svg className="i"><use href={'#'+(bad&&bad===path?'ri-thunderstorms-line':clientActions.getRuleIconRi(path))}/></svg>}
 </span>
}
export function CommitSwitch({value,name,disabled,commit,title}:{title?:string,value:boolean,name:string,disabled:boolean,commit:(value:boolean)=>Promise<void>}){
 const [busy,setBusy]=useState(false)
 const [revision,reset]=useState(0)
 const current=useRef(value)
 current.current=value
 const ref=useRef<HTMLSpanElement>(null)
 useLayoutEffect(()=>{
  const button=ref.current?.querySelector<HTMLElement>('[role=switch]')
  if(button&&title)button.title=title
 },[revision,title])
 return <span className="rule-switch" ref={ref}><Switch key={revision} size="sm" checked={value} label={name} disabled={disabled||busy}
  onChange={async next=>{
   if(disabled||busy||next===value)return
   setBusy(true)
   try{await commit(next)}finally{
    if(current.current!==next)reset(n=>n+1)
    setBusy(false)
   }
  }}/></span>
}
function Tile({rule:r,locked}:{rule:Rule,locked:boolean}){
 return <div className="rule-surface"><GlassCard className="sc-tile" role="article">
  <div className="sc-top">
   <RuleIcon path={r.icon} on={r.enabled}/>
   <GlassButton size="sm" className="sc-play" aria-label={t('common.run')+' '+r.name} onClick={()=>clientActions.triggerRule(r.id)} disabled={r.blocked}>{icon('play')}</GlassButton>
   <CommitSwitch value={r.enabled} disabled={locked} name={t('automation.ruleSwitch',{name:r.name})} commit={next=>clientActions.toggleRule(r.id,next)}/>
  </div>
  <div className="sc-title" title={r.name}>{r.name}</div>
  <div className="sc-sub">{r.summary}</div>
  <p className="t-note" data-rule-start-status={r.id} aria-live="polite" hidden={!r.start}>{r.start}</p>
  <div className="sc-foot"><span>{r.status}</span>
   <button type="button" className="sc-edit" disabled={locked} onClick={()=>clientActions.editRule(r.id)}>{icon('edit')}{t('common.edit')}</button>
   <button type="button" data-action="duplicate-rule" disabled={locked} onClick={()=>clientActions.duplicateRule(r.id)}>{icon('file-copy')}{t('common.copy')}</button>
   <button type="button" className="dg" disabled={locked} onClick={()=>clientActions.deleteRule(r.id)}>{icon('delete-bin')}{t('common.delete')}</button>
  </div>
 </GlassCard></div>
}
export function Rules(){
 const {engine:e,engineFailure,rows,warnings,locked,failure}=listing.useValue()
 return <>
  <div className="card sc-engine">
   <fieldset id="automation-status" data-version={e?.version}>
    {engineFailure?<div className="t-note" title={engineFailure.details}>{engineFailure.message}</div>:e?<><span className={'state '+e.state}>{e.text}</span>
     <CommitSwitch name={t('shortcuts.engine')} value={e.enabled} disabled={locked||e.disabled} commit={on=>clientActions.setAutomationEnabled(e.version,on)}/></>:t('common.loading')}
   </fieldset>
   <span id="sc-count" className="t-note">{rows&&t('shortcuts.count',{active:rows.filter(r=>r.enabled).length,total:rows.length})}</span>
   <div id="automation-config-summary">{!!warnings?.length&&<><i className="dot warn"/>
    {warnings.map((text,i)=><Fragment key={text}>{i>0&&<span className="cfg-sep">·</span>}<span className="cfg-warn">{text}</span></Fragment>)}</>}</div>
  </div>
  <div id="rules-list">
   {failure?<div className="empty"><p className="t-note text-[var(--bad)]" title={failure.details}>{failure.message}</p></div>:
    !rows?t('common.loading'):rows.length?<div className="sc-grid">{rows.map(r=><Tile key={r.id} rule={r} locked={locked}/>)}</div>:
    <div className="empty"><p className="t-note">{locked?t('automationConfig.emptyReadOnly'):t('automationPage.noRules')}</p></div>}
  </div>
 </>
}
