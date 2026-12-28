import {Children,useEffect,useRef,useState,type ComponentProps,type ReactNode} from 'react'
import {GlassButton,GlassButtonGroup} from '@/components/liquid-glass'
import {GLASS_REVEAL,GlassReveal,followGlass} from '@/components/liquid-glass/glass-layer'

// Keep the press, pull, swap and focus handling on the actual button. Put
// reveal inside the swap: the SDK can wrap the label when its text changes.
type Props=ComponentProps<typeof GlassButton>&{reveal?:ReactNode}
export function Control({className='',children,reveal,...props}:Props){
 const classes=className.split(' ')
 const size=classes.includes('lg')?'lg':classes.includes('sm')?'sm':'md'
 return <GlassButton size={size} material={classes.includes('primary')?'tinted':'clear'}
  className={className+' product-control'}
  onTransitionRun={reveal?e=>{if(e.propertyName==='width')followGlass(e.currentTarget.parentElement??e.currentTarget)}:undefined}
  {...props}>
   {reveal?<GlassReveal word={reveal} shown={false} keep>{children}</GlassReveal>:children}
 </GlassButton>
}

// Give each action its own glass while retaining GlassButtonGroupItem's
// reveal timing, including the short hold after a finger lifts.
type RevealProps=Pick<Props,'children'|'className'|'id'|'disabled'|'onClick'|'aria-pressed'|'title'|'aria-description'> & {label:string}
export function RevealAction({label,className='',...props}:RevealProps){
 const [touching,setTouching]=useState(false)
 const timer=useRef(0)
 useEffect(()=>()=>clearTimeout(timer.current),[])
 return <Control {...props} className={'sm reveal dashboard-action transition-[padding] '+GLASS_REVEAL+' '+className}
   aria-label={label} reveal={label} data-touch-label={touching||undefined}
   onPointerEnter={event=>{
    if(event.pointerType!=='touch'||props.disabled)return
    clearTimeout(timer.current)
    setTouching(true)
   }}
   onPointerLeave={event=>{
    if(event.pointerType==='touch')timer.current=window.setTimeout(()=>setTouching(false),1200)
   }}/>
}

// Nested groups let the kit keep one keyboard toolbar while painting an
// independent surface for each action, including its own hover and press.
export function CardToolbar({children,className='',label}:{children:ReactNode,className?:string,label:string}){
 return <GlassButtonGroup className={'card-toolbar '+className} aria-label={label}>
  {Children.map(children,child=>child&&<GlassButtonGroup size="sm">{child}</GlassButtonGroup>)}
 </GlassButtonGroup>
}
