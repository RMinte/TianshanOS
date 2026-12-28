import {DialogActions,DialogClose} from './DialogFrame'
import {homeWidth} from './HomeDialog'
import {useMemo,useState,useSyncExternalStore} from 'react'
import {flushSync} from 'react-dom'
import {GlassDialog,GlassDialogContent,GlassDialogTitle,GlassDialogFooter,GlassDialogClose} from '@/components/liquid-glass/glass-dialog'
import {GlassSearch} from '@/components/liquid-glass/glass-search'

type Variable={name:string,value?:unknown,type?:string,source_id?:string}
type Picker={
 home?:boolean,
 title:string,expression:boolean,hint?:string,choose:(name:string)=>void,open:boolean,serial:number,
 rows?:Variable[],failure?:{message:string,details?:string}
}
let current:Picker|null=null, serial=0
const listeners=new Set<()=>void>()
function subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
function publish(next:Picker|null){
 current=next
 flushSync(()=>listeners.forEach(fn=>fn()))
}
export function closeVariables(id=current?.serial){
 if(current&&current.serial===id&&current.open)publish({...current,open:false})
}
export async function pickVariable(props:Pick<Picker,'title'|'expression'|'hint'|'choose'>,load:()=>Promise<Variable[]>){
 const id=++serial
 publish({...props,home:!!document.querySelector('#widget-edit-modal'),serial:id,open:true})
 const active=()=>current?.open&&current.serial===id
 try{
  const rows=await load()
  if(active())publish({...current!,rows})
 }catch(error){
  if(active())publish({...current!,failure:describeFailure({op:'variable.list',error,endpoint:'automation.variables.list',write:false})})
 }
}
declare function describeFailure(spec:object):{message:string,details?:string}
function showValue({value}:Variable){
 if(value===undefined)return '-'
 const text=String(value)
 return text.length>30?text.slice(0,30)+'...':text
}
const cols={'--cols':'minmax(max-content,1.4fr) minmax(max-content,1fr) minmax(max-content,.8fr)'} as React.CSSProperties
function PickerDialog({model:m}:{model:Picker}){
 const [query,setQuery]=useState('')
 const [expanded,setExpanded]=useState(new Set<string>())
 const [filter,setFilter]=useState<string|null>(null)
 const groups=useMemo(()=>{
  const map=new Map<string,Variable[]>()
  for(const row of m.rows||[]){
   const key=row.source_id||'_system'
   if(!map.has(key))map.set(key,[])
   map.get(key)!.push(row)
  }
  return [...map].map(([value,rows])=>({value,rows,label:value==='_system'?t('automation.systemVariables'):value}))
 },[m.rows])
 const layers=useMemo(()=>groups.map(({value,label,rows})=>({value,label,
  icon:<svg aria-hidden="true" className="i"><use href={value==='_system'?'#ri-dashboard-3-line':'#ri-broadcast-line'}/></svg>,
  items:rows.map(row=>({value:row.name,label:row.name,description:showValue(row)+' · '+(row.type||'-')}))
 })),[groups])
 function select(name:string){
  if(current?.serial!==m.serial||!current.open)return
  closeVariables(m.serial)
  m.choose(name)
 }
 return <GlassDialog open={m.open} onOpenChange={open=>{if(!open)closeVariables(m.serial)}}
  onOpenChangeComplete={open=>{if(!open&&current?.serial===m.serial)publish(null)}}>
  <GlassDialogContent id="variable-select-modal" initialFocus="input" className={m.home?'home-dialog':undefined}
    style={m.home?homeWidth('form'):{width:'min(660px, calc(100% - 2rem))'}}>
   <GlassDialogTitle>{m.title}</GlassDialogTitle>
   <div className="min-h-0 overflow-y-auto">
    <div id="var-search" className="search-field">
     <GlassSearch label={t('automation.searchVariable')} placeholder={t('automation.searchVariable')} layers={layers}
      onAction={item=>select(item.value)} onLayerChange={setFilter} empty={t('automation.noVariablesAvailable')}
      onQueryChange={next=>{setQuery(next);setExpanded(new Set())}}/>
    </div>
    {!m.rows?<div id="variable-select-loading" className="t-note">{m.failure?
     <span className="form-error" title={m.failure.details}>{m.failure.message}</span>:t('automation.loadingVariables')}</div>:
     !m.rows.length?<div id="variable-select-empty">{t('automation.noVariablesAvailable')}{m.hint}</div>:
     <div id="variable-select-list" className="mt-3 max-h-[400px] overflow-auto">
      {groups.map(({value,label,rows})=>{
       if(filter&&filter!==value)return null
       const matches=query?rows.filter(v=>v.name.toLowerCase().includes(query.toLowerCase())):rows
       if(!matches.length)return null
       const open=!!query!==expanded.has(value)
       return <div key={value} className="var-group" data-source={value}>
        <button type="button" className="dis var-group-header w-full" aria-expanded={open}
         onClick={()=>setExpanded(prev=>{const next=new Set(prev);if(!next.delete(value))next.add(value);return next})}>
         <span className="var-group-arrow" aria-hidden="true" style={{transform:open?'rotate(90deg)':''}}>›</span>
         <span title={String(rows.length)}>{label}</span>
        </button>
        <div className="var-group-items data-table" style={cols} hidden={!open}>
         <div className="tr th" style={cols}><div>{t('common.variable')}</div><div>{t('sshPage.varTableValue')}</div><div>{t('common.type')}</div></div>
         {matches.map((v,i)=><button type="button" className="tr var-select-item w-full text-left" key={v.name+i}
          style={cols} data-name={v.name} data-source={value} onClick={()=>select(v.name)}>
          <span className="mono">{m.expression?'$'+'{'+v.name+'}':v.name}</span><span>{showValue(v)}</span><span>{v.type||'-'}</span>
         </button>)}
        </div>
       </div>
      })}
     </div>}
   </div>
   {m.home?<GlassDialogFooter className="home-footer shrink-0"><GlassDialogClose variant="solid">{t('common.close')}</GlassDialogClose></GlassDialogFooter>:
    <DialogActions><DialogClose variant="solid">{t('common.close')}</DialogClose></DialogActions>}
  </GlassDialogContent>
 </GlassDialog>
}
export function Variables(){
 const model=useSyncExternalStore(subscribe,()=>current)
 return model&&<PickerDialog key={model.serial} model={model}/>
}
