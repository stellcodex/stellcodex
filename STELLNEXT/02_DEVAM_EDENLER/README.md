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
        "C01 51/51 namespace ve 37/37 Docker fixture alt testleri PASS; gerçek PostgreSQL/Redis, WAL/PITR/RDB ve outbox doğrulandı. Gerçek app/infra digest-pinned iki servis rolü, SSO ve üretim eşdeğeri kullanıcı akışı/RTO UNKNOWN.",
        "C02 fixture PASS; gerçek PG WAL/PITR, şifreli iki yerel kopya, ölçülen fixture DB/file RPO doğrulandı. Bağımsız Drive/S3/MinIO failure domain, gerçek offline recovery key ve backup cadence UNKNOWN.",
        "C03 fixture PASS; gerçek PostgreSQL eşzamanlı oturum fencing, duplicate sonucu 0 ve DB transaction rollback doğrulandı. Cross-host restore fencing, deployment rollback, signed app/infra release ve ayrı maliyet planı UNKNOWN. Canlı değişiklik/ücretli kaynak izni yok.",
        "51/51 namespace ve 37/37 Docker fixture kanıtlarının owner incelemesi ve kalan DoD kanıtları bekleniyor. G-003 kapanmaz."
      ],
      "scope_ref": "approval:g003-isolated-20261227"
    },
    "evidence": [
      {
        "criterion_id": "C01",
        "kind": "runtime",
        "result": "UNKNOWN",
        "environment": "clean-room",
        "observed_at": "2026-12-28T10:55:36Z",
        "commit": "a43d9fe61b7af32e37182e2eb10330d4157959e8",
        "artifact_ref": "evidence:G003-DOCKER",
        "artifact_sha256": "62e2d94b15c3a9d3d914ad1bc3fbfe82386243a25cf04f05da4e4fb3cc755db8",
        "producer": "github-actions:52280118649",
        "reviewer": "agent:g003-verification",
        "summary": "11/11 gerçek Docker runtime alt testi PASS: PostgreSQL basebackup/WAL PITR, Redis RDB ve outbox replay, özel ağ, 4 kaynak volume kaybı; uçtan uca fixture RTO 4.1576s. Gerçek main/CAD app+SSO akışı UNKNOWN."
      },
      {
        "criterion_id": "C02",
        "kind": "security",
        "result": "UNKNOWN",
        "environment": "clean-room",
        "observed_at": "2026-12-28T10:55:36Z",
        "commit": "a43d9fe61b7af32e37182e2eb10330d4157959e8",
        "artifact_ref": "evidence:G003-DOCKER",
        "artifact_sha256": "62e2d94b15c3a9d3d914ad1bc3fbfe82386243a25cf04f05da4e4fb3cc755db8",
        "producer": "github-actions:52280118649",
        "reviewer": "agent:g003-verification",
        "summary": "18/18 security alt testi PASS: pg_verifybackup, WAL hedef sonrası kayıt dışlandı, Redis RDB checksum, AES-256-GCM/Ed25519, iki yerel kopya, tamper/wrong key/missing ret; ölçülen fixture DB/file RPO 0.9736s/0.0544s. Fiziksel bağımsız storage ve backup cadence UNKNOWN."
      },
      {
        "criterion_id": "C03",
        "kind": "release",
        "result": "UNKNOWN",
        "environment": "clean-room",
        "observed_at": "2026-12-28T10:55:36Z",
        "commit": "a43d9fe61b7af32e37182e2eb10330d4157959e8",
        "artifact_ref": "evidence:G003-DOCKER",
        "artifact_sha256": "62e2d94b15c3a9d3d914ad1bc3fbfe82386243a25cf04f05da4e4fb3cc755db8",
        "producer": "github-actions:52280118649",
        "reviewer": "agent:g003-verification",
        "summary": "8/8 release alt testi PASS: image digest, gerçek PostgreSQL eşzamanlı claim ve epoch fencing, duplicate completion ret, transaction rollback, temiz kaynak 0, yeni ücretli kaynak 0. Cross-host restore/deploy rollback ve release manifest UNKNOWN."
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
