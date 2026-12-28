import {SheetLayer,useCompactSheet} from '../SheetLayer'
import {GlassTabs,Switch,LensIcon} from '../ThemeControls'
import {EditorNotice} from '../FormFeedback'
import {Control} from '../Control'
import {TextField} from '../TextField'
import {ChoiceField} from '../ChoiceField'
import {clientActions} from '../actions'
import {createPortal} from 'react-dom'
import {GlassInput} from '@/components/liquid-glass/glass-input'
import {useState,useRef,type ReactNode} from 'react'
import {model} from '../model'
import {GlassButton} from '@/components/liquid-glass'

type Mapping={path?:string,json_path?:string,var?:string,var_name?:string,transform?:string}
type Field={key:string,label:string,note?:string,type?:'number',value:string}
type Protocol='rest'|'websocket'|'socketio'|'variable'
type Draft={id:string,edit?:{type:Protocol,fields:Field[],enabled:boolean,auto:boolean,method:string,host?:string,prefix?:string,mappings:Mapping[]}}
type Editor={draft?:Draft,protocol:Protocol,serial:number}
const editor=model<Editor>({protocol:'rest',serial:0})
let sequence=0
export function sourceEditor(draft:Draft|null){samples.update(null);directory.update(null);editor.update(draft?{draft,protocol:'rest',serial:++sequence}:null)}
export function sourceProtocol(protocol:Protocol){editor.update({protocol})}
const icon=(id:string)=><svg className="i" aria-hidden="true"><use href={'#ri-'+id+'-line'}/></svg>
function Row({name,note,children}:{name:string,note?:string,children:ReactNode}){
 return <div className="row"><div className="rl">{name}{note&&<small>{note}</small>}</div><div className="rc">{children}</div></div>
}
function Text({id,name,note,placeholder,value}:{id:string,name:string,note?:string,placeholder?:string,value?:string}){
 return <Row name={name} note={note}><GlassInput size="sm" className="w-52 max-w-full" clearLabel={t('common.clear')} id={id} aria-label={name} placeholder={placeholder} defaultValue={value}/></Row>
}
function Numeric({id,name,value,min,max,note}:{id:string,name:string,value:number,min:number,max?:number,note?:string}){
 return <Row name={name} note={note}><input className="field num w-28" aria-label={name} id={id} type="number" defaultValue={value} min={min} max={max}/></Row>
}
function Toggle({id,name,value,note}:{id:string,name:string,value:boolean,note?:string}){
 const [on,set]=useState(value)
 return <Row name={name} note={note}><div id={id} className="rule-switch"><Switch checked={on} onChange={set} label={name} size="sm"/></div></Row>
}
function Method({id,value}:{id:string,value:string}){
 return <Row name={t('sshPage.method')}><ChoiceField className="field" aria-label={t('sshPage.method')} id={id} defaultValue={value}><option>GET</option><option>POST</option></ChoiceField></Row>
}
function Mappings({initial=[]}:{initial?:Mapping[]}){
 const counter=useRef(initial.length)
 const [rows,update]=useState(()=>initial.map((m,key)=>({m,key})))
 const [dirty,mark]=useState(false)
 return <details className="sc-mappings sc-extra" data-dirty={dirty?'1':undefined} onInput={()=>mark(true)}>
  <summary>{clientActions.shortcutText('mappings')}</summary>
  {rows.map(({m,key})=><div key={key} className="sc-mapping" data-transform={m.transform||''}>
   <TextField className="field sm" aria-label="JSONPath" placeholder="JSONPath" defaultValue={m.path||m.json_path||''}/>
   <TextField className="field sm" aria-label={t('common.variable')} placeholder={t('common.variable')} defaultValue={m.var||m.var_name||''}/>
   <GlassButton size="sm" aria-label={t('common.delete')} onClick={()=>{update(rows.filter(row=>row.key!==key));mark(true)}}>{icon('close')}</GlassButton>
  </div>)}
  <GlassButton size="sm" disabled={rows.length>=4} onClick={()=>{update([...rows,{m:{},key:counter.current++}]);mark(true)}}>{icon('add')}{t('common.add')}</GlassButton>
 </details>
}
function Edit({id,edit:e}:{id:string,edit:NonNullable<Draft['edit']>}){
 return <>
  <div className="grp">{e.fields.map(f=>f.type==='number'?
   <Row key={f.key} name={f.label}><input type="number" min="0" step="0.001" className="field num w-60" id={'source-edit-'+f.key} aria-label={f.label} defaultValue={f.value}/></Row>:
   <Text key={f.key} id={'source-edit-'+f.key} name={f.label} value={f.value} note={f.note}/>)}
   <Toggle id="source-edit-enabled" name={t('common.enable')} value={e.enabled}/>
   {e.type!=='variable'&&<Toggle id="source-edit-auto" name={clientActions.configText('discoverFields')} value={e.auto}/>}
   {e.type==='rest'&&<Method id="source-edit-method" value={e.method}/>}
  </div>
  {e.type==='variable'&&e.host&&<div className="grp"><Row name={t('automation.sshHostReq')}>{e.host}</Row><Row name={clientActions.configText('watchPrefix')}>{e.prefix}</Row></div>}
  <details className="sc-id"><summary>{clientActions.shortcutText('identifier')}</summary><code>{id}</code>{' '}
   <GlassButton size="sm" onClick={event=>clientActions.copyTechnicalId(event.currentTarget)}>{icon('file-copy')}{clientActions.shortcutText('copyId')}</GlassButton></details>
  <p className="t-note mt-5">{clientActions.configText(e.type==='variable'?'watchEditHint':'sourceEditHint')}</p>
  {e.type!=='variable'&&<Mappings initial={e.mappings}/>}
 </>
}
type Kind='rest'|'ws'|'sio'
type Sample={tone:'ok'|'warn'|'bad',message:string,details?:string,raw?:string,expanded?:boolean,hint?:string,
 busy?:string,event?:string,sid?:string,items?:{path:string,type:string,preview:string}[]}
const samples=model<Partial<Record<Kind,Sample>>>({})
export function sourceSample(kind:Kind,result?:Sample){samples.update({[kind]:result})}
export function expandSample(kind:Kind){
 const sample=samples.read()[kind]
 if(sample)sourceSample(kind,{...sample,expanded:!sample.expanded})
}
function Test({kind}:{kind:Kind}){
 const sample=samples.useValue()[kind]
 const [name,field,placeholder,run,toggle]=({
  rest:[t('automation.requestUrlReq'),'rest-url','http://192.168.1.100/api/status',clientActions.testRestConnection,clientActions.toggleJsonPreview],
  ws:[t('automation.wsAddressReq'),'ws-uri',t('automation.wsPlaceholder'),clientActions.testWsConnection,clientActions.toggleWsJsonPreview],
  sio:[t('automation.sioServerReq'),'sio-url',t('automation.sioPlaceholder'),clientActions.testSioConnection,clientActions.toggleSioJsonPreview]
 } as const)[kind]
 return <div className="row stack">
  <div className="rl">{name}{kind==='sio'&&<small>{t('automation.sioV4Hint')}</small>}</div>
  <div className="stack-ctl">
   <GlassInput size="sm" id={'source-'+field} className="min-w-0 flex-1" inputClassName="mono" clearLabel={t('common.clear')} placeholder={placeholder} aria-label={name}/>
   <GlassButton size="sm" id={'btn-test-'+kind} disabled={!!sample?.busy} onClick={run}>{icon('pulse')}<span data-test-caption="">{sample?.busy||t(sample?'common.test':'automation.testBtn')}</span></GlassButton>
  </div>
  <div id={kind+'-test-result'} className="stack-panel" style={{display:sample?'block':'none'}}>
   <div style={{margin:'6px 0 4px'}}><span className="test-status" role="status">
    {sample&&<><span className={'state '+sample.tone} title={sample.details}>{sample.message}</span>
     {sample.event&&<span className="t-note"> {t('promptRepair.event')}: {sample.event}</span>}
     {sample.sid&&<span className="t-note"> SID: {sample.sid.slice(0,8)}...</span>}</>}
   </span>{' '}<button type="button" aria-expanded={!!sample?.expanded} className="t-note" onClick={toggle}>{t('sshPage.rawData')} {sample?.expanded?'▾':'▸'}</button></div>
   <pre id={kind+'-json-preview'} className="term" style={{display:sample?.expanded?'block':'none',height:160,overflow:'auto',fontSize:12,lineHeight:'18px',margin:'8px 0 0',whiteSpace:'pre-wrap'}}>{sample?.raw}</pre>
   <div id={kind+'-var-selector'}><div className="var-list">
    {sample?.hint&&<span className="t-note">{sample.hint}</span>}
    {sample?.items?.map((item,i)=><Control className="btn sm var-item" type="button" key={i} title={item.type+': '+item.preview}
      onClick={()=>clientActions.selectVarPath('source-'+kind+'-path',item.path)}>{item.path}</Control>)}
   </div></div>
  </div>
 </div>
}
type Choice={value:string,label:string}
type Directory={hostError?:string,commandError?:string,hosts?:Choice[],commands?:Choice[],message?:string,preview?:{command:string,desc:string,timeout:number,name:string}}
const directory=model<Directory>({})
export const sourceDirectory=directory.update
function Variable(){
 const {hostError,commandError,hosts,commands,message,preview:v}=directory.useValue()
 const fields=[['status','status'],['exit_code','exitCode'],['extracted','extracted'],['expect_matched','expectMatched'],['fail_matched','failMatched'],['host','host'],['timestamp','timestamp']]
 return <>
  <p className="t-note">{clientActions.shortcutText('watchHint')}</p>
  <div className="gt">{t('automation.variableConfigTitle')}</div>
  <div className="grp">
   <Row name={t('automation.sshHostReq')} note={t('automation.sshHostNote')}><ChoiceField id="source-ssh-host" disabled={!!hostError} aria-label={t('automation.sshHostReq')} className="field w-48" onChange={clientActions.onSshHostChangeForSource}>{hosts?.map(h=><option key={h.value} value={h.value}>{h.label}</option>)}</ChoiceField></Row>
   {hostError&&<p className="form-error px-3" id="source-ssh-host-error" role="alert">{hostError}</p>}
   <Row name={t('automation.cmdRow')} note={t('automation.cmdRowNote')}><ChoiceField id="source-ssh-cmd" disabled={!!commandError} aria-label={t('automation.cmdRow')} className="field w-48" onChange={clientActions.onSshCmdChange}>{commands?.map(c=><option key={c.value} value={c.value}>{c.label}</option>)}</ChoiceField></Row>
   {commandError&&<p className="form-error px-3" id="source-ssh-command-error" role="alert">{commandError}</p>}
   <Numeric name={t('automation.pollIntervalSec')} id="source-var-interval" value={5} min={1} max={3600} note={t('automation.pollIntervalHint')}/>
  </div>
  <div id="source-ssh-cmd-preview" className="gw" style={{display:v?'block':'none'}}>
   <div className="gt">{t('automation.cmdDetailTitle')}</div><div className="grp">
    <Row name={t('common.command')}><span className="mono t-label" id="preview-command">{v?.command||'-'}</span></Row>
    <Row name={t('common.description')}><span className="t-label" id="preview-desc">{v?.desc||'-'}</span></Row>
    <Row name={t('automation.timeoutLabel').replace(/[:：]\s*$/,'')}><span className="t-label"><span id="preview-timeout">{v?.timeout||30}</span> {t('automation.seconds')}</span></Row>
   </div>
  </div>
  <div className="t-note mt-2.5">{t('automation.varsPreviewTitle')} <span className="ssh-vars-list" id="ssh-vars-list">{v?fields.map(([field,key])=><span key={field} className="var-item-preview block"><code>{v.name}.{field}</code> - {t('varPreview.'+key)}</span>):<span className="t-note">{message||t('automation.selectHostCmdFirst')}</span>}</span></div>
 </>
}
function Add({id,protocol:p}:{id:string,protocol:Protocol}){
 const mobile=useCompactSheet()
 const options=([['rest','rest','global'],['websocket','ws','ws'],['socketio','sio','broadcast'],['variable','variable','braces']] as const)
 return <>
  <input id="source-type" type="hidden" value={p}/>
  <div id="source-type-tabs" className={mobile?'grid grid-cols-2 gap-2':'overflow-x-auto'}>
   {mobile?options.map(([value,label,glyph])=><GlassButton key={value} className="min-w-0 !px-1" aria-pressed={value===p}
     onClick={()=>clientActions.switchSourceType(value)}>{icon(glyph)}{t('automation.'+label+'Tab')}</GlassButton>):<GlassTabs size="md" value={p} aria-label={t('automationPage.typeHeader')} onValueChange={clientActions.switchSourceType}
    options={options.map(([value,label,glyph])=>({value,label:t('automation.'+label+'Tab'),icon:<LensIcon name={glyph}/>}))}/>}
  </div>
  <input type="hidden" id="source-id" value={id}/>
  <div className="grp">
   <Text name={t('automation.sourceLabel')} id="source-label" placeholder={t('automation.sourceLabelPlaceholder')}/>
   <Toggle name={t('automation.enableAfterCreate')} id="source-enabled" value/>
  </div>
  {options.map(([type])=><div key={type} id={'source-'+type+'-config'} style={{display:type===p?'block':'none'}}>
   {type==='variable'?<Variable/>:<>
    {type==='rest'&&<p className="t-note">{clientActions.shortcutText('restHint')}</p>}
    <div className="gt">{t('automation.connectionAndParams')}</div>
    <div className="grp">
     <Test kind={type==='rest'?'rest':type==='websocket'?'ws':'sio'}/>
     {type==='rest'?<>
      <Method id="source-rest-method" value="GET"/>
      <Numeric id="source-interval" name={t('automation.pollIntervalMs')} value={5000} min={500} max={4294967295}/>
      <Text name={t('automation.authHeaderShort')} id="source-rest-auth" placeholder={t('automation.authPlaceholder')} note={t('automation.optionalTag')+' · '+clientActions.restAuthHint()}/>
      <Text name={t('automation.jsonPathLabel')} id="source-rest-path" placeholder="data.temperature" note={t('automation.jsonPathNoteRest')}/>
     </>:type==='websocket'?<>
      <Text name={t('automation.jsonPathLabel')} id="source-ws-path" placeholder="data.temperature" note={t('automation.jsonPathNoteWs')}/>
      <Numeric name={t('automation.reconnectIntervalMs')} id="source-ws-reconnect" value={5000} min={1000}/>
     </>:<>
      <Text name={t('automation.eventNameLabel')} id="source-sio-event" placeholder={t('automation.eventNameShort')} note={t('automation.eventNamePlaceholder')}/>
      <Numeric name={t('automation.timeoutMs')} id="source-sio-timeout" value={15000} min={5000}/>
      <Text name={t('automation.jsonPathLabel')} id="source-sio-path" placeholder="cpu.avg_usage" note={t('automation.jsonPathNoteSio')}/>
      <Toggle name={t('automation.autoDiscoverShort')} id="source-sio-auto-discover" value note={t('automation.autoDiscoverHint')}/>
     </>}
    </div>
    <Mappings/>
   </>}
  </div>)}
 </>
}
export function SourceEditor(){
 const {draft,serial,protocol}=editor.useValue()
 if(!draft)return null
 const {edit,id}=draft
 const modalId=edit?'source-edit-modal':'add-source-modal'
 const title=edit?clientActions.configText('editSource'):t('automation.addSourceTitle')+' · '+clientActions.sourceTypeLabel(protocol)
 return createPortal(<SheetLayer cancel=".xbtn" id={modalId} key={serial} className="modal show" aria-label={title}>
  <div className="sheet m-float" style={{width:660}}>
   <div className="sh"><span className="st" id={edit?undefined:'add-source-title'}>{title}</span>
    <GlassButton className="xbtn !px-2" size="sm" aria-label={t('common.close')} onClick={()=>clientActions.closeModal(modalId)}>{icon('close')}</GlassButton>
   </div>
   <div className="sb"><EditorNotice id={modalId}/> {edit?<Edit id={id} edit={edit}/>:<Add id={id} protocol={protocol}/>}</div>
   <div className="sf">
    <GlassButton size="lg" onClick={()=>clientActions.closeModal(modalId)}>{t('common.cancel')}</GlassButton>
    <GlassButton size="lg" className="primary" material="tinted" data-source-submit="" onClick={edit?clientActions.saveSourceEdit:clientActions.submitAddSource}>{t(edit?'common.save':'automation.addSource')}</GlassButton>
   </div>
  </div>
 </SheetLayer>,document.body)
}
