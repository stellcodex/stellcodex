"""Dedicated server bridge to the backend-owned Academy execution ledger."""
from __future__ import annotations
import hmac
import os
import re
import stat
import time
from app.services.academy_contract import (Binding, Plan, Result, Blocked, exact, require,
    digest, uint, public_key, strict_json, verify_quota, verify_admission, nonce_ok, LOCAL)
from app.services.academy_execution_store import AcademyExecutionStore

ACTIONS=frozenset(("challenge","reserve","begin","finish","abort","local_authorize","local_ack"))
TOKEN=re.compile(r"^[a-f0-9]{64}$")


class Bridge:
    def __init__(self,*,token,binding,store,quota_key,admission_key,read_admission,clock=None):
        require(isinstance(token,str) and TOKEN.fullmatch(token),"BRIDGE_NOT_CONFIGURED")
        binding.validate()
        self._token=token
        self.binding=binding
        self.store=store
        self.quota_key=quota_key
        self.admission_key=admission_key
        self.read_admission=read_admission
        self.clock=clock or (lambda:time.time_ns()//1_000_000)

    def authenticated(self,values):
        return len(values)==1 and isinstance(values[0],str) and bool(TOKEN.fullmatch(values[0])) and hmac.compare_digest(self._token,values[0])

    def admitted(self,plan,now):
        verify_admission(self.read_admission(),self.admission_key,plan,now)

    def call(self,action,data):
        require(action in ACTIONS,"UNKNOWN_ACTION")
        if action=="challenge":
            exact(data,("phase","reservation","plan"))
            phase,rid=data["phase"],data["reservation"]
            require((phase=="reserve" and rid is None) or (phase=="begin" and digest(rid)),"INVALID_PHASE")
            p=Plan.from_wire(self.binding,data["plan"])
            now=self.clock();self.admitted(p,now)
            nonce=self.store.issue_challenge(p,phase,rid,now)
            return {"nonce":nonce}
        if action in ("reserve","begin"):
            keys=("nonce","quota_envelope","plan") if action=="reserve" else ("nonce","quota_envelope","plan","reservation")
            exact(data,keys)
            p=Plan.from_wire(self.binding,data["plan"])
            now=self.clock();self.admitted(p,now)
            require(nonce_ok(data["nonce"]),"INVALID_NONCE")
            q=verify_quota(data["quota_envelope"],self.quota_key,self.binding,data["nonce"],now)
            if action=="reserve":
                rid=self.store.reserve(p,q,now,data["nonce"])
                return {"reservation":rid}
            require(digest(data["reservation"]),"RESERVATION_INVALID")
            self.store.begin_call(p,data["reservation"],q,now,data["nonce"])
            return {"status":"inflight"}
        # After stop/attestation expiry, an authenticated bound executor can
        # still record the result/ambiguity. It cannot authorize another call.
        if action=="finish":
            exact(data,("reservation","plan","actual_tokens","evidence_sha256","execution_kind"))
            p=Plan.from_wire(self.binding,data["plan"])
            require(digest(data["reservation"]),"RESERVATION_INVALID")
            result=Result(data["evidence_sha256"],data["actual_tokens"],data["execution_kind"])
            self.store.finish(p,data["reservation"],result)
            return {"status":"assessment_pending"}
        if action in ("local_authorize","local_ack"):
            keys=("reservation","plan","identity") if action=="local_authorize" else ("reservation","plan","identity","evidence_sha256")
            exact(data,keys)
            p=Plan.from_wire(self.binding,data["plan"])
            require(p.execution_kind==LOCAL,"EVIDENCE_KIND_MISMATCH")
            i=exact(data["identity"],("session_id","model_digest","exam_version"))
            b=self.binding
            require((i["session_id"],i["model_digest"],i["exam_version"])==(b.session_id,b.model_digest,b.exam_version),"SESSION_BINDING_CHANGED")
            rid=data["reservation"]
            require(digest(rid),"RESERVATION_INVALID")
            if action=="local_authorize":
                now=self.clock();self.admitted(p,now)
                self.store.local_authorize(p,rid,now)
                return {"status":"inflight","reservation":rid}
            evidence=data["evidence_sha256"]
            self.store.local_ack(p,rid,evidence)
            return {"status":"assessment_pending","reservation":rid,"evidence_sha256":evidence}
        if action=="abort":
            exact(data,("reservation","uncertain"))
            require(digest(data["reservation"]) and type(data["uncertain"]) is bool,"RESERVATION_INVALID")
            self.store.abort(self.binding,data["reservation"],data["uncertain"])
            return {"status":"recorded"}


def _read_attestation(path):
    # Fixed authorized deployment path, not request data; verification is signed.
    require(isinstance(path,str) and os.path.isabs(path),"BRIDGE_NOT_CONFIGURED")
    try:
        fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
        with os.fdopen(fd,"rb") as f:
            require(stat.S_ISREG(os.fstat(f.fileno()).st_mode),"ADMISSION_UNAVAILABLE")
            raw=f.read(32769)
        return strict_json(raw)
    except Blocked:raise
    except Exception:raise Blocked("ADMISSION_UNAVAILABLE") from None


def get_bridge():
    """Default closed. No DB access/secret reads on module import or startup.
    Deployment must supply distinct pinned keys, scoped token and signed
    admission source from its real authority. Never create those keys here.
    """
    if os.environ.get("STELL_ACADEMY_BRIDGE_ENABLED")!="1":return None
    try:
        token=os.environ["STELL_ACADEMY_INTERNAL_TOKEN"]
        if not TOKEN.fullmatch(token) or any(token==os.environ.get(x) for x in ("INTERNAL_SERVICE_TOKEN","BOOTSTRAP_ADMIN_TOKEN")):return None
        binding=Binding.from_config(strict_json(os.environ["STELL_ACADEMY_BINDING_JSON"].encode()))
        q=os.environ["STELL_ACADEMY_QUOTA_PUBLIC_KEY"]
        a=os.environ["STELL_ACADEMY_ADMISSION_PUBLIC_KEY"]
        if q==a:return None
        quota_key=public_key(q);admission_key=public_key(a)
        path=os.environ["STELL_ACADEMY_ADMISSION_PATH"]
        if not os.path.isabs(path):return None
        # Keep PostgreSQL authority with the existing backend connection pool.
        from app.db.session import engine
        return Bridge(token=token,binding=binding,store=AcademyExecutionStore(engine.raw_connection),
                      quota_key=quota_key,admission_key=admission_key,
                      read_admission=lambda:_read_attestation(path))
    except Exception:return None
