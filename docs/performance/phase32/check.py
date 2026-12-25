import json
import sys
from pathlib import Path

for label in sys.argv[1:]:
    p = Path(label)
    rows = list(map(json.loads, (p / "meter.jsonl").read_text().splitlines()))
    ui = json.loads((p / "browser.json").read_text())
    timing = list(map(json.loads, (p / "timing.jsonl").read_text().splitlines()))
    assert len(timing) == len(ui) == 3
    for r, b in zip(timing, ui):
        t = r["dispatch"]
        offsets = [
            (
                rows[0]["epoch_ns"] / 1e6 + (q["start"] - q["us"]) / 1000,
                rows[0]["epoch_ns"] / 1e6 + (q["end"] - q["us"]) / 1000,
            )
            for q in rows
            if "us" in q and t - 14e6 < q["us"] < t + 42e6
        ]
        lo = max(a for a, h in offsets)
        hi = min(h for a, h in offsets)
        assert hi >= lo
        checks = r["rounds"]
        assert all(
            q["cpu"] and not q["invalid"] and q["probe"] and q["verify"] for q in checks
        )
        assert all(
            q["cpu"] > v["cpu"] and 2990 < q["start"] - v["start"] - v["total"] < 3020
            for v, q in zip(checks, checks[1:])
        )
        assert checks[0]["mode"] == "connect"
        assert all(
            (v["handshake"] and v["auth"])
            if v["mode"] == "connect"
            else v["handshake"] == v["auth"] is None
            for v in checks
        )
        print(
            label,
            r["index"],
            "click ms ±",
            round((lo + hi) / 2 + t / 1000 - b["zero_ms"], 1),
            round((hi - lo) / 2, 1),
            "preflight",
            round(
                next(v for v, k in r["events"] if k == 11)
                - next(v for v, k in r["events"] if k == 10),
                2,
            ),
            "exit",
            next(v for v, k in r["events"] if k == 30),
        )
        f = t + round(checks[0]["start"] * 1000)
        g = [q for q in rows if f < q.get("us", 0) < f + 30e6]
        dt, c0, c1 = [y - x for x, y in zip(g[0]["cpu"], g[-1]["cpu"])]
        print(
            "30 s: sampled span, CPU %, last observed task us, completed checks",
            dt / 1e6,
            round((1 - (c0 + c1) / (2 * dt)) * 100, 2),
            g[-1]["watch"],
            sum(v["start"] + v["total"] <= checks[0]["start"] + 30000 for v in checks),
        )
