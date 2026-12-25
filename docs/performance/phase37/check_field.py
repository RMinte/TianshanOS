"""Read only sanitized observations. Counterfactuals never run on hardware."""

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

data = json.loads(Path(__file__).with_name("field.json").read_text())
tz = timezone(timedelta(hours=8))
night, day = data["defs"]
assert night["id"] == "led-vm-night" and day["id"] == "led-vm-day"
assert all(r["logic"] == "or" and r["runtime_active"] for r in (night, day))
assert data["source"]["poll_interval_ms"] == 2000


def gate(c, values):
    x = values[c["variable"]]
    if c["operator"] == "eq":
        return x == c["value"]
    assert c["operator"] == "contains"
    return c["value"] in x


def writes(clock, synced, current):
    values = {
        "ledvm.clock": clock,
        "ledvm.clock_synced": synced,
        "ledvm.night": current,
    }
    for rule in [night, day]:
        if not any(gate(c, values) for c in rule["conditions"]):
            continue
        (action,) = rule["actions"]
        assert action["type"] == "set_var" and action["variable"] == "ledvm.night"
        assert not action["async"] and action["repeat_mode"] == "once"
        if gate(action["condition"], values):
            yield action["value"]


for phase, meta in data["history"].items():
    assert meta["rule_count_sha256"] == [30, data["rule_sha256"]]
    bounds = [datetime.fromisoformat(b["utc"]).astimezone(tz) for b in meta["bounds"]]
    print(phase, "UTC+8", *(t.isoformat(timespec="seconds") for t in bounds))
    for t in bounds:
        assert list(writes(t.strftime("%F %T"), True, phase == "36")) == (
            [True] if phase == "36" else []
        )

for s in data["samples"]:
    assert s["matched"] == 30 and s["sameVersion"] and s["changed"] == [night["id"]]
    r, d = s["rules"]
    assert r["revision"] == night["active_revision"] == 3 and d["trigger_count"] == 0
    assert r["boot_delay_s"] == 20 and r["cooldown_ms"] == 3000
    vals = {v["name"]: v for v in s["vars"]}
    n = vals["ledvm.night"]
    assert all(not v["stale"] for v in vals.values())
    assert n["value"] and n["last_change_ms"] == 20105
    assert (
        vals["ledvm.clock_synced"]["value"]
        and vals["ledvm.clock"]["source_id"] == data["source"]["id"]
    )
    assert list(writes(vals["ledvm.clock"]["value"], True, n["value"])) == [True]
    assert n["last_update_ms"] - r["last_trigger_ms"] == 3
    assert [x["name"] for x in s["tasks"]] == ["action_exec"]
    print(
        s["utc"],
        s["page"],
        s["lists"],
        r["trigger_count"],
        r["last_trigger_ms"],
        n["last_update_ms"],
        s["free"],
    )

for page in ("#/", "#/network"):
    group = [s for s in data["samples"] if s["page"] == page]
    a, b = group[0], group[-1]
    t = (
        datetime.fromisoformat(b["utc"]) - datetime.fromisoformat(a["utc"])
    ).total_seconds()
    x, y = a["rules"][0], b["rules"][0]
    delta = y["trigger_count"] - x["trigger_count"]
    print(
        page,
        t,
        "seconds",
        delta,
        "triggers",
        (y["last_trigger_ms"] - x["last_trigger_ms"]) / delta,
        "ms per trigger",
    )
    assert b["lists"] - a["lists"] == (3 if page == "#/" else 0)

# Exhaust the 24 hourly matches and both boolean inputs, without changing firmware.
same = []
for h in range(24):
    for sync in (False, True):
        for current in (False, True):
            out = list(writes(f" {h:02d}:00", sync, current))
            target = sync and (h >= 23 or h < 7)
            assert len(out) <= 1
            assert (out or [current])[-1] == target
            if out == [current]:
                same.append((h, sync, current))
assert same == [(h, True, True) for h in (0, 1, 2, 3, 4, 5, 6, 23)]
print("96 offline cases, repeated writes only for", same)
