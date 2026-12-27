import http.client
import json
import os
import threading
import unittest
from http.server import ThreadingHTTPServer
from unittest.mock import patch
from urllib.error import HTTPError

import gateway
import web_gateway

class IsolatedWebTests(unittest.TestCase):
    def setUp(self):
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), gateway.Handler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.thread.join, 2)
        self.addCleanup(self.server.shutdown)

    def call(self, token=None, body=None, method="POST", path="/stell-owner/chat"):
        conn = http.client.HTTPConnection(*self.server.server_address, timeout=5)
        try:
            headers = {"Content-Type": "application/json"}
            if token is not None:
                headers["Authorization"] = "Bearer " + token
            conn.request(method, path, json.dumps(body or {}).encode(), headers)
            response = conn.getresponse()
            return response.status, response.read()
        finally:
            conn.close()

    def test_bind_loopback_only(self):
        self.assertEqual(web_gateway.BIND, ("127.0.0.1", 7078))

    def test_anonymous_and_rejected_session_never_call_model(self):
        with patch.object(gateway, "owner_id", return_value=None), patch.object(gateway.CHAT, "chat") as chat:
            self.assertEqual(self.call()[0], 401)
            self.assertEqual(self.call("invalid")[0], 403)
            chat.assert_not_called()

    def test_auth_provider_failure_is_closed(self):
        with patch.object(gateway, "owner_id", side_effect=RuntimeError), patch.object(gateway.CHAT, "chat") as chat:
            self.assertEqual(self.call("fake")[0], 503)
            chat.assert_not_called()

    def test_reject_tools_and_unknown_route(self):
        with patch.object(gateway, "owner_id", return_value="owner"), patch.object(gateway.CHAT, "chat") as chat:
            self.assertEqual(self.call("fake", {"message": "hello", "allow_tools": True, "requested_tools": []})[0], 400)
            self.assertEqual(self.call("fake", path="/manager/v1")[0], 404)
            chat.assert_not_called()

    def test_management_text_is_inference_only(self):
        fake = {"done": True, "message": {"content": "mock reply"}}
        with patch.object(gateway, "owner_id", return_value="owner"), patch.object(gateway, "request_json", return_value=fake) as model:
            status, _ = self.call("fake", {"message": "/görev test", "allow_tools": False, "requested_tools": []})
            self.assertEqual(status, 200)
            self.assertEqual(model.call_count, 1)
            self.assertEqual(model.call_args.args[0], gateway.MODEL_URL)

    def test_memory_delete_text_cannot_access_persistent_storage(self):
        fake = {"done": True, "message": {"content": "mock reply"}}
        with patch.object(gateway, "owner_id", return_value="owner"), patch.object(gateway, "request_json", return_value=fake) as model:
            status, _ = self.call("fake", {"message": "/hafıza-sil ONAY", "allow_tools": False, "requested_tools": []})
            self.assertEqual(status, 200)
            self.assertEqual(model.call_count, 1)
            self.assertEqual(model.call_args.args[0], gateway.MODEL_URL)

    def test_entrypoint_requires_owner_and_uses_canonical_handler(self):
        with patch.dict(os.environ, {"STELLCODEX_PLATFORM_OWNER_EMAIL": ""}), patch.object(web_gateway, "ThreadingHTTPServer") as server:
            with self.assertRaises(SystemExit):
                web_gateway.main()
            server.assert_not_called()
        with patch.dict(os.environ, {"STELLCODEX_PLATFORM_OWNER_EMAIL": "owner@example.test"}), patch.object(web_gateway, "ThreadingHTTPServer") as server:
            web_gateway.main()
            server.assert_called_once_with(("127.0.0.1", 7078), gateway.Handler)
            server.return_value.serve_forever.assert_called_once_with()

    def test_real_owner_check_revalidates_each_turn(self):
        state = {"authenticated": True, "role": "admin", "user": {
            "id": "synthetic-owner", "email": "owner@example.test", "role": "admin",
            "auth_provider": "google", "is_active": True}}
        body = {"message": "first synthetic turn", "allow_tools": False, "requested_tools": []}
        reply = {"done": True, "message": {"content": "synthetic response"}}
        with patch.dict(os.environ, {"STELLCODEX_PLATFORM_OWNER_EMAIL": "owner@example.test"}), patch.object(gateway, "CHAT", gateway.Conversations()), patch.object(gateway, "request_json", side_effect=[state, reply, state, reply, {**state, "authenticated": False}]) as call:
            status, raw = self.call("synthetic-token", body)
            self.assertEqual(status, 200)
            session = json.loads(raw)["session_id"]
            follow = {**body, "message": "second synthetic turn", "session_id": session}
            status, raw = self.call("synthetic-token", follow)
            self.assertEqual(status, 200)
            self.assertEqual(json.loads(raw)["session_id"], session)
            self.assertEqual(self.call("synthetic-token", follow)[0], 403)
            self.assertEqual([c.args[0] for c in call.call_args_list], [gateway.AUTH_URL, gateway.MODEL_URL, gateway.AUTH_URL, gateway.MODEL_URL, gateway.AUTH_URL])
            for c in call.call_args_list[::2]:
                self.assertEqual(c.kwargs["token"], "synthetic-token")
            for c in call.call_args_list[1::2]:
                self.assertNotIn("token", c.kwargs)
            messages = call.call_args_list[3].kwargs["body"]["messages"]
            self.assertEqual([m["content"] for m in messages[1:]], ["first synthetic turn", "synthetic response", "second synthetic turn"])

    def test_real_owner_check_rejects_non_owner_and_provider_errors(self):
        valid = {"authenticated": True, "role": "admin", "user": {
            "id": "synthetic-owner", "email": "owner@example.test", "role": "admin",
            "auth_provider": "google", "is_active": True}}
        body = {"message": "synthetic", "allow_tools": False, "requested_tools": []}
        cases = [(None, 403), ([], 403), ({**valid, "role": "member"}, 403),
                 ({**valid, "authenticated": False}, 403)]
        for key, value in [("role", "member"), ("auth_provider", "local"),
                           ("email", "other@example.test"), ("is_active", False), ("id", "")]:
            cases.append(({**valid, "user": {**valid["user"], key: value}}, 403))
        for code in (401, 403, 503):
            cases.append((HTTPError(gateway.AUTH_URL, code, "mock auth response", {}, None), 403 if code != 503 else 503))
        with patch.dict(os.environ, {"STELLCODEX_PLATFORM_OWNER_EMAIL": "owner@example.test"}), patch.object(gateway, "CHAT", gateway.Conversations()) as chat:
            for result, expected in cases:
                with self.subTest(expected=expected, result=result), patch.object(gateway, "request_json", side_effect=[result]) as call:
                    self.assertEqual(self.call("synthetic-token", body)[0], expected)
                    self.assertEqual(call.call_count, 1)
                    self.assertEqual(call.call_args.args[0], gateway.AUTH_URL)
            self.assertEqual(chat.sessions, {})

    def test_actual_handler_denies_invalid_body_without_model(self):
        valid = {"authenticated": True, "role": "admin", "user": {
            "id": "synthetic-owner", "email": "owner@example.test", "role": "admin",
            "auth_provider": "google", "is_active": True}}
        body = {"message": "synthetic", "allow_tools": False, "requested_tools": []}
        with patch.dict(os.environ, {"STELLCODEX_PLATFORM_OWNER_EMAIL": "owner@example.test"}), patch.object(gateway, "request_json", return_value=valid) as call:
            for invalid, expected in [({**body, "allow_tools": True}, 400),
                                      ({**body, "requested_tools": ["synthetic"]}, 400),
                                      ({**body, "extra": True}, 400),
                                      ({**body, "message": "x"*8001}, 422),
                                      ({**body, "session_id": "x"*65}, 422)]:
                with self.subTest(expected=expected):
                    call.reset_mock()
                    self.assertEqual(self.call("synthetic-token", invalid)[0], expected)
                    self.assertEqual(call.call_count, 1)
                    self.assertEqual(call.call_args.args[0], gateway.AUTH_URL)
            call.reset_mock()
            self.assertEqual(self.call("synthetic-token", body, method="GET")[0], 501)
            call.assert_not_called()

if __name__ == "__main__":
    unittest.main()
