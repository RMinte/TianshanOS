import {useMemo,useSyncExternalStore,type ReactNode} from 'react'
import {GlassTabs as Tabs,type GlassTabsProps} from '@/components/liquid-glass/glass-tabs'
import {GlassLens as Lens,type GlassLensProps} from '@/components/liquid-glass/glass-lens'
import {GlassTabBar as TabBar,type GlassTabBarProps} from '@/components/liquid-glass/glass-tab-bar'
import {Checkbox as KitCheckbox,type CheckboxProps} from '@/components/liquid-glass/controls/Checkbox'
import {Switch as KitSwitch,type SwitchProps} from '@/components/liquid-glass/controls/Switch'

// The kit samples its selected option when the lens is mounted, resized or
// moved. A palette change need not move anything. Recreate only the optical
// control; selected values, form drafts and in-flight work stay with the page.
let revision=0
const listeners=new Set<()=>void>()
function refresh(){revision++;listeners.forEach(listener=>listener())}
function subscribe(listener:()=>void){
 if(!listeners.size)window.addEventListener('themeChanged',refresh)
 listeners.add(listener)
 return ()=>{
  listeners.delete(listener)
  if(!listeners.size)window.removeEventListener('themeChanged',refresh)
 }
}
const snapshot=()=>revision
export function useAppearanceRevision(){return useSyncExternalStore(subscribe,snapshot,snapshot)}
export function GlassLens(props:GlassLensProps){
 return <Lens key={useAppearanceRevision()} {...props}/>
}
export function GlassTabs<T extends string>(props:GlassTabsProps<T>){
 return <Tabs key={useAppearanceRevision()} surface="hybrid" highlightClassName="selected-surface" {...props}/>
}
export function GlassTabBar<T extends string>(props:GlassTabBarProps<T>){
 return <TabBar key={useAppearanceRevision()} {...props}/>
}
export function useInk(token:string){
 const revision=useAppearanceRevision()
 return useMemo(()=>typeof document==='undefined'?undefined:getComputedStyle(document.documentElement).getPropertyValue(token).trim(),[revision,token])
}
export function Switch(props:SwitchProps){
 return <KitSwitch color={useInk('--switch-on-bg')||'#34c759'} {...props}/>
}
export function Checkbox(props:CheckboxProps){
 return <KitCheckbox size="sm" color={useInk('--chk-bg')||undefined} {...props}/>
}

// The moving lens serializes the icon into an independent SVG image. An
// external <use> loses its document there. Reuse the actual sprite geometry.
const icons=new Map<string,ReactNode>()
export function LensIcon({name}:{name:string}){
 const id=name==='text'?'ri-text':'ri-'+name+'-line'
 if(!icons.has(id)){
  const symbol=document.getElementById(id)
  if(!symbol)return null
  const lines=Array.from(symbol.children,(node,i)=>node.localName==='circle'?
   <circle key={i} cx={node.getAttribute('cx')!} cy={node.getAttribute('cy')!} r={node.getAttribute('r')!}/>:
   <path key={i} d={node.getAttribute('d')!}/>)
  icons.set(id,<svg aria-hidden="true" className="i" data-symbol={id} viewBox={symbol.getAttribute('viewBox')!}
   fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{lines}</svg>)
 }
 return icons.get(id)
}
