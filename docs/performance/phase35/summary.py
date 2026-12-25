"""Verify the paired inputs and summarize replay output. Run with assertions."""

import json
import statistics as st
import subprocess
import sys
from pathlib import Path

root = Path(__file__).parent
raw = subprocess.check_output([sys.executable, str(root / "replay.py")])
assert raw == (root / "timing.jsonl").read_bytes()
data = [json.loads(l) for l in raw.splitlines()]
assert len(data) == 18
ui = [json.loads(l) for l in (root / "browser.jsonl").read_text().splitlines()]
assert len({tuple(b["ready"][:2]) for b in ui}) == 18
reference = json.loads((root.parent / "phase33/B/browser.json").read_text())
for b, r in zip(ui, data):
    assert b["sha256"] == next(x["sha256"] for x in reference if x["s"] == r["s"])
    assert r["ws_rx"] and r["ws_tx"]
arms = (3000, 1500, 1000)
pairs = {}
for s in (28.5, 29.8, 30, 30.3, 31.5, 33):
    group = [r for r in data if r["s"] == s]
    assert sorted(r["interval"] for r in group) == sorted(arms)
    pairs[s] = {r["interval"]: r for r in group}
    print(s, "extra ms", *(round(pairs[s][a]["extra"]) for a in arms))
assert len({tuple(g) for g in pairs.values()}) == 6
for a in arms:
    g = [p[a] for p in pairs.values()]
    print("\n", a, "ms, n =", len(g))
    for k in (
        "extra",
        "accepted",
        "initial",
        "user",
        "raf",
        "checks",
        "commands",
        "fixed_pct",
        "task_us",
        "core_ms",
        "peak_http",
        "ws_gap",
        "max_frame",
        "err",
        "click_error",
    ):
        values = [r[k] for r in g]
        print(k, "mean/max", round(st.mean(values), 3), max(values))
    for j in (0, 1):
        values = [r["poll_est"][j] for r in g]
        print("discovery", j, "mean/max", round(st.mean(values), 2), max(values))
    for win in ("watch", "after"):
        print(
            win,
            "min free/block/psram",
            *[min(r[win][k][0] for r in g) for k in ("free", "block", "psram")]
        )
    for k in ("connections", "reuse", "http", "slow", "errors", "ws", "long_frames"):
        print(k, "total", sum(r[k] for r in g))
    print(
        "slower than 3000 ms",
        [s for s, p in pairs.items() if p[a]["extra"] > p[3000]["extra"]],
    )
