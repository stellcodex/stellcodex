"""Deterministic text-only engineering helpers. Unsupported prompts fall through."""
import re
from decimal import Decimal as D, localcontext

NUM=r"(\d{1,10}(?:[,.]\d{1,6})?)"
UNIT=r"(µm|μm|um|mikron|mm|cm|m|inç|inch|in)"
MM={k:D(v) for k,v in {"µm":"0.001","μm":"0.001","um":"0.001","mikron":"0.001","mm":"1","cm":"10","m":"1000","inç":"25.4","in":"25.4","inch":"25.4"}.items()}

def number(s):
    return D(s.replace(",","."))

def fmt(x):
    s=format(x,"f")
    return (s.rstrip("0").rstrip(".") if "." in s else s).replace(".",",")

def technical(text):
    q=" ".join(text.rsplit("\nKullanıcı: ",1)[-1].replace("İ","i").replace("I","ı").lower().split())
    if len(q)>320: return
    q=re.sub(r"[.!? ]*(?:kısa cevap ver|kısaca açıkla|kısa yanıt ver)$","",q.rstrip(".!? ")).rstrip(".!? ")
    if re.fullmatch(r"(?:bir makine parçasının |bir parçanın )?teknik (?:resimde|resminde|çizimde|çizimlerde|resimlerde) (?:ölçü birimi|birim|ölçü birimleri) (?:neden|niçin|ne için) (?:belirtilir|önemli|önemlidir|yazılır|gereklidir)",q):
        return ("Ölçü birimi, parçanın hangi büyüklükte üretileceğini ve kontrol edileceğini belirler. "
                "Örneğin 10 mm ile 10 cm arasında 10 kat fark vardır. Birim belirsizse çizimin genel notlarını kontrol edin ve üretimden önce tasarımcıdan doğrulama alın.")
    if re.fullmatch(r"(?:bir makine parçasında )?(?:çap (?:ile|ve) yarıçap|yarıçap (?:ile|ve) çap) arasındaki (?:ilişki|ilişkiyi|ilişki nedir|ilişkiyi açıkla|fark nedir)",q):
        return "Çap, yarıçapın iki katıdır (d = 2r). Yarıçap çapın yarısıdır (r = d/2). Örneğin çap 20 mm ise yarıçap 10 mm olur."
    with localcontext() as ctx:
        ctx.prec=60
        m=re.fullmatch(NUM+r"\s*"+UNIT+r"\s*(?:kaç|=|→)\s*"+UNIT+r"(?:dir|dır| eder)?",q)
        if m:
            a,src,dst=m.groups()
            value=number(a)*MM[src]/MM[dst]
            rounded=value.quantize(D("0.000000001"))
            return f"{fmt(number(a))} {src} "+("= " if rounded==value else "≈ ")+f"{fmt(rounded)} {dst}"
        m=re.fullmatch(r"(?:ø|çap )?\s*"+NUM+r"\s*(?:mm\s*)?(?:±|\+/-)\s*"+NUM+r"\s*mm(?:\s+(?:tolerans|ölçü))?\s*(?:sınırları|alt ve üst sınırlar|aralığı|limitleri)(?: nedir)?",q)
        if m:
            a,b=map(number,m.groups())
            if b>a: return "Alt sınır negatif çıkar. Ölçü türünü ve toleransı doğrulayın."
            return f"Alt sınır {fmt(a-b)} mm, üst sınır {fmt(a+b)} mm. Toplam tolerans {fmt(2*b)} mm."
        m=re.fullmatch(NUM+r"\s*[x×*]\s*"+NUM+r"\s*[x×*]\s*"+NUM+r"\s*mm (?:dolu )?(?:blok|bloğun|dikdörtgenler prizması|dikdörtgenler prizmasının) hacmi(?: nedir| kaç cm3| kaç cm³)?",q)
        if m:
            a,b,c=map(number,m.groups())
            if not min(a,b,c): return "Üç boyut da pozitif olmalı."
            v=a*b*c
            return f"Dikdörtgen prizma için {fmt(a)} × {fmt(b)} × {fmt(c)} = {fmt(v)} mm³ = {fmt(v/1000)} cm³."
        m=re.fullmatch(NUM+r"\s*mm (?:çaplı )?(?:delik|delik çapı) (?:ve )?"+NUM+r"\s*mm (?:çaplı )?mil (?:arasındaki )?(?:çapsal )?(?:boşluk|boşluğu|farkı)(?: nedir)?",q)
        if m:
            a,b=map(number,m.groups())
            if min(a,b)<=0: return "Çaplar pozitif olmalı."
            d=a-b
            return ("Nominal çap farkı sıfır." if d==0 else f"Nominal çapsal {'boşluk' if d>0 else 'sıkılık'} {fmt(abs(d))} mm.")+" Gerçek geçme için iki ölçünün toleransları gerekir."
    return None
