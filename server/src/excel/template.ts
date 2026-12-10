// İçe aktarma şablonu: beş veri sayfası (yalnız başlık) + Türkçe "Açıklama" sayfası.
// Başlıklar `parse.ts`'teki sözleşmeden üretilir; şablon değişirse ayrıştırıcı da aynı yerden değişir.
import ExcelJS from 'exceljs';
import { COLS, OPTIONAL_COLS, PAY_TYPE_LABELS, SHEET } from './parse.ts';

/** Açıklama sayfası: [sayfa, sütun, açıklama, kabul edilen değerler]. */
const HELP: [string, string, string, string][] = [
  [SHEET.hospitals, 'Kod', 'Hastanenin kısa kodu (zorunlu). Var olan hastane bu kodla eşleşir.', 'Ör. GM, MRK; en çok 20 karakter'],
  [SHEET.hospitals, 'Ad', 'Hastanenin adı (zorunlu).', 'Metin'],
  [SHEET.hospitals, 'Dağıtıcı (Evet/Hayır)', 'Maliyetini diğer hastanelere dağıtan merkez mi (isteğe bağlı).', 'Evet / Hayır; boşsa mevcut değer korunur (yeni hastanede Hayır)'],
  [SHEET.hospitals, 'Sıra', 'Ekranlardaki sıra (isteğe bağlı).', '0 ile 100000 arası tam sayı; boşsa mevcut değer korunur'],
  [SHEET.departments, 'Ad', 'Departman adı (zorunlu). Var olan departman bu adla eşleşir (büyük/küçük harf fark etmez).', 'Metin'],
  [SHEET.departments, 'Açıklama', 'Departmanın ne iş yaptığı (isteğe bağlı).', 'Metin; boşsa mevcut açıklama korunur'],
  [SHEET.departments, 'Sorumlu Sicil No', 'Departman sorumlusunun sicil numarası (isteğe bağlı).', 'Personel sayfasındaki ya da sistemdeki aktif bir sicil'],
  [SHEET.units, 'Departman', 'Birimin bağlı olduğu departmanın adı (zorunlu).', 'Departmanlar sayfasındaki ya da sistemdeki bir departman'],
  [SHEET.units, 'Ad', 'Birim adı (zorunlu). Aynı departmanda aynı adlı birim güncellenir.', 'Metin'],
  [SHEET.units, 'Açıklama', 'Birimin ne iş yaptığı (isteğe bağlı).', 'Metin; boşsa mevcut açıklama korunur'],
  [SHEET.units, 'Sorumlu Sicil No', 'Birim sorumlusunun sicil numarası (isteğe bağlı).', 'Aktif bir sicil'],
  [SHEET.people, 'Sicil No', 'Kurum içi personel numarası (zorunlu). TC kimlik numarası DEĞİLDİR. Var olan kişi bu numarayla güncellenir.', 'Ör. S000101'],
  [SHEET.people, 'Ad', 'Kişinin adı (zorunlu).', 'Metin'],
  [SHEET.people, 'Soyad', 'Kişinin soyadı (zorunlu).', 'Metin'],
  [SHEET.people, 'Görev', 'Görev unvanı (isteğe bağlı).', 'Metin'],
  [SHEET.people, 'Departman', 'Kişinin departmanı (zorunlu).', 'Departman adı'],
  [SHEET.people, 'Birim', 'Kişinin birimi (isteğe bağlı; boşsa doğrudan departmana bağlı).', 'Bu departmandaki bir birimin adı'],
  [SHEET.people, 'Yönetici Sicil No', 'Bağlı olduğu kişinin sicil numarası (isteğe bağlı). Döngü olamaz.', 'Aktif bir sicil'],
  [SHEET.people, 'Kadro Hastanesi Kodu', 'Kişinin kadrosunun bulunduğu hastane (zorunlu).', 'Hastane kodu'],
  [SHEET.people, 'İşe Başlama (GG.AA.YYYY)', 'İşe başlama tarihi. Boş bırakılabilir: yeni kişide "Bilinmiyor" görünür, var olan kişinin tarihi korunur.', 'GG.AA.YYYY (ör. 01.03.2019), YYYY-AA-GG ya da Excel tarih hücresi'],
  [SHEET.people, 'Ücret Tipi', 'Çalışma/ücret tipi (zorunlu).',
    `${Object.values(PAY_TYPE_LABELS).join(' / ')}. Net: aylık net ücret; Emekli SGDP: emekli çalışanın aylık neti; Brüt: aylık brüt; Doğrudan Maliyet: faturalı/hizmet alımı aylık maliyet`],
  [SHEET.people, 'Tutar (₺, aylık)', 'Ücret tipine göre aylık tutar (zorunlu).', 'Türkçe biçim: 12.500,00 ya da 12500 ya da 12500,5. "12,500.00" biçimi kabul edilmez'],
  [SHEET.people, 'SGK Teşviki (Evet/Hayır)', 'İşveren SGK payında 5 puan teşvik uygulanıyor mu (isteğe bağlı).', 'Evet / Hayır (E/H, 1/0); boşsa mevcut değer korunur, yeni kişide Hayır'],
  [SHEET.people, 'Özel Durum', 'Yarı zamanlı, stajyer gibi not (isteğe bağlı). Sağlık bilgisi yazmayın. Kartta "maliyet yaklaşık" uyarısı çıkar.', 'Metin'],
  [SHEET.people, 'ARGE %', 'Kişinin çalışma süresinin ARGE\'ye ayrılan payı (isteğe bağlı sütun; sütun hiç yoksa ya da hücre boşsa var olan kişinin değeri korunur, yeni kişide %0 olur). Kişinin Efor satırları ile ARGE birlikte tam %100 olmalı (ör. AH %30, KUH %30, ARGE %40).', '0 ile 100 arası yüzde; en çok 1 ondalık (ör. 40, %12,5)'],
  [SHEET.effort, 'Sicil No', 'Personel sayfasındaki kişi.', 'Sicil'],
  [SHEET.effort, 'Hastane Kodu', 'Kişinin hizmet verdiği hastane.', 'Hastane kodu'],
  [SHEET.effort, 'Yüzde', 'O hastaneye ayrılan çalışma payı. Kişinin satırlarının toplamı ARGE payıyla birlikte tam %100 olmalı (ARGE yoksa satırlar %100). Satırı olmayan yeni kişi kadro hastanesine %100 (ARGE varsa ARGE\'den kalan pay) sayılır; var olan kişinin eforu korunur (kadro hastanesi değişmiş ve eforu tek hastanede %100 ise yeni kadro hastanesine %100 olur). Efor sayfası hiç yoksa da var olan eforlar korunur.', 'Ör. 60, %60, 59,5'],
];

const NOTES = [
  'Bu dosya organizasyon şeması ve kadro maliyeti uygulamasına içe aktarma şablonudur. Sayfa ve sütun adlarını değiştirmeyin; ilk satır başlıktır.',
  'KVKK (veri minimizasyonu): TC kimlik numarası, doğum tarihi, telefon, adres ya da sağlık verisi GİRMEYİN. Uygulama bu verileri işlemez.',
  'Formüller hesaplanmaz: formüllü hücrede Excel\'in kaydettiği son değer okunur, değer yoksa hata verilir. Makro içeren dosya kabul edilmez. En çok 5 MB, yalnız .xlsx.',
  'İçe aktarma silme yapmaz: dosyada olmayan kişi, hastane, departman ya da birim olduğu gibi kalır; dosyada olmayan aktif kişiler önizlemede "dosyada yok" diye listelenir.',
  'Ayrılmış bir kişinin sicili Personel sayfasında yer alırsa kişi yeniden işe alınmış sayılır ve etkinleşir.',
  'Personel sayfasındaki satır kişinin kaydını belirler: boş bırakılan Görev, Birim, Yönetici ve Özel Durum kişinin kaydında boşaltılır.',
  'Önce önizleme gösterilir (eklenecek / güncellenecek / değişmeyecek sayıları, güncellenecek her kişinin değişen alanları ve satır-sütun hataları); onaylanınca tek işlemde uygulanır.',
];

export async function buildTemplate(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Organizasyon Şeması';
  const sheets: [string, readonly string[]][] = [
    [SHEET.hospitals, COLS.hospitals], [SHEET.departments, COLS.departments], [SHEET.units, COLS.units],
    [SHEET.people, [...COLS.people, ...OPTIONAL_COLS.people]], [SHEET.effort, COLS.effort],
  ];
  for (const [name, cols] of sheets) {
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    const head = ws.addRow([...cols]);
    head.font = { bold: true };
    ws.columns = cols.map((c) => ({ width: Math.max(14, c.length + 4) }));
  }

  // Seçim listeleri (yalnız yardım; geçerlilik sunucuda denetlenir).
  const people = wb.getWorksheet(SHEET.people)!;
  const list = (formula: string) => ({ type: 'list' as const, allowBlank: true, showErrorMessage: false, formulae: [formula] });
  for (let r = 2; r <= 501; r++) {
    people.getCell(r, 10).dataValidation = list(`"${Object.values(PAY_TYPE_LABELS).join(',')}"`);
    people.getCell(r, 12).dataValidation = list('"Evet,Hayır"');
    people.getCell(r, 1).numFmt = '@';
    people.getCell(r, 7).numFmt = '@';
  }

  const help = wb.addWorksheet('Açıklama');
  help.columns = [{ width: 16 }, { width: 28 }, { width: 70 }, { width: 70 }];
  help.addRow(['Organizasyon şeması — içe aktarma şablonu']).font = { bold: true, size: 14 };
  help.addRow([]);
  for (const n of NOTES) help.addRow([n]);
  help.addRow([]);
  help.addRow(['Sayfa', 'Sütun', 'Açıklama', 'Kabul edilen değerler']).font = { bold: true };
  for (const r of HELP) help.addRow(r).alignment = { wrapText: true, vertical: 'top' };
  return Buffer.from(await wb.xlsx.writeBuffer());
}
