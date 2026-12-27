"""Isolated identity/security reference lab. Never deploy as a production IdP.

No environment credentials, cloud SDK, external network or real user data.
The acceptance runner creates every key, account and database in a temporary
directory, then serves only on an ephemeral loopback socket.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import re
import secrets
import sqlite3
import struct
import threading
import time
from urllib.parse import parse_qs, urlencode

import jwt
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse, Response

AUDIENCE = "stellnext-lab-api"
CLIENTS = ("stellcad-lab", "stelldoc-lab")
MAX_FILE = 1024 * 1024
MAX_META = 8192
ROLES = {
    "owner": {"read", "upload", "quarantine"},
    "member": {"read", "upload"},
    "viewer": {"read"},
}
UNRESERVED = re.compile(r"[A-Za-z0-9._~-]{43,128}\Z")
IDENTIFIER = re.compile(r"[A-Za-z0-9_-]{1,80}\Z")
FILENAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._ -]{0,79}\Z")
RECOVERY_AAD = b"stellnext-lab-recovery-v1"


def now():
    return int(time.time())


def b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def unb64(data):
    return base64.urlsafe_b64decode(data + "=" * (-len(data) % 4))


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def pkce(verifier):
    return b64(hashlib.sha256(verifier.encode()).digest())


def password_hash(value, salt):
    return hashlib.scrypt(value.encode(), salt=salt, n=2**14, r=8, p=1, dklen=32)


def totp(seed, counter):
    # RFC 6238 / HOTP dynamic truncation; test-only enrollment.
    mac = hmac.new(seed, struct.pack(">Q", counter), hashlib.sha1).digest()
    off = mac[-1] & 15
    return f"{(int.from_bytes(mac[off:off+4], 'big') & 0x7fffffff) % 1000000:06d}"


def aad(*fields):
    return json.dumps(fields, separators=(",", ":"), ensure_ascii=True).encode()


def deny(code=401):
    raise HTTPException(code, "not available" if code == 404 else "request denied")


class Keyring:
    def __init__(self, keys=None, current=1):
        self.keys = keys if keys is not None else {1: AESGCM.generate_key(bit_length=256)}
        self.current = current

    def rotate(self):
        self.current = max(self.keys) + 1
        self.keys[self.current] = AESGCM.generate_key(bit_length=256)

    def encrypt(self, tenant, file_id, body):
        dek = AESGCM.generate_key(bit_length=256)
        nonce, wrap_nonce = secrets.token_bytes(12), secrets.token_bytes(12)
        ciphertext = AESGCM(dek).encrypt(nonce, body, aad("file", tenant, file_id))
        wrapped = AESGCM(self.keys[self.current]).encrypt(
            wrap_nonce, dek, aad("dek", tenant, file_id, self.current))
        return self.current, nonce, ciphertext, wrap_nonce, wrapped

    def decrypt(self, row):
        v = row["key_version"]
        dek = AESGCM(self.keys[v]).decrypt(row["wrap_nonce"], row["wrapped_dek"],
                                            aad("dek", row["tenant"], row["id"], v))
        return AESGCM(dek).decrypt(row["nonce"], row["ciphertext"],
                                   aad("file", row["tenant"], row["id"]))

    def export(self, recovery):
        nonce = secrets.token_bytes(12)
        body = json.dumps({"current": self.current,
                           "keys": {str(k): b64(v) for k, v in self.keys.items()}},
                          separators=(",", ":")).encode()
        return nonce + AESGCM(recovery).encrypt(nonce, body, RECOVERY_AAD)

    @classmethod
    def restore(cls, blob, recovery):
        body = json.loads(AESGCM(recovery).decrypt(blob[:12], blob[12:], RECOVERY_AAD))
        keys = {int(k): unb64(v) for k, v in body["keys"].items()}
        if not keys or body["current"] not in keys or any(len(k) != 32 for k in keys.values()):
            raise ValueError("invalid recovery material")
        return cls(keys, body["current"])


class Lab:
    def __init__(self, db_path, origin, keyring=None):
        if not re.fullmatch(r"http://127\.0\.0\.1:[0-9]{1,5}", origin):
            raise ValueError("loopback-only lab")
        self.origin = origin
        self.issuer = origin
        self.clients = {c: origin + "/lab/callback/" + c for c in CLIENTS}
        self.keys = keyring if keyring is not None else Keyring()
        self.signing = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        self.public = self.signing.public_key()
        self.kid = secrets.token_hex(12)
        self.db = sqlite3.connect(db_path, check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA foreign_keys=ON")
        self.lock = threading.RLock()
        self.attempts = {}
        self.ip_attempts = []
        self.dummy_salt = secrets.token_bytes(16)
        self.db.executescript("""
        CREATE TABLE IF NOT EXISTS users(
            id TEXT PRIMARY KEY, tenant TEXT NOT NULL, role TEXT NOT NULL,
            salt BLOB NOT NULL, password_hash BLOB NOT NULL, mfa BLOB NOT NULL,
            last_counter INTEGER NOT NULL DEFAULT -1, enabled INTEGER NOT NULL DEFAULT 1);
        CREATE TABLE IF NOT EXISTS idp_sessions(
            token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
            device TEXT NOT NULL, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS codes(
            code_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
            idp_hash TEXT NOT NULL REFERENCES idp_sessions(token_hash),
            client TEXT NOT NULL, redirect TEXT NOT NULL, challenge TEXT NOT NULL,
            nonce TEXT NOT NULL, expires INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS sessions(
            id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
            client TEXT NOT NULL, device TEXT NOT NULL, expires INTEGER NOT NULL,
            active INTEGER NOT NULL DEFAULT 1);
        CREATE TABLE IF NOT EXISTS refresh(
            token_hash TEXT PRIMARY KEY, sid TEXT NOT NULL REFERENCES sessions(id),
            spent INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS files(
            id TEXT PRIMARY KEY, tenant TEXT NOT NULL, owner TEXT NOT NULL,
            filename TEXT NOT NULL, mime TEXT NOT NULL, status TEXT NOT NULL,
            key_version INTEGER NOT NULL, nonce BLOB NOT NULL, ciphertext BLOB NOT NULL,
            wrap_nonce BLOB NOT NULL, wrapped_dek BLOB NOT NULL);
        """)
        # A lab restart always changes the ephemeral signing identity. Invalidate
        # restored sessions, old refresh families, SSO cookies and pending codes;
        # never resurrect credentials from a point-in-time snapshot.
        with self.db:
            self.db.execute("UPDATE sessions SET active=0")
            self.db.execute("UPDATE codes SET used=1")
            self.db.execute("UPDATE idp_sessions SET expires=0")

    def close(self):
        self.db.close()

    def seed(self, uid, tenant, role, password, mfa):
        if role not in ROLES or not IDENTIFIER.fullmatch(uid) or not IDENTIFIER.fullmatch(tenant):
            raise ValueError("invalid fixture identity")
        salt = secrets.token_bytes(16)
        with self.lock, self.db:
            self.db.execute("INSERT INTO users(id,tenant,role,salt,password_hash,mfa) VALUES(?,?,?,?,?,?)",
                            (uid, tenant, role, salt, password_hash(password, salt), mfa))

    def snapshot(self, path):
        with self.lock, sqlite3.connect(path) as target:
            self.db.backup(target)

    def _one(self, sql, *args):
        return self.db.execute(sql, args).fetchone()

    def authenticate(self, token):
        try:
            head = jwt.get_unverified_header(token)
            if head.get("typ") != "at+jwt" or head.get("kid") != self.kid:
                deny()
            claims = jwt.decode(token, self.public, algorithms=["RS256"], audience=AUDIENCE,
                                issuer=self.issuer, options={"require": ["iss", "aud", "sub", "sid",
                                "exp", "iat", "nbf", "jti", "azp", "token_use"], "strict_aud": True})
        except (jwt.PyJWTError, ValueError, TypeError):
            deny()
        if claims.get("token_use") != "access":
            deny()
        row = self._one("""SELECT s.id AS sid,s.client,s.device,s.active,s.expires,
                         u.id AS uid,u.tenant,u.role,u.enabled FROM sessions s
                         JOIN users u ON u.id=s.user_id WHERE s.id=?""", claims["sid"])
        if not row or not row["active"] or not row["enabled"] or row["expires"] <= now() \
                or row["uid"] != claims["sub"] or row["client"] != claims["azp"]:
            deny()
        return row

    def principal(self, request):
        header = request.headers.get("authorization", "")
        if not header.startswith("Bearer ") or len(header) > 8192:
            deny()
        return self.authenticate(header[7:])

    def allow(self, principal, tenant, permission):
        if principal["tenant"] != tenant:
            deny(404)
        if permission not in ROLES.get(principal["role"], set()):
            deny(403)

    def access(self, user, sid, client):
        t = now()
        return jwt.encode({"iss": self.issuer, "aud": AUDIENCE, "sub": user, "sid": sid,
                           "azp": client, "token_use": "access", "iat": t, "nbf": t,
                           "exp": t + 120, "jti": secrets.token_hex(16)},
                          self.signing, algorithm="RS256", headers={"typ": "at+jwt", "kid": self.kid})

    def id_token(self, user, client, nonce):
        t = now()
        return jwt.encode({"iss": self.issuer, "aud": client, "sub": user,
                           "nonce": nonce, "iat": t, "exp": t + 120, "amr": ["pwd", "otp"]},
                          self.signing, algorithm="RS256", headers={"typ": "JWT", "kid": self.kid})

    def new_refresh(self, sid):
        token = secrets.token_urlsafe(48)
        self.db.execute("INSERT INTO refresh(token_hash,sid) VALUES(?,?)", (digest(token), sid))
        return token

    def tokens(self, uid, sid, client, nonce=None):
        payload = {"access_token": self.access(uid, sid, client), "token_type": "Bearer",
                   "expires_in": 120, "refresh_token": self.new_refresh(sid), "scope": "openid",
                   "session_id": sid}
        if nonce is not None:
            payload["id_token"] = self.id_token(uid, client, nonce)
        return payload

    def login(self, username, password, otp, device):
        if not IDENTIFIER.fullmatch(username) or not IDENTIFIER.fullmatch(device):
            deny()
        stamp = now()
        self.ip_attempts = [x for x in self.ip_attempts if x > stamp - 60]
        attempts = [x for x in self.attempts.get(username, []) if x > stamp - 60]
        if len(attempts) >= 5 or len(self.ip_attempts) >= 20:
            deny(429)
        row = self._one("SELECT * FROM users WHERE id=?", username)
        salt = row["salt"] if row else self.dummy_salt
        checked = password_hash(password, salt)
        good_password = bool(row and row["enabled"] and hmac.compare_digest(checked, row["password_hash"]))
        counter = stamp // 30
        matches = [c for c in (counter-1, counter, counter+1)
                   if c >= 0 and row and hmac.compare_digest(totp(row["mfa"], c), otp)]
        valid = [c for c in matches if row and c > row["last_counter"]]
        if not good_password or not valid:
            self.attempts[username] = attempts + [stamp]
            self.ip_attempts.append(stamp)
            deny()
        with self.db:
            self.db.execute("UPDATE users SET last_counter=? WHERE id=?", (max(valid), username))
            value = secrets.token_urlsafe(32)
            self.db.execute("INSERT INTO idp_sessions VALUES(?,?,?,?)",
                            (digest(value), username, device, stamp + 1800))
        self.attempts.pop(username, None)
        return value

    @staticmethod
    def metadata(row):
        return {"id": row["id"], "name": row["filename"], "status": row["status"]}


async def bounded(request, limit):
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > limit:
            deny(413)
        data.extend(chunk)
    return bytes(data)


async def form(request):
    if request.headers.get("content-type", "").split(";")[0] != "application/x-www-form-urlencoded":
        deny(415)
    try:
        parts = parse_qs((await bounded(request, MAX_META)).decode("utf-8"),
                         keep_blank_values=True, strict_parsing=True, max_num_fields=12)
    except (UnicodeError, ValueError):
        deny(400)
    if any(len(v) != 1 for v in parts.values()):
        deny(400)
    return {k: v[0] for k, v in parts.items()}


def scan_file(name, mime, body):
    # Test scanner: conservative allowlist, EICAR marker, archive/macro rejection.
    # It is NOT a general malware detector or production antivirus.
    if not FILENAME.fullmatch(name) or ".." in name or not body:
        return False
    if b"EICAR-STANDARD-ANTIVIRUS-TEST-FILE" in body or body.startswith(b"PK\x03\x04"):
        return False
    if mime == "text/plain" and name.lower().endswith(".txt"):
        try:
            text = body.decode("utf-8", errors="strict")
            return not any(ord(c) < 32 and c not in "\n\r\t" for c in text)
        except UnicodeError:
            return False
    # PDF magic alone is not scanning for active content. Keep all PDF and
    # unknown formats quarantined until a real production scanning adapter.
    return False


def create_app(lab):
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

    @app.middleware("http")
    async def guard(request, call_next):
        # Only the loopback authority selected by the runner; no forwarded host.
        if request.headers.get("host") != lab.origin.removeprefix("http://"):
            return JSONResponse({"detail": "request denied"}, status_code=400)
        if request.headers.get("origin") not in (None, lab.origin):
            return JSONResponse({"detail": "request denied"}, status_code=403)
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    @app.get("/health/ready")
    def ready():
        with lab.lock:
            lab.db.execute("SELECT 1")
        return {"mode": "isolated-lab", "ready": True}

    @app.get("/.well-known/openid-configuration")
    def discovery():
        return {"issuer": lab.issuer, "authorization_endpoint": lab.origin + "/authorize",
                "token_endpoint": lab.origin + "/token", "jwks_uri": lab.origin + "/jwks",
                "response_types_supported": ["code"], "grant_types_supported": ["authorization_code", "refresh_token"],
                "code_challenge_methods_supported": ["S256"], "subject_types_supported": ["public"],
                "id_token_signing_alg_values_supported": ["RS256"], "scopes_supported": ["openid"],
                "token_endpoint_auth_methods_supported": ["none"]}

    @app.get("/jwks")
    def jwks():
        numbers = lab.public.public_numbers()
        def integer(n):
            return b64(n.to_bytes((n.bit_length() + 7) // 8, "big"))
        return {"keys": [{"kty": "RSA", "kid": lab.kid, "use": "sig", "alg": "RS256",
                          "n": integer(numbers.n), "e": integer(numbers.e)}]}

    @app.post("/lab/login")
    async def login(request: Request):
        if request.headers.get("content-type", "").split(";")[0] != "application/json":
            deny(415)
        try:
            payload = json.loads(await bounded(request, MAX_META))
        except (UnicodeError, ValueError):
            deny(400)
        expected = {"username": 80, "password": 256, "otp": 6, "device": 80}
        if not isinstance(payload, dict) or set(payload) != set(expected) or any(
                not isinstance(payload[k], str) or not 1 <= len(payload[k]) <= n
                for k, n in expected.items()) or not re.fullmatch(r"[0-9]{6}", payload["otp"]):
            deny(400)
        with lab.lock:
            cookie = lab.login(**payload)
        response = Response(status_code=204)
        # Local HTTP only. Deployed IdP MUST use Secure + HTTPS.
        response.set_cookie("lab_idp", cookie, httponly=True, samesite="strict", secure=False,
                            max_age=1800, path="/")
        return response

    @app.get("/authorize")
    def authorize(request: Request):
        keys = {"response_type", "client_id", "redirect_uri", "scope", "state", "nonce",
                "code_challenge", "code_challenge_method"}
        params = request.query_params
        if set(params.keys()) != keys or any(len(params.getlist(k)) != 1 for k in keys):
            deny(400)
        client = params["client_id"]
        if client not in lab.clients or lab.clients[client] != params["redirect_uri"] \
                or params["response_type"] != "code" or params["scope"] != "openid" \
                or params["code_challenge_method"] != "S256" \
                or not re.fullmatch(r"[A-Za-z0-9_-]{43}", params["code_challenge"]) \
                or not UNRESERVED.fullmatch(params["nonce"]) or not UNRESERVED.fullmatch(params["state"]):
            deny(400)
        cookie = request.cookies.get("lab_idp", "")
        if not cookie or len(cookie) > 128:
            deny()
        with lab.lock, lab.db:
            session = lab._one("""SELECT i.*,u.enabled FROM idp_sessions i JOIN users u ON u.id=i.user_id
                                  WHERE i.token_hash=?""", digest(cookie))
            if not session or not session["enabled"] or session["expires"] <= now():
                deny()
            code = secrets.token_urlsafe(32)
            lab.db.execute("""INSERT INTO codes(code_hash,user_id,idp_hash,client,redirect,challenge,nonce,expires)
                              VALUES(?,?,?,?,?,?,?,?)""", (digest(code), session["user_id"], digest(cookie),
                              client, params["redirect_uri"], params["code_challenge"], params["nonce"], now()+60))
        return RedirectResponse(params["redirect_uri"] + "?" + urlencode(
            {"code": code, "state": params["state"], "iss": lab.issuer}), status_code=303)

    @app.post("/token")
    async def token(request: Request):
        values = await form(request)
        client = values.get("client_id")
        if client not in lab.clients:
            deny(400)
        grant = values.get("grant_type")
        with lab.lock:
            if grant == "authorization_code":
                if set(values) != {"grant_type","client_id","code","redirect_uri","code_verifier"}:
                    deny(400)
                verifier = values["code_verifier"]
                row = lab._one("""SELECT c.*,i.device,i.expires AS login_expires,u.enabled FROM codes c
                                  JOIN idp_sessions i ON i.token_hash=c.idp_hash JOIN users u ON u.id=c.user_id
                                  WHERE c.code_hash=?""", digest(values["code"]))
                if not row or row["used"] or row["expires"] <= now() or row["login_expires"] <= now() \
                        or not row["enabled"] or client != row["client"] or values["redirect_uri"] != row["redirect"] \
                        or not UNRESERVED.fullmatch(verifier) or not hmac.compare_digest(pkce(verifier), row["challenge"]):
                    deny(400)
                with lab.db:
                    lab.db.execute("UPDATE codes SET used=1 WHERE code_hash=?", (row["code_hash"],))
                    sid = secrets.token_hex(16)
                    lab.db.execute("INSERT INTO sessions(id,user_id,client,device,expires) VALUES(?,?,?,?,?)",
                                    (sid, row["user_id"], client, row["device"], now()+3600))
                    return lab.tokens(row["user_id"], sid, client, row["nonce"])
            elif grant == "refresh_token":
                if set(values) != {"grant_type","client_id","refresh_token"}:
                    deny(400)
                row = lab._one("""SELECT r.*,s.user_id,s.client,s.active,s.expires,u.enabled FROM refresh r
                                  JOIN sessions s ON r.sid=s.id JOIN users u ON u.id=s.user_id
                                  WHERE r.token_hash=?""", digest(values["refresh_token"]))
                if not row or row["client"] != client or not row["active"] or not row["enabled"] or row["expires"] <= now():
                    deny(400)
                if row["spent"]:
                    with lab.db:
                        lab.db.execute("UPDATE sessions SET active=0 WHERE id=?", (row["sid"],))
                    deny(400)
                with lab.db:
                    lab.db.execute("UPDATE refresh SET spent=1 WHERE token_hash=?", (row["token_hash"],))
                    return lab.tokens(row["user_id"], row["sid"], client)
            deny(400)

    @app.get("/v1/me")
    def me(request: Request):
        with lab.lock:
            p = lab.principal(request)
            return {"sub": p["uid"], "tenant": p["tenant"], "role": p["role"],
                    "session_id": p["sid"], "client": p["client"]}

    @app.get("/v1/sessions")
    def sessions(request: Request):
        with lab.lock:
            p = lab.principal(request)
            rows = lab.db.execute("SELECT id,client,device FROM sessions WHERE user_id=? AND active=1 AND expires>?",
                                  (p["uid"], now())).fetchall()
            return [dict(r) for r in rows]

    @app.post("/v1/sessions/{sid}/revoke")
    def revoke(sid: str, request: Request):
        with lab.lock, lab.db:
            p = lab.principal(request)
            target = lab._one("SELECT user_id FROM sessions WHERE id=?", sid)
            if not target or target["user_id"] != p["uid"]:
                deny(404)
            lab.db.execute("UPDATE sessions SET active=0 WHERE id=?", (sid,))
        return Response(status_code=204)

    @app.get("/v1/tenants/{tenant}/files")
    def list_files(tenant: str, request: Request):
        with lab.lock:
            p = lab.principal(request)
            lab.allow(p, tenant, "read")
            rows = lab.db.execute("SELECT * FROM files WHERE tenant=? AND status='CLEAN'", (tenant,)).fetchall()
            return [lab.metadata(r) for r in rows]

    @app.post("/v1/tenants/{tenant}/files")
    async def upload(tenant: str, request: Request):
        with lab.lock:
            p = lab.principal(request)
            lab.allow(p, tenant, "upload")
        body = await bounded(request, MAX_FILE)
        name = request.headers.get("x-file-name", "")
        mime = request.headers.get("content-type", "").split(";")[0]
        if not FILENAME.fullmatch(name) or ".." in name:
            deny(400)
        status = "CLEAN" if scan_file(name, mime, body) else "QUARANTINED"
        with lab.lock, lab.db:
            # Recheck authorization after consuming potentially slow body.
            p = lab.principal(request)
            lab.allow(p, tenant, "upload")
            fid = secrets.token_hex(16)
            encrypted = lab.keys.encrypt(tenant, fid, body)
            lab.db.execute("INSERT INTO files VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                            (fid, tenant, p["uid"], name, mime, status, *encrypted))
        return JSONResponse({"id": fid, "status": status}, status_code=201 if status == "CLEAN" else 202)

    def fetch_file(request, fid):
        p = lab.principal(request)
        row = lab._one("SELECT * FROM files WHERE id=? AND tenant=?", fid, p["tenant"])
        if not row:
            deny(404)
        lab.allow(p, row["tenant"], "read")
        return p, row

    @app.get("/v1/files/{fid}")
    def get_file(fid: str, request: Request):
        with lab.lock:
            p, row = fetch_file(request, fid)
            if row["status"] != "CLEAN" and row["owner"] != p["uid"] \
                    and "quarantine" not in ROLES.get(p["role"], set()):
                deny(404)
            return lab.metadata(row)

    @app.get("/v1/files/{fid}/download")
    def download(fid: str, request: Request):
        with lab.lock:
            _, row = fetch_file(request, fid)
            if row["status"] != "CLEAN":
                deny(404)
            try:
                decrypted = lab.keys.decrypt(row)
            except (InvalidTag, KeyError, ValueError):
                deny(503)
        return Response(decrypted, media_type="application/octet-stream",
                        headers={"Content-Disposition": "attachment"})

    return app
