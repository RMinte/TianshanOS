import {useLayoutEffect,useRef} from 'react'
const selected='[role=tab][aria-selected=true],[role=radio][aria-checked=true]'
export function useRail<T extends HTMLElement>(route:string,layout:string){
  const rail=useRef<T>(null)
  useLayoutEffect(()=>{
    const nav=rail.current
    const row=nav?.firstElementChild
    if(!nav||!row)return
    const reveal=()=>{
      // Ignore the optical margin of the lens canvas when testing for overflow.
      nav.toggleAttribute('data-pan',row.clientWidth>nav.clientWidth)
      const active=nav.querySelector<HTMLElement>(selected)
      if(!active||!nav.clientWidth||panning.current)return
      const box=active.getBoundingClientRect(),bounds=nav.getBoundingClientRect()
      if(box.left<bounds.left||box.right>bounds.right)
        nav.scrollLeft+=box.left-bounds.left-(bounds.width-box.width)/2
    }
    // The auth gate may still hide the rail at the React commit. Recalculate
    // when its viewport first becomes measurable, and on orientation changes.
    const observer=new ResizeObserver(reveal)
    observer.observe(nav)
    observer.observe(row)
    const frame=requestAnimationFrame(reveal)
    return ()=>{observer.disconnect();cancelAnimationFrame(frame)}
  },[route,layout])
  // On a clipped touch rail a swipe pans the viewport. Dragging the
  // selected lens or using a mouse keeps the kit's native tab gesture.
  const panning=useRef(false)
  useLayoutEffect(()=>{
    const nav=rail.current
    if(!nav)return
    let origin:{x:number,left:number,id:number}|undefined
    const down=(event:PointerEvent)=>{
      panning.current=false
      origin=undefined
      if(event.pointerType!=='touch'||!event.isPrimary)return
      if(!nav.hasAttribute('data-pan'))return
      const target=event.target as Element
      if(target.closest(selected))return
      origin={x:event.clientX,left:nav.scrollLeft,id:event.pointerId}
    }
    const move=(event:PointerEvent)=>{
      if(!origin||origin.id!==event.pointerId)return
      const dx=origin.x-event.clientX
      if(!panning.current&&Math.abs(dx)<16)return
      panning.current=true
      nav.scrollLeft=origin.left+dx
    }
    const end=()=>{
      origin=undefined
      if(panning.current){
        const left=nav.scrollLeft
        requestAnimationFrame(()=>{nav.scrollLeft=left;panning.current=false})
      }
    }
    const scope=new AbortController()
    const options={capture:true,signal:scope.signal}
    nav.addEventListener('pointerdown',down,options)
    window.addEventListener('pointermove',move,options)
    window.addEventListener('pointerup',end,options)
    window.addEventListener('pointercancel',end,options)
    return ()=>scope.abort()
  },[layout])
  return {rail,panning}
}
