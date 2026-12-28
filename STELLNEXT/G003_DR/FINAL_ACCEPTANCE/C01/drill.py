"""G003 C01, disposable runner only. Prior overlay's scoped resource helper is reused; no prior checks counted."""
from __future__ import annotations
import hashlib, json, os, sys, tempfile, time, secrets, base64, struct, math
from pathlib import Path
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT.parents[1]/'OVERLAY'))
import overlay_drill as ov
ov.ROOT=ROOT
APP='e04f6a7673eea1ff986ca9ea550e55bf08380a33'
BRANCH='refs/heads/docs/stellnext-g003-c01-probe'
SOURCES={'app':('app-source',APP),'infra':('infra-source','2fb19fe9790de95010353ed2fb7beb00c6f3f6cc'),'stellai':('ai-source','4744774d48babc38005fc1e7cd64a7475e4e8e74'),'orchestra':('orchestra-source','5c2cdcf505dc2d095df3ce6f2ada60c99d0b0abb'),'minio':('minio-source','9e49d5e7a648f00e26f2246f4dc28e6b07f8c84a')}
sha=ov.sha;canon=ov.canon;txt=ov.txt;require=ov.require
REQ="""import sys,json,requests,base64
v=json.load(sys.stdin);h={'Authorization':'Bearer '+v['token']} if v.get('token') else {};kw={}
if v.get('file'):kw['files']={'upload':(v['file'][0],base64.b64decode(v['file'][1]),v['file'][2])}
elif v.get('body') is not None:kw['json']=v['body']
r=requests.request(v['method'],'http://127.0.0.1:8000'+v['path'],headers=h,allow_redirects=False,timeout=45,**kw)
try:b=r.json()
except ValueError:b=base64.b64encode(r.content).decode()
print(json.dumps({'status':r.status_code,'body':b}))"""
OAUTH="""import json,io,requests,os
from urllib.parse import urlparse,parse_qs
from unittest.mock import patch
from app.services import google_oauth as g
from app.core.config import settings
from app.api.v1.routes import auth
from app.db.session import SessionLocal
from starlette.requests import Request
from app.security.jwt import decode_token
from http.cookies import SimpleCookie
base='http://127.0.0.1:8000'; s=requests.Session(); start=s.get(base+'/api/v1/auth/google/start?next=/dashboard',allow_redirects=False); oauth_state=parse_qs(urlparse(start.headers['Location']).query)['state'][0]
checks={'actual_oauth_start_redirect_and_state_cookie':start.status_code==302 and urlparse(start.headers['Location']).hostname=='accounts.google.com' and s.cookies.get(settings.auth_google_state_cookie_name)==oauth_state and 'HttpOnly' in start.headers['Set-Cookie']}
wrong=s.get(base+'/api/v1/auth/google/callback?code=fixture&state=wrong',allow_redirects=False);checks['actual_oauth_state_mismatch_rejected']=wrong.status_code==302 and 'google-state' in wrong.headers['Location']
# Execute unchanged route function and real Google service with only urlopen transport substituted.
seen=[]
def fixture(req,timeout):
 seen.append(req.full_url)
 if req.full_url==g.GOOGLE_TOKEN_URL:
  assert b'code=fixture-code' in req.data; return io.BytesIO(b'{"access_token":"fixture-access"}')
 if req.full_url==g.GOOGLE_USERINFO_URL:
  assert req.headers.get('Authorization')=='Bearer fixture-access';return io.BytesIO(b'{"sub":"synthetic-google-sub","email":"g003-google@example.com","name":"Fixture Google","email_verified":true}')
 raise AssertionError('unexpected network request')
from app.security.jwt import create_oauth_state_token
state=create_oauth_state_token('/dashboard');request=Request({'type':'http','scheme':'http','server':('frontend',3010),'path':'/api/v1/auth/google/callback','headers':[(b'host',b'frontend:3010'),(b'cookie',(settings.auth_google_state_cookie_name+'='+state).encode())],'query_string':b''})
with SessionLocal() as db,patch.object(g,'urlopen',side_effect=fixture):
 response=auth.google_callback(request,code='fixture-code',state=state,db=db)
c=SimpleCookie();[c.load(v.decode()) for k,v in response.raw_headers if k==b'set-cookie'];session=c[settings.auth_session_cookie_name].value if settings.auth_session_cookie_name in c else ''
checks['actual_oauth_callback_with_fixture_transport']=response.status_code==302 and response.headers['location']=='/dashboard' and len(seen)==2 and bool(session) and decode_token(session)['typ']=='user'
if session:
 me=requests.get(base+'/api/v1/auth/me',headers={'Authorization':'Bearer '+session},timeout=10);checks['synthetic_oauth_session_real_backend']=me.ok and me.json().get('authenticated') is True
print(json.dumps(checks))"""
SEED="""import json
from app.core.config import settings
from app.core.storage import get_s3_client
from app.db.session import SessionLocal
from app.models.rule_config import RuleConfig
from app.core.hybrid_v1_config import hybrid_v1_config_dict
s=get_s3_client(settings)
try:s.head_bucket(Bucket=settings.s3_bucket)
except Exception:s.create_bucket(Bucket=settings.s3_bucket)
with SessionLocal() as db:
 if not db.query(RuleConfig).filter_by(key='hybrid_v1').first():db.add(RuleConfig(key='hybrid_v1',value_json={**hybrid_v1_config_dict(),'version':'g003-c01'},enabled=True));db.commit()
print('true')"""
DXF="""import json,ezdxf,io,base64
x=ezdxf.new('R2010');x.header['$INSUNITS']=4
for i,j in [((0,0),(10,0)),((10,0),(10,6)),((10,6),(0,6)),((0,6),(0,0))]:x.modelspace().add_line(i,j)
s=io.StringIO();x.write(s);print(json.dumps(base64.b64encode(s.getvalue().encode()).decode()))"""
OBJECTS="""import json,base64
from app.core.config import settings
from app.core.storage import get_s3_client
s=get_s3_client(settings);b=settings.s3_bucket;items=s.list_objects_v2(Bucket=b).get('Contents',[])
print(json.dumps({x['Key']:base64.b64encode(s.get_object(Bucket=b,Key=x['Key'])['Body'].read()).decode() for x in items}))"""
RESTORE="""import json,base64,sys
from app.core.config import settings
from app.core.storage import get_s3_client
s=get_s3_client(settings);b=settings.s3_bucket
try:s.head_bucket(Bucket=b)
except Exception:s.create_bucket(Bucket=b)
o=json.load(sys.stdin)
for k,v in o.items():s.put_object(Bucket=b,Key=k,Body=base64.b64decode(v))
print(json.dumps(len(o)))"""

def run():
 require(os.getenv('GITHUB_ACTIONS')=='true' and os.getenv('GITHUB_REPOSITORY')=='stellcodex/stellcodex' and os.getenv('GITHUB_REF')==BRANCH and os.getenv('G003_TEST_MODE')=='synthetic-free','authorized runner only')
 tests=[];metrics={};errors=[];stage='preflight';start=ov.now();t0=time.monotonic();cleanup={};failure=None
 with tempfile.TemporaryDirectory(prefix='g003-c01-') as tmp:
  lab=ov.Lab(Path(tmp));lab.prefix='g003c01'+secrets.token_hex(5);lab.label='stellnext.g003.c01='+lab.prefix
  def check(n,ok,critical=True):
   tests.append({'test':n,'result':'PASS' if ok else 'FAIL'});print('C01_CHECK '+n+' '+('PASS' if ok else 'FAIL'),flush=True)
   if critical:require(ok,n)
  def request(path,token=None,body=None,file=None,method=None):return lab.backend(REQ,{'path':path,'method':method or ('POST' if body is not None or file else 'GET'),'token':token,'body':body,'file':file})
  def phase(name):
   nonlocal stage
   stage=name;print('C01_PHASE '+name,flush=True)
  def browser(email,pw,fid=None):
   out=json.loads(lab.c('run','--rm','-T','--no-deps','browser',stdin=canon({'email':email,'password':pw,'file_id':fid}),timeout=150));metrics.setdefault('browser',[]).append(out)
   for t in out['tests']:check(t['test']+'_'+str(len(metrics['browser'])),t['result']=='PASS',False)
  def wait_status(fid,token):
   for _ in range(120):
    r=request('/api/v1/files/'+fid+'/status',token)
    if r['status']==200 and r['body'].get('state') in ('succeeded','failed'):return r['body']
    time.sleep(.8)
   return {'state':'timeout'}
  def upload(name,b,mime,token):
   r=request('/api/v1/files/upload',token,file=[name,base64.b64encode(b).decode(),mime]);require(r['status']==200,'actual upload status '+str(r['status']));return r['body']['file_id']
  def sha_source():return sha(lab.call('git','-C',str(Path.cwd()/'app-source'),'ls-tree','-r','HEAD','frontend','backend'))
  try:
   repos={k:Path.cwd()/v[0] for k,v in SOURCES.items()};check('five_exact_source_commits',all(txt(lab.call('git','-C',str(repos[k]),'rev-parse','HEAD'))==v[1] for k,v in SOURCES.items()));before=sha_source();metrics['source_tree_before']=before
   check('source_checkouts_clean',all(not txt(lab.call('git','-C',str(p),'status','--porcelain','--untracked-files=no')) for p in repos.values()))
   phase('build');ctx=lab.tmp/'app';ctx.mkdir();metrics['app_archive_sha256']=ov.archive(lab,repos['app'],APP,['backend/Dockerfile','backend/requirements.txt','backend/app','backend/tools/occt-convert','frontend','infrastructure','security'],ctx)
   lab.build('backend',ctx/'backend',ctx/'backend'/'Dockerfile');print('C01_BUILT backend',flush=True)
   for n in ('stellai','orchestra'):
    dest=lab.tmp/n;dest.mkdir();ov.archive(lab,repos[n],SOURCES[n][1],['Dockerfile','requirements.txt','runtime_app'],dest);lab.build(n,dest,dest/'Dockerfile');print('C01_BUILT '+n,flush=True)
   dest=lab.tmp/'minio';dest.mkdir();ov.archive(lab,repos['minio'],SOURCES['minio'][1],[],dest);(dest/'Dockerfile.minio').write_bytes((ROOT/'Dockerfile.minio').read_bytes());lab.build('minio',dest,dest/'Dockerfile.minio');print('C01_BUILT minio',flush=True)
   # Frontend context contains only exact source + separate build descriptor, never production env files.
   for x in ('Dockerfile.frontend','Dockerfile.cad','golden.cpp'):(ctx/x).write_bytes((ROOT/x).read_bytes())
   for f in ctx.rglob('.env*'):
    if f.is_file():f.unlink()
   lab.build('frontend',ctx,ctx/'Dockerfile.frontend');print('C01_BUILT frontend',flush=True)
   lab.build('cad',ctx,ctx/'Dockerfile.cad');print('C01_BUILT cad',flush=True)
   dest=lab.tmp/'browser';dest.mkdir()
   for n in ('Dockerfile.browser','browser.py'):(dest/n).write_bytes((ROOT/n).read_bytes())
   lab.build('browser',dest,dest/'Dockerfile.browser');print('C01_BUILT browser',flush=True)
   for k,r in {'postgres':'postgres@sha256:d779f60c7ab018259d986f11f14f5ab741e76f94d2d8781019d1b946bb4bd4f7','redis':'redis@sha256:19f8c410eb398a34e767a57c9fd37cb9fb6e8c7b34439db8e8b856d861c10669'}.items():lab.pull(k,r)
   mapping={'PG_IMAGE':'postgres','REDIS_IMAGE':'redis','MINIO_IMAGE':'minio','BACKEND_IMAGE':'backend','AI_IMAGE':'stellai','ORCHESTRA_IMAGE':'orchestra','CAD_IMAGE':'cad','FRONTEND_IMAGE':'frontend','BROWSER_IMAGE':'browser'};lab.env.update({k:lab.refs[v] for k,v in mapping.items()});lab.write_env()
   cfg=json.loads(lab.c('--profile','probe','config','--format','json'));sv=cfg['services'];check('no_ports_binds_privileged_or_external_networks',all(not v.get('ports') and not v.get('privileged') and not v.get('container_name') and all(x.get('type')=='volume' for x in v.get('volumes',[])) for v in sv.values()) and all(v.get('internal') and not v.get('external') for v in cfg['networks'].values()))
   check('only_verified_local_image_ids',all(lab.image(v['image'])['Id']==lab.ids[k] for k,v in sv.items()))
   phase('startup');lab.start();check('actual_runtime_health',request('/health')['status']==200);check('actual_internal_networks',all(json.loads(lab.d('network','inspect',lab.prefix+'_'+n))[0]['Internal'] for n in ('data','control','worker_control')))
   check('all_running_images_exact',all(lab.inspect(k)['Image']==lab.ids[k] for k in sv if k!='browser'))
   lab.wait(lambda:lab.backend(SEED), 'fixture bucket and rules',60)
   email='g003-c01-owner@example.com';pw=secrets.token_hex(20);lab.redactions.append(pw)
   reg=request('/api/v1/auth/register',body={'email':email,'password':pw});check('actual_register',reg['status']==201);token=reg['body']['access_token'];lab.redactions.append(token);uid=reg['body']['user_id']
   other=request('/api/v1/auth/register',body={'email':'g003-c01-other@example.com','password':pw});require(other['status']==201,'other fixture user');other_token=other['body']['access_token'];lab.redactions.append(other_token)
   phase('ui-and-oauth');browser(email,pw)
   for n,ok in lab.backend(OAUTH).items():check(n,ok,False)
   phase('actual-cad');lab.c('stop','cad')
   x=lab.c('run','--rm','-T','--no-deps','--entrypoint','sh','cad','-ec','g003-golden create /tmp/golden.step >&2; g003-golden read /tmp/golden.step >&2; cat /tmp/golden.step');step=x
   require(step.startswith(b'ISO-10303-21'),'valid STEP file')
   volume=txt(lab.c('run','--rm','-T','--no-deps','--entrypoint','sh','cad','-ec','g003-golden create /tmp/golden.step >/dev/null; g003-golden read /tmp/golden.step | grep G003_VOLUME'))
   v=float(volume.split()[-1]);metrics['golden_step_volume_mm3']=v;check('golden_brep_volume',abs(v-(240-4*math.pi))<=1e-6)
   dxf=base64.b64decode(lab.backend(DXF));files=[('golden.step',step,'model/step'),('golden.dxf',dxf,'application/dxf')];ids=[]
   tick=time.monotonic()
   for n,b,m in files:ids.append(upload(n,b,m,token))
   check('worker_loss_jobs_queued',all(request('/api/v1/files/'+i+'/status',token)['body'].get('state')=='queued' for i in ids));check('backend_healthy_during_cad_loss',request('/health')['status']==200);check('other_tenant_cannot_read_step',request('/api/v1/files/'+ids[0],other_token)['status']==403)
   lab.start('cad');statuses=[wait_status(i,token) for i in ids];metrics['cad_statuses']=statuses;check('actual_worker_step_succeeded',statuses[0].get('state')=='succeeded',False);check('actual_worker_dxf_succeeded',statuses[1].get('state')=='succeeded',False);metrics['cad_restart_to_results_seconds']=round(time.monotonic()-tick,3)
   for i,(_,raw,_) in zip(ids,files):
    r=request('/api/v1/files/'+i+'/content',token);check('actual_download_exact_'+i[:8],r['status']==200 and isinstance(r['body'],str) and sha(base64.b64decode(r['body']))==sha(raw),False)
   r=request('/api/v1/files/'+ids[0]+'/gltf',token);glb=(base64.b64decode(r['body']) if isinstance(r['body'],str) else b'');check('actual_step_glb_not_source_fallback',r['status']==200 and glb[:4]==b'glTF' and len(glb)>100,False)
   if glb[:4]==b'glTF':
    n=struct.unpack_from('<I',glb,12)[0];g=json.loads(glb[20:20+n]);metrics['glb_mesh_count']=len(g.get('meshes',[]));check('glb_contains_mesh',bool(g.get('meshes')),False)
   r=request('/api/v1/files/'+ids[1]+'/dxf/manifest',token);metrics['dxf_manifest_status']=r['status'];check('actual_dxf_manifest',r['status']==200 and isinstance(r['body'],dict),False)
   if r['status']==200:
    box=r['body'].get('bbox',{});check('actual_dxf_golden_bounds',abs(box.get('max_x',0)-box.get('min_x',0)-10)<1e-6 and abs(box.get('max_y',0)-box.get('min_y',0)-6)<1e-6,False)
   browser(email,pw,ids[0]);objects=lab.backend(OBJECTS);check('actual_s3_source_and_derivatives',len(objects)>=3,False)
   phase('main-role-restart');tick=time.monotonic();lab.c('stop','frontend','backend');lab.c('rm','-f','frontend','backend');lab.start();check('actual_session_after_main_role_restart',request('/api/v1/me',token)['body']['user']['id']==uid);metrics['main_role_restart_seconds']=round(time.monotonic()-tick,3)
   phase('combined-volume-loss');lab.c('stop','cad');pg=lab.c('exec','-T','postgres','pg_dump','-U','postgres','-Fc','-d','postgres');require(pg.startswith(b'PGDMP'),'pg dump');require(txt(lab.c('exec','-T','redis','redis-cli','SAVE'))=='OK','redis save');rdb=lab.c('exec','-T','redis','tar','-C','/data','-czf','-','dump.rdb')
   payload={'pg':pg,'redis':rdb,'objects':canon(objects)};key=AESGCM.generate_key(256);signer=Ed25519PrivateKey.generate();enc={}
   for n,b in payload.items():nonce=os.urandom(12);enc[n]=nonce+AESGCM(key).encrypt(nonce,b,n.encode())
   manifest=canon({'app':APP,'images':lab.lock,'cipher':{n:sha(b) for n,b in enc.items()},'plain':{n:sha(b) for n,b in payload.items()}});sig=signer.sign(manifest);signer.public_key().verify(sig,manifest);check('synthetic_encrypted_backup_manifest',all(sha(enc[n])==json.loads(manifest)['cipher'][n] for n in enc))
   tick=time.monotonic();lab.down();check('combined_test_containers_volumes_removed',not txt(lab.d('ps','-aq','--filter','label=com.docker.compose.project='+lab.prefix)) and not txt(lab.d('volume','ls','-q','--filter','label=com.docker.compose.project='+lab.prefix)))
   recovered={n:AESGCM(key).decrypt(b[:12],b[12:],n.encode()) for n,b in enc.items()};require(recovered==payload,'fixture decrypted exact')
   lab.start('postgres','redis','minio');lab.c('exec','-T','postgres','pg_restore','-U','postgres','--exit-on-error','-d','postgres',stdin=recovered['pg']);lab.c('stop','redis');lab.d('run','--rm','-i','--network','none','-v',lab.prefix+'_redis:/data','--entrypoint','sh',lab.refs['redis'],'-ec','tar -xzf - -C /data; chown -R redis:redis /data',stdin=recovered['redis']);lab.start();lab.wait(lambda:lab.backend(RESTORE,json.loads(recovered['objects']))==len(objects),'restored fixtures',60)
   check('restored_actual_objects_byte_exact',lab.backend(OBJECTS)==objects);check('restored_actual_session',request('/api/v1/me',token)['body']['user']['id']==uid);check('restored_step_status',request('/api/v1/files/'+ids[0]+'/status',token)['body'].get('state')==statuses[0].get('state'));browser(email,pw,ids[0]);metrics['combined_fixture_recovery_seconds']=round(time.monotonic()-tick,3)
  except BaseException as e:
   failure={'stage':stage,'type':type(e).__name__,'diagnostic':lab.redact(str(e))[-1800:]};print('C01_FAILURE '+json.dumps(failure),flush=True)
  finally:
   try:
    metrics['source_tree_after']=sha_source();check('tracked_app_and_v10_tree_unchanged',metrics['source_tree_after']==metrics.get('source_tree_before') and not txt(lab.call('git','-C',str(Path.cwd()/'app-source'),'status','--porcelain','--untracked-files=no')),False)
   except Exception:check('tracked_app_and_v10_tree_unchanged',False,False)
   try:cleanup=lab.cleanup();check('scoped_cleanup',not cleanup['errors'] and not any(cleanup['remaining'].values()),False)
   except Exception as e:cleanup={'error':type(e).__name__};check('scoped_cleanup',False,False)
  result={'schema':'g003-c01-l1-v1','source_commit':os.getenv('GITHUB_SHA'),'app_commit':APP,'run_id':os.getenv('GITHUB_RUN_ID'),'harness_sha256':sha(Path(__file__).read_bytes()),'started_at':start,'duration_seconds':round(time.monotonic()-t0,3),'tests':tests,'test_count':len(tests),'passed':sum(x['result']=='PASS' for x in tests),'metrics':metrics,'failure':failure,'cleanup':cleanup,'images':lab.lock,'production_touched':False,'new_paid_resources':0,'paid_api_calls':0,'criterion_C01':'UNKNOWN','limitations':['L1 same disposable runner, not physical separation','synthetic OAuth transport, not real Google','isolated OCCT worker subset, not full production worker image','no independent storage/actual backups or trusted real release','no baseline golden screenshots; screenshot hashes and measured overflow only','fixture RTO not production RTO','not G003 closure']}
  result['status']='PASS' if failure is None and all(t['result']=='PASS' for t in tests) else 'FAIL'
  print('STELLNEXT_G003_C01_RESULT '+json.dumps(result,separators=(',',':'),sort_keys=True),flush=True)
  return 0 if result['status']=='PASS' else 1
if __name__=='__main__':sys.exit(run())
