"""Candidate-only migration: immutable historical lab, exact fixture API patch, full test evidence."""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import io
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parent.parent
HERE=Path(__file__).resolve().parent
HARD=ROOT/"HARDENING"
SOURCE=HARD/"run_hardening.py"
ENV={"PATH":"/usr/bin:/bin","LANG":"C.UTF-8","OPENBLAS_NUM_THREADS":"1","OMP_NUM_THREADS":"1","PYTHONDONTWRITEBYTECODE":"1"}
OLD='w.add_js("app.alert(\'fixture\')")'
NEW='w.add_open_action(JavaScript("app.alert(\'fixture\')"))'
CHECKPOINT='        if not result:raise AssertionError(name)'
CHECKPOINT_NEW='        write_json(output/"PROGRESS.json",{"tests":cases,"last_test":name})\n'+CHECKPOINT
BOTTOM='    sys.exit(run(parser.parse_args().output))'
BOTTOM_NEW='''    args=parser.parse_args()
    try:
        sys.exit(run(args.output))
    except Exception as exc:
        args.output.mkdir(parents=True,exist_ok=True)
        import traceback
        frames=traceback.extract_tb(exc.__traceback__)
        write_json(args.output/"ERROR.json",{
            "error_class":type(exc).__module__+"."+type(exc).__name__,
            "frames":[{"file":Path(f.filename).name,"line":f.lineno,"function":f.name} for f in frames[-8:]]
        })
        sys.exit(1)'''

def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def read(path):return json.loads(path.read_text(encoding="utf-8"))
def write(path,data):path.write_text(json.dumps(data,indent=2,sort_keys=True)+"\n",encoding="utf-8")
def now():return datetime.now(timezone.utc).isoformat()

def replace_once(s,a,b):
    if s.count(a)!=1:raise RuntimeError("unexpected historical test source; no patch applied")
    return s.replace(a,b,1)

def legacy_pdf_probe():
    from pypdf import PdfWriter
    from pypdf.actions import JavaScript
    w=PdfWriter();w.add_blank_page(72,72)
    try:
        w.add_js("app.alert('fixture')")
        old={"status":"PASS","error_class":None}
    except Exception as e:
        old={"status":"FAIL","error_class":type(e).__module__+"."+type(e).__name__}
    w=PdfWriter();w.add_blank_page(72,72)
    try:
        w.add_open_action(JavaScript("app.alert('fixture')"))
        b=io.BytesIO();w.write(b)
        # A real populated action must exist; the full parser test must reject it separately.
        new={"status":"PASS" if b"/JavaScript" in b.getvalue() and b"/JS" in b.getvalue() else "FAIL"}
    except Exception as e:
        new={"status":"FAIL","error_class":type(e).__module__+"."+type(e).__name__}
    return {"legacy":old,"modern":new}

def test_names(r):return [(x["test"],x.get("group") or x.get("criterion_id") or x.get("criterion")) for x in r.get("tests",[])]

def run_test(command,report_path,progress_dir=None,home=None):
    env={**ENV,"HOME":str(home or report_path.parent)}
    try:
        p=subprocess.run([sys.executable,"-B",*map(str,command)],capture_output=True,text=True,timeout=150,env=env)
    except (OSError,subprocess.TimeoutExpired) as exc:
        return {"status":"UNKNOWN","error_class":type(exc).__name__}
    report=read(report_path) if report_path.exists() else {}
    progress=read(progress_dir/"PROGRESS.json") if progress_dir and (progress_dir/"PROGRESS.json").exists() else {}
    error=read(progress_dir/"ERROR.json") if progress_dir and (progress_dir/"ERROR.json").exists() else {}
    if not error and p.returncode:
        # Only a bounded exception class, not raw console or exception messages.
        classes=re.findall(r"(?m)^([A-Za-z_][\w.]*(?:Error|Exception)):",p.stderr)
        error={"error_class":classes[-1] if classes else None}
    return {"status":"PASS" if p.returncode==0 and report.get("test_count",0)>0 and report.get("passed")==report.get("test_count") else "FAIL",
            "returncode":p.returncode,"test_count":report.get("test_count",0),"passed":report.get("passed",0),
            "tests":report.get("tests",[]),"metrics":report.get("metrics",{}),"progress":progress,
            "error":error,"report_sha256":sha(report_path) if report_path.exists() else None}

def run(output,local_smoke=False):
    output.mkdir(parents=True,exist_ok=True)
    started=now()
    hist=read(HARD/"HARDENING_EVIDENCE.json")
    if sha(SOURCE)!=hist["source_sha256"]["run_hardening.py"]:
        raise RuntimeError("historical source hash mismatch")
    sys.path.insert(0,str(HARD));sys.path.insert(0,str(ROOT/"RESIDUAL"))
    from dependency_security import inventory,write_json
    from external_probe import sca
    bom,lock=inventory()
    exact=lock["packages"].get("pyjwt")=="2.15.1" and lock["packages"].get("pypdf")=="7.4.2"
    if not local_smoke and not exact:raise RuntimeError("candidate versions not installed")
    write(output/"LOCK.json",lock);write(output/"SBOM.json",bom)
    scan={"status":"NOT_RUN","reason":"local smoke; no network"} if local_smoke else sca(output/"LOCK.json")
    probe=legacy_pdf_probe()
    # Every run gets its own temporary lab tree and no existing app paths.
    with tempfile.TemporaryDirectory(prefix="g002-candidate-") as td:
        tmp=Path(td);home=tmp/"home";home.mkdir()
        fixture=tmp/"G002_IDENTITY"
        shutil.copytree(ROOT,fixture,ignore=shutil.ignore_patterns("__pycache__","*.pyc"))
        copied=fixture/"HARDENING"/"run_hardening.py"
        baseline_text=SOURCE.read_text(encoding="utf-8")
        observed=replace_once(replace_once(baseline_text,CHECKPOINT,CHECKPOINT_NEW),BOTTOM,BOTTOM_NEW)
        copied.write_text(observed,encoding="utf-8")
        old_dir=tmp/"legacy"
        old=run_test([copied,"--output",old_dir],old_dir/"HARDENING_EVIDENCE.json",old_dir,home)
        # Only a fixture-writer API change, no parser/policy/assertion edits.
        patched=replace_once(observed,"from pypdf import PdfWriter","from pypdf import PdfWriter\nfrom pypdf.actions import JavaScript")
        patched=replace_once(patched,OLD,NEW)
        copied.write_text(patched,encoding="utf-8")
        patched_hash=sha(copied)
        new_dir=tmp/"modern"
        new=run_test([copied,"--output",new_dir],new_dir/"HARDENING_EVIDENCE.json",new_dir,home)
        if new["status"]=="PASS":
            new["same_test_manifest"]=test_names(new)==test_names(hist)
            new["status"]="PASS" if new["same_test_manifest"] and new["test_count"]==53 else "FAIL"
        a_path=tmp/"baseline.json"
        baseline=run_test([fixture/"run_acceptance.py","--report",a_path],a_path,home=home)
        if baseline["status"]=="PASS":
            baseline["same_test_manifest"]=test_names(baseline)==test_names(read(ROOT/"ACCEPTANCE.json"))
            baseline["status"]="PASS" if baseline["same_test_manifest"] and baseline["test_count"]==40 else "FAIL"
        i_path=tmp/"isolation.json"
        kernel=run_test([fixture/"RESIDUAL"/"run_isolation.py","--report",i_path],i_path,home=home)
        if kernel["status"]=="PASS":
            kernel["same_test_manifest"]=test_names(kernel)==test_names(read(ROOT/"RESIDUAL"/"KERNEL_EVIDENCE.json"))
            kernel["status"]="PASS" if kernel["same_test_manifest"] and kernel["test_count"]==13 else "FAIL"
    status="PASS" if all(x["status"]=="PASS" for x in (new,baseline,kernel)) and probe["modern"]["status"]=="PASS" and (local_smoke or scan["status"]=="PASS") else "FAIL"
    report={"goal":"G-002","environment":"local-existing-dependency-smoke" if local_smoke else "approved-disposable-candidate-runner",
            "started_at":started,"finished_at":now(),"status":status,"installed_candidates":exact,
            "legacy_pdf_api_probe":probe,"legacy_hardening":old,"hardening":new,"baseline":baseline,"kernel":kernel,
            "scan":scan,"lock":lock,"source_sha256":{"candidate_runner":sha(Path(__file__)),"immutable_hardening":sha(SOURCE),
             "patched_hardening":patched_hash},"artifacts":{"lock":sha(output/"LOCK.json"),"sbom":sha(output/"SBOM.json")},
            "limitations":["local fixtures only","no production application or credentials","not a production security certificate"],
            "new_paid_resources":0,"production_touched":False}
    write(output/"CANDIDATE_EVIDENCE.json",report)
    if local_smoke:
        print(json.dumps({k:{"status":v["status"],"test_count":v["test_count"],"passed":v["passed"],"error":v["error"]} for k,v in (("legacy",old),("hardening",new),("baseline",baseline),("kernel",kernel))},indent=2))
    else:
        # Split lines avoid log truncation and preserve actual test manifests/metrics.
        head={k:v for k,v in report.items() if k not in {"legacy_hardening","hardening","baseline","kernel","scan","lock"}}
        print("STELLNEXT_CANDIDATE_SUMMARY "+json.dumps(head,sort_keys=True),flush=True)
        for key in ("legacy_hardening","hardening","baseline","kernel","scan","lock"):
            print("STELLNEXT_CANDIDATE_PART "+json.dumps({"name":key,"result":report[key]},sort_keys=True),flush=True)
    return 0 if status=="PASS" else 1

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--output",type=Path,required=True)
    p.add_argument("--local-smoke",action="store_true")
    args=p.parse_args()
    sys.exit(run(args.output,args.local_smoke))
