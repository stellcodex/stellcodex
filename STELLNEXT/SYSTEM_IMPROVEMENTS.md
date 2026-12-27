# Principal mimar katkıları — dayanıklılık, güvenlik ve büyüme

**Sürüm:** v1.0.0 · **Tarih:** 2026-12-27 · **Durum:** uygulanabilir öneri ve pilot eşikler; hepsi ayrı hedef/onay ve kanıt gerektirir.

## 1. Sıfır güven ve veri güvenliği

| Tehdit | Tasarım | Kabul ölçütü |
|---|---|---|
| Hesap ele geçirme | OIDC/OAuth2 Authorization Code + PKCE, ortak SSO; kısa erişim token, refresh rotation, cihaz oturumu iptali, MFA/passkey (özellikle owner) | token replay ve tenant sınırı testleri geçer; kayıp cihaz erişimi iptal |
| Yetki aşımı | Default deny RBAC: owner, operator, billing, developer, member, viewer; tenant + resource ownership ABAC; servis workload identity | negatif test: başka tenant dosya/job/ledger erişimi 403/404, audit |
| Dosya saldırısı | MIME/magic bytes, boyut/zip bomb/derinlik sınırı, karantina tarama, zararlı içerik ve makro izolasyonu | EICAR standart test dosyası, polyglot/zip bomb limit testi; no-exec/no-network sandbox |
| Kaynak tüketimi | token bucket: IP/account/tenant/capability, örnek 60 read/min, 10 job submit/min, 2 ağır job eş zamanlı/tenant; 429 + Retry-After | burst ve unfair tenant yük simülasyonu, diğer tenant SLO |
| Veri kaybı/ifşası | TLS, nesne ve DB için envelope AEAD şifreleme, ayrı anahtar/rotasyon, kısa signed URL, redaksiyon, TTL, cihaz cache silme | key rotation + eski yedek restore, erişim/TTL testi, özel logların public repo'ya yazılmaması |
| Tedarik zinciri | digest pin, lockfile, SBOM SPDX/CycloneDX, bağımlılık ve image scan, lisans allowlist/denetim, build attestation ve imzalı release | kritik sömürülebilir bulgu 0; onaylı risk kaydı; LGPL/GPL/diğer dağıtım yükümlülüğü teyidi |
| AI prompt injection | Girdi/dosya/evidence untrusted; tool allowlist, kapsamlı tool auth, çıktı sanitizasyonu, hiçbir metin yetkiyi arttıramaz; izinsiz AI eğitimi yok, secret görünmez | araç erişimine yönelik negatif prompt testleri, yazma/offline kapısı |
| Local-first cihaz | ajan kullanıcının seçtiği kök dizinle sınırlı; symlink/path traversal, UNC ve izin kontrolleri; outbound-only, paired cihaz anahtarı | izinsiz kök, başka disk ve symlink erişimi reddedilir |

Yüksek risk: sahibin 2. ayrı faktörü, işlem özeti, gerekçe, kapsam, süreli izin. Tek yönetici olduğu için ikinci insan zorunluluğu taklit edilmez; yönetici onay + bağımsız otomatik kontrol ve geri alma kanıtı. IAM OIDC ile kısa ömürlü, vault ve mevcut API anahtarları korunur. Yedek yazıcı silme/restore, restore reader yazma yetkisi alamaz. Şifreleme tek başına yedek değildir; offline key erişimi test edilir. Kişisel veri minimizasyonu, silme/export, yedek retention ve veri konumu mevzuat incelemesi release öncesi.

## 2. Gözlemlenebilirlik ve olay yönetimi

OpenTelemetry trace + JSON log + metrik; correlation_id/job_id/tenant opak hash + service/version/environment/event. Şifre, token, kullanıcı dosya içeriği, e-posta gibi PII varsayılan olarak loglanmaz. Metriklerde job/tenant ID label yok (kardinalite). Log retention örnek 30 gün, aggregate 90 gün, audit 1 yıl; gerçek maliyet ve mevzuata göre onay. STELL.AI salt okunur gözlemci; telemetri yoksa durum UNKNOWN, sağlıklı değil. ORCHESTRA liveness /health/live yalnız process, readiness /health/ready bağımlılık, startup /health/start; mevcut /api/v1/health ve /api/v1/stell/health korunur. Readiness'i public ayrıntılı konfigürasyon sızdırmadan expose et; dahili metrikler RBAC/TLS.

| SLI / alarm | Başlangıç hedefi | Uyarı ve aksiyon |
|---|---|---|
| API erişilebilirliği | aylık %99,9 (bakım dahil, tanımlı kritik endpoint) | SLO 14,4× burn 5 dk ve 1 saat penceresi P0; yavaş 6× burn 30 dk ve 6 saat P1 |
| API submit latency | p95 ≤ 500 ms, normal düşük yük | p95 > 1 s 5 dk P1; 2 s üstü sync isteği P0 policy |
| Job success | geçerli işler ≥ %99, iptal/validation ayrı | %95 altı 10 dk ve min 20 iş P1; DLQ > 0 uyarı |
| Queue age | p95 ≤ 60 s pilot, CAD sınıfına göre | en eski bekleyen > 5 dk 2 ölçüm; worker health ve scale cap kontrolü |
| Disk / RAM / CPU | %70 normal, ayrı worker limit | disk > %80 10 dk P1, > %90 P0; OOM/health fail P0; CPU > %85 10 dk scale incelemesi |
| Yedek | DB RPO 15 dk; nesne 60 dk; son tam restore ≤ 30 gün | RPO aşımı P0; kopya kaybı > 1 sa P1; restore drill gecikmesi release blok |
| Bütçe | günlük/aylık onaylı hard cap; tahmin ayrı | %50 bilgi, %80 uyarı, %100 yeni harcamayı durdur; ölçüm yoksa ücretli iş fail-closed |
| Kimlik | beklenmedik 401/403, brute force | 5 hatalı owner login/5 dk alarm ve rate limit; kullanıcıya güvenli oturum uyarısı |
| Telemetri | heartbeat her 1 dk | 3 aralık yok P1, kritik gözlem kaybı P0; status UNKNOWN |

Eşikler veriyle ayarlanır; olay severity P0/P1/P2, tek olay ID, dedup ve flap bastırma, incident sahibi, UTC zaman, kanıt/etki, recovery, postmortem. P0 web + izinli Telegram/push/e-posta; ACK yoksa onaylı ikinci kanal, yinelenen spam yok. Otomatik aksiyon sadece önceden yetkilendirilmiş sınırlı retry/izole worker yeniden başlatma gibi runbook'ta; canlı deploy veya IAM değişimi insan onayı olmadan yok.

## 3. Maliyet ve kararlılık

- Ana soyut servis minimal on-demand; ayrı CAD worker için uygun Spot tipi checkpoint + lease recovery, toleranslı işler Spot; kesintiye hassas base on-demand kapasite. Min=0 yalnız worker ve staging; ana DB/auth/AI sağlık hizmeti, RPO ve SLO korunmadan kısılamaz. Queue depth+oldest age autoscale, max worker ve CPU-dk/tenant/hard budget.
- Idle 15 dk pilot eşiği sonrası izinli worker kapatma; ilk iş warm-up, tahmini bekleme; cron ile uyandırma şart değil. Worker stop'ta drain + checkpoint. Üretim otomatik uyutma önce güvenilir workload ölçümü ve runbook.
- Hash dedup yalnız tenant sınırında; cache key giriş+options+engine digest; retention ve lifecycle ile warm/cold/archive. S3/MinIO object tier, restore ve egress fiyatı ölç; Drive ayrı yedek, hot job storage olarak zorlanmaz.
- Büyük dosya signed direct upload; CDN sadece paylaşıma izinli immutable output; geometry preview mesh LOD, thumbnail ve chunked download.
- Harcama tahmini ledger ile ölç; CPU/GPU second, storage GB-day, egress byte, model token; günlük ve aylık cap. Yeni IAM/resource/ödeme veya otomatik öğrenme sağlayıcıları ayrı yazılı onay. Fallback ücretsiz veya zaten yetkili değilse çalıştırma.

## 4. İlk 3 MVP: öncelik matrisi

Puanlar 1 düşük–5 yüksek (varsayım, pazar araştırması değil); hızlı gelir %35, mevcut uzmanlık/uyum %25, düşük risk ve maliyet %25, dağıtım hızı %15. Ağırlıklı puan = toplam (puan × ağırlık). Her pilot mevcut V10'a dokunmadan ayrı ürün/branch.

| Aday | Gelir | Uyum | Düşük risk | Hız | Ağırlıklı | Sıra |
|---|---:|---:|---:|---:|---:|---:|
| StellView 2D/3D + StellCAD Convert | 5 | 5 | 3 | 4 | 4,35 | 1 |
| StellView Doc temel PDF | 4 | 4 | 5 | 5 | 4,40 | 2* |
| StellMacros | 4 | 5 | 3 | 4 | 4,00 | 3 |
| Gelişmiş StellOffice | 3 | 3 | 3 | 2 | 2,85 | 4 |
| StellStudio AI/3D | 3 | 3 | 2 | 2 | 2,60 | 5 |
| StellGames | 2 | 2 | 2 | 2 | 2,00 | 6 |

*PDF puanı 4,40 ile numerik olarak birinci; CAD dönüştürme öne alınır çünkü sahibin kalıp/CAD tecrübesi ve mevcut hedef müşteri kanalına uyum stratejik tie-break (fark ≤ 0,10); birinci pilot müşteri talebi gelmezse PDF ilk sıraya geçer. Puan hesapları doğrulanır: CAD 4,35; Doc 4,40; Macros 4,00.

| Hızlı MVP | İlk kullanıcı sonucu | Pilot go/no-go (öneri) |
|---|---|---|
| CAD Convert | 1 giriş → STEP/DXF yükle → önizle/dönüştür → indir, loss/tolerance raporu | 30 altın fixture; kabul toleransında 30/30, 10 pilot kullanıcıdan 3 istekli ödeme, p95 maliyet bilinir |
| Doc | PDF birleştir/ayır/döndür/preview | 50 çeşitli fixture, 50/50 güvenli çıktı; 10 pilot kullanıcıdan 3 tekrar kullanım; işlem maliyeti kaydı |
| Macros | İzinli örnek VBA makrosunu statik tara, sandbox test ve imzalı paket | 10 doğrulanmış makro, 0 yetkisiz çalışma, en az 3 gerçek alıcı görüşmesi; lisans raporu |

Tutundurma: opt-in son işler, format preset, güvenli cihazlar arası resume, tek tık geri bildirim, hata sonrası açık iade/tekrar, kişiselleştirilmiş rehber; kullanıcıdan gizli telemetri yok. İlk değer süresi, başarı oranı, D7/D30 kohort tutundurma, ücretsiz → ücretli dönüşüm, katkı marjı ve churn izlenir. Pilot haftalık karar: devam / daralt / beklet; sahte satış veya sadece vanity metrik ile başarı sayma.

## 5. Kendi kendini denetleme

Makine-okunur meta: kural scope, ID, version, priority, doğrulama türü ve normalize policy constraints. Yerel validator [TOOLS](TOOLS/README.md) duplicate ID, overlap (ALL veya aynı modül), eşitlik/min/max çakışması, hedef ID tekrarları, bağımlılık döngüsü, kapanış metadatası ve P0 baseline değişimini fail-closed kontrol eder. Semantik doğal dil çakışması insan + STELL.AI incelemesi gerektirir; araç bunu bütünüyle çözemez. Çelişen öneri aktif kural olamaz. AI aylık kural yaşı/teknoloji review ve önceki kanıt karşılaştırması yapar; öneri PR'ı, etkilenen modül, maliyet, migration, test, rollback ve owner onayı. Kuralları kendiliğinden geçersiz kılamaz.

Hedef kapanışında kanıt zinciri: release commit → test sonucu → ortam → zaman → değişmez artifact hash → reviewer attestation. Kapanış bildirimi state transition event'i ile idempotent. Yerel audit dış artifact'i indirmez veya imzasını doğrulamaz; gerçek kaynak ve bağımsız gözden geçirme zorunlu. PR CI entegrasyonu G-001 için ayrı owner onayıyla [mevcut gate'e](TOOLS/README.md) eklenir. Gerçek CI sonucuna ve kapanış onayına kadar G-001 açık kalır; uygulama runtime'ı veya canlı kaynak değişmez.

## 6. Sahip için hızlı karar tablosu

| Risk | Varsayılan |
|---|---|
| Kural/test eksik, evidence UNKNOWN | STOP; iş açık kalsın |
| UI freeze veya P0 ihlal | STOP; scope dışı, insan eskalasyonu |
| Maliyet cap aşımı / provider yetkisi bilinmiyor | ücretli yürütme yok |
| Bozuk modül | izole kapat, diğerleri çalışsın; kuyruk ve ledger reconcile |
| Yedek geri yüklenemiyor | release durur; iki güven sınırında restore tatbikatı |
| Gelir özelliği kanıtsız | pilot et, maliyet ve dönüşümü ölç; garanti iddia etme |
