"""Only the owner-approved disposable public runner; no production inputs."""
from __future__ import annotations
import hashlib
import io
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tarfile
import tempfile
import time
from datetime import datetime, timezone
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

ROOT=Path(__file__).resolve().parent
BRANCH="refs/heads/docs/stellnext-g003-overlay-probe"
def sha(b):return hashlib.sha256(b).hexdigest()
def canon(x):return json.dumps(x,sort_keys=True,separators=(",",":")).encode()
def now():return datetime.now(timezone.utc).isoformat(timespec="seconds")
def txt(x):return x.decode("utf-8","replace").strip()
def require(ok,why):
    if not ok:raise AssertionError(why)

class Lab:
    def __init__(self,tmp):
        self.tmp=tmp;self.prefix="g003overlay"+secrets.token_hex(5)
        self.label="stellnext.g003.overlay="+self.prefix;self.local=[]
        self.env={"LAB_DB_PASSWORD":secrets.token_hex(24),"LAB_JWT":secrets.token_hex(48),"LAB_INTERNAL":secrets.token_hex(32),"LAB_S3_USER":"fixture"+secrets.token_hex(8),"LAB_S3_PASSWORD":secrets.token_hex(24)}
        self.redactions=list(self.env.values());self.envfile=tmp/"fixture.env";self.up_attempted=False
        self.refs={};self.ids={};self.lock={}
    def redact(self,msg):
        for s in self.redactions:
            msg=msg.replace(s,"[fixture-redacted]")
        return msg[-1800:]
    def call(self,*a,stdin=None,timeout=180,check=True):
        p=subprocess.run(a,env=os.environ.copy(),input=stdin,capture_output=True,timeout=timeout)
        if check and p.returncode:
            raise RuntimeError(str(a[0])+ " "+str(a[1])+" rc="+str(p.returncode)+": "+self.redact(txt(p.stderr or p.stdout)))
        return p.stdout if check else p
    def d(self,*a,**kw):return self.call("docker",*a,**kw)
    def c(self,*a,envfile=None,**kw):
        return self.d("compose","-p",self.prefix,"-f",str(ROOT/"compose.json"),"--env-file",str(envfile or self.envfile),*a,**kw)
    def write_env(self,values=None,path=None):
        p=path or self.envfile;p.write_text("".join(k+"="+v+"\n" for k,v in (values or self.env).items()));p.chmod(0o600);return p
    def image(self,x):return json.loads(self.d("image","inspect",x))[0]
    def build(self,key,context,dockerfile,base=None):
        tag=self.prefix+"-"+key+":build"
        self.local.append(tag)
        args=["build","--label",self.label,"-t",tag,"-f",str(dockerfile)]
        if base:args+=["--build-arg","BASE_IMAGE="+base]
        else:args+=["--pull"]
        self.d(*args,str(context),timeout=1000 if key=="minio" else 540)
        i=self.image(tag)["Id"];require(i.startswith("sha256:") and len(i)==71,"content ID")
        ref=self.prefix+"-"+key+":sha256-"+i[7:]
        self.d("tag",i,ref);self.local.append(ref)
        self.refs[key]=ref;self.ids[key]=i
        self.lock[key]={"reference":ref,"id":i,"kind":"local-content-id"}
    def pull(self,key,request):
        self.d("pull",request,timeout=180);i=self.image(request);dig=i["RepoDigests"]
        require(dig and all("@sha256:" in x for x in dig),"registry digest")
        ref=request if "@sha256:" in request else dig[0]
        require(self.image(ref)["Id"]==i["Id"],"resolved registry image unchanged")
        self.refs[key]=ref;self.ids[key]=i["Id"]
        self.lock[key]={"reference":ref,"id":i["Id"],"kind":"registry-digest","bootstrap":request}
    def wait(self,f,msg,seconds=75):
        end=time.monotonic()+seconds
        while time.monotonic()<end:
            try:
                if f():return
            except (RuntimeError,ValueError,KeyError):pass
            time.sleep(.6)
        raise RuntimeError(msg)
    def backend(self,code,inp=None):
        return json.loads(self.c("exec","-T","backend","python","-c",code,stdin=canon(inp) if inp is not None else b""))
    def http(self,path,body=None,token=None,method=None,internal=None):
        code="""import json,sys,urllib.request,urllib.error
v=json.load(sys.stdin);h={'Content-Type':'application/json'}
if v['token']:h['Authorization']='Bearer '+v['token']
if v['internal']:h['X-Internal-Token']=v['internal']
rq=urllib.request.Request('http://127.0.0.1:8000'+v['path'],data=json.dumps(v['body']).encode() if v['body'] is not None else None,headers=h,method=v['method'])
try:
 with urllib.request.urlopen(rq,timeout=25) as r: print(json.dumps({'status':r.status,'body':json.load(r)}))
except urllib.error.HTTPError as e:
 print(json.dumps({'status':e.code}))
"""
        return self.backend(code,{"path":path,"body":body,"token":token,"method":method,"internal":internal})
    def cid(self,s):
        return txt(self.c("ps","-q",s))
    def inspect(self,s):
        return json.loads(self.d("inspect",self.cid(s)))[0]
    def start(self,*services):
        self.up_attempted=True
        self.c("up","-d","--wait","--wait-timeout","220","--no-build","--pull","never",*services,timeout=260)
    def down(self):self.c("down","--volumes","--remove-orphans",timeout=100)
    def cleanup(self):
        errs=[]
        if self.up_attempted:
            try:self.down()
            except Exception:errs.append("compose-down")
        for n in reversed(self.local):
            try:
                if self.d("image","inspect",n,check=False).returncode==0:self.d("image","rm",n)
            except Exception:errs.append("local-image")
        result={}
        for k,cmd in {"containers":("ps","-aq"),"networks":("network","ls","-q"),"volumes":("volume","ls","-q")}.items():
            result[k]=txt(self.d(*cmd,"--filter","label=com.docker.compose.project="+self.prefix))
        result["images"]=txt(self.d("image","ls","-q","--filter","label="+self.label))
        return {"errors":errs,"remaining":result}

def archive(lab,repo,commit,paths,destination):
    raw=lab.call("git","-C",str(repo),"archive",commit,*paths)
    with tarfile.open(fileobj=io.BytesIO(raw)) as a:
        for m in a.getmembers():require(not Path(m.name).is_absolute() and ".." not in Path(m.name).parts and (m.isfile() or m.isdir()),"unsafe source archive")
        a.extractall(destination,filter="data")
    return sha(raw)

SEED_DXF="""import io,json,sys,hashlib,ezdxf,uuid
from app.core.config import settings
from app.core.storage import get_s3_client
from app.db.session import SessionLocal
from app.models.file import UploadFile
from app.models.rule_config import RuleConfig
from app.services.tenants import ensure_owner_tenant_id
from app.core.hybrid_v1_config import hybrid_v1_config_dict
u=json.load(sys.stdin)['user']
d=ezdxf.new('R2010');d.header['$INSUNITS']=4
for p,q in [((0,0),(10,0)),((10,0),(10,6)),((10,6),(0,6)),((0,6),(0,0))]:d.modelspace().add_line(p,q)
buf=io.StringIO();d.write(buf);raw=buf.getvalue().encode()
s=get_s3_client(settings);bucket=settings.s3_bucket
try:s.head_bucket(Bucket=bucket)
except Exception:s.create_bucket(Bucket=bucket)
s.put_object(Bucket=bucket,Key='fixtures/rectangle.dxf',Body=raw)
assert s.get_object(Bucket=bucket,Key='fixtures/rectangle.dxf')['Body'].read()==raw
with SessionLocal() as db:
 t=ensure_owner_tenant_id(db,'user:'+u)
 db.add(RuleConfig(key='hybrid_v1',value_json={**hybrid_v1_config_dict(),'version':'g003-fixture-v1'},enabled=True))
 f=UploadFile(owner_sub='user:'+u,tenant_id=t,owner_user_id=uuid.UUID(u),is_anonymous=False,privacy='private',visibility='private',bucket=bucket,object_key='fixtures/rectangle.dxf',original_filename='rectangle.dxf',content_type='application/dxf',size_bytes=len(raw),sha256=hashlib.sha256(raw).hexdigest(),status='ready',meta={'project_id':'default','kind':'2d','mode':'visual_only','geometry_meta_json':{'bbox':{'x':10,'y':6,'z':0}}})
 db.add(f);db.commit();db.refresh(f);print(json.dumps({'file_id':f.file_id,'sha256':f.sha256}))
"""
LIST_OBJECTS="""import json,base64
from app.core.config import settings
from app.core.storage import get_s3_client
s=get_s3_client(settings);b=settings.s3_bucket
keys=[o['Key'] for o in s.list_objects_v2(Bucket=b).get('Contents',[])]
assert set(keys)=={'fixtures/rectangle.dxf','fixtures/rectangle.svg','fixtures/rectangle.json'}
print(json.dumps({k:base64.b64encode(s.get_object(Bucket=b,Key=k)['Body'].read()).decode() for k in keys}))
"""
RESTORE_OBJECTS="""import json,base64,sys
from app.core.config import settings
from app.core.storage import get_s3_client
s=get_s3_client(settings);b=settings.s3_bucket
objects=json.load(sys.stdin);assert set(objects)=={'fixtures/rectangle.dxf','fixtures/rectangle.svg','fixtures/rectangle.json'}
try:s.head_bucket(Bucket=b)
except Exception:s.create_bucket(Bucket=b)
for k,v in objects.items():s.put_object(Bucket=b,Key=k,Body=base64.b64decode(v))
print(json.dumps({'count':len(objects)}))
"""
RQ_RESULT="""from rq.job import Job
from app.queue import redis_conn
import json
j=Job.fetch('g003-overlay-dxf',connection=redis_conn)
print(json.dumps({'status':j.get_status(refresh=True),'result':j.result}))
"""

def run():
    require(os.getenv("GITHUB_ACTIONS")=="true" and os.getenv("GITHUB_REPOSITORY")=="stellcodex/stellcodex" and os.getenv("GITHUB_REF")==BRANCH and os.getenv("G003_TEST_MODE")=="synthetic-free","explicit synthetic test branch only")
    tests=[];stage="source";failure=None;metrics={};started=now();t0=time.monotonic()
    with tempfile.TemporaryDirectory(prefix="g003-overlay-") as t:
        lab=Lab(Path(t))
        def check(name,ok,issue):
            tests.append({"test":name,"issue":issue,"result":"PASS" if ok else "FAIL"});require(ok,name)
        def deny(name,fn,issue):
            try:fn()
            except Exception:check(name,True,issue)
            else:check(name,False,issue)
        try:
            src=json.loads((ROOT/"sources.json").read_text());sources=src["repositories"]
            repos={"app":Path.cwd()/"app-source","infra":Path.cwd()/"infra-source","stellai":Path.cwd()/"ai-source","orchestra":Path.cwd()/"orchestra-source","minio":Path.cwd()/"minio-source"}
            check("all_five_git_commits_exact",all(txt(lab.call("git","-C",str(repos[k]),"rev-parse","HEAD"))==sources[k]["commit"] for k in repos),"I06")
            metrics["infra_compose_sha256"]=sha((repos["infra"]/"docker-compose.yml").read_bytes())
            contexts={}
            for k,paths in {"app":["backend/Dockerfile","backend/requirements.txt","backend/app"],"stellai":["Dockerfile","requirements.txt","runtime_app"],"orchestra":["Dockerfile","requirements.txt","runtime_app"]}.items():
                dest=lab.tmp/k;dest.mkdir()
                contexts[k]=archive(lab,repos[k],sources[k]["commit"],paths,dest)
            check("actual_backend_build_context_uses_backend_dockerfile",set(x.name for x in (lab.tmp/"app"/"backend").iterdir())=={"Dockerfile","requirements.txt","app"},"I01")
            check("other_authority_build_contexts_allowlisted",all(set(x.name for x in (lab.tmp/k).iterdir())=={"Dockerfile","requirements.txt","runtime_app"} for k in ("stellai","orchestra")),"I07")
            stage="build"
            lab.build("backend",lab.tmp/"app"/"backend",lab.tmp/"app"/"backend"/"Dockerfile")
            lab.build("stellai",lab.tmp/"stellai",lab.tmp/"stellai"/"Dockerfile")
            lab.build("orchestra",lab.tmp/"orchestra",lab.tmp/"orchestra"/"Dockerfile")
            cadctx=lab.tmp/"cad";cadctx.mkdir()
            for n in ("Dockerfile.cad","cad_fixture.py"):(cadctx/n).write_bytes((ROOT/n).read_bytes())
            lab.build("cad",cadctx,cadctx/"Dockerfile.cad",lab.refs["backend"])
            check("isolated_cad_worker_has_distinct_local_content_id",lab.ids["cad"]!=lab.ids["backend"],"I08")
            # Official immutable last security-fix source, no registry credentials.
            dest=lab.tmp/"minio";dest.mkdir()
            contexts["minio"]=archive(lab,repos["minio"],sources["minio"]["commit"],[],dest)
            (dest/"Dockerfile.minio").write_bytes((ROOT/"Dockerfile.minio").read_bytes())
            lab.build("minio",dest,dest/"Dockerfile.minio")
            check("official_minio_security_release_built_from_exact_source",lab.ids["minio"].startswith("sha256:") and sources["minio"]["release"]=="RELEASE.2025-10-15T17-29-55Z","I03")
            for k,req in src["bootstrap_images"].items():lab.pull(k,req)
            check("official_runtime_images_resolved_immutable",all("@sha256:" in lab.refs[k] for k in ("postgres","redis")),"I06")
            stage="preflight"
            fixture_sources={p:sha((ROOT/p).read_bytes()) for p in ("compose.json","sources.json","Dockerfile.cad","Dockerfile.minio","cad_fixture.py","overlay_drill.py")}
            signed={"schema":"g003-overlay-fixture-image-lock-v1","sources":sources,"archives_sha256":contexts,"fixture_sha256":fixture_sources,"images":lab.lock}
            raw=canon(signed);signer=Ed25519PrivateKey.generate();sig=signer.sign(raw);pub=signer.public_key()
            def verify_lock(data,signature):
                pub.verify(signature,data);v=json.loads(data);require(v==signed,"exact lock")
                for k,e in v["images"].items():require(lab.image(e["reference"])["Id"]==e["id"],"image ID lock")
                return True
            check("signed_source_and_image_lock_verified",verify_lock(raw,sig),"I06")
            deny("image_lock_tamper_denied",lambda:verify_lock(raw+b" ",sig),"I06")
            mapping={"PG_IMAGE":"postgres","REDIS_IMAGE":"redis","MINIO_IMAGE":"minio","BACKEND_IMAGE":"backend","AI_IMAGE":"stellai","ORCHESTRA_IMAGE":"orchestra","CAD_IMAGE":"cad"}
            lab.env.update({k:lab.refs[v] for k,v in mapping.items()});lab.write_env()
            missing={k:v for k,v in lab.env.items() if k!="LAB_JWT"};missing_path=lab.write_env(missing,lab.tmp/"missing.env")
            check("missing_fixture_jwt_fails_compose_config",lab.c("config","--format","json",envfile=missing_path,check=False).returncode!=0,"I02")
            config=json.loads(lab.c("config","--format","json"));svc=config["services"]
            check("seven_services_and_no_runtime_build",set(svc)==set(lab.refs) and all("build" not in v for v in svc.values()),"I01")
            check("runtime_image_references_match_verified_lock",all(svc[k]["image"]==lab.refs[k] for k in svc),"I06")
            check("no_ports_external_networks_or_host_binds",all(not v.get("ports") and not v.get("container_name") and all(x.get("type")=="volume" for x in v.get("volumes",[])) and not v.get("privileged") for v in svc.values()) and all(v.get("internal") and not v.get("external") for v in config["networks"].values()),"I07")
            check("authority_environment_aliases_resolve_contract",svc["backend"]["environment"]["STELL_AI_BASE_URL"]=="http://stellai:7020" and svc["backend"]["environment"]["ORCHESTRA_BASE_URL"]=="http://orchestra:7010" and svc["orchestra"]["environment"]["BACKEND_INTERNAL_BASE_URL"].endswith("/internal/runtime"),"I04")
            stage="startup"
            tick=time.monotonic();lab.start();metrics["initial_start_seconds"]=round(time.monotonic()-tick,4)
            check("actual_backend_health_and_authorities_started",lab.http("/health")=={"status":200,"body":{"status":"ok"}} and all(lab.cid(x) for x in svc),"I01")
            check("actual_container_ids_match_image_lock",all(lab.inspect(k)["Image"]==lab.ids[k] for k in svc),"I06")
            check("actual_private_networks_and_no_published_ports",all(json.loads(lab.d("network","inspect",lab.prefix+"_"+n))[0]["Internal"] for n in ("data","control")) and all(not any((lab.inspect(k)["HostConfig"].get("PortBindings") or {}).values()) for k in svc),"I07")
            check("orchestra_no_data_network_and_cad_no_control_network",set(lab.inspect("orchestra")["NetworkSettings"]["Networks"])=={lab.prefix+"_control"} and set(lab.inspect("cad")["NetworkSettings"]["Networks"])=={lab.prefix+"_data"},"I07")
            stage="runtime"
            pw=secrets.token_hex(20);lab.redactions.append(pw)
            reg=lab.http("/api/v1/auth/register",{"email":"overlay-owner@example.com","password":pw,"full_name":"Synthetic"})
            check("actual_register_and_fixture_jwt",reg["status"]==201 and reg["body"]["role"]=="member","I02")
            user=reg["body"]["user_id"];token=reg["body"]["access_token"];lab.redactions.append(token)
            check("actual_session_authenticated",lab.http("/api/v1/me",token=token)["body"]["user"]["id"]==user,"I02")
            check("invalid_fixture_jwt_refused",lab.http("/api/v1/me",token="invalid.fixture.token")["status"]==401,"I02")
            lab.wait(lambda:lab.backend("from app.core.config import settings;from app.core.storage import get_s3_client;import json;print(json.dumps(bool(get_s3_client(settings).list_buckets().get('Buckets') is not None)))"),"MinIO via real app client",90)
            fixture=lab.backend(SEED_DXF,{"user":user});fid=fixture["file_id"]
            check("real_S3_aliases_and_object_roundtrip",len(fixture["sha256"])==64,"I03")
            check("backend_internal_token_missing_denied",lab.http("/api/v1/internal/runtime/files/"+fid+"/context")["status"]==403,"I02")
            check("backend_internal_token_fixture_accepted",lab.http("/api/v1/internal/runtime/files/"+fid+"/context",internal=lab.env["LAB_INTERNAL"])["status"]==200,"I05")
            plan=lab.http("/api/v1/stell-ai/plan",{"prompt":"Inspect synthetic rectangle","file_id":fid},token)
            check("actual_STELL_AI_proxy_and_backend_context",plan["status"]==200 and plan["body"]["status"]=="OK" and bool(plan["body"]["plan"]) and plan["body"]["analysis"] is not None,"I05")
            decision=lab.http("/api/v1/stell-ai/decide",{"file_id":fid,"mode":"visual_only"},token)
            check("actual_STELL_AI_decision_from_fixture_rule_config",decision["status"]==200 and decision["body"]["rule_version"]=="g003-fixture-v1","I05")
            session=lab.http("/api/v1/orchestrator/start?file_id="+fid,token=token,method="POST")
            check("actual_ORCHESTRA_proxy_persists_state",session["status"]==200 and bool(session["body"]["session_id"]) and session["body"]["state"] in {"S"+str(i) for i in range(8)},"I04")
            sid=session["body"]["session_id"]
            check("ORCHESTRA_state_read_back",lab.http("/api/v1/orchestrator/decision?session_id="+sid,token=token)["body"]["session_id"]==sid,"I04")
            other=lab.http("/api/v1/auth/register",{"email":"overlay-other@example.com","password":pw})
            require(other["status"]==201,"second synthetic identity");other_token=other["body"]["access_token"];lab.redactions.append(other_token)
            check("cross_tenant_ORCHESTRA_rejected",lab.http("/api/v1/orchestrator/decision?session_id="+sid,token=other_token)["status"]==403,"I04")
            check("wrong_S3_key_rejected",lab.backend("""import boto3,json
from botocore.exceptions import ClientError
s=boto3.client('s3',endpoint_url='http://minio:9000',region_name='us-east-1',aws_access_key_id='wrongfixture',aws_secret_access_key='wrongfixture-secret')
try:s.get_object(Bucket='g003-synthetic',Key='fixtures/rectangle.dxf')
except ClientError as e:print(json.dumps(e.response['ResponseMetadata']['HTTPStatusCode']==403))
else:print('false')
""") is True,"I03")
            stage="cad"
            check("synthetic_DXF_enqueued_on_actual_CAD_queue",lab.backend("from app.queue import get_queue;import json;j=get_queue('cad').enqueue('stellnext_cad_fixture.run',job_id='g003-overlay-dxf',result_ttl=3600);print(json.dumps(j.id))")=="g003-overlay-dxf","I08")
            lab.wait(lambda:bool(lab.backend(RQ_RESULT).get("result")),"actual RQ CAD DXF result",100)
            result=lab.backend(RQ_RESULT)["result"]
            check("actual_DXF_geometry_matches_golden_rectangle",result["width"]==10 and result["height"]==6 and result["units"]=="millimeters" and result["entities"]=={"LINE":4} and result["source_sha256"]==fixture["sha256"],"I08")
            objects=lab.backend(LIST_OBJECTS)
            check("actual_S3_DXF_and_SVG_derivatives_exist",len(objects)==3 and len(result["svg_sha256"])==64,"I03")
            stage="backup"
            pg=lab.c("exec","-T","postgres","pg_dump","-U","postgres","-Fc","-d","postgres")
            require(pg.startswith(b"PGDMP"),"native pg_dump")
            require(txt(lab.c("exec","-T","redis","redis-cli","SAVE"))=="OK","Redis SAVE")
            redis=lab.c("exec","-T","redis","tar","-C","/data","-czf","-","dump.rdb")
            with tarfile.open(fileobj=io.BytesIO(redis)) as ar:require(ar.getnames()==["dump.rdb"] and ar.getmembers()[0].isfile(),"RDB archive shape")
            parts={"pg":pg,"redis":redis,"objects":canon(objects)}
            key=AESGCM.generate_key(256);encrypted={}
            for k,v in parts.items():
                n=os.urandom(12);encrypted[k]=n+AESGCM(key).encrypt(n,v,k.encode())
            manifest=canon({"lock_sha256":sha(raw),"items":{k:{"plain":sha(v),"cipher":sha(encrypted[k])} for k,v in parts.items()}})
            msig=signer.sign(manifest)
            def verify_backup():
                pub.verify(msig,manifest);m=json.loads(manifest);require(m["lock_sha256"]==sha(raw),"release lock match")
                out={}
                for k,c in encrypted.items():
                    require(sha(c)==m["items"][k]["cipher"],"cipher hash");out[k]=AESGCM(key).decrypt(c[:12],c[12:],k.encode());require(sha(out[k])==m["items"][k]["plain"],"plain hash")
                return out
            check("encrypted_signed_three_component_fixture_backup",verify_backup()==parts,"I06")
            stage="loss-restore"
            lost=time.monotonic();lab.down()
            check("all_original_service_containers_and_three_volumes_removed",not txt(lab.d("ps","-aq","--filter","label=com.docker.compose.project="+lab.prefix)) and not txt(lab.d("volume","ls","-q","--filter","label=com.docker.compose.project="+lab.prefix)),"I07")
            restored=verify_backup();verify_lock(raw,sig)
            lab.start("postgres","redis","minio")
            lab.c("exec","-T","postgres","pg_restore","-U","postgres","--exit-on-error","-d","postgres",stdin=restored["pg"])
            lab.c("stop","redis")
            # Named volume from the exact project only; directly restore the synthetic RDB.
            vol=lab.prefix+"_redis"
            lab.d("run","--rm","-i","--network","none","-v",vol+":/data","--entrypoint","sh",lab.refs["redis"],"-ec","tar -xzf - -C /data; chown -R redis:redis /data",stdin=restored["redis"])
            lab.start()
            lab.wait(lambda:lab.backend("from app.core.config import settings;from app.core.storage import get_s3_client;import json;print(json.dumps(bool(get_s3_client(settings).list_buckets().get('Buckets') is not None)))"),"MinIO restored readiness",90)
            check("restored_object_snapshot_applied",lab.backend(RESTORE_OBJECTS,json.loads(restored["objects"]))["count"]==3,"I03")
            check("all_original_fixture_S3_objects_exact_after_loss",lab.backend(LIST_OBJECTS)==objects,"I03")
            check("old_fixture_session_survives_full_volume_loss",lab.http("/api/v1/me",token=token)["body"]["user"]["id"]==user,"I02")
            check("ORCHESTRA_state_survives_full_volume_loss",lab.http("/api/v1/orchestrator/decision?session_id="+sid,token=token)["body"]["session_id"]==sid,"I04")
            check("CAD_RQ_golden_result_survives_full_volume_loss",lab.backend(RQ_RESULT)["result"]==result,"I08")
            check("STELL_AI_reachable_after_recovery",lab.http("/api/v1/stell-ai/plan",{"prompt":"Recheck fixture","file_id":fid},token)["status"]==200,"I05")
            metrics["restore_rto_seconds"]=round(time.monotonic()-lost,4)
            check("all_restored_images_match_signed_lock",all(lab.inspect(k)["Image"]==lab.ids[k] for k in svc),"I06")
            metrics.update({"new_paid_resources":0,"paid_api_calls":0,"budget_usd":0,"golden_dxf_result":result,"source_archive_sha256":contexts,"fixture_source_sha256":fixture_sources})
        except BaseException as e:
            failure={"stage":stage,"class":type(e).__name__,"diagnostic":lab.redact(str(e))}
            if lab.up_attempted:
                try:failure["fixture_logs"]=lab.redact(txt(lab.c("logs","--tail","12",check=False).stdout))
                except Exception:pass
        finally:
            try:
                cleanup=lab.cleanup();check("exact_project_and_local_image_cleanup",not cleanup["errors"] and not any(cleanup["remaining"].values()),"I07")
            except BaseException as e:
                cleanup={"error":lab.redact(str(e))}
                if failure is None:failure={"stage":"cleanup","class":type(e).__name__,"diagnostic":lab.redact(str(e))}
        report={"goal":"G-003","status":"PASS" if failure is None else "FAIL","started_at":started,"finished_at":now(),"duration_seconds":round(time.monotonic()-t0,4),"run_id":os.getenv("GITHUB_RUN_ID"),"source_commit":os.getenv("GITHUB_SHA"),"source_sha256":sha(Path(__file__).read_bytes()),"test_count":len(tests),"passed":sum(x["result"]=="PASS" for x in tests),"tests":tests,"images":lab.lock,"metrics":metrics,"cleanup":cleanup,"failure":failure,"production_touched":False,"limitations":["fixture-only Compose overlay; original app/infra untouched; no live production keys or backups","local image content IDs + official registry digests in fixture-signed lock; no production registry signature or owner trust root","real STELL.AI and ORCHESTRA service calls, real MinIO security-release source-built single-node fixture, actual backend + real RQ DXF 2D parser/renderer; no 3D OCCT/FreeCAD","one public runner, two internal networks, no physical storage failure domains / separate hosts / real Google OIDC","pg_dump logical and Redis RDB plus S3 fixture objects; no PG15 WAL/PITR cadence guarantee"]}
        print("STELLNEXT_G003_OVERLAY_RESULT "+json.dumps(report,separators=(",",":"),sort_keys=True),flush=True)
        return 0 if failure is None else 1

if __name__=="__main__":sys.exit(run())
