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
        "Owner kabul raporu incelemesi ve resmi kapanış onayı bekleniyor.",
        "Gerçek üretim IdP/KMS bağlantısı, kapsamlı güvenlik taraması ve canlı geçiş bu izole kapsamda yapılmadı; ayrı onay gerektirir."
      ],
      "scope_ref": "approval:g002-isolated-20261227"
    }
  }
]
```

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
