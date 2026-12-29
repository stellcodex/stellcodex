# Stella AI kanal yönetimi

Yönetici, /dashboard altında Kullanıcılar ve erişim bölümünde kişiyi ekler. Site hesabı veya ülke koduyla WhatsApp numarası gerekir. Tüm kutular başlangıçta kapalıdır. Erişimi kaldırmak için Tüm izinleri temizle ve Kaydet seçeneklerini sırayla kullanın. Kimlikleri değiştirmek geçmişi başka bir kişiye açabileceği için kayıtlı hesap ve numaralar sabittir.

Site hesabında Uygulama sohbeti ile istenen konular açılır. Rehber, onaylı konu metinleriyle sınırlıdır. Kişisel yönetici modeli, şirket verileri ve özel kasa bu kanala bağlı değildir. AWS yerleşik model etiketi sağlanan yapılandırmayı gösterir. Sağlayıcı seçimi bu ayardan bağımsızdır.

## Bağlantı

Mevcut özel Vercel Blob deposu ve sahip oturumu gerekir. Ortamlar arasında depoyu paylaşmayın. Sohbetler görüntülenirken her kişi için son 100 kayıt saklanır ve en yeni 100 kayıt bir arada gösterilir. WhatsApp tekrar önleme kaydı mesaj kimliğinin özetini içerir. Teslim edilemeyen mesajlara otomatik tekrar yapılmaz. Eski yönetici arşivleri taşınmaz.

Meta Business üzerinde işletme numarasını ve erişim yetkisini doğrulayın. Yalnız üretimin gizli ortam ayarlarına WHATSAPP_TOKEN, PHONE_NUMBER_ID, META_APP_SECRET, WEBHOOK_VERIFY_TOKEN ve desteklenen GRAPH_VERSION değerlerini kaydedin. Üretimi yeni ayarlarla yayınlayın. Meta callback adresi https://stellcodex.com/stella/webhook ve abonelik alanı messages. Doğrulama değeri WEBHOOK_VERIFY_TOKEN ile eşleşmelidir. Kullanıcı numarasını doğrulayıp yanıt iznini açın. Davet için ayrıca parametresiz Türkçe APPROVED_TR_TEMPLATE, alıcının belgelenmiş iletişim izni ve Dış konuşma başlatma gerekir. Gönderim kabulü teslimat garantisi vermez.

## Test

Frontend dizininde aşağıdaki komut sentetik hesaplar ve taklit Meta ile çalışır.

    TS_NODE_PROJECT=tsconfig.test.json node -r ts-node/register -r tsconfig-paths/register scripts/test-stella-channels.cjs
