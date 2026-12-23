"""Encrypt only a checked Stell snapshot with the pinned recovery public key."""
from pathlib import Path
import os, subprocess, tempfile, hashlib
FINGERPRINT="229FE39D6F9EFCBA0C4CEAFB8CEACC73954FFAC6"
def seal(folder):
    src=sorted(folder.glob("shared-????????-??????.sqlite3"))[-1]
    dest=src.with_suffix(".sqlite3.gpg")
    if not dest.exists():
        with tempfile.TemporaryDirectory(dir=folder) as d:
            gpg=["/usr/bin/gpg","--homedir",d,"--batch","--no-autostart","--no-options"]
            key=Path(__file__).with_name("backup-public.asc")
            subprocess.run(gpg+["--import",str(key)],check=True)
            out=Path(d)/"memory.gpg"
            subprocess.run(gpg+["--trust-model","always","-r",FINGERPRINT,"--output",str(out),"--encrypt",str(src)],check=True)
            os.replace(out,dest)
    print(dest.name,hashlib.sha256(dest.read_bytes()).hexdigest())
    for f in sorted(folder.glob("shared-????????-??????.sqlite3.gpg"))[:-7]:
        if f.is_file() and not f.is_symlink(): f.unlink()
if __name__=="__main__":
    os.umask(0o077)
    seal(Path("/var/backups/stell-memory"))
