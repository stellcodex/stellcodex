# G-003 — Gerçek uygulama, CAD kuyruğu ve oturum kurtarma

**Durum: 27/27 izole alt test PASS; tam G-003 DoD UNKNOWN / IN_PROGRESS.** Canlı uygulama, V10, gerçek JWT/kasa, gerçek yedekler, ana AWS ve CAD AWS sunucusu kullanılmadı. Ücretli kaynak ve ücretli API çağrısı 0. Bu laboratuvar üretim dağıtımı değildir.

## Kanıt ve kapsam

- [Runner 52281731317 / job 161683413587](https://github.com/stellcodex/stellcodex/actions/runs/52281731317/job/161683413587), 2026-12-28 11:05:38–11:06:45 UTC. [Ham redakte runtime kanıtı](APP_EVIDENCE.json), SHA-256 `0884d3a007b018080edc20aa2b6dbe0da87c358d3b6115c12f8c8314ad943802`.
- [Test kaynağı](app_drill.py), commit `e65cba116e4b425c26b3240a5a27e5ba55df9a6b`, SHA-256 `7e6d8b1510b2fa24eee7268f30653a5b0a274cdafe046808c87fa8a536d9d191`.
- Gerçek uygulama kaynak commit'i [32cae939e9732daa1a42d438a00c1a10538e282c](https://github.com/stellcodex/stellcodex/tree/32cae939e9732daa1a42d438a00c1a10538e282c); salt okunur infra [2fb19fe9790de95010353ed2fb7beb00c6f3f6cc](https://github.com/stellcodex/infra/tree/2fb19fe9790de95010353ed2fb7beb00c6f3f6cc). Altı gerçek app dosyasının SHA-256 değerleri ve infra compose SHA-256 bağımsız GitHub blob okumalarıyla eşleşir.
- Sadece geçici `docs/stellnext-g003-app-probe` dalı, public standard Ubuntu runner; checkout cred persist=false, contents:read; uygulama bağımlılıkları için public image/PyPI indirmeleri, ardından iç Docker ağı (internal, yayınlanmış port yok). App build context yalnız seçilmiş `backend/app`, `backend/Dockerfile`, `backend/requirements.txt` kaynak arşividir. Kapsam dışı credential/config bulunmaz; çalışma ortamı allowlist ile yalnız sentetik değerler kullanır.
- Geçici workflow [34f1e966bb69085ec1ce72b7fc9a2939a4d9c12a](https://github.com/stellcodex/stellcodex/commit/34f1e966bb69085ec1ce72b7fc9a2939a4d9c12a) ile kaldırıldı. Geçici dal ve main'de yok. Bu PR yalnız STELLNEXT dosyaları içerir. Yeniden koşum için owner'ın ayrı izin verdiği aynı geçici test dalı/workflow gerekir; guard başka dal/ortamda fail-closed.

## Runtime sonuçları

| Alt test alanı | Sonuç |
|---|---:|
| C01 — gerçek backend, worker ve oturum | 13/13 |
| C02 — test kimliği, izolasyon ve güvenlik | 7/7 |
| C03 — kaynak, imza ve cleanup | 7/7 |
| Önceki namespace + Docker tatbikatları | 51/51 + 37/37 |
| Üç tatbikat toplamı (tam hedef DoD değil) | 115/115 |

Gerçek `backend/Dockerfile` build edildi, lokal imaj content ID'si kaydedildi. PostgreSQL 15 ve Redis 7.4 üzerinde health, gerçek register/login/me, hatalı parola reddi, üye için admin davet reddi, Google provider yapılandırılmadığında 503, gerçek `app.workers.render_cad` süreciyle gerçek RQ CAD kuyruğunda sentetik çarpım işi (7×9=63) doğrulandı. Gerçek `pg_dump -Fc` ve Redis RDB alındı; AES-256-GCM, Ed25519 fixture imza, source hash ve image ID bağlayan manifest doğrulandı. Yanlış offline fixture anahtarı ve imza değişikliği reddedildi.

Kaynak app/worker/PostgreSQL/Redis konteynerleri ve iki kaynak volume silindi. Yeni PostgreSQL'de pg_restore ve yeni Redis'te RDB restore ile aynı kullanıcı ID'si, aynı sentetik oturum ve iş sonucu geri geldi. İki ayrı gerçek backend konteyneri aynı test oturumunu doğruladı; bozuk token reddedildi. Ölçülen fixture uçtan uca RTO **9.4841 saniye**; gerçek canlı sistem SLA'sı değildir. Tüm etiketli konteyner/volume/network ve lokal app test imajı silindi.

**Sınırlar:** CAD worker gerçek kodu fakat iş yalnız sentetik çarpımdır; gerçek STEP/DXF/OCCT/FreeCAD dönüşümü ve ayrı worker Dockerfile build'i bu testte yoktur. Backend gerçek, frontend/Google OAuth provider/gerçek SSO değil. İmza anlık sentetik Ed25519 anahtarıyla; production owner trust root/registry imzalı app+infra release değildir. PostgreSQL/Redis önceki gerçek WAL/PITR ve RDB kanıtları [ayrı kayıttadır](../DOCKER/DOCKER_EVIDENCE.json). Bu koşum PG15 logical dump ile gerçek app şemasını sınar, PG15 WAL/PITR veya canlı backup cadence garantilemez. İki backend aynı runner'dadır, iki bağımsız host değildir.

## Salt okunur infra uyumluluk bulguları

Kaynak `infra/docker-compose.yml` SHA-256 `8801f86a7d8f75a798eb38552aa64455a33a9d25375005b365fbba6485fbaa4c`. Aşağıdaki sekiz bulgu koşumda gerçek kaynak üzerinden tespit edildi; bunlar **PASS edilen tespit kontrolleri**, çözüldükleri anlamına gelmez. Compose çalıştırılmadı, dosya değiştirilmedi.

| ID | Bulgular | Önerilen çözüm ve kabul |
|---|---|---|
| I01 | App build context `../stellcodex`, root Dockerfile yok | Ayrı sürümlü overlay'de doğru backend context/Dockerfile; temiz build testi |
| I02 | App zorunlu JWT_SECRET alias'ı Compose'da yok | Vault'tan gerçek değer almadan, sentetik değerle fail-closed config doğrulama; üretim erişimi ayrı onay |
| I03 | S3_* Compose alias'ları backend'in STELLCODEX_S3_* / MINIO_* alias'larıyla uyuşmuyor | Sözleşme ve tenant-scope gerçek MinIO API testleri; canlı depolara erişim yok |
| I04 | ORCHESTRA_URL / ORCHESTRA_BASE_URL eşleşmiyor | İzole alias/health endpoint ve state authority sözleşme testi |
| I05 | STELL_AI_URL / STELL_AI_BASE_URL eşleşmiyor | İzole gerçek STELL.AI ve ORCHESTRA servislerinin DNS/health/route testi; dış AI çağrıları kapalı |
| I06 | postgres:15 ve redis:7 mutable major tag | İmzalı digest-pinned release lock, app/infra SHA ve SBOM; bağımsız trust root |
| I07 | Static container adları ve published portlar | Rastgele proje adı, private internal ağ, dış egress/port yok, sadece etiketli cleanup |
| I08 | Ayrı CAD worker build tanımı yok | Digest-pinned CAD worker imajı ve gerçek CAD altın DXF/STEP işi, iki rolün ayrı hata izolasyonu |

Ayrıca STELL.AI ve ORCHESTRA Dockerfile'larının varsayılan backend/stellai DNS adları ile infra service alias'ları birlikte doğrulanmalıdır. Bu ayrı, test edilmeyen uyumluluk önkoşuludur. Canlı infra'yı değiştirmek yerine STELLNEXT altında ayrı release overlay tasarlanmalı ve önce ücretsiz clean-room'da denenmelidir.

## Kapanış engelleri

C01: gerçek app ve yerel oturum/iş kuyruğu kısmi PASS; gerçek frontend + STELL.AI + ORCHESTRA + CAD dönüşümü, Google/OIDC SSO (sentetik ayrı IdP), iki gerçek host rolü ve tam kullanıcı akışı/RTO hâlâ UNKNOWN. C02: PG15 WAL/PITR, bağımsız Drive/S3/MinIO fiziksel failure domain, offline gerçek recovery key ve yedek sıklığı bilinmiyor. C03: mevcut sekiz infra uyumsuzluğu, gerçek signed release lock ve trust root, cross-host restore fencing, deployment rollback, sıfır harcama planı doğrulaması açık. Üretime erişim ve ücretli kaynak için izin yok; gerçek üretim kurtarma garantisi ilan edilmez.
