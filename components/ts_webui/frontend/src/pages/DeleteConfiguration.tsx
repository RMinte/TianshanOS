import {SheetLayer} from '../SheetLayer'
import {ChoiceField} from '../ChoiceField'
import {clientActions} from '../actions'
import {Fragment,useState} from 'react'
import {createPortal} from 'react-dom'
import {GlassButton,GlassButtonGroup,GlassButtonGroupItem} from '@/components/liquid-glass'
import {Checkbox} from '../ThemeControls'
import {model} from '../model'
type Item={id:string,name?:string}
type Failure={message:string,details?:string}
type Impact=Partial<Record<'rules'|'actions'|'commands'|'sources',Item[]>>
type Choice={pause:boolean,replacement:string}
type Removal={
 title:string,choices:Item[],cancel:()=>void,submit:(selection:Choice)=>Promise<void>,select:(force:boolean)=>void,
 recheck:()=>Promise<void>,force:boolean,locked:boolean,busy:boolean,stale:boolean,ready:boolean,
 impact?:Impact,previewError?:Failure,error?:Failure,pauseRequired:boolean
}
const removal=model<{dialog?:Removal}>({})
export function deletion(patch:Partial<Removal>|null){
 if(!patch)return removal.update(null)
 removal.update({dialog:{...removal.read().dialog,...patch} as Removal})
}
function ErrorText({value}: {value?:Failure}){return value?<span title={value.details}>{value.message}</span>:null}
function DeleteView({dialog:d}:{dialog:Removal}){
 const [pause,setPause]=useState(false)
 const [replacement,setReplacement]=useState('')
 const sections=(['rules','actions','commands','sources'] as const).map(kind=>({kind,items:d.impact?.[kind]||[]})).filter(s=>s.items.length)
 const [invalid,warn]=useState(false)
 function submit(){
  if(d.force&&d.pauseRequired&&!pause){
   warn(true)
   document.querySelector<HTMLElement>('#configuration-delete-pause [role=checkbox]')?.focus()
   return
  }
  void d.submit({pause:d.pauseRequired&&pause,replacement})
 }
 return createPortal(<SheetLayer cancel="[data-delete-cancel]" className="modal show" id="configuration-delete-modal" aria-label={d.title}
  onKeyDown={event=>{
   if(event.key==='Enter'&&(event.target as HTMLElement).matches('[data-delete-submit]'))event.preventDefault()
  }}>
  <div className="sheet m-float" style={{width:560}}>
   <div className="sh"><span className="st">{d.title}</span></div>
   <div className="sb">
    <h3 className="gt delete-method-label">{clientActions.configText('deletionMethod')}</h3>
    <GlassButtonGroup className="delete-method" aria-label={clientActions.configText('deletionMethod')} disabled={d.busy}>
     {(['normal','force'] as const).map(mode=><GlassButtonGroupItem key={mode} data-delete-mode={mode}
       aria-pressed={(mode==='force')===d.force} onClick={()=>{warn(false);d.select(mode==='force')}}>{clientActions.configText(mode+'Delete')}</GlassButtonGroupItem>)}
    </GlassButtonGroup>
    <section className="delete-impact">
     <h3>{clientActions.configText('referenceCheck')}</h3>
     <div id="configuration-delete-impact">
      {d.previewError?<ErrorText value={d.previewError}/>:!d.ready?t('common.loading'):sections.length?
       <div style={{maxHeight:220,overflow:'auto'}}>{sections.map(({kind,items})=><Fragment key={kind}>
        <div className="gt">{clientActions.configText('kind_'+kind)} · {items.length}</div>
        <ul>{items.map((item,i)=><li key={i}>{item.name||item.id} <span className="mono">{item.id}</span></li>)}</ul>
       </Fragment>)}</div>:<p>{clientActions.configText('noReferences')}</p>}
     </div>
     <div id="configuration-delete-options">
      {d.force?<><p className="t-body">{clientActions.configText('forceExplanation')}</p>
       {d.pauseRequired&&<div id="configuration-delete-pause">
        <Checkbox label={clientActions.configText('confirmPause')} checked={pause} disabled={d.busy} onChange={next=>{warn(false);setPause(next)}}/>
        {invalid&&<small className="form-error" role="alert">{clientActions.configText('confirmPause')}</small>}
       </div>}</>:sections.length?<><div className="grp"><div className="row">
        <label className="rl" htmlFor="configuration-delete-replacement">{clientActions.configText('referencesAction')}</label>
        <div className="rc"><ChoiceField className="field" disabled={d.busy} id="configuration-delete-replacement" aria-label={clientActions.configText('referencesAction')} value={replacement} onChange={e=>setReplacement(e.target.value)}>
         <option value="">{clientActions.configText('unlink')}</option>
         {d.choices.map(r=><option key={r.id} value={r.id}>{clientActions.configText('replaceWith',{name:r.name||r.id})}</option>)}
        </ChoiceField></div>
       </div></div>{replacement&&<p className="t-note">{clientActions.configText('replaceExplanation')}</p>}</>:null}
     </div>
    </section>
    <p className="t-note delete-service-note"><svg className="i" aria-hidden="true"><use href="#ri-information-line"/></svg><span>{clientActions.configText('deleteDoesNotStop')}</span></p>
    <div id="configuration-delete-result" className="t-note" role="status">
     <ErrorText value={d.error}/>
     {d.stale&&<div className="acts mt-2"><GlassButton size="sm" data-delete-recheck="" disabled={d.busy} onClick={d.recheck}>{clientActions.configText('reviewDelete')}</GlassButton></div>}
    </div>
   </div>
   <div className="sf">
    <GlassButton size="lg" data-delete-cancel="" disabled={d.busy} onClick={d.cancel}>{t('common.cancel')}</GlassButton>
    <GlassButton size="lg" data-delete-submit="" material="tinted" className="primary bad" disabled={d.locked||d.busy||d.stale||(!d.force&&!d.ready)} onClick={submit}>{clientActions.configText(d.force?'forceDelete':'normalDelete')}</GlassButton>
   </div>
  </div>
 </SheetLayer>,document.body)
}
export function DeleteConfiguration(){
 const {dialog}=removal.useValue()
 return dialog?<DeleteView dialog={dialog}/>:null
}
