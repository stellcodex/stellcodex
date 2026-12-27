"""Independent in-memory fixture key system; authenticated encrypted backup/metadata."""
from __future__ import annotations
import hashlib
import hmac
import json
import secrets
import sqlite3
import struct
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from lab import Keyring,aad

class Vault:
    def __init__(self, keys=None, lookup_key=None):
        self.keys=keys or Keyring()
        self.lookup_key=lookup_key if lookup_key is not None else secrets.token_bytes(32)
        self.db=sqlite3.connect(":memory:")
        self.db.row_factory=sqlite3.Row
        self.db.execute("""CREATE TABLE IF NOT EXISTS records(
            id TEXT PRIMARY KEY,tenant TEXT NOT NULL,key_version INT,nonce BLOB,ciphertext BLOB,wrap_nonce BLOB,wrapped_dek BLOB)""")
        self.events=[]
    def tenant_tag(self,tenant):
        return hmac.new(self.lookup_key,tenant.encode(),hashlib.sha256).hexdigest()
    def audit(self,event):
        if event not in {"put","read","deny","backup","restore"}:raise ValueError("invalid event")
        self.events.append({"event":event})
    def put(self,tenant,metadata,body):
        if not isinstance(body,bytes) or len(body)>1024*1024:raise ValueError("size limit")
        data=json.dumps(metadata,ensure_ascii=False,separators=(",",":")).encode()
        if len(data)>8192:raise ValueError("metadata limit")
        fid=secrets.token_hex(16)
        tag=self.tenant_tag(tenant)
        encoded=struct.pack(">I",len(data))+data+body
        with self.db:
            self.db.execute("INSERT INTO records VALUES(?,?,?,?,?,?,?)",(fid,tag,*self.keys.encrypt(tag,fid,encoded)))
        self.audit("put")
        return fid
    def get(self,tenant,fid):
        row=self.db.execute("SELECT * FROM records WHERE id=? AND tenant=?",(fid,self.tenant_tag(tenant))).fetchone()
        if not row:
            self.audit("deny")
            raise KeyError("not available")
        plain=self.keys.decrypt(row)
        size=struct.unpack(">I",plain[:4])[0]
        self.audit("read")
        return json.loads(plain[4:4+size]),plain[4+size:]
    def backup(self,recovery):
        key_bundle=self.keys.export(recovery)
        snapshot=self.db.serialize()
        payload=self.lookup_key+struct.pack(">I",len(key_bundle))+key_bundle+snapshot
        nonce=secrets.token_bytes(12)
        self.audit("backup")
        return nonce+AESGCM(recovery).encrypt(nonce,payload,b"G002-fixture-backup-v1")
    @classmethod
    def restore(cls,blob,recovery):
        payload=AESGCM(recovery).decrypt(blob[:12],blob[12:],b"G002-fixture-backup-v1")
        lookup_key=payload[:32]
        size=struct.unpack(">I",payload[32:36])[0]
        db=cls(Keyring.restore(payload[36:36+size],recovery),lookup_key)
        db.db.deserialize(payload[36+size:])
        if db.db.execute("PRAGMA integrity_check").fetchone()[0]!="ok":raise ValueError("invalid snapshot")
        db.audit("restore")
        return db
    def close(self): self.db.close()
