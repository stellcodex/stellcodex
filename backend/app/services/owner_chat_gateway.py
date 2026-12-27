"""Dedicated HTTPS inference link; never falls back to an unauthenticated URL."""
import json
import os
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from fastapi import HTTPException


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def request_owner_chat(token: str | None, payload: dict) -> dict:
    url = os.getenv("STELLCODEX_OWNER_CHAT_URL", "").strip()
    parsed = urlsplit(url)
    if (parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password
            or parsed.query or parsed.fragment or parsed.path != "/stell-owner/chat"):
        raise HTTPException(503, "Owner chat gateway not configured")
    if not token or len(token) > 8192 or any(c.isspace() for c in token):
        raise HTTPException(401, "Authentication required")
    # Only the chat text and an opaque session identifier leave the backend.
    body = json.dumps({"message": payload["message"], "session_id": payload.get("session_id"),
                       "allow_tools": False, "requested_tools": []}).encode()
    req = Request(url, data=body, method="POST", headers={
        "Content-Type": "application/json", "Authorization": f"Bearer {token}",
        "Accept": "application/json",
    })
    try:
        with build_opener(ProxyHandler({}), NoRedirect()).open(req, timeout=50) as res:
            raw = res.read(65537)
        if len(raw) > 65536:
            raise ValueError("Response too large")
        result = json.loads(raw)
        if not isinstance(result, dict):
            raise ValueError("Invalid response")
        return result
    except (HTTPError, URLError, OSError, ValueError) as exc:
        raise HTTPException(503, "Stell AI conversation engine unavailable") from exc
