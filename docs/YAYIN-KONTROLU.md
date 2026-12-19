# StellCodex yayın kontrolü

Vercel ön yüzü ile API aynı sürüm adayı üzerinden doğrulanır. Yeşil GitHub testleri ve Vercel `READY` durumu tek başına canlı yayına izin vermez. Google girişi, STEP dönüşümü ve etkileşimli Viewer birlikte çalışmalıdır.

## 1. Bağımsız test ortamını hazırla

Şema kurulumu sonrası CAD kurallarını salt okunur kontrol et: `python -m app.bootstrap_rule_config --expected-database TEST_VERITABANI_ADI`. İlk kurulumda tablo boşsa, depodaki incelemeli varsayılanı kabul ettikten sonra aynı komuta `--apply` ekle. Komut başka adlı veritabanını reddeder, var olan veya devre dışı bırakılmış kuralları değiştirmez. Üretime uygulamadan önce geri yükleme ve rol onayı gerekir.

- Canlı alan adını, mevcut Render servisini ve Windows çalışma kopyasını değiştirmeden başla. Testte yalnızca sentetik dosyalar, ayrı bir üye hesabı ve ayrı sırlar kullan.
- API, PostgreSQL, Redis uyumlu CAD kuyruğu, CAD işçisi, obje deposu ve servislerin iç bağlantılarını doğrula. API’nin yanıt vermesi işçinin hazır olduğunu kanıtlamaz.
- Yedek doğrulaması ayrı bir adımdır. Geri yüklenebilen PostgreSQL şeması, eski kullanıcı dosyalarının mevcut olduğunu kanıtlamaz. Canlı veri taşınacaksa önce veritabanı kayıtlarını, eşleşen obje deposunu ve yedeğin tarih/kaynağını doğrula. Boş veritabanına veya eksik obje stoğuna canlı trafiği yönlendirme.
- Vercel ön yüzünü, çalışan API’nin HTTPS adresine `BACKEND_API_ORIGIN` ile bağla. Tarayıcı `/api/v1` üzerinden siteyle aynı adrese istek atar; yalnızca `NEXT_PUBLIC_API_BASE_URL` eklemek bu bağlantıyı kurmaz.
- Sabit bir HTTPS test adresi kullan. Google’daki izinli dönüş adresi ve API’nin `GOOGLE_REDIRECT_URI` ayarı tam olarak `https://<test-adresi>/api/v1/auth/google/callback` olmalı. Sırlar repoya, komut geçmişine veya test çıktısına yazılmaz.

## 2. Bu adres üzerinden doğrula

```bash
python3 scripts/release_preflight.py https://<test-adresi>
```

Bu salt okunur kontrol aynı adresin API sağlık yanıtını, Google yönlendirmesini ve durum çerezini sınar. Google hesabına giriş yapmaz ve dönüş adresinin Google konsolunda kayıtlı olduğunu tek başına kanıtlamaz. Yerel test gerekiyorsa `http://localhost:3010 --allow-loopback-http` kullan; Google dönüşü `localhost` ise `127.0.0.1` ayrı bir adrestir.

Ardından telefonda:

1. Google ile giriş yap; aynı adresteki çalışma alanına dön.
2. Repodaki `backend/tests/fixtures/stellcodex-test-plate-40x30x10-dia10.step` dosyasını yükle. Gerçek dosya kimliği ve tamamlanan iş durumu gör.
3. Viewer’da modeli döndür ve yakınlaştır. Yalnızca yükleme yanıtı, dosya uzantısı veya bir ekran görüntüsü yeterli değil.
4. İşçi, API veya depo hazır değilse yayını durdur. Küçük örneğin geçmesi büyük CAD dosyalarının kapasite testinin yerini tutmaz.

## 3. Canlıya geçir ve tekrar dene

Test edilen kesin commit’i, geçerli üretim ayarlarıyla doğrula. Önce mevcut ön yüz deployment kimliğini, API sürümünü ve veritabanı geri dönüş planını kaydet. Birleştirmenin hem Vercel hem Render dağıtımı başlatabileceğini hesaba kat. Canlı alan adının Google dönüşünü, STEP yüklemeyi ve Viewer’ı geçişten sonra tekrar dene. Bir sorun çıkarsa sürümü geri al; ön yüzü geri almak veritabanı değişikliklerini geri almaz.
