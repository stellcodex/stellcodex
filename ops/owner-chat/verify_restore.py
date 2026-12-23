"""Offline verification, never print identities or messages."""
from pathlib import Path
from contextlib import closing
import sqlite3, sys

def verify(path):
    with closing(sqlite3.connect(path.resolve().as_uri()+"?mode=ro",uri=True)) as db:
        if db.execute("pragma integrity_check").fetchall()!=[("ok",)] or db.execute("pragma foreign_key_check").fetchone():
            raise ValueError("SQLite integrity")
        [(web,telegram,sid)]=db.execute("select web,telegram,active from link").fetchall()
        if not web or type(telegram)!=int or telegram<=0 or not db.execute("select 1 from sessions where owner=? and sid=?",(web,sid)).fetchone():
            raise ValueError("Binding invalid")
        for table in ('sessions','turns','facts'):
            if db.execute("select 1 from "+table+" where owner!=?",(web,)).fetchone():
                raise ValueError("Unexpected owner")
        return [db.execute('select count(*) from '+t).fetchone()[0] for t in ('turns','facts')]
if __name__=="__main__":
    print("Validated turns and facts",*verify(Path(sys.argv[1])))
