import {SheetLayer} from '../SheetLayer'
import {IconPreview,IconTabs} from '../IconPreview'
import {EditorNotice} from '../FormFeedback'
import {Control} from '../Control'
import {TextField} from '../TextField'
import {clientActions} from '../actions'
import {AutomationBar} from './AutomationBar'
import {createPortal} from 'react-dom'
import type {SyntheticEvent} from 'react'
import {CommandHost,CommandMode,ServiceFields,OutputFields} from './CommandFields'
import {CommandList} from './CommandList'
import {model} from '../model'
import {GlassButton} from '@/components/liquid-glass'
type Display={id?:string,copy?:(button:HTMLElement)=>void,background:boolean,cancelVisible:boolean,cancelling:boolean}
const display=model<Display>({background:false,cancelVisible:false,cancelling:false})
export const commandDisplay=display.update
function Identifier(){
 const {id,copy}=display.useValue()
 return <div id="cmd-id-group">{id&&<details className="sc-id"><summary>{t('shortcuts.identifier')}</summary><code>{id}</code>{' '}
  <GlassButton size="sm" onClick={e=>copy?.(e.currentTarget)}><svg className="i"><use href="#ri-file-copy-line"/></svg>{t('shortcuts.copyId')}</GlassButton>
 </details>}</div>
}
function VariableHint(){
 const {background}=display.useValue()
 const parts=t(background?'ssh.serviceModeVarHint':'ssh.varNameHint').split(/<\/?code>/)
 return <div className="t-note" id="cmd-var-name-hint" style={{margin:'6px 4px 0'}}>
  {parts.map((part,i)=>i%2?<code key={i}>{part}</code>:part)}
 </div>
}
function CancelButton({cancel}:{cancel:(event:SyntheticEvent)=>void}){
 const {cancelVisible,cancelling}=display.useValue()
 return <GlassButton id="cancel-exec-btn" size="sm" className="dg" onClick={cancel} style={{display:cancelVisible?'':'none'}} disabled={cancelling}>
  <svg className="i" aria-hidden="true"><use href="#ri-close-circle-line"/></svg><span>{t(cancelling?'ui.cancelling':'sshPage.cancelEsc')}</span>
 </GlassButton>
}
export function CommandsPage({actions,data}: {
  actions: Record<'clearExecResult'|'cancelExecution'|'nohupViewLog'|'nohupTailLog'|'nohupCheckProcess'|'nohupStopProcess'|'preventDefault'|'closeCommandModal'|'browseCmdIconImage'|'clearCmdIconImage'|'saveCommand', (event: SyntheticEvent)=>void>
  data: {english:boolean,icons:{value:string,label:string}[]}
}) {
  return (<>
<div className="page page-commands">
            <AutomationBar commands/>
            <CommandList/>

            <div className="card exec-card" id="exec-result-section" style={{"display": "none"}}>
                <div className="between wrap">
                    <span className="t-section">{t('sshPage.execResult')}</span>
                    <div className="acts wrap">
                        <Control reveal={t('common.clear')} type="button" className="btn sm icon reveal" onClick={actions.clearExecResult} aria-label={t('common.clear')}><svg className="i"><use href="#ri-delete-bin-line"/></svg></Control>
                        <CancelButton cancel={actions.cancelExecution}/>

                        <div id="nohup-actions" className="acts wrap" style={{"display": "none"}}>
                            <span className="vsep"></span>
                            <Control className="btn sm" id="nohup-view-log" onClick={actions.nohupViewLog}><svg className="i" aria-hidden="true"><use href="#ri-file-text-line"/></svg>{t('sshPage.viewLog')}</Control>
                            <Control className="btn sm" id="nohup-tail-log" onClick={actions.nohupTailLog}><svg className="i" aria-hidden="true"><use href="#ri-file-text-line"/></svg>{t('sshPage.tailLog')}</Control>

                            <Control className="btn sm" id="nohup-check-process" onClick={actions.nohupCheckProcess}><svg className="i" aria-hidden="true"><use href="#ri-terminal-line"/></svg>{t('sshPage.checkProcess')}</Control>
                            <Control className="btn sm dg" id="nohup-stop-process" onClick={actions.nohupStopProcess}><svg className="i" aria-hidden="true"><use href="#ri-close-circle-line"/></svg>{t('sshPage.stopProcess')}</Control>
                        </div>
                    </div>
                </div>
                <pre id="exec-result" className="term exec-result"></pre>


                <div id="match-result-panel" className="match-panel" style={{"display": "none"}}>
                    <div className="between">
                        <span className="t-section">{t('sshPage.matchResultTitle')}</span>
                        <span className="state" id="match-status-badge"></span>
                    </div>
                    <div className="match-grid">
                        <div><div className="t-label">{t('sshPage.expectMatch')}</div><div className="t-value match-value" id="match-expect-result">-</div>{!data.english&&<code className="t-note mono">msg.expect_matched</code>}</div>
                        <div><div className="t-label">{t('sshPage.failureMatched')}</div><div className="t-value match-value" id="match-fail-result">-</div>{!data.english&&<code className="t-note mono">msg.fail_matched</code>}</div>
                        <div><div className="t-label">{t('sshPage.extractContent')}</div><div className="t-value match-value match-extracted" id="match-extracted-result">-</div>{!data.english&&<code className="t-note mono">msg.extracted</code>}</div>
                        <div><div className="t-label">{t('sshPage.finalStatus')}</div><div className="t-value match-value" id="match-final-status">-</div>{!data.english&&<code className="t-note mono">msg.status</code>}</div>
                    </div>
                    {!data.english&&<div className="t-note">{t('sshPage.wsMessageHint')}</div>}
                </div>
            </div>
        </div>


        {createPortal(<SheetLayer cancel=".xbtn" aria-labelledby="command-modal-title" id="command-modal" persistent><form id="command-form" className="sheet m-float" style={{"width": "880px"}} onSubmit={actions.preventDefault}>
            <div className="sh"><span className="st" id="command-modal-title">{t('ssh.newCommand')}</span><Control type="button" className="btn sm icon round xbtn" onClick={actions.closeCommandModal} aria-label={t('common.close')}><svg className="i"><use href="#ri-close-line"/></svg></Control></div>
            <div className="sb"><EditorNotice id={'command-modal'}/>
                <div className="sc-editor sc-command"><section><div className="gt">{t('shortcuts.content')}</div>
                <div className="grp">
                    <CommandHost/>
                    <input type="hidden" id="cmd-edit-id"/>
                    <div className="row"><label className="rl" htmlFor="cmd-name">{t('common.name')} *</label><div className="rc"><TextField type="text" className="field" id="cmd-name" style={{"width": "220px"}} placeholder={t('sshPage.cmdNamePlaceholder')} required/></div></div>
                    <div className="row"><label className="rl" htmlFor="cmd-desc">{t('common.description')}</label><div className="rc"><TextField type="text" className="field" id="cmd-desc" style={{"width": "220px"}} placeholder={t('sshPage.cmdDescPlaceholder')} title={t('common.optional')}/></div></div>
                </div>
                <div className="fl" style={{"marginTop": "14px"}}><label>{t('common.command')} *</label><textarea className="field mono" id="cmd-command" style={{"height": "140px"}} placeholder={t('sshPage.cmdCommandPlaceholder')} title={t('sshPage.multiLineHint')} required></textarea></div>
                <details className="sc-extra"><summary>{t('dataWidget.icon')}</summary>
                <div style={{"display": "flex", "justifyContent": "center", "marginBottom": "10px"}}><IconTabs kind="command"/></div>
                <div id="icon-emoji-picker" style={{"display": "grid", "gridTemplateColumns": "repeat(6,1fr)", "gap": "8px"}}>
                    {data.icons.map(({value,label})=><button key={value} type="button" className="btn icon icon-btn"
                      data-icon={value} title={label} aria-label={label} onClick={()=>clientActions.selectCmdIcon(value)} style={{width:'100%',height:40}}>
                      <svg className="i"><use href={'#'+value}/></svg>
                    </button>)}
                </div>
                <div id="icon-image-picker" className="hidden">
                    <div className="acts" style={{"alignItems": "center"}}>
                        <div id="cmd-icon-preview" className="icon-image-preview"><IconPreview id="cmd-icon-preview"/></div>
                        <TextField type="text" className="field mono" id="cmd-icon-path" placeholder="/sdcard/images/..." readOnly style={{"flex": "1"}}/>
                        <Control type="button" className="btn sm" onClick={actions.browseCmdIconImage}><svg className="i" aria-hidden="true"><use href="#ri-folder-line"/></svg>{t('common.browse')}</Control>
                        <Control reveal={t('common.clear')} type="button" className="btn sm icon reveal" onClick={actions.clearCmdIconImage} aria-label={t('common.clear')}><svg className="i"><use href="#ri-close-line"/></svg></Control>
                    </div>
                </div>
                <input type="hidden" id="cmd-icon" defaultValue="ri-rocket-line"/>
                <input type="hidden" id="cmd-icon-type" defaultValue="emoji"/>
                </details><Identifier/>
                </section><section>
                <div className="gt">{t('ssh.runMode')}</div>
                <CommandMode/>
                <div className="gw hidden" id="cmd-service-mode-fields">
                    <div className="gt">{t('ssh.serviceMode')}</div>
                    <ServiceFields/>
                </div>
                <details className="sc-extra advanced-options"><summary>{t('ssh.outputMatchTitle')}</summary>
                <OutputFields/>
                <VariableHint/>
                <small id="cmd-timeout-hint" className="t-note"></small>
                </details></section></div>
            </div>
            <div className="sf"><Control type="button" className="btn lg" onClick={actions.closeCommandModal}>{t('sshPage.cancelBtn')}</Control><Control type="submit" className="btn lg primary" onClick={actions.saveCommand}>{t('sshPage.saveBtn')}</Control></div>
        </form></SheetLayer>, document.body)}
  </>)
}
