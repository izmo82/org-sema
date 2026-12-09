# Bütçe yönetimi: beyin fırtınası kararları (çalışma notu)

Kaynak: Masaüstü `CAPEX 2027.xlsx`, `OPEX 2027_v1.xlsx` (yerel tutulur, dışarı gönderilmez).

## Excel yapısı (özet)
- CAPEX: 161 kalem, 8 hastane × Donanım/Yazılım sayfası; sütunlar: maliyet merkezi, talep eden, açıklama, kategori (13), öncelik, para birimi, 12 ay fiyat × adet; firma yok.
- OPEX: 426 kalem, 8 hastane × BT Bakım/BT Eğitim; ana kategori (8), alt kategori (24), Run/Grow, faturalayan, tedarikçi, sözleşme tarihleri, grup kontratı, öncelik, 12 ay fiyat × adet.
- Kur: Parametreler sayfasında aylık USD/EUR/GBP tahmini.
- Hastane adları: Excel IAH/VET/KUH(Hastane+Eğitim) ↔ uygulama İZAH/VETA/KUH; Teknopark Excel'de yok.

## Kararlar (kullanıcı)
- ARGE: "Ayrı oran" modeli; amaç CEO'ya ARGE payı. Önce ARGE (küçük), sonra bütçe.
- Firma: uygulamada tamamlanır. OPEX'te faturalayan, yoksa tedarikçi; boşlar ve tüm CAPEX "Firma belirtilmemiş"; yönetici tek tek/toplu atar; Excel yeniden yüklenince elle girilen firma korunur; panoda "firması belirsiz tutar" ayrı.
- Tip: Excel'deki kategoriler aynen (OPEX ana→alt, CAPEX Donanım/Yazılım→kategori); uygulamada sonradan değiştirilebilir.
- Tutar: aylık fiyat × adet × o ayın kuru ile hesaplanır; Excel'in TL toplamıyla uyuşmayan kalemler yüklemede tek tek sorulur (seçenekler: hesaplanan / Excel TL / elle tutar / satırı çıkar).

## 2027 dosyalarındaki fark kararları
| Kalem | Karar |
|---|---|
| ANT Sirius Web Sitesi | 4 Mn TL, Ocak (Excel) |
| KUH Hastane Yenileme Bedeli (satır 24) | 7 Mn TL, Mart |
| AH Kepitek Danışmanlık | satır çıkarılır |
| KUH Hastane Email Security.cloud | 30.000 USD × Ocak kuru (≈1,57 Mn TL) |
| KUH Hastane Nucleus HBYS kullanımı | aylık 1.025.811 TL (12,31 Mn) |
| AH Koç Verify Informatica Lisans | 660.000 TL, Kasım |
| AH ISO 27001 Belgelendirme Denetimi - AH | 250.000 TL, Şubat |
| AH Paperwork Hizmet Bedeli | 2,85 Mn TL, Ekim |
| ANT Anatolia Vademecum Koç HealthCare Mobil Uygulama | 13.000 TL × 12 ay (156.000 TL) |
| KSY Figensoft İYS (100.000 kredi) | 280.000 TL, Ekim; para birimi TL kabul |
| CAPEX VET 4 küçük donanım kalemi | fiyat × adet; genel kural: Excel TL hücresi boş + hesap dolu → soru sormadan hesaplanan, yükleme özetinde listelenir |

Düzeltilmiş toplam: OPEX ≈ 897 Mn TL (425 kalem), CAPEX ≈ 532 Mn TL (161 kalem), toplam ≈ 1,43 Mrd TL.
Başlık/şablon satırları ("Ana Kategori", "Maliyet Türü", "Para Birimi" yazan satırlar) yüklemede atlanır.

## Diğer kararlar (kullanıcı)
- Dağıtım: her dağıtılacak kaleme elle hastane yüzdeleri (toplam %100); hazır anahtar yok. Dağıtılan kalemler anlık gösterilir.
- Hastane eşleşmesi: KUH Hastane + KUH Eğitim → KUH, kalemde "KUH Hastane / KUH Eğitim" etiketi saklanır ve süzgeç olur; IAH → İZAH, VET → VETA; Teknopark yalnız dağıtımdan pay alırsa görünür. Kadro ekranları değişmez.
- CEO soruları: hangi kategoriye en çok, hangi firmaya en çok, en maliyetli kalemler, nasıl azaltabiliriz, para nereye gidiyor (OPEX/CAPEX), hangi hastane ne kadar.
- "Nasıl azaltabiliriz": yalnız Tasarruf senaryosu (kaleme "kısılabilir" + hedef tutar/yüzde; mevcut → tasarruflu bütçe anlık). Ortak alım / ertelenebilir / alternatif işaretleri seçilmedi.
- Yeniden yükleme: eşleştir (ad + hastane + maliyet merkezi + tutar), önizle (yeni/değişen/silinen/eşleşmeyen), belirsizleri kullanıcı seçer, onayla tek seferde yaz; eşleşen kalemlerin düzenlemeleri korunur; eski sürüm saklanır, sürümler arası fark görülebilir.
