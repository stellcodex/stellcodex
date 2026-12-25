import asyncio
from types import SimpleNamespace
from unittest import IsolatedAsyncioTestCase
from unittest.mock import patch
from app.services import step_jobs as jobs


class StepTests(IsolatedAsyncioTestCase):
    def test_only_pending_compact_rows(self):
        row = SimpleNamespace(bucket=jobs.BUCKET, status="queued", meta={"step_pending": True})
        self.assertTrue(jobs._pending(row))
        row.status = "ready"
        self.assertFalse(jobs._pending(row))
        row.status = "queued"
        row.meta.clear()
        self.assertFalse(jobs._pending(row))

    async def test_one_task_per_file_and_retry(self):
        with patch.object(jobs,"_read",return_value=("k",True,b"input")), \
             patch.object(jobs.preview_pool,"available",return_value=True), \
             patch.object(jobs.preview_pool,"preview",side_effect=[None,b"mesh"]) as convert, \
             patch.object(jobs,"_finish") as finish, patch.object(asyncio,"sleep"):
            jobs.submit("abc")
            jobs.submit("abc")
            await jobs.active["abc"]
            self.assertEqual(convert.await_count,2)
            finish.assert_called_once_with("abc","k",b"mesh")
