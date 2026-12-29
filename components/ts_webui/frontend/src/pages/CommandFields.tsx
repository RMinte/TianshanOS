import {Switch} from '../ThemeControls'
import {clientActions} from '../actions'
import {useSyncExternalStore,type ReactNode} from 'react'
import {flushSync} from 'react-dom'
import {GlassSelect} from '@/components/liquid-glass/glass-select'
import {GlassInput} from '@/components/liquid-glass/glass-input'

type Host={value:string,label:string}
type Options={hosts:Host[],host:string,enabled:boolean,nohup:boolean,serviceMode:boolean,stopOnMatch:boolean}
const listeners=new Set<()=>void>()
let snapshot:Options={hosts:[],host:'',enabled:true,nohup:false,serviceMode:false,stopOnMatch:false}
function subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
export function commandOptions(){return snapshot}
export function configureCommand(changes:Partial<Options>){
 snapshot={...snapshot,...changes}
 flushSync(()=>listeners.forEach(fn=>fn()))
}
export function CommandHost(){
 const {hosts,host}=useSyncExternalStore(subscribe,commandOptions)
 return <Row id="cmd-host-id" label={t('ssh.selectHost')}>
   <GlassSelect label={t('ssh.selectHost')} value={host} options={hosts} placeholder={t('ui.alertSelectSshHost')}
    onValueChange={value=>configureCommand({host:value??''})} className="command-host"/>
 </Row>
}
function Row({id,label,tip,children}:{id?:string,label:string,tip?:string,children:ReactNode}){
 return <div className="row" id={id}>
   <div className="rl" title={tip}>{label}</div>
   <div className="rc">{children}</div>
 </div>
}
function Pattern({name,label,tip,placeholder,watch=false}:{name:string,label:string,tip?:string,placeholder:string,watch?:boolean}){
 return <Row id={name==='var-name'?'cmd-var-name-group':undefined} label={t(label)} tip={tip?t(tip):undefined}>
  <GlassInput id={'cmd-'+name} clearLabel={t('common.clear')} size="sm" className="w-50 max-w-full" inputClassName="font-mono"
   placeholder={t(placeholder)} aria-label={t(label)} onInput={watch?clientActions.updateTimeoutState:undefined}/>
 </Row>
}
function Seconds({name,label,tip,initial}:{name:string,label:string,tip?:string,initial:number}){
 return <Row id={name==='timeout'?'cmd-timeout-group':undefined} label={t(label)} tip={tip?t(tip):undefined}>
  <input id={'cmd-'+name} className="field w-20" type="number" defaultValue={initial} aria-label={t(label)} min={0} max={65535}/>
 </Row>
}
export function CommandMode(){
 const model=useSyncExternalStore(subscribe,commandOptions)
 return <div className="grp">
   <div className="row command-toggle-row" id="cmd-enabled"><Switch size="sm" checked={model.enabled} label={t('common.enable')} labelSide="left" onChange={enabled=>configureCommand({enabled})}/></div>
   <div className="row command-toggle-row" id="cmd-nohup" title={t('ssh.nohupHint')}><Switch size="sm" checked={model.nohup} label={t('ssh.nohupShort')} labelSide="left"
     onChange={nohup=>{configureCommand({nohup});clientActions.updateNohupState()}}/></div>
   <div className="row hidden" id="cmd-service-mode-options" title={t('ssh.serviceModeHint')}>
     <span className="command-toggle-row" id="cmd-service-mode"><Switch size="sm" checked={model.serviceMode} label={t('ssh.serviceMode')} labelSide="left"
       description={t('ssh.serviceModeNote')} onChange={serviceMode=>{configureCommand({serviceMode});clientActions.updateServiceModeState()}}/></span>
   </div>
 </div>
}
export function ServiceFields(){
 return <div className="grp">
  <Pattern name="ready-pattern" label="ssh.readyMatch" placeholder="ssh.readyMatchPh" tip="ssh.readyPatternHint"/>
  <Pattern name="service-fail-pattern" label="sshPage.failMatch" placeholder="ssh.failMatchPh" tip="ssh.serviceFailPatternHint"/>
  <Seconds name="ready-timeout" label="ssh.readyTimeoutSec" initial={120} tip="ssh.readyTimeoutHint"/>
  <Seconds name="ready-interval" label="ssh.pollIntervalMs" initial={5000} tip="ssh.readyIntervalHint"/>
 </div>
}
export function OutputFields(){
 const {stopOnMatch}=useSyncExternalStore(subscribe,commandOptions)
 return <div className="grp">
  <Pattern name="var-name" label="ssh.variableName" placeholder="ssh.cmdVarNamePlaceholder"/>
  <div className="rows" id="cmd-pattern-options">
    <Pattern name="expect-pattern" label="ssh.expectMatch" placeholder="ssh.cmdExpectPatternPlaceholder" tip="ssh.successPatternHint" watch/>
    <Pattern name="fail-pattern" label="sshPage.failMatch" placeholder="ssh.failMatchPh" tip="ssh.failPatternHint" watch/>
    <Pattern name="extract-pattern" label="ssh.extractRegex" placeholder="ssh.cmdExtractPatternPlaceholder" tip="ssh.extractPatternHint"/>
    <div className="row command-toggle-row" id="cmd-stop-on-match" title={t('ssh.stopOnMatchHint')}>
      <Switch size="sm" labelSide="left" label={t('ssh.stopOnHit')} checked={stopOnMatch} onChange={stopOnMatch=>{configureCommand({stopOnMatch});clientActions.updateTimeoutState()}}/>
    </div>
  </div>
  <Seconds name="timeout" label="ssh.timeoutSec" initial={30}/>
 </div>
}
