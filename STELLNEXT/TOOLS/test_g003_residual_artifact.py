"""Offline immutable evidence chain audit; no runtime/provider credentials."""
from pathlib import Path
import hashlib,json,re,unittest,math
from collections import Counter

ROOT=Path(__file__).resolve().parents[1]
LAB=ROOT/"G003_DR"/"RESIDUAL"
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def load(p):return json.loads(p.read_text())
class G003ResidualEvidence(unittest.TestCase):
    def setUp(self):
        self.index=load(LAB/"RESIDUAL_EVIDENCE.json")
        self.pg=load(LAB/"PG15_EVIDENCE.json");self.local=load(LAB/"LOCAL_EVIDENCE.json")
    def test_immutable_history_exact_hashes_counts(self):
        history=self.index["historical"]
        names={"STELLNEXT/G003_DR/EVIDENCE.json":51,"STELLNEXT/G003_DR/DOCKER/DOCKER_EVIDENCE.json":37,
               "STELLNEXT/G003_DR/APP/APP_EVIDENCE.json":27,"STELLNEXT/G003_DR/OVERLAY/OVERLAY_EVIDENCE.json":42}
        self.assertEqual({h["path"]:h["passed"] for h in history},names);self.assertEqual(len(history),4)
        for h in history:
            p=ROOT.parent/h["path"];r=load(p)
            self.assertEqual(h["artifact_sha256"],sha(p))
            self.assertEqual((r["status"],r["passed"],r["test_count"]),("PASS",h["passed"],h["test_count"]))
            self.assertEqual(h["source_commit"],r.get("source_commit"))
    def test_source_hashes_runs_and_nondouble_count(self):
        i=self.index;self.assertRegex(i["source_snapshot_commit"],r"^[a-f0-9]{40}$")
        self.assertEqual(set(i["source_snapshot_files"]),{"pg15_drill.py","local_drill.py","Makefile","pg15.workflow.example"})
        for f,h in i["source_snapshot_files"].items():self.assertEqual(sha(LAB/f),h)
        self.assertEqual(i["runs"][0]["source_commit"],self.pg["source_commit"])
        self.assertEqual(i["runs"][0]["run_id"],self.pg["run_id"])
        self.assertEqual([e["counted"] for e in i["runs"]],[True,True,False])
        self.assertEqual([e["passed"] for e in i["runs"]],[40,45,45])
        counts=Counter()
        for e in i["runs"]:
            p=ROOT.parent/e["path"];r=load(p)
            self.assertEqual(e["artifact_sha256"],sha(p))
            self.assertEqual(e["source_sha256"],sha(LAB/e["source_file"]))
            self.assertEqual(r["source_sha256"],e["source_sha256"])
            self.assertEqual((r["goal"],r["status"],r["failure"]),("G-003","PASS",None))
            self.assertEqual((r["passed"],r["test_count"],len(r["tests"])),(e["passed"],e["test_count"],e["test_count"]))
            self.assertEqual(len({t["test"] for t in r["tests"]}),r["test_count"])
            self.assertTrue(all(t["result"]=="PASS" for t in r["tests"]))
            self.assertFalse(r["production_touched"])
            self.assertEqual(tuple(r["metrics"][k] for k in ("new_paid_resources","paid_api_calls","budget_usd")),(0,0,0))
            if e["counted"]:counts.update(t["criterion"] for t in r["tests"])
        self.assertEqual(counts,{"C01":18,"C02":40,"C03":27})
        self.assertEqual(i["counts"],{"previous_passed":157,"new_passed":85,"counted_total_passed":242,"counted_total":242})
        self.assertEqual({c:x["new_passed"] for c,x in i["criteria"].items()},dict(counts))
    def test_pg15_actual_pitr_and_contention_receipts(self):
        r=self.pg;m=r["metrics"]
        self.assertTrue(r["versions"]["postgres"].startswith("15."))
        self.assertEqual(r["helper_sha256"],sha(ROOT/"G003_DR"/"DOCKER"/"docker_drill.py"))
        self.assertEqual(r["images"]["postgres"]["reference"],"postgres@sha256:d779f60c7ab018259d986f11f14f5ab741e76f94d2d8781019d1b946bb4bd4f7")
        need={"pg15_basebackup_native_verify","pg15_exact_target_wal_archived","source_container_three_volumes_removed","pg15_named_target_recovered_exactly",
        "pg15_post_target_row_absent","wal_archive_interval_configured","contended_stale_completion_rejected_after_fence","two_sessions_only_one_claim_winner",
        "two_sessions_only_one_durable_receipt","failed_activation_transaction_keeps_active_release","explicit_verified_rollback_new_generation","scoped_docker_cleanup"}
        self.assertTrue(need<={t["test"] for t in r["tests"]})
        self.assertEqual((m["completed_jobs"],m["duplicate_receipts"]),(3,0))
        self.assertTrue(0<=m["fixture_db_rpo_seconds"]<=900 and 0<=m["fixture_file_rpo_seconds"]<=3600 and 0<m["fixture_total_rto_seconds"]<=14400)
        self.assertEqual(r["cleanup"],{"errors":[],"remaining":{"containers":"","networks":"","volumes":""}})
        self.assertTrue(any("not actual multi-host" in x for x in r["limitations"]))
    def test_real_step_synthetic_identity_trust_and_restore(self):
        r=self.local;m=r["metrics"];g=m["golden_step"]
        self.assertTrue(r["versions"]["occt"].startswith("7."))
        self.assertEqual((g["solid_count"],g["valid"],g["bounds_mm"]),(1,True,[10.0,6.0,4.0]))
        self.assertAlmostEqual(g["volume_mm3"],240-4*math.pi,places=6)
        self.assertRegex(g["step_sha256"],r"^[a-f0-9]{64}$")
        must={"different_linux_network_namespace","new_namespace_has_no_ipv4_routes","separate_idp_process_and_public_jwks","invalid_pkce_rejected",
        "old_signing_key_rejected_after_rotation","recovered_main_same_subject_and_tenant_after_reauth","recovered_cad_exact_step_and_golden_solid",
        "two_distinct_fixture_storage_adapters_verify","both_storage_copies_missing_fail_closed","signed_root_release_manifest_chain_verifies",
        "untrusted_root_rejected","rollback_advances_not_reuses_generation","ephemeral_fixture_root_and_offline_key_removed","fixture_idp_process_stopped"}
        self.assertTrue(must<={t["test"] for t in r["tests"]})
        self.assertTrue(any("not actual Google OAuth" in x for x in r["limitations"]))
        self.assertTrue(any("one physical host" in x for x in r["limitations"]))
        self.assertTrue(0<m["fixture_main_cad_rto_seconds"]<=14400)
    def test_scope_and_goal_remain_open(self):
        i=self.index
        self.assertEqual((i["status"],i["full_acceptance"]),("PARTIAL_PASS","UNKNOWN"))
        self.assertEqual({v["full_result"] for v in i["criteria"].values()},{"UNKNOWN"})
        self.assertEqual(len(i["remaining"]),3)
        wf=i["workflow_cleanup"];self.assertTrue(wf["absent_on_probe_branch"] and wf["absent_on_main"])
        self.assertFalse((ROOT.parent/wf["path"]).exists())
        self.assertRegex(wf["removed_commit"],r"^[a-f0-9]{40}$")
        d=[]
        for stage in ("02_DEVAM_EDENLER","03_TAMAMLANANLAR"):
            x=re.search(r"```stellnext-goals\s*(.*?)\s*```",(ROOT/stage/"README.md").read_text(),re.S)
            if x:d.extend(json.loads(x.group(1)))
        g=next(x for x in d if x["id"]=="G-003")
        self.assertEqual(g["status"],"IN_PROGRESS")
        self.assertTrue(g["active"]["blockers"])
        self.assertEqual({e["criterion_id"] for e in g["evidence"]},{"C01","C02","C03"})
        for e in g["evidence"]:
            self.assertEqual((e["result"],e["artifact_ref"],e["artifact_sha256"],e["commit"]),("UNKNOWN","evidence:G003-RESIDUAL",sha(LAB/"RESIDUAL_EVIDENCE.json"),i["source_snapshot_commit"]))
