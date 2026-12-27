# Bağlantılar

Yönetim panelinde Bağlantılar bölümünü açın. Ürün sahibi yetkisi gerekir. En az 14 karakterli benzersiz kasa parolanızı bir parola yöneticisinde saklayın. Kasa parolası kaybedilirse şifreli kayıtlar kurtarılamaz. Destek ekibine parola veya anahtar göndermeyin.

Kasa açıkken servis seçip **Doğrula ve şifreli kaydet** düğmesini kullanın. Sonraki oturumda kasa parolasını girin ve gerekirse model listesini yenileyin. **Kasadan sil** yalnızca StellCodex kopyasını kaldırır. Anahtarı iptal etmek için sağlayıcı panelini kullanın. Kasa kapalıyken girilen geçici anahtarlar otomatik taşınmaz.

Sunucu, parola ve anahtarları HTTPS üzerinden alır. İstek gövdelerini kaydetmeyin. Parola sunucuda saklanmaz. Her kayıt için yeni tuz ve IV ile scrypt ve AES-256-GCM kullanılır. Şifreli kayıt özel Vercel Blob deposundaki owner-connections/v1 dizinindedir. Yazma işlemleri ETag ile koşulludur. Farklı bir sekmede değişiklik yapıldıysa kasayı kilitleyip tekrar açın.

## Facebook ve Instagram

1. Meta for Developers uygulamasında Facebook Login için geçerli OAuth yönlendirme adresini tam olarak `https://www.stellcodex.com/owner-connections/callback` yapın.
2. Facebook Sayfası ve ona bağlı profesyonel Instagram hesabı kullanın. pages_show_list, pages_read_engagement ve instagram_basic izinleri gerekir. Uygulama rollerinin dışındaki kullanıcılar için Meta incelemesi veya gelişmiş erişim gerekebilir.
3. Kasayı açıp App ID ve App Secret bilgilerini panelde kaydedin. Meta bağlantısını başlatın ve Facebook ile devam edin. İlk sekmeyi açık tutun. Aynı tarayıcıda 10 dakika içinde izin verin.
4. İlk sekmedeki hesap listesini kontrol edin. Yetki sona erdiğinde yenileyin. Meta kaydını silmek yerel uygulama bilgilerini ve saklanan belirteci kaldırır. İzni tamamen iptal etmek için Facebook işletme entegrasyonlarından da kaldırın.

Bu sürüm hesap listesini okur. Yayınlama, yorumlar ve mesajlar için izin istemez.

## Çoklu hesap

Bir ürün sahibi kasasında 25 ayrı hesap profili kullanılabilir. Her profil sekiz sağlayıcının her biri için birer anahtar ve bağımsız bir Meta yetkilendirmesi taşır. Hesap eklerken Meta uygulaması kopyalanabilir. Erişim belirteçleri ve API anahtarları kopyalanmaz. Yeni profil için Facebook üzerinde doğru kimliği seçin. Yetkilendirme tamamlanana kadar profili değiştirmeyin. Farklı profilleri eş zamanlı kullanmak için ayrı sekmelerde açın. Bunlar ayrı yönetim kullanıcıları değildir.
