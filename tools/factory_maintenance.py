"""Generate the local UART maintenance credential offline. Keep the key file private."""
import argparse
import hashlib
import os
from pathlib import Path
import secrets


def verifier(key, salt):
    def array(data):
        return ", ".join(f"0x{byte:02x}" for byte in data)
    digest = hashlib.sha256(salt + key).digest()
    return ("// Public verifier for physical UART maintenance only.\n"
            f"static const unsigned char factory_salt[16] = {{{array(salt)}}};\n"
            f"static const unsigned char factory_digest[32] = {{{array(digest)}}};\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="New private directory outside the source tree")
    args = parser.parse_args()
    folder = args.directory.expanduser().resolve()
    if folder.is_relative_to(Path(__file__).resolve().parents[1]):
        parser.error("Choose a location outside the source tree.")
    folder.mkdir(mode=0o700)
    key = secrets.token_urlsafe(24).encode("ascii")
    with os.fdopen(os.open(folder / "private.txt", os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as out:
        out.write(key + b"\n")
    (folder / "factory_verifier.h").write_text(verifier(key, secrets.token_bytes(16)))
    print("Keep private.txt offline. Only factory_verifier.h belongs in the firmware source.")
