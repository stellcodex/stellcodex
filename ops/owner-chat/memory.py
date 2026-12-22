"""Owner-scoped durable memory; never used as an authority to execute commands."""
import re
import sqlite3
import time
import uuid
from contextlib import contextmanager

# Best-effort only. Do not enter credentials into chat.
SECRET = re.compile(r"(?i)(?:-----BEGIN [^-]*PRIVATE KEY|\b(?:password|parola|şifre|api[_ -]?key|secret|token|authorization)\s*[:=]|\bBearer\s+[A-Za-z0-9._-]{12,}|\b(?:AKIA|ASIA)[A-Z0-9]{16}|\b(?:gh[pousr]_|github_pat_|sk-)[A-Za-z0-9_-]{12,}|(?:postgres(?:ql)?|redis|https?)://[^\s/@]+:[^\s/@]+@)")


def sensitive(value):
    return bool(SECRET.search(value))


class Memory:
    def __init__(self, path):
        self.path = str(path)
        with self.connect() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS sessions (
                    owner TEXT NOT NULL, sid TEXT NOT NULL,
                    PRIMARY KEY(owner,sid)
                );
                CREATE TABLE IF NOT EXISTS turns (
                    id INTEGER PRIMARY KEY, owner TEXT NOT NULL, sid TEXT NOT NULL,
                    created INTEGER NOT NULL, prompt TEXT NOT NULL, reply TEXT NOT NULL,
                    FOREIGN KEY(owner,sid) REFERENCES sessions(owner,sid)
                );
                CREATE INDEX IF NOT EXISTS turns_owner ON turns(owner,id);
                CREATE INDEX IF NOT EXISTS turns_session ON turns(owner,sid,id);
                CREATE TABLE IF NOT EXISTS facts (
                    id INTEGER PRIMARY KEY, owner TEXT NOT NULL, created INTEGER NOT NULL,
                    content TEXT NOT NULL, UNIQUE(owner,content)
                );
                CREATE INDEX IF NOT EXISTS facts_owner ON facts(owner,id);
            """)

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.path, timeout=5)
        try:
            db.execute("PRAGMA foreign_keys=ON")
            db.execute("PRAGMA secure_delete=ON")
            db.execute("PRAGMA max_page_count=16384")
            with db:
                yield db
        finally:
            db.close()

    def session(self, owner, sid):
        with self.connect() as db:
            if sid and db.execute("SELECT 1 FROM sessions WHERE owner=? AND sid=?", (owner,sid)).fetchone():
                return sid
            sid = uuid.uuid4().hex
            db.execute("INSERT INTO sessions VALUES (?,?)",(owner,sid))
            return sid

    def remember(self, owner, content):
        if not 1 <= len(content) <= 1000 or sensitive(content):
            raise ValueError("invalid or sensitive memory")
        with self.connect() as db:
            if db.execute("SELECT COUNT(*) FROM facts WHERE owner=?", (owner,)).fetchone()[0] >= 500:
                raise ValueError("memory limit")
            db.execute("INSERT OR IGNORE INTO facts(owner,created,content) VALUES (?,?,?)",
                       (owner,int(time.time()),content))

    def facts(self, owner, limit=10):
        with self.connect() as db:
            return db.execute("SELECT id,content FROM facts WHERE owner=? ORDER BY id DESC LIMIT ?",
                              (owner,limit)).fetchall()

    def forget(self, owner, fact):
        with self.connect() as db:
            return db.execute("DELETE FROM facts WHERE owner=? AND id=?", (owner,fact)).rowcount == 1

    def clear(self, owner):
        with self.connect() as db:
            for table in ("turns","facts","sessions"):
                db.execute("DELETE FROM "+table+" WHERE owner=?", (owner,))

    def history(self, owner, sid):
        with self.connect() as db:
            return list(reversed(db.execute(
                "SELECT prompt,reply FROM turns WHERE owner=? AND sid=? ORDER BY id DESC LIMIT 4",
                (owner,sid)).fetchall()))

    def context(self, owner, sid, query):
        # Keep explicit owner facts and only bounded recent matching prior chats.
        words = set(re.findall(r"\w{3,}",query.casefold()))
        with self.connect() as db:
            facts = db.execute("SELECT content FROM facts WHERE owner=? ORDER BY id DESC LIMIT 500",
                               (owner,)).fetchall()
            older = db.execute("SELECT prompt,reply FROM turns WHERE owner=? AND sid<>? ORDER BY id DESC LIMIT 30",
                               (owner,sid)).fetchall()
        def score(value):
            return len(words & set(re.findall(r"\w{3,}",value.casefold())))
        facts = sorted((r[0] for r in facts), key=score, reverse=True)
        older = sorted(older, key=lambda r:score(" ".join(r)), reverse=True)
        result = "\n".join("Sahibin kaydettiği bilgi: "+v[:500] for v in facts[:5])[:1800]
        matching = [r for r in older if score(" ".join(r))]
        result += "\n"+ "\n".join("Eski sohbet: "+p[:220]+" / Yanıt: "+a[:180] for p,a in matching[:3])[:900]
        return result.strip()

    def save(self, owner, sid, prompt, reply):
        if sensitive(prompt) or sensitive(reply):
            return False
        with self.connect() as db:
            db.execute("INSERT INTO turns(owner,sid,created,prompt,reply) VALUES (?,?,?,?,?)",
                       (owner,sid,int(time.time()),prompt,reply))
        return True
