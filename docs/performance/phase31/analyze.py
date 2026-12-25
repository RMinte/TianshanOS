"""Run in phase31. Use MCU time for CPU and intervals, Mac time for page observations."""
import json,statistics as st
from pathlib import Path
data=list(map(json.loads,Path('meter.jsonl').read_text().splitlines()))
ui=json.loads(Path('browser.json').read_text())
origin=data[0]['epoch_ns']/1e6
rows=[r for r in data if 'us' in r]
events=sorted((t,k) for r in rows for t,k in r['events'])
def stats(a,b):
 group=[r for r in rows if a<=r['us']<=b]
 if len(group)<2:return None
 dt,c0,c1=[q-p for p,q in zip(group[0]['cpu'],group[-1]['cpu'])]
 cpu=[round((1-c/dt)*100,2) for c in (c0,c1,(c0+c1)/2)]
 mem={k:[min(r[k] for r in group),st.median(r[k] for r in group)] for k in ('free','minimum','block','psram')}
 w=[r['watch'] for r in group if r['watch']!=None]
 return dict(n=len(group),duration_s=round(dt/1e6,3),cpu=cpu,watch_observed_s=round((max(w)-min(w))/1e6,3) if w else 0,**mem)
for idx,(page,t) in enumerate(zip(ui,[t for t,k in events if k==1])):
 group=[r for r in rows if t-14e6<=r['us']<=t+42e6]
 offsets=[(origin+(r['start']-r['us'])/1000,origin+(r['end']-r['us'])/1000) for r in group]
 lo=max(l for l,h in offsets);hi=min(h for l,h in offsets)
 base=(lo+hi)/2
 ev=[(j-t,k) for j,k in events if t<=j<t+45e6]
 def take(k,after=-1):return next(j for j,v in ev if v==k and j>after)
 rounds=[]
 for j,k in ev:
  if k==45:
   end=min(q for q,v in ev if q>j and v in (46,47))
   times=[j]+[take(n,j) for n in (31,32,33,34,41,42,43,44)]+[end]
   rounds.append([round(q/1000,3) for q in times])
 first=take(45);last=take(47)
 ready=take(9,last);sent=take(6,ready)
 mark=page['script_s'];wait=(mark[1]-mark[0])*1000
 results=dict(index=idx+1,clock_ms=[lo,hi],click_to_dispatch_ms=base+t/1000-page['zero_ms'],
  events_ms=[[j/1000,k] for j,k in ev if j<=first or j>=last and j<=sent],rounds_ms=rounds,
  idle=stats(t-15e6 if idx!=2 else t-6e6,t-0.2e6),watch=stats(t+first,t+last),after=stats(t+last+0.3e6,t+last+9.5e6),
  wait_ms=round(wait,3),exec_return_proxy_ms=[round((last-take(k))/1000-wait,3) for k in (27,25)],
  page_wait_ms=(sent-last)/1000)
 print(json.dumps(results))
