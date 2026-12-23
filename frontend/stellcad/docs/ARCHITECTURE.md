# Mimari

Web katmanı dosya seçimi, Three.js sahnesi ve geçici önizleme geçmişini yönetir. CAD işleri ayrı worker içinde çalışır. IGES için klasik occt-import-js worker önce STL üretir. Worker tamamlandığında sonlandırılır. Kaynak veya son onaylı dosya yeniden okunur. İşlem yalnız onaydan sonra etkin belgeyi değiştirir. STEP için occt-wasm, STL, GLB ve 3MF için manifold-3d kullanılır. Görüntüleme ağı üzerindeki kenar sayacı yalnız görsel tanıdır. B-Rep doğrulaması OCCT geçerliliğine, katı kapsamına, kenarların yüz komşuluklarına ve hacme dayanır. Periyodik yüzlerin dikiş kenarı tek bir yüzle ilişkili olabilir. Ağlarda aynı koordinatlar tek köşede birleştirilir ve Manifold durumu ile pozitif hacim denetlenir.

STELL.AI üretim yöntemi ve güven düzeyi önerir. ORCHESTRA iş akışı durumunu yönetir. STELLCODEX özel proje ve kayıtları saklar. Command Bus preview işlevi komutu adaptöre iletir ve Solid Gate sonucunu döndürür. Adaptörler girdiyi değiştirmeden yeni aday döndürmelidir. Rapor onaylanmadan kalıcı sürüm yazılmamalıdır.

- OCCT, STEP üzerinde silindirle Boolean işlemleri, delik, Fillet ve Chamfer gerçekleştirir. Seçimli Extrude düz yüzü normal yönünde uzatıp gövdeyle birleştirir. Sketch ilk işlem olarak profil JSON ve ölçüsüyle yeniden üretilir. Sonraki işlemler sırasıyla yürütülür.
- Manifold, STL, GLB ve 3MF üzerinde silindirle Boolean işlemleri ve delik açma sağlar.
- Parasolid, ACIS ve x_t/x_b desteklenmez.

Solid Gate açık B-Rep kenarlarında 0.001, 0.005, 0.01, 0.025 ve 0.05 mm dikiş adaylarını denetler. Daha az açık kenarlı manifold aday ilerler. Yalnız geçerli, su geçirmez, manifold ve sıfır açık kenarlı katı [S] alır. Diğer B-Rep sonuçları [SF], ağlar [M] kalır.

Örnek plaka yerel üçgenleme kullanır.

## Kalıcı kayıt ve çalışma zamanı

- GET ve POST `/api/v1/stellcad/saves` oturum sahibinin kayıtlarını listeler veya yeni kayıt oluşturur. İlk kayıtta özel Project, her sürümde ayrı UploadedFile ve dosya sürümü oluşturulur. Mevcut PostgreSQL cad_objects deposu, kota, MIME denetimi ve güvenlik taraması kullanılır. Dosya ve geçmiş tek işlemde yazılır. Kaynak ve sonuç başına 10 MiB ve toplam 500 geçmiş satırı sınırı uygulanır. Parametrik kayıtta kaynak aynı işlemin içinde ayrı bir nesne olarak saklanır. GET /api/v1/stellcad/saves/{file_id}/source aynı sahiplik denetimini kullanır. Komutların türü, ölçüsü ve geçmiş sıra numarası saklanır. Her düzenleme özgün baytlardan başlar ve sırayla her komut için worker doğrulamasını tekrarlar.
- GET `/api/v1/stellcad/saves/{file_id}` kayıt ayrıntılarını, `/content` eki dosya baytlarını döndürür. Başka bir sahibin, gizli veya çöpteki kayıtlara erişim engellenir. Parent denetimi proje yazma kilidi altında yapılır. Eski sürümden ikinci dal açma isteği 409 döndürür.
- Commit sonrasında ORCHESTRA `/files/sync` üzerinden dosya bağlamını yükleyip STELL.AI `/decide` çağrısını yapar. Ölçüler sınırlayıcı kutu ve hacimden gelir. Tarayıcı geometrisi doğrulanmadığı için unknown_critical_geometry işareti ile S4 ve NEEDS_INPUT beklenir. Karar ve durum orchestrator_sessions içinde saklanır. Bu sonuç üretim onayı vermez. Otomatik geri deneme yoktur. POST `/api/v1/stellcad/saves/{file_id}/sync` aynı kayıt için tekrar dener.

### Yerel bağlantılar

Backend için ORCHESTRA_BASE_URL=http://127.0.0.1:7010 ve STELL_AI_BASE_URL=http://127.0.0.1:7020 kullanın. Servislerin her birini kendi deposundan runtime_app.main:app ile başlatın. ORCHESTRA için aynı STELL_AI_BASE_URL gerekir. İki serviste BACKEND_INTERNAL_BASE_URL=http://127.0.0.1:8000/api/v1/internal/runtime ve INTERNAL_SERVICE_TOKEN ayarlanır. Bu gizli değer backend BOOTSTRAP_ADMIN_TOKEN ile eşleşmelidir. Tarayıcıya aktarılmaz.

STELL.AI ve backend aynı PostgreSQL veritabanını kullanır. Etkin global hybrid_v1 kuralı ve sürümü gereklidir. Boş test veritabanında backend'in hybrid_v1_config_dict() varsayılanlarıyla RuleConfig oluşturularak denendi. Uygulama mevcut kuralları değiştirmez. Yerel doğrulama stell-ai 4744774 ve orchestra 5c2cdcf sürümleriyle yapıldı.

### STEP seçimi ve yeniden hesaplama

OCCT meshShape ve wireframe grupları, üçgen indislerini ve çizgi örneklerini aynı STEP belgesinin alt şekillerine bağlar. Her STEP işleminden sonra dışa aktarılan baytlar yeniden açılır. Kapalılık ve hacim denetlenir. Sonraki seçim bu yeniden açılan gövdeden gelir.

Komutun target alanı şekil türünü, eğri veya yüzey türünü, sınır kutusunu ve uzunluk veya alanı saklar. Tek bir tam eşleşme bulunamazsa işlem durur. Bu yöntem genel bir kalıcı topoloji kimliği sağlamaz. Önceki bir ölçüyü değiştirmek bağımlı yüzü veya kenarı değiştirebilir. Delik konumu isteğe bağlı x ve y alanlarında saklanır. Konumsuz eski delikler merkezde, seçimsiz eski Fillet ve Chamfer komutları tüm kenarlarda çalışır.

İş başına bir worker kullanılır. STEP seçim verisi en fazla 10.000 yüz, 10.000 kenar, 20.000 köşe ve 8 MiB çizgi örneği içerir. Bu sınırlar çekirdeğin geçici tahsislerini kapsamaz.

### Çok gövdeli STEP

OCCT yüz, kenar ve köşe sahiplerini ancestorsIndexed ile belirler. Görünür yüz grupları özgün üçgen ofsetlerini korur. Gizlenen gövdenin grupları çizimden ve ışınla seçimden çıkarılır. Görünüm belgenin kayıtlı sürümüne bağlıdır. Kayıt, indirme ve hacim toplam belge üzerinden hesaplanır.

Yeni çok katılı işlemler sıfır tabanlı solid alanını geçmişe kaydeder. Eski komutlar alan yoksa özgün belge kapsamıyla tekrarlanır. Çekirdek önce yalnız seçilen katıda yerel hedefi çözer. Tek geçerli kapalı katı üretmeyen işlemler reddedilir. OCCT diğer katıları değiştirmeden aynı sırayla bir bileşik oluşturur. STEP yeniden açılır ve her katının hacmi ve sınır kutusu sırasıyla kontrol edilir. Montaj ağacı olmayan düz bileşiklerde gövdeler yalnız dosya içindeki sıralarıyla izlenir.

### Kalıcı STEP görünümü

Çok katılı STEP kayıtları isteğe bağlı `view` alanında katı sayısını (`count`), seçili katının sıfır tabanlı sıra numarasını (`active`, seçim yoksa `null`) ve gizli sıra numaralarını (`hidden`) tutar. Eski kayıtlar tüm gövdeleri görünür ve seçimsiz açar. Kayıt API'si yinelenen ve aralık dışındaki değerleri ve gizlenen katının seçilmesini reddeder. İstemci görünümü uygulamadan önce yeniden okunan STEP katı sayısını doğrular. Görünüm değişikliği de sürüm oluşturur. Dosya, geçmiş ve üretim onayı kuralları aynı kalır.

`e2e.cjs` kilitli occt-import-js paketindeki CAx-IF örneklerini kullanır. `dm1-oc-214.stp` L braket, cıvata ve somunlardan oluşan 7 katılı montajdır. `as1-tu-203.stp` çubuk alt montajı içeren 18 katılı örnektir. Testler görünüm kaydından sonra dosya baytlarını karşılaştırır, oturumu yeniler ve iki sürümün seçim ve gizleme durumlarını ayrı ayrı denetler.

### STEP montajı ve bileşen kimliği

OCCT XCAF tek köklü montajın ürünlerini, alt montajlarını ve yerel dönüşümlerini okur. Her yaprak bir katı içermelidir. Dünya koordinatlarındaki kütle merkezi (0.0001 mm eşik) ve hacim ile B-Rep katısına tekil eşleme aranır. Aynı merkez ve hacme sahip birden fazla aday, tekrar eden kimlik veya desteklenmeyen ağaç düzenlemeyi durdurur. Ağaç 48 düzey ve 10.000 düğümle sınırlıdır.

Kimlik, parça tanımının her yerleşimi için ayrıdır. İlk okumada ürün ve örnek adlarının tam yolu ile 0.00001 mm çözünürlükte dünya kütle merkezinden 128 bitlik bir tanımlayıcı türetilir. Web Crypto için HTTPS veya localhost gerekir. Düzenlemede seçili katı kendi yerel koordinat sistemine döndürülür. AP242 yazıcısı ürün ağacını ve yerleşimleri yeniden oluşturur, bileşen adının sonuna `__STC_` ve 32 onaltılık basamak ekler. Yeniden açıldığında gövde kimlikleri, ağaç, katı sayısı, hacimler ve sınır kutuları denetlenir. Bu kimlik yetkilendirme amacıyla kullanılmaz.

Komut geçmişindeki `occurrence` varsa eski sıra numarasından önce çözülür. Kimlik bulunmadığında işlem durur. Dosya değişiminde tüm kimlikler eşleşirse görünüm kullanıcı onayıyla aktarılır. Geçmiş kendiliğinden başka projeye taşınmaz. Özgün baytlar değişiklik yapılmadan kaydedilebilir. Düzenleme sonrası renkler, PMI, ortak prototiplerin paylaşımı ve tüm üretici üst verileri garanti edilmez. Harici program kimlik son ekini kaldırır ve yolu veya merkezi değiştirirse eşleşme kaybolabilir.
