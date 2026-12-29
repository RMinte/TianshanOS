import {useSyncExternalStore} from 'react'
import {GlassButton} from '@/components/liquid-glass'
import {clientActions} from './actions'
import {model} from './model'

// The React root is available before the language scripts, API and router.
// This notice has to work even when the first dictionary never arrived.
export type LanguageProblem={failed:boolean,text:string,retryLabel:string,retry?:()=>void}
const language=model<{notice:LanguageProblem|null,requested?:string}>({notice:null})
export function languageStatus(notice:LanguageProblem|null,requested?:string){
 if(clientActions&&i18n.isReady()&&document.documentElement.dataset.auth!=='locked'){
  clientActions.languageToast(notice)
  language.update({notice:null})
 }else language.update({notice,requested})
}
export function LanguageStatus(){
 const {notice}=language.useValue()
 if(!notice)return null
 return <div id="language-status" className="m-float lang-notice" role="alert">
  <span>{notice.text}</span>
  {notice.retry&&<GlassButton size="sm" className="shrink-0" onClick={notice.retry}>{notice.retryLabel}</GlassButton>}
 </div>
}

function subscribe(listener:()=>void){
 window.addEventListener('languageChanged',listener)
 return ()=>window.removeEventListener('languageChanged',listener)
}
function locale(){
 return typeof i18n!=='undefined'&&i18n.isReady()?i18n.getLanguage():null
}
export function useStartupLabel(){
 const ready=useSyncExternalStore(subscribe,locale)
 const {requested}=language.useValue()
 return (key:string,zh='',en=zh)=>ready?t(key):requested==='en-US'?en:zh
}

const connection=model<{connected:boolean,text?:string}>({connected:false})
export const connectionStatus=connection.update
export function ConnectionStatus(){
 const {connected,text}=connection.useValue()
 const label=useStartupLabel()
 const title=text||label('network.disconnected')
 return <span className={connected?'state connected':'state'} id="ws-status" role="status" title={title} aria-label={title}>{text}</span>
}
