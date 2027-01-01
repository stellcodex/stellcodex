"""Dedicated HTTPS inference link; never falls back to an unauthenticated URL."""
import errno
import re
import socket
import ssl
import uuid
import json
import os
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from fastapi import HTTPException


import http.client
from urllib.request import HTTPSHandler

class FastConnect(http.client.HTTPSConnection):
    def connect(self):
        self.timeout = 4
        super().connect()
        self.sock.settimeout(46)

class BoundedTLS(HTTPSHandler):
    def https_open(self, req):
        return self.do_open(FastConnect, req, context=self._context)

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def request_owner_chat(token: str | None, payload: dict, *, drill_timeout: bool = False) -> dict:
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
        # Only the authenticated, fixed-input drill sets this for its own call.
        if drill_timeout:
            raise TimeoutError("isolated continuity drill")
        with build_opener(ProxyHandler({}), NoRedirect(), BoundedTLS()).open(req, timeout=50) as res:
            raw = res.read(65537)
        if len(raw) > 65536:
            raise ValueError("Response too large")
        result = json.loads(raw)
        if not isinstance(result, dict):
            raise ValueError("Invalid response")
        return result
    except (HTTPError, URLError, OSError, ValueError) as exc:
        reason = getattr(exc, "reason", exc)
        if isinstance(exc, HTTPError):
            unavailable = exc.code in (502, 503, 504)
            exc.close()
        else:
            unavailable = isinstance(reason, (ConnectionError, TimeoutError, socket.gaierror)) or (
                isinstance(reason, OSError) and reason.errno in (errno.ENETUNREACH, errno.EHOSTUNREACH)
            )
        if unavailable and not isinstance(reason, ssl.SSLError):
            return dict(_standby(payload), standby=True)
        raise HTTPException(503, "Stell AI conversation engine unavailable") from exc


def _standby(payload: dict) -> dict:
    # The caller has already authenticated the platform owner. No persistence,
    # tools, other providers or replay. Re-probe AWS on each new message.
    raw = payload["message"]
    if raw.startswith("STUDIO_V1\n") or payload.get("allow_tools") or payload.get("requested_tools"):
        raise HTTPException(503, "Interactive chat only")
    question = raw.rsplit("\nKullanıcı: ", 1)[-1].strip()
    answer = exact_reply(question)
    if answer is None:
        q = " ".join(question.replace("İ", "i").lower().split()).rstrip(".?! ")
        match = re.fullmatch(r"([0-9]{1,9})\s*(mm|cm|m)\s*(?:kaç|=)\s*(mm|cm|m)", q)
        if match:
            value, src, target = match.groups()
            units = {"mm": 1, "cm": 10, "m": 1000}
            answer = f"{int(value) * units[src] / units[target]:.3f}".rstrip("0").rstrip(".") + " " + target
        elif q in ("kimsin", "sen kimsin", "merhaba", "selam"):
            answer = "Merhaba, ben Stell AI. Şu anda sınırlı moddayım."
        else:
            answer = "Bağlam ve serbest sohbet için AWS gerekli. Toplama, çıkarma, çarpma ve uzunluk dönüşümü yapabilirim. Örnekler: 12*8 veya 25 cm kaç mm?"
    return {"reply": "Render yedek modu · AWS yanıt vermedi. " + answer,
            "session_id": payload.get("session_id") or uuid.uuid4().hex}

# Strict Turkish arithmetic for owner chat. Never evaluate arbitrary expressions.
def exact_reply(text, previous=""):
    q=" ".join(text.rsplit("\nKullanıcı: ",1)[-1].replace("İ","i").lower().split())
    if len(q)>180: return None
    q=re.sub(r"[.!? ]*(?:sadece|yalnızca) (?:sayıyı|sayı|sonucu) yaz[.!? ]*$","",q)
    q=re.sub(r"^(?:sadece |yalnızca )?","",q).rstrip(".!? ")
    m=re.fullmatch(r"(-?[0-9]{1,9})\s*(kere|çarpı|artı|eksi|[+*×x-])\s*(-?[0-9]{1,9})(?:\s*(?:kaç|kaçtır|nedir|eder|kaç eder|=|sonucunu yaz|sonucu))?",q)
    if m:
        a,op,b=m.groups()
    else:
        m=re.fullmatch(r"(?:önceki |son )?(?:sonuca|cevaba|cevabına|yanıta|yanıtına|sonuçtan|cevaptan|bundan) (-?[0-9]{1,9}) (ekle|çıkar)",q)
        if not m: return None
        if not re.fullmatch(r"-?[0-9]{1,18}",previous.strip()):
            return "Önceki sayısal sonuç net değil. Başlangıç sayısını yazar mısınız?"
        a=previous.strip()
        b,op=m.groups()
    a,b=int(a),int(b)
    return str(a+b if op in ("+","artı","ekle") else a-b if op in ("-","eksi","çıkar") else a*b)
