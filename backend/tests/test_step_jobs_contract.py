"""Offline STEP lifecycle tests: real job logic, mocked DB/worker boundaries."""
import asyncio
import importlib.util
import os
import sys
import unittest
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, Mock, patch


def isolated_jobs():
    """Load only step_jobs.py, never the real storage or runtime configuration."""
    modules = {name: ModuleType(name) for name in (
        "app", "app.db", "app.db.session", "app.models", "app.models.file",
        "app.services", "app.services.cad_objects", "app.services.preview_pool",
        "app.services.compact_stl", "app.services.file_versions", "app.services.scan",
    )}
    modules["app.db.session"].SessionLocal = MagicMock()
    modules["app.models.file"].UploadFile = object()
    objects = modules["app.services.cad_objects"]
    objects.read, objects.save = Mock(), Mock()
    pool = modules["app.services.preview_pool"]
    pool.available, pool.preview = Mock(return_value=True), AsyncMock()
    modules["app.services"].cad_objects = objects
    modules["app.services"].preview_pool = pool
    compact = modules["app.services.compact_stl"]
    compact.BUCKET, compact.convert = "postgres-cad-v1", Mock()
    modules["app.services.file_versions"].sync_current_file_version = Mock()
    modules["app.services.scan"].scan_bytes = Mock(return_value="clean")
    path = Path(__file__).resolve().parents[1] / "app/services/step_jobs.py"
    spec = importlib.util.spec_from_file_location("isolated_step_jobs", path)
    module = importlib.util.module_from_spec(spec)
    with patch.dict(sys.modules, modules):
        spec.loader.exec_module(module)
    return module


def pending_row(key="models/original"):
    return SimpleNamespace(
        file_id="synthetic", bucket="postgres-cad-v1", object_key=key,
        owner_user_id="owner", status="queued",
        meta={"step_pending": True, "step_gzip": True, "project_id": "project"},
    )


class StepPersistenceContract(unittest.TestCase):
    def setUp(self):
        self.jobs = isolated_jobs()
        self.row = pending_row()
        self.db = self.jobs.SessionLocal.return_value.__enter__.return_value
        self.db.query.return_value.filter_by.return_value.with_for_update.return_value.first.return_value = self.row
        self.db.get.return_value = self.row

    def test_recovery_and_read_only_pending_rows(self):
        ready = pending_row()
        ready.status = "ready"
        other = pending_row()
        other.bucket = "other"
        self.db.query.return_value.filter_by.return_value.all.return_value = [ready, self.row, other]
        self.assertEqual(self.jobs._recover(), ["synthetic"])
        self.jobs.cad_objects.read.return_value = b"saved original"
        self.assertEqual(self.jobs._read("synthetic"), ("models/original", True, b"saved original"))
        self.db.get.return_value = ready
        self.assertIsNone(self.jobs._read("synthetic"))
        self.jobs.cad_objects.read.assert_called_once()

    def test_success_preserves_original_and_metadata(self):
        self.jobs.convert.return_value = {
            "original": b"preview is not source", "model.glb": b"display",
            "assembly.json": b"tree", "0.png": b"thumb",
        }
        self.jobs._finish("synthetic", self.row.object_key, b"mesh")
        self.jobs.cad_objects.save.assert_called_once_with(
            self.db, "synthetic",
            {"models/model.glb": b"display", "models/assembly.json": b"tree", "models/0.png": b"thumb"},
        )
        self.assertEqual(self.row.status, "ready")
        self.assertEqual(self.row.meta["project_id"], "project")
        self.assertEqual(self.row.meta["progress_percent"], 100)
        self.assertNotIn("step_pending", self.row.meta)
        self.assertEqual(self.row.gltf_key, "models/model.glb")
        self.jobs.sync_current_file_version.assert_called_once_with(self.db, self.row, created_by_user_id="owner")
        self.db.commit.assert_called_once()

    def test_failed_scan_keeps_source_and_marks_preview_failed(self):
        self.jobs.scan_bytes.return_value = "rejected"
        self.jobs._finish("synthetic", self.row.object_key, b"mesh")
        self.jobs.convert.assert_not_called()
        self.jobs.cad_objects.save.assert_not_called()
        self.assertEqual(self.row.status, "failed")
        self.assertTrue(self.row.meta["step_failed"])
        self.assertNotIn("step_pending", self.row.meta)
        self.db.commit.assert_called_once()

    def test_stale_or_already_finished_result_cannot_write(self):
        self.jobs.convert.return_value = {"model.glb": b"display"}
        self.jobs._finish("synthetic", "old/original", b"mesh")
        self.row.status = "ready"
        self.jobs._finish("synthetic", self.row.object_key, b"mesh")
        self.jobs.cad_objects.save.assert_not_called()
        self.jobs.sync_current_file_version.assert_not_called()
        self.db.commit.assert_not_called()


class StepSchedulingContract(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.jobs = isolated_jobs()
        self.jobs._read = Mock(return_value=("models/original", True, b"source"))
        self.jobs._finish = Mock()

    async def asyncTearDown(self):
        tasks = list(self.jobs.active.values())
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

    async def test_duplicate_submit_and_retry_success(self):
        self.jobs.preview_pool.preview.side_effect = [None, b"mesh"]
        with patch.object(self.jobs.asyncio, "sleep", new_callable=AsyncMock):
            self.jobs.submit("same")
            first = self.jobs.active["same"]
            self.jobs.submit("same")
            self.assertIs(self.jobs.active["same"], first)
            await first
        self.assertEqual(self.jobs.preview_pool.preview.await_count, 2)
        self.jobs._finish.assert_called_once_with("same", "models/original", b"mesh")
        self.assertFalse(self.jobs.active)

    async def test_retry_exhaustion_keeps_original(self):
        self.jobs.preview_pool.preview.return_value = None
        with patch.object(self.jobs.asyncio, "sleep", new_callable=AsyncMock):
            await self.jobs._process("same")
        self.assertEqual(self.jobs.preview_pool.preview.await_count, 3)
        self.jobs._finish.assert_called_once_with("same", "models/original", None)

    async def test_at_most_two_simultaneous_conversions(self):
        started = asyncio.Event()
        release = asyncio.Event()
        running = peak = calls = 0

        async def preview(*args):
            nonlocal running, peak, calls
            running += 1
            calls += 1
            peak = max(peak, running)
            if running == 2:
                started.set()
            try:
                await release.wait()
                return b"mesh"
            finally:
                running -= 1

        self.jobs.preview_pool.preview.side_effect = preview
        for i in range(3):
            self.jobs.submit(str(i))
        tasks = list(self.jobs.active.values())
        try:
            await asyncio.wait_for(started.wait(), 3)
            self.assertEqual(calls, 2)
        finally:
            release.set()
            await asyncio.gather(*tasks)
        self.assertEqual(peak, 2)
        self.assertEqual(calls, 3)
        self.assertEqual(self.jobs._finish.call_count, 3)

    async def test_startup_recovery_and_shutdown_cancel(self):
        callbacks = {}

        def event(name):
            def register(callback):
                callbacks[name] = callback
                return callback
            return register

        app = SimpleNamespace(on_event=event)
        with patch.dict(os.environ, {"COMPACT_STL_ENABLED": "0"}):
            self.jobs.register(app)
        self.assertEqual(callbacks, {})
        with patch.dict(os.environ, {"COMPACT_STL_ENABLED": "1"}):
            self.jobs.register(app)
        entered = asyncio.Event()

        async def blocked(_):
            entered.set()
            await asyncio.Event().wait()

        self.jobs._recover = Mock(return_value=["recovered"])
        self.jobs._process = blocked
        await callbacks["startup"]()
        task = self.jobs.active["recovered"]
        await asyncio.wait_for(entered.wait(), 3)
        await callbacks["shutdown"]()
        self.assertTrue(task.cancelled())
        self.assertFalse(self.jobs.active)


if __name__ == "__main__":
    unittest.main()
