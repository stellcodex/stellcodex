import json, os, pwd, re, socket, struct, threading, uuid
from pathlib import Path
import gateway
from capabilities import PROJECT, status, wants_status, normalize

class Central:
    def __init__(self,path):
        if not path.is_file(): raise RuntimeError("Missing shared database")
        self.engine=gateway.Conversations(path)
        self.engine.project=PROJECT+"\n"+self.engine.project
        self.memory=self.engine.memory
        with self.memory.connect() as db:
            [(self.web,self.telegram,self.sid)]=db.execute("select web,telegram,active from link").fetchall()
        self.lock=threading.Lock()

    def chat(self,user,message,sid):
        if user!=self.web: raise ValueError("Owner changed")
        return self.process(message,False)

    def from_bot(self,uid,message):
        if type(uid)!=int or uid!=self.telegram: raise ValueError("Pairing mismatch")
        return self.process(message,True)

    def process(self,message,bot):
        if not isinstance(message,str) or not message.strip() or len(message)>8000:
            raise ValueError("Message")
        text=message.strip()
        if not self.lock.acquire(timeout=4): raise BlockingIOError()
        try:
            def result(reply):
                return dict(reply=reply,session_id=self.sid,model="stell-control")
            if gateway.sensitive(text) or re.search(r"\b\d{6,}:[\w-]{25,}",text):
                return result("Gizli bilgi algılandı. Mesaj kaydedilmedi.")
            q=normalize(text)
            if text=="/yeni":
                fresh=uuid.uuid4().hex
                with self.memory.connect() as db:
                    db.execute("insert into sessions values(?,?)",(self.web,fresh))
                    db.execute("update link set active=?",(fresh,))
                self.sid=fresh
                return result("İki kanal için yeni sohbet başladı. Kayıtlı bilgiler ve arşiv korundu.")
            if text in ("/yardım","/help","/start"):
                return result("Web ve Telegram ortak hafıza kullanıyor. /son, /durum, /proje, /hatırla bilgi, /hafıza, /unut ID, /yeni")
            if text=="/son" or (not text.startswith('/') and q in ('en son ne konustuk','nerede kalmistik','son mesajim neydi','son konusmamiz neydi')):
                with self.memory.connect() as db:
                    row=db.execute("select prompt,reply from turns where owner=? order by id desc limit 1",(self.web,)).fetchone()
                return result("Son kayıtlı sohbet\nSen — "+row[0][:1200]+"\nStell — "+row[1][:1400] if row else "Henüz kayıtlı sohbet yok.")
            if wants_status(text): return result(status(text))
            if text=="/proje" or q in ("stellcodex nedir","stellcodex projesini anlat"): return result(PROJECT)
            if not text.startswith('/'):
                match=re.fullmatch(r"(?:bunu hatırla|şunu hatırla|aklında tut)\s*:\s*(.+)",text,re.I|re.S)
                if match: text="/hatırla "+match[1]
                elif q in ('benim hakkimda ne biliyorsun','neleri hatirliyorsun','hafizanda ne var'): text="/hafıza"
                else: text=re.sub(r"^STELL-\d{3,10}\s+doğrulama testi[.!:]\s+(?=[^/\s])","",text,flags=re.I)
            if bot and text.startswith("/") and not (text=="/hafıza" or text.startswith(("/hatırla ","/unut "))):
                return result("Bu işlem Telegram’da kapalı. /yardım")
            if text=="/hafıza-sil ONAY":
                return result("Bu işlem iki kanalı etkiler. Silmek için web panelinden /ortak-hafıza-sil ONAY yaz.")
            if not bot and text=="/ortak-hafıza-sil ONAY":
                fresh=uuid.uuid4().hex
                with self.memory.connect() as db:
                    for table in ("turns","facts","sessions"):
                        db.execute("delete from "+table+" where owner=?",(self.web,))
                    db.execute("insert into sessions values(?,?)",(self.web,fresh))
                    db.execute("update link set active=?",(fresh,))
                self.sid=fresh
                return result("Ortak hafıza silindi. Eski yedekler bu işleme dahil değil.")
            if len(text)>2500: return result("Mesajı 2500 karaktere kadar kısalt.")
            self.engine.timeout=75 if bot else 40
            return self.engine.chat(self.web,text,self.sid)
        finally:
            self.lock.release()

def listen(server,core):
    while True:
        conn,_=server.accept()
        with conn:
            try:
                _,uid,_=struct.unpack("3i",conn.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))
                if uid!=pwd.getpwnam("stell-telegram").pw_uid: continue
                conn.settimeout(4)
                sender,msg=json.loads(conn.makefile("rb").readline(65537))
                data=core.from_bot(sender,msg)
            except Exception as exc:
                print("Bridge error",type(exc).__name__,flush=True)
                data=dict(session_id=None,reply="İstek tamamlanamadı. Biraz sonra tekrar dene.")
            try: conn.sendall(json.dumps(data,ensure_ascii=False).encode()+b"\n")
            except OSError: pass

if __name__=="__main__":
    if not os.getenv("STELLCODEX_PLATFORM_OWNER_EMAIL","").strip(): raise SystemExit("Owner missing")
    os.umask(0o077)
    gateway.SYSTEM+=" Türkçe, kısa ve doğrudan cevap ver. Web ve Telegram ortak hafızayı kullanır. Canlı veri uydurma. /durum ile ölçüm alınır."
    gateway.CHAT=Central(Path(os.environ["STATE_DIRECTORY"])/"shared.sqlite3")
    server=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM)
    server.bind("\0stell-owner-chat-v1")
    server.listen(4)
    threading.Thread(target=listen,args=(server,gateway.CHAT),daemon=True).start()
    gateway.ThreadingHTTPServer(("127.0.0.1",7077),gateway.Handler).serve_forever()
