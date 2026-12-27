#!/usr/bin/env python3
"""Real isolated TLS, parser, key management and evidence run; no paid resources."""
from __future__ import annotations
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,timezone
import hashlib
import io
import json
from pathlib import Path
import secrets
import socket
import ssl
import sys
import tempfile
import time

import httpx
import ezdxf
from pypdf import PdfWriter
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from run_acceptance import Report,loopback_only,fixture,login,exchange,bearer,refresh,upload
from lab import CLIENTS,totp
from secure_lab import running_tls
from file_policy import parse,quarantine,clamav,MAX_FILE
from data_security import Vault
from dependency_security import inventory,scan_bytes,scan_tree,vuln_decision,write_json


def run(output):
    started=datetime.now(timezone.utc)
    output.mkdir(parents=True,exist_ok=True)
    cases=[]
    fixture_report=Report()
    status_counts={}
    generated=[]
    def test(name,group,result):
        cases.append({"test":name,"group":group,"result":"PASS" if result else "FAIL"})
        if not result:raise AssertionError(name)
    def rejects(fn,exceptions):
        try:fn()
        except exceptions:return True
        return False

    with tempfile.TemporaryDirectory(prefix="g002-secure-") as tmp,loopback_only() as network:
        root=Path(tmp)
        with running_tls(root) as (lab,recovery,origin,ctx):
            user=fixture(lab,fixture_report,"owner_a","tenant_a","owner")
            other=fixture(lab,fixture_report,"owner_b","tenant_b","owner")
            generated.extend([user["password"].encode(),other["password"].encode(),user["mfa"].hex().encode(),other["mfa"].hex().encode()])
            def client(verify=ctx):
                return httpx.Client(base_url=origin,verify=verify,trust_env=False,timeout=10,follow_redirects=False)
            with client() as a,client() as b:
                with client(ssl.create_default_context()) as no_trust:
                    test("untrusted_ca_refused","TLS",rejects(lambda:no_trust.get("/health/ready"),httpx.ConnectError))
                with socket.create_connection(("127.0.0.1",int(origin.rsplit(":",1)[1])),timeout=5) as raw:
                    with ctx.wrap_socket(raw,server_hostname="127.0.0.1") as ssl_sock:
                        test("tls_negotiated_version","TLS",ssl_sock.version() in {"TLSv1.2","TLSv1.3"})
                h=a.get("/health/ready")
                test("verified_local_https","TLS",h.status_code==200 and h.headers.get("strict-transport-security")=="max-age=86400")
                disc=a.get("/.well-known/openid-configuration").json()
                test("canonical_https_discovery","TLS",disc["issuer"]==origin and all(disc[k].startswith(origin+"/") for k in ("authorization_endpoint","token_endpoint","jwks_uri")))
                test("foreign_origin_denied","TLS",a.get("/health/ready",headers={"Origin":"https://example.invalid"}).status_code==400)
                response=login(a,user,"device_a")
                cookie=response.headers.get("set-cookie","").lower()
                test("secure_mfa_cookie","MFA",response.status_code==204 and all(s in cookie for s in ("secure","httponly","samesite=strict")))
                tokens,claims=exchange(a,origin,CLIENTS[0],fixture_report)
                second,claims2=exchange(a,origin,CLIENTS[1],fixture_report)
                test("tls_oidc_two_clients","TLS",claims["iss"]==origin and claims2["sub"]==claims["sub"] and claims2["aud"]!=claims["aud"])
                test("tls_api_access","TLS",a.get("/v1/me",headers=bearer(tokens)).status_code==200)
                test("other_tenant_login","MFA",login(b,other,"device_b").status_code==204)
                bt,_=exchange(b,origin,CLIENTS[0],fixture_report)
                upload_resp=upload(a,tokens,"tenant_a","fixture.txt",b"fixture only")
                test("tenant_file_created","LOAD",upload_resp.status_code==201)
                fid=upload_resp.json()["id"]
                paths=["/v1/files/"+fid,"/v1/files/"+fid+"/download","/v1/tenants/tenant_a/files"]
                started_load=time.monotonic()
                def request(i):
                    if i%2==0:
                        return b.get(paths[(i//2)%len(paths)],headers=bearer(bt)).status_code
                    return a.get("/v1/me",headers=bearer(tokens)).status_code
                with ThreadPoolExecutor(max_workers=8) as pool:
                    result=list(pool.map(request,range(200)))
                latency=round(time.monotonic()-started_load,3)
                status_counts={str(x):y for x,y in Counter(result).items()}
                test("100_foreign_100_valid_parallel","LOAD",result[::2]==[404]*100 and result[1::2]==[200]*100)
                code=recovery.issue_fixture(user["username"]);generated.append(code.encode())
                new_seed=secrets.token_bytes(20);generated.append(new_seed.hex().encode())
                payload={"uid":user["username"],"pw":user["password"],"code":code,"new_seed":new_seed.hex(),"otp":totp(new_seed,int(time.time())//30)}
                wrong={**payload,"code":secrets.token_urlsafe(32)}
                test("recovery_wrong_code_denied","MFA",a.post("/lab/recovery",json=wrong).status_code==401)
                test("recovery_wrong_password_denied","MFA",a.post("/lab/recovery",json={**payload,"pw":secrets.token_urlsafe(32)}).status_code==401)
                bad={**payload,"otp":str((int(payload["otp"])+1)%1000000).zfill(6)}
                test("recovery_new_otp_proof","MFA",a.post("/lab/recovery",json=bad).status_code==401)
                payload["otp"]=totp(new_seed,int(time.time())//30)
                response=a.post("/lab/recovery",json=payload)
                test("recovery_success","MFA",response.status_code==204)
                test("recovery_code_one_time","MFA",a.post("/lab/recovery",json=payload).status_code==401)
                test("old_tokens_and_refresh_revoked","MFA",a.get("/v1/me",headers=bearer(tokens)).status_code==401 and a.get("/v1/me",headers=bearer(second)).status_code==401 and refresh(a,CLIENTS[0],tokens).status_code==400)
                test("other_tenant_session_preserved","MFA",b.get("/v1/me",headers=bearer(bt)).status_code==200)
                new_user={**user,"mfa":new_seed}
                test("old_mfa_denied","MFA",login(a,user,"device_a").status_code==401)
                test("new_mfa_login","MFA",login(a,new_user,"device_a",counter=int(time.time())//30+1).status_code==204)
                new_token,_=exchange(a,origin,CLIENTS[0],fixture_report)
                test("new_session_after_recovery","MFA",a.get("/v1/me",headers=bearer(new_token)).status_code==200)
                for _ in range(4):a.post("/lab/recovery",json=wrong)
                test("recovery_rate_limit","MFA",a.post("/lab/recovery",json=wrong).status_code==429)

        # Real PDF/DXF parser tests in independent subprocess, with OS syscall denial.
        b=io.BytesIO();w=PdfWriter();w.add_blank_page(72,72);w.write(b);pdf=b.getvalue()
        b=io.BytesIO();w=PdfWriter();w.add_blank_page(72,72);w.add_js("app.alert('fixture')");w.write(b);active=b.getvalue()
        doc=ezdxf.new();doc.modelspace().add_line((0,0),(1,1));s=io.StringIO();doc.write(s);dxf=s.getvalue().encode()
        test("os_socket_filter","FILES",parse("probe",b"fixture"))
        test("real_pdf_parser","FILES",parse("pdf",pdf))
        test("active_pdf_rejected","FILES",not parse("pdf",active))
        test("corrupt_pdf_rejected","FILES",not parse("pdf",b"%PDF-1.4 fixture"))
        test("real_dxf_parser","FILES",parse("dxf",dxf))
        test("corrupt_dxf_rejected","FILES",not parse("dxf",b"not dxf"))
        fake_clean=lambda _: "CLEAN"
        test("scanner_unavailable_fail_closed","FILES",quarantine("fixture.pdf",pdf,lambda _:"UNKNOWN")=="QUARANTINED")
        def unavailable(_):raise OSError("fixture scanner failure")
        test("scanner_exception_fail_closed","FILES",quarantine("fixture.txt",b"fixture",unavailable)=="QUARANTINED")
        test("scanner_infected_fail_closed","FILES",quarantine("fixture.txt",b"fixture",lambda _:"INFECTED")=="QUARANTINED")
        test("parser_and_fixture_scanner_contract","FILES",quarantine("fixture.pdf",pdf,fake_clean)=="CLEAN" and quarantine("fixture.dxf",dxf,fake_clean)=="CLEAN")
        test("active_quarantine_contract","FILES",quarantine("fixture.pdf",active,fake_clean)=="QUARANTINED")
        test("size_and_path_limits","FILES",quarantine("fixture.txt",b"x"*(MAX_FILE+1),fake_clean)=="QUARANTINED" and quarantine("../fixture.txt",b"x",fake_clean)=="QUARANTINED")
        av=clamav(b"safe synthetic scanner fixture")
        test("actual_av_status_honest","FILES", av in {"CLEAN","INFECTED","UNKNOWN"} and (av=="CLEAN" or quarantine("fixture.txt",b"safe synthetic scanner fixture")=="QUARANTINED"))

        v=Vault();rk=AESGCM.generate_key(bit_length=256);generated.append(rk.hex().encode())
        meta={"name":secrets.token_hex(20),"note":secrets.token_hex(20)}
        body=secrets.token_bytes(128)
        identity=v.put("tenant_a",meta,body)
        snap=v.db.serialize()
        test("encrypted_metadata_and_body","KEYS",meta["name"].encode() not in snap and meta["note"].encode() not in snap and body not in snap and b"tenant_a" not in snap and v.lookup_key not in snap)
        separate=Vault();test("lookup_keys_are_independent","KEYS",v.tenant_tag("tenant_a")!=separate.tenant_tag("tenant_a"));separate.close()
        test("metadata_roundtrip","KEYS",v.get("tenant_a",identity)==(meta,body))
        test("encrypted_cross_tenant_denied","KEYS",rejects(lambda:v.get("tenant_b",identity),KeyError))
        v.keys.rotate();new=v.put("tenant_a",meta,body)
        backup=v.backup(rk)
        test("backup_encrypted","KEYS",meta["name"].encode() not in backup and body not in backup and snap not in backup)
        changed=v.put("tenant_a",meta,body)
        restored=Vault.restore(backup,rk)
        test("restore_both_key_versions","KEYS",restored.get("tenant_a",identity)==(meta,body) and restored.get("tenant_a",new)==(meta,body))
        test("rollback_post_snapshot_absent","KEYS",rejects(lambda:restored.get("tenant_a",changed),KeyError))
        test("wrong_recovery_key_refused","KEYS",rejects(lambda:Vault.restore(backup,AESGCM.generate_key(bit_length=256)),InvalidTag))
        tamper=backup[:-1]+bytes([backup[-1]^1])
        test("tampered_backup_refused","KEYS",rejects(lambda:Vault.restore(tamper,rk),InvalidTag))
        test("audit_redacted","KEYS",all(set(e)=={"event"} for e in v.events+restored.events))
        restored.close();v.close()

        bom,lock=inventory()
        write_json(output/"SBOM.json",bom);write_json(output/"LOCK.json",lock)
        test("dependency_graph_complete","SCA",len(lock["packages"])>=len(lock["roots"]) and all(c in lock["packages"] for children in lock["graph"].values() for c in children))
        test("sbom_inventory_matches_lock","SCA",len(bom["components"])==len(lock["packages"]))
        test("no_advisory_feed_is_unknown","SCA",vuln_decision(None)=="UNKNOWN")
        test("high_severity_policy_fails","SCA",vuln_decision([{"severity":"HIGH"}],verified=True)=="FAIL")
        test("unverified_advisories_never_pass","SCA",vuln_decision([],verified=False)=="UNKNOWN")
        test("synthetic_secret_detection","SCA",scan_bytes(b"api_key = "+b'"'+b"x"*24+b'"')>0 and scan_bytes(b"AK"+b"IA"+b"A"*16)>0)
        generated.extend(x.encode() for x in fixture_report.secrets)
        audit=scan_tree(HERE.parent,generated)
        test("lab_scoped_secret_scan","SCA",audit["findings"]==0)
        test("no_new_cloud_resources","BOUNDARY",network["blocked_non_loopback_attempts"]==0 and network["loopback_connect_calls"]>0)

    finished=datetime.now(timezone.utc)
    source={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(HERE.iterdir()) if p.suffix in (".py",".md") and p.is_file()}
    artifacts={n:hashlib.sha256((output/n).read_bytes()).hexdigest() for n in ("SBOM.json","LOCK.json")}
    report={"goal":"G-002","environment":"isolated-local-tls-fixtures","started_at":started.isoformat(),"finished_at":finished.isoformat(),
            "test_count":len(cases),"passed":sum(t["result"]=="PASS" for t in cases),"tests":cases,
            "metrics":{"parallel_http_requests":200,"http_status_counts":status_counts,"foreign_attempts":100,"foreign_denied":100,
                       "unauthorized_access":0,"local_parallel_batch_seconds":latency,"new_paid_resources":0,"external_api_calls":0,
                       "packages_in_inventory":len(lock["packages"]),"secret_scan_files":audit["files"],"secret_findings":audit["findings"],
                       "loopback_connect_calls":network["loopback_connect_calls"]},
            "remaining":{"actual_antivirus":"UNKNOWN" if av=="UNKNOWN" else "NOT_FULLY_VERIFIED",
                         "current_cve_advisory_scan":"UNKNOWN","production_idp_kms":"OUT_OF_SCOPE",
                         "filesystem_and_all_service_os_sandbox":"UNKNOWN","distributed_load_and_production_restore":"OUT_OF_SCOPE",
                         "owner_closure":"PENDING"},
            "source_sha256":source,"artifact_sha256":artifacts,
            "baseline_report_sha256":hashlib.sha256((HERE.parent/"ACCEPTANCE.json").read_bytes()).hexdigest()}
    write_json(output/"HARDENING_EVIDENCE.json",report)
    print(json.dumps({"tests":report["test_count"],"passed":report["passed"],"metrics":report["metrics"],"remaining":report["remaining"]},indent=2))
    return 0

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--output",type=Path,required=True)
    sys.exit(run(parser.parse_args().output))
