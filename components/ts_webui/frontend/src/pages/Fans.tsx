import {useAppearanceRevision,useInk} from '../ThemeControls'
import {clientActions} from '../actions'
import {memo,useLayoutEffect,useRef,useSyncExternalStore} from 'react'
import {flushSync} from 'react-dom'
import {GlassButton,GlassTabs} from '@/components/liquid-glass'
import {GlassInput} from '@/components/liquid-glass/glass-input'
import RangeSlider from '@/components/liquid-glass/controls/RangeSlider'

type Mode='manual'|'smart'|'tti'
type Model={
 id:number,rawMode:string,known:boolean,uiMode:Mode,manualSub:'fixed'|'curve',isStopped:boolean,modeBusy:boolean,
 displayDuty:string|number,target:number|null,sliderDuty:number,disabled:boolean,note:string,editing:boolean,
 test:string,alertStateText:string,alertStateCls:string,plot:React.ReactNode,forecast:boolean,showSmartPred:boolean,
 mappedDuty:number|null,nodesText:string,ttiView:{bar:string,live:boolean,dotCls:string,state:string,showLicenseCta:boolean}
}
declare const fanSpeedDrafts:Map<number,{text?:string,value?:number}>
declare const router:{navigate:(route:string)=>void}
type Snapshot=Model[]|'loading'|'unavailable'
let fans:Snapshot='loading'
const listeners=new Set<()=>void>()
function subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
export function renderFans(next:Snapshot){
  fans=next
  flushSync(()=>listeners.forEach(fn=>fn()))
}
export function fanState(id:number){
 return Array.isArray(fans)?fans.find(fan=>fan.id===id):undefined
}
export function patchFan(id:number,changes:Partial<Model>){
 if(Array.isArray(fans))renderFans(fans.map(fan=>fan.id===id?{...fan,...changes}:fan))
}

function Manual({model:m}:{model:Model}){
 const accent=useInk('--accent')
 const field=useRef<HTMLInputElement>(null)
 const last=useRef<number|undefined>(undefined)
 const scrubbing=useRef(false)
 useLayoutEffect(()=>{
   if(field.current&&!m.editing)field.current.value=m.disabled?'':String(m.sliderDuty)
 },[m])
 function commit(){
  const next=last.current
  last.current=undefined
  if(next!==undefined&&!m.disabled)void clientActions.setFanSpeed(m.id,next)
 }
 const edit=<GlassButton size="sm" className="fan-curve-btn" iconPosition="start" onClick={()=>clientActions.showFanCurveModal(m.id)}
    icon={<svg className="i"><use href="#ri-line-chart-line"/></svg>}>{t('fanPage.curveBtn')}</GlassButton>
 return <div className="fan-mode-pane" data-pane-kind={'manual-'+m.manualSub}>
  {m.manualSub==='curve'?<div className="fan-curve-bar">
    <div className="fan-curve-summary">
      <span className="fan-curve-summary-duty">{m.mappedDuty===null?t('fanPage.subCurve'):<>{t('fanPage.currentMapping')}<b>{m.mappedDuty}%</b></>}</span>
      <span className="fan-curve-nodes-text" title={m.nodesText}>{m.nodesText}</span>
    </div>
    <div className="flex gap-2"><GlassButton size="sm" disabled={m.modeBusy} onClick={()=>clientActions.setFanManualSub(m.id,'fixed')}>{t('fanPage.fixedShort')}</GlassButton>{edit}</div>
  </div>:<>
    <div className="fan-manual-row">
      <div id={'fan-slider-'+m.id} className="fan-slider min-w-0 flex-1" aria-disabled={m.disabled} inert={m.disabled}
        onPointerDownCapture={()=>{scrubbing.current=true}}
        onPointerUp={()=>{scrubbing.current=false;commit()}}
        onPointerCancel={()=>{scrubbing.current=false;last.current=undefined}}
        onKeyUp={commit}>
        <RangeSlider color={accent} value={m.sliderDuty} min={0} max={100} step={1} label={t('fanPage.speedAdjust')} showValue={false}
          onChange={value=>{
           if(m.disabled)return
           last.current=value
           clientActions.updateFanSliderUI(m.id,value)
           if(!scrubbing.current)queueMicrotask(commit)
          }}/>
      </div>
      <GlassInput ref={field} type="number" size="sm" clearable={false} end="%" className="fan-duty-field w-20"
          inputClassName="fan-duty-num text-right tabular-nums" defaultValue={m.disabled?'':String(m.sliderDuty)} min={0} max={100} step={1}
          onInput={e=>fanSpeedDrafts.set(m.id,{text:e.currentTarget.value})}
          onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();clientActions.commitFanNumber(m.id,e.currentTarget)}}}
          onBlur={e=>clientActions.commitFanNumber(m.id,e.currentTarget)}
          aria-label={t('fanPage.speedAdjust')} disabled={m.disabled}/>
      {edit}
    </div>
    <div className="t-note fan-draft">{m.note}</div>
  </>}
 </div>
}
const modes=['manual','smart','tti'] as const
const FanModes=memo(function FanModes({id,mode,busy}:{id:number,mode:Mode,busy:boolean}){
 return <GlassTabs className="fan-modes equal-options" size="md" surface="hybrid"
    aria-label={t('fanPage.fanN',{id})} value={mode}
    onValueChange={value=>{if(!busy)void clientActions.setFanUiMode(id,value)}}
    options={modes.map(value=>({value,label:t(value==='manual'?'fanPage.modeManual':value==='smart'?'fanPage.modeSmart':'fanPage.modeTti')}))}/>
})
function Fan({model:m}:{model:Model}){
 const revision=useAppearanceRevision()
 const root=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>{
  root.current?.querySelectorAll<HTMLElement>('.fan-modes [role=radio]').forEach((item,i)=>{
   item.dataset.mode=modes[i]
   if(m.modeBusy)item.setAttribute('aria-disabled','true')
   else item.removeAttribute('aria-disabled')
  })
 },[revision,m.modeBusy])
 const tti=m.uiMode==='tti'
 const view=m.ttiView
 return <div ref={root} className={'card in fan-card'+(m.isStopped?' is-off':'')} data-fan-id={m.id} data-mode={m.rawMode} data-ui-mode={m.uiMode}>
  <div className={'card-h fan-head'+(m.alertStateText?'':' is-empty')}>
    <span className="t-section">{t('fanPage.fanN',{id:m.id})}</span>
    {m.alertStateText&&<span className="inl"><span className={'state'+m.alertStateCls}>{m.alertStateText}</span></span>}
  </div>
  <div className="fan-readout">
    <div className="bigrow fan-big"><span className="t-big fan-speed-num">{m.displayDuty}</span><span className="t-unit">%</span>
      {m.target!==null&&<span className="fan-target-cue" aria-label={m.target+'%'}>→ {m.target}%</span>}
    </div>
    {(m.plot||m.test)&&<div className="fan-legend">
      {m.test&&<button className="fan-test-pill" onClick={()=>clientActions.clearTestTemp()} title={t('fan.clearTest')}>{t('fanPage.testTempActiveBadge')} {m.test} ×</button>}
      {m.plot&&<span className="fan-legend-item"><i className="fan-legend-line"/>{t('fanPage.tempSourceLabel')}</span>}
      {m.plot&&m.forecast&&<>
        <span className="fan-legend-item" data-tti-forecast=""><i className="fan-legend-line pred"/>{t('fanPage.legendPredShort')}</span>
        <span className="fan-legend-item" data-tti-forecast=""><i className="fan-legend-step"/>{t('fanPage.legendPlannedFan')}</span>
      </>}
      {m.plot&&!m.forecast&&m.showSmartPred&&<span className="fan-legend-item"><i className="fan-legend-line pred"/>{t('fanPage.chartForecast')}</span>}
    </div>}
  </div>
  {m.plot}
  <FanModes key={revision} id={m.id} mode={m.uiMode} busy={m.modeBusy}/>
  {m.uiMode==='manual'?<Manual model={m}/>:<div className="fan-mode-pane" data-pane-kind={tti?'tti-'+view.state:'smart'}>
    <div className="fan-mode-note">
     <div className="fan-mode-note-head">
       {!tti&&<span className="fan-mode-note-title">{t('fanPage.smartTitle')}</span>}
       <button type="button" className={tti?'tti-summary':'fan-info-btn'} aria-haspopup="dialog"
         onClick={()=>clientActions.showFanModeHelpModal(m.uiMode)}
         aria-label={tti?view.bar+' · '+t('fanPage.modeInfoLabel'):t('fanPage.modeInfoLabel')}>
         {tti&&<span className={'fan-mode-note-sub'+(view.live?' is-live':'')}>
           <span className={'tti-dot '+view.dotCls} aria-hidden="true"/>
           <span>{view.bar}</span>
         </span>}
         <svg className="i" aria-hidden="true"><use href="#ri-information-line"/></svg>
       </button>
     </div>
     {!tti&&<div className="fan-mode-note-sub">{t('fanPage.smartDesc')}</div>}
     {tti&&view.showLicenseCta&&<button className="fan-lic-inline" onClick={()=>router.navigate('/security?focus=license')}>{t('fanPage.ttiGoLicenseShort')}</button>}
    </div>
  </div>}
 </div>
}
export function Fans(){
 const state=useSyncExternalStore(subscribe,()=>fans,()=>fans)
 if(state==='loading')return <div className="loading"><span className="spin"/><span>{t('common.loading')}</span></div>
 if(state==='unavailable'||!state.length)return <p className="t-note">{t(state==='unavailable'?'fan.statusUnavailable':'fanPage.noFans')}</p>
 return state.map(model=><Fan key={model.id} model={model}/>)
}
