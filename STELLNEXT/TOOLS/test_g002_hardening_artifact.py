"""Independent stdlib CI validation of redacted locally executed hardening evidence."""
import hashlib
import json
import unittest
import stellnext as s
HARD=s.ROOT/"G002_IDENTITY"/"HARDENING"

def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def read(name):return json.loads((HARD/name).read_text(encoding="utf-8"))

class HardeningArtifact(unittest.TestCase):
    def test_source_and_artifact_hashes(self):
        r=read("HARDENING_EVIDENCE.json")
        self.assertEqual(r["goal"],"G-002")
        self.assertEqual(r["environment"],"isolated-local-tls-fixtures")
        expected={p.name for p in HARD.iterdir() if p.is_file() and p.suffix in {".py",".md"}}
        self.assertEqual(set(r["source_sha256"]),expected)
        for name,digest in {**r["artifact_sha256"],**r["source_sha256"]}.items():
            self.assertEqual(sha(HARD/name),digest,name)
        self.assertEqual(r["baseline_report_sha256"],sha(HARD.parent/"ACCEPTANCE.json"))
    def test_runtime_metrics(self):
        r=read("HARDENING_EVIDENCE.json")
        self.assertGreaterEqual(r["test_count"],53)
        self.assertEqual(r["test_count"],r["passed"])
        self.assertEqual(r["test_count"],len({t["test"] for t in r["tests"]}))
        self.assertTrue(all(t["result"]=="PASS" for t in r["tests"]))
        self.assertEqual({t["group"] for t in r["tests"]},{"TLS","MFA","LOAD","FILES","KEYS","SCA","BOUNDARY"})
        m=r["metrics"]
        self.assertEqual(m["parallel_http_requests"],200)
        self.assertEqual(m["http_status_counts"],{"200":100,"404":100})
        self.assertEqual(m["foreign_attempts"],m["foreign_denied"])
        for k in ("unauthorized_access","new_paid_resources","external_api_calls","secret_findings"):
            self.assertEqual(m[k],0,k)
    def test_inventory_and_fail_closed_state(self):
        r=read("HARDENING_EVIDENCE.json")
        lock,bom=read("LOCK.json"),read("SBOM.json")
        self.assertEqual(bom["bomFormat"],"CycloneDX")
        self.assertEqual(len(bom["components"]),len(lock["packages"]))
        self.assertEqual(len(lock["packages"]),r["metrics"]["packages_in_inventory"])
        self.assertEqual({x["name"]:x["version"] for x in bom["components"]},lock["packages"])
        for k in ("actual_antivirus","current_cve_advisory_scan","filesystem_and_all_service_os_sandbox"):
            self.assertEqual(r["remaining"][k],"UNKNOWN",k)
        self.assertEqual(r["remaining"]["production_idp_kms"],"OUT_OF_SCOPE")
    def test_goal_evidence_reference(self):
        _,goals,_=s.audit()
        g=goals["G-002"]
        self.assertIn(g["status"],{"IN_PROGRESS","COMPLETED"})
        e=next(e for e in g["evidence"] if e["criterion_id"]=="C03")
        # New independently reviewed evidence may later replace this historical report.
        if e["artifact_ref"]=="evidence:G002-HARDENING":
            self.assertEqual(e["artifact_sha256"],sha(HARD/"HARDENING_EVIDENCE.json"))
            self.assertEqual(e["result"],"UNKNOWN")
            self.assertEqual(g["status"],"IN_PROGRESS")
