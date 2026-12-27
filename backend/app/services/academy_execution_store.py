"""Backend transaction port; PostgreSQL row lock, no DDL execution or direct UI.
All methods are for the trusted, reviewed backend runtime composition only.
SQLite is used solely by a test subclass, not by this production-shaped adapter.
"""
from __future__ import annotations
from contextlib import contextmanager
from datetime import datetime, timezone
import secrets
import time

# In deployment this contract is versioned/shared via the reviewed service boundary.
from app.services.academy_contract import (Blocked, INTERVAL_MS, RESERVE, MARGIN, DAILY,
                                         check_quota, require, digest, uint, Result, nonce_ok, LOCAL)


class AcademyExecutionStore:
    def __init__(self, connect, clock=None):
        self.connect=connect
        self.clock=clock or (lambda:time.time_ns()//1_000_000)

    def locked_at(self,at):
        now=self.clock()
        require(uint(now) and 0<=now-at<=2000,"TRANSACTION_STALE")
        return now

    def _sql(self, sql):
        return sql

    def _start(self, db):
        # DBAPI default PostgreSQL transaction; no autocommit.
        require(getattr(db,"autocommit",False) is False, "TRANSACTION_REQUIRED")
        with db.cursor() as cur:
            cur.execute("SET LOCAL lock_timeout='2s'")
            cur.execute("SET LOCAL statement_timeout='4s'")

    @contextmanager
    def tx(self):
        db=self.connect()
        try:
            self._start(db)
            cur=db.cursor()
            try:
                yield cur
                db.commit()
            except BaseException:
                db.rollback()
                raise
            finally:
                cur.close()
        finally:
            db.close()

    def query(self,cur,sql,args=()):
        cur.execute(self._sql(sql),args)
        return cur

    def control(self,cur,b):
        row=self.query(cur,"SELECT workspace,session_id,model_digest,exam_version,enabled FROM academy_execution_control WHERE account_scope=%s FOR UPDATE",(b.account_scope,)).fetchone()
        require(row is not None,"CONTROL_UNPROVISIONED")
        require(tuple(row[:4])==(b.workspace,b.session_id,b.model_digest,b.exam_version),"SESSION_BINDING_CHANGED")
        return bool(row[4])

    def set_paused(self,b):
        with self.tx() as cur:
            self.control(cur,b)
            self.query(cur,"UPDATE academy_execution_control SET enabled=FALSE WHERE account_scope=%s",(b.account_scope,))

    def issue_challenge(self,plan,phase,rid,at):
        b=plan.binding
        plan.validate()
        require(phase in ("reserve","begin") and ((phase=="reserve" and rid is None)
                or (phase=="begin" and digest(rid))),"INVALID_PHASE")
        with self.tx() as cur:
            require(self.control(cur,b),"PROJECT_DISABLED")
            at=self.locked_at(at)
            if phase=="begin":
                row=self.query(cur,"SELECT status,session_id,model_digest,exam_version,step_id,checkpoint_digest,stage,execution_kind FROM academy_execution_jobs WHERE account_scope=%s AND reservation=%s",(b.account_scope,rid)).fetchone()
                require(row is not None and tuple(row)==("reserved",b.session_id,b.model_digest,b.exam_version,plan.step_id,plan.checkpoint_digest,plan.stage,plan.execution_kind),"RESERVATION_INVALID")
            # Limit live challenge fanout; expired challenges are disposable, not
            # training evidence. Used challenges remain auditable in this release.
            self.query(cur,"DELETE FROM academy_execution_challenges WHERE account_scope=%s AND consumed=FALSE AND expires_ms<=%s",(b.account_scope,at))
            n=self.query(cur,"SELECT COUNT(*) FROM academy_execution_challenges WHERE account_scope=%s AND consumed=FALSE",(b.account_scope,)).fetchone()[0]
            require(n<4,"CHALLENGE_BUSY")
            nonce=secrets.token_hex(16)
            self.query(cur,"INSERT INTO academy_execution_challenges(nonce,account_scope,phase,reservation,step_id,checkpoint_digest,stage,execution_kind,expires_ms,consumed) VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,FALSE)",
                       (nonce,b.account_scope,phase,rid,plan.step_id,plan.checkpoint_digest,plan.stage,plan.execution_kind,at+60000))
            return nonce

    def consume_challenge(self,cur,plan,phase,rid,nonce,at):
        require(nonce_ok(nonce),"INVALID_NONCE")
        row=self.query(cur,"SELECT phase,reservation,step_id,checkpoint_digest,stage,execution_kind,expires_ms,consumed FROM academy_execution_challenges WHERE account_scope=%s AND nonce=%s FOR UPDATE",(plan.binding.account_scope,nonce)).fetchone()
        require(row is not None and tuple(row[:6])==(phase,rid,plan.step_id,plan.checkpoint_digest,plan.stage,plan.execution_kind)
                and not row[7] and at<row[6],"CHALLENGE_INVALID")
        require(self.query(cur,"UPDATE academy_execution_challenges SET consumed=TRUE WHERE account_scope=%s AND nonce=%s AND consumed=FALSE",(plan.binding.account_scope,nonce)).rowcount==1,"CHALLENGE_INVALID")

    def reserve(self,plan,q,at,nonce):
        b=plan.binding
        plan.validate()
        check_quota(q,b,at)
        slot=at//INTERVAL_MS
        day=datetime.fromtimestamp(at/1000,timezone.utc).date().isoformat()
        with self.tx() as cur:
            require(self.control(cur,b),"PROJECT_DISABLED")
            locked=self.locked_at(at)
            require(locked//INTERVAL_MS==slot,"SLOT_NOT_DUE")
            at=locked;check_quota(q,b,at)
            day=datetime.fromtimestamp(at/1000,timezone.utc).date().isoformat()
            self.consume_challenge(cur,plan,"reserve",None,nonce,at)
            active=self.query(cur,"SELECT 1 FROM academy_execution_jobs WHERE account_scope=%s AND status IN ('reserved','inflight','unknown') LIMIT 1",(b.account_scope,)).fetchone()
            require(active is None,"UNRECONCILED_REQUEST")
            prev=self.query(cur,"SELECT MAX(slot),MAX(created_ms) FROM academy_execution_jobs WHERE account_scope=%s",(b.account_scope,)).fetchone()
            require(prev[0] is None or (slot>prev[0] and at-prev[1]>=INTERVAL_MS),"SLOT_NOT_DUE")
            same=self.query(cur,"SELECT 1 FROM academy_execution_jobs WHERE account_scope=%s AND session_id=%s AND step_id=%s AND checkpoint_digest=%s AND status='assessment_pending' LIMIT 1",(b.account_scope,b.session_id,plan.step_id,plan.checkpoint_digest)).fetchone()
            require(same is None,"STEP_ALREADY_RECORDED")
            # Conservative UTC daily cap and local lag. Cancelled reservations
            # are retained for audit and conservatively count against the cap.
            used=self.query(cur,"SELECT COALESCE(SUM(reserve),0) FROM academy_execution_jobs WHERE account_scope=%s AND day=%s",(b.account_scope,day)).fetchone()[0]
            lag=self.query(cur,"SELECT COALESCE(SUM(reserve),0) FROM academy_execution_jobs WHERE account_scope=%s AND created_ms>=%s",(b.account_scope,at-INTERVAL_MS)).fetchone()[0]
            require(used+RESERVE<=DAILY,"DAILY_LIMIT")
            require(q["remaining"]>=RESERVE+MARGIN+lag,"LOW_QUOTA")
            rid=secrets.token_hex(32)
            self.query(cur,"INSERT INTO academy_execution_jobs(reservation,account_scope,session_id,model_digest,exam_version,step_id,checkpoint_digest,stage,execution_kind,slot,created_ms,day,reserve,status) VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,'reserved')",(rid,b.account_scope,b.session_id,b.model_digest,b.exam_version,plan.step_id,plan.checkpoint_digest,plan.stage,plan.execution_kind,slot,at,day,RESERVE))
            return rid

    def begin_call(self,plan,rid,q,at,nonce):
        b=plan.binding
        check_quota(q,b,at)
        with self.tx() as cur:
            require(self.control(cur,b),"PROJECT_DISABLED")
            at=self.locked_at(at);check_quota(q,b,at)
            self.consume_challenge(cur,plan,"begin",rid,nonce,at)
            row=self.query(cur,"SELECT status,session_id,model_digest,exam_version,step_id,checkpoint_digest,stage,execution_kind,slot,created_ms FROM academy_execution_jobs WHERE account_scope=%s AND reservation=%s",(b.account_scope,rid)).fetchone()
            require(row is not None and tuple(row[:8])==("reserved",b.session_id,b.model_digest,b.exam_version,plan.step_id,plan.checkpoint_digest,plan.stage,plan.execution_kind),"RESERVATION_INVALID")
            require(at//INTERVAL_MS==row[8] and 0<=at-row[9]<=60_000,"RESERVATION_EXPIRED")
            lag=self.query(cur,"SELECT COALESCE(SUM(reserve),0) FROM academy_execution_jobs WHERE account_scope=%s AND reservation<>%s AND created_ms>=%s",(b.account_scope,rid,at-INTERVAL_MS)).fetchone()[0]
            require(q["remaining"]>=RESERVE+MARGIN+lag,"LOW_QUOTA")
            n=self.query(cur,"UPDATE academy_execution_jobs SET status='inflight' WHERE account_scope=%s AND reservation=%s AND status='reserved'",(b.account_scope,rid)).rowcount
            require(n==1,"RESERVATION_INVALID")

    def job(self,cur,plan,rid):
        b=plan.binding
        row=self.query(cur,"SELECT session_id,model_digest,exam_version,step_id,checkpoint_digest,stage,execution_kind,status,created_ms,actual,evidence_sha256 FROM academy_execution_jobs WHERE account_scope=%s AND reservation=%s FOR UPDATE",(b.account_scope,rid)).fetchone()
        require(row is not None and tuple(row[:7])==(b.session_id,b.model_digest,b.exam_version,plan.step_id,plan.checkpoint_digest,plan.stage,plan.execution_kind),"RESERVATION_INVALID")
        return row

    def finish(self,plan,rid,result):
        b=plan.binding
        plan.validate()
        require(type(result) is Result and result.execution_kind==plan.execution_kind,"EVIDENCE_KIND_MISMATCH")
        result.validate()
        with self.tx() as cur:
            self.control(cur,b)  # result recording can occur after a pause
            row=self.job(cur,plan,rid)
            require(row[7]=="inflight","RESERVATION_INVALID")
            n=self.query(cur,"UPDATE academy_execution_jobs SET status='assessment_pending',actual=%s,evidence_sha256=%s WHERE account_scope=%s AND reservation=%s AND status='inflight'",(result.actual_tokens,result.evidence_sha256,b.account_scope,rid)).rowcount
            require(n==1,"RESERVATION_INVALID")

    def local_authorize(self,plan,rid,at):
        # Read-only, no new dispatch reservation. The caller must still use the
        # existing local journal before invoking the one bounded local model.
        require(plan.execution_kind==LOCAL,"EVIDENCE_KIND_MISMATCH")
        with self.tx() as cur:
            require(self.control(cur,plan.binding),"PROJECT_DISABLED")
            at=self.locked_at(at)
            row=self.job(cur,plan,rid)
            require(row[7]=="inflight" and 0<=at-row[8]<=60000 and
                    at//INTERVAL_MS==row[8]//INTERVAL_MS,"RESERVATION_INVALID")

    def local_ack(self,plan,rid,evidence):
        # Lookup only; never makes an unknown/inflight result eligible.
        # Allowed after pause/attestation expiry because it is not new work.
        require(plan.execution_kind==LOCAL and digest(evidence),"EVIDENCE_KIND_MISMATCH")
        with self.tx() as cur:
            self.control(cur,plan.binding)
            row=self.job(cur,plan,rid)
            require(row[7]=="assessment_pending" and row[9]==0 and row[10]==evidence,
                    "ACK_UNVERIFIED")

    def abort(self,b,rid,uncertain):
        with self.tx() as cur:
            self.control(cur,b)
            row=self.query(cur,"SELECT session_id,model_digest,exam_version FROM academy_execution_jobs WHERE account_scope=%s AND reservation=%s FOR UPDATE",(b.account_scope,rid)).fetchone()
            require(row is not None and tuple(row)==(b.session_id,b.model_digest,b.exam_version),"RESERVATION_INVALID")
            if uncertain:
                # Any possibly dispatched call needs operator reconciliation.
                self.query(cur,"UPDATE academy_execution_jobs SET status='unknown' WHERE account_scope=%s AND reservation=%s AND status IN ('reserved','inflight')",(b.account_scope,rid))
            else:
                # If begin_call committed before an interrupted response, mark
                # uncertain, never cancel an inflight request as definitely unused.
                self.query(cur,"UPDATE academy_execution_jobs SET status=CASE WHEN status='inflight' THEN 'unknown' ELSE 'cancelled' END WHERE account_scope=%s AND reservation=%s AND status IN ('reserved','inflight')",(b.account_scope,rid))
