"""TLS and MFA recovery adapter for synthetic identities only; not a production IdP."""
from __future__ import annotations
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import ipaddress
import secrets
import socket
import ssl
import threading
import time
from pathlib import Path

import httpx
import uvicorn
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
from fastapi import HTTPException, Request

from lab import Lab, CLIENTS, create_app, bounded, totp, password_hash, IDENTIFIER


def certs(path: Path):
    """Private ephemeral CA, distinct leaf, IP SAN; never trusts global CA store."""
    now = datetime.now(timezone.utc)
    ca = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    leaf = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "G002 fixture CA")])
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "G002 fixture TLS")])
    def base(pub, name_, issuer):
        return (x509.CertificateBuilder().subject_name(name_).issuer_name(issuer)
                .public_key(pub).serial_number(x509.random_serial_number())
                .not_valid_before(now-timedelta(minutes=5)).not_valid_after(now+timedelta(hours=2)))
    ca_cert = base(ca.public_key(), name, name).add_extension(
        x509.BasicConstraints(ca=True, path_length=0), critical=True).sign(ca, hashes.SHA256())
    leaf_cert = (base(leaf.public_key(), subject, name)
                 .add_extension(x509.BasicConstraints(ca=False,path_length=None), critical=True)
                 .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]), critical=False)
                 .add_extension(x509.ExtendedKeyUsage([x509.oid.ExtendedKeyUsageOID.SERVER_AUTH]), critical=False)
                 .sign(ca, hashes.SHA256()))
    cert_path, key_path = path/"leaf.pem", path/"tls-key.pem"
    cert_path.write_bytes(leaf_cert.public_bytes(serialization.Encoding.PEM))
    key_path.touch(mode=0o600)
    key_path.write_bytes(leaf.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    ctx.load_verify_locations(cadata=ca_cert.public_bytes(serialization.Encoding.PEM).decode())
    return cert_path, key_path, ctx


class Recovery:
    """One-time, password + recovery code + new OTP fixture; issue offline, never log."""
    def __init__(self, lab):
        self.lab = lab
        self.attempts = {}
        with lab.lock, lab.db:
            lab.db.execute("CREATE TABLE IF NOT EXISTS recovery(uid TEXT PRIMARY KEY REFERENCES users(id), code_hash BLOB NOT NULL)")
    def issue_fixture(self, uid):
        code = secrets.token_urlsafe(32)
        with self.lab.lock, self.lab.db:
            self.lab.db.execute("INSERT OR REPLACE INTO recovery VALUES(?,?)", (uid, hashlib.sha256(code.encode()).digest()))
        return code
    def reset(self, uid, pw, code, seed, otp):
        lab = self.lab
        with lab.lock:
            stamp = int(time.time())
            events = [x for x in self.attempts.get(uid,[]) if x>stamp-60]
            if len(events)>=5:
                raise HTTPException(429,"request denied")
            row = lab._one("SELECT u.*, r.code_hash FROM users u JOIN recovery r ON r.uid=u.id WHERE u.id=?", uid)
            matches=[c for c in (stamp//30-1,stamp//30,stamp//30+1) if c>=0 and hmac.compare_digest(totp(seed,c),otp)]
            correct = bool(row and row["enabled"] and hmac.compare_digest(password_hash(pw,row["salt"]),row["password_hash"])
                           and hmac.compare_digest(hashlib.sha256(code.encode()).digest(),row["code_hash"]) and matches)
            if not correct:
                self.attempts[uid] = events+[stamp]
                raise HTTPException(401,"request denied")
            with lab.db:
                lab.db.execute("UPDATE users SET mfa=?,last_counter=? WHERE id=?", (seed,max(matches),uid))
                lab.db.execute("DELETE FROM recovery WHERE uid=?", (uid,))
                lab.db.execute("UPDATE sessions SET active=0 WHERE user_id=?", (uid,))
                lab.db.execute("UPDATE idp_sessions SET expires=0 WHERE user_id=?", (uid,))
                lab.db.execute("UPDATE codes SET used=1 WHERE user_id=?", (uid,))
            self.attempts.pop(uid,None)


def secure_app(lab, origin, recovery):
    """Transport adapter: canonical public issuer/JWKS/redirects; never forwards network."""
    import json
    from fastapi.responses import JSONResponse, Response
    internal = lab.origin
    lab.issuer = origin
    lab.clients = {c:origin+"/lab/callback/"+c for c in CLIENTS}
    inner = create_app(lab)
    @inner.post("/lab/recovery")
    async def reset(req: Request):
        if req.headers.get("content-type","").split(";")[0] != "application/json":
            raise HTTPException(415,"request denied")
        try:
            data = json.loads(await bounded(req,8192))
            if set(data)!={"uid","pw","code","new_seed","otp"} or any(not isinstance(v,str) for v in data.values()):
                raise ValueError()
            if not IDENTIFIER.fullmatch(data["uid"]) or not 1<=len(data["pw"])<=256 or len(data["code"])>128 or len(data["new_seed"])!=40 or len(data["otp"])!=6:
                raise ValueError()
            seed=bytes.fromhex(data["new_seed"])
        except (ValueError,TypeError,AttributeError):
            raise HTTPException(400,"request denied")
        recovery.reset(data["uid"],data["pw"],data["code"],seed,data["otp"])
        return Response(status_code=204)

    async def app(scope, receive, send):
        if scope["type"] != "http":
            return await inner(scope,receive,send)
        headers = dict(scope["headers"])
        if scope["scheme"]!="https" or headers.get(b"host")!=origin.split("://")[1].encode() or headers.get(b"origin") not in (None,origin.encode()):
            return await JSONResponse({"detail":"request denied"},status_code=400)(scope,receive,send)
        if scope["path"]=="/.well-known/openid-configuration" and scope["method"]=="GET":
            return await JSONResponse({"issuer":origin,"authorization_endpoint":origin+"/authorize","token_endpoint":origin+"/token",
                "jwks_uri":origin+"/jwks","response_types_supported":["code"],"grant_types_supported":["authorization_code","refresh_token"],
                "code_challenge_methods_supported":["S256"],"subject_types_supported":["public"],"id_token_signing_alg_values_supported":["RS256"],
                "scopes_supported":["openid"],"token_endpoint_auth_methods_supported":["none"]},
                headers={"Cache-Control":"no-store"})(scope,receive,send)
        # Reuse existing local guard after validating canonical TLS transport.
        scope={**scope, "headers":[(k,internal.encode() if k==b"origin" else v) for k,v in scope["headers"]]}
        async def protected_send(msg):
            if msg["type"]=="http.response.start":
                out=[]
                for k,v in msg["headers"]:
                    if k.lower()==b"set-cookie" and b"; secure" not in v.lower():
                        v+=b"; Secure"
                    out.append((k,v))
                out += [(b"strict-transport-security",b"max-age=86400"),(b"referrer-policy",b"no-referrer")]
                msg={**msg,"headers":out}
            await send(msg)
        return await inner(scope,receive,protected_send)
    return app


@contextmanager
def running_tls(path: Path):
    cert,key,ctx=certs(path)
    sock=socket.socket(socket.AF_INET,socket.SOCK_STREAM)
    sock.bind(("127.0.0.1",0)); sock.listen(128)
    port=sock.getsockname()[1]
    origin=f"https://127.0.0.1:{port}"
    lab=Lab(path/"fixture.sqlite",f"http://127.0.0.1:{port}")
    recovery=Recovery(lab)
    server=uvicorn.Server(uvicorn.Config(secure_app(lab,origin,recovery),host="127.0.0.1",port=port,
        ssl_certfile=str(cert),ssl_keyfile=str(key),access_log=False,log_level="critical",lifespan="off",proxy_headers=False,server_header=False))
    thread=threading.Thread(target=server.run,kwargs={"sockets":[sock]},daemon=True)
    thread.start()
    try:
        deadline=time.monotonic()+10
        while not server.started and time.monotonic()<deadline: time.sleep(.02)
        if not server.started: raise RuntimeError("TLS fixture start failed")
        with httpx.Client(base_url=origin,verify=ctx,trust_env=False,timeout=8) as client:
            assert client.get("/health/ready").status_code==200
        yield lab,recovery,origin,ctx
    finally:
        server.should_exit=True
        thread.join(10)
        lab.close();sock.close()
        if thread.is_alive(): raise RuntimeError("TLS fixture stop failed")
