# Yeni kural şablonu — çalışır örnek

Bu dosya **örnektir**, aktif kural değildir. Normatif dosyalar otomatik taranır; örnek buradan kopyalanır veya CLI ile üretilir. Kullanıcı tek cümleyle açıklar, STELL.AI kural alanlarını çıkarır ve sahip onayı sonrası branch'te ekler.

**Kullanıcı örneği:** “Stell AI, CAD worker'ın tek bir işi 600 saniyeden uzun sürerse kontrollü şekilde durdurmasını P1 kuralı olarak ekle, çakışmaları ve kabul testini doğrula, PR aç.”

Depo kökünden çalıştırılabilir örnek (yalnız yerel dosya oluşturur, canlıya dokunmaz):

```bash
python3 -B STELLNEXT/TOOLS/stellnext.py new-rule --id CUSTOM-001 --title "CAD iş süresi sınırı" --priority P1 --modules CAD,ORCHESTRA --requirement "CAD worker 600 saniyeden uzun bir işi kontrollü sonlandırır ve geçici çıktıyı temizler." --verification "601 saniyelik fixture'da timeout, terminal state ve kredi release; 599 saniyelik fixture tamamlanır." --constraint 'job.cad_timeout_sec:max:600'
python3 -B STELLNEXT/TOOLS/stellnext.py audit --base-ref origin/main
```

Bu, `RULES/RULE-CUSTOM-001.md` ve changelog kaydını oluşturur. ID tekrarında mevcut dosya değişmez. Öncelik/scope/constraint çakışmasında işlem reddedilir. P1/P2 yeni kural oluşturulabilir, P0 için anayasal sahip onayı süreci (CLI normal eklemede engeller). Örnek limit gerçek sistemde uygulanmadan süre, kaynak ve maliyet profili test edilir.

Üretilen normatif kaydın eksiksiz örneği:

```stellnext-rules
[
  {"id":"CUSTOM-001","title":"CAD iş süresi sınırı","priority":"P1","modules":["CAD","ORCHESTRA"],"version":"1.0.0","verification":"601 saniyelik fixture'da timeout, terminal state ve kredi release; 599 saniyelik fixture tamamlanır.","constraints":[{"key":"job.cad_timeout_sec","op":"max","value":600}],"requirement":"CAD worker 600 saniyeden uzun bir işi kontrollü sonlandırır ve geçici çıktıyı temizler."}
]
```

Ek PR açıklaması: gerekçe (kaynak kontrolü), etki (CAD ve ORCHESTRA), risk (karmaşık işlerin kesilmesi), migration (yeni worker ayarı), test tipi (runtime timeout), rollback (önceki sürüm; P0 ihlali yok). Kural üretmek runtime uygulamak demek değildir; ayrı release ve kanıt şart.
