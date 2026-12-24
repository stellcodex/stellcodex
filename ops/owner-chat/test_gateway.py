import os
import unittest
from unittest.mock import patch

import gateway


class GatewayTests(unittest.TestCase):
    def test_studio_isolated(self):
        output = {"done": True, "message": {"content": "ok"}}
        with patch.object(gateway, "request_json", return_value=output) as model:
            message = 'STUDIO_V1\n{"file":"a.py","source":"print(1)","task":"edit"}'
            self.assertEqual(gateway.studio_reply(message)["reply"], "ok")
            messages = model.call_args.kwargs["body"]["messages"]
            self.assertEqual(len(messages), 2)
            self.assertTrue(messages[-1]["content"].endswith("edit"))
            output["done_reason"] = "length"
            with self.assertRaises(RuntimeError):
                gateway.studio_reply(message)

    def setUp(self):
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
        chat = gateway.Conversations()
        with patch.object(gateway, "request_json", return_value={"done": True, "message": {"content": "15"}}) as req:
            first = chat.chat("owner-A", "7+8?", None)
            followup = chat.chat("owner-A", "Tekrar?", first["session_id"])
            self.assertEqual(followup["session_id"], first["session_id"])
            self.assertEqual(req.call_args.kwargs["body"]["messages"][1]["content"], "7+8?")
            other = chat.chat("owner-B", "Merhaba", first["session_id"])
            self.assertNotEqual(other["session_id"], first["session_id"])
            self.assertEqual(len(req.call_args.kwargs["body"]["messages"]), 2)

    def test_incomplete_response(self):
        with patch.object(gateway, "request_json", return_value={"done": False, "message": {"content": "partial"}}):
            with self.assertRaises(RuntimeError):
                gateway.Conversations().chat("owner", "hello", None)

    def test_bounds(self):
        with self.assertRaises(ValueError):
            gateway.Conversations().chat("owner", "x"*8001, None)

    def test_no_concurrent_inference(self):
        chat = gateway.Conversations()
        chat.lock.acquire()
        try:
            with self.assertRaises(BlockingIOError):
                chat.chat("owner", "hello", None)
        finally:
            chat.lock.release()


if __name__ == "__main__":
    unittest.main()
