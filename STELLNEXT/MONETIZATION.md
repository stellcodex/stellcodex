# Tek Çekirdek, Çoklu Ürün — gelir stratejisi

**Sürüm:** v1.0.0 · **Durum:** doğrulanacak ticari tasarım; fiyatlar, komisyonlar ve gelir tahminleri teklif/garanti değildir.

## 1. Paket mantığı

Aynı kimlik, dosya altyapısı, ORCHESTRA ve kota motoru; farklı ürün/özelliğe ayrı entitlement. Kullanıcı sadece ihtiyacı olanı alır. Örneğin mühendislik paketinde 2D görüntüleme, 3D görüntüleme, dönüştürücü, kalıp yardımcısı, tersine mühendislik ve AI görselden 3D ayrı SKU olabilir. Görüntüleme güvenli ücretsiz giriş; krediyle ağır işlem; Pro ile yüksek kota ve iş akışları; takımda paylaşım, audit ve merkezi fatura. Kullanıcıya aynı işlem için birden fazla zorunlu ücret yansıtma.

| Modül / özellik | Ücretsiz giriş (pilot kota) | Aylık abonelik | Kredi / kullandığın kadar öde | Tekil uygulama / mağaza | Geliştirici API | Dijital içerik pazarı |
|---|---|---|---|---|---|---|
| StellView Doc | 10 küçük işlem/ay, yerel önizleme | Toplu PDF, OCR, not, export | sayfa, OCR süresi | Doc Lite/Pro; platforma göre IAP | PDF/OCR/merge endpoint | belge ve form şablonları |
| StellOffice | 5 basit export | biçimlendirme, toplu export, takım | sayfa/süre veya belge boyutu | Office dönüşüm aracı | import/export API | Word/Excel/sunum şablonları |
| StellExplorer / StellDrive | Yerel tarama, 1 GB örnek cloud | depolama, geçmiş, sync, paylaşım | GB-ay/egress; aşım onayı | bağımsız Explorer/sync | dosya/event API | klasör düzeni/iş akışı şablonu |
| StellView 2D/3D | 10 küçük önizleme/ay | sınırsız yerel görüntüleme, ölçüm ve markup (fair-use cloud) | büyük preview/tessellation | 2D Viewer ve 3D Viewer ayrı | preview/metadata API | DXF blokları ve açık varlıklar |
| StellCAD Convert | 3 küçük dönüşüm/ay | batch, queue önceliği, rapor | format, CPU-dk veya kompleksite kademesi | Convert Lite/Pro | STEP/IGES/STL/OBJ/DXF API | format presetleri |
| StellCAD Mold / Reverse | demo fixture ve rapor | kalıp analizi, mesh onarım, ekip | analiz/mesh CPU-dk, AI 3D | Mold Tools / Reverse | geometri doğrulama API | kalıp yardımcı şablon ve makroları |
| StellStudio | 10 yerel düzenleme, 1 demo AI | düzenleme, export ve marka kitleri | AI generation/megapiksel | Studio Lite/Pro | image edit API | orijinal tasarım kitleri |
| StellGames | ücretsiz temel özgün oyun | oyun pass, kayıt ve kozmetik paket | sadece açıkça fiyatlanmış dijital içerik; gameplay'i kilitleme yok | Google Play/App Store ve Web | yaşa uygun save/leaderboard API | lisanslı özgün oyun varlıkları |
| StellMacros | örnek makro ve statik tarama | sürüm uyumluluk, batch doğrulama | sandbox run/test veya özel üretim | Macro Validator | script doğrulama API | imzalı SolidWorks VBA/CAD makro ve otomasyon paketleri |

Kota değerleri düşük riskli pilot önerisidir, gerçek kullanım/birim maliyet ölçülmeden satışa açılmaz. Yerel işlemlerde gizlice tüketim kaydı veya ücret yok. Mağaza satışında platformun ödemeler, abonelik, iade, vergi, harici bağlantı kuralları yayın anında resmi kaynaklarla doğrulanır; lisans, gizlilik ve ülkeye uygun fatura süreci hukuk/mali uzman onayından geçer. RapidAPI gibi API pazarları; Gumroad, Lemon Squeezy veya içeride dijital pazar adaylarıdır, mevcut entegrasyon veya koşul iddiası değildir.

## 2. Merkezi Quota Engine

Kimlik ve tenant scope, product_id, capability_id, plan_id, plan_version, entitlement, usage dimension, wallet, tarifelerin valid_from ve valid_until zamanı. Aynı ledger her ürün/oyun için ortak ama ücretsiz kotalar modül bazlı; çocuk oyun hesabına bütçe, ebeveyn izinleri ve satın alma kilidi. Kota politikasının versiyonu işlemin kabulünde dondurulur. Para (küçük para birimi, tamsayı) ve kredi (tamsayı) ayrı; kayan nokta muhasebesi yok.

1. Tahmin: dosya tipi, boyut, sayfa, CPU/GPU bütçesine göre ücretsiz/kredi/abonelik hakkını sun.
2. Atomik rezervasyon: tenant × wallet, idempotency key, job ID, max cost; DB lock / serializable transaction. Yetersiz bakiye ise 402/429 benzeri açıklamalı yanıt; gizli aşım yok.
3. Worker işi çalıştırır; kaynak ölçümü güvenilir server-side. İş terminal olunca aynı transaction/outbox ile ledger settle; rezerveden fazla ücret yalnız yeni kullanıcı onayıyla.
4. Başarısız/iptal edilen işte koşula uygun release/refund; tekrar teslim ve ödeme webhook duplicate ise no-op. Replay/reconciliation günlük; kredi defteri immutable, düzeltme karşı kayıt.
5. Ödeme sağlayıcı checkout, tokenizasyon ve imzalı webhook; kart verisi platformda tutulmaz. 1 sipariş → 1 bağlı entitlement; chargeback ve refund sözleşmesi; mutabakat, fraud, müşteri desteği.
6. Plan değişikliği, vergi ve kampanya geçmişi; kullanıcı kendi tüketimini ve ücret nedenini görür. Admin'in kredi yüklemesi audit + ayrı yetki; ödeme veya ücretli kaynak açma yetkisi AI'ya verilmez.

API: GET /v1/quota, POST /v1/quota/quote, POST /v1/quota/reservations, POST /v1/quota/settlements (son ikisi internal service scope). Event: quota.reserved.v1, quota.settled.v1, quota.released.v1, payment.confirmed.v1. İmzalı webhook replay koruması, tanımlı iade SLA, kullanıcı işlemiyle transaction correlation.

## 3. Birim ekonomi ve fiyat kapısı

Kohort bazında net gelir = satış - vergi - mağaza/ödeme komisyonu - iadeler. Katkı = net gelir - compute - storage/egress - model/üçüncü taraf maliyeti - ölçülebilir destek maliyeti. İş başına p50/p95 maliyet ve p95 süre kaydı. Pilot fiyat tabanı = p95 değişken maliyet / (1 - hedef katkı marjı), hedef %60 pilot varsayımı; gerçek komisyon ve vergi dahil yeniden hesaplanır. Sabit maliyet, müşteri edinimi ve churn ayrıca raporlanır. Marketplace satıcı payı/iade politikası açık, sahte satış/teşvik yok.

- Bütçe koruması: tenant günlük limit, model başına maliyet tavanı, toplam anlık concurrency, ücretsiz kotada dosya/CPU sınırı; cap aşıldığında harcamayı durdurup onay iste.
- Fiyat A/B testi yalnız şeffaf, izinli kohort ve eski sözleşme korunarak; iptali kolay, karanlık tasarım yok.
- Kredi bakiye/son kullanma/iade koşulları kullanıcıya satın almadan önce; mağaza ve ülke gereksinimleri doğrulanır.

## 4. Nakit akışı önceliği

1. StellView 2D/3D + StellCAD Convert: mevcut CAD birikimi ve mühendislik müşterisinin dönüştürme/ölçme ihtiyacı. İlk ücretli SKU dönüştürücü, bağımsız viewer ücretsiz tanıtım.
2. StellView Doc: çok geniş kitle, PDF böl/birleştir/önizle gibi deterministik ve düşük maliyetli işler. Premium batch/OCR ölçüldükten sonra.
3. StellMacros: SolidWorks/CNC/kalıp topluluğuna güvenilir imzalı, sürüm uyumlu makro. Kullanıcının sahip olduğu lisanslı ortamda test; telif ve güvenlik doğrulaması.

İlk üç MVP'nin puanları ve go/no-go ölçümleri [SYSTEM_IMPROVEMENTS](SYSTEM_IMPROVEMENTS.md) içinde. Oyun, AI 3D üretim ve gelişmiş Ofis düzenleme; maliyet, uyumluluk ve talep ispatı sonrası. Kurumsal OEM/white-label SDK ve koltuk lisansı, CAD büroları için batch API, üreticiye özel preset mağazası ve ekip denetim raporu B2B ek gelir yolları; özgün marka ve açık sözleşme korunur.
