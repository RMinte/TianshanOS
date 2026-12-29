import {GlassTabs} from '@/components/liquid-glass/glass-tabs'
import {useEffect,useMemo,useRef,useSyncExternalStore,type ComponentProps,type ReactNode} from 'react'
import {useAppearanceRevision} from './ThemeControls'
import {createPortal} from 'react-dom'
import {Toolbar,ToolbarButton} from '@ui-sdk/react/toolbar'
import {HeaderGlass} from './Navigation'
import {whenSettled} from '@/components/liquid-glass/glass-layer'
import {Menu,MenuRadioItem} from '@ui-sdk/react/menu'
import {GlassMenuTrigger,GlassMenuRadioGroup,GlassMenuContent} from '@/components/liquid-glass/glass-menu'
import {Popover,PopoverTrigger} from '@ui-sdk/react/popover'
import {GlassButtonGroupItem} from '@/components/liquid-glass/glass-button-group'
import {GlassPopupAnchor,GlassPopupContext,useGlassPopup} from '@/components/liquid-glass/glass-popup'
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
 const source=useRef<HTMLSpanElement>(null)
 const glass=useGlassPopup({opening:'stretch'})
 const revision=useAppearanceRevision()
 const popup=useMemo<typeof glass>(()=>({
  ...glass,
  setPanel(canvas,hold,shadow){
   const release=glass.setPanel(canvas,hold,shadow)
   const stop=shadow&&followPanel(shadow,source.current!)
   return ()=>{stop?.();release()}
  }
 }),[glass,revision])
 const props={open:opened===menu,onOpenChange:(show:boolean)=>{
  if(show)open(menu)
  else if(opened===menu)open(null)
 }}
 // The trigger lens exists for the panel's lifetime, including the return spring.
 // Its canvas is behind the icon, so the icon itself never stretches or fades.
 const disc=<span ref={source} className="utility-disc" aria-hidden="true"/>
 const anchor=source.current&&createPortal(<GlassPopupAnchor popup={popup}/>,source.current)
 return {props,disc,anchor,popup}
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
 const {props,disc,anchor,popup}=useMenu(login?'login':'workbench')
 const lang=ready()?i18n.getLanguage():document.documentElement.lang
 const label=ready()?t('common.switchLang'):'Switch language / 切换语言'
 return <GlassPopupContext.Provider value={popup}><Menu {...props}>
  <GlassMenuTrigger asChild>
   <UtilityButton className={'utility-trigger'+(login?' lang-btn':'')} aria-label={label} title={label}>
    {disc}<svg className="i" aria-hidden="true"><use href="#ri-global-line"/></svg>
   </UtilityButton>
  </GlassMenuTrigger>
  {(!opened||props.open)&&<GlassMenuContent id="lang-menu" anchor={login?undefined:'.user-menu'} align="end" sideOffset={12} aria-label={label}>
    {anchor}
    <GlassMenuRadioGroup value={lang} onValueChange={value=>{if(value!==lang)void selectLanguage(value);open(null)}}>
      {typeof i18n!=='undefined'&&Object.entries(i18n.getSupportedLanguages()).map(([code,language])=>
       <MenuRadioItem key={code} data-glass-pick="" value={code} lang={code} closeOnSelect
         className={'lang-choice theme-pack-item'+(lang===code?' active':'')}>
        <span className="theme-pack-name">{language.name}</span>
        <svg className="i theme-pack-chk" aria-hidden="true"><use href="#ri-check-line"/></svg>
       </MenuRadioItem>)}
    </GlassMenuRadioGroup>
  </GlassMenuContent>}
 </Menu></GlassPopupContext.Provider>
}
export function UtilityButton(props:ComponentProps<typeof ToolbarButton>){
 return <ToolbarButton render={<GlassButtonGroupItem/>} {...props}/>
}

// Follow the same animated rectangle that the kit paints, in both directions.
function followPanel(shadow:HTMLElement,source:HTMLElement){
 const panel=shadow.parentElement!
 const list=panel.querySelector<HTMLElement>(':scope > [data-glass-list]')!
 const bounds=new ResizeObserver(([{contentRect:box}])=>{
  if(!shadow.style.top||!box.width)return
  const {left,right,top,bottom,opacity}=shadow.style
  const x=(parseFloat(left)-parseFloat(right))/2,y=(parseFloat(top)-parseFloat(bottom))/2
  // While the panel is still round, keep the text inside its curved corners.
  const radius=Math.min(parseFloat(shadow.style.borderRadius),box.width/2,box.height/2)
  const trim=radius*(2-Math.SQRT2)
  const scale=Math.min(box.width/panel.offsetWidth,box.height/panel.offsetHeight,
   (box.width-trim)/list.offsetWidth,(box.height-trim)/list.offsetHeight)
  list.style.transform=`translate(${x}px,${y}px) scale(${scale})`
  source.style.opacity=String(Number(opacity)*(1-scale))
 })
 bounds.observe(shadow)
 return ()=>{
  bounds.disconnect()
  source.style.removeProperty('opacity')
  list.style.removeProperty('transform')
 }
}

export function UtilityGroup({className,children}:{className:string,children:ReactNode}){
 const zh=useSyncExternalStore(subscribe,()=>ready()&&i18n.getLanguage()==='zh-CN')
 const label=zh?'外观与语言':'Appearance and language'
 return <Toolbar data-glass-host="" className={className} aria-label={label}>
  <HeaderGlass/>
  {children}
 </Toolbar>
}
export function Appearance(){
 const {props,disc,anchor,popup}=useMenu('appearance')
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
 return <GlassPopupContext.Provider value={popup}><Popover {...props}>
  <PopoverTrigger render={<UtilityButton/>} id="theme-toggle" title={label} aria-label={label} className="utility-trigger">
    {disc}<svg className="i" aria-hidden="true"><use href="#ri-color-filter-line"/></svg>
  </PopoverTrigger>
  {ready()&&(!opened||props.open)&&<GlassPopoverContent ref={panel} over="edge" align="end" sideOffset={12} anchor=".user-menu" id="theme-menu" className="appearance-panel">
    {anchor}
    <GlassPopoverTitle>{t('common.appearanceMode')}</GlassPopoverTitle>
    <div className="flex">
      <GlassTabs size="sm" className="equal-options" aria-label={t('common.appearanceMode')} value={tsTheme.getMode()}
        onValueChange={mode=>tsTheme.setMode(mode)}
        options={[{value:'light',label:t('common.modeLight')},{value:'dark',label:t('common.modeDark')},{value:'auto',label:t('common.modeAuto')}]}/>
    </div>
    <h3 className="palette-label px-1 text-base font-semibold tracking-tight">{t('common.themePalette')}</h3>
    <div className="theme-pack-list" role="group" aria-label={t('common.themePalette')}>
      {tsTheme.getRegistry().map(({id,name,preview:[a,b,c]})=>{
        const selected=id===tsTheme.getPackId()
        return <button type="button" key={id} data-glass-pick="" className={'theme-pack-item'+(selected?' active':'')} data-pack={id} aria-pressed={selected} onClick={()=>tsTheme.selectPack(id)}>
          <span className="theme-swatch" aria-hidden="true" style={{background:'linear-gradient(135deg,'+a+' 0% 34%,'+b+' 34% 67%,'+c+' 67% 100%)'}}/>
          <span className="theme-pack-name">{en?name.en:name.zh}</span>
          <svg className="i theme-pack-chk" aria-hidden="true"><use href="#ri-check-line"/></svg>
        </button>
      })}
    </div>
  </GlassPopoverContent>}
 </Popover></GlassPopupContext.Provider>
}
