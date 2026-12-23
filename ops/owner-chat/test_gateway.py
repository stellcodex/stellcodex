import tempfile
from pathlib import Path
import os
import unittest
from unittest.mock import patch

import gateway


class GatewayTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path=Path(tmp.name)/"test.db"
        self.state = {"authenticated": True, "role": "admin", "user": {
            "id": "owner-1", "email": "owner@example.test", "role": "admin",
            "auth_provider": "google", "is_active": True}}

    @patch.dict(os.environ, {"STELLCODEX_PLATFORM_OWNER_EMAIL": "owner@example.test"})
    def test_owner_only(self):
        with patch.object(gateway, "request_json", return_value=self.state):
            self.assertEqual(gateway.owner_id("test-token"), "owner-1")
            for field, bad in (("email", "wrong@example.test"), ("role", "member"),
                               ("auth_provider", "local"), ("is_active", False)):
                previous = self.state["user"][field]
                self.state["user"][field] = bad
                self.assertIsNone(gateway.owner_id("test-token"))
                self.state["user"][field] = previous
            self.state["authenticated"] = False
            self.assertIsNone(gateway.owner_id("test-token"))

    def test_missing_token(self):
        with patch.object(gateway, "request_json") as request:
            self.assertIsNone(gateway.owner_id(None))
            request.assert_not_called()

    def test_model_and_session_scope(self):
        chat = gateway.Conversations(self.path)
        with patch.object(gateway, "request_json", return_value={"done": True, "message": {"content": "15"}}) as req:
            first = chat.chat("owner-A", "7+8?", None)
            followup = chat.chat("owner-A", "Tekrar?", first["session_id"])
            self.assertEqual(followup["session_id"], first["session_id"])
            self.assertEqual(req.call_args.kwargs["body"]["messages"][-3]["content"], "7+8?")
            other = chat.chat("owner-B", "Merhaba", first["session_id"])
            self.assertNotEqual(other["session_id"], first["session_id"])
            self.assertNotIn("7+8?", str(req.call_args.kwargs["body"]["messages"]))

    def test_incomplete_response(self):
        with patch.object(gateway, "request_json", return_value={"done": False, "message": {"content": "partial"}}):
            with self.assertRaises(RuntimeError):
                gateway.Conversations(self.path).chat("owner", "hello", None)

    def test_bounds(self):
        with self.assertRaises(ValueError):
            gateway.Conversations(self.path).chat("owner", "x"*8001, None)

    def test_no_concurrent_inference(self):
        chat = gateway.Conversations(self.path)
        chat.lock.acquire()
        try:
            with self.assertRaises(BlockingIOError):
                chat.chat("owner", "hello", None)
        finally:
            chat.lock.release()


if __name__ == "__main__":
    unittest.main()
