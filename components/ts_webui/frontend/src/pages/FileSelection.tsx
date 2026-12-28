import {useLayoutEffect,useRef} from 'react'
import {useGlassCap} from '@/components/liquid-glass/controls/Checkbox'
import {useInk} from '../ThemeControls'
import {model} from '../model'

const selection=model({total:0,count:0})
export const selectAllState=selection.update

// Select all has a third state. Keep a native indeterminate input for the
// browser's keyboard and form semantics. Paint it with the kit's checkbox
// cap, using the two 16-unit marks from the original file browser.
export function SelectAll({select}:{select:(box:HTMLInputElement)=>void}){
 const field=useRef<HTMLInputElement>(null)
 const pressed=useRef(false)
 const {total,count}=selection.useValue()
 const checked=total>0&&total===count
 const mixed=count>0&&!checked
 const label=t('files.selectAll')
 useLayoutEffect(()=>{field.current!.indeterminate=mixed},[mixed])
 const mark=mixed?'M4.5 8h7':'M3.5 8.5l3 3 6-7'
 const cap=useGlassCap({
  box:18,radius:30,on:count>0,pressed:()=>pressed.current,swell:1.18,color:useInk('--chk-bg'),
  drawMark(ctx,p,x,y,size){
   const length=mixed?7:Math.hypot(3,3)+Math.hypot(6,7)
   ctx.save()
   ctx.translate(x-size/2,y-size/2)
   ctx.scale(size/16,size/16)
   ctx.strokeStyle='#fff'
   ctx.lineWidth=2
   ctx.lineCap=ctx.lineJoin='round'
   ctx.setLineDash([length,length])
   ctx.lineDashOffset=(1-p)*length
   ctx.stroke(new Path2D(mark))
   ctx.restore()
  },
  mark:<svg viewBox="0 0 16 16" fill="none" stroke="white" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d={mark}/></svg>
 })
 return <span className="file-check" data-empty={count===0?'':undefined}>
  <input type="checkbox" id="select-all-cb" ref={field} aria-label={label} title={label} disabled={!total} checked={checked}
   onPointerDown={()=>pressed.current=true} onPointerLeave={()=>pressed.current=false}
   onPointerUp={()=>pressed.current=false} onPointerCancel={()=>pressed.current=false}
   onChange={e=>select(e.currentTarget)}/>
  {cap}
 </span>
}
