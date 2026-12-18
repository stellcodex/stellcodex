from unittest.mock import Mock

from app.api.v1.routes import admin
from app.api.v1.routes.health import health


def setup_health_dependencies(monkeypatch):
    db = Mock()
    db.query.return_value.count.return_value = 0
    redis = Mock()
    redis.ping.return_value = True
    monkeypatch.setattr(admin, "redis_conn", redis)
    monkeypatch.setattr(admin, "get_queue", Mock(return_value=Mock(count=0)))
    monkeypatch.setattr(admin.Worker, "all", Mock(return_value=[object()]))
    storage = Mock()
    monkeypatch.setattr(admin, "get_s3_client", Mock(return_value=storage))
    monkeypatch.setattr(admin, "settings", Mock(redis_url="redis://localhost", s3_enabled=True, s3_bucket="test"))
    return db, redis, storage


def test_redis_outage_does_not_erase_db_and_storage_health(monkeypatch):
    db, redis, _ = setup_health_dependencies(monkeypatch)
    redis.ping.side_effect = ConnectionError("private upstream details")

    result = admin.admin_health(db)

    assert result["api"] == result["db"] == result["storage"] == "ok"
    assert result["redis"] == result["rq"] == "fail"
    assert result["worker"] == "unknown"
    assert result["queue_depth"] is None
    assert result["failed_jobs"] == 0
    assert "private upstream details" not in str(result)
    assert health() == {"status": "ok"}


def test_storage_outage_keeps_queue_and_worker_status(monkeypatch):
    db, _, storage = setup_health_dependencies(monkeypatch)
    storage.head_bucket.side_effect = ConnectionError

    result = admin.admin_health(db)

    assert result["storage"] == "fail"
    assert result["worker"] == result["rq"] == "ok"
    assert result["queue_depth"] == 0


def test_count_and_queue_errors_do_not_erase_independent_probes(monkeypatch):
    db, _, _ = setup_health_dependencies(monkeypatch)
    db.query.return_value.count.side_effect = RuntimeError
    admin.get_queue.side_effect = RuntimeError

    result = admin.admin_health(db)

    assert result["db"] == result["redis"] == result["worker"] == "ok"
    assert result["rq"] == "fail"
    assert result["queue_depth"] is result["failed_jobs"] is None


def test_db_probe_failure_does_not_attempt_failed_job_count(monkeypatch):
    db, _, _ = setup_health_dependencies(monkeypatch)
    db.execute.side_effect = RuntimeError

    result = admin.admin_health(db)

    assert result["db"] == "fail"
    assert result["failed_jobs"] is None
    assert result["storage"] == result["rq"] == "ok"
    db.query.assert_not_called()
