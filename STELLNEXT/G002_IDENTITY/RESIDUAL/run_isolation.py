"""Real local kernel isolation tests, synthetic fixture paths and TLS only."""
from __future__ import annotations
import argparse
from datetime import datetime,timezone
import hashlib
import io
import json
from pathlib import Path
import select
import subprocess
import sys
import tempfile

import httpx
import ezdxf
from pypdf import PdfWriter
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/"HARDENING"));sys.path.insert(0,str(HERE.parent))
from secure_lab import certs
from run_acceptance import loopback_only

ENV={"PATH":"/usr/bin:/bin","LANG":"C.UTF-8","OPENBLAS_NUM_THREADS":"1","OMP_NUM_THREADS":"1","PYTHONDONTWRITEBYTECODE":"1"}
WORKER=HERE/"isolation_worker.py"

def run(path):
    started=datetime.now(timezone.utc)
    records=[]
    def test(name,result):
        records.append({"test":name,"result":"PASS" if result else "FAIL"})
        if not result:raise AssertionError(name)
    with tempfile.TemporaryDirectory(prefix="g002-kernel-") as td,loopback_only() as network:
        root=Path(td);outside=root/"outside";outside.mkdir();scratch=root/"worker";scratch.mkdir()
        sentinel=outside/"sentinel.txt";sentinel.write_bytes(b"synthetic non-worker fixture")
        target=outside/"must-not-exist.txt"
        config={"sentinel":str(sentinel),"destination":str(target)}
        def parser(kind,data):
            payload=(json.dumps({**config,"kind":kind})+"\n").encode()+data
            r=subprocess.run([sys.executable,"-B",str(WORKER),"parser"],input=payload,capture_output=True,
                             env=ENV,cwd=scratch,timeout=22)
            if r.returncode:
                raise RuntimeError("isolated parser failed: "+r.stdout.decode(errors="replace")[:180])
            return json.loads(r.stdout)
        b=io.BytesIO();w=PdfWriter();w.add_blank_page(72,72);w.write(b);pdf=b.getvalue()
        doc=ezdxf.new();doc.modelspace().add_line((0,0),(1,1));out=io.StringIO();doc.write(out);dxf=out.getvalue().encode()
        expected={"outside_read","outside_write","outside_metadata","outside_directory","network_ipv4","network_ipv6","network_unix","exec","spawn","outside_remove","outbound_connect"}
        for kind,data in (("pdf",pdf),("dxf",dxf)):
            response=parser(kind,data)
            test(kind+"_real_parse",response["parsed"])
            test(kind+"_all_kernel_probes",set(response["checks"])==expected and all(response["checks"].values()))
        invalid=parser("pdf",b"invalid synthetic PDF")
        test("malformed_input_rejected",not invalid["parsed"] and all(invalid["checks"].values()))
        cert,key,context=certs(root)
        service_config={**config,"cert":str(cert),"key":str(key),"requests":4}
        p=subprocess.Popen([sys.executable,"-B",str(WORKER),"service"],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=ENV,cwd=scratch)
        try:
            p.stdin.write((json.dumps(service_config)+"\n").encode());p.stdin.flush();p.stdin.close()
            if not select.select([p.stdout],[],[],15)[0]:raise RuntimeError("isolated service startup timeout")
            response=json.loads(p.stdout.readline())
            if "failed" in response:raise RuntimeError("isolated service setup: "+response["failed"])
            test("service_all_kernel_probes",set(response["checks"])==expected and all(response["checks"].values()))
            with httpx.Client(base_url=f"https://127.0.0.1:{response['port']}",verify=context,trust_env=False,timeout=10) as client:
                test("service_https_health",client.get("/health").json()=={"ready":True,"guard":True})
                valid=client.get("/v1/fixture",headers={"Authorization":"Bearer "+response["fixture_tokens"]["owner_a"]})
                test("service_valid_authenticated_read",valid.status_code==200 and valid.json()=={"name":"fixture","size":9})
                foreign=client.get("/v1/fixture",headers={"Authorization":"Bearer "+response["fixture_tokens"]["owner_b"]})
                test("service_cross_tenant_rejected",foreign.status_code==404)
                test("service_without_token_rejected",client.get("/v1/fixture").status_code==404)
            test("service_clean_exit",p.wait(timeout=8)==0)
        finally:
            if p.poll() is None:p.kill();p.wait(timeout=4)
            p.stdout.close();p.stderr.close()
        test("outside_fixture_unchanged",sentinel.read_bytes()==b"synthetic non-worker fixture" and not target.exists())
        test("loopback_only",network["loopback_connect_calls"]==4 and network["blocked_non_loopback_attempts"]==0)
    report={"goal":"G-002","environment":"isolated-local-linux-kernel-allowlist-fixtures",
        "started_at":started.isoformat(),"finished_at":datetime.now(timezone.utc).isoformat(),
        "tests":records,"test_count":len(records),"passed":len(records),
        "metrics":{"kernel_probes_per_process":len(expected),"probe_processes":4,"https_requests":4,"new_paid_resources":0,"external_api_calls":0},
        "source_sha256":{name:hashlib.sha256((HERE/name).read_bytes()).hexdigest() for name in ("kernel_guard.py","isolation_worker.py","run_isolation.py")},
        "baseline_sha256":hashlib.sha256((HERE.parent/"HARDENING"/"HARDENING_EVIDENCE.json").read_bytes()).hexdigest(),
        "scope":"Fixture parser processes and a narrow HTTPS/domain adapter; preopened listener/FD only, no filesystem access, no new network socket, no exec; not full production runtime/container certification."}
    path.write_text(json.dumps(report,indent=2,sort_keys=True)+"\n")
    print(json.dumps({"tests":report["test_count"],"passed":report["passed"],"metrics":report["metrics"]}))
    return 0
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--report",type=Path,required=True);sys.exit(run(p.parse_args().report))
