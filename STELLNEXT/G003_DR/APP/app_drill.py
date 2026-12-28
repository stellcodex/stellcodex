"""Owner-approved public standard runner. Real backend code, synthetic data only."""
from __future__ import annotations
import hashlib
import io
import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
from datetime import datetime, timezone
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

APP_SHA="32cae939e9732daa1a42d438a00c1a10538e282c"
INFRA_SHA="2fb19fe9790de95010353ed2fb7beb00c6f3f6cc"
BRANCH="refs/heads/docs/stellnext-g003-app-probe"
def now():return datetime.now(timezone.utc).isoformat(timespec="seconds")
def sha(b):return hashlib.sha256(b).hexdigest()
def canon(obj):return json.dumps(obj,sort_keys=True,separators=(",",":")).encode()
def req(ok,desc):
    if not ok:raise AssertionError(desc)
def txt(b):return b.decode("utf-8","replace").strip()

class Lab:
    def __init__(self):
        self.prefix="g003app-"+secrets.token_hex(5)
        self.label="stellnext.g003.app="+self.prefix
        self.net=self.prefix+"-network"
        self.password=secrets.token_hex(24)
        self.jwt=secrets.token_hex(48)
        self.userpw=secrets.token_hex(20)
        self.secrets=[self.password,self.jwt,self.userpw]
        self.containers=[];self.volumes=[];self.net_created=False
        self.image=self.prefix+":fixture"
        self.image_created=False
    def cleantext(self,message):
        for s in self.secrets:
            if s:message=message.replace(s,"[fixture-redacted]")
        return message[-1800:]
    def command(self,args,stdin=None,timeout=120,env=None,check=True):
        e={**os.environ,**(env or {})}
        p=subprocess.run(args,input=stdin,capture_output=True,timeout=timeout,env=e)
        if check and p.returncode:
            raise RuntimeError(args[0]+" "+args[1]+" rc="+str(p.returncode)+": "+self.cleantext(txt(p.stderr or p.stdout)))
        return p.stdout if check else p
    def d(self,*a,**kw):return self.command(["docker",*a],**kw)
    def volume(self,suffix):
        n=self.prefix+"-"+suffix;self.d("volume","create","--label",self.label,n);self.volumes.append(n);return n
    def launch(self,suffix,image,opts,command=(),env=None):
        n=self.prefix+"-"+suffix;self.containers.append(n)
        self.d("run","-d","--name",n,"--label",self.label,"--network",self.net,*opts,image,*command,env=env)
        return n
    def rm(self,n):self.d("rm","-f",n);self.containers.remove(n)
    def rmvol(self,n):self.d("volume","rm",n);self.volumes.remove(n)
    def inspect(self,n):return json.loads(self.d("inspect",n))[0]
    def wait(self,fn,desc,limit=100):
        end=time.monotonic()+limit
        while time.monotonic()<end:
            try:
                if fn():return
            except (RuntimeError,ValueError,KeyError):pass
            time.sleep(.7)
        raise RuntimeError(desc)
    def pg(self,pgimg,vol,suffix):
        n=self.launch(suffix,pgimg,["-e","POSTGRES_PASSWORD","-v",vol+":/var/lib/postgresql/data"],env={"POSTGRES_PASSWORD":self.password})
        self.wait(lambda:self.d("exec",n,"pg_isready","-h","127.0.0.1","-p","5432",check=False).returncode==0,"PostgreSQL stable TCP readiness")
        return n
    def redis(self,image,vol,suffix):
        n=self.launch(suffix,image,["-v",vol+":/data"],["redis-server","--save","","--appendonly","no"])
        self.wait(lambda:txt(self.d("exec",n,"redis-cli","PING"))=="PONG","Redis ready")
        return n
    def app_env(self,pg,rd):
        return {"DATABASE_URL":f"postgresql://postgres:{self.password}@{pg}:5432/postgres",
                "JWT_SECRET":self.jwt,"REDIS_URL":f"redis://{rd}:6379/0","SITE_URL":"http://fixture.invalid",
                "STELL_AI_BASE_URL":"http://no-stell-ai.invalid","ORCHESTRA_BASE_URL":"http://no-orchestra.invalid",
                "STELL_EMBEDDED_CAD":"0","AI_MEMORY_DRIVE_ENABLED":"false","AWS_EC2_METADATA_DISABLED":"true",
                "RESEND_API_KEY":"","GOOGLE_CLIENT_ID":"","GOOGLE_CLIENT_SECRET":"","STELLCODEX_S3_ENDPOINT_URL":"",
                "STELLCODEX_S3_ACCESS_KEY_ID":"","STELLCODEX_S3_SECRET_ACCESS_KEY":"","STELLCODEX_S3_BUCKET":"",
                "HOME":"/tmp","PYTHONDONTWRITEBYTECODE":"1"}
    def app(self,suffix,image,pg,rd,worker=False):
        env=self.app_env(pg,rd)
        return self.launch(suffix,image,["--cap-drop","ALL","--security-opt","no-new-privileges",*[v for k in env for v in ("-e",k)]],
                           ["python","-m","app.workers.render_cad","--burst"] if worker else ["uvicorn","app.main:app","--host","0.0.0.0","--port","8000","--no-access-log"],env=env)
    def http(self,app,path,body=None,token=None):
        # Execute the client inside its exact app container; no bound host ports.
        code="""import json,sys,urllib.request,urllib.error
v=json.load(sys.stdin)
h={'Content-Type':'application/json'}
if v['token']:h['Authorization']='Bearer '+v['token']
rq=urllib.request.Request('http://127.0.0.1:8000'+v['path'],data=json.dumps(v['body']).encode() if v['body'] is not None else None,headers=h)
try:
 with urllib.request.urlopen(rq,timeout=8) as r: print(json.dumps({'status':r.status,'body':json.load(r)}))
except urllib.error.HTTPError as e: print(json.dumps({'status':e.code}))
"""
        out=json.loads(self.d("exec","-i",app,"python","-c",code,stdin=canon({"path":path,"body":body,"token":token})))
        return out
    def queue_probe(self,app,code):
        return json.loads(self.d("exec",app,"python","-c",code))
    def cleanup(self):
        errs=[]
        for n in reversed(self.containers[:]):
            try:self.rm(n)
            except Exception:errs.append("container")
        for n in reversed(self.volumes[:]):
            try:self.rmvol(n)
            except Exception:errs.append("volume")
        if self.net_created:
            try:self.d("network","rm",self.net)
            except Exception:errs.append("network")
        if self.image_created:
            try:self.d("image","rm",self.image)
            except Exception:errs.append("image")
        return {"errors":errs,"remaining":{k:txt(self.d(*cmd,"--filter","label="+self.label)) for k,cmd in {"containers":("ps","-aq"),"volumes":("volume","ls","-q"),"networks":("network","ls","-q"),"images":("image","ls","-q")}.items()}}

def run():
    req(os.getenv("GITHUB_ACTIONS")=="true" and os.getenv("GITHUB_REPOSITORY")=="stellcodex/stellcodex" and os.getenv("GITHUB_REF")==BRANCH and os.getenv("G003_TEST_MODE")=="synthetic-free","exact authorized test branch only")
    lab=Lab();tests=[];metrics={};images={};findings=[];stage="source";failure=None;started=now();t0=time.monotonic()
    def check(name,ok,criterion="C01"):
        tests.append({"test":name,"criterion":criterion,"result":"PASS" if ok else "FAIL"});req(ok,name)
    def deny(name,f,criterion="C03"):
        try:f()
        except Exception:check(name,True,criterion)
        else:check(name,False,criterion)
    try:
        source=Path.cwd();infra=source/"infra-source"
        actual=txt(lab.command(["git","rev-parse",APP_SHA+"^{commit}"]))
        infra_head=txt(lab.command(["git","-C",str(infra),"rev-parse","HEAD"]))
        check("app_and_infra_commits_exact",actual==APP_SHA and infra_head==INFRA_SHA,"C03")
        filepaths=("backend/Dockerfile","backend/Dockerfile.worker","backend/requirements.txt","backend/app/core/config.py","backend/app/main.py","backend/app/workers/render_cad.py")
        content={p:lab.command(["git","show",APP_SHA+":"+p]) for p in filepaths}
        compose=(infra/"docker-compose.yml").read_bytes()
        apphash={p:sha(b) for p,b in content.items()}
        metrics["app_source_files_sha256"]=apphash;metrics["infra_compose_sha256"]=sha(compose)
        ctx=txt(compose);cfg=txt(content["backend/app/core/config.py"])
        # The existing Compose is never executed; report actual source-contract mismatches.
        if "context: ../stellcodex" in ctx and not lab.command(["git","cat-file","-e",APP_SHA+":Dockerfile"],check=False).returncode==0:
            findings.append("infra app build context has no root Dockerfile; actual backend/Dockerfile exists")
        if "JWT_SECRET" not in ctx and "JWT secret env missing" in cfg:findings.append("infra compose omits mandatory fixture/provisioned JWT_SECRET alias")
        if "S3_ENDPOINT:" in ctx and "STELLCODEX_S3_ENDPOINT_URL" in cfg and "STELLCODEX_S3_ENDPOINT_URL:" not in ctx:findings.append("infra S3 aliases differ from backend config aliases")
        if "ORCHESTRA_URL:" in ctx and "ORCHESTRA_BASE_URL" in cfg and "ORCHESTRA_BASE_URL:" not in ctx:findings.append("infra ORCHESTRA_URL differs from backend ORCHESTRA_BASE_URL")
        if "STELL_AI_URL:" in ctx and "STELL_AI_BASE_URL" in cfg and "STELL_AI_BASE_URL:" not in ctx:findings.append("infra STELL_AI_URL differs from backend STELL_AI_BASE_URL")
        if "image: postgres:15" in ctx and "image: redis:7" in ctx:findings.append("infra images use mutable major tags, not immutable digests")
        if "container_name:" in ctx and "ports:" in ctx:findings.append("infra static names and published ports not suitable for clean-room execution")
        if "Dockerfile.worker" not in ctx:findings.append("infra compose omits distinct CAD worker build definition")
        check("read_only_infra_source_findings_retained",len(findings)>=6,"C03")
        stage="build"
        with tempfile.TemporaryDirectory(prefix="g003-app-context-") as tmp:
            root=Path(tmp)
            archive=lab.command(["git","archive",APP_SHA,"backend/Dockerfile","backend/requirements.txt","backend/app"])
            with tarfile.open(fileobj=io.BytesIO(archive)) as a:
                for m in a.getmembers():req(not Path(m.name).is_absolute() and ".." not in Path(m.name).parts and (m.isfile() or m.isdir()),"unsafe source archive")
                a.extractall(root,filter="data")
            check("actual_build_context_allowlisted",set(p.name for p in (root/"backend").iterdir())=={"app","Dockerfile","requirements.txt"},"C03")
            lab.d("build","--pull","--label",lab.label,"-t",lab.image,"-f",str(root/"backend/Dockerfile"),str(root/"backend"),timeout=540)
            lab.image_created=True
        ai=json.loads(lab.d("image","inspect",lab.image))[0];appimg=ai["Id"]
        images["app"]={"id":appimg,"source_commit":APP_SHA,"built_locally":True}
        check("real_backend_dockerfile_build_image_id",appimg.startswith("sha256:"))
        for k,tag in (("postgres","postgres:15-bookworm"),("redis","redis:7.4-bookworm")):
            lab.d("pull",tag,timeout=180);im=json.loads(lab.d("image","inspect",tag))[0];images[k]={"id":im["Id"],"repo_digests":im["RepoDigests"],"tag":tag}
        pgimg=images["postgres"]["id"];rdimg=images["redis"]["id"]
        lab.d("network","create","--internal","--label",lab.label,lab.net);lab.net_created=True
        check("runtime_only_internal_network",lab.inspect(lab.net)["Internal"] is True,"C02")
        stage="source-runtime"
        pvol=lab.volume("pg-source");rvol=lab.volume("redis-source");pg=lab.pg(pgimg,pvol,"pg-src");rd=lab.redis(rdimg,rvol,"redis-src")
        app=lab.app("app-src",appimg,pg,rd);lab.wait(lambda:lab.http(app,"/health").get("status")==200,"actual backend startup",140)
        check("actual_backend_health",lab.http(app,"/api/v1/health")=={"status":200,"body":{"status":"ok"}})
        check("runtime_no_published_ports",all(not any((lab.inspect(n)["HostConfig"].get("PortBindings") or {}).values()) for n in (pg,rd,app)),"C02")
        reg=lab.http(app,"/api/v1/auth/register",{"email":"g003-test@example.com","password":lab.userpw,"full_name":"G003 Synthetic"})
        check("real_registration_created",reg.get("status")==201 and reg.get("body",{}).get("role")=="member")
        user=reg["body"]["user_id"];lab.secrets.append(reg["body"]["access_token"])
        login=lab.http(app,"/api/v1/auth/login",{"email":"g003-test@example.com","password":lab.userpw})
        check("real_login",login.get("status")==200 and login.get("body",{}).get("user_id")==user)
        token=login["body"]["access_token"];lab.secrets.append(token)
        check("real_bad_password_denied",lab.http(app,"/api/v1/auth/login",{"email":"g003-test@example.com","password":"incorrect-fixture"})["status"]==401,"C02")
        me=lab.http(app,"/api/v1/me",token=token)
        check("real_session_me",me.get("body",{}).get("authenticated") is True and me["body"]["user"]["id"]==user)
        check("real_member_admin_route_denied",lab.http(app,"/api/v1/auth/invite",{"email":"never-send@example.com","role":"admin"},token)["status"]==403,"C02")
        check("no_google_credentials_fail_closed",lab.http(app,"/api/v1/auth/google/start")["status"]==503,"C02")
        stage="worker"
        enqueue="from app.queue import get_queue; import json; j=get_queue('cad').enqueue('operator.mul',7,9,job_id='g003-synthetic-cad',result_ttl=3600);print(json.dumps(j.id))"
        check("real_app_queue_enqueues_synthetic_job",lab.queue_probe(app,enqueue)=="g003-synthetic-cad")
        worker=lab.app("cad-worker",appimg,pg,rd,True)
        done="from rq.job import Job;from app.queue import redis_conn;import json;j=Job.fetch('g003-synthetic-cad',connection=redis_conn);print(json.dumps({'status':j.get_status(refresh=True),'result':j.result}))"
        lab.wait(lambda:lab.queue_probe(app,done).get("result")==63,"actual CAD queue worker synthetic RQ result",120)
        check("actual_cad_queue_worker_executed_job",lab.queue_probe(app,done).get("result")==63)
        stage="backup"
        dump=lab.d("exec","-u","postgres",pg,"pg_dump","-Fc","-d","postgres")
        req(dump.startswith(b"PGDMP"),"native pg_dump")
        req(txt(lab.d("exec",rd,"redis-cli","SAVE"))=="OK","Redis SAVE")
        rdb=lab.d("exec",rd,"tar","-C","/data","-czf","-","dump.rdb")
        with tarfile.open(fileobj=io.BytesIO(rdb)) as t:req(t.getnames()==["dump.rdb"] and t.getmembers()[0].isfile(),"RDB archive shape")
        saved={"pg.dump":dump,"redis.tgz":rdb};k=AESGCM.generate_key(256);signer=Ed25519PrivateKey.generate();pub=signer.public_key()
        enc={}
        for n,p in saved.items():
            nonce=os.urandom(12);enc[n]=nonce+AESGCM(k).encrypt(nonce,p,n.encode())
        manifest={"schema":"g003-app-fixture-v1","app_commit":APP_SHA,"infra_commit":INFRA_SHA,"images":images,"source_hashes":apphash,"artifacts":{n:{"plain":sha(saved[n]),"cipher":sha(enc[n])} for n in enc}}
        raw=canon(manifest);sig=signer.sign(raw)
        def verify(data,sig_,blobs,key):
            pub.verify(sig_,data);m=json.loads(data);req(m["app_commit"]==APP_SHA and m["infra_commit"]==INFRA_SHA and m["images"]==images,"expected releases")
            req(set(blobs)==set(saved),"complete backup")
            result={}
            for n,blob in blobs.items():
                req(sha(blob)==m["artifacts"][n]["cipher"],"cipher hash")
                p=AESGCM(key).decrypt(blob[:12],blob[12:],n.encode());req(sha(p)==m["artifacts"][n]["plain"],"plain hash");result[n]=p
            return result
        check("fixture_signed_release_and_backup_manifest",verify(raw,sig,enc,k)==saved,"C03")
        deny("tampered_release_manifest_denied",lambda:verify(raw+b" ",sig,enc,k))
        deny("wrong_offline_fixture_key_denied",lambda:verify(raw,sig,enc,AESGCM.generate_key(256)),"C02")
        check("signed_fixture_image_identity",manifest["images"]["app"]["id"]==appimg,"C03")
        stage="loss-restore"
        lost=time.monotonic()
        for n in (app,worker,rd,pg):lab.rm(n)
        for v in (pvol,rvol):lab.rmvol(v)
        check("actual_app_worker_and_data_volumes_lost",all(lab.d("inspect",n,check=False).returncode!=0 for n in (app,worker,rd,pg,pvol,rvol)))
        restored=verify(raw,sig,enc,k)
        pgnew=lab.volume("pg-restored");redisnew=lab.volume("redis-restored")
        pg2=lab.pg(pgimg,pgnew,"pg-dst")
        lab.d("exec","-i","-u","postgres",pg2,"pg_restore","--exit-on-error","-d","postgres",stdin=restored["pg.dump"],timeout=120)
        lab.d("run","--rm","-i","--network","none","--label",lab.label,"-v",redisnew+":/data","--entrypoint","sh",rdimg,"-ec","tar -xzf - -C /data; chown -R redis:redis /data",stdin=restored["redis.tgz"])
        rd2=lab.redis(rdimg,redisnew,"redis-dst")
        new=lab.app("app-restored",appimg,pg2,rd2)
        lab.wait(lambda:lab.http(new,"/health").get("status")==200,"restored actual backend startup",140)
        old=lab.http(new,"/api/v1/me",token=token)
        check("actual_pre_loss_session_survives_restore",old.get("body",{}).get("authenticated") is True and old["body"]["user"]["id"]==user)
        check("restored_password_login_same_user",lab.http(new,"/api/v1/auth/login",{"email":"g003-test@example.com","password":lab.userpw}).get("body",{}).get("user_id")==user)
        check("restored_real_redis_rq_result",lab.queue_probe(new,done).get("result")==63)
        replica=lab.app("app-replica",appimg,pg2,rd2)
        lab.wait(lambda:lab.http(replica,"/health").get("status")==200,"separate replica startup",140)
        check("same_synthetic_session_across_two_actual_backend_instances",lab.http(replica,"/api/v1/me",token=token).get("body",{}).get("user",{}).get("id")==user)
        check("restored_invalid_token_denied",lab.http(replica,"/api/v1/me",token="invalid.fixture.token")["status"]==401,"C02")
        metrics["app_fixture_rto_seconds"]=round(time.monotonic()-lost,4)
        check("actual_backend_fixture_rto_lt_four_hours",0<metrics["app_fixture_rto_seconds"]<=14400)
        metrics["new_paid_resources"]=0;metrics["paid_api_calls"]=0;metrics["budget_usd"]=0
    except BaseException as e:
        failure={"stage":stage,"class":type(e).__name__,"diagnostic":lab.cleantext(str(e))}
        failure["container_logs"]={}
        for n in lab.containers:
            try:
                p=lab.d("logs","--tail","15",n,check=False)
                failure["container_logs"][n.removeprefix(lab.prefix+"-")]=lab.cleantext(txt(p.stdout+p.stderr))
            except Exception:pass
    finally:
        try:
            cleanup=lab.cleanup()
            check("scoped_test_resources_cleaned",not cleanup["errors"] and not any(cleanup["remaining"].values()),"C03")
        except BaseException as e:
            cleanup={"error":lab.cleantext(str(e))}
            if failure is None:failure={"stage":"cleanup","class":type(e).__name__,"diagnostic":lab.cleantext(str(e))}
    result={"goal":"G-003","status":"PASS" if failure is None else "FAIL","started_at":started,"finished_at":now(),"duration_seconds":round(time.monotonic()-t0,4),"source_commit":os.getenv("GITHUB_SHA"),"source_sha256":sha(Path(__file__).read_bytes()),"run_id":os.getenv("GITHUB_RUN_ID"),"app_commit":APP_SHA,"infra_commit":INFRA_SHA,"test_count":len(tests),"passed":sum(t["result"]=="PASS" for t in tests),"tests":tests,"images":images,"metrics":metrics,"infra_findings":findings,"cleanup":cleanup,"failure":failure,"production_touched":False,"limitations":["real backend and CAD RQ worker code; synthetic multiplication job, not CAD conversion or two cloud hosts","fixture local login and preserved synthetic JWT; no actual Google SSO or production key","locally built image ID signed by ephemeral fixture key, not trusted production registry release","real infra compose inspected only, never executed; no provider storage or real backups","actual app runtime internal Docker network; build downloads public dependencies only"]}
    print("STELLNEXT_G003_APP_RESULT "+json.dumps(result,sort_keys=True,separators=(",",":")),flush=True)
    return 0 if failure is None else 1

if __name__=="__main__":sys.exit(run())
