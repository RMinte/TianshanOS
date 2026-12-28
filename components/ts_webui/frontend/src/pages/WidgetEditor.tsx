import './settings.css'
import {HomeDialog,HomeTitle,HomeBody,HomeFooter,HomeClose,HomeNumber} from '../HomeDialog'
import {TextField} from '../TextField'
import {ChoiceField} from '../ChoiceField'
import {clientActions} from '../actions'
import type {ReactNode} from 'react'
import {createPortal} from 'react-dom'
import {GlassButton} from '@/components/liquid-glass'
import {model} from '../model'
import {WidgetTile,type Widget} from './Widgets'
type Choice={id:string,label:string,icon:string,desc?:string}
type Panel={manager?:number,add?:{presets:Choice[],types:Choice[]},edit?:Widget&{refreshInterval?:number,color?:string},serial:number,list?:Choice[]}
const panels=model<Panel>({serial:0})
let serial=0
export function widgetPanel(patch:Partial<Panel>|null){
 panels.update(patch?{...patch,...(patch.edit||patch.add?{serial:++serial}:{})}:null)
}
const label=(id:string)=>t('dataWidget.'+id)
function icon(raw:string){
 const name=raw.match(/ri-[\w-]+/)?.[0]
 return name?<svg className="i" aria-hidden="true"><use href={'#'+name}/></svg>:raw
}
function Sheet({kind,title,children,edit}:{kind:string,title:string,children:ReactNode,edit?:Widget}){
 const id='widget-'+kind+'-modal'
 function close(){
  if(!edit||panels.read().edit===edit)widgetPanel({[kind]:undefined})
 }
 return createPortal(<HomeDialog id={id} title={title} onDismiss={close} initialFocus="[data-dismiss-widget]">
  <div className="sheet">
   <div className="sh"><HomeTitle>{title}</HomeTitle></div>
   <HomeBody id="widget-editor-form" save={edit?()=>clientActions.saveWidgetEdit(edit.id):undefined}>{children}
    {edit&&<GlassButton size="md" className="dg mt-4" onClick={()=>clientActions.deleteDataWidget(edit.id)}>{label('delete')}</GlassButton>}
   </HomeBody>
   <HomeFooter className="sf">{edit?<>
    <HomeClose data-dismiss-widget="" data-action="cancel">{t('common.cancel')}</HomeClose>
    <HomeClose type="submit" form="widget-editor-form" variant="solid" className="primary" data-action="save">{t('common.save')}</HomeClose>
   </>:<HomeClose variant="solid" data-dismiss-widget="">{t('common.close')}</HomeClose>}</HomeFooter>
  </div>
 </HomeDialog>,document.body)
}
function Row({name,desc,hint,children}:{name:string,desc?:string,hint?:string,children:ReactNode}){
 return <div className="row"><div className="rl" title={hint}>{name}{desc&&<small>{desc}</small>}</div><div className="rc">{children}</div></div>
}
function Manager({interval,list}:{interval:number,list:Choice[]}){
 const intervals=[[0,'disabled'],[1000,'seconds1'],[2000,'seconds2'],[5000,'seconds5'],[10000,'seconds10'],[30000,'seconds30'],[60000,'minute1']] as const
 return <Sheet kind="manager" title={t('system.widgetManager')}>
  <div className="gt">{label('panelSettings')}</div>
  <div className="grp"><Row name={label('autoRefreshInterval')}>
   <ChoiceField className="field" id="dw-refresh-interval" aria-label={label('autoRefreshInterval')} defaultValue={interval} onChange={clientActions.updateRefreshInterval} style={{width:144}}>
    {intervals.map(([ms,key])=><option key={ms} value={ms}>{label(key)}</option>)}
   </ChoiceField>
  </Row></div>
  <div className="gt between flex-wrap gap-2">{label('addedWidgets')}<GlassButton size="md" onClick={clientActions.showAddWidgetPanel}>{icon('ri-add-line')}{label('addWidget')}</GlassButton></div>
  <div className="grp" id="dw-manager-list">{!list.length?<div className="row t-note">{label('noWidgets')}</div>:
   list.map(({id,label:name},i)=><Row name={name} key={id}>
    <div className="home-tools" role="group" aria-label={name}>
     <GlassButton disabled={!i} aria-label={label('moveUp')} onClick={()=>clientActions.moveWidget(id,-1)}>{icon('ri-arrow-up-line')}</GlassButton>
     <GlassButton disabled={i===list.length-1} aria-label={label('moveDown')} onClick={()=>clientActions.moveWidget(id,1)}>{icon('ri-arrow-down-line')}</GlassButton>
     <GlassButton aria-label={t('common.edit')} onClick={()=>clientActions.showWidgetEditPanel(id)}>{icon('ri-edit-line')}</GlassButton>
     <GlassButton aria-label={label('delete')} onClick={()=>clientActions.deleteDataWidget(id)}>{icon('ri-delete-bin-line')}</GlassButton>
    </div>
   </Row>)}</div>
 </Sheet>
}
function Add({presets,types}:NonNullable<Panel['add']>){
 return <Sheet kind="add" title={label('addNewWidget')}>
  <div className="gt">{label('quickAddPreset')}</div>
  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">{presets.map(p=>
   <GlassButton size="md" className="widget-preset" key={p.id} onClick={()=>clientActions.addWidgetFromPreset(p.id)}>{icon(p.icon)}{p.label}</GlassButton>
  )}</div>
  <div className="gt">{label('customWidgetType')}</div>
  <div className="grp">{types.map(c=><button type="button" key={c.id} data-widget-type={c.id}
    className="row w-full text-left" onClick={()=>clientActions.createNewWidget(c.id)}>
   <span className="rl flex gap-2.5 items-center">{icon(c.icon)}{c.label}</span>
   <span className="rc t-note">{c.desc}</span>
  </button>)}</div>
 </Sheet>
}
function Edit({w}:{w:NonNullable<Panel['edit']>}){
 const log=w.type==='log',iconName=w.icon?.match(/^<i class="(ri-[\w-]+)"><\/i>$/)?.[1]||w.icon||''
 const numberLabels:Record<string,string>={decimals:'decimals',min:'minValue',max:'maxValue','max-lines':'displayLines','refresh-interval':'refreshIntervalMs'}
 function number(key:string,value:number,min?:number,max?:number,step?:number){
  return <HomeNumber key={key} aria-label={label(numberLabels[key]||'thresholdSettings')} id={'edit-'+key} defaultValue={value} min={min} max={max} step={step}
    width={key.startsWith('threshold')?80:96}/>
 }
 return <Sheet kind="edit" edit={w} title={label('editWidget')+' · '+clientActions.widgetTypeName(w.type)}>
  <div className="grp">
   <Row name={label('labelName')}><TextField size="md" id="edit-label" className="field" style={{width:264}} defaultValue={w.label} placeholder={label('labelPlaceholder')}/></Row>
   <Row name={label('icon')}><TextField size="md" id="edit-icon" className="field mono" style={{width:264}} defaultValue={iconName} placeholder={label('iconPlaceholder')}/></Row>
   <Row name={label('color')}><input type="color" className="swi" id="edit-color" defaultValue={w.color||'#4dabf7'}/></Row>
  </div>
  <div className="gt">{label('layoutWidth')}</div>
  <div className="grp">{['Auto','Small','Medium','Large','Full'].map(key=>
   <Row key={key} name={label('layout'+key)} desc={label('layout'+key+'Desc')}>
    <input type="radio" name="edit-layout" value={key.toLowerCase()} aria-label={label('layout'+key)}
     defaultChecked={(w.layout||'auto')===key.toLowerCase()}/>
   </Row>)}</div>
  {!log&&<><div className="gt">{label('unit')}</div>
   <div className="grp">
    <Row name={label('unit')}><TextField size="md" className="field" id="edit-unit" style={{width:96}} defaultValue={w.unit||''} placeholder={i18n.getLanguage()==='en-US'?'%, °C, W':'%、°C、W'}/></Row>
    <Row name={label('decimals')}>{number('decimals',w.decimals??1,0,4)}</Row>
    {!['text','icon','status'].includes(w.type)&&<>
     <Row name={label('minValue')}>{number('min',w.min??0)}</Row>
     <Row name={label('maxValue')}>{number('max',w.max??100)}</Row>
    </>}
   </div></>}
  {['status','dual','log'].includes(w.type)&&<div className="grp mt-2">
   {w.type==='status'&&<Row name={label('thresholdSettings')}>{[0,50,80].map((n,i)=>number('threshold-'+(i+1),w.thresholds?.[i]??n))}</Row>}
   {w.type==='dual'&&<Row name={label('secondaryExpression')} hint={label('secondaryExpressionHint')}>
    <TextField size="md" className="field mono" id="edit-expression2" style={{width:264}} defaultValue={w.expression2||''} placeholder={label('secondaryExpressionPlaceholder')}/>
   </Row>}
   {log&&<><Row name={label('displayLines')}>{number('max-lines',w.maxLines||15,5,100)}</Row>
    <Row name={label('refreshIntervalMs')}>{number('refresh-interval',w.refreshInterval||2000,500,60000,500)}</Row></>}
  </div>}
  <div className="fl mt-4">
   <label htmlFor="edit-expression">{label(log?'logVariable':'dataExpression')} <span className="tag">{t('common.core')}</span></label>
   <div className="widget-expression"><TextField size="md" className="field mono flex-1" id="edit-expression" defaultValue={w.expression||''} placeholder={label(log?'logVariablePlaceholder':'dataExpressionPlaceholder')}/>
    <GlassButton onClick={clientActions.selectVariableForWidget}>{icon('ri-braces-line')}{label('selectVariable')}</GlassButton>
   </div>
  </div>
  <div className="t-note mt-1.5 mx-1">{label(log?'logVariableHint':'dataExpressionHint')}</div>
  {!log&&<><div className="gt">{label('preview')}</div><div id="dw-preview-card" className="cvbox" style={{height:'auto',padding:12}}>
   <WidgetTile w={{...w,id:'preview-'+w.id}} preview/>
  </div></>}
 </Sheet>
}
export function WidgetEditor(){
 const {manager,add,edit,list,serial}=panels.useValue()
 return <>
  {manager!==undefined&&<Manager key={manager} interval={manager} list={list||[]}/>}
  {add&&<Add key={'add-'+serial} {...add}/>}
  {edit&&<Edit key={'edit-'+serial} w={edit}/>}
 </>
}
