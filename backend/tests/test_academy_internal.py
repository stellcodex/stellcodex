"""API and transaction tests; only synthetic signatures, no provider and no real data."""
import base64
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from hashlib import sha256
import importlib.util
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from dataclasses import asdict,replace
from unittest.mock import patch
import uuid
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from fastapi import FastAPI
from fastapi.testclient import TestClient
from app.api.v1.routes.academy_internal import router
from app.services.academy_bridge import Bridge,get_bridge
from app.services.academy_contract import Binding
from app.services.academy_execution_store import AcademyExecutionStore

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("academy_schema",ROOT/"alembic/versions/7acade270001_academy_execution_bridge.py")
schema=importlib.util.module_from_spec(spec);spec.loader.exec_module(schema)
D=lambda s:sha256(s.encode()).hexdigest()
TOKEN="a"*64
DSN=os.environ.get("ACADEMY_TEST_POSTGRES_DSN")
BASE=1_800_000_000_000

def sign(data,key):
    raw=json.dumps(data,sort_keys=True,separators=(",",":")).encode()
    enc=lambda b:base64.urlsafe_b64encode(b).decode().rstrip("=")
    return {"payload":enc(raw),"signature":enc(key.sign(raw))}

class SQLiteStore(AcademyExecutionStore):
    def _sql(self,s):return s.replace(" FOR UPDATE","").replace("%s","?")
    def _start(self,db):db.execute("BEGIN IMMEDIATE")

class Shared:
    def init_fixture(self):
        self.at=BASE
        self.binding=Binding("fixture-account","fixture-ws","original-session",D("original-model"),"exam-v1")
        self.plan={"step_id":"step-one","checkpoint_digest":D("checkpoint-1"),"stage":"specialist","execution_kind":"qwen-provider"}
        self.qkey=Ed25519PrivateKey.generate();self.akey=Ed25519PrivateKey.generate()
        self.quota_patch={};self.admission_patch={}
        self.store=self.Store(self.connect,clock=lambda:self.at)
        with closing(self.connect()) as db:
            try:
                cur=db.cursor()
                for stmt in schema.DDL:cur.execute(stmt)
                # Migration must not create/enable a control binding.
                cur.execute("SELECT COUNT(*) FROM academy_execution_control")
                self.assertEqual(cur.fetchone()[0],0)
                cur.execute(self.store._sql("INSERT INTO academy_execution_control VALUES(%s,%s,%s,%s,%s,TRUE)"),
                            tuple(asdict(self.binding).values()))
                db.commit()
            except Exception:db.rollback();raise
        self.bridge=Bridge(token=TOKEN,binding=self.binding,store=self.store,quota_key=self.qkey.public_key(),
                           admission_key=self.akey.public_key(),read_admission=self.admission,
                           clock=lambda:self.at)
        self.app=FastAPI();self.app.include_router(router,prefix="/api/v1")
        self.app.dependency_overrides[get_bridge]=lambda:self.bridge
        self.client=TestClient(self.app);self.addCleanup(self.client.close)
    def admission(self):
        b=self.binding;p=self.plan
        data={"v":2,"kind":"academy-admission","scope":b.account_scope,"workspaceId":b.workspace,
              "sessionId":b.session_id,"modelDigest":b.model_digest,"examVersion":b.exam_version,
              "stepId":p["step_id"],"checkpointDigest":p["checkpoint_digest"],"stage":p["stage"],"executionKind":p["execution_kind"],
              "contextOK":True,"stateAligned":True,"ownerApproved":True,"resourceOK":True,
              "foundationReady":p["stage"]=="specialist","observedMs":self.at,"expiresMs":self.at+60000}
        data.update(self.admission_patch);return sign(data,self.akey)
    def quota(self,n):
        b=self.binding
        data={"v":1,"source":"alibaba-cli-2.28.0","scope":b.account_scope,"workspaceId":b.workspace,
              "model":"qwen4-max","region":"ap-southeast-1","deployment":"International",
              "nonce":n,"observedMs":self.at,"expiresMs":self.at+86400000,
              "remaining":100000,"total":200000,"freeQuotaOnly":True,"validQuota":True,
              "protectionConfirmedSinceMs":self.at-1800000}
        data.update(self.quota_patch);return sign(data,self.qkey)
    def post(self,action,data,token=TOKEN,headers=None):
        return self.client.post("/api/v1/internal/academy/"+action,json=data,
                                headers=headers if headers is not None else {"X-Academy-Token":token})
    def success(self,r):
        self.assertEqual(r.status_code,200,r.text);return r.json()
    def reason(self,r,code):
        self.assertEqual(r.status_code,409,r.text);self.assertEqual(r.json()["detail"],code)
    def challenge(self,phase="reserve",rid=None):
        return self.success(self.post("challenge",{"phase":phase,"reservation":rid,"plan":self.plan}))["nonce"]
    def reserve_args(self,n=None):
        n=n or self.challenge()
        return {"plan":self.plan,"nonce":n,"quota_envelope":self.quota(n)}
    def reserve(self):
        return self.success(self.post("reserve",self.reserve_args()))["reservation"]
    def begin_args(self,rid):
        n=self.challenge("begin",rid)
        return {"reservation":rid,"plan":self.plan,"nonce":n,"quota_envelope":self.quota(n)}
    def begin(self,rid):
        self.assertEqual(self.success(self.post("begin",self.begin_args(rid)))["status"],"inflight")
    def finish_args(self,rid,**kw):
        return {"reservation":rid,"plan":self.plan,"actual_tokens":0 if self.plan["stage"]=="foundation" else 100,
                "evidence_sha256":D("synthetic"),"execution_kind":self.plan["execution_kind"],**kw}
    def finish(self,rid):
        self.assertEqual(self.success(self.post("finish",self.finish_args(rid)))["status"],"assessment_pending")
    def local_plan(self):
        self.plan={**self.plan,"stage":"foundation","execution_kind":"foundation-local-smoke","step_id":"foundation.provenance"}
    def local_args(self,rid,**kw):
        return {"reservation":rid,"plan":self.plan,"identity":{k:getattr(self.binding,k) for k in ("session_id","model_digest","exam_version")},**kw}
    def ledger(self):
        with closing(self.connect()) as db:
            cur=db.cursor();cur.execute("SELECT execution_kind,actual,reserve,status FROM academy_execution_jobs ORDER BY created_ms");return cur.fetchall()

    def statuses(self):
        with closing(self.connect()) as db:
            cur=db.cursor();cur.execute("SELECT status FROM academy_execution_jobs ORDER BY created_ms");return cur.fetchall()
    def advance(self,n=2):
        self.at+=600000;self.plan={"step_id":"step-"+str(n),"checkpoint_digest":D("checkpoint-"+str(n)),"stage":"specialist","execution_kind":"qwen-provider"}
    def test_two_intervals_resume(self):
        r1=self.reserve();self.begin(r1);self.finish(r1)
        self.advance();self.bridge.store=self.Store(self.connect,clock=lambda:self.at)
        r2=self.reserve();self.begin(r2);self.finish(r2)
        self.assertNotEqual(r1,r2);self.assertEqual(self.statuses(),[("assessment_pending",),("assessment_pending",)])
    def test_auth_and_bootstrap_token_not_accepted(self):
        self.assertEqual(self.post("challenge",{},token="b"*64).status_code,403)
        self.assertEqual(self.post("challenge",{},headers={"X-Internal-Token":TOKEN}).status_code,403)
        self.assertEqual(self.post("challenge",{},headers=[("X-Academy-Token",TOKEN),("X-Academy-Token",TOKEN)]).status_code,403)
    def test_disabled_default(self):
        self.app.dependency_overrides[get_bridge]=lambda:None
        self.assertEqual(self.post("challenge",{}).status_code,503)
        with patch.dict(os.environ,{"STELL_ACADEMY_BRIDGE_ENABLED":"0"}):self.assertIsNone(get_bridge())
    def test_api_rejects_untrusted_scope_and_admission(self):
        self.reason(self.post("challenge",{"phase":"reserve","reservation":None,"plan":{**self.plan,"scope":"other"} }),"INVALID_SCHEMA")
        self.reason(self.post("challenge",{"phase":"reserve","reservation":None,"plan":self.plan,"ownerApproved":True}),"INVALID_SCHEMA")
    def test_wrong_nonce_or_wrong_binding(self):
        args=self.reserve_args()
        self.quota_patch={"nonce":"0"*32}
        args["quota_envelope"]=self.quota(args["nonce"])
        self.reason(self.post("reserve",args),"FREE_QUOTA_UNVERIFIED")
        self.quota_patch={"workspaceId":"wrong"}
        args["quota_envelope"]=self.quota(args["nonce"])
        self.reason(self.post("reserve",args),"FREE_QUOTA_UNVERIFIED")
        self.assertEqual(self.statuses(),[])
    def test_normalized_quota_or_bad_signature_is_refused(self):
        args=self.reserve_args()
        self.reason(self.post("reserve",{**args,"quota_envelope":{"verifiedByProvider":True,"freeQuotaOnly":True}}),"INVALID_SCHEMA")
        args["quota_envelope"]["signature"]="AAAA"
        self.reason(self.post("reserve",args),"SIGNATURE_INVALID")
    def test_free_protection_off_after_reservation(self):
        rid=self.reserve();args=self.begin_args(rid)
        self.quota_patch={"freeQuotaOnly":False};args["quota_envelope"]=self.quota(args["nonce"])
        self.reason(self.post("begin",args),"FREE_QUOTA_UNVERIFIED")
        self.success(self.post("abort",{"reservation":rid,"uncertain":False}))
        self.assertEqual(self.statuses(),[("cancelled",)])
    def test_zero_and_expired_quota(self):
        args=self.reserve_args()
        for patch in ({"remaining":0},{"expiresMs":self.at+100},{"observedMs":self.at-60001}):
            self.quota_patch=patch;args["quota_envelope"]=self.quota(args["nonce"])
            self.reason(self.post("reserve",args),"FREE_QUOTA_INSUFFICIENT")
        self.assertEqual(self.statuses(),[])
    def test_challenge_replay_and_phase(self):
        args=self.reserve_args();rid=self.success(self.post("reserve",args))["reservation"]
        self.reason(self.post("reserve",args),"CHALLENGE_INVALID")
        self.reason(self.post("begin",{**args,"reservation":rid}),"CHALLENGE_INVALID")
        begin=self.begin_args(rid);self.success(self.post("begin",begin))
        self.reason(self.post("begin",begin),"CHALLENGE_INVALID")
    def test_challenge_expiration(self):
        n=self.challenge();self.at+=60001
        self.reason(self.post("reserve",self.reserve_args(n)),"CHALLENGE_INVALID")
    def test_stale_or_wrong_admission(self):
        self.admission_patch={"contextOK":False}
        self.reason(self.post("challenge",{"phase":"reserve","reservation":None,"plan":self.plan}),"PROJECT_DISABLED")
        self.admission_patch={"workspaceId":"other"}
        self.reason(self.post("challenge",{"phase":"reserve","reservation":None,"plan":self.plan}),"ADMISSION_BINDING")
        self.admission_patch={"observedMs":self.at-60001}
        self.reason(self.post("challenge",{"phase":"reserve","reservation":None,"plan":self.plan}),"ADMISSION_STALE")
    def test_specialist_requires_foundation(self):
        self.admission_patch={"foundationReady":False}
        self.reason(self.post("challenge",{"phase":"reserve","reservation":None,"plan":self.plan}),"FOUNDATION_REQUIRED")
    def test_pause_between_reserve_and_begin(self):
        rid=self.reserve();args=self.begin_args(rid);self.store.set_paused(self.binding)
        self.reason(self.post("begin",args),"PROJECT_DISABLED")
        self.success(self.post("abort",{"reservation":rid,"uncertain":False}))
        self.assertEqual(self.statuses(),[("cancelled",)])
    def test_uncertain_begun_call_not_retried(self):
        rid=self.reserve();self.begin(rid)
        # Even a lost begin response marked "not sent" must be uncertain.
        self.success(self.post("abort",{"reservation":rid,"uncertain":False}))
        self.advance();self.reason(self.post("reserve",self.reserve_args()),"UNRECONCILED_REQUEST")
        self.assertEqual(self.statuses(),[("unknown",)])
    def test_finish_during_pause_no_new_work(self):
        rid=self.reserve();self.begin(rid);self.store.set_paused(self.binding);self.finish(rid)
        self.assertEqual(self.statuses(),[("assessment_pending",)])
        self.advance();self.reason(self.post("challenge",{"phase":"reserve","reservation":None,"plan":self.plan}),"PROJECT_DISABLED")
    def test_parallel_reservation_only_one(self):
        args=[self.reserve_args(),self.reserve_args()]
        with ThreadPoolExecutor(max_workers=2) as ex:r=list(ex.map(lambda a:self.post("reserve",a),args))
        self.assertEqual(sum(x.status_code==200 for x in r),1)
        self.assertEqual(self.statuses(),[("reserved",)])
    def test_daily_cap_and_slot(self):
        rid=self.reserve();self.begin(rid);self.finish(rid)
        self.reason(self.post("reserve",self.reserve_args()),"SLOT_NOT_DUE")
        self.advance(2);rid=self.reserve();self.begin(rid);self.finish(rid)
        self.advance(3);self.reason(self.post("reserve",self.reserve_args()),"DAILY_LIMIT")
    def test_unprovisioned_rejected(self):
        with closing(self.connect()) as db:
            cur=db.cursor();cur.execute("DELETE FROM academy_execution_control");db.commit()
        self.reason(self.post("challenge",{"phase":"reserve","reservation":None,"plan":self.plan}),"CONTROL_UNPROVISIONED")
    def test_local_zero_usage_and_ack_after_pause(self):
        self.local_plan();rid=self.reserve();self.begin(rid)
        self.assertEqual(self.success(self.post("local_authorize",self.local_args(rid))),{"status":"inflight","reservation":rid})
        self.store.set_paused(self.binding)
        self.reason(self.post("local_authorize",self.local_args(rid)),"PROJECT_DISABLED")
        self.finish(rid)
        self.at+=600001
        self.assertEqual(self.success(self.post("local_ack",self.local_args(rid,evidence_sha256=D("synthetic")))),
                         {"status":"assessment_pending","reservation":rid,"evidence_sha256":D("synthetic")})
        self.assertEqual(self.ledger(),[("foundation-local-smoke",0,4096,"assessment_pending")])
    def test_local_usage_cannot_be_positive_or_boolean(self):
        self.local_plan();rid=self.reserve();self.begin(rid)
        for value in (1,False,-1):
            self.reason(self.post("finish",self.finish_args(rid,actual_tokens=value)),"EVIDENCE_INVALID")
        self.assertEqual(self.ledger(),[("foundation-local-smoke",None,4096,"inflight")])
    def test_provider_cannot_claim_zero_or_local_kind(self):
        rid=self.reserve();self.begin(rid)
        self.reason(self.post("finish",self.finish_args(rid,actual_tokens=0)),"EVIDENCE_INVALID")
        self.reason(self.post("finish",self.finish_args(rid,actual_tokens=0,execution_kind="foundation-local-smoke")),"EVIDENCE_KIND_MISMATCH")
        self.local_plan()
        self.reason(self.post("local_authorize",self.local_args(rid)),"RESERVATION_INVALID")
    def test_local_ack_scope_identity_plan_digest_and_unknown(self):
        self.local_plan();rid=self.reserve();self.begin(rid)
        a=self.local_args(rid,evidence_sha256=D("synthetic"))
        self.reason(self.post("local_ack",a),"ACK_UNVERIFIED")
        self.reason(self.post("local_ack",{**a,"identity":{**a["identity"],"session_id":"other"}}),"SESSION_BINDING_CHANGED")
        self.reason(self.post("local_ack",{**a,"plan":{**self.plan,"checkpoint_digest":D("other")}}),"RESERVATION_INVALID")
        self.success(self.post("abort",{"reservation":rid,"uncertain":True}))
        self.reason(self.post("local_ack",a),"ACK_UNVERIFIED")
        self.reason(self.post("finish",self.finish_args(rid)),"RESERVATION_INVALID")
    def test_ack_exact_digest_and_not_new_inference(self):
        self.local_plan();rid=self.reserve();self.begin(rid);self.finish(rid)
        a=self.local_args(rid,evidence_sha256=D("other"))
        self.reason(self.post("local_ack",a),"ACK_UNVERIFIED")
        self.reason(self.post("local_authorize",self.local_args(rid)),"RESERVATION_INVALID")
        self.assertEqual(self.post("local_ack",a,token="b"*64).status_code,403)
        self.reason(self.post("finish",self.finish_args(rid)),"RESERVATION_INVALID")
        self.assertEqual(self.ledger(),[("foundation-local-smoke",0,4096,"assessment_pending")])
    def test_local_has_same_quota_and_daily_cap(self):
        self.local_plan();rid=self.reserve();self.begin(rid);self.finish(rid)
        self.advance(2);self.local_plan()
        self.quota_patch={"remaining":0}
        args=self.reserve_args();self.reason(self.post("reserve",args),"FREE_QUOTA_INSUFFICIENT")
        self.quota_patch={};rid=self.reserve();self.begin(rid);self.finish(rid)
        self.advance(3);self.local_plan()
        self.reason(self.post("reserve",self.reserve_args()),"DAILY_LIMIT")
    def test_signed_kind_and_v2_are_mandatory(self):
        self.local_plan()
        self.admission_patch={"executionKind":"qwen-provider"}
        a={"phase":"reserve","reservation":None,"plan":self.plan}
        self.reason(self.post("challenge",a),"ADMISSION_BINDING")
        self.admission_patch={"v":1}
        self.reason(self.post("challenge",a),"ADMISSION_BINDING")
        self.admission_patch={}
        self.reason(self.post("challenge",{**a,"plan":{**self.plan,"execution_kind":"qwen-provider"}}),"INVALID_PLAN")
    def test_kind_bound_to_nonce(self):
        self.local_plan()
        n=self.challenge()
        self.plan={**self.plan,"stage":"specialist","execution_kind":"qwen-provider"}
        self.reason(self.post("reserve",self.reserve_args(n)),"CHALLENGE_INVALID")
        self.assertEqual(self.statuses(),[])
    def test_database_rejects_cross_kind_usage(self):
        self.local_plan();rid=self.reserve();self.begin(rid)
        with closing(self.connect()) as db:
            cur=db.cursor()
            with self.assertRaises(Exception):
                cur.execute(self.store._sql("UPDATE academy_execution_jobs SET status='assessment_pending',actual=99,evidence_sha256=%s WHERE reservation=%s"),(D("forged"),rid))
            db.rollback()
        self.assertEqual(self.ledger(),[("foundation-local-smoke",None,4096,"inflight")])
    def test_authorize_local_expired_inflight(self):
        self.local_plan();rid=self.reserve();self.begin(rid)
        self.at+=60001
        self.reason(self.post("local_authorize",self.local_args(rid)),"RESERVATION_INVALID")
    def test_malformed_and_bounded_body(self):
        h={"X-Academy-Token":TOKEN,"Content-Type":"application/json"}
        for body,code in ((b'{"phase":1,"phase":2}',"DUPLICATE_MEMBER"),(b'x'*32769,"BODY_LIMIT")):
            r=self.client.post("/api/v1/internal/academy/challenge",content=body,headers=h)
            self.reason(r,code)
    def test_late_transaction_rejected(self):
        args=self.reserve_args()
        self.store.clock=lambda:self.at+2001
        self.reason(self.post("reserve",args),"TRANSACTION_STALE")
        self.assertEqual(self.statuses(),[])

class SQLiteTests(Shared,unittest.TestCase):
    Store=SQLiteStore
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.db=Path(self.tmp.name)/"fixture.sqlite"
        self.init_fixture()
    def connect(self):return sqlite3.connect(self.db,timeout=5)

@unittest.skipUnless(DSN,"disposable PostgreSQL fixture not configured")
class PostgresTests(Shared,unittest.TestCase):
    Store=AcademyExecutionStore
    def setUp(self):
        import psycopg2
        from psycopg2.extensions import parse_dsn
        from psycopg2 import sql
        self.driver=psycopg2
        if parse_dsn(DSN).get("dbname")!="academy_test":raise AssertionError("non-fixture database refused")
        self.name="academy_test_"+uuid.uuid4().hex
        with closing(self.driver.connect(DSN)) as db:
            with db.cursor() as cur:cur.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(self.name)))
            db.commit()
        self.addCleanup(self.drop)
        self.init_fixture()
    def connect(self):return self.driver.connect(DSN,options="-c search_path="+self.name)
    def drop(self):
        from psycopg2 import sql
        with closing(self.driver.connect(DSN)) as db:
            with db.cursor() as cur:cur.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(self.name)))
            db.commit()

if __name__=="__main__":unittest.main()
