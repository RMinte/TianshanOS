import {useLayoutEffect,useRef,useState,type KeyboardEvent} from 'react'
import {flushSync} from 'react-dom'
import {GlassInput} from '@/components/liquid-glass/glass-input'

type ToggleProps={id?:string,target:string,label:string,visible:boolean,change:(value:boolean)=>void}
export function PasswordToggle({id,target,label,visible,change}:ToggleProps){
 function toggle(){
  const input=document.getElementById(target) as HTMLInputElement
  const {selectionStart,selectionEnd}=input
  flushSync(()=>change(!visible))
  input.focus({preventScroll:true})
  input.setSelectionRange(selectionStart,selectionEnd)
 }
 return <button type="button" id={id} className="pwt" aria-pressed={visible} aria-controls={target} title={label} aria-label={label} onClick={toggle}>
  <svg className="i" aria-hidden="true"><use href={visible?'#ri-eye-off-line':'#ri-eye-line'}/></svg>
 </button>
}

type Props={id:string,placeholder:string,account?:boolean,label?:string,name?:string,required?:boolean,
 autoComplete?:string,minLength?:number,maxLength?:number,size?:'sm'|'md'}
export function PasswordField({id,placeholder,account=false,label,name,required,autoComplete,minLength,maxLength,size='md'}:Props){
 const [visible,reveal]=useState(false)
 const [caps,mark]=useState(false)
 const host=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>{
  const input=host.current?.querySelector('input')
  if(!input)return
  const reset=()=>{mark(false);reveal(false)}
  input.addEventListener('reset-password-field',reset)
  return ()=>input.removeEventListener('reset-password-field',reset)
 },[])
 const hint=t(visible?'password.hide':'password.show')
 const check=(event:KeyboardEvent)=>mark(event.getModifierState('CapsLock'))
 return <div ref={host} className={'pwf'+(caps?' caps-on':'')} onKeyUp={check} onKeyDown={check} onBlur={()=>mark(false)}>
  <GlassInput type={visible?'text':'password'} autoComplete={autoComplete||(account?'new-password':'off')} clearLabel={t('common.clear')}
   size={size} placeholder={placeholder} className="w-full" id={id} name={name} minLength={minLength} maxLength={maxLength}
   required={required??!account} aria-label={label||placeholder}
   start={caps?<span className="pw-caps" role="img" aria-label={t('password.capsLockOn')} title={t('password.capsLockOn')}>
    <svg className="i" aria-hidden="true"><use href="#ri-arrow-up-circle-line"/></svg>
   </span>:undefined}
   end={<PasswordToggle target={id} visible={visible} label={hint} change={reveal}/>}/>
 </div>
}
