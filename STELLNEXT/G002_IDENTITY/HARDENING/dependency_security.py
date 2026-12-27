"""Local installed dependency graph and explicitly incomplete security evidence."""
from __future__ import annotations
from importlib.metadata import distribution
import hashlib
import json
from pathlib import Path
import re
from packaging.requirements import Requirement
from packaging.utils import canonicalize_name
from packaging.version import Version

ROOTS=("fastapi","uvicorn","PyJWT","cryptography","httpx","pypdf","ezdxf","packaging")

def inventory():
    pending=list(ROOTS)
    graph={}
    components={}
    while pending:
        name=canonicalize_name(pending.pop())
        if name in graph:continue
        d=distribution(name)
        version=d.version
        graph[name]=[]
        record=d.read_text("RECORD")
        components[name]={"type":"library","name":name,"version":version,
                          "purl":f"pkg:pypi/{name}@{version}","bom-ref":f"pkg:pypi/{name}@{version}",
                          "properties":[{"name":"stellnext:installed-record-sha256","value":hashlib.sha256(record.encode()).hexdigest() if record else "unavailable"}]}
        for value in d.requires or []:
            req=Requirement(value)
            if req.marker and not req.marker.evaluate({"extra":""}):continue
            child=canonicalize_name(req.name)
            installed=distribution(child).version
            if req.specifier and not req.specifier.contains(Version(installed),prereleases=True):raise ValueError("dependency version mismatch")
            graph[name].append(child)
            pending.append(child)
    refs={n:components[n]["bom-ref"] for n in components}
    bom={"bomFormat":"CycloneDX","specVersion":"1.6","version":1,
         "components":[components[n] for n in sorted(components)],
         "dependencies":[{"ref":refs[n],"dependsOn":sorted({refs[c] for c in graph[n]})} for n in sorted(graph)]}
    lock={"roots":sorted(canonicalize_name(n) for n in ROOTS),"packages":{n:components[n]["version"] for n in sorted(components)},
          "graph":{n:sorted(set(graph[n])) for n in sorted(graph)}}
    return bom,lock

def vuln_decision(snapshot, *, verified=False):
    # No default online lookup. A verified and current advisory feed, maintained
    # by a responsible auditor, is required; this only implements policy decision.
    if not verified or not isinstance(snapshot,list):return "UNKNOWN"
    if any(not isinstance(x,dict) or x.get("severity") not in {"LOW","MEDIUM","HIGH","CRITICAL"} for x in snapshot):return "UNKNOWN"
    return "FAIL" if any(x["severity"] in {"HIGH","CRITICAL"} for x in snapshot) else "PASS"

def scan_bytes(data):
    patterns=[
        rb"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----",
        rb"(?:AKIA|ASIA)[A-Z0-9]{16}",
        rb"gh[pousr]_[A-Za-z0-9_]{20,}",
        rb"github_pat_[A-Za-z0-9_]{20,}",
        rb"eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}",
        rb"(?im)^\s*[\x22\x27]?(?:api[_-]?key|jwt[_-]?secret|client[_-]?secret|private[_-]?key|password|access[_-]?token)[\x22\x27]?\s*[:=]\s*[\x22\x27][^\x22\x27\r\n]{12,}[\x22\x27]",
        rb"(?i)(?:postgres(?:ql)?|mysql|redis)://[^\s:@/]+:[^\s@/]+@"
    ]
    return sum(bool(re.search(p,data)) for p in patterns)

def scan_tree(root,generated=()):
    files=0;findings=0
    # Explicitly scoped to lab sources and redacted produced files; never search
    # the existing app, deployed credentials, environment, or real vault.
    for p in sorted(Path(root).rglob("*")):
        if "__pycache__" in p.parts or not p.is_file() or p.is_symlink():continue
        if p.suffix not in {".py",".md",".json",".txt"}:continue
        data=p.read_bytes()
        findings+=scan_bytes(data)+sum(v in data for v in generated if len(v)>=16)
        files+=1
    return {"files":files,"findings":findings}

def write_json(path,data):
    Path(path).write_text(json.dumps(data,indent=2,sort_keys=True)+"\n",encoding="utf-8")
