import json
import statistics as s
from pathlib import Path

ui = json.loads(Path("browser.json").read_text())
for u, line in zip(ui, Path("timing.jsonl").read_text().splitlines()):
    r = json.loads(line)
    rounds = r["rounds"]
    cold = [v for v in rounds if v["mode"] == "connect"]
    warm = [v for v in rounds if v["mode"] == "reuse"]
    wait = 1000 * (u["script_s"][1] - u["script_s"][0])
    print(
        r["index"],
        "n,connect,reuse",
        len(rounds),
        len(cold),
        len(warm),
        "wait",
        round(wait, 2),
        "ack,match,sent",
        r["ack"],
        r["match"],
        r["sent"],
        "gap",
        round(r["sent"] - r["match"], 1),
        "marker proxy",
        *[round(r["match"] - r[k] - wait, 1) for k in ("confirmed", "start")],
    )
    for group in (cold, warm):
        if group:
            print(
                "ms",
                {
                    k: round(s.mean(v[k] for v in group), 2)
                    for k in group[0]
                    if k not in ("start", "mode", "cpu", "invalid")
                    and group[0][k] is not None
                },
            )
    print(
        "cpu ms",
        rounds[-1]["cpu"] / 1000,
        "per subsequent check",
        (rounds[-1]["cpu"] - rounds[0]["cpu"]) / 1000 / (len(rounds) - 1),
    )
    for k in ["idle", "watch", "early", "late", "after"]:
        a = r[k]
        print(
            k,
            a["cpu"][2],
            a["free"],
            a["block"],
            a["psram"],
            a["cpu_ms"][:2],
            a["mem_ms"][:2],
        )
