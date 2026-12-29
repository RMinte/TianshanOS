import {Children,Fragment,isValidElement,useLayoutEffect,useRef,useState,type ComponentProps,type ReactNode} from 'react'
import {flushSync} from 'react-dom'
import {GlassSelect} from '@/components/liquid-glass/glass-select'

// Stretch draws the glass and its shadow with the same bounds. Clip the
// list to those bounds before paint, including when the menu opens upwards.
document.addEventListener('toggle',event=>{
 const popup=event.target
 if(event.newState!=='open'||!(popup instanceof HTMLElement)||!popup.matches('[data-glass-popup][data-slot=select-content]'))return
 if(!popup.closest('dialog,[role=dialog],[role=alertdialog],.sheet'))return
 const shadow=popup.querySelector<HTMLElement>(':scope > [data-glass-card-shadow]')
 const list=popup.querySelector<HTMLElement>(':scope > [role=listbox]')
 if(!shadow||!list)return
 const release=()=>{
  popup.removeEventListener('beforetoggle',release)
  bounds.disconnect()
  list.style.transform=''
  list.style.removeProperty('--glass-clip')
 }
 const bounds=new ResizeObserver(()=>{
  // Unmounting an open popup removes its box without a beforetoggle.
  if(!shadow.isConnected)return release()
  const {top,right,bottom,left,borderRadius}=shadow.style
  if(!top)return
  // Keep the first row whole as the top edge rises. The list sits 6px
  // inside the surface, and its clip moves with the translated list.
  const y=Math.max(0,parseFloat(top))
  list.style.transform=y?`translateY(${y}px)`:''
  list.style.setProperty('--glass-clip',`inset(0 ${right} calc(${bottom} + ${y}px) ${left} round calc(${borderRadius} - 6px))`)
 })
 bounds.observe(shadow)
 popup.addEventListener('beforetoggle',release)
},true)

type Option={value:string,label:string,disabled?:boolean,group?:string,effect?:string}
type Replacement={options?:Option[],value?:string,disabled?:boolean}
type Props=Omit<ComponentProps<'select'>,'multiple'|'ref'|'value'|'defaultValue'>&{value?:string|number,defaultValue?:string|number}
const bindings=new WeakMap<HTMLSelectElement,(next:Replacement)=>void>()
export function configureChoice(select:HTMLSelectElement,next:Replacement){
 const apply=bindings.get(select)
 if(!apply)throw Error('Unmounted choice field: '+select.id)
 flushSync(()=>apply(next))
}
function parse(children:ReactNode,group?:string):Option[]{
 const options:Option[]=[]
 Children.forEach(children,node=>{
  if(!isValidElement<{children?:ReactNode,value?:number|string,disabled?:boolean,label?:string}>(node))return
  const props=node.props
  if(node.type===Fragment||node.type==='optgroup')options.push(...parse(props.children,props.label??group))
  else if(node.type==='option'){
   const label=Children.toArray(props.children).join('')
   options.push({label,value:String(props.value??label),group,disabled:props.disabled})
  }
 })
 return options
}
// The native field is only the form value and validation target. Both the
// optical menu and its serialized options use the same React choices.
export function ChoiceField({children,value,defaultValue,onChange,className,style,disabled,...props}:Props){
 const input=useRef<HTMLSelectElement>(null)
 const [state,set]=useState<Replacement>({value:defaultValue===undefined?undefined:String(defaultValue)})
 const options=state.options??parse(children)
 const wanted=String(value??state.value??'')
 const selected=options.find(o=>o.value===wanted)??options.find(o=>!o.disabled)
 const current=selected?.value??''
 const locked=state.disabled??disabled
 const label=props['aria-label']||props.title||t('common.type')
 useLayoutEffect(()=>{
  const field=input.current!
  bindings.set(field,next=>set(previous=>({...previous,...next})))
  return ()=>{bindings.delete(field)}
 },[])
 const choose=(next:string|null)=>{
  const field=input.current
  if(!field||field.disabled||next===null||next===current)return
  field.value=next
  field.dispatchEvent(new Event('change',{bubbles:true}))
 }
 return <span className="choice-field" style={style}>
  <select {...props} aria-hidden="true" tabIndex={-1} hidden className={className} disabled={locked} value={current} ref={input}
   onChange={e=>{const next=e.currentTarget.value;set(previous=>({...previous,value:next}));onChange?.(e)}}>
   {options.map(o=><option key={o.value} value={o.value} data-effect={o.effect} disabled={o.disabled}>{o.label}</option>)}
  </select>
  <GlassSelect className="!w-full min-w-0" label={label} options={options} value={current} placeholder={selected?.label}
   onValueChange={choose} disabled={locked||!options.length}/>
 </span>
}
