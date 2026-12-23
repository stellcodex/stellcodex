"""Local, private, consistent backup with verification and seven-day rotation."""
import os, sqlite3, time, tempfile
from pathlib import Path
from contextlib import closing

def save(src,folder):
    folder.mkdir(mode=0o700,parents=True,exist_ok=True)
    stamp=time.strftime("%Y%m%d-%H%M%S",time.gmtime())
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        dest=Path(tmp)/"copy"
        with closing(sqlite3.connect(src.as_uri()+"?mode=ro",uri=True)) as old, closing(sqlite3.connect(dest)) as new:
            old.backup(new)
            if new.execute("pragma integrity_check").fetchall()!=[("ok",)] or new.execute("pragma foreign_key_check").fetchone():
                raise ValueError("Database damaged")
            if new.execute("select count(*) from link").fetchone()[0]!=1: raise ValueError("Binding missing")
            print('Verified turns and facts',*(new.execute("select count(*) from "+t).fetchone()[0] for t in ("turns","facts")))
        dest.chmod(0o600)
        os.replace(dest,folder/("shared-"+stamp+".sqlite3"))
    for file in sorted(folder.glob("shared-????????-??????.sqlite3"))[:-7]:
        if file.is_file() and not file.is_symlink(): file.unlink()

if __name__=="__main__":
    os.umask(0o077)
    save(Path("/var/lib/private/stell-owner-chat/shared.sqlite3"),Path("/var/backups/stell-memory"))
