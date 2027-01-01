import os,sys,subprocess as sp,uuid,getpass
from pathlib import Path
from urllib.parse import urlsplit,unquote
import psycopg2 as pg
from psycopg2 import sql
root=Path(os.environ['LOCALAPPDATA'])/'StellCodex'/'Replica17'
def run(cmd,*args,env=None):
    sp.run([root/'pgsql'/'bin'/(cmd+'.exe'),*args],env=env,check=True)
local=dict(PGHOST='127.0.0.1',PGPORT='56471',PGUSER='stelllocal',PGDATABASE='postgres',PGPASSWORD=os.environ.pop('STELL_LOCAL'))
def connect(d):
    return pg.connect(host=d['PGHOST'],port=d['PGPORT'],user=d['PGUSER'],password=d['PGPASSWORD'],dbname=d['PGDATABASE'],sslmode=d.get('PGSSLMODE','disable'),sslrootcert=d.get('PGSSLROOTCERT'),connect_timeout=12)
test=sys.argv[1:]==['--test']
src=local.copy()
if not test:
    assert sys.argv[1:]==['--live']
    value=os.environ.pop('STELL_SOURCE')
    u=urlsplit(value.strip().removeprefix('psql ').strip(chr(39)+chr(34)))
    if u.hostname!=os.environ['STELL_NEON_HOST'] or '-pooler.' in u.hostname or u.path!='/stellcodex': raise ValueError('Check endpoint')
    src.update(PGHOST=u.hostname,PGPORT='5432',PGUSER=unquote(u.username),PGPASSWORD=unquote(u.password),PGDATABASE='stellcodex',PGSSLMODE='verify-full',PGSSLROOTCERT=__import__('certifi').where())
def counts(c):
    c.execute("select tablename from pg_tables where schemaname='public' order by 1")
    out={}
    for t, in c.fetchall():
        c.execute(sql.SQL('select count(*) from only public.{}').format(sql.Identifier(t)))
        out[t]=c.fetchone()[0]
    return out
tag=uuid.uuid4().hex[:12]
dst='stell_copy_'+tag
dump=root/(tag+'.dump')
if (root/'data'/'postmaster.pid').exists():raise RuntimeError('Local cluster busy')
import shutil
if shutil.disk_usage(root).free<3*1024**3:raise RuntimeError('Low disk')
run('pg_ctl','-D',root/'data','-l',root/'postgres.log','-w','start')
try:
    admin=connect(local);admin.autocommit=True
    a=admin.cursor()
    if test:
        src['PGDATABASE']='probe_'+tag
        a.execute('create database probe_'+tag)
    s=connect(src);c=s.cursor()
    if test:
        c.execute('create table sample as select generate_series(1,10000) as id');s.commit()
    c.execute('begin isolation level repeatable read read only')
    c.execute('select pg_export_snapshot()')
    snap=c.fetchone()[0]
    n=counts(c)
    if not test and not {'tenants','uploaded_files','compact_cad_objects'}<=n.keys():raise ValueError('Schema mismatch')
    run('pg_dump','-w','-Fc','-n','public','--snapshot='+snap,'-f',dump,env={**os.environ,**src})
    s.close()
    a.execute('create database '+dst)
    run('pg_restore','-w','-1','--clean','--if-exists','-O','-x','-d',dst,dump,env={**os.environ,**local})
    d=connect(dict(local,PGDATABASE=dst))
    if counts(d.cursor())!=n: raise ValueError('Counts mismatch')
    d.close()
    a.execute('alter database '+dst+' set default_transaction_read_only=on')
    if not test:
        import json,datetime,re
        manifest=root/'sync.json'
        old=json.loads(manifest.read_text()) if manifest.exists() else []
        record=dict(db=dst,utc=datetime.datetime.now(datetime.timezone.utc).isoformat(),tables=len(n),rows=sum(n.values()))
        pending=root/'sync.tmp'
        pending.write_text(json.dumps([record]+old[:2]))
        pending.replace(manifest)
        for item in old[2:]:
            name=item['db']
            if re.fullmatch('stell_copy_[0-9a-f]{12}',name) and name!='stell_copy_12977e019c27' and name not in [x['db'] for x in [record]+old[:2]]:
                a.execute('drop database if exists '+name)
    print(dst,len(n),sum(n.values()),'verified')
    if test:
        a.execute('drop database '+dst)
        a.execute('drop database probe_'+tag)
    dump.unlink()
    admin.close()
finally:
    run('pg_ctl','-D',root/'data','-m','fast','-w','stop')
