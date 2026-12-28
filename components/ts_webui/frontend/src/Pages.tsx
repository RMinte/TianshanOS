import {formIssue} from './FormFeedback'
import {Control} from './Control'
import {OperationSummary,operationSummary} from './pages/FileDirectory'
import {closePreferences} from './Preferences'
import {useLayoutEffect,useSyncExternalStore,type ReactNode,type ComponentProps,Fragment} from 'react'
import {flushSync} from 'react-dom'
import {SystemPage} from './pages/System'
import {NetworkPage} from './pages/Network'
import {FilesPage} from './pages/Files'
import {CommandsPage} from './pages/Commands'
import {SecurityPage} from './pages/Security'
import {TerminalPage} from './pages/Terminal'
import {OtaPage} from './pages/Ota'
import {AutomationPage} from './pages/Automation'

let page: ReactNode
let serial = 0
const subscribers = new Set<()=>void>()
function subscribe(fn:()=>void) {
  subscribers.add(fn)
  return ()=>{subscribers.delete(fn)}
}
function show(view:ReactNode) {
  formIssue(null)
  operationSummary(null)
  page = <Fragment key={++serial}>{view}</Fragment>
  flushSync(()=>subscribers.forEach(fn=>fn()))
}
export function PageOutlet(){
  const view=useSyncExternalStore(subscribe,()=>page)
  useLayoutEffect(()=>{
    // Leaving the desktop dashboard resets #app without firing scroll.
    const app=document.getElementById('app')!
    const sync=()=>{document.documentElement.toggleAttribute('data-scrolled',window.scrollY+app.scrollTop>24)}
    const scroll=()=>{sync();closePreferences()}
    sync()
    window.addEventListener('resize',sync)
    window.addEventListener('scroll',scroll)
    app.addEventListener('scroll',scroll)
    return ()=>{
      window.removeEventListener('resize',sync)
      window.removeEventListener('scroll',scroll)
      app.removeEventListener('scroll',scroll)
    }
  },[view])
  return <div id="page-content">{view}<OperationSummary/></div>
}
export const clearPage=()=>show(null)
export const renderSystem=(props:ComponentProps<typeof SystemPage>)=>show(<SystemPage {...props}/>)
export const renderNetwork=(props:ComponentProps<typeof NetworkPage>)=>show(<NetworkPage {...props}/>)
export const renderFiles=(props:ComponentProps<typeof FilesPage>)=>show(<FilesPage {...props}/>)
export const renderCommands=(props:ComponentProps<typeof CommandsPage>)=>show(<CommandsPage {...props}/>)
export const renderSecurity=(props:ComponentProps<typeof SecurityPage>)=>show(<SecurityPage {...props}/>)
export const renderTerminal=(props:ComponentProps<typeof TerminalPage>)=>show(<TerminalPage {...props}/>)
export const renderOta=(props:ComponentProps<typeof OtaPage>)=>show(<OtaPage {...props}/>)
export const renderAutomation=(props:ComponentProps<typeof AutomationPage>)=>show(<AutomationPage {...props}/>)

export function renderFailure(retry:()=>void) {
  show(<div className="card page-error">
    <p className="t-body">{t('promptRepair.pageLoadFailed')}</p>
    <Control className="btn primary" type="button" onClick={retry}>{t('promptRepair.retry')}</Control>
  </div>)
}
