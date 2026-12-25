# Bağlantılar paneli

Üretimde ürün sahibi Google hesabının e-postası STELLCODEX_PLATFORM_OWNER_EMAIL ile eşleşmelidir. Aktif yönetici rolü ve çalışan /api/v1/auth/me servisi gerekir. Aynı özel Vercel Blob deposunun bağlı olduğunu ve BLOB_READ_WRITE_TOKEN veya desteklenen OIDC yapılandırmasının mevcut olduğunu doğrulayın. Mevcut depoyu değiştirmeyin. Durum hatasında sunucu kayıtlarında vault session, vault metadata ve vault read aşamalarını kontrol edin. Başarısız sorgu boş kasa anlamına gelmez.

## OAuth kurulumu

Bağlantılar bölümünde ilgili hizmet için **Kurulumu aç** seçeneğiyle uygulama bilgilerini bir kez girin. Bilgiler bu kasadaki tüm profillerde kullanılır. Her hesabın ayrı izin vermesi gerekir. Kurulumdan sonra **Bağla** izin sekmesini açar. Tarayıcı engellerse paneldeki izin bağlantısını kullanın. Uygulama bilgilerini değiştirmek için Ayarlar bölümünü açın.

Alternatif olarak sunucu ortamına aşağıdaki çiftleri ekleyebilirsiniz. Kasadaki uygulama bilgileri önceliklidir. Gizli değerleri kaynak koduna veya sohbete yazmayın.

| Platform | İstemci | Gizli değer | İzinler |
| --- | --- | --- | --- |
| LinkedIn | STELL_LINKEDIN_CLIENT_ID | STELL_LINKEDIN_CLIENT_SECRET | openid profile |
| X | STELL_X_CLIENT_ID | STELL_X_CLIENT_SECRET | users.read tweet.read, confidential web app |
| YouTube | STELL_YOUTUBE_CLIENT_ID | STELL_YOUTUBE_CLIENT_SECRET | youtube.readonly, YouTube Data API v3 |
| TikTok | STELL_TIKTOK_CLIENT_ID (client key) | STELL_TIKTOK_CLIENT_SECRET | user.info.basic, Login Kit Web |

Meta App ID ve App Secret açık kasaya panel üzerinden girilir. Facebook Sayfasına bağlı profesyonel Instagram hesabı gerekir.

Sağlayıcı konsollarına kullanılan alan adına karşılık gelen tam dönüş adresini kaydedin. Her iki alan adı kullanılıyorsa ikisini de ekleyin. Dönüş yolu başka bir alan adına yönlendirilmemelidir.

- https://stellcodex.com/owner-connections/callback
- https://www.stellcodex.com/owner-connections/callback

Dağıtımdan sonra Bağlantılar bölümünde mevcut kasayı açın. Her ek hesap için yeni profil oluşturun. İzin ekranını aynı tarayıcıda açın ve panel sekmesini açık tutun. Hesap adını ve son kullanma zamanını doğrulayın. Yeni dört bağlantı profil okur, paylaşım yapmaz. Süre dolunca yeniden yetkilendirin. Kasadan kaldırmak sağlayıcıdaki izni iptal etmez. Gerekirse sağlayıcının bağlı uygulamalar bölümünden erişimi iptal edin.

Yapay zekâ sağlayıcısını seçip o sağlayıcının API anahtarını doğrulayarak kaydedin. Qwen için Singapur bölgesi anahtarı gerekir. Model listesinin alınması ücretli sohbet kotasını doğrulamaz.

## Yerel doğrulama

frontend dizininde npm test ve node scripts/test-vault-status.cjs çalıştırın. İkinci komut örnek oturum, depo ve sağlayıcı yanıtları kullanır.

## Kasa parolası kaybolduğunda

Kilitli kasada **Kasa parolamı unuttum** seçeneğini açın. En az 14 karakterlik yeni bir parola belirleyin, parola yöneticinize kaydedin ve iki kez girin. **Eski kasayı koru ve yeni kasa oluştur** ile boş bir kasa açılır. Önceki anahtarlar ve izinler aktarılmaz. Sağlayıcılarda artık kullanılmayan izinleri ayrıca gözden geçirin.

En yeni kasa sonraki girişte varsayılan olarak seçilir. Eski parolayı bulursanız kasayı kilitleyin ve **Kasa seçin** listesinden ilk kasayı veya tarihli bir önceki kasayı seçin. Her kasa yalnızca kendi parolasıyla açılır.
