import './settings.css'
import {HomeDialog,HomeTitle,HomeBody,HomeFooter,HomeClose,HomeAction,HomeNumber} from '../HomeDialog'
import {ChoiceField} from '../ChoiceField'
import {type ReactNode} from 'react'
import {createPortal} from 'react-dom'
import {GlassButton} from '@/components/liquid-glass'
import {model} from '../model'

type Point={temp:number,duty:number}
type Binding={name:string,weight:number,weightRaw?:string}
type FanVariable={name:string,value?:number}
type Display={statusClass:string,statusText:string,tempText:string,tempColor?:string}
type Preview={title:string,origin:string,rows:[string,string,string][]}
type Limit='min_duty'|'max_duty'|'hysteresis'|'min_interval'
type Controls={
 close:()=>void,apply:()=>void,addPoint:()=>void,removePoint:(i:number)=>void,
 changePoint:(i:number,key:keyof Point,value:string)=>void,
 help:()=>void,addBinding:()=>void,removeBinding:(i:number)=>void,
 name:(i:number,name:string)=>void,weight:(i:number,value:string)=>void,
 changeLimit:(key:Limit,input:HTMLInputElement)=>void,test:()=>void,clear:()=>void,
 importFile:()=>void,exportFile:()=>void,cancelImport:()=>void,applyImport:()=>void
}
type Form={
 kind:'settings'|'curve',limits:Record<Limit,number>,reading:Display,test:number|'',actions:Controls
}
type State={
 form?:Form,preview?:Preview,returnToImport?:boolean,bindings:Binding[],variables:FanVariable[],points:Point[],
 writing:boolean,loadingLimits:boolean,loadingBindings:boolean,exportable:boolean,
 bindingKey:number,pointKey:number
}
const panel=model<State>({bindings:[],variables:[],points:[],writing:false,loadingLimits:true,loadingBindings:true,exportable:false,bindingKey:0,pointKey:0})
export function fanEditor(patch:Partial<State>|null){
 if(patch?.points)patch.pointKey=panel.read().pointKey+1
 if(patch?.bindings)patch.bindingKey=panel.read().bindingKey+1
 panel.update(patch)
}
type Help={topic:'temp'|'tti'|'smart',close:()=>void}
const help=model<{view?:Help}>({})
export const fanHelp=help.update
const fan=(key:string)=>t('fanPage.'+key)
const icon=(name:string)=><svg className="i" aria-hidden="true"><use href={'#ri-'+name+'-line'}/></svg>
function Sheet({title,children,footer,extra='',hidden=false,titleId,save}:{
 title:string,children:ReactNode,footer:ReactNode,extra?:string,hidden?:boolean,titleId?:string,save?:()=>void
}){
 return <div className={'sheet '+extra} hidden={hidden}>
  {!hidden&&<div className="sh"><HomeTitle id={titleId}>{title}</HomeTitle></div>}
  <HomeBody id="fan-editor-form" save={save}>{children}</HomeBody><HomeFooter className="sf">{footer}</HomeFooter>
 </div>
}
export function FanHelp(){
 const {view}=help.useValue()
 if(!view)return null
 const temp=view.topic==='temp',base=temp?'tempSource':view.topic
 const titleId='fan-'+(temp?'temp':'auto')+'-help-title'
 return createPortal(<HomeDialog id={temp?'fan-temp-help-modal':'fan-auto-help-modal'} title={fan(base+'HelpTitle')} titleId={titleId} size="standard" initialFocus=".sf button" onDismiss={view.close}>
  <Sheet titleId={titleId} title={fan(base+'HelpTitle')}
    footer={<HomeClose variant="solid" id={temp?'fan-temp-help-ok':undefined}>{fan('autoHelpGotIt')}</HomeClose>}>
   <div className="fan-help-body">
    {view.topic==='tti'&&<div className="t-body font-medium">{fan('ttiTitle')}</div>}
    <p className="fan-help-copy">{fan(base+'HelpBody')}</p>
    {temp&&<div className="fan-help-example">{fan('tempSourceHelpExample')}</div>}
    <p className="fan-help-foot">{fan(temp?'tempSourceHelpFoot':'modeHelpFootnote')}</p>
   </div>
  </Sheet>
 </HomeDialog>,document.body)
}
function Bindings({a,state:s}:{a:Controls,state:State}){
 const disabled=s.writing||s.loadingBindings
 const groups=[s.variables.filter(v=>/temp|tj|cpu|gpu/i.test(v.name)),s.variables.filter(v=>!/temp|tj|cpu|gpu/i.test(v.name))]
 return <div className="grp"><div className="rows" id="temp-var-bindings-container" key={s.bindingKey}>
  {!s.bindings.length&&<div className="row fan-bind-empty"><span className="t-note">{fan('unbound')}</span></div>}
  {s.bindings.map(({name,weight,weightRaw},i)=><div className="row fan-bind-row" key={i}>
   <ChoiceField className="field sm fan-bind-select" disabled={disabled} defaultValue={name} aria-label={t('dataWidget.tempVariables')} onChange={e=>a.name(i,e.target.value)}>
    <option value="">{fan('selectVariable')}</option>
    {groups.map((vars,k)=>!!vars.length&&<optgroup key={k} label={t(k?'dataWidget.otherNumericVariables':'dataWidget.tempVariables')}>
     {vars.map(v=><option key={v.name} value={v.name}>{v.name}{typeof v.value==='number'?' ('+v.value.toFixed(1)+' °C)':''}</option>)}
    </optgroup>)}
    {name&&!s.variables.some(v=>v.name===name)&&<option value={name}>{name} ({t('common.current')})</option>}
   </ChoiceField>
   <span className={'fan-weight-wrap'+(s.bindings.length>1?'':' is-single')}><span className="fan-weight-lbl">{fan('weight')}</span>
    <HomeNumber size="lg" width={84} disabled={disabled} defaultValue={weightRaw??weight??''} min="0" max="1" step="0.05" title={fan('weight')} aria-label={fan('weight')}
     onInput={e=>a.weight(i,e.currentTarget.value)} onBlur={e=>a.weight(i,e.currentTarget.value)}/>
   </span>
   <GlassButton data-remove-binding="" size="lg" className="dg !px-2" disabled={disabled} onClick={()=>a.removeBinding(i)} aria-label={t('common.delete')} title={t('common.delete')}>{icon('delete-bin')}</GlassButton>
  </div>)}
 </div></div>
}
const limits=[
 ['min_duty','min-duty','minSpeed',0,100,1,'%'],['max_duty','max-duty','maxSpeed',0,100,1,'%'],
 ['hysteresis','hysteresis','tempDiff',0,20,0.5,'°C'],['min_interval','interval','minIntervalShort',100,60000,100,'ms']
] as const
function Settings({form:f,state:s}:{form:Form,state:State}){
 const a=f.actions,r=f.reading,hasReading=/\d|\?/.test(r.tempText||''),active=f.test!==''
 return <>
  <div data-fan-binding-controls="">
   <div className="fan-sec-head">
    <span className="fan-sec-title"><span className="gt-inline">{fan('tempSourceLabel')}</span>
     <button type="button" className="fan-info-btn" id="temp-source-help-btn" onClick={()=>a.help()} aria-label={fan('tempSourceHelpLabel')} title={fan('tempSourceHelpLabel')}>{icon('question')}</button>
    </span>
    <span className="fan-temp-readout"><span id="variable-bind-status" className={r.statusClass+(hasReading?' is-dot-only':'')}>{hasReading?'':r.statusText}</span>
     <span id="fan-curve-temp-current" className="fan-temp-val" style={{color:r.tempColor,display:hasReading?undefined:'none'}}>{hasReading?r.tempText:''}</span></span>
   </div>
   <Bindings a={a} state={s}/>
   <div className="fan-bind-foot">
    <GlassButton size="md" className="fan-add-var-btn" disabled={s.writing||s.loadingBindings} onClick={()=>a.addBinding()}>{icon('add')}{fan('addVariable')}</GlassButton>
    <span className="fan-bind-alerts"><span id="temp-var-weight-warn" className="t-note warn-t" style={{display:'none'}}/><span id="temp-source-hint" className="t-note" style={{display:'none'}}/></span>
   </div>
  </div>
  <div data-fan-limits-controls="">
   <div className="gt">{fan('speedLimits')}</div>
   <div className="grp fan-limits-grp"><div className="fan-limits-grid">
    {limits.map(([field,id,label,min,max,step,unit])=><div className="fan-limit-cell" key={field}>
     <span className="fan-limit-lbl">{fan(label)}</span>
     <span className="fan-limit-ctl"><HomeNumber width={92} id={'fan-settings-'+id} aria-label={fan(label)}
       min={min} max={max} step={step} defaultValue={f.limits[field]} disabled={s.loadingLimits||s.writing}
       onInput={e=>a.changeLimit(field,e.currentTarget)} onBlur={e=>a.changeLimit(field,e.currentTarget)}/><span className="fan-limit-unit">{unit}</span></span>
    </div>)}
   </div></div>
  </div>
  <details className="grp fan-debug-fold" open={active}>
   <summary className="fan-debug-sum"><span className="fan-debug-title">{fan('tempTestDrawer')}</span>
    <span id="fan-test-active-chip" className="state warn fan-debug-chip" style={{display:active?undefined:'none'}}>{active?t('fanPage.tempTestActive',{temp:Number(f.test).toFixed(1)}):''}</span>
   </summary>
   <div className="fan-debug-body"><div className="row"><div className="rl">{t('fan.testTemp')}</div><div className="rc">
    <span className="fan-temp-wrap"><HomeNumber width={86} id="fan-test-temp" placeholder="--" min="0" max="100" step="1" disabled={s.writing} defaultValue={f.test} aria-label={t('fan.testTemp')}/><span className="t-unit">°C</span></span>
    <div className="home-tools" role="group" aria-label={t('fan.testTemp')}>
     <GlassButton disabled={s.writing} onClick={()=>a.test()}>{icon('pulse')}{t('common.test')}</GlassButton>
     <GlassButton disabled={s.writing} onClick={()=>a.clear()}>{icon('close-circle')}{t('fan.clearTest')}</GlassButton>
    </div>
   </div></div><div className="t-note fan-debug-note">{fan('tempTestTransientNote')}</div></div>
  </details>
 </>
}
function Curve({state:s,a}:{state:State,a:Controls}){
 const disabled=s.writing||s.loadingLimits
 return <div data-fan-curve-controls="">
  <div className="sec-h" style={{margin:'4px 4px 6px'}}><span className="t-label">{fan('curveNodes')}</span>
   <span className="acts"><GlassButton size="md" disabled={disabled} onClick={()=>a.addPoint()}>{icon('add')}{fan('addNode')}</GlassButton></span></div>
  <div className="grp" id="fan-curve-points" key={s.pointKey}>
   {s.points.map((point,i)=><div className="row" key={i}><div className="rl">{t('fanPage.nodeN',{n:i+1})}</div><div className="rc">
    {(['temp','duty'] as const).map(field=><span key={field} className="contents">
      <HomeNumber width={84} aria-label={fan(field==='temp'?'tempPlaceholder':'speedPlaceholder')} disabled={disabled} defaultValue={point[field]} min={field==='temp'?-20:0} max={field==='temp'?120:100}
       step="1" onInput={e=>a.changePoint(i,field,e.currentTarget.value)} placeholder={fan(field==='temp'?'tempPlaceholder':'speedPlaceholder')}/>
      <span className={field==='temp'?'t-note':'t-unit'}>{field==='temp'?'°C →':'%'}</span></span>)}
    <GlassButton size="md" disabled={disabled||s.points.length<=2} className="dg !px-2" title={fan('deleteNode')} aria-label={fan('deleteNode')} onClick={()=>a.removePoint(i)}>{icon('delete-bin')}</GlassButton>
   </div></div>)}
  </div>
  <div className="t-note" style={{margin:'6px 4px 0'}}>{fan('curveHint')}</div>
  <div className="gt">{fan('curvePreview')}</div>
  <div className="cvbox"><canvas id="fan-curve-canvas" width={1240} height={160}/></div>
 </div>
}
export function FanEditor(){
 const s=panel.useValue()
 const {form:f,preview:v}=s
 if(!f)return null
 const a=f.actions,settings=f.kind==='settings',title=fan(settings?'settingsTitle':'curveEditorTitleSingle')
 const primary=<>
   {settings&&<div className="home-tools fan-config-actions" role="group" aria-label={title}>
    <GlassButton id="fan-import-btn" disabled={s.writing||s.loadingLimits} onClick={()=>a.importFile()}>{icon('upload')}{t('fan.importConfig')}</GlassButton>
    <GlassButton id="fan-export-btn" disabled={s.writing||!s.exportable} onClick={()=>a.exportFile()}>{icon('download')}{t('fan.exportConfig')}</GlassButton>
   </div>}
  <HomeClose data-fan-cancel="">{fan('cancel')}</HomeClose>
  <HomeClose type="submit" form="fan-editor-form" variant="solid" className="primary" disabled={s.writing||s.loadingLimits}
   id={settings?'fan-settings-save-btn':'fan-curve-save-btn'}>{fan(settings?'saveSettings':'applyCurve')}</HomeClose>
 </>
 return createPortal(<HomeDialog id={settings?'fan-settings-modal':'fan-curve-modal'} title={v?.title||title}
   size={settings?'form':'data'} initialFocus={s.returnToImport?'#fan-import-btn':'[data-fan-cancel]'} onDismiss={a.close} onBack={v?a.cancelImport:undefined} locked={s.writing}>
  <Sheet title={title} save={()=>a.apply()} hidden={!!v} extra={settings?'fan-settings-sheet':''} footer={primary}>
   <div id="fan-curve-load-status" className="t-note modal-load-status" aria-live="polite"/>
   {settings?<Settings state={s} form={f}/>:<Curve state={s} a={a}/>}
  </Sheet>
  {v&&<Sheet title={v.title} extra="fan-import-preview" footer={<>
    <HomeClose disabled={s.writing}>{fan('cancel')}</HomeClose>
    <HomeAction variant="solid" className="primary" id="fan-import-apply" disabled={s.writing} onClick={()=>a.applyImport()}>{fan('applyImport')}</HomeAction>
   </>}>
   <p className="t-body">{v.origin} {fan('importMode')}</p>
   <div className="grp"><table className="fan-import-table">
    <thead><tr><th>{fan('importItem')}</th><th>{fan('importCurrent')}</th><th>{fan('importFile')}</th></tr></thead>
    <tbody>{v.rows.map(([label,before,after],i)=><tr key={i}><th scope="row">{label}</th><td>{before}</td><td>{after}</td></tr>)}</tbody>
   </table></div>
  </Sheet>}
 </HomeDialog>,document.body)
}
