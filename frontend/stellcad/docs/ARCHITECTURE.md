# Mimari

Web katmanı dosya seçimi, Three.js sahnesi ve geçici önizleme geçmişini yönetir. STEP için occt-import-js, STL ve 3MF için Three.js okuyucuları üçgen ağ üretir. Bu sebeple STEP önizlemesi de [M] taşır. Kenar sayacı aynı koordinatları paylaşan kenarları sayar. Kesişimleri, yön tutarlılığını ve katı geçerliliğini kanıtlamaz.

Üretim sözleşmesinde STELL.AI malzeme ve düzeltme önerileri verir. ORCHESTRA komut kimliği, gövde sürümü, yürütme ve kalıcı geçmişten sorumludur. Command Bus preview işlevi komutu adaptöre iletir ve Solid Gate sonucunu döndürür. Adaptörler girdiyi değiştirmeden yeni aday döndürmelidir. Rapor onaylanmadan kalıcı sürüm yazılmamalıdır.

- OCCT WASM veya FreeCAD worker B-Rep üzerinde STEP ve IGES ile profil, yüzey, kenar ve Boolean işlemlerini yürütür.
- Manifold veya trimesh STL, 3MF ve GLB ağlarını onarır ve Boolean işlemlerini yürütür.
- Parasolid, ACIS ve x_t/x_b desteklenmez.

Solid Gate açık B-Rep kenarlarında 0.001, 0.005, 0.01, 0.025 ve 0.05 mm dikiş adaylarını denetler. Daha az açık kenarlı manifold aday ilerler. Yalnız geçerli, su geçirmez, manifold ve sıfır açık kenarlı katı [S] alır. Diğer B-Rep sonuçları [SF], ağlar [M] kalır.

Üretim adaptörleri, STELL.AI ve ORCHESTRA bağlantıları bu sürümde sözleşme düzeyindedir. Örnek plaka yerel üçgenleme kullanır.
