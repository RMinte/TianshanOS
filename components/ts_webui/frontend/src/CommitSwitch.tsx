import {useLayoutEffect,useRef,useState} from 'react'
import {Switch} from './ThemeControls'

type Props={
 value:boolean, name:string, disabled:boolean, commit:(next:boolean)=>unknown,
 id?:string, className?:string, labelSide?:'left'|'right', title?:string
}

// The glass moves immediately. After the operation, only the device's
// confirmed value can keep it there, including when the prop didn't change.
export function CommitSwitch({value,name,disabled,commit,id,className='',labelSide,title}:Props){
 const [busy,setBusy]=useState(false)
 const [revision,reset]=useState(0)
 const current=useRef(value)
 current.current=value
 const ref=useRef<HTMLSpanElement>(null)
 useLayoutEffect(()=>{
  if(title){
   const button=ref.current?.querySelector<HTMLElement>('[role=switch]')
   if(button)button.title=title
  }
 },[revision,title])
 return <span id={id} className={('rule-switch '+className).trim()} ref={ref}>
  <Switch key={revision} size="sm" checked={value} label={name} labelSide={labelSide} disabled={disabled||busy}
   onChange={async next=>{
    if(disabled||busy||next===value)return
    setBusy(true)
    try{await commit(next)}finally{
     if(current.current!==next)reset(n=>n+1)
     setBusy(false)
    }
   }}/>
 </span>
}
