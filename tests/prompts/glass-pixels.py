"""Measure changes within a single product recording. Requires Pillow."""
import json
import os
from pathlib import Path
from statistics import mean

from PIL import Image, ImageChops, ImageStat

root = Path(os.getenv("TS_GLASS_PRODUCT", "output/playwright/product"))
product = root / "production"
data = json.loads((root / "comparison.json").read_text())
results = {}


def difference(left, right):
    assert left.size == right.size
    diff = ImageChops.difference(left, right)
    return round(mean(ImageStat.Stat(diff).mean), 4)


assert not data["failures"] and data["controls"]
for name in data["controls"]:
    # Compare the action and settled state to rest. JPEGs are measured
    # against adjacent JPEGs so encoding differences don't mix with motion.
    rest, action, settled = [Image.open(product / f"{name}-{i}.png").convert("RGB") for i in range(3)]
    folder = product / name
    samples = json.loads((folder / "frames.json").read_text())["video"]
    assert samples[-1][0] > samples[0][0], name
    previous = Image.open(folder / "0.jpg").convert("RGB")
    changes = []
    for i in range(1, len(samples)):
        current = Image.open(folder / f"{i}.jpg").convert("RGB")
        changes.append(difference(previous, current))
        previous = current
    results[name] = dict(action=difference(rest, action), settled=difference(rest, settled),
                         changes=changes, peak=max(changes))
    print(name, len(samples), results[name]["peak"], flush=True)
(root / "pixels.json").write_text(json.dumps(results, indent=2) + "\n")
