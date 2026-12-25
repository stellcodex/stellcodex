# Bağlantılar paneli

Üretimde ürün sahibi Google hesabının e-postası STELLCODEX_PLATFORM_OWNER_EMAIL ile eşleşmelidir. Aktif yönetici rolü ve çalışan /api/v1/auth/me servisi gerekir. Aynı özel Vercel Blob deposunun bağlı olduğunu ve BLOB_READ_WRITE_TOKEN veya desteklenen OIDC yapılandırmasının mevcut olduğunu doğrulayın. Mevcut depoyu değiştirmeyin. Durum hatasında sunucu kayıtlarında vault session, vault metadata ve vault read aşamalarını kontrol edin. Başarısız sorgu boş kasa anlamına gelmez.

## OAuth kurulumu

Bağlantılar bölümünde ilgili hizmet için **Kurulumu aç** seçeneğiyle uygulama bilgilerini bir kez girin. Bilgiler bu kasadaki tüm profillerde kullanılır. Her hesabın ayrı izin vermesi gerekir. Kurulumdan sonra **Bağla** izin sekmesini açar. Tarayıcı engellerse paneldeki izin bağlantısını kullanın. Uygulama bilgilerini değiştirmek için Ayarlar bölümünü açın.

Alternatif olarak sunucu ortamına aşağıdaki çiftleri ekleyebilirsiniz. Kasadaki uygulama bilgileri önceliklidir. Gizli değerleri kaynak koduna veya sohbete yazmayın.

| Platform | İstemci | Gizli değer | İzinler |
| --- | --- | --- | --- |
| LinkedIn | STELL_LINKEDIN_CLIENT_ID | STELL_LINKEDIN_CLIENT_SECRET | openid profile |
| X | STELL_X_CLIENT_ID | STELL_X_CLIENT_SECRET | users.read tweet.read offline.access, confidential web app |
| YouTube | STELL_YOUTUBE_CLIENT_ID | STELL_YOUTUBE_CLIENT_SECRET | youtube.readonly, YouTube Data API v3 |
| TikTok | STELL_TIKTOK_CLIENT_ID (client key) | STELL_TIKTOK_CLIENT_SECRET | user.info.basic, Login Kit Web |

Meta App ID ve App Secret açık kasaya panel üzerinden girilir. Facebook Sayfasına bağlı profesyonel Instagram hesabı gerekir.

Sağlayıcı konsollarına kullanılan alan adına karşılık gelen tam dönüş adresini kaydedin. Her iki alan adı kullanılıyorsa ikisini de ekleyin. Dönüş yolu başka bir alan adına yönlendirilmemelidir.

- https://stellcodex.com/owner-connections/callback
- https://www.stellcodex.com/owner-connections/callback

Dağıtımdan sonra Bağlantılar bölümünde mevcut kasayı açın. Her ek hesap için yeni profil oluşturun. İzin ekranını aynı tarayıcıda açın ve panel sekmesini açık tutun. Hesap adını ve son kullanma zamanını doğrulayın. Varsayılan bağlantı hesap bilgilerini okur. Yayın ve Meta yorum izinleri ayrıca seçilir. Sağlayıcı yenileme izni vermediyse süre sonunda yeniden yetkilendirin. Kasadan kaldırmak sağlayıcıdaki izni iptal etmez. Gerekirse sağlayıcının bağlı uygulamalar bölümünden erişimi iptal edin.

Yapay zekâ sağlayıcısını seçip o sağlayıcının API anahtarını doğrulayarak kaydedin. Qwen için Singapur bölgesi anahtarı gerekir. Model listesinin alınması ücretli sohbet kotasını doğrulamaz.

## Yerel doğrulama

frontend dizininde npm test ve node scripts/test-vault-status.cjs çalıştırın. İkinci komut örnek oturum, depo ve sağlayıcı yanıtları kullanır.

## Kasa parolası kaybolduğunda

Kilitli kasada **Kasa parolamı unuttum** seçeneğini açın. En az 14 karakterlik yeni bir parola belirleyin, parola yöneticinize kaydedin ve iki kez girin. **Eski kasayı koru ve yeni kasa oluştur** ile boş bir kasa açılır. Önceki anahtarlar ve izinler aktarılmaz. Sağlayıcılarda artık kullanılmayan izinleri ayrıca gözden geçirin.

En yeni kasa sonraki girişte varsayılan olarak seçilir. Eski parolayı bulursanız kasayı kilitleyin ve **Kasa seçin** listesinden ilk kasayı veya tarihli bir önceki kasayı seçin. Her kasa yalnızca kendi parolasıyla açılır.

## Çoklu hesap ve otomatik seçim

**Profil sayısını 10’a tamamla** eksik boş profilleri oluşturur. Her profilde dokuz harici yapay zekâ hizmetinin her biri için ayrı anahtar, dört sosyal ağ izni ve Meta bağlantısı saklanabilir. Profiller tek kasaya aittir. Düğme hesap açmaz veya anahtarları kopyalamaz. Mevcut Meta uygulaması varsa uygulama bilgilerini yeni profillerde de kullanır. Her hesap ayrı izin verir.

**Otomatik seçim → Hesaplar, öncelikler ve kullanım** bölümünde yalnızca mesajı almasına izin verdiğiniz hesapları etkinleştirin. İş türü tercihleri önce gelir. Varsayılan sıralama bir öneridir. Model kalitesini ölçmez. Eşit öncelikte kullanım oranı ve deneme sayısı düşük olan hesap seçilir. OpenRouter için hesabınızın desteklediği model kimliğini yazabilirsiniz.

Otomatik gönderim tek mesaj ile çalışır. Doğrudan servis sohbetleri seçili kimliği korur. Her iki yol da kasaya kayıtlı anahtarlarla gönderilen denemeleri UTC günü ve ayı bazında sayar. Aktif dönem sayaçları ve ölçülebilen tokenlar saklanır. Tek fiyat üzerinden hesaplanan USD değeri tahmindir. Sağlayıcının kalan istek, toplam ve yenilenme başlıkları birlikte varsa sıralamada kullanılır. Diğer uygulamalardaki tüm tüketim görülemez.

402, 429 ve 503 yanıtından sonra o servis beklemeye alınır. Otomatik mesaj en fazla üç farklı yetkili serviste denenir. Zaman aşımında tekrar gönderilmez. Anahtar testi ve geçici kullanım sayaçlara dahil değildir.

Sosyal hesaplarda **Sıradaki hesabı kontrol et** profil bilgilerini okur. Limit birimi kontrol işlemidir. Bu işlem birden fazla API isteği içerebilir. Seçili kimlik değiştirilmez. Sağlayıcı yenileme belirteci verdiyse kontrol sırasında izin yenilenir. İptal edilen izinlerde yeniden giriş gerekir. X ve YouTube için önceki bağlantıları yenileme izniyle yeniden yetkilendirmek gerekebilir.

## Hesaplar ve maliyet

Hizmet hesapları aynı ürün sahibi kasasındaki tüm profiller için ortaktır. GitHub, Vercel, Render, Neon, Cloudflare, Kaggle ve Hugging Face için sağlayıcının en dar okuma izinli API belirtecini girin. AWS bağlantısı yalnızca STS GetCallerIdentity çağrısı yapar. Ayrı ve kısıtlı kimlik kullanın. Geçici oturumlarda oturum belirteci de gereklidir. Erişim doğrulandıktan sonra bilgiler şifreli kasaya kaydedilir. Anahtarların süresi dolduğunda veya izinleri kaldırıldığında yeni erişim gerekir. Kasa açıkken belirteç kontrolleri yaklaşık saatte bir yapılır. Başarısız kontrol kaydı silmez. Maliyet verisi olmayan hizmetler için faturalandırma panelini kontrol edin.

Google Drive için Google Cloud projesinde Drive API'yi açın. Kayıtlı YouTube OAuth uygulaması varsa ilk bağlantıda onun istemci bilgileri kullanılabilir. Google Drive izni ayrıdır. Alternatif olarak STELL_DRIVE_CLIENT_ID ve STELL_DRIVE_CLIENT_SECRET kullanılabilir. Google Drive kartındaki izin ekranı drive.file ve çevrimdışı erişim ister. Uygulama yalnızca kullanıcı adı ve depolama kotasını okur. Dosyalara yazmaz. Etkin profilin Drive kontrolü günlük sınırına tabidir. Google test modunda yenileme izinleri erken sona erebilir.

Arşiv sayfaları özel Blob deposunda owner-chats/v1 altında tutulur. Yedekleme ve geri yükleme sırasında kasa dosyalarıyla birlikte saklayın. Yazma yarıda kalırsa dizine eklenmemiş şifreli parçalar kalabilir. Depolama tüketimini takip edin.

## Sosyal Medya

Yönetim → Sosyal Medya bölümünde etkin profili seçin. İlk kurulum için sağlayıcının geliştirici uygulaması ve aşağıdaki dönüş adresi gerekir. Aynı alan adındaki sekmeyi açık tutun.

    https://stellcodex.com/owner-connections/callback

www alanını kullanıyorsanız o adresi de ayrıca tanımlayın. Uygulama sırlarını yalnızca kasa formuna girin. Profil takibi için temel izinler yeterlidir. Yayın ya da yorum okuma gerekiyorsa ilgili seçeneği işaretleyip izin ekranını tamamlayın. Eski bir okuma izni kendiliğinden yazma iznine dönüşmez.

| Kanal | Ek izin ve kapsam |
|---|---|
| Facebook | Sayfa gönderisi için pages_manage_posts, yorum okumak için pages_read_user_content |
| Instagram | Facebook Sayfasına bağlı profesyonel hesap, instagram_content_publish ile açık HTTPS JPEG, yorumlar için instagram_manage_comments |
| LinkedIn | Share on LinkedIn ve w_member_social ile kişisel metin gönderisi |
| X | tweet.write ile metin gönderisi, tweet.read ile bahsetmeler. API planına göre ücret ve kotalar uygulanır. |
| TikTok | video.upload ve onaylı alan adından video aktarımı. Metni kopyalayıp TikTok gelen kutusundaki bildirimi açın ve yayını tamamlayın. |
| YouTube | youtube.upload ile en fazla 256 MB MP4. Doğrulanmamış projelerde görünürlük gizli kalabilir. İşleme ve kitle ayarlarını Studio’da kontrol edin. |

İçerik hazırla bölümünde taslak oluşturun. Kayıt almak paylaşım başlatmaz. Hedefi onay kuyruğunda seçip metni ve medyayı gözden geçirin. Medya adresi içeriğinin onaydan sonra değişmemesine dikkat edin. Tekrar gönderim gerekiyorsa önce ilgili platformu kontrol edin. Yerel kayıt kaldırılırsa platformdaki içerik kalır. Her profilde 100 yerel içerik kaydı tutulabilir.

## Sunucuda zamanlama

Vercel üretim ortamında STELL_SOCIAL_WORKER_KEY ve CRON_SECRET farklı, gizli ve rastgele değerler olmalıdır. Çalışan Vercel Queues üzerinden tetiklenir. Günlük sağlık kontrolü duran zinciri yeniden başlatır. Anahtarları kaynak koduna koymayın. Anahtar değişikliği öncesinde çalışanı durdurun. Yeni sürüm sosyal işlemleri ayrı şifreli bir bölümde tutar. Eski sürümlere doğrudan dönmek yerine bu kayıt biçimini okuyabilen bir sürüm kullanın.

Sosyal hesap bulunan kasayı ilk kez açınca veya yeni bir sosyal hesabı bağlayınca çalışan etkinleşir. Sosyal Medya bölümünde son çalışma saatini kontrol edin. Durdur seçeneği tüm profillerin bekleyen sunucu planlarını taslağa çevirir. Daha önce platforma iletilmiş işlemler bundan etkilenmez. Yenileme belirteçleri sağlayıcı desteklediği sürece kullanılır. İzin iptali, uygulama değişikliği ve yenileme süresinin dolması yeniden onay gerektirebilir.

Taslak ve takvim tarihi tek başına yayın başlatmaz. Hedefi seçip Onayla ve zamanla düğmesini kullanın. Sunucu gönderimden önce en güncel onayı ve hedefi denetler. 15 dakikadan geç bir gönderi için yeniden plan yapın. Belirsiz sonuçlar otomatik tekrar edilmez. YouTube için dosya aktarımı sırasında sekmeyi açık tutun. İleri tarihli herkese açık yayın onayında zamanlamayı YouTube yapar. TikTok aktarımı sonrasında yayını uygulamada tamamlayın.

Birleşik kutuda desteklenen kanalları ve gerekirse ek OAuth izinlerini seçin. X için dm.read, Meta için pages_messaging ve instagram_manage_messages, Facebook yorum yanıtları için pages_manage_engagement, YouTube için youtube.force-ssl gerekebilir. Özel mesajlar salt okunur. Profildeki kutu denetimi isteğe bağlıdır. Yaklaşık yarım saatlik çalışmalarda kaynaklar sırayla sorgulanır. Son 100 kayıt saklanır. Taslak yanıtlar yerel kurallarla hazırlanır, onaylanmadan gönderilmez.

Marka ve rakip takibi için sekiz ifadeye kadar kayıt yapabilirsiniz. Etkin tarama sırayla yaklaşık altı saatte bir konu seçer. X yakın tarihli gönderileri ve YouTube video arama sonuçlarını sorgular. API planı ve kotalar geçerlidir. Sözcük tabanlı duygu sınıfları tahmindir. Kaynaklar tüm interneti kapsamaz.
