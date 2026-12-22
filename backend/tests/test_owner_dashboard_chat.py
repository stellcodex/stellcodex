"""Unit contracts; no real service, network, or production database required."""
import os
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch
from uuid import uuid4

from fastapi import HTTPException
from app.api.v1.routes import stell_ai


class OwnerChatContracts(unittest.TestCase):
    def setUp(self):
        self.principal = SimpleNamespace(typ="user", role="admin", user_id=str(uuid4()))
        self.user = SimpleNamespace(email="owner@example.test", role="admin", auth_provider="google", is_active=True, is_suspended=False)
        self.db = Mock()
        self.db.get.return_value = self.user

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
            stell_ai, "proxy_stell_ai", return_value={"reply": "Merhaba", "session_id": "abc"},
        ) as proxy:
            result = stell_ai.owner_chat(stell_ai.OwnerChatIn(message=" Merhaba "), self.db, self.principal)
            self.assertEqual(result, {"reply": "Merhaba", "session_id": "abc"})
            self.assertEqual(proxy.call_args.kwargs["payload"]["allow_tools"], False)
            self.assertEqual(proxy.call_args.kwargs["payload"]["requested_tools"], [])
            self.assertEqual(proxy.call_args.kwargs["payload"]["tenant_id"], 1)

    @patch.dict(os.environ, {"STELLCODEX_PLATFORM_OWNER_EMAIL": "owner@example.test"})
    def test_missing_runtime_response_fails_closed(self):
        with patch.object(stell_ai, "_tenant_payload", return_value={"tenant_id": 1}), patch.object(
            stell_ai, "proxy_stell_ai", return_value={},
        ):
            with self.assertRaises(HTTPException) as ctx:
                stell_ai.owner_chat(stell_ai.OwnerChatIn(message="Merhaba"), self.db, self.principal)
            self.assertEqual(ctx.exception.status_code, 503)
