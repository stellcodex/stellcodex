"""Require the real disposable-runner candidate evidence without redoing external I/O."""
import hashlib
import json
import unittest

import stellnext as s

LAB = s.ROOT / "G002_IDENTITY"
ROOT = LAB / "CANDIDATE"


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read(path):
    return json.loads(path.read_text())


class CandidateArtifact(unittest.TestCase):
    def setUp(self):
        self.bundle = read(ROOT / "CANDIDATE_EVIDENCE.json")
        self.report = self.bundle["result"]

    def test_provenance_and_immutable_sources(self):
        p = self.bundle["provenance"]
        self.assertEqual((p["workflow_run_id"], p["job_id"]), (52133428973, 161205395991))
        self.assertEqual(p["source_commit"], "59bfcf2416deae2cd1c181d1983d1ab80f8a62c8")
        self.assertEqual(p["cleanup_commit"], "ec7c906d3df142c361882a442256f66e285c4476")
        self.assertTrue(p["workflow_never_merged"])
        for path, digest in self.bundle["historical_evidence_sha256"].items():
            self.assertEqual(sha(LAB / path), digest, path)
        self.assertEqual(len(self.bundle["historical_evidence_sha256"]), 4)
        h = self.report["source_sha256"]
        self.assertEqual(h["candidate_runner"], sha(ROOT / "run_candidate.py"))
        self.assertEqual(h["immutable_hardening"], sha(LAB / "HARDENING" / "run_hardening.py"))
        self.assertEqual(h["patched_hardening"], "2bd97dc3b36fb4ad1f294e2b4e647a0f1a5697c2b8ba0db8178b64454c1ada63")
        self.assertFalse(self.report["production_touched"])
        self.assertEqual(self.report["new_paid_resources"], 0)
        self.assertTrue(self.report["installed_candidates"])
        self.assertEqual(self.report["environment"], "approved-disposable-candidate-runner")

    def test_original_failure_and_unchanged_acceptance(self):
        r = self.report
        self.assertEqual(r["status"], "PASS")
        self.assertEqual(r["legacy_pdf_api_probe"]["legacy"]["error_class"], "pypdf.errors.DeprecationError")
        self.assertEqual(r["legacy_pdf_api_probe"]["modern"]["status"], "PASS")
        old = r["legacy_hardening"]
        self.assertEqual(old["status"], "FAIL")
        self.assertEqual(old["error"]["error_class"], "pypdf.errors.DeprecationError")
        self.assertEqual(len(old["progress"]["tests"]), 22)
        self.assertEqual(old["progress"]["last_test"], "recovery_rate_limit")
        self.assertTrue(all(t["result"] == "PASS" for t in old["progress"]["tests"]))
        specs = (
            ("baseline", 40, "ACCEPTANCE.json", "criterion"),
            ("hardening", 53, "HARDENING/HARDENING_EVIDENCE.json", "group"),
            ("kernel", 13, "RESIDUAL/KERNEL_EVIDENCE.json", None),
        )
        for name, count, historic, group in specs:
            with self.subTest(name=name):
                result = r[name]
                self.assertEqual(result["status"], "PASS")
                self.assertTrue(result["same_test_manifest"])
                self.assertEqual((result["passed"], result["test_count"], len(result["tests"])), (count,) * 3)
                self.assertTrue(all(t["result"] == "PASS" for t in result["tests"]))
                def manifest(tests):
                    return [(t["test"], t.get(group)) for t in tests]
                self.assertEqual(manifest(result["tests"]), manifest(read(LAB / historic)["tests"]))
        hardening = r["hardening"]
        pdf = {t["test"]: t["result"] for t in hardening["tests"]}
        for name in ("real_pdf_parser", "active_pdf_rejected", "corrupt_pdf_rejected"):
            self.assertEqual(pdf[name], "PASS")
        m = hardening["metrics"]
        self.assertEqual((m["parallel_http_requests"], m["foreign_attempts"], m["foreign_denied"], m["unauthorized_access"]), (200, 100, 100, 0))
        self.assertEqual(m["secret_findings"], 0)

    def test_exact_installed_graph_and_dated_sca(self):
        r = self.report
        lock = read(ROOT / "LOCK.json")
        self.assertEqual(lock, r["lock"])
        self.assertEqual(sha(ROOT / "LOCK.json"), r["artifacts"]["lock"])
        self.assertEqual(lock["packages"]["pyjwt"], "2.15.1")
        self.assertEqual(lock["packages"]["pypdf"], "7.4.2")
        self.assertEqual(set(lock["packages"]), set(lock["graph"]))
        self.assertEqual(len(lock["packages"]), 26)
        scan = r["scan"]
        self.assertEqual(scan["status"], "PASS")
        self.assertEqual((scan["queried"], scan["verified_published"], scan["advisory_matches"]), (26, 26, 0))
        self.assertEqual({x["name"]: x["version"] for x in scan["rows"]}, lock["packages"])
        self.assertTrue(all(x["pypi_version_verified"] and not x["advisories"] for x in scan["rows"]))

    def test_pending_owner_acceptance_does_not_close_goal(self):
        _, goals, _ = s.audit()
        g = goals["G-002"]
        e = next(x for x in g["evidence"] if x["criterion_id"] == "C03")
        if e["artifact_ref"] == "evidence:G002-CANDIDATE":
            self.assertEqual(e["artifact_sha256"], sha(ROOT / "CANDIDATE_EVIDENCE.json"))
            self.assertEqual(e["commit"], self.bundle["provenance"]["source_commit"])
            if e["result"] != "PASS":
                self.assertEqual(e["result"], "UNKNOWN")
                self.assertEqual(g["status"], "IN_PROGRESS")
