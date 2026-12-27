"""Offline negative-path and lifecycle tests; no service or network calls."""
import argparse
import copy
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

import stellnext as s


def md(fence, records):
    return f"# Test\n\n```{fence}\n" + json.dumps(records) + "\n```\n"


def r(rid="CUSTOM-101", scope=None, op="max", value=2000, key="async.sync_max_ms"):
    return {"id": rid, "title": "Rule", "priority": "P1", "modules": scope or ["CAD"],
            "version": "1.0.0", "verification": "Measure actual runtime", "constraints":
            [{"key": key, "op": op, "value": value}], "requirement": "Apply limit"}


def g(gid="G-101", dependencies=None):
    return {"id": gid, "title": "Test", "status": "PLANNED", "priority": "P1",
            "owner": "Owner", "modules": ["CAD"], "dependencies": dependencies or [],
            "outcome": "Measured output", "scope": "Isolated runtime",
            "criteria": [{"id": "C01", "kind": "runtime", "test": "Execute runtime"},
                         {"id": "C02", "kind": "security", "test": "Verify isolation"}]}


def started():
    goal = g()
    goal["status"] = "IN_PROGRESS"
    goal["active"] = {"assignee": "engineer", "approved_by": "owner",
                      "approved_at": "2026-12-27T10:00:00Z", "started_at": "2026-12-27T10:01:00Z",
                      "next_review_at": "2026-12-28T10:00:00Z", "blockers": [], "scope_ref": "issue:101"}
    return goal


def completed():
    goal = started()
    goal["status"] = "COMPLETED"
    goal["evidence"] = [
        {"criterion_id": c["id"], "kind": c["kind"], "result": "PASS",
         "environment": "isolated-staging", "observed_at": "2026-12-27T10:05:00Z",
         "commit": "a" * 40, "artifact_ref": "evidence:" + c["id"], "artifact_sha256": "b" * 64,
         "producer": "runner", "reviewer": "owner", "summary": "Fixture met threshold"}
        for c in goal["criteria"]
    ]
    goal["completion"] = {"approved_by": "owner", "approved_at": "2026-12-27T10:06:00Z",
                          "closed_at": "2026-12-27T10:07:00Z", "release_ref": "pr:101",
                          "notification_event_id": "goal-101-completed"}
    return goal


def goals(planned=None, active=None, done=None):
    return {p: md("stellnext-goals", rows or []) for p, rows in zip(s.GOAL_FILES, (planned, active, done))}


class Rules(unittest.TestCase):
    def check(self, *records):
        return s.scan_rules({"RULES/base.md": md("stellnext-rules", list(records))})

    def test_repository_audit(self):
        rules, records, _ = s.audit()
        self.assertGreaterEqual(len(rules), 17)
        self.assertGreaterEqual(len(records), 14)

    def test_duplicate_id(self):
        with self.assertRaisesRegex(s.AuditError, "Tekrar kural"):
            self.check(r(), r())

    def test_conflicting_bounds_all(self):
        with self.assertRaisesRegex(s.AuditError, "Çakışma"):
            self.check(r(scope=["ALL"]), r("CUSTOM-102", op="min", value=2001))

    def test_conflicting_eq(self):
        with self.assertRaisesRegex(s.AuditError, "Çakışma"):
            self.check(r(op="eq", value=True), r("CUSTOM-102", op="eq", value=False))

    def test_eq_bool_is_not_number(self):
        with self.assertRaisesRegex(s.AuditError, "Çakışma"):
            self.check(r(op="eq", value=True), r("CUSTOM-102", op="eq", value=1))

    def test_compatible_bounds_and_disjoint_scope(self):
        self.check(r(), r("CUSTOM-102", op="min", value=1000),
                   r("CUSTOM-103", scope=["DOC"], op="min", value=5000))

    def test_conflict_in_single_rule(self):
        one = r()
        one["constraints"].append({"key": "async.sync_max_ms", "op": "min", "value": 3000})
        with self.assertRaisesRegex(s.AuditError, "Çakışma"):
            self.check(one)

    def test_bad_scope(self):
        with self.assertRaises(s.AuditError):
            self.check(r(scope=["ALL", "CAD"]))

    def test_duplicate_json_field(self):
        with self.assertRaises(s.AuditError):
            s.strictly_json('{"id":1,"id":2}')

    def test_nonfinite_number(self):
        with self.assertRaises(s.AuditError):
            s.strictly_json('{"value":NaN}')


class Goals(unittest.TestCase):
    def test_valid_completed(self):
        self.assertEqual(s.scan_goals(goals(done=[completed()]))["G-101"]["status"], "COMPLETED")

    def test_missing_runtime(self):
        item = g()
        item["criteria"].pop(0)
        with self.assertRaisesRegex(s.AuditError, "runtime"):
            s.scan_goals(goals(planned=[item]))

    def test_dependency_cycle(self):
        with self.assertRaisesRegex(s.AuditError, "döngüsü"):
            s.scan_goals(goals(planned=[g(dependencies=["G-102"]), g("G-102", ["G-101"])]))

    def test_unknown_dependency(self):
        with self.assertRaisesRegex(s.AuditError, "Bilinmeyen bağımlılık"):
            s.scan_goals(goals(planned=[g(dependencies=["G-999"])]))

    def test_unmet_dependency(self):
        item = started()
        item["dependencies"] = ["G-102"]
        with self.assertRaisesRegex(s.AuditError, "tamamlanmadı"):
            s.scan_goals(goals(planned=[g("G-102")], active=[item]))

    def test_duplicate_goal(self):
        with self.assertRaisesRegex(s.AuditError, "Tekrar hedef"):
            s.scan_goals(goals(planned=[g()], active=[started()]))

    def test_partial_evidence(self):
        item = completed()
        item["evidence"].pop()
        with self.assertRaisesRegex(s.AuditError, "her kriter"):
            s.scan_goals(goals(done=[item]))

    def test_failed_evidence(self):
        item = completed()
        item["evidence"][0]["result"] = "FAIL"
        with self.assertRaisesRegex(s.AuditError, "PASS"):
            s.scan_goals(goals(done=[item]))

    def test_invalid_artifact_hash(self):
        item = completed()
        item["evidence"][0]["artifact_sha256"] = "bad"
        with self.assertRaisesRegex(s.AuditError, "artifact hash"):
            s.scan_goals(goals(done=[item]))

    def test_self_approval(self):
        item = completed()
        item["completion"]["approved_by"] = "runner"
        with self.assertRaisesRegex(s.AuditError, "self-approval"):
            s.scan_goals(goals(done=[item]))

    def test_stale_observation(self):
        item = completed()
        item["evidence"][0]["observed_at"] = "2026-12-25T10:00:00Z"
        with self.assertRaisesRegex(s.AuditError, "başlangıç öncesi"):
            s.scan_goals(goals(done=[item]))

    def test_blocker_prevents_closure(self):
        item = completed()
        item["active"]["blockers"] = ["runtime health unknown"]
        with self.assertRaisesRegex(s.AuditError, "blocker"):
            s.scan_goals(goals(done=[item]))


class IsolatedFiles(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / "STELLNEXT"
        shutil.copytree(s.ROOT, self.root, ignore=shutil.ignore_patterns("__pycache__"))

    def args(self, rid="CUSTOM-999", limit="600"):
        return argparse.Namespace(id=rid, title="CAD timeout", modules="CAD,ORCHESTRA",
                                  priority="P1", verification="Measure", requirement="Stop",
                                  constraint=["job.cad_timeout_sec:max:" + limit])

    def init_git(self):
        self.git("init", "-q")
        self.git("add", "STELLNEXT")
        self.git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "baseline")

    def git(self, *args):
        return subprocess.run(["git", "-C", str(self.root.parent), *args], check=True,
                              capture_output=True, text=True).stdout

    def test_new_rule_and_duplicate(self):
        path = s.new_rule(self.args(), self.root)
        self.assertTrue((self.root / path).is_file())
        before = (self.root / "RULES/CHANGELOG.md").read_bytes()
        with self.assertRaises(s.AuditError):
            s.new_rule(self.args(), self.root)
        self.assertEqual(before, (self.root / "RULES/CHANGELOG.md").read_bytes())
        s.audit(self.root)

    def test_conflict_no_write(self):
        args = self.args()
        args.constraint = ["async.sync_max_ms:min:3000"]
        before = (self.root / "RULES/CHANGELOG.md").read_bytes()
        with self.assertRaisesRegex(s.AuditError, "Çakışma"):
            s.new_rule(args, self.root)
        self.assertFalse((self.root / "RULES/RULE-CUSTOM-999.md").exists())
        self.assertEqual(before, (self.root / "RULES/CHANGELOG.md").read_bytes())

    def test_p0_baseline(self):
        self.init_git()
        f = self.root / s.RULE_FILES[0]
        f.write_text(f.read_text() + "\nEk açıklama.\n")
        with self.assertRaisesRegex(s.AuditError, "P0 baseline"):
            s.audit(self.root, "HEAD")

    def test_version_required(self):
        self.init_git()
        f = self.root / s.RULE_FILES[1]
        f.write_text(f.read_text().replace("Beyaz tema ve sade kullanıcı akışı", "Başka başlık"))
        with self.assertRaisesRegex(s.AuditError, "Version"):
            s.audit(self.root, "HEAD")

    def test_baseline_new_rule(self):
        self.init_git()
        s.new_rule(self.args(), self.root)
        _, _, checked = s.audit(self.root, "HEAD")
        self.assertTrue(checked)

    def test_baseline_no_direct_completion(self):
        self.init_git()
        f = self.root / "03_TAMAMLANANLAR/README.md"
        # Preserve any real completed history; only the synthetic new ID
        # should be rejected, not an accidental deletion of existing goals.
        existing = s.extract(f.read_text(encoding="utf-8"), "stellnext-goals", str(f))
        synthetic = completed()
        used = {g["id"] for rel in s.GOAL_FILES for g in s.extract(
            (self.root / rel).read_text(encoding="utf-8"), "stellnext-goals", rel)}
        candidate_number = max(int(gid.split("-")[1]) for gid in used) + 1
        synthetic["id"] = f"G-{candidate_number:03d}"
        synthetic["completion"]["notification_event_id"] = f"test-{synthetic['id']}-direct"
        f.write_text(md("stellnext-goals", [*existing, synthetic]), encoding="utf-8")
        with self.assertRaisesRegex(s.AuditError, "önce PLANNED"):
            s.audit(self.root, "HEAD")


if __name__ == "__main__":
    unittest.main()
