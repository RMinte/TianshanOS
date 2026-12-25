"""Recompute trial counts from P3.1's local position markers. No hardware/network I/O."""
from pathlib import Path
from statistics import median, mean
from collections import defaultdict
import json, math

base = Path(__file__).parent
def jsonl(name):
    return [json.loads(s) for s in (base / name).read_text().splitlines()]
def stats(a):
    return dict(n=len(a), mean=mean(a), median=median(a), p95=sorted(a)[math.ceil(.95*len(a))-1], low=min(a), high=max(a))
def rounded(x):
    if isinstance(x,dict):
        return {k:rounded(v) for k,v in x.items()}
    if isinstance(x,list): return [rounded(i) for i in x]
    return round(x,3) if type(x)==float else x
raw=jsonl('meter.jsonl')
ui=json.loads((base/'browser.json').read_text())
rows=[r for r in raw if 'us' in r]
assert len(rows)==len(raw)-2==457
assert all(b['us']>a['us'] for a,b in zip(rows,rows[1:]))
events=sorted((t,k) for r in rows for t,k in r['events'])
starts=[t for t,k in events if k==1]
assert len(starts)==len(ui)==3
def window(a,b):
    group=[r for r in rows if a<=r['us']<=b]
    elapsed,c0,c1=[y-x for x,y in zip(group[0]['cpu'],group[-1]['cpu'])]
    w=[r['watch'] for r in group if r['watch'] is not None]
    diff=max(w)-min(w) if w else 0
    return dict(samples=len(group),elapsed_s=elapsed/1e6,
                dual_cpu_pct=100*(1-(c0+c1)/(2*elapsed)),
                watch_observed_s=diff/1e6,watch_dual_pp=100*diff/(2*elapsed),
                median_free_B=median(r['free'] for r in group),
                sampled_min_free_B=min(r['free'] for r in group),
                min_contig_KiB=min(r['block'] for r in group)/1024,
                median_psram_B=median(r['psram'] for r in group))
memory_windows=defaultdict(list)
all_rounds=[]
sustained=[]
watch_rtt=[]
trials=[]
origin=raw[0]['epoch_ns']/1e6
for i,t in enumerate(starts):
    a=[(x,k) for x,k in events if t<=x<t+40e6]
    def get(code,after=-1):
        return next(x for x,k in a if k==code and x>after)
    def span(x,y):return (get(y)-get(x))/1000
    wstart=get(45)
    match=get(47)
    ready=get(9,match)
    serve=get(6,ready)
    requested=max(x for x,k in a if k==4 and x<ready)
    assert not any(k==9 and wstart<x<match for x,k in a)
    assert sum(k==45 for _,k in a)==8 and sum(k==46 for _,k in a)==7
    assert sum(k==31 for _,k in a)==sum(k==34 for _,k in a)==[9,10,9][i]
    gaps=[]; durations=[]; costs=[]
    poll_starts=[x for x,k in a if k==45]
    for j,start in enumerate(poll_starts):
        idx=[45,40,31,32,33,34,41,42,43,44,47 if j==7 else 46]
        marks=[k for x,k in a if start<=x<=get(idx[-1],start) and k in idx]
        assert idx==marks
        times={k:get(k,start-1) for k in idx}
        def ms(x,y):return (times[y]-times[x])/1000
        total=ms(45,idx[-1])
        one=dict(whole=total,prepare_connect=ms(45,41),handshake=ms(31,32),auth=ms(33,34),
                 verify_before=ms(41,42),read_log=ms(42,43),verify_after=ms(43,44),teardown=ms(44,idx[-1]))
        all_rounds.append(one); costs.append(one)
        if j<7:
            next_start=poll_starts[j+1]
            durations.append((next_start-start)/1000)
            plateaus={r['watch'] for r in rows if times[46]<r['us']<next_start and r['watch'] is not None}
            assert len(plateaus)==1
            gaps.append(plateaus.pop())
    full=[(b-a)/1000 for a,b in zip(gaps,gaps[1:])]
    sustained.extend(full)
    pts=[r for r in rows if t-14e6<=r['us']<=t+42e6]
    lo=max(r['start']-r['us'] for r in pts)
    hi=min(r['end']-r['us'] for r in pts)
    assert lo<=hi
    delta=(lo+hi)/2
    wait=(ui[i]['script_s'][1]-ui[i]['script_s'][0])*1000
    overlap=[r for r in pts if t<=r['us']<=get(3)+100000 and (r['end']-r['start'])>100000]
    watch_rtt.extend([(r['end']-r['start'])/1000 for r in rows if wstart<=r['us']<=match])
    # Classify only intervals in which the entire Mac memory request lies
    # in one phase, with a 10 ms margin on both sides for synchronization.
    for point in pts:
        left=point['end']-delta-10000
        right=point['mem_end']-delta+10000
        phase_name=None
        for j,st in enumerate(poll_starts):
            c=get(41,st)
            finish=get(46,st) if j<7 else match
            if st<left and right<c: phase_name='connect'
            if c<left and right<finish: phase_name='command'
            if j<7 and finish<left and right<poll_starts[j+1]: phase_name='sleep'
        lifetime='both' if right<get(30) else 'watch_only' if left>get(30) else None
        if phase_name and lifetime:
            memory_windows[lifetime+'_'+phase_name].append(point)
    before=window(t-(6e6 if i==2 else 15e6),t-2e5)
    watching=window(wstart,match)
    after=window(match+3e5,match+9.5e6)
    results=dict(trial=i+1,clock_uncertainty_ms=(hi-lo)/2000,
        click_invocation_to_dispatch_ms=origin+(t+delta)/1000-ui[i]['zero_ms'],
        post_reply_ms=span(1,3),precheck_ms=span(10,11),cold_create_ms=span(12,13),
        old_connect_ms=span(50,51) if i==1 else None,old_verify_ms=span(51,52) if i==1 else None,
        cold_delivery_ms=span(14,17),warm_delivery_ms=span(16,18),
        launch_connect_ms=span(21,22),launch_reserve_ms=span(23,24),launch_command_ms=span(25,26),
        receipt_ms=span(1,26),enter_watch_ms=span(1,49),
        trigger_connections=sum(k==31 for _,k in a),watch_connections=len(costs),
        watch_connect_sum_ms=sum(c['prepare_connect'] for c in costs),
        watch_checks_sum_ms=sum(c['whole'] for c in costs),watch_period_ms=mean(durations),
        full_checks_2_to_7_cpu_ms=full,
        executor_to_exit_ms=span(49,30),watch_after_executor_exit_ms=span(30,47),
        wait_ms=wait,match_ms=span(1,47),residual_after_receipt_less_sleep_ms=span(26,47)-wait,
        first_ready_response_ms=(serve-t)/1000,
        match_to_list_dispatch_ms=(requested-match)/1000,
        list_dispatch_to_end_ms=(serve-requested)/1000,
        match_to_sent_ms=(serve-match)/1000,net_dispatch_to_sent_ms=(serve-t)/1000-wait,
        idle=before,monitor=watching,after=after,
        monitor_minus_idle_pp=watching['dual_cpu_pct']-before['dual_cpu_pct'],
        slow_overlaps=[dict(client_start_ms=(r['start']-delta-t)/1000,
                            device_sample_ms=(r['us']-t)/1000,client_end_ms=(r['end']-delta-t)/1000) for r in overlap])
    for ref,metric in zip(('idle','watch','after'),(before,watching,after)):
        prev=jsonl('timing.jsonl')[i][ref]
        assert abs(metric['dual_cpu_pct']-prev['cpu'][-1])<=.00501
        assert metric['sampled_min_free_B']==prev['free'][0]
    assert results['match_to_sent_ms']==jsonl('timing.jsonl')[i]['page_wait_ms']
    trials.append(results)
diag=[]
for r in rows:
    latency=(r['end']-r['start'])/1000
    if latency<=100:continue
    s,e=(origin+r[k]/1000 for k in ('start','end'))
    logged=[i+1 for i,b in enumerate(ui) if b['log_view_ms'][0]<=s<=e<=b['log_view_ms'][1]]
    diag.append(dict(rtt_ms=latency,manual_log_window=logged,dispatch_window=[i+1 for i,t in enumerate(starts) if t<=r['us']<t+1.3e6]))
summary=dict(trials=trials,
   memory_by_phase={k:dict(n=len(v),free_B=median(z["free"] for z in v),psram_free_B=median(z["psram"] for z in v)) for k,v in memory_windows.items()},watch_ms={k:stats([r[k] for r in all_rounds]) for k in all_rounds[0]},
   cpu_ms_per_complete_watch_round_2_to_7=stats(sustained),
   cpu_query_rtt_ms=stats([(r['end']-r['start'])/1000 for r in rows]),
   cpu_query_rtt_during_watch_ms=stats(watch_rtt),cpu_query_above_100ms=diag,
   share_pct_of_poll_elapsed={k:100*sum(x[k] for x in all_rounds)/sum(x['whole'] for x in all_rounds) for k in all_rounds[0]})
print(json.dumps(rounded(summary),indent=2))
