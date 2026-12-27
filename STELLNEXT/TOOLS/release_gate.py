#!/usr/bin/env python3
"""Check the actual PR merge tree, scope, and both baseline/proposed audit code."""
from __future__ import annotations

import argparse
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile

GATE = ".github/workflows/protected-release-gates.yml"
AUDITOR = "STELLNEXT/TOOLS/stellnext.py"
GUARD = "STELLNEXT/TOOLS/release_gate.py"


class GateError(RuntimeError):
    pass


def git(repo: Path, *args: str) -> bytes:
    return subprocess.run(
        ["git", "-C", str(repo), *args],
        check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    ).stdout


def commit(repo: Path, ref: str) -> str:
    return git(repo, "rev-parse", "--verify", "--end-of-options", ref + "^{commit}").decode().strip()


def scope(paths: list[str]) -> bool:
    """Non-governance PRs are unaffected; governance PRs may not mix live code."""
    def permitted(path: str) -> bool:
        return path.startswith("STELLNEXT/") or path == GATE
    if not any(permitted(path) or path == "STELLNEXT" for path in paths):
        return False
    outside = [p for p in paths if not permitted(p)]
    if outside:
        raise GateError("Scope violation: " + ", ".join(repr(p) for p in outside))
    return True


def paths_changed(repo: Path, base: str, head: str) -> list[str]:
    raw = git(repo, "diff", "--name-only", "--no-renames", "-z", base, head, "--")
    return [p.decode("utf-8", errors="surrogateescape") for p in raw.split(b"\0") if p]


def inspect_tree(repo: Path, head: str) -> None:
    # Includes renames as add/delete. Reject symlinks, submodules and odd modes.
    tree = git(repo, "ls-tree", "-r", "-z", head, "--", "STELLNEXT", GATE)
    for item in tree.split(b"\0"):
        if not item:
            continue
        header, path = item.split(b"\t", 1)
        mode, kind, _ = header.split(b" ")
        if mode not in (b"100644", b"100755") or kind != b"blob":
            raise GateError("Unsafe Git object: " + repr(path.decode(errors="replace")))


def clean_tree(repo: Path) -> None:
    # No extra untracked files can enter the audit via globbing.
    result = git(repo, "status", "--porcelain=v1", "-z", "--untracked-files=all",
                 "--", "STELLNEXT", GATE)
    if result:
        raise GateError("Candidate governance tree is not clean")


def audit_file(path: Path, root: Path, base: str, label: str) -> None:
    # Run without importing project application modules. The baseline
    # validator's default ROOT is not used; explicitly point at the PR tree.
    ns = runpy.run_path(str(path))
    rules, goals, checked = ns["audit"](root=root, base_ref=base)
    if not checked:
        raise GateError(f"{label}: STELLNEXT baseline was not verified")
    print(f"{label}: PASS ({len(rules)} rules, {len(goals)} goals)", flush=True)


def release_check(repo: Path, base_ref: str, head_ref: str) -> bool:
    repo = repo.resolve(strict=True)
    base, head = commit(repo, base_ref), commit(repo, head_ref)
    if commit(repo, "HEAD") != head:
        raise GateError("Checked-out HEAD differs from candidate SHA")
    # In pull_request, GITHUB_SHA is GitHub's test merge commit.
    git(repo, "merge-base", "--is-ancestor", base, head)
    changed = paths_changed(repo, base, head)
    if not scope(changed):
        print("STELLNEXT RELEASE GATE: SKIP (unrelated PR)", flush=True)
        return False
    inspect_tree(repo, head)
    clean_tree(repo)
    root = repo / "STELLNEXT"
    # The base validator is read from the trusted base commit, not PR files.
    # Even if a candidate weakens its validator, existing invariants still run.
    trusted = git(repo, "show", f"{base}:{AUDITOR}")
    with tempfile.TemporaryDirectory(prefix="stellnext-base-") as tmp:
        baseline_path = Path(tmp) / "baseline_validator.py"
        baseline_path.write_bytes(trusted)
        audit_file(baseline_path, root, base, "Trusted baseline audit")
    audit_file(repo / AUDITOR, root, base, "Candidate audit")
    print("STELLNEXT RELEASE GATE: PASS", flush=True)
    return True


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, required=True)
    parser.add_argument("--base-ref", required=True)
    parser.add_argument("--head-ref", default="HEAD")
    args = parser.parse_args(argv)
    try:
        release_check(args.repo, args.base_ref, args.head_ref)
    except Exception as exc:
        print(f"STELLNEXT RELEASE GATE: FAIL: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
