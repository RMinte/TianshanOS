import {memo,useEffect,useLayoutEffect,useRef,useState,type CSSProperties} from 'react'
import {spectrum} from '../sliderTrack'
import {useInk} from '../ThemeControls'
import './lights.css'
import {model} from '../model'
import {GlassButtonGroupItem} from '@/components/liquid-glass'
import {CardToolbar,Control,RevealAction} from '../Control'
import {InfoTip} from '../InfoTip'
import RangeSlider from '@/components/liquid-glass/controls/RangeSlider'

type Light={name:string,label?:string,description:string,on?:boolean,status:string,matrix:boolean,brightness:number,h:number,s:number}
type Hooks={
 open:(device:string,tab:string)=>void,stop:(device:string)=>void,save:(device:string)=>void,toggle:(device:string)=>void,
 brightness:(device:string,value:number)=>Promise<false|void>,color:(device:string,h:number,s:number)=>Promise<false|void>,
 hex:(h:number,s:number)=>string
}
type State={rows?:Light[],error?:{message:string,details?:string},hooks?:Hooks}
const lights=model<State>({})
export const lightState=lights.update
export function patchLight(name:string,patch:Partial<Light>){
 const rows=lights.read().rows
 if(rows)lights.update({rows:rows.map(row=>row.name===name?{...row,...patch}:row)})
}
const icon=(id:string)=><svg className="i" aria-hidden="true"><use href={'#ri-'+id}/></svg>
// Fade only the track. The kit owns the white thumb and the moving lens.
function useReveal(active:boolean){
 const [level,setLevel]=useState(0)
 const from=useRef(0)
 useEffect(()=>{
  const target=Number(active),start=from.current
  if(start===target)return
  const begin=performance.now(),reduce=matchMedia('(prefers-reduced-motion:reduce)').matches
  let frame=0
  function step(now:number){
   const t=reduce?1:Math.max(0,Math.min(1,(now-begin)/240))
   from.current=target+(start-target)*(1-t)**3
   setLevel(from.current)
   if(t<1)frame=requestAnimationFrame(step)
  }
  frame=requestAnimationFrame(step)
  return ()=>cancelAnimationFrame(frame)
 },[active])
 return level
}
type Kind='hue'|'sat'
type RangeProps={id:string,label:string,value:number,min?:number,max:number,onInput?:(n:number)=>void,onCommit?:(n:number)=>void,
 kind?:Kind,color?:string,end?:string,step?:number,size?:'sm'|'md',active?:boolean,
 hover?:(kind?:Kind)=>void,focus?:(kind?:Kind)=>void}
export function LightRange({id,label,value,min=0,max,step=1,kind,color,end,onInput,onCommit,size='sm',active,hover,focus}:RangeProps){
 const [pressed,press]=useState(false)
 const reveal=useReveal(pressed||!!active)
 const pointer=useRef<number|null>(null)
 const draft=useRef<number|null>(null)
 const origin=useRef(value)
 const host=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>{
  const input=host.current?.querySelector('input')
  if(input){input.id=id;input.title=label}
 },[id,label])
 function commit(){
  const next=draft.current
  draft.current=null
  if(next!==null)onCommit?.(next)
 }
 return <div ref={host} data-dragging={pressed||undefined} className={'light-range min-w-0 flex-1'+(kind?' sl '+kind:'')}
  onPointerEnter={e=>{if(e.pointerType==='mouse')hover?.(kind)}}
  onPointerLeave={()=>hover?.()}
  onFocus={e=>{if(e.target.matches(':focus-visible'))focus?.(kind)}}
  onBlur={()=>focus?.()}
  onPointerDownCapture={e=>{if(e.button===0&&pointer.current===null){pointer.current=e.pointerId;origin.current=value;if(kind)press(true)}}}
  onPointerUp={e=>{if(pointer.current===e.pointerId){pointer.current=null;press(false);commit()}}}
  onPointerCancel={e=>{if(pointer.current===e.pointerId){pointer.current=null;press(false);draft.current=null;onInput?.(origin.current)}}}
  onKeyUp={commit}>
  <RangeSlider size={size} showValue={false} label={label} value={value} min={min} max={max} step={step} color={kind?spectrum(end,reveal):color}
   onChange={n=>{draft.current=n;onInput?.(n);if(pointer.current===null)queueMicrotask(commit)}}/>
 </div>
}
type Color={h:number,s:number}
export function HueSaturation({prefix,value,hex,commit,form=false}:{prefix:string,value:Color,form?:boolean,hex:Hooks['hex'],commit:(v:Color)=>void|Promise<false|void>}){
 const [draft,preview]=useState(value)
 const [hovered,hover]=useState<Kind>()
 const [focused,focus]=useState<Kind>()
 const active=hovered??focused
 const size=form?'sm':'md'
 useLayoutEffect(()=>preview({h:value.h,s:value.s}),[value.h,value.s])
 const change=(name:'h'|'s',n:number,save=false)=>{
  const next={...draft,[name]:n}
  if(save&&next.s>0&&next.s<=3)next.s=0
  preview(next)
  if(save)commit(next)?.then(ok=>{if(ok===false)preview(v=>v===next?value:v)})
 }
 const end=hex(draft.h,100),current=hex(draft.h,draft.s)
 const hue=<LightRange kind="hue" label={t('ledPage.hue')} id={prefix+'-hue'} value={draft.h} max={359} size={size} active={active==='hue'} hover={hover} focus={focus}
   onInput={n=>change('h',n)} onCommit={n=>change('h',n,true)}/>
 const sat=<div className="led-track min-w-0">
   <LightRange kind="sat" label={t('ledPage.saturation')} id={prefix+'-sat'} value={draft.s} max={100} size={size} active={active==='sat'} hover={hover} focus={focus} end={end}
    onInput={n=>change('s',n)} onCommit={n=>change('s',n,true)}/>
   <div className="led-ends"><span>{t('promptRepair.colorWhite')}</span><span>{t('ledPage.colorful')}</span></div>
 </div>
 const row=(isHue:boolean)=>{
  const kind=isHue?'hue':'sat'
  const content=<>
   {isHue?hue:sat}
   <span className="t-value" id={prefix+'-'+kind+'-val'}
     style={{'--preview':current} as CSSProperties}>{isHue?draft.h+'°':draft.s+'%'}</span>
  </>
  const line='led-br'+(isHue?'':' has-ends')
  return form?<div className="row">
    <div className="rl">{t(isHue?'ledPage.hue':'ledPage.saturation')}</div>
    <div className={'rc '+line}>{content}</div>
   </div>:<div className={line}>{icon(isHue?'drop-line':'drop-half-line')}{content}</div>
 }
 return <>{row(true)}{row(false)}</>
}
const Brightness=memo(function Brightness({name,initial,save}:{name:string,initial:number,save:Hooks['brightness']}){
 const accent=useInk('--accent')
 const [brightness,preview]=useState(initial)
 useLayoutEffect(()=>preview(initial),[initial])
 return <div className="led-br">{icon('sun-line')}
  <LightRange size="md" color={accent} id={'brightness-'+name} label={t('led.brightness')} value={brightness} max={255} onInput={preview} onCommit={async n=>{if(await save(name,n)===false)preview(v=>v===n?initial:v)}}/>
  <span className="t-value" id={'brightness-val-'+name}>{brightness}</span>
 </div>
})
const Card=memo(function Card({light:l,hooks:a}:{light:Light,hooks:Hooks}){
 const name=l.name
 const title=t(l.on?'ledPage.clickOff':'ledPage.clickOn')
 const tabs=[
  ['effect','play-line',t('ledPage.moreEffects')],['content','qr-code-line',t('ledPage.contentTitle')],
  ['text','text',t('ledPage.textTitle')],['filter','color-filter-line',t('ledPage.filterEffect')]
 ]
 return <div className={'w-tile led-device-card'+(l.on?' is-on':'')} data-device={name}>
  <div className="led-h">
   <div className="led-summary">
    <div className="led-name">
     <span className="t-section">{l.label||name.charAt(0).toUpperCase()+name.slice(1)}</span>
     <InfoTip label={l.description}>{l.description}</InfoTip>
    </div>
    <span className="state led-device-status">{l.status}</span>
   </div>
   <RevealAction label={t('ledPage.stopEffect')} onClick={()=>a.stop(name)}>{icon('stop-line')}</RevealAction>
  </div>
  <hr className="sep"/>
  <div className="led-c led-hs-group">
   <Brightness name={name} initial={l.brightness} save={a.brightness}/>
   <HueSaturation prefix={'led-'+name} value={l} hex={a.hex} commit={({h,s})=>a.color(name,h,s)}/>
  </div>
  <hr className="sep"/>
  <div className="led-f" role="group" aria-label={name}>
   <RevealAction className={'led-power-btn'+(l.on?' on':'')} id={'toggle-'+name} disabled={l.on===undefined} aria-pressed={l.on} label={title} onClick={()=>a.toggle(name)}>{icon(l.on?'lightbulb-flash-line':'lightbulb-line')}</RevealAction>
   {tabs.slice(0,l.matrix?4:1).map(([tab,glyph,label])=><RevealAction key={tab} className="led-quick-effect" label={label} onClick={()=>a.open(name,tab)}>{icon(glyph)}</RevealAction>)}
   <RevealAction label={t('led.saveConfig')} onClick={()=>a.save(name)}>{icon('save-line')}</RevealAction>
  </div>
 </div>
})
export function LightTools({refresh,configure,allOff}:{refresh:React.MouseEventHandler,configure:React.MouseEventHandler,allOff:React.MouseEventHandler}){
 const {rows,error}=lights.useValue()
 return <><CardToolbar label={t('led.settingsTitle')}>
  <GlassButtonGroupItem className="led-refresh-btn" onClick={refresh} reveal={t('common.refresh')}>
   {icon('refresh-line')}
  </GlassButtonGroupItem>
  {!error&&rows?.some(row=>row.matrix)&&
   <GlassButtonGroupItem className="system-led-cc-btn" id="system-led-cc-btn" reveal={t('ledPage.colorCorrectionTitle')} onClick={configure}>
    {icon('prism-line')}
   </GlassButtonGroupItem>}
 </CardToolbar>
 <Control id="all-leds-off" className="btn sm dg" onClick={allOff} disabled={!!error||!rows?.length}>{icon('cut-line')}{t('led.allOff')}</Control></>
}
export function Lights(){
 const {rows,error,hooks}=lights.useValue()
 return <div id="system-led-devices-grid" className="led-grid">
  {error?<div className="empty"><p className="t-note" title={error.details}>{error.message}</p></div>:!rows?<div className="t-note">{t('ledPage.loadingDevices')}</div>:
   !rows.length?<div className="empty"><p className="t-body">{t('ledPage.ledNotFound')}</p><p className="t-note">{t('ledPage.ledNotStarted')}</p></div>:
   hooks&&rows.map(l=><Card key={l.name} light={l} hooks={hooks}/>)}
 </div>
}
