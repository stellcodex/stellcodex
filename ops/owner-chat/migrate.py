"""Copy both owner stores into a new private DB while both writers are stopped."""
import json, os, sqlite3, uuid
from pathlib import Path
from memory import Memory

def migrate(web, tg, owner_id, dest):
    if dest.exists():
        raise FileExistsError(dest)
    turns, facts, ids = [], [], []
    for source in (web,tg):
        db=sqlite3.connect(source.as_uri()+"?mode=ro",uri=True)
        try:
            if db.execute("pragma integrity_check").fetchall()!=[("ok",)] or db.execute("pragma foreign_key_check").fetchone():
                raise ValueError("Source database integrity")
            owners=db.execute("select owner from sessions union select owner from turns union select owner from facts").fetchall()
            if len(owners)!=1: raise ValueError("Ambiguous identity")
            ids.append(owners[0][0])
            turns.extend(db.execute("select created,prompt,reply from turns order by id"))
            facts.extend(db.execute("select id,created,content from facts order by id"))
        finally:
            db.close()
    webid,tgid=ids
    if str(uuid.UUID(webid))!=webid or tgid!="telegram:"+str(owner_id) or type(owner_id)!=int or owner_id<=0:
        raise ValueError("Binding mismatch")
    sid=uuid.uuid4().hex
    store=Memory(dest)
    with store.connect() as db:
        db.execute("create table link(web text primary key,telegram integer unique,active text)")
        db.execute("insert into link values(?,?,?)",(webid,owner_id,sid))
        db.execute("insert into sessions values(?,?)",(webid,sid))
        db.executemany("insert into turns(owner,sid,created,prompt,reply) values(?,?,?,?,?)",
                       [(webid,sid,*r) for r in sorted(turns,key=lambda r:r[0])])
        for fid,created,value in facts:
            if db.execute("select 1 from facts where id=?",(fid,)).fetchone():
                fid=None
            db.execute("insert or ignore into facts values(?,?,?,?)",(fid,webid,created,value))
        if db.execute("select count(*) from facts").fetchone()[0]!=len({f[2] for f in facts}):
            raise ValueError("Fact count mismatch")
        if db.execute("select count(*) from turns").fetchone()[0]!=len(turns):
            raise ValueError("Turn count mismatch")
    print("Copied turns and unique facts",len(turns),len({f[2] for f in facts}))

if __name__=="__main__":
    os.umask(0o077)
    root=Path('/var/lib/private')
    base=root/'stell-owner-chat'
    migrate(base/'memory.sqlite3',root/'stell-telegram/memory.sqlite3',
            json.loads(Path('/etc/stell-telegram.json').read_text())['owner'],base/'shared.sqlite3')
