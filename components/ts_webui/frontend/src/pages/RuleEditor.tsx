import {SheetLayer} from '../SheetLayer'
import {IconPreview,IconTabs} from '../IconPreview'
import {EditorNotice} from '../FormFeedback'
import {BooleanField} from '../BooleanField'
import {Control} from '../Control'
import {TextField} from '../TextField'
import {ChoiceField} from '../ChoiceField'
import {clientActions} from '../actions'
import {useState,useRef,useLayoutEffect,type ReactNode} from 'react'
import {createPortal} from 'react-dom'
import {GlassButton,GlassButtonGroup,GlassButtonGroupItem} from '@/components/liquid-glass'
import {GlassSelect} from '@/components/liquid-glass/glass-select'
import {model} from '../model'

type Choice=string|[string|number,string]
type Field={key:string,label:string,value?:string|number|boolean,kind?:string,choices?:Choice[],min?:number,max?:number,required?:boolean,bytes?:number,placeholder?:string}
type Step={
 id:number,type:string,label:string,legacy:boolean,original?:object,action:{template_id?:string,condition?:object,async?:boolean,delay_ms?:number,repeat_mode?:string,repeat_count?:number,repeat_interval_ms?:number},
 template?:{enabled?:boolean},templates:{id:string,name:string,enabled?:boolean,label:string}[],fields:Field[],serial:number,locked?:boolean
}
type Editor={id:string,edit:boolean,icons:{name:string,label:string}[],kinds:{kind:string,icon:string}[]}
type Draft={editor?:Editor,serial:number,steps:Step[],conditions:number[]}
const draft=model<Draft>({serial:0,steps:[],conditions:[]})
let serial=0
const iconState=model({value:'ri-thunderstorms-line'})
function show(editor:Editor){iconState.update(null);draft.update({editor,serial:++serial,steps:[],conditions:[]})}
function clear(){draft.update(null)}
function add(step:Step){
 draft.update({steps:[...draft.read().steps,{...step,serial:0}]})
 return document.getElementById('action-row-'+step.id)
}
function update(id:number,patch:Partial<Step>){
 draft.update({steps:draft.read().steps.map(step=>step.id===id?{...step,...patch}:step)})
}
function fields(id:number,fields:Field[]){update(id,{fields,serial:++serial,locked:false})}
function lock(id:number,locked:boolean){
 if(draft.read().steps.find(s=>s.id===id)?.locked!==locked)update(id,{locked})
}
function remove(id:number){draft.update({steps:draft.read().steps.filter(s=>s.id!==id)})}
function move(id:number,by:number){
 const steps=[...draft.read().steps],i=steps.findIndex(step=>step.id===id)
 if(i<0||!steps[i+by])return
 const [step]=steps.splice(i,1)
 steps.splice(i+by,0,step)
 draft.update({steps})
}
function replace(id:number,next:number){
 const steps=draft.read().steps,replacement=steps.find(s=>s.id===next)
 if(replacement)draft.update({steps:steps.filter(s=>s!==replacement).map(s=>s.id===id?replacement:s)})
}
function addCondition(id:number){
 draft.update({conditions:[...draft.read().conditions,id]})
 return document.getElementById('condition-row-'+id)
}
export const ruleEditor={icon:(value:string)=>iconState.update({value}),show,clear,add,fields,lock,replace,addCondition}

const label=(key:string)=>t('shortcuts.'+key)
const glyph=(icon:string)=><svg className="i" aria-hidden="true"><use href={'#ri-'+icon+'-line'}/></svg>
function Row({name,children}:{name:string,children:ReactNode}){
 return <div className="row"><div className="rl">{name}</div><div className="rc">{children}</div></div>
}
function RuleSwitch({id,name,manual=false,track=false}:{id:string,name:string,manual?:boolean,track?:boolean}){
 return <Row name={name}><BooleanField className="switch" id={id} defaultChecked aria-label={name}
  onChange={e=>{if(track)e.currentTarget.dataset.dirty='true';if(manual)clientActions.toggleManualOnly()}}/></Row>
}
function Condition({id}:{id:number}){
 return <div className="row condition-row gap-2" id={'condition-row-'+id}>
   <button type="button" className="field sel cond-variable-btn" onClick={()=>clientActions.openConditionVarSelector(id)} title={t('automation.selectVariable')} style={{width:190}}/>
   <input type="hidden" className="cond-variable"/>
   <ChoiceField className="field cond-operator" style={{width:90}} aria-label={t('automation.conditionLogic')}/>
   <TextField type="text" className="field cond-value" style={{width:120}} placeholder={t('automation.conditionValue')} aria-label={t('automation.conditionValue')}/>
   <GlassButton className="w-8 !px-0" size="sm" onClick={()=>draft.update({conditions:draft.read().conditions.filter(v=>v!==id)})}
      aria-label={t('securityPage.remove')} title={t('securityPage.remove')}>{glyph('close')}</GlassButton>
 </div>
}
function Palette({kinds,replaceId}:{kinds:Editor['kinds'],replaceId?:number}){
 return <div className="step-palette">{kinds.map(({kind,icon})=>
  <GlassButton size="sm" key={kind} data-add-step={replaceId===undefined?kind:undefined} data-replace-step={replaceId!==undefined?kind:undefined}
    onClick={()=>replaceId===undefined?clientActions.addInlineStep(kind):clientActions.replaceInlineStep(replaceId,kind)}>{glyph(icon)}{label(kind)}</GlassButton>
 )}</div>
}
function Device({field,locked}:{field:Field,locked?:boolean}){
 const [value,set]=useState(String(field.value))
 const input=useRef<HTMLInputElement>(null)
 const options=field.choices!.map(choice=>{
  const [id,name]=Array.isArray(choice)?choice:[choice,choice]
  return {value:String(id),label:name,disabled:!!locked&&id!=='matrix'}
 })
 return <div className="sc-field" data-device-field="">
  <input ref={input} type="hidden" data-step="device" defaultValue={value}/>
  <GlassSelect className="!w-full min-w-0" label={field.label} options={options} value={value} onValueChange={next=>{
   if(!next||next===value||!input.current)return
   set(next)
   input.current.value=next
   input.current.dispatchEvent(new Event('change',{bubbles:true}))
  }}/>
 </div>
}
function Input({field:f,locked}:{field:Field,locked?:boolean}){
 if(f.key==='device')return <Device field={f} locked={locked}/>
 if(f.kind==='preview')return <div className="sc-preview t-note sc-wide"/>
 if(f.kind==='note')return <small className="t-note sc-wide">{f.label}</small>
 if(f.kind==='presets')return <div className="acts wrap sc-wide">{[
  ['powerOn','device --power on --target agx --agx','shut-down'],['reset','device --reset --target agx --agx','restart'],['fan','fan --set --id 0 --speed 80','tornado']
 ].map(([name,command,icon])=><GlassButton key={name} size="sm" data-preset={command} onClick={e=>{
  const input=e.currentTarget.closest('.sc-fields')!.querySelector<HTMLTextAreaElement>('[data-step=command]')!
  input.value=command
  input.dispatchEvent(new Event('input',{bubbles:true}))
 }}>{glyph(icon)}{label(name)}</GlassButton>)}</div>
 const common={'data-step':f.key,className:'field sm','aria-label':f.label,required:f.required,'data-bytes':f.bytes,defaultValue:String(f.value??'')}
 return <div className={'sc-field'+(f.kind==='area'?' sc-wide':'')}>{f.label}
  {f.choices?<ChoiceField {...common}>{f.choices.map(c=>{
   const [value,text]=Array.isArray(c)?c:[c,c]
   return <option key={value} value={value}>{text}</option>
  })}</ChoiceField>:f.kind==='check'?<BooleanField className="switch" aria-label={f.label} data-step={f.key} defaultChecked={!!f.value}/>:
    f.kind==='area'?<textarea {...common} rows={3}/>:f.min===undefined&&f.kind!=='color'?
     <TextField {...common} type={f.kind==='url'?'url':'text'} placeholder={f.placeholder}/>:<input {...common} type={f.min!==undefined?'number':f.kind||'text'} min={f.min} max={f.max} placeholder={f.placeholder}/>}
 </div>
}
function Legacy({step:s,kinds}:{step:Step,kinds:Editor['kinds']}){
 const [repair,open]=useState(false)
 const replacement=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>{if(repair)replacement.current?.querySelector('button')?.focus()},[repair])
 return <div className="sc-legacy t-note">{label('legacy')} {s.template?.enabled===false?label('off'):''}
  {s.action.template_id?<ChoiceField className="field action-template-id" aria-label={label('repair')} disabled={!repair} defaultValue={s.action.template_id}
    onChange={e=>update(s.id,{label:s.templates.find(item=>item.id===e.currentTarget.value)?.name||clientActions.runtimeText('referenceUnresolved')})}>
   {!s.template&&<option value={s.action.template_id}>{clientActions.runtimeText('referenceUnresolved')}</option>}
   {s.templates.map(item=><option key={item.id} value={item.id} disabled={item.enabled===false}>{item.name||item.id} · {item.label}</option>)}
  </ChoiceField>:<pre>{JSON.stringify(s.action,null,2)}</pre>}
  <GlassButton size="sm" data-repair="" onClick={()=>open(!repair)}>{glyph('tools')}{label('repair')}</GlassButton>
  <div ref={replacement} className="sc-replacement" hidden={!repair}><p>{label('replaceHint')}</p><Palette kinds={kinds} replaceId={s.id}/></div>
 </div>
}
function StepOptions({step:s}:{step:Step}){
 const a=s.action,id=s.id,mode=a.repeat_mode||'once'
 return <details className="step-options" open={!!(a.condition||a.delay_ms||mode!=='once')}>
  <summary>{label('options')}</summary>
  {!s.legacy&&s.type!=='ssh_cmd_ref'&&<span className="t-note"><BooleanField aria-label={t('automation.asyncAction')} className="switch step-async"  data-option="async"  defaultChecked={!!a.async}/> {t('automation.asyncAction')}</span>}
  <div className="t-note flex basis-full gap-3 items-center flex-wrap">
   <label className="flex items-center gap-1.5">{t('automation.delay')}
    <input type="number" className="field sm num action-delay" data-option="delay_ms" placeholder="0" defaultValue={a.delay_ms||0} min="0" max="65535" style={{width:70}}/>ms
   </label>
   <div className="flex items-center gap-1.5">{t('automationPage.execute')}
    <ChoiceField className="field sm action-repeat-mode" aria-label={t('automationPage.execute')} data-option="repeat_mode" onChange={()=>clientActions.toggleRepeatOptions(id)} defaultValue={mode}>
     <option value="once">{t('automationPage.repeatOnce')}</option>
     <option value="while_true">{t('automationPage.repeatWhileTrue')}</option>
     <option value="count">{t('automationPage.repeatCount')}</option>
    </ChoiceField>
   </div>
   <span className="repeat-options gap-3 items-center" id={'repeat-options-'+id}>
    <label className="repeat-count-label items-center gap-1.5">{t('automationPage.repeatTimes')}
     <input type="number" className="field sm num action-repeat-count" data-option="repeat_count" defaultValue={a.repeat_count||1} min="1" max="255" style={{width:60}}/>
    </label>
    <label className="flex items-center gap-1.5">{t('automationPage.interval')}
     <input type="number" className="field sm num action-repeat-interval" data-option="repeat_interval_ms" defaultValue={a.repeat_interval_ms??1000} min="0" max="65535" style={{width:80}}/>ms
    </label>
   </span>
  </div>
  <div className="t-note flex basis-full gap-2 items-center flex-wrap">
   <span className="flex items-center gap-1.5">
    <BooleanField aria-label={t('automationPage.execCondition')} className="switch action-has-condition" onChange={()=>clientActions.toggleActionCondition(id,true)} defaultChecked={!!a.condition}/>
    {t('automationPage.execCondition')}
   </span>
   <span className="action-condition-fields gap-1.5 items-center" id={'action-condition-'+id} style={{display:a.condition?'flex':'none'}}>
    <button type="button" className="field sm sel action-condition-var-btn" onClick={()=>clientActions.openActionConditionVarSelector(id)} title={t('automation.selectVariable')} style={{width:150}}/>
    <input type="hidden" className="action-condition-variable"/>
    <ChoiceField className="field sm action-condition-operator" aria-label={t('automation.conditionLogic')} style={{width:90}}/>
    <TextField type="text" className="field sm action-condition-value" placeholder={t('automationPage.value')} aria-label={t('automationPage.value')} style={{width:90}}/>
   </span>
  </div>
 </details>
}
function StepRow({step:s,index,total,kinds}:{step:Step,index:number,total:number,kinds:Editor['kinds']}){
 return <section className="action-row step-block" data-kind={s.type} data-inline={String(!s.action.template_id)} id={'action-row-'+s.id}>
  <div className="step-head"><span className="step-index">{index+1}</span><strong>{s.label}</strong>
   <GlassButtonGroup size="sm" aria-label={s.label}>
    <GlassButtonGroupItem data-move="-1" disabled={!index} aria-label={label('upStep')} onClick={()=>move(s.id,-1)}>{glyph('arrow-up')}</GlassButtonGroupItem>
    <GlassButtonGroupItem data-move="1" disabled={index===total-1} aria-label={label('downStep')} onClick={()=>move(s.id,1)}>{glyph('arrow-down')}</GlassButtonGroupItem>
    <GlassButtonGroupItem data-remove="" aria-label={t('common.delete')} onClick={()=>remove(s.id)}>{glyph('delete-bin')}</GlassButtonGroupItem>
   </GlassButtonGroup>
  </div>
  {s.legacy?<Legacy step={s} kinds={kinds}/>:<div className="sc-fields">{s.fields.map(f=><Input key={s.serial+'-'+f.key} field={f} locked={s.locked}/>)}</div>}
  <StepOptions step={s}/>
 </section>
}
function Extra({editor}:{editor:Editor}){
 const chosen=iconState.useValue().value
 return <details className="sc-extra"><summary>{label('triggerOptions')}</summary>
  <div className="grp">
   <Row name={t('automation.iconLabel')}>
    <IconTabs kind="rule"/>
    <Control type="button" className="btn icon sm" id="rule-icon-toggle" onClick={clientActions.toggleRuleIconPanel}
     aria-label={t('automation.iconLabel')} title={t('automation.iconLabel')}><svg className="i" aria-hidden="true"><use href={'#'+chosen}/></svg></Control>
   </Row>
   <div className="row" id="rule-icon-panel" hidden style={{display:'block',padding:'12px 0'}}>
    <div id="rule-icon-emoji-picker" className="icon-picker grid grid-cols-6 gap-1.5 items-center">
     <TextField type="text" id="rule-emoji-input" className="field sm col-span-full text-center" placeholder="ri-xxx" maxLength={40} onBlur={clientActions.selectRuleIconFromInput}/>
     {editor.icons.map(({name,label},i)=><button type="button" className={'btn icon sm icon-btn w-full'+(!i?' selected':'')}
      key={name} data-icon={name} title={label} aria-label={label} onClick={()=>clientActions.selectRuleIcon(name)}>
       <svg className="i"><use href={'#'+name}/></svg>
     </button>)}
    </div>
    <div id="rule-icon-image-picker" className="icon-image-picker hidden flex gap-2 items-center">
     <div id="rule-icon-preview" className="icon-image-preview t-note flex items-center justify-center overflow-hidden rounded-lg bg-[var(--fill)]" style={{width:34,height:34}}><IconPreview id="rule-icon-preview"/></div>
     <TextField type="text" id="rule-icon-path" className="field flex-1" readOnly placeholder={t('automation.selectImagePlaceholder')} aria-label={t('automation.selectImagePlaceholder')}/>
     <GlassButton size="sm" data-action="browse-icon" onClick={event=>clientActions.browseRuleIconImage(event.currentTarget)}>{glyph('folder')}{t('common.browse')}</GlassButton>
     <GlassButton size="sm" onClick={clientActions.clearRuleIconImage} aria-label={t('common.clear')} title={t('common.clear')}>{glyph('close')}</GlassButton>
    </div>
   </div>
  </div>
  <input type="hidden" id="rule-icon"/>
  <input type="hidden" id="rule-icon-type"/>
  <div className="grp">
   {['cooldown','boot-delay'].map((key,i)=>{
    const name=t(i?'automation.bootDelay':'automation.cooldownShort')
    return <Row name={name} key={key}>
     <input className="field num" id={'rule-'+key} type="number" required defaultValue="0" min="0" max="4294967295" aria-label={name} style={{width:100}}/>
     <span className="t-note">{i?t('common.secondsShort'):'ms'}</span>
    </Row>
   })}
   <RuleSwitch id="rule-enabled" name={t('automation.enableImmediately')}/>
   <RuleSwitch id="rule-allow-manual" name={t('automation.ruleAllowManualTrigger')} track/>
  </div>
 </details>
}
export function RuleEditor(){
 const {editor,steps,conditions,serial}=draft.useValue()
 if(!editor)return null
 const close=()=>clientActions.closeModal('add-rule-modal')
 return createPortal(<SheetLayer cancel=".xbtn" id="add-rule-modal" aria-labelledby="rule-title">
  <div className="sheet m-float" style={{width:920}}>
   <div className="sh"><span id="rule-title" className="st">{editor.edit?t('automation.editRule'):label('newRule')}</span>
    <GlassButton className="xbtn w-8 !px-0" size="sm" aria-label={t('common.close')} onClick={close}>{glyph('close')}</GlassButton>
   </div>
   <div className="sb"><EditorNotice id={'add-rule-modal'}/> <div className="sc-editor sc-rule">
    <section>
     <div className="gt">{label('trigger')}</div>
     <input type="hidden" id="rule-id" defaultValue={editor.id}/>
     <div className="grp">
      <Row name={t('automation.ruleName')+' *'}><TextField className="field" id="rule-name" style={{width:190}} placeholder={t('automation.ruleNamePlaceholder')} aria-label={t('automation.ruleName')}/></Row>
      <RuleSwitch id="rule-manual-only" name={t('automation.manualOnly')} manual/>
      <RuleSwitch id="rule-show-dashboard" name={t('automation.ruleShowPanel')} track/>
     </div>
     <div className="sec-h wrap">
      <span className="t-label">{t('automation.triggerConditions')}</span>
      <ChoiceField id="rule-logic" className="field sm" aria-label={t('automation.conditionLogic')}><option value="and">AND</option><option value="or">OR</option></ChoiceField>
      <GlassButton size="sm" id="add-condition-btn" onClick={()=>clientActions.addConditionRow()}>{glyph('add')}{t('common.add')}</GlassButton>
     </div>
     <p id="rule-preserved-conditions" className="t-note mx-1 my-1.5" hidden/>
     <div className="grp" id="conditions-container">
      {conditions.length?conditions.map(id=><Condition key={id} id={id}/>):<div className="row empty-hint"><span className="t-note">{t('automation.addConditionHint')}</span></div>}
     </div>
     <Extra editor={editor}/>
     {editor.edit&&<details className="sc-id"><summary>{label('identifier')}</summary><code>{editor.id}</code>
      <GlassButton size="sm" onClick={e=>clientActions.copyTechnicalId(e.currentTarget)}>{glyph('file-copy')}{label('copyId')}</GlassButton>
     </details>}
    </section>
    <section>
     <div className="gt">{label('sequence')}</div>
     <div id="actions-container">{steps.map((s,i)=><StepRow key={s.id} step={s} index={i} total={steps.length} kinds={editor.kinds}/>)}</div>
     <Palette kinds={editor.kinds}/>
    </section>
   </div></div>
   <div className="sf"><GlassButton size="lg" onClick={close}>{t('common.cancel')}</GlassButton>
    <GlassButton size="lg" material="tinted" className="primary" onClick={()=>clientActions.submitAddRule(editor.edit?editor.id:undefined)}>{label('saveRule')}</GlassButton>
   </div>
  </div>
 </SheetLayer>,document.body,String(serial))
}
