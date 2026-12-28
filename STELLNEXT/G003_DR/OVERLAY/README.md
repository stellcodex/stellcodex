# G-003 — bağımsız kurtarma overlay (STELLNEXT-only)

Bu yapılandırma, [önceki sekiz altyapı bulgusuna](../APP/README.md) izole karşılık sağlar. Mevcut infra Compose, uygulama, V10, gerçek JWT/kasa, gerçek yedekler ve iki AWS sunucusu **değiştirilmez**. Dağıtım ya da üretim aktivasyonu değildir.

## Sekiz bulgunun çözüm matrisi

| ID | Bulgu | İzole tasarım |
|---|---|---|
| I01 | Yanlış app build yolu | Sabit app commit'inden yalnız backend Dockerfile/requirements/app arşivlenir; yerel imaj kullanılır. |
| I02 | JWT/internal token alias | Gerçek backend `JWT_SECRET` / `BOOTSTRAP_ADMIN_TOKEN` ve otorite token'ları için zorunlu sentetik değer; eksikse fail-closed. |
| I03 | S3 alias uyumsuzluğu | Gerçek backend S3 alanları, MinIO/S3 test bucket, gerçek SDK ile byte round-trip ve yanlış anahtar reddi. |
| I04 | ORCHESTRA URL/state | Gerçek `ORCHESTRA_BASE_URL`, dahili backend sözleşmesi ve oturum/state API; yetkisiz tenant reddi. |
| I05 | STELL.AI URL | Gerçek `STELL_AI_BASE_URL` ve dahili dosya bağlamı; plan/decision fixture. |
| I06 | Mutable runtime image tags | App/infra/otoriteler/MinIO commit sabitleme, PG/Redis registry digest, yerel kaynak-build content ID, Ed25519 fixture-lock; çalışma anında pull/build yok. |
| I07 | Sabit konteyner/host port | Rastgele proje adı, iki internal network, üç projeye ait named volume, port/bind yok; cleanup tam proje etiketiyle. |
| I08 | Bağımsız CAD worker yok | Ayrı CAD image ID, gerçek RQ CAD worker ve gerçek DXF 2D parser/renderer, sentetik 10 × 6 mm dikdörtgen ve S3 SVG/JSON türevleri. |

## Çalıştırma protokolü

- Yalnız repo sahibinin açık onayıyla herkese açık standart ücretsiz GitHub runner, `docs/stellnext-g003-overlay-probe` geçici test dalı ve push-only workflow. `contents: read`, pinned checkout, persist credentials false, env -i; canlı ortama yönlendirme, secrets, dış ücretli API, registry push yok.
- [sources.json](sources.json) beş kaynak pin'i ve iki registry digest; [compose.json](compose.json) yedi servis, iki kapalı ağ. [Dockerfile.cad](Dockerfile.cad), [cad_fixture.py](cad_fixture.py), [Dockerfile.minio](Dockerfile.minio) yalnız laboratuvar imajları.
- Workflow kaynağı [probe.workflow.example](probe.workflow.example) **etkin workflow değildir**. Tek komut workflow'un temiz environment adımında `python -B STELLNEXT/G003_DR/OVERLAY/overlay_drill.py`. Branch ve synthetic scope doğrulaması geçmezse fail-closed. Ana sistemde doğrudan çalıştırmayın.
- Test script'i gerçek kaynaklardan local Docker image build eder, runtime referanslarını ID ile doğrular; PG/Redis/S3 fixture verilerini şifreli imzalı snapshot'a alır. Projeyi ve disklerini siler, aynı lock ile restore, gerçek uygulama oturumu/otorite state/nesneler/CAD sonucu tekrar doğrulanır. Başarısız koşum da cleanup ve FAIL kanıtı üretir. Yalnız PASS logu göründüğünde ve kaynak hash'leri tutarlıysa ilgili alt kontroller doğrulanmıştır.
- İlk iki denemede MinIO public registry erişimi engellendi: [Docker Hub](https://github.com/stellcodex/stellcodex/actions/runs/52283665576), [Quay](https://github.com/stellcodex/stellcodex/actions/runs/52284033147). Ücretli erişim ya da harici credential kullanılmadı. Sonraki denemede [resmî kaynak sürümü](https://github.com/minio/minio/releases/tag/RELEASE.2025-10-15T17-29-55Z) kullanıldı. MinIO yerel test imajı AGPL kaynak ve lisansıyla; dağıtım/yayım yapılmaz. Build toolchain/base image tag'leri üretim reproducible signature değildir; elde edilen image ID'leri ölçülüp fixture lock'a alınır.

## Sınırlar

Bu, tek runner'da sentetik kaynaklardan restore, üretim dağıtımı değildir. Tek fiziksel ortamda iki Docker internal network, iki AWS host/failure domain değildir. Gerçek IdP/Google OAuth, V10 frontend, PG15 WAL/PITR ve gerçek backup cadence, bağımsız Drive/S3 kopyaları, gerçek offline key erişimi, 3D OCCT/FreeCAD, güvenilen production release imzası, dağıtık fencing/rollback ve gerçek RTO/RPO açık. MinIO tek node testidir, gerçek HA/retention garantisi değil. G-003 tam C01/C02/C03 UNKNOWN, IN_PROGRESS. Kapanış için eksiksiz kabul kanıtı ve owner onayı gerekir.

## Gerçek koşum sonucu

- **42/42 PASS**, sekiz altyapı bulgusu için runtime kanıtı: I01 3/3, I02 6/6, I03 6/6, I04 5/5, I05 4/4, I06 8/8, I07 6/6, I08 4/4. Kaynak commit `6a20045ddbcac6ebfa3eeaee839760376cf353ad`, [GitHub Actions run 52284724098](https://github.com/stellcodex/stellcodex/actions/runs/52284724098) ve [OVERLAY_EVIDENCE.json](OVERLAY_EVIDENCE.json).
- İlk başlatma 11.6907s, yedi servis/üç disk birimi silinmesinden sonraki kurtarma 36.3489s; canlı SLA değildir. Orijinal sentetik oturum, ORCHESTRA state, STELL.AI planı, 10 × 6 mm / 4 LINE DXF ve SVG/JSON nesnelerinin byte doğrulaması geçti. Hatalı JWT, internal token, S3 anahtarı, başka tenant ve değiştirilmiş lock reddedildi.
- Proje cleanup sonrası konteyner, network, volume ve yerel etiketli imaj kalmadı. Geçici workflow `57af6222c83a249bf72e33464361bcaabd4bf1a8` commit'inde kaldırıldı, test dalında ve main'de 404 ile yokluğu doğrulandı. Ücretli kaynak/API 0. Önceki 115/115 başarılı alt testle birlikte **157/157** başarılı laboratuvar kontrolü; iki başarısız registry koşumu bu toplama eklenmez.

