# 02 — Devam edenler

**Aktif hedef:** G-001 — owner onayıyla CI gate entegrasyonu. Gerçek runner kanıtı ve kapanış onayı henüz yok.

```stellnext-goals
[
  {
    "id": "G-001",
    "title": "Yaşayan dokümantasyon ve release gate bağlama",
    "status": "IN_PROGRESS",
    "priority": "P0",
    "owner": "Owner / DevOps",
    "modules": [
      "GOVERNANCE",
      "INFRA"
    ],
    "dependencies": [],
    "outcome": "Her STELLNEXT PR'ında denetim şartı ve kural değişikliği geçmişi.",
    "scope": "Mevcut PR gate entegrasyonu ayrı izinli iş; V10 ve canlı kaynak değişmez.",
    "criteria": [
      {
        "id": "C01",
        "kind": "runtime",
        "test": "Ayrı PR'da validator ve negatif testler gerçek CI runner'da çalışır; bilinçli çakışma merge'i bloke eder."
      },
      {
        "id": "C02",
        "kind": "security",
        "test": "Diff yalnız onaylı yollar; P0 değişimi ve scope ihlali reddedilir."
      }
    ],
    "active": {
      "assignee": "agent:devops-g001",
      "approved_by": "owner:stellcodex",
      "approved_at": "2026-12-27T15:03:17Z",
      "started_at": "2026-12-27T15:03:17Z",
      "next_review_at": "2026-12-28T15:03:17Z",
      "blockers": [
        "GitHub CI doğrulaması ve owner kapanış onayı bekleniyor."
      ],
      "scope_ref": "approval:g001-20261227"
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
