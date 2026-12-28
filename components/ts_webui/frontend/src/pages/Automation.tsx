import {SheetLayer} from '../SheetLayer'
import {ActionFailure} from './ActionEditor'
import {clientActions} from '../actions'
import {model} from '../model'
import {Rules} from './Rules'
import {CommitSwitch} from '../CommitSwitch'
import {AutomationBar} from './AutomationBar'
import {createPortal} from 'react-dom'
import {GlassButton,GlassButtonGroup,GlassButtonGroupItem} from '@/components/liquid-glass'

type Source={id:string,name:string,type:string,enabled:boolean,interval:string}
type SourcesView={open:boolean,locked:boolean,rows?:Source[],failure?:{message:string,details?:string}}
const state=model<SourcesView>({open:false,locked:true})
export const sourceState=state.update
function SourceTable(){
 const {locked,rows,failure}=state.useValue()
 if(failure)return <div className="empty"><p className="t-note" style={{color:'var(--bad)'}} title={failure.details}>{failure.message}</p></div>
 if(!rows)return t('common.loading')
 if(!rows.length)return <div className="empty"><p className="t-note">{t(locked?'automationConfig.emptyReadOnly':'automationPage.noSources')}</p></div>
 return <div className="data-table" style={{'--cols':'1.4fr 1fr 90px 100px 154px'} as React.CSSProperties}>
  <div className="tr th"><div>{t('automationPage.labelHeader')}</div><div>{t('automationPage.typeHeader')}</div>
   <div>{t(document.documentElement.lang.startsWith('en')?'common.enabled':'common.enable')}</div>
   <div>{t('automationPage.updateIntervalHeader')}</div><div className="act">{t('automationPage.operationHeader')}</div></div>
  {rows.map(r=><div className="tr" key={r.id}>
   <div><span className="table-clip" title={r.name}>{r.name}</span></div><div>{r.type}</div>
   <div className="automation-switch-cell" title={t(r.enabled?'automation.disableSource':'automation.enableSource')}>
    <CommitSwitch value={r.enabled} title={t(r.enabled?'automation.disableSource':'automation.enableSource')} name={t('automation.sourceSwitch',{name:r.name})} disabled={locked} commit={value=>clientActions.toggleSource(r.id,value)}/>
   </div>
   <div>{r.interval}</div>
   <div className="act"><GlassButtonGroup size="sm" aria-label={r.name}>
    {([['variables','eye','automation.viewVariables',clientActions.showSourceVariables],['edit','edit','common.edit',clientActions.editSource],['delete','delete-bin','common.delete',clientActions.deleteSource]] as const).map(([action,icon,key,run])=>
     <GlassButtonGroupItem key={action} className={'!px-2 '+(action==='delete'?'dg':'')} data-source-action={action}
      disabled={locked&&action!=='variables'} aria-label={t(key)} title={t(key)} onClick={()=>run(r.id)}>
      <svg className="i" aria-hidden="true"><use href={'#ri-'+icon+'-line'}/></svg>
     </GlassButtonGroupItem>)}
   </GlassButtonGroup></div>
  </div>)}
 </div>
}

type SourceActions = {
  close:()=>void
  variables:()=>void
  add:()=>void
}

function Sources({title,actions}:{title:string,actions:SourceActions}){
  const {open,locked}=state.useValue()
  return createPortal(
    <SheetLayer cancel=".xbtn" open={open} id="sources-modal" aria-label={title}
      onClick={event=>{if(event.target===event.currentTarget)actions.close()}}>
      <div className="sheet m-float" style={{width:760}}>
        <div className="sh">
          <span className="st">{title}</span>
          <GlassButton size="sm" className="xbtn w-8 !px-0" aria-label={t('common.close')} onClick={actions.close}>
            <svg className="i" aria-hidden="true"><use href="#ri-close-line"/></svg>
          </GlassButton>
        </div>
        <div className="sb"><div id="sources-list"><SourceTable/></div></div>
        <div className="sf">
          <GlassButton id="sources-close" onClick={actions.close}>{t('common.close')}</GlassButton>
          <GlassButton onClick={actions.variables} iconPosition="start" icon={<svg className="i"><use href="#ri-braces-line"/></svg>}>{t('automationConfig.userVariables')}</GlassButton>
          <GlassButton id="sources-add" material="tinted" className="primary" iconPosition="start" disabled={locked} onClick={actions.add} icon={<svg className="i"><use href="#ri-add-line"/></svg>}>{t('automation.addSource')}</GlassButton>
        </div>
      </div>
    </SheetLayer>,document.body)
}
export function AutomationPage({data,actions}: {
  data:{title:string}
  actions:SourceActions
}){
  return <div className="page page-automation"><ActionFailure/>
    <AutomationBar/>
    <Rules/>
    <Sources title={data.title} actions={actions}/>
  </div>
}
