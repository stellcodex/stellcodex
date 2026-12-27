"""Worker trusted setup followed by kernel allowlist; receives only synthetic fixtures."""
from __future__ import annotations
import io
import json
import os
from pathlib import Path
import socket
import ssl
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from kernel_guard import apply,limits,probes

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/"HARDENING"))
sys.path.insert(0,str(HERE.parent))
from parser_worker import pdf,dxf

def parser_mode(config):
    # Warm modules using generated known-safe fixtures before applying kernel filter.
    # The data to be examined subsequently is separate and only read after filter.
    import pypdf, ezdxf
    from pypdf import PdfWriter
    b=io.BytesIO();w=PdfWriter();w.add_blank_page(72,72);w.write(b)
    if not pdf(b.getvalue()):raise RuntimeError("fixture warmup")
    doc=ezdxf.new();doc.modelspace().add_line((0,0),(1,1))
    out=io.StringIO();doc.write(out)
    if not dxf(out.getvalue().encode()):raise RuntimeError("fixture warmup")
    limits()
    apply()
    checks=probes(config["sentinel"],config["destination"])
    data=sys.stdin.buffer.read(1024*1024+1)
    try:result=len(data)<=1024*1024 and (pdf(data) if config["kind"]=="pdf" else dxf(data))
    except Exception:result=False
    print(json.dumps({"checks":checks,"parsed":bool(result)}),flush=True)

def service_mode(config):
    # Separate narrow HTTPS test service. Reuses existing fixture domain logic
    # (Lab token validation and Vault crypto), not the full deployed application.
    from lab import Lab,CLIENTS
    from data_security import Vault
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    import secrets
    from fastapi import HTTPException
    class Handler(BaseHTTPRequestHandler):
        protocol_version="HTTP/1.0"
        def log_message(self,*args):pass
        def do_GET(self):
            if self.path=="/health":
                status=200;payload={"ready":True,"guard":all(checks.values())}
            elif self.path=="/v1/fixture":
                try:
                    auth=self.headers.get("Authorization","")
                    if not auth.startswith("Bearer "):raise KeyError()
                    p=lab.authenticate(auth[7:])
                    meta,body=vault.get(p["tenant"],fid)
                    status=200;payload={"name":meta["name"],"size":len(body)}
                except (KeyError,HTTPException):status=404;payload={"error":"not available"}
            else:status=404;payload={"error":"not available"}
            encoded=json.dumps(payload).encode()
            self.send_response(status);self.send_header("Content-Type","application/json")
            self.send_header("Content-Length",str(len(encoded)));self.end_headers()
            self.wfile.write(encoded)
    server=HTTPServer(("127.0.0.1",0),Handler)
    origin=f"http://127.0.0.1:{server.server_port}"
    lab=Lab(":memory:",origin)
    tokens={}
    for uid,tenant in (("owner_a","tenant_a"),("owner_b","tenant_b")):
        lab.seed(uid,tenant,"owner",secrets.token_urlsafe(24),secrets.token_bytes(20))
        sid=secrets.token_hex(16)
        with lab.db:lab.db.execute("INSERT INTO sessions(id,user_id,client,device,expires) VALUES(?,?,?,?,?)",(sid,uid,CLIENTS[0],"fixture-device",__import__("time").time()+300))
        tokens[uid]=lab.access(uid,sid,CLIENTS[0])
        # Warm validation before the filter; actual requests run afterwards.
        lab.authenticate(tokens[uid])
    vault=Vault();fid=vault.put("tenant_a",{"name":"fixture"},b"synthetic")
    vault.get("tenant_a",fid)
    ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);ctx.minimum_version=ssl.TLSVersion.TLSv1_2
    ctx.load_cert_chain(config["cert"],config["key"])
    server.socket=ctx.wrap_socket(server.socket,server_side=True)
    server.timeout=2
    # No real data or real credentials; generated tokens stay inside parent/child pipe.
    # Only stdin/out/err and pre-opened listener are inherited/open at this boundary.
    limits()
    apply(service=True)
    checks=probes(config["sentinel"],config["destination"])
    print(json.dumps({"port":server.server_port,"checks":checks,"fixture_tokens":tokens}),flush=True)
    # Bounded number of requests, parent controls termination; no external listener.
    for _ in range(config["requests"]):server.handle_request()
    server.server_close();lab.close();vault.close()

if __name__=="__main__":
    try:
        # The first line is trusted fixture configuration; no environment credentials.
        config=json.loads(sys.stdin.buffer.readline())
        if sys.argv[1]=="parser":parser_mode(config)
        elif sys.argv[1]=="service":service_mode(config)
        else:sys.exit(2)
    except Exception as exc:
        print(json.dumps({"failed":type(exc).__name__}),flush=True)
        sys.exit(1)
