"""Read the API contracts and registrations at the guide's firmware commit."""

import io
import json
from pathlib import Path
import re
import subprocess
import tarfile

ROOT = Path(__file__).resolve().parents[3]
VERBS = {1: "GET", 2: "POST", 4: "PUT", 8: "DELETE"}
ACCESS = {1: "Public", 2: "READ", 3: "WRITE", 4: "ADMIN", 5: "ROOT", 6: "Body token"}


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


def require(condition, where, why):
    if not condition:
        raise ValueError(f"{where}: {why}")


def inventory(manifest):
    rev = manifest["firmware_commit"]
    require(re.fullmatch(r"[a-f0-9]{40}", rev), "manifest", "Invalid firmware commit")
    policy = "tests/runtime/api-policy-contract.json"
    methods = "tests/prompts/api-methods.json"
    routes = "components/ts_webui/src/ts_webui_api.c"
    ws = "components/ts_webui/src/ts_ws_subscriptions.c"
    archive = git(
        "archive", rev, "version.txt", "sdkconfig", policy, methods, routes, ws, "components/ts_api/src"
    )
    with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
        files = {f.name: tar.extractfile(f).read().decode() for f in tar if f.isfile()}

    require(files["version.txt"].strip() == manifest["version"], rev, "Firmware version mismatch")
    config = files["sdkconfig"]
    require(f"(ESP-IDF) {manifest['esp_idf']} Project Configuration" in config, rev, "IDF version mismatch")
    prefix = re.search(r'^CONFIG_TS_WEBUI_API_PREFIX="(.+)"$', config, re.M)[1]
    roles = json.loads(files[policy])
    fixture = json.loads(files[methods])
    require({k: v[2] for k, v in roles.items()} == fixture["logical"], rev, "Method contracts differ")

    # Both table initializers and the separately assigned automation aliases use .name.
    apis = {}
    for path, source in files.items():
        if not re.search(r"/ts_api_\w+\.c$", path):
            continue
        for m in re.finditer(r'\.name\s*=\s*"([\w.]+)"([^{}]*?)(?=\.name\s*=|[{}])', source):
            name = m[1]
            require(name not in apis and name in roles, path, f"unexpected or repeated {name}")
            mode, level, mask, _ = roles[name]
            fields = dict(re.findall(r"\.(\w+)\s*=\s*(\w+)", m[2]))
            access_name = "TOKEN" if mode == 6 else ACCESS[mode].upper()
            method_name = {3: "READ", 14: "WRITE", **VERBS}[mask]
            require(
                fields["external_access"] == "TS_API_ACCESS_" + access_name
                and level == (mode - 1 if 2 <= mode <= 5 else 0)
                and fields["allowed_methods"] == "TS_API_METHOD_" + method_name,
                name,
                "registration differs from contract",
            )
            access = "Session token (header)" if name == "auth.logout" else ACCESS[mode]
            line = source.count("\n", 0, m.start()) + 1
            apis[name] = {
                "path": prefix + "/" + name.replace(".", "/"),
                "methods": " / ".join(verb for bit, verb in VERBS.items() if mask & bit),
                "access": access,
                "source": f"{path}:{line}",
                "handler": fields["handler"],
            }
    require(apis.keys() == roles.keys(), rev, f"Missing registrations: {roles.keys() - apis.keys()}")

    http = {}
    for m in re.finditer(r'\.uri\s*=\s*API_PREFIX\s*"/([^"*]+)"([^{}]+)', files[routes]):
        verb = re.search(r"\.method\s*=\s*TS_HTTP_(\w+)", m[2])[1]
        level = re.search(r"\.required_level\s*=\s*TS_PERM_(\w+)", m[2])
        auth = re.search(r"\.requires_auth\s*=\s*(true|false)", m[2])[1]
        http[f"{verb} {prefix}/{m[1]}"] = level[1] if level else ("Session" if auth == "true" else "Public")
    require(
        http.keys()
        == {
            f"{verb} {prefix}/{path}"
            for path, mask in fixture["http"].items()
            for bit, verb in VERBS.items()
            if mask & bit
        },
        rev,
        "Dedicated HTTP routes differ from the browser contract",
    )

    topic_table = files[ws].split("topics[] = {")[1].split("};")[0]
    service = re.search(r'#define SERVICE_TOPIC "([^"]+)"', files[ws])[1]
    topics = {
        name: int(ms)
        for name, ms in re.findall(
            r'\{\s*"([\w.]+)",\s*(\d+),', topic_table.replace("SERVICE_TOPIC", f'"{service}"')
        )
    }
    return {"apis": apis, "http": http, "topics_ms": topics}
