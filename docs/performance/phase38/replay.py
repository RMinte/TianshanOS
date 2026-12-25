"""Recompute RM-01 per-window CPU and traffic from sanitized counters."""

import json
from collections import defaultdict
from pathlib import Path
from statistics import mean, median

root = Path(__file__).parent


def stats(values):
    values = sorted(values)
    if values:
        return [
            len(values),
            median(values),
            values[(95 * len(values) - 1) // 100],
            max(values),
        ]


def summarize(win):
    samples = win["samples"]
    a, b = samples[0], samples[-1]
    dt = b["total"] - a["total"]
    assert abs(dt / 1000 - (b["t"] - a["t"])) < 200
    cores = [100 - 100 * (y - x) / dt for x, y in zip(a["idle"], b["idle"])]
    tasks = {k: 50 * (v - a["tasks"][k]) / dt for k, v in b["tasks"].items()}
    metrics = [y - x for x, y in zip(a["metrics"], b["metrics"])]
    groups = defaultdict(list)
    for r in win["trace"]:
        if r[1] == "ws":
            groups["ws/" + str(r[3])].append(r)
        else:
            groups[r[1]].append(r)
    http = {}
    ws = {}
    for key, rows in groups.items():
        sizes = [r[2] for r in rows]
        gaps = stats([y[0] - x[0] for x, y in zip(rows, rows[1:])])
        if key.startswith("ws/") or key == "sent":
            ws[key] = [len(rows), sum(sizes), gaps]
        else:
            assert all(r[5] == 200 for r in rows)
            http[key] = [
                len(rows),
                sum(sizes),
                sum(r[3] + r[4] for r in rows),
                stats([r[6] for r in rows]),
                gaps,
            ]
    traffic = sum(r[2] for r in http.values()) + sum(r[1] for r in ws.values())
    assert not win["hidden"] and not win["bad"]
    assert all(all(row[1:]) for row in win["seen"])
    if win["seen"]:
        dash = groups["ws/system.dashboard"]
        assert all(abs(n - len(dash)) <= 1 for n in metrics[:7])
        assert all(
            r[4] == ["cpu", "memory", "info", "network", "power", "fan", "services"]
            for r in dash
        )
        assert len(win["seen"]) == len(groups["automation/variables/list"])
    else:
        assert not any(metrics) and not groups.get("automation/variables/list")
    return dict(
        seconds=dt / 1e6,
        cores=cores,
        cpu=mean(cores),
        tasks=tasks,
        memory=[list(map(min, zip(*(r["mem"] for r in samples)))), b["mem"]],
        calls=metrics[:7],
        us=metrics[7:],
        http=http,
        ws=ws,
        traffic=traffic,
        frames=stats(win["frames"]),
        over50=sum(t > 50 for t in win["frames"]),
        updates=len(win["seen"]),
    )


def compare(data):
    result = {name: summarize(win) for name, win in data.items()}
    cpu = {name: w["cpu"] for name, w in result.items()}
    result["extra"] = cpu["home"] - mean([cpu["pre"], cpu["post"]])
    result["meter_home"] = cpu["home1"] - cpu["home"]
    result["meter_files"] = cpu["post1"] - cpu["post"]
    return result


def interaction(sim):
    assert sim["ms"] == 1000 and sim["trigger"] == 1 and sim["s"] == 30
    assert abs(sim["sleep_ms"] - 30000) < 250
    assert sim["check"]["same"] and sim["check"]["exact"] and sim["check"]["live"]
    events = sim["events"]
    ready = sim["ready"]
    assert ready[2] == "ready"
    assert not any(r[1] == "hidden" for r in events)
    assert all(r[3] == 0 for r in events if r[1] in ("ack", "reply"))
    assert all(r[2] for r in events if r[1] in ("data", "raf", "raf2"))
    assert all(r[2] == 200 for r in sim["http"])

    def first(kind):
        return next(r[0] for r in events if r[1] == kind)

    first_lamp = next(r for r in events if r[1] == "dom" and r[3:5] == ready[:2])
    reply = next(r for r in events if r[1] == "reply" and r[4:] == ready)
    request = next(r[0] for r in events if r[1:] == ["list", reply[2]])
    notice = max(r[0] for r in events if r[1] == "data" and r[0] <= first("raf"))
    follow = next(r for r in events if r[1] == "list" and r[0] >= notice)
    assert any(r[1] == "reply" and r[2] == follow[2] and r[4:] == ready for r in events)
    lamp = next(r[0] for r in events if r[1:] == ["dom", "ready", *ready])
    assert request <= reply[0] <= lamp <= first("raf") <= first("raf2")
    return dict(
        feedback=first("feedback"),
        frame=first("feedbackFrame"),
        ack=first("ack"),
        first_lamp=first_lamp[:3],
        notice=notice,
        request=request,
        reply=reply[0],
        ready=lamp,
        raf=first("raf"),
        raf2=first("raf2"),
        notice_to_frame=(
            round(first("raf") - notice, 2) if request == follow[0] else None
        ),
        notice_read=follow[0],
        sleep=sim["sleep_ms"],
        frames=stats(sim["frames"]),
        slow=sum(r[0] > 300 for r in sim["http"]),
    )


if __name__ == "__main__":
    for arm in "AB":
        data = json.loads((root / (arm + ".json")).read_text())
        report = compare(data)
        assert len(data["home"]["seen"]) == 12
        assert len(data["home1"]["seen"]) == 4
        for name in ("home", "home1"):
            for r in data[name]["trace"]:
                if r[1] == "automation/variables/list":
                    assert r[7] == (102 if arm == "A" else 1)
        for name in ("pre", "post", "post1"):
            assert report[name]["updates"] == 0
        print(
            arm,
            "sim",
            interaction(json.loads((root / (arm + "-sim.json")).read_text())),
        )
        for name, r in report.items():
            print(arm, name, json.dumps(r, ensure_ascii=False))

    nav = json.loads((root / "nav.json").read_text())
    assert "".join(x["mode"] for x in nav) == "ABBAABBA"
    assert all(
        x["value"] and x["count"] == (102 if x["mode"] == "A" else 1) for x in nav
    )
    cross = json.loads((root / "cross.json").read_text())
    assert list(cross) == ["A1", "B2", "B3", "A4"]
    for arm in "AB":
        windows = []
        for name, win in cross.items():
            if name.startswith(arm):
                assert all(
                    r[7] == (102 if arm == "A" else 1)
                    for r in win["trace"]
                    if r[1] == "automation/variables/list"
                )
                r = summarize(win)
                assert r["updates"] == 6
                windows.append(r)
                print(name, r["cpu"], r["tasks"], r["calls"], r["traffic"])
        print(
            arm,
            "cross CPU",
            mean(r["cpu"] for r in windows),
            "navigation ms",
            stats([x["frame"] for x in nav if x["mode"] == arm]),
        )

    field = json.loads((root / "field.json").read_text())
    build = json.loads((root / "build.json").read_text())
    for arm in "ABE":
        image = field["images"][arm]
        assert image["meter"] == (arm != "E")
        for k in ("ota_1", "otadata"):
            assert image["verified"][k] == field["backup"][k]
        session = field["sessions"][arm]
        assert session["original"] == field["before"]
        assert session["state"] == [False] * 3
        if arm != "E":
            assert image["verified"]["www"] == build[arm]["sha256"]["www.bin"]
            assert image["status"]["version"] == build[arm]["version"]
            for resource in ("app.js", "api.js"):
                assert (
                    field["browser_sha256"][arm][resource]
                    == build[arm]["sha256"][resource]
                )
    assert field["images"]["E"]["verified"] == field["backup"]
    assert field["sessions"]["E"]["retired"] == []
    assert field["entry"]["lights"] == field["final"]["lights"]
    for status in (field["entry"], field["final"]):
        assert status["paired"] and status["mounted"] and status["fan"] == "auto"
        assert status["slot"] == "ota_0" and status["version"] == "0.8.0+29203c2"
    print("Restored", field["final"]["version"], field["final"]["slot"])
