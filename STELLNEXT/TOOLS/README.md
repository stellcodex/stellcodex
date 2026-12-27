# STELLNEXT yerel denetim aracı

Python 3.10+ standard library, ağ ve paket kurulumu gerekmez. Repo public olduğu için hiçbir secret, gerçek müşteri dosyası veya üretim logu burada yoktur. Çalıştırma repo kökünden ve temiz, ayrı branch/worktree'de:

```bash
python3 -B STELLNEXT/TOOLS/stellnext.py audit --base-ref origin/main
python3 -B -m unittest discover -s STELLNEXT/TOOLS -p 'test_*.py' -v
python3 -B STELLNEXT/TOOLS/stellnext.py status
```

| Komut | Etkisi |
|---|---|
| audit | read-only: zorunlu dosya, rule şeması, ID, scope, constraint, changelog, hedef DoD, bağımlılık, kapanış ve kanıt metadatası |
| audit --base-ref | ayrıca Git commit karşılaştırması: P0 dosya içeriği, sürüm artışı, silme ve geçiş geçmişi; ilk kurulumda baseline yoksa bunu açıkça belirtir |
| status | read-only: hedef sayısı ve ID'leri |
| new-rule | yalnız yerel yeni kural ve changelog oluşturur, çakışmada yazmaz, mevcut ID'yi ezmez |

Her başarısızlık nonzero çıkış kodu. `new-rule` yalnız ayrı tek-yazarlı checkout'ta çalıştırılmalı; işlem yarıda kesilirse Git diff, audit ve changelog ile tutarlılığı kontrol et. Örnek [kural şablonunda](../RULES/04_CUSTOM_RULES_TEMPLATE.md). Kural ve hedef değişikliklerini GitHub PR'da owner review ile merge et. Araç aktif planı başlatmaz, hedefi kendi başına kapatmaz, CI workflow eklemez, GitHub API çağırmaz, canlı state değiştirmez, bildirim göndermez.

## CI ve gerçek kanıt

G-001 kapsamında ayrı onayla var olan korumalı release gate'e PR'ın gerçek base SHA'sı ile audit ve unittest adımı eklenebilir. Fail eden gate bypass edilmez. PR'da yalnız STELLNEXT kapsamı için:

```bash
git diff --name-only origin/main...HEAD
git diff --check origin/main...HEAD
```

Tüm değişen dosyalar STELLNEXT/ ile başlamalı. Kök CI dosyaları şu teslimatta değiştirilemez; bu nedenle gate STELLNEXT'e özel otomatik required check değildir. Mevcut repo release gate korunur. Yerel testler fixture ile validator davranışını doğrular; gerçek runtime/DR/SSO/AI kanıtı değildir. Audit sadece metadata tutarlılığı; imza/hash referansı gerçek artifact'e bağlanmalı, yetkili bağımsız reviewer ve owner ayrıca doğrulamalıdır. Farklı policy key'lerindeki doğal dil çelişkisi insan/AI incelemesi gerektirir.
