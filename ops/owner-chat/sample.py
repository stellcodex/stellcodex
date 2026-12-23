"""Export only allow-listed status fields. No Telegram input or credentials."""
import json, subprocess, time, os, urllib.request
from pathlib import Path

names={'stell-f1-'+n+'-1':n for n in ('backend','worker','orchestra','stellai','minio','postgres')}
names.update({'stell-owner-qwen':'qwen','stellcodex-cad-redis':'redis'})
out={'time':time.time(),'services':{},'model':None,'panel':None}
try:
    rows=subprocess.check_output(['/usr/bin/docker','ps','-a','--no-trunc','--format','{{.Names}} {{.ID}} {{.State}} {{.Status}}'],text=True,timeout=6)
    for name in names.values():
        out['services'][name]={'state':'missing'}
    for line in rows.splitlines():
        name,cid,state,detail=line.split(' ',3)
        if name not in names: continue
        if state!='running': status='down'
        elif '(unhealthy)' in detail: status='bad'
        elif '(healthy)' in detail: status='ok'
        elif 'starting' in detail: status='starting'
        else: status='running'
        item={'state':status}
        out['services'][names[name]]=item
        p=Path('/sys/fs/cgroup/system.slice')/('docker-'+cid+'.scope')
        try:
            item['used']=int((p/'memory.current').read_text())//1048576
            bound='memory.max' if names[name] in ('redis','qwen') else 'memory.high'
            value=(p/bound).read_text().strip()
            item['limit']=0 if value=='max' else int(value)//1048576
        except (OSError,ValueError): pass
except (OSError,subprocess.SubprocessError,ValueError):
    out['services']={}
try:
    result=subprocess.run(['/usr/bin/systemctl','is-active','stell-owner-chat.service'],capture_output=True,text=True,timeout=3)
    if result.stdout.strip() in ('active','failed','inactive','activating','deactivating'):
        out['panel']=result.returncode==0
except (OSError,subprocess.SubprocessError): pass
class Direct(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args): return None
try:
    with urllib.request.build_opener(urllib.request.ProxyHandler({}),Direct()).open('http://127.0.0.1:11434/api/tags',timeout=2) as r:
        out['model']=any(m.get('name')=='qwen2.5:1.5b' for m in json.load(r)['models'])
except (OSError,ValueError,KeyError,TypeError): pass
p=Path('/run/stell-health/next')
p.write_text(json.dumps(out))
os.replace(p,p.with_name('status.json'))
