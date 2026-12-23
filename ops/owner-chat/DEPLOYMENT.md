# Stell AI ortak hafıza kurtarma rehberi

Bu dizin yalnızca Stell AI'ın sahip sohbeti, Telegram bağlantısı ve sağlık
ölçümlerini kurar. Web arayüzü, Render, Google oturumu, DNS/TLS, CAD dosyaları,
MinIO, PostgreSQL ve diğer uygulama verileri ayrı kurtarma işlemleri gerektirir.
Kodda konuşma geçmişi ve özel anahtar yoktur.

## Hazır olması gerekenler

- Güvenilir bir Linux sunucu, Python 3.12, systemd, GnuPG ve Docker.
- Google Drive'dan tarihli shared-*.sqlite3.gpg dosyası, kurtarma özel anahtarı ve
  varsa ayrı doğrulanmış SHA-256 değeri. Anahtarın parmak izi
  229FE39D6F9EFCBA0C4CEAFB8CEACC73954FFAC6. Bu dizindeki backup-public.asc
  yalnızca şifreler. Özel anahtarı kaybedersen yedeği açamazsın.
- Aynı Google sahip hesabı, korunmuş uygulama kullanıcı UUID'si ve aynı Telegram
  hesabı. Telegram bot anahtarını gerektiğinde BotFather üzerinden yenile.
  Değişen kimlikleri otomatik olarak başka bir kişiye bağlama.
- Web doğrulaması için gateway.py dosyasındaki AUTH_URL ve sahip rolü sözleşmesi
  korunmalıdır. Yeni bir alan adı kullanıyorsan güvenilir HTTPS adresini doğrula.
- Qwen 2.5 1.5B modelini Ollama ile yalnızca 127.0.0.1:11434 üzerinde sun.
  Ayrı kalıcı model hacmi, 2 vCPU ve 4 GiB bellek sınırı kullan.
  Telegram'da ikinci bir bot okuyucusu veya webhook açık kalmasın.

## Yedeği ayrı bir ortamda dene

Güvendiğin kurtarma bilgisayarında, boş bir dizinde çalış. Kullanımdaki dosyaların
üzerine yazma. Anahtarın kendisini yeni sunucuya taşımana gerek yoktur.

```sh
umask 077
export GNUPGHOME="$(mktemp -d)"
gpg --import Stell-Kurtarma-Anahtari.asc
gpg --fingerprint
gpg --output recovered.sqlite3 --decrypt YEDEK.sqlite3.gpg
python3 verify_restore.py recovered.sqlite3
```

Dosyayı yalnızca bütünlük, yabancı anahtarlar ve tek sahip kontrolü geçerse
kullan. Çözülmüş dosyayı yeni sunucuya güvenli bir kanaldan taşı. Geçici
anahtarlığı ve açık kopyaları güvenli ortamda işlem bitince kaldır.

## Yeni sunucuya kurulum

Aşağıdaki adımlar boş bir sunucuda bu dizinden uygulanır. Var olan bir sistemde
önce servisleri durdur ve önceki veriyi ayrıca sakla.

```sh
python3 -B -m unittest
sudo install -d -m 755 /opt/stell-hub /opt/stell-guard
sudo install -m 644 *.py project-context.txt backup-public.asc /opt/stell-hub/
sudo install -m 644 sample.py /opt/stell-guard/
sudo install -m 755 stell-pair /usr/local/bin/
sudo install -m 644 *.service *.timer /etc/systemd/system/
sudo install -d -m 700 /var/backups/stell-memory /var/lib/private/stell-owner-chat
sudo install -m 600 recovered.sqlite3 /var/lib/private/stell-owner-chat/shared.sqlite3
sudo systemctl daemon-reload
```

Systemd DynamicUser ve StateDirectory başlangıçta sahipliği yönetir. Yeni
sunucuda önce /etc/stell-owner-chat.conf dosyasını root:root 0600 olarak oluştur.
STELLCODEX_PLATFORM_OWNER_EMAIL değerini doğrulanmış sahip hesabına ayarla.
Özel ayarları Git'e koyma. Hafıza dosyası yoksa servis açılmaz. migrate.py
yalnızca iki eski ve ayrı veritabanının ilk kez birleşmesi içindir.

```sh
sudo systemctl enable --now stell-health.timer stell-owner-chat.service
sudo systemctl start stell-memory-backup.service
sudo systemctl enable --now stell-memory-backup.timer
sudo stell-pair
```

Telegram kodunu yalnızca kendi botunun özel sohbetine gönder. Yeni Telegram
kimliği yedektekiyle aynı olmalı. Yerel 7077 portunu internete açma.
Nginx örneklerini doğrulanmış TLS sunucusuna ekle, nginx -t çalıştır ve
yalnızca başarılı olursa yeniden yükle. Render STELLCODEX_OWNER_CHAT_URL
değeri HTTPS /stell-owner/chat olmalı. Kimliksiz POST 401 vermeli.
Web ve Telegram'da /son ve /hafıza ile karşılaştır, bir taraftan benzersiz
bir test bilgisi kaydedip diğerinden doğrula. Uygulama sahibi dışında erişimi reddet.
Telegram görev komutu çalıştıramaz. Panelin açık görev komutları kendi yetki
kontrollerine tabidir.

## Kapsam ve süreklilik

Ortak SQLite deposunda sohbet turları, kalıcı bilgiler ve tek hesap eşleştirmesi
vardır. /yeni iki kanalın aktif oturumunu yeniler. /son en son saklanan sohbet
turunu gösterir. Modelin bağlamına en son dört tur ve sınırlı sayıda ilgili
eski kayıt girer. Durum ölçümleri, kontrol komutları ve hassas görülen mesajlar
normal sohbet turu olarak kaydedilmez. /unut aktif kaydı kaldırır. Arşiv
kopyaları kendi saklama sürelerine tabidir. Yedeklerde kimlikler de vardır.

Her gün 02.30 UTC'de önce yerel SQLite yedeği alınır, ardından GPG ile
şifrelenir. Son yedi yerel kopya tutulur. Sunucudan bağımsız depoya yalnızca
.gpg dosyalarını kopyala. Bu zamanlayıcı tek başına Drive aktarımı yapmaz.
Yedek yaşını ve özetini kontrol et. Anahtarı korumalı, yedekten ayrı bir
yerde sakla. Sunucuda özel anahtara ihtiyaç yoktur.
