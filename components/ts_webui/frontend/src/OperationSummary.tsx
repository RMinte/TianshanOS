import {GlassButton} from '@/components/liquid-glass'
import {model} from './model'

type Summary={seq:number,text:string}
const summary=model<Partial<Summary>>({})

export function operationSummary(next:Summary|null){
 if(next||summary.read().seq!==undefined)summary.update(next)
}

export function appendSummary(seq:number,line:string){
 const current=summary.read()
 if(seq===current.seq)summary.update({text:current.text+'\n'+line})
}

export function OperationSummary(){
 const {text,seq}=summary.useValue()
 return text?<div id="operation-summary" className="op-summary" role="status" data-summary-seq={seq}>
  <div className="op-summary-text">{text}</div>
  <GlassButton size="sm" className="!px-2" aria-label={t('common.close')} onClick={()=>operationSummary(null)}>
   <svg className="i" aria-hidden="true"><use href="#ri-close-line"/></svg>
  </GlassButton>
 </div>:null
}
