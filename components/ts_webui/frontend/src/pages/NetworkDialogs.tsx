import {DialogActions,DialogClose,DialogHeading} from '../DialogFrame'
import {Switch} from '../ThemeControls'
import {PasswordToggle} from '../PasswordField'
import {clientActions} from '../actions'
import {useRef,useState,useSyncExternalStore} from 'react'
import {flushSync} from 'react-dom'
import {GlassButton} from '@/components/liquid-glass'
import {GlassDialog,GlassDialogContent,GlassDialogTitle} from '@/components/liquid-glass/glass-dialog'
import {GlassSelect} from '@/components/liquid-glass/glass-select'
import {GlassInput} from '@/components/liquid-glass/glass-input'

const icon=(name:string)=><svg className="i" aria-hidden="true"><use href={'#ri-'+name+'-line'}/></svg>
type Network={ssid:string,rssi:number,channel:number,auth?:string}
type Station={mac:string,ip?:string,rssi:number}
type Client={mac:string,ip:string,hostname?:string,is_static:boolean}
type Failed={message:string,details?:string}
type Content={busy:boolean,failure?:Failed}
type Panel=({kind:'scan',rows?:Network[]}|{kind:'stations',rows?:Station[]}|{kind:'clients',iface:string,rows?:Client[]}|{kind:'ap'})&Content
let panel:Panel|null=null
const listeners=new Set<()=>void>()
function subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
export function networkDialog(next:Panel|null){
  flushSync(()=>{panel=next;listeners.forEach(fn=>fn())})
}

export function Password({id,placeholder,label,description,autocomplete='off'}:{id:string,placeholder:string,label?:string,description?:string,autocomplete?:string}){
 const [visible,setVisible]=useState(false)
 return <GlassInput id={id} aria-describedby={description} aria-label={label||t('network.password')} placeholder={placeholder} autoComplete={autocomplete}
   type={visible?'text':'password'} className="w-full" clearLabel={t('common.clear')}
   end={<PasswordToggle target={id} visible={visible} change={setVisible}
    label={t(visible?'securityPage.hidePassword':'securityPage.showPassword')}/>}/>
}
function Connect({ssid,close}:{ssid:string,close:()=>void}){
 const send=()=>{
   const password=(document.getElementById('wifi-connect-password') as HTMLInputElement).value
   close()
   clientActions.submitWifiConnect(ssid,password)
 }
 return <GlassDialog open onOpenChange={value=>{if(!value)close()}}>
   <GlassDialogContent id="wifi-connect-modal" initialFocus="#wifi-connect-password" onKeyDown={event=>{
    if(event.key==='Enter'&&event.target instanceof HTMLInputElement&&!event.nativeEvent.isComposing){event.preventDefault();send()}
   }}>
    <GlassDialogTitle>{t('ui.wifiConnectTitle',{ssid})}</GlassDialogTitle>
    <label htmlFor="wifi-connect-password">{t('network.password')}</label>
    <Password id="wifi-connect-password" placeholder={t('ui.wifiPasswordPh')}/>
    <DialogActions>
      <DialogClose onClick={close}>{t('common.cancel')}</DialogClose>
      <DialogClose variant="solid" onClick={send}>{t('networkPage.connect')}</DialogClose>
    </DialogActions>
   </GlassDialogContent>
 </GlassDialog>
}
function AccessPoint(){
 const [channel,setChannel]=useState('6')
 const [hidden,setHidden]=useState(false)
 const [saving,setSaving]=useState(false)
 const form=useRef<HTMLFormElement>(null)
 return <form ref={form} className="flex min-h-0 flex-col gap-3" onSubmit={async event=>{
   event.preventDefault()
   if(saving)return
   const value=(id:string)=>form.current!.querySelector<HTMLInputElement>('#'+id)!.value
   setSaving(true)
   try{await clientActions.applyApConfig(value('ap-ssid-input').trim(),value('ap-password-input'),Number(channel),hidden)}
   finally{setSaving(false)}
 }}>
   <div className="min-h-0 ap-fields"><div className="grp">
    <div className="row"><label className="rl" htmlFor="ap-ssid-input">SSID</label>
      <div className="rc"><GlassInput className="w-full" id="ap-ssid-input" clearLabel={t('common.clear')} placeholder="TianshanOS"/></div>
    </div>
    <div className="row ap-password-row">
      <label className="rl" htmlFor="ap-password-input" title={t('networkPage.password')}>{t('network.password')}
       {i18n.getLanguage()==='en-US'&&<small>{t('networkPage.password')}</small>}</label>
      <div className="rc"><Password id="ap-password-input" description="ap-password-tip" placeholder={t('networkPage.apPasswordHint')}/></div>
      <small id="ap-password-tip" className="t-note">{t('networkPage.apPasswordHint')}</small>
    </div>
    <div className="row"><div className="rl">{t('networkPage.channel')}</div>
     <div className="rc"><GlassSelect className="ap-channel" label={t('networkPage.channel')} value={channel}
      options={['1','6','11'].map(value=>({value,label:value}))}
      onValueChange={value=>{if(value)setChannel(value)}}/></div>
    </div>
    <div className="row"><div className="rl">{t('networkPage.hideSSID')}</div>
     <div className="rc rule-switch"><Switch size="sm" label={t('networkPage.hideSSID')} checked={hidden} onChange={setHidden}/></div>
    </div>
   </div></div>
   <div className="dialog-actions">
    <GlassButton type="button" onClick={()=>clientActions.hideNetworkDialog()}>{t('common.cancel')}</GlassButton>
    <GlassButton type="submit" material="tinted" className="primary" disabled={saving}>{t('common.apply')}</GlassButton>
   </div>
 </form>
}
const metadata={
 scan:['wifi-scan-section','wifiScanTitle','wifi-scan-results','noNetwork'],
 stations:['ap-stations-section','apStations','ap-stations-results','noDevice'],
 clients:['dhcp-clients-section','dhcpClients','dhcp-clients-results','noClientBrief'],
 ap:['ap-config-modal','apConfig','','']
}
function Results({view,choose}:{view:Exclude<Panel,{kind:'ap'}>,choose:(name:string)=>void}){
 const [, ,id,empty]=metadata[view.kind]
 const cols=view.kind==='scan'?'cols-wifi':view.kind==='clients'?'cols-dhcp':'cols-sta'
 return <div className={'card network-table data-table '+cols}>
  {view.kind!=='scan'&&<div className={'tr th '+cols}><div>MAC</div><div>IP</div><div>{view.kind==='clients'?t('networkPage.hostname'):'RSSI'}</div></div>}
  <div id={id} className="table-body">
  {view.failure?<span className="state bad" title={view.failure.details}>{view.failure.message}</span>:
   view.busy?<div className="tr table-message">{t(view.kind==='scan'?'networkPage.scanning':'common.loading')}</div>:
   !view.rows?.length?<div className="tr table-message">{t('networkPage.'+empty)}</div>:
   view.kind==='scan'?view.rows.map((net,i)=><div className="tr cols-wifi" key={i} title={'CH '+net.channel}>
    <div>{net.ssid||t('promptRepair.hiddenNetwork')}{net.auth&&net.auth!=='OPEN'&&<span className="tag">{net.auth}</span>}</div>
    <div><span className={'state'+(net.rssi>=-60?' ok':'')}>{net.rssi} dBm</span></div>
    <div className="act"><GlassButton size="sm" onClick={()=>choose(net.ssid)}>{icon('wifi')}{t('networkPage.connect')}</GlassButton></div>
   </div>):view.kind==='clients'?view.rows.map((row,i)=><div className="tr cols-dhcp" key={i}>
     <div className="mono">{row.mac}</div><div>{row.ip}<span className="tag">{t(row.is_static?'networkPage.static':'networkPage.dynamic')}</span></div><div>{row.hostname||'-'}</div>
   </div>):view.rows.map((row,i)=><div className="tr cols-sta" key={i}><div className="mono">{row.mac}</div><div>{row.ip||'-'}</div><div>{row.rssi} dBm</div></div>)}
  </div>
 </div>
}
export function NetworkDialogs(){
 const view=useSyncExternalStore(subscribe,()=>panel)
 const [ssid,choose]=useState<string|null>(null)
 if(!view)return null
 const [id,label]=metadata[view.kind]
 return <GlassDialog open onOpenChange={show=>{if(!show){choose(null);clientActions.hideNetworkDialog()}}}>
   <GlassDialogContent id={id} style={{width:'min(560px,calc(100% - 2rem))'}}>
    {view.kind==='ap'?<GlassDialogTitle>{t('networkPage.'+label)}</GlassDialogTitle>:
     <DialogHeading>{t('networkPage.'+label)}</DialogHeading>}
    {view.kind==='ap'?<AccessPoint/>:<>
     {view.kind==='clients'&&<div className="flex items-center gap-2 toolbar-picker">
       <span className="t-label">{t('networkPage.ifaceLabel')}</span>
       <GlassSelect className="!w-36" label={t('networkPage.ifaceLabel')} value={view.iface}
        options={[{value:'ap',label:i18n.getLanguage()==='en-US'?t('network.wifiAp'):'WiFi AP'},{value:'eth',label:'Ethernet'}]}
        onValueChange={value=>{if(value)void clientActions.loadDhcpClients(value)}}/>
       <GlassButton size="sm" className="!px-2" aria-label={t('common.refresh')} onClick={()=>clientActions.loadDhcpClients(view.iface)}>{icon('refresh')}</GlassButton>
     </div>}
     <div className="min-h-0 overflow-auto"><Results view={view} choose={choose}/></div>
     <DialogActions>
       {view.kind==='scan'&&<GlassButton disabled={view.busy} onClick={()=>clientActions.showWifiScan()}>{icon('refresh')}{t('common.refresh')}</GlassButton>}
       <DialogClose variant="solid">{t('common.close')}</DialogClose>
     </DialogActions>
    </>}
    {ssid!==null&&<Connect ssid={ssid} close={()=>choose(null)}/>}
   </GlassDialogContent>
 </GlassDialog>
}
