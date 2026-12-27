"""Exercise the examples against scripted responses, with all transport replaced."""

import hashlib
import http.client
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "docs/api-guides/0.8.1/examples"))
import rm01

calls = []
files = {}


def reply(p, body):
    path = urlsplit(p)
    name = path.path.removeprefix("/api/v1/")
    js = json.loads(body) if body and name != "file/upload" else {}
    calls.append((name, js))
    data = {
        "system/info": {"app": {"version": "0.8.1", "idf_version": "v5.5.7"}},
        "auth/login": {"token": "sample-session"},
        "temp/read": {"temperature_c": 42.5, "valid": False},
        "fan/status": {"fans": [{"id": 0, "rpm": 1500, "tti_state": "standby"}]},
        "automation/rules/list": {
            "active_version": "cfg42",
            "loaded": True,
            "paused": False,
            "rules": [{"id": "example-rule", "enabled": True, "allow_manual_trigger": True}],
        },
        "automation/services/list": {"items": [{"rule_id": "example-rule", "run_id": "run-1"}]},
        "automation/rules/trigger": None,
        "ota/partitions": {
            "direct_upload": True,
            "reboot_pending": False,
            "recovery_pending": False,
            "www_capacity": 8,
            "sd_mounted": False,
        },
        "security/lock": {"locked": False},
    }
    if name == "auth/logout":
        return {"success": True}
    if name.startswith("file/"):
        dest = parse_qs(path.query)["path"][0]
        assert dest.startswith("/sdcard/examples/") and dest.endswith("-test data.png")
        if name == "file/download":
            return files[dest]
        files[dest] = body
        return {"status": "uploaded", "path": dest, "size": len(body)}
    if name == "fixture/fail":
        return {"code": 4}
    return {"code": 0, "data": data[name]}


class Transport:
    def __init__(self, *a, **kw):
        pass

    def request(self, method, path, body, headers):
        assert method == ("GET" if body is None else "POST")
        if path not in ("/api/v1/auth/login", "/api/v1/system/info"):
            assert headers["Authorization"] == "Bearer sample-session"
        self.data = reply(path, body)
        self.status = 200

    def getresponse(self):
        return self

    def read(self):
        return self.data if isinstance(self.data, bytes) else json.dumps(self.data).encode()

    def close(self):
        pass


def rejects(fn):
    try:
        fn()
    except (RuntimeError, ValueError):
        return
    raise AssertionError("Should have failed")


with (
    patch.object(http.client, "HTTPConnection", Transport),
    patch.object(http.client, "HTTPSConnection", Transport),
):
    rejects(lambda: rm01.Client("ftp://device.invalid"))
    rejects(lambda: rm01.Client("http://device.invalid/path"))
    rejects(lambda: rm01.Client("http://user@device.invalid"))
    for scheme in ("http", "https"):
        c = rm01.Client(scheme + "://device.invalid")
        assert bool(c.context) == (scheme == "https")
        c.login("admin", "example-only")
        assert rm01.summary(c)["temperature_c"] is None
        assert rm01.rule(c, "example-rule")["runs"][0]["run_id"] == "run-1"
        rejects(lambda: rm01.rule(c, "example-rule", "stale"))
        before = sum(n == "automation/rules/trigger" for n, _ in calls)
        assert rm01.rule(c, "example-rule", "cfg42")["trigger_accepted"]
        assert sum(n == "automation/rules/trigger" for n, _ in calls) == before + 1
        with tempfile.TemporaryDirectory() as tmp:
            a, b = Path(tmp) / "test data.png", Path(tmp) / "www.bin"
            a.write_bytes(b"fixture")
            b.write_bytes(b"12345678")
            assert rm01.upload(c, a)["verified"]
            digests = [hashlib.sha256(x.read_bytes()).hexdigest() for x in (a, b)]
            assert not rm01.preflight(c, str(a), str(b), *digests)["uploaded"]
            rejects(lambda: rm01.preflight(c, str(a), str(b), "wrong", digests[1]))
            b.write_bytes(b"short")
            rejects(lambda: rm01.preflight(c, str(a), str(b), *digests))
        rejects(lambda: c.call("fixture.fail"))
        c.logout()
        assert c.token is None
    with patch.object(sys, "argv", ["rm01.py", "fleet", "http://first.invalid", "https://second.invalid"]):
        assert rm01.main() == 0
    assert all(name not in ("ota/firmware", "ota/www") for name, _ in calls)
print("PASS Python examples, scripted HTTP and HTTPS transports")
subprocess.run(
    [
        "node",
        str(Path(__file__).with_name("test_subscribe.cjs")),
        str(Path(rm01.__file__).with_name("subscribe.js")),
    ],
    check=True,
)
