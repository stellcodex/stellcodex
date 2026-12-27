# UX ve görsel kalite kuralları

Bu kurallar yeni bağımsız ürünler ve ileride onaylanan ekranlar içindir; mevcut V10 UI freeze'e müdahale veya yeniden tasarım yetkisi değildir.

```stellnext-rules
[
  {"id":"UX-001","title":"Beyaz tema ve sade kullanıcı akışı","priority":"P1","modules":["STELLCODEX","DOC","OFFICE","FILES","CAD","STUDIO","GAMES","MACROS"],"version":"1.0.0","verification":"Yeni ürünlerin ekran görüntüsü ve 5 kullanıcıyla giriş-niyet-sonuç-paylaşım görevi; beyaz varsayılan.","constraints":[{"key":"ux.default_theme","op":"eq","value":"white"}],"requirement":"Gir → Anlat → Çöz → Çık; beyaz tema, sade Türkçe/yerel dil, teknik terim zorunlu değil."},
  {"id":"UX-002","title":"Cihaz uyumu, taşma ve görsel doğrulama","priority":"P1","modules":["STELLCODEX","DOC","OFFICE","FILES","CAD","STUDIO","GAMES","MACROS"],"version":"1.0.0","verification":"320×568, 390×844, 768×1024, 1366×768, 1920×1080, 3840×2160; gerçek dokunmatik/TV klavye ve screenshot testleri.","constraints":[{"key":"ux.unintended_overflow","op":"eq","value":false},{"key":"ux.visual_gate","op":"eq","value":true}],"requirement":"Telefon, tablet, laptop, masaüstü ve TV'de istenmeyen yatay taşma, metin kesilmesi, çakışma veya erişilemeyen kontrol yok."},
  {"id":"UX-003","title":"Erişilebilir ve kesintisiz işlem","priority":"P1","modules":["STELLCODEX","DOC","OFFICE","FILES","CAD","STUDIO","GAMES","MACROS"],"version":"1.0.0","verification":"WCAG 2.2 AA hedefi; klavye/focus, ekran okuyucu, %200 zoom, kontrast ve yavaş ağ testleri; async resume.","constraints":[{"key":"ux.fake_progress","op":"eq","value":false},{"key":"ux.accessibility_level","op":"eq","value":"AA"}],"requirement":"Klavyeyle ve dokunmatik erişim, okunabilirlik, anlamlı durum/hata, iptal/tekrar ve gerçek ilerleme sağlanır."},
  {"id":"UX-004","title":"Görsel performans ve paylaşım güvenliği","priority":"P1","modules":["STELLCODEX","DOC","OFFICE","FILES","CAD","STUDIO","GAMES","MACROS"],"version":"1.0.0","verification":"Mobil p75 LCP/INP/CLS ölç, dosya preview/LOD ve süreli share link izin testleri.","constraints":[{"key":"ux.share_public_by_default","op":"eq","value":false}],"requirement":"Hızlı ilk değer, kullanıcı onaylı tek tık paylaşım; asla varsayılan herkese açık dosya yok."}
]
```

## Görsel release matrisi

| Cihaz | Kontrol |
|---|---|
| Telefon 320/390 px | tek sütun, safe area, dokunma hedefi en az 44×44 CSS px önerisi, yatay taşma yok |
| Tablet 768/1024 | portre/yatay, split view, sanal klavye |
| Laptop 1366×768 | küçük viewport, tarayıcı zoom, scroll |
| Masaüstü 1920×1080 | responsive max width, çok panel, fare+klavye |
| TV 3840×2160 (ve 1080p) | uzaktan okunurluk, focus görünür, kumanda/klavye, overscan payı |

Yeni ekranlar için Chrome/Firefox/Safari/Edge uygun cihaz kombinasyonu, iOS/Android browser ve PWA, dark mode tercihi opsiyonel; beyaz varsayılan. Intentional canvas/tabloda iç scroll olabilir fakat sayfa taşması ve erişim kaybı olamaz. Uzun Türkçe kelime, Arapça RTL, çok uzun dosya adı, emoji, hata ve boş durum testleri. Yükleme, bekleme, başarısızlık, başarı, offline, düşük ağ ve paylaşım ekranları. Mock/fixture görsel doğrulama tek başına gerçek cihaz kanıtı değildir. Görsel diff onaylı snapshot; başarısızlıkta demo/merge yok. Web performans pilot hedefi p75 LCP ≤ 2,5 s, INP ≤ 200 ms, CLS ≤ 0,1; gerçek saha verisi yoksa laboratuvar sonucu ayrı etiketlenir.
