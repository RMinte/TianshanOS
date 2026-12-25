import json
import statistics as s
from pathlib import Path

for name in ("base", "reuse"):
    p = Path(name)
    runs = list(map(json.loads, (p / "timing.jsonl").read_text().splitlines()))
    rounds = [v for r in runs for v in r["rounds"]]
    print(name, len(rounds), sum(v["invalid"] for v in rounds))
    for subset in (
        rounds,
        [v for v in rounds if v["mode"] == "connect"],
        [v for v in rounds if v["mode"] == "reuse"],
    ):
        if not subset:
            continue
        print(
            len(subset),
            {
                k: round(s.mean(v[k] for v in subset if v[k] is not None), 2)
                for k in (
                    "total",
                    "handshake",
                    "auth",
                    "prepare",
                    "probe",
                    "read",
                    "verify",
                )
                if subset[0][k] is not None
            },
        )
    print(
        "CPU",
        s.mean(r["rounds"][-1]["cpu"] for r in runs) / 1e6,
        "time",
        s.mean(sum(v["total"] for v in r["rounds"]) for r in runs) / 1000,
    )
    for k in ("idle", "watch", "early", "late", "after"):
        print(
            k,
            round(s.mean(r[k]["cpu"][2] for r in runs), 2),
            *[
                (min(r[k][m][0] for r in runs), s.median(r[k][m][1] for r in runs))
                for m in ("free", "block", "psram", "minimum")
            ],
        )
    for k in ("cpu_ms", "mem_ms"):
        print(k, [r["watch"][k] for r in runs])
    print("avg match, sent", *[s.mean(r[k] for r in runs) for k in ("match", "sent")])
