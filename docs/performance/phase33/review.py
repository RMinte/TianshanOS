"""Recheck P3.3 without connecting to the lab. Python 3 standard library."""
from pathlib import Path
from statistics import mean, median
import json
from math import ceil
root=Path(__file__).resolve().parent
def lines(p):
    return list(map(json.loads,p.read_text().splitlines()))
def display(o):
    if isinstance(o,dict):return {k:display(v) for k,v in o.items()}
    if isinstance(o,list):return [display(v) for v in o]
    return round(o,4) if isinstance(o,float) else o
def stats(v):
    return dict(n=len(v),mean=mean(v),median=median(v),low=min(v),high=max(v),over_100ms=sum(x>100 for x in v))
def change(a,b):
    return 100*(a-b)/a
def summarize(arm):
    p=root/arm
    m=lines(p/'meter.jsonl')
    rows=m[1:]
    events=sorted((t,k) for r in rows for t,k in r['events'])
    starts=[x for x,k in events if k==1]
    br=json.loads((p/'browser.json').read_text())
    ts=lines(p/'timing.jsonl')
    assert len(br)==len(starts)==len(ts)==6
    assert len({z['us'] for z in rows})==len(rows)
    warm=[]
    cold=[]
    def usage(begin,end):
        g=[z for z in rows if z['us']+z['start']-z['end']>=begin and z['us']+z['mem_end']-z['start']<=end]
        cpu,i0,i1=[(b-a)%2**32 for a,b in zip(g[0]['cpu'],g[-1]['cpu'])]
        return dict(cpu_pct=100*(1-(i0+i1)/(2*cpu)),free_B=median(z['free'] for z in g),low_B=min(z['free'] for z in g),
                    psram_free_B=median(z['psram'] for z in g),min_block_KiB=min(z['block'] for z in g)/1024)
    trials=[]; windows=[]
    for i,(t,b,r) in enumerate(zip(starts,br,ts)):
        ev=[(q,k) for q,k in events if t<=q<t+43e6]
        def tt(k):return [q for q,l in ev if l==k]
        def one(k):
            v,=tt(k)
            return v
        write=one(56)
        match=one(47)
        assert 0<=write-match<10000
        u=b['events'];click=b['click']
        assert b['trigger']==1 and not any(z[1]=='hidden' for z in u)
        def first(k):return next(z[0] for z in u if z[1]==k)
        assert b['ready'][2]=='ready' and 0<=write-1000*b['ready'][3]<2000
        lamps=[z for z in u if z[1]=='dom' and z[3:5]==b['ready'][:2] and z[2] in ('starting','checking','ready')]
        assert lamps[-1][3:]==b['ready'] and lamps[-1][2]=='ready'
        assert all(z[-1] for z in u if z[1] in ('raf','raf2'))
        # Use the identical monotonic browser clock for click, lamps and frame.
        first_state=lamps[0][0]-click
        checking=next(z[0] for z in lamps if z[2]=='checking')-click
        frame=first('raf')
        frame2=first('raf2')
        assert b['events'][-1][1]=='raf2'
        near=[z for z in rows if abs(z['us']-write)<12e6]
        margin=lambda z:2+abs(z['us']-write)*2e-7
        lo=max((z['start']-z['us'])/1e3-margin(z) for z in near)
        hi=min((z['end']-z['us'])/1e3+margin(z) for z in near)
        assert lo<=hi
        anchor=write/1e3+m[0]['epoch_ns']/1e6+(lo+hi)/2
        reply=next(z for z in u if z[1]=='reply' and z[4:]==b['ready'])
        req=next(z[0] for z in u if z[1:]==['list',reply[2]])
        assert first('trigger')<=req<=reply[0]<=lamps[-1][0]<=frame<=frame2
        script=1000*(b['script'][1]-b['script'][0])
        assert abs(script-1000*b['s'])<10
        assert len(tt(40))==1 and not tt(54) and not tt(50)
        rounds=tt(45)
        assert len(rounds)==len(tt(53))+1==len(tt(43))
        checks_end=tt(46)+tt(47)
        # Terminal check and preceding complete rounds, measured on device.
        counters=[next(row['watch_cpu'] for row in rows if e+2e4<row['us']<e+28e5) for e in checks_end]
        assert all(y>x for x,y in zip(counters,counters[1:]))
        cold.append(counters[0]/1000)
        warm.extend(((stop-start)/1000,(y-x)/1000) for start,stop,x,y in zip(rounds[1:],checks_end[1:],counters,counters[1:]))
        gaps=[(s-e)/1000 for s,e in zip(rounds[1:],checks_end)]
        assert all(2990<x<3040 for x in gaps)
        cpu_us=next(z['watch_cpu'] for z in rows if one(55)+2e4<z['us']<write+3e6)
        states=usage(rounds[0],match)
        notices=[z for z in u if z[1]=='data']
        assert len(notices)==r['notices']
        assert all(z[-1] for z in notices)
        cadence=mean((a-b)/1000 for a,b in zip(tt(43)[1:],tt(43)))
        # The observer starts manually reading the log 10 s after the second
        # frame and a short control handoff. This window captures association.
        windows.append(frame2+10000)
        trial=dict(script_s=b['s'],script_hash=b['sha256'],sleep_ms=script,
          first_state=lamps[0][2],first_state_ms=first_state,checking_ms=checking,
          browser_trigger_ack_ms=first('ack')-click,device_ack_ms=(one(3)-t)/1000,
          dispatch_to_launch_ms=(one(25)-t)/1000,dispatch_to_receipt_ms=(one(26)-t)/1000,
          write_ms=(write-t)/1000,est_clock_halfwidth_ms=(hi-lo)/2,
          write_to_request_ms=req-anchor,request_to_reply_ms=reply[0]-req,
          write_to_dom_ms=lamps[-1][0]-anchor,write_to_frame_ms=frame-anchor,write_to_frame2_ms=frame2-anchor,
          click_to_frame_ms=frame-click,click_excluding_sleep_ms=frame-click-script,
          detection_proxy_lo_ms=(match-one(26))/1000-script,detection_proxy_hi_ms=(match-one(25))/1000-script,
          queries_0_3s=sum(z[1]=='list' and 0<=z[0]-click<3000 for z in u),launch_connection_end_recorded=bool(tt(22)),notices=len(notices),queries=sum(z[1]=='list' for z in u),watch_checks=len(rounds),connections=len(tt(40)),
          reuse=len(tt(53)),check_wait_min_ms=min(gaps),check_wait_max_ms=max(gaps),check_cadence_ms=cadence,
          task_ms=cpu_us/1000,watch=states,fixed=usage(rounds[0],rounds[0]+28e6),after=usage(write+3e5,write+9.5e6))
        for name,key in [('write_to_dom_ms','dom'),('write_to_frame_ms','raf'),('click_to_frame_ms','user'),('write_ms','write'),('queries','queries'),('connections','connections')]:
            assert abs(trial[name]-r[key])<0.001
        assert abs(states['cpu_pct']-r['watch']['cpu'])<.001
        trials.append(trial)
    probes=[(z[start]/1000,(z[end]-z[start])/1000) for z in rows for start,end in [('start','end'),('end','mem_end')]]
    log_windows=[[dt for s,dt in probes if w<=s<w+2000] for w in windows]
    outside=[dt for s,dt in probes if not any(w<=s<w+2000 for w in windows)]
    all_near=[dt for vs in log_windows for dt in vs]
    assert len(all_near)+len(outside)==len(probes)
    for trial,g in zip(trials,log_windows):trial['log_window_slowest_probe_ms']=max(g)
    avg={k:mean(tr[k] for tr in trials) for k in trials[0] if type(trials[0][k]) in (int,float)}
    for stage in ['watch','fixed','after']:
        avg[stage]={k:(mean if k=='cpu_pct' else min if k.startswith(('low','min_')) else median)(tr[stage][k] for tr in trials) for k in trials[0][stage]}
    work_s=mean(y for x,y in warm)/1000
    cost_s=mean(x for x,y in warm)/1000
    budget=[dict(wait_s=g,checks_per_min=60/(g+cost_s),steady_task_dual_pp=100*work_s/(2*(g+cost_s)),mean_wait_to_next_check_if_uniform_s=(g+cost_s)/2) for g in (3,1.5,1)]
    return dict(records=trials,aggregate=avg,per_check=dict(first_cpu_ms=mean(cold),additional_cpu_ms=work_s*1000,additional_elapsed_ms=cost_s*1000,n=len(warm)),illustrative_budget=budget,near_log_view=stats(all_near),outside_log_view=stats(outside))
out={k:summarize(k) for k in ['A','B']}
a,b=[out[k]['aggregate'] for k in 'AB']
pairs=[]
for u,v in zip(out['A']['records'],out['B']['records']):
    assert (u['script_s'],u['script_hash'])==(v['script_s'],v['script_hash'])
    pairs.append(dict(s=u['script_s'],**{key:v[key]-u[key] for key in ('first_state_ms','write_to_frame_ms','click_to_frame_ms','write_ms','checking_ms')}))
out['B_minus_A']=pairs
out['reductions_pct']={k:change(a[k],b[k]) for k in ('first_state_ms','write_to_dom_ms','write_to_frame_ms','click_to_frame_ms','click_excluding_sleep_ms')}
out['B_upper_frame_ms']=max(t['est_clock_halfwidth_ms']+t['write_to_frame_ms'] for t in out['B']['records'])
out['B_upper_second_frame_ms']=max(t['est_clock_halfwidth_ms']+t['write_to_frame2_ms'] for t in out['B']['records'])
final=json.loads((root/'final.json').read_text())
assert final['original']==final['final'] and not final['meter']
print(json.dumps(display(out),ensure_ascii=False,indent=2))
