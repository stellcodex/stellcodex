"""Verify real runner evidence offline without Docker, network or a production secret."""
import hashlib
import json
import re
import unittest
from collections import Counter
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
LAB=ROOT/"G003_DR"/"DOCKER"
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()

class RealDockerRecoveryArtifact(unittest.TestCase):
    def setUp(self):
        self.r=json.loads((LAB/"DOCKER_EVIDENCE.json").read_text())

    def test_source_and_runner_identity(self):
        r=self.r
        self.assertEqual(r["goal"],"G-003")
        self.assertEqual(r["status"],"PASS")
        self.assertIsNone(r["failure"])
        self.assertEqual(r["source_commit"],"a43d9fe61b7af32e37182e2eb10330d4157959e8")
        self.assertEqual(r["run_id"],"52280118649")
        self.assertEqual(r["source_sha256"],sha(LAB/"docker_drill.py"))
        self.assertFalse(r["production_touched"])
        self.assertTrue(r["versions"]["postgres"].startswith("16."))
        self.assertTrue(r["versions"]["redis"].startswith("7.4."))
        self.assertTrue(r["versions"]["docker_server"])
        for image in r["images"].values():
            self.assertRegex(image["id"],r"^sha256:[0-9a-f]{64}$")
            self.assertTrue(image["repo_digests"])
            for digest in image["repo_digests"]:
                self.assertRegex(digest,r"@sha256:[0-9a-f]{64}$")

    def test_runtime_and_negative_coverage(self):
        r=self.r
        self.assertEqual((r["passed"],r["test_count"],len(r["tests"])),(37,37,37))
        self.assertEqual(Counter(t["criterion"] for t in r["tests"]),{"C01":11,"C02":18,"C03":8})
        names={t["test"] for t in r["tests"]}
        self.assertEqual(len(names),37)
        self.assertTrue(all(t["result"]=="PASS" for t in r["tests"]))
        must={"private_internal_docker_network","source_containers_no_published_ports",
              "pg_basebackup_passes_pg_verifybackup","real_target_wal_archived",
              "both_source_containers_and_four_source_volumes_removed","real_named_restore_point_wal_replayed",
              "post_target_commit_excluded","redis_rdb_integrity_check","new_redis_empty_after_volume_loss",
              "durable_outbox_rebuilds_real_redis","stale_epoch_claim_rejected",
              "distributed_db_claim_has_exactly_one_winner","stale_epoch_finish_rejected",
              "concurrent_duplicate_finish_is_idempotent","actual_pg_transaction_rollback_on_failure",
              "wrong_offline_key_refused","cipher_tamper_refused","both_copies_missing_refused",
              "remaining_copy_plain_hashes_match","synthetic_bundle_files_cleaned","scoped_docker_cleanup"}
        self.assertTrue(must<=names,must-names)

    def test_measured_fixture_metrics_and_cleanup(self):
        m=self.r["metrics"]
        self.assertTrue(0<=m["db_rpo_seconds"]<=900)
        self.assertTrue(0<=m["file_rpo_seconds"]<=3600)
        self.assertTrue(0<m["postgres_rto_seconds"]<=m["end_to_end_rto_seconds"]<=14400)
        self.assertTrue(0<m["redis_rdb_rto_seconds"]<=m["end_to_end_rto_seconds"])
        self.assertEqual((m["restored_jobs"],m["replayed_jobs"],m["duplicate_results"]),(3,2,0))
        self.assertEqual((m["new_paid_resources"],m["paid_api_calls"],m["budget_usd"]),(0,0,0))
        self.assertEqual(self.r["cleanup"],{"errors":[],"remaining":{"containers":"","networks":"","volumes":""}})
        self.assertTrue(any("no production SLA" in v for v in self.r["limitations"]))
        self.assertTrue(any("no cloud storage failure domains" in v for v in self.r["limitations"]))

    def test_fixture_cannot_close_goal(self):
        goals=[]
        for stage in ("02_DEVAM_EDENLER","03_TAMAMLANANLAR"):
            content=(ROOT/stage/"README.md").read_text()
            match=re.search(r"```stellnext-goals\s*(.*?)\s*```",content,re.S)
            if match:
                goals.extend(json.loads(match.group(1)))
        g=next(v for v in goals if v["id"]=="G-003")
        for e in g.get("evidence",[]):
            if e["artifact_ref"]=="evidence:G003-DOCKER":
                self.assertEqual(e["artifact_sha256"],sha(LAB/"DOCKER_EVIDENCE.json"))
                self.assertEqual(e["commit"],self.r["source_commit"])
                self.assertEqual(e["result"],"UNKNOWN")
                self.assertEqual(g["status"],"IN_PROGRESS")
                self.assertTrue(g["active"]["blockers"])
