import {createPortal} from 'react-dom'
import {useEffect,useRef,useState} from 'react'
import {clientActions} from './actions'
import {GlassButton} from '@/components/liquid-glass'
import {model} from './model'

type Problem={text:string,details?:string}
type FieldProblem={target:HTMLElement,host:HTMLElement,text:string}
const issues=model<Partial<FieldProblem>>({})
const notes=model<Record<string,Problem|undefined>>({})
export function editorNotice(id:string,text?:string,details?:string){
 notes.update({[id]:text?{text,details}:undefined})
}
function ErrorDetails({details}:{details:string}){
 const [feedback,set]=useState('')
 const text=useRef<HTMLPreElement>(null)
 async function copy(){
  try{await clientActions.copyTextToClipboard(details);set(t('toast.copiedDetails'))}
  catch{set(t('toast.copyFallback'));text.current?.focus()}
 }
 return <details>
  <summary>{t('failure.details.show')}</summary>
  <pre tabIndex={0} ref={text}>{details}</pre>
  <GlassButton size="sm" onClick={copy}>{feedback||t('common.copy')}</GlassButton>
 </details>
}
export function EditorNotice({id}:{id:string}){
 const item=notes.useValue()[id]
 return item?<ReadNotice {...item}/>:null
}
export function ReadNotice(item:Problem){
 return <div className="t-note configuration-edit-note">
  <span role="status">{item.text}</span>
  {item.details&&<ErrorDetails key={item.details} details={item.details}/>}
 </div>
}
export function formIssue(issue:FieldProblem|null){
 const previous=issues.read().target
 if(previous){previous.classList.remove('err');previous.removeAttribute('aria-invalid')}
 if(issue){
  issue.target.classList.add('err')
  issue.target.setAttribute('aria-invalid','true')
 }
 issues.update(issue)
}
export function FormFeedback(){
 const {host,target,text}=issues.useValue()
 useEffect(()=>{
  if(!target)return
  const clear=()=>{if(issues.read().target===target)formIssue(null)}
  target.addEventListener('input',clear)
  target.addEventListener('change',clear)
  return ()=>{target.removeEventListener('input',clear);target.removeEventListener('change',clear)}
 },[target])
 return host&&text?createPortal(<small role="alert" className="form-error fe-msg lg-err-pill">{text}</small>,host):null
}
