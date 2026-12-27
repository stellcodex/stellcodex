# STELLNEXT — Çekirdek mimari ve operasyon sözleşmesi

**Sürüm:** v1.0.0 · **Durum:** hedef mimari; uygulama, canlı test veya taşıma onayı değildir.

## 1. Sınırlar ve tek doğru kaynak

```mermaid
flowchart LR
  U[Kullanıcı / cihaz] --> UI[STELLCODEX · ince arayüz]
  UI --> API[ORCHESTRA · API ve durum]
  UI --> AI[STELL.AI · niyet ve denetim]
  AI --> API
  API --> DB[(PostgreSQL · işlem ve outbox)]
  API --> Q[(Redis · kuyruk)]
  Q --> W[İzole ürün worker havuzları]
  W --> DB
  W --> O[(Şifreli nesne depolama)]
  DB --> B[İmzalı ve şifreli yedek]
  O --> B
  B --> D[(Drive + ayrı S3/MinIO)]
  API --> T[Telemetri]
  W --> T
  T --> AI
  AI --> N[Web / Telegram / push / e-posta]
  G[GitHub stellcodex + infra] --> API
  G --> W
```

- GitHub: kod, ADR, sürüm, politika/kural, şema, IaC, immutable image digest, lisans raporu, kanıt özeti. Kullanıcı dosyası, üretim dump'ı, erişim tokenı ve şifre anahtarı Git'e konulmaz. Depo herkese açıksa operasyon kanıtı yalnız redakte özet ve opak kimlik içerir.
- PostgreSQL: tenant, iş durumu, iş akışı, entitlement, çift taraflı kredi defteri, outbox ve idempotency kaydı. Redis tek kalıcı state otoritesi değildir; kayıp olduğunda veritabanı outbox'tan yeniden kuyruklanır.
- Drive ve bağımsız S3/MinIO: şifreli, hash'li, sürümlü yedek. Aynı EC2 içindeki MinIO tek kopya değildir. Release manifesti imzalı ve dış kopyalıdır.
- Gizli değerler KMS/secret manager veya şifreli offline kasada, anahtar kurtarma bilgisi ayrı güven sınırında; GitHub'da yalnız gizli değer referansı. GitHub erişimi için passkey/MFA ve offline kurtarma kodu.
- Ana EC2 (backend, Stell AI merkezi ve hafıza) ile CAD worker EC2 birbirinin diskine/doğrudan DB yönetimine erişmez; ayrı IAM rolleri, güvenlik grupları, ağ segmenti ve CPU/RAM sınırı. Render yalnız onaylı pasif kurtarma rotası; failover bütçe ve insan onayıyla. Gerçek IP/konfigürasyon kaynak envanteri PR ile doğrulanır; burada sabit IP yoktur.
- Mevcut V10 arayüzü ve çalışma kodu dokunulmaz. Aşağıdaki servis ve endpoint isimleri yeni API sürümü için sözleşme önerisidir; eski endpoint'lere dokunmadan adaptörle aşamalı geçiş, ayrı işlem.

## 2. Store-ready ürün izolasyonu

Her modül, gelecekte onaylanmış ürün deposu/klasöründe şu sözleşmeyi uygular:

```text
products/product-id/
  manifest.json        # ürün, sürüm, yetenek, bağımlılık, lisans, paket hedefleri
  domain/              # saf ürün iş mantığı (UI dışında)
  adapters/            # REST, event, SSO, kota ve depolama
  worker/              # kuyruk tüketicisi, kaynak sınırı
  client/              # bağımsız kullanıcı arayüzü
  packaging/           # web/PWA, mobil, masaüstü derleme tarifleri
  contracts/           # OpenAPI, JSON Schema, event ve örnekler
  tests/               # contract, güvenlik, yük, cihaz, kullanıcı akışı
```

Tek sürüm manifesti semver, capability ID, contract major, worker image digest, CPU/RAM/time limit, lisans ve platform uyumluluğunu bildirir. Bir ürünün arızası diğerine yayılmasın: ayrı kuyruk/worker havuzu, circuit breaker, timeout, tenant başına concurrency, kota, veri erişim alanı ve kill switch. Ortak SDK yalnız sözleşme/SSO/kota/telemetri; modüller birbirinin iç dosyasını import etmez. Bir ürün bağımsız web/PWA olarak çalışır; mobil/masaüstü paketleri mağaza inceleme ve platform politikalarına göre ayrı yayınlanır. Uygulama mağazasında lisans/ödeme kuralları geçmeden dağıtım yoktur.

| Domain | Modül ve pipeline | Kalite kapısı |
|---|---|---|
| Belge | StellView Doc: aç, önizle, sayfa işle, OCR, not, imzalama; StellOffice: belge/tablo/sunum import-export | Kaynak dosya korunur; biçim farkı ve form/font raporu; elektronik imza türü ve yerel mevzuat doğrulanmadan nitelikli imza iddiası yok |
| Dosya | StellExplorer/StellDrive: izinli yerel ajan, dosya ağaçları, chunk/hash sync, sürüm/çatışma, offline | Açık izin ve kapsam; local-first şifreli cache, hibrit sync, delta, ETag, tombstone; uyuşmazlıkta iki sürüm korunur |
| CAD 2D | StellView 2D/3D: DXF katman, ölçü, zoom, snap; 2D çizim ve görüntüleme | Altın DXF fixture, birim/ölçek/katman round-trip; tescilli CAD arayüzü kopyalanmaz |
| CAD 3D | StellCAD: OpenCASCADE/FreeCAD tabanlı BREP, STEP/IGES, STL/OBJ mesh, DXF 2D; kalıp yardımcıları, mesh→katı, resim→3D | Format/özellik uyumluluk matrisi, yüzey/katı toleransı, manifold, hacim ve bounding box; mesh dönüşümü doğası gereği kayıplı olabilir, kaynak korunur; Parasolid lisans bağımlılığı yok |
| Görsel | StellStudio: özgün Paint-benzeri hızlı işlemler, AI ile görsel üretimi, paylaşım | Metadata temizleme seçeneği, renk profili/çıktı çözünürlüğü, telif/izin, maliyet onayı |
| Oyun | StellGames: özgün Canvas/WebGL 2D/3D, mobil paket, SSO, bulut kayıt ve ortak kredi | Offline/çevrim içi kayıt sürümleme, anti-cheat, yaş/ebeveyn kontrolleri; CAD varlıkları için glTF/GLB, metre/Y-up gibi açık koordinat sözleşmesi ve lisans |
| Makro | StellMacros: kullanıcıya ait veya izinli SolidWorks VBA/CAD script üretimi, güvenlik taraması, imzalı paket, doğrulama ve satış | SolidWorks lisansı müşteride; benzersiz cihaz/versiyon uyumluluğu; sandbox/test fixture, imza, izin bildirimi; otomatik çalıştırma yok |

CAD dönüşümlerinde 'kayıpsız' yalnız doğrulanmış kaynak özellikleri korunuyorsa kullanılır; STEP ↔ IGES veya BREP → STL/OBJ için parametrik geçmiş, renk/topoloji/analitik yüzey kaybı raporlanır. Tolerans kullanıcı/ürün bazlı açıklanır. Resimden 3D tahmini ölçüler üretir; mühendislik üretimine geçmeden ölçü doğrulaması zorunludur. Kalıp/CNC çıktısı operatör onayı olmadan makineye gönderilmez.

## 3. API ve olay sözleşmesi

Yeni uçlar `/v1/` namespace altında, gateway üzerinden TLS ve scope kontrolüyle. OpenAPI/JSON Schema versiyonu repoda; breaking değişiklik yeni major, eski major için ilan edilmiş geçiş süresi. Idempotency-Key + canonical request hash, tenant ve capability ile unique; tekrar aynı sonucu, çelişen payload 409. Zaman UTC ISO-8601, kimlikler opak, hata biçimi RFC 9457 benzeri problem JSON (hassas ayrıntı yok). RBAC tenant doğrulaması her çağrıda sunucuda; client'tan gelen tenant bilgisine güvenilmez.

| API | Davranış |
|---|---|
| POST /v1/jobs | 2 saniyeyi aşabilecek işi kabul et; 202 + job_id/status_url/estimate; yetki, upload ve kota rezervasyonunu kontrol et |
| GET /v1/jobs/{id} | ORCHESTRA'dan state, ilerleme, hata kodu, sonuç referansı ve revision |
| POST /v1/jobs/{id}/cancel | Kooperatif iptal, idempotent; tamamlanmış işi geri almaz |
| GET /v1/jobs/{id}/events | SSE, yeniden bağlanmada Last-Event-ID; polling fallback |
| POST /v1/files/uploads | Kısa ömürlü, tenant sınırlı signed multipart upload; karantina taraması sonrası iş kabulü |
| POST /v1/share | Yetkili dosya için süreli/iptal edilebilir bağlantı; herkese açık varsayılan yok |
| POST /v1/ai/intent | AI önerisi, risk, onay gereksinimi, tahmini maliyet; ORCHESTRA'ya yalnız doğrulanmış komut |
| GET /v1/quota | Ayrı ürün ve ortak cüzdan bakiyesi; sadece kendi tenant'ı |

Örnek, konsept sözleşme (gerçek servis adresi veya sır içermez):

```json
{
  "schema_version": "1.0",
  "capability": "cad.convert",
  "inputs": [{"file_id": "file_demo_001", "format": "STEP"}],
  "options": {"output_format": "STL", "tolerance_mm": 0.1},
  "client_request_id": "demo-001"
}
```

```json
{
  "job_id": "job_demo_001",
  "status": "QUEUED",
  "status_url": "/v1/jobs/job_demo_001",
  "revision": 1,
  "credit_reservation": {"units": 3, "currency": "credit"}
}
```

Olay envelope: event_id, event_type (job.completed.v1 vb.), schema_version, occurred_at, tenant_id, aggregate_id, revision, correlation_id, trace_id, payload (dosya gövdesi yok). Producer transaction ile state+outbox yazılır; relay Redis'e yayınlar. Consumer inbox/dedup ve revision kontrolü; sıra dışı event tekrar okunur. Webhook signature, timestamp/replay penceresi, egress allowlist ve backoff. En az bir kez teslim; 'exactly once' iddiası yerine idempotent etkiler ve reconciliation.

## 4. Donmayan arayüz ve görev durum makinesi

**2 saniyeden uzun sürebilecek** CAD, PDF/Office, AI, görsel→3D, ağır oyun varlığı vb. işlemler Redis/Worker kuyruğunda. Belirsiz süreli işi de async seç. API p95 kabul hedefi 500 ms (normal düşük yük, ölçülmüş), hard timeout 2 s; dosya transferi ayrı akış. UI istekten sonra job kartı, ilerleme, iptal ve arka planda devam sunar. Progress bilinmiyorsa belirsiz gösterge, sahte yüzde yok. Mobilde tekrar bağlanıp aynı iş ID takip edilir.

State akışı: RECEIVED → VALIDATING → QUEUED → RUNNING → SUCCEEDED | FAILED | CANCELLED. RUNNING → RETRY_WAIT → QUEUED; RUNNING → CANCEL_REQUESTED → CANCELLED/SUCCEEDED/FAILED (yarış, transaction ile çözülür). Dead-letter terminal operasyon incelemesi başlatır. Her geçiş ORCHESTRA'da compare-and-swap revision; terminal durum salt okunur. Yeni deneme aynı parent altında yeni attempt ID.

- Bounded queue + tenant başına adil scheduling; max payload, time budget, lease/heartbeat, stale lease recovery ve worker idempotent output.
- Retry yalnız transient hatalarda exponential backoff + jitter, örneğin en fazla 3 deneme; validation, güvenlik veya lisans hatasında retry yok.
- Spot CAD worker checkpoint alır, kesilmede lease biter ve güvenli tekrar; kısmi dosya sonuç sayılmaz. Objektif sonuç checksum ile publish, ledger settle atomik/reconciled.
- Dead letter alarmı, operatör redrive onayı ve sınırlı yeniden deneme. Stop/restart sonrası Redis boş olsa bile DB outbox ve iş tablosundan recovery.
- AI önerisi policy gate, gerekirse sahibin açık onayı; ödemeli, geri dönüşü olmayan, yayınlayan veya kişisel veri aktaran işler ayrı onay/kapsam. Agent prompt veya dosya içeriği komuta dönüşerek izin artıramaz.

## 5. Kapat–aç / Disaster Recovery

**Hedef (doğrulanana dek garanti değil):** kurallar ve kod için RPO 0 (merge SHA), DB için RPO ≤ 15 dk, dosya için RPO ≤ 60 dk, ana servisler için RTO ≤ 4 saat, CAD işçi için ≤ 8 saat. RPO/RTO cihaz değil; son doğrulanmış kopya ve kullanıcı akışına kadar ölçülür.

- 3-2-1: üretim verisi + ayrı hesap/region nesne depolama + Google Drive şifreli offline/ayrı güven alanı. Örnek retention: günlük 30, haftalık 12, aylık 12; hukuk, silme yükümlülüğü, veri büyüklüğü ve maliyet onayı ile ayarlanır. Object Lock/immutability yalnız ayrı yetkiyle.
- DB transaction-consistent snapshot + WAL/PITR, nesne manifestinde object hash/version/tenant; yedek zamanı ve db LSN eşleştirilir. Redis snapshot opsiyonel, canonical state değil. Yedek AES-256-GCM gibi authenticated encryption, envelope key, key version, sha256, imza, recovery key ayrı kasada. Drive kopuksa alarm + diğer kopya; ikisi de yoksa release durur.
- SBOM, image digest, IaC commit, app commit, DB migration/version, secret reference, object manifest ve restore tool digest bir release manifestinde; GitHub ve şifreli iki lokasyonda. Backup role yazabilir, silemez; restore rolü read-only ayrı ve zaman sınırlı. Tek yönetici için ikinci cihaz/passkey ve offline recovery key; otomatik onay yok.
- Her gün backup hash/sample restore, haftalık otomatik izole doğrulama, en az ayda bir tam clean-room tatbikat. Kayıp replica alarmı 1 saat, backup RPO aşıldığında P0.
- Başlamadan izin ve maliyet kontrolü, son sağlam manifest ve rollback noktası, yeni izole ağ/hesap; production ile çift yazma kesinlikle yasak.

### Tek komutlu kurtarma sözleşmesi (yol haritası G-003)

Onaylı infra deposunda tanımlanacak hedef komut `make disaster-recover`; mevcut çalışır komut olarak sunulmaz. Standart komut, yalnız imzalı/izinli manifest ve açık recovery profili ile çalışmalı. Kayıp tüm sunucuların kurtarılmasını yöneten akış:

1. Temiz cihazda GitHub MFA ve bağımsız yedek/anahtar erişimi; trusted app/infra SHA ve imzayı doğrula; kuru plan ile masraf ve kaynakların listesini göster. Açık insan onayı olmadan kaynak oluşturma.
2. IaC ile ağ, firewall, IAM, veritabanı, queue, object store, compute ve DNS staging provision; digest-pinned Docker imajları, secrets kasadan runtime'a. DB restore önce staging, PITR hedefi ve hash doğrula.
3. Dosya manifesti ve envelope key doğrula, encrypted object restore; DB ile tutarlılığı, tenant sayısı ve resim hash'lerini kontrol et. Queue'yu DB outbox'tan reconcile; rezervasyonları ledger ile eşleştir.
4. Ana servis ve CAD worker'ı izole ayağa kaldır; health, SSO, job, dosya açma, AI salt okunur gözlem, hata izolasyonu ve maliyet cap testleri; gerçek recovery süresini kaydet.
5. Geçerli `CONTEXT_OK=1` gerçek hedefte; release gate ve insan onayı sonrası DNS/traffic cutover. Canary, rollback SLO, çift yazma önleme fencing token. Küçük canary'de sapma varsa önceki route veya read-only moda dön; kanıtları redakte kaydet.

Tüm bu hedefler [G-003](01_PLANLANANLAR/ROADMAP.md) altında kapanacaktır. Şu an IaC, anahtarlar veya canlı kaynaklar oluşturulmadı; mevcut kurtarma baseline'ı [RECOVERY_BASELINE](../RECOVERY_BASELINE.md) korunur. Tek komutun gerçek sorunsuz çalıştığı yalnız izole tüm-sunucu kayıp tatbikatı ile ispatlanır.

## 6. Sürüm ve release gate

PR üzerinde scope diff (V10 veya kilitli klasör değişirse stop), lint/audit, contract, dependency/SBOM + lisans, secret, container scan, migration/rollback, tenant isolation, async idempotency, UX matrix, backup/restore ve maliyet kapısı. Değişikliğin içeriğine göre ilgili runtime kanıtı staging'de zorunlu, kullanıcı onayı ayrı. Son immutable release digest ve kanıt manifesti üret; mutable latest deployment yok. Canary ve SLO burn-rate izleme, rollback işlemi dokümante. Aktivasyon ayrı değişikliktir; burada PR, mevcut release workflow, prod veya secret değiştirilmez.
