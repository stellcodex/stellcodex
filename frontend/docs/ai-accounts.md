# StellCodex yapay zekâ hesapları

Aynı kuruluş veya projedeki anahtarlar ortak kota kullanabilir. Profil sayısı kullanılabilir kredi miktarını göstermez.

## Kullanım

1. Yönetim → Bağlantılar bölümünde kasayı açın. Kartlarda bugünkü ve aylık kalan site denemelerini kontrol edin. Başarısız denemeler de bu sayılara girer. Dönemler UTC ile değişir. Sağlayıcının bildirdiği kısa süreli istek sınırı ve yenilenme zamanı varsa ayrıca görünür.
2. Kasa açık ve sekme görünürken DeepSeek bakiyesi ve OpenRouter anahtar kullanımı beş dakikada bir kontrol edilir. OpenRouter hesap kredisi ayrıca yetki varsa görünür. Sorgular mesaj göndermez. Sonuç ve zaman şifreli kasada tutulur. Yetersiz bakiye veya bitmiş anahtar limiti beş dakika boyunca seçimi durdurur. Ödeme sonrası yeniden sorgulayın. OpenRouter anahtar limitinin olmaması hesapta kredi olduğunu göstermez.
3. Gelişmiş ayarlar ve kullanım bölümünde her modelin günlük ve aylık istek sınırını, tercih edilen işleri ve ortalama fiyatını girin. Örneğin giriş miktarı çıkışın üç katıysa ortalama fiyat (3 × giriş fiyatı + çıkış fiyatı) / 4 olur. İki fiyat da milyon token başına USD olmalı. Sıfır fiyat bilinmiyor anlamına gelir. Fiyat değişiklikleri sonraki ölçümleri etkiler. Manuel model seçerken kayıtlı tarifeyi kontrol edin. Önbellek, araçlar ve farklı model ücretleri nedeniyle tahmin faturadan sapabilir. Harcama sınırını sağlayıcıda da ayarlayın.
4. Standart seçim iş tercihi, önerilen sağlayıcı ve kullanım oranını dikkate alır. Ekonomik seçimde fiyat önceliklidir. Fiyatı olmayanlar yedekte kalır. 402, 429 veya 503 hatasında en fazla üç farklı sağlayıcı denenir. Hassas içerik için tek sağlayıcının manuel sohbetini kullanın. Otomatik seçimde geçmiş de başka sağlayıcıya gidebilir.
5. Stell AI otomatik sohbetinde son beş tam soru ve yanıt çifti boyut sınırına göre gönderilir. Şifreli arşiv varsayılan olarak açıktır. İlk mesajdan önce kapatabilirsiniz. Yeni mesajlar ayrı şifreli sayfalara kaydedilir. Eski sohbetler ilk eklemede taşınır. Toplam uygulama sınırı kaldırılmıştır. Depolama planının kotaları ve ücretleri geçerlidir. İndirilen JSON şifresizdir. Eski sağlayıcı sohbetleri otomatik aktarılmaz.

## API kapsamı

Aşağıdaki bağlantılar sağlayıcı belgelerine gider. Örnek özellikler modele, bölgeye ve yetkiye bağlıdır. Bu liste canlı hesap yetkilerinin doğrulaması değildir.

| Sağlayıcı | Hesap kontrolü | Belgelerde incelenecek ek özellikler |
|---|---|---|
| [OpenAI](https://platform.openai.com/docs/api-reference) | [Kullanım](https://platform.openai.com/usage), kuruluş düzeyi raporlar için yönetici yetkisi gerekebilir | Responses, dosya ve web arama, fonksiyonlar, görsel, ses, gerçek zamanlı oturumlar, vektörler, moderasyon, toplu işler, ince ayar |
| [Gemini](https://ai.google.dev/gemini-api/docs) | [AI Studio](https://aistudio.google.com/), proje faturası için Cloud Billing | Görsel, ses, video, belge, Live, Google Search, kod yürütme, yapılandırılmış çıktı, önbellek, toplu işler, vektörler |
| [DeepSeek](https://api-docs.deepseek.com/) | /user/balance | Akıl yürütme, JSON, araç çağrıları, bağlam önbelleği, akış |
| [OpenRouter](https://openrouter.ai/docs) | /api/v1/key ve [hesap kredisi](https://openrouter.ai/settings/credits) | Model kataloğu, sağlayıcı seçimi, çoklu ortam, araçlar, yapılandırılmış çıktı, akış |
| [Qwen Singapur](https://www.alibabacloud.com/help/en/model-studio/) | Alibaba Cloud fatura ve kota konsolu | Görsel ve belge analizi, ses, araçlar, vektörler, yeniden sıralama, toplu işler |

Stell AI araçları OpenAI Responses ile PDF, metin ve görsel analizi, web araması, kod yorumlama ve görsel üretimi sunar. Gemini Veo ile kısa video talebi başlatılır. Video bitene kadar sekmeyi açık tutun ve durumu kontrol edin. Araç çıktıları sohbet arşivine eklenmez. Dikte ve sesli okuma tarayıcı desteğine bağlıdır. Hesapta ilgili model izni ve kredi gerekir. Araç ücretleri sohbet tahminine dahil değildir. Tablodaki diğer özellikler bağımsız API yetenekleridir. Yönetici anahtarlarını sohbet alanına girmeyin.

## Doğrulama

frontend dizininde npm run typecheck, npm test, node scripts/test-ai-routing.cjs, node scripts/test-chat-archive.cjs, node scripts/test-service-accounts.cjs ve node scripts/test-vault-status.cjs çalıştırılır. Testler canlı bakiye veya ücretli model erişimi doğrulamaz.
