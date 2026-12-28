"""Compare captured compositor frames, without modifying them. Requires Pillow."""
import json
import os
from pathlib import Path
from statistics import mean

from PIL import Image, ImageChops, ImageStat

root = Path(os.getenv("TS_GLASS_PRODUCT", "output/playwright/product"))
data = json.loads((root / "report.json").read_text())
results = {}


def compare(left, right):
    with Image.open(left) as a, Image.open(right) as b:
        assert a.size == b.size, (left, right)
        # Full-frame mean absolute error, in 8-bit channel units.
        diff = ImageChops.difference(a.convert("RGB"), b.convert("RGB"))
        return round(mean(ImageStat.Stat(diff).mean), 4)


def frames(folder):
    samples = json.loads((folder / "frames.json").read_text())["video"]
    start, stop = samples[0][0], samples[-1][0]
    assert stop > start
    return [(time-start)/(stop-start) for time, _ in samples]


for group in data["reference"].values():
    for name in group["rows"]:
        a, b = root / "reference", root / "production"
        stages = [compare(a / f"{name}-{i}.png", b / f"{name}-{i}.png") for i in range(3)]
        at, bt = frames(a / name), frames(b / name)
        # Use the union, so no frame on either side is omitted. Time alignment
        # is approximate because the browser may skip frames under load.
        pairs = {(i, min(range(len(bt)), key=lambda j: abs(t-bt[j]))) for i, t in enumerate(at)}
        pairs.update((min(range(len(at)), key=lambda i: abs(t-at[i])), j) for j, t in enumerate(bt))
        errors = [[i, j, compare(a / name / f"{i}.jpg", b / name / f"{j}.jpg")] for i, j in sorted(pairs)]
        values = sorted(sample[2] for sample in errors)
        results[name] = dict(stages=stages, frames=errors, p95=values[int(len(values)*0.95)], peak=max(values))
        print(name, stages, results[name]["p95"], max(values), flush=True)
(root / "pixels.json").write_text(json.dumps(results, indent=2) + "\n")
