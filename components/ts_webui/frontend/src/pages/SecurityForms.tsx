import {EditorNotice} from '../FormFeedback'
import {BooleanField} from '../BooleanField'
import {Control} from '../Control'
import {ChoiceField} from '../ChoiceField'
import {clientActions} from '../actions'
import {KeyOutput} from './HostDialogs'
import {model} from '../model'
import type {ReactNode} from 'react'
import {GlassButton} from '@/components/liquid-glass'
import {GlassInput} from '@/components/liquid-glass/glass-input'

import {PasswordField as Password} from '../PasswordField'
const label=(key:string)=>t('securityPage.'+key)
function icon(name:string){return <svg className="i" aria-hidden="true"><use href={'#ri-'+name+'-line'}/></svg>}
function Account({role}:{role:'root'|'admin'}){
 const name=role==='root'?'Root':'Admin'
 return <section className="account-security-group">
  <h2 className="t-section">{label(role+'PasswordManagement')}</h2>
  <p className="t-note">{label('accountPasswordSetDesc')}</p>
  <form className="pwrow" onSubmit={event=>{event.preventDefault();void (role==='root'?clientActions.submitRootPasswordSet():clientActions.submitAdminPasswordSet())}}>
    {['new','confirm'].map(action=>{
      const key=action+name+'Password',id=role+'-'+action+'-password'
      return <div key={id} className="fl"><label htmlFor={id}>{label(key)}</label><Password account id={id} placeholder={label(key+'Placeholder')}/></div>
    })}
    <GlassButton type="submit" material="tinted" className="primary" iconPosition="start" icon={icon('key')}>{label('set'+name+'Password')}</GlassButton>
  </form>
  <div id={role+'-password-error'} className="form-error hidden" role="alert"/>
 </section>
}
export function Accounts(){
 return <details className="card account-security" id="sec-account">
  <summary className="account-security-summary">
    <span className="account-security-label">
     <span className="t-section">{label('accountSecurity')}</span>
     <span className="t-note">{label('accountSecurityDesc')}</span>
    </span>
    <span className="account-security-chevron" aria-hidden="true"/>
  </summary>
  <div className="account-security-body">
    <Account role="root"/><Account role="admin"/>
    <section className="account-security-group account-security-reset">
     <div><h2 className="t-section">{label('resetAdminPasswordTitle')}</h2><p className="t-note">{label('resetAdminPasswordDesc')}</p></div>
     <Control className="btn dg" iconPosition="start" icon={icon('key')} onClick={()=>clientActions.resetAdminPasswordToDefault()}>{label('resetAdminPassword')}</Control>
    </section>
  </div>
 </details>
}
function Sheet({title,children,footer,close,id}:{id?:string,title:string,children:ReactNode,footer:ReactNode,close?:()=>void}){
 return <div className="sheet m-float" style={{width:560}}>
   <div className="sh"><span className="st">{label(title)}</span>
    {close&&<GlassButton size="sm" className="xbtn w-8 !px-0" aria-label={t('common.close')} onClick={close}>{icon('close')}</GlassButton>}
   </div>
   <div className="sb">{id&&<EditorNotice id={id}/>}{children}</div>
   <div className="sf">{footer}</div>
 </div>
}
function Row({title,hint,children}:{title:string,hint?:ReactNode,children:ReactNode}){
 return <div className="row"><div className="rl">{label(title)}{hint&&<small>{hint}</small>}</div><div className="rc">{children}</div></div>
}
const generation=model({running:false})
export const keyOperation=generation.update
// These sheets stay mounted. The controller owns pending state for each operation.
export function GenerateKey(){
 const {running}=generation.useValue()
 return <Sheet title="generateNewKey" footer={<>
  <GlassButton size="lg" id="keygen-close" onClick={clientActions.hideGenerateKeyModal}>{t(running?'keyGeneration.closeRunning':'common.cancel')}</GlassButton>
  <Control type="button" className="btn lg primary" id="keygen-submit" onClick={()=>void clientActions.generateKey()}>{t('common.generate')}</Control>
 </>}>
  <div className="grp">
    <Row title="keyName" hint={label('keyNameLimitHint')}><GlassInput id="keygen-alias" clearLabel={t('common.clear')} className="w-56" placeholder={label('aliasPlaceholder')} aria-label={label('keyName')}/></Row>
    <Row title="keyId" hint={label('keyIdUsageHint')}>
      <GlassInput id="keygen-id" className="w-40" clearLabel={t('common.clear')} inputClassName="font-mono" required placeholder={label('keyIdPlaceholder')} aria-label={label('keyId')}/>
      <GlassButton className="w-10 !px-0" onClick={()=>clientActions.suggestKeyId()} title={label('regenerateKeyId')} aria-label={label('regenerateKeyId')}>{icon('refresh')}</GlassButton>
    </Row>
    <Row title="keysTableType" hint={<span id="keygen-ec-warn" className="hidden">{label('ecdsaWarning')}</span>}>
     <ChoiceField className="field" id="keygen-type" defaultValue="rsa2048" aria-label={label('keysTableType')}
        onChange={event=>document.getElementById('keygen-ec-warn')?.classList.toggle('hidden',!event.currentTarget.value.startsWith('ec'))}>
       <option value="rsa2048">{label('rsaRecommended')}</option>
       <option value="rsa4096">RSA 4096-bit</option><option value="ec256">ECDSA P-256</option><option value="ec384">ECDSA P-384</option>
     </ChoiceField>
    </Row>
    <Row title="keysTableComment" hint={label('keyNameLimitHint')}><GlassInput id="keygen-comment" clearLabel={t('common.clear')} className="w-56" placeholder={label('commentPlaceholder')} aria-label={label('keysTableComment')}/></Row>
    <Row title="keysTableExportable"><BooleanField className="switch" id="keygen-exportable" title={label('allowExportPrivateKey')} aria-label={label('keysTableExportable')}/></Row>
    <Row title="hideShort"><BooleanField className="switch" id="keygen-hidden" title={label('hideKeyIdHint')} aria-label={label('hideShort')}/></Row>
  </div>
  <div id="keygen-status" className="t-note mt-3 whitespace-pre-wrap" role="status" aria-live="polite"/>
 </Sheet>
}
export function HostKey({revoke=false}:{revoke?:boolean}){
 const action=revoke?'revoke':'deploy'
 const close=revoke?clientActions.hideRevokeKeyModal:clientActions.hideDeployKeyModal
 const submit=revoke?clientActions.revokeKey:clientActions.deployKey
 return <Sheet id={revoke?'revoke-key-modal':'deploy-key-modal'} title={revoke?'revokeKeyTitle':'deployKeyBrief'} footer={<>
  <GlassButton size="lg" onClick={close}>{t('common.cancel')}</GlassButton>
  <Control type="button" className={'btn lg primary'+(revoke?' bad':'')} id={action+'-btn'} onClick={()=>void submit()}
    title={revoke?undefined:label('deployInfoHint')}>{label(revoke?'revokeKey':'startDeploy')}</Control>
 </>}>
  <div className="t-note mb-2">{label(action+'KeyDescPre')} <span className="mono" id={action+'-key-id'}/> {!revoke&&label('deployKeyDescPost')}</div>
  <div className="grp">
   <Row title="hostLabel"><GlassInput id={action+'-host'} clearLabel={t('common.clear')} className="w-50" inputClassName="font-mono" placeholder={label('hostPlaceholder')} aria-label={label('hostLabel')} required/></Row>
   <Row title="username"><GlassInput id={action+'-user'} clearLabel={t('common.clear')} className="w-50" placeholder="root" aria-label={label('username')} required/></Row>
   <Row title="port"><input id={action+'-port'} className="field w-20" type="number" min="1" max="65535" defaultValue={22} aria-label={label('port')}/></Row>
   <Row title="sshLoginPassword"><Password id={action+'-password'} placeholder={label('passwordPlaceholder')}/></Row>
  </div>
  {revoke&&<div className="warnrow">{icon('alert')}<span>{label('revokeWarning')}</span></div>}
  <KeyOutput id={revoke?'revoke-result':'deploy-result'}/>
 </Sheet>
}
type Feature={id:string,min_os_version:string}
type Preview={payload:{binding_mode:string,device_binding:string,identity?:{revision:number,operation:string,sn:string,model_no:string},features?:Feature[]},
 test:boolean,current_sn:string,current_revision:number,changes:Record<string,string>}
const license=model<{ready:boolean,preview?:Preview}>({ready:false})
export const licenseState=license.update
function PreviewRows({data:d}:{data:Preview}){
 const {identity:id,features,binding_mode,device_binding}=d.payload
 return <><div className="gt">{label('dlDiffFeatures')}</div><div className="grp">
  <Row title="dlSigValid"><span className={'dl-dot-label '+(d.test?'warn':'ok')}>{label(d.test?'dlSigTestTag':'dlVerified')}</span></Row>
  <Row title="dlFieldBinding">{binding_mode==='claim_once'?label('dlClaim'):device_binding}</Row>
  {id&&<Row title="dlDiffIdentity">
   {id.revision===d.current_revision?label('dlDiffUnchanged'):id.operation==='correct'?
    <>{label('dlDiffCorrect')} · <span className="dl-diff-old mono">{d.current_sn}</span><span className="mono">{id.sn}</span></>:
    t('securityPage.dlDiffRegister',{model:id.model_no,sn:id.sn})}
  </Row>}
  {features?.map(f=>{
   const change=d.changes[f.id]
   return <div className="row" key={f.id}><div className="rl">{clientActions.licenseFeatureLabel(f)}</div>
    <div className="rc"><span className={'dl-dot-label '+(change?'ok':'')}>
     {change==='relax'?t('securityPage.dlMinOsLowered',{version:f.min_os_version}):label(change==='add'?'dlDiffAdd':'dlDiffOwned')}
    </span></div></div>
  })}
 </div></>
}
export function ImportLicense(){
 const {ready,preview}=license.useValue()
 return <Sheet title="dlModalTitle" close={clientActions.hideLicenseImportModal} footer={<>
  <GlassButton size="lg" onClick={clientActions.hideLicenseImportModal}>{t('common.cancel')}</GlassButton>
  <Control type="button" className="btn lg primary" id="lic-confirm-btn" onClick={()=>clientActions.confirmDeviceLicense()} disabled={!ready}>{label('dlConfirmImportBtn')}</Control>
 </>}>
  <div className="acts items-center gap-3 mb-3">
   <input type="file" id="lic-import-file" accept=".tslic,.json" onChange={clientActions.handleLicenseFileSelect} className="sr-only"/>
   <GlassButton iconPosition="start" icon={icon('upload')} onClick={()=>document.getElementById('lic-import-file')?.click()}>{t('common.selectFile')}</GlassButton>
   <span id="lic-import-file-status" className="t-note">{t('common.noFileSelected')}</span>
  </div>
  <div className="fl"><label htmlFor="lic-import-content">{label('dlPasteLabel')}</label>
    <textarea className="field mono" id="lic-import-content" style={{height:92}} placeholder={label('dlPastePlaceholder')} onInput={()=>clientActions.onLicenseInputChanged()}/>
  </div>
  <div id="lic-import-result" className="result-box hidden mt-3" role="alert"/>
  <div id="lic-import-preview" className="hidden mt-3">{preview&&<PreviewRows data={preview}/>}</div>
 </Sheet>
}
