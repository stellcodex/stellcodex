# 02 — Devam edenler

**Aktif hedef:** G-002 — ortak kimlik ve veri güvenliği (izole staging). [Laboratuvar](../G002_IDENTITY/README.md) ve [redakte kabul kanıtı](../G002_IDENTITY/ACCEPTANCE.json) mevcut. Canlı geçiş yetkisi yok.

```stellnext-goals
[
  {
    "id": "G-002",
    "title": "Ortak kimlik ve veri güvenliği",
    "status": "IN_PROGRESS",
    "priority": "P0",
    "owner": "Owner / Security",
    "modules": [
      "SECURITY",
      "ORCHESTRA",
      "FILES"
    ],
    "dependencies": [
      "G-001"
    ],
    "outcome": "SSO, RBAC, tenant ve şifreli dosya temeli.",
    "scope": "İzole staging; mevcut JWT ve kasa korunur, canlı geçiş ayrı onay.",
    "criteria": [
      {
        "id": "C01",
        "kind": "runtime",
        "test": "Gerçek staging oturum, refresh, revoke ve 2 cihaz akışı PASS."
      },
      {
        "id": "C02",
        "kind": "security",
        "test": "100 cross-tenant negatif istek, yetkisiz erişim 0; upload quarantine ve key restore testi."
      },
      {
        "id": "C03",
        "kind": "release",
        "test": "MFA, secret scan, rollback ve maliyet limiti onaylı."
      }
    ],
    "active": {
      "assignee": "agent:devops-g002",
      "approved_by": "owner:stellcodex",
      "approved_at": "2026-12-27T15:19:37Z",
      "started_at": "2026-12-27T15:19:37Z",
      "next_review_at": "2026-12-28T15:19:37Z",
      "blockers": [
        "C03: gerçek-antivirüs motoru ve güncel doğrulanmış imza veri tabanı, güncel CVE kaynağı/SCA ve tam OS/filesystem izolasyonu halen doğrulanmadı; testler fail-closed.",
        "Owner önceki raporu ve izole hardening çalışmalarını onayladı; nihai hedef kapanışı ayrı karar. Üretim IdP/KMS, canlı geçiş ve dağıtık ortam testleri kapsam dışı; mevcut JWT/kasa/AWS korunur."
      ],
      "scope_ref": "approval:g002-isolated-20261227"
    },
    "evidence": [
      {
        "criterion_id": "C01",
        "kind": "runtime",
        "result": "PASS",
        "environment": "isolated-staging",
        "observed_at": "2026-12-27T15:24:50Z",
        "commit": "145b6c67661d757d6e804c6f844005c31454407f",
        "artifact_ref": "evidence:G002-ACCEPTANCE",
        "artifact_sha256": "f90149d959a2941c4ccc006198708fd3c00baa9d73f3527d21a9b5a330279d81",
        "producer": "local-http-acceptance:runner",
        "reviewer": "agent:g002-verification",
        "summary": "13 gerçek loopback HTTP senaryosu PASS: ortak IdP iki uygulama/iki cihaz, code+PKCE, JWT/nonce, refresh rotation/replay/concurrency, revoke ve restore sonrası eski refresh reddi. Üretim IdP değil."
      },
      {
        "criterion_id": "C02",
        "kind": "security",
        "result": "PASS",
        "environment": "isolated-staging",
        "observed_at": "2026-12-27T15:24:50Z",
        "commit": "145b6c67661d757d6e804c6f844005c31454407f",
        "artifact_ref": "evidence:G002-ACCEPTANCE",
        "artifact_sha256": "f90149d959a2941c4ccc006198708fd3c00baa9d73f3527d21a9b5a330279d81",
        "producer": "local-http-acceptance:runner",
        "reviewer": "agent:g002-verification",
        "summary": "17 gerçek izole güvenlik senaryosu PASS; 100/100 tenant dışı HTTP isteği 404, yetkisiz erişim 0. RBAC, sınırlı karantina, AES-GCM, anahtar rotasyon/restore ve tamper testleri. Gerçek antivirüs entegrasyonu yok."
      },
      {
        "criterion_id": "C03",
        "kind": "release",
        "result": "UNKNOWN",
        "environment": "isolated-staging",
        "observed_at": "2026-12-27T15:35:44Z",
        "commit": "2dc11345c7e5ec7a0bdb7b0febc79c520d0566c9",
        "artifact_ref": "evidence:G002-HARDENING",
        "artifact_sha256": "f58fa2f5c3665a1480c9b1af2f9b098eed6aa1fc299915c3763dd28159adc242",
        "producer": "local-tls-hardening:runner",
        "reviewer": "agent:g002-verification",
        "summary": "53/53 izole TLS/MFA/tenant/files/keys/SBOM/rollback kontrolleri PASS; 200 paralel HTTPS isteği, 100/100 tenant dışı reddi, 0 yetkisiz. 26 paket envanteri; gerçek AV ve doğrulanmış güncel CVE taraması UNKNOWN, tam OS/filesystem izolasyonu UNKNOWN; kapanış onayı yok. C03 UNKNOWN."
      }
    ]
  }
]
```

## G-002 kabul özeti

- [Gerçek yerel HTTP laboratuvarı](../G002_IDENTITY/README.md), [redakte kanıt dosyası](../G002_IDENTITY/ACCEPTANCE.json): 40/40 senaryo, 100/100 tenant dışı isteği reddedildi.
- Rapor SHA-256: `f90149d959a2941c4ccc006198708fd3c00baa9d73f3527d21a9b5a330279d81`; test edilmiş kaynak GitHub commit SHA: `145b6c67661d757d6e804c6f844005c31454407f`. Kaynak dosyalarının hash'leri raporda; mevcut gate bunları standard-library ile tekrar denetler.
- C01/C02 izole çalışma PASS; önceki 40/40 rapor owner tarafından onaylandı ve PR #189 main'e alındı. C03 genişletilmiş testleri PASS; aşağıdaki açık güvenlik kanıtları ve kapanış onayı beklenir (UNKNOWN). Kanıt imzalı üretim artefact'i değildir; test koşullarında rastgele üretilmiş hesap/kasa/anahtarlar kullanıldı.
- Canlı sistem veya AWS erişimi yapılmadı; ücretli kaynak oluşturulmadı. CI yalnız rapor ve kaynak hash bütünlüğünü denetler; laboratuvarın HTTP testleri ayrı yerel yürütmede gerçekleştirildi.

## G-002 ikinci aşama (hardening)

- [İzole güvenlik laboratuvarı](../G002_IDENTITY/HARDENING/README.md), [redakte kanıt](../G002_IDENTITY/HARDENING/HARDENING_EVIDENCE.json), [SBOM](../G002_IDENTITY/HARDENING/SBOM.json) ve [kurulu bağımlılık kilidi](../G002_IDENTITY/HARDENING/LOCK.json).
- 53/53 yerel kabul; 200 paralel HTTPS isteğinin 100'ü geçerli ve 100'ü tenant dışı (tamamı reddedildi); 0 yetkisiz erişim. Önceki 40/40 rapor değişmedi. Rapor SHA-256: `f58fa2f5c3665a1480c9b1af2f9b098eed6aa1fc299915c3763dd28159adc242`; kaynak commit: `2dc11345c7e5ec7a0bdb7b0febc79c520d0566c9`.
- Owner, kalan güvenlik çalışmalarını ve PR kaydını izole kapsamda onayladı. TLS/MFA recovery, gerçek PDF/DXF parser, OS socket filtresi, fixture keyring ve şifreli rollback, yerel paket grafiği PASS. Gerçek AV motoru/DB, doğrulanmış CVE taraması, tam OS/filesystem izolasyonu UNKNOWN. C03 ve G-002 kapanmaz. V10, yaşayan uygulama, JWT/kasa ve iki AWS sunucusu değişmedi; yeni ücretli kaynak yok.
- Ayrı üretim IdP / KMS / staging, gerçek müşteri/yedek verisi ve dağıtık yük testleri bu çalışmanın kapsamı dışındadır. Yeni çalışma ayrı onay ve PR ile; CI yalnız rapor/source hash bütünlüğü ve metrikleri doğrular.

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
