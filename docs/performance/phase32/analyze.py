import json
import statistics as st
import math
from pathlib import Path

data = list(map(json.loads, Path("meter.jsonl").read_text().splitlines()))
rows = [r for r in data if "us" in r]
events = sorted((t, k) for r in rows for t, k in r["events"])


def stats(a, b):
    g = [
        r
        for r in rows
        if a <= r["us"] + r["start"] - r["end"]
        and r["us"] + r["mem_end"] - r["start"] <= b
    ]
    if len(g) < 2:
        return None
    dt, c0, c1 = [(y - x) % 2**32 for x, y in zip(g[0]["cpu"], g[-1]["cpu"])]
    cpu = [round((1 - c / dt) * 100, 2) for c in (c0, c1, (c0 + c1) / 2)]
    mem = {
        k: [min(r[k] for r in g), st.median(r[k] for r in g)]
        for k in ("free", "minimum", "block", "psram")
    }
    latency = {}
    for key, start, end in [("cpu_ms", "start", "end"), ("mem_ms", "end", "mem_end")]:
        vals = sorted((r[end] - r[start]) / 1000 for r in g)
        latency[key] = [
            st.median(vals),
            vals[math.ceil(len(vals) * 0.95) - 1],
            max(vals),
        ]
    return dict(n=len(g), duration_s=round(dt / 1e6, 3), cpu=cpu, **mem, **latency)


for idx, t in enumerate(t for t, k in events if k == 1):
    ev = [(j - t, k) for j, k in events if t <= j < t + 45e6]

    def take(k, after=-1):
        return next(j for j, v in ev if v == k and j > after)

    rounds = []
    if not any(k == 47 for j, k in ev):
        continue
    first = take(45)
    last = take(47)
    for j, k in ev:
        if k != 45:
            continue
        end = min(q for q, v in ev if q > j and v in (46, 47))
        d = {v: q for q, v in ev if j <= q <= end}
        # Only use events inside this check. A reuse must never borrow a later handshake.
        if 53 in d:
            mode = "reuse"
        elif 40 in d:
            mode = "reconnect" if rounds and rounds[-1]["invalid"] else "connect"
        else:
            mode = "no_transport"

        def ms(i, h):
            return (d[h] - d[i]) / 1000 if i in d and h in d else None

        count = [
            r.get("watch_cpu")
            for r in rows
            if t + end + 20000 < r["us"] < t + end + 2900000
        ]
        rounds.append(
            dict(
                start=j / 1000,
                total=(end - j) / 1000,
                mode=mode,
                invalid=54 in d,
                handshake=ms(31, 32),
                auth=ms(33, 34),
                prepare=ms(45, 41),
                probe=ms(41, 42),
                read=ms(42, 43),
                verify=ms(43, 44),
                cpu=count[0] if count else None,
            )
        )
    sent = next(
        (
            q
            for q, k in ev
            if k == 6 and q > next((p for p, v in ev if v == 9 and p > last), 1e9)
        ),
        None,
    )
    print(
        json.dumps(
            dict(
                index=idx + 1,
                dispatch=t,
                ack=take(3) / 1000,
                start=take(25) / 1000,
                receipt=take(26) / 1000,
                confirmed=take(27) / 1000,
                match=last / 1000,
                sent=sent / 1000 if sent else None,
                rounds=rounds,
                idle=stats(t - 14e6, t - 0.2e6),
                watch=stats(t + first, t + last),
                early=stats(t + first, t + 9e6),
                late=stats(t + 13e6, t + last),
                after=stats(t + last + 0.3e6, t + last + 9.5e6),
                events=[
                    [q / 1000, k] for q, k in ev if q <= first or q >= last or k == 30
                ],
            )
        )
    )
