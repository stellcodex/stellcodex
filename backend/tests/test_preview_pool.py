import asyncio
import time
import unittest
from unittest.mock import AsyncMock, patch

from app.services import preview_pool as pool


class PreviewTests(unittest.IsolatedAsyncioTestCase):
    def tearDown(self):
        pool.workers.clear()
        pool.waiting.clear()

    async def test_offline(self):
        self.assertIsNone(await pool.preview(b"test", False))

    async def test_priority_and_result(self):
        request = AsyncMock()
        request.is_disconnected.return_value = False
        pool.workers["a"] = time.monotonic()
        task = asyncio.create_task(pool.preview(b"test", True))
        await asyncio.sleep(0)
        with patch.object(pool, "verify", return_value=("a", b"")):
            response = await pool.claim(request)
        self.assertEqual(response.body, b"test")
        self.assertEqual(response.headers["x-pack"], "gzip")
        with patch.object(pool, "verify", return_value=("a", b"mesh")):
            await pool.finish(response.headers["x-job"], request)
        self.assertEqual(await task, b"mesh")
        self.assertFalse(pool.waiting)
