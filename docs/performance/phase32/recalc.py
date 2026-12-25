"""Independent, offline P3.2 event replay. Only aggregate values are emitted."""
import json, math
from statistics import mean, median
from pathlib import Path
from collections import Counter
root=Path(__file__).resolve().parent
def read(path):
    return [json.loads(s) for s in path.read_text().splitlines()]
def trim(x):
    if isinstance(x,dict):return {k:trim(v) for k,v in x.items()}
    if isinstance(x,list):return [trim(v) for v in x]
    if type(x) is float:return round(x,4)
    return x
def perf(points):
    assert len(points)>1
    dt,a,b=[(v-u)%2**32 for u,v in zip(points[0]['cpu'],points[-1]['cpu'])]
    return 100*(1-(a+b)/(2*dt))
def review(label):
    data=root/label
    records=[r for r in read(data/'meter.jsonl') if 'us' in r]
    events=sorted((x,k) for row in records for x,k in row['events'])
    dispatch=[x for x,k in events if k==1]
    browser=json.loads((data/'browser.json').read_text())
    prior=read(data/'timing.jsonl')
    assert len(dispatch)==len(browser)==len(prior)==3
    out=[]
    for i,(t,b,r) in enumerate(zip(dispatch,browser,prior)):
        allrows=[a for a in records if t-14e6<=a['us']<t+42e6]
        ev=[((x-t)/1000,k) for x,k in events if t<=x<t+45e6]
        def times(k):return [x for x,c in ev if k==c]
        def first(k):return times(k)[0]
        def cpu_window(start,finish):
            return [a for a in records if (a['us']+a['start']-a['end']-t)/1000>=start and (a['us']+a['mem_end']-a['start']-t)/1000<=finish]
        def period(a,b):return first(b)-first(a)
        wait=1000*(b['script_s'][1]-b['script_s'][0])
        assert len(times(47))==1 and len(times(1))==1
        match=first(47)
        assert first(9)>match
        req=max(q for q in times(4) if q<first(9))
        sent=min(q for q in times(6) if q>first(9))
        assert sent==r['sent'] and match==r['match']
        runs=[]
        for j,start in enumerate(times(45)):
            stop=min(a for a,k in ev if a>start and k in [46,47])
            tags={k:a for a,k in ev if start<=a<=stop}
            assert not 54 in tags and ((40 in tags) != (53 in tags))
            assert all(k in tags for k in [41,42,43,44])
            assert all(k in tags for k in [31,32,33,34])==(40 in tags)
            counts=[m['watch_cpu'] for m in allrows if stop+20<(m['us']-t)/1000<stop+2900]
            assert counts and counts[0]>0
            cpu=(counts[0]-(runs[-1]['counter'] if runs else 0))/1000
            assert cpu>0
            runs.append(dict(fresh=int(40 in tags),counter=counts[0],cpu=cpu,start=start,
                             check=stop-start,prepare=tags[41]-start,read=tags[43]-tags[42],until_read=tags[43],end=stop))
        assert len(runs)==len(r['rounds']) and sum(a['fresh'] for a in runs)==(len(runs) if label=='base' else 1)
        assert runs[-1]['counter']==r['rounds'][-1]['cpu']
        windows={'idle':cpu_window(-14000,-200),'watch':cpu_window(first(45),match),'after':cpu_window(match+300,match+9500)}
        for k,points in windows.items():
            assert abs(perf(points)-r[k]['cpu'][-1])<.00501, (label,i,k,len(points),perf(points),r[k])
        fixed=[z for z in allrows if first(45)<(z['us']-t)/1000<first(45)+30000]
        lo=max(z['start']-z['us'] for z in allrows)
        hi=min(z['end']-z['us'] for z in allrows)
        assert hi>=lo
        delay=[(z['end']-z['start'])/1000 for z in allrows if t<=z['us']<t+1.4e6]
        # Illustrative only. Uniform marker phase, using the return of the log
        # command as observation point. No browser/transport assumptions.
        intervals=[v['until_read']-u['until_read'] for u,v in zip(runs,runs[1:])]
        proxy=sum(dt*(dt/2 + q['end']-q['until_read']) for dt,q in zip(intervals,runs[1:]))/sum(intervals)
        # Conservative timing bound uses clock differences within the same remote script.
        earliest=first(25)+wait
        a=dict(trial=i+1,checks=len(runs),connects=sum(x['fresh'] for x in runs),
               script_sleep_ms=wait,trigger_sent_ms=first(3),launch_receipt_ms=first(26),precheck_ms=period(10,11),
               old_check_get_max_ms=max(delay) if delay else None,
               first_readiness_possible_ms=earliest,prev_log_read_end_ms=runs[-2]['until_read'],
               prev_read_vs_earliest_ms=runs[-2]['until_read']-earliest,
               log_match_ms=match,service_list_request_ms=req,ready_sent_ms=sent,
               net_ms=sent-wait,post_match_ms=sent-match,waiting_for_list_ms=req-match,
               send_response_ms=sent-req,monitor_elapsed_ms=match-first(45),
               watch_cpu_s=runs[-1]['counter']/1e6,checks_total_ms=sum(x['check'] for x in runs),
               cpu_initial_ms=runs[0]['cpu'],cpu_additional_ms=mean(x['cpu'] for x in runs[1:]),
               interval_ms=mean(intervals),uniform_phase_proxy_ms=proxy,
               idle_cpu=perf(windows['idle']),watch_cpu=perf(windows['watch']),after_cpu=perf(windows['after']),
               fixed_cpu=perf(fixed),fixed_actual_ms=(fixed[-1]['us']-fixed[0]['us'])/1000,
               fixed_last_watch_s=fixed[-1]['watch']/1e6,
               median_psram_B=median(x['psram'] for x in windows['watch']),
               min_internal_B=min(x['free'] for x in windows['watch']),
               median_internal_B=median(x['free'] for x in windows['watch']),
               min_block_KiB=min(x['block'] for x in windows['watch'])/1024,
               release_block_KiB=median(x['block'] for x in windows['after'])/1024,
               after_free_B=median(x['free'] for x in windows['after']),
               after_psram_B=median(x['psram'] for x in windows['after']),
               cycles=runs,last_two_page_queries=[n for n in times(4) if n<=sent][-2:])
        out.append(a)
    avg={k:mean(a[k] for a in out) for k in out[0] if k not in ('cycles','trial','last_two_page_queries','old_check_get_max_ms')}
    group=[r for a in out for r in a['cycles']]
    regular=[r for a in out for r in a['cycles'][1:]]
    ops={name:{k:mean(a[k] for a in part) for k in ('check','cpu','prepare','read')} for name,part in
         [('all',group),('initial',[a['cycles'][0] for a in out]),('subsequent',regular)]}
    summary=dict(psram_B=median(a['median_psram_B'] for a in out),dram_B=median(a['median_internal_B'] for a in out),low_B=min(a['min_internal_B'] for a in out),total_checks=len(group),total_connections=sum(a['connects'] for a in out))
    return dict(trials=out,mean=avg,per_check=ops,summary=summary)
data={l:review(l) for l in ('base','reuse')}
a,b=[d['mean'] for d in data.values()]
change={k:b[k]-a[k] for k in a}
gain={k:100*(1-b[k]/a[k]) for k in ('watch_cpu_s','watch_cpu','fixed_cpu','checks_total_ms','fixed_last_watch_s')}
data['derived']=dict(delta=change,reduction_pct=gain,post_match_share_of_increase_pct=change['post_match_ms']/change['ready_sent_ms']*100,
  task_cpu_saved_s=a['watch_cpu_s']-b['watch_cpu_s'],
  extra_cpu_reduction_pct=100*(1-(b['watch_cpu']-b['idle_cpu'])/(a['watch_cpu']-a['idle_cpu'])),
  typical_psram_cost_KiB=(data['base']['summary']['psram_B']-data['reuse']['summary']['psram_B'])/1024)
print(json.dumps(trim(data),indent=2))
