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
| release_gate.py | read-only: gerçek Git base/head, değişen yollar, güvenli Git nesneleri, base ve aday validator |
| new-rule | yalnız yerel yeni kural ve changelog oluşturur, çakışmada yazmaz, mevcut ID'yi ezmez |

Her başarısızlık nonzero çıkış kodu. `new-rule` yalnız ayrı tek-yazarlı checkout'ta çalıştırılmalı; işlem yarıda kesilirse Git diff, audit ve changelog ile tutarlılığı kontrol et. Örnek [kural şablonunda](../RULES/04_CUSTOM_RULES_TEMPLATE.md). Kural ve hedef değişikliklerini GitHub PR'da owner review ile merge et. Araç aktif planı başlatmaz, hedefi kendi başına kapatmaz, CI workflow eklemez, GitHub API çağırmaz, canlı state değiştirmez, bildirim göndermez.

## CI ve gerçek kanıt — G-001

`protected-release-gates.yml` içindeki mevcut `backend-contracts` işine STELLNEXT scope/baseline denetimi ve izole unittest adımları G-001 kapsamında eklenir. Bu işin adı, frontend gate, backend test komutları ve deploy davranışı korunur. PR GitHub'ın gerçek base SHA'sı ve test merge SHA'sı ile doğrulanır; root workflow değişikliği yalnız G-001 için açık izin kapsamındadır.

- STELLNEXT veya korumalı gate workflow değişiyorsa PR yalnız `STELLNEXT/` ve tam olarak `.github/workflows/protected-release-gates.yml` yolları içerebilir. Uygulama, V10, altyapı veya başka workflow ile karışık PR reddedilir. Diğer PR'larda STELLNEXT adımı SKIP; önceki gate davranışı korunur.
- Rename add/delete olarak kontrol edilir; symlink, submodule, kirli çalışma ağacı ve farklı checkout SHA reddedilir.
- İlk kurulum PR'ı incelenen aday guard'ı çalıştırır; sonraki PR'larda guard doğrudan base commit'ten okunur. Her seferinde base commit'in güvenilir validator'ı ve aday validator ayrı ayrı çalıştırılır. Adayın P0 doğrulamasını zayıflatması eski invariant'ları atlatamaz.
- İşin token yetkisi yalnız contents: read, checkout credential kalıcı değildir. Standart Python ve Git dışında bağımlılık, kullanıcı sırrı, AWS erişimi, deploy veya prod bağlantısı yok.
- Bu gate hata halinde nonzero döndürür; mevcut korumalı check fail olur. Branch protection/ruleset veya yönetici bypass yetkileri bu PR'da değişmez. Workflow'un kendisinin güvenliği için owner review ve GitHub korumaları hâlâ zorunludur; yerel araç bunları değiştirmez.

Temiz, commit edilmiş bir checkout'ta aynı komut:

```bash
python3 -B STELLNEXT/TOOLS/release_gate.py --repo . --base-ref origin/main --head-ref HEAD
python3 -B -m unittest discover -s STELLNEXT/TOOLS -p 'test_*.py' -v
```

Testler geçici Git depolarında bilinçli policy çakışması, P0 değişimi/validator bypass denemesi, mixed scope, rename, symlink, silinen validator, yanlış SHA ve kirli checkout'u gerçek exit code ile reddeder; geçerli değişim ve bağımsız uygulama PR'ı kabul/skip gösterir. Test sürecinde bilinçli hatalar hiçbir zaman gerçek main veya canlı sisteme commit edilmez. Gerçek GitHub runner sonucu PR'da kayıtlı olmalıdır; tamamlanana/owner onayına dek G-001 açık kalır.

Yerel testler fixture ile denetleyici davranışını doğrular; gerçek runtime/DR/SSO/AI hizmet kanıtı değildir. Audit sadece metadata tutarlılığı; imza/hash referansı gerçek artifact'e bağlanmalı, yetkili bağımsız reviewer ve owner ayrıca doğrulamalıdır. Farklı policy key'lerindeki doğal dil çelişkisi insan/AI incelemesi gerektirir.
