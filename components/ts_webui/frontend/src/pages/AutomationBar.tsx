import './automation.css'
import {GlassTabs,LensIcon} from '../ThemeControls'
import {clientActions} from '../actions'
import {useSyncExternalStore} from 'react'
import {GlassButton,GlassButtonGroup,GlassButtonGroupItem} from '@/components/liquid-glass'

let state={locked:true,ready:false,hosts:false}
const observers=new Set<()=>void>()
function subscribe(fn:()=>void){observers.add(fn);return ()=>{observers.delete(fn)}}
export function automationState(locked:boolean,hosts:boolean,ready=true){
 state={locked,hosts,ready}
 observers.forEach(fn=>fn())
}
function icon(name:string){
 return <svg className="i" aria-hidden="true"><use href={'#ri-'+name+'-line'}/></svg>
}
const label=(key:string)=>t('shortcuts.'+key)
export function AutomationBar({commands=false}:{commands?:boolean}){
 const {locked,ready,hosts}=useSyncExternalStore(subscribe,()=>state)
 return <>
  <div className="auto-bar">
   <GlassTabs size="sm" aria-label={t('nav.automation')} value={commands?'commands':'rules'}
    onValueChange={clientActions.switchAutomationView}
    options={[{value:'rules',label:label('rules'),icon:<LensIcon name="thunderstorms"/>},{value:'commands',label:label('commands'),icon:<LensIcon name="terminal"/>}]}/>
   <div className="acts">
    <GlassButtonGroup aria-label={t('nav.automation')} size="sm">
     {!commands&&<GlassButtonGroupItem id="auto-sources" aria-label={label('sources')} reveal={label('sources')} onClick={()=>clientActions.showExternalSources()}>{icon('broadcast')}</GlassButtonGroupItem>}
     <GlassButtonGroupItem id="auto-services" aria-label={label('services')} reveal={label('services')} onClick={()=>clientActions.showServiceRuns()}>{icon('server')}</GlassButtonGroupItem>
     {!commands&&<GlassButtonGroupItem id="auto-settings" aria-label={label('recovery')} reveal={label('recovery')} onClick={()=>clientActions.showAutomationConfig()}>{icon('backup')}</GlassButtonGroupItem>}
    </GlassButtonGroup>
    <GlassButton id={commands?'command-create':'rule-create'} size="sm" material="tinted" iconPosition="start" icon={icon('add')}
      className="primary" disabled={!ready||locked||(commands&&!hosts)}
      onClick={()=>commands?clientActions.showAddCommandModal():clientActions.showAddRuleModal()}>{label(commands?'newCommand':'newRule')}</GlassButton>
   </div>
  </div>
  <div className="sc-lock" hidden={!ready||!locked}>{icon('lock')}{label('locked')} <a href="#/security">{t('nav.security')}</a></div>
 </>
}
