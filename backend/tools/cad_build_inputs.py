"""CAD build input checks. Values must come from approved release provenance."""
from __future__ import annotations
import argparse
import hashlib
import os
from pathlib import Path
import re
import stat
import sys

BASE = re.compile(r"(?:docker\.io/library/)?python:3\.11-slim-trixie@sha256:([0-9a-f]{64})")
SHA = re.compile(r"[0-9a-f]{64}")

class BuildInputError(ValueError):
    pass

def digest(value, name):
    if not isinstance(value, str) or not SHA.fullmatch(value) or value == "0"*64:
        raise BuildInputError(f"{name}: exact non-placeholder lowercase SHA256 required")
    return value

def validate_inputs(env, *, worker):
    base = env.get("PYTHON_BASE_IMAGE")
    match = BASE.fullmatch(base) if isinstance(base, str) else None
    if not match:
        raise BuildInputError("PYTHON_BASE_IMAGE: exact trixie tag plus approved sha256 digest required")
    digest(match.group(1), "PYTHON_BASE_IMAGE")
    if worker:
        digest(env.get("BLENDER_SHA256"), "BLENDER_SHA256")
        digest(env.get("FREECAD_SHA256"), "FREECAD_SHA256")

def verify_artifact(path, approved_digest, name):
    expected = digest(approved_digest, name)
    path = Path(path)
    try:
        st = path.lstat()
        if not stat.S_ISREG(st.st_mode) or st.st_size <= 0:
            raise BuildInputError(f"{name}: missing or non-regular artifact")
        with path.open("rb") as stream:
            observed = hashlib.file_digest(stream, "sha256").hexdigest()
        if observed != expected:
            raise BuildInputError(f"{name}: artifact SHA256 mismatch")
    except OSError:
        raise BuildInputError(f"{name}: artifact unreadable") from None

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    check = sub.add_parser("validate")
    check.add_argument("image", choices=["backend", "worker"])
    verify = sub.add_parser("artifact")
    verify.add_argument("kind", choices=["BLENDER_SHA256", "FREECAD_SHA256"])
    verify.add_argument("path", type=Path)
    args = parser.parse_args()
    try:
        if args.command == "validate":
            validate_inputs(os.environ, worker=args.image == "worker")
        else:
            verify_artifact(args.path, os.environ.get(args.kind), args.kind)
    except BuildInputError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    print("CAD build input check passed")
    return 0

if __name__ == "__main__":
    sys.exit(main())
