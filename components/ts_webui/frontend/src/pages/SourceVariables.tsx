import {SheetLayer} from '../SheetLayer'
import {clientActions} from '../actions'
import {createPortal} from 'react-dom'
import {useLayoutEffect,useRef} from 'react'
import {GlassButton} from '@/components/liquid-glass'
import {model} from '../model'

type Variable={name:string,type?:string,value:unknown,updated:string}
type Snapshot={title:string,rows?:Variable[],message?:string,error?:boolean}
const state=model<Snapshot>({title:''})
export const variableSheet=state.update

function Value({value,type}:Variable){
 if(value==null)return <span className="null-value">null</span>
 if(type==='number'){
  const number=parseFloat(String(value))
  if(!Number.isNaN(number))return <span className="number-value">{number%1===0?number:number.toFixed(2)}</span>
 }
 if(type==='boolean')return <span className={value?'bool-true':'bool-false'}><svg className="i"><use href={value?'#ri-check-line':'#ri-close-line'}/></svg> {value?'true':'false'}</span>
 const string=type==='string'
 const raw=string?String(value):JSON.stringify(value)
 const limit=string?50:60
 const title=raw.length>limit?raw:undefined
 const display=title?raw.slice(0,limit-3)+'...':raw
 return string?<span className="string-value" title={title}>"{display}"</span>:<code title={title}>{display}</code>
}
export function SourceVariables(){
 const {title,rows,message,error}=state.useValue()
 const close=useRef<HTMLButtonElement>(null)
 useLayoutEffect(()=>{
  if(!title)return
  const previous=document.activeElement
  close.current?.focus()
  return ()=>{if(previous instanceof HTMLElement&&previous.isConnected)previous.focus()}
 },[title])
 if(!title)return null
 return createPortal(<SheetLayer cancel=".sf button" id="source-variables-modal" className="modal show" aria-label={title}>
  <div className="sheet m-float" style={{width:660}}>
   <div className="sh"><span className="st">{title}</span></div>
   <div className="sb">
    <div className="card" id="source-variables-body" style={{padding:0,background:'var(--fill)'}}>
     {rows?<div className="data-table" style={{'--cols':'minmax(max-content,1.4fr) minmax(max-content,.8fr) minmax(max-content,1fr) minmax(max-content,1fr)'} as React.CSSProperties}>
      <div className="tr th">{[t('sshPage.varTableName'),t('sshPage.varTableType'),t('sshPage.varTableValue'),t('sshPage.varTableUpdated')].map(label=><div key={label}>{label}</div>)}</div>
      {rows.map((v,i)=><div className="tr" key={v.name+i}><div><span className="mono">{v.name}</span></div>
       <div>{v.type||'-'}</div><div><Value {...v}/></div><div>{v.updated}</div></div>)}
     </div>:<div className="tr table-message" style={{borderTop:0,color:error?undefined:'var(--ink-3)'}}>
      {error?<span className="form-error">{message}</span>:message||t('common.loading')}
     </div>}
    </div>
   </div>
   <div className="sf"><GlassButton ref={close} size="lg" className="primary" material="tinted" onClick={clientActions.closeSourceVariablesModal}>{t('common.close')}</GlassButton></div>
  </div>
 </SheetLayer>,document.body)
}
