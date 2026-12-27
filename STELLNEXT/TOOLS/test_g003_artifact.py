"""Offline gate verifies the immutable synthetic drill evidence, not production readiness."""
import hashlib
import json
import unittest
from collections import Counter
import stellnext as s

LAB=s.ROOT/"G003_DR"
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()

class DisasterRecoveryArtifact(unittest.TestCase):
    def setUp(self):
        self.r=json.loads((LAB/"EVIDENCE.json").read_text())
        self.plan=json.loads((LAB/"infra.json").read_text())

    def test_source_integrity_and_runtime(self):
        r=self.r
        self.assertEqual(r["environment"],"local-clean-room-linux-network-namespace-synthetic-fixtures")
        self.assertEqual(r["status"],"PASS")
        self.assertEqual(set(r["source_sha256"]),{"Makefile","drill.py","infra.json","recovery.py","service.py","requirements.txt"})
        for path,h in r["source_sha256"].items():self.assertEqual(sha(LAB/path),h,path)
        self.assertEqual(r["runtime"]["cryptography"],"50.0.0")
        self.assertEqual(r["runtime"]["session_protocol"],"fixture-hmac-envelope-not-jwt")
        self.assertEqual(r["network"],{"separate_namespace":True,"interfaces":["lo"],"ipv4_routes":0,"external_connect_blocked":True})
        self.assertFalse(r["production_touched"])

    def test_actual_acceptance_and_required_negatives(self):
        r=self.r
        self.assertEqual((r["passed"],r["test_count"],len(r["tests"])),(51,51,51))
        self.assertEqual(Counter(t["criterion"] for t in r["tests"]),{"C01":12,"C02":20,"C03":19})
        self.assertTrue(all(t["result"]=="PASS" for t in r["tests"]))
        names={t["test"] for t in r["tests"]}
        self.assertEqual(len(names),51)
        must={"both_processes_and_disks_lost","restored_same_sso_session_two_roles","durable_queue_replayed_cad_process",
              "queue_replay_idempotency","missing_both_replicas_fail_closed","missing_first_replica_fallback",
              "aead_tamper_even_with_signed_cipher_hash_rejected","wrong_offline_key_rejected",
              "missing_offline_key_rejected","signed_corrupt_db_rejected","signed_object_db_mismatch_rejected",
              "signed_path_traversal_rejected","signed_stale_generation_rejected","signed_stale_db_rpo_rejected",
              "signed_stale_file_rpo_rejected","parallel_restore_fenced","duplicate_generation_activation_fenced",
              "failed_restore_rolls_back","stale_worker_epoch_fenced","duplicate_completion_rejected",
              "reject_nonzero_budget_usd","all_recovery_processes_stopped","temporary_fixture_cleanup"}
        self.assertTrue(must<=names,must-names)

    def test_metrics_and_scope(self):
        m=self.r["metrics"]; p=self.plan
        self.assertEqual(m["rpo_clock"],"synthetic-event-clock")
        self.assertEqual((m["db_rpo_seconds"],m["file_rpo_seconds"]),(300,1200))
        self.assertLessEqual(m["db_rpo_seconds"],p["max_db_rpo_seconds"])
        self.assertLessEqual(m["file_rpo_seconds"],p["max_file_rpo_seconds"])
        self.assertTrue(0<m["main_rto_seconds"]<=p["max_main_rto_seconds"])
        self.assertTrue(0<m["cad_rto_seconds"]<=p["max_cad_rto_seconds"])
        self.assertEqual((m["restored_jobs"],m["replayed_jobs"],m["duplicate_jobs"]),(3,2,0))
        self.assertEqual((m["new_paid_resources"],m["paid_api_calls"],m["budget_usd"]),(0,0,0))
        self.assertEqual(m["replica_recovered_from"],"object-fixture")
        self.assertIn("synthetic event timestamps, not measured live backup cadence or real RPO",self.r["limitations"])

    def test_fixture_alone_cannot_close_goal(self):
        _,goals,_=s.audit()
        g=goals["G-003"]
        for e in g.get("evidence",[]):
            if e["artifact_ref"]=="evidence:G003-FIXTURE":
                self.assertEqual(e["artifact_sha256"],sha(LAB/"EVIDENCE.json"))
                self.assertEqual(e["commit"],"fb316cbb15afa3bd5b760d748f9050be655fd5be")
                self.assertEqual(e["result"],"UNKNOWN")
                self.assertEqual(g["status"],"IN_PROGRESS")
