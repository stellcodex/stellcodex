# 01 — Planlananlar

**Durum:** aday hedefler; kaynak tahsisi, sipariş, deploy veya harcama onayı değildir.

## Hedef oluşturma protokolü

Kullanıcı doğal dilde hedefini söyler. Stell AI, hedefi bağımsız ID ve küçük test edilebilir özelliklere böler. [ROADMAP.md](ROADMAP.md) içinde tek `stellnext-goals` bloğu hedef otoritesidir; tablodaki özetler bu blokla birlikte güncellenir.

Her hedef kaydı:

| Alan | Zorunlu içerik |
|---|---|
| id / title | G-001 gibi benzersiz ID, somut sonuç |
| status | PLANNED, IN_PROGRESS veya COMPLETED; klasörle aynı |
| priority / owner | P0/P1/P2, sorumlu rol; başlatmada gerçek sorumlu atanır |
| modules / dependencies | etkilenen modüller, önkoşul hedef ID'leri (döngü yok) |
| outcome / scope | kullanıcı değeri, kapsam ve yapmayacağı iş |
| criteria | benzersiz C01... ID, kind, test; en az bir runtime kriteri |
| active / completion | başlamada veya bitirmede eklenen metadata, [aktif defteri](../02_DEVAM_EDENLER/README.md) ve [kapanış defteri](../03_TAMAMLANANLAR/README.md) |

## Definition of Done (DoD)

Her hedef için en az bir gerçek yürütme/işleyen davranış kanıtı ve ilgili güvenlik, sözleşme, erişilebilirlik, maliyet ve geri alma kriterleri. Her kriter gözlemlenebilir, eşik ve ortamı belirtir. Test fixture gerçek bir uygulama/izole çalışan hedefi test edebilir; sadece mock/doküman veya ekran görüntüsü canlı sağlık kanıtı değildir. İlgili P0 kurallarının ihlali/belirsizliği kapanışı bloke eder. Başlatmadan önce bağımlılık, etki, bütçe, owner ve geri alma planı onaylanır.

Örnek (yol haritasında yer alan gerçek aday hedef):
- G-005 — StellCAD Convert MVP
- Değer: izinli DXF/STEP dosyasını yükle, önizle, dönüştür, loss raporu ile indir.
- C01 runtime: bağımsız staging'de 30 altın fixture, her biri kabul toleransında.
- C02 security: cross-tenant erişimi reddet; worker kesilirse diğer modül SLO içinde.
- C03 business: p95 maliyet ölç, en az 3 ödeme niyeti ve bütçe onayı.
- Release: lisans, rollback ve ürün onayı; production yayını ayrı gate.

Planlanan hedefi başlatmak: sahibin onayı ve bağımlılıklar tamamlandığında **aynı ID ve kriterleri koruyarak** kayıt ROADMAP bloğundan aktif dosyanın bloğuna taşınır; durum IN_PROGRESS, active metadata eklenir. Tablodaki özet tarihçeyi koruyabilir ancak source of truth makine kayıtlarıdır. GitHub PR + audit şart. Bir ID iki yerde bulunamaz.
