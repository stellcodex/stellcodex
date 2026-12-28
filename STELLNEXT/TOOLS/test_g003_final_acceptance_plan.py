"""Offline plan guard: planned checks are not runtime evidence or authorization."""
from pathlib import Path
import hashlib
import json
import re
import unittest

ROOT = Path(__file__).resolve().parents[1]
PLAN = ROOT / "G003_DR" / "FINAL_ACCEPTANCE"
def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

class G003FinalAcceptancePlan(unittest.TestCase):
    def setUp(self):
        self.p = json.loads((PLAN / "TEST_PLAN.json").read_text())
        self.tests = {t["id"]: t for t in self.p["tests"]}
    def test_plan_only_not_evidence_or_execution_permission(self):
        p = self.p
        self.assertEqual((p["plan_id"],p["goal"],p["plan_state"],p["goal_status_at_plan"]),
                         ("G003-FAP-v1.0","G-003","PLANNED","IN_PROGRESS"))
        self.assertFalse(p["execution_authorized"])
        self.assertFalse(p["plan_is_runtime_evidence"])
        self.assertEqual(p["new_runtime_tests_executed"],0)
        self.assertEqual(p["acceptance_at_plan"],{"C01":"UNKNOWN","C02":"UNKNOWN","C03":"UNKNOWN"})
        self.assertEqual({t["status"] for t in self.tests.values()},{"PLANNED"})
        self.assertTrue(all("result" not in t and "observed" not in t for t in self.tests.values()))
    def test_prior_evidence_is_immutable(self):
        b=self.p["baseline"]
        self.assertRegex(b["app_commit"],r"^[a-f0-9]{40}$")
        path=ROOT.parent/b["residual_artifact"]
        self.assertEqual(b["artifact_sha256"],sha(path))
        i=json.loads(path.read_text())
        self.assertEqual((b["counted_passed"],b["counted_total"]),(242,242))
        self.assertEqual(i["counts"]["counted_total_passed"],242)
        self.assertEqual(i["full_acceptance"],"UNKNOWN")
    def test_absolute_scope_and_zero_cost(self):
        s=self.p["scope"]
        self.assertEqual(s["allowed_repository_writes_prefix"],"STELLNEXT/")
        for k in ("read_only_app_infra_sources","synthetic_only","requires_separate_execution_approval"):
            self.assertTrue(s[k])
        for k in ("production_app_touched","v10_modified","production_jwt_or_vault_access",
                  "real_backup_access","aws_server_access","new_active_workflow_allowed_by_plan",
                  "external_account_or_storage_creation_allowed_by_plan"):
            self.assertFalse(s[k])
        h=self.p["hard_limits"]
        self.assertEqual(tuple(h[k] for k in ("new_paid_resources","paid_api_calls","budget_usd")),(0,0,0))
        self.assertTrue(self.p["proposed_limits"]["limits_are_conditional_on_free_eligibility_and_owner_approval"])
        self.assertEqual(set(self.p["approval_packages"]),{"A","B","C"})
    def test_original_thresholds_and_cadence(self):
        h=self.p["hard_limits"]
        self.assertEqual(tuple(h[k] for k in ("main_rto_seconds_max","cad_rto_seconds_max",
                                              "db_rpo_seconds_max","file_rpo_seconds_max")),
                         (14400,28800,900,3600))
        self.assertEqual(h["cadence_duration_seconds"],86400)
        self.assertEqual(h["cadence_duration_seconds"]//h["db_probe_interval_seconds"],h["db_probe_intervals"])
        self.assertEqual(h["cadence_duration_seconds"]//h["file_probe_interval_seconds"],h["file_probe_intervals"])
        self.assertEqual(h["loss_scenarios"],3)
        for k in ("duplicate_receipts_max","duplicate_effects_max","stale_accept_max",
                  "authority_unavailable_writes_max","authority_unavailable_effects_max"):
            self.assertEqual(h[k],0)
    def test_matrix_has_all_steps_and_acyclic_prerequisites(self):
        expected={"FAP-P0"}|{f"FAP-{i:02}" for i in range(1,16)}
        self.assertEqual(set(self.tests),expected)
        self.assertEqual(len(self.p["tests"]),len(expected))
        for t in self.tests.values():
            self.assertTrue(set(t["criteria"]) <= {"C01","C02","C03"} and t["criteria"])
            self.assertTrue(set(t["depends_on"])<=expected)
            self.assertTrue(t["approval_scope"] and t["expected"] and t["evidence_required"] and t["blocked_if"])
        seen=set()
        pending=set(expected)
        while pending:
            ready={t for t in pending if set(self.tests[t]["depends_on"])<=seen}
            self.assertTrue(ready,"cyclic prerequisites")
            seen|=ready
            pending-=ready
        self.assertEqual(seen,expected)
        self.assertEqual(set(self.tests["FAP-15"]["depends_on"]),expected-{"FAP-P0","FAP-15"})
    def test_independence_and_readme_links(self):
        for k in ("FAP-06","FAP-07","FAP-09","FAP-10","FAP-12","FAP-13"):
            self.assertEqual(self.tests[k]["tier"],"L2")
        self.assertEqual(self.tests["FAP-15"]["tier"],"L3")
        self.assertIn("no physical independence claim",self.p["environment_tiers"]["L1"])
        main=(PLAN/"README.md").read_text()
        self.assertTrue(all(k in main for k in self.tests))
        self.assertIn("henüz icra edilmedi",main)
        self.assertIn("FINAL_ACCEPTANCE/README.md",(ROOT/"G003_DR"/"README.md").read_text())
        self.assertIn("../G003_DR/FINAL_ACCEPTANCE/README.md",(ROOT/"02_DEVAM_EDENLER"/"README.md").read_text())
