# StellCodex geliştirme yapısı

Amaç, çalışan ürünü baştan taşımadan modül modül geliştirmektir. Yeni özellik önce mevcut yerine eklenir. Bir modül ancak ölçümlerde ayrı kaynak, farklı yayın sıklığı veya ayrı arıza sınırı gerektirdiğinde yeni servise ayrılır.

| Değişiklik | Yeri | Korunan sınır |
| --- | --- | --- |
| URL ve sayfa girişleri | `frontend/src/app/` | Sayfa iş mantığını yeniden yazmaz; ilgili ekranı çağırır. |
| Kullanıcı ekranı ve CAD Viewer | `frontend/src/components/{dashboard,projects,files,viewer}/` | Kullanıcı ekranı yönetim API'sine bağlanmaz. |
| Yönetim ekranı | `frontend/src/components/admin/`, `frontend/src/app/(app)/admin/` | Yetki sunucuda kalır; filtre ve görünüm yetkiyi değiştirmez. |
| Ekran veri sınırı | `frontend/src/lib/{api,contracts,mappers,hooks}/` | API yanıtını dönüştürme ve hata davranışı burada tutulur. |
| HTTP uçları ve iş kuralları | `backend/app/api/v1/routes/`, `backend/app/services/` | Erişim ve istek sınırı route'ta; yeniden kullanılabilir iş mantığı serviste. |
| Veri modeli ve şema | `backend/app/models/`, `backend/app/db/`, `backend/alembic/versions/` | Veri değişiklikleri sıralı ve test edilmiş migration ile yapılır. |
| CAD / çizim / render | `backend/app/workers/`, `backend/tools/` | Ağır dönüşüm web isteğinde çalışmaz. İş yeniden denenirse aynı dosya kimliği korunur. |
| Sözleşme ve sürüm kontrolleri | `backend/tests/`, `frontend/src/tests/`, `.github/workflows/` | Davranış değişikliği aynı PR'da regresyon testiyle gelir. |
| Altyapı ve durum bilgisi | Ayrı [infra deposu](https://github.com/stellcodex/infra), [sistem envanteri](SISTEM-ENVANTERI.md), [DURUM.md](DURUM.md) | Ortam adresleri, paketler ve sürüm kanıtları karıştırılmaz. |

## Ortamlar

- **Yerel geliştirme:** Geliştirme dalı, yerel ayarlar, yapay test dosyası. Çalışan şirkete ait uygulamaların klasörleri ve verileri bu projeye dahil edilmez.
- **İzole test / önizleme:** Ayrı veritabanı, nesne deposu ve kuyruk veya bunların ayrı test kaynakları. Üretim verisi ve anahtarı kullanılmaz. PR yeşil olsa bile gerçek giriş ve STEP → Viewer akışı burada ayrı doğrulanır.
- **Üretim:** Doğrulanmış commit ve ortam kaydı; yayın ayrı bir karar. Başarısız yükseltmede önceki commit veya imaja dönüş yolu önceden belirlenir. Yıkıcı şema değişiklikleri için ayrıca geri yükleme planı gerekir.

## Yeni modül ekleme sırası

1. Girdi, çıktı, yetki ve arıza davranışını tarif et.
2. Etkilenen mevcut klasörde küçük bir değişiklik yap. Başka bir modüle yalnızca açık API veya kuyruk sözleşmesi üzerinden bağlan.
3. Başarıyı ve bağımlılık yokluğunu test et. GitHub, kullanıcı dashboard'unun yerel import zincirine yönetim bileşenleri veya API'si sokulmadığını kontrol eder.
4. Bir CAD performans değişikliğini aynı örnek dosyada ilk kullanılabilir görüntü süresi, CPU-saniyesi ve zirve RAM ile karşılaştır. Sonuç yoksa daha çok işçi veya daha yüksek sabit gider önermeden önce ölç.
5. Durum ve envanter etkileniyorsa aynı PR'da kayıtları güncelle. Üretimde doğrulanmamış bir şeyi doğrulanmış olarak işaretleme.
