# 03 — Tamamlananlar

**Başlangıç durumu:** doğrulanmış runtime kapanışı yok. Boş kayıt bilinçli: herhangi bir hedefin uygulanmış veya hizmetin sağlıklı olduğu iddia edilmiyor.

```stellnext-goals
[]
```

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

Yerel audit alanların eksiksizliğini, bütün kriterlerin PASS olduğunu, bağımlılığı ve zaman sırasını kontrol eder. Şifreli artifact'i indirmez, gerçek imza veya personel yetkisini doğrulamaz; bağımsız gerçek gözden geçirme olmadan kapanış yetkisi vermez. Üretim kanıtı özel depoda, GitHub'da sadece ihtiyaç duyulan redakte metadata. Gerçek kapanış olmadığından şu an bildirim gönderilmez.
