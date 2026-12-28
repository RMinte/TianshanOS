import {HomeAction} from './HomeDialog'
import {clientActions} from './actions'
import {useSyncExternalStore,type ReactNode} from 'react'
import {flushSync} from 'react-dom'
import {GlassDialog,GlassDialogContent,GlassDialogTitle,GlassDialogFooter,GlassDialogClose} from '@/components/liquid-glass/glass-dialog'

type Panel<T>={id:number,title:string,load:()=>Promise<T>,open:boolean,result?:T,error?:string,time?:string}
export function inspection<T>(elementId:string,width:number,operation:string,failure:string,render:(result:T)=>ReactNode){
 let panel:Panel<T>|null=null,seq=0
 const watchers=new Set<()=>void>()
 function subscribe(fn:()=>void){watchers.add(fn);return ()=>{watchers.delete(fn)}}
 function publish(update:Panel<T>|null){
  panel=update
  flushSync(()=>watchers.forEach(fn=>fn()))
 }
 async function refresh(){
  if(!panel?.open)return
  const request={...panel,result:undefined,error:undefined}
  publish(request)
  try{
   const result=await request.load()
   if(panel===request)publish({...request,result,time:new Date().toLocaleTimeString()})
  }catch(error){
   if(panel===request)publish({...request,error:clientActions.failureText({op:operation,error,write:false})})
  }
 }
 function show(title:string,load:()=>Promise<T>){
  publish({id:++seq,title,load,open:true})
  return refresh()
 }
 function hide(){if(panel?.open)publish({...panel,open:false})}
 function View(){
  const p=useSyncExternalStore(subscribe,()=>panel)
  if(!p)return null
  return <GlassDialog key={p.id} open={p.open} onOpenChange={open=>{if(!open&&p.id===panel?.id)hide()}}
   onOpenChangeComplete={open=>{if(!open&&p.id===panel?.id)publish(null)}}>
   <GlassDialogContent className="home-dialog" initialFocus='[data-action="close"]' id={elementId+'-modal'} style={{width:'min('+width+'px, calc(100% - 2rem))'}}>
    <GlassDialogTitle>{p.title}</GlassDialogTitle>
    <div id={elementId+'-body'} className="min-h-0 overflow-auto">
     {p.error?<><div className="state bad">{t(failure)}</div><div className="t-note mt-1">{p.error}</div></>:
      p.result!==undefined?render(p.result):<div className="t-note p-5 text-center">{t('common.loading')}</div>}
    </div>
    <span id={elementId+'-timestamp'} className="t-note num">{p.time?t('memoryPage.updatedAt',{time:p.time}):'-'}</span>
    <GlassDialogFooter className="home-footer shrink-0">
     <GlassDialogClose data-action="close">{t('common.close')}</GlassDialogClose>
     <HomeAction variant="solid" className="primary" data-action="refresh" onClick={refresh}
      disabled={!p.open||(!p.error&&p.result===undefined)} aria-busy={!p.error&&p.result===undefined}>
      <svg className="i" aria-hidden="true"><use href="#ri-refresh-line"/></svg>{t('common.refresh')}</HomeAction>
    </GlassDialogFooter>
   </GlassDialogContent>
  </GlassDialog>
 }
 return {show,hide,refresh,View}
}
