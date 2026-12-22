# STELLCAD · 0.1.0-preview.1

Next.js uygulamasında oturum gerektiren `/stellcad` rotası. Mevcut V10 menülerine dokunmaz. Modül frontend Docker derleme bağlamında tutulur.

`frontend` dizininde Node 22 ile `npm ci`, `sh stellcad/test.sh` ve `npm run dev` çalıştırın. Uygulamada oturum açıp /stellcad adresine gidin. STEP okuyucusu postinstall sırasında public/occt altına kopyalanır.

Örnek plakayı seçin. İt/Çek okunu sürükleyin veya 1–80 mm arasında değer girip uygulayın. Fillet yaklaşık köşe eğrisi, Chamfer 5 mm pah, Delik Ø14 mm merkez deliği, Kes 2 mm yükseklik azaltması uygular. Undo ve Redo bellekteki örnek geçmişini yönetir. Sayfa yenilendiğinde değişiklikler kaybolur.

STL, 3MF ve STEP yerel ağ önizlemesi için yalnız güvenilir küçük dosyalar kullanın. 10 MB giriş sınırı açılmış arşiv boyutunu sınırlamaz. Büyük modeller ana iş parçacığını zorlayabilir. Kalıcı kayıt, tam CAD düzenleme, otomatik dönüşüm ve dışa aktarım bağlı değildir.

StellWorks için notifications/stellworks_sync.json önerilen olay gövdesidir. Alıcı şeması ve taşıma kanalı doğrulanmadan gönderilmez.

[Çekirdek](docs/ARCHITECTURE.md) · [Tolerans](docs/TOLERANCE_ENGINE.md)
