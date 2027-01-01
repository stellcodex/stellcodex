import re

# Strict Turkish arithmetic for owner chat. Never evaluate arbitrary expressions.
def exact_reply(text, previous=""):
    q=" ".join(text.rsplit("\nKullanıcı: ",1)[-1].replace("İ","i").lower().split())
    if len(q)>180: return None
    q=re.sub(r"[.!? ]*(?:sadece|yalnızca) (?:sayıyı|sayı|sonucu) yaz[.!? ]*$","",q)
    q=re.sub(r"^(?:sadece |yalnızca )?","",q).rstrip(".!? ")
    m=re.fullmatch(r"(-?[0-9]{1,9})\s*(kere|çarpı|artı|eksi|[+*×x-])\s*(-?[0-9]{1,9})(?:\s*(?:kaç|kaçtır|nedir|eder|kaç eder|=|sonucunu yaz|sonucu))?",q)
    if m:
        a,op,b=m.groups()
    else:
        m=re.fullmatch(r"(?:önceki |son )?(?:sonuca|cevaba|cevabına|yanıta|yanıtına|sonuçtan|cevaptan|bundan) (-?[0-9]{1,9}) (ekle|çıkar)",q)
        if not m: return None
        if not re.fullmatch(r"-?[0-9]{1,18}",previous.strip()):
            return "Önceki sayısal sonuç net değil. Başlangıç sayısını yazar mısınız?"
        a=previous.strip()
        b,op=m.groups()
    a,b=int(a),int(b)
    return str(a+b if op in ("+","artı","ekle") else a-b if op in ("-","eksi","çıkar") else a*b)
