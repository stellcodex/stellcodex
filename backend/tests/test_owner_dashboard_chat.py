"""Unit contracts; no real service, network, or production database required."""
import os
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch
from uuid import uuid4

from fastapi import HTTPException
from app.api.v1.routes import stell_ai
from app.services import owner_chat_gateway


class OwnerChatContracts(unittest.TestCase):
    def setUp(self):
        self.principal = SimpleNamespace(typ="user", role="admin", user_id=str(uuid4()))
        self.user = SimpleNamespace(email="owner@example.test", role="admin", auth_provider="google", is_active=True, is_suspended=False)
        self.db = Mock()
        self.db.get.return_value = self.user
        self.request = SimpleNamespace(headers={"Authorization": "Bearer test-token"}, cookies={})

    @patch.dict(os.environ, {"STELLCODEX_PLATFORM_OWNER_EMAIL": "owner@example.test"})
    def test_owner_only(self):
        stell_ai._require_platform_owner(self.db, self.principal)
        for field, bad in (("email", "other@example.test"), ("role", "member"), ("auth_provider", "local"), ("is_active", False), ("is_suspended", True)):
            old = getattr(self.user, field)
            setattr(self.user, field, bad)
            with self.assertRaises(HTTPException) as ctx:
                stell_ai._require_platform_owner(self.db, self.principal)
            self.assertEqual(ctx.exception.status_code, 403)
            setattr(self.user, field, old)

    @patch.dict(os.environ, {"STELLCODEX_PLATFORM_OWNER_EMAIL": ""})
    def test_unconfigured_denied(self):
        with self.assertRaises(HTTPException) as ctx:
            stell_ai._require_platform_owner(self.db, self.principal)
        self.assertEqual(ctx.exception.status_code, 403)

    @patch.dict(os.environ, {"STELLCODEX_PLATFORM_OWNER_EMAIL": "owner@example.test"})
    def test_conversation_payload_tools_disabled(self):
        def scoped(db, principal, payload):
            return {**payload, "tenant_id": 1}
        with patch.object(stell_ai, "_tenant_payload", side_effect=scoped), patch.object(
            stell_ai, "request_owner_chat", return_value={"reply": "Merhaba", "session_id": "abc"},
        ) as proxy:
            result = stell_ai.owner_chat(stell_ai.OwnerChatIn(message=" Merhaba "), self.request, self.db, self.principal)
            self.assertEqual(result, {"reply": "Merhaba", "session_id": "abc"})
            self.assertEqual(proxy.call_args.args[0], "test-token")
            self.assertEqual(proxy.call_args.args[1]["allow_tools"], False)
            self.assertEqual(proxy.call_args.args[1]["requested_tools"], [])
            self.assertEqual(proxy.call_args.args[1]["tenant_id"], 1)

    @patch.dict(os.environ, {"STELLCODEX_PLATFORM_OWNER_EMAIL": "owner@example.test"})
    def test_missing_runtime_response_fails_closed(self):
        with patch.object(stell_ai, "_tenant_payload", return_value={"tenant_id": 1}), patch.object(
            stell_ai, "request_owner_chat", return_value={},
        ):
            with self.assertRaises(HTTPException) as ctx:
                stell_ai.owner_chat(stell_ai.OwnerChatIn(message="Merhaba"), self.request, self.db, self.principal)
            self.assertEqual(ctx.exception.status_code, 503)

    def test_gateway_refuses_http_and_unconfigured_url(self):
        for url in ("", "http://example.test/stell-owner/chat", "https://example.test/other", "https://example.test/stell-owner/chat?x=1"):
            with patch.dict(os.environ, {"STELLCODEX_OWNER_CHAT_URL": url}), patch.object(owner_chat_gateway, "build_opener") as opener:
                with self.assertRaises(HTTPException) as ctx:
                    owner_chat_gateway.request_owner_chat("token", {"message": "hi"})
                self.assertEqual(ctx.exception.status_code, 503)
                opener.assert_not_called()

    @patch.dict(os.environ, {"STELLCODEX_OWNER_CHAT_URL": "https://example.test/stell-owner/chat"})
    def test_gateway_sends_only_chat_metadata(self):
        import json
        with patch.object(owner_chat_gateway, "build_opener") as opener:
            opener.return_value.open.return_value.__enter__.return_value.read.return_value = b'{"reply":"hi","session_id":"s"}'
            result = owner_chat_gateway.request_owner_chat("test-token", {"message":"x", "tenant_id":1, "allow_tools":True})
            req = opener.return_value.open.call_args.args[0]
            self.assertEqual(req.get_header("Authorization"), "Bearer test-token")
            self.assertEqual(json.loads(req.data), {"message":"x", "session_id":None, "allow_tools":False, "requested_tools":[]})
            self.assertEqual(result["reply"], "hi")
