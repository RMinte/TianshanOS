import json,statistics as s
from pathlib import Path
for x in map(json.loads,Path('timing.jsonl').read_text().splitlines()):
 r=x['rounds_ms']
 print('run',x['index'],len(r))
 for label,a,b in [('poll',0,9),('connect',0,5),('handshake',1,2),('auth',3,4),('check1',5,6),('read',6,7),('check2',7,8)]:
  v=[y[b]-y[a] for y in r]
  print(label,'mean_ms',round(s.mean(v),2),'sum_ms',round(sum(v),2))
