import {CommitSwitch} from '../CommitSwitch'
import {Control} from '../Control'
import {useState,type SyntheticEvent} from 'react'
import {GlassSelect} from '@/components/liquid-glass/glass-select'

import {model} from '../model'
type Dhcp={running:boolean,active_leases:number,interfaces?:{interface:string,display_name?:string,running:boolean,active_leases:number}[]}
type Snapshot={mode:'off'|'sta'|'ap'|'apsta'|null,staConnected?:boolean,rssi?:number,
  enabled:boolean,natBusy?:boolean,dhcp?:Dhcp,wifi?:boolean,ethernet?:boolean}
const state=model<Snapshot>({mode:null,enabled:false})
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
export type WifiActions=Record<'showWifiScan'|'disconnectWifi'|'showApConfig'|'showApStations',(event:SyntheticEvent)=>void>
  & {setWifiMode:(mode:string)=>Promise<void>}

export function WifiControls({actions}:{actions:WifiActions}){
  const {mode,staConnected,rssi}=state.useValue()
  const [waiting,setWaiting]=useState(false)
  const canSta=mode==='sta'||mode==='apsta'
  const canAp=mode==='ap'||mode==='apsta'
  return <>
    <GlassSelect label={t('network.mode')} value={mode} placeholder="-" className="wifi-mode-field" disabled={waiting}
      options={['off','sta','ap','apsta'].map(value=>({value,label:t('network.'+value)}))}
      onValueChange={async next=>{
        if(!next||waiting||next===mode)return
        setWaiting(true)
        try{await actions.setWifiMode(next)}finally{setWaiting(false)}
      }}/>
    <div id="wifi-sta-section" hidden={!canSta}>
      <div className="wifi-heading">
        <span className="t-label net-sub">{t('network.stationConnect')}</span>
        <div className="acts">
          <Control className="btn sm" id="wifi-scan-btn" disabled={!canSta} onClick={actions.showWifiScan}><svg className="i" aria-hidden="true"><use href="#ri-scan-line"/></svg>{t('network.scan')}</Control>
          <Control className="btn sm" id="wifi-disconnect-btn" hidden={!staConnected} onClick={actions.disconnectWifi}><svg className="i" aria-hidden="true"><use href="#ri-wifi-off-line"/></svg>{t('network.disconnect')}</Control>
        </div>
      </div>
      <div className="kv"><span>{t('common.status')}</span><span><span className="state" id="net-wifi-sta-status">-</span></span></div>
      <div className="kv"><span>{t('network.ssid')}</span><span id="net-wifi-sta-ssid">-</span></div>
      <div className="kv"><span>{'IP'}</span><span id="net-wifi-sta-ip">-</span></div>
      <div className="kv"><span>{t('network.signal')}</span><WifiSignal rssi={rssi}/></div>
    </div>

    <div id="wifi-ap-section" hidden={!canAp}>
      <div className="wifi-heading">
        <span className="t-label net-sub">{t('network.hotspot')}</span>
        <div className="acts">
          <Control className="btn sm" id="ap-config-btn" disabled={!canAp} onClick={actions.showApConfig}><svg className="i" aria-hidden="true"><use href="#ri-sliders-line"/></svg>{t('network.config')}</Control>
          <Control className="btn sm" id="ap-stations-btn" disabled={!canAp} onClick={actions.showApStations}><svg className="i" aria-hidden="true"><use href="#ri-devices-line"/></svg>{t('network.devices')}</Control>
        </div>
      </div>
      <div className="kv"><span>{t('common.status')}</span><span><span className="state" id="net-wifi-ap-status">-</span></span></div>
      <div className="kv"><span>{t('network.ssid')}</span><span id="net-wifi-ap-ssid">-</span></div>
      <div className="kv"><span>{'IP'}</span><span id="net-wifi-ap-ip">-</span></div>
      <div className="kv"><span>{t('network.clientCount')}</span><span id="net-wifi-ap-sta-count">-</span></div>
    </div>
  </>
}

function WifiSignal({rssi}:{rssi?:number}){
 return <span id="net-wifi-sta-rssi">{rssi?<>
  {rssi} dBm
  <svg className="i" aria-hidden="true" viewBox="0 0 24 24">
   {[-80,-70,-60,-50].map((threshold,i)=>
    <path key={threshold} d={`M${4.5+i*5} 20v-${4+i*4}`} opacity={rssi>=threshold?1:0.22}/>)}
  </svg>
 </>:'-'}</span>
}
export function NatActions({change,save}:{change:(next:boolean)=>Promise<void>,save:(event:SyntheticEvent)=>void}){
 const {enabled,wifi,ethernet,natBusy}=state.useValue()
 const locked=wifi===undefined||!!natBusy
 return <div className="acts">
  <CommitSwitch className="nat-switch" value={enabled} name={t('common.enable')} labelSide="left"
   disabled={locked||(!enabled&&!(wifi&&ethernet))} commit={change}/>
  <Control className="btn sm" disabled={locked} onClick={save}><svg className="i" aria-hidden="true"><use href="#ri-check-circle-line"/></svg>{t('common.save')}</Control>
 </div>
}
