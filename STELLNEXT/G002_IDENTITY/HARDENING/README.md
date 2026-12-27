# G-002 — isolated security hardening

Üretimden bağımsız ikinci laboratuvar. PR #189'ın kaynaklarını ve 40/40 önceki
kanıtını değiştirmez. Gerçek uygulama, JWT, kasa, AWS, kullanıcı ve müşteri
dosyaları kullanılmaz. TLS, hesaplar, keyring ve tüm dosyalar sentetik ve geçicidir.

## Yürütme

Python 3.12, OpenSSL/cryptography, mevcut FastAPI, uvicorn, HTTPX, PyJWT,
pypdf, ezdxf ve packaging; Linux libseccomp. Kurulu araçlarla,
repo kökünden:

```bash
python3 -B STELLNEXT/G002_IDENTITY/HARDENING/run_hardening.py --output /tmp/g002-hardening
```

Runner TLS üzerinden gerçek HTTP çağrıları, MFA kurtarma ve eşzamanlı
tenant denemeleri yapar; PDF/DXF parser alt sürecinde işletim sistemi
syscall filtresi, CPU/RAM/zaman/boyut sınırı ve soket açma negatif testi
uygular. Geçici ve ayrı anahtar sistemiyle AEAD metadata/dosya şifreleme,
rotasyon, tamper ve rollback test edilir. CycloneDX SBOM ve kurulu
transitif bağımlılık envanteri oluşturulur. Bu kurulu paket kilidi,
dağıtım wheel hash'li lock veya imzalı provenance değildir.

## Güvenli sınırlar

| Kontrol | Politika ve kanıt |
|---|---|
| TLS/OIDC | Ephemeral CA, IP SAN, zincir ve doğrulama, TLS 1.2+, Secure/HttpOnly/SameSite cookie, canonical issuer, audience ve PKCE. Test IdP; OIDC sertifikası veya üretim uyumluluğu iddiası yok. |
| MFA | Fixture offline recovery code + parola + yeni OTP ile tek kullanımlık reset, önceki oturum/kod iptal, hatalı deneme limiti. Üretim enrollment/WebAuthn/SMS desteği yok. |
| Dosya | Gerçek PDF/DXF parse ve sınırlı allowlist; ayrı süreç, seccomp, limitler. Gerçek ClamAV motoru veya son 24 saatte bağımsız doğrulanmış DB hash'i yoksa/error ise karantina; test scanner yalnız sözleşme testi. Production için imzalı/güncel signature DB ve güvenli tarayıcı zorunlu. |
| Anahtar ve backup | Ayrı geçici keyring, AEAD, tenant/file binding, şifreli metadata ve snapshot, geri yükleme, redakte audit. Tenant lookup için geçici HMAC anahtarı; production KMS/backup deposu yok. |
| SCA ve sır taraması | Yalnız lab kaynak/artefact ve fixture credential taraması. Envanter kuruluma dayalı; güncel doğrulanmış advisory feed olmadan CVE sonucu UNKNOWN ve release engelli. |
| İzolasyon | HTTP harness process-local loopback guard; parser gerçek seccomp ile socket/exec/child-process engeli. Tam dosya sistemi sandbox'ı, OS seviyesinde tüm TLS servis egress izolasyonu, çok instance rate limit ve gerçek saldırı denetimi yok. |

Kalan production gereklilikleri: olgun IdP ve KMS, sertifika yönetimi,
veritabanı RLS ve tenant metadata, gerçek AV/CDR, parser filesystem
sandbox, doğrulanmış SCA/SBOM provenance, yedekten geri dönüş ve
SLO/DR testi, operasyon ve owner onayı. Yeni ücretli kaynak veya canlı
bağlantı açılmaz. CI bağımlılık yüklemeden yalnız redakte rapor,
kaynak hash'leri ve metrikleri kontrol eder; gerçek testler yerelde yürütülür.
Referans: [RFC 9700](https://www.rfc-editor.org/rfc/rfc9700.html), [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/), [OWASP File Upload](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html), [ClamAV signature management](https://docs.clamav.net/manual/Usage/SignatureManagement.html), [CycloneDX SBOM](https://cyclonedx.org/capabilities/sbom/).
