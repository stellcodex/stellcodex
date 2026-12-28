"""Execute real disposable recovery; never accepts external backup paths or credentials."""
from __future__ import annotations
import argparse
import contextlib
from datetime import datetime, timezone
import errno
import fcntl
import json
import os
from pathlib import Path
import select
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import time
import sqlite3
import cryptography
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from recovery import (ROOT, FILES, Refused, canonical, config, create_keys, fixture_dir,
                      initialize, open_db, preflight, recover, release_manifest, require,
                      restore_lock, safe_file, sha, snapshot, verified)
from service import issue, request

def utc():return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00","Z")

def isolated_env():
    return {"PATH":"/usr/bin:/bin","PYTHONNOUSERSITE":"1","PYTHONDONTWRITEBYTECODE":"1","LANG":"C.UTF-8","TZ":"UTC"}

def isolated_network(outer):
    net=os.readlink("/proc/self/ns/net")
    require(net!=outer,"dedicated network namespace required")
    # Only this disposable namespace is configured; no host interfaces are touched.
    sock=socket.socket(socket.AF_INET,socket.SOCK_DGRAM)
    arg=struct.pack("16sh",b"lo",0)+bytes(22)
    flags=struct.unpack("16sh",fcntl.ioctl(sock,0x8913,arg)[:18])[1]
    fcntl.ioctl(sock,0x8914,struct.pack("16sh",b"lo",flags|1)+bytes(22))
    sock.close()
    ifaces=sorted(x.split(":")[0].strip() for x in Path("/proc/net/dev").read_text().splitlines()[2:] if ":" in x)
    routes=Path("/proc/net/route").read_text().splitlines()[1:]
    require(ifaces==["lo"] and not routes,"external interface or IPv4 route present")
    with socket.socket() as test:
        test.settimeout(.5)
        try:test.connect(("192.0.2.1",9))
        except OSError as e:require(e.errno in (errno.ENETUNREACH,errno.EHOSTUNREACH,errno.EACCES,errno.EPERM),"unexpected egress result")
        else:raise Refused("egress succeeded")
    return {"separate_namespace":True,"interfaces":ifaces,"ipv4_routes":len(routes),"external_connect_blocked":True}

@contextlib.contextmanager
def role(role_name, offline, state=None, main_port=None, epoch=2):
    cmd=[sys.executable,"-B",str(ROOT/"service.py"),"--role",role_name,"--offline",str(offline),"--epoch",str(epoch)]
    if role_name=="main":cmd+=["--state",str(state)]
    else:cmd+=["--main-port",str(main_port)]
    p=subprocess.Popen(cmd,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,env=isolated_env(),cwd=ROOT)
    try:
        ready,_,_=select.select([p.stdout],[],[],5)
        require(bool(ready),"role startup timed out")
        line=p.stdout.readline()
        require(bool(line),"role exited")
        v=json.loads(line); require(v["role"]==role_name,"role mismatch")
        yield v["port"],p
    finally:
        if p.poll() is None:
            p.terminate()
            try:p.wait(timeout=3)
            except subprocess.TimeoutExpired:p.kill();p.wait(timeout=3)
        p.stdout.close();p.stderr.close()

def drill(outer):
    started=utc(); t0=time.monotonic(); tests=[]
    def check(criterion,name,condition):
        tests.append({"criterion":criterion,"test":name,"result":"PASS" if condition else "FAIL"})
        require(condition,name)
    def deny(criterion,name,fn):
        try:fn()
        except (Refused,OSError,ValueError,sqlite3.DatabaseError):check(criterion,name,True)
        else:check(criterion,name,False)
    network=isolated_network(outer);check("C01","kernel_namespace_loopback_only",network["separate_namespace"] and network["external_connect_blocked"])
    plan=preflight(config());check("C03","zero_cost_plan",plan["budget_usd"]==plan["cloud_resource_limit"]==plan["paid_api_call_limit"]==0)
    for key in ("budget_usd","cloud_resource_limit","paid_api_call_limit"):
        deny("C03","reject_nonzero_"+key,lambda key=key:preflight({**plan,key:1}))
    with tempfile.TemporaryDirectory(prefix="stellnext-g003-") as tmp:
        root=Path(tmp); (root/".synthetic-dr").touch()
        source=fixture_dir(root,"source-main"); cad=fixture_dir(root,"source-cad");cad.mkdir();(cad/"ephemeral-queue").write_text("synthetic lost lease")
        # Logical recovery points from synthetic event clock; NOT observed production backup cadence.
        disaster=1_000_000;ticks={"db":disaster-300,"file":disaster-1200}
        initialize(source,ticks); signer,enc=create_keys(root);off=fixture_dir(root,"offline")
        m=snapshot(source,root,signer,enc,ticks)
        drive=fixture_dir(root,"drive-fixture");obj=fixture_dir(root,"object-fixture")
        d1=verified(drive,off,disaster); d2=verified(obj,off,disaster)
        check("C02","two_storage_fixtures_verify_independently",d1==d2 and (drive/"state.db.enc").stat().st_ino!=(obj/"state.db.enc").stat().st_ino)
        check("C02","ciphertext_not_plaintext_and_offline_keys_separate",all(safe_file(drive/(p.replace('/','_')+'.enc'))!=d1[1][p] for p in FILES) and all(not (x/"decrypt.key").exists() and not (x/"sso.key").exists() for x in (drive,obj)))
        check("C02","db_rpo_window",d1[2]["db"]==300 and d1[2]["db"]<=plan["max_db_rpo_seconds"])
        check("C02","file_rpo_window",d1[2]["file"]==1200 and d1[2]["file"]<=plan["max_file_rpo_seconds"])
        # Negative tests mutate an isolated copy, never original replicas or real backups.
        neg=fixture_dir(root,"negative")
        def copy_mutate(name,mutator):
            if neg.exists():shutil.rmtree(neg)
            shutil.copytree(drive,neg);mutator(neg)
            deny("C02",name,lambda:verified(neg,off,disaster))
        def corrupt(p):
            b=p.read_bytes();p.write_bytes(b[:-1]+bytes([b[-1]^1]))
        copy_mutate("signature_tamper_rejected",lambda p:corrupt(p/"manifest.sig"))
        copy_mutate("cipher_tamper_rejected",lambda p:corrupt(p/"state.db.enc"))
        def rehash_cipher(path):
            blob=path/"state.db.enc";corrupt(blob)
            v=json.loads(safe_file(path/"manifest.json"));v["artifacts"]["state.db"]["cipher_sha256"]=sha(safe_file(blob))
            raw=canonical(v);(path/"manifest.json").write_bytes(raw);(path/"manifest.sig").write_bytes(signer.sign(raw))
        copy_mutate("aead_tamper_even_with_signed_cipher_hash_rejected",rehash_cipher)

        def signed_mutation(path, key, value):
            v=json.loads(safe_file(path/"manifest.json"));v[key]=value;raw=canonical(v)
            (path/"manifest.json").write_bytes(raw);(path/"manifest.sig").write_bytes(signer.sign(raw))
        copy_mutate("signed_wrong_release_rejected",lambda p:signed_mutation(p,"release",{}))
        copy_mutate("signed_stale_generation_rejected",lambda p:signed_mutation(p,"generation",1))
        copy_mutate("signed_stale_db_rpo_rejected",lambda p:signed_mutation(p,"db_tick",disaster-901))
        copy_mutate("signed_stale_file_rpo_rejected",lambda p:signed_mutation(p,"file_tick",disaster-3601))
        copy_mutate("signed_future_recovery_point_rejected",lambda p:signed_mutation(p,"db_tick",disaster+1))
        copy_mutate("signed_path_traversal_rejected",lambda p:signed_mutation(p,"artifacts",{**m["artifacts"],"../outside":m["artifacts"]["state.db"]}))
        def linked(p):
            (p/"state.db.enc").unlink();(p/"state.db.enc").symlink_to(drive/"state.db.enc")
        copy_mutate("symlink_rejected",linked)
        oldkey=safe_file(off/"decrypt.key");(off/"decrypt.key").write_bytes(os.urandom(32))
        deny("C02","wrong_offline_key_rejected",lambda:verified(drive,off,disaster))
        (off/"decrypt.key").write_bytes(oldkey)
        key_parked=off/"decrypt.key.unavailable";(off/"decrypt.key").rename(key_parked)
        try:deny("C02","missing_offline_key_rejected",lambda:verified(obj,off,disaster))
        finally:key_parked.rename(off/"decrypt.key")

        login=safe_file(off/"login.key").hex(); worker=safe_file(off/"worker.key").hex()
        key=safe_file(off/"sso.key")
        # Run actual separate pre-loss HTTP processes, then lose both processes and disks.
        with role("main",off,state=source,epoch=1) as (main_pre,mp),role("cad",off,main_port=main_pre,epoch=1) as (cad_pre,cp):
            check("C01","pre_loss_both_roles",request(main_pre,"/health")[0]==request(cad_pre,"/health")[0]==200 and mp.pid!=cp.pid)
            status,token_response=request(main_pre,"/login","POST",data={"proof":login}); require(status==200,"preloss login")
            oldtoken=token_response["token"]
            check("C01","pre_loss_common_session",request(main_pre,"/me",token=oldtoken)[0]==request(cad_pre,"/me",token=oldtoken)[0]==200)
            # Post-backup acknowledged synthetic mutations demonstrate bounded loss.
            with contextlib.closing(open_db(source/"state.db")) as db, db:db.execute("INSERT INTO users VALUES ('after-snapshot','A')")
            (source/"files/part-a.txt").write_bytes(b"after-snapshot-not-backed-up")
        lost_at=time.monotonic()
        shutil.rmtree(source);shutil.rmtree(cad)
        check("C01","both_processes_and_disks_lost",mp.poll() is not None and cp.poll() is not None and not source.exists() and not cad.exists())
        # Recovery must work when a replica is absent. Both-lost fails without activation.
        shutil.rmtree(drive)
        parked=root/"temporarily-unavailable-object"
        obj.rename(parked)
        try:deny("C02","missing_both_replicas_fail_closed",lambda:recover(root,disaster))
        finally:parked.rename(obj)
        check("C03","failed_preflight_no_activation",not (fixture_dir(root,"recovered")/"CURRENT").exists())
        # A signed but semantically inconsistent backup must also fail DB/object preflight.
        def replace_encrypted(path,artifact,plain):
            n=os.urandom(12);cipher=n+AESGCM(enc).encrypt(n,plain,canonical([2,artifact]))
            blob=path/(artifact.replace("/","_")+".enc");blob.write_bytes(cipher)
            v=json.loads(safe_file(path/"manifest.json"));v["artifacts"][artifact]={"size":len(plain),"sha256":sha(plain),"cipher_sha256":sha(cipher)}
            raw=canonical(v);(path/"manifest.json").write_bytes(raw);(path/"manifest.sig").write_bytes(signer.sign(raw))
        for test,artifact,plain in (("signed_corrupt_db_rejected","state.db",b"not-a-database"),("signed_object_db_mismatch_rejected","files/part-a.txt",b"wrong-but-signed")):
            if neg.exists():shutil.rmtree(neg)
            shutil.copytree(obj,neg);replace_encrypted(neg,artifact,plain)
            deny("C03",test,lambda:recover(root,disaster,replicas=("negative",)))
            require(not (fixture_dir(root,"recovered")/"CURRENT").exists(),"invalid copy activated")

        with contextlib.ExitStack() as live:
            times={}; restored_processes=[]
            def staged_probe(stage):
                nonlocal main_port,cad_port
                main_port,main_proc=live.enter_context(role("main",off,state=stage));restored_processes.append(main_proc)
                require(request(main_port,"/health")== (200,{"role":"main","epoch":2,"healthy":True}),"main health check")
                require(request(main_port,"/me",token=oldtoken)[0]==200,"restored main session")
                times["main"]=time.monotonic()-lost_at
                cad_port,cad_proc=live.enter_context(role("cad",off,main_port=main_port));restored_processes.append(cad_proc)
                require(request(cad_port,"/health")== (200,{"role":"cad","epoch":2,"healthy":True}),"CAD health check")
                require(request(cad_port,"/me",token=oldtoken)[0]==200,"restored CAD session")
                times["cad"]=time.monotonic()-lost_at
            main_port=cad_port=None
            stage,chosen,rpo,failures=recover(root,disaster,probe=staged_probe)
            check("C01","one_command_two_roles_healthy",times["main"]<=plan["max_main_rto_seconds"] and times["cad"]<=plan["max_cad_rto_seconds"])
            check("C02","missing_first_replica_fallback",chosen=="object-fixture" and len(failures)==1)
            check("C03","activation_pointer_only_after_health",safe_file(fixture_dir(root,"recovered")/"CURRENT").decode()==stage.name)
            with contextlib.closing(open_db(stage/"state.db")) as db:
                check("C01","database_snapshot_restored",db.execute("SELECT COUNT(*) FROM users").fetchone()[0]==2)
            check("C01","restored_file_matches_hash",request(main_port,"/file/a",token=oldtoken)[1]["sha256"]==m["artifacts"]["files/part-a.txt"]["sha256"])
            check("C02","cross_tenant_and_unauthenticated_denied",request(main_port,"/file/b",token=oldtoken)[0]==404 and request(main_port,"/file/a")[0]==401)
            times["main"]=time.monotonic()-lost_at
            check("C01","restored_same_sso_session_two_roles",request(main_port,"/me",token=oldtoken)[0]==request(cad_port,"/me",token=oldtoken)[0]==200)
            status,res=request(main_port,"/login","POST",data={"proof":login});require(status==200,"new login")
            token=res["token"]
            check("C01","new_login_after_restore_two_roles",request(main_port,"/me",token=token)[0]==request(cad_port,"/me",token=token)[0]==200)
            check("C02","invalid_login_and_token_denied",request(main_port,"/login","POST",data={"proof":"wrong"})[0]==401 and request(cad_port,"/me",token=issue(os.urandom(32)))[0]==401)
            check("C03","stale_worker_epoch_fenced",request(main_port,"/internal/claim","POST",data={"tenant":"A"},worker=worker,epoch=1)[0]==409)
            check("C03","unauthorized_worker_fenced",request(main_port,"/internal/claim","POST",data={"tenant":"A"},epoch=2)[0]==403)
            first=request(cad_port,"/process","POST",token=token,data={});second=request(cad_port,"/process","POST",token=token,data={});third=request(cad_port,"/process","POST",token=token,data={})
            check("C01","durable_queue_replayed_cad_process",first==(200,{"job":"j1","area":60,"finished":True}) and second==(200,{"job":"j2","area":28,"finished":True}))
            check("C01","queue_replay_idempotency",third==(200,{"job":None}) and request(main_port,"/jobs",token=token)[1]["jobs"]==[{"id":"j1","state":"done","area":60},{"id":"j2","state":"done","area":28},{"id":"j3","state":"done","area":9}])
            times["cad"]=time.monotonic()-lost_at
            check("C01","user_flow_rto_within_limits",times["main"]<=plan["max_main_rto_seconds"] and times["cad"]<=plan["max_cad_rto_seconds"])
            check("C03","stale_completion_rejected",request(main_port,"/internal/finish","POST",data={"id":"j2","area":28,"lease":"lost-lease"},worker=worker,epoch=1)[0]==409)
            check("C03","duplicate_completion_rejected",request(main_port,"/internal/finish","POST",data={"id":"j2","area":28,"lease":"replay"},worker=worker,epoch=2)[0]==409)

            current=safe_file(fixture_dir(root,"recovered")/"CURRENT")
            deny("C03","failed_restore_rolls_back",lambda:recover(root,disaster,fail_before_commit=True))
            check("C03","previous_generation_serves_after_rollback",safe_file(fixture_dir(root,"recovered")/"CURRENT")==current and request(main_port,"/jobs",token=token)[1]["jobs"][1]["area"]==28)
            deny("C03","duplicate_generation_activation_fenced",lambda:recover(root,disaster))
            check("C03","duplicate_activation_preserves_pointer",safe_file(fixture_dir(root,"recovered")/"CURRENT")==current)
            with restore_lock(root):deny("C03","parallel_restore_fenced",lambda:recover(root,disaster))
        check("C03","all_recovery_processes_stopped",len(restored_processes)==2 and all(p.poll() is not None for p in restored_processes))
        metrics={"main_rto_seconds":round(times["main"],4),"cad_rto_seconds":round(times["cad"],4),"db_rpo_seconds":rpo["db"],"file_rpo_seconds":rpo["file"],"rpo_clock":"synthetic-event-clock","restored_jobs":3,"replayed_jobs":2,"duplicate_jobs":0,"new_paid_resources":0,"paid_api_calls":0,"budget_usd":0,"replica_recovered_from":chosen}
    check("C03","temporary_fixture_cleanup",not root.exists())
    report={"goal":"G-003","status":"PASS","environment":"local-clean-room-linux-network-namespace-synthetic-fixtures","started_at":started,"finished_at":utc(),"duration_seconds":round(time.monotonic()-t0,4),"network":network,"source_sha256":release_manifest(),"runtime":{"python":sys.version.split()[0],"sqlite":sqlite3.sqlite_version,"cryptography":cryptography.__version__,"session_protocol":"fixture-hmac-envelope-not-jwt"},"tests":tests,"test_count":len(tests),"passed":sum(t["result"]=="PASS" for t in tests),"metrics":metrics,"production_touched":False,"limitations":["fixture services and SQLite, not deployed backend/CAD or PostgreSQL/Redis","synthetic local directory replicas, not Google Drive/S3/MinIO or distinct physical failure domains","synthetic event timestamps, not measured live backup cadence or real RPO","fixture recovery timing, not production RTO","local fixture keys, no real JWT, vault, backup, external cloud or full filesystem sandbox","local protected manifest and signed snapshots, not signed app/infra production release"]}
    return report

def main():
    p=argparse.ArgumentParser();p.add_argument("--evidence",type=Path,default=ROOT/"EVIDENCE.json");p.add_argument("--inside",action="store_true");p.add_argument("--outer-netns")
    args=p.parse_args()
    if args.inside:
        require(bool(args.outer_netns),"outer namespace required")
        print(json.dumps(drill(args.outer_netns),sort_keys=True))
        return
    # No input paths or cloud configuration are accepted. Evidence can only be written beside this harness.
    evidence=args.evidence.resolve(); require(evidence.parent==ROOT and evidence.name=="EVIDENCE.json","evidence path must be lab EVIDENCE.json")
    outer=os.readlink("/proc/self/ns/net")
    result=subprocess.run(["/usr/bin/unshare","-Urn",sys.executable,"-B",str(ROOT/"drill.py"),"--inside","--outer-netns",outer],capture_output=True,text=True,env=isolated_env(),cwd=ROOT,timeout=60)
    if result.returncode:
        print(result.stderr,file=sys.stderr);raise SystemExit(result.returncode)
    r=json.loads(result.stdout);require(r["status"]=="PASS" and r["test_count"]==r["passed"],"failed drill")
    tmp=evidence.with_suffix(".json.tmp")
    with open(tmp,"x") as f:json.dump(r,f,indent=2,sort_keys=True);f.write("\n")
    os.replace(tmp,evidence)
    print(f"G-003 synthetic recovery: {r['passed']}/{r['test_count']} PASS; main RTO={r['metrics']['main_rto_seconds']}s CAD RTO={r['metrics']['cad_rto_seconds']}s")
if __name__=="__main__":main()
