import {HomeDialog,HomeTitle,HomeBody,dismissHomeDialog,HomeFooter,HomeClose,HomeNumber} from '../HomeDialog'
import {PasswordField} from '../PasswordField'
import {useLayoutEffect,useRef,useState,useSyncExternalStore,type CSSProperties,type ReactNode} from 'react'
import {createPortal} from 'react-dom'
import {GlassButton} from '@/components/liquid-glass'
import {GlassInput} from '@/components/liquid-glass/glass-input'
import {GlassPopupAnchor,GlassPopupSurface,useGlassPopup} from '@/components/liquid-glass/glass-popup'
import {Select,SelectContent,SelectItem,SelectLabel,SelectList,SelectTrigger,SelectValue} from '@ui-sdk/react/select'
import {CommitSwitch} from '../CommitSwitch'
import {model} from '../model'

function subscribe(listener:()=>void){
 const events=['languageChanged','languageReady']
 events.forEach(event=>window.addEventListener(event,listener))
 return ()=>events.forEach(event=>window.removeEventListener(event,listener))
}
function locale(){return typeof i18n==='undefined'?document.documentElement.lang:i18n.getLanguage()}
export function Footer({login=false}:{login?:boolean}){
 const zh=!useSyncExternalStore(subscribe,locale)?.startsWith('en')
 const prefix=login?'login-foot-':'foot-'
 const brand=<span className="q">RMinte</span>
 return <footer className={login?'foot auth-foot':'foot'} id={login?undefined:'app-footer'}>
  <div className="foot-line"><span id={prefix+'copy'}>© 2026 {zh?'泛灵（成都）人工智能科技有限公司及其关联公司 保留所有权利。':<>{brand} and its affiliates. All rights reserved.</>}</span>{' '}
   <a className="foot-link" href="https://RMinte.com" target="_blank" rel="noopener noreferrer">RMinte.com</a></div>
  <div className="foot-sub" id={prefix+'tm'}>{brand}{zh?' 及相关标识为泛灵（成都）人工智能科技有限公司及其关联公司的商标或注册商标。':<> and the {brand} logo are trademarks or registered trademarks of {brand} and/or its affiliates.</>}</div>
 </footer>
}
type Password={change:(old:string,next:string)=>Promise<string|undefined>,later:()=>void}
type Time={zone:string,sync:()=>Promise<void>,apply:(zone:string)=>Promise<void>,cancel:()=>void}
type Power={toggle:()=>Promise<void>,save:()=>Promise<void>,cancel:()=>void,reset:()=>Promise<void>}
type Protection={actions?:Power,busy:boolean,disabled:boolean,reading:boolean,unavailable:boolean,on:boolean}
const auth=model<{actions?:Password}>({})
const clock=model<{actions?:Time}>({})
const power=model<Protection>({busy:true,disabled:true,reading:true,unavailable:false,on:false})
export const passwordPanel=auth.update
export const timezonePanel=clock.update
export const shutdownPanel=power.update

function Row({label,note,hint,children}:{label:string,note?:string,hint?:string,children:ReactNode}){
 return <div className="row"><div className="rl" title={hint}>{label}{note&&<small>{note}</small>}</div><div className="rc">{children}</div></div>
}
function PasswordReminder({change,later}:Password){
 const [pending,set]=useState(false)
 const [error,report]=useState('')
 const form=useRef<HTMLFormElement>(null)
 const submitting=useRef(false)
 async function submit(){
  if(!form.current||submitting.current)return
  const values=new FormData(form.current)
  const next=String(values.get('new'))
  if(next!==values.get('confirm'))return report(t('login.passwordMismatch'))
  if(next.length<4)return report(t('login.passwordMinLength'))
  submitting.current=true
  set(true)
  try{report(await change(String(values.get('old')),next)||'')}
  finally{submitting.current=false;set(false)}
 }
 return createPortal(<HomeDialog id="password-change-modal" title={t('login.securityReminder')} size="standard" initialFocus=".sf button" locked={pending} onDismiss={later}>
  <div className="sheet">
   <div className="sh"><HomeTitle>{t('login.securityReminder')}</HomeTitle></div>
   <div className="sb">
    <div className="t-body text-[var(--ink-2)] mb-3">{t('login.defaultPasswordHint')}</div>
    <form ref={form} id="change-password-form" onSubmit={e=>{e.preventDefault();void submit()}}>
     <div className="grp">{[['old',t('login.currentPassword')],['new',t('login.newPassword')],['confirm',t('login.confirmNewPassword')]].map(([name,label])=>
      <Row key={name} label={label}><div className="w-60 max-w-full"><PasswordField size="md" placeholder="" id={'change-'+name+'-pwd'} name={name}
       autoComplete={name==='old'?'current-password':'new-password'} label={label} required
       minLength={name==='old'?undefined:4} maxLength={name==='old'?undefined:64}/></div></Row>)}</div>
     <div className={'form-error'+(error?'':' hidden')} id="change-pwd-error" role="alert">{error}</div>
    </form>
   </div>
   <HomeFooter className="sf">
    <HomeClose disabled={pending}>{t('login.changeLater')}</HomeClose>
    <HomeClose type="submit" form="change-password-form" disabled={pending} aria-busy={pending} variant="solid" className="primary">{t('login.changeNow')}</HomeClose>
   </HomeFooter>
  </div>
 </HomeDialog>,document.body)
}
// GlassSelect defaults to opening below its trigger. Use the same SDK and glass
// parts with an upward preference so the input and actions stay visible.
function TimezoneSelect({options,value,onChange}:{options:{value:string,label:string}[],value:string,onChange:(value:string)=>void}){
 const popup=useGlassPopup({matchWidth:true})
 return <Select value={value} onValueChange={next=>{if(typeof next==='string')onChange(next)}}>
  <div id="timezone-select" className="w-full">
   <SelectLabel>{t('common.timezone')}</SelectLabel>
   <SelectTrigger data-glass-host="" className="flex h-12 w-full cursor-pointer items-center justify-between gap-1 rounded-full border border-black/10 bg-white/60 pr-4 pl-5 text-[15px] font-medium text-neutral-900 outline-none select-none focus-visible:ring-2 focus-visible:ring-[#3291FF] focus-visible:ring-offset-2 dark:border-white/15 dark:bg-white/10 dark:text-white data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900">
    <GlassPopupAnchor popup={popup}/>
    <SelectValue/>
    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0 opacity-60"><path d="m6 9 6 6 6-6"/></svg>
   </SelectTrigger>
  </div>
  <SelectContent data-glass-popup="" data-glass-skip="" side="top" sideOffset={12}
   className="timezone-options rounded-3xl p-1.5 text-sm text-neutral-900 outline-none data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900">
   <GlassPopupSurface popup={popup}/>
   <SelectList className="overflow-y-auto rounded-[18px] outline-none">
    {options.map(({value,label},i)=><SelectItem key={value} value={value} label={label} style={{'--glass-i':i} as CSSProperties}
     className="relative flex h-10 cursor-pointer items-center rounded-2xl px-3.5 font-medium outline-none select-none data-[highlighted]:bg-black/8 data-[selected]:font-semibold dark:data-[highlighted]:bg-white/12">{label}</SelectItem>)}
   </SelectList>
  </SelectContent>
 </Select>
}
function TimeSettings({zone,sync,apply,cancel}:Time){
 const options=[['CST-8',t('common.tzChinaStandard')],['JST-9',t('common.tzJapanStandard')],['KST-9',t('common.tzKoreaStandard')],['UTC0',t('common.tzUTC')],
  ['GMT0',t('common.tzGMT')],['EST5EDT',t('common.tzUSEastern')],['PST8PDT',t('common.tzUSPacific')],['CET-1CEST',t('common.tzCentralEuropean')]].map(([value,label])=>({value,label}))
 const known=options.some(x=>x.value===zone)
 const [selected,select]=useState(known?zone:options[0].value)
 const [custom,edit]=useState(!known&&zone!=='-'?zone:'')
 const [pending,setPending]=useState(false)
 async function save(panel:HTMLElement){
  if(pending)return
  setPending(true)
  try{await apply(custom.trim()||selected);dismissHomeDialog(panel)}
  catch{setPending(false)} // apply reports the device error and keeps the draft.
 }
 return createPortal(<HomeDialog locked={pending} id="timezone-modal" title={t('system.timeSettingsTitle')} size="standard" initialFocus=".sf button" onDismiss={cancel}>
  <div className="sheet">
   <div className="sh"><HomeTitle>{t('system.timeSettingsTitle')}</HomeTitle></div>
   <HomeBody id="timezone-form" save={save}><div className="grp">
    <Row label={t('system.syncTime')} note={t('system.syncFromBrowserHint')}>
     <GlassButton size="md" className="time-sync-btn" onClick={()=>sync()}><svg className="i"><use href="#ri-time-line"/></svg>{t('system.syncTime')}</GlassButton>
    </Row>
    <Row label={t('common.timezone')}><TimezoneSelect options={options} value={selected} onChange={select}/></Row>
    <Row label={t('common.customTimezoneShort')} hint={t('common.customTimezone')}>
     <GlassInput id="timezone-custom" size="md" className="w-full" inputClassName="mono" aria-label={t('common.customTimezone')}
      value={custom} onValueChange={edit} placeholder={t('common.timezoneExampleShort')} clearLabel={t('common.clear')}/>
    </Row>
   </div></HomeBody>
   <HomeFooter className="sf">
    <HomeClose disabled={pending}>{t('common.cancel')}</HomeClose>
    <HomeClose type="submit" form="timezone-form" disabled={pending} variant="solid">{t('common.apply')}</HomeClose>
   </HomeFooter>
  </div>
 </HomeDialog>,document.body)
}
const fields=[
 ['low-voltage','lowVoltage','12.6',10,24,0.1,'lowVoltageNote',''],
 ['recovery-voltage','recoveryVoltage','18.0',10,30,0.1,'','recoveryVoltageThresholdHint'],
 ['shutdown-delay','shutdownDelay','60',10,600,1,'shutdownDelayNote',''],
 ['recovery-hold','recoveryHold','5',1,300,1,'','recoveryHoldHint'],
 ['fan-stop-delay','fanStopDelay','60',10,600,1,'','fanStopDelayHint']
] as const
const systemLabel=(key:string)=>t(`system.${key}`)
function Shutdown(){
 const {actions:a,busy,disabled,reading,unavailable,on}=power.useValue()
 const ref=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>{
  const button=ref.current?.querySelector('button')
  button?.setAttribute('aria-busy',String(reading))
 },[reading,disabled,on])
 if(!a)return null
 return <HomeDialog id="shutdown-settings-modal" title={t('system.shutdownSettings')} initialFocus="[data-shutdown=cancel]" onDismiss={a.cancel}>
  <div className="sheet">
   <div className="sh"><HomeTitle>{t('system.shutdownSettings')}</HomeTitle></div>
   <HomeBody id="shutdown-form" save={()=>a.save()}><div className="grp">
    <Row label={t('system.protection')} note={t(unavailable?'system.protectionUnavailable':'system.protectionNote')}>
     <div id="protection-toggle" className={on?'on':''} ref={ref}>
      <CommitSwitch name={t('system.protection')} title={t(unavailable?'system.protectionUnavailable':'system.toggleProtectionTitle')}
       disabled={disabled} value={on} commit={()=>a.toggle()}/>
     </div>
    </Row>
    {fields.map(([id,key,placeholder,min,max,step,note,hint])=><Row key={id} label={systemLabel(key+'Label')}
      note={note?systemLabel(note):undefined} hint={hint?systemLabel(hint):undefined}>
     <HomeNumber width={96} id={'ss-'+id} aria-label={systemLabel(key+'Label')}
      min={min} max={max} step={step} placeholder={placeholder} disabled={busy}/>
     <span className="t-unit">{step===1?t('common.seconds'):'V'}</span>
    </Row>)}
   </div>
   <div id="shutdown-settings-load-status" className="t-note modal-load-status" aria-live="polite"/>
   <div id="shutdown-settings-error" className="form-error hidden"/>
    <GlassButton size="md" className="mt-3" data-shutdown="reset" disabled={busy} onClick={()=>a.reset()}><svg className="i"><use href="#ri-rollback-line"/></svg>{t('system.restoreDefaults')}</GlassButton>
   </HomeBody>
   <HomeFooter className="sf">
    <HomeClose data-shutdown="cancel">{t('common.cancel')}</HomeClose>
    <HomeClose type="submit" form="shutdown-form" className="primary" variant="solid" id="shutdown-save-btn" disabled={busy}>{t('common.save')}</HomeClose>
   </HomeFooter>
  </div>
 </HomeDialog>
}
export function SystemDialogs(){
 const password=auth.useValue(),time=clock.useValue()
 return <>{password.actions&&<PasswordReminder {...password.actions}/>}{time.actions&&<TimeSettings {...time.actions}/>}<Shutdown/></>
}
