# Stell AI • Yerel araçlar

Bu dizin üretim sunucusuna, kasaya ve kalıcı veritabanına bağlanmadan kullanılabilir. Komutları bu dizinde, ayrı bir Python 3.12 sanal ortamında ve Node 22.22+ ile çalıştırın. Bağımlılık indirmeleri internet gerektirir. Sunucuda otomatik kurulum yoktur.

    npm ci --ignore-scripts
    python -m pip install -r requirements.txt
    npm --prefix evaluation install --ignore-scripts --no-audit --no-fund
    npx --no-install playwright install chromium

## Ürün ve CAD

1. **three-mesh-bvh** • ViewerCanvas yoğun, indeksli, statik ağlarda seçim için yerel hızlandırma kullanır. Sahne değişince önceki seçim yöntemi geri yüklenir. Bu özellik frontend derlemesiyle gelir.
2. **glTF Validator** ve 3. **glTF Transform** • Önizleme kopyasında önce ve sonra doğrulama yapılır. Tekrarlanan erişimciler birleştirilir. Boyut düşmezse veya uyarılar artarsa özgün baytlar kopyalanır. Ayrı ve yeni bir hedef seçin. Yalnız güvenilir, desteklenen statik GLB dosyaları kullanın.

    mkdir reports
    npm run cad -- ../../frontend/public/demo-cad/plate-36f2ad9b.glb reports/preview.glb

## Teknik destek

4. **pgvector** ve 5. **Docling** • Teknik kurallar yanıt veremezse tek bir yerel DOCX içinden en fazla üç alıntı döner. PGlite bellekte PostgreSQL ve vector uzantısını çalıştırır. Sözcük tabanlı benzerlik kullanılır. Puan, doğruluk olasılığı değildir. Sohbete otomatik belge aktarımı yapılmaz. Alıntılar terminalde görünür. Yalnız izinli, güvenilir belge kullanın.

    npm run ask -- reports/ornek.docx "P120 tolerans"

6. **Promptfoo** • Beş yerel örnek gerçek stell_technical işlevine gider. Model servisi çağrılmaz. Eğitim veya canlı model değerlendirmesi yapılmaz.

    npm run eval

## İşletim ve sürüm denetimi

7. **Uptime Kuma** • npm run monitor planı gösterir. Docker bulunan bilgisayarda isteğe bağlı olarak docker compose -f kuma.compose.yaml up -d komutuyla yalnız yerel arayüzü başlatın. 127.0.0.1:3001 üzerinde ilk hesabı oluşturduktan sonra python monitors.py --apply --enable eksik kontrolleri ekler ve devreye alır. Aynı isimli kontroller korunur. Hedefleri ve TLS sertifikasını doğrulayıp planlanan trafiği kabul etmeden kontrolleri etkinleştirmeyin. Kimlik denetimi 401 bekler, model yanıtını ölçmez.

8. **Playwright** • npm test yerel montaj sayfasını ve verilerini Chromium içinde açar. 1.000, 5.000, 10.000 parça, boyutlar ve katmanlar kontrol edilir. Bu test canlı yükleme veya STEP dönüşümü yapmaz.

9. **Gitleaks** ve 10. **Syft** • PATH içinde Gitleaks 8.30.1 ve Syft 1.58.0 gerekir. Git dizinine amaçlanan dosyaları ekledikten sonra npm run release komutunu kullanın. Hazırlanan fark taranır ve seçili bağımlılık bildirimlerinden reports/sbom.cdx.json üretilir. Geçmiş ve çalışan konteynerler kapsam dışındadır.

Yerel sonuçlar, kullanıcı belgeleri ve hesap bilgileri Git'e eklenmemelidir. Geri almak için araç süreçlerini kapatın, varsa yerel Compose servisini down ile durdurun ve frontend sürümünü önceki değişikliğe döndürün. Veritabanı geçişi gerekmez.
