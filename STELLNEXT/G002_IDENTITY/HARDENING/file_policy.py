"""Fail-closed scan adapter; no database downloads, no cloud calls, no customer data."""
import json
import hashlib
import time
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

MAX_FILE=1024*1024
WORKER=Path(__file__).resolve().with_name("parser_worker.py")
ENV={"PATH":"/usr/bin:/bin","LANG":"C.UTF-8","OPENBLAS_NUM_THREADS":"1","OMP_NUM_THREADS":"1","PYTHONDONTWRITEBYTECODE":"1"}

def parse(kind,data):
    try:
        with tempfile.TemporaryDirectory(prefix="g002-parser-") as directory:
            p=subprocess.run([sys.executable,"-B",str(WORKER),kind],input=data,capture_output=True,timeout=12,env=ENV,cwd=directory)
        result=json.loads(p.stdout)
        return p.returncode==0 and result=={"status":"PASS","os_socket_block":True}
    except (OSError,ValueError,subprocess.TimeoutExpired):return False

def clamav(data, *, verified_database=None, database_sha256=None, verified_at=None):
    """Offline local engine. Require auditor-provided verified DB hash and freshness.

    No trust is inferred from a path or local exit code alone. The caller must
    independently authenticate the official DB before providing its digest.
    """
    binary=shutil.which("clamscan",path=ENV["PATH"])
    if binary is None or verified_database is None or not database_sha256 or verified_at is None:return "UNKNOWN"
    if not 0<=time.time()-verified_at<=86400:return "UNKNOWN"
    try:
        database=Path(verified_database).resolve(strict=True)
        if database.suffix.lower() not in {".cvd",".cld"} or not database.is_file():return "UNKNOWN"
        with database.open("rb") as handle:
            if hashlib.file_digest(handle,"sha256").hexdigest()!=database_sha256:return "UNKNOWN"
        with tempfile.TemporaryDirectory(prefix="g002-scan-") as directory:
            file=Path(directory)/"fixture"
            file.write_bytes(data)
            # No freshclam or external service. Timeout / invalid database => unknown.
            p=subprocess.run([binary,"--no-summary","--stdout","--database="+str(database),str(file)],capture_output=True,timeout=10,cwd=directory,env=ENV)
            return {0:"CLEAN",1:"INFECTED"}.get(p.returncode,"UNKNOWN")
    except (OSError,subprocess.TimeoutExpired):return "UNKNOWN"

def quarantine(name,data,scanner=clamav):
    if not isinstance(data,bytes) or not 0<len(data)<=MAX_FILE:return "QUARANTINED"
    if not isinstance(name,str) or len(name)>80 or "/" in name or "\\" in name or ".." in name:return "QUARANTINED"
    ext=Path(name).suffix.lower()
    if ext not in {".pdf",".dxf",".txt"}:return "QUARANTINED"
    # Deterministic synthetic marker is additional defense, not AV coverage.
    if b"EICAR-STANDARD-ANTIVIRUS-TEST-FILE" in data:return "QUARANTINED"
    try:
        if scanner(data)!="CLEAN":return "QUARANTINED"
    except Exception:
        return "QUARANTINED"
    if ext==".pdf":valid=parse("pdf",data)
    elif ext==".dxf":valid=parse("dxf",data)
    else:
        try:
            text=data.decode("utf-8")
            valid=not any(ord(c)<32 and c not in "\t\r\n" for c in text)
        except UnicodeError:valid=False
    return "CLEAN" if valid else "QUARANTINED"
