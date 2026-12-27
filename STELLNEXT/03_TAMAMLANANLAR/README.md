# 03 — Tamamlananlar

**Doğrulanmış kapanış:** G-001 — korumalı release gate entegrasyonu. 43/43 gerçek GitHub Actions runner testi başarılı; bu kapanış yalnız CI yönetişimi içindir, üretim sağlığı iddiası değildir.

```stellnext-goals
[
  {
    "id": "G-001",
    "title": "Yaşayan dokümantasyon ve release gate bağlama",
    "status": "COMPLETED",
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
      "blockers": [],
      "scope_ref": "approval:g001-20261227"
    },
    "evidence": [
      {
        "criterion_id": "C01",
        "kind": "runtime",
        "result": "PASS",
        "environment": "isolated-staging",
        "observed_at": "2026-12-27T15:05:27Z",
        "commit": "5fe5e39c7c5c16d33c00148d9ef9a22a1858736f",
        "artifact_ref": "evidence:G-001-C01",
        "artifact_sha256": "ae4634e5937b791f9c82585d84412196123b7b5a4b9e5963e39cf5bbd604bd4c",
        "producer": "github-actions:run-52127334731",
        "reviewer": "owner:stellcodex",
        "summary": "GitHub Actions run 52127334731: trusted/candidate audit, zorunlu gate ve 43/43 test PASS; bilinçli çakışma izole Git deposunda gerçek nonzero CLI ile reddedildi. Zorunlu backend-contracts sonucu merge için gerekli."
      },
      {
        "criterion_id": "C02",
        "kind": "security",
        "result": "PASS",
        "environment": "isolated-staging",
        "observed_at": "2026-12-27T15:05:27Z",
        "commit": "5fe5e39c7c5c16d33c00148d9ef9a22a1858736f",
        "artifact_ref": "evidence:G-001-C02",
        "artifact_sha256": "8ddbd1e963eb23e55e785efcf183d49cb3c0913fa984a6071f72d34947853e6b",
        "producer": "github-actions:run-52127334731",
        "reviewer": "owner:stellcodex",
        "summary": "GitHub compare yalnız 9 onaylı yol; P0/aday validator bypass ve mixed-scope denemeleri CI runner içinde reddedildi. Ana dal koruması ve iki zorunlu check salt okunur doğrulandı."
      }
    ],
    "completion": {
      "approved_by": "owner:stellcodex",
      "approved_at": "2026-12-27T15:11:11Z",
      "closed_at": "2026-12-27T15:11:11Z",
      "release_ref": "pr:187",
      "notification_event_id": "goal-g001-completed-20261227"
    }
  }
]
```

## G-001 — doğrulama kaynakları

- [Uygulama PR #187](https://github.com/stellcodex/stellcodex/pull/187) ve [gerçek GitHub CI](https://github.com/stellcodex/stellcodex/actions/runs/52127334731).
- C01: [izole CI kanıtı](EVIDENCE/G-001-C01.txt); C02: [kapsam ve güvenlik kanıtı](EVIDENCE/G-001-C02.txt). Kayıttaki SHA-256 değerleri bu dosyaların birebir UTF-8 baytlarına aittir; kaynak [owner onaylı redakte runner özeti](https://github.com/stellcodex/stellcodex/pull/187#issuecomment-8123383249) ile yeniden eşleştirildi.
- Bu kamuya açıklanabilir CI kanıtında kaynak GitHub Actions ve gerçek test merge SHA; özel veri veya üretim logu yok. Bağımsız kriptografik imza iddia edilmez; hash ve doğrudan GitHub kaynak doğrulaması owner tarafından kabul edilen kanıttır. Üretim kanıtı için özel ve imzalı artifact şartı korunur.
- Kayıt zamanı kapanış kararıdır; kesinleşme bu kayıt PR'ının release gate sonrası main'e merge edilmesiyle olur.
- Bildirim event ID kaydedildi; ORCHESTRA/Telegram/push/e-posta gönderimi G-004 kapsamındadır ve gönderilmiş sayılmaz. Üretim sağlığı UNKNOWN (canlı kontrol yapılmadı); sağlıklı mesajı üretilmez.

## Kapanış kanıtı

Kayıt, aktif kaydın ID, outcome, scope, dependencies ve tüm kriterlerini korur. Status COMPLETED; `active` geçmişi korunur. `evidence` dizisinde her kriter için tek, ayrı kural/test sonucu:

| Alan | Format |
|---|---|
| criterion_id / kind / result | C01 ve kayıtlı kind; PASS (FAIL/UNKNOWN kapanamaz) |
| environment | local-execution, isolated-staging, production veya clean-room; gerçek hedef belirtilir, mock değil |
| observed_at | timezone-aware UTC ISO 8601 |
| commit | Test edilen sürümün tam 40 karakter SHA-1 veya 64 karakter SHA-256 Git hash'i |
| artifact_ref / artifact_sha256 | evidence: ile başlayan opak referans ve 64 karakter küçük harf SHA256; private, imzalı artifact'e yetkili erişim |
| producer / reviewer | farklı sorumlu/inceleyici kimlikleri; AI kendi kanıtını onaylayamaz; tek owner varsa bağımsız araç üreticisi + sahibi reviewer |
| summary | gözlemlenen ölçüm ve sonuç, PII/sır yok |

`completion` alanı: approved_by (owner kimliği), approved_at (UTC), closed_at (UTC), release_ref (PR/release opak referans), notification_event_id (benzersiz event ID). Kapanış onayı test üreticisinden bağımsız ve kanıt sonrası yapılır. Gerçek runtime kriteri, ilgili çalışan sistemi veya clean-room recovery'yi test eder; yalnız fixture/mocked health sonucu gerçek ortamın kanıtı değildir. Geçmiş kayıt değişmez; yeni hata için yeni olay/hedef açılır. Geriye dönük silme/durum gerilemesi normal PR ile yasaktır.

## Kapanış bildirimi

1. Owner ve release gate onaylandı; bütün kriter, bağımlılık ve gerçek artifact imza/hash/ortam kontrolü PASS.
2. GitHub PR kapanışı kayda alır. ORCHESTRA completion event'i idempotent üretir; STELL.AI izinli kanallarda bir kez iletir.
3. Gerçek sağlık kanıtı güncelse (pilot 5 dk içi, ilgili servislerin health ve queue kontrolleri), mesaj:

> Stell sistem sağlıklı durumda, [hedef adı] hedefi doğrulandı ve kapatıldı. Bir sonraki aşama için geliştirmek istediğiniz bir öneriniz var mı?

Sağlık UNKNOWN/DEGRADED ise bunu açıkça bildir ve ayrı olay aç; yanlış “sağlıklı” mesajı yok. İletim kaydı event ID, kanal, UTC, teslim/ACK ve redakte özet.

Yerel audit alanların eksiksizliğini, bütün kriterlerin PASS olduğunu, bağımlılığı ve zaman sırasını kontrol eder. Şifreli artifact'i indirmez, gerçek imza veya personel yetkisini doğrulamaz; bağımsız gerçek gözden geçirme olmadan kapanış yetkisi vermez. Üretim kanıtı özel depoda, GitHub'da sadece ihtiyaç duyulan redakte metadata. G-001 için kullanıcıya bu etkileşimde kapanış sonucu bildirilir; harici kanal teslimi/ACK henüz yok.
