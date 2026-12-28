# 02 — Devam edenler

**Aktif hedef:** G-003 — tek komutlu felaket kurtarma (izole clean-room). G-002 için owner onaylı kapanış kaydı [03 — Tamamlananlar](../03_TAMAMLANANLAR/README.md#g-002--doğrulama-kaynakları-ve-kapanış) altında tutulur. Owner yalnız ücretsiz izole G-003 çalışmasını onayladı. Canlı geçiş yetkisi yok.

```stellnext-goals
[
  {
    "id": "G-003",
    "title": "Tüm sunucular kayıp — tek komutlu DR",
    "status": "IN_PROGRESS",
    "priority": "P0",
    "owner": "Owner / DevOps",
    "modules": [
      "INFRA",
      "ORCHESTRA",
      "SECURITY"
    ],
    "dependencies": [
      "G-001",
      "G-002"
    ],
    "outcome": "GitHub app/infra + Drive ve nesne yedeğinden recovery.",
    "scope": "İzinli izole clean-room; ana AWS ve CAD sunucusu canlı olarak silinmez.",
    "criteria": [
      {
        "id": "C01",
        "kind": "runtime",
        "test": "Temiz izole ağda make disaster-recover ile iki servis rolü, DB, dosyalar, kuyruk ve SSO geri gelir; RTO ana ≤4 sa, CAD ≤8 sa."
      },
      {
        "id": "C02",
        "kind": "security",
        "test": "DB RPO ≤15 dk, dosya ≤60 dk; imzalı şifreli iki bağımsız kopya ve offline anahtar erişimi test edilir."
      },
      {
        "id": "C03",
        "kind": "release",
        "test": "Hash, restore preflight, rollback, fencing ve harcama planı kanıtlı."
      }
    ],
    "active": {
      "assignee": "agent:devops-g003",
      "approved_by": "owner:stellcodex",
      "approved_at": "2026-12-27T20:37:41Z",
      "started_at": "2026-12-27T20:37:41Z",
      "next_review_at": "2026-12-28T20:37:41Z",
      "blockers": [
        "C01: 18/18 yeni alt test PASS; gerçek PG15 PITR, ayrı sentetik OIDC IdP ve iki rol, OpenCASCADE STEP 10×6×4 mm / 227.433629 mm³ golden restore. İki fiziksel host, gerçek V10/Google IdP ve mevcut app 3D pipeline, tam kullanıcı RTO UNKNOWN.",
        "C02: 40/40 yeni alt test PASS; PG15 WAL/PITR, archive_timeout=60s, ölçülen sentetik RPO, iki farklı local copy adapter, AES-GCM/Ed25519 trust, offline fixture key ve PKCE/nonce/key rotation. Gerçek cadence/RPO, fiziksel bağımsız Drive/S3 ve gerçek offline key UNKNOWN.",
        "C03: 27/27 yeni alt test PASS; gerçek PG15 eşzamanlı client session, control-row fencing, eski worker ret, 0 duplicate receipt, transaction rollback, yerel imzalı release root ve nonzero cost ret. Production trust root/registry signature ve cross-host deployment/external effects fencing-rollback UNKNOWN.",
        "Önceki 157/157 kanıt korundu; 85/85 yeni sayılan alt kontrol, toplam 242/242; ikinci yerel tekrar sayılmadı. Tam DoD, gerçek bağımsız hata alanları ve owner kapanış onayı bekleniyor. Canlı geçiş izni yok."
      ],
      "scope_ref": "approval:g003-isolated-20261227"
    },
    "evidence": [
      {
        "criterion_id": "C01",
        "kind": "runtime",
        "result": "UNKNOWN",
        "environment": "clean-room",
        "observed_at": "2026-12-28T11:59:52Z",
        "commit": "2b98bcde34ca670d38e83b62091d579d7fc10572",
        "artifact_ref": "evidence:G003-RESIDUAL",
        "artifact_sha256": "25c8406d097fbdeef7671d9681846ff7143515a3f00a5bef308ce4073e3658d2",
        "producer": "github-actions:52289962262+local-namespace:20261228",
        "reviewer": "agent:g003-residual-verification",
        "summary": "18/18 yeni alt test PASS; gerçek PG15 PITR, ayrı sentetik OIDC IdP ve iki rol, OpenCASCADE STEP 10×6×4 mm / 227.433629 mm³ golden restore. İki fiziksel host, gerçek V10/Google IdP ve mevcut app 3D pipeline, tam kullanıcı RTO UNKNOWN."
      },
      {
        "criterion_id": "C02",
        "kind": "security",
        "result": "UNKNOWN",
        "environment": "clean-room",
        "observed_at": "2026-12-28T11:59:52Z",
        "commit": "2b98bcde34ca670d38e83b62091d579d7fc10572",
        "artifact_ref": "evidence:G003-RESIDUAL",
        "artifact_sha256": "25c8406d097fbdeef7671d9681846ff7143515a3f00a5bef308ce4073e3658d2",
        "producer": "github-actions:52289962262+local-namespace:20261228",
        "reviewer": "agent:g003-residual-verification",
        "summary": "40/40 yeni alt test PASS; PG15 WAL/PITR, archive_timeout=60s, ölçülen sentetik RPO, iki farklı local copy adapter, AES-GCM/Ed25519 trust, offline fixture key ve PKCE/nonce/key rotation. Gerçek cadence/RPO, fiziksel bağımsız Drive/S3 ve gerçek offline key UNKNOWN."
      },
      {
        "criterion_id": "C03",
        "kind": "release",
        "result": "UNKNOWN",
        "environment": "clean-room",
        "observed_at": "2026-12-28T11:59:52Z",
        "commit": "2b98bcde34ca670d38e83b62091d579d7fc10572",
        "artifact_ref": "evidence:G003-RESIDUAL",
        "artifact_sha256": "25c8406d097fbdeef7671d9681846ff7143515a3f00a5bef308ce4073e3658d2",
        "producer": "github-actions:52289962262+local-namespace:20261228",
        "reviewer": "agent:g003-residual-verification",
        "summary": "27/27 yeni alt test PASS; gerçek PG15 eşzamanlı client session, control-row fencing, eski worker ret, 0 duplicate receipt, transaction rollback, yerel imzalı release root ve nonzero cost ret. Production trust root/registry signature ve cross-host deployment/external effects fencing-rollback UNKNOWN."
      }
    ]
  }
]
```

## G-003 — gerçek izole tatbikat

- [Runbook](../G003_DR/README.md), [Makefile](../G003_DR/Makefile), [redakte runtime kanıtı](../G003_DR/EVIDENCE.json); test edilen kaynak commit `fb316cbb15afa3bd5b760d748f9050be655fd5be`, kanıt SHA-256 `12a613ee7ac87ec812db55cebc190bc0d44ca3c8b6b2827e2c5e93d3b7f07911`.
- `make -C STELLNEXT/G003_DR disaster-recover`: gerçek yeni Linux network namespace, yalnız loopback, iki farklı HTTP process, iki sentetik kaynak disk kaybı ve SQLite/outbox restore. 51/51 PASS (C01 12, C02 20, C03 19); sıfır çift iş; 2 yeniden yürütülen + 1 önceden tamamlanmış iş. Main/CAD fixture RTO 0.2607s / 0.2736s; DB/file RPO 5/20 dk sentetik event-clock, gerçek backup sıklığı değil.
- AES-256-GCM, Ed25519 imzalı manifest, hash, ayrı offline fixture anahtarları, iki yerel kopya, eksik ilk kopyada fallback ve iki kopya yokken fail-closed; bozuk DB/dosya mismatch, AEAD ve eski fenced worker reddi. 0 yeni ücretli kaynak, 0 ücretli API. Gerçek yedekler, JWT/kasa, yaşayan uygulama ve iki AWS sunucusuna erişilmedi.
- İlk kayıt onay/başlangıç zamanı bu kanıt koşumunun başlangıcıdır; owner onayı koşum öncesinde verilmiştir. C01/C02/C03 fixture PASS, tam kabul UNKNOWN. Docker/PostgreSQL/Redis sentetik kurtarması sonraki ayrı koşumda doğrulandı; gerçek provider restore, fiziksel storage ayrılığı, gerçek RPO/RTO ve cross-host fencing için ayrı izinli clean-room kanıtı gerekir. Aktif hedef açık; kapanış veya canlı geçiş yetkisi yok.

## G-003 — ikinci izole tatbikat (gerçek Docker / PostgreSQL / Redis)

- [37/37 gerçek runtime alt testleri](../G003_DR/DOCKER/DOCKER_EVIDENCE.json), [test sözleşmesi](../G003_DR/DOCKER/README.md), [GitHub Actions koşumu 52280118649](https://github.com/stellcodex/stellcodex/actions/runs/52280118649). Kaynak `a43d9fe61b7af32e37182e2eb10330d4157959e8`, kanıt SHA-256 `62e2d94b15c3a9d3d914ad1bc3fbfe82386243a25cf04f05da4e4fb3cc755db8`.
- Docker 29.4.2, PostgreSQL 16.16, Redis 7.4.12. Kaynak konteynerler ve dört volume silindi; şifreli sentetik yedekten gerçek basebackup + WAL/PITR (hedef sonrası kayıt yok), Redis RDB ve Redis tam kaybından DB outbox replay. Üç iş, ikisi yeniden yürütüldü, çift sonuç sıfır. C01 11/11, C02 18/18, C03 8/8 alt test PASS; tam kriterler UNKNOWN.
- Ölçülen fixture DB/file RPO 0.9736s/0.0544s, PG/Redis RDB RTO 2.3608s/2.8930s, uçtan uca 4.1576s. Bunlar canlı SLA değildir. İki yerel kopya gerçek bağımsız bulut hata alanı değildir. Ücretli kaynak/API 0; etiketli Docker kaynakları ve sentetik dosyalar temizlendi. Geçici workflow dalından kaldırıldı, main'e hiç girmedi. İlk koşumdaki PostgreSQL init readiness yarışı düzeltildi; başarılı ikinci koşum kayıtlı.
- G-003 açık; canlı uygulama, JWT, kasa, gerçek yedek, iki AWS sunucusu kullanılmadı. Sonraki adım owner incelemesi ve kalan açık kabul koşullarıdır.

## G-003 — üçüncü izole tatbikat (gerçek uygulama ve oturum)

- [27/27 actual app runtime kanıtı](../G003_DR/APP/APP_EVIDENCE.json), [runbook ve 8 infra bulgusu](../G003_DR/APP/README.md), [GitHub Actions](https://github.com/stellcodex/stellcodex/actions/runs/52281731317). Kaynak `e65cba116e4b425c26b3240a5a27e5ba55df9a6b`, kanıt SHA-256 `0884d3a007b018080edc20aa2b6dbe0da87c358d3b6115c12f8c8314ad943802`.
- Gerçek backend Dockerfile build edildi, app/infra sabit commit ve file hash'leri doğrulandı. PostgreSQL 15/Redis 7.4 sentetik register/login/me ve gerçek CAD RQ worker sentetik işi. Kaynak konteynerleri/iki volume silindi; pg_dump/RDB ve imzalı şifreli fixture'dan restore; aynı test kullanıcı ID/oturumu iki gerçek backend örneğinde, iş sonucu da geri geldi. Fixture RTO 9.4841s, canlı SLA değil. C01 13/13, C02 7/7, C03 7/7.
- 8 kaynak uyumsuzluğu: app build yolu, JWT alias, S3 alias, ORCHESTRA URL, STELL.AI URL, mutable image tags, statik container/published port, distinct CAD worker build eksik. Tespit PASS, çözümler açık; infra canlı dosyası çalıştırılmadı/değiştirilmedi.
- Toplam 115/115 alt test; gerçek IdP, CAD geometri, iki gerçek host, kalıcı storage failure domain ve production imza/rollback açık. Geçici workflow silindi; kaynaklar temiz, 0 USD kaynak/ücretli API. Canlı uygulama/JWT/kasa/gerçek yedekler/AWS dokunulmadı, G-003 IN_PROGRESS.


## G-003 — dördüncü izole tatbikat (bağımsız kurtarma overlay)

- [kanıt](../G003_DR/OVERLAY/OVERLAY_EVIDENCE.json), [runbook](../G003_DR/OVERLAY/README.md), [GitHub Actions 52284724098](https://github.com/stellcodex/stellcodex/actions/runs/52284724098). Koşum commit `6a20045ddbcac6ebfa3eeaee839760376cf353ad`, SHA-256 `a4948cc9d9741b8b4e25defc7e2d76b9fccfbc7d7be18937157afa6e41eb0b3e`. Sonuç: **42/42 PASS**. Önceki üç başarılı koşum (115/115) değişmedi.
- Sekiz bulgu için bağımsız Compose yapılandırması; app build bağlamı, JWT/internal token, S3 alias, gerçek iki otorite URL'leri, kaynak/imaj kilidi, iç ağ ve ayrı CAD worker. Orijinal infra ve uygulama dosyaları değiştirilmedi.
- İlk iki koşum resmî MinIO registry anonim erişimi engellendiği için başarısız; [Docker Hub](https://github.com/stellcodex/stellcodex/actions/runs/52283665576) ve [Quay](https://github.com/stellcodex/stellcodex/actions/runs/52284033147).
- Hedef C01/C02/C03 = UNKNOWN, G-003 IN_PROGRESS. Gerçek frontend/IdP, iki fiziksel host, 3D geometri, bağımsız Drive/S3 depolama, PG15 WAL/PITR/cadence, owner trust root ve dağıtık fencing/rollback eksik. Gerçek ortam, yedek ve anahtarlar kullanılmadı; yeni ücretli kaynak 0.


## G-003 — beşinci ve altıncı izole tatbikat (kalan kriterler)

- [Kümülatif kanıt](../G003_DR/RESIDUAL/RESIDUAL_EVIDENCE.json) SHA-256 `25c8406d097fbdeef7671d9681846ff7143515a3f00a5bef308ce4073e3658d2`, [runbook ve kaynaklar](../G003_DR/RESIDUAL/README.md). Önceki 157/157 kanıt hash'leriyle korunur; yeni 85/85 (C01 18, C02 40, C03 27), toplam 242/242. Yerel tekrar 45/45, ikinci defa sayılmaz.
- [PG15 40/40 gerçek runtime](https://github.com/stellcodex/stellcodex/actions/runs/52289962262): PostgreSQL 15.20, pg_basebackup/pg_verifybackup, named target WAL/PITR, hedef sonrası kayıt yok, fixture RPO DB 1.0373s/file 0.0527s ve PG RTO 2.7858s. Gerçek eşzamanlı DB client session fence; kontrol satırı kilidini bekleyen eski epoch işçisi reddedildi. 3 receipt, duplicate 0; transactional activation/rollback ve artan generation/epoch.
- [Yerel 45/45](../G003_DR/RESIDUAL/LOCAL_EVIDENCE.json): ayrı Linux network namespace ve IdP/Main/CAD subprocess, gerçek RSA/JWKS token verifier, PKCE/replay/state/nonce/rotation ret; gerçek OpenCASCADE STEP, 10×6×4 mm, 1 solid, 227.433629 mm³, aynı recovered SHA. İki farklı local storage adapter, fixture offline key/root trust, atomik pointer rollback; fixture RTO 2.5816s.
- Geçici PG15 workflow kaldırıldı ve main/test dalında yok; sentetik Docker kaynakları temiz, ücretsiz kaynak/API 0. V10, çalışan sistem, JWT/kasa, gerçek yedekler, AWS ve infra repo değişmedi. C01/C02/C03 UNKNOWN; gerçek iki host, mevcut V10/Google/3D pipeline, bağımsız Drive/S3, gerçek key/cadence, owner trust root ve cross-host rollback açık.


## G-003 — tam kabul için bağımsız test planı (G003-FAP-v1.0)

- [Plan ve runbook](../G003_DR/FINAL_ACCEPTANCE/README.md), [makine okunabilir test matrisi](../G003_DR/FINAL_ACCEPTANCE/TEST_PLAN.json): 16 plan adımı (P0 preflight + 15 test/karar), yalnız plan; runtime testleri henüz çalıştırılmadı.
- A: ücretsiz bağımsız gerçek app/V10/CAD test kopyası, sentetik OAuth harness; gerçek Google testi yalnız ayrı test client/identity ve ücretsiz koşullar owner onaylıysa. B: iki bağımsız AWS-dışı nonprod host ve fiziksel bağımsız test Drive/nesne hedefleri, offline test key, 24 saat gerçek cadence + üç kayıp senaryosu, DB RPO ≤15 dk/file ≤60 dk. C: owner-held fixture root, digest/signature, cross-host fencing/rollback, sentetik sink ve sıfır maliyet. İki VM/runner job iki fiziksel host kanıtı değildir.
- Bu plan kaynak/hesap/workflow oluşturma veya test icra izni vermez. Her aşama ayrı açık owner onayı ve fail-closed sıfır maliyet preflight ister; gerçek JWT/kasa/yedek/AWS ve çalışan uygulama/V10 korunur. C01/C02/C03 UNKNOWN; 242/242 önceki kanıt değişmedi. Yeni test sayısı 0, G-003 IN_PROGRESS.

## Açık iş kuralı

Planlanan hedef, owner'ın açık görev/bütçe onayı ve tüm bağımlılıkları COMPLETED olduktan sonra aynı ID ve kriterlerle buraya taşınır, status IN_PROGRESS. Kayıtta şu `active` alanı zorunlu:

| Alan | Anlam |
|---|---|
| assignee | Gerçek atanmış sorumlu kimliği (public repo'da opak ID, PII yok) |
| approved_by / approved_at | Yetkili owner kimliği ve UTC zaman |
| started_at / next_review_at | UTC zaman, sonraki izleme tarihi |
| blockers | Açık engeller dizisi; yoksa [] |
| scope_ref | Onaylı PR/issue/release kararına referans (hassas değer yok) |

Her kriterin güncel durumu PASS, FAIL veya UNKNOWN; kayıtta bu aşamada `evidence` dizisi eklenebilir. Eksik kanıt açık sayılır. Stell AI gerçek veriye göre açık kriter ID, etkisi, sorumlu, sonraki test ve tarih önerir. ORCHESTRA yürütme state otoritesidir; GitHub hedef kaydı yönetişim otoritesidir ve gerçek sistem/iş durumu ile versioned adapter üzerinden karşılaştırılır, aynı kavram değildir.

- BLOCKED bir alt durum gibi blocker ve next_review_at ile izlenir; hâlâ IN_PROGRESS.
- Hedef kapsamını değiştirmek gerekirse kriterleri gizlice azaltma; owner'lı PR, gerekçe ve eski kriter geçmişi. P0 veya bağımlılık değişimi ayrı review.
- Eksik iş kapanamaz. Release gate fail, evidence UNKNOWN, bağımlılık açık veya sağlık bilinmez ise ilgili kriter kapanmaz.
- Kullanıcıya açık iş bildirimi: “G-005: C01 doğrulaması eksik. Sonraki adım: altın fixture testi; karar: test bütçesi ve izolasyon onayı.” Bu örnektir, mevcut çalışma iddiası değil.
- Tamamlama için tüm kriterler PASS, runtime evidence ve owner onayı; kayıt aynı ID ile `03_TAMAMLANANLAR` bloğuna taşınır. [Kapanış protokolü](../03_TAMAMLANANLAR/README.md).

Kayıt değişiklikleri PR ve yerel audit ile. Herhangi bir canlı işlemi dosya taşımakla yetkilendirme.
