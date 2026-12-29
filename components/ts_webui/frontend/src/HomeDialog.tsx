import {useCallback,useState,type ComponentProps,type ReactNode} from 'react'
import {GlassDialog,GlassDialogClose,GlassDialogContent} from '@/components/liquid-glass/glass-dialog'
import {GlassInput} from '@/components/liquid-glass/glass-input'
export {GlassDialogTitle as HomeTitle,GlassDialogClose as HomeClose,GlassDialogFooter as HomeFooter} from '@/components/liquid-glass/glass-dialog'

// The kit supplies the standard dialog and alert widths. Larger forms and tables
// share the two workbench widths. All four keep the kit's viewport inset.
export const homeWidths={alert:320,standard:448,form:600,data:720}
export function homeWidth(size:keyof typeof homeWidths){
 return {width:'min('+homeWidths[size]+'px, calc(100% - 2rem))'}
}

// Associate just the primary footer button with this form. The SDK closes
// method=dialog on submit, but these writes close only after device validation.
export function HomeBody({id,save,children}:{id:string,save?:(panel:HTMLElement)=>void,children:ReactNode}){
 if(!save)return <div className="sb">{children}</div>
 return <form className="sb" id={id} method="dialog" noValidate onSubmitCapture={event=>{
  event.preventDefault()
  event.stopPropagation()
  save(event.currentTarget.closest<HTMLElement>('.home-dialog')!)
 }}>{children}</form>
}

// The kit's submit variant paints the same button without auto-closing.
// Refresh, validation and device writes decide for themselves when to leave.
export function HomeAction({onClick,...props}:Omit<ComponentProps<typeof GlassDialogClose>,'type'|'action'>){
 return <GlassDialogClose {...props} type="submit" onClick={e=>{e.preventDefault();onClick?.(e)}}/>
}
export function HomeNumber({width,defaultValue,size="md",...props}:Omit<ComponentProps<typeof GlassInput>,'defaultValue'>&{width:number,defaultValue?:string|number}){
 return <span className="home-number" style={{width}}>
  <GlassInput type="number" size={size} clearable={false} className="w-full" inputClassName="num" defaultValue={defaultValue===undefined?undefined:String(defaultValue)} {...props}/>
 </span>
}

// A reply belongs to the particular mounted panel that sent the request.
type Exit={back?:boolean,after?:()=>void}
const exits=new WeakMap<HTMLElement,(exit:Exit)=>void>()
export function dismissHomeDialog(panel:HTMLElement,after?:()=>void){
 exits.get(panel)?.({after})
}

type Props={
 id:string,title:string,titleId?:string,children:ReactNode,initialFocus?:string,
 size?:keyof typeof homeWidths,onDismiss:()=>void,onBack?:()=>void,locked?:boolean
}
export function HomeDialog({id,title,titleId,children,size='form',initialFocus,onDismiss,onBack,locked}:Props){
 const [exit,leave]=useState<Exit|null>(null)
 const bind=useCallback((panel:HTMLElement|null)=>{
  if(!panel)return
  exits.set(panel,leave)
  return ()=>{exits.delete(panel)}
 },[])
 return <GlassDialog open={!exit} onOpenChange={next=>{
   if(!next&&!locked)leave(current=>current??{back:!!onBack})
  }} onOpenChangeComplete={next=>{
   if(next||!exit)return
   const panel=document.getElementById(id)
   if(!panel||exits.get(panel)!==leave)return
   if(exit.back&&onBack){onBack();leave(null);return}
   onDismiss()
   exit.after?.()
  }}>
  <GlassDialogContent ref={bind} keepMounted id={id} className="home-dialog" aria-labelledby={titleId} aria-label={titleId?undefined:title} initialFocus={initialFocus}
    style={homeWidth(size)}>
   {children}
  </GlassDialogContent>
 </GlassDialog>
}
