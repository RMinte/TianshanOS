import {SheetLayer} from '../SheetLayer'
import {Switch} from '../ThemeControls'
import {model} from '../model'
import {clientActions} from '../actions'
import {createPortal} from 'react-dom'
import {useLayoutEffect,useRef,useSyncExternalStore,Fragment} from 'react'
import {GlassButton} from '@/components/liquid-glass'
import {Control} from '../Control'
import './terminal.css'
import {GlassInput} from '@/components/liquid-glass/glass-input'
import {GlassSelect} from '@/components/liquid-glass/glass-select'

type Entry={timestamp:number,levelName:string,tag:string,message:string,task?:string}
type View={entries:Entry[],total:number,keyword:string}
let logView:View|null=null
let follow=true
let level='3'
const listeners=new Set<()=>void>()
function subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
export function setLogs(next:View|null){
 logView=next
 listeners.forEach(fn=>fn())
}
export function logLevel(){return level}
const terminal=model({failed:false})
export const terminalState=terminal.update
export function resetTerminal(){
 terminalState(null)
 follow=true
 level='3'
 logView=null
}
function language(fn:()=>void){
 window.addEventListener('languageChanged',fn)
 return ()=>window.removeEventListener('languageChanged',fn)
}
function LogLines(){
 const view=useSyncExternalStore(subscribe,()=>logView)
 const list=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>{
   if(follow&&list.current)list.current.scrollTop=list.current.scrollHeight
 },[view])
 const filter=view?.keyword?new RegExp('('+clientActions.escapeRegex(view.keyword)+')','gi'):null
 return <div className="term logv" id="modal-log-container" ref={list}>
  {view?.entries.length?view.entries.map((entry,i)=>
    <div className={'log-entry level-'+entry.levelName.toLowerCase()} key={i}>
     <span className="log-time">{new Date(entry.timestamp).toLocaleTimeString(i18n.getLanguage(),{hour12:false})}</span>
     <span className="log-level">{entry.levelName.charAt(0)}</span>
     <span className="log-tag">{entry.tag}</span>
     <span className="log-message">{filter?entry.message.split(filter).map((part,n)=>n%2?<span key={n} className="log-highlight">{part}</span>:part):entry.message}
       {entry.task&&<> <span className="log-task">[{entry.task}]</span></>}</span>
    </div>):<div className="log-empty">{t(view?'fanPage.noLogs':'terminal.waitingLogs')}</div>}
 </div>
}
function Stats(){
 const view=useSyncExternalStore(subscribe,()=>logView)
 return <span id="modal-log-stats" className="t-note">{view&&t('ui.displayStats',{filtered:view.entries.length,total:view.total})}</span>
}
function icon(name:string){return <svg className="i" aria-hidden="true"><use href={'#ri-'+name+'-line'}/></svg>}
export function TerminalPage({actions}:{
 actions:Record<'loadTerminalPage'|'showTerminalLogsModal'|'terminalClear'|'terminalDisconnect'|'closeTerminalLogsModal',()=>void>
}){
 const {failed}=terminal.useValue()
 useSyncExternalStore(language,()=>i18n.getLanguage())
 return <>
  <div className="page page-terminal">
    <div className="acts terminal-tools" role="group" aria-label={t('nav.terminal')}>
      <Control className="btn sm" onClick={actions.showTerminalLogsModal}>{icon('file-text')}{t('terminal.systemLogsButton')}</Control>
      <Control className="btn sm icon reveal" id="terminal-clear" onClick={actions.terminalClear} aria-label={t('terminal.clearScreen')} reveal={t('common.clear')}>{icon('delete-bin')}</Control>
      <Control className="btn sm icon reveal dg" onClick={actions.terminalDisconnect} id="terminal-disconnect" aria-label={t('terminal.disconnect')} reveal={t('terminal.disconnect')}>{icon('plug')}</Control>
    </div>
    <div className="terminal-box"><div className="terminal-container" id="terminal-container">
     {failed&&<div className="terminal-error"><p className="t-body">{t('promptRepair.terminalLoadFailed')}</p>
      <GlassButton size="sm" onClick={()=>actions.loadTerminalPage()}>{t('promptRepair.retry')}</GlassButton></div>}
    </div></div>
    <div className="t-note terminal-help">{icon('information')}<span>{t('terminal.terminalHintBrief').split(/<\/?code>/).map((text,i)=>i%2?<code key={i}>{text}</code>:<Fragment key={i}>{text}</Fragment>)}</span></div>
  </div>
  {createPortal(<SheetLayer cancel="#terminal-logs-close" id="terminal-logs-modal" aria-label={t('terminal.systemLogTitle')}
   persistent onClick={event=>{if(event.currentTarget===event.target)actions.closeTerminalLogsModal()}}>
   <div className="sheet m-float" style={{width:760}}>
    <div className="sh"><span className="st">{t('terminal.systemLogTitle')}</span></div>
    <div className="sb">
     <div className="terminal-logs-filters">
       <GlassSelect className="log-level" label={t('terminal.systemLogTitle')} defaultValue={level}
        options={[t('terminal.levelAll'),'ERROR','WARN+','INFO+','DEBUG+'].map((label,i)=>({label,value:String(i||5)}))}
        onValueChange={next=>{if(next){level=next;clientActions.updateModalLogFilter()}}}/>
       <GlassInput className="log-tag-field" id="modal-log-tag-filter" placeholder={t('common.filterTag')} aria-label={t('common.filterTag')} clearLabel={t('common.clear')} onValueChange={clientActions.debounceRenderModalLogs}/>
       <GlassInput className="log-kw" id="modal-log-keyword-filter" placeholder={t('common.searchLogs')} aria-label={t('common.searchLogs')} clearLabel={t('common.clear')} onValueChange={clientActions.debounceRenderModalLogs}/>
       <span id="modal-log-auto-scroll"><Switch size="sm" label={t('terminal.autoScroll')} checked={follow} onChange={next=>{follow=next}}/></span>
     </div>
     <LogLines/>
    </div>
    <div className="sf flex-wrap">
     <span className="inl mr-auto"><span id="modal-ws-status" className="ws-status connecting" title={t('common.wsStatus')}/><Stats/></span>
     <GlassButton onClick={()=>clientActions.loadModalHistoryLogs()} icon={icon('refresh')} iconPosition="start">{t('common.refreshLogs')}</GlassButton>
     <GlassButton onClick={()=>clientActions.clearModalLogs()}>{t('common.clearLogs')}</GlassButton>
     <GlassButton material="tinted" className="primary" id="terminal-logs-close" onClick={actions.closeTerminalLogsModal}>{t('common.close')}</GlassButton>
    </div>
   </div>
  </SheetLayer>,document.body)}
 </>
}
