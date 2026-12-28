"""Synthetic-only recovery primitives. No cloud adapters or production credentials."""
from __future__ import annotations
import contextlib
import fcntl
import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
import tempfile
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.exceptions import InvalidSignature, InvalidTag

ROOT = Path(__file__).resolve().parent
FILES = ("state.db", "files/part-a.txt", "files/part-b.txt")
RELEASE_FILES = ("service.py", "recovery.py", "drill.py", "infra.json", "Makefile", "requirements.txt")
MAX_BYTES = 4 * 1024 * 1024

class Refused(ValueError):
    pass

def require(ok, why):
    if not ok:
        raise Refused(why)

def canonical(x):
    return json.dumps(x, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode()

def sha(data):
    return hashlib.sha256(data).hexdigest()

def safe_file(path: Path):
    require(path.is_file() and not path.is_symlink() and not any(p.is_symlink() for p in path.parents), "regular fixture file required")
    require(path.stat().st_size <= MAX_BYTES, "fixture size limit")
    return path.read_bytes()

def release_manifest():
    return {p:sha(safe_file(ROOT/p)) for p in RELEASE_FILES}

def config():
    return json.loads(safe_file(ROOT/"infra.json"))

def preflight(plan):
    require(plan == config(), "untrusted or nonzero-cost plan")
    require(plan["cloud_resource_limit"] == plan["paid_api_call_limit"] == plan["budget_usd"] == 0, "nonzero cost")
    require(plan["environment"] == "isolated-synthetic-only", "not fixture")
    require(set(plan["roles"]) == {"main", "cad"}, "role mismatch")
    return plan

def fixture_dir(root, name):
    require(root.is_dir() and (root/".synthetic-dr").is_file() and not root.is_symlink(), "fixture root required")
    require(name in {"source-main","source-cad","drive-fixture","object-fixture","offline","recovered","negative"}, "unexpected fixture directory")
    p = root/name
    require(not p.is_symlink(), "fixture directory symlink")
    return p

def write_private(path, data):
    with open(path,"xb") as f:
        os.fchmod(f.fileno(),0o600)
        f.write(data)
        f.flush(); os.fsync(f.fileno())

def create_keys(root):
    off=fixture_dir(root,"offline"); off.mkdir(mode=0o700)
    signer=Ed25519PrivateKey.generate(); enc=AESGCM.generate_key(bit_length=256)
    write_private(off/"decrypt.key",enc)
    write_private(off/"sign.pub",signer.public_key().public_bytes_raw())
    write_private(off/"sso.key",os.urandom(32))
    write_private(off/"worker.key",os.urandom(32))
    write_private(off/"login.key",os.urandom(32))
    return signer,enc

def open_db(path):
    require(path.is_file() and not path.is_symlink(), "database missing")
    db=sqlite3.connect(path,timeout=2)
    db.row_factory=sqlite3.Row
    return db

def initialize(source, ticks):
    source.mkdir(mode=0o700); (source/"files").mkdir()
    for name,body in (("part-a.txt",b"SYNTHETIC-CAD-PART-A 12x5\n"),("part-b.txt",b"SYNTHETIC-CAD-PART-B 7x4\n")):
        (source/"files"/name).write_bytes(body)
    with sqlite3.connect(source/"state.db") as db:
        db.executescript("""CREATE TABLE users(id TEXT PRIMARY KEY, tenant TEXT NOT NULL);
        CREATE TABLE objects(id TEXT PRIMARY KEY, tenant TEXT NOT NULL, path TEXT NOT NULL UNIQUE, sha256 TEXT NOT NULL, tick INTEGER NOT NULL);
        CREATE TABLE jobs(id TEXT PRIMARY KEY, tenant TEXT NOT NULL, state TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, claim_epoch INTEGER, claim_secret TEXT);
        CREATE TABLE results(job TEXT PRIMARY KEY REFERENCES jobs(id), area INTEGER NOT NULL);
        CREATE TABLE metadata(key TEXT PRIMARY KEY, value INTEGER NOT NULL);""")
        db.execute("INSERT INTO users VALUES ('fixture-user','A'),('other-user','B')")
        for ident,tenant,path in (("a","A","files/part-a.txt"),("b","B","files/part-b.txt")):
            db.execute("INSERT INTO objects VALUES (?,?,?,?,?)",(ident,tenant,path,sha(safe_file(source/path)),ticks['file']))
        db.executemany("INSERT INTO jobs VALUES (?,?,?,?,?,?,?)",[("j1","A","pending",12,5,None,None),("j2","A","running",7,4,1,"lost-lease"),("j3","A","done",3,3,1,None)])
        db.execute("INSERT INTO results VALUES ('j3',9)")
        db.executemany("INSERT INTO metadata VALUES (?,?)",[("epoch",1),("db_tick",ticks['db'])])

def snapshot(source, root, signer, enc, ticks):
    # SQLite backup API captures a consistent database snapshot.
    with tempfile.TemporaryDirectory(dir=root) as t:
        temp=Path(t)/"state.db"
        with contextlib.closing(open_db(source/"state.db")) as src, contextlib.closing(sqlite3.connect(temp)) as dst:
            src.backup(dst)
        data={p:safe_file(temp if p=='state.db' else source/p) for p in FILES}
    manifest={"schema":"stellnext.dr.fixture.v1","generation":2,"db_tick":ticks['db'],"file_tick":ticks['file'],"release":release_manifest(),"artifacts":{}}
    encrypted={}
    for p,b in data.items():
        nonce=os.urandom(12); cipher=nonce+AESGCM(enc).encrypt(nonce,b,canonical([2,p]))
        encrypted[p]=cipher
        manifest['artifacts'][p]={"size":len(b),"sha256":sha(b),"cipher_sha256":sha(cipher)}
    for name in ("drive-fixture","object-fixture"):
        dest=fixture_dir(root,name); dest.mkdir(mode=0o700)
        for p,b in encrypted.items():
            file=dest/(p.replace('/','_')+'.enc'); write_private(file,b)
        write_private(dest/"manifest.json",canonical(manifest)); write_private(dest/"manifest.sig",signer.sign(canonical(manifest)))
    return manifest

def verified(replica, off, disaster_tick, expected_generation=2):
    require(replica.is_dir() and not replica.is_symlink(), "replica unavailable")
    raw=safe_file(replica/"manifest.json"); sig=safe_file(replica/"manifest.sig")
    try:
        Ed25519PublicKey.from_public_bytes(safe_file(off/"sign.pub")).verify(sig,raw)
    except (InvalidSignature,ValueError) as e: raise Refused("manifest signature") from e
    m=json.loads(raw)
    require(set(m)=={"schema","generation","db_tick","file_tick","release","artifacts"},"manifest schema")
    require(m['schema']=="stellnext.dr.fixture.v1" and type(m['generation']) is int and m['generation']==expected_generation,"generation fence")
    require(m['release']==release_manifest(),"release digest mismatch")
    require(set(m['artifacts'])==set(FILES),"unexpected object/path manifest")
    plan=preflight(config()); rpo={}
    for key,limit in (("db",plan['max_db_rpo_seconds']),("file",plan['max_file_rpo_seconds'])):
        ts=m[key+'_tick']; require(type(ts) is int and 0<=disaster_tick-ts<=limit,"RPO window")
        rpo[key]=disaster_tick-ts
    key=safe_file(off/"decrypt.key"); data={}
    for p in FILES:
        rec=m['artifacts'][p]; require(set(rec)=={"size","sha256","cipher_sha256"} and type(rec['size']) is int and 0<=rec['size']<=MAX_BYTES,"artifact metadata")
        blob=safe_file(replica/(p.replace('/','_')+'.enc'))
        require(sha(blob)==rec['cipher_sha256'] and len(blob)>=28,"cipher digest")
        try: b=AESGCM(key).decrypt(blob[:12],blob[12:],canonical([m['generation'],p]))
        except (InvalidTag,ValueError) as e: raise Refused("decrypt/authenticate") from e
        require(len(b)==rec['size'] and sha(b)==rec['sha256'],"plaintext digest")
        data[p]=b
    return m,data,rpo

@contextlib.contextmanager
def restore_lock(root):
    require((root/".synthetic-dr").is_file(),"fixture only")
    with open(root/"restore.lock","a+") as l:
        try: fcntl.flock(l,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError as e: raise Refused("concurrent restore fenced") from e
        try: yield
        finally: fcntl.flock(l,fcntl.LOCK_UN)

def validate_state(stage, manifest):
    with contextlib.closing(open_db(stage/"state.db")) as db, db:
        require(db.execute('PRAGMA integrity_check').fetchone()[0]=='ok',"database integrity")
        require(db.execute("SELECT value FROM metadata WHERE key='db_tick'").fetchone()[0]==manifest['db_tick'],"DB recovery point mismatch")
        rows=db.execute("SELECT path,sha256,tick FROM objects").fetchall()
        require({r['path'] for r in rows}==set(FILES)-{'state.db'},"object reconciliation")
        for r in rows:
            require(r['tick']==manifest['file_tick'] and sha(safe_file(stage/r['path']))==r['sha256'],"object hash reconciliation")
        require(db.execute("SELECT COUNT(*) FROM jobs WHERE state='done' AND id NOT IN (SELECT job FROM results)").fetchone()[0]==0,"outbox mismatch")
        # A loss of Redis/worker leaves durable running rows; increment the fence and requeue only unfinished work.
        db.execute("UPDATE metadata SET value=? WHERE key='epoch'",(manifest['generation'],))
        db.execute("UPDATE jobs SET state='pending',claim_epoch=NULL,claim_secret=NULL WHERE state='running'")

def recover(root, disaster_tick, fail_before_commit=False, replicas=None, probe=None):
    with restore_lock(root):
        off=fixture_dir(root,"offline"); out=fixture_dir(root,"recovered"); out.mkdir(exist_ok=True)
        # Keys must be fetched from separate offline fixture, not backup stores.
        require(len(safe_file(off/"sso.key"))==len(safe_file(off/"worker.key"))==len(safe_file(off/"login.key"))==32,"offline credentials unavailable")
        chosen=None; failures=[]
        for name in replicas or ("drive-fixture","object-fixture"):
            try:
                m,data,rpo=verified(fixture_dir(root,name),off,disaster_tick); chosen=name; break
            except (Refused,OSError,ValueError,KeyError,TypeError) as e: failures.append(type(e).__name__)
        require(chosen is not None,"no trusted recovery copy")
        stage=Path(tempfile.mkdtemp(prefix="staging-",dir=out))
        pointer=out/"CURRENT"; old=pointer.read_bytes() if pointer.exists() else None
        try:
            for p,b in data.items():
                target=stage/p;target.parent.mkdir(exist_ok=True);write_private(target,b)
            validate_state(stage,m)
            if probe is not None: probe(stage)
            if fail_before_commit: raise Refused("injected activation failure")
            require(old is None,"generation already activated; fresh drill required")
            # Only an atomically published, validated generation is eligible for startup.
            tmp=out/"CURRENT.next";write_private(tmp,stage.name.encode());os.replace(tmp,pointer)
            return stage,chosen,rpo,failures
        except BaseException:
            shutil.rmtree(stage)
            (out/"CURRENT.next").unlink(missing_ok=True)
            require((pointer.read_bytes() if pointer.exists() else None)==old,"rollback pointer changed")
            raise
