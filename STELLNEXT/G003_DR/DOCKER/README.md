# G-003 — Gerçek Docker, PostgreSQL ve Redis kurtarma kanıtı

**Durum: 37/37 izole sentetik kabul PASS; G-003 tam DoD UNKNOWN / IN_PROGRESS.** Bu laboratuvar canlı uygulamayı başlatmaz, gerçek yedek/JWT/kasa almaz ve AWS kullanmaz. [Önceki 51/51 namespace tatbikatı](../EVIDENCE.json) ayrı değişmez kanıttır.

## Koşum ve yeniden üretim

- GitHub public standard Linux runner, yalnız owner'ın onayladığı geçici `docs/stellnext-g003-docker-probe` dalı. [Başarılı koşum 52280118649](https://github.com/stellcodex/stellcodex/actions/runs/52280118649/job/161678059450); source commit `a43d9fe61b7af32e37182e2eb10330d4157959e8`; 2026-12-28 10:55:20–10:55:36 UTC.
- [İlk koşum 52279956820](https://github.com/stellcodex/stellcodex/actions/runs/52279956820/job/161677524821) PostgreSQL entrypoint geçici soket kapanışı sırasında source-start aşamasında durdu. Kaynaklar kalmadı. Düzeltilen [kod](docker_drill.py) geçici initdb Unix soketi yerine kalıcı TCP hazır olmasını bekler; ikinci koşum PASS. İlk hata kabul toplamına dahil değildir.
- [Kanıt JSON](DOCKER_EVIDENCE.json), kaynak SHA-256 `8b7b9ed639c0c15736da220ef1fc1f97dac418b82310e5d0c2751c22d60373e0`, kanıt SHA-256 `62e2d94b15c3a9d3d914ad1bc3fbfe82386243a25cf04f05da4e4fb3cc755db8`.
- Workflow sadece push/tek test dalına, contents: read, checkout credentials persist=false, ubuntu-latest, 12 dakika timeout. `cryptography==50.0.0` public PyPI wheel; temiz env, rastgele sentetik sırlar, official Docker images; çalıştırılan image ID ve registry digest kayıtlı. Tekrar koşum ancak ayrı owner onayıyla aynı geçici dalda geçici workflow kullanarak; kaynak [test edilen commit](https://github.com/stellcodex/stellcodex/tree/a43d9fe61b7af32e37182e2eb10330d4157959e8) üzerinde izlenebilir. Mevcut kaynak guard'ı başka dalda veya yerel ortamda fail-closed.
- Başarılı koşumdan sonra workflow [59155e8177c45f541a7f0fbd4d0c470b0396c52a](https://github.com/stellcodex/stellcodex/commit/59155e8177c45f541a7f0fbd4d0c470b0396c52a) ile geçici daldan silindi; hem geçici dalda hem main'de dosya bulunmadığı doğrulandı. Bu PR workflow veya test dalı geçmişi içermez.
- Ücretli kaynak ve ücretli API sıfır; public standard runner ücretsiz. Test yalnız etiketli kaynakları temizler, global prune yok. İşlem sonunda konteyner, volume ve network kalan listeleri boş.

## Ölçülen gerçek fixture sonuçları

| Test alanı | Sonuç |
|---|---|
| C01 runtime alt testleri | 11/11 |
| C02 security alt testleri | 18/18 |
| C03 release alt testleri | 8/8 |
| Docker / PostgreSQL / Redis | 29.4.2 / 16.16 / 7.4.12 |
| Gerçek PG basebackup + pg_verifybackup + WAL/PITR | Hedef öncesi kayıt geri geldi; hedef sonrası kayıt dışlandı |
| Redis RDB | Checksum doğrulandı; pending/processing/marker geri geldi |
| Redis volume kaybı | Boş Redis açıldı; PostgreSQL durable outbox'tan 2 iş tekrar yüklendi |
| Eşzamanlı işçi claim/finish | Tek kazanan; stale epoch reddi; duplicate sonuç 0; 3 tamamlanan iş |
| Şifreli kopya | AES-256-GCM + Ed25519; yanlış key/tamper ret, kalan kopyadan kurtarma, ikisi yoksa fail-closed |
| PostgreSQL RTO | 2.3608 s |
| Redis RDB RTO | 2.8930 s |
| Uçtan uca fixture RTO | 4.1576 s |
| Fixture DB / dosya RPO | 0.9736 s / 0.0544 s |
| Yeni ücretli kaynak/API | 0 / 0 |

RTO, sentetik kaynak kaybından yeniden iş tamamlama aşamasına kadar monoton saatle; RPO, gerçek fixture restore point ve fixture dosya yakalama anı ile kayıp arasındaki ölçümdür. Bunlar backup cadence, üretim uygulaması ya da gerçek müşteri veri kaybı SLA'sı değildir. İki ayrı yerel dizin fiziksel bağımsız bulut hata alanı değildir. PostgreSQL işlem rollback'i ve aynı DB'ye ayrı eşzamanlı oturumların epoch fencing testi, çok hostlu deployment/restore fencing veya prod rollback değildir.

## Kalan zorunlu kabul

- C01: imzalı digest-pinned gerçek app/infra ve iki farklı servis rolü, OIDC/SSO test provider, gerçek kullanıcı akışı ve ana/CAD RTO.
- C02: gerçek bağımsız storage failure domain, restore-only identities, offline recovery key erişimi ve ölçülen backup cadence; sentetik kaynaklarla ayrı owner onaylı test planı.
- C03: imzalı app/infra release manifesti, cross-host restore fencing ve deployment rollback, sıfır harcama planı doğrulaması. Canlı geçiş, gerçek yedek veya ücretli kaynak oluşturma yetkisi yok.

G-003 kapanışı yalnız tüm kriterlerin PASS kanıtı ve owner onayı ile yapılır. Offline release gate, [kanıt bütünlüğünü](../../TOOLS/test_g003_docker_artifact.py) doğrular; Docker runtime testini tekrar çalıştırmaz.
