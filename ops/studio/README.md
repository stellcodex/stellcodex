# Stell Studio

Yönetim panelindeki Stell Studio, stellcodex/stellcodex ana dalının dosya listesini GitHub üzerinden alır. Açılan metin dosyaları hesap kimliğiyle bu tarayıcının IndexedDB alanında saklanır. Ortak cihazlarda çıkıştan önce Çalışmayı temizle düğmesini kullanın. Dosya başına 500 KB sınırı ve 100 açık dosya sınırı vardır. Sekmeyi yenilemeden önce ZIP indirin. Bir Git çalışma ağacında değişiklikleri uygulamak için önce `git apply --check studio.patch` ile kontrol edin. ZIP yalnızca açık dosyaları içerir.

Stell AI etkin dosyayı ve isteği mevcut ürün sahibi sohbet servisine yollar. Yanıt tek bir kod bloğu içerirse dosyanın tamamını değiştirme önerisi sunulur. Uygulamadan önce farkı inceleyin. Terminale komut otomatik gönderilmez.

## Canlı terminal ve ajan

Studio, /studio-command üzerinden Vercel Sandbox kullanır. Dağıtımın OIDC ve Sandbox erişimi gerekir. Her komut ağ erişimi ve kalıcılık kapalı ayrı bir makinede çalışır. Yanıt sınırı 64 KiB. Makine kullanımı Vercel kotasına dahildir. Ajan etkin dosya için en fazla üç model ve test turu yapar. Yalnız kullanıcının belirttiği test komutu çalışır. Başarılı öneri inceleme için sunulur.

GitHub PR sekmesi değişiklikleri yeni bir dala gönderir. Anahtar sadece GitHub istemcisine verilir. Ana dal ilerlediyse yamayı indirin, çalışma alanını temizleyin ve güncel dosyalarla karşılaştırın.

## İsteğe bağlı Docker servisi

Aşağıdaki alternatif API ayrı bir dağıtım içindir. Vercel arayüzü bu servisi çağırmaz.


1. Üretim verilerinden ayrı, özel ağdaki bir Linux makinesinde Python 3.11+, rootless Docker ve cgroup v2 kurun. CPU, bellek ve PID sınırlarının uygulandığını doğrulayın. Docker soketini web uygulamasına bağlamayın.
2. İşçi hesabıyla `docker pull python:3.12-alpine@sha256:3ed2b2d6f92e4b4fce1ae0ea0e6759f05799626387ec288962e947565ab7d3dc` çalıştırın. Ardından `python ops/studio/test_runner.py` çalıştırın.
3. Gizli değer yöneticisinden işçiye ve API'ye aynı rastgele STUDIO_TOKEN değerini verin (en az 32 bayt rastgele veri, hex olarak). `python ops/studio/runner.py` komutunu servis olarak çalıştırın. Varsayılan adres 127.0.0.1 ve port 8965. Özel TLS ters vekilinde yalnızca API sunucusuna POST /run erişimi verin. İstek gövdesini 4 MB ile sınırlayın ve istek sıklığını sınırlayın. Gövdeyi veya yetkilendirme başlığını kaydetmeyin.
4. API'de STUDIO_RUNNER_URL değerini özel HTTPS adresine /run yoluyla ayarlayın. API'yi yeniden başlatın. Bu ayarlar olmadan terminal 503 döner. Ana makinede komut çalıştıran bir alternatif yoktur.
5. Doğrulanmış ürün sahibi hesabıyla bir dosya oluşturup `ls -la` çalıştırın. Yetkisiz hesapların /api/v1/stell-ai/studio/run isteğinin reddedildiğini doğrulayın.

Komutlar ayrı, geçici kapsayıcılarda çalışır. Ağ erişimi kapalıdır. Her komut 15 saniye, 64 KiB çıktı ve 32 MiB çalışma alanıyla sınırlıdır. Oturumlar arası disk, etkileşimli TTY desteği yoktur.

## Depo çalışma alanı

GitHub ana dalını açarak bir sürüm sabitleyin. Depo ajanında Depoyu tara ile o sürümün metin dosyalarını arayın. Seçilen dosyalar ve ilgili bölümler sırayla Qwen'e gönderilir. Ajan tüm önerileri aynı izole makinede tek komutla sınar. Başarılı farklar birlikte uygulanır. Sunucuya kaydet, açık dosyaları, tabanlarını, sürümü ve yolları özel Vercel Blob alanına yazar (en fazla 4 MB). Sunucudan aç aynı hesabın kaydını başka cihazda da geri getirir. Eski sürüm üzerinden yazma reddedilir. Çalışmayı temizle yalnızca yerel taslağı temizler.

Sabitlenmiş sürüm varsa terminal tüm arşivi alır ve açık dosyalarla günceller. 15 saniyelik komut kesmesi kaldırıldı. Vercel işlevi 300 saniye, geçici makine en fazla 275 saniye çalışır. Terminalde üretilen dosyalar otomatik olarak kaydedilmez.
