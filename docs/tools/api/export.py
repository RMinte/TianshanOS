"""Assemble each edition without copying navigation to files outside the book."""

from hashlib import sha256
import io
import json
from pathlib import Path
import posixpath
import re
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from firmware import ROOT, git


def part(file):
    return "part-" + file.removesuffix(".md").replace("/", "-").lower()


def standalone(pages, examples, manifest, locale):
    zh = locale == "zh-CN"
    titles = {file: text.splitlines()[0][2:] for file, text in pages.items()}
    toc = ['<a id="book-contents"></a>', "", "## 目录" if zh else "## Contents", ""]
    for i, file in enumerate(manifest["chapters"][1:], 1):
        toc.append(f"{i}. [{titles[file]}](#{part(file)})")
    toc += ["", " · ".join(f"[{Path(f).name}](#{part(f)})" for f in examples)]
    chapters = []
    for file, source in pages.items():
        prefix = part(file)
        home = file == "README.md"
        group = file in manifest["reference"]
        lines = [f'<a id="{prefix}"></a>', "", ("# " if home else "## ") + titles[file], ""]

        def relocate(match):
            url = match[1]
            if url.startswith(("https://", "http://")):
                return match[0]
            path, _, fragment = url.partition("#")
            target = posixpath.normpath(posixpath.join(posixpath.dirname(file), path)) if path else file
            if target.startswith("../examples/"):
                target = target[3:]
            if target not in pages and target not in examples:
                raise ValueError(f"{locale}/{file}: unknown destination {url}")
            return "](#" + part(target) + ("-" + fragment if fragment else "") + ")"

        in_code = False
        for line in source.split("\n", 1)[1].strip().splitlines():
            if line.startswith("```"):
                in_code = not in_code
            elif not in_code:
                if line.startswith(("[指南首页]", "[Guide]")):
                    continue
                if line.startswith("## "):
                    if home and toc:
                        lines.extend([*toc, ""])
                        toc = []
                    if group:
                        line = f"## `{line[3:]}`"
                    else:
                        slug = re.sub(r"[^\w -]", "", line[3:].lower()).replace(" ", "-")
                        lines.extend([f'<a id="{prefix}-{slug}"></a>', ""])
                # GFM auto-links unquoted www names, including ota.www.progress.
                line = re.sub(r"(?<!\S)(?:www\.bin|ota\.www\.\w+)\b", r"`\g<0>`", line)
                if line.startswith("#") and not home:
                    line = "#" + line
                line = line.replace('<a id="', f'<a id="{prefix}-')
                line = re.sub(r"\]\(([^)\s]+)\)", relocate, line)
            lines.append(line)
        if not home:
            lines.extend(["", "[返回目录](#book-contents)" if zh else "[Back to contents](#book-contents)"])
        chapters.append("\n".join(lines).strip())
    for file, text in examples.items():
        lang = {".py": "python", ".js": "js"}[Path(file).suffix]
        chapters.append(
            f'<a id="{part(file)}"></a>\n\n## {Path(file).name}\n\n```{lang}\n{text.rstrip()}\n```'
        )
    book = "\n\n---\n\n".join(chapters) + "\n"
    ids = re.findall(r'^<a id="([^"]+)"', book, re.M)
    missing = set(re.findall(r"\]\(#([^)]+)\)", book)) - set(ids)
    if missing or len(ids) != len(set(ids)):
        raise ValueError(f"{locale}: duplicate anchors or missing destinations {missing}")
    return book


def publish(root, out, manifest, fw, guides, examples):
    version = manifest["version"]
    prefix = f"TianshanOS-API-{version}"
    files = {f"{prefix}-{lang}.md": text.encode() for lang, text in guides.items()}
    sources = {file: text.encode() for file, text in examples.items()}
    archive = io.BytesIO()
    with ZipFile(archive, "w") as package:
        for file, data in (files | sources).items():
            package.writestr(ZipInfo(f"{prefix}/{file}"), data, compress_type=ZIP_DEFLATED)
    files[prefix + ".zip"] = archive.getvalue()
    path = str(root.relative_to(ROOT))
    commit = git("log", "-1", "--format=%H", "--", path).decode().strip()
    dirty = bool(git("status", "--porcelain", "--", path))
    report = {**manifest, "documentation_commit": commit, "modified": dirty, **fw}
    files["inventory.json"] = (json.dumps(report, indent=2, ensure_ascii=False) + "\n").encode()
    files["SHA256SUMS"] = "".join(
        f"{sha256(data).hexdigest()}  {name}\n" for name, data in files.items()
    ).encode()
    out.mkdir(parents=True, exist_ok=True)
    for name, data in files.items():
        (out / name).write_bytes(data)
    print(f"Exported to {out}")
