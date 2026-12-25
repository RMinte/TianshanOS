"""Verify same-boot heap, night rule persistence, and diagnostic CPU observations."""

import json
from pathlib import Path
from statistics import median
from cores import read

root = Path(__file__).parent
load = lambda name: json.loads((root / name).read_text())
d = load("disable.json")
assert (
    d["version"] == "0.8.0+29203c2" and d["slot"] == "ota_0" and not d["servicesBusy"]
)
enabled, rev, active, count, last, n, changed = d["rule"]
assert not enabled and rev == active == 4 and n == 30 and changed == ["led-vm-night"]
rows = d["heap"]
assert all(x[3] == 172032 and not x[5] for x in rows)
assert all(x[1] < y[1] for x, y in zip(rows, rows[1:]))
old = [r for r in rows if r[0] == "before"]
new = [r for r in rows if not r[4]]
assert len(old) == 3 and len(new) >= 5 and rows[-len(new) :] == new
low = median(r[2] for r in old)
high = median(r[2] for r in new)
assert all(r[2] == (low if r[4] else high) for r in rows)
print("E free B", low, high, "delta B", high - low, "KiB", (high - low) / 1024)
print(
    "last present, first absent ms since last trigger",
    rows[-len(new) - 1][1] - last,
    new[0][1] - last,
)
for arm in ("A", "B", "E"):
    data = load(arm + "-rules.json")
    version, n, rules, memory, visible, busy = data["state"]
    assert n == 30 and visible == "visible" and not busy
    assert [r[:3] for r in rules] == [
        ["led-vm-poll", False, 3],
        ["led-vm-night", False, 4],
        ["led-vm-day", True, 2],
    ]
    assert rules[1][3] == 0
    assert not next(v["value"] for v in data["vars"][0] if v["name"] == "ledvm.night")
    print(arm, version, "free", memory["free"], "largest", memory["largest_block"])
    if arm != "E":
        for phase in ("idle", "home"):
            rates = read(arm, phase)
            assert max(map(abs, rates["residual"])) < 0.2
            assert "action_exec" not in rates and "ssh_log_watch" not in rates
            samples = list(
                map(
                    json.loads, (root / f"{arm}-{phase}.jsonl").read_text().splitlines()
                )
            )
            assert all(
                not any(t[1] in ("action_exec", "ssh_log_watch") for t in r["tasks"])
                for r in samples
            )
            assert not any(
                v % 100 in (15, 16, 64)
                and samples[0]["us"] <= v // 100 <= samples[-1]["us"]
                for r in samples
                for v in r["events"]
            )
ledger = list(map(json.loads, (root / "unit.jsonl").read_text().splitlines()))
assert [r["image"] for r in ledger if r["stage"] == "verified-before"] == [
    "E",
    "A",
    "B",
]
assert [r["image"] for r in ledger if r["stage"] == "verified-after"] == ["A", "B", "E"]
assert [r["meter"] for r in ledger if r["stage"] == "boot"] == [True, True, False]
restored = [r for r in ledger if r["stage"] == "verified-after"][-1]
assert restored["sha256"] == load("../phase36/field.json")["original"]
for phase in ("idle", "home"):
    rows = load("E-" + phase + ".json")
    assert len(rows) == 6 and all(
        r[-1] is (None if phase == "idle" else False) for r in rows
    )
    print("restored", phase, median(r[1] for r in rows), median(r[2] for r in rows))
