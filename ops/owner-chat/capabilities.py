import os,time,re,json
from pathlib import Path

PROJECT = ("StellCodex, üretimde maliyetleri düşürmek ve mühendislik kararlarını tutarlı hale getirmek için geliştirilen bir platformdur. "
           "Stell AI karar desteği sağlar, Orchestra iş akışlarını yürütür. "
           "Enjeksiyon kalıbı tasarımı ve seri üretim süreçlerinin iyileştirilmesi başlıca uygulama alanlarıdır.")

LABELS={'backend':'Backend','worker':'Worker','orchestra':'Orchestra','stellai':'Stell AI',
        'minio':'MinIO','postgres':'PostgreSQL','qwen':'Qwen','redis':'Redis'}
WORDS={'postgres':'postgres|veritabani|veri tabani','worker':'worker|is kuyrugu','qwen':'qwen|ollama|model',
       'stellai':'stell ai|stellai','backend':'backend|arka uc','orchestra':'orchestra','minio':'minio','redis':'redis'}
STATES={'ok':'sağlıklı','down':'çalışmıyor','bad':'sağlık kontrolü başarısız','missing':'konteyner bulunamadı',
        'starting':'başlatılıyor','running':'çalışıyor, sağlık testi yok','unknown':'ölçüm yok'}

def normalize(text):
    import unicodedata
    text=unicodedata.normalize("NFKD",text.casefold().replace("ı","i"))
    return " ".join(re.findall("[a-z0-9]+","".join(c for c in text if not unicodedata.combining(c))))

def wants_status(text):
    if text.startswith("/"): return text.casefold()=="/durum"
    q=normalize(text)
    if re.fullmatch(r"(?:merhaba |selam )?(?:stell ai |stell |bot )?(?:nasilsin|ne haber|naber|iyi misin)",q): return False
    if re.search(r"\b(telefonum|bilgisayarim|laptop|araba|evim|sindirim|egitim|okul|saglik sistem|isletim sistemi)",q): return False
    topic=re.search(r"\b(sistem|sunucu|server|makine|makina|altyapi|sitemiz|bot|uygulama|servis|hizmet|aws|docker|konteyner|stellcodex|panel|kaynak|ram\b|ramimiz|ramde|ramden|rami|ramda|ramler|hafiza alan|belle|disk|depolama|cpu|islemci|yuk\b|alanimiz|bos alan|bos yer|"+'|'.join(WORDS.values())+")",q)
    signal=re.search(r"\b(durum|nasil|saglik|yer kal|yuzde|kalan|harci|yorul|cokme|uygun|tikan|yuklen|stabil|yuklu|tarafinda|sorunsuz|denetle|terslik|aksiyor|bir sey var|var mi|bitti|performans|ne halde|cevaplam|yukunu|kontrol|incele|bak|tara|goster|rapor|analiz|calis|ayakta|yavas|agir|yeter|yogun|normal|sorun|sikinti|problem|hata|ariza|aksak|risk|kritik|uyari|kalan|kaldi|kac|ne kadar|ne durumda|kullan|tuket|dolu|doldu|doluyor|bos|musait|zorlan|coktu|kapali|acik|iyi|yolunda|yuksek|aktif|cevap ver|yanit ver|erisim|kesinti|son durum|yer var|saglam|patla|duzeldi|yuk altinda)",q)
    if re.search(r"\b(nedir|ne demek|nasil (kur|yap|calisir|yaz|ogren)|ornek kod|kod yaz|tanimla)",q): return False
    if re.search(r"\b(benim|hayatimda|yemek|odevim|evde|kodumda|arabam|sagligim)",q) and not topic: return False
    if re.search(r"\b(herhangi bir sorun|sorun var mi|bir problem var mi)",q) and not topic and len(q.split())>7: return False
    if re.fullmatch(r"(peki |ya )?(ram|bellek|disk|cpu|islemci|redis|worker|backend|postgres|postgresql|qwen|minio|orchestra|sunucu|sistem)( ya| peki| ne alemde| ne durumda| iyi mi)?",q): return True
    if topic and (signal or q in ('ram','cpu','disk','bellek','sunucu','servisler','sistem','sistem yuku')): return True
    return bool(re.search(r"\b(her sey yolunda|hersey yolunda|her sey duzgun|bir problem goruyor musun|bir sikinti goruyor musun|bir sorun var|durumumuz nasil|ters giden bir sey|herhangi bir ariza|sorunlu bir servis|bir seyler ters|genel durum|durum nasil|her sey iyi mi|bir terslik var mi|her sey calisiyor mu|ne kadar bos yer|nerede sorun var|bir aksilik var mi|yolunda mi|calismayan servis|hangi servis|ne kadar bos alan|ne durumdayiz|sorun var mi|sikinti var mi|problem var mi|hata var mi|aksaklik var mi|her sey normal|ne kadar yer kaldi|durum raporu|bir sorun goruyor musun)\b",q) and len(q.split())<=12)

def measure():
    import shutil
    ram=disk=load=None
    try:
        m={r.split(':')[0]:int(r.split()[1]) for r in Path('/proc/meminfo').read_text().splitlines() if r.startswith(('MemAvailable:', 'MemTotal:'))}
        ram=m['MemAvailable']/1048576,m['MemTotal']/1048576
    except (OSError,KeyError,ValueError): pass
    try:
        d=shutil.disk_usage('/')
        disk=d.free/2**30,d.total/2**30
    except OSError: pass
    try: load=(*os.getloadavg()[:2],os.cpu_count() or 1)
    except OSError: pass
    snap=None
    try:
        data=json.loads(Path('/run/stell-health/status.json').read_text())
        age=time.time()-data['time']
        if 0<=age<=90: snap=data
    except (OSError,ValueError,TypeError,KeyError): pass
    return ram,disk,load,snap

def status(text="/durum"):
    q=normalize(text)
    ram,disk,load,snap=measure()
    alarms=[]
    gaps=[]
    notes=[]
    metrics={}
    for k,desc,pair in [('ram','Kullanılabilir RAM',ram),('disk','Boş disk alanı',disk)]:
        if not pair or pair[1]<=0:
            gaps.append(desc)
            continue
        avail,total=pair
        pct=100*avail/total
        metrics[k]=f"{desc} {avail:.1f} / {total:.1f} GiB (%{pct:.0f} kullanılabilir)."
        if pct<15:
            alarms.append(('Kritik düzeyde az ' if pct<5 else 'Az ')+('RAM' if k=='ram' else 'disk alanı')+f" kaldı (%{pct:.1f}).")
    if load:
        one,five,n=load
        metrics['cpu']=f"{n} vCPU için 1 ve 5 dakikalık yük ortalamaları {one:.2f} ve {five:.2f}."
        if five>=n: alarms.append("5 dakikalık yük işlemci sayısına ulaştı veya aştı. İşler bekliyor olabilir.")
        elif one>=n: alarms.append("Son dakikada yük yükseldi. Biraz sonra tekrar ölç.")
    else: gaps.append("işlem yükü")
    rows=[]
    services=(snap or {}).get('services',{})
    healthy=0
    if not services:
        gaps.append("güncel konteyner verileri")
    else:
        for key,label in LABELS.items():
            item=services.get(key,{})
            state=item.get('state','unknown')
            reading=STATES.get(state,'ölçüm yok')
            if state=='ok': healthy+=1
            elif state in ('bad','down','missing','starting'): alarms.append(f"{label} {reading}.")
            elif state=='running' and key not in ('redis','qwen'): gaps.append(label+' sağlık testi')
            elif state not in STATES or state=='unknown': gaps.append(label)
            used,limit=item.get('used'),item.get('limit')
            if state not in ('down','missing'):
                if limit==0: alarms.append(label+" bellek eşiği tanımlı değil.")
                elif used is None or limit is None: gaps.append(label+" bellek bilgisi")
                elif used>=0.9*limit: alarms.append(f"{label} bellek kullanımını kontrol et ({used}/{limit} MiB).")
            if used is not None and limit: reading+=f" • {used}/{limit} MiB"
            if text.casefold()=="/durum" or re.search(r"\b(servis|hizmet|konteyner|docker|detay|ayrinti|tek tek|hangi|en cok|"+WORDS[key]+")",q):
                rows.append(f"{label} — {reading}")
        notes.append(f"{healthy} konteyner sağlık testini geçti.")
        running=[LABELS[k] for k in ('qwen','redis') if services.get(k,{}).get('state')=='running']
        if running:
            notes.append(" ve ".join(running)+" çalışıyor. Uçtan uca test yapılmadı.")
    if snap:
        for key,problem,missing in [('model','Qwen modeli listede bulunamadı.','model listesi'),('panel','Panelin sohbet servisi aktif değil.','panel sohbet servisi')]:
            if snap.get(key) is False: alarms.append(problem)
            elif snap.get(key) is None: gaps.append(missing)
        if snap.get('model') and re.search('model|qwen|ollama|stell ai',q): notes.append("Qwen 1.5B listede. Yanıt üretimi sınanmadı.")
        if snap.get('panel') and 'panel' in q: notes.append("Panelin sohbet süreci aktif. Web üzerinden yanıt kontrolü yapılmadı.")
    if not snap: gaps.append("model ve panel")
    if re.search(r"\b(dun|gecen|gecmis|bugun|saatte|neden|sebep|niye|yavas|503|log|kuyruk|gecikme|yanit|cevap|kredi|maliyet|fatura|kesinti)",q):
        notes.insert(0,"Bu anlık ölçümle geçmiş olayları, maliyeti veya sorunun nedenini doğrulayamam.")
    if re.search(r"\b(yuzde|cpu|islemci)",q): notes.append("Yük ortalaması CPU yüzdesi değildir.")
    if re.search(r"\b(baslat|kapat|sil|durdur|degistir|duzelt|temizle)",q): notes.insert(0,"Yalnızca ölçüm yaptım, sistemi değiştirmedim.")
    if re.search(r"\b(sil|kapat|durdur|yeniden baslat|guncelle|temizle|degistir|yukselt|dusur|restart|duzelt)",q) and not any("değiştirmedim" in note for note in notes):
        notes.insert(0,"Yalnızca ölçüm yaptım, sistemi değiştirmedim.")
    first="Dikkat! "+" ".join(alarms) if alarms else ("Kontrol eksik." if gaps else "İzlenen kaynaklarda ve servis kontrollerinde sorun görünmüyor.")
    if gaps: first+=" Doğrulayamadım — "+", ".join(gaps)+"."
    order=[k for k,pat in [('disk','disk|depolama|bos alan|yer kaldi'),('cpu','cpu|islemci|yuk'),('ram','ram|belle')] if re.search(pat,q)]
    if re.search(r'\b(en cok|en fazla)',q):
        values=[(i['used'],LABELS[k]) for k,i in services.items() if k in LABELS and 'used' in i]
        if values:
            value,label=max(values)
            notes.insert(0,f"Ölçülen konteynerlerde en yüksek RAM kullanımı {label} ({value} MiB).")
    if text.casefold()!="/durum" and not re.search(r"\b(detay|ayrinti|tek tek|hangi|liste|hepsi|servis|konteyner|docker|sistem|sunucu)",q) and not alarms and not gaps:
        if len(order)==1:
            metrics={order[0]:metrics[order[0]]}
        if rows or order:
            notes=[n for n in notes if "konteyner sağlık" not in n and "Uçtan uca" not in n]
    stamp=time.strftime("%d.%m %H:%M:%S",time.gmtime(time.time()+10800))+" TSİ"
    if snap: stamp+=f" • Servis ölçümü {int(time.time()-snap['time'])} sn önce"
    return "\n".join([first]+[metrics[k] for k in dict.fromkeys(order+list(metrics)) if k in metrics]+notes+rows+[stamp])
