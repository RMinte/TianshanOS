"""P3.6 replay, adapted from phase33/analyze.py. Standard library only."""

import json
import sys

arm = sys.argv[1]
assert arm in ("A", "B")
import statistics as st
from pathlib import Path


def lines(path):
    return [
        json.loads(line)
        for line in (Path(__file__).parent / arm / path).read_text().splitlines()
    ]


samples = lines("meter.jsonl")
rows = [r for r in samples if "us" in r]
events = sorted((t, k) for r in rows for t, k in r["events"])
browser = lines("browser.jsonl")
launches = [t for t, k in events if k == 25]
assert len(launches) == len(browser)
assert not any("error" in r for r in samples)
base = samples[0]["epoch_ns"] / 1e6


# Device at_us occurred within a host GET. Allow 200 ppm relative drift plus
# 2 ms for host wall/monotonic mapping and browser clock quantization.
def offset(t):
    nearby = [r for r in rows if abs(t - r["us"]) < 12e6]
    assert len(nearby) >= 10

    def pad(r):
        return 2 + abs(t - r["us"]) * 2e-7

    lo = max((r["start"] - r["us"]) / 1000 - pad(r) for r in nearby)
    hi = min((r["end"] - r["us"]) / 1000 + pad(r) for r in nearby)
    assert lo <= hi
    return base + (lo + hi) / 2 + t / 1000, (hi - lo) / 2


def usage(a, b):
    group = [
        r
        for r in rows
        if a <= r["us"] + r["start"] - r["end"]
        and r["us"] + r["mem_end"] - r["start"] <= b
    ]
    assert len(group) >= 4
    dt, x, y = [(v - u) % 2**32 for u, v in zip(group[0]["cpu"], group[-1]["cpu"])]
    return dict(
        cpu=round(100 * (1 - (x + y) / 2 / dt), 3),
        n=len(group),
        span=dt,
        **{
            k: [min(r[k] for r in group), st.median(r[k] for r in group)]
            for k in ("free", "block", "psram", "tasks")
        }
    )


def trial(launch, b):
    mapped, uncertainty = offset(launch)
    t = launch - round((mapped - b["click"]) * 1000)
    assert 0 < launch - t < 3e6

    ev = [(q, k) for q, k in events if t - 50000 <= q < t + 40e6]

    def times(code):
        return [q for q, k in ev if code == k]

    def once(code):
        (value,) = times(code)
        return value

    write = once(56)
    match = once(47)
    first = times(45)[0]
    assert 0 <= write - match < 10000
    tag, gen, state, ms = b["ready"]
    assert state == "ready" and 0 <= write - ms * 1000 < 2000
    assert all(
        (r["tag"], r["gen"]) == (tag, gen)
        for r in rows
        if write + 1e5 < r["us"] < write + 8e6
    )
    assert b["trigger"] == 1
    assert all(abs(a - z) < 2 for a, z in (b["clock"], b["clockEnd"]))
    ui = b["events"]

    def ui_ts(name):
        return [v[0] for v in ui if v[1] == name]

    assert len(ui_ts("trigger")) == len(ui_ts("ack")) == 1
    assert not ui_ts("hidden")
    assert all(v[2] for v in ui if v[1] in ("raf", "raf2", "data"))
    assert all(v[3] == 0 for v in ui if v[1] in ("ack", "reply"))
    reply = next(v for v in ui if v[1] == "reply" and v[4:] == b["ready"])
    request = next(v[0] for v in ui if v[1:] == ["list", reply[2]])
    apply = next(v[0] for v in ui if v[1] == "apply" and v[2:] == b["ready"])
    dom = next(v[0] for v in ui if v[1:] == ["dom", "ready", *b["ready"]])
    (frame,) = ui_ts("raf")
    (frame2,) = ui_ts("raf2")
    assert request <= reply[0] <= apply <= dom <= frame <= frame2
    mark = next(v for v in times(9) if v > write)
    sent = next(v for v in times(6) if v > mark)
    start = max(v for v in times(4) if v < mark)
    assert start < mark < sent
    anchor, err = offset(write)

    def rel(q):
        return round(q - anchor, 3)

    assert abs(rel(request) - (start - write) / 1000) < err + 100
    ends = times(46) + [match]
    assert len(ends) == len(times(45)) == len(times(41)) == len(times(44))
    gaps = [(q - v) / 1000 for q, v in zip(times(45)[1:], ends)]
    assert all(b["ms"] - 12 < x < b["ms"] + 40 for x in gaps)
    assert len(times(40)) + len(times(53)) == len(ends)
    assert not times(54) and not times(50)
    cpu = next(r["watch_cpu"] for r in rows if once(55) + 2e4 < r["us"] < write + 3e6)
    spent = round((b["script"][1] - b["script"][0]) * 1000, 3)
    assert abs(spent - b["s"] * 1000) < 250
    send = [round((v - write) / 1000, 3) for v in times(58) if write <= v <= sent]
    received = [
        rel(v[0])
        for v in ui
        if v[1] == "data" and v[0] <= request and rel(v[0]) >= -err
    ]
    # Derive the polling phase from settled requests, excluding startup reads.
    phases = [((t - q) % 3000000) / 1000 for q in times(4) if t + 7e6 < q < t + 26e6]
    assert len(phases) >= 5
    assert not times(62) and not any(q < write for q in times(60))
    assert len(times(42)) == len(times(43)) == len(ends)
    assert b["ms"] == 1000
    assert len(times(40)) == (arm == "A")
    assert len(times(65)) == (arm == "B") and not times(66)
    assert once(67) < match < once(55)
    # Count libssh2 events only through confirmation. The single log read is later.
    stages = [[v for v in times(k) if v < write] for k in (31, 32, 33, 34)]
    assert all(len(v) == 1 + (arm == "A") for v in stages)
    assert all(x <= y <= z <= w for x, y, z, w in zip(*stages))
    assert stages[3][0] < launch
    if arm == "B":
        assert once(65) < first
    else:
        assert first <= once(40) <= stages[0][1]
    cold = {r["watch_cpu"] for r in rows if ends[0]+15000 < r["us"] < times(45)[1]-15000}
    first_cpu = cold.pop() if len(cold) == 1 else None
    active = [r for r in rows if t < r["us"] < write]
    action = [r["executor"] for r in active if r["executor"] is not None]
    assert action
    cpu_get = [(r["end"]-r["start"])/1000 for r in active]
    assert all(a < z for a, z in zip(times(45), ends))
    assert all(r["watch"] is None for r in rows if write + 1e6 < r["us"] < write + 9e6)
    assert all(v[2:] == [True] for v in ui if v[1] == "data")
    first_dom = next(v for v in ui if v[1] == "dom" and v[3:5] == [tag, gen])

    # Interpolate the counters at both ends of the click-to-confirmation interval.
    def counter(q):
        i = next(i for i, r in enumerate(rows) if r["us"] >= q)
        assert i > 0
        a, z = rows[i - 1 : i + 1]
        w = (q - a["us"]) / (z["us"] - a["us"])
        return [u + w * ((v - u) % 2**32) for u, v in zip(a["cpu"], z["cpu"])]

    def busy(a, b):
        dt, i0, i1 = [(v - u) % 2**32 for u, v in zip(counter(a), counter(b))]
        assert abs(dt - (b - a)) < 100000
        return 2 * dt - i0 - i1

    assert b["frames"] and b["http"]
    return dict(
        arm=arm,
        sha256=b["sha256"],
        ssh_stages=[len(q) for q in stages],
        handoff=len(times(65)), fallback=len(times(66)), release=len(times(67)),
        first_cpu_us=first_cpu,
        later_cpu_us=round((cpu-first_cpu)/(len(ends)-1)) if first_cpu else None,
        action_us=max(action),
        action_exited=active[-1]["executor"] is None,
        cpu_get_peak=max(cpu_get),
        cpu_get_slow=sum(x>300 for x in cpu_get),
        variables_peak=max([v[0] for v in b["http"] if v[3]=="variables"],default=None),
        click_pct=round(50*busy(t,write)/(write-t),3),
        monitor_start=(first-t)/1000,
        prepared=(times(41)[0]-first)/1000,
        interval=b["ms"],
        extra=round(frame - b["click"] - spent, 3),
        accepted=round(ui_ts("ack")[0] - b["click"], 3),
        initial=round(first_dom[0] - b["click"], 3),
        core_ms=round(busy(t, write) / 1000, 2),
        fixed_pct=round(busy(first, first + 28000000) / 560000, 3),
        commands=3 * len(ends),
        checks_ms=[round((v - u) / 1000, 3) for u, v in zip(times(45), ends)],
        ws_gap=max(
            [round(y[0] - x[0], 2) for x, y in zip(b["traffic"], b["traffic"][1:])],
            default=None,
        ),
        http=len(b["http"]),
        slow=sum(v[0] > 300 for v in b["http"]),
        errors=sum(v[2] != 200 for v in b["http"]),
        peak_http=max(v[0] for v in b["http"]),
        ws=len(b["traffic"]),
        long_frames=sum(x > 50 for x in b["frames"]),
        max_frame=max(b["frames"]),
        s=b["s"],
        sleep=spent,
        click_error=round(uncertainty, 3),
        launch=(once(25) - t) / 1000,
        receipt=(once(26) - t) / 1000,
        match=(match - t) / 1000,
        write=(write - t) / 1000,
        poll_est=[round((match - once(k)) / 1000 - spent, 3) for k in (26, 25)],
        ws_tx=send,
        ws_rx=received,
        err=round(err, 3),
        request=rel(request),
        sent=(sent - write) / 1000,
        reply=rel(reply[0]),
        apply=rel(apply),
        dom=rel(dom),
        raf=rel(frame),
        raf2=rel(frame2),
        user=round(frame - b["click"], 3),
        phase=round(st.median(phases), 3),
        notices=len(ui_ts("data")),
        queries=len(ui_ts("list")),
        checks=len(ends),
        connections=len(times(40)),
        reuse=len(times(53)),
        gaps=gaps,
        task_us=cpu,
        watch=usage(first, match),
        fixed=usage(first, first + 28e6),
        late=usage(t + 13e6, match),
        after=usage(write + 3e5, write + 9.5e6),
    )


for t, b in zip(launches, browser):
    print(json.dumps(trial(t, b), separators=(",", ":")))
