"""Disposable GitHub public standard runner only; no production inputs, cloud or real backups."""
from __future__ import annotations
import concurrent.futures
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import secrets
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
from datetime import datetime, timezone
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

def now(): return datetime.now(timezone.utc).isoformat(timespec="seconds")
def digest(b): return hashlib.sha256(b).hexdigest()
def canonical(x): return json.dumps(x,sort_keys=True,separators=(",",":")).encode()
def require(ok,why):
    if not ok: raise AssertionError(why)
def text(b): return b.decode("utf-8","replace").strip()

class Docker:
    def __init__(self):
        self.prefix="g003-"+secrets.token_hex(6)
        self.label="stellnext.g003.probe="+self.prefix
        self.containers=[]; self.volumes=[]; self.network=self.prefix+"-net"
        self.n_created=False
        self.password=secrets.token_hex(24)
    def call(self,*args,stdin=None,timeout=180,check=True):
        env={**os.environ,"POSTGRES_PASSWORD":self.password}
        p=subprocess.run(["docker",*args],input=stdin,capture_output=True,env=env,timeout=timeout)
        if check and p.returncode:
            msg=text(p.stderr or p.stdout).replace(self.password,"[fixture-password-redacted]")[-1400:]
            raise RuntimeError("docker "+str(args[0])+" rc="+str(p.returncode)+": "+msg)
        return p.stdout if check else p
    def volume(self,suffix):
        name=self.prefix+"-"+suffix
        self.call("volume","create","--label",self.label,name);self.volumes.append(name);return name
    def init(self):
        self.call("network","create","--internal","--label",self.label,self.network);self.n_created=True
    def run(self,suffix,image,*args):
        name=self.prefix+"-"+suffix
        self.containers.append(name)
        self.call("run","-d","--name",name,"--label",self.label,"--network",self.network,*args,image)
        return name
    def launch(self,suffix,image,options,cmd):
        name=self.prefix+"-"+suffix;self.containers.append(name)
        self.call("run","-d","--name",name,"--label",self.label,"--network",self.network,*options,image,*cmd)
        return name
    def rm(self,name): self.call("rm","-f",name);self.containers.remove(name)
    def rmvol(self,name): self.call("volume","rm",name);self.volumes.remove(name)
    def exec(self,name,*args,user=None,**kw):
        return self.call("exec",* (["-u",user] if user else []),name,*args,**kw)
    def helper(self,image,mounts,cmd,stdin=None,entry="sh",user=None):
        # All helper containers have no network; only exact synthetic volumes mounted.
        args=["run","--rm","-i","--label",self.label,"--network","none","--entrypoint",entry]
        if user: args+=["--user",user]
        for spec in mounts: args+=["-v",spec]
        return self.call(*args,image,*cmd,stdin=stdin)
    def sql(self,name,query): return text(self.exec(name,"psql","-X","-q","-v","ON_ERROR_STOP=1","-At","-d","postgres","-c",query,user="postgres"))
    def pg_ready(self,name,recovered=False):
        # Entrypoint starts an initial Unix-socket-only PostgreSQL for initdb,
        # then shuts it down. TCP readiness excludes that temporary process.
        if self.call("exec",name,"pg_isready","-h","127.0.0.1","-p","5432",check=False).returncode!=0:
            return False
        return self.sql(name,"SELECT pg_is_in_recovery()" if recovered else "SELECT 1")==("f" if recovered else "1")
    def redis(self,name,*args): return text(self.exec(name,"redis-cli","--raw",*args))
    def wait(self,fn,why,seconds=65):
        end=time.monotonic()+seconds
        while time.monotonic()<end:
            try:
                if fn():return
            except (RuntimeError,ValueError):pass
            time.sleep(.4)
        raise RuntimeError(why)
    def inspect(self,name):return json.loads(self.call("inspect",name))[0]
    def clean(self):
        errors=[]
        for name in reversed(self.containers[:]):
            try:self.rm(name)
            except Exception as ex:errors.append(type(ex).__name__)
        for name in reversed(self.volumes[:]):
            try:self.rmvol(name)
            except Exception as ex:errors.append(type(ex).__name__)
        if self.n_created:
            try:self.call("network","rm",self.network);self.n_created=False
            except Exception as ex:errors.append(type(ex).__name__)
        # Prove owned resources absent, not global prune.
        left={k:text(self.call(*cmd,"--filter","label="+self.label)) for k,cmd in
              (("containers",["ps","-aq"]),("volumes",["volume","ls","-q"]),("networks",["network","ls","-q"]))}
        return {"errors":errors,"remaining":left}

ARTIFACTS=("pg-base.tgz","pg-wal.tgz","redis-rdb.tgz","file.txt")
def make_bundle(copies,parts,manifest,key,signer):
    encoded={}
    for label,payload in parts.items():
        nonce=os.urandom(12);ct=nonce+AESGCM(key).encrypt(nonce,payload,canonical(["g003-docker-v1",label]))
        encoded[label]=ct
        manifest["artifacts"][label]={"sha256":digest(payload),"cipher_sha256":digest(ct),"bytes":len(payload)}
    raw=canonical(manifest);sig=signer.sign(raw)
    for copy in copies:
        copy.mkdir(mode=0o700)
        (copy/"manifest.json").write_bytes(raw);(copy/"manifest.sig").write_bytes(sig)
        for label,ct in encoded.items():(copy/(label+".enc")).write_bytes(ct)
def load_bundle(copy,key,pub,expected_images):
    raw=(copy/"manifest.json").read_bytes();pub.verify((copy/"manifest.sig").read_bytes(),raw)
    m=json.loads(raw)
    require(m["schema"]=="g003-docker-v1" and m["images"]==expected_images and m["source_sha256"]==digest(Path(__file__).read_bytes()),"manifest release")
    require(set(m["artifacts"])==set(ARTIFACTS),"artifact allowlist")
    found={}
    for label in ARTIFACTS:
        ct=(copy/(label+".enc")).read_bytes();a=m["artifacts"][label]
        require(digest(ct)==a["cipher_sha256"],"cipher digest")
        p=AESGCM(key).decrypt(ct[:12],ct[12:],canonical(["g003-docker-v1",label]))
        require(len(p)==a["bytes"] and digest(p)==a["sha256"],"plain digest");found[label]=p
    return m,found

def check_tar(b):
    with tarfile.open(fileobj=io.BytesIO(b),mode="r:gz") as t:
        for member in t.getmembers():
            p=PurePosixPath(member.name)
            require(not p.is_absolute() and ".." not in p.parts and (member.isfile() or member.isdir()),"unsafe archive entry")

def run():
    require(os.environ.get("G003_TEST_MODE")=="synthetic-free","explicit synthetic scope")
    require(os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("GITHUB_REPOSITORY")=="stellcodex/stellcodex" and os.environ.get("GITHUB_REF")=="refs/heads/docs/stellnext-g003-docker-probe","disposable test branch only")
    d=Docker();tests=[];stage="setup"; metrics={};versions={};images={};started=now();t0=time.monotonic(); failure=None
    def check(name,ok,criterion="C03"):
        tests.append({"test":name,"criterion":criterion,"result":"PASS" if ok else "FAIL"});require(ok,name)
    def deny(name,fn,criterion="C02"):
        try:fn()
        except Exception:check(name,True,criterion)
        else:check(name,False,criterion)
    try:
        stage="docker-pull"
        versions["docker_server"]=text(d.call("version","--format","{{.Server.Version}}"))
        ids={}
        for k,tag in (("postgres","postgres:16-bookworm"),("redis","redis:7.4-bookworm")):
            d.call("pull",tag,timeout=240)
            im=json.loads(d.call("image","inspect",tag))[0]
            require(im["RepoDigests"] and im["Id"].startswith("sha256:"),"image digest")
            ids[k]=im["Id"];images[k]={"tag":tag,"id":im["Id"],"repo_digests":im["RepoDigests"]}
        check("official_images_resolved_and_content_addressed",all(x["repo_digests"] for x in images.values()))
        pg=ids["postgres"]; rd=ids["redis"]
        d.init()
        n=json.loads(d.call("network","inspect",d.network))[0]
        check("private_internal_docker_network",n["Internal"] is True,"C01")
        stage="source-start"
        pgdata=d.volume("source-pg"); archive=d.volume("source-wal"); base=d.volume("source-base"); redisdata=d.volume("source-redis")
        d.helper(pg,[archive+":/archive",base+":/base"],["-ec","chown postgres:postgres /archive /base; chmod 700 /archive /base"])
        source=d.launch("source-pg",pg,["-e","POSTGRES_PASSWORD","-v",pgdata+":/var/lib/postgresql/data","-v",archive+":/archive","-v",base+":/base"],
                        ["postgres","-c","wal_level=replica","-c","archive_mode=on","-c","archive_command=test -f /archive/%f || cp %p /archive/%f","-c","max_wal_senders=4"])
        cache=d.launch("source-redis",rd,["-v",redisdata+":/data"],["redis-server","--save","","--appendonly","no"])
        d.wait(lambda:d.pg_ready(source),"source PostgreSQL did not become ready")
        d.wait(lambda:d.redis(cache,"PING")=="PONG","source Redis did not become ready")
        versions["postgres"]=d.sql(source,"SHOW server_version");versions["redis"]=d.redis(cache,"INFO","server").split("redis_version:",1)[1].splitlines()[0]
        check("real_postgres_redis_containers_ready",bool(versions["postgres"] and versions["redis"]),"C01")
        check("source_containers_no_published_ports",all(not any((d.inspect(x)["HostConfig"].get("PortBindings") or {}).values()) for x in (source,cache)),"C02")
        d.sql(source,"CREATE TABLE marker(id text PRIMARY KEY); CREATE TABLE meta(epoch int NOT NULL); INSERT INTO meta VALUES(1); CREATE TABLE jobs(id text PRIMARY KEY,state text NOT NULL,epoch int NOT NULL,worker text); CREATE TABLE results(job text PRIMARY KEY,area int NOT NULL); INSERT INTO marker VALUES('base'); INSERT INTO jobs VALUES('j1','pending',1,NULL),('j2','running',1,'lost'),('j3','done',1,'historical'); INSERT INTO results VALUES('j3',9);")
        d.redis(cache,"RPUSH","queue","j1");d.redis(cache,"RPUSH","processing","j2");d.redis(cache,"SET","marker","synthetic-cached")
        stage="basebackup"
        d.exec(source,"pg_basebackup","-D","/base","-Fp","-X","stream","-c","fast","-U","postgres",user="postgres",timeout=150)
        verify=text(d.exec(source,"pg_verifybackup","/base",user="postgres"))
        check("pg_basebackup_passes_pg_verifybackup","successfully" in verify.lower(),"C02")
        basebytes=d.exec(source,"tar","-C","/base","-czf","-",".",user="postgres")
        check_tar(basebytes)
        stage="wal-target"
        d.sql(source,"INSERT INTO marker VALUES('wal-before-target');")
        wal=d.sql(source,"SELECT pg_walfile_name(pg_create_restore_point('g003_synthetic_target'));")
        require(len(wal)==24 and all(c in "0123456789ABCDEF" for c in wal),"invalid WAL segment id")
        target=time.monotonic()
        d.sql(source,"INSERT INTO marker VALUES('after-target-must-not-restore');")
        check("source_wal_changes_before_and_after_target",d.sql(source,"SELECT count(*) FROM marker")=="3","C02")
        d.sql(source,"SELECT pg_switch_wal();")
        d.wait(lambda: d.call("exec","-u","postgres",source,"test","-s","/archive/"+wal,check=False).returncode==0,"target WAL did not archive")
        walbytes=d.exec(source,"tar","-C","/archive","-czf","-",".",user="postgres")
        check_tar(walbytes)
        check("real_target_wal_archived",bool(walbytes),"C02")
        stage="redis-backup"
        require(d.redis(cache,"SAVE")=="OK","Redis SAVE")
        rdbbytes=d.exec(cache,"tar","-C","/data","-czf","-","dump.rdb")
        check_tar(rdbbytes); filebytes=b"SYNTHETIC-G003-FILE\n";file_tick=time.monotonic()
        check("real_redis_rdb_generated",len(rdbbytes)>0,"C02")
        with tempfile.TemporaryDirectory(prefix="g003-docker-fixture-") as t:
            root=Path(t);first=root/"drive-fixture";second=root/"object-fixture"
            key=AESGCM.generate_key(bit_length=256);signer=Ed25519PrivateKey.generate();pub=signer.public_key()
            # Separate offline fixture key, held in process memory, never persisted to artifacts or logs.
            manifest={"schema":"g003-docker-v1","images":images,"source_sha256":digest(Path(__file__).read_bytes()),"artifacts":{}}
            parts=dict(zip(ARTIFACTS,(basebytes,walbytes,rdbbytes,filebytes)))
            make_bundle((first,second),parts,manifest,key,signer)
            a=load_bundle(first,key,pub,images);b=load_bundle(second,key,pub,images)
            check("both_encrypted_signed_copies_verify",a==b and (first/"pg-base.tgz.enc").stat().st_ino!=(second/"pg-base.tgz.enc").stat().st_ino,"C02")
            check("backup_ciphertext_not_plaintext",all((first/(k+".enc")).read_bytes()!=parts[k] for k in ARTIFACTS),"C02")
            deny("wrong_offline_key_refused",lambda:load_bundle(first,AESGCM.generate_key(bit_length=256),pub,images))
            p=first/"pg-base.tgz.enc";orig=p.read_bytes();p.write_bytes(orig[:-1]+bytes([orig[-1]^1]))
            deny("cipher_tamper_refused",lambda:load_bundle(first,key,pub,images))
            shutil.rmtree(first)
            stage="loss"
            lost=time.monotonic();metrics["db_rpo_seconds"]=round(lost-target,4);metrics["file_rpo_seconds"]=round(lost-file_tick,4)
            for c in (source,cache):d.rm(c)
            for v in (pgdata,archive,base,redisdata):d.rmvol(v)
            check("both_source_containers_and_four_source_volumes_removed",all(d.call("inspect",x,check=False).returncode!=0 for x in (source,cache,pgdata,archive,base,redisdata)),"C01")
            deny("missing_first_copy_refused",lambda:load_bundle(first,key,pub,images))
            parked=root/"parked";second.rename(parked)
            try:deny("both_copies_missing_refused",lambda:load_bundle(second,key,pub,images))
            finally:parked.rename(second)
            m,restored=load_bundle(second,key,pub,images)
            check("remaining_copy_plain_hashes_match",all(digest(restored[k])==m["artifacts"][k]["sha256"] for k in ARTIFACTS),"C02")
            stage="pg-restore"
            pgnew=d.volume("recovered-pg"); walnew=d.volume("recovered-wal")
            d.helper(pg,[pgnew+":/restore"],["-ec","tar -xzf - -C /restore; chown -R postgres:postgres /restore; chmod 700 /restore"],stdin=restored["pg-base.tgz"])
            d.helper(pg,[walnew+":/restore"],["-ec","tar -xzf - -C /restore; chown -R postgres:postgres /restore; chmod 700 /restore"],stdin=restored["pg-wal.tgz"])
            verified=text(d.helper(pg,[pgnew+":/restore:ro"],["/restore"],entry="pg_verifybackup",user="postgres"))
            check("restored_basebackup_verified_before_activation","successfully" in verified.lower(),"C02")
            recovery_settings="\nrestore_command = 'cp /archive/%f %p'\nrecovery_target_name = 'g003_synthetic_target'\nrecovery_target_action = 'promote'\n"
            d.helper(pg,[pgnew+":/restore"],["-ec","cat >> /restore/postgresql.auto.conf; touch /restore/recovery.signal; chown postgres:postgres /restore/postgresql.auto.conf /restore/recovery.signal"],stdin=recovery_settings.encode())
            recovered=d.launch("recovered-pg",pg,["-v",pgnew+":/var/lib/postgresql/data","-v",walnew+":/archive:ro"],["postgres","-c","archive_mode=off"])
            d.wait(lambda:d.pg_ready(recovered,recovered=True),"PITR promotion failed",100)
            marker=d.sql(recovered,"SELECT id FROM marker ORDER BY id")
            check("real_named_restore_point_wal_replayed","wal-before-target" in marker.splitlines(),"C01")
            check("post_target_commit_excluded",marker.splitlines()==["base","wal-before-target"],"C02")
            metrics["postgres_rto_seconds"]=round(time.monotonic()-lost,4)
            check("actual_db_rpo_within_15_minutes",0<=metrics["db_rpo_seconds"]<=900,"C02")
            check("synthetic_file_hash_and_measured_age",restored["file.txt"]==filebytes and 0<=metrics["file_rpo_seconds"]<=3600,"C02")
            stage="redis-restore"
            redisnew=d.volume("recovered-redis")
            d.helper(rd,[redisnew+":/restore"],["-ec","tar -xzf - -C /restore; chown -R redis:redis /restore"],stdin=restored["redis-rdb.tgz"])
            restored_cache=d.launch("recovered-redis",rd,["-v",redisnew+":/data"],["redis-server","--save","","--appendonly","no"])
            d.wait(lambda:d.redis(restored_cache,"PING")=="PONG","Redis RDB restore failed")
            check("restored_redis_rdb_contains_queue_processing_and_marker",d.redis(restored_cache,"LRANGE","queue","0","-1")=="j1" and d.redis(restored_cache,"LRANGE","processing","0","-1")=="j2" and d.redis(restored_cache,"GET","marker")=="synthetic-cached","C01")
            check("redis_rdb_integrity_check", "Checksum OK" in text(d.exec(restored_cache,"redis-check-rdb","/data/dump.rdb")),"C02")
            metrics["redis_rdb_rto_seconds"]=round(time.monotonic()-lost,4)
            stage="redis-total-loss-outbox-replay"
            d.rm(restored_cache);d.rmvol(redisnew)
            emptyvol=d.volume("queue-rebuild")
            queue=d.launch("queue-rebuild",rd,["-v",emptyvol+":/data"],["redis-server","--save","","--appendonly","no"])
            d.wait(lambda:d.redis(queue,"PING")=="PONG","empty Redis did not start")
            check("new_redis_empty_after_volume_loss",d.redis(queue,"DBSIZE")=="0","C01")
            d.sql(recovered,"BEGIN; UPDATE meta SET epoch=2; UPDATE jobs SET state='pending',epoch=2,worker=NULL WHERE state IN ('pending','running'); COMMIT;")
            pending=d.sql(recovered,"SELECT id FROM jobs WHERE state='pending' ORDER BY id").splitlines()
            require(pending==["j1","j2"],"outbox state")
            d.redis(queue,"RPUSH","queue",*pending)
            check("durable_outbox_rebuilds_real_redis",d.redis(queue,"LRANGE","queue","0","-1").splitlines()==pending,"C01")
            # Separate Docker exec PostgreSQL sessions race; row predicates and epoch fence are DB authority.
            def claim(job,epoch,worker):
                require(job in ("j1","j2") and epoch in (1,2) and worker in ("w1","w2"),"fixture claim")
                return d.sql(recovered,f"UPDATE jobs SET state='running',worker='{worker}' WHERE id='{job}' AND state='pending' AND epoch={epoch} AND (SELECT epoch FROM meta)={epoch} RETURNING id")
            check("stale_epoch_claim_rejected",claim("j1",1,"w1")=="")
            with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
                popped=list(pool.map(lambda _:d.redis(queue,"LPOP","queue"),range(2)))
                check("redis_atomic_dequeue_distinct_jobs",sorted(popped)==pending,"C01")
                wins=list(pool.map(lambda w:claim("j1",2,w),("w1","w2")))
                check("distributed_db_claim_has_exactly_one_winner",wins.count("j1")==1 and wins.count("")==1)
                winner=("w1","w2")[wins.index("j1")]
                require(claim("j2",2,"w2")=="j2","second claim")
                def finish(job,epoch,worker,area):
                    require(job in ("j1","j2") and epoch in (1,2) and worker in ("w1","w2") and area in (60,28),"fixture completion")
                    return d.sql(recovered,f"WITH won AS (UPDATE jobs SET state='done' WHERE id='{job}' AND state='running' AND epoch={epoch} AND worker='{worker}' AND (SELECT epoch FROM meta)={epoch} RETURNING id), saved AS (INSERT INTO results SELECT id,{area} FROM won ON CONFLICT DO NOTHING RETURNING job) SELECT count(*) FROM saved")
                check("stale_epoch_finish_rejected",finish("j1",1,winner,60)=="0")
                finishes=list(pool.map(lambda _:finish("j1",2,winner,60),range(2)))
                check("concurrent_duplicate_finish_is_idempotent",sorted(finishes)==["0","1"])
                check("second_job_completed",finish("j2",2,"w2",28)=="1","C01")
            check("all_jobs_done_without_duplicate_results",d.sql(recovered,"SELECT job||':'||area FROM results ORDER BY job").splitlines()==["j1:60","j2:28","j3:9"] and d.sql(recovered,"SELECT count(*) FROM jobs WHERE state='done'")=="3" and d.redis(queue,"LLEN","queue")=="0","C01")
            metrics["end_to_end_rto_seconds"]=round(time.monotonic()-lost,4);metrics["restored_jobs"]=3;metrics["replayed_jobs"]=2;metrics["duplicate_results"]=0
            check("fixture_end_to_end_rto_within_main_and_cad_limits",0<metrics["end_to_end_rto_seconds"]<=14400,"C01")
            check("recovery_containers_no_published_ports",all(not any((d.inspect(x)["HostConfig"].get("PortBindings") or {}).values()) for x in (recovered,queue)),"C02")
            # A failed staging transaction must leave the live restored data unchanged.
            result=d.call("exec","-u","postgres",recovered,"psql","-X","-v","ON_ERROR_STOP=1","-d","postgres","-c","BEGIN; INSERT INTO marker VALUES('rollback-probe'); SELECT 1/0; COMMIT;",check=False)
            check("actual_pg_transaction_rollback_on_failure",result.returncode!=0 and d.sql(recovered,"SELECT count(*) FROM marker WHERE id='rollback-probe'")=="0")
        check("synthetic_bundle_files_cleaned",not root.exists())
        metrics.update({"new_paid_resources":0,"paid_api_calls":0,"budget_usd":0})
    except BaseException as ex:
        failure={"stage":stage,"class":type(ex).__name__,"diagnostic":str(ex).replace(d.password,"[fixture-password-redacted]")[-1800:]}
        diagnostics={}
        for name in d.containers:
            try:
                log=d.call("logs","--tail","20",name,check=False)
                diagnostics[name.removeprefix(d.prefix+"-")]=text(log.stdout+log.stderr).replace(d.password,"[fixture-password-redacted]")[-1400:]
            except Exception:
                pass
        failure["fixture_container_logs"]=diagnostics
    finally:
        try:
            cleanup=d.clean()
            check("scoped_docker_cleanup",not cleanup["errors"] and not any(cleanup["remaining"].values()))
        except BaseException as ex:
            cleanup={"error":type(ex).__name__}
            if failure is None:failure={"stage":"cleanup","class":type(ex).__name__,"diagnostic":str(ex)[-500:]}
    result={"goal":"G-003","status":"PASS" if failure is None else "FAIL","started_at":started,"finished_at":now(),"duration_seconds":round(time.monotonic()-t0,4),"run_id":os.environ.get("GITHUB_RUN_ID"),"source_commit":os.environ.get("GITHUB_SHA"),"source_sha256":digest(Path(__file__).read_bytes()),"versions":versions,"images":images,"metrics":metrics,"tests":tests,"test_count":len(tests),"passed":sum(t["result"]=="PASS" for t in tests),"cleanup":cleanup,"failure":failure,"production_touched":False,"limitations":["synthetic database/queue and local backup directories, no production data or app/CAD services","actual fixture WAL/PITR, RDB, distributed DB sessions and measured fixture RPO/RTO; no production SLA","no cloud storage failure domains, real IdP/KMS, production deployment or distributed cross-host fencing","Docker private internal network on a disposable public standard runner; public image/PyPI downloads only"]}
    print("STELLNEXT_G003_DOCKER_RESULT "+json.dumps(result,separators=(",",":"),sort_keys=True),flush=True)
    return 0 if failure is None else 1

if __name__=="__main__":sys.exit(run())
