import {SheetLayer} from '../SheetLayer'
import {ReadNotice} from '../FormFeedback'
import {clientActions} from '../actions'
import {createPortal} from 'react-dom'
import {GlassButton} from '@/components/liquid-glass'
import {model} from '../model'

type Failure={message:string,details?:string}
type Operation='backup'|'restore_internal'|'use_sd'|'save_to_sd'|'check'|'dependencies'|'enable'|'disable'
type ConfigStatus={loaded:boolean,source:string,internal_saved_at?:number,internal_exists:boolean,internal_valid:boolean,
 comparison_known:boolean,backup_matches:boolean,sd_available:boolean,uncertain?:boolean,active_version?:string,paused?:boolean}
type Backup={open:boolean,status?:ConfigStatus,error?:Failure,busy:boolean,locked:boolean,result?:Failure|string|string[],
 run?:(action:Operation)=>Promise<void>,close?:()=>void}
type Variables={open:boolean,locked:boolean,items?:{name:string,value:unknown}[],failure?:Failure,remove?:(name:string)=>void}
const backup=model<Backup>({open:false,busy:false,locked:true})
const variables=model<Variables>({open:false,locked:true})
export const backupState=backup.update
export const configuredVariables=variables.update
const icons={backup:'save',restore_internal:'download',use_sd:'sd-card',save_to_sd:'sd-upload',check:'refresh',
 dependencies:'deps',disable:'stop-circle',enable:'play'}
const glyph=(name:string)=><svg className="i" aria-hidden="true"><use href={'#ri-'+name+'-line'}/></svg>
function Message({value:v}:{value?:Failure|string|string[]}){
 if(!v)return null
 if(Array.isArray(v))return <ul>{v.map(issue=><li key={issue}>{issue}</li>)}</ul>
 return typeof v==='string'?v:<span title={v.details}>{v.message}</span>
}
function BackupPanel(){
 const {open,status:d,close,busy,locked,run,result,error}=backup.useValue()
 if(!open)return null
 const sd=d?.source==='sd'
 const saved=d?.internal_exists?(d.internal_saved_at?new Date(d.internal_saved_at*1000).toLocaleString():clientActions.configText('savedTimeUnknown')):'—'
 const state=!d?.internal_exists?'noBackup':!d.internal_valid?'backupUnreadable':!d.comparison_known?'comparisonUnknown':d.backup_matches?'backupCurrent':'backupBehind'
 function row(label:string,value:string){
  return <div className="row"><div className="rl">{clientActions.configText(label)}</div><div className="rc"><span className="t-body">{value}</span></div></div>
 }
 function operation(title:string,note:string,key:Operation,label:string,disabled=false){
  return <div className="config-operation"><h3>{clientActions.configText(title)}</h3>
   <p className="t-note" id={'config-note-'+key}>{clientActions.configText(note)}</p>
   <GlassButton size="sm" data-config-operation={key} aria-describedby={'config-note-'+key}
    disabled={busy||disabled||(locked&&key!=='check'&&key!=='dependencies')} onClick={()=>run?.(key)}>
    {glyph(icons[key])}{clientActions.configText(label)}
   </GlassButton>
  </div>
 }
 return createPortal(<SheetLayer cancel=".sf button" className="modal show" aria-label={clientActions.configText('title')} id="automation-config-modal"
  data-busy={busy}>
  <div className="sheet m-float" style={{width:660}}>
   <div className="sh"><span className="st">{clientActions.configText('title')}</span></div>
   <div className="sb"><div className="config-layout" id="automation-config-body">
    {!d?error?<ReadNotice text={error.message} details={error.details}/>:<p className="t-note">{t('common.loading')}</p>:<>
     <p className="t-note config-intro">{clientActions.configText(!d.loaded?'notLoaded':sd?'sdExplanation':'internalExplanation')}</p>
     <Message value={error}/>
     <div className="grp">
      {row(d.loaded?'currentSource':'storageSource',clientActions.configText(sd?'sd':'internal'))}
      {row('card',clientActions.configText(d.sd_available?'cardAvailable':'cardUnavailable'))}
      {row('backupTime',saved)}{row('backupState',clientActions.configText(state))}
     </div>
     <section className="config-section">
      <h3 className="gt">{clientActions.configText(sd?'backupGroup':'sourceGroup')}</h3>
      {sd?<><div className="grp">
       {operation('saveCurrent','saveCurrentNote','backup','saveBackup',!d.loaded||d.uncertain)}
       {operation('restoreSaved','restoreSavedNote','restore_internal','restoreBackup',!d.internal_valid)}
      </div><div className="config-scope t-note"><strong>{clientActions.configText('copyContents')}</strong> {clientActions.configText('included')} {clientActions.configText('backupManual')}</div></>:
       <><p className="t-note config-source-note">{clientActions.configText(d.sd_available?'chooseCard':'insertCard')}</p><div className="grp">
        {operation('sd','useSdNote','use_sd','useSd',!d.sd_available)}
        {operation('saveCurrent','saveToSdNote','save_to_sd','saveToSd',!d.sd_available||!d.loaded||d.uncertain)}
       </div></>}
      {d.sd_available===false&&<p className="t-note config-source-note" role="status">{clientActions.configText('resourcesUnavailable')}</p>}
     </section>
     <section className="config-section"><h3 className="gt">{clientActions.configText('operationsGroup')}</h3>
      <div className="grp">
       {operation('cardStatus','checkCardNote','check','checkCard')}
       {operation('dependencies','dependencyScope','dependencies','checkDependencies',!d.active_version)}
       {operation('automationState',d.paused?'enableNote':'disableNote',d.paused?'enable':'disable',d.paused?'enable':'disable',!d.loaded)}
      </div>
     </section>
     <div id="automation-config-result" className="t-note" role="status"><Message value={busy?t('toast.processing'):result}/></div>
    </>}
   </div></div>
   <div className="sf"><GlassButton size="lg" className="primary" material="tinted" disabled={busy} onClick={close}>{t('common.close')}</GlassButton></div>
  </div>
 </SheetLayer>,document.body)
}
function VariablePanel(){
 const {open,items,failure,locked,remove}=variables.useValue()
 if(!open)return null
 const close=()=>variables.update(null)
 return createPortal(<SheetLayer cancel=".xbtn" className="modal show" aria-label={clientActions.configText('userVariables')} id="user-variables-modal">
  <div className="sheet m-float" style={{width:660}}>
   <div className="sh"><span className="st">{clientActions.configText('userVariables')}</span>
    <GlassButton className="xbtn !px-0" size="sm" aria-label={t('common.close')} onClick={close}>{glyph('close')}</GlassButton></div>
   <div className="sb"><p className="t-note">{clientActions.configText('userVariablesHint')}</p>
    <div className="grp" id="user-variables-body" style={{marginTop:20}}>
     {failure?<Message value={failure}/>:!items?t('common.loading'):items.length?items.map(v=>
      <div key={v.name} className="row"><div className="rl">{v.name}</div><div className="rc">
       <span className="mono wrap-anywhere">{JSON.stringify(v.value)}</span>
       <GlassButton size="sm" className="dg" disabled={locked} aria-label={t('common.delete')} title={t('common.delete')} onClick={()=>remove?.(v.name)}>{glyph('delete-bin')}</GlassButton>
      </div></div>):<p className="t-note p-4">{clientActions.configText('noUserVariables')}</p>}
    </div>
   </div>
   <div className="sf"><GlassButton material="tinted" size="lg" className="primary" onClick={close}>{t('common.close')}</GlassButton></div>
  </div>
 </SheetLayer>,document.body)
}
export function Configuration(){return <><BackupPanel/><VariablePanel/></>}
