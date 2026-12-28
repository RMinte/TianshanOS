import {clientActions,type ClientActions} from '../actions'
import {createContext,useContext} from 'react'
export type WidgetActions=Pick<ClientActions,'showWidgetManager'|'toggleLogReading'|'toggleLogCollapse'|'refreshLogOnce'|'clearLogWidget'>
export const WidgetScope=createContext<WidgetActions|null>(null)
import {memo,useLayoutEffect,useRef} from 'react'
import {model} from '../model'
import {CardToolbar} from '../Control'
import {GlassButtonGroupItem} from '@/components/liquid-glass'

export type Widget={
 id:string,type:string,layout?:string,label:string,icon?:string,unit?:string,decimals?:number,min?:number,max?:number,
 value?:unknown,subValue?:unknown,icons?:Record<string,string>,thresholds?:number[],maxLines?:number,
 _isReading?:boolean,_isCollapsed?:boolean,expression?:string,expression2?:string,
 log?:{empty?:string,error?:string,details?:string,lines?:string[]}
}
type State={items?:Widget[],error?:{message:string,details?:string}}
const store=model<State>({})
export function widgets(items:Widget[]|null,error?:State['error']){
 if(!items){store.update(error?{items:undefined,error}:null);return}
 const old=new Map(store.read().items?.map(item=>[item.id,item]))
 store.update({items:items.map(w=>{
  const prev=old.get(w.id)
  return {...w,log:prev?.type===w.type&&prev.expression===w.expression?prev.log:undefined}
 }),error:undefined})
}
export function readings(values:(Partial<Widget>&{id:string})[]){
 const byId=new Map(values.map(w=>[w.id,w]))
 const items=store.read().items
 if(!items)return
 const next=items.map(w=>{
  const patch=byId.get(w.id)
  return patch&&Object.keys(patch).some(k=>w[k as keyof Widget]!==patch[k as keyof Widget])?{...w,...patch}:w
 })
 if(next.some((w,i)=>w!==items[i]))store.update({items:next})
}
export function logLines(id:string,text:string,limit:number){
 const widget=store.read().items?.find(w=>w.id===id)
 if(!widget)return
 const lines=new Set(widget.log?.lines)
 for(const line of text.split(/\\n|\r?\n/))if(line.trim())lines.add(line.trim())
 readings([{...widget,log:{lines:[...lines].slice(-limit),empty:t('fanPage.noLogs')}}])
}
function icon(input?:string){
 const text=input?.trim()||''
 const name=/^ri-[\w-]+$/.test(text)?text:/^<i class=["'](ri-[\w-]+)["']><\/i>$/.exec(text)?.[1]
 return name?<svg aria-hidden="true" className="i"><use href={'#'+name}/></svg>:null
}
function level(line:string){
 if(/\bERR(OR)?\b/i.test(line))return 'dw-log-error-line'
 if(/\bWARN(ING)?\b/i.test(line))return 'dw-log-warn-line'
 if(/\bINFO\b/i.test(line))return 'dw-log-info-line'
 if(/\bDEBUG\b/i.test(line))return 'dw-log-debug-line'
 return ''
}
function Log({w}:{w:Widget}){
 const handlers=useContext(WidgetScope)??clientActions
 const {id,log}=w,on=w._isReading,folded=w._isCollapsed!==false
 const container=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>{if(container.current&&log?.lines?.length)container.current.scrollTop=container.current.scrollHeight},[log])
 const actions=[
  ['toggle',on?'pause':'play',t(on?'fanPage.stopReading':'fanPage.reading'),()=>handlers.toggleLogReading(id)],
  ['refresh','refresh',t('common.refreshOnce'),()=>handlers.refreshLogOnce(id)],
  ['clear','delete-bin',t('common.clear'),()=>handlers.clearLogWidget(id)],
  ['collapse',folded?'arrow-down':'arrow-up',t(folded?'dataWidget.expandLog':'dataWidget.collapseLog'),()=>handlers.toggleLogCollapse(id)]
 ] as const
 return <>
  <div className="dw-log-h">
   <span className="t-label">{icon(w.icon)} {w.label}</span>
   <span className="dw-log-tools">
    <span className={'state'+(on?' ok':'')} id={'dw-'+id+'-status'}>{t(on?'common.reading':'status.stopped')}</span>
    <CardToolbar label={w.label}>
     {actions.map(([key,glyph,name,run])=><GlassButtonGroupItem key={key} className="!px-0" id={'dw-'+id+'-'+key}
       title={name} aria-label={name} onClick={event=>{event.stopPropagation();run()}}>{icon('ri-'+glyph+'-line')}</GlassButtonGroupItem>)}
    </CardToolbar>
   </span>
  </div>
  <div ref={container} className={'dw-log-container'+(folded?' dw-log-collapsed':'')} id={'dw-'+id+'-log'} data-max-lines={w.maxLines||15}>
   {log?.error?<div className="dw-log-error" title={log.details}>{log.error}</div>:log?.lines?.length?
    log.lines.map(line=><div className={'dw-log-line '+level(line)} data-text={line} key={line}>{line}</div>):
    <div className="dw-log-empty">{log?.empty||t('dataWidget.clickToRead')}</div>}
  </div>
 </>
}
function Value({w}:{w:Widget}){
 const {id,type,value:v,subValue:sub,decimals=1,min=0,max=100,unit}=w
 const prefix='dw-'+id+'-',vid=prefix+'value'
 if(type==='log')return <Log w={w}/>
 const n=typeof v==='number'?v:parseFloat(String(v))
 const ratio=Number.isFinite(n)&&max!==min?Math.max(0,Math.min(1,(n-min)/(max-min))):0
 const num=(places:number)=>v==null?'-':Number.isNaN(n)?String(v):n.toFixed(places)
 const suffix=(fallback:string)=>v==null?'-':num(decimals)+(unit||fallback)
 const dash=(length:number)=>(length*ratio).toFixed(1)+' '+length
 if(type==='ring'||type==='gauge'){
  const ring=type==='ring'
  return <div className={'dw-ring'+(ring?'':' dw-gauge')}>
   {ring?<svg width="64" height="64" viewBox="0 0 64 64">
    <circle cx="32" cy="32" r="26" fill="none" stroke="rgba(0,0,0,.07)" strokeWidth="6"/>
    <circle id={prefix+'ring'} cx="32" cy="32" r="26" fill="none" stroke="var(--accent)" strokeWidth="6" strokeLinecap="round" strokeDasharray={dash(163.4)} transform="rotate(-90 32 32)"/>
   </svg>:<svg width="72" height="44" viewBox="0 0 72 44">
    <path d="M8 38A28 28 0 0 1 64 38" fill="none" stroke="rgba(0,0,0,.07)" strokeWidth="6" strokeLinecap="round"/>
    <path id={prefix+'gauge'} d="M8 38A28 28 0 0 1 64 38" fill="none" stroke="var(--accent)" strokeWidth="6" strokeLinecap="round" strokeDasharray={dash(87.96)}/>
   </svg>}
   <span className="dw-ring-value" id={vid}>
    {ring&&v!=null&&unit?.trim()==='MB'
     ?<>{num(decimals)}<span className="dw-ring-unit">{unit}</span></>
     :suffix(ring?'%':'')}
   </span>
  </div>
 }
 if(type==='bar')return <>
  <div className="kv" style={{padding:'10px 0 6px'}}><span/><span id={vid}>{suffix('%')}</span></div>
  <div className="bar"><i id={prefix+'fill'} style={{width:ratio*100+'%'}}/></div>
 </>
 if(type==='status'){
  const th=w.thresholds||[0,50,80],state=v==null?'':n>=th[2]?'bad':n>=th[1]?'warn':'ok'
  return <div className="dw-st"><span className={'state '+state} id={vid}>
   {!state?'-':t(state==='ok'?'dataWidget.statusNormal':state==='warn'?'dataWidget.statusAttention':'dataWidget.statusWarning')}
  </span></div>
 }
 if(type==='icon'){
  const map:Record<string,string>=w.icons||{0:'ri-close-line',1:'ri-check-line'}
  return <div className="dw-ic"><span className="dw-icon-display" id={prefix+'icon'}>{icon(map[String(v)]||map.default||'ri-question-line')}</span>
   <span className="t-body" id={vid}>{v==null?'-':String(v)}</span></div>
 }
 if(['temp','percent','number','dual'].includes(type))return <div className="bigrow w32">
  <span className="t-big" id={vid}>{num(type==='temp'?0:decimals)}</span>
  {type==='dual'&&<><span className="t-unit">/</span><span className="t-value" id={prefix+'sub'}>{sub==null?'-':typeof sub==='number'?sub.toFixed(decimals):String(sub)}</span></>}
  <span className="t-unit">{type==='temp'?'°C':type==='percent'?'%':unit||''}</span>
 </div>
 return <div className="t-body dw-tx" id={vid}>{v==null?'-':String(v)}</div>
}
export const WidgetTile=memo(function WidgetTile({w,preview=false}:{w:Widget,preview?:boolean}){
 const layout=w.layout||'auto'
 const handlers=useContext(WidgetScope)??clientActions
 const open=()=>handlers.showWidgetManager(w.id)
 return <div className={'w-tile dw-card '+(layout==='auto'?'':'dw-layout-'+layout)} data-widget-id={w.id} data-layout={layout} data-type={w.type}
   tabIndex={preview?undefined:0} onClick={e=>{if(!preview&&!(e.target as HTMLElement).closest('button'))open()}}
   onKeyDown={e=>{if(!preview&&e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();open()}}}>
  {w.type!=='log'&&<div className="t-label">{icon(w.icon)} {w.label}</div>}
  <Value w={w}/>
 </div>
})
export function WidgetGrid(){
 const {items,error}=store.useValue()
 return <>
  <div id="data-widgets-grid" className="dw-grid">
   {error?<span title={error.details}>{error.message}</span>:items?.map(w=><WidgetTile key={w.id} w={w}/>)}
  </div>
  <div id="data-widgets-empty" className="empty" style={{display:items?.length===0?'block':'none'}}>
   <p className="t-note">{t('system.noDataWidgetsYet')}</p>
  </div>
 </>
}
