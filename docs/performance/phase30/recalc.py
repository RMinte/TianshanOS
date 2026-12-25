"""Replay only the pre-existing P3.0 captures, without device or network I/O."""
import csv
import json
from collections import Counter
from datetime import datetime
from pathlib import Path

base = Path(__file__).resolve().parent
field = json.loads((base / 'field.json').read_text())
with (base / 'safari.csv').open() as f:
    ui = list(csv.DictReader(f))
raw = [json.loads(s) for s in (base / 'health.jsonl').read_text().splitlines()]
t0, returned = field['click_epoch_ms']
delta = t0 - raw[0]['epoch_ms']
samples = raw[1:-1]
fail = [r for r in samples if r.get('error') == 'ConnectionRefusedError']
success = [r for r in samples if r.get('status') == 200]
assert samples == fail + success and len(success) == 2
assert all(a['start'] <= a['end'] <= b['start'] for a,b in zip(samples,samples[1:]))
assert all(int(r['start_ms']) <= int(r['end_ms']) for r in ui)
def window(r):
    return [int(r[k + '_ms']) for k in ('start', 'end')]
def clock(r):
    return [int(r[k]) - delta for k in ('start', 'end')]
checking = [r for r in ui if r['card']=='checking']
ready = [r for r in ui if r['card']=='ready']
pre = [r for r in fail if r['end'] <= delta]
spanning = [r for r in fail if r['start'] < delta < r['end']]
after = [r for r in fail if r['start'] >= delta]
boot = datetime.strptime(field['dashboard_boot_local'],'%Y-%m-%d %H:%M:%S %z')
device = int(boot.timestamp())*1000 + field['run_record'][1]*1000 - t0
first_http = clock(success[0])[1]
last_fail = clock(fail[-1])[0]
cpus = [int(x['cpu_pct']) for x in ui if x['cpu_pct']]
result = {
  "firmware": field['firmware'], "click_count": field['click_count'],
  "relative_to": "Mac click invocation, milliseconds. Changes in UI are observed within read intervals.",
  "health_trace_origin_before_click_ms":delta,
  "clock_drift_ms":raw[-1]['wall_ms']-raw[0]['epoch_ms']-raw[-1]['end'],
  "click_call_returned_ms":returned-t0,
  "status_read_intervals_ms": {
    "first_post_click_unknown": window(next(r for r in ui if int(r['start_ms'])>=0 and r['card']=='unknown')),
    "first_checking":window(checking[0]),"last_checking":window(checking[-1]),"first_ready":window(ready[0])},
  "failed_before_straddling_after_click":[len(pre),len(spanning),len(after)],
  "last_refusal_ms":clock(fail[-1]), "first_health_200_ms":clock(success[0]),
  "first_models_200_ms":clock(success[1]),
  "remote_availability_sampling_span_ms":first_http-last_fail,
  "device_ready_floor_alignment_ms":device,
  "nominal_device_minus_health_ms_before_rounding_and_clock_error":device-first_http,
  "first_ui_ready_read_end_minus_health_200_ms":window(ready[0])[1]-first_http,
  "initial_health_refused_after_ui_checking_for_at_least_ms":last_fail-window(checking[0])[1],
  "sampled_cpu_display_range_pct":[min(cpus),max(cpus)],
  "note":"The HTTP probe is external. The two truncated device-related timestamps have <2s combined rounding loss, plus unknown transport error. No measured UI render, trigger response, SSH duration, or CPU attribution."
}
print(json.dumps(result,ensure_ascii=False,indent=2))
