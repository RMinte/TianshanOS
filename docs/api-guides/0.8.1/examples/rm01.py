#!/usr/bin/env python3
"""RM-01 0.8.1 examples. Python 3.9+, standard library. No automatic retries."""
import argparse
import getpass
import hashlib
import http.client
import json
from pathlib import Path
import ssl
import sys
from urllib.parse import urlencode, urlsplit


class Client:
    def __init__(self, base, ca=None):
        u = urlsplit(base)
        if (u.scheme not in ("http", "https") or not u.hostname or
                u.username is not None or u.password is not None or u.query or
                u.fragment or u.path not in ("", "/") or u.port == 0):
            raise ValueError("Use an HTTP(S) origin, without credentials or path")
        self.host, self.port = u.hostname, u.port
        if ca and u.scheme == "http":
            raise ValueError("A CA file requires an HTTPS address")
        self.context = ssl.create_default_context(cafile=ca) if u.scheme == "https" else None
        self.token = None

    def request(self, path, data=None, *, binary=False):
        headers = {}
        if self.token:
            headers["Authorization"] = "Bearer " + self.token
        if isinstance(data, dict):
            headers["Content-Type"] = "application/json"
            data = json.dumps(data).encode()
        elif data is not None:
            headers["Content-Type"] = "application/octet-stream"
        if self.context:
            conn = http.client.HTTPSConnection(self.host, self.port, timeout=30, context=self.context)
        else:
            conn = http.client.HTTPConnection(self.host, self.port, timeout=30)
        try:
            conn.request("GET" if data is None else "POST", "/api/v1/" + path, data, headers)
            response = conn.getresponse()
            raw = response.read()
            if not 200 <= response.status < 300:
                raise RuntimeError(f"HTTP {response.status} on {path.split('?')[0]}")
            if binary:
                return raw
            obj = json.loads(raw)
            if not isinstance(obj, dict):
                raise ValueError("Expected a JSON object")
            if "code" in obj and obj["code"] != 0:
                raise RuntimeError(f"API code {obj['code']} on {path.split('?')[0]}")
            return obj
        finally:
            conn.close()

    def call(self, name, body=None):
        obj = self.request(name.replace(".", "/"), body)
        if obj.get("code") != 0:
            raise ValueError("Missing API result code")
        return obj.get("data")

    def login(self, username, password):
        login = self.call("auth.login", {"username": username, "password": password})
        if not login.get("token"):
            raise RuntimeError("No session token")
        self.token = login["token"]

    def logout(self):
        if self.token:
            try:
                if self.request("auth/logout", b"").get("success") is not True:
                    raise RuntimeError("Check session status")
            finally:
                self.token = None


def summary(client):
    app = client.call("system.info")["app"]
    temp = client.call("temp.read")
    fans = client.call("fan.status")["fans"]
    return {"version": app["version"], "idf": app.get("idf_version"),
            "temperature_c": temp.get("temperature_c") if temp.get("valid") else None,
            "fans": [{k: f.get(k) for k in ("id", "rpm", "tti_state", "fault")} for f in fans]}


def rule(client, rule_id, expected=None):
    config = client.call("automation.rules.list")
    rows = [row for row in config["rules"] if row["id"] == rule_id]
    if len(rows) != 1:
        raise ValueError("Select a unique existing rule")
    row = rows[0]
    runs = client.call("automation.services.list")["items"]
    if expected is None:
        return {"version": config["active_version"], "rule_id": rule_id,
                "enabled": row.get("enabled"), "manual": row.get("allow_manual_trigger"),
                "runs": [{k: r.get(k) for k in ("run_id", "state", "current")}
                         for r in runs if r.get("rule_id") == rule_id]}
    if (not expected or config["active_version"] != expected or config.get("paused") or
            not config.get("loaded") or config.get("recovery_required") or
            not row.get("enabled") or not row.get("allow_manual_trigger")):
        raise ValueError("Check version, load status and manual permission")
    client.call("automation.rules.trigger", {"id": rule_id, "active_version": expected})
    return {"trigger_accepted": True, "next": "Run again without --trigger to inspect records"}


def upload(client, file):
    path = Path(file)
    if not 0 < path.stat().st_size <= 16 * 1024 * 1024:
        raise ValueError("Select a nonempty file up to 16 MiB")
    data = path.read_bytes()
    # Use a unique destination. The upload route replaces matching files.
    import uuid
    dest = "/sdcard/examples/" + uuid.uuid4().hex + "-" + path.name
    if len(dest.encode()) >= 256:
        raise ValueError("Use a shorter file name")
    query = "?" + urlencode({"path": dest})
    reply = client.request("file/upload" + query, data)
    if (reply.get("status"), reply.get("path"), reply.get("size")) != ("uploaded", dest, len(data)):
        raise RuntimeError("Inspect the destination before retrying: " + dest)
    if client.request("file/download" + query, binary=True) != data:
        raise RuntimeError("Downloaded bytes differ: " + dest)
    return {"verified": True, "path": dest, "size": len(data)}


def preflight(client, firmware, web, app_sha, web_sha):
    parts = client.call("ota.partitions")
    if (parts.get("direct_upload") is not True or parts.get("reboot_pending") is not False
            or parts.get("recovery_pending") is not False or parts.get("sd_busy")
            or client.request("security/lock")["data"]["locked"]):
        raise RuntimeError("Check capabilities, lock, pending recovery and restart status")
    for file, expected in ((firmware, app_sha), (web, web_sha)):
        path = Path(file)
        size = path.stat().st_size
        if not 0 < size <= 3 * 1024 * 1024 or (file == web and size != parts["www_capacity"]):
            raise ValueError("Unexpected size: " + file)
        if hashlib.sha256(path.read_bytes()).hexdigest() != expected.lower():
            raise ValueError("Publisher digest mismatch: " + file)
    return {"local_checks_passed": True, "uploaded": False, "sd_mounted": parts.get("sd_mounted")}


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--ca", help="Trusted PEM file for HTTPS")
    args.add_argument("--user", default="admin", choices=("admin", "root"))
    commands = args.add_subparsers(dest="operation", required=True)
    commands.add_parser("fleet").add_argument("base", nargs="+")
    for task in ("status", "rule", "upload", "check"):
        p = commands.add_parser(task)
        p.add_argument("base")
        if task == "rule":
            p.add_argument("id")
            p.add_argument("--trigger", metavar="REVIEWED_VERSION", help="Run a rule once")
        if task == "upload":
            p.add_argument("file")
        if task == "check":
            for field in ("firmware", "web", "app_sha", "web_sha"):
                p.add_argument(field)
    a = args.parse_args()
    if a.operation == "fleet":
        failed = False
        for base in a.base:
            try:
                info = Client(base, a.ca).call("system.info")
                print(base, info["app"]["version"], info.get("uptime_ms"))
            except (ValueError, KeyError, TypeError, RuntimeError, OSError, http.client.HTTPException) as exc:
                failed = True
                print("Query failed:", exc, file=sys.stderr)
        return int(failed)
    client = Client(a.base, a.ca)
    client.login(a.user, getpass.getpass())
    try:
        if a.operation == "status":
            result = summary(client)
        elif a.operation == "rule":
            result = rule(client, a.id, a.trigger)
        elif a.operation == "upload":
            result = upload(client, a.file)
        else:
            result = preflight(client, a.firmware, a.web, a.app_sha, a.web_sha)
        print(json.dumps(result, ensure_ascii=False, indent=2))
    finally:
        try:
            client.logout()
        except (OSError, RuntimeError, ValueError, http.client.HTTPException):
            print("Could not confirm sign-out. Check the session.", file=sys.stderr)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (KeyError, ValueError, TypeError, RuntimeError, OSError, http.client.HTTPException) as error:
        sys.exit(f"Stopped: {error}. Check current state before retrying a write.")
