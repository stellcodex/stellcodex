"""Offline contract tests for signed STEP preview traffic.

Keys and CAD payloads are synthetic; no worker, storage, or network is used.
"""
import asyncio
import base64
import hashlib
import os
import time
import unittest
from unittest.mock import patch

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from fastapi import HTTPException, Request

from app.services import preview_pool as pool


class SignedPreviewContract(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        pool.waiting.clear()
        pool.workers.clear()
        pool.seen.clear()
        self.keys = {role: Ed25519PrivateKey.generate() for role in ("a", "b")}
        public = {
            "CAD_PUBLIC_" + role.upper(): base64.b64encode(
                key.public_key().public_bytes(
                    serialization.Encoding.DER,
                    serialization.PublicFormat.SubjectPublicKeyInfo,
                )
            ).decode()
            for role, key in self.keys.items()
        }
        self.env = patch.dict(os.environ, public)
        self.env.start()
        self.addCleanup(self.env.stop)
        self.addCleanup(pool.waiting.clear)
        self.addCleanup(pool.workers.clear)
        self.addCleanup(pool.seen.clear)

    def request(self, role, action, payload=b"", *, stamp=None, signed_body=None):
        stamp = str(int(time.time() * 1000)) if stamp is None else stamp
        digest = hashlib.sha256(payload if signed_body is None else signed_body).hexdigest()
        signature = self.keys[role].sign(f"{role}:{stamp}:{action}:{digest}".encode())
        headers = [
            (b"x-role", role.encode()),
            (b"x-stamp", stamp.encode()),
            (b"x-digest", digest.encode()),
            (b"x-signature", base64.b64encode(signature)),
        ]

        async def receive():
            return {"type": "http.request", "body": payload, "more_body": False}

        return Request({"type": "http", "method": "POST", "headers": headers}, receive)

    async def assert_rejected(self, status, operation, *args):
        with self.assertRaises(HTTPException) as outcome:
            await operation(*args)
        self.assertEqual(outcome.exception.status_code, status)

    async def test_signed_body_verified_once(self):
        request = self.request("a", "next", b"synthetic")
        self.assertEqual(await pool.verify(request, "next"), ("a", b"synthetic"))
        await self.assert_rejected(403, pool.verify, request, "next")

    async def test_stale_signature_rejected(self):
        request = self.request("a", "next", stamp=str(int((time.time() - 60) * 1000)))
        await self.assert_rejected(403, pool.verify, request, "next")

    async def test_action_and_body_are_bound(self):
        await self.assert_rejected(
            403, pool.verify, self.request("a", "next"), "result/example"
        )
        await self.assert_rejected(
            403, pool.verify, self.request("a", "next", b"changed", signed_body=b"original"), "next"
        )

    async def test_body_limit(self):
        request = self.request("b", "next", b"x" * 4000085)
        await self.assert_rejected(413, pool.verify, request, "next")

    async def test_only_claiming_worker_can_finish(self):
        pool.workers["a"] = time.monotonic()
        task = asyncio.create_task(pool.preview(b"synthetic STEP", True))
        try:
            await asyncio.sleep(0)
            # Starlette disconnection checking is independent of signature validation.
            request = self.request("a", "next")
            with patch.object(request, "is_disconnected", return_value=False):
                claimed = await pool.claim(request)
            job = claimed.headers["x-job"]
            self.assertEqual(claimed.body, b"synthetic STEP")
            self.assertEqual(claimed.headers["x-pack"], "gzip")
            action = "result/" + job
            await self.assert_rejected(
                409, pool.finish, job, self.request("b", action, b"wrong worker")
            )
            self.assertFalse(task.done())
            response = await pool.finish(job, self.request("a", action, b"synthetic mesh"))
            self.assertEqual(response.status_code, 204)
            self.assertEqual(await task, b"synthetic mesh")
            self.assertNotIn(job, pool.waiting)
        finally:
            if not task.done():
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)

    async def test_capacity_and_cancellation_cleanup(self):
        pool.workers["a"] = time.monotonic()
        tasks = [asyncio.create_task(pool.preview(b"test", False)) for _ in range(4)]
        try:
            await asyncio.sleep(0)
            self.assertEqual(len(pool.waiting), 4)
            self.assertIsNone(await pool.preview(b"extra", False))
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
        self.assertFalse(pool.waiting)
