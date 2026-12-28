"""G-003 PG15 PITR and transaction fencing. Disposable owner-approved public runner only."""
from __future__ import annotations
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib, importlib.util, json, os, secrets, shutil, subprocess, sys, tempfile, time
from datetime import datetime, timezone
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

ROOT=Path(__file__).resolve().parent
HELPER=ROOT.parent/"DOCKER"/"docker_drill.py"
HELPER_SHA="8b7b9ed639c0c15736da220ef1fc1f97dac418b82310e5d0c2751c22d60373e0"
PG="postgres@sha256:d779f60c7ab018259d986f11f14f5ab741e76f94d2d8781019d1b946bb4bd4f7"
BRANCH="refs/heads/docs/stellnext-g003-pg15-residual-probe"
def sha(x):return hashlib.sha256(x).hexdigest()
def canon(x):return json.dumps(x,sort_keys=True,separators=(",",":")).encode()
def now():return datetime.now(timezone.utc).isoformat(timespec="seconds")
def req(ok,why):
    if not ok:raise AssertionError(why)

# The lock order is always control row -> job row. Every claim/finish/recovery
# transaction takes the same row lock so a validated old epoch cannot commit
# after fencing. Only an atomic durable receipt is claimed exactly once.
SCHEMA="""
CREATE TABLE control(id int PRIMARY KEY CHECK(id=1), epoch bigint NOT NULL,
  active_release text NOT NULL, release_generation bigint NOT NULL);
INSERT INTO control VALUES(1,1,'baseline',1);
CREATE TABLE markers(id text PRIMARY KEY);
INSERT INTO markers VALUES('base');
CREATE TABLE jobs(id text PRIMARY KEY,state text NOT NULL CHECK(state IN('pending','running','done')),
  epoch bigint NOT NULL, owner text);
CREATE TABLE receipts(job_id text PRIMARY KEY REFERENCES jobs(id), value integer NOT NULL);
INSERT INTO jobs VALUES('stale','running',1,'lost-worker'),('race','pending',1,NULL),
 ('done','done',1,'historical');
INSERT INTO receipts VALUES('done',9);
CREATE TABLE releases(id text PRIMARY KEY,verified boolean NOT NULL);
INSERT INTO releases VALUES('baseline',true),('broken',false),('candidate',true);
CREATE OR REPLACE FUNCTION fixture_claim(j text, e bigint, w text) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE cur bigint; n int;
BEGIN
 SELECT epoch INTO cur FROM control WHERE id=1 FOR UPDATE;
 IF cur<>e THEN RETURN false; END IF;
 UPDATE jobs SET state='running',owner=w WHERE id=j AND state='pending' AND epoch=e;
 GET DIAGNOSTICS n=ROW_COUNT; RETURN n=1;
END $$;
CREATE OR REPLACE FUNCTION fixture_finish(j text,e bigint,w text,v int) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE cur bigint; n int;
BEGIN
 SELECT epoch INTO cur FROM control WHERE id=1 FOR UPDATE;
 IF cur<>e THEN RETURN false; END IF;
 UPDATE jobs SET state='done' WHERE id=j AND state='running' AND epoch=e AND owner=w;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RETURN false; END IF;
 INSERT INTO receipts VALUES(j,v); RETURN true;
END $$;
CREATE OR REPLACE FUNCTION fixture_fence() RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE cur bigint;
BEGIN
 SELECT epoch INTO cur FROM control WHERE id=1 FOR UPDATE;
 cur:=cur+1;
 UPDATE control SET epoch=cur WHERE id=1;
 UPDATE jobs SET state='pending',epoch=cur,owner=NULL WHERE state<>'done';
 RETURN cur;
END $$;
CREATE OR REPLACE FUNCTION fixture_activate(r text,expected_generation bigint) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE gen bigint; ok bool;
BEGIN
 SELECT release_generation INTO gen FROM control WHERE id=1 FOR UPDATE;
 SELECT verified INTO ok FROM releases WHERE id=r;
 IF gen<>expected_generation OR ok IS DISTINCT FROM true THEN RETURN false; END IF;
 UPDATE control SET active_release=r,release_generation=gen+1 WHERE id=1;
 PERFORM fixture_fence(); RETURN true;
END $$;
"""

def run():
    req(os.environ.get("G003_TEST_MODE")=="synthetic-free" and os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("GITHUB_REPOSITORY")=="stellcodex/stellcodex" and os.environ.get("GITHUB_REF")==BRANCH,"approved disposable workflow only")
    req(sha(HELPER.read_bytes())==HELPER_SHA,"known runner helper source")
    spec=importlib.util.spec_from_file_location("g003_known_helper",HELPER); h=importlib.util.module_from_spec(spec);spec.loader.exec_module(h)
    d=h.Docker();tests=[];metrics={};images={};versions={};failure=None;stage="setup";started=now();t0=time.monotonic()
    def check(name,ok,criterion):
        tests.append({"test":name,"criterion":criterion,"result":"PASS" if ok else "FAIL"});req(ok,name)
    def deny(name,fn,criterion):
        try:fn()
        except Exception:check(name,True,criterion)
        else:check(name,False,criterion)
    try:
        stage="pull"
        d.call("pull",PG,timeout=240)
        image=json.loads(d.call("image","inspect",PG))[0]
        images["postgres"]={"reference":PG,"id":image["Id"],"repo_digests":image["RepoDigests"]}
        check("pinned_pg15_registry_digest",PG in image["RepoDigests"] and image["Id"].startswith("sha256:"),"C03")
        d.init();check("private_runner_network",json.loads(d.call("network","inspect",d.network))[0]["Internal"],"C01")
        data=d.volume("pg15-source");wal=d.volume("pg15-wal");base=d.volume("pg15-base")
        d.helper(PG,[wal+":/archive",base+":/base"],["-ec","chown postgres:postgres /archive /base; chmod 700 /archive /base"])
        stage="source"
        source=d.launch("pg15-source",PG,["-e","POSTGRES_PASSWORD","-v",data+":/var/lib/postgresql/data","-v",wal+":/archive","-v",base+":/base"],
             ["postgres","-c","wal_level=replica","-c","archive_mode=on","-c","archive_timeout=60s","-c","archive_command=test -f /archive/%f || cp %p /archive/%f","-c","max_wal_senders=4"])
        d.wait(lambda:d.pg_ready(source),"source PG15 not ready")
        versions["postgres"]=d.sql(source,"SHOW server_version");versions["docker"]=h.text(d.call("version","--format","{{.Server.Version}}"))
        check("actual_postgresql_major_is_15",versions["postgres"].split(".")[0]=="15","C01")
        check("wal_archive_interval_configured",d.sql(source,"SHOW archive_mode")=="on" and d.sql(source,"SHOW archive_timeout")=="1min","C02")
        check("no_source_host_ports",not any((d.inspect(source)["HostConfig"].get("PortBindings") or {}).values()),"C02")
        d.sql(source,SCHEMA)
        stage="basebackup"
        d.exec(source,"pg_basebackup","-D","/base","-Fp","-X","stream","-c","fast","-U","postgres",user="postgres",timeout=180)
        check("pg15_basebackup_native_verify", "successfully" in h.text(d.exec(source,"pg_verifybackup","/base",user="postgres")).lower(),"C02")
        basebytes=d.exec(source,"tar","-C","/base","-czf","-",".",user="postgres");h.check_tar(basebytes)
        d.sql(source,"INSERT INTO markers VALUES('before-target');")
        walfile=d.sql(source,"SELECT pg_walfile_name(pg_create_restore_point('g003_pg15_target'));")
        req(len(walfile)==24 and all(c in "0123456789ABCDEF" for c in walfile),"WAL name")
        target=time.monotonic()
        d.sql(source,"INSERT INTO markers VALUES('after-target-excluded');")
        check("source_has_post_target_mutation",d.sql(source,"SELECT count(*) FROM markers")=="3","C02")
        d.sql(source,"SELECT pg_switch_wal();")
        d.wait(lambda:d.call("exec","-u","postgres",source,"test","-s","/archive/"+walfile,check=False).returncode==0,"target WAL archive missing")
        walbytes=d.exec(source,"tar","-C","/archive","-czf","-",".",user="postgres");h.check_tar(walbytes)
        check("pg15_exact_target_wal_archived",len(walbytes)>0,"C02")
        # All sensitive material is ephemeral; no source credentials or production paths.
        stage="signed-backup"
        with tempfile.TemporaryDirectory(prefix="g003-pg15-fixture-") as t:
            p=Path(t); a=p/"copy-a"; b=p/"copy-b"; offline=p/"offline"; offline.mkdir(mode=0o700)
            key=AESGCM.generate_key(256); keyfile=offline/"decrypt.key";keyfile.write_bytes(key);keyfile.chmod(0o600)
            signer=Ed25519PrivateKey.generate(); pub=signer.public_key()
            rawparts={"base":basebytes,"wal":walbytes,"file":b"G003-PG15-SYNTHETIC-FILE"}
            file_tick=time.monotonic()
            ciphers={};m={"schema":"g003-pg15-pitr-v1","source_sha256":sha(Path(__file__).read_bytes()),"helper_sha256":HELPER_SHA,"image":images["postgres"],"artifacts":{}}
            for n,v in rawparts.items():
                nonce=os.urandom(12);ct=nonce+AESGCM(key).encrypt(nonce,v,canon([m["schema"],n]));ciphers[n]=ct
                m["artifacts"][n]={"plain":sha(v),"cipher":sha(ct)}
            raw=canon(m);sig=signer.sign(raw)
            for path in (a,b):
                path.mkdir(mode=0o700);(path/"manifest").write_bytes(raw);(path/"sig").write_bytes(sig)
                for n,v in ciphers.items():(path/n).write_bytes(v)
            def read(path,keypath):
                req(keypath.is_file() and (keypath.stat().st_mode&0o777)==0o600,"offline key permission")
                k=keypath.read_bytes();raw2=(path/"manifest").read_bytes();pub.verify((path/"sig").read_bytes(),raw2)
                req(json.loads(raw2)==m,"manifest source/image binding")
                out={}
                for n in rawparts:
                    ct=(path/n).read_bytes();req(sha(ct)==m["artifacts"][n]["cipher"],"cipher digest")
                    v=AESGCM(k).decrypt(ct[:12],ct[12:],canon([m["schema"],n]));req(sha(v)==m["artifacts"][n]["plain"],"plain digest");out[n]=v
                return out
            check("two_fixture_copies_authenticate",read(a,keyfile)==read(b,keyfile)==rawparts,"C02")
            deny("offline_key_missing_denied",lambda:read(a,offline/"absent"),"C02")
            (a/"wal").write_bytes(ciphers["wal"][:-1]+bytes([ciphers["wal"][-1]^1]))
            deny("corrupt_wal_cipher_denied",lambda:read(a,keyfile),"C02")
            shutil.rmtree(a)
            stage="volume-loss"
            lost=time.monotonic();metrics["fixture_db_rpo_seconds"]=round(lost-target,4);metrics["fixture_file_rpo_seconds"]=round(lost-file_tick,4)
            for c in (source,):d.rm(c)
            for v in (data,wal,base):d.rmvol(v)
            check("source_container_three_volumes_removed",all(d.call("inspect",x,check=False).returncode!=0 for x in (source,data,wal,base)),"C01")
            deny("first_copy_lost_denied",lambda:read(a,keyfile),"C02")
            recovered_parts=read(b,keyfile)
            check("second_copy_hashes_exact",recovered_parts==rawparts,"C02")
            stage="pitr"
            new=d.volume("pg15-recovered");newwal=d.volume("pg15-replay-wal")
            d.helper(PG,[new+":/restore"],["-ec","tar -xzf - -C /restore; chown -R postgres:postgres /restore; chmod 700 /restore"],stdin=recovered_parts["base"])
            d.helper(PG,[newwal+":/restore"],["-ec","tar -xzf - -C /restore; chown -R postgres:postgres /restore; chmod 700 /restore"],stdin=recovered_parts["wal"])
            check("recovered_base_verified_before_launch","successfully" in h.text(d.helper(PG,[new+":/restore:ro"],["/restore"],entry="pg_verifybackup",user="postgres")).lower(),"C03")
            config=b"\nrestore_command = 'cp /archive/%f %p'\nrecovery_target_name = 'g003_pg15_target'\nrecovery_target_action = 'promote'\n"
            d.helper(PG,[new+":/restore"],["-ec","cat >> /restore/postgresql.auto.conf; touch /restore/recovery.signal; chown postgres:postgres /restore/postgresql.auto.conf /restore/recovery.signal"],stdin=config)
            recovered=d.launch("pg15-recovered",PG,["-v",new+":/var/lib/postgresql/data","-v",newwal+":/archive:ro"],["postgres","-c","archive_mode=off"])
            d.wait(lambda:d.pg_ready(recovered,recovered=True),"PG15 PITR promotion failed",120)
            check("pg15_named_target_recovered_exactly",d.sql(recovered,"SELECT id FROM markers ORDER BY id").splitlines()==["base","before-target"],"C01")
            check("pg15_post_target_row_absent",d.sql(recovered,"SELECT count(*) FROM markers WHERE id='after-target-excluded'")=="0","C02")
            check("recovered_pg15_no_published_ports",not any((d.inspect(recovered)["HostConfig"].get("PortBindings") or {}).values()),"C02")
            metrics["fixture_pg15_rto_seconds"]=round(time.monotonic()-lost,4)
            check("measured_fixture_db_and_file_rpo_limits",0<=metrics["fixture_db_rpo_seconds"]<=900 and 0<=metrics["fixture_file_rpo_seconds"]<=3600,"C02")
            stage="fencing"
            def sql(q):return d.sql(recovered,q)
            check("recovered_durable_job_and_receipt",sql("SELECT count(*) FROM jobs")=="3" and sql("SELECT count(*) FROM receipts")=="1","C01")
            # Independent docker exec clients / DB sessions, lock ordering serializes epoch transitions.
            check("fence_recovery_advances_epoch",sql("SELECT fixture_fence()")=="2","C03")
            check("lost_old_worker_cannot_finish",sql("SELECT fixture_finish('stale',1,'lost-worker',60)")=="f","C03")
            check("stale_claim_rejected",sql("SELECT fixture_claim('race',1,'lost-worker')")=="f","C03")
            with ThreadPoolExecutor(max_workers=2) as pool:
                winners=list(pool.map(lambda w:sql("SELECT fixture_claim('race',2,'"+w+"')"),("worker-a","worker-b")))
                check("two_sessions_only_one_claim_winner",sorted(winners)==["f","t"],"C03")
                winner=("worker-a","worker-b")[winners.index("t")]
                check("wrong_worker_cannot_finish",sql("SELECT fixture_finish('race',2,'wrong-worker',60)")=="f","C03")
                outcomes=list(pool.map(lambda _:sql("SELECT fixture_finish('race',2,'"+winner+"',60)"),range(2)))
                check("two_sessions_only_one_durable_receipt",sorted(outcomes)==["f","t"],"C03")
                check("lost_job_reclaimed_new_epoch",sql("SELECT fixture_claim('stale',2,'worker-b')")=="t","C01")
                # Race activation vs stale completion; after commit fence old token always denied.
                # Deliberately hold control row in a separate transaction to verify contention.
                proc=subprocess.Popen(["docker","exec","-u","postgres",recovered,"psql","-X","-q","-v","ON_ERROR_STOP=1","-At","-d","postgres","-c","BEGIN; SELECT epoch FROM control WHERE id=1 FOR UPDATE; SELECT pg_sleep(3); SELECT fixture_fence(); COMMIT;"],stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=os.environ.copy())
                try:
                    d.wait(lambda:sql("SELECT count(*) FROM pg_stat_activity WHERE query LIKE 'BEGIN; SELECT epoch FROM control%' AND wait_event='PgSleep'")=="1","fence session not held",15)
                    late=pool.submit(sql,"SELECT fixture_finish('stale',2,'worker-b',28)")
                    d.wait(lambda:sql("SELECT count(*) FROM pg_stat_activity WHERE query LIKE 'SELECT fixture_finish(%' AND wait_event_type='Lock'")=="1","old worker did not actually contend",10)
                    out,err=proc.communicate(timeout=15);req(proc.returncode==0,"fence session failed")
                    check("contended_stale_completion_rejected_after_fence",late.result(timeout=15)=="f" and sql("SELECT epoch FROM control")=="3","C03")
                finally:
                    if proc.poll() is None:proc.kill();proc.communicate()
                check("new_epoch_reclaims_and_finishes",sql("SELECT fixture_claim('stale',3,'worker-c')")=="t" and sql("SELECT fixture_finish('stale',3,'worker-c',28)")=="t","C01")
            check("no_duplicate_durable_result",sql("SELECT job_id||':'||value FROM receipts ORDER BY job_id").splitlines()==["done:9","race:60","stale:28"],"C03")
            stage="activation-rollback"
            check("unverified_candidate_denied_without_epoch_change",sql("SELECT fixture_activate('broken',1)")=="f" and sql("SELECT active_release||':'||epoch FROM control")=="baseline:3","C03")
            check("verified_candidate_activated_atomically",sql("SELECT fixture_activate('candidate',1)")=="t" and sql("SELECT active_release||':'||release_generation||':'||epoch FROM control")=="candidate:2:4","C03")
            check("old_release_generation_rejected",sql("SELECT fixture_activate('baseline',1)")=="f","C03")
            failed=d.call("exec","-u","postgres",recovered,"psql","-X","-v","ON_ERROR_STOP=1","-d","postgres","-c","BEGIN; SELECT fixture_activate('baseline',2); SELECT 1/0; COMMIT;",check=False)
            check("failed_activation_transaction_keeps_active_release",failed.returncode!=0 and sql("SELECT active_release||':'||release_generation||':'||epoch FROM control")=="candidate:2:4","C03")
            check("explicit_verified_rollback_new_generation",sql("SELECT fixture_activate('baseline',2)")=="t" and sql("SELECT active_release||':'||release_generation||':'||epoch FROM control")=="baseline:3:5","C03")
            check("prior_worker_and_candidate_generation_fenced",sql("SELECT fixture_claim('race',4,'worker-a')")=="f" and sql("SELECT fixture_activate('candidate',2)")=="f","C03")
            check("rollback_preserves_completed_receipts",sql("SELECT count(*) FROM receipts")=="3","C01")
            metrics["fixture_total_rto_seconds"]=round(time.monotonic()-lost,4);metrics["duplicate_receipts"]=0;metrics["completed_jobs"]=3
            check("fixture_total_rto_meets_main_cad_window",0<metrics["fixture_total_rto_seconds"]<=14400,"C01")
        check("ephemeral_offline_key_and_fixture_copies_deleted",not p.exists(),"C02")
        metrics.update({"new_paid_resources":0,"paid_api_calls":0,"budget_usd":0})
    except BaseException as ex:
        failure={"stage":stage,"class":type(ex).__name__,"diagnostic":str(ex).replace(d.password,"[fixture]").splitlines()[-1][-1400:]}
    finally:
        try:
            cleanup=d.clean();check("scoped_docker_cleanup",not cleanup["errors"] and not any(cleanup["remaining"].values()),"C03")
        except BaseException as ex:
            cleanup={"error":type(ex).__name__}
            if failure is None:failure={"stage":"cleanup","class":type(ex).__name__}
    report={"goal":"G-003","status":"PASS" if failure is None else "FAIL","run_id":os.environ.get("GITHUB_RUN_ID"),"source_commit":os.environ.get("GITHUB_SHA"),"source_sha256":sha(Path(__file__).read_bytes()),"helper_sha256":HELPER_SHA,"started_at":started,"finished_at":now(),"duration_seconds":round(time.monotonic()-t0,4),"tests":tests,"test_count":len(tests),"passed":sum(x["result"]=="PASS" for x in tests),"metrics":metrics,"versions":versions,"images":images,"cleanup":cleanup,"failure":failure,"production_touched":False,"limitations":["PG15 synthetic schema, forced WAL switch and measured fixture RPO; no production cadence/SLA","multiple real PostgreSQL client sessions on one disposable runner, not actual multi-host/split-brain or external provider exactly-once","transactional release pointer and durable receipts; no production deployment rollback","two synthetic local copies, no independent physical cloud storage or real offline key"]}
    print("STELLNEXT_G003_PG15_RESULT "+json.dumps(report,sort_keys=True,separators=(",",":")),flush=True)
    return 0 if failure is None else 1
if __name__=="__main__":sys.exit(run())
