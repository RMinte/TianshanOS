"""Recalculate both arms and compare exactly the same six inputs."""

import json
import statistics as st
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parent


def read(arm):
    d = root / arm
    raw = subprocess.check_output([sys.executable, str(root / "analyze.py")], cwd=d)
    assert raw == (d / "timing.jsonl").read_bytes()
    records = [json.loads(s) for s in raw.splitlines()]
    browser = json.loads((d / "browser.json").read_text())
    assert [r["s"] for r in records] == [28.5, 29.8, 30, 30.3, 31.5, 33]
    assert len({r["ready"][0] for r in browser}) == 6
    samples = [json.loads(s) for s in (d / "meter.jsonl").read_text().splitlines()]
    assert abs(samples[0]["drift_ns"]) < 1_000_000
    events = [(t, code) for row in samples[1:] for t, code in row["events"]]
    assert sum(code == 58 for t, code in events) == sum(r["notices"] for r in records)
    assert all(r["connections"] == 1 for r in records)
    print(arm, "uptime ms", [t / 1000 for t, code in events if code == 1])
    for field in (
        "ack",
        "launch",
        "receipt",
        "match",
        "write",
        "request",
        "sent",
        "reply",
        "apply",
        "dom",
        "raf",
        "raf2",
        "err",
        "user",
        "notices",
        "queries",
        "checks",
        "connections",
        "reuse",
        "task_us",
    ):
        v = [r[field] for r in records]
        print(field, round(st.mean(v), 3), min(v), max(v))
    for name in ("watch", "fixed", "late", "after"):
        group = [r[name] for r in records]
        print(
            name,
            "CPU",
            round(st.mean(g["cpu"] for g in group), 3),
            {
                k: (min(g[k][0] for g in group), st.median(g[k][1] for g in group))
                for k in ("free", "block", "psram", "tasks")
            },
        )
    gaps = [v for r in records for v in r["gaps"]]
    print("wait range", min(gaps), max(gaps))
    return records, [r["sha256"] for r in browser]


a, inputs = read("A")
b, other = read("B")
assert inputs == other and len(set(inputs)) == 6
for x, y in zip(a, b):
    assert not x["notices"] and not x["ws_tx"]
    assert len(y["ws_tx"]) == len(y["ws_rx"]) == 1
    assert y["ws_rx"][0] <= y["request"]
    assert y["raf"] + y["err"] < 300
    print(
        x["s"],
        "B-A",
        {
            k: round(y[k] - x[k], 3)
            for k in ("phase", "write", "sent", "dom", "raf", "user")
        },
        "WS",
        y["ws_tx"],
        y["ws_rx"],
        "raf upper estimate",
        round(y["raf"] + y["err"], 3),
    )

# A notification racing a list read must invalidate that response. For each
# affected read, check the first action after reply before any DOM application.
overlaps = []
for sample in json.loads((root / "B/browser.json").read_text()):
    active = dirty = False
    ui = sample["events"]
    for i, (stamp, kind, *values) in enumerate(ui):
        if kind == "list":
            assert not active
            active = True
        elif kind == "data" and active:
            dirty = True
        elif kind == "reply":
            assert active
            if dirty:
                action = next(
                    r for r in ui[i + 1 :] if r[1] in ("list", "apply", "dom")
                )
                assert action[1] == "list"
                overlaps.append((sample["s"], round(stamp - sample["click"], 1)))
            active = dirty = False
    assert not active
assert overlaps
print("Discarded superseded replies (s, ms since click)", overlaps)
