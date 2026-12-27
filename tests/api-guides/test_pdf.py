"""Check text and page numbers in both Chrome PDFs using Poppler."""

import json
from pathlib import Path
import re
import subprocess
import sys


def compact(s):
    return "".join(s.split())


root = Path(__file__).resolve().parents[2]
guide = root / "docs/api-guides/0.8.1"
manifest = json.loads((guide / "manifest.json").read_text())
version = manifest["version"]
for lang in manifest["locales"]:
    pdf = Path(sys.argv[1]) / f"TianshanOS-API-User-Guide-{version}-{lang}.pdf"
    text = subprocess.check_output(["pdftotext", "-layout", pdf, "-"], encoding="utf-8")
    pages = text.rstrip().split("\f")
    zh = lang == "zh-CN"
    assert ("用户指南" if zh else "UserGuide") in compact(pages[0])
    assert ("文档修订" if zh else "Revision") + str(manifest["revision"]) in compact(pages[0])
    assert "API" in pages[0] and version in pages[0] and "RM-01" in pages[0]
    assert ("目录" if zh else "Contents") in compact(pages[1])
    for n, page in enumerate(pages[1:], 2):
        footer = f"TianshanOS{version}/{n:02}"
        assert compact(page).endswith(footer), (pdf, n, "missing footer or extra sheet")

    # Read the PDF itself so an empty or clipped detail page cannot pass on the index alone.
    lines = [line.strip() for line in text.splitlines()]
    body = compact(text)
    paths = [
        path
        for file in manifest["reference"]
        for path in re.findall(r"^`(/api/v1/[^`]+)`", (guide / lang / file).read_text(), re.M)
    ]
    assert paths and all(lines.count(path) == 1 for path in paths)
    label = "请求示例" if zh else "Requestexample"
    assert body.count(label + "/") == len(paths)
    assert "exportTS_BASE=" in body and "Authorization:Bearer$TS_TOKEN" in body
    assert "defmain(" in body and "functionwatchRM01(" in body
    print(pdf.name, len(pages), "pages,", len(paths), "API paths and request examples")
