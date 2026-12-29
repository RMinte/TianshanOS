import {useSyncExternalStore} from 'react'
import {GlassBadge} from '@/components/liquid-glass'

let version=''
const listeners=new Set<()=>void>()
function subscribe(fn:()=>void){
  listeners.add(fn)
  return ()=>{listeners.delete(fn)}
}
export function updateVersion(next:string){
  if(version===next)return
  version=next
  listeners.forEach(fn=>fn())
}
export function UpdateBadge(){
  const available=useSyncExternalStore(subscribe,()=>version)
  if(!available)return null
  return <span className="absolute -top-4 -right-2 z-10 pointer-events-none" role="status" aria-label={available}>
    <GlassBadge>New</GlassBadge>
  </span>
}
