import json
from pathlib import Path

for name in ("base", "reuse"):
    p = Path(name)
    for r, u in zip(
        map(json.loads, (p / "timing.jsonl").read_text().splitlines()),
        json.loads((p / "browser.json").read_text()),
    ):
        wait = 1000 * (u["script_s"][1] - u["script_s"][0])
        last = r["rounds"][-1]
        prev = r["rounds"][-2]
        print(
            name,
            r["index"],
            "prev read end wrt earliest marker ms",
            round(
                prev["start"] + prev["total"] - prev["verify"] - r["start"] - wait, 2
            ),
            "proxy lo,hi",
            round(r["match"] - r["confirmed"] - wait, 2),
            round(r["match"] - r["start"] - wait, 2),
            "wait after match",
            round(r["sent"] - r["match"], 1),
            "time less script",
            round(r["sent"] - wait, 1),
        )
