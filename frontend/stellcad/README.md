# STELLCAD · 0.1.0-preview.5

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

Dosya aç ile STEP, STL, 3MF, GLB veya IGES seçin. Z boyunca delme, silindirle birleşim ve kesişim için çap girin. Delik için X ve Y alanlarını boş bırakırsanız silindir sınır kutusunun XY merkezine yerleşir. Konum vermek için iki koordinatı da modelin mm biriminde girin. Silindir Z yönünde her iki uçtan 1 mm taşar.

STEP modelinde bir düz yüze tıklayın. Yüzen menüde İt veya Çek seçip ölçüyü girin ya da turuncu oku sürükleyin. Ok ölçüyü değiştirir. Gerçek hesap için Önizle'ye basın. İt/Çek yüzün arkasında prizmatik bir bölüm gerektirir. Extrude seçimi yüzü dış normal boyunca uzatıp gövdeye ekler. Bir kenara tıklayınca Fillet ve Chamfer yalnız o kenara uygulanır. Kenar seçili değilse bu iki işlem tüm kenarlara uygulanır. Köşe seçimi yalnız vurgulama içindir.

Önizle ile hacim değişimini inceleyin. Uygula veya İptal ile karar verin. İndir, son onaylı gövdeyi giriş biçiminde kaydeder. Örnek plakanın Undo/Redo geçmişi dosya işlemlerini kapsamaz.

Kapalı çok gövdeli STEP belgelerinde Gövdeler listesinden veya sahneden bir katı seçin. Mavi gövde işlem hedefidir. Gizle ile görünümü sadeleştirin. Göster gizli katıyı tekrar seçer. Seçili gövde ve gizli gövdeler proje sürümüyle kaydedilir. İlk kayıttan sonra yalnız görünümü değiştirmeniz de otomatik kaydı tetikler. İndirme, dönüşüm ve proje kaydı tüm gövdeleri içerir. Geçmişten düzenleme sırasında işlem hedefi geçici olarak gösterilir. Önizleme bittiğinde önceki görünüm korunur. STL birimi mm kabul edilir. 3MF tek model XML içindeki nesneleri, bileşenleri ve dönüşümleri uygular. GLB 2.0 gömülü statik üçgenleri metre cinsinden okur ve mm’ye dönüştürür. Ağlar işlenirken montaj ağacı, renk ve malzeme korunmaz. IGES yalnız içe aktarılır. OCCT üçgenlemesinden üretilen STL ayrı belge olarak onaylanır. Hassas IGES yüzeyleri kayda aktarılmaz.

Çiz ile XY, XZ veya YZ düzlemi seçin. Dikdörtgen, daire, yarım daire veya kapalı çizgi zinciri oluşturun. Yatay ve dikey hizalama yeni çizgiye uygulanır. Extrude derinliği, tam tur Revolve eksen uzaklığı, iki benzer kesitli Loft yüksekliği ve düz yollu Sweep yüksekliği geçmişten değiştirilebilir. Profil ölçülerini yeniden çözmek desteklenmez. Shell için STEP düz yüzü seçin. Yüzey aracı açık STEP yüzü üretir. Açık sonuçlar indirilebilir, katı olarak kaydedilemez.

STELLO-CONVERT şeridi kapalı STEP’i STL’ye veya en fazla 500 üçgenli kapalı ağı düz fasetli STEP’e dönüştürür. Eğrisel yüzeyler geri çıkarılmaz. Açık modellerde Sew/Kapat veya onarım önizlemesini deneyin. Raporu inceleyip yeni belgeyi açın veya iptal edin. Dönüşüm ayrı bir başlangıç dosyası oluşturur. Önceki geçmiş yeni belgeye taşınmaz.

Dosya başına 10 MiB, 3MF XML için 16 MiB, görüntü ağı için 24 MiB ve worker başına 60 saniye sınırı vardır. Tarayıcıda her WASM modülü en fazla 512 MiB doğrusal bellek kullanır. Bu sınır JS, ekran kartı veya aynı işte çalışan diğer çekirdeklerin belleğini içermez. Yalnız güvenilir küçük dosyalar kullanın.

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

GLB aynı delik, indirme ve yeniden açma akışına dahildir. Chromium testi ayrıca STEP yüz seçimi ve çekmeyi, bağlantı kesilmesini, eski sürüm çatışmasını, belge değiştirme uyarılarını ve profil derinliğinin tekrar yürütülmesini denetler.

IGES testi için aynı dizine 20 × 16 × 10 mm boyutlarında plate.igs koyun. Dosya yoksa bu ek senaryo atlanır. Örnek üretmek için ayrı bir Python 3.12 ortamında cadquery-ocp-novtk 8.0.1.1.0 veya uyumlu OCP sürümü ile aşağıdaki kodu e2e.cjs öncesinde çalıştırın.

```python
import os
from OCP.BRepPrimAPI import BRepPrimAPI_MakeBox
from OCP.IGESControl import IGESControl_Writer

writer = IGESControl_Writer()
assert writer.AddShape(BRepPrimAPI_MakeBox(20, 16, 10).Shape())
assert writer.Write(os.path.join(os.environ["STELLCAD_TEST_DIR"], "plate.igs"))
```

### STEP montajları arasında çalışma

Tek köklü, her yaprağı tek katı içeren STEP montajlarında Gövdeler paneli ürün ağacını gösterir. Satırdaki kısa kimliğin üzerine gelerek yerleşimin tam kimliğini okuyabilirsiniz. Düzenlenmiş STEP, AP242 bileşen adlarında STELLCAD kimliklerini taşır. Başka bir dosya açarken tüm kimlikler eşleşirse seçim ve gizlenen gövdeleri aktarmak için onay verin. Eşleşmeyen dosya kendi görünümüyle açılır. Ticari CAD yazılımlarının kimlik eklerini silmesi halinde eşleşme garanti edilmez.

## Tek hesaplı pilot

Next.js sunucusu ve FastAPI için aynı STELLCAD_OWNER_EMAIL değerini sunucu ortamında tanımlayın. Değeri NEXT_PUBLIC değişkenlerine veya depoya yazmayın. Ayar yoksa erişim kapalıdır. Aktif Google hesabı gerekir. API ayrıca kayıtlı Google kimliğini kontrol eder. Başka bir yöneticiye de erişim verilmez.

Yukarıdaki yerel parola hesabı ile e2e.cjs bu pilotta yetkili oturum oluşturamaz. Giriş iznini test için gevşetmeyin. Oturumsuz, farklı hesaplı ve izinli isteklerle /stellcad, /stellcad-engine/worker.js ve /api/v1/stellcad/saves yollarını ayrı ayrı kontrol edin. Yetkili oturumda STEP yükleyip hacmi doğrulayın. Erişimi kaldırmak için iki serviste de pilot ayarını kaldırıp yeniden dağıtın.

### Diskim pilot testi

Yalnızca geçici yerel veritabanı, yerel pilot oturumu ve çalışan ORCHESTRA ile STELL.AI servisleri kullanın. Üretim çerezlerini kullanmayın. Yerel oturumun çerez adlarını ve değerlerini düz bir JSON nesnesi olarak depo dışında, yalnızca sahibinin okuyabildiği bir dosyada tutun. Diskim'de bir klasöre bilinen hacimli STEP örneğini yükleyin. Test ilk eşleşen dosyayı açar ve iki kalıcı test sürümü oluşturur.

```sh
STELLCAD_LOCAL_COOKIE=/tmp/yerel-pilot.json STELLCAD_PORT=3010 \
CHROMIUM_PATH=/usr/bin/chromium STELLCAD_STEP=plate.step \
STELLCAD_VOLUME=3074.336 node stellcad/pilot-drive.cjs
```

Hacmi ekranda gösterilen mm³ değeriyle belirtin. Test her sürümü temiz /stellcad adresinden açar. İkinci sürümde malzemeyi ve önceki kayıt bağlantısını kontrol eder. İki sürüm için de kural sürümü, S4 ve NEEDS_INPUT zorunludur. Kayıt başarılıysa ancak eşitleme bekliyorsa servis günlüklerini ve etkin kural sürümünü kontrol edin. Canlı veritabanına test kuralları eklemeyin.
