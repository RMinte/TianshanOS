import {Checkbox,Switch} from './ThemeControls'
import {useLayoutEffect,useRef,useState,type ComponentProps} from 'react'
import {flushSync} from 'react-dom'

const fields=new WeakMap<HTMLInputElement,(next:boolean)=>void>()
export function setChecked(input:HTMLInputElement,value:boolean){
 const change=fields.get(input)
 input.checked=value
 if(change)flushSync(()=>change(value))
}
type Props=Omit<ComponentProps<'input'>,'type'|'role'|'ref'|'checked'> & {box?:boolean}
export function BooleanField({defaultChecked=false,box=false,onChange,disabled,title,...props}:Props){
 const [checked,set]=useState(!!defaultChecked)
 const input=useRef<HTMLInputElement>(null)
 useLayoutEffect(()=>{
  const element=input.current!
  fields.set(element,set)
  return ()=>{fields.delete(element)}
 },[])
 const Toggle=box?Checkbox:Switch
 return <span className="rule-switch boolean-field" title={title}>
  <input ref={input} {...props} type="checkbox" hidden aria-hidden="true" tabIndex={-1} disabled={disabled}
   defaultChecked={defaultChecked} onChange={event=>{set(event.target.checked);onChange?.(event)}}/>
  <Toggle size="sm" label={props['aria-label']||title||''} disabled={disabled} checked={checked} onChange={value=>{
   const field=input.current
   if(field&&!field.disabled&&field.checked!==value)field.click()
  }}/>
 </span>
}
