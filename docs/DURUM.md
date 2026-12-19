# StellCodex durum ve devir kaydı

## Son doğrulanan durum

- Üretim: Vercel'in canlı StellCodex alan adı için son doğrulanan kaynak `main` üzerindeki `0438a1e`; bu aday canlıya alınmadı.
- GitHub: #51 yükleme ve StellAI, #52 kullanıcı/yönetim paneli kontrollerini ayrı ayrı geçti. Bu aday iki değişikliği ve Google giriş ön kontrolünü birlikte taşır.
- Canlı Google giriş rotası ve API sağlığı daha önce 404 döndürdü. Aktif bir arka uç doğrulanmadı. Giriş ön kontrolü, gerçek Google oturum açma ve dönüş adımının testi değildir.
- Gerçek STEP → Viewer → StellAI akışı ve 500 MB/1 GB kapasitesi henüz doğrulanmış değildir.

[Geliştirme ve klasör yapısı](GELISTIRME-YAPISI.md) · [Sistem ve çalışma envanteri](SISTEM-ENVANTERI.md) · [Otomatik bağımlılık envanteri](BAGIMLILIK-ENVANTERI.md)

## Arıza sınırları

- Redis veya CAD işçisi yoksa dönüşümler etkilenir. Yönetim ekranı diğer hizmetlerin durumunu göstermeye devam etmeli; alınamayan sayaçlar sıfır değil, bilinmiyor olarak görünmeli.
- Nesne deposu yoksa dosya içeriği, yükleme ve önizleme etkilenir. Kuyruk ve kullanıcı bilgileri ayrı değerlendirilir.
- PostgreSQL bütünüyle erişilemezse oturum doğrulama da etkilenir. Yönetim erişimini açmak için yetkilendirmeyi atlama: bağımsız liveness kontrolü süreç ayakta mı sorusuna yanıt verir; kullanıcı erişiminin çalıştığını göstermez.

## Sıradaki doğrulama

1. Ayrı test ortamında arka ucu başlat. Aynı alan adı üzerinden `/api/v1/health` ve Google giriş başlangıcının çalıştığını doğrula; gerçek Google hesabıyla giriş dönüşünü ayrıca test et.
2. Normal kullanıcıyla temiz bir STEP yükle. Kontrollü kuyruk hatasından sonra aynı dosya kimliğiyle, dosyayı yeniden yüklemeden tekrar dene. Viewer ve StellAI'ın aynı kimliğe baktığını kaydet.
3. Büyük dosya için önce mevcut nesne deposuna doğrudan aktarımı ölç. Kaldığı yerden devam eden parçalı yükleme ve gerçek boyut sınırları ayrıca doğrulanmadan 1 GB desteği ilan etme.

Yeni maliyet veya üretim değişikliği yapmadan önce kanıtı bu dosyaya kaydet. Her güncellemede tarih, test edilen commit, geçen test ve sıradaki engel yeterlidir. Müşteri dosyası, şifre veya erişim anahtarı ekleme.


### CAD kuyruğu: bekleme süresi dolduğunda yeniden deneme

CAD işi, çalışmaya başlamadan kuyrukta 60 dakika beklerse RQ kaydı düşebilir; bu süre, dönüşüm süresinden ayrıdır. Dosya detayındaki **Check or retry processing** işlemi, kuyruk kaydının kaybolduğu doğrulanır ve orijinal nesne hâlâ geçerliyse aynı dosya kimliğiyle yeni bir iş açar. Mevcut iş varsa ikinci iş açmaz; Redis erişilemiyorsa dosya durumunu değiştirmeden yeniden deneme ister. Durum okumalarına Redis sorgusu veya sürekli tarama eklenmez.

Bu manuel kurtarmadır. Worker otomatik uyanmaz; kuyruk saklama politikası ve tam altyapı yeniden başlatmasından kurtarma ayrı testlerdir.

### Viewer: karar servisi kesintisi

Orchestra kararı alınamıyorsa Viewer modeli ve dosya bilgilerini göstermeye devam eder; onay durumu **Unknown** görünür. Yenileme sırasında veya başarısız olduğunda eski karar güncel kabul edilmez ve onay/girdi gönderme eylemleri gösterilmez. **Retry decision** yalnızca kararı yeniden ister, CAD modelini veya dosyayı yeniden yüklemez.

### CAD dönüşümü ve önizleme doğruluğu

Dönüştürücü anlamlı geometri içeren bir GLB üretmezse kaynak STEP, Viewer modeli olarak servis edilmez. Dosya sahibine hata, orijinali indirme ve aynı dosya kimliğiyle yeniden deneme sunulur. Gerçek GLB/GLTF yüklemelerinin mevcut geçişi korunur. Yeni 3B işlerde aynı yer tutucunun üç kopyası açı önizlemesi sayılmaz; gerçek kamera görüntüleri ayrı geliştirmedir.

İlk imza kontrolü yalnızca önceki davranışta kullanılan 5.000.000 baytı okur; bu, tarama kapsamını değiştirmez. Yerel testler iki dönüştürücünün başarısızlığını, boş GLB'nin reddini ve model servisinin türünü doğrular. Bu, tarayıcıda ilk kareyi, montaj bağlarını veya 1 GB dosyanın tüm işlem belleğini doğrulamaz.
