"""Verify redacted local kernel and separately executed public-runner evidence."""
import hashlib
import json
import unittest
import stellnext as s
ROOT=s.ROOT/"G002_IDENTITY"/"RESIDUAL"

def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def read(name):return json.loads((ROOT/name).read_text())

class ResidualArtifact(unittest.TestCase):
    def test_kernel_evidence(self):
        r=read("KERNEL_EVIDENCE.json")
        self.assertEqual(r["environment"],"isolated-local-linux-kernel-allowlist-fixtures")
        self.assertEqual(r["test_count"],13)
        self.assertEqual(r["passed"],len(r["tests"]))
        self.assertTrue(all(x["result"]=="PASS" for x in r["tests"]))
        for path,h in r["source_sha256"].items():self.assertEqual(sha(ROOT/path),h,path)
        self.assertEqual(r["baseline_sha256"],sha(ROOT.parent/"HARDENING"/"HARDENING_EVIDENCE.json"))
        m=r["metrics"]
        self.assertEqual((m["kernel_probes_per_process"],m["probe_processes"],m["https_requests"]),(11,4,4))
        self.assertEqual(m["new_paid_resources"],0)
        self.assertEqual(m["external_api_calls"],0)
    def test_real_cve_report(self):
        r=read("EXTERNAL_EVIDENCE.json")
        baseline=r["baseline_sca"]["result"]
        self.assertEqual(baseline["status"],"FAIL")
        self.assertEqual(baseline["queried"],baseline["verified_published"])
        self.assertEqual(baseline["queried"],26)
        self.assertEqual(baseline["advisory_matches"],sum(len(x["advisories"]) for x in baseline["rows"]))
        self.assertEqual(baseline["advisory_matches"],30)
        lock=json.loads((ROOT.parent/"HARDENING"/"LOCK.json").read_text())
        self.assertEqual({x["name"]:x["version"] for x in baseline["rows"]},lock["packages"])
        candidates=r["candidate_runtime"]["result"]
        self.assertEqual(candidates["scan"]["advisory_matches"],0)
        self.assertEqual(candidates["scan"]["queried"],26)
        self.assertEqual(candidates["regressions"]["baseline"]["passed"],40)
        self.assertEqual(candidates["regressions"]["hardening"]["status"],"FAIL")
        self.assertEqual(candidates["status"],"FAIL")
    def test_real_av_and_scope(self):
        r=read("EXTERNAL_EVIDENCE.json")
        av=r["antivirus"]["result"]
        self.assertEqual(av["status"],"PASS")
        self.assertEqual((av["clean_exit"],av["eicar_exit"]),(0,1))
        self.assertIn("daily.cvd",av["database_sha256"])
        self.assertEqual(r["kernel_report_sha256"],sha(ROOT/"KERNEL_EVIDENCE.json"))
        self.assertEqual(r["baseline_lock_sha256"],sha(ROOT.parent/"HARDENING"/"LOCK.json"))
        self.assertEqual(r["external_probe_sha256"],sha(ROOT/"external_probe.py"))
        self.assertEqual(r["new_paid_resources"],0)
        self.assertFalse(r["production_touched"])
    def test_goal_remains_open_for_failed_evidence(self):
        _,goals,_=s.audit()
        g=goals["G-002"]
        e=next(x for x in g["evidence"] if x["criterion_id"]=="C03")
        if e["artifact_ref"]=="evidence:G002-RESIDUAL":
            self.assertEqual(e["artifact_sha256"],sha(ROOT/"EXTERNAL_EVIDENCE.json"))
            self.assertEqual(e["result"],"FAIL")
            self.assertEqual(g["status"],"IN_PROGRESS")
