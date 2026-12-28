import {useSyncExternalStore} from 'react'
import {flushSync} from 'react-dom'

// Synchronous device snapshots for the event-driven WS, REST and route clients.
// A view subscribes only to the resource it displays.
export function model<T extends object>(initial:T){
 let value=initial
 const listeners=new Set<()=>void>()
 const read=()=>value
 function subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
 function update(patch:Partial<T>|null){
  value=patch?{...value,...patch}:initial
  flushSync(()=>listeners.forEach(fn=>fn()))
 }
 function useValue(){return useSyncExternalStore(subscribe,read)}
 return {useValue,update,read}
}
