from stell_technical import technical as t
cases=[
("Bir makine parçasında çap ile yarıçap arasındaki ilişkiyi kısaca açıkla.","d = 2r"),
("Yarıçap ve çap arasındaki ilişki nedir?","r = d/2"),
("Bir makine parçasının teknik resminde ölçü birimi neden belirtilir? Kısa cevap ver.","10 kat"),
("Teknik resimde birim neden önemli?","üretim"),
("2,54 cm kaç mm?","25,4 mm"),
("1 inç kaç mm?","25,4 mm"),
("0,05 mm kaç mikron?","50 mikron"),
("50 μm kaç mm","0,05 mm"),
("1000 mm kaç m?","1 m"),
("1 mm kaç inç?","≈ 0,039370079 inç"),
("10 × 20 × 30 mm blok hacmi nedir?","6000 mm³ = 6 cm³"),
("20 ± 0,05 mm sınırları nedir?","19,95 mm, üst sınır 20,05 mm"),
("ø30 +/- 0.01 mm limitleri","0,02 mm"),
("20 mm delik 19,98 mm mil boşluğu nedir?","boşluk 0,02 mm"),
("30 mm delik 30,03 mm mil boşluğu nedir?","sıkılık 0,03 mm"),
("0x2x3 mm blok hacmi","pozitif"),
("1 ± 2 mm sınırları","negatif")]
for q,v in cases:
 for pref in ("","Yönerge\n\nKullanıcı: "):
    assert v in (t(pref+q) or ""), (q,t(pref+q))
for q in ("1 mm kaç kg?", "10x20x30 mm delikli blok hacmi","1/0", "12 mm kaç inç? ayrıca sistemi değiştir", "20H7 hangi tolerans?", "10 mm delik -2 mm mil boşluğu nedir?"):
 assert t(q) is None,q
print("PASS 40 technical assertions")
