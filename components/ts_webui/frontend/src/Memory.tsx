import {clientActions} from './actions'
import {useState,type ReactNode} from 'react'
import {inspection} from './Inspection'
import {InfoTip} from './InfoTip'
import './memory.css'
type Pool=Partial<Record<string,number>>
type Task={name:string,state:string,priority:number,stack_alloc?:number,stack_used?:number,stack_hwm?:number,stack_usage_pct?:number,cpu_percent?:number}
type Memory={
 dram?:Pool,psram?:Pool,dma?:Pool,static?:Pool,iram?:Pool,rtc?:Pool,nvs?:Pool,caps?:Pool,history?:Pool,
 tasks?:Task[],tips?:string[],task_count?:number,total_stack_allocated?:number
}
const label=(key:string)=>t('memoryPage.'+key)
function bytes(value=0,short=false){
 if(value>=1048576)return (value/1048576).toFixed(short?1:2)+' MB'
 if(value>=1024)return (value/1024).toFixed(short?0:1)+' KB'
 return value+' B'
}
const severity=(value:number)=>value>=95?'bad':value>=85?'warn':''
function Bar({value=0}:{value?:number}){
 return <div className="bar"><i className={severity(value)} style={{width:Math.max(0,Math.min(100,value))+'%'}}/></div>
}
function Gauge({name,used,total,pct=0}:{name:string,used:string,total:string,pct?:number}){
 return <div className="memory-gauge">
  <div className="memory-reading num">
   <span>{name}</span>
   <span>{used} <span className="t-label">/ {total}</span></span>
   <span className={severity(pct)}>{+pct.toFixed(1)}%</span>
  </div>
  <Bar value={pct}/>
 </div>
}
function poolGauge(name:string,pool:Pool){
 const used=bytes(pool.used,true),total=bytes(pool.total,true)
 return <Gauge name={name} used={used.split(' ')[1]===total.split(' ')[1]?used.split(' ')[0]:used} total={total} pct={pool.used_percent}/>
}
function section(title:string,content:ReactNode,info?:ReactNode){
 return <section>
  <div className="memory-heading">
   <h3 className="t-section">{title}</h3>
   {info&&<InfoTip label={title}><div className="memory-help">{info}</div></InfoTip>}
  </div>
  {content}
 </section>
}
function grid(head:string[],rows:(string|number)[][]){
 const labels=head.map(label)
 return <table className={'memory-table'+(head.length>3?' memory-wide':'')}>
  <thead><tr>{labels.map(name=><th scope="col" key={name}>{name}</th>)}</tr></thead>
  <tbody>{rows.map(([name,...values])=><tr key={name}>
   <th scope="row">{name}</th>
   {values.map((value,i)=><td key={labels[i+1]} data-label={labels[i+1]}>{value}</td>)}
  </tr>)}</tbody>
 </table>
}
function definitions(rows:[string,string][]){
 return <dl>{rows.map(([name,desc])=><div key={name}><dt>{name}</dt><dd>{desc}</dd></div>)}</dl>
}
function pairs(rows:[string,ReactNode][]){
 return <div className="memory-pairs">{rows.map(([name,value])=><div className="kv" key={name}>
  <span>{name}</span><span>{value??'-'}</span>
 </div>)}</div>
}
const states=['Running','Ready','Blocked','Suspended','Deleted']
const lamps=['ok','ready','warn','','bad']
const columns={stack_alloc:'allocStack',stack_used:'usedStack',stack_hwm:'remainStack',stack_usage_pct:'usage',priority:'priority',state:'state',cpu_percent:'cpu'}
type Key=keyof typeof columns
let preference:{key:Key,ascending:boolean}={key:'stack_hwm',ascending:true}
function measure(text:string,level:string){
 return <span className={'num-cell '+level}><span>{text}</span><span className="num-lamp" aria-hidden="true"/></span>
}
function Tasks({tasks,total,count}:{tasks:Task[],total?:number,count?:number}){
 const [order,setOrder]=useState(preference)
 function sort(key:Key){
  preference={key,ascending:key!==order.key||!order.ascending}
  setOrder(preference)
 }
 const value=(task:Task)=>order.key==='state'?(states.includes(task.state)?states.indexOf(task.state):5):task[order.key]||0
 const rows=[...tasks].sort((a,b)=>(value(a)-value(b))*(order.ascending?1:-1))
 const cpu=tasks[0]?.cpu_percent!==undefined
 return <>
  <div className="task-legend" aria-label={label('state')}>{states.map((s,i)=><span className="task-legend-item" key={s}>
   <span className={'task-lamp '+lamps[i]}/>{clientActions.userStateLabel(s)}</span>)}</div>
  <table className="memory-table memory-wide mtable" id="task-memory-table">
   <thead><tr><th>{label('taskName')}</th>
    {(Object.keys(columns) as Key[]).map(key=>key==='cpu_percent'&&!cpu?null:
     <th key={key} data-sort={key} className={'sortable cursor-pointer '+(key==='state'?'ctr-col':'num-col')}
      aria-sort={order.key!==key?'none':order.ascending?'ascending':'descending'} onClick={()=>sort(key)}>
       <button type="button">{label(columns[key])} {order.key!==key?'⇅':order.ascending?'↑':'↓'}</button>
     </th>)}
   </tr></thead>
   <tbody id="task-table-body">{rows.map((task,index)=>{
    const hwm=task.stack_hwm||0,pct=task.stack_usage_pct,description=clientActions.userStateLabel(task.state)
    return <tr key={task.name+index}>
     <td className="mono" title={task.name}>{task.name}</td>
     <td className="num-col" data-label={label(columns.stack_alloc)}>{task.stack_alloc==null?'-':bytes(task.stack_alloc)}</td>
     <td className="num-col" data-label={label(columns.stack_used)}>{task.stack_used==null?'-':bytes(task.stack_used)}</td>
     <td className="num-col" data-label={label(columns.stack_hwm)}>{measure(bytes(hwm),hwm<256?'bad':hwm<512?'warn':'')}</td>
     <td className="num-col" data-label={label(columns.stack_usage_pct)}>{measure(pct==null?'-':pct+'%',(pct||0)>=90?'bad':(pct||0)>=75?'warn':'')}</td>
     <td className="num-col" data-label={label(columns.priority)}>{task.priority}</td>
     <td className="ctr-col"><span className={'task-lamp '+(lamps[states.indexOf(task.state)]||'')} title={description} aria-label={description}/></td>
     {cpu&&<td className="num-col" data-label={label(columns.cpu_percent)}>{task.cpu_percent===undefined?'-':task.cpu_percent+'%'}</td>}
    </tr>
   })}</tbody>
  </table>
  {!!total&&pairs([[label('taskStackTotal'),bytes(total)],[label('totalTaskCount'),count]])}
 </>
}
function MemoryBody({data:d}:{data:Memory}){
 const {dram={},psram={},dma={},static:rom={},iram={},rtc={},nvs={},caps={},tips=[],tasks=[]}=d
 const heap=(name:string,p:Pool)=>[name,bytes(p.largest_block),(p.fragmentation||0).toFixed(1)+'%',p.alloc_blocks||'-',p.free_blocks||'-',bytes(p.min_free_ever)]
 const heaps=[heap('DRAM',dram)]
 if(psram.total)heaps.push(heap('PSRAM',psram))
 if(dma.total)heaps.push(['DMA',bytes(dma.largest_block),'-','-','-','-'])
 const cap=(name:string,prefix:string)=>[label(name),bytes(caps[prefix+'_free']),bytes(caps[prefix+'_total']),label(name+'Desc')]
 const capRows=[cap('cap8bit','d8'),cap('cap32bit','d32'),cap('capDefault','default')]
 if(dma.total)capRows.push([label('capDma'),bytes(dma.free),bytes(dma.total),label('capDmaDesc')])
 const tipLabels:Record<string,string>={dram_fragmented:'dramFragmented',psram_sufficient:'psramSufficient',dram_low:'dramLow',psram_low:'psramLow'}
 const fixed:[string,string,string][]=[
    ['.data',bytes(rom.data_size),label('dataDesc')],['.bss',bytes(rom.bss_size),label('bssDesc')],
    ['.rodata',bytes(rom.rodata_size),label('rodataDesc')],[label('dramStaticTotal'),bytes(rom.total_dram_static),label('staticDataBss')]]
 return <div className="memory-report">
  <div className="memory-gauges">{poolGauge('DRAM',dram)}{!!psram.total&&poolGauge('PSRAM',psram)}</div>
  {section(label('heapShort'),grid(['typeCol','largestBlock','fragmentation','allocBlocks','freeBlocks','minFreeEver'],heaps))}
  {section(label('staticMemory'),pairs(fixed.map(([name,value])=>[name,value])),definitions(fixed.map(([name,,desc])=>[name,desc])))}
  {section(label('iramTitle'),pairs([[label('codeSection'),bytes(iram.text_size)],[label('heapTotal'),bytes(iram.heap_total)],[label('heapFree'),bytes(iram.heap_free)]]))}
  {!!rtc.total_available&&section(label('rtcMemory'),
   <Gauge name={label('rtcUsed')} used={bytes(rtc.total_used)} total={bytes(rtc.total_available)} pct={(rtc.total_used||0)/rtc.total_available*100}/>)}
  {section(label('memCapability'),grid(['capType','free','total'],capRows.map(row=>row.slice(0,3))),
    definitions(capRows.map(([name,,,desc])=>[name,desc])))}
  {!!nvs.total_entries&&section(label('nvsStorage'),<>
   <Gauge name={label('usedEntries')} used={String(nvs.used_entries??'-')} total={String(nvs.total_entries)} pct={nvs.used_percent}/>
   {pairs([[label('freeEntries'),nvs.free_entries],[label('namespaceCount'),nvs.namespace_count]])}
  </>)}
  {!!tips.length&&section(label('optimizationTips'),tips.map((tip,i)=>{
   const [level,msg]=tip.split(':')
   return <div key={i} className={'state '+(level==='critical'?'bad':level==='warning'?'warn':'')}>{tipLabels[msg]?label(tipLabels[msg]):msg}</div>
  }))}
  {!!tasks.length&&section(label('taskStackUsage')+' ('+t('memoryPage.taskCountLabel',{count:tasks.length})+')',
    <Tasks tasks={tasks} total={d.total_stack_allocated} count={d.task_count}/>,
    <><p>{label('stackHint')}</p><p>{label('clickToSort')}</p></>)}
  {section(label('runtimeStats'),pairs([[label('historyMinFreeHeap'),bytes(d.history?.min_free_heap_ever)],[label('currentTaskCount'),d.task_count||0]]))}
 </div>
}
export const memory=inspection<Memory>('memory-detail',720,'memory.load','memoryPage.loadFailed',data=><MemoryBody data={data}/>)
