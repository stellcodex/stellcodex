# STELLCAD · 0.1.0-preview.4

Next.js uygulamasında oturum gerektiren `/stellcad` rotası. Mevcut V10 menülerine dokunmaz. Modül frontend Docker derleme bağlamında tutulur.

`frontend` dizininde Node 22 ile `npm ci`, `sh stellcad/test.sh` ve `npm run dev` çalıştırın. Uygulamada oturum açıp /stellcad adresine gidin. Dev ve prebuild adımları worker paketini, WASM dosyalarını ve lisansları public/stellcad-engine altına yazar. Worker değişince dev sunucusunu yeniden başlatın.

Örnek plakayı seçin. İt/Çek okunu sürükleyin veya 1–80 mm arasında değer girip uygulayın. Fillet yaklaşık köşe eğrisi, Chamfer 5 mm pah, Delik Ø14 mm merkez deliği, Kes 2 mm yükseklik azaltması uygular. Undo ve Redo bellekteki örnek geçmişini yönetir. Yalnız kaydedilen değişiklikler oturumlar arasında korunur.

## Proje kaydı

1. Örnek plakayı düzenleyin veya dosya açın. Önizlemeyi uygulayın, proje adı girin ve **Projeyi kaydet** düğmesine basın.
2. İlk kayıttan sonra onaylanan değişiklikler iki saniye sonra otomatik kaydedilir. Otomatik kaydı kapatabilir veya **Sürümü kaydet** ile hemen kaydedebilirsiniz. Belge değiştirmeden önce **Kaydedildi** durumunu bekleyin. Hata durumunda aynı değişiklik için elle yeniden deneyin.
3. **Kayıtlı projeler** listesinden sürümü seçip **Kaydı aç** düğmesine basın. Daha yeni sürüm varsa eski sürümden devam etmek için **Kopya oluştur** seçip yeni projeyi kaydedin.

Örnek plakanın parametreleri ve etkin Undo geçmişi geri yüklenir. **İşlem Geçmişi** altında **Düzenle** ile bir ölçüyü değiştirin. **Yeniden çalıştır** sonraki işlemleri de hesaplar. Sonucu inceleyip **Uygula** veya **İptal** seçin. Başarısız hesaplama etkin modeli değiştirmez. Önizlemeler kaydedilmez.

Yeni dosya işlemlerinde ilk geometri ve komutlar saklanır. Eski sürümlerin yalnız metin olarak saklanan adımları salt okunurdur. Bu sürümlere eklenen yeni işlemler düzenlenebilir. Parametrik dosya kayıtlarında kaynak ve sonuç ayrı ayrı 10 MiB sınırına tabidir ve her ikisi kotaya sayılır. Dosya açarken, örneğe dönerken ve kayıt değiştirirken kaydedilmemiş model değişiklikleri için onay istenir. Bağlantı hatasında elle yeniden kaydedin. Sürüm çatışmasında değişiklikleri korumak için Kopya oluştur seçeneğini kullanın.

STELL.AI önerisi ve ORCHESTRA durumu gösterilen sürüme aittir. Ölçüler kullanıcı cihazından geldiği için doğrulama gerekir. Eşitleme bekliyorsa kayıt korunur. Servisler geri geldiğinde **Eşitlemeyi yeniden dene** düğmesini kullanın.

## Dosya üzerinde işlem

Dosya aç ile bir STEP, STL veya 3MF seçin. Z boyunca delme, silindirle birleşim ve kesişim için çap girin. Delik için X ve Y alanlarını boş bırakırsanız silindir sınır kutusunun XY merkezine yerleşir. Konum vermek için iki koordinatı da modelin mm biriminde girin. Silindir Z yönünde her iki uçtan 1 mm taşar.

STEP modelinde bir düz yüze tıklayın. Yüzen menüde İt veya Çek seçip ölçüyü girin ya da turuncu oku sürükleyin. Ok ölçüyü değiştirir. Gerçek hesap için Önizle'ye basın. İt/Çek yüzün arkasında prizmatik bir bölüm gerektirir. Extrude seçimi yüzü dış normal boyunca uzatıp gövdeye ekler. Bir kenara tıklayınca Fillet ve Chamfer yalnız o kenara uygulanır. Kenar seçili değilse bu iki işlem tüm kenarlara uygulanır. Köşe seçimi yalnız vurgulama içindir.

Önizle ile hacim değişimini inceleyin. Uygula veya İptal ile karar verin. İndir, son onaylı gövdeyi giriş biçiminde kaydeder. Örnek plakanın Undo/Redo geçmişi dosya işlemlerini kapsamaz.

STEP geometrisi OCCT ile B-Rep olarak işlenir. STL değerleri mm kabul edilir. 3MF için tek nesne, tek dönüşümsüz build öğesi ve üçgen ağ gerekir. Birimler mm’ye çevrilir. Renk, malzeme, montaj ilişkileri ve diğer üst veriler korunmaz. Dosya sınırı 10 MB, 3MF model XML sınırı 16 MB ve işlem süresi 60 saniyedir. Yalnız güvenilir küçük dosyalar kullanın. Çıktı dosyası 10 MiB, görüntü ağı 24 MiB ile sınırlıdır. WASM için toplam bellek kotası yoktur. Açık ağlar salt okunur kalır. IGES ve GLB henüz bağlı değildir.

## Yerel testler

`sh stellcad/test.sh` TypeScript kontrolünü ve motor testlerini çalıştırır. Dosyaları saklamak için var olan boş bir klasörü STELLCAD_TEST_DIR değişkeni ile verin. Testler bu dizindeki plate ve drilled adlı dosyaların üzerine yazar.

20 × 16 × 10 mm plakada Ø4 mm delik sonrası STEP hacmi 3074.336 mm³, STL ve 3MF hacmi 3074.387 mm³ ölçüldü. Ağlarda silindir 128 kenarlı yaklaşımdır. Testler yeni dosyayı tekrar açıp hacmi karşılaştırır.

StellWorks için notifications/stellworks_sync.json önerilen olay gövdesidir. Alıcı şeması ve taşıma kanalı doğrulanmadan gönderilmez.

[Çekirdek](docs/ARCHITECTURE.md) · [Tolerans](docs/TOLERANCE_ENGINE.md)

## Oturumlu üretim testi

Yalnız yerel test veritabanı ve geçici üye hesabı kullanın. Backend'i 127.0.0.1:8000 üzerinde çalıştırın. Hesabı backend'in AUTH_SEED_MEMBER_EMAIL ve AUTH_SEED_MEMBER_PASSWORD ayarlarıyla oluşturabilirsiniz. Test giriş formunu ve gerçek oturum çerezini kullanır. Çıkışı aynı tarayıcı bağlamından API ile yapar.

Entegrasyon testi için STELL.AI ve ORCHESTRA servislerini çalıştırın. [Bağlantı ayarlarını](docs/ARCHITECTURE.md) kontrol edin. Test gerçek özel projeler oluşturur. Geçici bir veritabanı kullanın.

Node 22 ve Chromium kurulu ortamda `frontend` dizininden çalıştırın. STELLCAD_EMAIL ve STELLCAD_PASSWORD değerlerini test üyesi için ortamdan sağlayın. Parolayı depoya yazmayın.

```sh
export BACKEND_API_ORIGIN=http://127.0.0.1:8000 NEXT_PUBLIC_API_BASE_URL=/api/v1
npm ci
npm run build
npm start
```

İkinci terminalde aynı dizinde çalıştırın.

```sh
export STELLCAD_TEST_DIR="$(mktemp -d)"
export CHROMIUM_PATH="$(command -v chromium)"
npm install --prefix "$STELLCAD_TEST_DIR" --no-save playwright-core@1.66.1
sh stellcad/test.sh
NODE_PATH="$STELLCAD_TEST_DIR/node_modules" node stellcad/e2e.cjs
```

Test /stellcad giriş yönlendirmesini, oturumun yenileme sonrası devamını, STEP, STL ve 3MF üzerinde delik önizlemesini, iptali, onayı, indirilen dosyanın tekrar açıldığındaki hacmini ve çıkış sonrası erişim kontrolünü denetler.

Test ayrıca STELL.AI kararını, ORCHESTRA doğrulama durumunu, ikinci STEP sürümünü ve yeniden giriş sonrası kayıtların açılmasını sınar.
