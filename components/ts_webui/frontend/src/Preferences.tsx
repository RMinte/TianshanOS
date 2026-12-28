import {GlassTabs} from '@/components/liquid-glass/glass-tabs'
import {useContext,useEffect,useMemo,useRef,useSyncExternalStore,type CSSProperties,type ReactNode} from 'react'
import {useAppearanceRevision} from './ThemeControls'
import {whenSettled} from '@/components/liquid-glass/glass-layer'
import {Menu,MenuRadioItem} from '@ui-sdk/react/menu'
import {GlassMenuTrigger,GlassMenuRadioGroup,GlassMenuContent} from '@/components/liquid-glass/glass-menu'
import {Popover,PopoverTrigger} from '@ui-sdk/react/popover'
import {GlassButtonGroup,GlassButtonGroupItem} from '@/components/liquid-glass/glass-button-group'
import {GlassPopupContext,useGlassPopup} from '@/components/liquid-glass/glass-popup'
import {GlassPopoverContent,GlassPopoverTitle} from '@/components/liquid-glass/glass-popover'

type Mode='light'|'dark'|'auto'
declare const tsTheme:{
 getMode():Mode
 setMode(mode:Mode):void
 getPackId():string
 getRegistry():Array<{id:string,name:{zh:string,en:string},preview:string[]}>
 selectPack(id:string):Promise<void>
}
declare function selectLanguage(code:string):Promise<boolean>
type Menu='login'|'workbench'|'appearance'|null
let opened:Menu=null
let epoch=0
const listeners=new Set<()=>void>()
function subscribe(fn:()=>void){
 listeners.add(fn)
 return ()=>{listeners.delete(fn)}
}
function refresh(){epoch++;listeners.forEach(fn=>fn())}
function open(next:Menu){opened=next;refresh()}
export function closePreferences(){if(opened)open(null)}
function useMenu(menu:Menu){
 useSyncExternalStore(subscribe,()=>epoch)
 return {open:opened===menu,onOpenChange:(show:boolean)=>{
  if(show)open(menu)
  else if(opened===menu)open(null)
 }}
}
function ready(){return typeof i18n!=='undefined'&&i18n.isReady()}
Object.assign(window,{
 closeLanguageMenu(){if(opened==='login'||opened==='workbench')open(null)},
 closeThemeMenu(){if(opened==='appearance')open(null)},
 syncThemeMenuUI:refresh,
})
window.addEventListener('languageChanged',refresh)
window.addEventListener('languageReady',refresh)
window.addEventListener('themeChanged',refresh)

export function Language({login=false}:{login?:boolean}){
 const props=useMenu(login?'login':'workbench')
 const lang=ready()?i18n.getLanguage():document.documentElement.lang
 const label=ready()?t('common.switchLang'):'Switch language / 切换语言'
 return <Menu {...props}>
  <GlassMenuTrigger asChild>
   <GlassButtonGroupItem className={'utility-trigger'+(login?' lang-btn':'')} aria-label={label} title={label}>
    <svg className="i" aria-hidden="true"><use href="#ri-global-line"/></svg>
   </GlassButtonGroupItem>
  </GlassMenuTrigger>
  {(!opened||props.open)&&<GlassMenuContent id="lang-menu" anchor={login?undefined:'.user-menu'} align="end" sideOffset={12} aria-label={label}>
    <GlassMenuRadioGroup value={lang} onValueChange={value=>{if(value!==lang)void selectLanguage(value);open(null)}}>
      {typeof i18n!=='undefined'&&Object.entries(i18n.getSupportedLanguages()).map(([code,language],index)=>
       <MenuRadioItem key={code} {...popupItem(index)} value={code} lang={code} closeOnSelect
         className={'lang-choice theme-pack-item'+(lang===code?' active':'')}>
        <span className="theme-pack-name">{language.name}</span>
        <svg className="i theme-pack-chk" aria-hidden="true"><use href="#ri-check-line"/></svg>
       </MenuRadioItem>)}
    </GlassMenuRadioGroup>
  </GlassMenuContent>}
 </Menu>
}
// The whole toolbar is the stretch anchor. Keep the closing panel mounted
// until it settles, unless another tool takes over the shared glass.
export function UtilityGroup({className,children}:{className:string,children:ReactNode}){
 const glass=useGlassPopup({opening:'stretch'})
 const revision=useAppearanceRevision()
 // Stretch caches the page behind both canvases until its springs settle.
 // Reattach those canvases to the same springs, leaving the live slider intact.
 const popup=useMemo<typeof glass>(()=>({
  ...glass,
  setTrigger(canvas){
   const release=glass.setTrigger(canvas)
   return ()=>{
    const host=canvas?.parentElement
    const ready=host?.hasAttribute('data-glass-ready')
    release()
    // The kit clears this on detach but sets it only on the first draw of
    // the shared popup. Preserve it when the same toolbar is rebound.
    if(ready&&host?.isConnected)host.dataset.glassReady=''
   }
  }
 }),[glass,revision])
 const zh=useSyncExternalStore(subscribe,()=>ready()&&i18n.getLanguage()==='zh-CN')
 const label=zh?'外观与语言':'Appearance and language'
 return <GlassPopupContext.Provider value={popup}>
  <GlassButtonGroup className={className} aria-label={label}>{children}</GlassButtonGroup>
 </GlassPopupContext.Provider>
}
const popupItem=(index:number)=>({'data-glass-item':'',style:{'--glass-i':index} as CSSProperties})
export function Appearance(){
 const props=useMenu('appearance')
 const popup=useContext(GlassPopupContext)
 const panel=useRef<HTMLDivElement>(null)
 // The track looks through the panel. Sample it once the panel has repainted.
 useEffect(()=>{
  if(!props.open)return
  let timer=0
  whenSettled(id=>{timer=id},()=>{
   panel.current?.querySelector('[role=radiogroup]')?.dispatchEvent(new Event('glass-measure'))
  })
  return ()=>clearTimeout(timer)
 },[props.open,popup])
 const en=ready()&&i18n.getLanguage()==='en-US'
 const label=ready()?t('common.switchTheme'):'外观 / Appearance'
 return <Popover {...props}>
  <PopoverTrigger render={<GlassButtonGroupItem/>} id="theme-toggle" title={label} aria-label={label} className="utility-trigger">
    <svg className="i" aria-hidden="true"><use href="#ri-color-filter-line"/></svg>
  </PopoverTrigger>
  {ready()&&(!opened||props.open)&&<GlassPopoverContent ref={panel} over="edge" align="end" sideOffset={12} anchor=".user-menu" id="theme-menu" className="appearance-panel">
    <GlassPopoverTitle {...popupItem(0)}>{t('common.appearanceMode')}</GlassPopoverTitle>
    <div {...popupItem(1)} className="flex">
      <GlassTabs size="sm" className="equal-options" aria-label={t('common.appearanceMode')} value={tsTheme.getMode()}
        onValueChange={mode=>tsTheme.setMode(mode)}
        options={[{value:'light',label:t('common.modeLight')},{value:'dark',label:t('common.modeDark')},{value:'auto',label:t('common.modeAuto')}]}/>
    </div>
    <h3 {...popupItem(2)} className="palette-label px-1 text-base font-semibold tracking-tight">{t('common.themePalette')}</h3>
    <div className="theme-pack-list" role="group" aria-label={t('common.themePalette')}>
      {tsTheme.getRegistry().map(({id,name,preview:[a,b,c]},index)=>{
        const selected=id===tsTheme.getPackId()
        return <button type="button" key={id} {...popupItem(3+index)} className={'theme-pack-item'+(selected?' active':'')} data-pack={id} aria-pressed={selected} onClick={()=>tsTheme.selectPack(id)}>
          <span className="theme-swatch" aria-hidden="true" style={{background:'linear-gradient(135deg,'+a+' 0% 34%,'+b+' 34% 67%,'+c+' 67% 100%)'}}/>
          <span className="theme-pack-name">{en?name.en:name.zh}</span>
          <svg className="i theme-pack-chk" aria-hidden="true"><use href="#ri-check-line"/></svg>
        </button>
      })}
    </div>
  </GlassPopoverContent>}
 </Popover>
}
