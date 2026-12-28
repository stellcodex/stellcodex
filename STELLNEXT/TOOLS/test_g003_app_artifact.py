"""Offline audit of actual app runner evidence, without starting application code."""
import hashlib
import json
import re
import unittest
from collections import Counter
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
LAB=ROOT/"G003_DR"/"APP"
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()

class ActualApplicationRecoveryArtifact(unittest.TestCase):
    def setUp(self):self.r=json.loads((LAB/"APP_EVIDENCE.json").read_text())

    def test_provenance_and_pinned_sources(self):
        r=self.r
        self.assertEqual((r["goal"],r["status"],r["failure"]),("G-003","PASS",None))
        self.assertEqual(r["source_commit"],"e65cba116e4b425c26b3240a5a27e5ba55df9a6b")
        self.assertEqual(r["run_id"],"52281731317")
        self.assertEqual(r["source_sha256"],sha(LAB/"app_drill.py"))
        self.assertEqual(r["app_commit"],"32cae939e9732daa1a42d438a00c1a10538e282c")
        self.assertEqual(r["infra_commit"],"2fb19fe9790de95010353ed2fb7beb00c6f3f6cc")
        self.assertEqual(r["metrics"]["infra_compose_sha256"],"8801f86a7d8f75a798eb38552aa64455a33a9d25375005b365fbba6485fbaa4c")
        self.assertEqual(r["metrics"]["app_source_files_sha256"],{
            "backend/Dockerfile":"713366c20a5ce61bebf5170668362316337784e3d2de65f797420f511cd6c7a4",
            "backend/Dockerfile.worker":"336de90172d06968e270957cc59f31cc0b05ed3e60c6672800163cd1ffbfc695",
            "backend/requirements.txt":"034fd6a4894563d63eeccf5f15288aff1196d7b9efe5329b5a4f33e938c23b65",
            "backend/app/core/config.py":"dd74804cc514a2520fedc748a9f7de5063d8040dbcb0e9c99251106f10848a86",
            "backend/app/main.py":"6613618465af9a988c1d9c7231ddfce3328d4d2667aa2e5daed1221c27e2a610",
            "backend/app/workers/render_cad.py":"96e05d2243b27d26afe2685efdcd879583791719d0f0718f05178fe6655880e9",
        })
        self.assertTrue(r["images"]["app"]["built_locally"])
        for image in r["images"].values():self.assertRegex(image["id"],r"^sha256:[a-f0-9]{64}$")

    def test_actual_runtime_and_negative_coverage(self):
        r=self.r
        self.assertEqual((r["passed"],r["test_count"],len(r["tests"])),(27,27,27))
        self.assertEqual(Counter(t["criterion"] for t in r["tests"]),{"C01":13,"C02":7,"C03":7})
        names={t["test"] for t in r["tests"]}
        self.assertEqual(len(names),27)
        self.assertTrue(all(t["result"]=="PASS" for t in r["tests"]))
        must={"real_backend_dockerfile_build_image_id","real_registration_created","real_login",
              "real_bad_password_denied","real_member_admin_route_denied","no_google_credentials_fail_closed",
              "actual_cad_queue_worker_executed_job","actual_app_worker_and_data_volumes_lost",
              "actual_pre_loss_session_survives_restore","restored_password_login_same_user","restored_real_redis_rq_result",
              "same_synthetic_session_across_two_actual_backend_instances","restored_invalid_token_denied",
              "fixture_signed_release_and_backup_manifest","tampered_release_manifest_denied",
              "wrong_offline_fixture_key_denied","scoped_test_resources_cleaned"}
        self.assertTrue(must<=names,must-names)

    def test_measured_scope_and_infra_findings(self):
        r=self.r;m=r["metrics"]
        self.assertFalse(r["production_touched"])
        self.assertTrue(0<m["app_fixture_rto_seconds"]<=14400)
        self.assertEqual((m["new_paid_resources"],m["paid_api_calls"],m["budget_usd"]),(0,0,0))
        self.assertEqual(r["cleanup"],{"errors":[],"remaining":{"containers":"","images":"","networks":"","volumes":""}})
        self.assertEqual(len(set(r["infra_findings"])),8)
        self.assertTrue(any("no actual Google SSO" in v for v in r["limitations"]))
        self.assertTrue(any("not CAD conversion" in v for v in r["limitations"]))

    def test_fixture_cannot_close_goal(self):
        goals=[]
        for stage in ("02_DEVAM_EDENLER","03_TAMAMLANANLAR"):
            content=(ROOT/stage/"README.md").read_text()
            match=re.search(r"```stellnext-goals\s*(.*?)\s*```",content,re.S)
            if match:goals.extend(json.loads(match.group(1)))
        g=next(v for v in goals if v["id"]=="G-003")
        for e in g.get("evidence",[]):
            if e["artifact_ref"]=="evidence:G003-APP":
                self.assertEqual(e["artifact_sha256"],sha(LAB/"APP_EVIDENCE.json"))
                self.assertEqual(e["commit"],self.r["source_commit"])
                self.assertEqual(e["result"],"UNKNOWN")
                self.assertEqual(g["status"],"IN_PROGRESS")
                self.assertTrue(g["active"]["blockers"])
