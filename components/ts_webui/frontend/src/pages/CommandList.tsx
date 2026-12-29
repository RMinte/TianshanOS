import {clientActions} from '../actions'
import {useLayoutEffect,useState,useRef} from 'react'
import {GlassButtonGroup,GlassButtonGroupItem,GlassButton} from '@/components/liquid-glass'
import {model} from '../model'

type Host={id:string,title:string,detail:string,online?:boolean,count:string}
type Command={id:string,name:string,desc?:string,enabled:boolean,orphan?:boolean,warning?:string,command:string,
 tags:string[],image?:string,glyph?:string,emoji?:string,nohup?:boolean,varName?:string,serviceMode?:boolean}
type Lamp={tone:string,key:string,title:string,label:string}
type Listing={hosts?:Host[],failure?:{message:string,details?:string},selected?:string,commands?:Command[],locked:boolean,lamps:Map<string,Lamp>}
const state=model<Listing>({locked:true,lamps:new Map()})
export const commandList=state.update
export function commandLamps(locked:boolean,read:(ids:string[])=>Lamp){
 const items=state.read().commands||[]
 state.update({locked,lamps:new Map(items.filter(c=>c.serviceMode&&c.nohup).map(c=>[c.id,read([c.id])]))})
}
const icon=(id:string)=><svg className="i" aria-hidden="true"><use href={'#ri-'+id+'-line'}/></svg>

function Hosts({hosts,selected,failure}:Listing){
 if(failure)return <p className="t-note" style={{color:'var(--bad)'}} title={failure.details}>{failure.message}</p>
 if(!hosts)return <div className="t-note">{t('sshPage.loadingHosts')}</div>
 if(!hosts.length)return <div className="empty"><p className="t-body">{t('sshPage.noDeployedHostsMsg')}</p><p className="t-note">{t('sshPage.deployKeyAtSecurityHint')}</p></div>
 return hosts.map(h=><button type="button" key={h.id} className={'host-card'+(h.id===selected?' on':'')} aria-pressed={h.id===selected}
  onClick={()=>clientActions.selectHost(h.id)} data-host-id={h.id}>
  <span className="sc-icon" aria-hidden="true">{icon(h.id==='__orphan__'?'alert':'server')}</span>
  <span className="sc-host"><strong>{h.title}</strong><small className="mono">{h.detail}</small></span>
  {typeof h.online==='boolean'?<span className={'sc-host-count state '+(h.online?'ok':'bad')} title={clientActions.shortcutText(h.online?'online':'offline')}>{h.count}</span>:
   <span className="sc-host-count">{h.count}</span>}
 </button>)
}
function Empty({selected,locked}:Listing){
 return <div className="command-empty">
  <div className="command-empty-icon">{icon('file-list')}</div>
  <h2 className="command-empty-title">{t(selected?'ssh.noCommandsForHost':'ssh.selectHostFirst')}</h2>
  <p className="command-empty-description">{t(selected?'ssh.noCommandsForHostHint':'ssh.selectHostHint')}</p>
  <GlassButton disabled={locked} className="command-empty-action" onClick={()=>clientActions.showAddCommandModal()}>{icon('add')}{t('ssh.createFirstCommand')}</GlassButton>
 </div>
}
function CommandCard({cmd:c,index:i,locked,lamp}:{cmd:Command,index:number,locked:boolean,lamp?:Lamp}){
 const [expanded,toggle]=useState(false)
 const [failed,fail]=useState('')
 const [copied,mark]=useState(false)
 const timer=useRef<number>(undefined)
 const image=useRef<HTMLImageElement>(null)
 useLayoutEffect(()=>{
  const path=c.image
  if(path&&image.current)void clientActions.loadFileIcon(image.current,path,()=>fail(path))
 },[c.image])
 useLayoutEffect(()=>()=>clearTimeout(timer.current),[])
 const unavailable=!!c.image&&failed===c.image
 const code=c.command.trim()
 async function copy(){
  try{
   await clientActions.copyTextToClipboard(code)
   mark(true);clearTimeout(timer.current);timer.current=window.setTimeout(()=>mark(false),1400)
  }catch(error){clientActions.reportCopyFailure(error)}
 }
 const title=t(c.orphan?'ssh.hostNotExistCannotExec':!c.enabled?'common.disabled':'common.run')
 const variable=t('promptRepair.viewVariables',{name:c.varName||''})
 const view=t(expanded?'ssh.hideCommand':'ssh.showCommand')
 return <div className={'command-card'+(!c.enabled?' is-off':'')+(c.orphan?' orphan-command':'')} data-cmd-idx={i} data-has-service={!!c.serviceMode}>
  <div className="command-header">
   <span className="sc-icon command-icon" aria-hidden="true">
    {c.image?<img ref={image} key={c.image} data-file-path={c.image} alt="" hidden={unavailable}/>:c.glyph?
     <svg className="i"><use href={'#'+c.glyph}/></svg>:<span className="command-emoji">{c.emoji}</span>}
   </span>
   <div className="command-heading">
    <div className="cmd-name" title={c.name}>{c.name}</div>
    {!!c.tags.length&&<span className="command-tags">{c.tags.map(label=><span key={label} className="tag">{label}</span>)}</span>}
    <div className="command-sub">
     {!c.enabled&&<span className="t-note">{clientActions.shortcutText('off')}</span>}
     <div className="t-note" style={{color:'var(--warn)'}} data-command-image-note="" hidden={!unavailable} title={unavailable?c.image:undefined}>{clientActions.configText('imageUnavailable')}</div>
     {c.warning&&<div className="t-note" style={{color:'var(--warn)'}}>{c.warning}</div>}
     {c.desc&&<div className="t-note">{c.desc}</div>}
    </div>
   </div>
   <div className="command-tools">
    {c.nohup&&c.serviceMode&&<span className={'state service-lamp '+(lamp?.tone||'')} data-service-commands={JSON.stringify([c.id])}
      title={lamp?.title} data-state={lamp?.key} aria-live="polite">{lamp?.label||t('serviceStatus.unknown')}</span>}
    <div className="act">
     {(c.nohup||c.varName)&&<GlassButtonGroup size="md" aria-label={c.name}>
      {c.nohup&&<GlassButtonGroupItem className="!px-2" title={clientActions.serviceRunText('title')} aria-label={clientActions.serviceRunText('title')} onClick={()=>clientActions.showServiceRuns()}>{icon('server')}</GlassButtonGroupItem>}
      {c.varName&&<GlassButtonGroupItem className="!px-2 cmd-variables" data-variable={c.varName} title={variable} aria-label={variable} onClick={()=>clientActions.showCommandVariables(c.varName!)}>{icon('bar-chart')}</GlassButtonGroupItem>}
     </GlassButtonGroup>}
     <GlassButton size="sm" className="primary btn-exec" material="tinted" title={title} aria-label={title} disabled={locked||c.orphan||!c.enabled} onClick={()=>clientActions.executeCommand(i)}>{icon('play')}<span className="run-caption">{t('common.run')}</span></GlassButton>
     <GlassButtonGroup size="md" aria-label={c.name}>
      <GlassButtonGroupItem className="!px-2 command-toggle" aria-expanded={expanded} aria-controls={'command-code-'+i} title={view} aria-label={view} onClick={()=>toggle(!expanded)}>{icon(expanded?'eye-off':'eye')}</GlassButtonGroupItem>
      <GlassButtonGroupItem className="!px-2" data-command-action="edit" title={t('common.edit')} aria-label={t('common.edit')} disabled={locked} onClick={()=>clientActions.editCommand(i)}>{icon('edit')}</GlassButtonGroupItem>
      <GlassButtonGroupItem className="!px-2 dg" data-command-action="delete" title={t('common.delete')} aria-label={t('common.delete')} disabled={locked} onClick={()=>clientActions.deleteCommand(i)}>{icon('delete-bin')}</GlassButtonGroupItem>
     </GlassButtonGroup>
    </div>
   </div>
  </div>
  <div className={'cmd-code-wrap'+(expanded?' open':'')} id={'command-code-'+i} aria-hidden={!expanded} inert={!expanded}>
   <div className="cmd-code-inner"><pre className="cmd-code">{code}</pre>
    <button type="button" className={'cmd-copy-btn'+(copied?' copied':'')} title={t('common.copy')} aria-label={t('common.copy')} onClick={copy}>{icon(copied?'check':'file-copy')}</button>
   </div>
  </div>
 </div>
}
export function CommandList(){
 const list=state.useValue()
 const {commands,selected,hosts,locked,lamps}=list
 return <>
  <div id="host-selector" className="host-selector"><Hosts {...list}/></div>
  <div><div id="commands-list">
   {commands?.length?commands.map((cmd,i)=><CommandCard key={JSON.stringify([selected,cmd.id,cmd.command])} cmd={cmd} index={i} locked={locked} lamp={lamps.get(cmd.id)}/>):
     hosts?.length===0?null:<Empty {...list} locked={locked||!hosts?.length}/>}
  </div></div>
 </>
}
