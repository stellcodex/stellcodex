# StellCodex sistem envanteri

Bu kayıt mimariyi, repo tanımlarını ve doğrulanmış gerçek çalışma durumunu ayrı tutar.
**Yayın ilkesi:** Bir parçayı değiştirmeden önce yukarı ve aşağı bağımlılıklarını kontrol et.
Bir arıza başka bir işlevi gereksiz yere durdurmamalı. Üretim değişikliği yapmadan önce ayrı ortamda test et ve geri alma yolunu kaydet.

## Uygulama ve veri akışı

| Parça | İşlev / bağımlılık | Durum ve kesinti sınırı |
| --- | --- | --- |
| Vercel / Next.js / React | Web kabuğu, proje ve yönetim ekranları | Son kontrol: canlı alan adı `0438a1e`. Bu, arka ucun çalıştığı anlamına gelmez. |
| Nginx / API yönlendirmesi | Belgelenen klasik dağıtımda `/api/v1` isteklerini FastAPI'ye iletir | Repo tanımı. Canlı Vercel rotasında 404 gözlendi; aktif arka uç doğrulanmadı. |
| FastAPI / Uvicorn | Kullanıcı, proje, yükleme, Viewer ve entegrasyon API'leri | Test adayı var; canlı süreç doğrulanmadı. |
| PostgreSQL / SQLAlchemy / Alembic | Kullanıcı, rol, proje, dosya kaydı ve şema | Repo tanımı. DB kesintisi oturum ve üstveriyi etkiler; salt süreç sağlığı kullanıcı erişimi demek değildir. |
| Redis / RQ | CAD, çizim, render ve yapılandırılmış analiz işleri | Repo tanımı. Kesintide kuyruk işlerliği düşer; bunu yönetim ekranında yanlışlıkla sıfır göstermemeliyiz. |
| MinIO / S3 API / boto3 | Asıl dosyaları ve görüntüleme çıktılarını saklar | Repo tanımı. Eski boş depolama kopyası CAD nesnesi yedeği sayılmaz. |
| CAD işçisi / Open CASCADE / FreeCAD / Blender / Assimp | Yüklenen CAD'i işler ve web çıktısı üretir | Repo tanımı. Gerçek montaj testi ve kapasite sınırı doğrulanmadı. |
| Three.js / React Three Fiber | Tarayıcıdaki Viewer | Repo tanımı. Büyük montajı parça parça açmak ayrı bir hedef, uygulanmış özellik değil. |
| Google OAuth | Kullanıcı girişi, dönüş adresi ve oturum | Ön kontrol taslakta test edildi; gerçek oturum akışı doğrulanmadı. |
| StellAI ve Orchestra | [Analiz](https://github.com/stellcodex/stell-ai) ve [orkestrasyon](https://github.com/stellcodex/orchestra) | Repo ve sözleşmeler biliniyor; üretimde çalışan sürüm doğrulanmadı. |
| GitHub / Actions | Sürüm geçmişi ve otomatik kontroller | Test ve derleme geçmesi, yayın veya kullanıcı kabul testi değildir. |
| Restic / rclone / Drive | Şifreli dış yedek adı ve tarihçesi | Doğru depodaki en yeni kaynak ve CAD dosyalarının geri yüklenebilirliği henüz doğrulanmadı. |
| Windows / SOLIDWORKS / Geomagic | Kullanıcının çizim ve yerel geliştirme ortamı | Kullanıcı bildirimi; kurulu sürümler, bağlantı ve izinler henüz doğrulanmadı. |

Ayrı altyapı deposu: [incelemeden geçen Compose taslağı](https://github.com/stellcodex/infra/blob/64ca0db0b8d60fa08eeecda614cc2eebb6007bf1/deploy/docker-compose.yml). Bu bağlantı üretim sürümü iddiası değildir. Güncel operasyon durumu için [DURUM.md](DURUM.md), repo paket ve konteyner tanımları için [BAĞIMLILIK ENVANTERİ](BAGIMLILIK-ENVANTERI.md).

## Güncelleme kuralı

- Bileşen, bağlantı veya sürüm değiştiğinde aynı PR'da etkilenen satırı, test kanıtını ve gerekiyorsa geri alma adımını güncelle.
- Paket, kilit dosyası, Dockerfile veya takip edilen iş akışı değişikliğinde depo kökünde `python infrastructure/scripts/platform_inventory.py` çalıştır. GitHub kontrolü eski otomatik envanteri reddeder.
- Canlı veya Windows durumu değiştiğinde, doğrulama tarihi ve kanıtı ile kaydı elle güncelle. Repo kontrolü harici makineyi, bulutu veya yedeği kendi başına doğrulamaz.
- Parola, anahtar, kişisel bilgi, müşteri modeli veya özel altyapı adresi bu dosyalara konmaz.
