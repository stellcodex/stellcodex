# G-003 — İzole tek komutlu felaket kurtarma

**Durum:** Çalışan, ağ namespace'i ile izole edilmiş sentetik kurtarma laboratuvarı. Bu klasör gerçek uygulamanın dağıtım kodu değildir. Hiçbir AWS, Google Drive, S3, MinIO, gerçek PostgreSQL/Redis veya müşteri yedeğine erişmez. Başlatma/bitirme tümüyle geçici dizinde; mevcut JWT, kasa, V10, iki AWS sunucusu ve çalışan kodlar korunur.

**Ek bağımsız runtime kanıtı:** [Gerçek Docker / PostgreSQL / Redis tatbikatı](DOCKER/README.md), 37/37 PASS; bu ana Linux namespace laboratuvarını değiştirmez ve gerçek üretim adaptörlerinin tümünü doğrulamaz.

**Üçüncü runtime kanıtı:** [Gerçek backend, CAD RQ worker ve oturum kurtarma](APP/README.md), 27/27 PASS; toplam 115/115 laboratuvar alt testi. Sekiz salt okunur infra uyumluluk bulgusu ve tam hedef kapanış engelleri korunur.

**Dördüncü izole tatbikat:** [Bağımsız recovery overlay](OVERLAY/README.md) ve [runtime kanıtı](OVERLAY/OVERLAY_EVIDENCE.json): 42/42 PASS. Sekiz altyapı bulgusunun STELLNEXT-only karşılıkları; G-003 açık.

**Beşinci/altıncı tatbikat:** [PG15 PITR, gerçek STEP, sentetik IdP ve fencing/rollback](RESIDUAL/README.md); [kümülatif kanıt](RESIDUAL/RESIDUAL_EVIDENCE.json), 85/85 yeni alt kontrol, toplam 242/242. Tam DoD UNKNOWN, G-003 açık.

**Tam kabul için plan (henüz icra edilmedi):** [G003-FAP-v1.0](FINAL_ACCEPTANCE/README.md), [16 adımlı test matrisi](FINAL_ACCEPTANCE/TEST_PLAN.json). Önceki 242/242 kanıt korunur; C01/C02/C03 UNKNOWN. Bu plan yeni kaynak veya çalışma izni vermez.

## Tek komut

Linux, Python 3.12, GNU Make, util-linux unshare, mevcut cryptography 50.0.0 kurulumu (doğrudan bağımlılık [requirements.txt](requirements.txt)). Kullanıcı ve ağ namespace'i oluşturma izni gerekir. Paket kurma, ağ indirme, sudo, Docker daemon, bulut kimliği veya harcama gerektirmez. Eksik önkoşulda komut nonzero döner; sessizce izolesiz koşmaz.

```bash
make -C STELLNEXT/G003_DR disaster-recover
```

Komut yalnızca sentetik veriler üretir ve [EVIDENCE.json](EVIDENCE.json) dosyasını gerçek sonuçlar PASS olursa atomik olarak günceller. Başarısız bir koşum eski kanıtı yeni kanıt gibi kabul ettirmez: exit code kontrolü ve zaman/source hash kontrolü zorunlu. Hiçbir gerçek backup path'i veya prod konfigürasyonu kabul etmez. Kaynak/anahtar/backup/geçici restore dizinleri test bittiğinde silinir; çıktıda yalnız redakte test sonuçları vardır.

## Çalışan test akışı

1. Yeni Linux ağ namespace'i oluşturulur, yalnız kendi loopback'i açılır; farklı namespace, tek lo arayüzü, boş IPv4 route tablosu ve dış bağlantı reddi gerçek kernel seviyesinde doğrulanır.
2. Sentetik kaynak ana servis ve CAD rolleri ayrı HTTP süreçleri olarak başlatılır. SQLite tutarlı snapshot, tenant dosya envanteri/hash'leri, kalıcı outbox (pending/running/done) ve fixture oturumu hazırlanır.
3. AES-256-GCM, rastgele nonce, artifact/generation AAD; Ed25519 imzalı canonical manifest ve ciphertext/plaintext SHA-256. İki ayrı yerel dizin bağımsız okunur kopya olarak doğrulanır; şifre çözme/oturum/işçi anahtarları üçüncü offline fixture dizininde (0600) tutulur. Anahtarlar ve imzalama özel anahtarı GitHub'a yazılmaz.
4. İki kaynak süreç durdurulur, sentetik kaynak diskleri silinir. İlk yedek kaybedilir; iki kopya yokken fail-closed ve kalan nesne kopyasından toparlanma gerçek dosya işlemiyle ölçülür.
5. İmza, sürüm, release fingerprint, manifest allowlist, RPO, AEAD, DB integrity, DB/dosya tutarlılığı preflight. Geçici stage üzerinde iki rolün health/oturum kontrolü geçmeden CURRENT atomik yayınlanmaz. Hata durumunda önceki pointer korunur. Lokal flock, tekrar aktivasyon engeli ve epoch fencing; eski işçi ve tekrar tamamlamalar reddedilir.
6. Restore edilen ana rol dosya ve ortak test oturumu sunar; CAD rolü DB yolunu almaz, HTTP ile işi claim/finish eder ve sentetik dikdörtgen hesaplaması yapar. DB outbox'tan iki kayıp işi yürütür; üçüncü tamamlanmış iş tekrar çalışmaz. Tenant ve yetkisiz isteklere ret. Süreler iki süreç kaybından kullanıcı akışına kadar monoton saatle ölçülür. RPO, post-snapshot sentetik mutasyonlar içeren kontrollü olay zaman çizelgesinin farkıdır; gerçek yedekleme sıklığı değildir.
7. Başarısız imza/AEAD/yanlış anahtar, eksik offline anahtar, signed-stale/future/generation/release/path, symlink, imzalı bozuk SQLite ve DB-file hash tutarsızlığı, iki kopya kaybı, bütçe dışı plan, concurrent restore, rollback ve duplicate commit negatif testleri.

## Üretime geçiş sözleşmesi — bu laboratuvarda çalıştırılmaz

| Zorunlu adaptör | Entegrasyon sözleşmesi ve gerçek kabul kanıtı |
|---|---|
| GitHub app + infra | İki repository commit SHA, image digest, imzalı release manifesti, SBOM/migration sürümü; güvenilen owner public key offline doğrulanır. Build değil digest-pinned yeniden kurulum, signature başarısızsa dur. |
| İki kalıcı yedek | Farklı hata alanlarında Drive ve S3/MinIO version ID, inventory/hash, immutable retention, restore-only kimliği; ayrı offline recovery key erişimi. İki kopyanın gerçekten ayrı hesap/depolama alanında olduğu test edilmeli. |
| PostgreSQL | Transaction-consistent base backup + WAL/PITR, backup LSN ve object manifest noktası; restore edilmiş migration ve referential integrity, son başarılı mutation ile gerçek RPO ölçümü. |
| Redis / ORCHESTRA | Redis canonical state değil. DB outbox replay; lease/epoch, idempotency ve ledger reconciliation; gerçek dağıtık fencing (DB CAS/lease veya tek otorite). |
| Main + CAD | İki farklı IaC rolü, network/IAM isolation, digest-pinned container, health, SSO issuer/audience/keys restore. Ana rol RTO ≤4 sa, CAD ≤8 sa, gerçek kullanıcı akışı dahil. |
| Güvenlik/rollback | Yeni izole ağ ve origin/credentials; önce staging, doğrulanmış manifest, bütçe ve insan onayı olmadan DNS/işletim değişiklikleri yok. Rollback previous deployment pointer + migration plan; tek yazıcı fencing. |
| Maliyet | Varsayılan 0 USD, dry-run plan, her yeni kaynak/region/faturalanabilir işlem için ayrı owner onayı. Üretim DR veya ücretli kaynak aktivasyonu bu komut tarafından desteklenmez. |

## Kabul durumu

Laboratuvar testleri gerçek: kernel ağ izolasyonu, süreç/SQLite/filesystem/HTTP kurtarması, şifre imza ve hata senaryoları. Ancak Docker/IaC, PostgreSQL/Redis, gerçek STELLCODEX/CAD, OIDC/JWT provider ve fiziksel olarak bağımsız Drive/S3/MinIO yedekleri bu ortamda yoktur. Ortak imzalı oturum zarfı test protokolüdür, production JWT veya OIDC değildir. Aynı fiziksel ortamın dizinleri iki bağımsız bulut failure domain sayılmaz. Dosya erişimi güvenilen fixture kodunun geçici kökü ile sınırlandırılmıştır; tam kernel filesystem sandbox sertifikası değildir. Bir yedek kopyasının doğrulanmış olması, canlı kurtarma garantisi değildir.

C01/C02/C03 teknik **fixture PASS**, tam hedef DoD ise **UNKNOWN / IN_PROGRESS**: üretim eşdeğeri ücretsiz temiz ortam, gerçek adaptörler, imzalı app/infra manifesti, kalıcı depo ayrılığı, gerçek RPO/RTO ve dağıtık fencing kanıtı gerekir. Canlı sunucu silme veya gerçek yedeği değiştirme gerekmemelidir; sonraki çalışma ayrı izinli kopya/sentetik servislerle yapılır. Kapanış ancak tüm kriterler ve owner onayıyla.
