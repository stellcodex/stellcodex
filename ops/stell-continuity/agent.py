import base64, hashlib, json, os, time, uuid, urllib.request as http
from cryptography.hazmat.primitives.serialization import load_pem_private_key
from pathlib import Path

KEY = load_pem_private_key((Path(os.environ["CREDENTIALS_DIRECTORY"])/"signing").read_bytes(),None)
HOST = "https://stellcodex.onrender.com/api/v1/stell-ai/continuity/"
class NoRedirect(http.HTTPRedirectHandler):
    def redirect_request(self,*args): return None
client=http.build_opener(http.ProxyHandler({}),NoRedirect())
def call(action,data=b""):
    header=f"{int(time.time())}:{uuid.uuid4().hex}"
    frame=f"stell-v1:{action}:{header}:{hashlib.sha256(data).hexdigest()}"
    sig=base64.b64encode(KEY.sign(frame.encode())).decode()
    req=http.Request(HOST+action,data,{"X-Stell-Proof":header+":"+sig,"Content-Type":"application/octet-stream"})
    with client.open(req,timeout=31) as r:
        if r.status==204: return
        raw=r.read(80001)
        if len(raw)>80000: raise ValueError()
        return json.loads(raw)

def chat(turns):
    if not 1<=len(turns)<=9: raise ValueError()
    messages=[{"role":"system","content":"Sen Stell AI asistanısın. Türkçe ve kısa yanıt ver. Yetkin sadece sohbet. Araç veya dosya erişimin yok. Bilmediğini uydurma."}]
    for i,t in enumerate(turns):
        if not isinstance(t,str) or len(t)>8000: raise ValueError()
        messages.append({"role":"user" if i%2==0 else "assistant","content":t})
    from stell_technical import technical
    answer = technical(turns[-1])
    if answer:
        return answer
    data=json.dumps(dict(model="qwen2.5:1.5b",messages=messages,stream=False,keep_alive="10m",options=dict(num_ctx=4096,num_predict=192,num_thread=2,temperature=0.1))).encode()
    with client.open(http.Request("http://127.0.0.1:11435/api/chat",data,{"Content-Type":"application/json"}),timeout=35) as r:
        obj=json.loads(r.read(65536))
    if not obj.get("done") or obj.get("done_reason")=="length": raise ValueError()
    return obj["message"]["content"].strip()

if __name__=="__main__":
    while True:
        try:
            job=call("next")
            if not job: continue
            key=uuid.UUID(hex=job["id"]).hex
            try: answer=chat(job["turns"])
            except Exception: answer=""
            call("finish/"+key,answer.encode())
            print("completed" if answer else "no answer",flush=True)
        except Exception as exc:
            print(type(exc).__name__,getattr(exc,"code",""),flush=True)
            time.sleep(8)
