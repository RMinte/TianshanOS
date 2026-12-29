import {DialogActions,DialogClose} from './DialogFrame'
import {homeWidth} from './HomeDialog'
import {useRef,useState,useSyncExternalStore} from 'react'
import {flushSync} from 'react-dom'
import {GlassDialog,GlassDialogContent,GlassDialogTitle,GlassDialogFooter,GlassDialogClose} from '@/components/liquid-glass/glass-dialog'
import {GlassSlideToConfirm} from '@/components/liquid-glass'

type Content=
 | {kind:'changes',intro:string,sections:Array<{title:string,items?:string[]}>,outcome:string}
 | {kind:'fingerprint',warning:string,causes?:string[],fingerprint:string}
 | {kind:'certificate',note:string,source:string,label:string}
function RichContent({content:c}:{content:Content}){
 if(c.kind==='changes')return <div><p>{c.intro}</p><div className="max-h-60 overflow-auto">
  {c.sections.map(({title,items},i)=><div key={i}><p className={items?'t-label':''}>{title}</p>
   {items&&<ul>{items.map((item,j)=><li key={j}>{item}</li>)}</ul>}</div>)}
 </div><p>{c.outcome}</p></div>
 if(c.kind==='fingerprint')return <div>{c.warning}{c.causes?.map(cause=><div key={cause}>• {cause}</div>)}
  <div className="mono mt-2.5 select-text break-all whitespace-pre-wrap">{c.fingerprint}</div></div>
 return <div><div className="sec-inline-note warn"><svg className="i" aria-hidden="true"><use href="#ri-alert-line"/></svg><div>{c.note}</div></div>
  <div className="grp mt-3"><div className="row"><div className="rl">{c.source}</div><div className="rc"><span className="tag accent">{c.label}</span></div></div></div></div>
}
type Answer=boolean|'alt'
type Options={
  home?:'alert'|'standard'|'inference'|'application',
  refreshOnFailure?:boolean,background?:boolean,title:string,body?:string,content?:Content,primary?:string,secondary?:string|false,
  tone?:string,third?:string,width?:number,slide?:string,signal?:AbortSignal,submit?:()=>Promise<boolean>
}
type Question={id:string,options:Options,finish:(value:Answer)=>void,open:boolean,cancel:()=>void,release:()=>void}
let queue:Question[]=[]
const listeners=new Set<()=>void>()
function subscribe(fn:()=>void){
  listeners.add(fn)
  return ()=>{listeners.delete(fn)}
}
function update(next:Question[]){
  queue=next
  listeners.forEach(fn=>fn())
}
export function confirm(id:string,options:Options){
  if(options.signal?.aborted)return Promise.resolve(false)
  return new Promise<Answer>(resolve=>{
    const controller=new AbortController()
    let answer:Answer=false
    const release=()=>{controller.abort();options.signal?.removeEventListener('abort',cancel);resolve(answer)}
    const cancel=()=>{answer=false;finish(false);release()}
    function finish(value:Answer){
      if(controller.signal.aborted)return
      if(!queue.find(item=>item.id===id)?.open)return
      answer=value
      update(queue.map(item=>item.id===id?{...item,open:false}:item))
      if(value===false&&options.slide)release()
    }
    for(const name of ['hashchange','authExpired','authChanged']){
      window.addEventListener(name,cancel,{signal:controller.signal})
    }
    options.signal?.addEventListener('abort',cancel,{once:true})
    flushSync(()=>update([...queue,{id,options,finish,release,cancel,open:true}]))
  })
}
// An exiting dialog still owns pointer capture until its last frame.
// Dispose it together with its page so it cannot swallow a new route's first click.
export function disposeQuestions(){
  if(!queue.length)return
  const previous=queue
  flushSync(()=>update([]))
  previous.forEach(item=>item.cancel())
}
function Prompt({question}:{question:Question}){
  const {id,options,open,finish}=question
  const {title,body,content,primary,secondary,third,tone,slide,width=420}=options
  const running=useRef(false)
  const [pending,setPending]=useState(false)
  const send=async()=>{
    if(!open||running.current||options.signal?.aborted)throw new Error('Inactive confirmation')
    running.current=true
    setPending(true)
    try{
      if(options.submit&&!await options.submit())throw new Error('Request not confirmed')
      // Let the SDK show the completed state before closing the dialog.
      requestAnimationFrame(()=>requestAnimationFrame(()=>finish(true)))
    }catch(error){
      // A partial write must be reconciled with the device before another attempt.
      if(options.refreshOnFailure)setTimeout(()=>finish(false),900)
      else {running.current=false;setPending(false)}
      throw error
    }
  }
  const home=options.home
  const power=home==='inference'||home==='application'
  const Footer=home?GlassDialogFooter:DialogActions
  const Close=home?GlassDialogClose:DialogClose
  const cautious=tone==='danger'||!!slide
  return <GlassDialog {...(home==='alert'?{alert:true as const}:{modal:!(pending&&options.background)})} open={open} onOpenChange={next=>{if(!next&&!running.current)finish(false)}}
    onOpenChangeComplete={next=>{if(!next){update(queue.filter(item=>item.id!==id));question.release()}}}>
    <GlassDialogContent id={id} className={(open?'confirm-sheet':'closing-question')+(home?' home-dialog':'')+(power?' power-confirm':'')}
      style={home?homeWidth(home==='inference'||home==='alert'?'alert':'standard'):{width:'min('+width+'px, calc(100% - 2rem))'}}
      initialFocus={cautious?'[data-r="0"]':'[data-r="1"]'}
      onKeyDown={event=>{
        if(!cautious&&event.key==='Enter'&&!(event.target instanceof HTMLButtonElement)){
          event.preventDefault()
          finish(true)
        }
      }}>
      <GlassDialogTitle>{title}</GlassDialogTitle>
      <div className="min-h-0 overflow-auto whitespace-pre-line wrap-anywhere t-body">
        {content?<RichContent content={content}/>:body}
      </div>
      {slide&&<div data-lg-slide=""><GlassSlideToConfirm onConfirm={send}>{slide}</GlassSlideToConfirm></div>}
      <Footer className={home?'home-footer shrink-0':undefined}>
        {secondary!==false&&<Close data-r="0" disabled={pending} onClick={()=>finish(false)}>{secondary||t('common.cancel')}</Close>}
        {third&&<Close data-r="alt" disabled={pending} onClick={()=>finish('alt')}>{third}</Close>}
        {!slide&&<Close variant={cautious&&home!=='alert'?'destructive':'solid'} data-r="1" onClick={()=>finish(true)}>{primary||t('common.confirm')}</Close>}
      </Footer>
    </GlassDialogContent>
  </GlassDialog>
}
export function Confirmations(){
  return useSyncExternalStore(subscribe,()=>queue).map(item=><Prompt key={item.id} question={item}/>)
}
