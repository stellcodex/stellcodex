"""Isolated regression tests; PostgreSQL integration is a separate release gate."""
import ast
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import sys
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
def load(name, file):
    spec = importlib.util.spec_from_file_location(name, file)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod

repair = load("repair", ROOT / "scripts/repair_rule_configs.py")
config = load("app.core.hybrid_v1_config", ROOT / "app/core/hybrid_v1_config.py")

def loader():
    orm = ModuleType("sqlalchemy.orm")
    orm.Session = object
    models = ModuleType("app.models.rule_config")
    models.RuleConfig = SimpleNamespace(enabled=SimpleNamespace(is_=lambda v: v))
    with patch.dict(sys.modules, {"sqlalchemy.orm": orm, "app.models.rule_config": models}):
        return load("candidate_loader", ROOT / "app/services/rule_configs.py")

rules = loader()

# Synthetic test data only. Never a production seed.
fixture = dict(materials=["TEST"], draft_min_deg=2, wall_mm_min=2,
               wall_mm_max=5, runner_mode_default="cold", hot_runner="needs_approval",
               version="TEST-v99")
def encoded(data=fixture):
    raw = json.dumps(data).encode()
    return raw, sha256(raw).hexdigest()

class FakeDB:
    def __init__(self, rows=(), fail=False):
        self.rows, self.fail, self.rolled_back = rows, fail, False
    def query(self, *x): return self
    def filter(self, *x): return self
    def all(self):
        if self.fail: raise RuntimeError("postgresql://private-secret")
        return self.rows
    def rollback(self): self.rolled_back = True

def rule(payload):
    return SimpleNamespace(key="hybrid_v1", value_json=payload,
                           scope="global", scope_id=None,
                           version=payload.get("version", "v0.0"))

class TestRuleRepair(unittest.TestCase):
    def test_valid_document(self):
        self.assertEqual(repair.validate_document(*encoded()), fixture)
    def test_wrong_hash(self):
        with self.assertRaises(repair.RepairError):
            repair.validate_document(encoded()[0], "0"*64)
    def test_invalid_thresholds(self):
        for payload in [dict(fixture, wall_mm_min=10),dict(fixture, draft_min_deg=True),
                        dict(fixture, draft_min_deg=float("nan")),dict(fixture, version="v0.0"),
                        dict(fixture, version=""),dict(fixture, materials=[])]:
            with self.subTest(payload=payload), self.assertRaises(repair.RepairError):
                repair.validate_document(*encoded(payload))
    def test_missing_field(self):
        payload = dict(fixture); del payload["materials"]
        with self.assertRaises(repair.RepairError):
            repair.validate_document(*encoded(payload))
    def test_duplicate_json(self):
        raw=b'{"version":"v1","version":"v2"}'
        with self.assertRaisesRegex(repair.RepairError,"Duplicate"):
            repair.validate_document(raw,sha256(raw).hexdigest())
    def test_wrong_database_guard(self):
        url="postgresql://user:secret@test.example/db"
        repair.checked_target(url,"test.example","db")
        for host, db in [("wrong.example","db"),("test.example","other")]:
            with self.assertRaises(repair.RepairError):
                repair.checked_target(url,host,db)
    def test_uri_target_overrides_rejected(self):
        base = "postgresql://user:secret@test.example/db"
        repair.checked_target(base + "?sslmode=require&channel_binding=require", "test.example", "db")
        for query in ("host=other.example", "hostaddr=127.0.0.1", "dbname=other",
                      "service=other", "%68ost=other.example", "sslmode=require&sslmode=disable"):
            with self.subTest(query=query), self.assertRaises(repair.RepairError):
                repair.checked_target(base + "?" + query, "test.example", "db")
    def test_effective_target_mismatch_aborts_before_sql(self):
        from unittest.mock import Mock
        for effective in ({"host":"other.example","dbname":"db"},
                          {"host":"test.example","dbname":"other"},
                          {"host":"test.example","dbname":"db","hostaddr":"127.0.0.1"}):
            driver = ModuleType("psycopg2")
            conn = Mock()
            conn.get_dsn_parameters.return_value = effective
            driver.connect = Mock(return_value=conn)
            with self.subTest(effective=effective), patch.dict(sys.modules, {"psycopg2":driver}), patch.dict("os.environ", {"DATABASE_URL":"postgresql://u:p@test.example/db"}), patch.object(sys, "argv", ["repair", "migrate", "--expected-host", "test.example", "--expected-db", "db", "--apply"]):
                self.assertEqual(repair.main(), 1)
                conn.cursor.assert_not_called()
                conn.commit.assert_not_called()
                conn.close.assert_called_once()
    def test_unavailable_distinct_from_empty(self):
        db=FakeDB(fail=True)
        with self.assertRaisesRegex(rules.RuleConfigMissingError,"database query failed") as cm:
            rules.load_hybrid_v1_config(db)
        self.assertTrue(db.rolled_back)
        self.assertNotIn("private-secret",str(cm.exception))
        with self.assertRaisesRegex(rules.RuleConfigMissingError,"is empty"):
            rules.load_hybrid_v1_config(FakeDB())
    def test_missing_version_is_closed(self):
        payload=dict(fixture); del payload["version"]
        with self.assertRaisesRegex(rules.RuleConfigMissingError,"missing rule_version"):
            rules.load_hybrid_v1_config(FakeDB([rule(payload)]))
    def test_placeholder_version_is_closed(self):
        with self.assertRaisesRegex(rules.RuleConfigMissingError,"missing rule_version"):
            rules.load_hybrid_v1_config(FakeDB([rule(dict(fixture,version="v0.0"))]))
    def test_valid_configuration(self):
        out, version=rules.load_hybrid_v1_config(FakeDB([rule(fixture)]))
        self.assertEqual(out,fixture)
        self.assertEqual(version,fixture["version"])
    def test_route_logs_do_not_print_secrets(self):
        route=(ROOT/"app/api/v1/routes/files.py").read_text()
        tree = ast.parse(route)
        self.assertNotIn("redis_url=", route)
        calls = {
            node.args[0].value: node
            for node in ast.walk(tree)
            if isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and node.func.attr == "warning"
            and node.args
            and isinstance(node.args[0], ast.Constant)
            and isinstance(node.args[0].value, str)
            and "error_type=" in node.args[0].value
        }
        self.assertEqual(set(calls), {
            "Upload processing could not start (file_id=%s, error_type=%s)",
            "Upload storage failed (file_id=%s, error_type=%s)",
            "CAD queue check unavailable (file_id=%s, error_type=%s)",
        })
        for call in calls.values():
            self.assertEqual([ast.unparse(arg) for arg in call.args[1:]],
                             ["public_id", "type(exc).__name__"])
            self.assertFalse(call.keywords)
    def test_seed_is_idempotent_and_refuses_other_rows(self):
        class Cur:
            def __init__(self, rows): self.rows=rows; self.sql=[]
            def execute(self, sql, args=()):
                self.sql.append(sql)
                if "INSERT INTO" in sql:
                    self.rows=[("hybrid_v1",json.loads(args[1]),True)]
            def fetchall(self): return self.rows
        with patch.object(repair,"table_columns",return_value=repair.CANONICAL),patch.object(repair,"verify_canonical"):
            cur=Cur([])
            self.assertIn("inserted",repair.seed(cur,fixture))
            self.assertIn("already present",repair.seed(cur,fixture))
            self.assertEqual(sum("INSERT INTO" in s for s in cur.sql),1)
            cur=Cur([("hybrid_v1",dict(fixture,version="other"),True)])
            with self.assertRaisesRegex(repair.RepairError,"refusing"):
                repair.seed(cur,fixture)
            self.assertFalse(any("INSERT INTO" in s for s in cur.sql))
    def test_nonempty_legacy_refuses_schema_mutation(self):
        class Cur:
            def __init__(self): self.sql=[]
            def execute(self, sql, args=()): self.sql.append(sql)
        cur=Cur()
        with patch.object(repair,"table_columns",return_value=repair.LEGACY[0]), patch.object(repair,"existing_rows",return_value=1):
            with self.assertRaisesRegex(repair.RepairError,"contains rows"):
                repair.migrate(cur)
        self.assertFalse(any("ALTER TABLE" in s or "CREATE TABLE" in s for s in cur.sql))

if __name__=="__main__":
    unittest.main(verbosity=2)
