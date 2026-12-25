"""Read-only meter, no page content or command data. Stop on local sentinel."""

import http.client
import json
import sys
import time
import os

base = time.time_ns()
start = time.monotonic_ns()


def now():
    return (time.monotonic_ns() - start) // 1000


def get(route):
    c = http.client.HTTPConnection(os.environ["RM01_HOST"], 80, timeout=3)
    try:
        c.request("GET", "/api/v1/system/" + route)
        r = c.getresponse()
        if r.status != 200:
            raise ValueError(r.status)
        return json.load(r)["data"]
    finally:
        c.close()


def emit(**data):
    print(json.dumps(data, separators=(",", ":")), flush=True)


emit(epoch_ns=base, mono_ns=start)
seen = set()
for j in range(2300):
    if os.path.exists(sys.argv[1]):
        break
    t = now()
    try:
        d = get("cpu")
        e = now()
        if "p31" not in d:
            break
        events = []
        for x in sorted(map(int, d["p31"])):
            if x not in seen:
                events.append(divmod(x, 100))
                seen.add(x)
        m = get("memory")
        i = m["internal"]
        emit(
            start=t,
            end=e,
            us=d["at_us"],
            tag=d["run_tag"],
            gen=d["run_gen"],
            cpu=[d[k] for k in ("total_runtime", "idle0", "idle1")],
            executor=d.get("action_exec"),
            watch=d.get("ssh_log_watch"),
            watch_cpu=d.get("watch_cpu"),
            tasks=d["task_count"],
            free=i["free"],
            minimum=i["minimum"],
            block=i["largest_block"],
            psram=m["psram"]["free"],
            mem_end=now(),
            events=events,
        )
    except Exception as exc:
        emit(start=t, error=type(exc).__name__)
    time.sleep(max(0, (j + 1) - now() / 1e6))
emit(end=now(), wall_ns=time.time_ns())
