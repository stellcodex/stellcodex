"""Offline guard for independent G-003 recovery overlay (no Docker or cloud calls)."""
import hashlib
import json
import re
import unittest
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
LAB=ROOT/"G003_DR"/"OVERLAY"
SERVICES={"postgres","redis","minio","backend","stellai","orchestra","cad"}
ISSUES={"I"+str(i).zfill(2) for i in range(1,9)}
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()

class RecoveryOverlayArtifact(unittest.TestCase):
    def setUp(self):
        self.c=json.loads((LAB/"compose.json").read_text())
        self.sources=json.loads((LAB/"sources.json").read_text())
        self.r=json.loads((LAB/"OVERLAY_EVIDENCE.json").read_text())

    def test_exact_service_boundaries(self):
        s=self.c["services"]
        self.assertEqual(set(s),SERVICES)
        self.assertEqual(set(self.c["volumes"]),{"pg","redis","objects"})
        self.assertEqual(self.c["networks"],{"data":{"internal":True},"control":{"internal":True}})
        for spec in s.values():
            self.assertFalse(set(spec)&{"ports","container_name","build","privileged","network_mode","pid","devices"})
            self.assertEqual(spec["pull_policy"],"never")
            self.assertRegex(spec["image"],r"^\$\{[A-Z_]+:\?synthetic-fixture-required\}$")
            for v in spec.get("volumes",[]):self.assertIn(v.split(":")[0],self.c["volumes"])
        self.assertEqual(s["orchestra"]["networks"],["control"])
        self.assertEqual(s["cad"]["networks"],["data"])
        self.assertEqual(set(s["backend"]["networks"]),{"data","control"})
        self.assertNotEqual(s["cad"]["image"],s["backend"]["image"])
        self.assertEqual(s["cad"]["command"],["python","-m","app.workers.render_cad"])

    def test_fail_closed_aliases_and_source_pins(self):
        e=self.c["services"]["backend"]["environment"]
        self.assertEqual(e["STELL_AI_BASE_URL"],"http://stellai:7020")
        self.assertEqual(e["ORCHESTRA_BASE_URL"],"http://orchestra:7010")
        self.assertEqual(e["STELLCODEX_S3_ENDPOINT_URL"],"http://minio:9000")
        for k in ("JWT_SECRET","BOOTSTRAP_ADMIN_TOKEN","STELLCODEX_S3_ACCESS_KEY_ID","STELLCODEX_S3_SECRET_ACCESS_KEY"):
            self.assertRegex(e[k],r"^\$\{LAB_[A-Z0-9_]+:\?synthetic-fixture-required\}$")
        self.assertEqual(e["RESEND_API_KEY"],"")
        self.assertEqual(e["GOOGLE_CLIENT_SECRET"],"")
        self.assertEqual(e["AI_MEMORY_DRIVE_ENABLED"],"false")
        self.assertEqual(e["AWS_EC2_METADATA_DISABLED"],"true")
        self.assertEqual(set(self.sources["repositories"]),{"app","infra","stellai","orchestra","minio"})
        for v in self.sources["repositories"].values():self.assertRegex(v["commit"],r"^[0-9a-f]{40}$")

    def test_runtime_evidence_and_image_content_pins(self):
        r=self.r
        self.assertEqual((r["goal"],r["status"],r["failure"]),("G-003","PASS",None))
        self.assertEqual(r["source_sha256"],sha(LAB/"overlay_drill.py"))
        self.assertEqual(r["passed"],r["test_count"])
        self.assertEqual(r["test_count"],len(r["tests"]))
        self.assertEqual(len({t["test"] for t in r["tests"]}),len(r["tests"]))
        self.assertTrue(all(t["result"]=="PASS" for t in r["tests"]))
        self.assertEqual({t["issue"] for t in r["tests"]},ISSUES)
        for p,h in r["metrics"]["fixture_source_sha256"].items():self.assertEqual(sha(LAB/p),h)
        self.assertEqual(set(r["images"]),SERVICES)
        for k,v in r["images"].items():
            self.assertRegex(v["id"],r"^sha256:[0-9a-f]{64}$")
            if k in {"postgres","redis"}:self.assertRegex(v["reference"],r"@sha256:[0-9a-f]{64}$")
            else:self.assertTrue(v["reference"].endswith(":sha256-"+v["id"][7:]))
        self.assertNotEqual(r["images"]["cad"]["id"],r["images"]["backend"]["id"])
        names={t["test"] for t in r["tests"]}
        must={"missing_fixture_jwt_fails_compose_config","image_lock_tamper_denied","runtime_image_references_match_verified_lock",
              "actual_container_ids_match_image_lock","actual_private_networks_and_no_published_ports",
              "actual_STELL_AI_proxy_and_backend_context","actual_STELL_AI_decision_from_fixture_rule_config",
              "actual_ORCHESTRA_proxy_persists_state","cross_tenant_ORCHESTRA_rejected","wrong_S3_key_rejected",
              "actual_DXF_geometry_matches_golden_rectangle","actual_S3_DXF_and_SVG_derivatives_exist",
              "all_original_service_containers_and_three_volumes_removed","all_original_fixture_S3_objects_exact_after_loss",
              "old_fixture_session_survives_full_volume_loss","ORCHESTRA_state_survives_full_volume_loss",
              "CAD_RQ_golden_result_survives_full_volume_loss","STELL_AI_reachable_after_recovery",
              "all_restored_images_match_signed_lock","exact_project_and_local_image_cleanup"}
        self.assertTrue(must<=names,must-names)

    def test_metrics_and_goal_cannot_close_from_fixture(self):
        r=self.r;m=r["metrics"];g=m["golden_dxf_result"]
        self.assertEqual((g["width"],g["height"],g["units"],g["entities"]),(10,6,"millimeters",{"LINE":4}))
        self.assertTrue(0<m["restore_rto_seconds"]<=14400)
        self.assertEqual((m["new_paid_resources"],m["paid_api_calls"],m["budget_usd"]),(0,0,0))
        self.assertFalse(r["production_touched"])
        self.assertEqual(r["cleanup"],{"errors":[],"remaining":{"containers":"","images":"","networks":"","volumes":""}})
        self.assertTrue(any("no physical storage failure domains" in v for v in r["limitations"]))
        goals=[]
        for stage in ("02_DEVAM_EDENLER","03_TAMAMLANANLAR"):
            match=re.search(r"```stellnext-goals\s*(.*?)\s*```",(ROOT/stage/"README.md").read_text(),re.S)
            if match:goals.extend(json.loads(match.group(1)))
        goal=next(v for v in goals if v["id"]=="G-003")
        # Successor evidence is allowed only when it retains and re-hashes this
        # exact immutable overlay artifact, including source commit and count.
        entries=goal["evidence"]
        self.assertEqual({e["criterion_id"] for e in entries},{"C01","C02","C03"})
        refs={e["artifact_ref"] for e in entries}
        self.assertIn(refs,({"evidence:G003-OVERLAY"},{"evidence:G003-RESIDUAL"}))
        if refs=={"evidence:G003-OVERLAY"}:
            expected_sha=sha(LAB/"OVERLAY_EVIDENCE.json")
            expected_commit=r["source_commit"]
        else:
            successor=ROOT/"G003_DR"/"RESIDUAL"/"RESIDUAL_EVIDENCE.json"
            idx=json.loads(successor.read_text())
            prior=[e for e in idx["historical"] if e["path"]=="STELLNEXT/G003_DR/OVERLAY/OVERLAY_EVIDENCE.json"]
            self.assertEqual(len(prior),1)
            self.assertEqual(prior[0]["artifact_sha256"],sha(LAB/"OVERLAY_EVIDENCE.json"))
            self.assertEqual(prior[0]["source_commit"],r["source_commit"])
            self.assertEqual((prior[0]["passed"],prior[0]["test_count"]),(42,42))
            self.assertEqual(idx["full_acceptance"],"UNKNOWN")
            expected_sha=sha(successor)
            expected_commit=idx["source_snapshot_commit"]
        for e in entries:
            self.assertEqual(e["artifact_sha256"],expected_sha)
            self.assertEqual(e["commit"],expected_commit)
            self.assertEqual(e["result"],"UNKNOWN")
        self.assertEqual(goal["status"],"IN_PROGRESS")
        self.assertTrue(goal["active"]["blockers"])
