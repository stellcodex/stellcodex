"""Independent synthetic OIDC, 3D STEP, backup trust and release rollback fixture.
No production inputs. Run in a new Linux network namespace with sanitized env.
"""
from __future__ import annotations
import base64, hashlib, json, math, os, secrets, socket, stat, subprocess, sys, tempfile, time, zipfile
from datetime import datetime, timezone
from pathlib import Path
import jwt
from cryptography.hazmat.primitives.asymmetric import rsa, ed25519
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

ISSUER="https://idp.g003.invalid"
AUD="stellnext-g003-synthetic"
FIXTURE_SUB="g003-fixture-user"
SCHEMA="g003-residual-v1"
def canon(x):return json.dumps(x,sort_keys=True,separators=(",",":")).encode()
def sha(x):return hashlib.sha256(x).hexdigest()
def now():return datetime.now(timezone.utc).isoformat(timespec="seconds")
def req(ok,why):
    if not ok:raise AssertionError(why)
def b64(x):return base64.urlsafe_b64encode(x).rstrip(b"=").decode()
def num(n):return b64(n.to_bytes((n.bit_length()+7)//8,"big"))
def pkce(s):return b64(hashlib.sha256(s.encode()).digest())
def new_signer():
    key=rsa.generate_private_key(public_exponent=65537,key_size=2048)
    n=key.public_key().public_numbers();kid=secrets.token_hex(8)
    return key,{"kty":"RSA","alg":"RS256","use":"sig","kid":kid,"n":num(n.n),"e":num(n.e)}
def verify(token,jwks,nonce):
    hdr=jwt.get_unverified_header(token)
    req(hdr.get("alg")=="RS256" and isinstance(hdr.get("kid"),str),"approved token algorithm")
    keys=[k for k in jwks["keys"] if k["kid"]==hdr["kid"] and k["alg"]=="RS256" and k["use"]=="sig"]
    req(len(keys)==1,"unknown or ambiguous kid")
    claims=jwt.decode(token,jwt.PyJWK.from_dict(keys[0]).key,algorithms=["RS256"],issuer=ISSUER,audience=AUD,
        options={"require":["exp","iat","nbf","iss","aud","sub","nonce","jti"]},leeway=0)
    req(secrets.compare_digest(claims["nonce"],nonce) and claims["sub"]==FIXTURE_SUB,"nonce or subject")
    return claims
def idp():
    key,jwk=new_signer();codes={}
    for line in sys.stdin:
        try:
            q=json.loads(line);op=q["op"]
            if op=="jwks":r={"keys":[jwk]}
            elif op=="rotate":key,jwk=new_signer();r={"keys":[jwk]}
            elif op=="authorize":
                req(q["client_id"]==AUD and q["redirect_uri"]=="https://main.g003.invalid/callback" and q["method"]=="S256","client redirect")
                code=secrets.token_urlsafe(32);codes[code]={"challenge":q["challenge"],"nonce":q["nonce"],"expires":time.monotonic()+60}
                r={"code":code,"state":q["state"]}
            elif op=="exchange":
                data=codes.pop(q["code"],None)
                req(data is not None and data["expires"]>=time.monotonic() and q["client_id"]==AUD and q["redirect_uri"]=="https://main.g003.invalid/callback","expired, reused or foreign code")
                req(secrets.compare_digest(data["challenge"],pkce(q["verifier"])),"PKCE")
                tick=int(time.time());claims={"iss":ISSUER,"aud":AUD,"sub":FIXTURE_SUB,"nonce":data["nonce"],"iat":tick,"nbf":tick,"exp":tick+120,"jti":secrets.token_hex(12)}
                r={"id_token":jwt.encode(claims,key,algorithm="RS256",headers={"kid":jwk["kid"]})}
            elif op=="negative":
                tick=int(time.time());claims={"iss":ISSUER,"aud":AUD,"sub":FIXTURE_SUB,"nonce":q["nonce"],"iat":tick-10,"nbf":tick-10,"exp":tick+120,"jti":secrets.token_hex(12)}
                cases={"issuer":{"iss":"https://foreign.g003.invalid"},"audience":{"aud":"foreign-client"},"nonce":{"nonce":"foreign-nonce"},"expired":{"exp":tick-1},"subject":{"sub":"foreign-user"}}
                claims.update(cases[q["case"]]);r={"id_token":jwt.encode(claims,key,algorithm="RS256",headers={"kid":jwk["kid"]})}
            else:raise ValueError("invalid operation")
            print(json.dumps({"ok":True,"response":r}),flush=True)
        except Exception as e:print(json.dumps({"ok":False,"class":type(e).__name__}),flush=True)
def cad_worker():
    import cadquery as cq
    q=json.load(sys.stdin);claims=verify(q["token"],q["jwks"],q["nonce"])
    # This fixture never accepts an arbitrary external path: STEP bytes via stdin.
    with tempfile.TemporaryDirectory(prefix="g003-cad-worker-") as tmp:
        p=Path(tmp)/"fixture.step";p.write_bytes(base64.b64decode(q["step"],validate=True))
        model=cq.importers.importStep(str(p));solid=model.val();box=solid.BoundingBox()
        print(json.dumps({"subject":claims["sub"],"solid_count":len(model.solids().vals()),"valid":solid.isValid(),
          "bounds_mm":[box.xlen,box.ylen,box.zlen],"volume_mm3":solid.Volume(),"step_sha256":sha(p.read_bytes()),"pid":os.getpid()}),flush=True)
def main_worker():
    q=json.load(sys.stdin);c=verify(q["token"],q["jwks"],q["nonce"]);registry=q["registry"]
    req(registry.get(c["sub"])=="tenant-fixture","approved tenant mapping")
    print(json.dumps({"subject":c["sub"],"tenant":registry[c["sub"]],"pid":os.getpid()}),flush=True)
def child_mode():
    req(os.environ.get("G003_TEST_MODE")=="synthetic-free-local" and os.environ.get("G003_PARENT_NETNS") and os.readlink("/proc/self/ns/net")!=os.environ["G003_PARENT_NETNS"],"explicit isolated local fixture")
    req(not any(k.startswith(("AWS_","GOOGLE_","GITHUB_TOKEN","JWT_")) for k in os.environ),"no production credentials")

def run():
    child_mode()
    import cadquery as cq, OCP, cryptography
    tests=[];metrics={};start=now();t0=time.monotonic();failure=None;stage="isolation"
    def check(n,ok,c):
        tests.append({"test":n,"criterion":c,"result":"PASS" if ok else "FAIL"});req(ok,n)
    def deny(n,fn,c):
        try:fn()
        except Exception:check(n,True,c)
        else:check(n,False,c)
    proc=None
    def spawn(role,payload):
        p=subprocess.run([sys.executable,"-B",str(Path(__file__).resolve()),role],input=canon(payload),capture_output=True,timeout=45)
        req(p.returncode==0,role+" fixture failed");return json.loads(p.stdout)
    def rpc(q):
        req(proc is not None and proc.poll() is None,"fixture IdP alive")
        proc.stdin.write(json.dumps(q)+"\n");proc.stdin.flush();v=json.loads(proc.stdout.readline())
        req(v["ok"],"IdP rejected fixture request")
        return v["response"]
    def authorize(verifier):
        state=secrets.token_urlsafe(24);nonce=secrets.token_urlsafe(24)
        return state,nonce,rpc({"op":"authorize","client_id":AUD,"redirect_uri":"https://main.g003.invalid/callback","method":"S256","challenge":pkce(verifier),"nonce":nonce,"state":state})
    def exchange(code,verifier):
        return rpc({"op":"exchange","client_id":AUD,"redirect_uri":"https://main.g003.invalid/callback","code":code,"verifier":verifier})["id_token"]
    def login():
        v=secrets.token_urlsafe(48);state,nonce,a=authorize(v);req(secrets.compare_digest(state,a["state"]),"state")
        return exchange(a["code"],v),nonce
    try:
        check("different_linux_network_namespace",os.readlink("/proc/self/ns/net")!=os.environ["G003_PARENT_NETNS"],"C02")
        # No external networking: route table in new namespace must contain no data rows.
        routes=Path("/proc/net/route").read_text().splitlines()
        check("new_namespace_has_no_ipv4_routes",not any(len(l.split())>=11 and l.split()[0]!="Iface" for l in routes),"C02")
        check("credential_environment_allowlist",not any(k.startswith(("AWS_","GOOGLE_","GITHUB_TOKEN","JWT_")) for k in os.environ),"C02")
        stage="identity"
        proc=subprocess.Popen([sys.executable,"-B",str(Path(__file__).resolve()),"idp"],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,bufsize=1)
        jwks=rpc({"op":"jwks"})
        check("separate_idp_process_and_public_jwks",proc.pid!=os.getpid() and set(jwks["keys"][0])=={"kty","alg","use","kid","n","e"},"C01")
        v=secrets.token_urlsafe(48);state,nonce,a=authorize(v)
        check("authorization_response_state_matches",secrets.compare_digest(a["state"],state),"C02")
        deny("different_state_rejected",lambda:req(secrets.compare_digest(a["state"],"incorrect"),"state"),"C02")
        deny("invalid_pkce_rejected",lambda:exchange(a["code"],"wrong"),"C02")
        deny("failed_code_cannot_replay",lambda:exchange(a["code"],v),"C02")
        v=secrets.token_urlsafe(48);state,nonce,a=authorize(v);token=exchange(a["code"],v)
        check("signed_oidc_token_verifies",verify(token,jwks,nonce)["sub"]==FIXTURE_SUB,"C01")
        deny("authorization_code_replay_rejected",lambda:exchange(a["code"],v),"C02")
        for case in ("issuer","audience","nonce","expired","subject"):
            bad=rpc({"op":"negative","nonce":nonce,"case":case})["id_token"]
            deny("wrong_"+case+"_rejected",lambda bad=bad:verify(bad,jwks,nonce),"C02")
        h,p,s=token.split(".");sig=base64.urlsafe_b64decode(s+"="*((-len(s))%4));bad=h+"."+p+"."+b64(bytes([sig[0]^1])+sig[1:])
        deny("oidc_signature_tamper_rejected",lambda:verify(bad,jwks,nonce),"C02")
        registry={FIXTURE_SUB:"tenant-fixture"};payload={"token":token,"nonce":nonce,"jwks":jwks,"registry":registry}
        r=spawn("main",payload)
        check("independent_main_role_authenticates_subject",r["subject"]==FIXTURE_SUB and r["tenant"]=="tenant-fixture" and r["pid"]!=os.getpid(),"C01")
        deny("unmapped_tenant_rejected",lambda:spawn("main",{**payload,"registry":{}}),"C02")
        stage="3d-trust-backup"
        with tempfile.TemporaryDirectory(prefix="g003-residual-fixture-") as tmp:
            root=Path(tmp);source=root/"source";source.mkdir();offline=root/"offline";offline.mkdir(mode=0o700)
            step=source/"part.step"
            shape=cq.Workplane("XY").box(10,6,4).cut(cq.Workplane("XY").cylinder(4,1))
            cq.exporters.export(shape,str(step));rawstep=step.read_bytes();vol=240-4*math.pi
            cadq={**payload,"step":base64.b64encode(rawstep).decode()}
            pre=spawn("cad",cadq)
            def golden(x):return x["valid"] and x["solid_count"]==1 and all(abs(v-w)<1e-6 for v,w in zip(x["bounds_mm"],[10,6,4])) and abs(x["volume_mm3"]-vol)<1e-6 and x["step_sha256"]==sha(rawstep)
            check("real_occt_step_roundtrip_dimensions_and_volume",golden(pre),"C01")
            check("separate_cad_role_same_oidc_subject",pre["subject"]==r["subject"] and pre["pid"]!=r["pid"],"C01")
            # A fixture root certifies a fixture release signer, never a real owner key.
            trust=ed25519.Ed25519PrivateKey.generate();release=ed25519.Ed25519PrivateKey.generate();pub=trust.public_key()
            release_pub=release.public_key().public_bytes(Encoding.Raw,PublicFormat.Raw)
            cert=canon({"schema":SCHEMA,"generation":2,"release_pub":b64(release_pub),"source_sha256":sha(Path(__file__).read_bytes()),"cadquery":cq.__version__,"occt":OCP.__version__})
            csig=trust.sign(cert);key=AESGCM.generate_key(256);kp=offline/"key";kp.write_bytes(key);kp.chmod(0o600)
            parts={"part.step":rawstep,"registry.json":canon(registry)};source_tick=time.monotonic()
            cipher={};manifest={"schema":SCHEMA,"generation":2,"certificate_sha256":sha(cert),"artifacts":{}}
            for n,v in parts.items():
                iv=os.urandom(12);ct=iv+AESGCM(key).encrypt(iv,v,canon([SCHEMA,2,n]));cipher[n+".enc"]=ct
                manifest["artifacts"][n]={"plain":sha(v),"cipher":sha(ct)}
            m=canon(manifest);data={"cert":cert,"cert.sig":csig,"manifest":m,"manifest.sig":release.sign(m),**cipher}
            a_dir=root/"drive-fixture";a_dir.mkdir(mode=0o700)
            for n,v in data.items():(a_dir/n).write_bytes(v)
            b_zip=root/"object-fixture.zip"
            with zipfile.ZipFile(b_zip,"w",compression=zipfile.ZIP_STORED) as z:
                for n,v in data.items():z.writestr(n,v)
            def read(adapter):
                if adapter=="dir":
                    req(a_dir.is_dir() and not a_dir.is_symlink() and {p.name for p in a_dir.iterdir()}==set(data),"directory allowlist")
                    req(all(p.is_file() and not p.is_symlink() for p in a_dir.iterdir()),"no symlinks")
                    return {p.name:p.read_bytes() for p in a_dir.iterdir()}
                with zipfile.ZipFile(b_zip) as z:
                    req(len(z.namelist())==len(data) and set(z.namelist())==set(data),"zip allowlist")
                    return {n:z.read(n) for n in data}
            def restore(d,keypath,rootpub=pub,min_gen=2):
                req(keypath.is_file() and not keypath.is_symlink() and stat.S_IMODE(keypath.stat().st_mode)==0o600,"offline key mode")
                rootpub.verify(d["cert.sig"],d["cert"]);c=json.loads(d["cert"])
                req(c["schema"]==SCHEMA and c["generation"]>=min_gen and c["source_sha256"]==sha(Path(__file__).read_bytes()),"release trust/version")
                pk=ed25519.Ed25519PublicKey.from_public_bytes(base64.urlsafe_b64decode(c["release_pub"]+"="*((-len(c["release_pub"]))%4)))
                pk.verify(d["manifest.sig"],d["manifest"]);mf=json.loads(d["manifest"])
                req(mf["schema"]==SCHEMA and mf["generation"]==c["generation"] and mf["certificate_sha256"]==sha(d["cert"]) and set(mf["artifacts"])==set(parts),"manifest contract")
                k=keypath.read_bytes();out={}
                for n in parts:
                    ct=d[n+".enc"];item=mf["artifacts"][n];req(sha(ct)==item["cipher"],"cipher hash")
                    v=AESGCM(k).decrypt(ct[:12],ct[12:],canon([SCHEMA,c["generation"],n]));req(sha(v)==item["plain"],"plain hash");out[n]=v
                return out
            check("two_distinct_fixture_storage_adapters_verify",restore(read("dir"),kp)==restore(read("zip"),kp)==parts,"C02")
            check("signed_root_release_manifest_chain_verifies",pub.public_bytes(Encoding.Raw,PublicFormat.Raw)!=release_pub and restore(data,kp)==parts,"C03")
            deny("untrusted_root_rejected",lambda:restore(data,kp,ed25519.Ed25519PrivateKey.generate().public_key()),"C03")
            deny("older_generation_rejected",lambda:restore(data,kp,min_gen=3),"C03")
            deny("missing_offline_key_rejected",lambda:restore(data,offline/"missing"),"C02")
            kp.chmod(0o644);deny("insecure_offline_key_mode_rejected",lambda:restore(data,kp),"C02");kp.chmod(0o600)
            bad={**data,"manifest":m+b" "};deny("manifest_tamper_rejected",lambda:restore(bad,kp),"C03")
            ct=data["part.step.enc"];bad={**data,"part.step.enc":ct[:-1]+bytes([ct[-1]^1])}
            deny("encrypted_payload_tamper_rejected",lambda:restore(bad,kp),"C02")
            (a_dir/"part.step.enc").write_bytes(bad["part.step.enc"]);deny("damaged_directory_copy_rejected",lambda:restore(read("dir"),kp),"C02")
            import shutil
            shutil.rmtree(a_dir);shutil.rmtree(source);lost=time.monotonic()
            check("source_and_first_copy_removed",not source.exists() and not a_dir.exists(),"C01")
            deny("lost_copy_cannot_restore",lambda:restore(read("dir"),kp),"C02")
            parked=b_zip.with_suffix(".parked");b_zip.rename(parked)
            try:deny("both_storage_copies_missing_fail_closed",lambda:restore(read("zip"),kp),"C02")
            finally:parked.rename(b_zip)
            recovered=restore(read("zip"),kp)
            check("second_adapter_recovers_exact_step_and_tenant",recovered==parts,"C02")
            # Authentication service is external to destroyed fixture roles. New key + fresh login.
            rotated=rpc({"op":"rotate"});deny("old_signing_key_rejected_after_rotation",lambda:verify(token,rotated,nonce),"C02")
            t2,n2=login();new_payload={"token":t2,"nonce":n2,"jwks":rotated,"registry":json.loads(recovered["registry.json"])}
            newmain=spawn("main",new_payload);newcad=spawn("cad",{**new_payload,"step":base64.b64encode(recovered["part.step"]).decode()})
            check("recovered_main_same_subject_and_tenant_after_reauth",newmain["subject"]==r["subject"] and newmain["tenant"]==r["tenant"],"C01")
            check("recovered_cad_exact_step_and_golden_solid",golden(newcad) and newcad["subject"]==newmain["subject"],"C01")
            metrics["fixture_main_cad_rto_seconds"]=round(time.monotonic()-lost,4);metrics["fixture_file_rpo_seconds"]=round(lost-source_tick,4)
            check("fixture_rto_and_rpo_limits",metrics["fixture_main_cad_rto_seconds"]<=14400 and metrics["fixture_file_rpo_seconds"]<=3600,"C01")
            # Local staged pointer. Bad preflight must never publish. Rollback creates new monotonic generation.
            cur=root/"CURRENT.json";cur.write_bytes(canon({"release":"baseline","generation":1}))
            def publish(name,generation,verified):
                current=json.loads(cur.read_bytes());req(verified and generation==current["generation"]+1,"verified monotonic activation")
                tmpfile=root/"CURRENT.next";tmpfile.write_bytes(canon({"release":name,"generation":generation}));os.replace(tmpfile,cur)
            deny("unverified_release_preflight_retains_pointer",lambda:publish("broken",2,False),"C03")
            check("baseline_pointer_unchanged",json.loads(cur.read_bytes())=={"release":"baseline","generation":1},"C03")
            publish("candidate",2,True);check("atomic_verified_pointer_activation",json.loads(cur.read_bytes())=={"release":"candidate","generation":2},"C03")
            deny("stale_release_generation_denied",lambda:publish("baseline",2,True),"C03")
            publish("baseline",3,True);check("rollback_advances_not_reuses_generation",json.loads(cur.read_bytes())=={"release":"baseline","generation":3},"C03")
            metrics["golden_step"]={k:newcad[k] for k in ("solid_count","valid","bounds_mm","volume_mm3","step_sha256")}
        check("ephemeral_fixture_root_and_offline_key_removed",not root.exists(),"C02")
        stage="budget"
        def validate_plan(plan):req(plan=={"new_paid_resources":0,"paid_api_calls":0,"budget_usd":0},"zero cost allowlist")
        cost={"new_paid_resources":0,"paid_api_calls":0,"budget_usd":0};validate_plan(cost)
        deny("nonzero_cost_plan_rejected",lambda:validate_plan({**cost,"budget_usd":1}),"C03")
        metrics.update(cost)
    except BaseException as e:failure={"stage":stage,"class":type(e).__name__,"diagnostic":str(e)[:300]}
    finally:
        if proc is not None:
            proc.stdin.close()
            try:proc.wait(timeout=5)
            except subprocess.TimeoutExpired:proc.kill();proc.wait()
        try:check("fixture_idp_process_stopped",proc is None or proc.poll() is not None,"C02")
        except Exception as e:
            if failure is None:failure={"stage":"cleanup","class":type(e).__name__}
    report={"goal":"G-003","status":"PASS" if failure is None else "FAIL","started_at":start,"finished_at":now(),"duration_seconds":round(time.monotonic()-t0,4),"source_sha256":sha(Path(__file__).read_bytes()),"versions":{"python":sys.version.split()[0],"cadquery":cq.__version__,"occt":OCP.__version__,"jwt":jwt.__version__,"cryptography":cryptography.__version__},"environment":"isolated-local-linux-namespace","tests":tests,"test_count":len(tests),"passed":sum(t["result"]=="PASS" for t in tests),"metrics":metrics,"failure":failure,"production_touched":False,"limitations":["independent synthetic OIDC code/PKCE and RSA/JWKS over subprocess stdio, not actual Google OAuth or production application SSO","real OCCT STEP roundtrip, isolated role fixture, not existing production CAD pipeline or V10 frontend","two local storage adapters on one physical host, not independent Drive/S3 cloud failure domains","fixture root and local release pointer only; not owner production keys or cross-host rollout"]}
    print("STELLNEXT_G003_LOCAL_RESIDUAL_RESULT "+json.dumps(report,sort_keys=True,separators=(",",":")),flush=True)
    return 0 if failure is None else 1
if __name__=="__main__":
    child_mode()
    if len(sys.argv)==1:sys.exit(run())
    if sys.argv[1]=="idp":idp()
    elif sys.argv[1]=="main":main_worker()
    elif sys.argv[1]=="cad":cad_worker()
    else:sys.exit(2)
