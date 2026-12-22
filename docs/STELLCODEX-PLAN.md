# StellCodex geliştirme planı

Onay tarihi 21 Aralık 2026. Temel kullanım ücretsiz kalır. Ücretli servisler için önce aylık maliyet ve ayrıca onay gerekir. Öncelik sırası 1, 2, 9, 6, 11, 5, 4, 3, 7, 8, 10. Her yayında ayrı test verisiyle doğrulama yapılıp sonuç ve sınırlar kaydedilir.

| Başlık | Kapsam |
|---|---|
| 1 Kişisel masaüstü | Diskim, sürükle bırak, kopyala, kes, yapıştır, geri al, sekme ve pencereler, son kullanılanlar, favoriler, tema, otomatik klasörleme, yinelenen dosyalar, etiket ve açıklama |
| 2 Dosya merkezi | Cihazda açma, birlikte aç, biçim kütüphanesi, akıllı menüler, sıkıştırma, arşiv içi görüntüleme, toplu dönüştürme ve yeniden adlandırma, geçmiş ve karşılaştırma |
| 3 Uygulamalar | Belge, tablo, sunum, PDF, çizim, fotoğraf, ses, video, not, merkezi dönüşüm, arşiv, tarayıcı, OCR, kod görüntüleme ve birim araçları |
| 4 Mühendislik | Gelişmiş ölçümler, kütle, malzeme, kesit, patlatma, BOM, geometrik karşılaştırma, teknik görünüş, düzenleme, açıklama, görsel ve video, CAD aktarımı, sac ve maliyet hesabı, AR |
| 5 Profil | Fotoğraf, kapak, kullanıcı adı, uzmanlık, firma, sosyal adresler, izinli portföy, 3D galeri, kartvizit, QR, istatistik ve doğrulama |
| 6 Paylaşım | Sosyal ağlar, QR, süre ve indirme sınırı, şifre, ayrı izinler, tek kullanım, klasör, istatistik, yorum, gömme, diske kaydetme, dosya talebi, kart ve kısa adres |
| 7 Ödüller | Stell Points, görevler, seviyeler, rozetler, temalar ve davet. Sahte işlem engeli ve maliyet hesabı öncesi depolama ödülü verilmez. |
| 8 Mobil | Paylaşım hedefi, QR aktarımı, tarama, çevrimdışı araçlar, dokunma ve kalem, uzun basma, cihazlar arası devam |
| 9 Güvenlik | Antivirüs, arşiv koruması, çift doğrulama, cihaz ve oturumlar, kasa, erişim geçmişi, uyarılar, toplu iptal, yerel işleme, temizlik ve veri hakları |
| 10 Yapay zekâ | Önerilen ad ve etiket, özet, çeviri, OCR, arama, benzer görsel, CAD sınıflandırma ve teknik resim okuma. Lisans ve cihaz kaynakları kontrol edilir. |
| 11 Büyüme | Üyeliksiz araçlar ve biçim sayfaları, akıllı sağ tık, dosya bırakma kutusu, geçici çalışma, izinli Keşfet, harici bulut bağlantıları |
| 12 Yayın | Ziyaretçi, ücretsiz üye ve ileride değerlendirilecek profesyonel kullanım. Özel dosyalar kendiliğinden yayımlanmaz. |

## İlk uygulama dilimi

Yerel çalışma sayfası, Diskim hızlı erişim, dosya panosu, tek silme için geri alma, mobil uzun basma, türe göre açma ve ZIP sıkıştırma düzeyleri. Diğer başlıklar ayrı geliştirme ve kabul testleri gerektirir.

## İkinci uygulama dilimi

ZIP indirmesi disk içeriğini değiştirmediği için işlem sonunda liste yenileme beklenmez. Seçili dosyalarda sağ tık ve araç çubuğu üzerinden süreli bağlantılar oluşturulur. Her dosya için ayrı bağlantı üretilir. Kısmi başarısızlıkta yalnız eksik bağlantılar tekrar denenir. Toplu iptal yalnız bu pencerede oluşturulan bağlantılara uygulanır. Klasör paylaşımı kapsam dışıdır.

Hızlı erişimde aynı boyutlu dosyalar aday olarak listelenir. İçerik eşitliği varsayılmaz ve silme yapılmaz. Klasörler ve desteklenen görüntüleyiciler yeni sekmede açılabilir.

Canlı kabul testi için iki arşivi seç, ZIP indir, seçim içinden paylaş, süre seç, iki bağlantının erişimini ve iptalini doğrula. Escape ile seçimden çıkıp tek dosya paylaşımını tekrar dene.

Canlı test ek bulgusu — Saat dilimi belirtilmeden dönen UTC paylaşım süreleri İstanbul saatinde erken dolmuş görünüyordu. Tekli, toplu ve herkese açık bağlantılarda UTC normalizasyonu ve otomatik test eklendi.

## Üçüncü uygulama dilimi

Diskim için açık, koyu ve sistem teması. Dosya ve klasörlere tekli veya toplu etiket ekleme, kaldırma ve Hızlı erişimden filtreleme. Tercihler ve etiketler tarayıcıdaki IndexedDB'de tutulur. Ortak bilgisayarda gizli bilgiler etiketlere yazılmamalıdır. Cihazlar arası eşitleme yoktur.

İki veya daha fazla dosya seçip İçeriği karşılaştır komutunu kullanın. Özdeşlik için tarayıcı özgün içerikleri sırayla alıp SHA-256 hesaplar. Dosya başına 128 MiB sınırı vardır. Bu işlem indirme trafiği kullanır. Hatalı okumalar gruplandırılmaz. Dosyalar otomatik silinmez. Aynı boyut yalnızca ön filtredir.

Kabul senaryosu tema ve etiketin yenilemede korunması, etiket filtresi ve aynı boyutta üç örnekten yalnızca iki eş dosyanın gruplandırılmasıdır.

## Dördüncü uygulama dilimi

Diskim içinde dosya ve klasör açıklamaları bu tarayıcıda saklanır ve arama alanından bulunur. Çoklu seçimde Toplu düzenle ile sıra numarası ve ön ek kullanarak yeniden adlandırma veya dosyaları bulundukları konumda uzantı klasörlerine taşıma yapılır. Uzantılar korunur. Önizleme bilinen ad çakışmalarını engeller. Değişiklikler sırayla uygulanır. Bağlantı kesilirse tamamlanan işlemler kalır. Uzantısız ve standart dışı uzantılı dosyalar Diğer klasörüne gider.

Canlı kabul kapsamı açıklama araması, çakışma denetimi, numaralı yeniden adlandırma ve klasör içeriğini yenileme sonrası doğrulamadır.

## Beşinci uygulama dilimi

Dosya merkezinde /araclar üzerinden üyeliksiz toplu dönüşüm ve Diskim seçiminden dönüşüm. Görsel kaynaklar PNG, JPEG, WebP, GIF ve PDF çıktısı alabilir. Office ve UTF-8 metinlerden TXT veya metin tabanlı PDF üretilir. Office yerleşimi korunmaz ve hareketli görseller tek kare olur. Çıktılar benzersiz numaralarla ZIP içine yazılır.

Her grupta en çok 30 dosya, toplam giriş ve toplam çıktı için ayrı ayrı 50 MB sınırı vardır. Görsel dönüşümü 16 milyon piksel ile sınırlıdır. İzin verilen uzantılar, biçim başlıkları, ZIP adları ve okuma sınırları denetlenir. Bunlar antivirüs taramasının yerini tutmaz. Kaynak dosyalar değiştirilmez.

## Altıncı uygulama dilimi

Diskim yüklemesinde ve yeni paylaşım oluştururken yerel YARA kuralları, EICAR kontrolü ve dosya politikası uygulanır. ZIP tabanlı içerikte iç içe en çok üç arşiv katmanı, toplam 1500 girdi ve 50 MiB açılmış veri sınırı vardır. ZIP dışındaki arşivlerin içeriği bu katmanda açılmaz. Kural kümesi sınırlıdır ve otomatik güncellenen tam antivirüs sağlanmaz. Dosyalar harici tarama servisine gönderilmez.

Tek indirmeli bağlantıda ilk özgün içerik talebi sunucuda hakkı tüketir. Kesintide yeni bağlantı gerekir. Sayfayı açmak hakkı kullanmaz. Toplu paylaşımda her dosyanın ayrı hakkı vardır. 3D önizleme izni özgün dosyayı engeller, görüntüleme verilerinin kopyalanmasını engellemez.

## Yedinci uygulama dilimi

Tekli ve toplu paylaşımda isteğe bağlı parola. bcrypt özeti, bağlantı başına beş dakikada sekiz hatalı deneme sınırı ve 15 dakikalık güvenli tarayıcı izni. Dosya sahibi en son 50 paylaşım olayını görebilir. Olaylar istekleri gösterir, tamamlanan indirmeleri veya tekil ziyaretçi sayılarını ölçmez.

Diskim üzerinden profil ve portföy düzenlenir. Varsayılan görünürlük özeldir. Yayımlanan profilde sadece seçilen etkin süreli bağlantılar ve profil alanları listelenir. Dosya adları portföyde herkese açıktır. Parola ve özgün indirme izinleri korunur. Tek indirmelik bağlantılar hariçtir. Portföyü kapatmak bağlantıları iptal etmez.
