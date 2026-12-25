"""Local clock, read-only Thor readiness. No proxy, no request or response bodies saved."""
import time, http.client, json, os
from email.utils import parsedate_to_datetime
host = os.environ["RM01_MODEL_HOST"]
port = int(os.environ["RM01_MODEL_PORT"])
m=time.monotonic_ns()
w=time.time_ns()
def ms():return (time.monotonic_ns()-m)//1000000
def emit(**fields):print(json.dumps(fields),flush=True)
emit(epoch_ms=w//1000000,mono_ns=m)
def probe(models=False):
    c=http.client.HTTPConnection(host, port, timeout=1)
    r={'start':ms()}
    try:
        c.request('GET','/v1/models' if models else '/health')
        x=c.getresponse()
        r['status']=x.status
        if x.getheader('Date'):r['date_s']=int(parsedate_to_datetime(x.getheader('Date')).timestamp())
        if models:
            items=json.loads(x.read(65536))['data']
            r['matches']=[tag for tag in ['27B','Flash-Next'] if any('Qwen3.8-'+tag+'-NVFP4' in i['id'] for i in items)]
    except Exception as e:r['error']=type(e).__name__
    finally:c.close()
    emit(end=ms(),**r)
    return r.get('status')==200
for i in range(1100):
    if probe() and probe(True):break
    time.sleep(.6)
emit(end=ms(),wall_ms=time.time_ns()//1000000)
