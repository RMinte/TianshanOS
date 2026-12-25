"""Run with Python 3, standard library. All timestamps in device us unless stated."""

import json
from pathlib import Path
from statistics import mean, median
from collections import Counter

base = Path(__file__).resolve().parent.parent


def read(path):
    return list(map(json.loads, path.read_text().splitlines()))


def arm(path):
    a = read(path / "meter.jsonl")
    rows = [r for r in a if "us" in r]
    events = {(u, k) for r in rows for u, k in r["events"]}
    if (path / "supplement.jsonl").exists():
        events.update(
            divmod(n, 100) for r in read(path / "supplement.jsonl") for n in r["events"]
        )
    events = sorted(events)

    def marks(k):
        return [t for t, c in events if k == c]

    extra = marks(15)
    print(path.name, Counter(c for t, c in events if c in (15, 16, 64, 30)))
    if extra:
        print("within meter", sum(rows[0]["us"] <= u <= rows[-1]["us"] for u in extra))
        print(
            "first marks s",
            [(k, marks(k)[0] / 1e6) for k in (30, 15, 4, 16) if marks(k)],
        )
        assert len(extra) == len(marks(64)) == 98
        # Bracket each observed API trigger by the actual call and return.
        assert all(len(marks(k)) == 6 for k in (1, 7, 8, 14, 16))
        for start, end in zip(marks(7), marks(8), strict=True):
            assert start < end
            assert [
                c for t, c in events if start < t < end and c in (10, 11, 14, 15, 16)
            ] == [10, 14, 11, 16]
        assert len(marks(10)) == len(marks(11)) == len(marks(18)) == 104

        def preceding(u):
            return tuple(
                c for t, c in events if u - 50000 < t < u and c in (1, 7, 10, 11, 14)
            )

        patterns = Counter(preceding(u) for u in extra)
        assert patterns == {(10, 11): 98}
        print(
            "manual API calls containing only precheck and simulated launch",
            len(marks(7)),
        )
        print("extra preceding 50 ms (filtered 1,7,10,11,14)", patterns)
        gaps = [(y - x) / 1000 for x, y in zip(extra, extra[1:])]
        print("gap ms", min(gaps), median(gaps), max(gaps))
        print(
            "chain",
            Counter(
                tuple(c for t, c in events if u - 50000 < t <= u and c in (10, 11, 15))
                for u in extra
            ),
        )

    def interval(l, h):
        sums = [0] * 4
        for x, y in zip(rows, rows[1:]):
            overlap = min(y["us"], h) - max(l, x["us"])
            if overlap <= 0:
                continue
            dt, i, j = [(v - u) % 2**32 for u, v in zip(x["cpu"], y["cpu"])]
            ex = (y["executor"] or 0) - (x["executor"] or 0)
            mon = (y["watch"] or 0) - (x["watch"] or 0)
            for k, v in enumerate([dt - i, dt - j, max(0, ex), max(0, mon)]):
                sums[k] += v * overlap / (y["us"] - x["us"])
        return [
            sums[0] * 100 / (h - l),
            sums[1] * 100 / (h - l),
            *(v / 1000 for v in sums),
            sum(l <= u < h for u in extra),
            sum(l <= u < h for u in marks(45)),
        ]

    windows = {}
    subset = {}
    mem = [[], []]
    for t, b in zip(marks(26), read(path / "browser.jsonl"), strict=True):
        if b["ms"] != 1000:
            continue
        near = [r for r in rows if abs(r["us"] - t) < 12e6]
        lo = max(r["start"] - r["us"] - 2000 - abs(t - r["us"]) * 0.0002 for r in near)
        hi = min(r["end"] - r["us"] + 2000 + abs(t - r["us"]) * 0.0002 for r in near)
        assert lo <= hi
        click = round(1000 * b["click"] - a[0]["epoch_ns"] / 1000 - (lo + hi) / 2)
        (ready,) = [u for u in marks(56) if t < u < t + 40e6]
        for label, start, i, j in [
            ("early", click, 0, 5),
            ("late", click, 5, 28),
            ("total", click, 0, 28),
            ("post", ready, 0.3, 9.5),
        ]:
            l, h = start + i * 1e6, start + j * 1e6
            assert rows[0]["us"] <= l < h <= rows[-1]["us"]
            windows.setdefault(label, []).append(interval(l, h))
        for group, (i, j) in zip(mem, [(3, 9), (14, 27)]):
            group.extend(r for r in rows if i * 1e6 < r["us"] - click < j * 1e6)
        if not extra:
            continue
        for x, y in zip(rows, rows[1:]):
            l, h = x["us"], y["us"]
            if click + 5e6 < l < h < click + 28e6:
                stage = "late"
            elif ready + 0.3e6 < l < h < ready + 9.5e6:
                stage = "post"
            else:
                continue
            w = interval(l, h)
            variables = any(
                l <= click + u * 1000 < h
                for _, n, _, k, u in b["http"]
                if k == "variables"
            )
            service = any(l <= u < h for u in marks(4))
            for key, match in [
                ("no15", not w[6]),
                ("no4", not service),
                ("noVar", not variables),
                ("quiet", not (variables or service or w[6] or w[7])),
            ]:
                if match:
                    subset.setdefault((stage, key), []).append(w[0])
    for k, v in sorted(subset.items()):
        print(k, len(v), round(mean(v), 3))
    for label, ws in windows.items():
        print(
            label,
            *(round(mean(col), 3) for col in zip(*ws)),
            [round(w[0], 2) for w in ws],
        )
    print(
        "heap, present, n",
        [
            (
                median(r["free"] for r in group),
                sum(r["executor"] is not None for r in group),
                len(group),
            )
            for group in mem
        ],
    )


for ver in "AB":
    rows = json.loads((base / "phase34" / f"{ver}.json").read_text())["meter"]
    codes = Counter(c for r in rows for u, c in r.get("events", []))
    print("phase34", ver, "15,64", codes[15], codes[64])
print(
    "window cpu0% cpu1% busy0_ms busy1_ms executor_ms watch_ms n15 n45 [cpu0% by trial]"
)
for path in [base / "phase35", base / "phase36/A", base / "phase36/B"]:
    arm(path)
