import {useNoticePlacement} from './noticePlacement'
import {clientActions} from './actions'
import {useLayoutEffect,useRef,useState,useSyncExternalStore,type RefObject} from 'react'
import {model} from './model'
import {flushSync} from 'react-dom'
import {GlassToast,GlassToaster,toast} from '@/components/liquid-glass/glass-toast'

type Notice={
  key:string
  type:'success'|'info'|'warning'|'error'
  text:string
  details?:string
  rich?:boolean
  stage?:string
  pinned?:boolean
  retry?:()=>void
  retryLabel?:string
  expanded?:boolean
  onPresented?:()=>void
  onDismiss:()=>void
}
const stack=model<{hover:boolean,active:Notice[]}>({hover:false,active:[]})
const powerAlert=(item:Notice)=>!!item.stage&&!!item.pinned
let leave:number|undefined
function hover(inside:boolean){
 clearTimeout(leave)
 if(inside){
  if(!stack.read().hover)stack.publish({hover:true})
 }else leave=window.setTimeout(()=>stack.publish({hover:false}),160)
}

// ToastHead is portaled into this region. Keep the SDK's own focus handler.
function useNoticeReading(shown:boolean){
 useLayoutEffect(()=>{
  if(!shown)return
  const region=document.querySelector<HTMLElement>('.notice-stack')
  if(!region)return
  const pointer=(event:PointerEvent)=>{
   if(event.pointerType!=='mouse')return
   const inside=event.type==='pointerenter'
   clientActions.setToastHovered(inside)
   hover(inside)
  }
  const focus=(event:FocusEvent)=>clientActions.syncToastTimers(event.type==='focusout'?event.relatedTarget:undefined)
  region.addEventListener('pointerenter',pointer)
  region.addEventListener('pointerleave',pointer)
  region.addEventListener('focusin',focus)
  region.addEventListener('focusout',focus)
  return ()=>{
   region.removeEventListener('pointerenter',pointer)
   region.removeEventListener('pointerleave',pointer)
   region.removeEventListener('focusin',focus)
   region.removeEventListener('focusout',focus)
  }
 },[shown])
}
export function notify(item:Notice){
  const {key:id,type,text:title}=item
  const options={id,type,title,data:item,duration:Infinity,onDismiss(details:{cancel:()=>void}){
    if(!stack.read().active.includes(item))return
    if(item.pinned)return details.cancel()
    forget(id)
    item.onDismiss()
  }}
  flushSync(()=>{
    const {active}=stack.read()
    const previous=active.find(n=>n.key===id)
    if(powerAlert(item)&&item.stage!==previous?.stage){
      const detail=active.find(n=>n.expanded)
      if(detail)detail.expanded=false
    }
    stack.publish({active:previous?active.map(n=>n===previous?item:n):[item,...active]})
    toast(options)
  })
}
function forget(id:string){
  const active=stack.read().active.filter(n=>n.key!==id)
  stack.publish(active.length?{active}:null)
}
export function dismiss(id:string){
  forget(id)
  toast.dismiss(id)
}
function CopyDetails({text,detail}:{text:string,detail:RefObject<HTMLPreElement|null>}){
  const [label,setLabel]=useState('')
  const copy=async({currentTarget:button}:React.MouseEvent<HTMLButtonElement>)=>{
    try{await clientActions.copyTextToClipboard(text);setLabel(t('toast.copiedDetails'))}
    catch{
      if(!button.isConnected||button.closest('[data-ending-style],[inert]'))return
      setLabel(t('toast.copyFallback'))
      detail.current?.focus()
    }
  }
  return <button className="self-end" onClick={copy}>{label||t('common.copy')}</button>
}
function NoticeBody({item,obscured,expanded}:{item:Notice,obscured:boolean,expanded:boolean}){
  const body=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    // The upstream corner has a fixed English label. Localize that same control.
    const corner=body.current?.closest('[data-glass-toast]')?.querySelector('button[aria-label="Close"]')
    corner?.setAttribute('aria-label',t('failure.details.close'))
  },[])
  const {active}=stack.useValue()
  const detail=useRef<HTMLPreElement>(null)
  const shown=active.includes(item)
  const front=active[0]===item
  useLayoutEffect(()=>{
    const host=body.current?.closest<HTMLElement>('[data-glass-toast]')
    const present=item.onPresented
    if(!host||!present||!shown||obscured)return
    // The SDK may defer opacity until its wave reaches the notification.
    // Give the first visible frame a chance to paint before starting the clock.
    let frame:number
    const check=()=>{
      if(!host.isConnected||host.hasAttribute('data-ending-style'))return
      const painted=host.offsetHeight>0&&Number(getComputedStyle(host).opacity)>0
      frame=requestAnimationFrame(painted?present:check)
    }
    frame=requestAnimationFrame(check)
    return ()=>cancelAnimationFrame(frame)
  },[item.onPresented,shown,obscured])
  const more=()=>{
    item.expanded=!expanded
    stack.update({active})
    clientActions.syncToastTimers()
  }
  return <div ref={body} data-notice={item.key} id={front?'toast':undefined} role={item.stage?'status':item.type==='error'||item.type==='warning'?'alert':'status'}
    className={'device-notice toast-'+item.type+(shown?' show':'')+(item.rich?' rich':'')} data-power={item.stage}>
    {item.rich?<><div className="flex min-w-0 items-start gap-2">
      <span className="toast-msg" tabIndex={0}>{item.text}</span>
      {item.details&&<button className="toast-more" aria-expanded={expanded} onClick={more}>{t(expanded?'failure.details.hide':'failure.details.show')}</button>}

    </div>
    {item.details&&<pre className="toast-detail" role="region" tabIndex={0} ref={detail} hidden={!expanded} aria-label={t('failure.details.show')}>{item.details}</pre>}
    {expanded&&item.details&&<CopyDetails text={item.details} detail={detail}/>}</>:item.text}
    {item.retry&&<span id={shown?"language-status":undefined}><button onClick={item.retry}>{item.retryLabel}</button></span>}
  </div>
}
export function Notifications(){
  const mobile=useSyncExternalStore(subscribeMobile,()=>phone.matches)
  const {hover:inside,active}=stack.useValue()
  const count=Math.min(3,active.length)
  const detail=active.find(n=>n.expanded)
  const alert=active.find(powerAlert)
  useNoticeReading(count>0)
  const {offset,lines}=useNoticePlacement(count,mobile,!!detail,!!detail&&!!alert)
  return <GlassToaster className="notice-stack" side="bottom" align="center" offset={offset} maxVisible={3}
    expanded={!!detail||count>1&&(inside||!!alert)} labels={typeof i18n!=='undefined'&&i18n.isReady()?{clear:t('common.clear'),less:t('toast.collapseMore')}:undefined}>
    {entry=>{
     const item=entry.data as Notice
     const hidden=!!detail&&item!==detail&&item!==alert
     return <GlassToast inert={hidden||undefined} className={hidden?'notice-obscured':'notice-lines-'+lines}>
       <NoticeBody item={item} obscured={hidden} expanded={detail===item}/>
     </GlassToast>
    }}
  </GlassToaster>
}

const phone=matchMedia('(max-width:719px)')
function subscribeMobile(fn:()=>void){
  phone.addEventListener('change',fn)
  return ()=>phone.removeEventListener('change',fn)
}
