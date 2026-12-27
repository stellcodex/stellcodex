"""Independent public runner probe: exact public package versions, official DB, synthetic files."""
from __future__ import annotations
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,timezone
import argparse
import hashlib
import json
import re
from pathlib import Path
import subprocess
import tempfile
import urllib.error
import urllib.parse
import urllib.request

def now():return datetime.now(timezone.utc).isoformat()

def public_json(url,data=None):
    req=urllib.request.Request(url,data=data,headers={"User-Agent":"STELLNEXT-isolated-security-audit/1","Content-Type":"application/json"} if data else {"User-Agent":"STELLNEXT-isolated-security-audit/1"})
    with urllib.request.urlopen(req,timeout=20) as response:
        if response.status!=200:raise ValueError("non-200")
        body=response.read(8*1024*1024+1)
        if len(body)>8*1024*1024:raise ValueError("response limit")
        return json.loads(body)

def sca(lock):
    packages=sorted(json.loads(Path(lock).read_text())["packages"].items())
    queries=[{"package":{"name":name,"ecosystem":"PyPI"},"version":v} for name,v in packages]
    def verify(item):
        name,version=item
        try:
            data=public_json("https://pypi.org/pypi/"+urllib.parse.quote(name,safe="")+"/"+urllib.parse.quote(version,safe="")+"/json")
            return data.get("info",{}).get("version")==version
        except (OSError,ValueError,urllib.error.URLError):return False
    with ThreadPoolExecutor(max_workers=6) as pool: published=list(pool.map(verify,packages))
    try:
        answer=public_json("https://api.osv.dev/v1/querybatch",json.dumps({"queries":queries}).encode())
        results=answer["results"]
        if len(results)!=len(packages):raise ValueError("incomplete batch")
        if any(not isinstance(x,dict) for x in results):raise ValueError("invalid response")
        rows=[]
        for (name,v),exists,result in zip(packages,published,results):
            ids=sorted({a["id"] for a in result.get("vulns",[]) if isinstance(a.get("id"),str)})
            rows.append({"name":name,"version":v,"pypi_version_verified":exists,"advisories":ids})
        status="FAIL" if any(r["advisories"] for r in rows) else ("PASS" if all(published) else "UNKNOWN")
        return {"status":status,"queried":len(rows),"verified_published":sum(published),"advisory_matches":sum(len(r["advisories"]) for r in rows),"rows":rows,"source":"OSV querybatch + PyPI exact version","observed_at":now()}
    except (OSError,ValueError,KeyError,TypeError,urllib.error.URLError):
        return {"status":"UNKNOWN","queried":0,"verified_published":sum(published),"source":"OSV querybatch + PyPI exact version","observed_at":now()}

def candidate_review(lock):
    base=sca(lock)
    if "rows" not in base:return {"status":"UNKNOWN","reason":"baseline query unavailable"}
    impacted=[x for x in base["rows"] if x["advisories"]]
    def inspect(row):
        try:
            package=row["name"]
            latest=public_json("https://pypi.org/pypi/"+urllib.parse.quote(package,safe="")+"/json")["info"]["version"]
            answer=public_json("https://api.osv.dev/v1/querybatch",json.dumps({"queries":[{"package":{"name":package,"ecosystem":"PyPI"},"version":latest}]}).encode())
            if len(answer["results"])!=1:raise ValueError()
            ids=sorted(x["id"] for x in answer["results"][0].get("vulns",[]))
            return {"name":package,"baseline_version":row["version"],"candidate_version":latest,
                    "candidate_matches":ids,"status":"PASS" if not ids else "FAIL"}
        except (OSError,ValueError,KeyError,TypeError,urllib.error.URLError):
            return {"name":row["name"],"status":"UNKNOWN"}
    with ThreadPoolExecutor(max_workers=4) as pool: candidates=list(pool.map(inspect,impacted))
    return {"status":"PASS" if candidates and all(x["status"]=="PASS" for x in candidates) else "UNKNOWN" if any(x["status"]=="UNKNOWN" for x in candidates) else "FAIL",
            "baseline_matches":base["advisory_matches"],"candidates":candidates,
            "limitations":"Exact candidate versions only; new resolved dependency graph and runtime regression still required.", "observed_at":now()}

def av(db):
    root=Path(db)
    try:
        if not root.is_dir():return {"status":"UNKNOWN","reason":"database unavailable"}
        files=sorted(p for p in root.iterdir() if p.suffix in {".cvd",".cld"})
        if not files:return {"status":"UNKNOWN","reason":"database unavailable"}
        db_hashes={}
        for f in files:
            info=subprocess.run(["sigtool","--info",str(f)],capture_output=True,text=True,timeout=40)
            if info.returncode or "Verification OK" not in info.stdout:
                return {"status":"UNKNOWN","reason":"signature verification incomplete"}
            with f.open("rb") as handle: db_hashes[f.name]=hashlib.file_digest(handle,"sha256").hexdigest()
        if not any(name.startswith("daily.") for name in db_hashes):
            return {"status":"UNKNOWN","reason":"daily database missing"}
        engine=subprocess.run(["clamscan","--version"],capture_output=True,text=True,timeout=15,check=True).stdout.strip()
        with tempfile.TemporaryDirectory(prefix="stellnext-av-fixture-") as td:
            clean=Path(td)/"clean.txt";clean.write_bytes(b"STELLNEXT synthetic benign fixture")
            # Official harmless EICAR standard antivirus test string, not malware.
            test=Path(td)/"test.txt"
            test.write_bytes(b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$"+b"EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*")
            def scan(p):
                r=subprocess.run(["clamscan","--no-summary","--stdout","--database="+str(root),str(p)],capture_output=True,text=True,timeout=120)
                return r.returncode
            c,t=scan(clean),scan(test)
        status="PASS" if c==0 and t==1 else ("FAIL" if c in (0,1) and t in (0,1) else "UNKNOWN")
        return {"status":status,"clean_exit":c,"eicar_exit":t,"database_sha256":db_hashes,"engine":engine,"observed_at":now()}
    except (OSError,subprocess.SubprocessError,ValueError):
        return {"status":"UNKNOWN","reason":"engine/database error","observed_at":now()}

def candidate_runtime(lock):
    import sys
    hard=Path(lock).resolve().parent
    parent=hard.parent
    sys.path.insert(0,str(hard))
    from dependency_security import inventory,write_json
    with tempfile.TemporaryDirectory(prefix="g002-candidate-") as td:
        root=Path(td)
        bom,actual=inventory()
        write_json(root/"LOCK.json",actual)
        scanned=sca(root/"LOCK.json")
        if actual["packages"].get("pyjwt")!="2.15.1" or actual["packages"].get("pypdf")!="7.4.2":
            return {"status":"UNKNOWN","reason":"candidate versions mismatch"}
        results={}
        for label,runner,flags,report_path in [
            ("baseline",parent/"run_acceptance.py",["--report",str(root/"baseline.json")],root/"baseline.json"),
            ("hardening",hard/"run_hardening.py",["--output",str(root/"hardening")],root/"hardening"/"HARDENING_EVIDENCE.json")]:
            try:
                proc=subprocess.run([sys.executable,"-B",str(runner),*flags],capture_output=True,text=True,timeout=100)
                report=json.loads(report_path.read_text()) if report_path.exists() else {}
                # No raw subprocess content, fixture credential, secret or customer data.
                allowed_failure=re.findall(r"(?m)^AssertionError: ([a-zA-Z0-9_]{1,80})$",proc.stderr)
                classes=re.findall(r"(?m)^([A-Za-z][A-Za-z0-9_]*(?:Error|Exception)):",proc.stderr)
                results[label]={"status":"PASS" if proc.returncode==0 else "FAIL","test_count":report.get("test_count",0),
                                "failure_test":allowed_failure[-1] if allowed_failure else None,"error_class":classes[-1] if classes else None,
                                "passed":report.get("passed",0),"returncode":proc.returncode,
                                "deprecated_api_error":("add_js" in proc.stderr and "AttributeError" in proc.stderr)}
            except (OSError,ValueError,subprocess.TimeoutExpired):
                results[label]={"status":"UNKNOWN"}
        status="PASS" if scanned["status"]=="PASS" and all(x["status"]=="PASS" for x in results.values()) else "FAIL" if scanned["status"]=="FAIL" or any(x["status"]=="FAIL" for x in results.values()) else "UNKNOWN"
        return {"status":status,"scan":scanned,"regressions":results,"observed_at":now(),
                "candidate_versions":{"pyjwt":actual["packages"]["pyjwt"],"pypdf":actual["packages"]["pypdf"]},
                "scope":"disposable runner only; baseline source unchanged"}

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("mode",choices=["sca","av","candidates","candidate-runtime"])
    parser.add_argument("path")
    args=parser.parse_args()
    report=sca(args.path) if args.mode=="sca" else candidate_review(args.path) if args.mode=="candidates" else candidate_runtime(args.path) if args.mode=="candidate-runtime" else av(args.path)
    print("STELLNEXT_PROBE_RESULT "+json.dumps({"mode":args.mode,**report},sort_keys=True),flush=True)
    return 0 if report["status"]=="PASS" else 1
if __name__=="__main__":raise SystemExit(main())
