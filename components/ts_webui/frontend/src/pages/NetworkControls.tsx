import {Switch} from '../ThemeControls'
import {useState} from 'react'
import {GlassSelect} from '@/components/liquid-glass/glass-select'

import {model} from '../model'
type Dhcp={running:boolean,active_leases:number,interfaces?:{interface:string,display_name?:string,running:boolean,active_leases:number}[]}
type Snapshot={mode:string,enabled:boolean,available:boolean,dhcp?:Dhcp,wifi?:boolean,ethernet?:boolean}
const state=model<Snapshot>({mode:'off',enabled:false,available:false})
export const publishNetwork=state.update
export function NetworkBadge({kind}:{kind:'dhcp'|'nat'}){
 const {dhcp,enabled,wifi}=state.useValue()
 const rows=dhcp?.interfaces
 const count=rows?.filter(i=>i.running).length||0
 const active=kind==='nat'?enabled:rows?count>0:dhcp?.running
 const label=kind==='nat'?wifi===undefined?'-':t(enabled?'system.running':'system.stopped'):
  rows?count+'/'+rows.length:dhcp?t(dhcp.running?'status.running':'status.stopped'):'-'
 return <span id={kind+'-badge'} className={active?'state ok':'state'}>{label}</span>
}
export function DhcpInterfaces(){
 const {dhcp}=state.useValue()
 return <div id="dhcp-interfaces-list" className="t-label">
  {dhcp?.interfaces?dhcp.interfaces.map((row,i)=><div key={i} className="dhcp-iface-row">
   <span className={'dot'+(row.running?' ok':'')}/><span>{row.display_name||row.interface}</span>
   <span className="t-note">{t('networkPage.leasesCount',{n:row.active_leases||0})}</span>
  </div>):dhcp?t('networkPage.activeLeasesCount',{n:dhcp.active_leases||0}):null}
 </div>
}
export function NatLink({wifi=false}:{wifi?:boolean}){
 const s=state.useValue()
 const ok=wifi?s.wifi:s.ethernet
 return <b id={wifi?'net-nat-wifi':'net-nat-eth'} className={'t-value'+(ok===undefined?'':ok?' is-ok':' is-off')}>
  <svg className="i"><use href={ok?'#ri-check-line':'#ri-close-line'}/></svg>
 </b>
}
export function WifiMode({change}:{change:(mode:string)=>Promise<void>}){
  const mode=state.useValue().mode
  const [waiting,setWaiting]=useState(false)
  return <GlassSelect label={t('network.mode')} value={mode} className="wifi-mode-field" disabled={waiting}
    options={['off','sta','ap','apsta'].map(value=>({value,label:t('network.'+value)}))}
    onValueChange={async next=>{
      if(!next||waiting||next===mode)return
      setWaiting(true)
      try{await change(next)}finally{setWaiting(false)}
    }}/>
}
export function NatSwitch({change}:{change:()=>Promise<void>}){
  const {enabled,available}=state.useValue()
  const [waiting,setWaiting]=useState(false)
  return <span className="rule-switch nat-switch"><Switch size="sm" checked={enabled} label={t('common.enable')} labelSide="left" disabled={!available||waiting}
    onChange={async()=>{
      if(waiting)return
      setWaiting(true)
      try{await change()}finally{setWaiting(false)}
    }}/></span>
}
