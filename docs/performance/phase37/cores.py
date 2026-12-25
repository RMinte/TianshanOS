"""Recompute per-core task rates from P3.7 snapshots, percentages of one core."""

import json
from pathlib import Path
from statistics import median

root = Path(__file__).parent


def window(rows):
    a, b = rows[0], rows[-1]
    dt = b["total"] - a["total"]
    assert abs(dt - (b["us"] - a["us"])) < 5000 and dt > 0
    busy = [100 - 100 * (y - x) / dt for x, y in zip(a["idle"], b["idle"])]
    before = {r[0]: r for r in a["tasks"]}
    tasks = {}
    for i, n, x, y, z in b["tasks"]:
        if i not in before:
            continue
        _, name, p, q, s = before[i]
        assert name == n and x >= p and y >= q
        if name.startswith("IDLE"):
            continue
        vals = tasks.setdefault(n, [0, 0])
        vals[0] += 100 * (x - p) / dt
        vals[1] += 100 * (y - q) / dt
    residual = [busy[k] - sum(t[k] for t in tasks.values()) for k in (0, 1)]
    return busy, tasks, residual


def read(arm, phase):
    rows = list(
        map(json.loads, (root / f"{arm}-{phase}.jsonl").read_text().splitlines())
    )
    assert len(rows) == 31
    assert all(0 < y["us"] - x["us"] < 2e6 for x, y in zip(rows, rows[1:]))
    events = {
        e
        for r in rows
        for e in r["events"]
        if rows[0]["us"] <= e // 100 < rows[-1]["us"]
    }
    print(
        arm,
        phase,
        "free median",
        median(r["free"] for r in rows),
        "events 4/15/16/64",
        [sum(e % 100 == c for e in events) for c in (4, 15, 16, 64)],
    )
    print(
        "10s cpu0/1",
        [[round(x, 3) for x in window(rows[i : i + 11])[0]] for i in (0, 10, 20)],
    )
    busy, tasks, residual = window(rows)
    return {"busy": busy, **tasks, "residual": residual}


if __name__ == "__main__":
    for phase in ("idle", "home"):
        a, b = [read(arm, phase) for arm in "AB"]
        print("task    A0 A1 B0 B1 delta0 delta1")
        for n in sorted(a.keys() | b.keys()):
            x, y = a.get(n, [0, 0]), b.get(n, [0, 0])
            print(n, *[round(k, 4) for k in [*x, *y, y[0] - x[0], y[1] - x[1]]])
