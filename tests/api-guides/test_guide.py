"""Exercise the published edition, its two review corrections and the export."""

from hashlib import sha256
import json
import io
from contextlib import redirect_stdout
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "docs/tools/api"))
from check import check, ROOT

GUIDE = ROOT / "docs/api-guides/0.8.1"
MANIFEST = json.loads((GUIDE / "manifest.json").read_text())


class ApiGuideTests(unittest.TestCase):
    def test_edition(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            check(GUIDE, out)
            report = json.loads((out / "inventory.json").read_text())
            self.assertEqual(report["firmware_commit"], MANIFEST["firmware_commit"])
            self.assertEqual(len(report["documentation_commit"]), 40)
            for line in (out / "SHA256SUMS").read_text().splitlines():
                digest, file = line.split("  ")
                self.assertEqual(digest, sha256((out / file).read_bytes()).hexdigest())
            prefix = "TianshanOS-API-" + MANIFEST["version"]
            with ZipFile(out / (prefix + ".zip")) as package:
                for file in MANIFEST["examples"]:
                    self.assertEqual(package.read(prefix + "/" + file), (GUIDE / file).read_bytes())
                for lang in MANIFEST["locales"]:
                    file = f"{prefix}-{lang}.md"
                    self.assertEqual(package.read(prefix + "/" + file), (out / file).read_bytes())
                    book = (out / file).read_text()
                    for name in MANIFEST["examples"]:
                        self.assertIn((GUIDE / name).read_text(), book)
                    self.check_corrections(book, lang)
            subprocess.run(["node", Path(__file__).with_name("test_render.mjs"), out], check=True)

    def check_corrections(self, book, lang):
        zh = lang == "zh-CN"
        hosts = book.split("### `hosts.update`\n")[1].split("\n---\n")[0]
        for term in (
            "data.updated=true",
            "ssh.test",
            "trust_new=true",
            "confirmed_fingerprint",
            "hosts.info",
        ):
            self.assertIn(term, hosts)
        self.assertIn("旧信任记录" if zh else "old trust record", hosts)
        self.assertNotIn("会实际连接远端" if zh else "Connects to the remote host and updates trust", hosts)
        self.assertNotIn("从主机重新取得指纹" if zh else "Force update a host fingerprint", book)
        temp = book.split("### `temp.bind`\n")[1].split("### `temp.manual`")[0]
        for term in ('{"variable":null}', '{"variables":[]}', "ROOT", "data.bound_variables"):
            self.assertIn(term, temp)
        self.assertNotIn("空字符串" if zh else "empty string", temp)
        self.assertNotRegex(
            book, r"(?i)8443|临时密码|temporary password|/api/v1/(?:storage/(?:upload|download)|call)\b"
        )
        for page in ("README.md", "versions.md", "migration.md"):
            text = (GUIDE / lang / page).read_text()
            self.assertIn("三个月" if zh else "three months", text)
            self.assertIn("0.9.0", text)

    def test_rejects_drift(self):
        cases = [
            ("en-US/reference/hosts.md", "**Minimum access**　ADMIN", "**Minimum access**　READ", "access"),
            ("zh-CN/reference/temp.md", "**HTTP**　POST / PUT / DELETE", "**HTTP**　POST", "methods"),
            ("en-US/http.md", "/file/upload` | ADMIN", "/file/upload` | READ", "file/upload"),
            ("zh-CN/websocket.md", "fan.status | 5000", "fan.status | 500", "fan.status"),
            ("en-US/quickstart.md", "42.5", "43.5", "examples differ"),
            ("en-US/reference/temp.md", "`variable` | string / null", "`variable` | integer", "parameters"),
            ("zh-CN/reference/hosts.md", "ssh.md#sshtest", "ssh.md#missing", "missing destinations"),
            ("manifest.json", MANIFEST["esp_idf"], "0.0.0", "IDF version"),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / GUIDE.name
            shutil.copytree(GUIDE, root)
            for file, before, after, why in cases:
                with self.subTest(file=file):
                    path = root / file
                    text = path.read_text()
                    self.assertIn(before, text)
                    path.write_text(text.replace(before, after, 1))
                    try:
                        with redirect_stdout(io.StringIO()), self.assertRaisesRegex(ValueError, why):
                            check(root)
                    finally:
                        path.write_text(text)


if __name__ == "__main__":
    unittest.main()
