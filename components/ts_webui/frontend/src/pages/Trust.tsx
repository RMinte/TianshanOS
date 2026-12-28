import {Control} from '../Control'
import {clientActions} from '../actions'
import type {ReactNode} from 'react'
import {GlassButtonGroup as Group,GlassButtonGroupItem as Item,GlassButton} from '@/components/liquid-glass'
import {model} from '../model'

type Key={id:string,alias?:string,hidden:boolean,type_desc?:string,type:string,exportable:boolean,comment?:string,created:number,has_pubkey:boolean}
type Host={id:string,host:string,port:number,username:string,auth_type:string,keyid?:string}
type Fingerprint={host:string,port:number,type:string,fingerprint:string,added:number}
type Failure={message:string,details?:string}
type License={identity?:{status:string,sn:string,model_no:string,activated_on:string},device_binding:string,
 features?:{id:string,min_os_version:string,state:string,issued_at:string}[]}
const data=model<{keys?:Key[],hosts?:Host[],known?:Fingerprint[],hostError?:Failure,knownError?:Failure,
 license?:License,licenseError?:string}>({})
export const trust=data.update
const label=(key:string)=>t('securityPage.'+key)
const icon=(key:string)=><svg className="i" aria-hidden="true"><use href={'#ri-'+key+'-line'}/></svg>
function cell(key:string,value:ReactNode){
 return <div className="kv"><span>{label(key)}</span><span>{value}</span></div>
}
export function Identity(){
 const {license:s,licenseError:error}=data.useValue()
 const reg=s?.identity?.status==='registered'
 return <section className="card device-license" id="sec-device-license">
  <div className="dl-head"><div className="dl-head-label">
   <span className="t-section">{label('deviceLicenseTitle')}</span><span className="t-note">{label('deviceLicenseDesc')}</span>
  </div>
  <span className={'dl-dot-label '+(!s?'':reg?'ok':'warn')} id="dl-summary-pill">
   {error?t('protection.unavailable'):s?label(reg?'dlActivated':'dlNotActivated'):t('common.loading')}
  </span></div>
  <div id="dl-card-body">
   {error?<div className="sec-vault-empty"><span className="t-note">{error}</span>
    <GlassButton size="sm" id="retry-license" onClick={()=>clientActions.loadDeviceLicense()}>{icon('restart')}{t('protection.retry')}</GlassButton>
   </div>:s&&<>
    <div className="kv-grid k2 dl-identity">
     {cell('dlFieldModel',reg?s.identity?.model_no:'—')}
     {cell('dlFieldSn',reg?s.identity?.sn:'—')}
     {cell('dlFieldBinding',<><span>{s.device_binding}</span><button type="button" className="dl-copy-mini" onClick={clientActions.copyDeviceBindingOnly}
      title={label('dlCopyBinding')} aria-label={label('dlCopyBinding')}>{icon('file-copy')}</button></>)}
     {cell('dlActivationDate',s.identity?.activated_on||'—')}
    </div>
    <hr className="sep"/><div className="gt">{label('dlKickerFeatures')}</div>
    {s.features?.length?<div className="grp">{s.features.map(f=>{
     const pending=f.state==='pending_os_upgrade'
     return <div key={f.id} className="row"><div className="rl">{clientActions.licenseFeatureLabel(f)}
      <small>{pending?t('securityPage.dlFeatPendingMeta',{date:f.issued_at}):t('securityPage.dlFeatMeta',{ver:f.min_os_version,date:f.issued_at||'-'})}</small>
     </div><div className="rc"><span className={'dl-dot-label '+(pending?'warn':'ok')}>
      {pending?t('securityPage.dlFeatPending',{ver:f.min_os_version}):label('dlFeatActive')}
     </span></div></div>
    })}</div>:<div className="t-note">{label('dlNoFeatures')}</div>}
    <div className="acts end">
     <GlassButton onClick={clientActions.copyDeviceIdentityBlock}>{icon('file-copy')}{label('dlCopyDeviceInfo')}</GlassButton>
     <GlassButton id="btn-import-tslic" material="tinted" className="primary" onClick={clientActions.showLicenseImportModal}>{icon('upload')}{label('dlImportBtn')}</GlassButton>
    </div>
   </>}
  </div>
 </section>
}
function Empty({message,error}:{message:string,error?:Failure}){
 return <div className="tr table-message" style={{color:'var(--ink-3)'}}>
  {error?<span className="state bad" title={error.details}>{error.message}</span>:label(message)}
 </div>
}
export function Keys(){
 const {keys}=data.useValue()
 return <div className="table-body" id="keys-table-body">
  {keys&&(keys.length?keys.map(k=><div className="tr cols-keys" key={k.id}>
   <div><span className="mono">{k.hidden&&icon('lock')}{k.alias||(k.hidden?label('keyHiddenMask'):k.id)}</span>
    {k.alias&&!k.hidden&&<div className="t-note">{k.id}</div>}
    <div className="t-note">SSH {k.type_desc||k.type} · {t(k.exportable?'protection.exportable':'protection.localOnly')}</div>
   </div>
   <div><div>{k.comment==='use for control'?label('commentUseForControl'):k.comment||'—'}</div><div className="t-note">{clientActions.formatTimestamp(k.created)}</div></div>
   <div className="act act-split">
    <Group size="sm" inert={!k.has_pubkey} aria-label={label('deployToServer')}>
     <Item onClick={()=>clientActions.showDeployKeyModal(k.id)} disabled={!k.has_pubkey} title={label('deployToServer')}>{icon('upload')}{label('deploy')}</Item>
     <Item data-action="export-public" onClick={()=>clientActions.exportKey(k.id)} disabled={!k.has_pubkey}>{icon('download')}{label('publicKey')}</Item>
    </Group>
    <Group size="sm" aria-label={label('revokeFromServer')}>
     <Item className="dg" onClick={()=>clientActions.showRevokeKeyModal(k.id)} disabled={!k.has_pubkey} title={label('revokeFromServer')}>{icon('cut')}{label('revoke')}</Item>
     <Item className="dg" onClick={()=>clientActions.deleteKey(k.id)}>{icon('delete-bin')}{t('common.delete')}</Item>
    </Group>
   </div>
  </div>):<Empty message="noKeysClickToGenerate"/>)}
 </div>
}
export function Hosts(){
 const {hosts,hostError}=data.useValue()
 return <div className="table-body" id="ssh-hosts-table-body">
  {hosts?.length?hosts.map((h,i)=><div className="tr cols-hosts" key={h.id}>
   <div><span className="mono">{h.id}</span><div className="t-note">{h.host}:{h.port}</div></div>
   <div>{h.username}<div className="t-note">{h.auth_type==='password'?t('protection.loginPassword'):t('protection.loginKey',{key:h.keyid||'default'})}</div></div>
   <div className="act act-split">
    <Group size="sm" aria-label={h.id}>
     <Item data-action="edit-host" onClick={()=>clientActions.editSshHost(h.id)}>{icon('edit')}{t('common.edit')}</Item>
     <Item data-test-host={i} onClick={()=>clientActions.testSshHostByIndex(i)} title={label('testConnection')}>{icon('pulse')}{t('common.test')}</Item>
    </Group>
    <Group size="sm" aria-label={label('removeLocalRecord')}>
     <Item className="dg" onClick={()=>clientActions.revokeKeyFromHost(i)} title={label('revokePubkey')}>{icon('cut')}{label('revoke')}</Item>
     <Item className="dg" onClick={()=>clientActions.removeHostByIndex(i)} title={label('removeLocalRecord')}>{icon('delete-bin')}{label('remove')}</Item>
    </Group>
   </div>
  </div>):(hosts||hostError)&&<Empty message="noDeployedHostsHint" error={hostError}/>}
 </div>
}
export function Fingerprints(){
 const {known,knownError}=data.useValue()
 return <div className="table-body" id="known-hosts-table-body">
  {known?.length?known.map((h,i)=>{
   const raw=String(h.fingerprint||'').replace(/^SHA256:/i,'')
   return <div key={i} className="tr cols-known">
    <div><span className="mono">{h.host}:{h.port}</span><div className="t-note">{h.type}</div></div>
    <div><span className="mono">{raw?raw.slice(0,10)+(raw.length>10?'…':''):'—'}</span><div className="t-note">{clientActions.formatTimestamp(h.added)}</div></div>
    <div className="act">
     <Control className="btn sm" onClick={()=>clientActions.showFullFingerprint(i)} title={label('viewFullFingerprint')}>{icon('eye')}{t('common.view')}</Control>
     <Control className="btn sm dg" onClick={()=>clientActions.removeKnownHost(i)} title={label('deleteFingerprint')}>{icon('delete-bin')}{t('common.delete')}</Control>
    </div>
   </div>
  }):(known||knownError)&&<Empty message="noKnownHostFingerprints" error={knownError}/>}
 </div>
}
