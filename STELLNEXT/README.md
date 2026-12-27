# STELLNEXT — Ürün ve sistem yönetim merkezi

**Sürüm:** v1.0.0 · **Tarih:** 2026-12-27 · **Durum:** yönetim standardı / hedef mimari

> **Gir → Anlat → Çöz → Çık.**

Kullanıcı teknik terim, kurulum veya terminal bilmek zorunda değildir. Güvenli bir giriş yapar, kendi dilinde niyetini anlatır, önizleme ve gerekiyorsa maliyet/onay görür, iş arka planda tamamlanır; sonucu webden tek tıkla indirir veya izinli bir bağlantıyla paylaşır. Ağır işlem sırasında ekran donmaz. Başarısız işlem güçlü bir hata mesajı, tekrar deneme ve varsa kredi iadesi sunar.

STELLNEXT, mevcut V10 sistemini yeniden açan bir proje değildir. Kilitli ürünün üzerinde **gelecekteki işleri yöneten, versiyonlanabilir bir anayasa ve operasyon defteri** olarak çalışır. Bu klasördeki hedefler kurulu hizmet, çalışan entegrasyon veya gelir kanıtı değildir. Mevcut [operatör kuralları](../OPERATOR_RULES.md), [sistem durumu](../SYSTEM_STATE.json), [V10 kapanış protokolü](../docs/v10/16_V10_CONTEXT_CONTINUATION_PROTOCOL.md) ve [UI freeze](../V10_STATE_FREEZE_NOTE_20260321.md) geçerliliğini korur. Çelişkide işlemi durdur, sahibine bildir.

## Üç otorite, üç sınır

| Bileşen | Sahip olduğu alan | Yapmayacağı iş |
|---|---|---|
| STELLCODEX | Beyaz, sade ürün arayüzü; giriş, niyet, onay, sonuç ve paylaşım | İş kararı, kota kararı, görev yürütme veya durumun otoritesi |
| STELL.AI | Bağımsız zeka, politika denetimi, sağlık, öneri, proaktif bildirim | Kuyruğu doğrudan değiştirmek, izinsiz eğitim, ödeme/deploy, gizli anahtar okumak |
| ORCHESTRA | İş kaydı, durum makinesi, kuyruk, worker ve yürütmenin otoritesi | UI tasarlamak, onaysız ticari karar, kural ihlalini geçersiz kılmak |

GitHub (stellcodex + infra) kod, sözleşme, kural, IaC ve release manifestinin tek doğru kaynağıdır. Şifrelenmiş kalıcı veri, imzalı yedekler ve geri yükleme kanıtı Drive + ayrı nesne depolamada (MinIO/S3) tutulur. PostgreSQL çalışma verisinin otoritesidir; Redis dağıtım/cache katmanıdır. EC2 ve worker'lar tamamen harcanabilirdir. Ana AWS sunucusu (backend/AI/hafıza) ve ayrı CAD işçi sunucusu birbirinden izole kalır; Render yedek adayıdır, otomatik kaynak açılmaz. Bu dağılımın gerçek güncel envanteri ayrıca doğrulanmalıdır.

## Tek çekirdek, bağımsız ürünler

| Ürün | İlk değer |
|---|---|
| StellView Doc | PDF/ofis görüntüleme, not, düzenleme, imza akışı |
| StellOffice | Belge, tablo, sunum işleme ve dönüştürme |
| StellExplorer / StellDrive | Gezgine benzer dosya yönetimi, cihazlar arası izinli yerel/hibrit senkron |
| StellView 2D/3D | DXF, 3D görüntüleme ve teknik ölçüm |
| StellCAD | STEP/IGES/STL/OBJ/DXF dönüşüm, kalıp yardımcıları, mesh → yüzey/katı, görselden 3D |
| StellStudio | Hızlı özgün görsel düzenleme, AI üretimi ve paylaşım |
| StellGames | Özgün 2D/3D oyunlar, WebGL/Canvas, ortak hesap/kayıt/kredi |
| StellMacros | SolidWorks VBA/CAD makroları ve doğrulanmış otomasyon pazarı |

Her modül gelecekte kendi klasöründe, bağımsız bağımlılık/sürüm/derleme/test/mağaza paketi ve standart REST/JSON/event adaptörü ile yayınlanabilir. STELLCODEX bunları bağlayan giriş noktasıdır; ürün bağımsız satılabilir. Örnek klasör yapısı [mimaride](ARCHITECTURE.md) bulunur; mevcut kod ağacı bu çalışma kapsamında değiştirilmez.

## Hızlı başlangıç (yerel, ücretsiz, ağsız)

Depo kökünden Python 3.10+ ile:

```bash
python3 -B STELLNEXT/TOOLS/stellnext.py audit
python3 -B -m unittest discover -s STELLNEXT/TOOLS -p 'test_*.py' -v
python3 -B STELLNEXT/TOOLS/stellnext.py status
```

- Audit sıfır çıkış kodu: dosya yapısı, kural şeması/çakışmaları, hedef durumları ve kapanış metadatası tutarlı. Gerçek hizmet sağlığı veya runtime testi değildir.
- Bir değişikliği değerlendirirken `audit --base-ref origin/main` çalıştır. İlk kuruluşta baselineda STELLNEXT yoktur; sonraki PR'larda P0 kurallarının korunması kontrol edilir.
- Kural eklemek için [kural şablonunu](RULES/04_CUSTOM_RULES_TEMPLATE.md), hedef için [hedef formatını](01_PLANLANANLAR/README.md) kullan.
- Kapanışın şartları için [aktif işler](02_DEVAM_EDENLER/README.md) ve [tamamlananlar](03_TAMAMLANANLAR/README.md) defterlerine bak.

## Yönetim kapıları

1. Kullanıcı hedefi bildirir; Stell AI öneriyi hedef ve ölçülebilir kabul kriteri haline getirir.
2. Sahip onayıyla ayrı branch/PR; hedef yalnız PLANLANANLAR → DEVAM EDENLER geçer.
3. ORCHESTRA işi izler; STELL.AI bağımsız şekilde test/kanıtları toplar. Her eksik kriter açık kalır.
4. Release gate, sürüm, rollback, güvenlik, cihaz ve runtime kanıtları geçmeden hedef kapanmaz.
5. Onaylı kapanış, kanıt özeti ve bildirim GitHub'a kaydedilir. Ekran görüntüsü veya bir modelin beyanı tek başına yeterli değildir.
6. Sağlık kötüleşirse yeni olay/açık iş açılır; eski kanıt silinmez veya V10 fazı yeniden açılmaz.

| Belge | Otorite |
|---|---|
| [Mimari](ARCHITECTURE.md) | Bileşen ve sözleşmeler, kurtarma |
| [Gelir](MONETIZATION.md) | Ürün paketleme, kota, birim ekonomi |
| [Geliştirmeler](SYSTEM_IMPROVEMENTS.md) | Güvenlik, SLO, maliyet, MVP ve kontrol sistemi |
| [Kural motoru](RULES/00_RULE_ENGINE.md) | Kural yaşam döngüsü ve denetim |
| [Yol haritası](01_PLANLANANLAR/ROADMAP.md) | Öncelikli hedefler, kabul kriterleri |
| [Araçlar](TOOLS/README.md) | Yerel doğrulama ve sınırlar |

Bu sistem başka klasör, canlı sunucu, veri, anahtar, kasayı veya ücretli kaynakları kendiliğinden değiştirmez. Canlı uygulama ve dağıtım ayrı PR/onay gerektirir. G-001 için ayrı owner onayıyla mevcut korumalı CI gate'e STELLNEXT denetimi eklenir; [gerçek kanıt ve komutlar](TOOLS/README.md).
