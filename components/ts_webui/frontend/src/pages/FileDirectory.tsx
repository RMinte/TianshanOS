import {SelectAll} from './FileSelection'
import {BooleanField} from '../BooleanField'
import {flushSync} from 'react-dom'
import {useLayoutEffect,useState,type CSSProperties} from 'react'
import {GlassButton,GlassButtonGroup,GlassButtonGroupItem} from '@/components/liquid-glass'
import {model} from '../model'
type Entry={path:string,name:string,type:string,size?:number,sizeText:string,selected:boolean,selectable:boolean,
 meta:{icon:string,cls:string,badge?:string,badgeCls?:string},image:boolean,large:boolean,disabled:boolean,
 open?:()=>void,preview?:()=>void,rename?:()=>void,remove?:()=>void,download?:()=>void,
 select:(box:HTMLInputElement)=>void,retry:(button:HTMLElement)=>void}
type Action={id?:string,className?:string,path?:string,primary?:boolean,icon?:string,key?:string,label:string,disabled?:boolean,run:()=>void}
type Notice={title:string,sep?:string,desc?:string,icon?:string,tone?:string,card?:boolean,chips?:string[],permission?:string,warning?:string,actions?:Action[]}
type Directory={rows:Entry[],gallery:boolean,all:(box:HTMLInputElement)=>void}
type Volume={path:string,open:boolean,toggle:(open:boolean)=>void,refresh:()=>void,rows?:Entry[],note?:string}
const sd=model<{view?:Notice|Directory|null}>({})
const flash=model<Partial<Volume>>({})
const summary=model<{text?:string,seq?:number}>({})
export function setDirectory(view?:Notice|Directory|null){sd.update({view})}
export function blockDirectoryWrites(disabled:boolean){
 const {view}=sd.read()
 if(!view)return
 if('rows' in view){
  if(view.rows.some(r=>r.disabled!==disabled))setDirectory({...view,rows:view.rows.map(r=>({...r,disabled}))})
 }else if(view.actions?.some(a=>a.className?.match(/^btn-(create-missing|empty-upload|fill-shortcut)$/))){
  setDirectory({...view,actions:view.actions.map(a=>({...a,disabled}))})
 }
}
export const setFlash=flash.update
export const operationSummary=summary.update
export function appendSummary(seq:number,line:string){
 const current=summary.read()
 if(seq===current.seq)operationSummary({text:current.text+'\n'+line})
}
const icon=(name:string)=><svg className="i" aria-hidden="true"><use href={'#'+name}/></svg>
export function OperationSummary(){
 const {text,seq}=summary.useValue()
 return text?<div id="operation-summary" className="op-summary" role="status" data-summary-seq={seq}>
  <div className="op-summary-text">{text}</div>
  <GlassButton size="sm" className="!px-2" aria-label={t('common.close')} onClick={()=>operationSummary(null)}>{icon('ri-close-line')}</GlassButton>
 </div>:null
}
function Empty({title,desc,sep,icon:glyph,tone,card,chips,warning,permission,actions}:Notice){
 return <div className={'files-empty'+(card?' sd-empty-state':'')}>
  <div className={'files-empty-ico '+(tone||'')}>{glyph?icon(glyph):<span className="spin" aria-hidden="true"/>}</div>
  <div className="files-empty-title">{title}{sep&&<span className="sr-only">{sep}</span>}</div>
  {chips&&<div className="sd-hw-pill">{chips.map((c,i)=><span className={'sd-hw-chip'+(i===2?' mono':'')} key={i}>{c}</span>)}</div>}
  {desc&&<div className="files-empty-desc">{desc}</div>}
  {permission&&<div className="sd-empty-subnote">{permission}</div>}
  {warning&&<div className="sec-inline-note warn max-w-[440px] mt-1 text-left">{icon('ri-lock-line')}<span>{warning}</span></div>}
  {!!actions?.length&&<div className={card?'sd-empty-acts':'acts mt-1.5'}>{actions.map(a=>
   <GlassButton size="sm" key={a.label} id={a.id} className={(a.className||'')+(a.primary?' primary':'')} material={a.primary?'tinted':'clear'} data-action={a.key}
    data-path={a.path} onClick={()=>a.run()} disabled={a.disabled}>{a.icon&&icon(a.icon)}{a.label}</GlassButton>)}</div>}
 </div>
}
function Check({row:r}:{row:Entry}){
 return <BooleanField box className="file-checkbox" data-path={r.path} defaultChecked={r.selected} disabled={!r.selectable}
  aria-label={r.name} onChange={e=>r.select(e.currentTarget)}/>
}
function Actions({row:r}:{row:Entry}){
 const items=[
  ['preview','files.quickLook','eye',r.preview,false],
  ['download','common.download','download',r.download,false],
  ['rename','files.renameFile','edit',r.rename,r.disabled],
  ['delete','common.delete','delete-bin',r.remove,r.disabled]
 ] as const
 if(!items.some(item=>item[3]))return null
 return <GlassButtonGroup size="sm" className="file-row-actions" aria-label={r.name}>
  {items.map(([key,label,glyph,run,disabled])=>run&&<GlassButtonGroupItem key={key} title={t(label)} aria-label={t(label)} disabled={disabled}
   className={'btn-'+key+(key==='delete'?' dg':'')} onClick={()=>run()}>{icon('ri-'+glyph+'-line')}</GlassButtonGroupItem>)}
 </GlassButtonGroup>
}
function attrs(r:Entry){return {'data-path':r.path,'data-name':r.name,'data-size':r.size??'','data-type':r.type}}
function Table({rows,all,system=false}:{rows:Entry[],all?:Directory['all'],system?:boolean}){
 const cols=system?'minmax(160px,1fr) minmax(max-content,96px) minmax(max-content,96px)':
  'minmax(max-content,24px) minmax(max-content,1fr) minmax(max-content,100px) minmax(max-content,148px)'
 return <div className="data-table" style={{'--cols':cols} as CSSProperties}>
  <div className="tr th">
   {!system&&<div>{all&&<SelectAll select={all}/>}</div>}
   <div>{t('files.name')}</div><div>{t('files.size')}</div><div className="act">{t('files.action')}</div>
  </div>
  {rows.map(r=>{
   const name=<span className="fn"><span className={'file-ico '+r.meta.cls}>{icon(r.meta.icon)}</span><span className="fn-label">{r.name}</span></span>
   return <div key={r.path} className={'tr file-row'+(system?' spiffs-row':'')} {...attrs(r)}>
    {!system&&<div><Check row={r}/></div>}
    <div className={'file-name'+(r.open?' clickable':'')} onClick={e=>{if(e.target===e.currentTarget)r.open?.()}}>
     {r.open?<button type="button" className="file-name-btn" onClick={()=>r.open?.()}>{name}</button>:name}
     {!system&&r.meta.badge&&<span className={'file-tag '+(r.meta.badgeCls||'')}>{r.meta.badgeCls==='managed'&&icon('ri-lock-line')}{r.meta.badge}</span>}
    </div>
    <div className="file-size-col">{r.sizeText}</div><div className="act"><Actions row={r}/></div>
   </div>
  })}
 </div>
}
const errors=new Map<string,()=>void>()
export function thumbError(path:string){flushSync(()=>errors.get(path)?.())}
function Tile({row:r}:{row:Entry}){
 const [status,set]=useState(r.large?'large':'auto')
 useLayoutEffect(()=>{errors.set(r.path,()=>set('failed'));return ()=>{errors.delete(r.path)}},[r.path])
 const failed=status==='failed'
 return <div className={'img-tile'+(r.selected?' selected':'')} {...attrs(r)} data-auto-thumb={r.large?'0':'1'}>
  <div className="img-stage" onClick={e=>{if(!(e.target as Element).closest('.img-tile-chk,button'))r.preview?.()}}>
   <div className="img-tile-chk"><Check row={r}/></div>
   <img className="img-thumb" alt={r.name}/>
   {status!=='auto'&&<div className="img-placeholder">
    {failed&&<span className="t-note">{t('filePage.previewLoadFailed')}</span>}
    <GlassButton size="sm" className={failed?'btn-retry-thumb':'btn-load-thumb'} onClick={e=>{e.stopPropagation();set('auto');r.retry(e.currentTarget)}}>
     {!failed&&icon('ri-eye-line')}{t(failed?'files.retry':'files.quickLook')}</GlassButton>
    {!failed&&<span className="t-note">{t('filePage.previewLargeImage')}</span>}
   </div>}
  </div>
  <div className="img-meta"><div className="img-name" title={r.name}>{r.name}</div><div className="img-sub">{r.sizeText}</div></div>
  <div className="img-tile-acts"><Actions row={r}/></div>
 </div>
}
function Entries({rows,gallery,all}:Directory){
 if(!gallery)return <Table rows={rows} all={all}/>
 const images=rows.filter(r=>r.image),others=rows.filter(r=>!r.image)
 return <>
  <div className="files-gallery-bar"><label className="files-gallery-select"><SelectAll select={all}/><span>{t('files.selectAll')}</span></label><span className="t-note">{rows.length}</span></div>
  {!!images.length&&<div className="files-grid">{images.map(r=><Tile key={r.path} row={r}/>)}</div>}
  {!!others.length&&<Table rows={others}/>}
 </>
}
export function FileList(){
 const {view}=sd.useValue()
 return <div className="file-list" id="file-list">
  {view===null?null:!view?<div className="loading"><span className="spin"/><span>{t('common.loading')}</span></div>:'rows' in view?<Entries {...view}/>:<Empty {...view}/>}
 </div>
}
export function FlashFiles(){
 const v=flash.useValue()
 return <div id="files-spiffs-host">
  {v.path&&<details className="card account-security files-spiffs-card" id="files-spiffs-fold" open={v.open} onToggle={e=>v.toggle?.(e.currentTarget.open)}>
   <summary className="account-security-summary">
    <span className="account-security-label"><span className="t-section">{t('files.systemStorage')}</span><span className="t-note">{t('files.systemStorageDesc')}</span></span>
    <span className="sec-summary-right"><span className="tag">{t('filePage.readOnly')}</span><span className="account-security-chevron" aria-hidden="true"/></span>
   </summary>
   <div className="files-spiffs-body"><div className="files-spiffs-inner">
    <div className="spiffs-bar"><span className="files-path-note" id="spiffs-path-label">{v.path}</span>
     <GlassButton size="sm" className="!px-2" aria-label={t('common.refresh')} onClick={()=>v.refresh?.()}>{icon('ri-refresh-line')}</GlassButton></div>
    <div className="spiffs-table" id="spiffs-file-list">
     {v.note?<div className="spiffs-empty"><span className="t-note">{v.note}</span></div>:v.rows&&<Table rows={v.rows} system/>}
    </div>
   </div></div>
  </details>}
 </div>
}
