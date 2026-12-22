# Mimari

Web katmanı dosya seçimi, Three.js sahnesi ve geçici önizleme geçmişini yönetir. Her dosya işlemi ayrı bir ES modülü Web Worker içinde çalışır. Worker tamamlandığında sonlandırılır. Kaynak veya son onaylı dosya yeniden okunur. İşlem yalnız onaydan sonra etkin belgeyi değiştirir. STEP için occt-wasm, STL ve 3MF için manifold-3d kullanılır. Görüntüleme ağı üzerindeki kenar sayacı yalnız görsel tanıdır. B-Rep doğrulaması OCCT geçerliliğine, katı kapsamına, kenarların yüz komşuluklarına ve hacme dayanır. Periyodik yüzlerin dikiş kenarı tek bir yüzle ilişkili olabilir. Ağlarda aynı koordinatlar tek köşede birleştirilir ve Manifold durumu ile pozitif hacim denetlenir.

Üretim sözleşmesinde STELL.AI malzeme ve düzeltme önerileri verir. ORCHESTRA komut kimliği, gövde sürümü, yürütme ve kalıcı geçmişten sorumludur. Command Bus preview işlevi komutu adaptöre iletir ve Solid Gate sonucunu döndürür. Adaptörler girdiyi değiştirmeden yeni aday döndürmelidir. Rapor onaylanmadan kalıcı sürüm yazılmamalıdır.

- OCCT, STEP üzerinde silindirle Boolean işlemleri, delik, Fillet ve Chamfer gerçekleştirir. Komut katmanında Extrude seçilen yüzü +Z yönünde ayrı bir gövdeye uzatır.
- Manifold, STL ve 3MF üzerinde silindirle Boolean işlemleri ve delik açma sağlar.
- Parasolid, ACIS ve x_t/x_b desteklenmez.

Solid Gate açık B-Rep kenarlarında 0.001, 0.005, 0.01, 0.025 ve 0.05 mm dikiş adaylarını denetler. Daha az açık kenarlı manifold aday ilerler. Yalnız geçerli, su geçirmez, manifold ve sıfır açık kenarlı katı [S] alır. Diğer B-Rep sonuçları [SF], ağlar [M] kalır.

STELL.AI ve ORCHESTRA bağlantıları bu sürümde sözleşme düzeyindedir. Örnek plaka yerel üçgenleme kullanır.
