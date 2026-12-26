"""Exercise admin health classification offline, without importing live services."""
import importlib.util
import sys
import unittest
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest.mock import Mock, patch


def load_health():
    def route(*args, **kwargs):
        return lambda fn: fn

    def module(name, **attrs):
        result = ModuleType(name)
        result.__dict__.update(attrs)
        return result

    settings = SimpleNamespace(
        redis_url="mock", s3_enabled=False, ai_snapshot_queue_name="ai",
    )
    redis = Mock()
    worker = Mock()
    queues = Mock()
    pool = SimpleNamespace(connected=Mock(return_value=True))
    modules = {
        "fastapi": module("fastapi",
            APIRouter=lambda **kw: SimpleNamespace(get=route, post=route, delete=route),
            Depends=lambda dependency: dependency, HTTPException=Exception),
        "pydantic": module("pydantic", BaseModel=object,
            Field=lambda default=None, **kw: default),
        "rq": module("rq", Worker=worker),
        "rq.registry": module("rq.registry", FailedJobRegistry=Mock(), StartedJobRegistry=Mock()),
        "sqlalchemy": module("sqlalchemy", desc=Mock(), text=lambda sql: sql),
        "sqlalchemy.orm": module("sqlalchemy.orm", Session=object),
        "app.core.config": module("app.core.config", settings=settings),
        "app.core.ids": module("app.core.ids", normalize_scx_id=Mock()),
        "app.core.storage": module("app.core.storage", get_s3_client=Mock()),
        "app.db.session": module("app.db.session", get_db=Mock()),
        "app.models.audit": module("app.models.audit", AuditEvent=object),
        "app.models.file": module("app.models.file", UploadFile=object),
        "app.models.job_failure": module("app.models.job_failure", JobFailure=object),
        "app.models.orchestrator": module("app.models.orchestrator", OrchestratorSession=object),
        "app.models.share": module("app.models.share", Share=object),
        "app.models.user": module("app.models.user", RevokedToken=object, User=object),
        "app.queue": module("app.queue", get_queue=queues, redis_conn=redis),
        "app.security.deps": module("app.security.deps", require_role=lambda role: Mock(), Principal=object),
        "app.security.jwt": module("app.security.jwt", create_user_token=Mock()),
        "app.services": module("app.services", preview_pool=pool),
        "app.services.runtime_metrics": module("app.services.runtime_metrics", runtime_metrics=Mock()),
        "app.services.audit": module("app.services.audit", log_event=Mock()),
        "app.services.orchestra_client": module("app.services.orchestra_client", proxy_orchestra=Mock()),
    }
    path = Path(__file__).resolve().parents[1] / "app/api/v1/routes/admin.py"
    spec = importlib.util.spec_from_file_location("isolated_admin_health", path)
    admin = importlib.util.module_from_spec(spec)
    with patch.dict(sys.modules, modules):
        spec.loader.exec_module(admin)
    return admin


class AdminCADHealthContract(unittest.TestCase):
    def setUp(self):
        self.admin = load_health()
        self.db = Mock()
        self.db.query.return_value.count.return_value = 0
        self.admin.redis_conn.ping.return_value = True
        self.admin.redis_conn.exists.return_value = False
        self.admin.Worker.all.return_value = []
        self.depths = dict.fromkeys(self.admin.QUEUE_NAMES, 0)
        self.admin.get_queue.side_effect = lambda name: SimpleNamespace(count=self.depths[name])

    def health(self):
        return self.admin.admin_health(db=self.db)

    def test_redis_unreachable_is_unknown_not_empty(self):
        self.admin.redis_conn.ping.side_effect = RuntimeError("offline")
        result = self.health()
        self.assertEqual(result["redis"], "fail")
        self.assertEqual(result["worker"], "fail")
        self.assertIsNone(result["queue_depth"])
        self.admin.get_queue.assert_not_called()
        self.assertEqual(result["step_pool"], "ok")

    def test_redis_unconfigured_is_unknown(self):
        self.admin.settings.redis_url = ""
        self.assertIsNone(self.health()["queue_depth"])

    def test_registered_worker_and_queue_depth(self):
        self.admin.Worker.all.return_value = [SimpleNamespace(queue_names=lambda: ["cad"])]
        self.depths["cad"], self.depths["drawing"] = 3, 2
        self.admin.preview_pool.connected.return_value = False
        result = self.health()
        self.assertEqual(result["worker"], "ok")
        self.assertEqual(result["queue_depth"], 5)
        self.assertEqual(result["step_pool"], "fail")

    def test_empty_queue_with_watcher_is_standby(self):
        self.admin.redis_conn.exists.return_value = True
        result = self.health()
        self.assertEqual(result["worker"], "standby")
        self.assertEqual(result["queue_depth"], 0)

    def test_empty_queue_without_watcher_is_unregistered(self):
        result = self.health()
        self.assertEqual(result["worker"], "unregistered")
        self.assertEqual(result["queue_depth"], 0)

    def test_backlog_without_consumer_is_failure_even_with_watcher(self):
        self.admin.redis_conn.exists.return_value = True
        self.depths["cad"] = 1
        result = self.health()
        self.assertEqual(result["worker"], "fail")
        self.assertEqual(result["queue_depth"], 1)

    def test_total_queue_failure_does_not_change_worker_status(self):
        self.admin.Worker.all.return_value = [SimpleNamespace(queue_names=lambda: ["cad"])]

        def queue(name):
            if name == "drawing":
                raise RuntimeError("unavailable")
            return SimpleNamespace(count=0)

        self.admin.get_queue.side_effect = queue
        result = self.health()
        self.assertEqual(result["worker"], "ok")
        self.assertIsNone(result["queue_depth"])


if __name__ == "__main__":
    unittest.main()
