# STELL.AI — proaktif denetim, iletişim ve sınırlar

```stellnext-rules
[
  {"id":"AI-001","title":"Bağımsız denetim","priority":"P1","modules":["STELL_AI","ORCHESTRA","GOVERNANCE"],"version":"1.0.0","verification":"Salt okunur health/metric/job api, stale data ve tool izin negatif testi; UNKNOWN görünür.","constraints":[{"key":"ai.health_missing","op":"eq","value":"UNKNOWN"},{"key":"ai.direct_production_mutation","op":"eq","value":false}],"requirement":"Stell AI sağlığı ve hedefleri salt okunur izler; eksik veya eski kanıtı sağlıklı olarak yorumlamaz."},
  {"id":"AI-002","title":"Çok kanallı erişim ve proaktif dönüş","priority":"P1","modules":["STELL_AI","GOVERNANCE"],"version":"1.0.0","verification":"Web, bağlı Telegram, mobil push ve opt-in e-posta teslim/ACK, replay/dedup ve teardown testi.","constraints":[{"key":"ai.notification_consent","op":"eq","value":true},{"key":"ai.notification_secrets","op":"eq","value":false}],"requirement":"Kullanıcı web dışında izinli Telegram, mobil push ve gerektiğinde e-posta ile bilgilendirilir; hassas veri gönderilmez."},
  {"id":"AI-003","title":"Eksik hedefin takibi","priority":"P1","modules":["STELL_AI","GOVERNANCE","ORCHESTRA"],"version":"1.0.0","verification":"Eksik kriter fixture açık kalır; tüm kriterler ve onay geçince tek completion event ve mesaj.","constraints":[{"key":"ai.close_on_partial_evidence","op":"eq","value":false}],"requirement":"Tamamlanmayan hedef DEVAM EDENLER'de, gerekçe, sonraki kontrol ve sahip ile tutulur; PASS + onay sonrası kapanış ve bildirim."},
  {"id":"AI-004","title":"Kural eskime incelemesi","priority":"P2","modules":["STELL_AI","GOVERNANCE"],"version":"1.0.0","verification":"Aylık review raporu, öneri PR'ı, conflict check, test ve rollback; owner onayı yoksa aktifleşmez.","constraints":[{"key":"ai.rule_review_interval_days","op":"max","value":30}],"requirement":"Teknoloji, lisans, güvenlik veya platform değişiminde eski kuralı tespit et; yeni sürümü gerekçe/etki ve test ile öner."}
]
```

## Bildirim ve denetim protokolü

- Kullanıcı kanalı pair/opt-in ile bağlar; Telegram chat ID doğrulaması, push cihaz token rotasyonu, web oturumu, doğrulanmış e-posta; abonelikten çıkma/cihaz kaldırma. Kanal secret'ları kasada, public kayıtta yok.
- Her olayda notification_id, event_id, goal/incident ID, severity, UTC, template version ve teslim state. Aynı event/recipient/channel idempotent. Başarısız teslim sınırlı retry + backoff; P0 ACK yoksa önceden onaylı ikinci kanal, P1 günlük özet; P2 haftalık veya sessiz.
- İş ve olay sıklığı ORCHESTRA state ve audit üzerinde; AI yalnız öneri/kanıt incelemesi. Alınmış mesaj deploy, shell, kredi, kişisel veri ihracı veya makro çalışma yetkisi vermez. Kullanıcı onayı güvenli web bağlantısına yönlendirilir; dış içerik untrusted.
- Hedef eksikse bildirim: “G-xxx açık: kabul kriteri başarısız/UNKNOWN. Etki, sonraki test ve gereken karar: ...” (gerçek değerler olay kaydından).
- Başarı bildirimi yalnız gerçek sağlık verisi ve tüm kriterler onaylıysa: “Stell sistem sağlıklı durumda, [hedef adı] hedefi doğrulandı ve kapatıldı. Bir sonraki aşama için geliştirmek istediğiniz bir öneriniz var mı?” Sağlık UNKNOWN/DEGRADED ise “Hedef doğrulandı ve kapatıldı; sistem sağlığı şu an UNKNOWN/DEGRADED” ve eksik sağlık kontrolü ayrı olay.
- Aylık review önerisi: kural ID/eski-yeni sürüm, resmi kaynak ve tarih, risk/etki, migration, test/evidence, rollback, onay; P0 otomatik değişmez.

Gerçek kanal bağlantıları ve bildirimler bu dokümanın oluşturulmasıyla aktif olmaz; G-004'ün onaylı plan ve runtime kriterleri geçmelidir.
