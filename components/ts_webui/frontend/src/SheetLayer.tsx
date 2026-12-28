import {useLayoutEffect,useRef,useState,useSyncExternalStore,type ComponentPropsWithoutRef} from 'react'
import {flushSync} from 'react-dom'

// Match the sheet footer. On a short landscape screen keep tabs and
// actions horizontal so the full drag axis fits above the form.
const sheetBreakpoint='(max-width:600px) and (orientation:portrait), (max-width:600px) and (min-height:461px)'
function subscribeWidth(notify:()=>void){
 const query=matchMedia(sheetBreakpoint)
 query.addEventListener('change',notify)
 return ()=>query.removeEventListener('change',notify)
}
export function useCompactSheet(){
 return useSyncExternalStore(subscribeWidth,()=>matchMedia(sheetBreakpoint).matches,()=>false)
}

// Form sheets can be opened from another sheet. Register the actual opening
// order, independent of where React placed each portal in document.body.
type Layer={root:HTMLDivElement,files:boolean,cancel:()=>void}
const layers:Layer[]=[]
const subscribers=new Set<()=>void>()
export function subscribeSheets(listener:()=>void){
 subscribers.add(listener)
 return ()=>{subscribers.delete(listener)}
}
export function currentSheet(){return top()?.root}
const persistentSheets=new Map<string,(next:boolean)=>void>()

// Editors that keep their inputs mounted between visits still have an
// explicit open/closed lifecycle. Their controller reads the form synchronously.
export function setSheetOpen(id:string,open:boolean){
 const set=persistentSheets.get(id)
 if(set)flushSync(()=>set(open))
}

function visible(el:HTMLElement){
 return !el.closest('[hidden],[inert],.hidden')&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden'
}
function focusables(root:HTMLElement){
 const controls=root.querySelectorAll<HTMLElement>('a[href],button,input,textarea,select,summary,[tabindex],[contenteditable=true]')
 return Array.from(controls).filter(el=>el.tabIndex>=0&&!el.matches(':disabled,input[type=hidden]')&&visible(el))
}
function top(){
 for(let i=layers.length-1;i>=0;i--)if(visible(layers[i].root))return layers[i]
}
function sdkOverlay(){
 const overlays=document.querySelectorAll<HTMLElement>('dialog[open],[data-glass-popup],[data-glass-skip]:is([role=dialog],[role=alertdialog])')
 return Array.from(overlays).some(visible)
}

function onKey(event:KeyboardEvent){
 const cancel=event.key==='Escape'||((event.metaKey||event.ctrlKey)&&event.key==='.')
 if((!cancel&&event.key!=='Tab')||event.defaultPrevented||event.isComposing||sdkOverlay())return
 const layer=top()
 if(!layer)return
 const {root}=layer
 if(cancel){
  event.preventDefault()
  event.stopImmediatePropagation()
  if(!event.repeat&&!root.classList.contains('closing'))layer.cancel()
  return
 }
 // The file browser also has inert/restore rules for quick look and SD
 // maintenance, managed together by its own session.
 if(layer.files)return
 const list=focusables(root)
 const first=list[0],last=list.at(-1)
 const current=document.activeElement
 if(!first||!root.contains(current)||current===root||current===(event.shiftKey?first:last)){
  event.preventDefault()
  event.stopPropagation()
  ;((event.shiftKey?last:first)??root).focus()
 }
}

type Props=ComponentPropsWithoutRef<'div'>&{
 id:string
 open?:boolean
 persistent?:boolean
 files?:boolean
 cancel:string|(()=>void)
 initialFocus?:string
}
export function SheetLayer({id,open=true,persistent=false,files=false,cancel,initialFocus,className='modal',...props}:Props){
 const ref=useRef<HTMLDivElement>(null)
 const [shown,set]=useState(false)
 const active=persistent?shown:open
 const dismiss=useRef(cancel)
 useLayoutEffect(()=>{dismiss.current=cancel},[cancel])
 useLayoutEffect(()=>{
  if(!persistent)return
  persistentSheets.set(id,set)
  return ()=>{persistentSheets.delete(id)}
 },[id,persistent])
 useLayoutEffect(()=>{
  if(!active)return
  const root=ref.current!
  const origin=document.activeElement
  const previous=origin instanceof HTMLElement&&origin!==document.body&&!root.contains(origin)?origin:null
  const find=(selector:string)=>Array.from(root.querySelectorAll<HTMLElement>(selector)).find(visible)
  const layer:Layer={root,files,cancel(){
   const target=dismiss.current
   if(typeof target==='string')find(target)?.click()
   else target()
  }}
  if(!layers.length)document.addEventListener('keydown',onKey,true)
  layers.push(layer)
  subscribers.forEach(fn=>fn())
  // Respect deliberate focus set by a form (e.g. the command name) and
  // don't summon the software keyboard merely by opening a settings sheet.
  queueMicrotask(()=>{
   if(files||top()!==layer||root.contains(document.activeElement)||sdkOverlay())return
   const target=initialFocus||(typeof dismiss.current==='string'?dismiss.current:undefined)
   const entry=target&&find(target)
   ;(entry&&!entry.matches(':disabled')?entry:focusables(root)[0]??root).focus({preventScroll:true})
  })
  return ()=>{
   const index=layers.indexOf(layer)
   const wasTop=index===layers.length-1
   layers.splice(index,1)
   subscribers.forEach(fn=>fn())
   if(!layers.length)document.removeEventListener('keydown',onKey,true)
   if(files||!wasTop)return
   queueMicrotask(()=>{
    const active=document.activeElement
    if(active&&active!==document.body&&!root.contains(active)&&active instanceof HTMLElement&&visible(active))return
    const parent=top()?.root
    if(previous&&visible(previous)&&(!parent||parent.contains(previous)))previous.focus({preventScroll:true})
    else if(parent&&!sdkOverlay())(focusables(parent)[0]??parent).focus({preventScroll:true})
   })
  }
 },[active,id,files,initialFocus])
 return <div ref={ref} id={id} className={className+(active?'':' hidden')} role="dialog" aria-modal="true" tabIndex={-1} {...props}/>
}
