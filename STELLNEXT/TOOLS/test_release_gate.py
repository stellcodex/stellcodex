"""Real Git snapshot/CLI tests in temporary repositories; never touch live files."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

import release_gate as gate

SOURCE = Path(__file__).resolve().parents[1]
CLI = SOURCE / "TOOLS/release_gate.py"


class Scope(unittest.TestCase):
    def test_unrelated_pr_skips(self):
        self.assertFalse(gate.scope(["frontend/src/demo.ts", "backend/demo.py"]))

    def test_only_stellnext(self):
        self.assertTrue(gate.scope(["STELLNEXT/README.md"]))

    def test_gate_bootstrap_allowlisted(self):
        self.assertTrue(gate.scope([gate.GATE, "STELLNEXT/TOOLS/release_gate.py"]))

    def test_mixed_app_scope_rejected(self):
        for path in ["frontend/src/app/page.tsx", "backend/app/main.py",
                     "ops/deploy.sh", ".github/workflows/other.yml", "SYSTEM_STATE.json"]:
            with self.subTest(path=path), self.assertRaisesRegex(gate.GateError, "Scope violation"):
                gate.scope(["STELLNEXT/README.md", path])


class IsolatedGit(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.repo = Path(temp.name)
        shutil.copytree(SOURCE, self.repo / "STELLNEXT",
                        ignore=shutil.ignore_patterns("__pycache__"))
        self.write("frontend/fixture.txt", "original\n")
        self.write(gate.GATE, "name: isolated-fixture\n")
        self.git("init", "-q")
        self.git("config", "user.name", "Isolated test")
        self.git("config", "user.email", "test@example.invalid")
        self.base = self.snapshot("base")

    def git(self, *args):
        return subprocess.run(["git", "-C", str(self.repo), *args], check=True,
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True).stdout.strip()

    def write(self, relative, contents):
        dest = self.repo / relative
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(contents, encoding="utf-8")

    def append(self, relative, contents):
        dest = self.repo / relative
        dest.write_text(dest.read_text(encoding="utf-8") + contents, encoding="utf-8")

    def snapshot(self, message):
        self.git("add", "-A")
        self.git("commit", "-qm", message)
        return self.git("rev-parse", "HEAD")

    def check(self, head):
        return subprocess.run([sys.executable, "-B", str(CLI), "--repo", str(self.repo),
                               "--base-ref", self.base, "--head-ref", head],
                              capture_output=True, text=True)

    def assert_failed(self, head, message):
        result = self.check(head)
        self.assertNotEqual(result.returncode, 0, result.stdout)
        self.assertIn(message, result.stderr)
        self.assertNotIn("STELLNEXT RELEASE GATE: PASS", result.stdout)

    def test_valid_governance_pr_real_git(self):
        self.append("STELLNEXT/README.md", "\nIsolated valid change.\n")
        result = self.check(self.snapshot("valid"))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Trusted baseline audit: PASS", result.stdout)
        self.assertIn("Candidate audit: PASS", result.stdout)

    def test_baseline_guard_rejects_conflicting_new_rule(self):
        # This deliberate conflict with CORE-006 must return nonzero just as
        # the required CI step would; no PR or production state is mutated.
        self.write("STELLNEXT/RULES/RULE-CUSTOM-999.md", """# Conflict in temporary fixture
```stellnext-rules
[{"id":"CUSTOM-999","title":"Conflict fixture","priority":"P1","modules":["CAD"],"version":"1.0.0","verification":"Run fixture","constraints":[{"key":"async.sync_max_ms","op":"min","value":3000}],"requirement":"Require sync over 3 seconds."}]
```
""")
        self.assert_failed(self.snapshot("negative conflict"), "Çakışma")

    def test_base_audit_rejects_p0_even_when_candidate_auditor_weakened(self):
        self.append("STELLNEXT/RULES/01_CORE_RULES.md", "\nUnauthorized P0 document edit.\n")
        self.write(gate.AUDITOR, "def audit(root, base_ref):\n    return {}, {}, True\n")
        self.assert_failed(self.snapshot("negative bypass"), "P0 baseline")

    def test_scope_violation_real_git(self):
        self.append("STELLNEXT/README.md", "\nIsolated valid edit.\n")
        self.write("frontend/fixture.txt", "not allowed in governance scope\n")
        self.assert_failed(self.snapshot("negative mixed scope"), "Scope violation")

    def test_unrelated_pr_real_git(self):
        self.write("frontend/fixture.txt", "unrelated update\n")
        result = self.check(self.snapshot("unrelated"))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("SKIP (unrelated PR)", result.stdout)

    def test_gate_change_alone_still_audited(self):
        self.append(gate.GATE, "# isolated change\n")
        result = self.check(self.snapshot("workflow"))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Trusted baseline audit: PASS", result.stdout)

    def test_symlink_rejected(self):
        (self.repo / "STELLNEXT/extra.md").symlink_to("../frontend/fixture.txt")
        self.assert_failed(self.snapshot("negative symlink"), "Unsafe Git object")

    def test_missing_validator_rejected(self):
        (self.repo / gate.AUDITOR).unlink()
        self.assert_failed(self.snapshot("negative deletion"), "Eksik")

    def test_wrong_candidate_sha_rejected(self):
        self.append("STELLNEXT/README.md", "\nNew candidate.\n")
        self.snapshot("different head")
        self.assert_failed(self.base, "Checked-out HEAD differs")

    def test_rename_outside_allowed_scope_rejected(self):
        (self.repo / "STELLNEXT/README.md").rename(self.repo / "frontend/renamed.md")
        self.assert_failed(self.snapshot("negative rename"), "Scope violation")

    def test_dirty_governance_tree_rejected(self):
        self.append("STELLNEXT/README.md", "\nCommitted edit.\n")
        head = self.snapshot("clean candidate")
        self.write("STELLNEXT/RULES/RULE-CUSTOM-777.md", "untracked injection")
        self.assert_failed(head, "not clean")


if __name__ == "__main__":
    unittest.main()
