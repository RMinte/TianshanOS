"""Check an API guide against the firmware pinned in its manifest."""

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

from firmware import ROOT, inventory, require
from export import publish, standalone

ACCESS = {
    "无需登录": "Public",
    "会话 Token（请求头）": "Session token (header)",
    "正文 Token": "Body token",
    "当前会话": "Session",
}
TYPES = {
    "integer": (int,),
    "number": (int, float),
    "string": (str,),
    "array": (list,),
    "object": (dict,),
    "boolean": (bool,),
    "null": (type(None),),
}


def unique(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, key, "duplicate entry")
        result[key] = value
    return result


def compare(actual, expected, where):
    for key in sorted(actual.keys() | expected.keys()):
        require(key in actual, where, f"missing {key}")
        require(key in expected, where, f"unexpected {key}")
        require(actual[key] == expected[key], where, f"{key}: expected {expected[key]}, got {actual[key]}")


def blocks(text):
    return re.findall(r"^```(\w+)\n(.*?)^```[ \t]*$", text, re.M | re.S)


def check_page(text, where, paths):
    require(text.startswith("# "), where, "missing title")
    code = blocks(text)
    require(text.count("```") == 2 * len(code), where, "unpaired or unlabeled code fence")
    normalized = []
    for lang, body in code:
        require(body.strip(), where, "empty code block")
        if lang == "json":
            body = json.dumps(json.loads(body, object_pairs_hook=unique), sort_keys=True)
        if lang in ("sh", "bash", "js"):
            cmd = ["node", "--check"] if lang == "js" else [lang, "-n"]
            subprocess.run(cmd, input=body, text=True, check=True)
        normalized.append((lang, body))
    for table in re.findall(r"(?:^\| .*\n)+", text, re.M):
        rows = table.splitlines()
        require(
            len(rows) > 1
            and rows[1].startswith("| ---")
            and len({r.count("|") - r.count(r"\|") for r in rows}) == 1,
            where,
            "malformed table",
        )
    for path in re.findall(r"/api/v1/[\w./]+", text, re.ASCII):
        require(path == "/api/v1/..." or path.rstrip(".") in paths, where, f"unknown path {path}")
    return normalized


def schema(part, where):
    require(
        re.search(r"^### (?:Response and completion|返回与完成条件)\n\n\S", part, re.M),
        where,
        "missing response",
    )
    code = blocks(part)
    require(len(code) == 1, where, "expected one request example")
    lang, body = code[0]
    require(lang == ("sh" if where.endswith("auth.logout") else "json"), where, "request example language")
    example = json.loads(body) if lang == "json" else {}
    fields = unique(
        (key, (kind, rule in ("必填", "Required")))
        for key, kind, rule in re.findall(r"^\| `([\w.]+)` \| ([^|]+) \| ([^|]+) \|", part, re.M)
    )
    for key, (kind, required) in fields.items():
        require(not required or key in example, where, f"missing required field {key}")
        if key in example:
            require(
                any(type(example[key]) in TYPES[t] for t in kind.split(" / ")),
                where,
                f"{key} must be {kind}",
            )
    require(
        not example.keys() - fields.keys() or "../configuration-models.md#" in part,
        where,
        "undocumented fields in example",
    )
    return fields


def reference(pages, manifest, apis, locale):
    index = pages["reference/README.md"]
    groups = re.findall(r"\]\((\w+\.md)\) \((\d+)\)", index)
    require([f"reference/{file}" for file, _ in groups] == manifest["reference"], locale, "group order")
    require(re.search(rf"\b{len(apis)}\b", index.splitlines()[4]), locale, "index total")
    expected = {}
    schemas = {}
    for file, count in groups:
        name = "reference/" + file
        text = pages[name]
        summary = unique(
            (api, (anchor, title, ACCESS.get(role, role)))
            for api, anchor, title, role in re.findall(
                r"^\| \[([\w.]+)\]\(#(\w+)\) \| (.*?) \| (.*?) \|$", text, re.M
            )
        )
        parts = re.findall(r"^## ([\w.]+)\n(.*?)(?=^<a id=|\Z)", text, re.M | re.S)
        require(len(parts) == len(summary) == int(count), f"{locale}/{name}", "group count")
        for api, part in parts:
            where = f"{locale}/{name}#{api}"
            require(api in apis and api not in expected, where, "unknown or duplicate API")
            entry = apis[api]
            anchor = api.replace(".", "").lower()
            require(f'<a id="{anchor}"></a>\n\n## {api}\n' in text, where, "wrong anchor")
            link, title, role = summary[api]
            require(link == anchor and role == entry["access"], where, "group link or access")
            expected[api] = (file + "#" + anchor, title, entry["methods"], entry["access"])
            lines = part.replace("\\\n", "\n").replace("  \n", "\n")
            header = re.search(
                r"^`([^`]+)`\n\*\*HTTP\*\*\s+([^\n]+)\n\*\*(?:最低权限|Minimum access)\*\*\s+(.+)",
                lines,
                re.M,
            )
            require(header, where, "missing path, method or access")
            path, methods, level = header.groups()
            level = level.split(" · ")[0]
            require(
                (path, methods, ACCESS.get(level, level)) == (entry["path"], entry["methods"], role),
                where,
                "path, HTTP methods or access differ from firmware",
            )
            schemas[api] = (name, schema(part, where))
    require(apis.keys() == expected.keys(), locale, f"missing APIs {apis.keys() - expected.keys()}")
    rows = re.findall(r"^\| \[([\w.]+)\]\(([^)]+)\) \| (.*?) \| ([^|]+) \| ([^|]+) \|$", index, re.M)
    compare(
        unique(
            (api, (href, title, methods, ACCESS.get(role, role)))
            for api, href, title, methods, role in rows
        ),
        expected,
        locale + "/reference/README.md",
    )
    return schemas


def check_locale(root, manifest, fw, locale):
    src = root / locale
    order = manifest["chapters"] + manifest["reference"]
    pages = unique((file, (src / file).read_text()) for file in order)
    require(
        pages.keys() == {p.relative_to(src).as_posix() for p in src.rglob("*.md")}, locale, "manifest pages"
    )
    version = manifest["version"]
    first = json.loads(next(body for lang, body in blocks(pages["quickstart.md"]) if lang == "json"))[
        "data"
    ]["app"]
    require(
        first["version"] == version and first["idf_version"] == "v" + manifest["esp_idf"],
        locale + "/quickstart.md",
        "example version",
    )
    require(
        version in pages["README.md"].splitlines()[2]
        and "ESP-IDF " + manifest["esp_idf"] in pages["versions.md"]
        and manifest["firmware_commit"] in pages["versions.md"],
        locale,
        "version or firmware link",
    )
    http = re.findall(r"^\| (\w+) \| `(/api/v1/[^`]+)` \| ([^|]+) \|", pages["http.md"], re.M)
    compare(
        unique((verb + " " + path, ACCESS.get(role, role)) for verb, path, role in http),
        fw["http"],
        locale + "/http.md",
    )
    topics = re.findall(r"^\| ([\w.]+\.[\w.]+) \| [^\d|]*(\d+)[^|]* \|", pages["websocket.md"], re.M)
    compare(unique((name, int(ms)) for name, ms in topics), fw["topics_ms"], locale + "/websocket.md")
    paths = {item["path"] for item in fw["apis"].values()} | {path for _, path, _ in http}
    totals = [len(fw["apis"]), len({path for _, path, _ in http}), len(topics)]
    links = re.findall(r"\[([^\]]+)\]\((?:reference/README|http|websocket)\.md\)", pages["README.md"])
    counts = [int(n) for label in links for n in re.findall(r"\d+", label)]
    require(counts == totals, locale + "/README.md", f"expected totals {totals}")
    code = {}
    for file, text in pages.items():
        try:
            code[file] = check_page(text, locale + "/" + file, paths)
        except (json.JSONDecodeError, subprocess.CalledProcessError) as error:
            raise ValueError(f"{locale}/{file}: {error}") from error
    schemas = reference(pages, manifest, fw["apis"], locale)
    print(
        f"{locale}: {len(pages)} pages, {len(schemas)} APIs, {len(http)} HTTP routes, "
        f"{len(topics)} topics, {sum(map(len, code.values()))} code blocks"
    )
    return pages, code, schemas


def check(root, out=None):
    manifest = json.loads((root / "manifest.json").read_text(), object_pairs_hook=unique)
    require(manifest["version"] == root.name and manifest["revision"] > 0, root, "version or revision")
    require(
        manifest["locales"] == ["zh-CN", "en-US"] and manifest["chapters"][0] == "README.md",
        root,
        "locales or opening chapter",
    )
    fw = inventory(manifest)
    examples = unique((file, (root / file).read_text()) for file in manifest["examples"])
    require(
        examples.keys()
        == {
            p.relative_to(root).as_posix()
            for p in (root / "examples").glob("*")
            if p.is_file() and p.suffix in (".py", ".js")
        },
        root,
        "example files",
    )
    guides = {}
    for locale in manifest["locales"]:
        pages, code, fields = check_locale(root, manifest, fw, locale)
        if locale == "zh-CN":
            reference_code, reference_fields = code, fields
        else:
            compare(fields, reference_fields, "bilingual parameters")
            for file in pages:
                require(code[file] == reference_code[file], file, "bilingual examples differ")
        guides[locale] = standalone(pages, examples, manifest, locale)
    if out:
        publish(root, out, manifest, fw, guides, examples)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--version", required=True)
    parser.add_argument("--out", type=Path, help="Also write both standalone guides and checksums")
    args = parser.parse_args()
    if not re.fullmatch(r"\d+\.\d+\.\d+", args.version):
        parser.error("expected a version such as 0.8.1")
    try:
        check(ROOT / "docs/api-guides" / args.version, args.out)
    except (ValueError, KeyError, OSError, subprocess.CalledProcessError) as error:
        sys.exit(f"API guide {args.version}: {error}")
