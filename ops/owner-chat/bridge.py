import os, sys, json, time, secrets, getpass, re, subprocess, tempfile
from pathlib import Path
from urllib.request import Request, build_opener, ProxyHandler, HTTPRedirectHandler
from urllib.error import HTTPError

class Direct(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None

def call(token, method, **params):
    req=Request("https://api.telegram.org/bot"+token+"/"+method,
                json.dumps(params).encode(), {"Content-Type":"application/json"})
    with build_opener(ProxyHandler({}), Direct()).open(req, timeout=38) as r:
        response=json.load(r)
    if not response.get("ok"):
        raise ValueError()
    return response["result"]

def updates(token, offset):
    return call(token,"getUpdates",offset=offset,timeout=22,limit=10,allowed_updates=["message"])

def private(update):
    m=update.get("message",{})
    sender=m.get("from",{})
    peer=m.get("chat",{})
    uid=sender.get("id")
    if (sender.get("is_bot") is False and type(uid) is int and uid>0
        and peer.get("id")==uid and peer.get("type")=="private"):
        return uid,m.get("text","").strip()
    return None,""

def pair():
    path=Path("/etc/stell-telegram.json")
    if not sys.stdin.isatty() or os.getuid()!=0 or path.exists():
        raise SystemExit("Etkileşimli sudo oturumu gerekli veya zaten eşleştirilmiş.")
    token=getpass.getpass("BotFather tokenini gizli olarak girip Enter'a bas: ").strip()
    if not re.fullmatch(r"[0-9]+:[A-Za-z0-9_-]+",token):
        raise SystemExit("Token biçimini kontrol et.")
    if call(token,"getMe")["username"].lower()!="stellcodexai_bot":
        raise SystemExit("Bot adı eşleşmedi.")
    if call(token,"getWebhookInfo").get("url"):
        raise SystemExit("Mevcut webhook bulundu. Ayarlar değiştirilmedi.")
    code=secrets.token_hex(8)
    print("5 dakika içinde @StellCodexAI_bot özel sohbetine yalnızca bu kodu gönder:",code,flush=True)
    end=time.monotonic()+300
    offset=0
    while time.monotonic()<end:
        for u in updates(token,offset):
            offset=u["update_id"]+1
            uid,text=private(u)
            if uid and text==code and time.monotonic()<end:
                with tempfile.NamedTemporaryFile(mode="w",dir="/etc") as f:
                    json.dump(dict(token=token,owner=uid,offset=offset),f)
                    f.flush()
                    os.link(f.name,path)
                subprocess.run(["systemctl","enable","--now","stell-telegram.service"],check=True)
                print("Eşleştirme tamamlandı. Bota Merhaba yaz.")
                return
    raise SystemExit("Kodun süresi doldu. Yeniden başlat.")

def answer(engine, owner, text, sid):
    import socket,struct,pwd
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as conn:
            conn.settimeout(95)
            conn.connect("\0stell-owner-chat-v1")
            pid,uid,gid=struct.unpack("3i",conn.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))
            if uid!=pwd.getpwnam("stell-owner-chat").pw_uid:
                raise PermissionError()
            conn.sendall(json.dumps([owner,text]).encode()+b"\n")
            data=json.loads(conn.makefile("rb").readline(65537))
            return data["reply"],data["session_id"]
    except Exception as e:
        print("central",type(e).__name__,flush=True)
        return "Ortak sohbet servisine ulaşılamadı. Biraz sonra tekrar dene.",sid

def serve():
    state=Path(os.environ["STATE_DIRECTORY"])
    engine=None
    cfg=json.loads((Path(os.environ["CREDENTIALS_DIRECTORY"])/"bot").read_text())
    token,owner=cfg["token"],cfg["owner"]
    checkpoint=state/"cursor"
    offset,sid=json.loads(checkpoint.read_text()) if checkpoint.exists() else (cfg["offset"],None)
    delay=3
    while True:
        try:
            for u in updates(token,offset):
                uid,text=private(u)
                if uid==owner and text:
                    reply,sid=answer(engine,owner,text,sid)
                    for i in range(0,len(reply),2000):
                        call(token,"sendMessage",chat_id=owner,text=reply[i:i+2000],protect_content=True)
                offset=u["update_id"]+1
                tmp=state/"next"
                tmp.write_text(json.dumps([offset,sid]))
                tmp.replace(checkpoint)
            delay=3
        except Exception as exc:
            print("telegram",type(exc).__name__,getattr(exc,"code",0),flush=True)
            time.sleep(delay)
            delay=min(90,delay*2)

if __name__=="__main__":
    try:
        if sys.argv[1:]==["pair"]: pair()
        else: serve()
    except Exception as exc:
        raise SystemExit("Stell Telegram hatası "+type(exc).__name__+" "+str(getattr(exc,"code",""))) from None
