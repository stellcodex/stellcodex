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
        "C03 teknik aday regresyonu PASS (106/106; 26/26 PyPI, 0 OSV eşleşmesi); aday kanıtının owner onayı ve resmi hedef kapanış onayı henüz yok. Eski lock tarihsel FAIL olarak korunur.",
        "Gerçek AV (sentetik clean/EICAR) ve dar fixture kernel izolasyonu PASS; tüm üretim servisi/container izolasyonu, gerçek IdP/KMS ve canlı geçiş kapsam dışı, ayrı kanıt/onay gerektirir.",
        "Geçici aday workflow'u kaldırıldı, main'e alınmadı. Mevcut JWT/kasa/AWS korunur."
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
        "observed_at": "2026-12-27T15:54:59Z",
        "commit": "59bfcf2416deae2cd1c181d1983d1ab80f8a62c8",
        "artifact_ref": "evidence:G002-CANDIDATE",
        "artifact_sha256": "3b3df19b77c9d53f4c445b81b71b27712eb06bff1b8013504b5dad6e0e35736b",
        "producer": "github-standard-runner:candidate-regression",
        "reviewer": "agent:g002-verification",
        "summary": "Gerçek aday ortamında 40/40 temel, 53/53 hardening, 13/13 kernel PASS; 26/26 PyPI ve 0 OSV eşleşmesi. Eski pypdf API hatası 22 testten sonra yeniden üretildi; yalnız sentetik fixture yazımı düzeltildi. Önceki AV PASS. Teknik PASS, C03 owner onayı beklediği için UNKNOWN; hedef açık."
      }
    ]
  }
]
```

## G-002 kabul özeti

- [Gerçek yerel HTTP laboratuvarı](../G002_IDENTITY/README.md), [redakte kanıt dosyası](../G002_IDENTITY/ACCEPTANCE.json): 40/40 senaryo, 100/100 tenant dışı isteği reddedildi.
- Rapor SHA-256: `f90149d959a2941c4ccc006198708fd3c00baa9d73f3527d21a9b5a330279d81`; test edilmiş kaynak GitHub commit SHA: `145b6c67661d757d6e804c6f844005c31454407f`. Kaynak dosyalarının hash'leri raporda; mevcut gate bunları standard-library ile tekrar denetler.
- C01/C02 izole çalışma PASS; önceki 40/40 rapor owner tarafından onaylandı ve PR #189 main'e alındı. C03 genişletilmiş yerel testleri PASS; önceki SCA ve aday regresyonu tarihsel FAIL; dördüncü aşamada teknik aday regresyonu PASS. Owner onayı beklenir. Kanıt imzalı üretim artefact'i değildir; test koşullarında rastgele üretilmiş hesap/kasa/anahtarlar kullanıldı.
- Canlı sistem veya AWS erişimi yapılmadı; ücretli kaynak oluşturulmadı. CI yalnız rapor ve kaynak hash bütünlüğünü denetler; laboratuvarın HTTP testleri ayrı yerel yürütmede gerçekleştirildi.

## G-002 ikinci aşama (hardening)

- [İzole güvenlik laboratuvarı](../G002_IDENTITY/HARDENING/README.md), [redakte kanıt](../G002_IDENTITY/HARDENING/HARDENING_EVIDENCE.json), [SBOM](../G002_IDENTITY/HARDENING/SBOM.json) ve [kurulu bağımlılık kilidi](../G002_IDENTITY/HARDENING/LOCK.json).
- 53/53 yerel kabul; 200 paralel HTTPS isteğinin 100'ü geçerli ve 100'ü tenant dışı (tamamı reddedildi); 0 yetkisiz erişim. Önceki 40/40 rapor değişmedi. Rapor SHA-256: `f58fa2f5c3665a1480c9b1af2f9b098eed6aa1fc299915c3763dd28159adc242`; kaynak commit: `2dc11345c7e5ec7a0bdb7b0febc79c520d0566c9`.
- Owner, kalan güvenlik çalışmalarını ve PR kaydını izole kapsamda onayladı. TLS/MFA recovery, gerçek PDF/DXF parser, OS socket filtresi, fixture keyring ve şifreli rollback, yerel paket grafiği PASS. Bu ikinci aşamada AV/CVE/tam izolasyon UNKNOWN idi; üçüncü aşamada gerçek AV ve dar fixture kernel izolasyonu PASS, eski lock CVE ve ilk aday regresyonu FAIL idi; yeni aday sonucu dördüncü aşamada PASS. C03 ve G-002 owner onayı olmadan kapanmaz. V10, yaşayan uygulama, JWT/kasa ve iki AWS sunucusu değişmedi; yeni ücretli kaynak yok.
- Ayrı üretim IdP / KMS / staging, gerçek müşteri/yedek verisi ve dağıtık yük testleri bu çalışmanın kapsamı dışındadır. Yeni çalışma ayrı onay ve PR ile; CI yalnız rapor/source hash bütünlüğü ve metrikleri doğrular.

## G-002 üçüncü aşama (kalan kontroller)

- [İzole kernel kanıtı](../G002_IDENTITY/RESIDUAL/KERNEL_EVIDENCE.json), [harici redakte güvenlik kanıtı](../G002_IDENTITY/RESIDUAL/EXTERNAL_EVIDENCE.json), [runbook](../G002_IDENTITY/RESIDUAL/README.md). Harici rapor SHA-256: `227a4af976247d06a06d57122ec659d88404f87f977f2bf945cec6e865346573`.
- Gerçek ClamAV motoru ve doğrulanmış resmî DB: clean 0, EICAR 1 (PASS; runner job 161202965656).
- Tam eski lab lock 26/26 PyPI exact-version doğrulandı. OSV 30 advisory eşleşmesi (alias olabilir) iki test paketinde FAIL; [tarama](https://github.com/stellcodex/stellcodex/actions/runs/52132320846). Aday 26 paket graph 0 eşleşme; 40/40 eski HTTP kabulü PASS, 53 senaryolu hardening koşumu iki kez rapor üretemeden FAIL. [Aday koşumları](https://github.com/stellcodex/stellcodex/actions/runs/52132673697), [tanı tekrarı](https://github.com/stellcodex/stellcodex/actions/runs/52132869693). O aşamada neden doğrulanamadı; dördüncü aşamada yeniden üretildi ve giderildi. Eski lock ve önceki raporlar değiştirilmedi.
- Yerel 13/13 kernel izolasyon testi: dört fixture süreçte 44/44 dosya/soket/exec/spawn/connect engelleme probe'u, gerçek PDF/DXF parse ve dört HTTPS isteği. Önceden açılan loopback listener; production container/servis izolasyonu iddiası yok.
- Sadece owner onaylı geçici standard public runner; yeni ücretli kaynak yok. Workflow temizleme commit'i `2a2de9df1abcf07332e8d922af61e7f24cfe716f`, main'e hiç girmedi.
- Üçüncü aşama C03 FAIL olarak tarihsel kanıtta korunur; yeni aday sonucu aşağıdadır. Üretim erişimi veya mevcut JWT/kasa/AWS değişikliği yok.

## G-002 dördüncü aşama (aday bağımlılık regresyonu)

- [Aday runbook](../G002_IDENTITY/CANDIDATE/README.md), [gerçek aday kanıtı](../G002_IDENTITY/CANDIDATE/CANDIDATE_EVIDENCE.json), [kurulu aday lock](../G002_IDENTITY/CANDIDATE/LOCK.json). [Geçici ücretsiz koşum](https://github.com/stellcodex/stellcodex/actions/runs/52133428973), job 161205395991; kaynak commit `59bfcf2416deae2cd1c181d1983d1ab80f8a62c8`.
- PyJWT 2.15.1 / pypdf 7.4.2 dahil 26/26 kurulu tam sürüm PyPI doğrulandı, OSV gözleminde 0 eşleşme. Bu zamana bağlı bir taramadır; eski lock ve tüm tarihsel raporlar değişmedi.
- Eski hardening fixture'ı 22 PASS sonrasında `pypdf.errors.DeprecationError` ile durdu; sentetik aktif PDF üretimi `add_open_action(JavaScript(...))` API'sine taşındı. Güvenlik assertion'ları ve test manifestleri aynen korundu.
- 40/40 temel + 53/53 hardening + 13/13 kernel = 106/106 PASS. Aktif PDF ve bozuk PDF reddi, normal PDF kabulü; 200 paralel HTTPS isteğinde 100/100 tenant dışı reddi ve 0 yetkisiz erişim. Önceki bağımsız ClamAV testi de PASS.
- Workflow temizleme commit'i `ec7c906d3df142c361882a442256f66e285c4476`; dosya geçici dalın güncel halinde ve main'de bulunmuyor. Aday kilidi sadece lab içindir; üretime kurulmadı. Ücretli kaynak yok.
- Teknik kabul PASS, C03 formal onay beklediği için UNKNOWN; G-002 IN_PROGRESS. Gerçek üretim IdP/KMS, tüm servis izolasyonu ve canlı geçiş ayrı kapsamdır. CI kanıt/hash/manifest denetler, ücretsiz runtime ayrı koşumda gerçekleşti.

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
