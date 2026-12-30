import {useLayoutEffect,useRef,useState} from 'react'
import {currentSheet,subscribeSheets} from './SheetLayer'

// Keep the complete SDK toast stack, including the offscreen glass, above
// actions. Use the browser's normal popover lifecycle for menus on top of it.
export function useNoticePlacement(count:number,mobile:boolean,details:boolean,alertWithDetails:boolean){
 const base=mobile?94:64
 const [offset,setOffset]=useState(base)
 const [lines,setLines]=useState(8)
 const applied=useRef(offset)
 useLayoutEffect(()=>{applied.current=offset},[offset])
 useLayoutEffect(()=>{
  if(!count)return
  const shown=(e:HTMLElement)=>e.getClientRects().length&&!e.closest('[hidden],.hidden')
  const last=(selector:string)=>Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(shown).at(-1)
  let footer:HTMLElement|undefined
  let panel:HTMLElement|null|undefined
  let popup:HTMLElement|undefined
  let stack:HTMLElement|undefined
  let frame=0
  const measure=()=>{
   // The SDK adds the bottom safe area and keyboard inset to our offset.
   const inset=stack?Math.max(0,(parseFloat(getComputedStyle(stack).bottom)||0)-applied.current):0
   const edge=innerHeight-inset
   // Reserve the list before hover. If lifting it moved the front toast
   // away from the pointer, it would immediately collapse again. The SDK
   // measures each toast and gives the list a 54px header and 10px gaps.
   const listOverhead=count>1?54+10*(count-1):0
   const total=stack?parseFloat(stack.style.getPropertyValue('--toast-stack-height'))||0:0
   const toastHeight=Math.max(stack?.offsetHeight||108,total+listOverhead)
   let space=base
   let available=edge-space
   if(footer&&panel&&shown(footer)){
    // Measure the final layout, unaffected by the arrival transform. The
    // same form sheet can be centered or docked, depending on the viewport.
    const sheet=panel.classList.contains('sheet')
    const parent=panel.offsetParent
    const top=sheet&&parent instanceof HTMLElement
     ?parent.getBoundingClientRect().top+panel.offsetTop
     :(innerHeight-panel.offsetHeight)/2
    const bottom=top+panel.offsetHeight
    const actions=footer.offsetParent===panel?top+footer.offsetTop:footer.getBoundingClientRect().top
    available=Math.min(available,actions-12)
    if(edge-space-toastHeight<bottom+12){
     // Prefer open space around the whole panel. Tall sheets can only
     // spare room above their actions. Keep the actions reachable.
     const limit=top>=toastHeight+24?top:actions
     space=Math.max(space,Math.ceil(edge-limit)+12)
    }
   }
   if(popup&&shown(popup)){
    const box=popup.getBoundingClientRect()
    if(box.bottom>edge-space-toastHeight-12&&box.top<edge-space+12){
     if(box.top>toastHeight+24)space=Math.max(space,Math.ceil(edge-box.top)+12)
     else if(edge-box.bottom>toastHeight+24)space=12
    }
   }
   // The product summary scrolls by whole 20px lines. The SDK's vertical
   // padding and border occupy 26px per item. A change of the height class
   // lets its own observer remeasure even when only the viewport changed.
   // The detail has two scroll panes and a copy action. A simultaneous
   // power alert needs its own padding and a third share of the line budget.
   const content=Math.min(edge-space,available)-6-listOverhead
   const room=details?(alertWithDetails?(content-52-36)/3:(content-26-36)/2):content/count-26
   const viewportLimit=innerHeight<=400?Math.min(80,innerHeight*.22):innerHeight*.23
   setLines(Math.min(8,Math.max(1,Math.floor(Math.min(room,viewportLimit)/20))))
   setOffset(space)
  }
  const resize=new ResizeObserver(()=>{
   // Scan and connect share the pane, but switching steps replaces its footer.
   if(panel?.classList.contains('network-dialog') && !footer?.isConnected)refresh()
   else measure()
  })
  const refresh=()=>{
   resize.disconnect()
   const root=currentSheet()
   footer=last('.home-dialog .sheet:not([hidden])>.sf,.home-dialog>.home-footer,.network-dialog .network-footer,[data-glass-skip][role=dialog] .dialog-actions,[data-glass-skip][role=alertdialog] .dialog-actions')||
    Array.from(root?.querySelectorAll<HTMLElement>('.sheet:not([hidden])>.sf')??[]).find(shown)
   popup=last('[data-glass-popup][data-open]')
   panel=footer?.closest<HTMLElement>('.home-dialog')??footer?.closest<HTMLElement>('.sheet,[data-glass-skip]:is([role=dialog],[role=alertdialog])')
   if(footer)resize.observe(footer)
   if(panel)resize.observe(panel)
   if(popup)resize.observe(popup)
   stack=last('.notice-stack')
   if(stack)resize.observe(stack)
   measure()
  }
  const schedule=()=>{
   cancelAnimationFrame(frame)
   frame=requestAnimationFrame(refresh)
  }
  const change=(e:Event)=>{
   if(e.target instanceof HTMLElement&&e.target.matches('[data-glass-popup],[role=dialog],[role=alertdialog],.sheet,.notice-stack'))schedule()
  }
  const unsubscribe=subscribeSheets(schedule)
  document.addEventListener('toggle',change,true)
  document.addEventListener('animationend',change,true)
  window.addEventListener('resize',schedule)
  window.visualViewport?.addEventListener('resize',schedule)
  refresh()
  return ()=>{
   unsubscribe()
   document.removeEventListener('toggle',change,true)
   document.removeEventListener('animationend',change,true)
   window.removeEventListener('resize',schedule)
   window.visualViewport?.removeEventListener('resize',schedule)
   cancelAnimationFrame(frame)
   resize.disconnect()
  }
 },[count,base,details,alertWithDetails])
 return {offset,lines}
}
