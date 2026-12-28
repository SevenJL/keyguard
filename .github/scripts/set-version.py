"""Stamp a tagged build in the runner's disposable checkout only."""

import json
import re
import sys
from pathlib import Path


def stamp(tag):
    if not re.fullmatch(r"v(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}", tag):
        raise SystemExit("Expected a stable version tag such as v1.2.3")
    version = tag[1:]
    if any(int(part) > 65535 for part in version.split(".")):
        raise SystemExit("Windows version components must fit in 16 bits")

    # Only change the local package version, leaving dependency pins untouched.
    manifests = []
    for filename in ("Cargo.toml", "Cargo.lock"):
        path = Path(filename)
        text = path.read_text(encoding="utf-8")
        pattern = r'(?m)^(name = "keyguard"\nversion = )"[^"]+"$'
        updated, count = re.subn(pattern, rf'\g<1>"{version}"', text)
        if count != 1:
            raise SystemExit(f"Expected exactly one keyguard version in {path}")
        manifests.append((path, updated))

    config = Path("tauri.conf.json")
    settings = json.loads(config.read_text(encoding="utf-8"))
    settings["version"] = version
    for path, text in manifests:
        path.write_text(text, encoding="utf-8", newline="\n")
    config.write_text(json.dumps(settings, ensure_ascii=False, indent=2) + "\n",
                      encoding="utf-8", newline="\n")


if __name__ == "__main__":
    stamp(sys.argv[1])
