import http.client
import json
import threading
import unittest
from http.server import ThreadingHTTPServer
from unittest.mock import patch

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

if __name__ == "__main__":
    unittest.main()
