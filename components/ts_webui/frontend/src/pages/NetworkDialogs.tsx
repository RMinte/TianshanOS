import {HomeAction,HomeClose,HomeFooter,HomeTitle,homeWidth} from '../HomeDialog'
import {Switch} from '../ThemeControls'
import {PasswordToggle} from '../PasswordField'
import {clientActions} from '../actions'
import {model} from '../model'
import {readNetwork} from './NetworkControls'
import {useState} from 'react'
import {GlassDialog,GlassDialogContent} from '@/components/liquid-glass/glass-dialog'
import {followGlass} from '@/components/liquid-glass/glass-layer'
import {GlassSelect} from '@/components/liquid-glass/glass-select'
import {GlassInput,type GlassInputProps} from '@/components/liquid-glass/glass-input'

const icon=(name:string)=><svg className="i" aria-hidden="true"><use href={'#ri-'+name+'-line'}/></svg>
type Network={ssid:string,rssi:number,channel:number,auth?:string}
type Station={mac:string,ip?:string,rssi:number}
type Client={mac:string,ip:string,hostname?:string,is_static:boolean}
type Failed={message:string,details?:string}
type Content={busy:boolean,failure?:Failed}
type Panel=({kind:'scan',rows?:Network[]}|{kind:'stations',rows?:Station[]}|{kind:'clients',iface:string,rows?:Client[]}|{kind:'ap'})&Content
type Choice={ssid:string,openNetwork:boolean,trigger:HTMLElement,scrollTop:number}
const isOpenNetwork=(row?:Network)=>row?.auth?.toLowerCase()==='open'
// Both firmware configs reserve a terminator in ssid[32] and password[64].
const ssidLimit=31,passwordLimit=63
const utf8=new TextEncoder()
const byteLength=(value:string)=>utf8.encode(value).length
function byteError(bytes:number,max:number,min=0){
 if(!bytes||(bytes>=min&&bytes<=max))return null
 return <span role="alert" className="text-(--bad)"> {bytes} / {bytes<min?min:max} B</span>
}

// Rows belong to the same window across refreshes. Reopening during exit
// starts a fresh window, including a new form and selection.
const panel=model<{view?:Panel,open:boolean,key:number,choice?:Choice,finalFocus?:string}>({open:false,key:0})
export function networkDialog(view:Panel|null,dispose=false){
 const current=panel.read()
 if(!view){panel.update(dispose?null:{open:false});return}
 const same=current.open&&current.view?.kind===view.kind
 panel.update({view,open:true,choice:same?current.choice:undefined,key:same?current.key:current.key+1,finalFocus:undefined})
}

export function closeUnavailableWifi(sta:boolean,ap:boolean){
 const {open,view}=panel.read()
 if(!open||!view||view.kind==='clients'||(view.kind==='scan'?sta:ap))return false
 panel.update({open:false,finalFocus:'.wifi-mode-field button'})
 return true
}

type PasswordProps=Pick<GlassInputProps,'value'|'onValueChange'|'aria-invalid'|'onKeyDown'> & {
 id:string,placeholder?:string,label?:string,description?:string,autoFocus?:boolean,autocomplete?:string
}
export function Password({id,placeholder,label,description,autoFocus,autocomplete='off',...input}:PasswordProps){
 const [visible,setVisible]=useState(false)
 return <GlassInput {...input} id={id} autoFocus={autoFocus} aria-describedby={description} aria-label={label||t('network.password')} placeholder={placeholder} autoComplete={autocomplete}
   type={visible?'text':'password'} className="w-full" clearLabel={t('common.clear')}
   end={<PasswordToggle target={id} visible={visible} change={setVisible}
    label={t(visible?'securityPage.hidePassword':'securityPage.showPassword')}/>}/>
}
function switchWifiStep(step:'scan'|'connect',choice:Choice){
 const {trigger,scrollTop}=choice
 const pane=trigger.closest<HTMLElement>('.network-dialog')!
 const style=getComputedStyle(pane)
 const size=()=>({width:style.width,height:style.height})
 // Read the current frame before interrupting a change, then measure the new step at rest.
 const from=size()
 pane.getAnimations().find(a=>a.id==='wifi-step')?.cancel()
 panel.update({choice:step==='connect'?choice:undefined})
 if(step==='scan'){
  // WebKit drops the scroll offset while the list is hidden.
  trigger.closest<HTMLElement>('.network-body')!.scrollTop=scrollTop
  trigger.focus({preventScroll:true})
 }
 if(matchMedia('(prefers-reduced-motion: reduce)').matches)return
 const easing=style.getPropertyValue('--spring').trim()
 pane.animate([from,size()],{id:'wifi-step',duration:300,easing})
 for(const part of pane.querySelectorAll(':scope > :is(h2,.network-form,.network-body,.network-footer):not([hidden])')){
  part.animate({opacity:[.5,1]},{duration:220,easing})
 }
 followGlass(pane)
}
function chooseNetwork(trigger:HTMLElement,network?:Network){
 const scrollTop=trigger.closest<HTMLElement>('.network-body')!.scrollTop
 const ssid=network?.ssid??''
 // An unnamed result opens manual entry. Its auth cannot describe the name typed later.
 switchWifiStep('connect',{trigger,scrollTop,ssid,openNetwork:!!ssid&&isOpenNetwork(network)})
}
function Connect({choice}:{choice:Choice}){
 const manual=!choice.ssid
 const [ssid,setSsid]=useState(choice.ssid)
 const [password,setPassword]=useState('')
 const ssidError=byteError(byteLength(ssid),ssidLimit)
 const passwordError=byteError(byteLength(password),passwordLimit)
 const invalid=!ssid||!!ssidError||!!passwordError
 const passwordLabel=manual?t('networkPage.enterPassword',{ssid:t('promptRepair.hiddenNetwork')}):t('network.password')
 return <form className="network-form" onSubmit={event=>{
   event.preventDefault()
   if(invalid||!panel.read().open||!readNetwork().canSta)return
   switchWifiStep('scan',choice)
   void clientActions.submitWifiConnect(ssid,password)
 }}>
  {(!choice.openNetwork||ssidError)&&<div className="network-body wifi-fields">
   {!manual&&ssidError&&<div className="t-label">{t('network.ssid')}{ssidError}</div>}
   {manual&&<div className="fl">
    <label htmlFor="wifi-connect-ssid">{t('network.ssid')}{ssidError}</label>
    <GlassInput id="wifi-connect-ssid" className="w-full" value={ssid} onValueChange={setSsid}
     autoFocus required autoComplete="off" autoCapitalize="none" spellCheck={false}
     aria-invalid={!!ssidError} clearLabel={t('common.clear')}/>
   </div>}
   {!choice.openNetwork&&<div className="fl">
    <label htmlFor="wifi-connect-password">{passwordLabel}{passwordError}</label>
    <Password id="wifi-connect-password" label={passwordLabel} placeholder={t('ui.wifiPasswordPh')} autoFocus={!manual}
     value={password} onValueChange={setPassword} aria-invalid={!!passwordError}/>
   </div>}
  </div>}
  <HomeFooter className="network-footer">
   <HomeClose autoFocus={choice.openNetwork}>{t('common.cancel')}</HomeClose>
   <HomeClose type="submit" variant="solid" disabled={invalid}>{t('networkPage.connect')}</HomeClose>
  </HomeFooter>
 </form>
}
function fitHotspot(body:HTMLDivElement|null){
 if(!body)return
 const pane=body.closest<HTMLElement>('.network-dialog')!
 const viewport=window.visualViewport!
 const fit=()=>{
  // A software keyboard can shrink just the visual viewport, leaving 100dvh unchanged.
  const inset=innerHeight-viewport.height
  const keyboard=viewport.scale===1&&inset>0
  pane.style.insetBlock=keyboard?viewport.offsetTop+'px '+(inset-viewport.offsetTop)+'px':''
  pane.style.maxHeight=keyboard?'calc('+viewport.height+'px - 2rem)':''
  // Glass extends past the last row. Once the form fits, don't scroll into that overdraw.
  if(body.firstElementChild!.clientHeight<=body.clientHeight){
   body.scrollTop=0
   return
  }
  const input=body.querySelector('input:focus')
  if(!input)return
  const area=body.getBoundingClientRect()
  const row=input.closest('.row')!.getBoundingClientRect()
  const field=row.height<=area.height?row:input.closest('.rc')!.getBoundingClientRect()
  if(field.bottom>area.bottom)body.scrollTop+=Math.ceil(field.bottom-area.bottom)
  else if(field.top<area.top)body.scrollTop-=Math.ceil(area.top-field.top)
 }
 fit()
 viewport.addEventListener('resize',fit)
 viewport.addEventListener('scroll',fit)
 return ()=>{
  viewport.removeEventListener('resize',fit)
  viewport.removeEventListener('scroll',fit)
 }
}
function AccessPoint(){
 const [ssid,setSsid]=useState('')
 const [password,setPassword]=useState('')
 const [showShort,setShowShort]=useState(false)
 const [channel,setChannel]=useState('6')
 const [hidden,setHidden]=useState(false)
 const [saving,setSaving]=useState(false)
 const english=i18n.getLanguage()==='en-US'
 const name=ssid.trim()
 const ssidError=byteError(byteLength(name),ssidLimit)
 const passwordBytes=byteLength(password)
 const passwordError=byteError(passwordBytes,passwordLimit,8)
 const showPasswordError=!!passwordError&&(showShort||passwordBytes>passwordLimit)
 const disabled=saving||!!ssidError||!!passwordError
 return <form className="network-form" onSubmit={async event=>{
   event.preventDefault()
   if(disabled||!panel.read().open||!readNetwork().canAp)return
   setSaving(true)
   try{await clientActions.applyApConfig(name,password,Number(channel),hidden)}
   finally{setSaving(false)}
 }}>
   <div className="network-body" ref={fitHotspot}><div className="grp ap-fields">
    <div className="row"><div className="rl">{t('networkPage.channel')}</div>
     <div className="rc"><GlassSelect className="ap-channel" label={t('networkPage.channel')} value={channel}
      options={['1','6','11'].map(value=>({value,label:value}))}
      onValueChange={value=>{if(value)setChannel(value)}}/></div>
    </div>
    <div className="row"><label className="rl" htmlFor="ap-ssid-input">SSID{ssidError}</label>
      <div className="rc"><GlassInput className="w-full" id="ap-ssid-input" clearLabel={t('common.clear')} placeholder="TianshanOS"
       value={ssid} onValueChange={setSsid} aria-invalid={!!ssidError}/></div>
    </div>
    <div className="row ap-password-row">
      <label className="rl" htmlFor="ap-password-input" title={t('networkPage.password')}>{t('network.password')}{showPasswordError&&passwordError}
       {english&&<small id="ap-password-open">{t('networkPage.password')}</small>}</label>
      <div className="rc" onMouseDown={e=>{if((e.target as Element).closest('button'))e.preventDefault()}}
       onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setShowShort(true)}}>
       <Password id="ap-password-input" description={english?'ap-password-open ap-password-tip':'ap-password-tip'} placeholder={t('networkPage.apPasswordHint')}
        value={password} onValueChange={value=>{setPassword(value);setShowShort(false)}} aria-invalid={showPasswordError}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)setShowShort(true)}}/>
      </div>
      <small id="ap-password-tip" className="t-note">{t('networkPage.apPasswordHint')}</small>
    </div>
    <div className="row"><div className="rl">{t('networkPage.hideSSID')}</div>
     <div className="rc rule-switch"><Switch size="sm" label={t('networkPage.hideSSID')} checked={hidden} onChange={setHidden}/></div>
    </div>
   </div></div>
   <HomeFooter className="network-footer">
    <HomeClose>{t('common.cancel')}</HomeClose>
    <HomeClose type="submit" variant="solid" disabled={disabled}>{t('common.apply')}</HomeClose>
   </HomeFooter>
 </form>
}
const metadata={
 scan:['wifi-scan-section','wifiScanTitle','wifi-scan-results','noNetwork'],
 stations:['ap-stations-section','apStations','ap-stations-results','noDevice'],
 clients:['dhcp-clients-section','dhcpClients','dhcp-clients-results','noClientBrief'],
 ap:['ap-config-modal','apConfig','','']
}
type Listing=Exclude<Panel,{kind:'ap'}>
function Results({view,choice}:{view:Listing,choice?:Choice}){
 const [, ,id,empty]=metadata[view.kind]
 const refresh=view.kind==='scan'?clientActions.showWifiScan:view.kind==='clients'?()=>clientActions.loadDhcpClients(view.iface):null
 const cols=view.kind==='scan'?'cols-wifi':view.kind==='clients'?'cols-dhcp':'cols-sta'
 return <>
  <div className="network-body" hidden={!!choice}>
   {view.kind==='clients'&&<div className="toolbar-picker network-picker">
    <span className="t-label">{t('networkPage.ifaceLabel')}</span>
    <GlassSelect className="dhcp-interface" label={t('networkPage.ifaceLabel')} value={view.iface}
     options={[{value:'ap',label:i18n.getLanguage()==='en-US'?t('network.wifiAp'):'WiFi AP'},{value:'eth',label:'Ethernet'}]}
     onValueChange={value=>{if(value)void clientActions.loadDhcpClients(value)}}/>
   </div>}
   <div className={'network-table data-table '+cols}>
    {view.kind!=='scan'&&<div className={'tr th '+cols}><div>MAC</div><div>IP</div><div>{view.kind==='clients'?t('networkPage.hostname'):'RSSI'}</div></div>}
    <div id={id} className="table-body">
    {view.failure?<div className="tr table-message"><span className="state bad" title={view.failure.details}>{view.failure.message}</span></div>:
     view.busy?<div className="tr table-message">{t(view.kind==='scan'?'networkPage.scanning':'common.loading')}</div>:
     !view.rows?.length?<div className="tr table-message">{t('networkPage.'+empty)}</div>:
     view.kind==='scan'?view.rows.map((net,i)=><div className="tr cols-wifi" key={i} title={'CH '+net.channel}>
      <div className="network-ssid">{net.ssid||t('promptRepair.hiddenNetwork')}</div>
      <div className="network-signal"><span className={'state'+(net.rssi>=-60?' ok':'')}>{net.rssi} dBm</span>
       {net.auth&&!isOpenNetwork(net)&&<span className="tag">{net.auth}</span>}</div>
      <div className="act"><HomeAction className="wifi-row-action" onClick={e=>chooseNetwork(e.currentTarget,net)}>{icon('wifi')}{t('networkPage.connect')}</HomeAction></div>
     </div>):view.kind==='clients'?view.rows.map((row,i)=><div className="tr cols-dhcp" key={i}>
      <div className="mono">{row.mac}</div><div>{row.ip}<span className="tag">{t(row.is_static?'networkPage.static':'networkPage.dynamic')}</span></div><div>{row.hostname||'-'}</div>
     </div>):view.rows.map((row,i)=><div className="tr cols-sta" key={i}><div className="mono">{row.mac}</div><div>{row.ip||'-'}</div><div>{row.rssi} dBm</div></div>)}
    </div>
   </div>
   {view.kind==='scan'&&!view.rows?.some(row=>!row.ssid)&&
    <HomeAction className="wifi-row-action wifi-manual" disabled={view.busy}
      onClick={e=>chooseNetwork(e.currentTarget)}>
     {icon('add')}{t('promptRepair.hiddenNetwork')}
    </HomeAction>}
  </div>
  {choice?<Connect choice={choice}/>:<HomeFooter className="network-footer">
   <HomeClose variant={refresh?'quiet':'solid'}>{t('common.close')}</HomeClose>
   {refresh&&<HomeAction variant="solid" disabled={view.busy} onClick={()=>void refresh()}>
    {icon('refresh')}{t('common.refresh')}
   </HomeAction>}
  </HomeFooter>}
 </>
}

export function NetworkDialogs(){
 const state=panel.useValue()
 const {view,open,choice}=state
 if(!view)return null
 const [id,label]=metadata[view.kind]
 return <GlassDialog key={state.key} open={open} onOpenChange={(next,details)=>{
   if(next)return
   if(choice){details.cancel();switchWifiStep('scan',choice)}
   else clientActions.hideNetworkDialog()
  }}
   onOpenChangeComplete={next=>{if(!next&&!open&&panel.read()===state)panel.publish(null)}}>
   <GlassDialogContent id={choice?'wifi-connect-modal':id} finalFocus={state.finalFocus}
    initialFocus={view.kind==='ap'?'#ap-ssid-input':undefined} className="network-dialog" style={homeWidth(choice?'standard':view.kind==='ap'?'form':'data')}>
    <HomeTitle>{choice?t('ui.wifiConnectTitle',{ssid:choice.ssid||t('promptRepair.hiddenNetwork')}):t('networkPage.'+label)}</HomeTitle>
    {view.kind==='ap'?<AccessPoint/>:<Results view={view} choice={choice}/>}
   </GlassDialogContent>
 </GlassDialog>
}
