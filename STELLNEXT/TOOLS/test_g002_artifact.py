"""CI metadata integrity for the separately executed G-002 loopback lab.

No dependencies are imported from the lab, no services started and no network.
The report is not a substitute for running the acceptance harness.
"""
import hashlib
import json
from pathlib import Path
import unittest

import stellnext as s

LAB = s.ROOT / "G002_IDENTITY"


class G002Artifact(unittest.TestCase):
    def test_report_source_integrity(self):
        report = json.loads((LAB / "ACCEPTANCE.json").read_text(encoding="utf-8"))
        self.assertEqual(report["goal"], "G-002")
        self.assertEqual(report["environment"], "isolated-staging-local-loopback")
        self.assertEqual(set(report["source_sha256"]), {"lab.py", "run_acceptance.py", "requirements.txt", "README.md"})
        for name, expected in report["source_sha256"].items():
            self.assertEqual(hashlib.sha256((LAB / name).read_bytes()).hexdigest(), expected, name)

    def test_report_acceptance_metrics(self):
        report = json.loads((LAB / "ACCEPTANCE.json").read_text(encoding="utf-8"))
        self.assertEqual(report["test_count"], len(report["tests"]))
        self.assertGreaterEqual(report["test_count"], 40)
        self.assertEqual(report["test_count"], report["passed"])
        self.assertEqual(len({r["test"] for r in report["tests"]}), report["test_count"])
        self.assertTrue(all(r["result"] == "PASS" for r in report["tests"]))
        self.assertEqual({r["criterion"] for r in report["tests"]}, {"C01", "C02", "C03"})
        m = report["metrics"]
        self.assertEqual(m["cross_tenant_attempts"], 100)
        self.assertEqual(m["cross_tenant_denied"], 100)
        self.assertEqual(m["unauthorized_access"], 0)
        self.assertEqual(sum(m["cross_tenant_status_counts"].values()), 100)
        self.assertTrue(set(m["cross_tenant_status_counts"]) <= {"403","404"})
        for k in ("compute_resources_created", "external_paid_api_calls", "cloud_changes", "budget_currency_usd"):
            self.assertEqual(m[k], 0, k)
        self.assertGreater(m["loopback_connect_calls"], 0)
        self.assertGreaterEqual(m["blocked_non_loopback_attempts"], 1)

    def test_report_link_to_goal(self):
        # Initial source commit may precede recorded evidence; the final PR
        # populates it with the exact source commit and SHA-256.
        _, goals, _ = s.audit()
        goal = goals["G-002"]
        self.assertIn(goal["status"], {"IN_PROGRESS", "COMPLETED"})
        for e in goal.get("evidence", []):
            if e["artifact_ref"] == "evidence:G002-ACCEPTANCE":
                self.assertEqual(e["artifact_sha256"], hashlib.sha256((LAB / "ACCEPTANCE.json").read_bytes()).hexdigest())


if __name__ == "__main__":
    unittest.main()
