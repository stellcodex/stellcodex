# G-003 — kalan kriterler için bağımsız kurtarma tatbikatı

**Durum:** 85/85 yeni sentetik alt kontrol başarıyla geçti (C01 18, C02 40, C03 27). Önceki 157/157 kanıt korunur; toplam 242/242 başarılı alt kontrol. Tam hedef kabulü **UNKNOWN / IN_PROGRESS**. Bu kod dağıtım değildir ve mevcut uygulamayı, V10'u, JWT/kasayı, gerçek yedekleri veya iki AWS sunucusunu değiştirmez.

## Kanıt zinciri

- [Kümülatif doğrulama indeksi](RESIDUAL_EVIDENCE.json), SHA-256 `25c8406d097fbdeef7671d9681846ff7143515a3f00a5bef308ce4073e3658d2`: önceki dört değişmez kanıt ve yeni iki sayılan koşum, yerel tekrar için ayrı sayılmayan kanıt, kaynak/artifact SHA-256, açık DoD.
- [Gerçek PG15 çalışma zamanı](PG15_EVIDENCE.json), [GitHub Actions 52289962262](https://github.com/stellcodex/stellcodex/actions/runs/52289962262/job/161710815205). Test commit `a2693ac29006fd43351ab6b87e65f4f268a6206a`; 2026-12-28 11:57:33–11:57:53 UTC. PostgreSQL 15.20, Docker 29.4.2, önceden doğrulanmış exact registry digest. Aynı prova kaynak helper SHA-256 da doğrulandı.
- [Yerel çalışma zamanı](LOCAL_EVIDENCE.json), 2026-12-28 11:59:47–11:59:52 UTC; Linux user/net namespace, Python 3.12.16, CadQuery 2.7.0, OpenCASCADE 7.8.1.1, PyJWT 2.13.0, cryptography 50.0.0. [İlk yerel koşum](LOCAL_REPEAT_EVIDENCE.json) da 45/45; tekrar iki defa sayılmaz. Kaynak snapshot commit `2b98bcde34ca670d38e83b62091d579d7fc10572` yerel koşumlardan sonra oluşturuldu, her iki koşumda kaynak hash'i birebir eşleşir. Yerel kayıt GitHub runner attestation değildir.
- Geçici PG15 workflow sadece owner onaylı [test dalı](https://github.com/stellcodex/stellcodex/tree/docs/stellnext-g003-pg15-residual-probe) üzerinde; `contents: read`, checkout credentials false, public standart Ubuntu runner, clean env, 12 dk timeout. [387084a24fbc3b2829515ca8fc74265a136df684](https://github.com/stellcodex/stellcodex/commit/387084a24fbc3b2829515ca8fc74265a136df684) ile kaldırıldı; probe ve main'de 404 doğrulandı. [Örnek workflow](pg15.workflow.example) aktif workflow değildir. Etiketli Docker kaynakları ve sentetik offline key/dosyalar temizlendi. Yeni ücretli kaynak/API 0.

## Tek komutlu yerel tekrar

Linux, GNU Make, util-linux unshare, mevcut Python 3.12, CadQuery 2.7.0 + OpenCASCADE 7.8.1.1, PyJWT 2.13.0, cryptography 50.0.0. Makineye paket kurmaz, ağ indirmez ve gerçek konfigürasyon/backup path'i kabul etmez. Yeni network namespace oluşturulamıyorsa fail-closed. Dış ağ erişimi yok; IdP/iki ayrı rol arası haberleşme subprocess stdio, TCP yayınlanmaz.

```bash
make -C STELLNEXT/G003_DR/RESIDUAL local-drill
```

Sonuç stdout'ta `STELLNEXT_G003_LOCAL_RESIDUAL_RESULT`; başarısızlık exit nonzero. Sürüm kayıtları ölçülür; değişmez kanıt dosyaları otomatik üzerine yazılmaz. PG15 motoru yerelde yoksa tekrar koşum yalnız **owner'ın yeni açık izniyle** geçici ücretsiz runner, örnek workflow ve pinned source ile yapılır. PG15 kodu başka repo/dal/ortamdan çalıştırıldığında fail-closed.

## Ölçülen yeni sonuçlar

| Alan | Sonuç |
|---|---|
| PG15 fiziksel basebackup / pg_verifybackup / WAL named restore point | PASS; hedef öncesi kayıt içeride, hedef sonrası kayıt yok |
| PG15 archive_timeout | 60 sn ayarı doğrulandı; testte zorunlu WAL switch; gerçek periyodik backup cadence değil |
| PG15 DB RPO / dosya RPO | 1,0373 sn / 0,0527 sn (sentetik) |
| PG15 PITR RTO / fencing+rollback toplamı | 2,7858 sn / 8,135 sn (sentetik) |
| Ayrı PostgreSQL client oturumları | Aynı control-row lock; yalnız tek claim ve receipt; bekleyen stale worker fence sonrasında reddedildi |
| Rollback | Doğrulanmamış release reddi; bozuk transaction active pointer'ı değiştirmedi; geçerli rollback yeni generation/epoch |
| Üç iş | 3/3 kalıcı receipt, duplicate 0; harici sistem client side-effect exactly-once iddiası yok |
| Sentetik OIDC | Ayrı RSA IdP process, public JWKS, authorization-code/PKCE/state/nonce, replay/issuer/aud/expiry/subject/signature retleri, yeni key sonrası eski token reddi |
| Gerçek OCCT STEP | Bir geçerli solid, 10 × 6 × 4 mm, hacim 227,433629 mm³, kayıptan sonra aynı STEP SHA-256 ve geometrik ölçüler |
| Role fixture RTO / dosya RPO | 2,5816 sn / 0,0068 sn; yeni login ile aynı subject/tenant; mevcut V10 ve backend ile entegre gerçek SSO değildir |
| İki test depolama adaptörü | Directory ve ZIP; AES-256-GCM, imzalı manifest, ayrı fixture root + release imzası, key 0600, bozuk/eksik copy ret, sağlam kopyaya fallback, iki kopya yoksa fail-closed |
| Harcama | 0 yeni ücretli kaynak, 0 ücretli API; nonzero fixture plan reddedildi |

## Geriye kalan tam kabul ve güvenli sonraki adım

| Kriter | Doğrulanmış yeni alt kapsam | Hâlâ UNKNOWN |
|---|---|---|
| C01 runtime | Gerçek PG15, STEP parser/renderer geometrisi, iki ayrı yerel rol, sentetik IdP | İki fiziksel host, gerçek V10/üretim uygulama akışı, gerçek Google IdP ve mevcut gerçek CAD 3D iş hattı, üretim eşdeğeri uçtan uca RTO |
| C02 security | Gerçek PG15 WAL/PITR, iki farklı yerel kopya, şifre/signature/offline fixture key | Fiziksel olarak bağımsız Drive/S3 hata alanı, gerçek offline recovery key'e kontrollü erişim, gerçek backup cadence / RPO |
| C03 release | Ayrı DB client session fencing ve transactional pointer rollback, test kökü/manifest | Gerçek owner trust root ve registry imzası, iki host arasında failover/deployment rollback ve dış yan etkilerin fencing'i, üretim eşdeğeri maliyet onayı |

Bu sınırlarda yerel iki adaptör fiziksel olarak bağımsız bulut kopyası değildir; iki client session iki AWS host değildir. Gerçek üretim anahtarını, gerçek yedeği, canlı uygulamayı veya AWS'yi kullanmadan bu sınırlar PASS yapılamaz. Yeni owner onayı ve güvenli test planı olmadan cloud kaynak, kimlik, secrets, gerçek rollout veya harcama oluşturulmaz. Önceki 157 alt testle birlikte yeni 85 kontrol izole laboratuvar kanıtıdır; G-003 tam kapanış kararı değildir.
