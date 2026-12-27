# G-002 — kalan güvenlik kontrolleri (izole)

Bu üçüncü aşama önceki kabul dosyalarını ve kaynak hash'lerini korur.
PR #190 main'e alındıktan sonra yalnızca bu dizinde test geliştirilir.
Mevcut uygulama, V10, JWT, kasa ve iki AWS sunucusu kapsam dışıdır.

## Yerel kernel sınırı

```bash
python3 -B STELLNEXT/G002_IDENTITY/RESIDUAL/run_isolation.py --report /tmp/g002-kernel.json
```

Linux x86-64, libseccomp ve önceki lab bağımlılıkları gerekir. Parent
sentinel ve ayrı scratch dizinini geçici olarak oluşturur; servis ve
parser alt süreçleri yalnız temizlenmiş ortam ve sentetik veri alır.
Varsayılan syscall sonucu EPERM; açık allowlist dışında dosya pathname
erişimi, yeni socket ve connect, exec/spawn, mount ve credential işlemleri
yoktur. PDF/DXF parser'lar güvenli fixture ile ısındıktan sonra asıl test
girdisi filtre altında okunur. Ayrı küçük HTTPS adaptörü önceden açılan
loopback listener ve TLS context ile eski Lab JWT doğrulaması ve Vault
şifreleme mantığını kullanır. Filtre sonrası gerçek HTTPS health, yetkili
okuma ve tenant/token reddi test edilir. Filtre syscall allowlist'i
dışı dosya açma/yazma/silme/stat/list, üç socket ailesi, connect/spawn/exec
negatif probe'ları sentetik dosyalarla yapılır. Filtre yüklendikten sonra
yeni dosya yolu açılamaz; sadece preopened FD ve service accept kullanılır.

Bu, bağımsız fixture süreçleri için çekirdek sınırı kanıtıdır; tam
STELLCODEX deployment, tüm üçüncü taraf işleyiciler, kernel kaçışı
yokluğu, host container/namespace veya ağ altyapısı sertifikası değildir.
Landlock ABI bu yerel ortamda kullanılamadı; seccomp allowlist alternatif
olarak gerçek kernel üzerinde doğrulandı. Girdi ve zaman/RAM sınırları
var; üretim için ayrı sandbox/container, read-only mount ve egress
politikasını gerçek deployment'ta doğrula.

## Harici ücretsiz doğrulama

Owner onayı ile yalnız geçici test dalında standart GitHub-hosted
Ubuntu runner kullanıldı. Yürütülebilir workflow main'e dahil edilmez.
Bu depodaki public test envanterindeki paket adları/sürümleri ve
sentetik EICAR/benign fixture dışında hiçbir gerçek müşteri verisi,
secret, mevcut JWT veya kasa kullanılmaz. İki test aşaması:
- OSV querybatch: önceki LOCK'taki bütün package/version çiftleri,
  PyPI exact-version doğrulaması, advisory ID sayısı (alias'lar olası).
  Bir advisory bile varsa FAIL; bilinmeyen veri sağlanırsa UNKNOWN.
  Güncel aday sürüm sorgusu ayrı; gerçek yeni transitive lock ve runtime
  regresyon gerekir, önceki kilit otomatik değiştirilmez.
- ClamAV: disposable runner'da resmî distro paketi; freshclam imza
  senkronizasyonu ve sigtool doğrulama; sentetik temiz dosya 0,
  zararsız standart AV test dosyası 1 exit code beklenir. Hata,
  eksik veri veya doğrulanamayan imza halinde UNKNOWN; dosya
  karantina politikası fail-closed kalır.

`external_probe.py` yalnız onaylı, ayrı dış test ortamında yürütülür;
lokal normal audit, CI ve üretim sırasında otomatik network çağrısı yok.
CVE kaynağı tam güvenlik garantisi değil, bilinen advisory snapshot'ıdır.
CVE bulgusu düzeltilmeden veya gerekli dış kanıt eksikken hedef kapanmaz.
Referans: [Linux seccomp](https://docs.kernel.org/userspace-api/seccomp_filter.html),
[OSV](https://osv.dev/), [ClamAV signature management](https://docs.clamav.net/manual/Usage/SignatureManagement.html),
[GitHub Actions standard runner](https://docs.github.com/en/actions/concepts/billing-and-usage).
