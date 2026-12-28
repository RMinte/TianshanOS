import {Control} from './Control'
import {useLayoutEffect,useState,useRef} from 'react'
import {model} from './model'
import {GlassDialog,GlassDialogContent,GlassDialogTitle} from '@/components/liquid-glass/glass-dialog'
import {GlassButton,GlassSlideToConfirm} from '@/components/liquid-glass'
import {Checkbox} from './ThemeControls'

type Receipt={
 text:(key:string)=>string,read:()=>string,copy:()=>Promise<void>,download:()=>void,
 confirm:()=>Promise<string|undefined>,finish:(ok:boolean)=>void
}
const store=model<{receipt?:Receipt}>({})
export function recovery(receipt?:Receipt){store.update({receipt})}
function ReceiptView({receipt:r}:{receipt:Receipt}){
 const txt=r.text
 const [masked,mask]=useState(false)
 const [checked,check]=useState(false)
 const [pending,setPending]=useState(false)
 const [message,report]=useState('')
 const copy=useRef<HTMLButtonElement>(null)
 useLayoutEffect(()=>{
  if(masked)return
  const timer=setTimeout(()=>mask(true),5*60*1000)
  return ()=>clearTimeout(timer)
 },[masked])
 async function sign(){
  if(!checked||pending||!r.read())throw Error('Inactive receipt')
  setPending(true)
  report('')
  const failure=await r.confirm()
  if(store.read().receipt!==r)throw Error('Session ended')
  if(failure){
   report(failure)
   setPending(false)
   throw Error('Receipt not confirmed')
  }
  requestAnimationFrame(()=>requestAnimationFrame(()=>{if(store.read().receipt===r)r.finish(true)}))
 }
 return <GlassDialog alert open>
  <GlassDialogContent id="recovery-dialog" initialFocus="#rk-copy" style={{width:'min(540px,calc(100% - 2rem))'}}
   onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation()}}}>
   <div className="flex items-center justify-between gap-3">
    <GlassDialogTitle className="st">{txt('recovery')}</GlassDialogTitle>
    <span className="tag warn">{txt('once')}</span>
   </div>
   <div className="min-h-0 overflow-y-auto">
    <div className="t-note">{txt('disclaimer')}</div>
    <div className="rk-box">
     <span id="rk-value" className={masked?'masked':''}>{masked?'••••-••••-••••-••••':r.read()}</span>
     <div className="rk-actions">
      <Control reveal={txt('showKey')} type="button" className={'btn sm icon reveal'+(masked?'':' hidden')} id="rk-show"
       aria-label={txt('showKey')} onClick={()=>{mask(false);copy.current?.focus()}}>
       <svg className="i"><use href="#ri-eye-line"/></svg>
      </Control>
      <Control reveal={txt('copy')} type="button" className="btn sm icon reveal" id="rk-copy" ref={copy} aria-label={txt('copy')} onClick={r.copy}>
       <svg className="i"><use href="#ri-file-copy-line"/></svg>
      </Control>
     </div>
    </div>
    <div className="acts wrap"><GlassButton size="sm" id="rk-dl" onClick={r.download}><svg className="i"><use href="#ri-download-line"/></svg>{txt('download')}</GlassButton>
     <span className="t-note">{txt('offline')}</span></div>
    <div id="rk-error" className="form-error" role="alert">{message}</div>
    <div id="rk-ack" className="mt-3"><Checkbox label={txt('ack')} checked={checked} disabled={pending} onChange={check}/></div>
   </div>
   <div id="rk-slide"><GlassSlideToConfirm disabled={!checked} onConfirm={sign}>{txt('slide')}</GlassSlideToConfirm></div>
  </GlassDialogContent>
 </GlassDialog>
}
export function Recovery(){
 const {receipt}=store.useValue()
 return receipt&&<ReceiptView receipt={receipt}/>
}
