# Stell süreklilik kurulumu

Bu dizin var olan kurulumun güncellemelerini içerir. Ana ağ geçidi için ops/owner-chat dizinindeki gateway.py ile stell_rules.py ve stell_technical.py birlikte kurulmalıdır. Yedek makinede agent.py ile aynı dizine stell_technical.py kopyalanır. agent.service ve model.service dosyaları sırasıyla stell-standby-agent ve stell-standby-model içindir. İmzalama anahtarı sunucuda kalır. Render tarafındaki açık doğrulama anahtarı o işçiye aittir. Bellekte tutulan kuyruk aynı Render sürecini gerektirir.

## Ağ

ensure-edge.sh dosyasını /opt/stellcodex dizinine kurun ve start-verified.sh içinde set -eu sonrasında sh /opt/stellcodex/ensure-edge.sh çalıştırın. Nginx yerel hedefi http://172.29.250.2:8000 olmalı. TLS şablonunda sadece IP sanal sunucusunda nginx-web-location.conf kurallarını koruyun. edge-network.yaml mevcut Compose dosyasına elle uygulanacak dağıtım parçasıdır. default ağındaki eski sabit ipv4_address satırını kaldırın. İkinci bir Compose dosyası olarak üstüne eklemek eski adresi kaldırmaz.

## Yerel veri

Windows betikleri önceden kurulmuş PostgreSQL 17, yerel kullanıcıya bağlı DPAPI dosyaları ve Python 3.14 gerektirir. Veriler ve parolalar bu depoya dahil değildir. Günlük görev sync.ps1 dosyasını çalıştırır. Son üç otomatik kopya korunur. Kaynak bağlantısı kurulu makinedeki yetkili Neon hedefiyle sınırlıdır.

## CAD

boxes.py yalnızca beş tip dikdörtgen prizma içeren sentetik StellWeb örnekleri içindir. cadquery-ocp-novtk 8.0.1.2.0 ile STEP geometrisi ve hacimler okunur. İlk argüman STEP dizini, ikinci argüman frontend/public/montaj dizinidir. Örnek sayfa bu kutuların konum ve ölçülerini tarayıcıda çizer. Müşteri dosyası veya genel amaçlı CAD dönüştürücü içermez.
Depodaki taşınabilir sürüm için Replica17 altında neon-host.txt dosyasına yalnızca doğrulanmış doğrudan Neon sunucu adını kaydedin. Parola veya bağlantı dizesi yazmayın.
