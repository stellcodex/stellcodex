#!/usr/bin/env python3
"""G-002 real loopback HTTP acceptance; no cloud, real account or imported secret."""
from __future__ import annotations

import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import datetime, timezone
import hashlib
import importlib.metadata
import json
from pathlib import Path
import re
import secrets
import shutil
import socket
import tempfile
import threading
import time
from urllib.parse import parse_qs, urlparse
from unittest.mock import patch

import httpx
import jwt
import uvicorn
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from lab import AUDIENCE, CLIENTS, MAX_FILE, Lab, Keyring, create_app, pkce, totp

ROOT = Path(__file__).resolve().parent


def check(value, message):
    if not value:
        raise AssertionError(message)


class Report:
    def __init__(self):
        self.records = []
        self.secrets = []

    def record(self, name, criterion, result, details):
        check(result, name)
        self.records.append({"test": name, "criterion": criterion, "result": "PASS", "details": details})

    def remember(self, *values):
        self.secrets.extend(v for v in values if isinstance(v, str) and len(v) >= 12)

    def source_scan(self, data, label):
        # Targeted redacted artifact scan; not a replacement for Gitleaks/SCA.
        patterns = [
            rb"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----",
            rb"(?:AKIA|ASIA)[A-Z0-9]{16}",
            rb"gh[pousr]_[A-Za-z0-9]{20,}",
            rb"eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}",
            rb"""(?im)^\s*(?:api_key|jwt_secret|client_secret|private_key|password)\s*=\s*["'][^"']{12,}["']""",
        ]
        check(not any(re.search(p, data) for p in patterns), f"secret pattern in {label}")
        check(not any(v.encode() in data for v in self.secrets), f"generated credential in {label}")


@contextmanager
def loopback_only():
    """Process-local egress guard for this acceptance harness (not OS firewall)."""
    stats = {"loopback_connect_calls": 0, "blocked_non_loopback_attempts": 0}
    original_connect = socket.socket.connect
    original_connect_ex = socket.socket.connect_ex
    original_getaddrinfo = socket.getaddrinfo

    def checked_address(sock, address):
        if sock.family == socket.AF_UNIX:
            return
        if sock.family != socket.AF_INET or not isinstance(address, tuple) or address[0] != "127.0.0.1":
            stats["blocked_non_loopback_attempts"] += 1
            raise PermissionError("lab network boundary")
        stats["loopback_connect_calls"] += 1

    def connect(sock, address):
        checked_address(sock, address)
        return original_connect(sock, address)

    def connect_ex(sock, address):
        checked_address(sock, address)
        return original_connect_ex(sock, address)

    def resolve(host, *args, **kwargs):
        if host not in ("127.0.0.1", b"127.0.0.1", None):
            stats["blocked_non_loopback_attempts"] += 1
            raise PermissionError("lab DNS boundary")
        return original_getaddrinfo(host, *args, **kwargs)

    with patch.object(socket.socket, "connect", connect), patch.object(socket.socket, "connect_ex", connect_ex), \
            patch.object(socket, "getaddrinfo", resolve):
        yield stats


@contextmanager
def running(db, keyring=None):
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.bind(("127.0.0.1", 0))
    sock.listen(128)
    port = sock.getsockname()[1]
    origin = f"http://127.0.0.1:{port}"
    lab = Lab(db, origin, keyring)
    server = uvicorn.Server(uvicorn.Config(create_app(lab), host="127.0.0.1", port=port,
                                          access_log=False, log_level="critical", lifespan="off",
                                          proxy_headers=False, server_header=False))
    thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
    thread.start()
    try:
        deadline = time.monotonic() + 10
        while not server.started and time.monotonic() < deadline:
            time.sleep(0.02)
        check(server.started, "local HTTP service failed to start")
        with httpx.Client(base_url=origin, trust_env=False, timeout=5) as client:
            check(client.get("/health/ready").json() == {"mode": "isolated-lab", "ready": True}, "health")
        yield lab, origin
    finally:
        server.should_exit = True
        thread.join(10)
        check(not thread.is_alive(), "temporary service did not stop")
        lab.close()
        sock.close()


def fixture(lab, report, uid, tenant, role):
    pw = secrets.token_urlsafe(32)
    mfa = secrets.token_bytes(20)
    lab.seed(uid, tenant, role, pw, mfa)
    report.remember(pw, mfa.hex())
    return {"username": uid, "password": pw, "mfa": mfa}


def client(origin):
    return httpx.Client(base_url=origin, trust_env=False, timeout=8, follow_redirects=False)


def login(browser, user, device, counter=None, otp=None, password=None):
    code = otp if otp is not None else totp(user["mfa"], counter if counter is not None else int(time.time())//30)
    return browser.post("/lab/login", json={"username": user["username"], "password": password or user["password"],
                                           "otp": code, "device": device})


def auth_params(origin, app):
    verifier = secrets.token_urlsafe(48)
    state = secrets.token_urlsafe(32)
    nonce = secrets.token_urlsafe(32)
    return {"response_type": "code", "scope": "openid", "client_id": app,
            "redirect_uri": origin + "/lab/callback/" + app, "state": state,
            "nonce": nonce, "code_challenge": pkce(verifier), "code_challenge_method": "S256"}, verifier


def authorize(browser, params):
    resp = browser.get("/authorize", params=params)
    check(resp.status_code == 303, "authorization did not redirect")
    loc = urlparse(resp.headers["location"])
    check(loc._replace(query="").geturl() == params["redirect_uri"], "redirect mismatch")
    q = parse_qs(loc.query)
    check(q["state"] == [params["state"]] and q["iss"] == [params["redirect_uri"].split("/lab/")[0]],
          "client rejected state/issuer")
    return q["code"][0]


def token_request(browser, params, code, verifier):
    return browser.post("/token", data={"grant_type": "authorization_code", "client_id": params["client_id"],
                                        "redirect_uri": params["redirect_uri"], "code": code,
                                        "code_verifier": verifier})


def verify_id(browser, value, app, nonce, origin):
    jwks = browser.get("/jwks").json()["keys"]
    header = jwt.get_unverified_header(value)
    check(header["alg"] == "RS256" and header["typ"] == "JWT", "ID header")
    keys = [k for k in jwks if k.get("kid") == header.get("kid") and k.get("alg") == "RS256"]
    check(len(keys) == 1, "JWKS key selection")
    public = jwt.algorithms.RSAAlgorithm.from_jwk(json.dumps(keys[0]))
    claims = jwt.decode(value, public, algorithms=["RS256"], issuer=origin, audience=app,
                        options={"require": ["iss", "sub", "aud", "exp", "iat", "nonce", "amr"],
                                 "strict_aud": True})
    check(claims["nonce"] == nonce and claims["amr"] == ["pwd", "otp"], "nonce or MFA claim mismatch")
    return claims


def exchange(browser, origin, app, report, exercise=False):
    params, verifier = auth_params(origin, app)
    code = authorize(browser, params)
    report.remember(code, verifier, params["nonce"], params["state"])
    if exercise:
        wrong = token_request(browser, params, code, secrets.token_urlsafe(48))
        report.record("pkce_wrong_verifier", "C01", wrong.status_code == 400, "wrong verifier rejected")
    reply = token_request(browser, params, code, verifier)
    check(reply.status_code == 200, "token exchange failed")
    tokens = reply.json()
    report.remember(tokens["access_token"], tokens["refresh_token"], tokens["id_token"])
    claims = verify_id(browser, tokens["id_token"], app, params["nonce"], origin)
    if exercise:
        report.record("authorization_code_replay", "C01",
                      token_request(browser, params, code, verifier).status_code == 400, "one-time code")
        try:
            verify_id(browser, tokens["id_token"], app, secrets.token_urlsafe(32), origin)
        except AssertionError:
            report.record("id_nonce_validation", "C01", True, "client rejects mismatched nonce")
        else:
            raise AssertionError("nonce mismatch accepted")
    return tokens, claims


def bearer(tokens):
    return {"Authorization": "Bearer " + tokens["access_token"]}


def refresh(browser, app, tokens):
    return browser.post("/token", data={"grant_type": "refresh_token", "client_id": app,
                                        "refresh_token": tokens["refresh_token"]})


def upload(browser, token, tenant, name, body, mime="text/plain"):
    return browser.post("/v1/tenants/" + tenant + "/files", content=body,
                        headers={**bearer(token), "Content-Type": mime, "X-File-Name": name})


def code_status(response, value, name):
    check(response.status_code == value, f"{name}: unexpected status {response.status_code}")
    return response


def main(report_path, network):
    started = datetime.now(timezone.utc)
    report = Report()
    limits = {"cross_tenant_attempts": 100, "max_file_bytes": MAX_FILE,
              "compute_resources_created": 0, "external_paid_api_calls": 0,
              "cloud_changes": 0, "budget_currency_usd": 0}
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        try:
            # RFC 5737 documentation address; the guard rejects before any connect.
            probe.connect(("192.0.2.1", 9))
        except PermissionError:
            report.record("non_loopback_egress_blocked", "C03", True, "guard rejected before socket connect")
        else:
            raise AssertionError("non-loopback egress guard did not fail")
    with tempfile.TemporaryDirectory(prefix="stellnext-g002-") as tmp:
        tmp = Path(tmp)
        base_db = tmp/"active.sqlite"
        recovery_key = AESGCM.generate_key(bit_length=256)
        report.remember(recovery_key.hex())
        body_v1 = ("isolated-fixture-" + secrets.token_hex(16)).encode()
        body_v2 = ("rotated-fixture-" + secrets.token_hex(16)).encode()
        with running(base_db) as (lab, origin):
            owner = fixture(lab, report, "fixture-owner", "tenant-alpha", "owner")
            other = fixture(lab, report, "fixture-other", "tenant-beta", "owner")
            viewer = fixture(lab, report, "fixture-viewer", "tenant-alpha", "viewer")
            recovery_user = fixture(lab, report, "fixture-recovery", "tenant-alpha", "member")
            with client(origin) as a, client(origin) as b, client(origin) as attacker, client(origin) as v:
                discovered = a.get("/.well-known/openid-configuration").json()
                report.record("discovery", "C01", discovered["issuer"] == origin and discovered["code_challenge_methods_supported"] == ["S256"], "local IdP, separate OAuth clients")
                counter=int(time.time())//30
                valid_codes={totp(owner["mfa"], counter+i) for i in (-1,0,1)}
                bad=next(f"{n:06d}" for n in range(10) if f"{n:06d}" not in valid_codes)
                report.record("mfa_wrong_code", "C03", login(a, owner, "device-a", otp=bad).status_code == 401, "wrong second factor rejected")
                report.record("mfa_wrong_password", "C03", login(a,owner,"device-a",counter=counter-1,password=secrets.token_urlsafe(32)).status_code==401,"correct OTP alone is insufficient")
                first=login(a,owner,"device-a",counter=counter-1)
                report.record("mfa_valid_login", "C03", first.status_code==204 and "httponly" in first.headers["set-cookie"].lower(), "password + TOTP; HttpOnly local cookie")
                report.record("mfa_replay_rejected", "C03", login(b,owner,"device-b",counter=counter-1).status_code==401, "same TOTP counter rejected")
                code_status(login(b,owner,"device-b",counter=counter),204,"second device login")
                params,_=auth_params(origin,CLIENTS[0])
                bad_redirect={**params,"redirect_uri":"http://127.0.0.1:1/not-registered"}
                report.record("redirect_allowlist", "C01", a.get("/authorize",params=bad_redirect).status_code==400, "nonregistered redirect rejected")
                cad, cad_id=exchange(a,origin,CLIENTS[0],report,exercise=True)
                doc, doc_id=exchange(a,origin,CLIENTS[1],report)
                report.record("sso_two_apps_one_login", "C01", cad_id["sub"]==doc_id["sub"]==owner["username"], "CAD and Doc distinct aud/client using same IdP cookie")
                second,_=exchange(b,origin,CLIENTS[0],report)
                cad_me=a.get("/v1/me",headers=bearer(cad)).json()
                report.record("two_device_sessions", "C01", cad_me["sub"]==b.get("/v1/me",headers=bearer(second)).json()["sub"] and cad["session_id"]!=second["session_id"], "same user, independent device sessions")
                report.record("id_token_not_access", "C02", a.get("/v1/me",headers={"Authorization":"Bearer "+cad["id_token"]}).status_code==401, "ID token cannot access API")
                parts=cad["access_token"].split(".")
                parts[-1]=("A" if parts[-1][0]!="A" else "B")+parts[-1][1:]
                report.record("tampered_jwt", "C02", a.get("/v1/me",headers={"Authorization":"Bearer "+".".join(parts)}).status_code==401, "signature tampering rejected")
                auth_claims=jwt.decode(cad["access_token"],options={"verify_signature":False})
                for name,changed in [("wrong_issuer",{"iss":"http://127.0.0.1:1"}),("wrong_audience",{"aud":"not-this-resource"}),("expired",{"exp":int(time.time())-1})]:
                    wrong_token=jwt.encode({**auth_claims,**changed},lab.signing,algorithm="RS256",headers={"typ":"at+jwt","kid":lab.kid})
                    report.remember(wrong_token)
                    report.record("jwt_"+name,"C02",a.get("/v1/me",headers={"Authorization":"Bearer "+wrong_token}).status_code==401,"validly signed but invalid claims rejected")
                report.record("foreign_origin", "C02", a.post("/v1/sessions/"+second["session_id"]+"/revoke",headers={**bearer(cad),"Origin":"http://127.0.0.1:1"}).status_code==403, "foreign Origin denied")
                report.record("refresh_client_binding","C01",refresh(a,CLIENTS[0],doc).status_code==400,"other registered client cannot exchange this refresh token")
                rotated=code_status(refresh(a,CLIENTS[1],doc),200,"refresh").json()
                report.remember(rotated["access_token"],rotated["refresh_token"])
                report.record("refresh_rotation", "C01", rotated["refresh_token"]!=doc["refresh_token"] and a.get("/v1/me",headers=bearer(rotated)).status_code==200, "new refresh/access token accepted")
                report.record("refresh_replay_family_revoked","C01",refresh(a,CLIENTS[1],doc).status_code==400 and a.get("/v1/me",headers=bearer(rotated)).status_code==401 and refresh(a,CLIENTS[1],rotated).status_code==400, "old refresh replay revokes its session family")
                race,_=exchange(a,origin,CLIENTS[1],report)
                def race_refresh():
                    with client(origin) as c:
                        res=refresh(c,CLIENTS[1],race)
                        return res.status_code,res.json()
                with ThreadPoolExecutor(max_workers=2) as pool:
                    race_results=list(pool.map(lambda _:race_refresh(),range(2)))
                check(sorted(status for status,_ in race_results)==[200,400],"concurrent refresh results")
                winner=next(body for status,body in race_results if status==200)
                report.remember(winner["access_token"],winner["refresh_token"])
                report.record("refresh_concurrent_reuse","C01",a.get("/v1/me",headers=bearer(winner)).status_code==401,"one rotation, replay revokes family; concurrent requests cannot duplicate valid session")
                report.record("device_revocation","C01",a.post("/v1/sessions/"+second["session_id"]+"/revoke",headers=bearer(cad)).status_code==204 and b.get("/v1/me",headers=bearer(second)).status_code==401 and refresh(b,CLIENTS[0],second).status_code==400 and a.get("/v1/me",headers=bearer(cad)).status_code==200, "device B revoked; device A continues")
                code_status(login(attacker,other,"device-other"),204,"second tenant login")
                attack,_=exchange(attacker,origin,CLIENTS[0],report)
                code_status(login(v,viewer,"device-viewer"),204,"viewer login")
                view,_=exchange(v,origin,CLIENTS[1],report)
                clean=code_status(upload(a,cad,"tenant-alpha","alpha.txt",body_v1),201,"clean upload").json()["id"]
                report.record("encrypted_download_roundtrip", "C02", a.get("/v1/files/"+clean+"/download",headers=bearer(cad)).content==body_v1, "byte-exact encrypted storage roundtrip")
                report.record("rbac_viewer", "C02", v.get("/v1/files/"+clean+"/download",headers=bearer(view)).content==body_v1 and upload(v,view,"tenant-alpha","denied.txt",b"no").status_code==403, "viewer read-only")
                eicar=b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"
                quarantined=code_status(upload(a,cad,"tenant-alpha","scanner.txt",eicar),202,"quarantine EICAR").json()["id"]
                report.record("quarantine_download_denied", "C02", a.get("/v1/files/"+quarantined+"/download",headers=bearer(cad)).status_code==404 and v.get("/v1/files/"+quarantined,headers=bearer(view)).status_code==404 and all(item["id"]!=quarantined for item in a.get("/v1/tenants/tenant-alpha/files",headers=bearer(cad)).json()), "EICAR fixture quarantined, no download/list leak")
                report.record("file_guard", "C02", upload(a,cad,"tenant-alpha","../escape.txt",b"text").status_code==400 and upload(a,cad,"tenant-alpha","big.txt",b"x"*(MAX_FILE+1)).status_code==413 and upload(a,cad,"tenant-alpha","archive.zip",b"PK\x03\x04fixture","application/zip").status_code==202 and upload(a,cad,"tenant-alpha","fake.pdf",b"text","application/pdf").status_code==202, "path traversal and size rejected; archive and unsupported PDF quarantined")
                before=lab.db.execute("SELECT COUNT(*) FROM files").fetchone()[0]
                attempts=[]
                for _ in range(20):
                    attempts.extend([
                        attacker.get("/v1/files/"+clean,headers=bearer(attack)).status_code,
                        attacker.get("/v1/files/"+clean+"/download",headers=bearer(attack)).status_code,
                        attacker.get("/v1/tenants/tenant-alpha/files",headers=bearer(attack)).status_code,
                        upload(attacker,attack,"tenant-alpha","foreign.txt",b"foreign").status_code,
                        attacker.post("/v1/sessions/"+cad["session_id"]+"/revoke",headers=bearer(attack)).status_code,
                    ])
                denied=sum(x in (403,404) for x in attempts)
                report.record("cross_tenant_100_real_http", "C02", len(attempts)==100 and denied==100 and lab.db.execute("SELECT COUNT(*) FROM files").fetchone()[0]==before and a.get("/v1/me",headers=bearer(cad)).status_code==200, "100 denied / 100, no file or session side effects")
                limits["cross_tenant_denied"]=denied
                limits["unauthorized_access"]=len(attempts)-denied
                limits["cross_tenant_status_counts"]={str(k):v for k,v in Counter(attempts).items()}
                with lab.lock:
                    row=lab._one("SELECT * FROM files WHERE id=?",clean)
                    report.record("ciphertext_not_plaintext", "C02", body_v1 not in row["ciphertext"] and len(row["wrapped_dek"])==48, "AES-256-GCM, wrapped per-file DEK")
                    modified=dict(row)
                    modified["ciphertext"]=bytes([row["ciphertext"][0]^1])+row["ciphertext"][1:]
                    try:
                        lab.keys.decrypt(modified)
                    except InvalidTag:
                        report.record("aead_tamper_rejected", "C02", True, "authentication tag fails closed")
                    else:
                        raise AssertionError("tampered ciphertext accepted")
                    lab.keys.rotate()
                clean2=code_status(upload(a,cad,"tenant-alpha","rotated.txt",body_v2),201,"rotate upload").json()["id"]
                report.record("key_rotation_old_and_new", "C02", a.get("/v1/files/"+clean+"/download",headers=bearer(cad)).content==body_v1 and a.get("/v1/files/"+clean2+"/download",headers=bearer(cad)).content==body_v2, "old and new key versions decrypt")
                with lab.lock:
                    backup=lab.keys.export(recovery_key)
                    (tmp/"keyring.encrypted").write_bytes(backup)
                    original_keys=list(lab.keys.keys.values())
                    check(not any(x in backup for x in original_keys),"plaintext key in recovery bundle")
                for index,key in enumerate(original_keys):
                    report.remember(key.hex())
                for name, blob, key in [("wrong_key", backup, AESGCM.generate_key(bit_length=256)),("tampered_bundle",backup[:-1]+bytes([backup[-1]^1]),recovery_key)]:
                    try:
                        Keyring.restore(blob,key)
                    except InvalidTag:
                        report.record("recovery_"+name,"C02",True,"authenticated recovery rejects invalid input")
                    else:
                        raise AssertionError("key recovery accepted invalid input")
                lab.snapshot(tmp/"db.snapshot")
                late=code_status(upload(a,cad,"tenant-alpha","after-snapshot.txt",b"after"),201,"late mutation").json()["id"]
                prior_token=cad.copy()
        restored=Keyring.restore((tmp/"keyring.encrypted").read_bytes(),recovery_key)
        shutil.copyfile(tmp/"db.snapshot",tmp/"restored.sqlite")
        with running(tmp/"restored.sqlite",restored) as (recovered, origin):
            with client(origin) as fresh:
                report.record("old_signer_token_rejected", "C03", fresh.get("/v1/me",headers=bearer(prior_token)).status_code==401, "new ephemeral issuer/signing key; prior JWT rejected")
                report.record("restore_old_refresh_revoked", "C01", refresh(fresh,CLIENTS[0],prior_token).status_code==400, "restored old refresh family cannot mint tokens")
                code_status(login(fresh,recovery_user,"device-recovery"),204,"restored login")
                rt,_=exchange(fresh,origin,CLIENTS[1],report)
                report.record("key_restore_real_http", "C02", fresh.get("/v1/files/"+clean+"/download",headers=bearer(rt)).content==body_v1 and fresh.get("/v1/files/"+clean2+"/download",headers=bearer(rt)).content==body_v2, "encrypted snapshot restored to new service, both versions byte-exact")
                report.record("rollback_snapshot", "C03", fresh.get("/v1/files/"+late,headers=bearer(rt)).status_code==404 and fresh.get("/v1/me",headers=bearer(rt)).status_code==200, "post-backup mutation absent; new instance healthy")
    # Only lab sources; actual production repo/config/vault are intentionally untouched.
    source_files=["lab.py","run_acceptance.py","requirements.txt","README.md"]
    source_hashes={}
    for name in source_files:
        path=ROOT/name
        content=path.read_bytes()
        report.source_scan(content,name)
        source_hashes[name]=hashlib.sha256(content).hexdigest()
    try:
        report.source_scan(("jwt_secret=" + repr("fixture-" + secrets.token_hex(12))).encode(), "synthetic detector test")
    except AssertionError:
        report.record("secret_detector_negative_fixture","C03",True,"synthetic credential assignment rejected without logging it")
    else:
        raise AssertionError("secret scanner accepted test fixture")
    report.record("targeted_secret_scan","C03",True,"lab source + generated credential search; no matching secrets")
    limits.update(network)
    report.record("zero_cloud_cost","C03",network["loopback_connect_calls"]>0 and network["blocked_non_loopback_attempts"]==1,"only loopback connects observed; one synthetic external attempt blocked before connection; no paid resource requested")
    payload={"goal":"G-002","environment":"isolated-staging-local-loopback","started_at":started.isoformat(),
             "finished_at":datetime.now(timezone.utc).isoformat(),"duration_seconds":round((datetime.now(timezone.utc)-started).total_seconds(),3),
             "test_count":len(report.records),"passed":len(report.records),"metrics":limits,"tests":report.records,
             "source_sha256":source_hashes,
             "dependencies":{p:importlib.metadata.version(p) for p in ("fastapi","uvicorn","PyJWT","cryptography","httpx")},
             "limitations":["test identity provider, not certified/production OIDC", "HTTP loopback only; production TLS and mature IdP required", "quarantine uses conservative test scanner, not antivirus", "local SQLite and temporary keys, not production DB/KMS/vault", "targeted secret scan, not full SCA or external security audit", "production cutover and final owner approval not performed"]}
    encoded=(json.dumps(payload,ensure_ascii=False,indent=2)+"\n").encode()
    report.source_scan(encoded,"redacted report")
    if report_path:
        Path(report_path).write_bytes(encoded)
    print(json.dumps({"tests":payload["test_count"],"passed":payload["passed"],"metrics":limits,
                      "report_sha256":hashlib.sha256(encoded).hexdigest()},indent=2))
    return 0



if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--report",type=Path)
    args=parser.parse_args()
    with loopback_only() as network:
        raise SystemExit(main(args.report, network))
