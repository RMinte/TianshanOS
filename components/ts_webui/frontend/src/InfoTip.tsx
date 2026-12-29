import {Popover} from '@ui-sdk/react/popover'
import {GlassPopupContext,useGlassPopup} from '@/components/liquid-glass/glass-popup'
import {GlassPopoverTrigger,GlassPopoverContent} from '@/components/liquid-glass/glass-popover'
import type {ReactNode} from 'react'

export function InfoTip({label,children,id,hover=false}:{label:string,children:ReactNode,id?:string,hover?:boolean}){
 const popup=useGlassPopup({opening:'stretch'})
 return <Popover openOnHover={hover} delay={180} closeDelay={120}>
  <GlassPopupContext.Provider value={popup}>
   <GlassPopoverTrigger className="sys-info-tip" id={id} aria-label={label}>
    <svg className="i" aria-hidden="true"><use href="#ri-information-line"/></svg>
   </GlassPopoverTrigger>
   <GlassPopoverContent className="sys-info-pop" over="edge" side="bottom" align="start" sideOffset={6} aria-label={label}>
    <div data-glass-item="">{children}</div>
   </GlassPopoverContent>
  </GlassPopupContext.Provider>
 </Popover>
}
