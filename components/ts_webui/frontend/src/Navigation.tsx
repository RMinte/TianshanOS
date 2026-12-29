import {GlassLens,GlassTabBar,LensIcon} from './ThemeControls'
import {useRail} from './useRail'
import {useSyncExternalStore} from 'react'
import {GlassLayer} from '@/components/liquid-glass'

// As in GlassTabs, the lens or button inside the track owns the press light.
const track={pointerLight:false}
export function HeaderGlass(){
  return <GlassLayer surface="hybrid" swell={false} optics={track}/>
}

const sections=[
  ['/','system','dashboard-3'],
  ['/network','network','network'],
  ['/files','files','folder'],
  ['/terminal','terminal','terminal'],
  ['/automation','automation','thunderstorms'],
  ['/security','security','shield']
] as const
const compact=matchMedia('(max-width:719px)')
const subscribers=new Set<()=>void>()
let state={root:false,route:'/',language:''}
function subscribe(fn:()=>void){
  subscribers.add(fn)
  compact.addEventListener('change',fn)
  return ()=>{subscribers.delete(fn);compact.removeEventListener('change',fn)}
}
export function syncNavigation(){
  const path=location.hash.slice(1).split('?')[0]
  const route=sections.some(([key])=>key===path)?path:'/'
  state={root:api.isLoggedIn()&&api.isRoot(),route,language:i18n.isReady()?i18n.getLanguage():''}
  subscribers.forEach(fn=>fn())
}

export function Navigation(){
  const {root,route,language}=useSyncExternalStore(subscribe,()=>state)
  const mobile=useSyncExternalStore(subscribe,()=>compact.matches)
  const {rail,panning}=useRail<HTMLElement>(route,language+root+mobile)
  if(!language)return null
  const items=sections.filter(([,key])=>root||!['terminal','automation'].includes(key))
    .map(([value,key,icon])=>({value,label:t('nav.'+key),icon:<LensIcon name={icon}/>}))
  const selected=items.find(item=>item.value===route)?.value??'/'
  const title=language==='zh-CN'?'主导航':'Main navigation'
  if(mobile)return <nav ref={rail} className="mobile-sections" data-count={items.length} aria-label={title}>
    <div className="mobile-track" style={{minWidth:'calc('+items.length+' * var(--tab-min) + 36px)'}}>
      <GlassTabBar aria-label={title} items={items} value={selected} className="mx-auto"
        onValueChange={value=>{if(!panning.current)location.hash=value}}/>
    </div>
  </nav>
  return <nav ref={rail} className="nav has-lens" aria-label={title}>
    <div className="header-glass relative isolate inline-flex shrink-0 items-center gap-1 rounded-full p-1" role="tablist" aria-label={title} data-glass-host="">
      <HeaderGlass/>
      <GlassLens surface="hybrid" value={selected}/>
      {items.map(({value,label},index)=>
        <a key={value} role="tab" className={'nav-link'+(value===selected?' active':'')} href={'#'+value} aria-selected={value===selected}
          onClick={event=>{if(panning.current)event.preventDefault()}} aria-controls="page-content" tabIndex={value===selected?0:-1} onKeyDown={event=>{
            if(event.metaKey||event.ctrlKey||event.altKey)return
            const target=({ArrowRight:index+1,ArrowLeft:index-1,Home:0,End:items.length-1} as Record<string,number>)[event.key]
            if(target===undefined)return
            event.preventDefault()
            const next=items[(target+items.length)%items.length]
            event.currentTarget.parentElement?.querySelector<HTMLAnchorElement>('a[href="#'+next.value+'"]')?.focus()
            location.hash=next.value
          }}>
          {value===selected&&<span data-glass-highlight="" className="absolute inset-0 rounded-full bg-black/[0.075] dark:bg-black/[0.34] [[data-glass-moving]_&]:opacity-0"/>}
          <span className="relative z-20">{label}</span>
        </a>)}
    </div>
  </nav>
}
