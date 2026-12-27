"""Strict server-side Academy wire contract. No provider calls or credentials."""
from __future__ import annotations
from dataclasses import dataclass
import base64
import json
import re
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

INTERVAL_MS=600_000
RESERVE=4096
MARGIN=4096
DAILY=10_000
MODEL="qwen4-max"
REGION="ap-southeast-1"
DEPLOYMENT="International"
LOCAL="foundation-local-smoke"
PROVIDER="qwen-provider"
STAGE_KIND={"foundation":LOCAL,"specialist":PROVIDER}
ID=re.compile(r"^[A-Za-z0-9_.:-]{1,128}$")
SHA=re.compile(r"^[a-f0-9]{64}$")
NONCE=re.compile(r"^[a-f0-9]{32}$")


class Blocked(Exception):
    def __init__(self,code):
        self.code=code
        super().__init__(code)


def require(ok,code):
    if not ok:raise Blocked(code)


def uint(x):return type(x) is int and 0<=x<=2**53-1

def ident(x):return isinstance(x,str) and bool(ID.fullmatch(x))

def digest(x):return isinstance(x,str) and bool(SHA.fullmatch(x))

def nonce_ok(x):return isinstance(x,str) and bool(NONCE.fullmatch(x))


def strict_json(raw,max_size=32768):
    require(isinstance(raw,bytes) and len(raw)<=max_size,"BODY_LIMIT")
    def pairs(items):
        out={}
        for k,v in items:
            require(k not in out,"DUPLICATE_MEMBER")
            out[k]=v
        return out
    try:
        return json.loads(raw.decode("utf-8"),object_pairs_hook=pairs,
                          parse_constant=lambda _:(_ for _ in ()).throw(Blocked("INVALID_JSON")))
    except Blocked:raise
    except Exception:raise Blocked("INVALID_JSON") from None


def exact(obj,keys):
    require(type(obj) is dict and set(obj)==set(keys),"INVALID_SCHEMA")
    return obj


def _decode(value,max_chars):
    require(isinstance(value,str) and 0<len(value)<=max_chars and
            re.fullmatch(r"[A-Za-z0-9_-]+",value),"INVALID_ENVELOPE")
    try:
        raw=base64.urlsafe_b64decode(value+"="*((-len(value))%4))
        require(base64.urlsafe_b64encode(raw).decode().rstrip("=")==value,"INVALID_ENVELOPE")
        return raw
    except Blocked:raise
    except Exception:raise Blocked("INVALID_ENVELOPE") from None


def public_key(value):
    raw=_decode(value,64)
    require(len(raw)==32,"KEY_NOT_CONFIGURED")
    return Ed25519PublicKey.from_public_bytes(raw)


def verified_payload(envelope,key):
    exact(envelope,("payload","signature"))
    raw=_decode(envelope["payload"],24000)
    sig=_decode(envelope["signature"],128)
    require(len(sig)==64,"SIGNATURE_INVALID")
    try:key.verify(sig,raw)
    except Exception:raise Blocked("SIGNATURE_INVALID") from None
    return strict_json(raw)


@dataclass(frozen=True)
class Binding:
    account_scope:str
    workspace:str
    session_id:str
    model_digest:str
    exam_version:str
    def validate(self):
        require(all(ident(x) for x in (self.account_scope,self.workspace,self.session_id,self.exam_version))
                and digest(self.model_digest),"INVALID_BINDING")
    @classmethod
    def from_config(cls,doc):
        exact(doc,("account_scope","workspace","session_id","model_digest","exam_version"))
        result=cls(**doc)
        result.validate()
        return result


@dataclass(frozen=True)
class Plan:
    binding:Binding
    step_id:str
    checkpoint_digest:str
    stage:str
    execution_kind:str
    def validate(self):
        self.binding.validate()
        require(ident(self.step_id) and digest(self.checkpoint_digest)
                and isinstance(self.stage,str) and self.stage in STAGE_KIND
                and self.execution_kind==STAGE_KIND[self.stage], "INVALID_PLAN")
    @classmethod
    def from_wire(cls,binding,doc):
        exact(doc,("step_id","checkpoint_digest","stage","execution_kind"))
        p=cls(binding,**doc);p.validate();return p


@dataclass(frozen=True)
class Result:
    evidence_sha256:str
    actual_tokens:int
    execution_kind:str
    status:str="assessment_pending"
    def validate(self):
        require(self.status=="assessment_pending" and digest(self.evidence_sha256)
                and uint(self.actual_tokens) and ((self.execution_kind==LOCAL and self.actual_tokens==0)
                or (self.execution_kind==PROVIDER and 0<self.actual_tokens<=RESERVE)), "EVIDENCE_INVALID")


def check_quota(q,binding,now):
    # Normalized result is internal only. Transport never accepts normalized
    # quota flags submitted by a caller.
    require(type(q) is dict and q.get("scope")==binding.account_scope
            and q.get("workspaceId")==binding.workspace
            and q.get("model")==MODEL and q.get("region")==REGION
            and q.get("deployment")==DEPLOYMENT
            and q.get("verifiedByProvider") is True and q.get("freeQuotaOnly") is True,
            "FREE_QUOTA_UNVERIFIED")
    require(uint(now) and uint(q.get("observedMs")) and 0<=now-q["observedMs"]<=60000
            and uint(q.get("expiresMs")) and q["expiresMs"]>now+300000
            and uint(q.get("protectionConfirmedSinceMs"))
            and q["protectionConfirmedSinceMs"]<=now-1800000
            and uint(q.get("remaining")) and q["remaining"]>=RESERVE+MARGIN,
            "FREE_QUOTA_INSUFFICIENT")


def verify_quota(envelope,key,binding,nonce,now):
    require(nonce_ok(nonce),"INVALID_NONCE")
    q=verified_payload(envelope,key)
    exact(q,("v","source","scope","workspaceId","model","region","deployment","nonce",
             "observedMs","expiresMs","remaining","total","freeQuotaOnly","validQuota",
             "protectionConfirmedSinceMs"))
    require(type(q["v"]) is int and q["v"]==1 and q["source"]=="alibaba-cli-2.28.0"
            and q["nonce"]==nonce and q["validQuota"] is True
            and uint(q["total"]) and uint(q["remaining"]) and q["remaining"]<=q["total"],
            "FREE_QUOTA_UNVERIFIED")
    # Authenticity derives from the independently configured broker public key.
    q={**q,"verifiedByProvider":True}
    check_quota(q,binding,now)
    return q


def verify_admission(envelope,key,plan,now):
    """Attestation from the existing trusted deployment/Academy authority.
    No issuer or self-signed fallback exists in this service. The caller
    cannot submit it in a request; a private operator-controlled mount supplies it.
    """
    q=verified_payload(envelope,key)
    exact(q,("v","kind","scope","workspaceId","sessionId","modelDigest","examVersion",
             "stepId","checkpointDigest","stage","executionKind","contextOK","stateAligned","ownerApproved",
             "resourceOK","foundationReady","observedMs","expiresMs"))
    b=plan.binding
    require(type(q["v"]) is int and q["v"]==2 and q["kind"]=="academy-admission"
            and (q["scope"],q["workspaceId"],q["sessionId"],q["modelDigest"],q["examVersion"],
                 q["stepId"],q["checkpointDigest"],q["stage"],q["executionKind"])==
            (b.account_scope,b.workspace,b.session_id,b.model_digest,b.exam_version,
             plan.step_id,plan.checkpoint_digest,plan.stage,plan.execution_kind),"ADMISSION_BINDING")
    require(all(q[x] is True for x in ("contextOK","stateAligned","ownerApproved","resourceOK")),
            "PROJECT_DISABLED")
    require(type(q["foundationReady"]) is bool and
            (plan.stage=="foundation" or q["foundationReady"] is True),"FOUNDATION_REQUIRED")
    require(uint(now) and uint(q["observedMs"]) and uint(q["expiresMs"])
            and 0<=now-q["observedMs"]<=60000 and now+5000<q["expiresMs"]
            and 0<q["expiresMs"]-q["observedMs"]<=60000,"ADMISSION_STALE")
