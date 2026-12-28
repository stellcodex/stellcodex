"""Two independent fixture HTTP processes: main owns durable job state, CAD has no DB path."""
import argparse
import base64
import hashlib
import contextlib
import hmac
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
import secrets
import time
from urllib.request import Request, build_opener, ProxyHandler
from urllib.error import HTTPError
from recovery import canonical, open_db, safe_file, sha

ISSUER = "stellnext-g003-fixture"
AUDIENCE = "stellnext-g003-two-fixture-roles"
OPENER = build_opener(ProxyHandler({}))

# A lab-only signed session envelope, deliberately NOT a production JWT/OIDC implementation.
def issue(key, subject="fixture-user", tenant="A"):
    now=int(time.time())
    raw=canonical({"iss":ISSUER,"aud":AUDIENCE,"sub":subject,"tenant":tenant,"iat":now,"exp":now+600})
    body=base64.urlsafe_b64encode(raw).decode("ascii")
    sig=hmac.new(key,body.encode("ascii"),hashlib.sha256).hexdigest()
    return body+"."+sig

def verify(key, token):
    if not isinstance(token,str) or len(token)>2048 or token.count(".")!=1:return None
    try:
        body,sig=token.split(".")
        if not hmac.compare_digest(hmac.new(key,body.encode("ascii"),hashlib.sha256).hexdigest(),sig):return None
        v=json.loads(base64.b64decode(body,altchars=b"-_",validate=True))
        if not isinstance(v,dict) or set(v)!={"iss","aud","sub","tenant","iat","exp"}:return None
        now=int(time.time())
        if v["iss"]!=ISSUER or v["aud"]!=AUDIENCE or type(v["iat"]) is not int or type(v["exp"]) is not int or not v["iat"]<=now<v["exp"] or v["exp"]-v["iat"]!=600:return None
        return v if (v["sub"],v["tenant"]) in (("fixture-user","A"),("other-user","B")) else None
    except (ValueError,TypeError,UnicodeError):return None

def request(port, path, method="GET", token=None, data=None, worker=None, epoch=None):
    if port is None or not 1<=int(port)<=65535: raise ValueError("fixture port")
    headers={}
    if token:headers["Authorization"]="Bearer "+token
    if worker:headers["X-Fixture-Worker"]=worker
    if epoch is not None:headers["X-Fixture-Epoch"]=str(epoch)
    body=json.dumps(data).encode() if data is not None else None
    if body is not None:headers["Content-Type"]="application/json"
    rq=Request(f"http://127.0.0.1:{int(port)}{path}",data=body,method=method,headers=headers)
    try:
        with OPENER.open(rq,timeout=4) as response:return response.status,json.loads(response.read())
    except HTTPError as response:return response.code,json.loads(response.read())

def main(args):
    off=Path(args.offline)
    key=safe_file(off/"sso.key"); worker=safe_file(off/"worker.key").hex()
    proof=safe_file(off/"login.key").hex() if args.role=="main" else None
    dbpath=Path(args.state)/"state.db" if args.role=="main" else None
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*a):pass
        def reply(self,status,obj):
            b=json.dumps(obj,separators=(",",":")).encode()
            self.send_response(status); self.send_header("Content-Type","application/json");self.send_header("Content-Length",str(len(b)));self.end_headers();self.wfile.write(b)
        def readbody(self):
            n=int(self.headers.get("Content-Length","0"))
            if not 0<=n<=4096:raise ValueError("fixture body")
            return json.loads(self.rfile.read(n)) if n else {}
        def claims(self):
            auth=self.headers.get("Authorization","")
            return verify(key,auth[7:]) if auth.startswith("Bearer ") else None
        def worker_ok(self):
            return hmac.compare_digest(self.headers.get("X-Fixture-Worker",""),worker)
        def do_GET(self):
            if self.path=="/health":
                if args.role=="main":
                    with contextlib.closing(open_db(dbpath)) as db, db:
                        epoch=db.execute("SELECT value FROM metadata WHERE key='epoch'").fetchone()[0]
                    return self.reply(200,{"role":"main","epoch":epoch,"healthy":True})
                return self.reply(200,{"role":"cad","epoch":args.epoch,"healthy":True})
            claims=self.claims()
            if not claims:return self.reply(401,{"error":"unauthorized"})
            if self.path=="/me":return self.reply(200,{"user":claims["sub"],"tenant":claims["tenant"],"role":args.role})
            if args.role=="main":
                with contextlib.closing(open_db(dbpath)) as db, db:
                    if self.path.startswith("/file/"):
                        row=db.execute("SELECT path,sha256 FROM objects WHERE id=? AND tenant=?",(self.path[6:],claims["tenant"])).fetchone()
                        if not row:return self.reply(404,{"error":"not_found"})
                        b=safe_file(dbpath.parent/row["path"])
                        if sha(b)!=row["sha256"]:return self.reply(503,{"error":"integrity"})
                        return self.reply(200,{"sha256":sha(b),"text":b.decode()})
                    if self.path=="/jobs":
                        items=[dict(x) for x in db.execute("SELECT j.id,j.state,r.area FROM jobs j LEFT JOIN results r ON j.id=r.job WHERE j.tenant=? ORDER BY j.id",(claims["tenant"],))]
                        return self.reply(200,{"jobs":items})
            return self.reply(404,{"error":"not_found"})
        def do_POST(self):
            try: data=self.readbody()
            except (ValueError,TypeError):return self.reply(400,{"error":"invalid_body"})
            if not isinstance(data,dict):return self.reply(400,{"error":"invalid_body"})
            if args.role=="main" and self.path=="/login":
                if not isinstance(data.get("proof"),str) or not hmac.compare_digest(data["proof"],proof):return self.reply(401,{"error":"unauthorized"})
                with contextlib.closing(open_db(dbpath)) as db, db:
                    u=db.execute("SELECT tenant FROM users WHERE id='fixture-user'").fetchone()
                if not u:return self.reply(401,{"error":"unauthorized"})
                return self.reply(200,{"token":issue(key,tenant=u["tenant"])})
            if args.role=="main" and self.path in ("/internal/claim","/internal/finish"):
                if not self.worker_ok():return self.reply(403,{"error":"worker"})
                with contextlib.closing(open_db(dbpath)) as db, db:
                    db.execute("BEGIN IMMEDIATE")
                    e=db.execute("SELECT value FROM metadata WHERE key='epoch'").fetchone()[0]
                    if str(e)!=self.headers.get("X-Fixture-Epoch"):return self.reply(409,{"error":"stale_epoch"})
                    if self.path.endswith("/claim"):
                        row=db.execute("SELECT id,width,height FROM jobs WHERE tenant=? AND state='pending' ORDER BY id LIMIT 1",(data.get("tenant"),)).fetchone()
                        if not row:return self.reply(200,{"job":None})
                        lease=secrets.token_hex(16)
                        db.execute("UPDATE jobs SET state='running',claim_epoch=?,claim_secret=? WHERE id=?",(e,lease,row["id"]))
                        db.commit()
                        return self.reply(200,{"job":dict(row),"lease":lease})
                    row=db.execute("SELECT width,height,state,claim_epoch,claim_secret FROM jobs WHERE id=?",(data.get("id"),)).fetchone()
                    if not row or row["state"]!="running" or row["claim_epoch"]!=e or row["claim_secret"]!=data.get("lease") or type(data.get("area")) is not int or data["area"]!=row["width"]*row["height"]:
                        return self.reply(409,{"error":"invalid_claim"})
                    db.execute("INSERT INTO results VALUES (?,?)",(data["id"],data["area"]))
                    db.execute("UPDATE jobs SET state='done',claim_secret=NULL WHERE id=?",(data["id"],))
                    db.commit()
                    return self.reply(200,{"finished":True})
            claims=self.claims()
            if not claims:return self.reply(401,{"error":"unauthorized"})
            if args.role=="cad" and self.path=="/process":
                status,r=request(args.main_port,"/internal/claim","POST",data={"tenant":claims["tenant"]},worker=worker,epoch=args.epoch)
                if status!=200:return self.reply(status,r)
                job=r["job"]
                if job is None:return self.reply(200,{"job":None})
                area=job["width"]*job["height"]
                status,result=request(args.main_port,"/internal/finish","POST",data={"id":job["id"],"area":area,"lease":r["lease"]},worker=worker,epoch=args.epoch)
                return self.reply(status,{"job":job["id"],"area":area,"finished":result.get("finished",False)})
            return self.reply(404,{"error":"not_found"})
    with HTTPServer(("127.0.0.1",0),Handler) as server:
        print(json.dumps({"port":server.server_port,"role":args.role}),flush=True)
        server.serve_forever(poll_interval=.05)
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--role",choices=("main","cad"),required=True);p.add_argument("--offline",required=True);p.add_argument("--state");p.add_argument("--main-port",type=int);p.add_argument("--epoch",type=int,default=2)
    args=p.parse_args()
    if args.role=="main" and not args.state or args.role=="cad" and (args.state or not args.main_port):p.error("role-specific inputs required")
    main(args)
