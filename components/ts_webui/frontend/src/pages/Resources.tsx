import {homeWidth} from '../HomeDialog'
import {GLASS_REVEAL,GlassReveal,GlassSwap,followGlass} from '@/components/liquid-glass/glass-layer'
import {Control} from '../Control'
import {UtilityButton} from '../Preferences'
import {clientActions} from '../actions'
import {createPortal,flushSync} from 'react-dom'
import {useLayoutEffect,useRef,useState} from 'react'
import {Tooltip,TooltipContent,TooltipTrigger} from '@ui-sdk/react/tooltip'
import {model} from '../model'
import {GlassButton,GlassButtonGroupItem,GlassCard} from '@/components/liquid-glass'
import {GlassDialog,GlassDialogContent,GlassDialogTitle,GlassDialogFooter,GlassDialogClose} from '@/components/liquid-glass/glass-dialog'
type Core={id:string,ch?:{shown:number,ema:number,level:string}}
type Service={name:string,phase?:string,state:string,healthy:boolean}
type Power={level:string,status:string,title:string,label:string}
const cpu=model<{average?:number,cores?:Core[]}>({})
const services=model<{open:boolean,rows?:Service[]}>({open:false})
const power=model<{agx?:Power,lpmu?:Power}>({})
const account=model<{username?:string,level?:string,logged:boolean,language?:string}>({logged:false})
export const resources={
 cpu:cpu.publish, power:power.update, account:account.update,
 services(patch:Parameters<typeof services.update>[0]){
  const old=services.read().rows
  const rows=patch?.rows
  if(rows&&old&&patch.open===undefined&&rows.length===old.length&&rows.every((r,i)=>{
   const prev=old[i]
   return r.name===prev.name&&r.state===prev.state&&r.phase===prev.phase&&r.healthy===prev.healthy
  }))return
  if(rows&&patch.open===undefined)services.publish(patch)
  else services.update(patch)
 }
}

export function Account(){
 const {username,level,logged,language}=account.useValue()
 const label=language?t(logged?'security.logoutBtn':'security.login'):''
 const host=useRef<HTMLSpanElement>(null)
 const name=useRef<HTMLSpanElement>(null)
 const word=useRef<HTMLSpanElement>(null)
 const [layout,setLayout]=useState<'full'|'label'|'hint'>('hint')
 useLayoutEffect(()=>{
  if(!logged)return
  const slot=host.current!,bar=slot.closest<HTMLElement>('.user-menu')!
  const header=bar.closest('header')!,brand=header.querySelector<HTMLElement>('.brand')!
  const status=bar.querySelector<HTMLElement>('#ws-status')!
  // The navigation can mount after the account, then move to the bottom.
  // Measure the fixed neighbours, excluding the slot as it animates.
  const measure=()=>{
   const beside=header.querySelector('nav.nav')??brand
   const free=header.getBoundingClientRect().right-beside.getBoundingClientRect().right
   const tools=bar.offsetWidth-slot.offsetWidth-status.offsetWidth
   const space=free-tools-18 // 8px between rims, plus room for the press
   bar.toggleAttribute('data-status-dot',space<32+112)
   const room=space-status.offsetWidth
   const action=word.current!.offsetWidth+16+8+2*14 // icon, gap and md insets
   setLayout(room<action?'hint':room<action+name.current!.scrollWidth+15?'label':'full')
  }
  const observer=new ResizeObserver(measure)
  for(const el of [header,brand,status,word.current!])observer.observe(el)
  const nav=header.querySelector('nav')
  if(nav)observer.observe(nav)
  // If the viewport narrows during a reveal, fit before the browser paints.
  const resize=()=>flushSync(measure)
  window.addEventListener('resize',resize)
  measure()
  return ()=>{
   observer.disconnect()
   window.removeEventListener('resize',resize)
   bar.removeAttribute('data-status-dot')
  }
 },[logged,username,label,level])
 const hint=logged&&layout==='hint'
 return <span ref={host} className={'user-auth'+(logged?' is-auth':'')} data-layout={layout}>
  <span className="user-name-wrap"><span ref={name} id="user-name" className="t-label" title={logged?t('ui.permissionLevel')+': '+level:''}>
   {logged?username:language?t('ui.notLoggedIn'):''}
  </span></span>
  <Tooltip delay={100}>
   <TooltipTrigger render={<UtilityButton/>} type="button" id="login-btn"
    className={logged?'is-logout transition-[padding] '+GLASS_REVEAL:undefined} aria-label={label}
    onTransitionRun={e=>{if(e.propertyName==='width')followGlass(e.currentTarget.closest('.user-menu')!)}}
    onClick={()=>logged?clientActions.logout():clientActions.showLoginModal()}>
    {logged?<GlassReveal keep shown={false} word={<span ref={word} className="logout-word">{label}</span>}>
     <svg className="i" aria-hidden="true"><use href="#ri-logout-box-r-line"/></svg>
    </GlassReveal>:<><svg className="i" aria-hidden="true"><use href="#ri-login-box-line"/></svg>{label}</>}
   </TooltipTrigger>
   <TooltipContent side="bottom" align="end" sideOffset={12} className="account-hint">
    {hint&&<GlassCard className="rounded-[18px] px-4 py-2.5 text-center">
     <div className="text-xs font-medium">{username}</div>
     <div className="text-sm font-semibold">{label}</div>
    </GlassCard>}
   </TooltipContent>
  </Tooltip>
 </span>
}
export function Cpu(){
 const {average,cores}=cpu.useValue()
 return <>
  <div className="bigrow"><span className="t-big" id="cpu-avg">{average??'-'}</span><span className="t-unit">%</span></div>
  <div id="cpu-cores">
   {cores?.map(({id,ch})=><div key={id} className="meter" data-core-id={id}>
    <div className="kv"><span>Core {id}</span><span>{ch?ch.shown+'%':'-'}</span></div>
    <div className="bar"><i className={ch?.level} style={{width:(ch?ch.ema.toFixed(1):'0')+'%'}}/></div>
   </div>)}
  </div>
 </>
}
export function PowerButton({device,activate}:{device:'agx'|'lpmu',activate:React.MouseEventHandler}){
 const value=power.useValue()[device]
 const agx=device==='agx',status=value?.status||t(agx?'system.powerOff':'system.lpmuUnknown')
 const label=value?.label||t(agx?'system.agxPowerName':'system.lpmuPowerName')+' · '+status
 const caption=<span className="pw-txt"><span className="nm">{t('computerNames.'+device)}</span>
   <span className="st"><GlassSwap>{status}</GlassSwap></span>
 </span>
 return <GlassButtonGroupItem id={device+'-power-btn'} type="button" className={'pw '+(value?.level??(agx?'':'warn'))}
  onClick={activate} aria-label={label} title={value?.title}
  onTransitionRun={e=>{if(e.propertyName==='width')followGlass(e.currentTarget.parentElement??e.currentTarget)}}>
  <GlassReveal word={caption} shown={false} keep>
   <span className="pw-dot" aria-hidden="true"/>
   <svg className="i" aria-hidden="true"><use href={agx?'#ri-cpu-line':'#ri-computer-line'}/></svg>
  </GlassReveal>
 </GlassButtonGroupItem>
}
export function Services(){
 const {rows,open}=services.useValue()
 const trigger=useRef<HTMLButtonElement>(null)
 const count=rows?.filter(s=>s.state==='RUNNING').length??'-',total=rows?.length??'-'
 const title=t('system.services')
 return <>
  <Control ref={trigger} type="button" className="btn sm icon reveal" id="services-trigger" aria-haspopup="dialog" aria-label={title+' '+count+' / '+total}
    reveal={<>{title} <span id="services-running">{count}</span> / <span id="services-total">{total}</span></>}
    onClick={()=>services.update({open:true})}>
    <svg className="i" aria-hidden="true"><use href="#ri-stack-line"/></svg>
  </Control>
  {createPortal(<GlassDialog open={open} onOpenChange={next=>services.update({open:next})}
    onOpenChangeComplete={next=>{if(!next)trigger.current?.focus({preventScroll:true})}}>
   <GlassDialogContent id="services-modal" className="home-dialog" style={homeWidth('form')} initialFocus="[data-close-services]">
    <GlassDialogTitle>{t('system.serviceStatusTitle')}</GlassDialogTitle>
    <div className="min-h-0 overflow-auto"><div className="grp" id="services-body">
     {rows?.map(s=><div className="row" key={s.name}>
      <div className="rl">{s.name}{s.phase&&<small>{clientActions.servicePhaseLabel(s.phase)}</small>}</div>
      <div className="rc">
       <span className={'state '+(s.state==='RUNNING'&&s.healthy?'ok':s.state==='ERROR'?'bad':'warn')}>{clientActions.userStateLabel(s.state)}</span>
       <GlassButton size="md" onClick={()=>clientActions.serviceAction(s.name,'restart')}><svg className="i" aria-hidden="true"><use href="#ri-restart-line"/></svg>{t('system.reboot')}</GlassButton>
      </div>
     </div>)}
    </div></div>
    <GlassDialogFooter className="home-footer shrink-0"><GlassDialogClose data-close-services="" variant="solid">{t('common.close')}</GlassDialogClose></GlassDialogFooter>
   </GlassDialogContent>
  </GlassDialog>,document.body)}
 </>
}
