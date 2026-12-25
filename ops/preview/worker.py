import base64, hashlib, os, tempfile, subprocess, time, urllib.request

role = os.environ["CAD_ROLE"]
key = os.environ["CREDENTIALS_DIRECTORY"] + "/key"
host = "https://stellcodex.onrender.com/api/v1/files/cad-pool/"

def call(action, body=b""):
    stamp = str(int(time.time()*1000))
    digest = hashlib.sha256(body).hexdigest()
    message = f"{role}:{stamp}:{action}:{digest}".encode()
    with tempfile.TemporaryFile() as source:
        source.write(message)
        source.seek(0)
        sig = subprocess.check_output(["openssl","pkeyutl","-sign","-rawin","-inkey",key,"-in","/proc/self/fd/0"],stdin=source)
    headers = {"X-Role":role,"X-Stamp":stamp,"X-Digest":digest,
               "X-Signature":base64.b64encode(sig).decode(),"Content-Type":"application/octet-stream"}
    return urllib.request.urlopen(urllib.request.Request(host+action,body,headers),timeout=32)

while True:
    try:
        with call("next") as response:
            if response.status==204:
                continue
            job = response.headers["X-Job"]
            data = response.read(20971521)
            pack = response.headers["X-Pack"]
        if len(data)>20971520 or len(job)!=32 or not job.isalnum():
            raise ValueError()
        out = b""
        try:
            if pack=="gzip" and os.path.isfile("ocp/bin/python"):
                with tempfile.TemporaryDirectory() as folder:
                    src, dst = folder+"/in.step", folder+"/out.stl"
                    subprocess.run(["ocp/bin/python","native.py",pack,src,dst],input=data,
                                   timeout=88,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
                    out = subprocess.check_output(["node","simplify.cjs",dst],timeout=12,stderr=subprocess.DEVNULL)
            else:
                out = subprocess.check_output(["node","convert.cjs",pack],input=data,timeout=55,stderr=subprocess.DEVNULL)
        except subprocess.SubprocessError:
            pass
        finally:
            del data
        with call("result/"+job, out):
            print("preview bytes",len(out),flush=True)
        del out
    except Exception as exc:
        print(type(exc).__name__,getattr(exc,"code",""),flush=True)
        time.sleep(5)
