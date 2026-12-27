# Kural motoru — karar, sürüm ve çakışma protokolü

**Sürüm:** v1.0.0 · **Durum:** aktif STELLNEXT dokümantasyon standardı; mevcut operatör anayasasının yerine geçmez.

## Hiyerarşi

1. Yürürlükteki hukuk, güvenlik/izin sınırları, mevcut V10 kilitleri ve sahibin açık yetki kapsamı; STELLNEXT bunları gevşetemez.
2. P0 Kritik: güvenlik, veri, izolasyon, lisans, release, bütçe; ihlal veya belirsiz kanıt STOP. Çekirdek P0, olağan PR ile değiştirilmez/silinmez. Anayasal major değişim ayrı açık sahip kararı, bağımsız inceleme ve migration/rollback planı gerektirir; validator normal işlemlerde bunu reddeder.
3. P1 Standart: uygulanması zorunlu; istisna yalnız sahip onayı, süre, risk ve kanıt ile ayrı PR; P0'a karşı istisna yok.
4. P2 Öneri: pilot ve ölçüm sonrası P1'e yükseltilebilir; P0/P1'i geçersiz kılamaz.

Çelişki halinde yüksek öncelik fiilen uygulanır, daha düşük çelişen kural ise **aktif kural setine kabul edilmez**. Aynı seviyede otomatik kazanan yok. P0/P0 çatışmasında tüm etkilenen işlem durur; insan çözümü gerekir. AI öneri sahibidir; karar ve yetki kaynağı değildir.

## Kural şeması

Numaralı çekirdek dosyaları ve `RULES/RULE-<ID>.md` modüler dosyaları birer bağımsız normatif Markdown'dır. Her normatif dosyada tek `stellnext-rules` JSON fenced block bulunur ve dizi içinde her kural:

| Alan | Format / amaç |
|---|---|
| id | CORE-001, UX-001, AI-001 veya CUSTOM-001 gibi benzersiz ve sabit |
| title | eylemi anlatan kısa isim |
| priority | P0, P1 veya P2 |
| modules | ALL veya STELLCODEX, STELL_AI, ORCHESTRA, INFRA, SECURITY, QUOTA, DOC, OFFICE, FILES, CAD, STUDIO, GAMES, MACROS, GOVERNANCE |
| version | major.minor.patch; v1.0.0 başlangıç |
| verification | kısa, yürütülebilir test/kanıt açıklaması |
| constraints | key / op / value dizisi; eq, min, max; aynı key aynı anlam/birim |
| requirement | kesin, tek anlamlı kural cümlesi |

ALL her modülü kapsar ve tek başına yazılır; modül listeleri çakışıyorsa aynı anahtar analiz edilir. Örneğin `async.sync_max_ms max 2000` bir sınırdır; başka kural aynı scope'ta min 3000 isterse çelişir. Eşitlik ile sınır, iki eşitlik ve alt/üst sınırlar kontrol edilir. Numeric değerler sonlu sayılar, booleans/string yalnız eq. Scope key kataloğu normatif dosyaların constraint alanıdır; yeni key'e anlam/birim ekle. Farklı key'ler arasındaki anlamsal çakışmayı validator otomatik bilemez.

## Değişiklik yaşam döngüsü

1. Sahibin doğal dil hedefi → gerekçe, etkilenen modüller, öncelik, doğrulama ve constraint. Branch'te dosya ekle (otomatik örnek: [şablon](04_CUSTOM_RULES_TEMPLATE.md)).
2. `python3 -B STELLNEXT/TOOLS/stellnext.py audit --base-ref origin/main` ve unit testleri. Base ref PR'ın gerçek target SHA'sı ile sabitlenebilir. Conflict, eksik version, ID, modül, test veya P0 değişimi PR'a giremez.
3. STELL.AI semantik etki analizi, mevcut V10 yasakları, runtime ve lisans/kota/güvenlik bağımlılıkları; kullanıcı/owner onayı. Kural yürütücüye taşınmadan policy-as-code test ve release gate.
4. Yeni kural v1.0.0; açıklama minor olmayan düzeltme patch; davranış daraltma/ekleme minor (uyumluluk matrisine göre); breaking değişim major ve migration. ID asla yeniden kullanılmaz. P1/P2 güncellemesi daha yüksek version + [CHANGELOG](CHANGELOG.md) satırı; kaldırma yerine emeklilik/yerine geçen ID ve geçmişi koruyan ayrı yönetişim PR'ı (v1 araç silmeyi reddeder).
5. PR scope ve evidence, owner review, mevcut release gate; merge sonrası yürürlüğe girecek runtime politikalar ayrıca uygulanır. Belgeler kendi başına runtime yetkisi oluşturmaz.
6. Aylık gözden geçirme: teknoloji/SDK/lisans/platform kuralı değişmiş mi, kanıt kaç yaşında, SLO ihlali var mı; değişiklik önerisi ve risk raporu. Kritik yeni güvenlik riski derhal eskalasyon.

Yerel denetleyici hata halinde nonzero döner, ağ/cloud/secret erişmez. G-001 açık owner onayıyla korumalı GitHub release gate içinde STELLNEXT denetimini tanımlar; ayrıntı ve çalışma kanıtı [araçlar belgesinde](../TOOLS/README.md).
