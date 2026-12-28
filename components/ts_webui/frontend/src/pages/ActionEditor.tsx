import {SheetLayer} from '../SheetLayer'
import {EditorNotice} from '../FormFeedback'
import {TextField} from '../TextField'
import {ChoiceField} from '../ChoiceField'
import {useState,type ReactNode} from 'react'
import {GlassButton} from '@/components/liquid-glass'
import type {templateActions} from '../device/automation/templates'
import {model} from '../model'
import {Row,Toggle,filters} from './LightEditor'
import {HueSaturation,LightRange} from './Lights'

type Actions=typeof templateActions
type Failure={message:string,details?:string}
type Choice={value:string,label:string}
type Device={name:string,count?:number,effects?:string[]}
type Command={id:string,name?:string,host_id?:string,command?:string,var_name?:string,varName?:string}
type Led={device:string,ctrl_type:string,effect?:string,brightness?:number,index?:number,color?:string,speed?:number,
 text?:string,font?:string,align?:string,scroll?:string,x?:number,y?:number,auto_pos?:boolean,loop?:boolean,image_path?:string,
 center?:boolean,qr_text?:string,qr_ecc?:string,qr_color_set?:boolean,filter?:string,filter_params?:Record<string,number>}
type Template={id:string,name?:string,type:string,description?:string,delay_ms?:number,async?:boolean,enabled?:boolean,
 cli?:{command:string,var_name?:string,timeout_ms?:number},led?:Led,ssh_ref?:{cmd_id:string},log?:{level:number,message:string},
 set_var?:{variable:string,value:string},webhook?:{url:string,method:string,body_template:string}}
type Param={key:string,label:string,min:number,max:number,value:number,unit:string,useDefault:boolean}
type Draft={serial:number,actions:Actions,template?:Template,type:string,devices:Device[],commands:Command[],preview?:Command,
 device:string,mode:string,fonts?:Choice[],filter:string,params:Param[],edits:Map<string,Map<string,number>>}
const draft=model<Partial<Draft>>({})
let serial=0
export const actionFields=draft.update
export const actionDraft=draft.read
export function startAction(template:Template|undefined,actions:Actions){
 actionFields(null)
 actionFields({template,actions,serial:++serial,type:template?.type||'cli',devices:[],commands:[],device:template?.led?.device||'',
  mode:'',filter:'',params:[],edits:new Map()})
}
const failure=model<{error?:Failure}>({})
export function actionListFailure(error:Failure|null){failure.update(error?{error}:null)}
export function ActionFailure(){
 const {error}=failure.useValue()
 return error?<div id="actions-list" className="empty"><p className="t-note" style={{color:'var(--bad)'}} title={error.details}>{error.message}</p></div>:null
}
const pictures=model<{owner?:{title:string,onSelect:(path:string)=>void,close:()=>void},files?:{name:string,size:string}[],failure?:Failure}>({})
export const actionImages=pictures.update
export function imageOwner(){return pictures.read().owner}
function ImageList(){
 const {owner,files,failure}=pictures.useValue()
 if(!owner)return null
 return <SheetLayer cancel=".sf button" className="modal show" id="image-select-modal" aria-label={owner.title}
  onClick={e=>{if(e.target===e.currentTarget)owner.close()}}>
  <div className="sheet m-float" style={{width:560}}>
   <div className="sh"><span className="st">{owner.title}</span></div>
   <div className="sb"><div className="card !p-0">
    {!files?<div className="p-3" id="image-select-loading">{failure?<span className="form-error" title={failure.details}>{failure.message}</span>:t('common.loading')}</div>:
     !files.length?<div className="p-3" id="image-select-empty">{t('automationPage.noImageFiles')} · {t('automationPage.supportedFormats')}</div>:
     <div id="image-select-list" className="max-h-[400px] overflow-y-auto">{files.map(f=>{
      const path='/sdcard/images/'+f.name
      return <button className="image-select-item flex items-center gap-2 p-3 w-full text-left" key={path} data-path={path}
       onClick={()=>{owner.onSelect(path);owner.close()}}>{icon(/\.gif$/i.test(f.name)?'movie':'image')}<span className="flex-1 break-all">{f.name}</span><span>{f.size}</span></button>
     })}</div>}
   </div></div>
   <div className="sf"><GlassButton autoFocus onClick={owner.close}>{t('common.cancel')}</GlassButton></div>
  </div>
 </SheetLayer>
}
const icon=(name:string)=><svg className="i" aria-hidden="true"><use href={'#ri-'+name+'-line'}/></svg>
const types={cli:'Cli',ssh_cmd_ref:'Ssh',led:'Led',log:'Log',set_var:'SetVar',webhook:'Webhook'}
const typeLabel=(name:string)=>t('automation.actionType'+types[name as keyof typeof types])
const ap=(key:string)=>t('automationPage.'+key)
const led=(key:string)=>t('ledPage.'+key)
const presets=[
 ['device --power on --target agx --agx','automationPage.quickAgxOn','shut-down'],
 ['device --reset --target agx --agx','automationPage.quickAgxRestart','restart'],
 ['fan --set --id 0 --speed 80','automation.fan','tornado'],
 ['led --effect --device board --name fire','automationPage.quickLedEffect','lightbulb']
]
function Field({name,id,value,ph,note,min,max,number=false,mono=false,disabled,readOnly,children}:{
 name:string,id:string,value?:string|number,ph?:string,note?:string,min?:number,max?:number,number?:boolean,mono?:boolean,disabled?:boolean,readOnly?:boolean,children?:ReactNode}){
 return <Row name={name} note={note}>{number?<input id={'action-'+id} className="field num w-20" aria-label={name} type="number"
  min={min} max={max} defaultValue={value??''} placeholder={ph} disabled={disabled} readOnly={readOnly}/>:
  <TextField id={'action-'+id} className={mono?'mono':''} aria-label={name} defaultValue={String(value??'')} placeholder={ph} disabled={disabled} readOnly={readOnly}/>}{children}</Row>
}
function Fields(s:Draft){
 const {actions:a,type,template:v,commands,preview:p}=s
 switch(type){
 case 'cli':return <>
  <div className="gt">{t('automation.cliConfig')}</div>
  <div className="grp"><Field name={ap('commandLine')} id="cli-command" value={v?.cli?.command} ph={t('automation.cliPlaceholder')} note={ap('actionCliHintShort')} mono/></div>
  <div className="flex gap-1.5 flex-wrap mt-2.5">{presets.map(([cmd,key,glyph])=><GlassButton key={cmd} size="sm" onClick={()=>a.setCliPreset(cmd)}>{icon(glyph)}{t(key)}</GlassButton>)}</div>
  <div className="gt">{t('automation.advancedOptions')}</div>
  <div className="grp">
   <Field name={t('automation.resultVariable')} id="cli-var" mono value={v?.cli?.var_name} ph={t('automation.resultVarPlaceholder')} note={t('automation.resultVariableHint')}/>
   <Field name={t('automation.timeout')} id="cli-timeout" number value={v?.cli?.timeout_ms??5000}/>
  </div>
 </>
 case 'ssh_cmd_ref':return <>
  <div className="gt">{t('automation.sshCmdConfig')}</div>
  <div className="grp"><Row name={t('common.command')} note={t('automation.sshCmdHint')}>
   <ChoiceField className="field" key={commands.length} id="action-ssh-cmd-id" aria-label={t('common.command')} defaultValue={v?.ssh_ref?.cmd_id||''} onChange={()=>a.updateSshCmdRefPreview()}>
    <option value="">{t('automation.selectCommand')}</option>
    {commands.map(c=><option value={c.id} key={c.id} data-host={c.host_id||''} data-command={c.command||''} data-var-name={c.var_name||''}>{c.name||c.id} ({c.host_id||'localhost'})</option>)}
   </ChoiceField>
  </Row></div>
  <div id="ssh-cmd-preview" className="gw" style={{display:p?'block':'none'}}>
   <div className="gt">{ap('commandDetails')}</div>
   <div className="grp">
    <Row name={t('securityPage.host')}><span className="t-label" id="preview-host">{p?.host_id||'-'}</span></Row>
    <Row name={t('common.command')}><span className="mono t-label" id="preview-cmd">{p?.command||'-'}</span></Row>
    <Row name={t('common.variable')}><span className="mono t-label" id="preview-var">{p?.varName||p?.var_name||t('ui.configNotSet')}</span></Row>
   </div>
  </div>
 </>
 case 'led':return <LedFields {...s}/>
 case 'log':return <>
  <div className="gt">{ap('logConfig')}</div><div className="grp">
   <Row name={ap('logLevel')}><ChoiceField className="field" id="action-log-level" aria-label={ap('logLevel')} defaultValue={v?.log?.level??3}>
    {['INFO','WARN','ERROR','DEBUG'].map((level,i)=><option key={level} value={[3,2,1,4][i]}>{level}</option>)}</ChoiceField></Row>
   <Field name={ap('logMessage')} id="log-message" value={v?.log?.message} ph={ap('actionLogMsgPlaceholder')} note={ap('logMsgHintShort')}/>
  </div></>
 case 'set_var':return <>
  <div className="gt">{ap('varConfig')}</div><div className="grp">
   <Field name={ap('varNameLabel')} id="var-name" value={v?.set_var?.variable} mono ph={t('promptRepair.variableExample')}/>
   <Field name={ap('value')} id="var-value" value={v?.set_var?.value} mono ph={t('promptRepair.valueExample')} note={ap('varValuePlaceholder')}/>
  </div></>
 case 'webhook':return <>
  <div className="gt">{t('promptRepair.webhookConfig')}</div><div className="grp">
   <Field name="URL" id="webhook-url" value={v?.webhook?.url} mono ph="https://…"/>
   <Row name={ap('method')}><ChoiceField id="action-webhook-method" aria-label={ap('method')} className="field" defaultValue={v?.webhook?.method||'POST'}>{['POST','GET','PUT'].map(m=><option key={m}>{m}</option>)}</ChoiceField></Row>
  </div><div className="gt">{ap('requestBody')}</div>
  <textarea className="field mono w-full h-[72px]" id="action-webhook-body" defaultValue={v?.webhook?.body_template} placeholder={ap('requestBodyHint')} aria-label={ap('requestBodyHint')}/>
 </>
 default:return <div className="gt">{t('automation.pleaseSelectActionType')}</div>
 }
}
function LedFields(s:Draft){
 const {actions:a,devices,device,mode,template}=s
 const modes:Record<string,string>={fill:ap('ctrlFill'),effect:t('automation.programEffect'),text:ap('textDisplay'),image:t('automation.displayImage'),qrcode:t('automation.displayQrCode'),filter:ap('filterDisplay'),filter_stop:ap('filterStop'),text_stop:ap('textStop'),brightness:ap('brightnessOnly'),off:ap('turnOffDevice')}
 const choices=(matrix:boolean)=>{
  const id=matrix?'action-led-matrix-type':'action-led-type'
  return <div id={id+'-group'} className="row" style={{display:device&&(device==='matrix')===matrix?undefined:'none'}}>
   <div className="rl">{ap('controlType')}<small>{ap('ctrlTypeHint')}</small></div>
   <div className="rc"><ChoiceField id={id} className="field" aria-label={ap('controlType')} defaultValue={template?.led?.ctrl_type||'fill'} onChange={()=>a.updateActionLedTypeFields()}>
    {(matrix?Object.keys(modes):['fill','effect','brightness','off']).map(m=><option key={m} value={m}>{!matrix&&m==='off'?ap('turnOff'):modes[m]}</option>)}
   </ChoiceField></div>
  </div>
 }
 return <>
  <div className="gt">{t('automation.ledConfig')}</div>
  <div className="grp">
   <Row name={t('common.device')} note={t('automation.selectLedDeviceHint')}>
    <ChoiceField id="action-led-device" className="field" aria-label={t('common.device')} value={device} onChange={()=>a.updateActionLedOptions()}>
     <option value="">{t('sshPage.selectDevice')}</option>
     {devices.map(d=><option key={d.name} value={d.name} data-effects={JSON.stringify(d.effects||[])}>{d.name} ({d.count||0} LEDs)</option>)}
    </ChoiceField>
   </Row>
   {choices(false)}{choices(true)}
   <div id="action-led-params" className="rows led-hs-group"><Parameters key={device+mode} {...s}/></div>
  </div>
 </>
}
function Parameter({name,id,initial,min,max,unit='',useDefault,edit}:{name:string,id:string,initial:number,min:number,max:number,unit?:string,useDefault?:boolean,edit?:(n:number)=>void}){
 const [userValue,set]=useState<number>()
 return <Row name={name}>
  <div className="flex-1 min-w-0" onInputCapture={event=>{
   // A user can explicitly choose zero when an omitted parameter also displays zero.
   const control=event.target
   if(control instanceof HTMLInputElement&&control.id===id){set(control.valueAsNumber);edit?.(control.valueAsNumber)}
  }}>
   <LightRange id={id} label={name} min={min} max={max} value={userValue??initial} onInput={n=>{set(n);edit?.(n)}}/>
  </div>
  <span className="t-value num" id={id+'-val'}>{useDefault&&userValue===undefined?t('inputRepair.defaultParam'):(userValue??initial)+unit}</span>
 </Row>
}
function Parameters({actions:a,template,mode,device,devices,filter,params,edits,fonts}:Draft){
 const v=template?.led?.ctrl_type===mode?template.led:undefined
 const [color,setColor]=useState(v?.color||'#ff0000')
 const effects=devices.find(d=>d.name===device)?.effects||[]
 const brightness=<Parameter name={led('ccBrightness')} id="action-led-brightness" min={0} max={255} initial={v?.brightness??128}/>
 const variable=(id:string)=><GlassButton size="sm" title={ap('insertVariableTitle')} aria-label={ap('insertVariableTitle')} onClick={()=>a.showVariableSelectModal(id)}>{icon('braces')}</GlassButton>
 const swatch=(value:string,id='action-led-color',name=t('led.color'))=><Row name={name}><input type="color" className="swi" aria-label={name} id={id} defaultValue={value}/></Row>
 const choice=(name:string,id:string,value:string|undefined,children:ReactNode)=><Row name={name}><ChoiceField className="field" id={'action-led-'+id} aria-label={name} defaultValue={value}>{children}</ChoiceField></Row>
 switch(mode){
 case 'fill':return <>
  <input type="hidden" id="action-led-color" value={color}/>
  <HueSaturation form prefix="action-led" value={a.hexToHs(color)} hex={a.hsvToHex} commit={({h,s})=>setColor(a.hsvToHex(h,s))}/>
  {brightness}<Field name={ap('indexPlaceholder')} id="led-index" number min={0} max={255} value={v?.index??255} ph={ap('ledIndexPlaceholder')}/>
 </>
 case 'effect':return <>
  {choice(led('effects'),'effect',v?.effect,effects.length?effects.map(e=><option key={e}>{e}</option>):<option value="">{led('noEffects')}</option>)}
  <Parameter name={led('speed')} id="action-led-speed" min={1} max={100} initial={v?.speed??50}/>
  {swatch(color,'action-led-color',t('dataWidget.color'))}
 </>
 case 'brightness':return brightness
 case 'off':case 'filter_stop':case 'text_stop':return <Row name={t('common.params')}><span className="t-note">{ap(mode==='off'?'ledOffHint':mode==='text_stop'?'textStopHint':'filterStopHint')}</span></Row>
 case 'text':return <>
  <Field name={ap('textContentLabel')} id="led-text" value={v?.text} ph={ap('textPlaceholder')}>{variable('action-led-text')}</Field>
  {choice(led('font'),'font',v?.font||'',<>
   <option value="">{led('defaultFont')}</option>
   {(fonts??(v?.font?[{value:v.font,label:v.font}]:[])).map(f=><option key={f.value} value={f.value}>{f.label}</option>)}
  </>)}
  {swatch(v?.color||'#00ff00')}
  {choice(led('alignment'),'align',v?.align||'center',['left','center','right'].map((name,i)=><option key={name} value={name}>{led('align'+['Left','Center','Right'][i])}</option>))}
  {choice(ap('scroll'),'scroll',v?.scroll||'left',['none','left','right','up','down'].map((name,i)=><option key={name} value={name}>{['','← ','→ ','↑ ','↓ '][i]}{ap('scroll'+['None','Left','Right','Up','Down'][i])}</option>))}
  <Field name="X" id="led-x" number min={0} max={255} value={v?.x??0}/>
  <Field name="Y" id="led-y" number min={0} max={255} value={v?.y??0}/>
  <Toggle id="action-led-auto-pos" name={ap('autoPos')} initial={v?.auto_pos!==false}/>
  <Field name={led('speed')} id="led-speed" number min={1} max={100} value={v?.speed??50}/>
  <Toggle id="action-led-loop" name={ap('loopScroll')} initial={v?.loop!==false}/>
 </>
 case 'image':return <>
  <Field name={ap('imagePath')} id="led-image-path" mono value={v?.image_path||'/sdcard/images/'} ph={ap('imagePathPlaceholder')}>
   <GlassButton size="sm" aria-label={t('common.browse')} onClick={()=>a.browseActionImages()}>{icon('folder')}</GlassButton></Field>
  <Toggle id="action-led-center" name={ap('centerDisplay')} initial={v?.center!==false}/>
 </>
 case 'qrcode':return <>
  <Field name={ap('qrContentLabel')} id="led-qr-text" value={v?.qr_text} ph={t('promptRepair.qrVariableHint')}>{variable('action-led-qr-text')}</Field>
  {choice(t('led.errorLevel'),'qr-ecc',v?.qr_ecc||'M',['L','M','Q','H'].map((ecc,i)=><option value={ecc} key={ecc}>{ecc} - {[7,15,25,30][i]}%</option>))}
  {swatch(v?.color&&(v.qr_color_set||v.color.toLowerCase()!=='#000000')?v.color:'#ffffff','action-led-qr-fg',t('led.foregroundColor'))}
  <Field name={ap('qrBgImage')} id="led-qr-bg" value={v?.image_path} readOnly ph={t('common.none')}>
   <GlassButton size="sm" data-action="browseActionQrBg" aria-label={t('common.browse')} onClick={()=>a.browseActionQrBg()}>{icon('folder')}</GlassButton>
   <GlassButton size="sm" data-action="clearActionQrBg" aria-label={t('common.clear')} onClick={e=>{const input=e.currentTarget.parentElement?.querySelector('input');if(input)input.value=''}}>{icon('close')}</GlassButton>
  </Field>
 </>
 case 'filter':return <>
  <Row name={ap('filterLabel')}><ChoiceField className="field" aria-label={ap('filterLabel')} id="action-led-filter" defaultValue={v?.filter} onChange={()=>a.updateActionFilterParams()}>
   {filters.map(f=><option key={f} value={f}>{f==='grayscale'?led('filterGrayscale'):ap('filter'+f[0].toUpperCase()+f.slice(1))}</option>)}
  </ChoiceField></Row>
  <div className="rows" id="action-filter-params">
   {v?.filter===filter&&v?.filter_params===undefined&&<p className="t-note">{t('inputRepair.defaultFilter')}</p>}
   {params.length?params.map(p=><Parameter key={filter+p.key} id={'action-filter-'+p.key} name={p.label} initial={p.value} min={p.min} max={p.max} useDefault={p.useDefault} unit={p.unit}
    edit={n=>{if(!edits.has(filter))edits.set(filter,new Map());edits.get(filter)?.set(p.key,n)}}/>):<Row name={t('common.params')}><span className="t-note">{ap('noExtraParams')}</span></Row>}
  </div>
 </>
 default:return null
 }
}
function Form(s:Draft){
 const {type,template:v,actions:a}=s
 return <SheetLayer cancel=".sf button:not(.primary)" className="modal active" id="action-modal" aria-labelledby="action-modal-title" data-edit={v?'1':undefined} data-enabled={String(v?.enabled??true)}>
  <div className="sheet m-float" style={{width:660}}>
   <div className="sh"><span className="st" id="action-modal-title">{t(v?'ui.editActionTemplate':'automation.newActionTemplate')} · {typeLabel(type)}</span></div>
   <div className="sb"><EditorNotice id={'action-modal'}/>
    <div className="gt">{t('automation.actionType')}</div>
    <div className="action-type-grid grid grid-cols-3 gap-2">
     {Object.keys(types).map(key=><label className={'tile p-3 cursor-pointer'+(type===key?' on':'')} data-type={key} key={key}>
      <input type="radio" className="sr-only" name="action-type" value={key} checked={type===key} onChange={()=>a.updateActionTypeFields()}/>{typeLabel(key)}</label>)}
    </div>
    <div id="action-type-fields" className="gw"><Fields key={type} {...s}/></div>
    <div className="gt">{t('automation.basicInfo')}</div>
    <div className="grp">
     <Toggle id="action-enabled" name={t('common.enable')} initial={v?.enabled!==false}/>
     <Field id="id" name={t('automation.actionId')} value={v?.id} disabled={!!v} ph={ap('actionIdPh')} mono note={ap('actionIdHintShort')}/>
     <Field id="name" name={t('automation.sourceLabel')} value={v?.name} ph={t('automation.displayNamePlaceholder')} note={t('automation.leaveEmptyUseId')}/>
     <Field id="description" name={t('common.description')} value={v?.description} ph={t('common.optional')}/>
     <Field id="delay" name={t('automation.executionDelay')} value={v?.delay_ms??0} number min={0}/>
     <Toggle id="action-async" name={t('automation.asyncExecute')} initial={!!v?.async}/>
     <div className="t-note px-3 pb-2">{ap('asyncHintShort')}</div>
    </div>
   </div>
   <div className="sf">
    <GlassButton size="lg" onClick={()=>a.closeModal('action-modal')}>{t('common.cancel')}</GlassButton>
    <GlassButton size="lg" className="primary" material="tinted" data-action={v?'updateAction':'submitAction'} onClick={()=>v?a.updateAction(v.id):a.submitAction()}>{v?t('ui.updateAction'):ap('saveAction')}</GlassButton>
   </div>
  </div>
 </SheetLayer>
}
export function ActionEditor(){
 const state=draft.useValue()
 return <>{state.actions&&<Form key={state.serial} {...state as Draft}/>}<ImageList/></>
}
