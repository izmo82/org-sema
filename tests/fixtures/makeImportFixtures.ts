// Elle denetim dosyaları (Task 15b): import-ok.xlsx (hatasız; kendi hastane/departman/birimiyle yeni kişiler, mevcut
// yapıya dokunmaz) ve import-errors.xlsx (her hata türünden satırlar). Adlar uydurma; gerçek kişi yok, fotoğraf yok.
// Üret: node tests/fixtures/makeImportFixtures.ts
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBook, personRow } from '../helpers/xlsx.ts';

const here = dirname(fileURLToPath(import.meta.url));

const structure = {
  Hastaneler: [['TST', 'Deneme Polikliniği', 'Hayır', 900]],
  Departmanlar: [['Deneme Departmanı', 'İçe aktarma denemesi', null]],
  Birimler: [['Deneme Departmanı', 'Deneme Birimi', 'Örnek kayıtlar', null]],
};

const ok = await buildBook({
  ...structure,
  Personel: [
    personRow({ no: 'T-9001', first: 'Deneme', last: 'Birinci', title: 'Birim Sorumlusu', dept: 'Deneme Departmanı', unit: 'Deneme Birimi', hospital: 'TST', amount: '52.000,00' }),
    personRow({ no: 'T-9002', first: 'Örnek', last: 'İkinci', title: 'Uzman', dept: 'Deneme Departmanı', unit: 'Deneme Birimi', manager: 'T-9001', hospital: 'TST', amount: '41.500,00' }),
    personRow({ no: 'T-9003', first: 'Sınama', last: 'Üçüncü', title: 'Uzman Yardımcısı', dept: 'Deneme Departmanı', unit: 'Deneme Birimi', manager: 'T-9001', hospital: 'TST', payType: 'Brüt', amount: '48.000,00' }),
  ],
});

const errors = await buildBook({
  ...structure,
  Personel: [
    personRow({ no: 'T-9101', first: '', last: 'Adsız', dept: 'Deneme Departmanı', hospital: 'TST' }), // zorunlu alan boş
    personRow({ no: 'T-9102', first: 'Biçim', last: 'Hatalı', dept: 'Deneme Departmanı', hospital: 'TST', amount: 'otuz bin' }), // tutar biçimi
    personRow({ no: 'T-9103', first: 'Kayıp', last: 'Hastane', dept: 'Deneme Departmanı', hospital: 'YOK' }), // bilinmeyen hastane
    personRow({ no: 'T-9104', first: 'Çift', last: 'Sicil', dept: 'Deneme Departmanı', hospital: 'TST' }),
    personRow({ no: 'T-9104', first: 'Çift', last: 'Sicil İki', dept: 'Deneme Departmanı', hospital: 'TST' }), // yinelenen sicil
    personRow({ no: 'T-9105', first: 'Döngü', last: 'Bir', dept: 'Deneme Departmanı', manager: 'T-9106', hospital: 'TST' }),
    personRow({ no: 'T-9106', first: 'Döngü', last: 'İki', dept: 'Deneme Departmanı', manager: 'T-9105', hospital: 'TST' }), // yönetici döngüsü
    personRow({ no: 'T-9107', first: 'Tarih', last: 'Hatalı', dept: 'Deneme Departmanı', hospital: 'TST', start: '31.02.2024' }), // tarih biçimi
    personRow({ no: 'T-9108', first: 'Efor', last: 'Eksik', dept: 'Deneme Departmanı', hospital: 'TST' }),
  ],
  Efor: [['T-9108', 'TST', '90']], // efor toplamı %100 değil
});

writeFileSync(join(here, 'import-ok.xlsx'), ok);
writeFileSync(join(here, 'import-errors.xlsx'), errors);
console.log('import-ok.xlsx, import-errors.xlsx yazıldı');
