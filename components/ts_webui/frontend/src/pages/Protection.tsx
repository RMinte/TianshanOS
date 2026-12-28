import {setFieldText} from '../fieldText'
import './settings.css'
import {DialogActions,DialogClose} from '../DialogFrame'
import {GlassTabs,Switch} from '../ThemeControls'
import {Control} from '../Control'
import {useRef,useState,type ReactNode} from 'react'
import {model} from '../model'
import {GlassButton} from '@/components/liquid-glass'
import {GlassDialog,GlassDialogContent,GlassDialogTitle} from '@/components/liquid-glass/glass-dialog'
import {Password} from './NetworkDialogs'

type Action=()=>unknown
type Host={host:string,name:string,enabled:boolean,state:string,kind:string,ready:boolean,permit:boolean,ack:boolean,encrypt:boolean,uncertain:boolean}
type Vault={notices:string[],hosts:Host[],busy:boolean,delivered:boolean,lock:boolean,canDeliver:boolean,
 encrypt:(host:string)=>void,ack:(host:string)=>void,deliver:Action,license:Action}
type Transport={tls?:{source:string,expired:boolean,recovered:boolean,expiry:string},issue?:string,enabled:boolean,custom:boolean,disabled:boolean,
 retry:Action,change:Action,renew:Action,source:(value:string)=>void,apply:Action,guide:Action,
 choose:(key:'key'|'crt',file?:File)=>void,crt?:string,key?:string}
type Remote={hosts:{name:string,ip:string,status:string}[],known:boolean,locked:boolean,blocked:boolean,incomplete?:string,retry:boolean,
 lockState:string,root:boolean,busy:boolean,refresh:Action,manage:Action,toggle:Action}
type Protection={vault?:Vault,https?:Transport,remote?:Remote,unlock?:(password:string)=>Promise<boolean>}
const store=model<Protection>({})
export const protect=store.update
const text=(key:string)=>t('protection.'+key)
const icon=(name:string)=><svg aria-hidden="true" className="i"><use href={'#ri-'+name+'-line'}/></svg>
function dot(label:string,kind=''){return <span className={'dl-dot-label '+kind}>{label}</span>}
function note(body:string,warn=true){
 return <div className={'sec-inline-note '+(warn?'warn':'info')}>{icon(warn?'alert':'information')}<div className="whitespace-pre-line">{body}</div></div>
}
function Row({label,detail,children}:{label:string,detail?:string,children:ReactNode}){
 return <div className="row"><div className="rl">{label}{detail&&<small>{detail}</small>}</div><div className="rc">{children}</div></div>
}
function Summary({title,badge}:{title:string,badge?:ReactNode}){
 return <summary className="account-security-summary"><span className="account-security-label">
  <span className="t-section">{text(title)}</span><span className="t-note">{text(title+'Note')}</span>
 </span><span className="sec-summary-right">{badge}<span className="account-security-chevron" aria-hidden="true"/></span></summary>
}
function VaultPanel({v}:{v:Vault}){
 return <>
  <div className="dl-head"><span className="t-section">{text('vault')}</span>
   {v.delivered&&<span className="tag ok">{icon('check')}{text('delivered')}</span>}<span className="t-note">{text('vaultNote')}</span>
  </div>
  {!!v.notices.length&&note(v.notices.join('\n'))}
  {!!v.hosts.length&&<div className="sec-vault-grid">{v.hosts.map(h=>
   <div key={h.host} className={'sec-vault-tile'+(h.enabled?'':' unlicensed')}>
    <div className="sec-vault-tile-h">
     <span className="sec-vault-tile-t">{icon(h.host==='jetson'?'cpu':'computer')}{h.name}</span>{dot(text(h.state),h.kind)}
    </div>
    {h.enabled?<><div className="kv-grid k2">
     <div className="kv"><span>{text('encryptionMethod')}</span><span>LUKS AES-256</span></div>
     <div className="kv"><span>{text('binding')}</span><span>{h.ready?text(h.host==='jetson'?'hardwareBound':'tpmBound'):'—'}</span></div>
    </div>
    <div className="sec-vault-tile-f"><span className="tag ok">{text('granted')}</span>
     {h.ack&&<GlassButton size="sm" id={'btn-ack-'+h.host} disabled={v.busy} onClick={()=>v.ack(h.host)}>{icon('check-circle')}{text('confirmBackup')}</GlassButton>}
     {h.encrypt&&<GlassButton size="sm" id={'btn-enc-'+h.host} disabled={v.busy||h.uncertain} onClick={()=>v.encrypt(h.host)}>{icon('lock')}{text('enable')}</GlassButton>}
    </div></>:h.permit&&<div className="sec-vault-tile-f">
     <Control reveal={t('securityPage.dlImportBtn')} type="button" className="btn sm icon reveal" data-go-license="" aria-label={h.name+' · '+t('securityPage.dlImportBtn')} onClick={v.license}>
      {icon('upload')}</Control>
    </div>}
   </div>)}</div>}
  {v.lock&&<><hr className="sep"/><div className="acts wrap">
   <GlassButton id="btn-delivery-lock" material="tinted" className="primary" disabled={v.busy||!v.canDeliver} onClick={v.deliver}>{icon('shield-keyhole')}{text('deliver')}</GlassButton>
  </div></>}
 </>
}
function Toggle({id,name,value,disabled,run}:{id:string,name:string,value:boolean,disabled:boolean,run:Action}){
 const [pending,busy]=useState(false)
 const [revision,reset]=useState(0)
 const current=useRef(value)
 current.current=value
 return <span id={id} className="rule-switch"><Switch key={revision} checked={value} size="sm" disabled={disabled||pending} label={text(name)}
  onChange={async next=>{
   if(disabled||pending||next===value)return
   busy(true)
   try{await run()}finally{if(next!==current.current)reset(n=>n+1);busy(false)}
  }}/></span>
}
function Upload({item,v}:{item:'crt'|'key',v:Transport}){
 const ref=useRef<HTMLInputElement>(null)
 const cert=item==='crt'
 return <div className="sec-upload-box"><div>
  <div>{text(cert?'certFile':'keyFile')}</div><div className="t-note mono">{v[item]||t('common.noFileSelected')}</div></div>
  <input ref={ref} hidden type="file" accept={cert?'.crt,.pem':'.key,.pem'} id={'file-'+item} disabled={v.disabled}
   onChange={e=>v.choose(item,e.currentTarget.files?.[0])}/>
  <GlassButton size="sm" disabled={v.disabled} id={'btn-up-'+item} onClick={()=>v.enabled?ref.current?.click():v.guide()}>
   {icon('upload')}{text(cert?'pickCert':'pickKey')}</GlassButton>
 </div>
}
function Https({v}:{v:Transport}){
 const {enabled,custom,tls,disabled}=v
 const retry=v.issue==='unavailable'
 const title=!tls?text(v.issue||'check'):tls.expired?text('expiredLabel'):enabled?text('enabled')+' · '+text(tls.source==='custom'?'custom':'self'):'HTTP'
 return <>
  <Summary title="https" badge={dot(title,retry||tls?.expired?'warn':tls&&enabled?'ok':'')}/>
  <div className="sec-group-body"><div className="sec-stack">
   {tls?.expired&&note(text('certExpired'))}{tls?.recovered&&note(text('repaired'))}
   <div className="grp">
    <Row label={text('switchHttps')} detail={retry?text('secureRetry'):undefined}>
     {tls&&<span className={'state '+(enabled?'ok':'')}>{text(enabled?'enabled':'disabled')}</span>}
     {!tls&&retry?<GlassButton size="sm" id="retry-https" onClick={v.retry}>{icon('restart')}{text('retry')}</GlassButton>:
      <Toggle id="sw-https" name="switchHttps" value={!!tls&&enabled} disabled={disabled||!tls} run={v.change}/>}
    </Row>
    {tls&&<>
     <Row label={text('source')}><fieldset id="cert-source" disabled={disabled} inert={disabled}>
      <GlassTabs size="sm" aria-label={text('source')} value={custom?'custom':'self'} onValueChange={value=>{if(!disabled)v.source(value)}}
       options={[{value:'self',label:text('self')},{value:'custom',label:text('custom')}]}/>
     </fieldset></Row>
     {custom?<div className="sec-upload-grid"><Upload item="crt" v={v}/><Upload item="key" v={v}/></div>:
      <Row label={text('self')}><span className="mono t-label">{enabled&&tls.source==='self'?location.hostname+' · '+tls.expiry:text('noCert')}</span>
       {enabled&&<GlassButton size="sm" id="btn-regen-https" disabled={disabled} onClick={v.renew}>{icon('refresh')}{text('renew')}</GlassButton>}
      </Row>}
    </>}
   </div>
   {tls&&(custom?v.crt&&v.key&&<div className="acts"><GlassButton size="sm" id="apply-cert" disabled={disabled} onClick={v.apply}>{icon('shield-check')}{text('certApply')}</GlassButton></div>:note(text('warn'),false))}
  </div></div>
 </>
}
function RemotePanel({v}:{v:Remote}){
 const retry=<GlassButton size="sm" id="retry-lock" onClick={v.refresh}>{icon('restart')}{text('retry')}</GlassButton>
 return <>
  <Summary title="ssh" badge={v.known&&dot(text(v.lockState),v.incomplete?'warn':v.locked?'accent':'ok')}/>
  <div className="sec-group-body"><div className="sec-stack"><div className="grp">
   <Row label={text('lock')} detail={text(v.retry?'lockRetry':v.incomplete||'lockNote')}>
    {v.retry||v.incomplete&&v.root?retry:<span className={'state '+(v.known?v.locked?'active':'ok':'')}>{text(v.lockState)}</span>}
    {!v.retry&&<Toggle id="sw-admin-lock" name="lock" value={v.known&&v.locked} disabled={!v.known||!v.root||v.busy} run={v.toggle}/>}
   </Row>
   {v.hosts.map(h=><Row key={h.ip} label={h.name} detail={h.ip}>{dot(text(h.status),h.status==='configured'?'ok':'')}</Row>)}
  </div>
  <div className="acts"><GlassButton size="sm" id="btn-keys-modal" disabled={v.blocked} onClick={v.manage}>{icon('key')}{text('details')}</GlassButton></div>
  </div></div>
 </>
}
function Unlock({submit}:{submit:NonNullable<Protection['unlock']>}){
 const [waiting,busy]=useState(false)
 const close=()=>protect({unlock:undefined})
 const send=async()=>{
  const input=document.getElementById('u-pwd') as HTMLInputElement
  if(waiting||!input.value)return input.focus()
  busy(true)
  const work=submit(input.value)
  setFieldText(input,'')
  if(await work)close()
  else busy(false)
 }
 return <GlassDialog open onOpenChange={open=>{if(!open)close()}}>
  <GlassDialogContent style={{width:'min(460px, calc(100% - 2rem))'}} initialFocus="#u-pwd"
   onKeyDown={e=>{if(e.key==='Enter'&&e.target instanceof HTMLInputElement){e.preventDefault();void send()}}}>
   <GlassDialogTitle>{text('unlock')}</GlassDialogTitle>
   <div className="t-note">{text('unlockNote')}</div>
   <label htmlFor="u-pwd">{text('password')}</label>
   <Password id="u-pwd" autocomplete="current-password" label={text('password')} placeholder={text('enter')}/>
   <DialogActions><DialogClose>{t('common.cancel')}</DialogClose>
    <GlassButton material="tinted" className="primary" id="confirm-unlock" disabled={waiting} onClick={send}>{icon('lock')}{text('confirmUnlock')}</GlassButton>
   </DialogActions>
  </GlassDialogContent>
 </GlassDialog>
}
export function Protection(){
 const {vault,https,remote,unlock}=store.useValue()
 return <>
  <section className="card device-license" id="sec-vault">{vault&&<VaultPanel v={vault}/>}</section>
  <details className="card account-security" id="sec-https">{https&&<Https v={https}/>}</details>
  <details className="card account-security" id="sec-ssh-lock">{remote&&<RemotePanel v={remote}/>}</details>
  {unlock&&<Unlock submit={unlock}/>}
 </>
}
