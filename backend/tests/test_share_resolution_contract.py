"""DB-free regression using the real serializer and FastAPI root alias functions."""
import ast
import asyncio
import json
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

from fastapi import Depends, FastAPI, HTTPException, Request
from pydantic import BaseModel

APP = Path(__file__).resolve().parents[1] / "app"


def load_nodes(path, names, scope):
    tree = ast.parse(path.read_text(encoding="utf-8"))
    nodes = [node for node in tree.body
             if isinstance(node, (ast.FunctionDef, ast.ClassDef))
             and node.name in names]
    if {node.name for node in nodes} != set(names):
        raise AssertionError("Missing required source declarations")
    exec(compile(ast.Module(body=nodes, type_ignores=[]), str(path), "exec"), scope)


async def get(app, path):
    messages = []
    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}
    async def send(message):
        messages.append(message)
    scope = {"type": "http", "asgi": {"version": "3.0"},
             "http_version": "1.1", "method": "GET", "scheme": "http",
             "path": path, "raw_path": path.encode(), "query_string": b"",
             "root_path": "", "headers": [(b"user-agent", b"share-contract-test")],
             "client": ("127.0.0.1", 4321), "server": ("localhost", 80)}
    try:
        await app(scope, receive, send)
    except Exception:
        # Starlette may send a 500 then re-raise the original route failure.
        if not messages:
            raise
    start = next(m for m in messages if m["type"] == "http.response.start")
    body = b"".join(m.get("body", b"") for m in messages
                    if m["type"] == "http.response.body")
    return start["status"], body


class ShareResolutionContract(unittest.TestCase):
    def setUp(self):
        scope = {"datetime": datetime, "timezone": timezone, "BaseModel": BaseModel,
                 "Share": SimpleNamespace, "UploadFileModel": SimpleNamespace}
        load_nodes(APP / "api/v1/routes/share.py",
                   ("_as_utc", "ShareResolveOut", "_serialize_share_resolve"), scope)
        self.serialize = scope["_serialize_share_resolve"]
        self.file = SimpleNamespace(gltf_key="fixture.glb", status="ready",
                                    content_type="model/step", original_filename="a.step",
                                    size_bytes=123)

    def test_expiry_is_utc_for_naive_database_value(self):
        dt = datetime(2026, 12, 27, 4, 15)
        out = self.serialize("fixture", SimpleNamespace(permission="view", expires_at=dt), self.file)
        self.assertEqual(out.expires_at, dt.replace(tzinfo=timezone.utc))
        self.assertIn("Z", out.model_dump_json())

    def test_expiry_preserves_instant_for_aware_value(self):
        dt = datetime(2026, 12, 27, 7, 15, tzinfo=timezone(timedelta(hours=3)))
        out = self.serialize("fixture", SimpleNamespace(permission="download", expires_at=dt), self.file)
        self.assertEqual(out.expires_at.isoformat(), "2026-12-27T04:15:00+00:00")
        self.assertTrue(out.can_download)
        self.assertEqual(out.gltf_url, "/api/v1/share/fixture/gltf")

    def test_root_aliases_forward_real_request_and_dependency(self):
        seen = []
        marker = object()
        def get_db():
            return marker
        def resolve_share_token(*, token, request, db):
            self.assertIs(db, marker)
            seen.append((token, request.url.path, request.headers["user-agent"]))
            if token == "expired":
                raise HTTPException(status_code=410, detail="Share expired")
            return {"token": token}
        app = FastAPI()
        scope = {"app": app, "Depends": Depends, "Request": Request,
                 "Session": object, "get_db": get_db,
                 "resolve_share_token": resolve_share_token}
        load_nodes(APP / "main.py", ("resolve_share_short", "resolve_share_alias"), scope)
        for path in ("/s/fixture", "/share/fixture"):
            with self.subTest(path=path):
                status, body = asyncio.run(get(app, path))
                self.assertEqual(status, 200)
                self.assertEqual(json.loads(body), {"token": "fixture"})
        self.assertEqual(seen, [
            ("fixture", "/s/fixture", "share-contract-test"),
            ("fixture", "/share/fixture", "share-contract-test"),
        ])
        for path in ("/s/expired", "/share/expired"):
            with self.subTest(path=path):
                status, body = asyncio.run(get(app, path))
                self.assertEqual(status, 410)
                self.assertEqual(json.loads(body), {"detail": "Share expired"})


if __name__ == "__main__":
    unittest.main()
