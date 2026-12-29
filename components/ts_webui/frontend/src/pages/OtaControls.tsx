import {clientActions} from '../actions'
import {useSyncExternalStore} from 'react'
import {flushSync} from 'react-dom'
import {Checkbox} from '../ThemeControls'
import {GlassButton} from '@/components/liquid-glass'

type Partition={label:string,address:number,size:number,version?:string,is_bootable?:boolean}
type Slots={boot?:Partition,running?:Partition,next?:Partition,can_rollback?:boolean,direct_upload?:boolean,sd_mounted?:boolean}
type Release={state:'checking'|'error'|'has-update'|'no-update'|'downgrade',localVersion?:string,serverVersion?:string,
  size?:string,kind?:'major'|'feature'|'patch',failure?:{message:string,details?:string}}
type Option='url'|'file'|'backup'
type Ota=Record<Option,boolean>&{progress:Progress,slots?:Slots,release?:Release}
const initial:Ota={url:true,file:true,backup:true,progress:{
 visible:false,title:'',width:'0%',percent:'0%',size:'0 / 0',message:'',canAbort:false,retrying:false,readable:false
}}
let current=initial
const listeners=new Set<()=>void>()
function subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
export function otaPatch(patch:Partial<Ota>|null,keepProgress=false){
 current=patch?{...current,...patch}:keepProgress?{...initial,progress:current.progress}:initial
 flushSync(()=>listeners.forEach(fn=>fn()))
}
export function otaChoice(key:Option){return current[key]}
function useOta(){return useSyncExternalStore(subscribe,()=>current)}

export function UpgradeOption({option}:{option:Option}){
 const state=useOta()
 const backup=option==='backup'
 const hidden=backup&&!(state.url&&state.slots?.direct_upload&&state.slots.sd_mounted)
 return <div className="ota-opts" id={backup?'ota-backup-choice':'ota-'+option+'-include-www'} hidden={hidden}>
   <Checkbox label={backup?t('otaFlow.keepBackup'):t('ota.includeWww')} checked={state[option]} onChange={checked=>otaPatch({[option]:checked})}/>
 </div>
}


export function Partitions(){
 const {slots}=useOta()
 if(!slots)return <div className="t-note">{t('common.loading')}</div>
 if(!slots.running&&!slots.next)return <p className="t-note">{t('otaPage.noPartitionInfo')}</p>
 return (['running','next'] as const).map(slot=>{
  const p=slots[slot]
  if(!p)return null
  const running=slot==='running',boot=slots.boot?.label===p.label
  const version=running?p.version||'—':p.is_bootable?p.version||t('otaPage.prevVersion'):t('otaPage.noFirmware')
  return <div key={slot} className="w-tile partition-card">
   <div className="part-head"><span className="part-name">{p.label}</span>
     <span className={'state'+(running?' ok':p.is_bootable?' warn':'')}>{running?t('ota.partitionRunning'):p.is_bootable?t('ota.partitionBootable'):t('ota.partitionIdle')}</span>
   </div>
   <div className="part-ver">{version}</div>
   <div className="part-meta">0x{p.address.toString(16).toUpperCase().padStart(8,'0')} · {clientActions.formatSize(p.size)}</div>
   <div className="part-foot"><div className="part-foot-inner">
    <span className="part-foot-desc">{boot?t('otaFlow.nextBoot'):running?t('ota.disableRollbackDesc'):t('otaFlow.writable')}</span>
    {running?<GlassButton size="sm" onClick={()=>clientActions.validateOta()}><svg className="i" aria-hidden="true"><use href="#ri-shield-check-line"/></svg>{t('ota.markValid')}</GlassButton>:
     slots.can_rollback&&!boot&&<GlassButton size="sm" className="dg" onClick={()=>clientActions.confirmRollback()}><svg className="i" aria-hidden="true"><use href="#ri-rollback-line"/></svg>{t('ota.rollbackToThis')}</GlassButton>}
   </div></div>
  </div>
 })
}

export function ReleaseCheck(){
 const {release:r}=useOta()
 const newer=r?.state==='has-update'
 return <div id="ota-update-status" className={'ota-update-status '+(r?.state||'')} hidden={!r}>
  {r?.state==='checking'&&<span className="t-label">{t('otaPage.checking')}</span>}
  {r?.state==='error'&&<div className="state bad"><span title={r.failure?.details}>{r.failure?.message}</span></div>}
  {r?.state==='no-update'&&<div className="acts"><span className="state ok">{t('otaPage.alreadyLatest')}</span><span className="t-note mono">{r.localVersion}</span></div>}
  {r&&(newer||r.state==='downgrade')&&<div className="between wrap">
   <div>
    <div className="ota-update-head"><span className="t-value">{newer?t('otaPage.newVersionFound'):t('otaPage.serverVersionOlder')}</span>
     {r.kind&&<><span className="ota-update-sep">·</span><span className={'ota-update-kind '+r.kind}>{r.kind==='major'?t('otaPage.majorUpdate'):r.kind==='feature'?t('otaPage.featureUpdate'):t('otaPage.patchUpdate')}</span></>}
    </div>
    <div className="t-note num mt-1"><span className="mono">{r.localVersion}</span> → <span className="mono">{r.serverVersion}</span>{newer&&' · '+r.size}</div>
   </div>
   <GlassButton id="ota-server-start" material={newer?'tinted':'clear'} className={newer?'primary':'dg'} size={newer?'md':'sm'} onClick={()=>clientActions.upgradeFromServer()}>
    <svg className="i" aria-hidden="true"><use href={newer?'#ri-arrow-up-circle-line':'#ri-rollback-line'}/></svg>
    {newer?t('otaPage.upgradeNow'):t('otaPage.downgrade')}
   </GlassButton>
  </div>}
 </div>
}

type Notice={kind:'www'|'waiting'|'timeout'|'recovered'|'backup',text?:string}
type Progress={
 visible:boolean,title:string,width:string,percent:string,size:string,canAbort:boolean,
 message:string|Notice,rows?:string[],readable:boolean,retry?:()=>Promise<void>,retrying:boolean
}
export function otaProgress(patch:Partial<Progress>,reset=false){
 otaPatch({progress:{...(reset?initial.progress:current.progress),...patch}})
}

function ProgressMessage({message:m}:{message:Progress['message']}){
 if(typeof m==='string')return m
 switch(m.kind){
  case 'www':return <div className="text-center">
   <p>{t('promptRepair.wwwPartial')}</p>
   <p className="t-note mt-1">{m.text}</p>
   <GlassButton size="sm" id="ota-www-retry" onClick={()=>clientActions.startWwwOta()}><svg className="i" aria-hidden="true"><use href="#ri-arrow-down-circle-line"/></svg>{t('promptRepair.wwwRetry')}</GlassButton>
  </div>
  case 'recovered':
  case 'waiting':return <div className="text-center"><p>{t('promptRepair.upgradeWritten')}</p>
   <p className="t-note mt-1" id="reboot-countdown">{m.kind==='recovered'?<>
    <span style={{color:'var(--ok)'}}>{t('otaPage.deviceRecovered')}</span><br/>{t('ota.currentVersion')}: {m.text}
   </>:m.text||t('otaPage.triggeringReboot')}</p>
  </div>
  case 'timeout':return <><span style={{color:'var(--warn)'}}>{t('otaPage.waitTimeout')}</span><br/>{m.text}<br/>
   <GlassButton size="sm" data-action="reload" onClick={()=>location.reload()}><svg className="i" aria-hidden="true"><use href="#ri-restart-line"/></svg>{t('otaPage.refreshPage')}</GlassButton></>
  case 'backup':return <>{t('otaFlow.recoveryFailedBody')} <GlassButton size="sm" data-action="reload" onClick={()=>location.reload()}>{t('otaFlow.reload')}</GlassButton></>
 }
}
export function UpgradeProgress({abort,read}:{abort:React.MouseEventHandler,read:React.MouseEventHandler}){
 const {progress:p}=useOta()
 return <div className="card" id="ota-progress-section" style={{display:p.visible?'block':'none'}}>
  <h2 className="t-section mb-3">{t('ota.upgradeProgress')}</h2>
  <div className="ota-prog">
   <div className="bar flex-1"><i id="ota-progress-bar" style={{width:p.width}}/></div>
   <span className="t-value num" id="ota-progress-percent">{p.percent}</span>
   <GlassButton size="sm" className="!text-[var(--bad)]" id="ota-abort-btn" hidden={!p.canAbort} onClick={abort}><svg className="i"><use href="#ri-stop-line"/></svg>{t('ota.abort')}</GlassButton>
  </div>
  <div className="t-note ota-prog-note"><span id="ota-state-text">{p.title||t('ota.preparing')}</span> · <span id="ota-progress-size">{p.size}</span> <div className="inline" id="ota-message"><ProgressMessage message={p.message}/></div></div>
  <div id="ota-outcome" className="ota-outcome" hidden={!p.rows}>
   {p.rows?.map((row,i)=><div key={i} className="ota-row">
    <span className="ota-part">{t('otaFlow.'+['rowFirmware','rowWebui','rowRecovery'][i])}</span>
    <span className="ota-res">{t('otaFlow.'+row)}</span>
   </div>)}
  </div>
  <GlassButton size="sm" id="ota-retry-web" material="tinted" className="primary" hidden={!p.retry} disabled={p.retrying} onClick={()=>p.retry?.()}>{t('otaFlow.retryWeb')}</GlassButton>
  <GlassButton size="sm" id="ota-read-status" hidden={!p.readable} onClick={read}>{t('otaFlow.checkStatus')}</GlassButton>
 </div>
}
