"""Offline replay from relative browser milliseconds and raw device microseconds."""

import csv
import json
from pathlib import Path
from math import ceil
from statistics import median
from sys import argv


def stats(values):
    v = sorted(values)
    if not v:
        return None
    return [
        len(v),
        round(median(v), 2),
        round(v[ceil(0.95 * len(v)) - 1], 2),
        round(max(v), 2),
        sum(x > 100 for x in v),
    ]


def analyze(arm):
    data = json.loads(Path(__file__).with_name(arm + ".json").read_text())
    browser = data["browser"]
    rows = [r for r in data["meter"] if "us" in r]

    # Event ticks wrap after ~71.6 minutes. Pick the epoch closest to the
    # full-width sampling clock. A tick can be just after the CPU snapshot.
    def unwrap(row, tick):
        period = 1 << 32
        delta = (tick - row["us"] + period // 2) % period - period // 2
        return row["us"] + delta

    events = sorted((unwrap(r, t), k) for r in rows for t, k in r["events"])

    def ui(name):
        return [x for x in browser if x[1] == name]

    def ticks(code):
        return [t for t, k in events if k == code]

    def map_time(us):
        near = [r for r in rows if abs(r["us"] - us) < 12e6]

        def pad(r):
            return 2 + abs(r["us"] - us) * 2e-7

        lo = max((r["start"] - r["us"]) / 1000 - pad(r) for r in near)
        hi = min((r["end"] - r["us"]) / 1000 + pad(r) for r in near)
        assert lo <= hi
        return (hi + lo) / 2 + us / 1000, (hi - lo) / 2

    def stamp(t):
        return map_time(t)[0]

    def ms(code):
        return [stamp(t) for t in ticks(code)]

    click = ui("click")
    assert [c[2] for c in click] == [0, 1, 0, 2, 0]
    assert not ui("hidden")
    assert len(ui("send")) == len(ui("ack")) == len(ui("feedback")) == 5
    assert len(ui("read")) == len(ticks(61)) == 14
    assert len(ticks(60)) == (14 if arm == "A" else 13)
    assert all(e[4] == (arm == "B") for e in ui("send") + ui("read"))
    assert all(x[3] for x in ui("lines"))
    assert all(x[2] == (4 if x[4] else 2) for x in ui("lines"))
    assert all(not x[4] or abs(x[5] - 30) < 0.25 for x in ui("lines"))
    assert not any(x[0] > ui("closed")[0][0] for x in ui("lines"))
    assert len(ticks(62)) == 2
    assert len(ticks(18)) == 4
    assert len(ticks(40)) == 4
    assert len(ticks(56)) == 4
    # In B the final log start and the second preflight are overwritten
    # in the same 32-entry ring. Keep the missing samples explicit.
    checks = {k: ms(k) for k in (63, 17, 20)}
    if arm == "B":
        for points in checks.values():
            assert (
                len(points) == 4
                and points[0] < click[1][0] < click[2][0] - 100 < points[1]
            )
            points.insert(1, None)
    assert all(len(points) == 5 for points in checks.values())
    log_windows = list(zip(ms(60)[:13], ms(61)[:13], strict=True))
    assert all(
        abs(x[0] - a) < 100 and a < b for x, (a, b) in zip(ui("read"), log_windows)
    )
    # Use the same browser-send to device-completion interval for both
    # arms at close. Exclude it from the strict overlap comparison.
    closing = (ui("read")[-1][0], ms(61)[-1])
    assert closing[0] < click[1][0] < closing[1]
    assert len(ui("lines")) == len(ui("logFrame")) == 13
    assert ui("lines")[-1][4] and all(e[3] for e in ui("logFrame"))
    if arm == "B":
        assert len(ui("failed")) == 1 and ui("failed")[0][3] == ui("read")[-1][3]
    else:
        assert not ui("failed")
    old_windows = [(s, next(x for x in ms(20) if x > s)) for s in ms(62)]
    windows = log_windows + [closing] + old_windows
    strict = log_windows + old_windows
    by_phase = {}
    for name, span in [
        ("manual", windows[:1]),
        ("refresh", windows[1:2]),
        ("follow", windows[2:13]),
        ("close", windows[13:14]),
        ("live", windows[14:15]),
        ("old", windows[15:]),
    ]:
        by_phase[name] = span

    def overlap(t, spans=windows):
        return any(a <= t <= b for a, b in spans)

    first = ui("baseline")[0][0]
    last = ui("finish")[0][0]
    gets = [
        (r[a] / 1000, (r[b] - r[a]) / 1000)
        for r in rows
        for a, b in [("start", "end"), ("end", "mem_end")]
        if first <= r[a] / 1000 <= last
    ]
    # Cross-check the per-window route assignment used by paired.csv.
    for start, end in windows:
        routes = [
            key
            for r in rows
            for key in ("start", "end")
            if start <= r[key] / 1000 <= end
        ]
        assert routes == (["start"] if arm == "A" else ["start", "end"])
    active = [v for t, v in gets if overlap(t)]
    probes = [(a[0], b[2]) for a, b in zip(ui("probe"), ui("reply"), strict=True)]
    beats = [(a[0], b[2]) for a, b in zip(ui("ping"), ui("pong"), strict=True)]
    assert all(
        sum(a <= t <= b for t, _ in src) == 1
        for a, b in windows
        for src in (probes, beats)
    )
    assert all(x[3] == 0 for x in ui("reply"))
    assert old_windows[0][0] <= click[3][0] <= old_windows[0][1]
    assert len(ticks(55)) == 4
    out = dict(
        errors=len(data["meter"]) - len(rows),
        failures=ui("failed"),
        long=ui("long"),
        regular=stats([v for t, v in gets if not overlap(t)]),
        during=stats(active),
        strict=[
            stats([v for t, v in source if overlap(t, strict)])
            for source in (gets, probes, beats)
        ],
        strictByRoute={
            key: stats(
                [(r[b] - r[a]) / 1000 for r in rows if overlap(r[a] / 1000, strict)]
            )
            for key, a, b in (("cpu", "start", "end"), ("memory", "end", "mem_end"))
        },
        strictByOperation={
            name: [
                stats([v for t, v in src if overlap(t, span)])
                for src in (gets, probes, beats)
            ]
            for name, span in (("log", log_windows), ("preflight", old_windows))
        },
        closeDeviceMs=round(ms(61)[-1] - ms(60)[-1], 2) if arm == "A" else None,
        all=stats([v for t, v in gets]),
        readOnly=stats([v for t, v in probes if overlap(t)]),
        heartbeat=stats([v for t, v in beats if overlap(t)]),
        phases={
            name: [
                [round(v, 2) for t, v in source if overlap(t, span)]
                for source in [gets, probes, beats]
            ]
            for name, span in by_phase.items()
        },
        outside=[
            [round(v, 2) for t, v in source if not overlap(t)]
            for source in [probes, beats]
        ],
        logs=[round(b - a, 2) for a, b in log_windows],
        preflight=[round(b - a, 2) for a, b in old_windows],
        maxMappingError=round(
            max(map_time(t)[1] for t in ticks(63) + ticks(60) + ticks(61) + ticks(56)),
            2,
        ),
    )
    launches = iter(zip(ms(16), ms(18), ms(27), ms(29), strict=True))
    out["cards"] = []
    for j, (t, _, i) in enumerate(click):
        sent = ui("send")[j]
        ack = next(e for e in ui("ack") if e[3] == sent[3])
        assert (ack[4] == 0) == (j != 2) and (j != 2 or ack[5])
        frame = next(e for e in ui("clickFrame") if e[2] == i and e[0] >= t)
        a = [
            ui("feedback")[j][0],
            frame[0],
            sent[0],
            checks[63][j],
            checks[17][j],
            checks[20][j],
            ack[0],
        ]
        if j != 2:
            a += list(next(launches))
            dom = next(
                x
                for x in ui("dom")
                if x[0] >= t and x[2] == i and x[3] in ("starting", "checking")
            )
            a += [dom[0]]
        out["cards"].append(
            [round(x - t, 2) if x is not None else None for x in a] + [frame[3]]
        )
    out["ready"] = []
    for us in ticks(56):
        t = stamp(us)
        dom = min(
            (x for x in ui("dom") if x[3] == "ready"),
            key=lambda x: abs(x[6] - us / 1000),
        )
        assert abs(dom[6] - us / 1000) < 5
        frame = next(x for x in ui("stateFrame") if x[0] >= dom[0] and x[2] == dom[2])
        sample = next(r for r in rows if r["us"] > us + 20000)
        assert [sample["tag"], sample["gen"]] == dom[4:6]
        cpu = sample["watch_cpu"]
        out["ready"].append(
            [round(dom[0] - t, 2), round(frame[0] - t, 2), frame[3], cpu]
        )
    out["readCadence"] = [
        round(b[0] - a[0], 2) for a, b in zip(ui("read")[2:], ui("read")[3:])
    ]
    out["baseline"] = stats([v for t, v in gets if t < ui("manual")[0][0]])
    out["recovery"] = stats(
        [v for t, v in gets if windows[13][1] + 500 < t < ui("live")[0][0]]
    )
    out["readStats"] = stats(out["logs"])
    out["cost"] = {}
    for name, a, b in [
        ("trial", first, last),
        ("reader", ui("manual")[0][0], ui("closed")[0][0]),
        ("quiet", last - 30_000, last),
    ]:
        subset = [r for r in rows if a <= r["start"] / 1000 < b]
        dt, x, y = [
            (end - start) % 2**32
            for start, end in zip(subset[0]["cpu"], subset[-1]["cpu"])
        ]
        out["cost"][name] = dict(
            cpu=round(100 * (1 - (x + y) / (2 * dt)), 2),
            **{
                key: [min(r[key] for r in subset), median(r[key] for r in subset)]
                for key in ("free", "block", "psram", "tasks")
            },
        )
    out["connections"] = {i: len(ticks(i)) for i in (31, 40, 53, 45, 55, 62)}
    out["lines"] = [round(b[0] - a[0], 2) for a, b in zip(ui("read"), ui("logFrame"))]
    out["lineTiming"] = stats(out["lines"])
    out["firstMarkerFrame"] = round(ui("logFrame")[0][0] - ui("manual")[0][0], 2)
    marker_index = next(i for i, x in enumerate(ui("lines")) if x[4])
    assert all(x[4] for x in ui("lines")[marker_index:])
    out["addedMarkerFrame"] = round(ui("logFrame")[marker_index][0] - click[0][0], 2)
    out["feedback"] = stats([c[0] for c in out["cards"]])
    out["clickFrame"] = stats([c[1] for c in out["cards"]])
    out["acceptedResponse"] = stats(
        [c[6] for j, c in enumerate(out["cards"]) if j != 2]
    )
    out["readyFrame"] = stats([c[1] for c in out["ready"]])
    out["minimum"] = min(r["minimum"] for r in rows)
    out["checks"] = len(ui("list"))
    out["notices"] = len(ui("ws"))
    return out


def check_pair(a, b):
    folder = Path(__file__).parent
    with (folder / "paired.csv").open(newline="") as stream:
        rows = csv.reader(stream)
        next(rows)
        for phase, left in a["phases"].items():
            right = b["phases"][phase]
            for i, value in enumerate(left[1]):
                pair = next(rows)
                assert pair[:2] == [phase, str(i + 1)] and pair[8] == ""
                assert [float(x) for x in pair[2:] if x] == [
                    value,
                    right[1][i],
                    left[2][i],
                    right[2][i],
                    left[0][i],
                    right[0][2 * i],
                    right[0][2 * i + 1],
                ]
        assert next(rows, None) is None
    field = json.loads((folder / "final.json").read_text())
    assert field["original"] == field["final"]
    assert field["simulations"]["A"] == field["simulations"]["B"]
    assert field["sameDefinitionsBeforeRestore"] and field["browserMatchesRestoredWWW"]
    assert field["boundary"]["B-clean"]["commands"] == 0
    assert field["boundary"]["B-clean"]["triggers"] == []
    assert not field["meter"]
    build = json.loads((folder / "build.json").read_text())
    for measured, clean in [("A", "cleanA"), ("B", "clean")]:
        assert build[measured]["files"]["www.bin"] == build[clean]["files"]["www.bin"]
        assert build[measured]["scripts"] == build[clean]["scripts"]


if __name__ == "__main__":
    results = {arm: analyze(arm) for arm in argv[1:] or ["A", "B"]}
    if set(results) == {"A", "B"}:
        check_pair(results["A"], results["B"])
    for arm, result in results.items():
        print(arm, json.dumps(result, ensure_ascii=False, indent=1))
